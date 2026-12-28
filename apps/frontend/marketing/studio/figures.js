// The people by themselves on a plain backdrop, to judge them like product photos. Not part of the website.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeCast } from '../src/restaurant/cast.js';
import { person } from '../src/restaurant/people.js';
import { bakeTextures } from '../src/restaurant/textures.js';
import { surface } from '../src/restaurant/surfaces.js';
import { Builder } from '../src/restaurant/kit.js';

const ask = new URLSearchParams(location.search), width = Number(ask.get('w')) || 1600, height = Number(ask.get('h')) || 1000;
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(width, height, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.92;
bakeTextures(renderer);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(20, width / height, 0.5, 60);
scene.background = new THREE.Color('#d9d6d2');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.05).texture;
scene.environmentIntensity = 0.62;
const key = new THREE.DirectionalLight('#fff4e6', 2.3);
key.position.set(-3.5, 5, 6); key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.radius = 7; key.shadow.normalBias = 0.008; key.shadow.bias = -0.0002;
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 3, bottom: -2, near: 1, far: 16 });
const rim = new THREE.DirectionalLight('#dfe8ff', 1.3); rim.position.set(4, 4, -5);
scene.add(key, rim);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#d2cec9', roughness: 0.9 }));
ground.receiveShadow = true;
scene.add(ground);

await document.fonts.load('700 30px "DM Sans"').catch(() => {});
const cast = makeCast(), began = performance.now();
export const everyone = [...cast.guests.flat(), cast.waiter, cast.cashier, cast.chef, cast.helper];
const figures = new Map();
const figure = (i) => {
  if (!figures.has(i)) { const f = person(everyone[i], false); f.userData.hand(0, [-0.2, 0.5, 0.03], [-0.1, -1, 0.1], [0.7, 0, -0.5]); f.userData.hand(1, [0.2, 0.5, 0.03], [0.1, -1, 0.1], [-0.7, 0, -0.5]); scene.add(f); figures.set(i, f); }
  return figures.get(i);
};
/** Stand some of them in a row and take one picture */
function shoot({ who, gap = 0.62, turn = 0, eye = [0, 1.0, 7], look = [0, 0.68, 0], lens = 20 }) {
  figures.forEach((f) => { f.visible = false; });
  who.forEach((i, k) => { const f = figure(i); f.visible = true; f.position.set((k - (who.length - 1) / 2) * gap, 0, 0); f.rotation.y = turn; });
  camera.fov = lens; camera.position.set(...eye); camera.lookAt(...look); camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
/** One ball of each material, to check the texture sets */
function balls() {
  figures.forEach((f) => { f.visible = false; });
  const list = [['wood', '#a9672f', 0.42], ['plaster', '#e9d3ab', 0.9], ['metal', '#c9ccd2', 0.26, { metalness: 1 }], ['metal', '#e8a92c', 0.24, { metalness: 0.95 }], ['granite', '#201c18', 0.2], ['clay', '#b65a30', 0.85], ['fabric', '#b93a1d', 0.85, { fuzz: '#e08a70' }], ['denim', '#38598c', 0.9], ['knit', '#ee9a1f', 0.95, { fuzz: '#ffd9a0' }], ['leather', '#7b4522', 0.42, { clearcoat: 0.3, clearcoatRoughness: 0.35 }]];
  const group = new THREE.Group();
  list.forEach(([kind, color, rough, more], i) => { const b = new Builder({ x: surface(kind, color, rough, more || {}) }); b.add('x', new THREE.SphereGeometry(0.2, 96, 64)); const mesh = b.build(); mesh.position.set(((i % 5) - 2) * 0.47, i < 5 ? 0.72 : 0.2, 0); group.add(mesh); });
  scene.add(group); camera.fov = 14; camera.position.set(0, 1.0, 6); camera.lookAt(0, 0.45, 0); camera.updateProjectionMatrix();
  renderer.render(scene, camera); scene.remove(group);
}
/**
 * Everyone in one row under evening light, on a see-through background: the footer's picture.
 * Open figures.html?w=2600&h=490, call studio.lineup() and save canvas.toDataURL('image/webp', 0.86) as src/assets/people.webp
 */
function lineup({ order = [0, 3, 5, 8, 11, 9, 10, 12, 2, 7, 6, 4, 1], waving = [0, 1], gap = 0.58, lens = 6.6, up = 0.72 } = {}) {
  scene.background = null; ground.visible = false; renderer.setClearColor(0x000000, 0);
  scene.environmentIntensity = 0.42;
  key.color.set('#ffcf94'); key.intensity = 2.5; key.position.set(-2.5, 5, 6);
  Object.assign(key.shadow.camera, { left: -6, right: 6 }); key.shadow.camera.updateProjectionMatrix();
  rim.color.set('#ffa552'); rim.intensity = 3; rim.position.set(3, 5, -6);
  figures.forEach((f) => { f.visible = false; });
  order.forEach((i, k) => {
    const f = figure(i), x = k - (order.length - 1) / 2;
    f.visible = true;
    f.position.set(x * gap, 0, k % 2 ? -0.22 : 0.1);
    f.rotation.y = -x * 0.045;
    // The one on the left waves with the arm on that side, so no hand covers a neighbour
    if (waving.includes(i)) { const s = x < 0 ? -1 : 1; f.userData.hand(s < 0 ? 0 : 1, [0.36 * s, 0.98, 0.1], [0.1 * s, 1, 0.1], [0.8 * s, -0.4, -0.1]); }
  });
  camera.fov = lens; camera.position.set(0, 1.15, 13); camera.lookAt(0, up, 0); camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}
window.studio = { balls, shoot, lineup, canvas, renderer, everyone, figure, scene };
console.log('ready', Math.round(performance.now() - began));
