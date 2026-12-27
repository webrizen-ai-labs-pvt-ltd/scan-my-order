/**
 * The Windows edition, Scan My Order OS: who may use it, their licences and the setup file.
 *
 * It must never disturb the restaurants on the cloud product. Without its keys, or on a Node that can't sign
 * with ML-DSA (older than 24.7), only this part stays off and says so.
 *
 *   OS_LICENCE_KEYS     signing-keys.json from the Windows app's repository, all of it
 *   OS_ADMIN_PASSWORD   for our team's page, /os/admin, 12 characters or more
 *   OS_RELEASES_TOKEN   GitHub token that may only read the private releases
 */
const { createPrivateKey, createPublicKey } = require("node:crypto");
const { env } = require("../../config/env");
const { getPrismaClient } = require("../../lib/prisma");
const { getEntitlements } = require("../billing/entitlements-service");
const { signPaper, openPaper } = require("./papers");
const { openDb } = require("./db");
const { openLicences, Refused } = require("./licences");

const ASSET = /^https:\/\/api\.github\.com\/repos\/[\w.-]+\/[\w.-]+\/releases\/assets\/\d+$/;
const OFF = "The Windows app is not ready yet. Try again later.";

let opened; // { keys, pub, db, licences }, or null when it is off
function open() {
  if (opened !== undefined) return opened;
  opened = null;
  if (!env.windowsApp.licenceKeys) return opened;
  try {
    const { pq, ed } = JSON.parse(env.windowsApp.licenceKeys);
    const keys = { pq, ed };
    const publicHalf = (key) => createPublicKey(createPrivateKey({ key: Buffer.from(key, "base64"), format: "der", type: "pkcs8" })).export({ format: "der", type: "spki" }).toString("base64");
    const pub = { pq: publicHalf(pq), ed: publicHalf(ed) };
    if (!openPaper("CHECK", signPaper("CHECK", { v: 1 }, keys), pub)) throw new Error("a signature does not match");
    const db = openDb(env.database.url);
    opened = { keys, pub, db, licences: openLicences({ db, keys }) };
  } catch (error) {
    console.error(`[Windows app] off, OS_LICENCE_KEYS can't be used on Node ${process.version}:`, error.name === "SyntaxError" ? "not readable" : error.message);
  }
  return opened;
}
function need() {
  const all = open();
  if (!all) throw new Refused(OFF, "OFF", 503);
  return all;
}

/** Who this brand is to the Windows edition. A free trial is not a paid subscription. */
async function subscriptionOf(tenantId) {
  const tenant = await getPrismaClient().tenant.findUnique({ where: { id: tenantId }, select: { name: true, status: true } });
  if (!tenant) return { tenantId, name: "", paid: false, plan: null, features: [], maxStores: 1, paidUntil: null };
  const ent = await getEntitlements(tenantId);
  // No plan means that no plans are set up at all, which must not hand out licences
  const paid = tenant.status === "ACTIVE" && Boolean(ent.plan) && !ent.isTrial && ["ACTIVE", "GRACE"].includes(ent.state);
  return { tenantId, name: tenant.name, paid, plan: ent.plan?.name || null, features: ent.features, maxStores: ent.maxStores, paidUntil: ent.periodEnd };
}
async function paying(tenantId) {
  const who = await subscriptionOf(tenantId);
  if (!who.paid) throw new Refused("This needs a paid subscription.", "NOT_PAID", 402);
  return who;
}

/** Our files are in a private store; it answers with an address that stops working after a few minutes */
async function linkTo(release) {
  if (!release) throw new Refused("There is nothing to download yet. Try again later.", "NO_FILE", 404);
  if (!ASSET.test(release.url)) return release.url;
  const token = env.windowsApp.releasesToken;
  if (!token) { console.error("[Windows app] OS_RELEASES_TOKEN is missing"); throw new Refused("The download is not ready yet. Please contact us.", "NO_FILE", 503); }
  const reply = await fetch(release.url, { redirect: "manual", signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${token}`, accept: "application/octet-stream", "user-agent": "smo-backend", "x-github-api-version": "2022-11-28" } }).catch(() => null);
  const link = reply?.headers.get("location");
  if (reply?.status !== 302 || !link?.startsWith("https://")) { console.error("[Windows app] no download link, status", reply?.status); throw new Refused("The download is not ready right now. Try again in a few minutes.", "NO_FILE", 503); }
  return link;
}

let shown = { at: 0, app: null };

module.exports = {
  Refused,
  open,
  need,
  close: async () => { await opened?.db.close(); },

  /** For everyone, remembered for a minute. Null while there is nothing to download. */
  appInfo: async () => {
    if (Date.now() - shown.at < 60000) return shown.app;
    const release = await open()?.licences.latestRelease();
    if (!release) return null;
    shown = { at: Date.now(), app: { version: release.version, size: release.size, notes: release.notes, sha512: release.sha512 } };
    return shown.app;
  },
  status: async (tenantId) => {
    const { licences } = need();
    const who = await subscriptionOf(tenantId);
    return { paid: who.paid, name: who.name, plan: who.plan, paidUntil: who.paidUntil, licence: await licences.ofTenant(tenantId) };
  },
  code: async (tenantId, replace) => need().licences.codeFor(await paying(tenantId), replace),
  download: async (tenantId) => {
    const { licences } = need();
    await paying(tenantId);
    const url = await linkTo(await licences.latestRelease());
    await licences.noteFor(tenantId, "Downloaded the setup file");
    return { url };
  },
  /** An update for a PC with a valid licence */
  updateLink: async (request) => {
    const { licences } = need();
    await licences.mayUpdate(request);
    return { url: await linkTo(await licences.latestRelease()) };
  },
  /** Brings a licence in line with the subscription before it is renewed. If we can't look it up, what we knew stays. */
  refresh: async (tenantId) => {
    try { await need().licences.follow(await subscriptionOf(tenantId)); } catch (error) { console.warn("[Windows app] kept what we knew:", error.message); }
  }
};
