// Writes src/assets/restaurant.bin, the shapes the website loads. Run it after changing any shape:
//   (start the studio first)  node studio/pack.mjs [studio url] [loss, 1 = normal, more = lighter]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] || 'http://localhost:5374/', loss = Number(process.argv[3]) || 1, PORT = 9473;
const out = process.argv[4] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/assets/restaurant.bin');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--ignore-gpu-blocklist', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(os.tmpdir(), 'smo-pack')}`, 'about:blank']);
let page;
for (let i = 0; i < 60 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page'); } catch { /* not up yet */ } await wait(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let n = 0;
const waiting = {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting[d.id]?.(d.result ?? d); };
const run = (expression) => new Promise((r) => { waiting[++n] = r; ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
waiting[++n] = () => {}; ws.send(JSON.stringify({ id: n, method: 'Page.navigate', params: { url: `${url}pack.html` } }));
for (let i = 0; i < 120 && !(await run('typeof window.make === "function"')).result?.value; i++) await wait(300);
const r = await run(`make(${loss})`);
edge.kill();
if (!r.result?.value) { console.error(r.exceptionDetails?.exception?.description); process.exit(1); }
const { file, ...facts } = r.result.value;
fs.writeFileSync(out, Buffer.from(file, 'base64'));
console.log(facts);
process.exit();
