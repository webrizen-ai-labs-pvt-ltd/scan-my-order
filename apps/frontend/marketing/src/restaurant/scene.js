import * as THREE from 'three';
import { Builder, drawn, glowPanel } from './kit.js';
import { makeMaterials, orderShader, screenShader, steamShader } from './surfaces.js';
import { makeCast } from './cast.js';
import { person } from './people.js';

// Tables: where they stand and what their guests wear. Aisles run behind each row.
export const TABLES = [
  { no: 1, x: -2.35, z: 0.75, guests: 0, food: true },
  { no: 2, x: 0.55, z: 0.75, guests: 0 },
  { no: 3, x: 3.45, z: 0.75, guests: 0, food: true },
  { no: 4, x: -0.9, z: 2.75, guests: 0 },
  { no: 5, x: 2.05, z: 2.75, guests: 0 },
];
export const TABLE_TOP = 0.78;
const STEP = 0.18;
export const WINDOW = { at: [-0.55, 1.35, 3.0], low: 1.02, high: 2.36, wide: 1.18 };
const BEAMS = [0.75, 2.75];
/** Lamps: over every table, and three over the pass */
export const LAMPS = [...TABLES.map((t) => new THREE.Vector3(t.x, 1.86, t.z)), ...[0.85, 2.15, 3.45].map((x) => new THREE.Vector3(x, 1.6, -1.75))];
const PASS = new THREE.Vector3(1.05, 0, -1.02);
const KDS = new THREE.Vector3(0.75, 2.14, -3.78);
const TILL = new THREE.Vector3(-3.6, 1.35, -1.25);
const ORDERING = [1, 3, 4]; // positions in TABLES whose orders are played, in turn

// One order, in seconds
const T = { ask: 0.4, fly: 1.9, cook: 3.5, ready: 6.6, walk: 7.3, serve: 9.9, bill: 11, paid: 12.6, end: 14.6 };

const clamp = THREE.MathUtils.clamp;
const ease = (t) => t * t * (3 - 2 * t);
const part = (now, from, to) => ease(clamp((now - from) / (to - from), 0, 1));

function dish(m, kind = 0) {
  const b = new Builder(m);
  b.tube('white', 0.2, 0.13, 0.035, 0, 0.018, 0, 28).ring('white', 0.19, 0.012, 0, 0.036, 0, Math.PI / 2);
  if (kind) b.ball('rice', 0.085, -0.055, 0.05, 0, 30).ball('curry', 0.075, 0.065, 0.045, 0.02, 30).ball('green', 0.028, 0.02, 0.1, -0.05, 18).ball('tomato', 0.024, 0.09, 0.1, 0.05, 18);
  else b.tube('dark', 0.105, 0.075, 0.075, 0, 0.07, 0, 20).tube('curry', 0.094, 0.094, 0.01, 0, 0.106, 0, 20).ball('green', 0.024, 0.025, 0.115, 0.01, 8).ball('cream', 0.018, -0.035, 0.115, 0.02, 8);
  return b.build();
}

function paintQr(ctx, w) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, w * 1.3);
  ctx.fillStyle = '#17171b';
  const n = 13, s = w / (n + 4), o = s * 2;
  const eye = (x, y) => { ctx.fillRect(o + x * s, o + y * s, s * 4, s * 4); ctx.clearRect(o + (x + 0.7) * s, o + (y + 0.7) * s, s * 2.6, s * 2.6); ctx.fillStyle = '#fff'; ctx.fillRect(o + (x + 0.7) * s, o + (y + 0.7) * s, s * 2.6, s * 2.6); ctx.fillStyle = '#17171b'; ctx.fillRect(o + (x + 1.35) * s, o + (y + 1.35) * s, s * 1.3, s * 1.3); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x > 4 || y > 4) && (x < 8 || y > 4) && (x > 4 || y < 8) && (x * 7 + y * 11 + x * y) % 3 === 0) ctx.fillRect(o + x * s, o + y * s, s, s);
  eye(0, 0); eye(9, 0); eye(0, 9);
  ctx.fillStyle = '#f7b916';
  ctx.fillRect(0, w * 1.08, w, w * 0.22);
}

const round = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };

/** The kitchen screen: two older tickets, and the new order when it arrives */
function paintKitchen(ctx, w, h, order = null) {
  ctx.fillStyle = '#0c0c0f';
  ctx.fillRect(0, 0, w, h);
  const ticket = (i, table, colour, lines, bright) => {
    const x = 16 + i * 165;
    ctx.fillStyle = bright || '#26262c';
    round(ctx, x, 18, 150, h - 36, 14);
    ctx.fillStyle = colour;
    round(ctx, x, 18, 150, 50, 14);
    ctx.fillStyle = '#17171b';
    ctx.font = '700 30px "DM Sans", sans-serif';
    ctx.fillText(`Table ${table}`, x + 16, 54);
    ctx.fillStyle = bright ? '#17171b' : '#8d8d99';
    for (let l = 0; l < lines; l++) round(ctx, x + 16, 90 + l * 30, 116 - (l % 2) * 34, 13, 6);
  };
  ticket(0, 1, '#8d8d99', 3);
  ticket(1, 3, '#8d8d99', 2);
  if (order) ticket(2, order.table, order.ready ? '#4ade80' : '#ffc21a', 3, order.ready ? '#c9f7d8' : '#fff0c2');
}

