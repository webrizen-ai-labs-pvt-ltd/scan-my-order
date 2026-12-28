// The live version by itself, for comparing it with the studio and measuring its speed
import { createLive } from '../src/restaurant/live.js';
import { rest, STOPS, travel } from '../src/restaurant/walk.js';
import shapes from '../src/assets/restaurant.bin?url';

const ask = new URLSearchParams(location.search), canvas = document.getElementById('view'), began = performance.now();
const live = await createLive(canvas, shapes);
const built = performance.now();
live.resize(Number(ask.get('w')) || 1440, Number(ask.get('h')) || 810);
const at = (view, t) => ({ ...view, story: typeof view.story === 'function' ? view.story(t) : view.story });
await live.prepare(rest(0, 'wide'));
const ready = performance.now();
live.draw(at(rest(0, 'wide'), 3), 3);
window.studio = Object.assign(live, { rest, travel, STOPS, canvas, at, times: { build: Math.round(built - began), prepare: Math.round(ready - built), first: Math.round(performance.now() - ready) } });
