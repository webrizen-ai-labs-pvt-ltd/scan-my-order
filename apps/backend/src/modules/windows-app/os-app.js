/**
 * Everything under /os: what restaurant PCs with the Windows edition call (/os/v1), their guests' menu
 * (/os/r/<restaurant>), our team's page (/os/admin) and renewing by file (/os/renew).
 */
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const { createHmac, hkdfSync, timingSafeEqual } = require("node:crypto");
const { PLAN_FEATURES } = require("@smo/shared/plans");
const { env } = require("../../config/env");
const service = require("./windows-app-service");

const { Refused } = service;
const MINUTES = 60000;
const TIDY_MS = 6 * 60 * MINUTES;
const MAX_BODY = 100 * 1024;
const PAGES = path.join(__dirname, "public");
const MENU = path.join(__dirname, "menu"); // built in the Windows app's repository: npm run build:os in apps/frontend/menu

let relay = null; // the open lines to the restaurants' PCs, from start()
let tidy = null;

const app = express();
app.disable("x-powered-by");

// Render's own proxies are in front of us, and Cloudflare writes who the visitor is; nobody can send that header themselves
app.use((req, _res, next) => {
  req.guestIp = (process.env.RENDER && req.headers["cf-connecting-ip"]) || req.ip;
  next();
});

function limiter(max, windowMs, keyOf = (req) => req.guestIp) {
  const seen = new Map();
  setInterval(() => { for (const [key, entry] of seen) if (entry.until < Date.now()) seen.delete(key); }, MINUTES).unref();
  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    let entry = seen.get(key);
    if (!entry || entry.until < now) seen.set(key, entry = { n: 0, until: now + windowMs });
    if (++entry.n > max) return res.status(429).set("Retry-After", String(Math.ceil((entry.until - now) / 1000))).json({ error: "Too many tries. Wait a few minutes and try again.", code: "TOO_MANY" });
    next();
  };
}
const json = express.json({ limit: "64kb" });
const run = (work) => async (req, res, next) => {
  try { res.set("Cache-Control", "no-store").json(await work(req, res) ?? { ok: true }); } catch (error) { next(error); }
};
const licences = () => service.need().licences;

app.get("/health", (_req, res) => res.set("Cache-Control", "no-store").json({ status: service.open() ? "ok" : "off" }));

// Restaurant PCs
app.post("/v1/activate", limiter(20, 15 * MINUTES), json, run((req) => licences().activate(req.body)));
app.post("/v1/renew", limiter(60, 15 * MINUTES), json, run((req) => licences().renew(req.body.request, false, service.refresh)));
app.post("/v1/renew-file", limiter(30, 15 * MINUTES), json, run((req) => licences().renew(req.body.request, true, service.refresh)));
app.post("/v1/move", limiter(10, 15 * MINUTES), json, run((req) => licences().move(req.body.request)));
app.get("/v1/updates/latest", limiter(60, 15 * MINUTES), run(async () => {
  const paper = await licences().latestUpdate();
  if (!paper) throw new Refused("No updates yet", "NO_UPDATE", 404);
  return { paper };
}));
app.post("/v1/updates/link", limiter(20, 15 * MINUTES), json, run((req) => service.updateLink(req.body.request)));