function paintTill(ctx, w, h, paid = false) {
  ctx.fillStyle = paid ? '#4ade80' : '#fff8e8';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#17171b';
  if (paid) {
    ctx.font = '700 58px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Paid', w / 2, h / 2 + 20);
    ctx.textAlign = 'left';
    return;
  }
  ctx.fillStyle = '#f7b916';
  round(ctx, 12, 12, 60, h - 24, 8);
  ctx.fillStyle = '#e6d9bd';
  for (let i = 0; i < 6; i++) round(ctx, 84 + (i % 2) * 58, 12 + Math.floor(i / 2) * 50, 50, 42, 7);
  ctx.fillStyle = '#17171b';
  round(ctx, 204, 12, w - 216, h - 24, 8);
}

function room(m) {
  const b = new Builder(m);
  // Base with a gold line, and two low walls so you can look in
  b.box('slab', 11, 0.42, 8.6, 0, -0.24, 0, 0.16).box('rim', 11.03, 0.05, 8.63, 0, -0.13, 0, 0.02);
  b.box('wall', 10.7, 2.75, 0.24, 0, 1.37, -4.02, 0.004);
  b.box('wall', 0.2, WINDOW.low, 8, -5.15, WINDOW.low / 2, 0, 0.004).box('wall', 0.2, 2.75 - WINDOW.high, 8, -5.15, (2.75 + WINDOW.high) / 2, 0, 0.004);
  let from = -4;
  for (const z of [...WINDOW.at, null]) {
    const to = z === null ? 4 : z - WINDOW.wide / 2;
    b.box('wall', 0.2, WINDOW.high - WINDOW.low, to - from, -5.15, (WINDOW.high + WINDOW.low) / 2, (from + to) / 2, 0.004);
    from = z + WINDOW.wide / 2;
  }
  b.box('wallTop', 10.6, 0.12, 0.34, 0, 2.8, -4, 0.02).box('wallTop', 0.34, 0.12, 8.1, -5.15, 2.8, 0, 0.02);
  b.box('panel', 10.3, 0.85, 0.06, 0, 0.44, -3.88, 0.01).box('panel', 0.06, 0.85, 7.8, -5.03, 0.44, 0, 0.01);
  b.box('woodDark', 10.3, 0.06, 0.1, 0, 0.89, -3.87, 0.015).box('woodDark', 0.1, 0.06, 7.8, -5.02, 0.89, 0, 0.015);

  // Windows: frame, bars, sill and a thin curtain on each side
  for (const z of WINDOW.at) {
    const { low, high, wide } = WINDOW, mid = (low + high) / 2, tall = high - low;
    for (const side of [-1, 1]) b.box('woodDark', 0.26, tall + 0.12, 0.08, -5.13, mid, z + side * wide / 2, 0.012);
    b.box('woodDark', 0.26, 0.08, wide + 0.1, -5.13, high, z, 0.012).box('woodDark', 0.36, 0.06, wide + 0.22, -5.08, low, z, 0.015);
    b.box('woodDark', 0.05, tall, 0.045, -5.15, mid, z - wide / 6, 0.008).box('woodDark', 0.05, tall, 0.045, -5.15, mid, z + wide / 6, 0.008).box('woodDark', 0.05, 0.045, wide, -5.15, mid + 0.18, z, 0.008);
    b.tube('gold', 0.018, 0.018, wide + 0.7, -4.93, high + 0.13, z, 12, Math.PI / 2);
    for (const side of [-1, 1]) {
      const cloth = new THREE.PlaneGeometry(0.4, tall + 0.42, 48, 24), at = cloth.attributes.position;
      for (let k = 0; k < at.count; k++) {
        const u = at.getX(k), v = at.getY(k) / (tall + 0.42);
        at.setZ(k, Math.sin(u * 62) * (0.03 - v * 0.014) + Math.sin(u * 21 + v * 5) * 0.014);
        at.setX(k, u * (1 - 0.18 * Math.exp(-Math.pow((v + 0.12) * 4.5, 2))));
      }
      cloth.computeVertexNormals();
      b.add('curtain', cloth, -4.92, high + 0.12 - (tall + 0.42) / 2, z + side * (wide / 2 + 0.12), 0, Math.PI / 2, 0);
    }
  }

  // Two beams over the tables carry the lamps
  for (const z of BEAMS) {
    b.box('woodDark', 10.15, 0.13, 0.11, 0, 2.62, z, 0.015).box('woodDark', 0.1, 2.6, 0.1, 5.07, 1.3, z, 0.015);
  }

  // Kitchen: worktop along the back, stove, hood, fridge, shelf
  b.box('steel', 5.1, 0.82, 0.72, 1.75, 0.41, -3.45, 0.02).box('counterTop', 5.2, 0.07, 0.8, 1.75, 0.86, -3.43, 0.02);
  for (let i = 0; i < 6; i++) b.box('steel', 0.36, 0.03, 0.03, -0.35 + i * 0.84, 0.66, -3.07, 0.01);
  b.box('black', 1.35, 0.05, 0.6, 3.35, 0.915, -3.45, 0.02);
  for (const x of [3.03, 3.67]) b.ring('steel', 0.17, 0.018, x, 0.95, -3.45, Math.PI / 2);
  b.tube('dark', 0.2, 0.17, 0.11, 3.03, 1.02, -3.45).box('black', 0.34, 0.035, 0.045, 3.03, 1.05, -3.14, 0.015).tube('curry', 0.17, 0.17, 0.02, 3.03, 1.07, -3.45);
  b.tube('steel', 0.21, 0.21, 0.3, 3.67, 1.11, -3.45).tube('cream', 0.18, 0.18, 0.02, 3.67, 1.255, -3.45);
  b.add('steel', new THREE.CylinderGeometry(0.34, 0.98, 0.5, 4, 1, false, Math.PI / 4), 3.35, 2.22, -3.5).box('steel', 0.42, 0.5, 0.36, 3.35, 2.6, -3.66, 0.02);
  b.box('cream', 0.82, 2.05, 0.78, 4.72, 1.03, -3.42, 0.07).box('steel', 0.04, 0.5, 0.05, 4.4, 1.42, -3, 0.015).box('steel', 0.04, 0.4, 0.05, 4.4, 0.6, -3, 0.015);
  b.box('wood', 1.7, 0.05, 0.26, 0.75, 1.24, -3.76, 0.02);
  for (let i = 0; i < 5; i++) b.tube(['terracotta', 'gold', 'white', 'leafLight', 'terracotta'][i], 0.075, 0.075, 0.15 + (i % 2) * 0.05, 0.11 + i * 0.32, 1.34 + (i % 2) * 0.025, -3.76, 16);
  b.box('wood', 0.62, 0.04, 0.4, 0.15, 0.92, -3.42, 0.02).ball('tomato', 0.07, 0.02, 0.98, -3.4, 24).ball('tomato', 0.06, 0.16, 0.97, -3.34, 24).ball('leafLight', 0.08, 0.3, 0.98, -3.45, 10);

  // The pass: a counter between kitchen and room, with warm lamps
  b.box('woodDark', 4.3, 0.96, 0.46, 2.15, 0.48, -1.75, 0.03).box('wood', 4.5, 0.08, 0.62, 2.15, 1, -1.75, 0.03);
  for (let i = 0; i < 9; i++) b.box('wood', 0.05, 0.74, 0.03, 0.25 + i * 0.475, 0.5, -1.51, 0.01);

  // Billing counter by the left wall
  b.box('woodDark', 0.62, 0.98, 2.3, -3.75, 0.49, -1.75, 0.03).box('counterTop', 0.78, 0.08, 2.46, -3.75, 1.02, -1.75, 0.02).box('gold', 0.8, 0.02, 2.48, -3.75, 0.97, -1.75, 0.008);
  for (let i = 0; i < 6; i++) b.box('wood', 0.03, 0.74, 0.05, -3.425, 0.5, -2.65 + i * 0.36, 0.01);
  b.box('black', 0.3, 0.03, 0.26, -3.8, 1.075, -1.25, 0.012).tube('steel', 0.028, 0.028, 0.18, -3.8, 1.16, -1.25, 12);
  b.box('dark', 0.36, 0.2, 0.32, -3.72, 1.165, -2.2, 0.05).box('black', 0.22, 0.02, 0.06, -3.66, 1.27, -2.2, 0.006);

  // Plants
  const plant = (x, z, s) => {
    b.tube('terracotta', 0.24 * s, 0.17 * s, 0.38 * s, x, 0.19 * s, z, 20);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.13 * s + (i % 3) * 0.06 * s;
      const leaf = new THREE.SphereGeometry(0.15 * s, 10, 8);
      leaf.scale(0.55, 1.9, 0.3);
      b.add(i % 2 ? 'leaf' : 'leafLight', leaf, x + Math.cos(a) * r, (0.62 + (i % 3) * 0.12) * s, z + Math.sin(a) * r, Math.sin(a) * 0.55, -a, -Math.cos(a) * 0.55);
    }
  };
  plant(-4.5, 0.42, 0.8);
  plant(4.35, 1.9, 0.9);
  plant(4.75, 3.5, 1.05);
  plant(-4.6, -3.45, 1.1);

  for (const t of TABLES) {
    b.tube('wood', 0.56, 0.56, 0.07, t.x, TABLE_TOP - 0.035, t.z, 40).tube('dark', 0.05, 0.05, 0.7, t.x, 0.38, t.z, 14).tube('dark', 0.25, 0.3, 0.05, t.x, 0.03, t.z, 28);
    for (const side of [-1, 1]) {
      b.at(t.x + side * 0.88, 0, t.z, -side * Math.PI / 2, () => {
        b.box('cushion', 0.42, 0.08, 0.42, 0, 0.46, 0, 0.035).box('woodDark', 0.42, 0.42, 0.06, 0, 0.78, -0.2, 0.03);
        for (const [x, z] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) b.tube('woodDark', 0.025, 0.02, 0.44, x, 0.22, z, 8);
      });
    }
    // A glass of water each
    for (const s of [-1, 1]) {
      const cup = new THREE.LatheGeometry([[0, 0.004], [0.031, 0.004], [0.035, 0.01], [0.044, 0.118], [0.0425, 0.12], [0.0405, 0.116], [0.0325, 0.018], [0, 0.016]].map(([x, y]) => new THREE.Vector2(x, y)), 40);
      b.add('glass', cup, t.x + s * 0.18, TABLE_TOP, t.z - 0.32).add('glass', new THREE.CylinderGeometry(0.0388, 0.0325, 0.066, 36), t.x + s * 0.18, TABLE_TOP + 0.052, t.z - 0.32);
    }
  }
  return b.build();
}

