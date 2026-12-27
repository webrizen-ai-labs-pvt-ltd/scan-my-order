/**
 * The Windows edition, Scan My Order OS. Licences and the setup file are on its own server; this side only
 * knows who has paid. That server asks us with a signed question, so the two share no secret.
 */
const { createPublicKey, verify } = require("node:crypto");
const { getPrismaClient } = require("../../lib/prisma");
const { signJwt, verifyJwt } = require("../../lib/jwt");
const { createHttpError } = require("../../middleware/error-handler");
const { getEntitlements } = require("../billing/entitlements-service");

const OS_CLOUD = (process.env.OS_CLOUD_URL || "https://smo-os-cloud.onrender.com").replace(/\/+$/, "");
// Public half of the key that signs every licence
const OS_KEY = process.env.OS_PUBLIC_KEY || "MCowBQYDK2VwAyEAv4nplZbuvZbio+aoWTtdZU9BVc5mN8YhDqkfcfd2DJE=";
const PURPOSE = "windows-app";
const QUESTION_MINUTES = 5;

/** Who this brand is to the Windows edition. A free trial is not a paid subscription. */
async function subscriptionOf(tenantId) {
  const tenant = await getPrismaClient().tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, status: true } });
  if (!tenant) return { tenantId, name: "", paid: false, plan: null, features: [], maxStores: 1, paidUntil: null };
  const ent = await getEntitlements(tenantId);
  // No plan means that no plans are set up at all, which must not hand out licences
  const paid = tenant.status === "ACTIVE" && Boolean(ent.plan) && !ent.isTrial && ["ACTIVE", "GRACE"].includes(ent.state);
  return { tenantId, name: tenant.name, paid, plan: ent.plan?.name || null, features: ent.features, maxStores: ent.maxStores, paidUntil: ent.periodEnd };
}

/** Answers the licence server only */
async function answer(question) {
  let asked = null;
  try {
    const [body, signature] = String(question).split(".").map((part) => Buffer.from(part, "base64url"));
    const key = createPublicKey({ key: Buffer.from(OS_KEY, "base64"), format: "der", type: "spki" });
    if (verify(null, Buffer.concat([Buffer.from("SMO-ASK-V1\0"), body]), key, signature)) asked = JSON.parse(body);
  } catch { /* not a question of ours */ }
  if (!asked || !(Math.abs(Date.now() - asked.at) < QUESTION_MINUTES * 60000)) throw createHttpError(403, "Not allowed");
  if (asked.tenantId) return subscriptionOf(String(asked.tenantId));
  let ticket;
  try { ticket = verifyJwt(asked.ticket); } catch { throw createHttpError(401, "Invalid or expired ticket"); }
  if (ticket.purpose !== PURPOSE || !ticket.tenantId) throw createHttpError(401, "Invalid or expired ticket");
  return subscriptionOf(ticket.tenantId);
}

async function call(path, options) {
  let reply, json;
  try {
    // Its server may be asleep and needs up to a minute to wake
    reply = await fetch(`${OS_CLOUD}${path}`, { signal: AbortSignal.timeout(75000), ...options });
    json = await reply.json();
  } catch {
    throw createHttpError(503, "Our download server isn't answering. Try again in a minute.", { code: "OFFLINE" });
  }
  if (!reply.ok) throw createHttpError(reply.status >= 500 ? 503 : reply.status, json?.error || "Our download server had a problem. Try again in a minute.", { code: json?.code });
  return json;
}
const forTenant = (what, tenantId, more = {}) => call(`/v1/customer/${what}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ ...more, ticket: signJwt({ tenantId, purpose: PURPOSE }, { expiresIn: "3m" }) })
});

let app = { at: 0, value: null };
/** Version, size and what's new, for everyone. Kept ten minutes, and longer when the server doesn't answer. */
async function appInfo() {
  if (Date.now() - app.at < 10 * 60000 && app.value) return app.value;
  try { app = { at: Date.now(), value: (await call("/v1/app")).app }; } catch (error) { if (!app.value) throw error; }
  return app.value;
}

module.exports = {
  answer,
  appInfo,
  status: (tenantId) => forTenant("status", tenantId),
  code: (tenantId, replace) => forTenant("code", tenantId, { replace }),
  download: (tenantId) => forTenant("download", tenantId)
};
