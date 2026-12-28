import * as THREE from 'three';
import { Builder } from './kit.js';
import { surface } from './surfaces.js';
import { ball, block, both, clamp, crease, cut, egg, join, mix, sculpt, step, stick, sweep, touch } from './sculpt.js';
import { paintFace } from './faces.js';

/*
 * Vinyl-figure people: large heads, painted eyes, hair in thick locks, roomy clothes with visible
 * stitching, and chunky boots. Head shapes are in half-head units (U); everything else in metres.
 */
const U = 0.2, UPPER = 0.15, FORE = 0.135, HIP = 0.575, STAND = 0.5, HEAD_Y = 0.54;
const { abs, atan2, cos, hypot, max, min, sin, PI } = Math;
const rad = PI / 180, V = (x, y, z) => new THREE.Vector3(x, y, z);
const chance = (seed) => { let s = seed * 7919 + 13; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key).clone(); };

/* ---------- head ---------- */

const headShape = (x, y, z) => {
  x /= U; y /= U; z /= U;
  let d = egg(x, y - 0.1, z + 0.04, 1.0, 0.9, 0.94);
  d = join(d, egg(x, y + 0.34, z - 0.1, 0.84, 0.56, 0.76), 0.5);
  d = join(d, ball(abs(x) - 0.46, y + 0.42, z - 0.5, 0.28), 0.3); // cheeks
  d = join(d, ball(x, y + 0.76, z - 0.52, 0.13), 0.3); // chin
  d = cut(d, egg(abs(x) - 0.43, y + 0.1, z - 1.03, 0.25, 0.3, 0.14), 0.2); // eyes sit a little deeper
  d = join(d, egg(x, y + 0.3, z - 0.925, 0.05, 0.05, 0.06), 0.1); // nose
  let ear = egg(abs(x) - 1.0, y + 0.13, z + 0.06, 0.13, 0.26, 0.2);
  ear = cut(ear, egg(abs(x) - 1.1, y + 0.12, z - 0.06, 0.075, 0.16, 0.12), 0.06);
  d = join(d, ear, 0.07);
  d = join(d, stick(x, y, z, 0, -0.6, -0.06, 0, -0.86, -0.05, 0.25, 0.23), 0.16); // top of the neck; the rest stays with the body
  return d * U;
};
const SKULL = (x, y, z) => egg(x, y - 0.1, z + 0.04, 1.0, 0.92, 0.95);
/** A point on (r = 1) or above the head: az 0 is the face, 90 the person's left; el 90 is the crown */
let hat = 0; // hair under a hat starts at the hat's edge and lies flat until it leaves it
const on = (az, el, r = 1) => { if (hat && el > hat - 14) { r = min(r, 1.045); el = min(el, hat); } const a = az * rad, e = el * rad; return [sin(a) * cos(e) * r * U, (0.1 + sin(e) * 0.93 * r) * U, (-0.04 + cos(a) * cos(e) * 0.96 * r) * U]; };
const away = (p) => [p[0], max(p[1] - 0.02, -0.02) * 0.9, p[2] + 0.008];

/** One thick lock of hair: full in the middle, pointed at the end */
const lock = (b, points, width = 0.2, thick = 0.09, o = {}) => {
  const tip = o.blunt || 0;
  b.add('hair', sweep(points, (k) => width * U * (0.5 + 0.5 * step(0, 0.35, k)) * mix(Math.pow(1 - step(0.45, 1.02, k), 0.8), 1 - step(0.93, 1.03, k), tip),
    (k) => thick * U * (0.7 + 0.3 * step(0, 0.3, k)) * mix(Math.pow(1 - step(0.5, 1.04, k), 0.7), 1 - step(0.93, 1.03, k), tip), o.out || away, { steps: 22, sides: 16, ridges: 0.16 }));
};
/** From one place on the head to another, lifting off it a little, with the tip turned out by `flick` */
const comb = (b, [a0, e0], [a1, e1], { w = 0.2, t = 0.09, lift = 1.1, flick = 0.1, blunt = 0 } = {}) => {
  if (hat) { if (e1 > hat - 4) return; if (e0 > hat) a0 = a1; e0 = min(e0, hat); lift = min(lift, 1.1); }
  const list = [];
  for (let i = 0; i <= 4; i++) { const k = i / 4; list.push(on(mix(a0, a1, k), mix(e0, e1, step(0, 1, k) * 0.35 + k * 0.65), mix(1.03, lift, sin(k * PI * 0.75)) + (k > 0.8 ? flick : 0))); }
  lock(b, list, w, t, { blunt });
};
/** The hair close to the head, ending at the hairline */
const scalp = (b, thick = 0.07, o = {}) => b.add('hair', once(`scalp${thick}${JSON.stringify(o)}`, () => sculpt((x, y, z) => {
  const X = x / U, Y = y / U, Z = z / U, a = atan2(Z + 0.05, abs(X));
  const line = a > 0 ? mix(o.side ?? 0.02, o.front ?? 0.56, step(0.3, 1.15, a)) : mix(o.side ?? 0.02, o.back ?? -0.72, step(0, -0.8, a));
  let d = min(SKULL(X, Y, Z), egg(X, Y + 0.34, Z - 0.02, 0.84, 0.6, 0.8) + 0.02) - thick - (o.wave || 0) * crease(X * 5, Y * 2.2, Z * 5);
  d = both(d, line - Y, 0.09);
  if (o.shave) d = max(d, 0); // unused corners stay hidden
  return d * U;
}, [-0.27, -0.2, -0.27], [0.27, 0.27, 0.27], 0.009)));

