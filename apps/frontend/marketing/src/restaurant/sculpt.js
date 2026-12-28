import * as THREE from 'three';

/* Smooth shapes from distance formulas: parts melt into each other like clay. */

const { abs, max, min, hypot, sin, floor } = Math;
export const clamp = (v, a, b) => max(a, min(b, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Join, and cut, with a soft seam of width k */
export const join = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
export const cut = (a, b, k) => -join(-a, b, k);
export const both = (a, b, k) => -join(-a, -b, k);
export const ball = (x, y, z, r) => hypot(x, y, z) - r;
export const egg = (x, y, z, a, b, c) => { const k = hypot(x / a, y / b, z / c), g = hypot(x / (a * a), y / (b * b), z / (c * c)); return g < 1e-9 ? -min(a, b, c) : (k * (k - 1)) / g; };
export const stick = (x, y, z, ax, ay, az, bx, by, bz, ra, rb = ra) => {
  const ex = bx - ax, ey = by - ay, ez = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const h = clamp((px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez), 0, 1);
  return hypot(px - ex * h, py - ey * h, pz - ez * h) - mix(ra, rb, h);
};
export const block = (x, y, z, a, b, c, r) => { const qx = abs(x) - a + r, qy = abs(y) - b + r, qz = abs(z) - c + r; return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r; };

const hash = (x, y, z) => { const n = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - floor(n); };
export const noise = (x, y, z) => {
  const i = floor(x), j = floor(y), k = floor(z), s = (t) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash(i, j, k), hash(i + 1, j, k), u), l(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), l(l(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), l(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
};
/** A soft crease: high along winding lines, low between them */
export const crease = (x, y, z) => { const n = 1 - abs(2 * noise(x, y, z) - 1); return n * n; };

/**
 * On the website nothing is sculpted: the shapes come finished from a file (see shapes.js). The code
 * that describes them still runs, to place joints, materials and movement, but gets this stand-in.
 */
export const finished = { shapes: null };
const standIn = () => {
  const g = new THREE.BufferGeometry();
  for (const [n, size] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(size * 3), size));
  return g.setIndex([0, 1, 2]);
};

/**
 * Turns a distance formula into a mesh. Empty space is skipped in blocks, and every point is
 * moved onto the true surface, so shapes stay smooth at a modest size.
 */
export function sculpt(shape, [x0, y0, z0], [x1, y1, z1], cell) {
  if (finished.shapes) return standIn();
  const B = 5, nx = Math.ceil((x1 - x0) / cell / B) * B + 1, ny = Math.ceil((y1 - y0) / cell / B) * B + 1, nz = Math.ceil((z1 - z0) / cell / B) * B + 1;
  const values = new Float32Array(nx * ny * nz), at = (i, j, k) => (k * ny + j) * nx + i;
  const busy = [];
  const reach = B * cell * 0.87 * 1.9 + 0.012;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = shape(x0 + (i + B / 2) * cell, y0 + (j + B / 2) * cell, z0 + (k + B / 2) * cell), far = abs(c) > reach;
    if (!far) busy.push([i, j, k]);
    for (let kk = k; kk < min(k + B, nz); kk++) for (let jj = j; jj < min(j + B, ny); jj++) for (let ii = i; ii < min(i + B, nx); ii++) values[at(ii, jj, kk)] = far ? c : shape(x0 + ii * cell, y0 + jj * cell, z0 + kk * cell);
  }
  const ids = new Int32Array(nx * ny * nz).fill(-1), points = [], normals = [], index = [], e = cell * 0.4;
  const v = new Float32Array(8), done = new Uint8Array(nx * ny * nz), cells = [];
  for (const [bi, bj, bk] of busy) for (let k = max(bk - 1, 0); k < min(bk + B, nz - 1); k++) for (let j = max(bj - 1, 0); j < min(bj + B, ny - 1); j++) for (let i = max(bi - 1, 0); i < min(bi + B, nx - 1); i++) {
    if (done[at(i, j, k)]) continue;
    done[at(i, j, k)] = 1; cells.push(i, j, k);
    let inside = 0;
    for (let c = 0; c < 8; c++) { const d = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; v[c] = d; if (d < 0) inside++; }
    if (!inside || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (a === b || v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += (a >> 2) + (bit === 4 ? t : 0); n++;
    }
    let x = x0 + (i + sx / n) * cell, y = y0 + (j + sy / n) * cell, z = z0 + (k + sz / n) * cell, gx, gy, gz;
    for (let pass = 0; pass < 2; pass++) {
      gx = shape(x + e, y, z) - shape(x - e, y, z); gy = shape(x, y + e, z) - shape(x, y - e, z); gz = shape(x, y, z + e) - shape(x, y, z - e);
      const g = hypot(gx, gy, gz) || 1, d = clamp((shape(x, y, z) * 2 * e) / g, -cell * 0.5, cell * 0.5);
      gx /= g; gy /= g; gz /= g;
      if (!pass) { x -= gx * d; y -= gy * d; z -= gz * d; }
    }
    ids[at(i, j, k)] = points.length / 3;
    points.push(x, y, z); normals.push(gx, gy, gz);
  }
  const face = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d); };
  for (let c = 0; c < cells.length; c += 3) {
    const i = cells[c], j = cells[c + 1], k = cells[c + 2];
    if (!i || !j || !k) continue;
    const o = values[at(i, j, k)] < 0;
    if (o !== values[at(i + 1, j, k)] < 0) face(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], !o);
    if (o !== values[at(i, j + 1, k)] < 0) face(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], !o);
    if (o !== values[at(i, j, k + 1)] < 0) face(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], !o);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((points.length / 3) * 2), 2));
  g.setIndex(index);
  return g;
}

