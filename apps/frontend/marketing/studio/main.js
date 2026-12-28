// The 3D model by itself, for judging the look. Not part of the website.
// ?w=1600&h=1000 sets the size; studio.shoot(...) draws one picture.
import { createStage } from './stage.js';
import { CLOCK, rest, STOPS, travel } from '../src/restaurant/walk.js';

const ask = new URLSearchParams(location.search);
const width = Number(ask.get('w')) || 1600, height = Number(ask.get('h')) || 1000;
const canvas = document.getElementById('view');
canvas.width = width;
canvas.height = height;

export const VIEWS = {
  room: { eye: [10.6, 7.6, 13.4], look: [-0.1, 0.75, -0.2], lens: 29 },
  table: { eye: [4.1, 2.25, 7.1], look: [-0.7, 0.95, 1.6], lens: 28 },
  kitchen: { eye: [4.6, 2.5, 2.6], look: [1.5, 1.2, -3.3], lens: 38 },
  windows: { eye: [3.6, 1.55, 3.9], look: [-3.6, 1.12, 0.3], lens: 40 },
};
/** The camera's way through one order, for the video: time, where it stands, what it looks at, lens */
const PATH = [
  [0, [10.6, 7.4, 13.2], [-0.1, 0.8, -0.2], 28],
  [2.1, [4.9, 2.9, 7.4], [0.3, 0.95, 0.9], 27],
  [4.3, [2.15, 2.0, 2.0], [1.15, 1.45, -3.4], 40],
  [6.6, [2.0, 1.95, 2.0], [1.1, 1.2, -2.6], 40],
  [9.4, [2.15, 1.6, 2.15], [0.45, 1.02, 0.35], 46],
  [12.2, [0.7, 2.2, 3.7], [-3.5, 1.15, -1.2], 36],
  [14.6, [7.4, 5.2, 11.2], [-0.4, 0.8, -0.1], 28],
];
export function cameraAt(time) {
  let i = PATH.findIndex((k) => k[0] > time);
  if (i < 1) i = i < 0 ? PATH.length - 1 : 1;
  const pick = (n) => PATH[Math.max(0, Math.min(PATH.length - 1, n))];
  const [p0, p1, p2, p3] = [pick(i - 2), pick(i - 1), pick(i), pick(i + 1)];
  const span = p2[0] - p1[0], t = Math.max(0, Math.min(1, (time - p1[0]) / span));
  // A smooth curve through the points, with speed matched on both sides of each
  const curve = (a, b, c, d) => {
    const m1 = p2[0] === p0[0] ? 0 : ((c - a) / (p2[0] - p0[0])) * span, m2 = p3[0] === p1[0] ? 0 : ((d - b) / (p3[0] - p1[0])) * span;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 * 0.8 + (3 * t2 - 2 * t3) * c + (t3 - t2) * m2 * 0.8;
  };
  const list = (k) => [0, 1, 2].map((n) => curve(p0[k][n], p1[k][n], p2[k][n], p3[k][n]));
  return { eye: list(1), look: list(2), lens: curve(p0[3], p1[3], p2[3], p3[3]) };
}
await document.fonts.load('700 30px "DM Sans"').catch(() => {});
window.studio = Object.assign(await createStage(canvas, width, height), { VIEWS, canvas, cameraAt, rest, travel, STOPS, CLOCK });
document.title = 'ready';
