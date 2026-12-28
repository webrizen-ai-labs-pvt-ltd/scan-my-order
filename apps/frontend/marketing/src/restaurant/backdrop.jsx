import { useEffect, useRef, useState } from 'react';
import { cn } from '@smo/ui/lib/utils';
import { film, playWalk, shapeNow } from './film-player';

/** Which side the words are on at each stop, so the picture is darkened only there. 'all' is for denser parts. */
const WORDS = ['left', 'left', 'left', 'right', 'left', 'all', 'all', 'top'];

/** Live 3D is for computers: a mouse, a wide window, and a graphics card to draw it */
function canDrawLive() {
  if (shapeNow() !== 'wide' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches || !('DecompressionStream' in window)) return false;
  if ((navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) < 4) return false;
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const facts = gl.getExtension('WEBGL_debug_renderer_info'), name = facts ? String(gl.getParameter(facts.UNMASKED_RENDERER_WEBGL)) : '';
  const fine = Boolean(gl.getExtension('EXT_color_buffer_float')) && !/swiftshader|llvmpipe|basic render/i.test(name);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return fine;
}

/** The 3D restaurant behind the whole landing page */
export function Backdrop({ page }) {
  const stage = useRef(null);
  const canvas = useRef(null);
  const liveBox = useRef(null);
  const [stop, setStop] = useState(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches || Boolean(navigator.connection?.saveData), box = liveBox.current;
    const playFilm = (still) => playWalk({ stage: stage.current, canvas: canvas.current, page: page.current, stops: WORDS.length, calm: still, onStop: setStop });
    let gone = false, endLive = null, endFilm = null;

    if (calm || !canDrawLive()) {
      endFilm = playFilm(calm);
    } else {
      // Pictures stand in until the live scene is ready, then it fades in over them
      endFilm = playFilm(true);
      const picture = document.createElement('canvas');
      picture.className = 'absolute inset-0 h-full w-full';
      box.append(picture);
      const changeToFilm = () => { if (gone) return; setLive(false); endFilm?.(); endFilm = playFilm(false); };
      import('./live-player')
        .then(({ playLive }) => playLive({ canvas: picture, page: page.current, onStop: setStop, onSlow: changeToFilm, gone: () => gone }))
        .then((end) => { if (gone) { end(); return; } endLive = end; setLive(true); })
        .catch((error) => { if (import.meta.env.DEV) console.error(error); changeToFilm(); });
    }
    return () => { gone = true; endLive?.(); endFilm?.(); box.replaceChildren(); };
  }, [page]);

  return (
    <div aria-hidden="true" className="fixed inset-x-0 top-0 -z-10 h-lvh overflow-hidden bg-[#0b0706]">
      {/* The first picture shows at once, before anything else has loaded */}
      <picture>
        <source media="(max-aspect-ratio: 17/20)" srcSet={film('tall', 'still-0.webp')} />
        <img src={film('wide', 'still-0.webp')} alt="" {...{ fetchpriority: 'high' }} className="absolute inset-0 h-full w-full object-cover" />
      </picture>
      <div ref={stage} className="absolute inset-0"><canvas ref={canvas} className="absolute inset-0 h-full w-full object-cover" /></div>
      <div ref={liveBox} className={cn('absolute inset-0 transition-opacity duration-700', live ? 'opacity-100' : 'opacity-0')} />
      {['left', 'right', 'all', 'top'].map((side) => <div key={side} className={cn('walk-shade', `walk-shade-${side}`, WORDS[stop] === side && 'is-on')} />)}
    </div>
  );
}