const HAIR = {
  shaggy(b, r) {
    scalp(b, 0.08);
    for (let i = 0; i < 13; i++) comb(b, [i * 27.7 + r() * 9, 82], [i * 27.7 + r() * 12, 40 + r() * 10], { w: 0.24, t: 0.16, lift: 1.2, flick: 0.17 });
    for (let i = 0; i < 13; i++) { const a = 52 + i * 21.4; comb(b, [a, 62], [a + r() * 10 - 5, 8 + r() * 12], { w: 0.22, t: 0.16, lift: 1.2, flick: 0.2 }); }
    for (let i = 0; i < 12; i++) { const a = 72 + i * 19.6; comb(b, [a, 26], [a + r() * 8 - 4, -30 - (abs(a - 180) < 70 ? 16 : 0) + r() * 8], { w: 0.22, t: 0.1, lift: 1.12, flick: 0.12 }); }
    [[-63, -2], [-46, 10], [-30, 4], [-14, 13], [3, 3], [18, 14], [33, 5], [49, 10], [64, -3]].forEach(([a, e], i) => comb(b, [a * 0.4, 70], [a + (i % 2 ? 5 : -4), e], { w: 0.19, t: 0.15, lift: 1.2 + (i % 2) * 0.05, flick: 0.04 }));
    for (const [a, c] of [[20, 60], [150, 210], [-70, -130], [90, 40]]) comb(b, [a, 78], [c, 66], { w: 0.18, t: 0.14, lift: 1.32, flick: 0.24 });
  },
  bob(b) {
    scalp(b, 0.09);
    for (let i = 0; i < 14; i++) { const a = 60 + i * 18.6, side = a > 180 ? -1 : 1; lock(b, [on(mix(14, a, 0.35), 86, 1.05), on(a, 48, 1.14), on(a, 8, 1.2), on(a, -26, 1.24), on(a + side * 3, -50, 1.24), on(a + side * 5, -62, 1.06)], 0.23, 0.16, { blunt: 0.35 }); }
    [[-66, -14, 0.2], [-50, -1, 0.2], [-34, 5, 0.2], [-18, 9, 0.19], [-3, 14, 0.17]].forEach(([a, e, w], i) => comb(b, [18, 80], [a, e], { w, t: 0.15, lift: 1.24 - i * 0.012, flick: 0.03 }));
    [[33, 14, 0.16], [47, 6, 0.18], [63, -10, 0.19]].forEach(([a, e, w]) => comb(b, [18, 80], [a, e], { w, t: 0.15, lift: 1.22, flick: 0.03 }));
    for (const s of [-1, 1]) lock(b, [on(s * 62, 30, 1.08), on(s * 66, -4, 1.12), on(s * 60, -34, 1.12), on(s * 56, -56, 1.12)], 0.12, 0.08);
  },
  long(b, r, o = {}) {
    scalp(b, 0.09);
    const end = o.end ?? -2.5;
    for (let i = 0; i < 15; i++) {
      const a = 76 + i * 14.9, s = sin(a * rad), c = cos(a * rad), w = 1 + r() * 0.08;
      lock(b, [on(a * 0.6 + 72, 84, 1.05), on(a, 42, 1.13), on(a, 0, 1.16), [s * 1.12 * U, -0.75 * U, (c * 0.95 - 0.12) * U], [s * 1.16 * w * U, -1.55 * U, (c * 0.72 - 0.42) * U], [s * 1.3 * w * U, (end + r() * 0.35) * U, (c * 0.6 - 0.45) * U]], 0.27, 0.12, { out: (p) => [p[0], 0, p[2] + 0.03] });
    }
    for (const s of [-1, 1]) lock(b, [on(s * 48, 50, 1.07), on(s * 60, 8, 1.13), [s * 0.96 * U, -0.62 * U, 0.42 * U], [s * 0.86 * U, -1.2 * U, 0.5 * U], [s * 0.8 * U, -1.72 * U, 0.6 * U]], 0.15, 0.1, { out: (p) => [p[0] * 0.6, 0, p[2]] });
    if (o.bangs !== false) [-52, -38, -24, -10, 4, 18, 32, 46].forEach((a, i) => comb(b, [a * 0.6, 76], [a, 6 + (i % 2) * 3], { w: 0.155, t: 0.14, lift: 1.17, flick: 0.02, blunt: hat ? 0.1 : 0.5 }));
    else for (const s of [-1, 1]) for (const [a, e] of [[24, 34], [42, 20], [58, 2]]) comb(b, [s * 3, 78], [s * a, e], { w: 0.2, t: 0.09, lift: 1.1, flick: 0 });
  },
  ponytail(b, r, o = {}) {
    scalp(b, 0.07);
    const knot = o.low ? [180, 2] : [180, 46];
    for (let i = 0; i < 19; i++) { const a = -166 + i * 18.4; comb(b, [a, abs(a) < 50 ? 34 : abs(a) < 100 ? 6 : -34], [a < 0 ? -176 : 176, knot[1] + 4], { w: 0.2, t: 0.07, lift: 1.09, flick: 0.02, blunt: 0.8 }); }
    const k = on(...knot, 1.24);
    b.add('tie', new THREE.TorusGeometry(0.019, 0.011, 14, 30), k[0], k[1], k[2] + 0.004, o.low ? 0.2 : 0.85);
    for (const [dx, w] of [[-0.03, 0.2], [0.03, 0.2], [0, 0.26], [0.012, 0.18]]) lock(b, [k, [dx, k[1] + (o.low ? -0.03 : 0.045), k[2] - 0.055], [dx * 1.5, k[1] - 0.09, k[2] - 0.085], [dx * 1.3 + 0.01, k[1] - 0.2, k[2] - 0.045], [dx + 0.016, k[1] - 0.27, k[2] - 0.075]], w, 0.17, { out: () => [0, 0.2, -1] });
    if (o.bangs) [[-60, -8], [-44, 5], [-27, 9], [-11, 13], [6, 12], [23, 8], [41, 4], [58, -8]].forEach(([a, e]) => comb(b, [a * 0.4, 72], [a, e], { w: 0.18, t: 0.14, lift: 1.19, flick: 0.03 }));
    else for (const s of [-1, 1]) lock(b, [on(s * 38, 40, 1.05), on(s * 56, 14, 1.12), on(s * 62, -20, 1.14), on(s * 57, -44, 1.12)], 0.1, 0.07);
  },
  buns(b, r) {
    scalp(b, 0.08);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++) comb(b, [s * (12 + i * 21), i < 3 ? 34 : -8 - i * 3], [s * 58, 56], { w: 0.22, t: 0.07, lift: 1.08, flick: 0.02, blunt: 0.8 });
      const c = V(...on(s * 58, 58, 1.32));
      b.add('hair', new THREE.SphereGeometry(0.052, 28, 20), c.x, c.y, c.z);
      for (let i = 0; i < 5; i++) { const pts = []; for (let k = 0; k <= 8; k++) { const t = k / 8, e = mix(-1.1, 1.35, t), a = i * 1.257 + t * 2.6; pts.push([c.x + cos(a) * cos(e) * 0.056, c.y + sin(e) * 0.056, c.z + sin(a) * cos(e) * 0.056]); } lock(b, pts, 0.13, 0.07, { blunt: 0.6, out: (p) => [p[0] - c.x, p[1] - c.y, p[2] - c.z] }); }
      b.add('tie', new THREE.TorusGeometry(0.034, 0.008, 12, 34), ...on(s * 58, 58, 1.13), -0.5, 0, s * -0.55);
      lock(b, [on(s * 44, 46, 1.06), on(s * 58, 14, 1.12), on(s * 64, -18, 1.16), on(s * 58, -44, 1.18)], 0.12, 0.08);
    }
    [-52, -37, -22, -7, 8, 23, 38, 53].forEach((a, i) => comb(b, [a * 0.5, 74], [a, 6 + (i % 2) * 6], { w: 0.17, t: 0.14, lift: 1.18, flick: 0.03 }));
  },
  bun(b, r, o = {}) {
    HAIR.sweptBack(b);
    const c = V(...on(180, o.low ? 8 : 62, 1.27));
    b.add('hair', new THREE.SphereGeometry(0.06, 30, 22), c.x, c.y, c.z);
    for (let i = 0; i < 6; i++) { const pts = []; for (let k = 0; k <= 9; k++) { const t = k / 9, e = mix(-1.2, 1.3, t), a = i * 1.047 + t * 3; pts.push([c.x + cos(a) * cos(e) * 0.064, c.y + sin(e) * 0.064, c.z + sin(a) * cos(e) * 0.064]); } lock(b, pts, 0.14, 0.08, { blunt: 0.6, out: (p) => [p[0] - c.x, p[1] - c.y, p[2] - c.z] }); }
    if (o.wisps !== false) for (const s of [-1, 1]) lock(b, [on(s * 40, 40, 1.05), on(s * 57, 10, 1.13), on(s * 60, -26, 1.17), on(s * 52, -46, 1.15)], 0.09, 0.07);
  },
  sweptBack(b) {
    scalp(b, 0.07);
    for (let i = 0; i < 9; i++) { const a = -56 + i * 14; lock(b, [on(a, 33, 1.04), on(a, 58, 1.14), on(a * 1.1, 82, 1.16), on(180 - a, 66, 1.16), on(180 - a * 0.5, 44, 1.17)], 0.21, 0.12, { blunt: 0.7 }); }
    for (let i = 0; i < 19; i++) { const a = -162 + i * 18; comb(b, [a, abs(a) < 48 ? 35 : abs(a) < 95 ? 7 : -36], [a < 0 ? -174 : 174, 44], { w: 0.2, t: 0.07, lift: 1.09, flick: 0, blunt: 0.8 }); }
  },
  quiff(b, r) {
    scalp(b, 0.045, { side: 0.0, back: -0.6, front: 0.68 });
    for (let i = 0; i < 9; i++) { const a = -48 + i * 12; lock(b, [on(a, 28, 1.0), on(a * 0.9, 46, 1.3 + 0.05 * (i % 2)), on(a * 0.7 + 8, 72, 1.36), on(a > 0 ? 130 : -140, 68, 1.24), on(a > 0 ? 165 : -165, 42 + r() * 8, 1.13)], 0.24, 0.16); }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) comb(b, [s * (54 + i * 13), 44], [s * (92 + i * 17), 30 + r() * 6], { w: 0.2, t: 0.09, lift: 1.13, flick: 0.03 });
    for (let i = 0; i < 11; i++) comb(b, [70 + i * 21, 86], [76 + i * 21, 44 + r() * 5], { w: 0.27, t: 0.15, lift: 1.2, flick: 0.04 });
    for (let i = 0; i < 9; i++) comb(b, [104 + i * 19, 58], [104 + i * 19, 4 - (i % 2) * 7], { w: 0.22, t: 0.11, lift: 1.13, flick: 0.05 });
    for (let i = 0; i < 9; i++) comb(b, [104 + i * 19, 20], [104 + i * 19, -32 - r() * 6], { w: 0.2, t: 0.08, lift: 1.08, flick: 0.04 });
  },
  parted(b, r) {
    scalp(b, 0.06, { back: -0.62, front: 0.62 });
    [[-64, 6], [-47, 15], [-30, 19], [-12, 23], [6, 27], [22, 30]].forEach(([a, e], i) => lock(b, [on(34, 70, 1.03), on(mix(34, a, 0.4), 68, 1.2), on(mix(34, a, 0.8), 48, 1.24), on(a, e, 1.13)], 0.24, 0.13));
    for (let i = 0; i < 8; i++) comb(b, [34, 74], [-78 - i * 22, 30 - i * 2 + r() * 8], { w: 0.25, t: 0.1, lift: 1.14, flick: 0.05 });
    for (let i = 0; i < 12; i++) comb(b, [34, 86], [76 + i * 21, 42 + r() * 6], { w: 0.26, t: 0.13, lift: 1.17, flick: 0.05 });
    for (let i = 0; i < 6; i++) comb(b, [38, 66], [52 + i * 22, 26 + r() * 6], { w: 0.22, t: 0.09, lift: 1.1, flick: 0.03 });
    for (let i = 0; i < 9; i++) comb(b, [-100 - i * 20, 34], [-100 - i * 20, -14 - r() * 8], { w: 0.2, t: 0.07, lift: 1.08, flick: 0.04 });
  },
  curly(b, r, o = {}) { // tight curls, as clusters of small rounded coils
    scalp(b, 0.12, { front: 0.5 });
    const size = o.size || 0.15, n = o.n || 260;
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / n) * 1.55, a = i * 137.508, el = Math.asin(clamp(y, -1, 1)) / rad, face = abs(((a + 180) % 360) - 180);
      if (face < 66 && el < 15 + (face > 48 ? -10 : 0) + r() * 6) continue;
      if (face < 98 && el < -8) continue;
      const p = on(a, el, 1.12 + r() * (o.puff || 0.14)), s = size * (0.8 + r() * 0.45) * U, coil = new THREE.SphereGeometry(s, 16, 12), at = coil.attributes.position, spin = r() * 6;
      for (let k = 0; k < at.count; k++) { const x = at.getX(k) / s, q = at.getY(k) / s, z = at.getZ(k) / s, g = 1 - 0.13 * Math.pow(abs(sin(q * 4.2 + atan2(z, x) * 0.5 + spin)), 4); at.setXYZ(k, x * s * g, q * s * g, z * s * g); }
      coil.computeVertexNormals();
      b.add('hair', coil, p[0], p[1], p[2], r() * 3, r() * 3, r() * 3);
    }
  },
  braid(b, r) {
    scalp(b, 0.08);
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) comb(b, [s * 3, 84 - i], [s * (28 + i * 18), i < 1 ? 34 : i < 3 ? 14 : -10 - i * 3], { w: 0.21, t: 0.08, lift: 1.09, flick: 0, blunt: 0.4 });
    let p = V(0.1, -0.12, -0.13);
    for (let i = 0; i < 10; i++) {
      const s = i % 2 ? 1 : -1, w = 0.034 * (1 - i * 0.035);
      const bead = new THREE.SphereGeometry(1, 18, 14); bead.scale(w * 0.75, w * 0.95, w * 0.72);
      b.add('hair', bead, p.x + s * 0.013, p.y, p.z, 0, 0, s * 0.62);
      p.add(V(i < 4 ? 0.008 : 0, -0.031, i < 6 ? 0.034 : 0.004));
    }
    b.add('tie', new THREE.TorusGeometry(0.013, 0.008, 12, 24), p.x, p.y + 0.012, p.z, PI / 2);
    lock(b, [[p.x, p.y + 0.01, p.z], [p.x + 0.004, p.y - 0.03, p.z + 0.004], [p.x, p.y - 0.065, p.z]], 0.13, 0.1, { out: () => [0, 0, 1] });
  },
  crop(b) { scalp(b, 0.055, { back: -0.6, wave: 0.03 }); },
  none() {},
};

