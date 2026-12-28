import { paintPrint } from './faces.js';

/* Everyone in the restaurant. Each has their own face, hair, clothes and way of sitting. */

const bold = (x, size) => { x.font = `700 ${size}px "DM Sans", sans-serif`; };
const words = (color, ...lines) => paintPrint((x, w) => { x.fillStyle = color; bold(x, 84); lines.forEach((t, i) => x.fillText(t, w / 2, w / 2 + 30 + (i - (lines.length - 1) / 2) * 96)); });
const corners = (color) => paintPrint((x) => { x.strokeStyle = color; x.lineWidth = 34; x.lineCap = 'round'; x.lineJoin = 'round'; for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { x.beginPath(); x.moveTo(256 - a * 140, 256 - b * 60); x.lineTo(256 - a * 140, 256 - b * 140); x.lineTo(256 - a * 60, 256 - b * 140); x.stroke(); } x.fillStyle = color; bold(x, 150); x.fillText('MY', 256, 310); });
const cup = (color, steam) => paintPrint((x) => { x.fillStyle = color; x.beginPath(); x.roundRect(150, 240, 180, 150, [10, 10, 70, 70]); x.fill(); x.strokeStyle = color; x.lineWidth = 24; x.beginPath(); x.arc(338, 295, 42, -1.4, 1.5); x.stroke(); x.fillRect(120, 408, 250, 20); x.strokeStyle = steam; x.lineCap = 'round'; x.lineWidth = 18; for (const d of [-46, 0, 46]) { x.beginPath(); x.moveTo(240 + d, 205); x.bezierCurveTo(215 + d, 170, 265 + d, 145, 240 + d, 105); x.stroke(); } });
const sun = (a, b) => paintPrint((x) => { x.fillStyle = a; x.beginPath(); x.arc(256, 256, 96, 0, 7); x.fill(); x.strokeStyle = b; x.lineWidth = 26; x.lineCap = 'round'; for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; x.beginPath(); x.moveTo(256 + Math.cos(t) * 136, 256 + Math.sin(t) * 136); x.lineTo(256 + Math.cos(t) * 186, 256 + Math.sin(t) * 186); x.stroke(); } });

