/*
 * Plays the filmed walk through the 3D restaurant behind the page, for phones, tablets and slow
 * computers (others see it drawn live, see live-player.js). Each part of the page belongs to
 * a stop. While it is being read, that stop's short loop plays; scrolling on to the next part moves
 * the camera there, picture by picture. (The film is made in studio/film.mjs.)
 */
import { followPage } from './position.js';

const files = import.meta.glob('../assets/walk/**/*.{webp,mp4,bin}', { query: '?url', import: 'default', eager: true });
export const film = (shape, name) => files[`../assets/walk/${shape}/${name}`];

/** Tall pictures for phones held upright, wide ones for everything else */
export const shapeNow = () => (window.innerWidth / window.innerHeight < 0.85 ? 'tall' : 'wide');
const SIZE = { wide: [1600, 900], tall: [720, 1280] };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Cheap phones get a lighter film from the start; others change over if they turn out to be slow */
const weak = () => (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;

/**
 * How much is asked of the device. size: of the pictures; skip: every how manieth picture of a move is
 * used; ahead and behind: pictures kept unpacked around the one shown (each takes about 4 MB at full size)
 */
const LEVELS = [
  { size: 1, skip: 1, ahead: 6, behind: 2, atOnce: 4 },
  { size: 0.75, skip: 2, ahead: 3, behind: 1, atOnce: 2 },
  null, // still pictures that melt into each other
];

/** A move as one downloaded file: its pictures are unpacked around the one being shown, and dropped again */
class Move {
  constructor(url) { this.url = url; this.blobs = null; this.ready = new Map(); this.busy = new Set(); this.wanted = new Set(); this.took = 0; }

  async load() {
    if (this.loading) return this.loading;
    this.loading = fetch(this.url).then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }).then((data) => {
      const view = new DataView(data), count = view.getUint32(0, true), blobs = [];
      let at = 4 + count * 4;
      for (let i = 0; i < count; i++) { const size = view.getUint32(4 + i * 4, true); blobs.push(new Blob([new Uint8Array(data, at, size)], { type: 'image/webp' })); at += size; }
      this.blobs = blobs;
    }).catch(() => { this.loading = null; });
    return this.loading;
  }

  /** Unpacks the pictures from k (0 to 1) on, in the direction of travel, and lets go of the others */
  prepare(k, way, level, width, onNew) {
    if (!this.blobs) return;
    const { skip, ahead, behind, atOnce } = level, last = Math.floor((this.blobs.length - 1) / skip), want = Math.round(k * last), order = [want];
    for (let d = 1; d <= ahead; d++) { order.push(want + d * way); if (d <= behind) order.push(want - d * way); }
    const list = order.filter((i) => i >= 0 && i <= last).map((i) => i * skip);
    this.wanted = new Set(list);
    for (const i of list) {
      if (this.busy.size >= atOnce) break;
      if (this.ready.has(i) || this.busy.has(i)) continue;
      const start = performance.now();
      this.busy.add(i);
      createImageBitmap(this.blobs[i], { resizeWidth: width }).catch(() => createImageBitmap(this.blobs[i])).then((b) => {
        this.took = this.took * 0.7 + (performance.now() - start) * 0.3;
        if (this.wanted.has(i)) this.ready.set(i, b); else b.close();
      }, () => {}).finally(() => { this.busy.delete(i); onNew(); });
    }
    // The nearest one stays until a better one is there, so the picture never falls back to a still
    const near = this.nearest(k);
    for (const [i, b] of this.ready) if (!this.wanted.has(i) && i !== near) { b.close(); this.ready.delete(i); }
  }

  nearest(k) {
    const want = k * (this.blobs.length - 1);
    let best = -1, gap = Infinity;
    for (const i of this.ready.keys()) if (Math.abs(i - want) < gap) { gap = Math.abs(i - want); best = i; }
    return best;
  }

  at(k) { return this.blobs ? this.ready.get(this.nearest(k)) : null; }

  drop() { this.wanted.clear(); for (const b of this.ready.values()) b.close(); this.ready.clear(); }
}

/**
 * @param {{ stage: HTMLElement, canvas: HTMLCanvasElement, page: HTMLElement, stops: number, calm: boolean, onStop: (i: number) => void }} o
 * `page` holds the parts, marked data-stop="0" and up. calm: no movement, one still picture per stop
 */