/** Where a shape's surface is, looking straight at it from the front (+z), or from any direction */
export function touch(shape, x, y, z = 0.6, dx = 0, dy = 0, dz = -1) {
  if (finished.shapes) return [x, y, 0.1];
  const from = [x, y, z - (dz ? 0.1 : 0)];
  for (let i = 0; i < 90; i++) { const d = shape(x, y, z); if (d < 0.0004) break; if (hypot(x - from[0], y - from[1], z - from[2]) > 0.75) return [from[0], from[1], 0]; x += dx * d * 0.7; y += dy * d * 0.7; z += dz * d * 0.7; }
  return [x, y, z];
}

/** A ribbon or tube along points. `width` and `thick` are functions of 0..1 along it; `out(p)` says which way is up */
export function sweep(list, width, thick, out, { steps = 26, sides = 16, ridges = 0 } = {}) {
  if (finished.shapes) return standIn();
  const curve = new THREE.CatmullRomCurve3(list.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const pos = [], uv = [], index = [], p = new THREE.Vector3(), t = new THREE.Vector3(), o = new THREE.Vector3(), s = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    curve.getPoint(k, p); curve.getTangent(k, t);
    o.set(...out([p.x, p.y, p.z])); o.addScaledVector(t, -o.dot(t)).normalize(); s.crossVectors(t, o).normalize();
    const w = max(width(k), 1e-4), h = max(thick(k), 1e-4);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), bump = 1 + (ridges && q > 0 ? ridges * Math.cos(c * 7) * q : 0);
      pos.push(p.x + s.x * c * w + o.x * q * h * bump, p.y + s.y * c * w + o.y * q * h * bump, p.z + s.z * c * w + o.z * q * h * bump);
      uv.push(j / sides, k);
      if (i < steps) { const a0 = i * sides + j, a1 = i * sides + ((j + 1) % sides), b0 = a0 + sides, b1 = a1 + sides; index.push(a0, b0, a1, a1, b0, b1); }
    }
  }
  for (const [base, flip] of [[0, false], [steps * sides, true]]) for (let j = 1; j < sides - 1; j++) index.push(base, ...(flip ? [base + j + 1, base + j] : [base + j, base + j + 1]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
