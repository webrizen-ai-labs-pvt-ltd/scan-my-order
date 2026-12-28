import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { finished } from './sculpt.js';

const matrix = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const one = new THREE.Vector3(1, 1, 1);

/**
 * Collects simple shapes and joins all that share a material into one mesh, so a room with
 * hundreds of parts is drawn in a handful of steps.
 */
export class Builder {
  static seed = 4242;

  constructor(materials) {
    this.m = materials;
    this.parts = new Map();
    this.offset = new THREE.Vector3();
    this.spin = 0;
  }

  /** Everything added inside `fn` is placed at (x, y, z) and turned by `spin` */
  at(x, y, z, spin, fn) {
    const before = [this.offset.clone(), this.spin];
    this.offset.add(new THREE.Vector3(x, y, z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.spin));
    this.spin += spin;
    fn();
    [this.offset, this.spin] = before;
  }

  add(material, geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (finished.shapes) { this.parts.set(material, null); return this; }
    const plain = geometry;
    if (!plain.index) plain.setIndex([...Array(plain.attributes.position.count).keys()]);
    plain.computeBoundingBox();
    const size = plain.boundingBox.getSize(new THREE.Vector3());
    let long = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
    if (Math.abs(rz) > 0.8 && long < 2) long = 1 - long;
    if (Math.abs(this.spin + ry) % Math.PI > 0.8 && long !== 1) long = 2 - long;
    const count = plain.attributes.position.count;
    const seed = (Builder.seed = (Builder.seed * 16807) % 2147483647) / 2147483647;
    const marks = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) { marks[i * 2] = seed; marks[i * 2 + 1] = long; }
    plain.setAttribute('aPart', new THREE.BufferAttribute(marks, 2));
    turn.setFromEuler(euler.set(rx, ry, rz));
    plain.applyMatrix4(matrix.compose(new THREE.Vector3(x, y, z), turn, one));
    turn.setFromEuler(euler.set(0, this.spin, 0));
    plain.applyMatrix4(matrix.compose(this.offset, turn, one));
    if (!this.parts.has(material)) this.parts.set(material, []);
    this.parts.get(material).push(plain);
    return this;
  }

  box(material, w, h, d, x, y, z, r = 0.04, ...rot) {
    const round = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
    return this.add(material, round > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d), x, y, z, ...rot);
  }

  tube(material, top, bottom, h, x, y, z, sides = 24, ...rot) {
    return this.add(material, new THREE.CylinderGeometry(top, bottom, h, sides), x, y, z, ...rot);
  }

  ball(material, r, x, y, z, detail = 16) {
    return this.add(material, new THREE.SphereGeometry(r, detail, Math.round(detail * 0.75)), x, y, z);
  }

  ring(material, r, thick, x, y, z, ...rot) {
    return this.add(material, new THREE.TorusGeometry(r, thick, 8, 28), x, y, z, ...rot);
  }

  build({ cast = true, receive = true } = {}) {
    const group = new THREE.Group();
    for (const [name, list] of this.parts) {
      const mesh = new THREE.Mesh(list ? mergeGeometries(list) : finished.shapes.next(name), this.m[name]);
      Builder.onShape?.(name, mesh.geometry);
      mesh.name = name;
      mesh.castShadow = cast && name !== 'glass' && name !== 'lamp';
      mesh.receiveShadow = receive;
      group.add(mesh);
      list?.forEach((g) => g.dispose());
    }
    return group;
  }
}

/** A picture drawn with canvas commands, used as a surface; `redraw` paints it again */
export function drawn(w, h, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const redraw = (...args) => {
    ctx.clearRect(0, 0, w, h);
    paint(ctx, w, h, ...args);
    texture.needsUpdate = true;
  };
  redraw();
  return { texture, redraw };
}

/** A screen or sign that shines by itself */
export function glowPanel(texture, w, h) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
}