const beard = (b, full) => b.add('hair', once(`beard${full}`, () => sculpt((x, y, z) => {
  const X = x / U, Y = y / U, Z = z / U, a = atan2(abs(X), Z);
  let d = headShape(x, y, z) / U - 0.02 - full * 0.13 * step(-0.45, -0.85, Y) - 0.035 * crease(X * 6, Y * 2.4, Z * 6);
  d = both(d, Y - mix(-0.6, -0.12, step(0.35, 1.3, a)), 0.06);
  d = both(d, 0.12 - Z, 0.05); d = both(d, -(Y + 1.05 + full * 0.1), 0.1);
  return cut(d, egg(X, Y + 0.55, Z - 0.9, 0.2, 0.1, 0.4), 0.06) * U;
}, [-0.24, -0.26, -0.05], [0.24, 0.04, 0.25], 0.0075)));
const moustache = (b) => { for (const s of [-1, 1]) lock(b, [[s * 0.004, -0.084, 0.186], [s * 0.022, -0.088, 0.187], [s * 0.046, -0.094, 0.176], [s * 0.062, -0.084, 0.166]], 0.085, 0.09, { out: () => [0, 0, 1] }); };

/* ---------- things worn on the head ---------- */

const WEAR = {
  cap(b) {
    b.add('hat', once('cap', () => sculpt((x, y, z) => {
      const X = x / U, Y = y / U, Z = z / U, a = atan2(X, Z + 0.06);
      let d = egg(X, Y - 0.2, Z + 0.05, 1.17, 1.02, 1.15);
      d += 0.022 * step(0.1, 0.0, abs(sin(a * 3)) * hypot(X, Z)); // six seams
      d = both(d, 0.36 + Z * 0.1 - Y, 0.05);
      return cut(d, egg(X, Y - 0.2, Z + 0.05, 1.08, 0.93, 1.06), 0.02) * U;
    }, [-0.27, 0, -0.27], [0.27, 0.27, 0.25], 0.0085)));
    b.add('hat', once('brim', () => sculpt((x, y, z) => {
      const X = x / U, Y = y / U, Z = z / U, plate = abs(Y - (0.47 - X * X * 0.26 - (Z - 1) * 0.22)) - 0.032;
      return both(plate, (hypot(X / 0.92, (Z - 0.72) / 0.86) - 1) * 0.8, 0.045) * U * 0.8;
    }, [-0.21, 0.02, 0.1], [0.21, 0.14, 0.34], 0.006)));
    b.add('hat', new THREE.SphereGeometry(0.014, 18, 12), 0, 0.245, -0.01);
    for (const w of [0.78, 0.68]) stitches(b, 34, (k) => { const a = (k - 0.5) * 2.7, X = sin(a) * 0.92 * w / 0.84, Z = 0.72 + cos(a) * 0.86 * w / 0.84; return [X * U, (0.47 - X * X * 0.26 - (Z - 1) * 0.22 + 0.036) * U, Z * U]; }, 'thread');
  },
  beanie(b) {
    b.add('hat', once('beanie', () => sculpt((x, y, z) => { const X = x / U, Y = y / U, Z = z / U, a = atan2(X, Z); const d = egg(X, Y - 0.24, Z + 0.08, 1.16, 1.08, 1.13) - 0.025 * cos(a * 30) * step(1.3, 0.9, Y); return both(d, 0.42 - Y, 0.05) * U; }, [-0.27, 0.05, -0.28], [0.27, 0.3, 0.25], 0.007)));
    b.add('hat', once('beanieBand', () => sculpt((x, y, z) => { const X = x / U, Y = y / U, Z = z / U, a = atan2(X, Z); const d = egg(X, Y - 0.24, Z + 0.08, 1.24, 1.2, 1.21) - 0.026 * cos(a * 30); return both(both(d, 0.32 - Y, 0.09), Y - 0.62, 0.09) * U; }, [-0.28, 0.04, -0.29], [0.28, 0.15, 0.26], 0.0065)));
    for (let i = 0; i < 60; i++) { const y = 1 - (i / 59) * 2, r = Math.sqrt(1 - y * y), a = i * 2.4; b.add('hat', new THREE.SphereGeometry(0.013, 9, 7), cos(a) * r * 0.034, 0.297 + y * 0.034, sin(a) * r * 0.034 - 0.016); }
  },
  turban(b) {
    b.add('hat', once('turban', () => sculpt((x, y, z) => {
      const X = x / U, Y = y / U, Z = z / U, back = step(0.4, -0.6, Z);
      let d = egg(X, Y - 0.42, Z + 0.1, 1.24, 0.86, 1.2);
      const wind = (Y - 0.35) * 8.5 - (1 - abs(X)) * 4.4 * step(-0.2, 0.7, Z) - back * X * 3;
      d -= 0.05 * Math.pow(abs(sin(wind)), 0.6);
      d = both(d, 0.2 + step(0.2, 0.9, Z) * (0.34 - abs(X) * 0.24) - back * 0.66 - Y, 0.08);
      return d * U * 0.85;
    }, [-0.29, -0.09, -0.31], [0.29, 0.29, 0.27], 0.0075)));
  },
  toque(b) {
    b.add('hat', once('toque', () => sculpt((x, y, z) => {
      const X = x / U, Y = y / U, Z = z / U, a = atan2(X, Z + 0.04), r = hypot(X, Z + 0.04);
      const band = both(r - 1.04, abs(Y - 0.72) - 0.27, 0.05), puff = egg(X, Y - 1.36, Z + 0.06, 1.3, 0.56, 1.24) - 0.07 * Math.pow(abs(cos(a * 9)), 0.7) * step(1.9, 1.0, Y);
      return join(band, puff, 0.08) * U * 0.85;
    }, [-0.3, 0.07, -0.31], [0.3, 0.41, 0.29], 0.009)));
  },
  visor(b) {
    WEAR.brimOnly(b);
    b.add('hat', once('visor', () => sculpt((x, y, z) => { const X = x / U, Y = y / U, Z = z / U; const d = abs(egg(X, Y - 0.2, Z + 0.05, 1.15, 1.0, 1.13)) - 0.035; return both(d, abs(Y - 0.5 - Z * 0.06) - 0.14, 0.05) * U; }, [-0.26, 0.04, -0.26], [0.26, 0.16, 0.25], 0.0065)));
  },
  brimOnly(b) { b.add('hat', once('brim', () => sculpt((x, y, z) => { const X = x / U, Y = y / U, Z = z / U, plate = abs(Y - (0.47 - X * X * 0.26 - (Z - 1) * 0.22)) - 0.032; return both(plate, (hypot(X / 0.92, (Z - 0.72) / 0.86) - 1) * 0.8, 0.045) * U * 0.8; }, [-0.21, 0.02, 0.1], [0.21, 0.14, 0.34], 0.006))); },
  shades(b, o = {}) { // sunglasses pushed up into the hair, or worn
    const y = o.worn ? -0.02 : 0.128, z = o.worn ? 0.212 : 0.247, tilt = o.worn ? 0 : -0.36;
    b.at(0, y, z, 0, () => {
      for (const s of [-1, 1]) {
        const outline = (grow) => { const p = new THREE.Shape(), w = 0.066 + grow, h = 0.044 + grow, q = 0.03 + grow * 0.6; const at = (x, yy) => [s * (0.083 + x), yy + (yy > 0 ? x * 0.1 : -x * 0.06)]; p.moveTo(...at(-w + q, h)); p.lineTo(...at(w - q * 0.7, h)); p.quadraticCurveTo(...at(w + 0.004, h), ...at(w, h - q * 0.8)); p.lineTo(...at(w - 0.006, -h + q)); p.quadraticCurveTo(...at(w - 0.012, -h), ...at(w - q - 0.01, -h)); p.lineTo(...at(-w + q, -h)); p.quadraticCurveTo(...at(-w, -h), ...at(-w, -h + q)); p.lineTo(...at(-w, h - q)); p.quadraticCurveTo(...at(-w, h), ...at(-w + q, h)); return p; };
        const bend = (g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - p.getX(i) ** 2 * 1.7); g.computeVertexNormals(); return g; };
        const rim = outline(0.007); rim.holes.push(outline(-0.0035));
        b.add('frame', bend(new THREE.ExtrudeGeometry(rim, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.0035, bevelSize: 0.003, bevelSegments: 4, curveSegments: 14 })), 0, 0, 0, tilt);
        b.add('lens', bend(new THREE.ExtrudeGeometry(outline(-0.001), { depth: 0.002, bevelEnabled: false, curveSegments: 14, steps: 1 })), 0, 0, 0.003, tilt);
      }
      b.add('frame', new THREE.CapsuleGeometry(0.007, 0.018, 6, 12), 0, 0.012, 0, tilt, 0, PI / 2);
    });
    for (const s of [-1, 1]) b.add('frame', sweep(o.worn ? [[s * 0.152, y + 0.01, z - 0.04], [s * 0.212, y, 0.09], [s * 0.216, y - 0.01, -0.01]] : [[s * 0.153, y + 0.024, z - 0.052], [s * 0.222, y + 0.0, 0.105], [s * 0.238, y - 0.06, 0.02]], () => 0.005, () => 0.009, () => [1, 0, 0], { steps: 12, sides: 10 }));
  },
  glasses(b) {
    for (const s of [-1, 1]) {
      const ring = new THREE.TorusGeometry(0.056, 0.0052, 12, 48);
      b.add('frame', ring, s * 0.084, -0.02, 0.209, 0, s * 0.24);
      b.add('clear', new THREE.CircleGeometry(0.054, 36), s * 0.084, -0.02, 0.209, 0, s * 0.24);
      b.add('frame', sweep([[s * 0.139, -0.012, 0.193], [s * 0.19, -0.012, 0.11], [s * 0.198, -0.018, 0.02]], () => 0.004, () => 0.005, () => [1, 0, 0], { steps: 10, sides: 8 }));
    }
    b.add('frame', sweep([[-0.031, -0.012, 0.217], [0, -0.003, 0.222], [0.031, -0.012, 0.217]], () => 0.004, () => 0.004, () => [0, 1, 0], { steps: 8, sides: 8 }));
  },
  headphones(b) {
    const arc = [-96, -60, -25, 0, 25, 60, 96].map((d) => [sin(d * rad) * 0.243, 0.02 + cos(d * rad) * 0.262, -0.01]);
    b.add('gear', sweep(arc, () => 0.017, () => 0.0095, (p) => [p[0], p[1], 0], { steps: 40, sides: 14 }));
    for (const s of [-1, 1]) {
      b.add('gear', once('cup', () => sculpt((x, y, z) => block(x, hypot(y, z) - 0.02, 0, 0.022, 0.036, 1, 0.014), [-0.035, -0.075, -0.075], [0.035, 0.075, 0.075], 0.0055)), s * 0.252, -0.02, -0.01);
      b.add('pad', new THREE.TorusGeometry(0.04, 0.017, 16, 40), s * 0.224, -0.02, -0.01, 0, PI / 2);
      b.add('metal', new THREE.TorusGeometry(0.03, 0.0035, 10, 36), s * 0.2745, -0.02, -0.01, 0, PI / 2);
    }
  },
  hoops(b) { for (const s of [-1, 1]) b.add('metal', new THREE.TorusGeometry(0.0165, 0.0036, 12, 34), s * 0.207, -0.088, -0.006, 0, 0.5 * s); },
  studs(b) { for (const s of [-1, 1]) b.add('metal', new THREE.SphereGeometry(0.0075, 14, 10), s * 0.213, -0.072, 0.012); },
  bow(b) { b.at(...on(34, 68, 1.22), 0.3, () => { for (const s of [-1, 1]) b.add('tie', once('bow', () => sculpt((x, y, z) => egg(x - 0.034, y, z, 0.036, 0.026 + x * 0.2, 0.013) + 0.003 * crease(x * 60, y * 90, 1), [-0.01, -0.05, -0.03], [0.08, 0.05, 0.03], 0.0045)), 0, 0, 0, 0, s > 0 ? 0 : PI, -0.15); b.add('tie', new THREE.SphereGeometry(0.0125, 16, 12), 0, 0, 0.003); }); },
};

