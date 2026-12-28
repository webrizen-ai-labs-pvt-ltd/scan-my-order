const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Where the visitor is on the walk, from how far the page is scrolled: 2 is the third stop, 2.4 is
 * on the way from there to the next. The parts of the page are marked data-stop="0" and up.
 */
export function followPage(page, stops, onChange) {
  let spans = [], half = 0, wide = 0;
  function measure() {
    // A phone's address bar comes and goes while scrolling, and that must not move the camera
    if (window.innerWidth !== wide || Math.abs(window.innerHeight / 2 - half) > half * 0.25) { wide = window.innerWidth; half = window.innerHeight / 2; }
    const base = window.scrollY;
    spans = Array.from({ length: stops }, () => [Infinity, -Infinity]);
    for (const part of page.querySelectorAll('[data-stop]')) {
      const box = part.getBoundingClientRect(), s = spans[Number(part.dataset.stop)];
      s[0] = Math.min(s[0], box.top + base); s[1] = Math.max(s[1], box.bottom + base);
    }
    // Around the middle of a part the camera rests, so nobody has to stop at one exact spot
    const slack = half * 0.3;
    spans = spans.map(([a, b]) => { const mid = (a + b) / 2, reach = Math.max((b - a) / 2 - half, slack); return [mid - reach, mid + reach]; });
  }
  const remeasure = () => { measure(); onChange(true); }, onScroll = () => onChange(false), size = new ResizeObserver(remeasure);
  measure();
  size.observe(page);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', remeasure);
  return {
    now() {
      const y = window.scrollY + half;
      for (let i = 0; i < stops; i++) {
        if (y <= spans[i][1]) { if (i === 0 || y >= spans[i][0]) return i; const a = spans[i - 1][1]; return i - 1 + clamp((y - a) / (spans[i][0] - a || 1), 0, 1); }
      }
      return stops - 1;
    },
    stop() { size.disconnect(); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', remeasure); },
  };
}