export const makeCast = () => ({
  guests: [
    // Table 1: sharing food
    [{ seed: 3, pose: 'eat', hair: 'bob', bottom: 'shorts', cargo: true, belt: true, sleeve: 'short', necklace: 'chain', wear: ['studs'], hem: 0.085, shoes: 'boot', watch: 1,
      face: { iris: '#7a5038', lash: 'soft', mouth: 'chew', gaze: [0.1, -0.6], tall: 1.04 },
      colors: { skin: '#e9b591', hair: '#5a3226', top: '#7a3d28', bottom: ['#c9b48c', 'fabric'], seam: '#8a6a3c', boot: '#19181a', metal: '#e3a77c', belt: '#6b4022' } },
    { seed: 8, pose: 'eat', hair: 'quiff', open: true, collar: 'shirt', sleeve: 'long', bottom: 'long', shoes: 'sneaker', bracelet: 1, wide: 1.06,
      face: { iris: '#4a2f1e', lash: 'plain', mouth: 'smile', stubble: 0.42, lid: 0.1, gaze: [-0.4, -0.3], brow: { thick: 0.062 }, tall: 0.92 },
      colors: { skin: '#c78b62', hair: '#1f1512', top: ['#b3392a', 'plaid'], sleeve: ['#b3392a', 'plaid'], inner: '#23252b', innerRib: '#23252b', bottom: ['#2f4468', 'denim'], turnup: ['#7f95b5', 'denim'], boot: '#e9e4d8', sole: '#f6f2ea', stripe: '#c0392b', lace: '#ffffff' } }],
    // Table 2: the couple who order first
    [{ seed: 5, pose: 'rest', hair: 'long', wear: ['cap'], hairOptions: { end: -2.3 }, open: true, zip: true, band: true, patch: true, sleeve: 'puff', bottom: 'skirt', belt: true, shoes: 'boot',
      face: { iris: '#d9438c', lash: 'cat', mouth: 'smirk', lid: 0.1, slant: 0.5, gaze: [0.5, 0], brow: { angle: 0.12, thick: 0.034 } },
      colors: { skin: '#f1c4a6', hair: '#141217', top: '#e77da3', band: ['#d96893', 'knit'], inner: '#f2a1bd', innerRib: '#17161a', bottom: '#17171b', boot: '#131315', hat: '#17171a', thread: '#5c5c66', brow: '#1a1518' } },
    { seed: 11, pose: 'phone', hair: 'shaggy', wear: ['shades', 'hoops'], sleeve: 'short', bottom: 'shorts', cargo: true, tied: true, necklace: 'chain', watch: 1, bracelet: -1, shoes: 'boot', wide: 1.16, print: words('#1b1b1e', 'CHAI', 'FIRST'),
      face: { iris: '#4b4c55', lash: 'plain', mouth: 'flat', lid: 0.6, gaze: [0.1, -0.35], brow: { angle: 0.2, thick: 0.05, y: 0.25 } },
      colors: { skin: '#eab38f', hair: '#7e7f86', brow: '#33343a', top: '#f4f1ea', bottom: ['#1d1d21', 'denim'], tied: ['#e2a41a', 'plaid'], boot: '#dfa01b', sole: '#9a4f22', cuff: '#1d1b1a', lace: '#7c4a1c', seam: '#d59a3c' } }],
    // Table 3: eating alone, listening to music
    [{ seed: 14, pose: 'eat', hair: 'curly', wear: ['headphones'], collar: 'hood', sleeve: 'long', bottom: 'long', shoes: 'sneaker', wide: 1.1,
      face: { happy: true, mouth: 'smile', brow: { y: 0.27, angle: -0.1 } },
      colors: { skin: '#9a5f3d', hair: '#241611', top: '#4f7a5b', bottom: ['#c7b592', 'fabric'], boot: '#26262a', sole: '#f1ece0', stripe: '#e5a51d', gear: '#f3ead6', string: '#f3efe6' } }],
    // Table 4
    [{ seed: 17, pose: 'talk', hair: 'buns', bib: true, sleeve: 'short', bottom: 'long', shoes: 'sneaker', wear: ['studs'],
      face: { iris: '#3f8a5c', lash: 'soft', mouth: 'open', freckles: true, blush: 0.5, gaze: [0.4, 0], tall: 1.06 },
      colors: { skin: '#f3c6a8', hair: '#b5562b', top: ['#c9452e', 'stripes'], sleeve: ['#c9452e', 'stripes'], bottom: ['#3b5f97', 'denim'], turnup: ['#8fa8cc', 'denim'], boot: '#e3a21c', sole: '#f5efe2', stripe: '#ffffff', tie: '#e3a21c', metal: '#e5b04a', rib: '#c9452e' } },
    { seed: 21, pose: 'phone', hair: 'none', beard: 0.5, moustache: true, wear: ['turban'], open: true, collar: 'shirt', sleeve: 'long', bottom: 'long', shoes: 'boot', watch: 1, innerPrint: sun('#f0b428', '#e06a2c'),
      face: { iris: '#5a3a22', lash: 'plain', mouth: 'smile', gaze: [0, -0.5], brow: { thick: 0.064, color: '#1a1210' }, tall: 0.94 },
      colors: { skin: '#b5774c', hair: '#1b1311', top: ['#38598c', 'denim'], sleeve: ['#38598c', 'denim'], inner: '#f0e8d8', bottom: ['#2a2a2f', 'denim'], hat: '#12817c', boot: '#7b4522', sole: '#2a1c12', lace: '#d9a441', cuff: '#4a2a16', thread: '#e0a145' } }],
    // Table 5
    [{ seed: 26, pose: 'chin', hair: 'bun', hairOptions: { low: true }, wear: ['glasses', 'hoops'], drape: true, long: true, hem: -0.13, collar: 'stand', sleeve: 'long', bottom: 'long', shoes: 'sneaker', bangles: true, necklace: 'beads',
      face: { iris: '#5c4030', lash: 'soft', mouth: 'smile', bindi: '#c22a24', gaze: [0.4, -0.1], tall: 0.92, wide: 0.94 },
      colors: { skin: '#c98d63', hair: '#a9a6a8', brow: '#77706e', top: '#7a2a56', drape: '#e2a22a', bottom: '#ead9b8', turnup: '#ead9b8', boot: '#b5562b', sole: '#5a2d18', stripe: '#f0c24a', metal: '#eab53c', bangle: '#c42c2c', frame: '#7b4a22' } },
    { seed: 29, pose: 'phone', hair: 'curly', hairOptions: { size: 0.19, n: 300, puff: 0.4 }, wear: ['hoops'], sleeve: 'long', bottom: 'skirt', shoes: 'boot', bracelet: 1, print: corners('#1b1b1e'),
      face: { iris: '#8a5a24', lash: 'cat', mouth: 'smile', lips: '#a8322e', gaze: [0, -0.5], mole: [0.2, -0.46] },
      colors: { skin: '#74452c', hair: '#1a1110', top: ['#ee9a1f', 'fabric'], rib: ['#ee9a1f', 'knit'], bottom: ['#2b4f86', 'denim'], boot: '#f0e9da', sole: '#c58a4a', cuff: '#d9cbb0', lace: '#c58a4a', metal: '#f0bd45' } }],
  ],
  waiter: { seed: 33, hair: 'parted', sleeve: 'short', bottom: 'long', shoes: 'sneaker', apron: true, badge: true, collar: 'shirt', watch: 1, print: null, hands: ['cup', 'cup'],
    face: { iris: '#5b3a22', lash: 'plain', mouth: 'smile', brow: { thick: 0.05 }, blush: 0.42 },
    colors: { skin: '#dba07a', hair: '#3a2219', top: '#f0ad1c', apron: '#1f1f23', bottom: ['#25262c', 'denim'], boot: '#f1ece1', sole: '#ffffff', stripe: '#f0ad1c', lace: '#ffffff' } },
  cashier: { seed: 37, hair: 'ponytail', hairOptions: { bangs: true, low: true }, wear: ['cap', 'studs'], sleeve: 'short', bottom: 'shorts', apron: true, badge: true, shoes: 'sneaker', hands: ['point', 'flat'],
    face: { iris: '#3d6fa8', lash: 'soft', mouth: 'open', gaze: [0, -0.35], tall: 1.04 },
    colors: { skin: '#efbd99', hair: '#3b2015', top: '#f0ad1c', apron: '#1f1f23', hat: '#f0ad1c', bottom: ['#2a2b31', 'denim'], tie: '#1f1f23' } },
  chef: { seed: 41, hair: 'crop', moustache: true, wear: ['toque'], collar: 'stand', sleeve: 'chef', buttons: 4, double: true, scarf: true, bottom: 'long', shoes: 'sneaker', hands: ['grip', 'grip'], wide: 1.12,
    face: { iris: '#4a2f1e', lash: 'plain', mouth: 'smile', gaze: [0, -0.6], brow: { thick: 0.07 }, stubble: 0.12 },
    colors: { skin: '#8f5636', hair: '#191110', top: '#f5f2ea', hat: '#f7f5ef', scarf: '#c8371f', bottom: ['#3a3b42', 'fabric'], button: '#1d1d20' } },
  helper: { seed: 45, hair: 'braid', wear: ['toque', 'studs'], collar: 'stand', sleeve: 'chef', buttons: 4, double: true, scarf: true, bottom: 'long', shoes: 'sneaker', hands: ['grip', 'relax'],
    face: { iris: '#6b4226', lash: 'soft', mouth: 'smirk', gaze: [0, -0.6] },
    colors: { skin: '#d59b70', hair: '#241512', top: '#f5f2ea', hat: '#f7f5ef', scarf: '#f0ad1c', bottom: ['#3a3b42', 'fabric'], button: '#1d1d20', tie: '#f0ad1c' } },
});