// Our team's page
const password = env.windowsApp.adminPassword || "";
const sessionKey = () => {
  const { keys } = service.need();
  if (password.length < 12) throw new Refused("Set OS_ADMIN_PASSWORD on the server first, 12 characters or more", "NO_PASSWORD", 503);
  return Buffer.from(hkdfSync("sha256", keys.ed, password, "smo-admin-session", 32));
};
const mac = (text) => createHmac("sha256", sessionKey()).update(String(text)).digest();
const ticket = (until) => `${until}.${mac(until).toString("hex")}`;
const setCookie = (res, value, seconds) => res.set("Set-Cookie", `smo_os_admin=${value}; Path=/os/admin; HttpOnly; SameSite=Strict; Max-Age=${seconds}${env.isDevelopment ? "" : "; Secure"}`);
const signedIn = (req, _res, next) => {
  try {
    const cookie = /(?:^|;\s*)smo_os_admin=([^;]+)/.exec(req.headers.cookie || "")?.[1] || "";
    const until = Number(cookie.split(".")[0]);
    const right = Buffer.from(ticket(until));
    const given = Buffer.from(cookie);
    if (!(until > Date.now()) || right.length !== given.length || !timingSafeEqual(right, given)) throw new Refused("Sign in first", "SIGN_IN", 401);
    if (req.method !== "GET" && req.headers["x-requested-by"] !== "smo-admin") throw new Refused("Not allowed", "NOT_ALLOWED", 403); // other websites can't add this header
    next();
  } catch (error) { next(error); }
};
app.post("/admin/api/sign-in", limiter(8, 15 * MINUTES), json, run((req, res) => {
  if (!timingSafeEqual(mac(req.body.password), mac(password))) throw new Refused("That password is not right", "WRONG", 401);
  setCookie(res, ticket(Date.now() + 12 * 60 * MINUTES), 12 * 3600);
}));
app.post("/admin/api/sign-out", run((_req, res) => { setCookie(res, "", 0); }));
app.use("/admin/api", signedIn, json);
app.get("/admin/api/licences", run(async () => ({
  features: PLAN_FEATURES.map(({ key, label }) => ({ key, label })),
  licences: (await licences().list()).map((l) => ({ ...l, online: Boolean(relay?.online(l.link)) }))
})));
app.post("/admin/api/licences", run((req) => licences().create(req.body)));
app.put("/admin/api/licences/:id", run((req) => licences().change(req.params.id, req.body)));
app.get("/admin/api/licences/:id/history", run((req) => licences().history(req.params.id)));
app.post("/admin/api/licences/:id/stop", run(async (req) => { await licences().setStopped(req.params.id, true); relay?.hangUp(req.params.id); }));
app.post("/admin/api/licences/:id/start", run((req) => licences().setStopped(req.params.id, false)));
app.post("/admin/api/licences/:id/new-code", run(async (req) => { const made = await licences().newCode(req.params.id); relay?.hangUp(req.params.id); return made; }));
app.get("/admin/api/updates", run(() => licences().updates(service.need().pub)));
app.post("/admin/api/updates", run((req) => licences().addUpdate(req.body)));
app.delete("/admin/api/updates/:version", run(async (req) => { await licences().stopUpdate(req.params.version); }));

const page = (name) => (_req, res) => res.set({
  "Cache-Control": "no-cache", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'"
}).sendFile(path.join(PAGES, name));
app.use("/static", express.static(PAGES, { index: false }));
app.get("/admin", page("admin.html"));
app.get("/renew", page("renew.html"));

// Guests: the menu app under each restaurant's own path, its data straight from the restaurant's PC
const guests = limiter(6000, 5 * MINUTES, (req) => `${req.params.link} ${req.guestIp}`); // a full restaurant can share one address
app.use("/r/:link/api", guests, express.raw({ type: () => true, limit: MAX_BODY }), (req, res, next) => {
  if (!/^[a-z0-9-]{1,60}$/.test(req.params.link)) return res.status(404).json({ success: false, error: { message: "Restaurant not found" } });
  if (!["GET", "POST"].includes(req.method)) return res.status(405).end();
  if (!relay) return next(new Refused("Ordering by phone is not ready. Please order with the staff.", "OFF", 503));
  relay.pass(req, res, req.params.link, `/api${req.url}`);
});
app.use("/menu-app", express.static(MENU, { index: false, setHeaders: (res, file) => res.set("Cache-Control", /[\\/]assets[\\/]/.test(file) ? "public, max-age=31536000, immutable" : "no-cache") }));
app.get(["/r/:link", "/r/:link/*"], (req, res, next) => {
  if (path.extname(req.path)) return next();
  const file = path.join(MENU, "index.html");
  if (!fs.existsSync(file)) return next(new Refused("The menu is being updated. Try again in a minute.", "NO_MENU", 503));
  res.set({ "Cache-Control": "no-cache", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin" }).sendFile(file);
});

app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof Refused) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error.type?.startsWith("entity.") || error.type === "encoding.unsupported") return res.status(error.status || 400).json({ error: "That request is too large or not readable", code: "BAD_REQUEST" });
  console.error("[Windows app]", error);
  res.status(500).json({ error: "Our server had a problem. Try again in a few minutes.", code: "SERVER" });
});

/** Takes the restaurants' lines. Whatever goes wrong here, the rest of the backend keeps running. */
function start(server) {
  const all = service.open();
  if (!all) return console.log("[Windows app] off");
  try {
    relay = require("./relay").openRelay({ licences: all.licences, server });
    tidy = setInterval(() => all.licences.tidy().catch((error) => console.warn("[Windows app] tidy:", error.message)), TIDY_MS);
    tidy.unref();
    console.log("[Windows app] ready");
  } catch (error) { console.error("[Windows app] guests can't order by phone:", error.message); }
}
/** Hangs up first: the PCs call again at once and reach the new server */
function hangUp() {
  clearInterval(tidy);
  relay?.close();
  relay = null;
}

module.exports = { app, start, hangUp };
