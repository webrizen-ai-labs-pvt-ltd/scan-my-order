import * as THREE from 'three';

/** Faces are painted, as on a vinyl figure. Units: 1 = half the width of the head; +x is the person's left. */
const SIZE = 1024;

function eye(ctx, gloss, side, o) {
  const { iris = '#5a3a28', lid = 0, lash = 'soft', gaze = [0, 0], white = '#fbf8f4', wide = 1, tall = 1, line = '#1d1210' } = o;
  const w = 0.205 * wide, h = 0.25 * tall, cx = side * 0.43, cy = -0.1;
  const top = h * (1 - lid * 1.15), slant = o.slant || 0;
  const outline = (c) => { // drawn for the person's left eye, mirrored for the right
    c.beginPath();
    c.moveTo(-w, -h * 0.12);
    c.bezierCurveTo(-w * 0.96, top * 0.82, -w * 0.4, top * 1.06 - slant * 0.06, w * 0.12, top * 1.04);
    c.bezierCurveTo(w * 0.66, top * 1.02 + slant * 0.05, w * 1.02, top * 0.62 + slant * 0.09, w * 1.04, h * 0.02);
    c.bezierCurveTo(w * 1.0, -h * 0.62, w * 0.55, -h * 0.98, 0, -h * 0.98);
    c.bezierCurveTo(-w * 0.55, -h * 0.98, -w * 0.94, -h * 0.66, -w, -h * 0.12);
  };
  ctx.save(); ctx.translate(cx, cy); ctx.scale(side, 1);
  if (o.happy) { // smiling, closed
    ctx.lineCap = 'round'; ctx.strokeStyle = line; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(-w * 0.95, -0.03); ctx.quadraticCurveTo(0, h * 1.15, w * 1.0, -0.05); ctx.stroke();
    ctx.lineWidth = 0.028;
    for (const k of [0, 1]) { ctx.beginPath(); ctx.moveTo(w * (0.86 - k * 0.24), h * (0.16 + k * 0.17)); ctx.lineTo(w * (1.2 - k * 0.12), h * (0.4 + k * 0.2)); ctx.stroke(); }
    ctx.restore();
    return;
  }
  outline(ctx); ctx.fillStyle = white; ctx.fill();
  gloss.save(); gloss.translate(cx, cy); gloss.scale(side, 1); outline(gloss); gloss.fillStyle = '#fff'; gloss.fill(); gloss.restore();
  ctx.save(); outline(ctx); ctx.clip();
  const ix = gaze[0] * side * 0.07 - w * 0.02, iy = gaze[1] * 0.07 - h * 0.04, rx = w * 0.72, ry = h * 0.8;
  const c = new THREE.Color(iris), css = (k) => `#${c.clone().multiplyScalar(k).getHexString()}`, lightCss = `#${c.clone().lerp(new THREE.Color('#ffe9d2'), 0.45).getHexString()}`;
  let g = ctx.createLinearGradient(0, iy + ry, 0, iy - ry);
  g.addColorStop(0, css(0.22)); g.addColorStop(0.45, css(0.75)); g.addColorStop(1, lightCss);
  ctx.beginPath(); ctx.ellipse(ix, iy, rx, ry, 0, 0, 7); ctx.fillStyle = css(0.18); ctx.fill();
  ctx.beginPath(); ctx.ellipse(ix, iy, rx * 0.9, ry * 0.92, 0, 0, 7); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = lightCss; ctx.globalAlpha = 0.35; ctx.lineWidth = 0.008;
  for (let i = 0; i < 26; i++) { const a = Math.PI + (i / 25) * Math.PI; ctx.beginPath(); ctx.moveTo(ix + Math.cos(a) * rx * 0.5, iy + Math.sin(a) * ry * 0.5); ctx.lineTo(ix + Math.cos(a) * rx * 0.84, iy + Math.sin(a) * ry * 0.86); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.ellipse(ix, iy + ry * 0.06, rx * 0.46, ry * 0.5, 0, 0, 7); ctx.fillStyle = css(0.06); ctx.fill();
  // The lid's shadow, then light in the eye (always from the same side)
  g = ctx.createLinearGradient(0, top * 1.05, 0, top * 1.05 - h * 0.5); g.addColorStop(0, 'rgba(40,18,14,.55)'); g.addColorStop(1, 'rgba(40,18,14,0)');
  ctx.fillStyle = g; ctx.fillRect(-w * 1.2, -h, w * 2.4, h * 2.2);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(ix - side * rx * 0.34, Math.min(iy + ry * 0.42, top - 0.075), rx * 0.27, ry * 0.21, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.ellipse(ix + side * rx * 0.4, iy - ry * 0.46, rx * 0.13, ry * 0.1, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  ctx.restore();
  // Upper lash line, thick in the middle, with a flick at the outside
  const flick = { soft: 0.16, cat: 0.34, plain: 0.05 }[lash], heavy = { soft: 0.062, cat: 0.075, plain: 0.05 }[lash];
  ctx.fillStyle = line; ctx.beginPath();
  ctx.moveTo(-w * 1.04, -h * 0.1);
  ctx.bezierCurveTo(-w, top * 0.84, -w * 0.42, top * 1.1 + heavy * 0.7 - slant * 0.06, w * 0.12, top * 1.05 + heavy);
  ctx.bezierCurveTo(w * 0.7, top * 1.04 + heavy + slant * 0.05, w * 1.05, top * 0.7 + heavy * 0.8 + slant * 0.1, w * (1.12 + flick), h * (0.18 + flick * 1.15) + slant * 0.1);
  ctx.bezierCurveTo(w * 1.16, h * 0.16, w * 1.1, h * 0.06, w * 1.05, -h * 0.02);
  ctx.bezierCurveTo(w * 1.0, top * 0.62 + slant * 0.09, w * 0.66, top * 0.99 + slant * 0.05, w * 0.12, top * 1.01);
  ctx.bezierCurveTo(-w * 0.4, top * 1.02 - slant * 0.06, -w * 0.94, top * 0.78, -w * 1.04, -h * 0.1);
  ctx.fill();
  if (lash !== 'plain') {
    ctx.strokeStyle = line; ctx.lineCap = 'round'; ctx.lineWidth = 0.022;
    for (const [x, y, u, v] of [[1.0, 0.36, 1.26, 0.56], [0.82, 0.66, 1.04, 0.9]].slice(0, lash === 'cat' ? 2 : 1)) { ctx.beginPath(); ctx.moveTo(w * x, top * y + 0.02); ctx.lineTo(w * u, top * v + 0.03); ctx.stroke(); }
    ctx.lineWidth = 0.014;
    for (const x of [0.42, 0.64]) { ctx.beginPath(); ctx.moveTo(w * x, -h * (1.02 - x * 0.3)); ctx.lineTo(w * (x + 0.08), -h * (1.2 - x * 0.3)); ctx.stroke(); }
  }
  ctx.strokeStyle = 'rgba(120,48,30,.5)'; ctx.lineWidth = 0.013; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-w * 0.62, top * 1.06 + heavy + 0.03); ctx.quadraticCurveTo(w * 0.15, top * 1.2 + heavy + 0.045, w * 0.92, top * 0.96 + heavy + 0.02); ctx.stroke();
  ctx.restore();
}

export function paintFace(o) {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d'); x.translate(SIZE / 2, SIZE / 2); x.scale(SIZE / 2, -SIZE / 2); return [c, x]; };
  const [face, ctx] = make(), [shine, gloss] = make();
  const blush = o.blush ?? 0.4, red = o.blushColor || '236,96,78';
  for (const s of [-1, 1]) {
    const g = ctx.createRadialGradient(s * 0.6, -0.42, 0, s * 0.6, -0.42, 0.3);
    g.addColorStop(0, `rgba(${red},${blush})`); g.addColorStop(0.5, `rgba(${red},${blush * 0.5})`); g.addColorStop(1, `rgba(${red},0)`);
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
  }
  { const g = ctx.createRadialGradient(0, -0.3, 0, 0, -0.3, 0.12); g.addColorStop(0, `rgba(${red},${blush * 0.55})`); g.addColorStop(1, `rgba(${red},0)`); ctx.fillStyle = g; ctx.fillRect(-0.2, -0.5, 0.4, 0.4); }
  if (o.stubble) {
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, -0.72, 0.62, 0.36, 0, 0, 7); ctx.filter = 'blur(26px)'; ctx.fillStyle = `rgba(40,26,22,${o.stubble})`; ctx.fill(); ctx.restore();
  }
  if (o.freckles) for (let i = 0; i < 22; i++) { const s = i % 2 ? 1 : -1, r = (n) => { const v = Math.sin(i * 91.7 + n * 47.3) * 1000; return v - Math.floor(v); }; ctx.fillStyle = 'rgba(150,72,40,.5)'; ctx.beginPath(); ctx.arc(s * (0.3 + r(1) * 0.42), -0.33 - r(2) * 0.15, 0.009 + r(3) * 0.007, 0, 7); ctx.fill(); }
  for (const s of [-1, 1]) eye(ctx, gloss, s, o);
  // Brows
  const b = { color: '#2a1a14', y: 0.29, angle: 0, thick: 0.045, long: 0.17, ...o.brow };
  for (const s of [-1, 1]) {
    ctx.save(); ctx.translate(s * 0.42, b.y); ctx.scale(s, 1); ctx.rotate(b.angle + (s > 0 ? b.tilt || 0 : 0));
    ctx.fillStyle = b.color; ctx.beginPath(); ctx.moveTo(-b.long, -b.thick * 0.5);
    ctx.quadraticCurveTo(-b.long * 0.2, b.thick * 1.1, b.long * 1.15, -b.thick * 0.35); ctx.quadraticCurveTo(-b.long * 0.05, b.thick * 0.1, -b.long * 0.94, -b.thick * 1.25);
    ctx.quadraticCurveTo(-b.long * 1.1, -b.thick * 0.9, -b.long, -b.thick * 0.5); ctx.fill(); ctx.restore();
  }
  // Mouth
  const m = o.mouth || 'smile', y = -0.545; ctx.lineCap = 'round'; ctx.strokeStyle = o.lip || '#9a3f34'; ctx.lineWidth = 0.022;
  ctx.beginPath();
  if (m === 'smile') { ctx.moveTo(-0.105, y + 0.03); ctx.quadraticCurveTo(0, y - 0.055, 0.105, y + 0.03); ctx.stroke(); }
  if (m === 'smirk') { ctx.moveTo(-0.075, y - 0.005); ctx.quadraticCurveTo(0.02, y - 0.03, 0.1, y + 0.04); ctx.stroke(); }
  if (m === 'flat') { ctx.moveTo(-0.055, y - 0.014); ctx.quadraticCurveTo(0, y + 0.026, 0.055, y - 0.014); ctx.stroke(); }
  if (m === 'open') {
    ctx.moveTo(-0.13, y + 0.045); ctx.quadraticCurveTo(0, y + 0.012, 0.13, y + 0.045); ctx.bezierCurveTo(0.11, y - 0.13, -0.11, y - 0.13, -0.13, y + 0.045); ctx.fillStyle = '#6b1f1c'; ctx.fill(); ctx.lineWidth = 0.016; ctx.stroke();
    ctx.save(); ctx.clip(); ctx.fillStyle = '#fff'; ctx.fillRect(-0.1, y + 0.002, 0.2, 0.05); ctx.fillStyle = '#e2726a'; ctx.beginPath(); ctx.ellipse(0, y - 0.1, 0.07, 0.05, 0, 0, 7); ctx.fill(); ctx.restore();
  }
  if (m === 'chew') { ctx.moveTo(-0.05, y); ctx.quadraticCurveTo(0, y + 0.034, 0.05, y); ctx.moveTo(-0.03, y - 0.02); ctx.quadraticCurveTo(0, y - 0.036, 0.03, y - 0.02); ctx.stroke(); }
  if (o.lips) { ctx.fillStyle = o.lips; ctx.beginPath(); ctx.moveTo(-0.1, y + 0.02); ctx.bezierCurveTo(-0.05, y + 0.06, -0.02, y + 0.05, 0, y + 0.035); ctx.bezierCurveTo(0.02, y + 0.05, 0.05, y + 0.06, 0.1, y + 0.02); ctx.quadraticCurveTo(0, y - 0.09, -0.1, y + 0.02); ctx.fill(); ctx.strokeStyle = 'rgba(90,20,20,.7)'; ctx.lineWidth = 0.01; ctx.beginPath(); ctx.moveTo(-0.1, y + 0.02); ctx.quadraticCurveTo(0, y - 0.018, 0.1, y + 0.02); ctx.stroke(); }
  if (o.mole) { ctx.fillStyle = 'rgba(60,26,18,.85)'; ctx.beginPath(); ctx.arc(o.mole[0], o.mole[1], 0.014, 0, 7); ctx.fill(); }
  if (o.bindi) { ctx.fillStyle = o.bindi; ctx.beginPath(); ctx.arc(0, 0.27, 0.03, 0, 7); ctx.fill(); }
  const texture = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: texture(face, true), gloss: texture(shine, false) };
}

/** A print for the front of a shirt */
export function paintPrint(draw) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d'); x.textAlign = 'center'; draw(x, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
