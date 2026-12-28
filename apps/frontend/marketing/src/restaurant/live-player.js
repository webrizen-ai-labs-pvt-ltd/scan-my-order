import shapesUrl from '../assets/restaurant.bin?url';
import { createLive } from './live.js';
import { followPage } from './position.js';
import { rest, STOPS, travel } from './walk.js';

const STEPS = [1, 0.85, 0.72, 0.6, 0.5]; // picture sizes to fall back to when the computer is slow
const MOST = 2.1e6; // pixels drawn, at most; larger windows are enlarged from this
const QUIET = [5, 6]; // stops covered by long text: half the frames are enough there

/**
 * Draws the restaurant live behind the page. Resolves once the first picture is on the canvas, or
 * throws, and then the film is used. `onSlow` is called if the computer can't keep up after all.
 * @param {{ canvas: HTMLCanvasElement, page: HTMLElement, onStop: (i: number) => void, onSlow: () => void, gone: () => boolean }} o
 */
export async function playLive({ canvas, page, onStop, onSlow, gone }) {
  const live = await createLive(canvas, shapesUrl);
  if (gone()) { live.dispose(); return () => {}; }
  const stops = STOPS.length, mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let step = 0, now = null, shown = -1, frame = 0, last = 0, time = 3, ended = false, slow = 0, skip = false;
  const place = followPage(page, stops, (changed) => { if (changed) setSize(); });

  function setSize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight, dense = Math.min(window.devicePixelRatio || 1, 1.5);
    const k = Math.min(dense, Math.sqrt(MOST / (w * h))) * STEPS[step];
    live.resize(w * k, h * k);
  }

  function view(position) {
    const i = Math.min(Math.floor(position), stops - 1), k = position - i;
    const v = k > 0.0002 ? travel(i, k, 'wide', time) : rest(i, 'wide'), story = typeof v.story === 'function' ? v.story(time) : v.story;
    // The mouse moves the viewer's head a little, so near things slide past far ones
    const [ex, ey, ez] = v.eye, [lx, ly, lz] = v.look, dx = lx - ex, dy = ly - ey, dz = lz - ez, far = Math.hypot(dx, dy, dz), flat = Math.hypot(dx, dz) || 1, reach = far * 0.035;
    return { ...v, story, eye: [ex + (-dz / flat) * mouse.x * reach, ey - mouse.y * reach * 0.6, ez + (dx / flat) * mouse.x * reach] };
  }

  function draw(stamp) {
    frame = requestAnimationFrame(draw);
    const gap = stamp - last;
    if (gap < 11) return; // on fast screens, 60 to 72 pictures a second are enough
    const target = place.now(), quiet = now !== null && Math.abs(target - now) < 0.002 && QUIET.includes(Math.round(now));
    if (quiet && (skip = !skip)) return;
    const passed = Math.min(gap / 1000, 0.1);
    last = stamp;
    time += passed;
    if (now === null || Math.abs(target - now) > 2.2) { now = target; live.jump(); }
    now += (target - now) * (1 - Math.exp(-passed * 5));
    if (Math.abs(target - now) < 0.0005) now = target;
    const ease = 1 - Math.exp(-passed * 4);
    mouse.x += (mouse.tx - mouse.x) * ease; mouse.y += (mouse.ty - mouse.y) * ease;
    const at = Math.round(now);
    if (at !== shown) { shown = at; onStop(at); }
    live.draw(view(now), time);
    // Too slow for a while: a smaller picture. Still too slow at the smallest: over to the film.
    if (quiet || gap > 400 || time < 5) return;
    slow = gap > 24 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow < 25) return;
    slow = 0;
    if (step < STEPS.length - 1) { step++; setSize(); } else if (gap > 34) { end(); onSlow(); }
  }

  const onMouse = (e) => { mouse.tx = (e.clientX / window.innerWidth) * 2 - 1; mouse.ty = (e.clientY / window.innerHeight) * 2 - 1; };
  const onSeen = () => { cancelAnimationFrame(frame); if (!document.hidden && !ended) { last = performance.now(); frame = requestAnimationFrame(draw); } };
  const onLost = (e) => { e.preventDefault(); if (!ended) { end(); onSlow(); } };
  function end() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(frame);
    place.stop();
    window.removeEventListener('pointermove', onMouse);
    document.removeEventListener('visibilitychange', onSeen);
    canvas.removeEventListener('webglcontextlost', onLost);
    live.dispose();
  }

  setSize();
  now = place.now();
  await live.prepare(view(now));
  if (gone()) { end(); return () => {}; }
  // Every stop is drawn once, unseen, so that nothing has to be fetched or prepared while scrolling
  for (let i = 0; i < stops; i++) {
    live.jump();
    live.draw(view(i), time);
    await new Promise((r) => { setTimeout(r, 16); });
    if (gone()) { end(); return () => {}; }
  }
  now = place.now();
  live.jump();
  for (let i = 0; i < 3; i++) live.draw(view(now), time);
  live.settled();
  window.addEventListener('pointermove', onMouse, { passive: true });
  document.addEventListener('visibilitychange', onSeen);
  canvas.addEventListener('webglcontextlost', onLost);
  onSeen();
  return end;
}
