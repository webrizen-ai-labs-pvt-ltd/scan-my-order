/**
 * Joins a guest's phone to the restaurant's PC. Every PC keeps one line open to us; a guest's request to
 * /r/<restaurant>/api/... goes down that line and the PC's own answer comes back.
 *
 * Nothing is kept waiting here: if the PC can't answer, the guest is told so. Only the last menu is
 * remembered, so guests can still read it while the PC is off, with ordering paused.
 */
const { WebSocketServer } = require("ws");

const ANSWER_MS = 25000;
const MAX_BODY = 100 * 1024;
const MAX_REPLY = 8 * 1024 * 1024;
const MAX_SLOW = 4 * 1024 * 1024; // bytes a slow phone may leave waiting before it is let go
const KEEP_MENU_MS = 7 * 86400000;
const KEEP_ONE = 1024 * 1024; // bytes; menus are kept in the memory of a server that restaurants live on
const KEEP_ALL = 48 * 1024 * 1024;
const MENU = /^\/api\/public\/(resolve\/[^/]+(\/[^/?]+)?|stores\/[^/]+\/menu|brands\/[^/]+\/logo)$/;
const PASS_ON = ["content-type", "authorization", "accept", "user-agent", "x-session-id", "x-razorpay-signature", "accept-language"];
const OFFLINE = { success: false, error: { message: "The restaurant can't take orders on phones right now. Please order with the staff.", details: { code: "RESTAURANT_OFFLINE" } } };
// The PC may have saved the order before the line broke, so never say it failed
const UNSURE = { success: false, error: { message: "We couldn't confirm this. Check with the staff before trying again.", details: { code: "RESULT_UNKNOWN" } } };

function openRelay({ licences, server }) {
  const lines = new Map(); // link -> line
  const menus = new Map(); // link + address -> { body, type, at }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  server.on("upgrade", (req, socket, head) => { if (String(req.url).split("?")[0] !== "/os/v1/tunnel") return socket.destroy(); wss.handleUpgrade(req, socket, head, (ws) => greet(ws)); });

  function greet(ws) {
    const line = { ws, waiting: new Map(), next: 1, link: null, heard: Date.now() };
    const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
    line.send = send;
    const late = setTimeout(() => ws.close(), 15000);
    ws.on("error", () => ws.terminate());
    // Whatever a PC sends, nothing may escape from here: it would end the whole backend
    ws.on("message", (raw) => heard(raw).catch((error) => { console.warn("[Relay] line closed:", error.message); ws.terminate(); }));
    async function heard(raw) {
      line.heard = Date.now();
      let m;
      try { m = JSON.parse(raw); } catch { return ws.close(); }
      if (!m || typeof m !== "object") return ws.close();
      if (!line.link) {
        if (m.t !== "hello" || line.asked) return;
        line.asked = true;
        try {
          const l = await licences.tunnel(m.request);
          clearTimeout(late);
          if (ws.readyState !== 1) return;
          line.link = l.link;
          line.id = l.id;
          const old = lines.get(l.link);
          lines.set(l.link, line);
          old?.ws.close(); // the PC called again before we noticed its old line was dead
          send({ t: "welcome" });
        } catch (error) { send({ t: "refused", message: error.code ? error.message : "Try again later" }); if (!error.code) console.error("[Relay]", error); setTimeout(() => ws.close(), 500); }
        return;
      }
      if (m.t === "ping") return send({ t: "pong" });
      const w = line.waiting.get(m.id);
      if (!w) return;
      if (m.t === "head") w.head(m);
      else if (m.t === "data") w.data(Buffer.from(m.b || "", "base64"));
      else if (m.t === "end") { line.waiting.delete(m.id); w.end(); }
      else if (m.t === "fail") { line.waiting.delete(m.id); w.fail(); }
    }
    ws.on("close", () => {
      clearTimeout(late);
      if (lines.get(line.link) === line) lines.delete(line.link);
      for (const w of line.waiting.values()) w.fail();
      line.waiting.clear();
    });
  }
  const sweep = setInterval(() => {
    for (const l of lines.values()) if (Date.now() - l.heard > 60000) l.ws.terminate();
    for (const [k, m] of menus) if (Date.now() - m.at > KEEP_MENU_MS) menus.delete(k);
    let kept = [...menus.values()].reduce((sum, m) => sum + m.body.length, 0);
    for (const [k, m] of menus) { if (kept <= KEEP_ALL && menus.size <= 5000) break; menus.delete(k); kept -= m.body.length; } // the oldest first
  }, 15000);

  /** Express handler for /r/:link/api/*; `path` is what the PC should see */
  function pass(req, res, link, path) {
    const line = lines.get(link);
    const [address] = path.split("?");
    const isMenu = req.method === "GET" && MENU.test(address);
    const key = `${link} ${path}`;
    const offline = () => {
      if (res.headersSent) return res.destroy();
      const kept = isMenu && menus.get(key);
      if (kept) return res.status(200).set({ "Content-Type": kept.type, "Cache-Control": "no-store", "X-Restaurant": "offline" }).send(kept.body);
      res.status(503).set({ "Cache-Control": "no-store", "Retry-After": "10" }).json(OFFLINE);
    };
    if (!line) return offline();
    const id = line.next++;
    let parts = isMenu ? [] : null;
    let size = 0;
    let type = "application/json";
    let stream = false;
    const giveUp = setTimeout(() => { drop(); fail(); }, ANSWER_MS);
    const drop = () => { clearTimeout(giveUp); if (line.waiting.delete(id)) line.send({ t: "abort", id }); };
    // Nothing changed for a read, so it is simply offline. For anything else we don't know.
    const fail = () => { clearTimeout(giveUp); if (res.headersSent) return res.destroy(); return req.method === "GET" ? offline() : res.status(504).set("Cache-Control", "no-store").json(UNSURE); };
    line.waiting.set(id, {
      head(m) {
        clearTimeout(giveUp);
        type = m.headers?.["content-type"] || type;
        stream = type.startsWith("text/event-stream");
        // Never let a restaurant's PC put a page or script on our address
        if (!/^(application\/json|text\/event-stream|text\/plain|image\/(png|jpeg|webp|gif|avif))\b/.test(type)) { drop(); return res.status(502).json(OFFLINE); }
        if (m.status !== 200) parts = null;
        res.status(m.status).set({ ...m.headers, "X-Content-Type-Options": "nosniff", ...(stream && { "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" }) });
        if (stream) res.flushHeaders();
      },
      data(b) {
        size += b.length;
        if ((!stream && size > MAX_REPLY) || res.writableLength > MAX_SLOW) { drop(); return res.destroy(); }
        parts?.push(b);
        res.write(b);
      },
      end() { clearTimeout(giveUp); if (parts?.length && size <= KEEP_ONE) { menus.delete(key); menus.set(key, { body: Buffer.concat(parts), type, at: Date.now() }); } res.end(); },
      fail
    });
    res.on("close", () => { if (!res.writableFinished) drop(); });
    line.send({ t: "req", id, method: req.method, path, headers: Object.fromEntries(PASS_ON.filter((h) => req.headers[h]).map((h) => [h, req.headers[h]])), body: req.body?.length ? req.body.toString("base64") : undefined, from: req.guestIp });
  }

  return {
    pass, MAX_BODY,
    online: (link) => lines.has(link),
    hangUp: (licenceId) => { for (const l of lines.values()) if (l.id === licenceId) l.ws.close(); },
    close: () => { clearInterval(sweep); for (const l of lines.values()) l.ws.close(); wss.close(); }
  };
}
module.exports = { openRelay };