/** Short raised stitches along a path given as a function of 0..1 */
function stitches(b, n, path, material = 'thread', r = 0.0011) {
  const a = V(0, 0, 0), c = V(0, 0, 0), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    a.set(...path(i / n)); c.set(...path((i + 0.62) / n));
    const d = c.clone().sub(a), l = d.length();
    if (l < 1e-4 || l > 0.03) continue;
    e.setFromQuaternion(q.setFromUnitVectors(V(0, 1, 0), d.normalize()));
    b.add(material, new THREE.CylinderGeometry(r, r, l, 5), (a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2, e.x, e.y, e.z);
  }
}

/* ---------- clothes ---------- */

const folds = (x, y, z, s, size) => size * (crease(x * 9 + s, y * 13 + abs(x) * 9, z * 9) * step(0.2, -0.02, y) + 0.7 * crease(x * 16 + s, y * 7 - abs(x) * 22, z * 10 + s) * step(0.1, 0.26, y));
/** A roomy upper garment, as a solid; `grow` makes it larger all round */
const garment = (x, y, z, o) => {
  const w = o.wide || 1;
  let d = block(x, y - 0.065, z, 0.118 * w, 0.22, 0.092 * w, 0.075);
  d = join(d, stick(abs(x), y, z, 0, 0.292, -0.004, 0.098, 0.262, -0.004, 0.046, 0.046), 0.07);
  d = join(d, stick(x, y, z, 0, 0.27, -0.006, 0, 0.33, -0.01, 0.07, 0.056), 0.05);
  if (o.long) d = join(d, block(x, y + 0.06, z - 0.02, 0.135, 0.09, 0.115, 0.07), 0.08);
  return d - (o.grow || 0) - folds(x, y, z, o.seed || 1, o.folds ?? 0.009);
};
const neckHole = (x, y, z, r = 0.058) => stick(x, y, z, 0, 0.305, 0.006, 0, 0.45, 0.03, r, r + 0.012);

