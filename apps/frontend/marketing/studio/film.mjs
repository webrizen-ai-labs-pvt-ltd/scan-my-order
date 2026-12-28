// Films the landing page's walk. Start the studio first (vite, root = this folder), then:
//   node film.mjs <studio url> <output folder> <wide|tall> [only this stop or move, e.g. rest-1 or move-0]
// Finished files are kept, so it can be stopped and started again; delete a file to film it anew.
// Needs Edge or Chrome and ffmpeg. Moves become packs of pictures, stops become short looping videos.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [, , url, out, shape, only] = process.argv;
const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const [W, H] = shape === 'wide' ? [1600, 900] : [720, 1280];
const FRAMES = shape === 'wide' ? [48, 36, 28, 44, 44, 40, 44] : [34, 26, 20, 32, 32, 28, 32];
const FPS = 20, LOOP = 90, BLEND = 16, SAMPLES = 14, PORT = shape === 'wide' ? 9471 : 9472;
const dir = path.join(out, shape);
fs.mkdirSync(dir, { recursive: true });

const has = (name) => fs.existsSync(path.join(dir, name));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(BROWSER, ['--headless=new', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(os.tmpdir(), `smo-film-${shape}`)}`, 'about:blank']);
let page;
for (let i = 0; i < 60 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page'); } catch { /* not up yet */ } await wait(300); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let n = 0;
const waiting = {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting[d.id]?.(d.result ?? d); };
const send = (method, params = {}) => new Promise((r) => { waiting[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
const run = async (code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
await send('Page.navigate', { url: `${url}?w=${W}&h=${H}` });
for (let i = 0; i < 300 && !(await run('!!window.studio')); i++) await wait(500);
const count = await run('studio.STOPS.length');
await run(`window.take = (v) => { studio.grade(...v.look2); studio.finish.uniforms.grain.value = 0; studio.shoot({ ...v, samples: ${SAMPLES}, shutter: 1 / 60 }); }; 0`);
const bytes = (dataUrl) => Buffer.from(dataUrl.split(',')[1], 'base64');
const began = Date.now(), log = (...a) => console.log(`${Math.round((Date.now() - began) / 1000)}s`, ...a);

for (let i = 0; i < count; i++) {
  if ((!only || only === `rest-${i}`) && !has(`rest-${i}.mp4`)) {
    const video = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-crf', '25', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', '-f', 'mp4', path.join(dir, `rest-${i}.part`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    await run('window.first = []; window.mixer = document.createElement("canvas"); mixer.width = studio.canvas.width; mixer.height = studio.canvas.height; 0');
    for (let j = 0; j < LOOP + BLEND; j++) {
      // The end melts into the beginning, so the loop has no jump
      const shot = await run(`(async () => { const t = studio.CLOCK[${i}] + ${j} / ${FPS}; take({ ...studio.rest(${i}, '${shape}'), time: t }); const j = ${j};
        if (j < ${BLEND}) { first.push(await createImageBitmap(studio.canvas)); return j === 0 ? studio.canvas.toDataURL('image/webp', 0.8) : ''; }
        if (j < ${LOOP}) return studio.canvas.toDataURL('image/jpeg', 0.96);
        const x = mixer.getContext('2d'), k = j - ${LOOP}; x.globalAlpha = 1; x.drawImage(studio.canvas, 0, 0); x.globalAlpha = (k + 1) / (${BLEND} + 1); x.drawImage(first[k], 0, 0); return mixer.toDataURL('image/jpeg', 0.96); })()`);
      if (j === 0) fs.writeFileSync(path.join(dir, `still-${i}.webp`), bytes(shot));
      else if (shot && !video.stdin.write(bytes(shot))) await new Promise((r) => { video.stdin.once('drain', r); });
    }
    video.stdin.end();
    await new Promise((r) => { video.on('close', r); });
    fs.renameSync(path.join(dir, `rest-${i}.part`), path.join(dir, `rest-${i}.mp4`));
    log(`rest-${i}`, `${Math.round(fs.statSync(path.join(dir, `rest-${i}.mp4`)).size / 1024)} KB`);
  }
  if (i < count - 1 && (!only || only === `move-${i}`) && !has(`move-${i}.bin`)) {
    const list = [];
    for (let j = 0; j < FRAMES[i]; j++) list.push(bytes(await run(`take(studio.travel(${i}, ${j / (FRAMES[i] - 1)}, '${shape}')); studio.canvas.toDataURL('image/webp', 0.62)`)));
    // One file per move: how many pictures, how long each is, then the pictures
    const head = Buffer.alloc(4 + list.length * 4);
    head.writeUInt32LE(list.length, 0);
    list.forEach((b, k) => head.writeUInt32LE(b.length, 4 + k * 4));
    fs.writeFileSync(path.join(dir, `move-${i}.bin`), Buffer.concat([head, ...list]));
    log(`move-${i}`, `${list.length} pictures, ${Math.round(list.reduce((s, b) => s + b.length, 0) / 1024)} KB`);
  }
}
edge.kill();
log('finished');
process.exit();
