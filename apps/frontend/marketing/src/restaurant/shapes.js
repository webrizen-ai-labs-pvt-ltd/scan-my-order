import * as THREE from 'three';

/*
 * The finished shapes of the restaurant, made light in the studio (studio/pack.html) and kept in one
 * small file. Numbers of one kind lie together, each as the step from the one before, so the file
 * squeezes well: positions, normals, part marks, hair directions, then the triangles.
 */
const PARTS = [['position', 3, 2], ['normal', 2, 2], ['aPart', 2, 1], ['uv', 2, 1], ['index', 1, 4]]; // name, numbers per point, bytes per number

export function pack(list) {
  const out = PARTS.map(([, , bytes]) => Array.from({ length: bytes }, () => []));
  const put = (part, v) => { for (let b = 0; b < PARTS[part][2]; b++) out[part][b].push((v >>> (b * 8)) & 255); };
  const zig = (v) => (v << 1) ^ (v >> 31);
  const steps = (part, values, size) => { for (let a = 0; a < size; a++) { let before = 0; for (let i = a; i < values.length; i += size) { const s = zig(values[i] - before); put(part, PARTS[part][2] === 1 ? s & 511 : s); before = values[i]; } } };
  const head = list.map(({ name, position, normal, aPart, uv, index }) => {
    const n = position.length / 3, low = [0, 1, 2].map((a) => { let v = Infinity; for (let i = a; i < position.length; i += 3) v = Math.min(v, position[i]); return v; });
    let span = 0;
    position.forEach((v, i) => { span = Math.max(span, v - low[i % 3]); });
    steps(0, position.map((v, i) => Math.round(((v - low[i % 3]) / span) * 32767)), 3);
    const oct = [];
    for (let i = 0; i < n; i++) {
      let [x, y, z] = [normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]]; const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; z /= s;
      if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
      oct.push(Math.round((x * 0.5 + 0.5) * 1023), Math.round((y * 0.5 + 0.5) * 1023));
    }
    steps(1, oct, 2);
    for (let i = 0; i < n; i++) out[2][0].push(Math.round(aPart[i * 2] * 255));
    for (let i = 0; i < n; i++) out[2][0].push(aPart[i * 2 + 1]);
    if (uv) for (let i = 0; i < n * 2; i++) out[3][0].push(Math.round(Math.min(Math.max(uv[(i % n) * 2 + (i < n ? 0 : 1)], 0), 1) * 255));
    let high = 0;
    for (const v of index) { put(4, high - v); if (v === high) high++; }
    return [name, n, index.length, uv ? 1 : 0, ...low.map((v) => +v.toFixed(6)), +span.toFixed(6)];
  });
  const json = new TextEncoder().encode(JSON.stringify(head)), streams = out.flat(), all = new Uint8Array(4 + json.length + streams.reduce((s, x) => s + x.length, 0));
  new DataView(all.buffer).setUint32(0, json.length, true);
  all.set(json, 4);
  let at = 4 + json.length;
  for (const s of streams) { all.set(s, at); at += s.length; }
  return all;
}

/** Hands the shapes back in the order the builder asks for them */
export function unpack(data) {
  const length = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
  const total = (f) => head.reduce((s, h) => s + f(h), 0), sizes = [total((h) => h[1] * 3), total((h) => h[1] * 2), total((h) => h[1] * 2), total((h) => (h[3] ? h[1] * 2 : 0)), total((h) => h[2])];
  let start = 4 + length;
  const parts = PARTS.map(([, , bytes], p) => { const planes = Array.from({ length: bytes }, () => { const s = new Uint8Array(data, start, sizes[p]); start += sizes[p]; return s; }); return { planes, at: 0 }; });
  const get = (p) => { const s = parts[p]; let v = 0; for (let b = 0; b < s.planes.length; b++) v |= s.planes[b][s.at] << (b * 8); s.at++; return v; };
  const zag = (v) => (v >>> 1) ^ -(v & 1);
  let turn = 0;
  return {
    next(name) {
      const h = head[turn++];
      if (!h || h[0] !== name) throw new Error(`The shapes file is out of date: wanted ${name}, found ${h?.[0]}`);
      const [, n, triangles, hair, lx, ly, lz, span] = h, low = [lx, ly, lz], g = new THREE.BufferGeometry();
      const position = new Float32Array(n * 3), normal = new Int16Array(n * 4), mark = new Float32Array(n * 2);
      for (let a = 0; a < 3; a++) { let v = 0; for (let i = 0; i < n; i++) { v += zag(get(0)); position[i * 3 + a] = low[a] + (v / 32767) * span; } }
      const oct = [new Int16Array(n), new Int16Array(n)];
      for (const o of oct) { let v = 0; for (let i = 0; i < n; i++) { v += zag(get(1)); o[i] = v; } }
      for (let i = 0; i < n; i++) {
        let x = (oct[0][i] / 1023) * 2 - 1, y = (oct[1][i] / 1023) * 2 - 1; const z = 1 - Math.abs(x) - Math.abs(y);
        if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
        const s = 32767 / Math.hypot(x, y, z);
        normal[i * 4] = x * s; normal[i * 4 + 1] = y * s; normal[i * 4 + 2] = z * s;
      }
      for (let i = 0; i < n; i++) mark[i * 2] = get(2) / 255;
      for (let i = 0; i < n; i++) mark[i * 2 + 1] = get(2);
      g.setAttribute('position', new THREE.BufferAttribute(position, 3));
      const along = new THREE.InterleavedBuffer(normal, 4);
      g.setAttribute('normal', new THREE.InterleavedBufferAttribute(along, 3, 0, true));
      g.setAttribute('aPart', new THREE.BufferAttribute(mark, 2));
      if (hair) { const uv = new Uint8Array(n * 2); for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) uv[i * 2 + k] = get(3); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true)); }
      const index = n > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles);
      let high = 0;
      for (let i = 0; i < triangles; i++) { const v = high - get(4); index[i] = v; if (v === high) high++; }
      g.setIndex(new THREE.BufferAttribute(index, 1));
      return g;
    },
    left: () => head.length - turn,
  };
}

/** Downloads the file, unsqueezed by the browser itself */
export async function loadShapes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('no shapes');
  return unpack(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