export function playWalk({ stage, canvas, page, stops, calm, onStop }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let shape, moves, stills, loops, now = null, shown = -1, frame = 0, last = 0, gone = false, dirty = true, drawn = null, way = 1;
  let level = calm ? 2 : weak() ? 1 : 0, slow = 0, restingSince = 0, timer = 0;

  const still = (i) => {
    if (i < 0 || i >= stops) return null;
    if (!stills[i]) { const img = new Image(); img.decoding = 'async'; img.src = film(shape, `still-${i}.webp`); img.onload = () => wake(); stills[i] = img; }
    return stills[i].complete && stills[i].naturalWidth ? stills[i] : null;
  };
  const move = (i) => (i < 0 || i >= stops - 1 ? null : (moves[i] ??= new Move(film(shape, `move-${i}.bin`))));
  const loop = (i) => {
    if (i < 0 || i >= stops || loops[i]) return loops[i];
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'auto', src: film(shape, `rest-${i}.mp4`) });
    v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.tabIndex = -1;
    v.className = 'walk-loop';
    // It is shown once it really plays, and goes back to its start out of sight
    v.addEventListener('playing', () => { v.running = true; wake(false); });
    v.addEventListener('pause', () => { v.running = false; setTimeout(() => { if (v.paused && v.src) v.currentTime = 0; }, 260); });
    v.addEventListener('canplay', () => wake(false));
    stage.append(v);
    return (loops[i] = v);
  };

  const removeLoop = (i) => { const v = loops[i]; if (!v) return; loops[i] = null; v.pause(); v.remove(); v.removeAttribute('src'); v.load(); };

  // Fetch what is near first; never the whole film at once
  let fetching = 0;
  function fetchNear(i, resting) {
    still(i); still(i + way);
    if (level === 2) return;
    // Each video takes one of the phone's few video players: one, or two where there is room
    if (resting) loop(i);
    if (level === 0) loop(i + way);
    for (const k of Object.keys(loops)) if (Math.abs(k - i) > (level ? 0 : 1)) removeLoop(k);
    const queue = (way > 0 ? [i, i - 1, i + 1] : [i - 1, i, i - 2]).map(move).filter((m) => m && !m.blobs && !m.loading);
    if (queue.length && fetching < (level ? 1 : 2)) { fetching++; queue[0].load().finally(() => { fetching--; if (!gone) { wake(); fetchNear(Math.round(now ?? 0), now === Math.round(now ?? 0)); } }); }
  }

  /** Unpacks what the camera needs now, or, at a stop, the start of the ways out of it */
  function prepare(i, k) {
    if (level === 2) return;
    const width = canvas.width, ready = () => wake(k > 0);
    if (k > 0) { move(i)?.prepare(k, way, LEVELS[level], width, ready); } else {
      const few = { ...LEVELS[level], ahead: 1, behind: 0 };
      move(i)?.prepare(0, 1, few, width, ready);
      move(i - 1)?.prepare(1, -1, few, width, ready);
    }
    moves.forEach((m, n) => { if (m && n !== i && (k > 0 || n !== i - 1)) m.drop(); });
  }

  const paint = (picture, alpha = 1) => { ctx.globalAlpha = alpha; ctx.drawImage(picture, 0, 0, canvas.width, canvas.height); };
  function draw(position) {
    const i = Math.min(Math.floor(position), stops - 1), k = position - i > 0.0005 ? position - i : 0;
    prepare(i, k);
    const between = k > 0 && level < 2 ? move(i)?.at(k) : null;
    if (between) { if (between !== drawn) paint(between); drawn = between; return; }
    drawn = null;
    // Until a move has arrived, its two ends melt into each other
    const a = still(i), b = k > 0 ? still(i + 1) : null;
    if (a) paint(a);
    if (b) paint(b, level === 2 ? clamp((k - 0.35) / 0.3, 0, 1) : k * k * (3 - 2 * k));
  }

  function setLevel(next) {
    level = next;
    slow = 0;
    moves.forEach((m) => m?.drop());
    if (level === 2) Object.keys(loops).forEach(removeLoop);
    setSize();
  }

  function step(stamp) {
    frame = 0;
    if (gone) return;
    const gap = stamp - last, target = place.now(), passed = Math.min(gap / 1000 || 0.016, 0.1);
    last = stamp;
    if (now === null || Math.abs(target - now) > 2.2) now = target; // jumped by a link: go straight there
    if (Math.abs(target - now) > 0.002) way = target > now ? 1 : -1;
    now += (target - now) * (1 - Math.exp(-passed * 8));
    if (Math.abs(target - now) < 0.0015) now = target;
    const at = Math.round(now), resting = now === at;
    if (at !== shown) { shown = at; onStop(at); }
    if (!resting) restingSince = 0; else restingSince ||= stamp;
    // Too slow for a while: the lighter film, then only stills. (30 pictures a second can be a phone saving power.)
    if (!resting && level < 2 && gap < 500) {
      const unpacking = moves[Math.floor(now)]?.took || 0;
      slow = gap > 45 || unpacking > (level ? 260 : 130) ? slow + 1 : Math.max(0, slow - 0.4);
      if (slow > 18) setLevel(level + 1);
    }
    // The video waits a moment, so that a quick scroll past a stop doesn't start it
    const settled = resting && stamp - restingSince > 140;
    fetchNear(at, settled);
    if (resting && !settled) { clearTimeout(timer); timer = setTimeout(() => wake(false), 160); }
    if (dirty || !resting) draw(now);
    dirty = false;
    loops.forEach((v, k) => {
      if (!v) return;
      const on = settled && k === at && v.readyState >= 3;
      if (on && v.paused) v.play().catch(() => {});
      v.classList.toggle('is-on', on && Boolean(v.running));
      if (!on && !v.paused) v.pause();
    });
    if (now !== target) wake(false);
  }
  function wake(redraw = true) { if (redraw) dirty = true; if (!frame && !gone) { frame = requestAnimationFrame(step); } }

  function setSize() {
    const k = LEVELS[level]?.size ?? 0.75;
    document.documentElement.toggleAttribute('data-light', level > 0); // the buttons hold still too, see index.css
    canvas.width = SIZE[shape][0] * k; canvas.height = SIZE[shape][1] * k;
    drawn = null; dirty = true;
  }

  function setShape() {
    const next = shapeNow();
    if (next !== shape) {
      Object.values(loops || {}).forEach((v) => v?.remove());
      Object.values(moves || {}).forEach((m) => m?.drop());
      shape = next; moves = []; stills = []; loops = [];
      setSize();
    }
  }
  const onSeen = () => { if (document.hidden) loops.forEach((v) => v?.pause()); else wake(); };
  setShape();
  const place = followPage(page, stops, (changed) => { if (changed) setShape(); wake(changed); });
  wake();
  document.addEventListener('visibilitychange', onSeen);

  return () => {
    gone = true;
    document.documentElement.removeAttribute('data-light');
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    place.stop();
    document.removeEventListener('visibilitychange', onSeen);
    Object.keys(loops).forEach(removeLoop);
    moves.forEach((m) => m?.drop());
  };
}