function torso(b, o) {
  const seed = o.seed, hem = o.hem ?? -0.045, shape = { seed, wide: o.wide, folds: o.folds, long: o.long };
  const shell = (extra = {}) => (x, y, z) => {
    let d = garment(x, y, z, { ...shape, ...extra });
    const solid = d;
    d = both(d, hem + (extra.hemDrop || 0) + 0.006 * sin(atan2(x, z) * 3 + seed) - y, 0.014);
    d = cut(d, max(solid + 0.013, y - hem - 0.05), 0.008);
    return cut(d, neckHole(x, y, z, extra.neck), 0.008);
  };
  const LO = [-0.2, -0.17, -0.19], HI = [0.2, 0.37, 0.19], CELL = 0.0056;
  const rib = (y, tilt, r, t, name) => b.add(name, new THREE.TorusGeometry(r, t, 14, 56), 0, y, 0.012, PI / 2 + tilt);
  const around = (y, grow = 0.001) => (k) => { const a = k * PI * 2, p = touch(shell(), sin(a) * 0.32, y, cos(a) * 0.32, -sin(a), 0, -cos(a)); return [p[0] + sin(a) * grow, p[1], p[2] + cos(a) * grow]; };

  if (o.open) { // a jacket or shirt worn open over something else
    b.add('inner', sculpt((x, y, z) => cut(both(garment(x, y, z, { ...shape, folds: 0.004, long: false }) + 0.014, -0.03 - y, 0.01), neckHole(x, y, z), 0.008), LO, HI, CELL));
    rib(0.327, 0.2, 0.0615, 0.0075, 'innerRib');
    const gap = (y) => 0.03 + clamp(0.3 - y, 0, 0.4) * 0.1;
    const outer = (x, y, z) => cut(shell({ grow: 0.012, neck: 0.074, hemDrop: o.band ? 0.03 : 0 })(x, y, z), max(abs(x) - gap(y), 0.02 - z), 0.006);
    b.add('top', sculpt(outer, LO, HI, CELL));
    if (o.band) b.add('band', sculpt((x, y, z) => cut(both(abs(garment(x, y, z, { ...shape, grow: -0.004, folds: 0 }) + 0.006) - 0.015 - 0.0024 * cos(atan2(x, z) * 38), abs(y - hem - 0.018) - 0.024, 0.01), max(abs(x) - gap(hem) + 0.002, 0.02 - z), 0.004), LO, [0.2, 0.05, 0.19], 0.0044));
    for (const s of [-1, 1]) {
      const edge = (y) => { const x = s * (gap(y) + 0.003), p = touch(outer, x, y, 0.3); return p; };
      if (o.zip) for (let i = 0; i < 40; i++) { const y = hem + 0.01 + i * ((0.29 - hem) / 40), p = edge(y); if (p[2] > 0.02) b.add('metal', new THREE.BoxGeometry(0.0062, 0.0038, 0.005), p[0] - s * 0.004, y, p[2] - 0.003); }
      else stitches(b, 34, (k) => { const y = hem + 0.012 + k * (0.27 - hem), p = touch(outer, s * (gap(y) + 0.012), y, 0.3); return [p[0], p[1], p[2] + 0.001]; });
      const pocket = touch(outer, s * 0.092, 0.045, 0.3);
      b.add('top', new THREE.CapsuleGeometry(0.0055, 0.042, 6, 12), pocket[0], pocket[1], pocket[2] - 0.001, 0.05, 0, s * -0.5);
    }
    if (o.zip) { const p = touch(outer, gap(hem + 0.03) + 0.004, hem + 0.03, 0.3); b.box('metal', 0.013, 0.03, 0.005, p[0] - 0.004, p[1] - 0.008, p[2] + 0.004, 0.002); }
    if (o.patch) { const p = touch(outer, -0.088, 0.2, 0.3); b.box('patch', 0.045, 0.021, 0.004, p[0], p[1], p[2] + 0.001, 0.0018, -0.05, -0.32, 0); }
    if (o.collar === 'shirt') flaps(b, 'top', 0.078);
  } else {
    if (hem > 0.03) b.add('skin', sculpt((x, y, z) => both(egg(x, y - 0.1, z, 0.112, 0.19, 0.09), abs(y - 0.07) - 0.08, 0.02), [-0.13, -0.03, -0.11], [0.13, 0.17, 0.11], 0.0064));
    b.add('top', sculpt(shell(), LO, HI, CELL));
    if (o.collar === 'shirt') flaps(b, 'top', 0.066);
    else if (o.collar === 'stand') b.add('top', new THREE.CylinderGeometry(0.062, 0.066, 0.034, 48, 1, true), 0, 0.338, 0.01, 0.12);
    else if (o.collar !== 'hood') rib(0.324, 0.2, 0.0635, 0.0085, 'rib');
    if (hem > -0.09) stitches(b, 66, around(hem + 0.015));
    if (o.buttons) for (let i = 0; i < o.buttons; i++) for (const s of o.double ? [-1, 1] : [0]) { const y = 0.27 - i * (0.27 - hem - 0.03) / o.buttons, p = touch(shell(), s * 0.036, y, 0.3); b.tube('button', 0.0068, 0.0068, 0.005, p[0], p[1], p[2] + 0.001, 18, PI / 2 - 0.08); }
    if (o.buttons && !o.double) for (const s of [-1, 1]) stitches(b, 40, (k) => { const y = hem + 0.01 + k * (0.29 - hem), p = touch(shell(), s * 0.013, y, 0.3); return [p[0], p[1], p[2] + 0.0008]; });
  }
  if (o.collar === 'hood') {
    b.add('top', once(`hood${seed}`, () => sculpt((x, y, z) => {
      let d = hypot(hypot(x, (z + 0.012) * 0.92) - 0.077, (y - 0.318 - (z < 0 ? -z * 0.12 : -z * 0.35)) * 0.85) - 0.028 - 0.004 * crease(x * 20, y * 14, z * 20);
      return join(d, egg(x, y - 0.285, z + 0.1, 0.098, 0.066, 0.045), 0.04);
    }, [-0.14, 0.2, -0.17], [0.14, 0.38, 0.13], 0.0065)));
    if (!o.open) {
      for (const s of [-1, 1]) { b.add('string', sweep([[s * 0.03, 0.3, 0.085], [s * 0.034, 0.25, 0.108], [s * 0.031, 0.19, 0.112]], () => 0.0036, () => 0.0036, () => [0, 0, 1], { steps: 14, sides: 10 })); b.tube('metal', 0.0045, 0.0045, 0.014, s * 0.031, 0.185, 0.112, 12); }
      b.add('top', sculpt((x, y, z) => both(garment(x, y, z, { ...shape, grow: 0.007 }), max(abs(x) - 0.085 + clamp(y - 0.0, 0, 0.1) * 0.45, max(abs(y - 0.045) - 0.05, 0.03 - z)), 0.007), [-0.11, -0.03, 0.02], [0.11, 0.12, 0.16], 0.0055));
    }
  }
  if (o.bib) { // dungarees: a bib, two straps and buttons
    b.add('bottom', sculpt((x, y, z) => both(abs(garment(x, y, z, { ...shape, grow: 0.007 })) - 0.005, max(abs(x) - 0.072, max(y - 0.19, 0.01 - z)), 0.008), [-0.1, -0.08, 0], [0.1, 0.22, 0.17], 0.0055));
    b.add('bottom', sculpt((x, y, z) => both(abs(garment(x, y, z, { ...shape, grow: 0.007 })) - 0.005, y - 0.045, 0.008), [-0.2, -0.17, -0.19], [0.2, 0.07, 0.19], 0.0066));
    for (const s of [-1, 1]) {
      b.add('bottom', sculpt((x, y, z) => both(abs(garment(x, y, z, { ...shape, grow: 0.006 })) - 0.0045, max(abs(x - s * 0.062) - 0.0135, 0.15 - y), 0.004), [s * 0.062 - 0.025, 0.13, -0.14], [s * 0.062 + 0.025, 0.36, 0.15], 0.0045));
      const p = touch((x, y, z) => garment(x, y, z, { ...shape, grow: 0.012 }), s * 0.062, 0.172, 0.3); b.tube('metal', 0.0095, 0.0095, 0.005, p[0], p[1], p[2], 22, PI / 2 - 0.1);
    }
    const p = touch((x, y, z) => garment(x, y, z, { ...shape, grow: 0.012 }), 0, 0.1, 0.3); b.box('bottom', 0.074, 0.056, 0.006, 0, 0.1, p[2], 0.003);
    stitches(b, 26, (k) => { const t = k * 4, i = Math.floor(t), f = t - i, c = [[-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]]; return [mix(c[i][0], c[i + 1][0], f) * 0.032, 0.1 + mix(c[i][1], c[i + 1][1], f) * 0.023, p[2] + 0.0035]; }, 'seam');
  }
  if (o.apron) {
    const on2 = (g) => (x, y, z) => garment(x, y, z, { ...shape, grow: g });
    b.add('apron', sculpt((x, y, z) => both(abs(on2(0.01)(x, y, z)) - 0.0035, max(max(abs(x) - 0.075 - step(0.17, 0.06, y) * 0.06, y - 0.235), 0.0 - z), 0.006), [-0.18, -0.16, 0], [0.18, 0.26, 0.18], 0.0055));
    b.add('apron', sculpt((x, y, z) => block(x, y + 0.13, z - 0.128 + x * x * 2.4 - 0.004 * sin(x * 70), 0.128, 0.155, 0.0035, 0.003), [-0.14, -0.3, 0.04], [0.14, 0.04, 0.16], 0.005));
    for (const s of [-1, 1]) b.add('apron', sweep([[s * 0.066, 0.225, 0.112], [s * 0.072, 0.3, 0.07], [s * 0.052, 0.342, 0.0], [0, 0.335, -0.07]], () => 0.009, () => 0.0025, (p) => [p[0], 0.05, p[2]], { steps: 22, sides: 10 }));
    b.add('apron', sculpt((x, y, z) => both(abs(on2(0.011)(x, y, z)) - 0.004, abs(y - 0.028) - 0.01, 0.004), LO, [0.2, 0.06, 0.19], 0.0055));
    b.box('apron', 0.1, 0.06, 0.006, 0, -0.07, 0.131, 0.003);
    if (o.badge) { const p = touch(on2(0.015), -0.042, 0.185, 0.3); b.box('badge', 0.038, 0.016, 0.004, p[0], p[1], p[2], 0.002, 0, -0.15, 0); }
  }
  if (o.scarf) {
    b.add('scarf', once(`scarf${seed}`, () => sculpt((x, y, z) => { let d = hypot(hypot(x, z - 0.006) - 0.064, (y - 0.33 + z * 0.25) * 0.8) - 0.019 - 0.005 * crease(x * 30, y * 40, z * 30); d = join(d, egg(x, y - 0.292, z - 0.09, 0.021, 0.019, 0.017), 0.012); return d; }, [-0.11, 0.24, -0.1], [0.11, 0.39, 0.12], 0.0055)));
    for (const s of [-1, 1]) b.add('scarf', sweep([[s * 0.006, 0.292, 0.1], [s * 0.024, 0.262, 0.112], [s * 0.032, 0.228, 0.116]], (k) => 0.01 + k * 0.012, () => 0.005, () => [0, 0, 1], { steps: 12, sides: 10 }));
  }
  if (o.drape) b.add('drape', once(`drape${seed}`, () => sculpt((x, y, z) => {
    const band = x * 0.72 + (y - 0.13) * 0.7, front = both(abs(garment(x, y, z, { ...shape, grow: 0.013 })) - 0.0095 - 0.0035 * sin(band * 150), max(abs(band - 0.03) - 0.062, y - 0.36), 0.008);
    return front;
  }, [-0.19, -0.13, -0.18], [0.2, 0.37, 0.19], 0.0056)));
  if (o.necklace) {
    const s2 = o.open ? (x, y, z) => garment(x, y, z, { ...shape, folds: 0.004, long: false }) + 0.014 : shell();
    const n = o.necklace === 'beads' ? 30 : 46;
    for (let i = 0; i <= n; i++) { const a = mix(-1.55, 1.55, i / n), y = 0.332 - cos(a) * 0.115, p = touch(s2, sin(a) * 0.066, y, 0.3); if (p[2] > -0.02) b.add('metal', new THREE.SphereGeometry(o.necklace === 'beads' ? 0.0062 : 0.0027, 10, 8), p[0], p[1], p[2] + 0.002); }
    const p = touch(s2, 0, 0.212, 0.3); b.tube('metal', 0.0115, 0.0115, 0.004, p[0], p[1] - 0.006, p[2] + 0.004, 28, PI / 2 - 0.1);
  }
}
/** A folded shirt collar */
function flaps(b, name, r) {
  b.add(name, new THREE.CylinderGeometry(r * 0.94, r, 0.026, 48, 1, true, 0.35, PI * 2 - 0.7), 0, 0.334, 0.008, 0.14);
  for (const s of [-1, 1]) b.add(name, once(`flap${s}${r}`, () => sculpt((x, y, z) => { const a = x * s; return max(block(a - 0.035, y, z + a * a * 5.5 - 0.004, 0.036, 0.021 + clamp(0.045 - a, 0, 0.045) * 0.42, 0.0048, 0.004), -a + 0.004 - (0.03 + y) * 0.16); }, [-0.085, -0.055, -0.07], [0.085, 0.055, 0.02], 0.0048)), 0, 0.314, r + 0.014, 0.42);
}

/* ---------- legs and feet ---------- */