/** Builds everything in the room and returns it with `play(time)`, which sets one exact moment */
export function buildRestaurant({ logo, floorMaterial, onStep = () => {} }) {
  const still = true;
  const m = makeMaterials();
  const world = new THREE.Group();
  world.add(room(m));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 8).rotateX(-Math.PI / 2), floorMaterial);
  floor.position.set(0, 0.002, 0.02);
  floor.receiveShadow = true;
  world.add(floor);

  // Logo on the back wall
  const board = new Builder(m).box('black', 1.5, 1.3, 0.1, -2.6, 1.85, -3.85, 0.08).build();
  const sign = glowPanel(logo, 1, 1);
  sign.position.set(-2.6, 1.85, -3.79);
  sign.material.color.setScalar(1.7);
  world.add(board, sign);

  // Kitchen screen
  const kitchen = drawn(512, 256, paintKitchen);
  world.add(new Builder(m).box('black', 1.98, 1.04, 0.09, KDS.x, KDS.y, KDS.z - 0.06, 0.04).box('dark', 0.1, 0.3, 0.12, KDS.x, KDS.y, KDS.z - 0.14, 0.02).build());
  const kitchenScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.86, 0.93), screenShader(kitchen.texture, 1.55));
  kitchenScreen.position.copy(KDS);

  world.add(kitchenScreen);

  // Till screen, facing the room
  const till = drawn(300, 190, paintTill);
  const tillScreen = new THREE.Group();
  tillScreen.add(new Builder(m).box('black', 0.66, 0.44, 0.05, 0, 0, -0.03, 0.03).build(), new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.38), screenShader(till.texture, 1.25)));
  tillScreen.position.copy(TILL);
  tillScreen.rotation.set(0, Math.PI / 2, 0);
  tillScreen.rotateX(-0.28);
  world.add(tillScreen);
  const receipt = drawn(256, 540, (ctx, w, h) => {
    ctx.fillStyle = '#fbfaf5'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#26262b'; ctx.textAlign = 'center'; ctx.font = '700 27px "DM Sans", sans-serif'; ctx.fillText('Marigold Kitchen', w / 2, 58);
    ctx.font = '500 20px "DM Sans", sans-serif'; ctx.fillText('Tax invoice', w / 2, 90);
    ctx.textAlign = 'left'; const row = (y, l, r, big) => { ctx.font = `${big ? 700 : 500} ${big ? 30 : 21}px "DM Sans", sans-serif`; ctx.fillText(l, 22, y); ctx.textAlign = 'right'; ctx.fillText(r, w - 22, y); ctx.textAlign = 'left'; };
    const line = (y) => { for (let x = 20; x < w - 20; x += 12) ctx.fillRect(x, y, 6, 2); };
    line(116); row(156, 'Paneer Tikka', '260'); row(192, 'Butter Naan', '60'); row(228, 'Sweet Lassi', '90'); line(256); row(294, 'CGST 2.5%', '10'); row(328, 'SGST 2.5%', '10'); line(354); row(402, 'Total', '₹430', true);
    ctx.textAlign = 'center'; ctx.font = '500 20px "DM Sans", sans-serif'; ctx.fillText('Paid by UPI. Thank you!', w / 2, 460);
  });
  const bill = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.42).translate(0, 0.21, 0), new THREE.MeshStandardMaterial({ map: receipt.texture, side: THREE.DoubleSide, roughness: 0.9 }));
  bill.position.set(-3.66, 1.27, -2.2);
  bill.rotation.y = Math.PI / 2;
  bill.scale.y = 0.001;
  world.add(bill);

  // Lamps
  const lamps = LAMPS.map((at, i) => {
    const b = new Builder(m), over = i < TABLES.length, cord = over ? 2.54 - at.y : 0.36;
    b.tube('dark', 0.009, 0.009, cord - 0.16, 0, -(cord - 0.16) / 2, 0, 8).tube('gold', 0.035, 0.045, 0.07, 0, -cord + 0.19, 0, 20);
    b.add('shade', new THREE.CylinderGeometry(0.055, over ? 0.27 : 0.19, 0.2, 48, 6, true), 0, -cord + 0.06, 0).ring('gold', over ? 0.27 : 0.19, 0.007, 0, -cord - 0.04, 0, Math.PI / 2);
    b.ball('lamp', 0.055, 0, -cord + 0.04, 0, 20);
    const lamp = b.build();
    lamp.position.set(at.x, at.y + cord, at.z);
    world.add(lamp);
    return lamp;
  });
  world.add(new Builder(m).box('dark', 3.9, 0.05, 0.05, 2.15, 1.98, -1.75, 0.02).tube('dark', 0.028, 0.028, 0.96, 0.22, 1.5, -1.75, 12).tube('dark', 0.028, 0.028, 0.96, 4.08, 1.5, -1.75, 12).build());

  // QR stand on each table
  const qr = drawn(170, 221, paintQr);
  const qrFace = new THREE.MeshStandardMaterial({ map: qr.texture, roughness: 0.35 });
  for (const t of TABLES) {
    const stand = new THREE.Group();
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.273), qrFace);
    card.position.set(0, 0.175, 0.018);
    stand.add(new Builder(m).box('black', 0.25, 0.32, 0.03, 0, 0.17, 0, 0.02).box('woodDark', 0.28, 0.04, 0.12, 0, 0.02, 0, 0.015).build(), card);
    stand.position.set(t.x, TABLE_TOP, t.z + 0.1);
    stand.rotation.y = 0.55;
    stand.rotateX(-0.12);
    world.add(stand);
    if (t.food) {
      for (const side of [-1, 1]) {
        const plate = dish(m, side > 0 ? 1 : 0);
        plate.position.set(t.x + side * 0.31, TABLE_TOP, t.z + 0.02);
        world.add(plate);
      }
    }
  }

  // Guests; the one on the right of an ordering table holds the phone
  const cast = makeCast(), guests = [], phones = [];
  const phoneScreen = drawn(130, 236, (ctx, w, h) => {
    ctx.fillStyle = '#141416'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f7b916'; ctx.fillRect(0, 0, w, 40);
    ctx.fillStyle = '#17171b'; ctx.font = '700 17px "DM Sans", sans-serif'; ctx.fillText('Menu', 12, 27);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#29292e'; round(ctx, 8, 50 + i * 36, w - 16, 30, 7);
      ctx.fillStyle = ['#d9622b', '#7dbb42', '#e0a13a', '#b9402b'][i]; round(ctx, 13, 55 + i * 36, 20, 20, 6);
      ctx.fillStyle = '#d8d8de'; round(ctx, 40, 57 + i * 36, 50 - (i % 2) * 14, 6, 3);
      ctx.fillStyle = '#8b8b95'; round(ctx, 40, 68 + i * 36, 26, 5, 2);
    }
    ctx.fillStyle = '#f7b916'; round(ctx, 8, h - 38, w - 16, 28, 9);
  });
  const HANDS_FOR = { eat: ['grip', 'flat'], rest: ['flat', 'relax'], phone: ['hold', 'point'], chin: ['relax', 'flat'], talk: ['cup', 'flat'] };
  TABLES.forEach((t, ti) => cast.guests[ti].forEach((who, gi) => {
    const side = gi ? 1 : -1, guest = person({ ...who, hands: HANDS_FOR[who.pose] }, true);
    guest.position.set(t.x + side * 0.8, 0, t.z);
    guest.rotation.y = -side * Math.PI / 2;
    Object.assign(guest.userData, { phase: ti * 1.7 + gi * 2.3, pose: who.pose });
    if (who.pose === 'phone') {
      const phone = new THREE.Group(), face = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.149), new THREE.MeshBasicMaterial({ map: phoneScreen.texture }));
      face.position.z = 0.0082;
      phone.add(new Builder(m).box('black', 0.09, 0.162, 0.014, 0, 0, 0, 0.0065).build(), face);
      phone.position.set(0.004, 0.066, 0.031); phone.rotation.z = 0.5;
      guest.userData.arms[0].wrist.add(phone);
      phones[ti] = face;
    }
    if (who.pose === 'eat') {
      const spoon = new Builder(m), bowl = new THREE.SphereGeometry(0.0135, 20, 14); bowl.scale(0.85, 1.3, 0.34);
      spoon.tube('steel', 0.0026, 0.0032, 0.12, 0.052, 0.045, 0.022, 10, 0, 0, Math.PI / 2 - 0.1).add('steel', bowl, 0.118, 0.052, 0.022, 0, 0, Math.PI / 2);
      guest.userData.arms[0].wrist.add(spoon.build());
    }
    world.add(guest);
    guests.push(guest);
  }));

  /** Where a seated guest's hands and eyes are at a moment. The table top is 0.78 high and starts about 0.24 in front of them. */
  function sit(g, time) {
    const { hand, head, upper, pose, phase } = g.userData, t = time + phase, breath = Math.sin(t * 1.5);
    upper.rotation.set(0.1 + breath * 0.008, 0, Math.sin(t * 0.7) * 0.018);
    head.rotation.set(0.03 + Math.sin(t * 0.6) * 0.03, Math.sin(t * 0.45) * 0.1, Math.sin(t * 0.5) * 0.04);
    const flatLeft = () => hand(1, [0.14, 0.812, 0.27], [-0.45, -0.04, 1], [0, -1, 0]);
    if (pose === 'eat') { // from the plate to the mouth and back
      const k = 0.5 - 0.5 * Math.cos(Math.max(0, Math.sin(t * 0.9)) * Math.PI), up = k;
      hand(0, [-0.13 + up * 0.02, 0.85 + up * 0.1, 0.3 - up * 0.04], [0.35, 0.1 + up * 0.35, 0.95 - up * 0.3], [0.5, -0.75, 0.1]);
      flatLeft();
      head.rotation.x += 0.1 - up * 0.08;
    } else if (pose === 'phone') {
      hand(0, [-0.085, 0.79, 0.29], [0.45, 0.62, 0.55], [0.12, 0.66, -0.74]);
      hand(1, [0.085 + Math.sin(t * 2.1) * 0.006, 0.865 + Math.max(0, Math.sin(t * 3.3)) * 0.012, 0.24], [-0.62, -0.12, 0.72], [-0.25, -0.85, -0.3]);
      head.rotation.x += 0.2; head.rotation.y = head.rotation.y * 0.3 - 0.1;
    } else if (pose === 'chin') {
      hand(0, [-0.075, 0.875, 0.185], [0.28, 0.95, -0.02], [0.35, 0.15, -0.9]);
      flatLeft();
      head.rotation.z += 0.1; head.rotation.y -= 0.12;
    } else if (pose === 'talk') {
      hand(0, [-0.2, 0.85 + Math.sin(t * 2.4) * 0.018, 0.25], [-0.15, 0.7, 0.7], [0.45, 0.65, -0.5]);
      flatLeft();
      head.rotation.y += Math.sin(t * 1.3) * 0.08; head.rotation.x += Math.sin(t * 2.6) * 0.02;
    } else {
      hand(0, [-0.12, 0.812, 0.27], [0.75, -0.04, 0.7], [0, -1, 0.05]);
      hand(1, [0.115, 0.822, 0.275], [-0.8, 0.02, 0.6], [0.05, -1, 0.05]);
    }
  }

  // Staff
  const chef = person(cast.chef, false), helper = person(cast.helper, false), cashier = person(cast.cashier, false), waiter = person(cast.waiter, false);
  for (const p of [chef, helper, cashier, waiter]) { p.scale.setScalar(1.13); world.add(p); }
  // Behind the counters they stand on a low step
  chef.position.set(2.98, STEP, -2.76); chef.rotation.y = Math.PI;
  helper.position.set(0.28, STEP, -2.76); helper.rotation.y = Math.PI;
  cashier.position.set(-4.4, 0.21, -1.5); cashier.rotation.y = Math.PI / 2;
  waiter.position.copy(PASS);
  {
    const turner = new Builder(m);
    turner.tube('woodDark', 0.0062, 0.0075, 0.17, 0.012, 0.045, 0.03, 12, 0, 0, Math.PI / 2 - 0.15).box('wood', 0.07, 0.036, 0.007, 0.125, 0.062, 0.03, 0.003, 0, 0, 0.15);
    chef.userData.arms[1].wrist.add(turner.build()); chef.userData.arms[1].wrist.children.at(-1).scale.x = -1;
    const knife = new Builder(m);
    knife.box('black', 0.075, 0.02, 0.012, 0.03, 0.04, 0.03, 0.005).box('steel', 0.13, 0.036, 0.003, 0.13, 0.034, 0.03, 0.001);
    helper.userData.arms[0].wrist.add(knife.build());
  }

  // The travelling order: a ribbon of light along its way
  const trail = new THREE.Mesh(new THREE.BufferGeometry(), orderShader());
  trail.frustumCulled = false;
  world.add(trail);
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.68, 56), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb300').multiplyScalar(5), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  pulse.rotation.x = -Math.PI / 2;
  world.add(pulse);

  // Steam over the pan and the pot
  const steam = [[3.03, -3.42, 0.62, 1.15], [3.67, -3.45, 0.5, 0.95]].map(([x, z, w, h], i) => {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), steamShader());
    card.position.set(x, i ? 1.24 : 1.08, z);
    world.add(card);
    return card;
  });

  const served = [dish(m, 0), dish(m, 1)];
  served.forEach((p) => world.add(p));

  /* ---------- one order ---------- */

  const spot = new THREE.Vector3();
  let flown = '';
  const flight = (from, to, height, t, time) => {
    trail.visible = t > 0 && t < 1.15;
    if (!trail.visible) return;
    const key = [from.x, from.z, to.x].join();
    if (key !== flown) {
      flown = key;
      trail.geometry.dispose();
      trail.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => { const k = i / 11; return new THREE.Vector3().lerpVectors(from, to, k).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * height, 0)); })), 90, 0.028, 12);
    }
    trail.material.uniforms.head.value = ease(clamp(t / 1.0, 0, 1)) * 1.0 + Math.max(0, t - 1) * 3.4;
    trail.material.uniforms.time.value = time;
  };

  // The waiter keeps to the aisles: along the pass, down between tables, then behind the guest table
  const routeTo = (t) => {
    const behind = t.z - 0.85;
    const points = [PASS.clone()];
    if (t.z > 2) {
      const aisle = t.x < 0.5 ? -0.9 : 2;
      points.push(new THREE.Vector3(aisle, 0, -0.55), new THREE.Vector3(aisle, 0, behind));
    }
    points.push(new THREE.Vector3(t.x, 0, behind));
    const path = new THREE.CurvePath();
    for (let i = 1; i < points.length; i++) if (points[i].distanceTo(points[i - 1]) > 0.01) path.add(new THREE.LineCurve3(points[i - 1], points[i]));
    return path;
  };

  // The way the waiter faces follows from the time alone, so any moment can be drawn by itself
  let lastAim = Math.PI, lastTime = -1;
  const turned = (aim, time) => {
    const gap = time - lastTime;
    lastTime = time;
    if (gap < 0 || gap > 0.2) return (lastAim = aim);
    lastAim += Math.atan2(Math.sin(aim - lastAim), Math.cos(aim - lastAim)) * (1 - Math.exp(-gap * 9));
    return lastAim;
  };

  let round_ = -1;
  let table = TABLES[ORDERING[0]];
  let route = routeTo(table);
  let step = -1;
  let shown = '';
  let heading = Math.PI;

  const setScreens = (state) => {
    if (state === shown) return;
    shown = state;
    const [order, paid] = state.split('|');
    kitchen.redraw(order === 'none' ? null : { table: table.no, ready: order === 'ready' });
    till.redraw(paid === 'paid');
  };

  /** `time` moves the people; `story` is the moment of the order being told (the same, unless it is held still) */
  function play(time, story = time) {
    const nextRound = Math.floor(story / T.end);
    if (nextRound !== round_) {
      round_ = nextRound;
      table = TABLES[ORDERING[nextRound % ORDERING.length]];
      route = routeTo(table);
      shown = '';
    }
    const now = story % T.end;

    const nowStep = now < T.cook ? 0 : now < T.ready ? 1 : now < T.bill ? 2 : 3;
    if (nowStep !== step) { step = nowStep; onStep(step, table.no); }
    setScreens(`${now < T.cook || now > T.serve ? 'none' : now < T.ready ? 'cooking' : 'ready'}|${now > T.paid ? 'paid' : 'open'}`);

    // The table asking, then its order flying to the kitchen, later the payment flying to the till
    const ask = now < T.fly ? (now - T.ask) / 0.75 : now > T.bill - 0.3 && now < T.paid ? (now - T.bill + 0.3) / 0.75 : -1;
    pulse.visible = ask > 0;
    if (pulse.visible) {
      const k = ask % 1;
      pulse.position.set(table.x, TABLE_TOP + 0.02, table.z);
      pulse.scale.setScalar(0.4 + k * 0.4);
      pulse.material.opacity = (1 - k) * 0.9;
    }
    spot.set(table.x, TABLE_TOP + 0.4, table.z);
    if (now < T.bill) flight(spot, KDS, 1.7, (now - T.fly) / (T.cook - T.fly), time);
    else flight(spot, TILL, 1.5, (now - T.bill) / (T.paid - T.bill), time);
    phones.forEach((face, i) => face?.material.color.setScalar(TABLES[i] === table && now < T.fly && now % 0.5 > 0.25 ? 4 : 1.3));

    // Cooking
    const busy = now > T.cook && now < T.ready;
    const stir = time * (busy ? 7 : 2.4);
    chef.userData.hand(0, [-0.045, 0.79, 0.31], [0.1, -0.15, 1], [0.75, -0.6, 0]);
    chef.userData.hand(1, [0.12 + Math.sin(stir) * 0.022, 0.87 + Math.cos(stir) * 0.012, 0.29 + Math.cos(stir) * 0.02], [-0.25, -0.2, 0.95], [-0.6, -0.7, 0.1]);
    chef.userData.upper.rotation.x = 0.1 + Math.sin(stir) * 0.012;
    chef.userData.head.rotation.set(0.16, Math.sin(time * 0.8) * 0.12, 0);
    chef.position.y = STEP + (busy ? Math.abs(Math.sin(time * 5.5)) * 0.018 : 0);
    const chop = Math.max(0, Math.sin(time * 9));
    helper.userData.upper.rotation.x = 0.12;
    helper.userData.hand(0, [-0.06, 0.735 + chop * 0.03, 0.3], [0.5, -0.05, 0.86], [0.55, -0.8, -0.2]);
    helper.userData.hand(1, [0.17, 0.72, 0.295], [-0.45, -0.25, 0.85], [-0.2, -0.95, 0]);
    helper.userData.head.rotation.set(0.17, 0.08, 0.03);
    const tap = now > T.bill && now < T.end - 0.6 ? Math.max(0, Math.sin(time * 6)) : Math.max(0, Math.sin(time * 1.4) - 0.6);
    cashier.userData.upper.rotation.x = 0.06;
    cashier.userData.hand(0, [-0.12, 0.86 + tap * 0.012, 0.25], [0.1, 0.1, 1], [0.2, -1, 0.1]);
    cashier.userData.hand(1, [0.16, 0.79, 0.27], [-0.25, -0.05, 1], [0, -1, 0]);
    cashier.userData.head.rotation.set(0.08 + Math.sin(time * 0.7) * 0.03, Math.sin(time * 0.5) * 0.16, 0);
    steam.forEach((s, i) => { s.material.uniforms.time.value = time + i * 7; s.material.uniforms.power.value = busy ? 0.95 : 0.4; });

    // The waiter takes the plates out and comes back
    const out = part(now, T.walk, T.serve - 0.35);
    const back = part(now, T.serve + 0.5, T.serve + 3);
    const along = clamp(out - back, 0, 1);
    route.getPoint(along, waiter.position);
    const moving = (out > 0.01 && out < 0.99) || (back > 0.01 && back < 0.99);
    let aim = now < T.walk || back >= 0.99 ? Math.PI : 0;
    if (moving) {
      route.getPoint(clamp(along + (back > 0 ? -0.02 : 0.02), 0, 1), spot);
      aim = Math.atan2(spot.x - waiter.position.x, spot.z - waiter.position.z);
    }
    heading = still ? turned(aim, time) : heading;
    waiter.rotation.y = heading;
    waiter.position.y = moving ? Math.abs(Math.sin(time * 8)) * 0.03 : 0;
    waiter.userData.legs.forEach((leg, i) => { leg.rotation.x = moving ? Math.sin(time * 8 + i * Math.PI) * 0.45 : 0; });
    const carrying = now > T.walk - 0.25 && now < T.serve;
    waiter.userData.upper.rotation.set(moving ? 0.05 : 0, moving && !carrying ? Math.sin(time * 8) * 0.08 : 0, 0);
    waiter.userData.head.rotation.set(0.02, Math.sin(time * 0.9) * 0.1, 0);
    for (const i of [0, 1]) {
      const side = i ? 1 : -1, swing = moving ? Math.sin(time * 8 + (1 - i) * Math.PI) * 0.13 : 0.02;
      if (carrying) waiter.userData.hand(i, [side * 0.185, 0.815, 0.2], [side * 0.06, 0.12, 1], [0, 1, -0.12]);
      else waiter.userData.hand(i, [side * 0.19, 0.505 + Math.abs(swing) * 0.25, swing], [side * 0.05, -1, 0.15 + swing], [-side, 0, -0.2]);
    }

    // Plates: on the pass, in the waiter's hands, then on the table until the bill is paid
    const down = part(now, T.serve - 0.3, T.serve + 0.1);
    served.forEach((plate, i) => {
      const side = i ? 1 : -1;
      plate.visible = now > T.ready - 0.2;
      const pop = part(now, T.ready - 0.2, T.ready + 0.2) * (1 - part(now, T.end - 0.5, T.end - 0.05));
      plate.scale.setScalar(Math.max(pop, 0.001));
      if (!carrying && now < T.walk) plate.position.set(PASS.x + side * 0.24, 1.04, -1.68);
      else {
        spot.set(side * 0.215, 0.945, 0.3).applyAxisAngle(THREE.Object3D.DEFAULT_UP, heading).add(waiter.position);
        plate.position.copy(spot).lerp(new THREE.Vector3(table.x + side * 0.31, TABLE_TOP, table.z + 0.02), now > T.serve ? 1 : down);
      }
    });

    // The bill rolls out of the printer
    const paper = part(now, T.paid - 0.1, T.paid + 0.7) * (1 - part(now, T.end - 0.35, T.end - 0.05));
    bill.scale.y = Math.max(paper, 0.001);
    bill.rotation.z = Math.sin(time * 2) * 0.03;

    guests.forEach((g) => sit(g, time));
    lamps.forEach((l, i) => { l.rotation.z = Math.sin(time * 0.9 + i) * 0.012; });
  }

  return { world, play, materials: m };
}
