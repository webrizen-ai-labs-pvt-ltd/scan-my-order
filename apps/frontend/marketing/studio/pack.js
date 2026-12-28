// Makes the light shapes for the website: builds everything at full detail, then removes every
// triangle whose loss moves the surface by less than can be seen. Run by pack.mjs.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { Builder } from '../src/restaurant/kit.js';
import { buildRestaurant } from '../src/restaurant/scene.js';
import { pack } from '../src/restaurant/shapes.js';
import { bakeTextures } from '../src/restaurant/textures.js';

await MeshoptSimplifier.ready;
bakeTextures(new THREE.WebGLRenderer(), 16);
/** How far a surface may move, in metres */
const LOSS = { face: 0.0003, skin: 0.0004, hair: 0.0013, thread: 0.0012, seam: 0.0012, lace: 0.0008, metal: 0.0005, boot: 0.0008, sole: 0.0009, sock: 0.0011, top: 0.0009, bottom: 0.001, sleeve: 0.0009, tied: 0.0011, hat: 0.0008, inner: 0.001, frame: 0.0004, lens: 0.0004, clear: 0.0004, curtain: 0.0015, leaf: 0.0012, leafLight: 0.0012 };
const list = [], stats = {};
/** Joins corners that are the same point, so that the triangles around them can be merged */
function joined(index, position, normal, uv) {
  const seen = new Map(), out = new Uint32Array(index.length);
  index.forEach((v, i) => {
    const key = [0, 1, 2].map((k) => `${Math.round(position[v * 3 + k] * 2e5)},${Math.round(normal[v * 3 + k] * 60)}`).join() + (uv ? `,${Math.round(uv[v * 2] * 64)},${Math.round(uv[v * 2 + 1] * 64)}` : '');
    if (!seen.has(key)) seen.set(key, v);
    out[i] = seen.get(key);
  });
  return out;
}
Builder.onShape = (name, g) => {
  const n = g.attributes.position.count, position = g.attributes.position.array, normal = g.attributes.normal.array, hair = name === 'hair', index = joined(g.index.array, position, normal, hair && g.attributes.uv.array);
  const looks = new Float32Array(n * 3); looks.set(normal);
  const loss = (LOSS[name] ?? 0.0006) * window.detail;
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, looks, 3, [0.12, 0.12, 0.12].map((w) => w * loss * 6), null, 0, loss, ['ErrorAbsolute', 'Prune']);
  const map = new Int32Array(n).fill(-1), from = [], tri = new Uint32Array(kept.length);
  kept.forEach((v, i) => { if (map[v] < 0) { map[v] = from.length; from.push(v); } tri[i] = map[v]; });
  const pick = (array, size) => { const a = new Float32Array(from.length * size); from.forEach((v, i) => { for (let k = 0; k < size; k++) a[i * size + k] = array[v * size + k]; }); return a; };
  list.push({ name, position: pick(position, 3), normal: pick(normal, 3), aPart: pick(g.attributes.aPart.array, 2), uv: hair ? pick(g.attributes.uv.array, 2) : null, index: tri });
  const s = (stats[name] ??= [0, 0, 0]); s[0]++; s[1] += index.length / 3; s[2] += kept.length / 3;
};
window.make = async (detail) => {
  window.detail = detail;
  list.length = 0; for (const k in stats) delete stats[k];
  buildRestaurant({ logo: new THREE.Texture(), floorMaterial: new THREE.MeshBasicMaterial() });
  const data = pack(list), small = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const text = Array.from({ length: Math.ceil(small.length / 30000) }, (_, i) => String.fromCharCode(...small.subarray(i * 30000, i * 30000 + 30000))).join('');
  return { file: btoa(text), shapes: list.length, before: Object.values(stats).reduce((s, x) => s + x[1], 0), after: Object.values(stats).reduce((s, x) => s + x[2], 0), size: small.length, most: Object.entries(stats).sort((a, b) => b[1][2] - a[1][2]).slice(0, 14).map(([k, v]) => `${k} x${v[0]}: ${Math.round(v[1])} > ${Math.round(v[2])}`) };
};
document.title = 'ready';