function boot(b, x, z, o = {}) {
  const kind = o.kind || 'boot', high = kind === 'boot' ? 0.112 : 0.078;
  b.at(x, o.y || 0, z, o.turn || 0, () => {
    const body = (px, py, pz) => {
      let d = stick(px, py, pz, 0, 0.045, -0.006, 0, high + 0.02, -0.008, 0.043, 0.041);
      d = join(d, egg(px, py - 0.034, pz - 0.05, 0.045, 0.036, 0.057), 0.034); d = join(d, egg(px, py - 0.036, pz + 0.012, 0.042, 0.04, 0.04), 0.03);
      d -= 0.0035 * crease(px * 26, py * 40, pz * 26) * step(0.03, 0.07, py) * step(0.03, -0.0, pz - 0.03);
      d = both(d, 0.016 - py, 0.006); d = both(d, py - high, 0.006);
      return cut(d, stick(px, py, pz, 0, high - 0.02, -0.008, 0, 0.3, -0.008, 0.034), 0.004);
    };
    b.add('boot', once(`boot${kind}`, () => sculpt(body, [-0.065, 0.005, -0.075], [0.065, 0.14, 0.125], 0.0046)));
    b.add('sole', once(`sole${kind}`, () => sculpt((px, py, pz) => { const flat = join(hypot(px, pz - 0.055) - 0.052, hypot(px, pz + 0.014) - 0.047, 0.05), lug = kind === 'boot' ? 0.004 * step(0.0, 0.5, sin(pz * 330)) * step(0.012, 0.006, py) : 0; return both(flat + lug, abs(py - 0.011) - 0.011, 0.005); }, [-0.065, -0.005, -0.075], [0.065, 0.028, 0.125], 0.004)));
    if (kind === 'boot') b.add('cuff', new THREE.TorusGeometry(0.0395, 0.0095, 14, 40), 0, high - 0.001, -0.008, PI / 2);
    else { b.add('sole', once('toecap', () => sculpt((px, py, pz) => both(body(px, py, pz) - 0.0022, max(py - 0.036, 0.075 - pz), 0.005), [-0.06, 0.005, 0.06], [0.06, 0.06, 0.12], 0.004))); for (const s of [-1, 1]) b.add('stripe', sweep([touch(body, s * 0.2, 0.026, 0.03, -s, 0, 0), touch(body, s * 0.2, 0.042, 0.016, -s, 0, 0), touch(body, s * 0.2, 0.06, 0.006, -s, 0, 0)], () => 0.0055, () => 0.0028, () => [s, 0, 0], { steps: 8, sides: 8 })); }
    // Laces, crossing up the front
    const n = kind === 'boot' ? 4 : 2, first = kind === 'boot' ? 0.052 : 0.047, rise = kind === 'boot' ? 0.0145 : 0.012;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const y0 = first + i * rise, pts = [-1, 0, 1].map((k) => { const p = touch(body, s * k * 0.021, y0 + (k + 1) * 0.0065, 0.2); return [p[0], p[1], p[2] + 0.0032]; });
      b.add('lace', sweep(pts, () => 0.0029, () => 0.0022, () => [0, 0.4, 1], { steps: 8, sides: 8 }));
      b.add('metal', new THREE.TorusGeometry(0.0036, 0.0014, 8, 16), pts[0][0], pts[0][1], pts[0][2] - 0.001, -0.6);
    }
    for (const s of [-1, 1]) { const y = first + n * rise - (kind === 'boot' ? 0 : 0.003), p = touch(body, 0, y, 0.2); b.add('lace', sweep([[0, y, p[2] + 0.004], [s * 0.02, y + 0.011, p[2] + 0.012], [s * 0.031, y - 0.004, p[2] + 0.013], [s * 0.014, y - 0.004, p[2] + 0.009], [0, y, p[2] + 0.005]], () => 0.0023, () => 0.0023, () => [0, 0, 1], { steps: 18, sides: 8 })); }
    if (o.sock !== false) b.add('sock', once('sock', () => sculpt((px, py, pz) => { const a = atan2(px, pz + 0.008); return both(hypot(px, pz + 0.008) - 0.0385 - 0.0018 * cos(a * 26) - 0.003 * step(0.15, 0.156, py), abs(py - 0.128) - 0.034, 0.006); }, [-0.05, 0.085, -0.06], [0.05, 0.17, 0.045], 0.0042)), 0, high - 0.112, 0);
  });
}

/** Points of one leg: hip, knee, ankle */
const legPath = (s, seated) => (seated ? [[s * 0.056, 0.0, 0.0], [s * 0.071, 0.004, 0.225], [s * 0.073, -HIP + 0.1, 0.205]] : [[0, 0, 0], [s * 0.004, -0.2, 0.004], [s * 0.006, -STAND + 0.1, 0]]);

function legWear(b, s, seated, o) {
  const [h, k, a] = legPath(s, seated), kind = o.bottom || 'shorts', skinTo = kind === 'long' ? 0 : 1;
  if (skinTo) b.add('skin', sculpt((x, y, z) => join(stick(x, y, z, ...h, ...k, 0.046, 0.039), stick(x, y, z, ...k, ...a, 0.039, 0.031), 0.02), [min(h[0], a[0]) - 0.06, a[1] - 0.04, min(h[2], a[2]) - 0.06], [max(h[0], a[0]) + 0.06, h[1] + 0.06, max(k[2], a[2]) + 0.06], 0.0066));
  if (kind === 'long') {
    b.add('bottom', sculpt((x, y, z) => {
      let d = join(stick(x, y, z, ...h, ...k, 0.066, 0.056), stick(x, y, z, ...k, a[0], a[1] + 0.035, a[2], 0.056, 0.053), 0.026);
      d -= 0.008 * crease(x * 14 + s, y * 30, z * (seated ? 24 : 12)) * step(-0.06, -0.3, y) + (seated ? 0.006 * crease(x * 20, y * 18, z * 34 + s) * step(0.12, 0.03, z) : 0);
      return cut(both(d, a[1] + 0.03 - y, 0.007), stick(x, y, z, a[0], a[1], a[2], a[0], a[1] + 0.06, a[2], 0.044), 0.004);
    }, [min(h[0], a[0]) - 0.09, a[1], min(h[2], a[2]) - 0.09], [max(h[0], a[0]) + 0.09, h[1] + 0.09, max(k[2], a[2]) + 0.09], 0.0068));
    b.add('turnup', sculpt((x, y, z) => cut(both(hypot(x - a[0], z - a[2]) - 0.0595, abs(y - a[1] - 0.045) - 0.017, 0.007), hypot(x - a[0], z - a[2]) - 0.046, 0.004), [a[0] - 0.08, a[1] + 0.01, a[2] - 0.08], [a[0] + 0.08, a[1] + 0.08, a[2] + 0.08], 0.0052));
  }
  if (kind === 'shorts') {
    const end = seated ? 0.165 : 0.16, along = (y, z) => (seated ? z : -y), tube = (x, y, z) => stick(x, y, z, h[0], h[1], h[2], h[0] + (k[0] - h[0]) * 1.2, h[1] + (k[1] - h[1]) * 1.2, h[2] + (k[2] - h[2]) * 1.2, 0.068, 0.077) - 0.007 * crease(x * 18, y * 18, z * 18 + s);
    b.add('bottom', sculpt((x, y, z) => cut(both(tube(x, y, z), along(y, z) - end, 0.012), max(tube(x, y, z) + 0.012, end - 0.05 - along(y, z)), 0.004), [h[0] - 0.11, seated ? -0.1 : -0.18, seated ? -0.1 : -0.11], [h[0] + 0.11, 0.1, seated ? 0.18 : 0.11], 0.0056));
    const mid = (t, a2, r) => { const x = h[0] + (k[0] - h[0]) * t * 1.05 + cos(a2) * r; return seated ? [x, h[1] + sin(a2) * r, t * 0.225] : [x, -t * 0.2, sin(a2) * r]; };
    for (const e of [0.93, 0.68]) stitches(b, 34, (q) => mid(e * end / (seated ? 0.225 : 0.2), q * PI * 2, 0.0795), 'seam');
    if (o.cargo) {
      const px = h[0] + s * 0.079, t = 0.09;
      const put = (w, l, d, off, at, r) => (seated ? b.box('bottom', d, w, l, px + s * off, 0.004, at, r) : b.box('bottom', d, l, w, px + s * off, -at, 0, r));
      put(0.062, 0.058, 0.016, 0, t + 0.01, 0.006); put(0.066, 0.02, 0.02, 0.002, t - 0.018, 0.005);
      if (seated) b.tube('metal', 0.0055, 0.0055, 0.005, px + s * 0.013, 0.004, t - 0.016, 16, 0, 0, PI / 2);
    }
  }
}

