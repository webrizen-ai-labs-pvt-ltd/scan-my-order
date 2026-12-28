import * as THREE from 'three';

/*
 * The landing page's walk through the restaurant. At each stop the camera rests and life goes on
 * in a loop; between stops the visitor's scrolling moves the camera, and the story of the order.
 * `shift` slides the picture sideways or up to leave room for the words.
 */
const END = 14.6;
export const STOPS = [
  { name: 'outside', story: () => 0.02, eye: [10.4, 6.6, 13.6], look: [0, 0.9, -0.1], wide: { lens: 32, shift: [-0.17, 0.0] }, tall: { lens: 47, shift: [0, -0.2] } },
  { name: 'table', story: (t) => 0.42 + ((t % 1.5) + 1.5) % 1.5, eye: [-0.05, 1.42, 2.15], look: [1.12, 1.0, 0.7], wide: { lens: 34, shift: [-0.2, 0] }, tall: { lens: 50, shift: [0.0, -0.17] } },
  { name: 'kitchen', story: () => 5, eye: [2.05, 1.95, 1.0], look: [1.35, 1.6, -3.5], wide: { lens: 37, shift: [-0.17, 0.02] }, tall: { lens: 54, shift: [-0.02, -0.17] } },
  { name: 'served', story: () => 10.2, eye: [2.05, 1.62, 2.35], look: [0.3, 1.05, 0.25], wide: { lens: 38, shift: [0.2, 0] }, tall: { lens: 58, shift: [0, -0.17] } },
  { name: 'counter', story: () => 13.45, eye: [-1.75, 1.75, -2.75], look: [-4.1, 1.22, -1.55], wide: { lens: 38, shift: [-0.17, 0] }, tall: { lens: 66, shift: [-0.03, -0.26] } },
  { name: 'overview', story: () => END + 0.02, eye: [0.4, 9.2, 9.8], look: [0, 0.1, 0.3], wide: { lens: 34, shift: [0, 0] }, tall: { lens: 58, shift: [0, 0] } },
  { name: 'wall', story: () => END + 0.02, eye: [-2.55, 2.15, 0.1], look: [-2.6, 1.72, -3.9], wide: { lens: 42, shift: [0, 0.06] }, tall: { lens: 58, shift: [0, 0] } },
  { name: 'night', story: () => END + 0.02, eye: [4.6, 3.3, 17.5], look: [0, 1.1, 0], wide: { lens: 27, shift: [0, -0.12] }, tall: { lens: 44, shift: [0, -0.16] }, look2: 'night' },
];
/** Places the camera passes on the way to the next stop, so it never goes through a lamp, a beam or a guest */
const VIA = [
  [[4.2, 3.0, 7.4], [0.7, 1.72, 3.9]],
  [[1.0, 1.72, 2.05]],
  [],
  [[0.7, 2.2, 1.75], [-0.95, 2.2, 0.15]],
  [[-1.2, 3.3, -1.0], [-0.3, 6.0, 4.0]],
  [[-0.9, 5.6, 4.4], [-2.2, 3.35, 0.9]],
  [[-2.5, 3.15, 0.35], [-0.6, 3.7, 6.5]],
];

const smooth = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
const vector = (p) => new THREE.Vector3(...p);

/** What the camera sees on the way from stop i to the next; k runs from 0 to 1 */
/** When the people's own time stands at each stop, so every clip picks up where the last one ended */
export const CLOCK = [3, 6, 8.5, 11, 14, 17, 20, 23];
const paths = new Map();
const pathOf = (i) => { if (!paths.has(i)) paths.set(i, new THREE.CatmullRomCurve3([STOPS[i].eye, ...VIA[i], STOPS[i + 1].eye].map(vector), false, 'centripetal')); return paths.get(i); };
/** `clock`: the people's own time, when it runs by itself (live) and not with the scrolling (film) */
export function travel(i, k, shape, clock) {
  const a = STOPS[i], b = STOPS[i + 1], e = smooth(k), path = pathOf(i);
  // Look from one subject to the other at an even turning speed
  const eye = path.getPointAt(e), ways = [vector(a.look).sub(vector(a.eye)), vector(b.look).sub(vector(b.eye))].map((v) => v.normalize());
  const way = ways[0].clone().lerp(ways[1], e).normalize(), far = mix(vector(a.look).distanceTo(vector(a.eye)), vector(b.look).distanceTo(vector(b.eye)), e);
  const toB = vector(b.look).sub(eye).normalize(), toA = vector(a.look).sub(eye).normalize();
  way.lerp(toA.lerp(toB, e), 4 * e * (1 - e) * 0.7).normalize();
  const from = a.story(clock ?? CLOCK[i]), to = b.story(clock ?? CLOCK[i + 1]);
  return { eye: eye.toArray(), look: eye.clone().addScaledVector(way, far).toArray(), lens: mix(a[shape].lens, b[shape].lens, e), shift: a[shape].shift.map((v, n) => mix(v, b[shape].shift[n], e)), story: mix(from, Math.max(to, from), k), time: mix(CLOCK[i], CLOCK[i + 1], k), look2: [a.look2 || 'cinema', b.look2 || 'cinema', e] };
}
export function rest(i, shape) {
  const s = STOPS[i];
  return { eye: s.eye, look: s.look, lens: s[shape].lens, shift: s[shape].shift, story: s.story, look2: [s.look2 || 'cinema', s.look2 || 'cinema', 0] };
}
