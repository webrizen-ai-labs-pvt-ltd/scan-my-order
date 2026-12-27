const { createHash, randomInt, randomUUID } = require("node:crypto");
const { signPaper, peekRequest, openPaper, openRequest, keyId } = require("./papers");
const { cleanFeatureKeys } = require("@smo/shared/plans");

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
const hash = (code) => createHash("sha256").update(String(code).toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");
class Refused extends Error { constructor(message, code, status = 400) { super(message); this.code = code; this.status = status; } }

const FILE_DAYS = 3; // a request carried by USB may take a while
const WRONG_CODE = "That licence code is not right, or it was used on another PC. Check it, or ask us for a new one.";

const REPLACEMENTS = 2; // times a year a customer may give up a broken PC without us
const GRACE_DAYS = 7; // as on the PC

function openLicences({ db, keys }) {
  const note = (q, id, what, detail = null) => q("INSERT INTO windows_app.events (licence_id, what, detail) VALUES ($1, $2, $3)", [id, what, detail]);
  const paper = (l, more = {}) => signPaper("LICENCE", {
    v: 1, licenceId: l.id, name: l.name, plan: l.plan, features: l.features, maxStores: l.max_stores, link: l.link, deviceKey: keyId(l.device_key), issuedAt: Date.now(),
    paidUntil: l.paid_until ? l.paid_until.getTime() : null, stoppedAt: l.stopped_at ? l.stopped_at.getTime() : null, ...more
  }, keys);
  async function once(q, request, type, maxAgeMs) {
    if (request.type !== type) throw new Refused("This request is for something else.", "WRONG_REQUEST");
    if (Math.abs(Date.now() - Date.parse(request.at)) > maxAgeMs) throw new Refused("The clock of this PC is wrong, or the file is too old. Set the right date and time, then try again.", "OLD_REQUEST");
    if (!(await q("INSERT INTO windows_app.used_requests (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [String(request.id).slice(0, 60)])).length) throw new Refused("This request was used already. Try again.", "USED_REQUEST");
  }
  /** Finds the licence a request is about, and proves it comes from the PC that holds it */
  async function prove(q, text, type, maxAgeMs = 15 * 60000) {
    const [l] = await q("SELECT * FROM windows_app.licences WHERE id = $1 FOR UPDATE", [String(peekRequest(text)?.licenceId || "")]);
    const request = l?.device_key && openRequest(text, l.device_key);
    if (!request) throw new Refused("This licence is not active on this PC any more. Enter its new code, or contact us.", "NOT_THIS_PC", 403);
    await once(q, request, type, maxAgeMs);
    return { l, request };
  }
  async function freeLink(q, name) {
    const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "restaurant";
    let link = base;
    while ((await q("SELECT 1 FROM windows_app.licences WHERE link = $1", [link])).length) link = `${base}-${randomInt(1000, 9999)}`;
    return link;
  }
  /** The subscription decides the plan and the end. Not paid any more: it ends now, and the PC's own 7 days start. */
  const follow = (q, who) => q(`UPDATE windows_app.licences SET plan = $2, features = $3, max_stores = $4, paid_until = CASE WHEN $5 THEN $6::timestamptz ELSE LEAST(COALESCE(paid_until, now()), now()) END WHERE tenant_id = $1`,
    [who.tenantId, String(who.plan || "Standard").slice(0, 40), JSON.stringify(cleanFeatureKeys(who.features || [])), Math.min(50, Math.max(1, Number(who.maxStores) || 50)), Boolean(who.paid), who.paidUntil || null]);
  const seen = (q, id, version) => q("UPDATE windows_app.licences SET last_check = now(), app_version = $2 WHERE id = $1", [id, String(version || "").slice(0, 20)]);

  return {
    Refused,
    activate: ({ code, publicKey, request: text }) => db.all(async (q) => {
      const request = openRequest(text, publicKey);
      if (!request) throw new Refused("This request is not valid.", "BAD_REQUEST");
      await once(q, request, "activate", 24 * 3600000);
      const [l] = await q("SELECT * FROM windows_app.licences WHERE code_hash = $1 FOR UPDATE", [hash(code)]);
      if (!l) throw new Refused(WRONG_CODE, "WRONG_CODE");
      // A lost reply: the same PC may use its code again
      if (l.device_key && l.device_key !== publicKey) throw new Refused(WRONG_CODE, "WRONG_CODE");
      if (l.stopped_at) throw new Refused("This licence was stopped. Please contact us.", "STOPPED");
      const [now] = await q("UPDATE windows_app.licences SET device_key = $2, device_name = $3 WHERE id = $1 RETURNING *", [l.id, publicKey, String(request.pc || "").slice(0, 60)]);
      await seen(q, l.id, request.version);
      await note(q, l.id, "Activated", now.device_name);
      return { licence: paper(now) };
    }),
    /** `refresh(tenantId)` asks whether the subscription is still paid, before the new paper is signed */
    renew: async (text, byFile = false, refresh = async () => {}) => {
      const { l } = await db.all(async (q) => {
        const proven = await prove(q, text, "renew", byFile ? FILE_DAYS * 86400000 : undefined);
        await seen(q, proven.l.id, proven.request.version);
        if (byFile) await note(q, proven.l.id, "Renewed by file");
        return proven;
      });
      if (!l.tenant_id) return { licence: paper(l), name: l.name };
      await refresh(l.tenant_id);
      const [now] = await db.q("SELECT * FROM windows_app.licences WHERE id = $1 AND device_key = $2", [l.id, l.device_key]);
      if (!now) throw new Refused("This licence is not active on this PC any more. Enter its new code, or contact us.", "NOT_THIS_PC", 403);
      return { licence: paper(now), name: now.name };
    },
    move: (text) => db.all(async (q) => {
      const { l } = await prove(q, text, "move");
      if (l.stopped_at) throw new Refused("This licence was stopped. Please contact us.", "STOPPED");
      const code = newCode();
      const goodbye = paper(l, { stoppedAt: Date.now(), moved: true });
      await q("UPDATE windows_app.licences SET device_key = NULL, device_name = NULL, code_hash = $2 WHERE id = $1", [l.id, hash(code)]);
      await note(q, l.id, "Moved off its PC", l.device_name);
      return { licence: goodbye, code };
    }),
    /** For the relay: who is calling, if they may */
    tunnel: (text) => db.all(async (q) => { const { l } = await prove(q, text, "tunnel"); if (l.stopped_at) throw new Refused("This licence was stopped.", "STOPPED"); return l; }),
    byLink: async (link) => (await db.q("SELECT id, name, link, stopped_at FROM windows_app.licences WHERE link = $1", [link]))[0] || null,

    // Customers with a subscription
    ofTenant: async (tenantId) => {
      const [l] = await db.q("SELECT id, device_key IS NOT NULL AS active, device_name AS pc, last_check, stopped_at IS NOT NULL AS stopped FROM windows_app.licences WHERE tenant_id = $1", [tenantId]);
      return l || null;
    },
    /** A new code each time, because we only keep a hash. It replaces the one before. */
    codeFor: (who, replace) => db.all(async (q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext($1))", [`tenant ${who.tenantId}`]);
      let [l] = await q("SELECT * FROM windows_app.licences WHERE tenant_id = $1 FOR UPDATE", [who.tenantId]);
      const code = newCode();
      if (!l) {
        const id = `L-${randomUUID().slice(0, 8).toUpperCase()}`;
        [l] = await q("INSERT INTO windows_app.licences (id, name, link, code_hash, tenant_id) VALUES ($1,$2,$3,$4,$5) RETURNING *", [id, who.name.slice(0, 80), await freeLink(q, who.name), hash(code), who.tenantId]);
        await note(q, id, "Created by the customer");
      } else {
        if (l.stopped_at) throw new Refused("This licence was stopped. Please contact us.", "STOPPED", 403);
        if (l.device_key) {
          if (!replace) throw new Refused(`Your licence is in use on ${l.device_name || "another PC"}.`, "IN_USE", 409);
          const [{ n }] = await q("SELECT count(*)::int AS n FROM windows_app.events WHERE licence_id = $1 AND what = 'Taken off its PC by the customer' AND at > now() - interval '1 year'", [l.id]);
          if (n >= REPLACEMENTS) throw new Refused("You changed the PC twice this year already. Please contact us and we will help.", "TOO_OFTEN", 409);
          await note(q, l.id, "Taken off its PC by the customer", l.device_name);
        }
        await q("UPDATE windows_app.licences SET code_hash = $2, device_key = NULL, device_name = NULL WHERE id = $1", [l.id, hash(code)]);
        await note(q, l.id, "New code for the customer");
      }
      await follow(q, who);
      return { code };
    }),
    follow: (who) => follow(db.q, who),
    noteFor: async (tenantId, what) => { const [l] = await db.q("SELECT id FROM windows_app.licences WHERE tenant_id = $1", [tenantId]); if (l) await note(db.q, l.id, what); },
    mayUpdate: (text) => db.all(async (q) => {
      const { l } = await prove(q, text, "update");
      if (l.stopped_at || (l.paid_until && Date.now() > l.paid_until.getTime() + GRACE_DAYS * 86400000)) throw new Refused("Updates need an active licence.", "NOT_PAID", 402);
    }),

    // Our own team
    list: () => db.q("SELECT id, name, contact, plan, features, max_stores, link, paid_until, stopped_at, device_name, app_version, last_check, created_at, tenant_id IS NOT NULL AS by_subscription, device_key IS NOT NULL AS active FROM windows_app.licences ORDER BY created_at DESC"),
    history: (id) => db.q("SELECT at, what, detail FROM windows_app.events WHERE licence_id = $1 ORDER BY id DESC LIMIT 100", [id]),
    create: (input) => db.all(async (q) => {
      const c = clean(input);
      const code = newCode(), id = `L-${randomUUID().slice(0, 8).toUpperCase()}`;
      const link = await freeLink(q, c.name);
      await q("INSERT INTO windows_app.licences (id, name, contact, plan, features, max_stores, link, paid_until, code_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [id, c.name, c.contact, c.plan, c.features && JSON.stringify(c.features), c.maxStores, link, c.paidUntil, hash(code)]);
      await note(q, id, "Created");
      return { id, code };
    }),
    change: (id, input) => db.all(async (q) => {
      const c = clean(input);
      const done = await q("UPDATE windows_app.licences SET name=$2, contact=$3, plan=$4, features=$5, max_stores=$6, paid_until=$7 WHERE id=$1 RETURNING id", [id, c.name, c.contact, c.plan, c.features && JSON.stringify(c.features), c.maxStores, c.paidUntil]);
      if (!done.length) throw new Refused("Licence not found", "NOT_FOUND", 404);
      await note(q, id, "Changed", `${c.plan}, ${c.maxStores} store${c.maxStores > 1 ? "s" : ""}, ${c.paidUntil ? `until ${c.paidUntil.toISOString().slice(0, 10)}` : "no end date"}`);
    }),
    setStopped: (id, stopped) => db.all(async (q) => { await q("UPDATE windows_app.licences SET stopped_at = $2 WHERE id = $1", [id, stopped ? new Date() : null]); await note(q, id, stopped ? "Stopped" : "Started again"); }),
    /** The PC broke, so it can't move the licence itself. The old PC gets no more renewals. */
    newCode: (id) => db.all(async (q) => {
      const code = newCode();
      if (!(await q("UPDATE windows_app.licences SET code_hash=$2, device_key=NULL, device_name=NULL WHERE id=$1 RETURNING id", [id, hash(code)])).length) throw new Refused("Licence not found", "NOT_FOUND", 404);
      await note(q, id, "New code made");
      return { code };
    }),

    latestUpdate: async () => (await db.q("SELECT paper FROM windows_app.updates WHERE live ORDER BY string_to_array(version, '.')::int[] DESC LIMIT 1"))[0]?.paper || null,
    /** What customers can download now */
    latestRelease: async () => { const text = (await db.q("SELECT paper FROM windows_app.updates WHERE live ORDER BY string_to_array(version, '.')::int[] DESC LIMIT 1"))[0]?.paper; return text ? JSON.parse(Buffer.from(text.split(".")[0], "base64url")) : null; },
    addUpdate: async (input) => {
      const u = { version: String(input.version || ""), url: String(input.url || ""), size: Number(input.size), sha512: String(input.sha512 || "").toLowerCase(), notes: (Array.isArray(input.notes) ? input.notes : []).map((n) => String(n).trim().slice(0, 200)).filter(Boolean).slice(0, 10) };
      if (!/^\d+\.\d+\.\d+$/.test(u.version) || !/^https:\/\//.test(u.url) || !(u.size > 0) || !/^[0-9a-f]{128}$/.test(u.sha512)) throw new Refused("Fill in the version (1.2.3), an https link, the size in bytes and the SHA-512", "BAD_INPUT");
      const signed = signPaper("UPDATE", { v: 1, ...u }, keys);
      await db.q("INSERT INTO windows_app.updates (version, paper) VALUES ($1, $2) ON CONFLICT (version) DO UPDATE SET paper = $2, live = true, at = now()", [u.version, signed]);
    },
    stopUpdate: (version) => db.q("UPDATE windows_app.updates SET live = false WHERE version = $1", [version]),
    updates: async (pub) => (await db.q("SELECT version, paper, at, live FROM windows_app.updates ORDER BY at DESC LIMIT 20")).map(({ paper: p, ...u }) => ({ ...u, ...openPaper("UPDATE", p, pub) })),
    tidy: () => db.q("DELETE FROM windows_app.used_requests WHERE at < now() - interval '8 days'")
  };
}

function clean(input = {}) {
  const name = String(input.name || "").trim().slice(0, 80);
  if (!name) throw new Refused("Enter the restaurant's name", "BAD_INPUT");
  const maxStores = Number(input.maxStores || 1);
  if (!Number.isInteger(maxStores) || maxStores < 1 || maxStores > 50) throw new Refused("Stores must be 1 to 50", "BAD_INPUT");
  const paidUntil = input.paidUntil ? new Date(input.paidUntil) : null;
  if (paidUntil && Number.isNaN(paidUntil.getTime())) throw new Refused("That end date is not a date", "BAD_INPUT");
  return { name, contact: String(input.contact || "").trim().slice(0, 120) || null, plan: String(input.plan || "Standard").trim().slice(0, 40) || "Standard", features: Array.isArray(input.features) ? cleanFeatureKeys(input.features) : null, maxStores, paidUntil };
}

module.exports = { openLicences, Refused };