function hips(b, seated, o) {
  if (o.bottom === 'skirt') {
    b.add('bottom', sculpt((x, y, z) => {
      const front = seated ? 0.19 : 0, a = atan2(x, z - front * 0.35), r = seated ? 0 : clamp(-y, 0, 0.2) * 0.34;
      const d = seated ? join(egg(x, y + 0.004, z - 0.01, 0.13, 0.078, 0.1), block(x, y + 0.002, z - 0.1, 0.142, 0.068, 0.11, 0.058), 0.06) : hypot(x / 1.12, z) - 0.083 - clamp(-y + 0.02, 0, 0.2) * 0.42;
      return seated ? d - 0.0055 * cos(x * 105) * step(-0.02, 0.05, z) : both(d - 0.007 * cos(a * 17) * step(0.02, -0.08, y), abs(y + 0.07) - 0.11, 0.008) * 0.8;
    }, [-0.2, -0.2, -0.19], [0.2, 0.11, 0.24], 0.0066));
  } else b.add('bottom', sculpt((x, y, z) => join(egg(x, y - 0.004, z, 0.104, 0.074, 0.07), stick(abs(x), y, z, 0.05, 0, 0, 0.056, seated ? 0 : -0.05, seated ? 0.05 : -0.004, 0.056), 0.04) - 0.003 * crease(x * 20, y * 24, z * 20), [-0.15, -0.13, -0.13], [0.15, 0.13, 0.14], 0.0068));
  if (o.belt) { b.add('belt', once('belt', () => sculpt((x, y, z) => both(abs(egg(x, y - 0.045, z, 0.119, 0.2, 0.099)) - 0.006, abs(y - 0.052) - 0.0145, 0.004), [-0.14, 0.02, -0.12], [0.14, 0.09, 0.13], 0.005))); b.add('metal', once('buckle', () => sculpt((x, y, z) => max(abs(block(x, y, 0, 0.019, 0.0145, 1, 0.005)) - 0.0035, abs(z) - 0.004), [-0.03, -0.025, -0.01], [0.03, 0.025, 0.01], 0.0034)), 0, 0.052, 0.107); }
  if (o.tied) { // a checked shirt knotted round the waist
    b.add('tied', sculpt((x, y, z) => egg(x, y - 0.0, z, 0.15, 0.42, 0.128) < 0.2 ? both(abs(egg(x, y - 0.03, z, 0.139, 0.3, 0.119)) - 0.013 - 0.007 * crease(x * 15, y * 40, z * 15), abs(y - 0.03 + z * 0.12) - 0.026, 0.012) : 1, [-0.18, -0.03, -0.17], [0.18, 0.09, 0.17], 0.0062));
    b.add('tied', once('knot', () => sculpt((x, y, z) => egg(x, y, z, 0.034, 0.028, 0.022) - 0.006 * crease(x * 40, y * 40, z * 40), [-0.05, -0.04, -0.035], [0.05, 0.04, 0.035], 0.0052)), 0.02, 0.028, 0.138);
    const fall = seated ? 0.13 : 0.2;
    for (const [dx, tilt] of [[-0.022, -0.1], [0.05, 0.16]]) b.add('tied', sweep([[0.02, 0.028, 0.142], [0.02 + dx * 0.7, seated ? 0.052 : -0.03, 0.165], [0.02 + dx * 1.3, seated ? 0.076 : -0.1, seated ? 0.2 : 0.15], [0.02 + dx * 1.6 + tilt * 0.1, seated ? 0.07 : -fall, seated ? 0.255 : 0.14]], (q) => 0.022 + q * 0.018, () => 0.0055, () => (seated ? [0, 1, 0.3] : [0, 0, 1]), { steps: 18, sides: 12 }));
    for (const s of [-1, 1]) b.add('tied', sweep([[s * 0.12, 0.03, -0.05], [s * 0.155, -0.04, -0.075], [s * 0.17, -0.12, -0.07], [s * 0.175, -0.19, -0.05]], (q) => 0.055 - q * 0.008, () => 0.0055, (p) => [p[0], 0, p[2]], { steps: 18, sides: 12 }));
  }
}

/* ---------- arms and hands ---------- */

const HANDS = { relax: [0.4, 0.55, 0.3], flat: [0.06, 0.1, 0.1], hold: [0.75, 0.95, 0.15], grip: [1.25, 1.35, 0.9], point: [1.3, 1.4, 0.8], cup: [0.5, 0.35, 0.2] };
/** A right hand: fingers point up (+y), the palm faces +z and the thumb is on +x */
const handShape = (pose) => once(`hand${pose}`, () => {
  const [c1, c2, th] = HANDS[pose], bones = [];
  [[0.0195, 0.034, 0], [0.0068, 0.039, 1], [-0.0062, 0.0365, 2], [-0.0185, 0.03, 3]].forEach(([x, len, i]) => {
    const straight = pose === 'point' && i === 0, a = straight ? 0.05 : c1 + i * 0.05, d = a + (straight ? 0.08 : c2), out = x * 0.18;
    const p0 = [x, 0.052 - abs(x - 0.004) * 0.14, 0.001], p1 = [x + out, p0[1] + cos(a) * len * 0.55, p0[2] + sin(a) * len * 0.55], p2 = [p1[0] + out * 0.4, p1[1] + cos(d) * len * 0.5, p1[2] + sin(d) * len * 0.5];
    bones.push([p0, p1, p2]);
  });
  const t0 = [0.02, 0.018, 0.006], t1 = [0.036 - th * 0.008, 0.036, 0.012 + th * 0.012], t2 = [0.041 - th * 0.03, 0.054, 0.017 + th * 0.015];
  return sculpt((x, y, z) => {
    let palm = join(egg(x, y - 0.034, z, 0.0285, 0.031, 0.0165), stick(x, y, z, 0, -0.012, 0, 0, 0.016, 0, 0.0225, 0.021), 0.016);
    palm = join(palm, egg(x - 0.017, y - 0.022, z - 0.009, 0.012, 0.018, 0.011), 0.014);
    let fingers = 1;
    for (const [p0, p1, p2] of bones) fingers = min(fingers, join(stick(x, y, z, ...p0, ...p1, 0.0088, 0.0083), stick(x, y, z, ...p1, ...p2, 0.0083, 0.0074), 0.003));
    const thumb = join(stick(x, y, z, ...t0, ...t1, 0.0115, 0.0098), stick(x, y, z, ...t1, ...t2, 0.0098, 0.0082), 0.004);
    return join(join(palm, fingers, 0.007), thumb, 0.009);
  }, [-0.045, -0.04, -0.03], [0.06, 0.115, 0.07], 0.0027);
});
const mirrored = (g) => { const p = g.attributes.position, n = g.attributes.normal, i = g.index.array; for (let k = 0; k < p.count; k++) { p.setX(k, -p.getX(k)); n.setX(k, -n.getX(k)); } for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; } return g; };

function arm(m, s, o) {
  const joint = new THREE.Group(), elbow = new THREE.Group(), wrist = new THREE.Group();
  const up = new Builder(m), low = new Builder(m), kind = o.sleeve || 'short', cloth = 'sleeve', seed = o.seed + s;
  if (kind === 'short' || kind === 'none') up.add('skin', once('upperArm', () => sculpt((x, y, z) => stick(x, y, z, 0, 0, 0, 0, -UPPER, 0, 0.034, 0.0305), [-0.05, -0.2, -0.05], [0.05, 0.05, 0.05], 0.0058)));
  if (kind === 'short') {
    const end = -0.108, shape = (x, y, z) => stick(x, y, z, 0, 0.0, 0, 0, -0.15, 0, 0.05, 0.073) - 0.007 * crease(x * 20 + seed, y * 12, z * 20);
    up.add(cloth, sculpt((x, y, z) => cut(both(shape(x, y, z), end - y, 0.012), max(shape(x, y, z) + 0.012, y + 0.055), 0.004), [-0.1, -0.12, -0.1], [0.1, 0.07, 0.1], 0.0062));
    stitches(up, 38, (k) => { const a = k * PI * 2, p = touch(shape, sin(a) * 0.2, end + 0.013, cos(a) * 0.2, -sin(a), 0, -cos(a)); return [p[0] + sin(a) * 0.001, p[1], p[2] + cos(a) * 0.001]; });
  }
  const fat = { long: 0, puff: 0.012, chef: 0.004 }[kind];
  if (fat !== undefined) {
    up.add(cloth, sculpt((x, y, z) => stick(x, y, z, 0, 0, 0, 0, -UPPER, 0, 0.05 + fat * 0.6, 0.043 + fat) - 0.007 * crease(x * 15 + seed, y * 34, z * 15) * step(-0.03, -0.12, y) - 0.004 * crease(x * 20, y * 20 + seed, z * 20), [-0.085, -0.22, -0.085], [0.085, 0.075, 0.085], 0.0064));
    const end = kind === 'puff' ? -0.098 : -0.112;
    low.add(cloth, sculpt((x, y, z) => { const d = stick(x, y, z, 0, 0, 0, 0, end + 0.01, 0, 0.0425 + fat, 0.038 + fat * 1.25) - 0.008 * crease(x * 13, y * 38 + seed, z * 13) * step(-0.02, -0.08, y); return kind === 'puff' ? d : cut(both(d, end - y, 0.006), stick(x, y, z, 0, end - 0.03, 0, 0, end + 0.02, 0, 0.029), 0.004); }, [-0.085, -0.15, -0.085], [0.085, 0.065, 0.085], 0.0062));
    if (kind === 'puff') low.add('band', once('ribCuff', () => sculpt((x, y, z) => cut(both(hypot(x, z) - 0.034 - 0.0018 * cos(atan2(x, z) * 24), abs(y + 0.121) - 0.0145, 0.005), hypot(x, z) - 0.025, 0.003), [-0.05, -0.145, -0.05], [0.05, -0.095, 0.05], 0.0042)));
    if (kind === 'chef') low.add(cloth, once('turnedCuff', () => sculpt((x, y, z) => cut(both(hypot(x, z) - 0.047, abs(y + 0.098) - 0.017, 0.007), hypot(x, z) - 0.034, 0.004), [-0.06, -0.125, -0.06], [0.06, -0.07, 0.06], 0.0048)));
  }
  low.add('skin', once('foreArm', () => sculpt((x, y, z) => stick(x, y, z, 0, 0, 0, 0, -FORE, 0, 0.0305, 0.0235), [-0.045, -0.18, -0.045], [0.045, 0.045, 0.045], 0.0055)));
  if (o.watch === s) { low.add('strap', new THREE.TorusGeometry(0.0262, 0.0068, 12, 40).scale(1, 1, 1.5), 0, -0.106, 0, PI / 2); low.tube('metal', 0.0165, 0.0165, 0.011, 0, -0.106, -0.0325, 30, PI / 2); low.tube('dial', 0.0135, 0.0135, 0.0116, 0, -0.106, -0.0328, 30, PI / 2); }
  if (o.bracelet === s) for (const y of [-0.098, -0.11]) low.add('strap', new THREE.TorusGeometry(0.0262, 0.0045, 12, 36), 0, y, 0, PI / 2);
  if (o.bangles) for (let i = 0; i < 4; i++) low.add(i % 2 ? 'metal' : 'bangle', new THREE.TorusGeometry(0.0275, 0.0032, 10, 40), 0, -0.088 - i * 0.0085, 0, PI / 2 + (i - 1.5) * 0.05);
  const hand = new Builder(m), shape = handShape(o.hands?.[s < 0 ? 0 : 1] || 'relax');
  hand.add('skin', s < 0 ? shape : mirrored(shape));
  if (o.nails) hand.add('nail', new THREE.SphereGeometry(0.001, 4, 4), 0, 0, 0);
  wrist.add(hand.build()); wrist.position.y = -FORE;
  elbow.add(low.build(), wrist); elbow.position.y = -UPPER;
  joint.add(up.build(), elbow); joint.position.set(s * 0.112, 0.272, -0.004);
  return { joint, elbow, wrist, side: s };
}

const DOWN = V(0, -1, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), basis = new THREE.Matrix4();
/** Bends an arm so its wrist reaches a point, with the fingers and palm facing given ways (all in the body's space) */
function reach(a, target, fingers, palm) {
  const from = a.joint.position, to = target.clone().sub(from), far = clamp(to.length(), 0.06, (UPPER + FORE) * 0.995);
  to.normalize();
  const bend = Math.acos(clamp((UPPER * UPPER + far * far - FORE * FORE) / (2 * UPPER * far), -1, 1));
  const pole = V(a.side * 0.75, -0.8, -0.45); pole.addScaledVector(to, -pole.dot(to)).normalize();
  const upper = to.clone().multiplyScalar(cos(bend)).addScaledVector(pole, sin(bend)), joint = upper.clone().multiplyScalar(UPPER), lower = to.clone().multiplyScalar(far).sub(joint).normalize();
  a.joint.quaternion.setFromUnitVectors(DOWN, upper);
  q1.copy(a.joint.quaternion).invert();
  a.elbow.quaternion.setFromUnitVectors(DOWN, lower.clone().applyQuaternion(q1));
  const y = fingers.clone().normalize(), z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize(), x = V(0, 0, 0).crossVectors(y, z);
  q2.setFromRotationMatrix(basis.makeBasis(x, y, z));
  a.wrist.quaternion.copy(a.joint.quaternion).multiply(a.elbow.quaternion).invert().multiply(q2);
}

/* ---------- a whole person ---------- */

const scatter = { width: [0.42, 0.2, 0.13], color: '#ff6038', through: 0.12 };
const cloth = (color, kind = 'fabric', o = {}) => surface(kind, color, 0.82, { fuzz: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.5), sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#fff'), 0.4), ...o });

function materials(o) {
  const c = o.colors, skin = (extra = {}) => surface('vinyl', c.skin, 0.46, { scatter, fuzz: '#ffb898', ...extra }), hue = new THREE.Color(c.skin).getHSL({});
  const face = paintFace({ blush: hue.l < 0.45 ? 0.26 : 0.36, blushColor: hue.l < 0.45 ? '206,66,46' : '240,98,84', brow: { color: c.brow || c.hair }, ...o.face, ...(o.face.brow ? { brow: { color: c.brow || c.hair, ...o.face.brow } } : {}) });
  const fabric = (key, fallback) => { const v = c[key] || fallback; return Array.isArray(v) ? cloth(v[0], v[1]) : cloth(v); };
  const topDecal = o.print ? { decal: { map: o.print, box: [0, 0.165, 0.15, 0.15] } } : {}, top = Array.isArray(c.top) ? c.top : [c.top, 'fabric'];
  const metal = surface('metal', c.metal || '#d6d9de', 0.2, { metalness: 1 });
  return {
    skin: skin(), face: skin({ decal: { ...face, box: [0, 0, 2 * U, 2 * U] } }),
    hair: surface('hair', c.hair, 0.5, { fuzz: new THREE.Color(c.hair).lerp(new THREE.Color('#ffd9b0'), 0.35), scatter: { width: [0.14, 0.11, 0.09], color: c.hair, through: 0.12 } }),
    top: cloth(top[0], top[1], topDecal), sleeve: fabric('sleeve', c.top), rib: fabric('rib', top[0]), inner: cloth((c.inner || '#f2efe8'), 'fabric', o.innerPrint ? { decal: { map: o.innerPrint, box: [0, 0.175, 0.13, 0.13] } } : {}), innerRib: fabric('innerRib', c.inner || '#f2efe8'),
    band: fabric('band', top[0]), bottom: fabric('bottom', ['#26262b', 'denim']), turnup: fabric('turnup', c.bottom || '#26262b'), tied: fabric('tied', ['#e0a51c', 'plaid']), drape: fabric('drape', '#d9632b'),
    apron: fabric('apron', '#202024'), scarf: fabric('scarf', '#c33a26'), hat: fabric('hat', '#1c1c20'), tie: fabric('tie', '#d8432f'), string: fabric('string', '#f3efe6'),
    boot: surface('leather', c.boot || '#1b1b1e', 0.42, { clearcoat: 0.3, clearcoatRoughness: 0.35 }), sole: surface('vinyl', c.sole || '#141416', 0.6), cuff: cloth(c.cuff || '#1a1a1c'), lace: cloth(c.lace || '#1a1a1c'), sock: cloth(c.sock || '#f1ede4'), stripe: surface('vinyl', c.stripe || '#e5a51d', 0.4),
    thread: surface('vinyl', c.thread || new THREE.Color(top[0]).lerp(new THREE.Color(new THREE.Color(top[0]).getHSL({}).l > 0.5 ? '#6a5c4c' : '#ffffff'), 0.35), 0.7), seam: surface('vinyl', c.seam || '#d79a3d', 0.7),
    metal, button: surface('vinyl', c.button || '#f4efe4', 0.25), belt: surface('leather', c.belt || '#161618', 0.4), patch: surface('vinyl', c.patch || '#141416', 0.5), badge: surface('metal', '#f0b428', 0.3, { metalness: 0.9 }),
    frame: surface('vinyl', c.frame || '#101012', 0.16, { clearcoat: 1, clearcoatRoughness: 0.05 }), lens: new THREE.MeshPhysicalMaterial({ color: '#07080c', roughness: 0.04, metalness: 0.2, clearcoat: 1, iridescence: 0.5, iridescenceIOR: 1.6, side: THREE.DoubleSide }), clear: new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.1, roughness: 0.03, envMapIntensity: 2.5, depthWrite: false }),
    gear: surface('vinyl', c.gear || '#f2ead9', 0.3, { clearcoat: 0.6, clearcoatRoughness: 0.2 }), pad: surface('leather', '#2a2a2e', 0.6), strap: surface('leather', c.strap || '#18181a', 0.45), dial: surface('vinyl', '#f6f4ee', 0.2), bangle: surface('vinyl', c.bangle || '#c8352a', 0.2), nail: skin(),
  };
}

/** Builds one person from a description (see cast.js) */
export function person(o, seated) {
  const m = materials(o), r = chance(o.seed), root = new THREE.Group(), upper = new THREE.Group(), head = new THREE.Group(), hip = seated ? HIP : STAND;
  upper.position.y = hip; upper.rotation.x = o.lean ?? (seated ? 0.1 : 0);
  const low = new Builder(m);
  low.at(0, hip, 0, 0, () => { hips(low, seated, o); if (seated) for (const s of [-1, 1]) legWear(low, s, true, o); });
  if (seated) for (const s of [-1, 1]) boot(low, s * 0.073 + s * 0.003, 0.212, { kind: o.shoes, turn: s * 0.13 });
  root.add(low.build(), upper);

  const legs = [];
  if (!seated) for (const s of [-1, 1]) {
    const b = new Builder(m), joint = new THREE.Group();
    legWear(b, s, false, o); boot(b, s * 0.006, 0, { kind: o.shoes, y: -STAND, turn: s * 0.12 });
    joint.add(b.build()); joint.position.set(s * 0.056, STAND, 0); root.add(joint); legs.push(joint);
  }

  const body = new Builder(m); torso(body, o);
  body.add('skin', once('neck', () => sculpt((x, y, z) => stick(x, y, z, 0, 0.27, -0.004, 0, 0.41, 0.004, 0.05, 0.0475), [-0.07, 0.2, -0.07], [0.07, 0.48, 0.07], 0.006))); upper.add(body.build());
  const face = new Builder(m); face.add('face', once('head', () => sculpt(headShape, [-0.245, -0.255, -0.21], [0.245, 0.21, 0.225], 0.0062)));
  const extra = new Builder(m);
  hat = { cap: 20, beanie: 22, toque: 30, visor: 0 }[(o.wear || [])[0]] || 0;
  (HAIR[o.hair] || HAIR.none)(extra, r, o.hairOptions);
  hat = 0;
  if (o.beard !== undefined) beard(extra, o.beard);
  if (o.moustache) moustache(extra);
  for (const w of o.wear || []) { const [name, options] = Array.isArray(w) ? w : [w]; WEAR[name](extra, options); }
  head.add(face.build(), extra.build()); head.position.set(0, HEAD_Y, 0.012); upper.add(head);
  const arms = [-1, 1].map((s) => { const a = arm(m, s, o); upper.add(a.joint); return a; });

  const tilt = new THREE.Quaternion(), put = V(0, 0, 0);
  Object.assign(root.userData, {
    head, legs, arms, upper, hip,
    /** Moves a hand (0 right, 1 left). Everything is given in the person's own space, standing on the floor. */
    hand(i, at, fingers, palm) {
      tilt.copy(upper.quaternion).invert();
      reach(arms[i], put.set(...at).sub(upper.position).applyQuaternion(tilt), V(...fingers).applyQuaternion(tilt), V(...palm).applyQuaternion(tilt));
    },
  });
  return root;
}
