import * as THREE from 'three';
import logoUrl from '../../../../../packages/shared/public/logo.png';
import { AIR, addLights, eveningHdri, FINISH, gradeUniforms, grader, SUN, VERTEX } from './light.js';
import { buildRestaurant, LAMPS, WINDOW } from './scene.js';
import { finished } from './sculpt.js';
import { loadShapes } from './shapes.js';
import { mirrorFloor, switches } from './surfaces.js';
import { bakeTextures } from './textures.js';

/*
 * The restaurant drawn live. The studio draws each picture dozens of times; here every frame is drawn
 * once, a fraction of a pixel aside from the last, and joined with the ones before it. Shadows take
 * turns: the sun's one frame, one lamp's the next.
 */

// Soft shadows pick their points differently in every frame, so that together they are smooth
const turned = THREE.ShaderChunk.shadowmap_pars_fragment.replace('interleavedGradientNoise( gl_FragCoord.xy ) * PI2', 'fract( interleavedGradientNoise( gl_FragCoord.xy ) + shadowTurn ) * PI2');
THREE.ShaderChunk.shadowmap_pars_fragment = `uniform float shadowTurn;\n${turned}`;

/** The scene seen from below a flat floor, for the floor to mirror */
class Mirror {
  constructor(height) {
    this.height = height;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.matrix = new THREE.Matrix4();
    this.jitter = { value: 0 };
    this.camera = new THREE.PerspectiveCamera();
    this.plane = new THREE.Plane();
    this.side = new THREE.Vector4();
  }

  draw(renderer, scene, camera, hide) {
    const { camera: mirror, height, plane, side } = this, flip = (v) => v.setY(2 * height - v.y);
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    mirror.position.copy(flip(camera.position.clone()));
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(THREE.Object3D.DEFAULT_UP);
    mirror.lookAt(flip(look));
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    // Nothing below the floor may show: its plane becomes the near edge of the view
    plane.setComponents(0, 1, 0, -height - 0.004).applyMatrix4(mirror.matrixWorldInverse);
    const p = mirror.projectionMatrix.elements;
    side.set((Math.sign(plane.normal.x) + p[8]) / p[0], (Math.sign(plane.normal.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    const k = 2 / (plane.normal.x * side.x + plane.normal.y * side.y + plane.normal.z * side.z + plane.constant * side.w);
    p[2] = plane.normal.x * k; p[6] = plane.normal.y * k; p[10] = plane.normal.z * k + 1; p[14] = plane.constant * k;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    hide.forEach((o) => { o.visible = false; });
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mirror);
    hide.forEach((o) => { o.visible = true; });
  }
}

/** Joins this frame with the ones before it, following the camera's movement */
const JOIN = /* glsl */`
varying vec2 vUv; uniform sampler2D picture, air, before, depths; uniform mat4 toWorld, nowView, oldView; uniform vec2 size, airSize; uniform float fresh, aoOn;
vec3 squeeze(vec3 c){ return c / (1. + max(c.r, max(c.g, c.b))); }
vec3 loosen(vec3 c){ return c / max(1. - max(c.r, max(c.g, c.b)), .004); }
vec3 history(vec2 uv){ // sharper than plain blending
  vec2 p = uv * size, c = floor(p - .5) + .5, f = p - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2;
  vec2 a = (c - 1.) / size, b = (c + w2 / w) / size, d = (c + 2.) / size;
  vec4 s = vec4(texture2D(before, vec2(b.x, a.y)).rgb, 1.) * (w.x * w0.y) + vec4(texture2D(before, vec2(a.x, b.y)).rgb, 1.) * (w0.x * w.y) + vec4(texture2D(before, b).rgb, 1.) * (w.x * w.y) + vec4(texture2D(before, vec2(d.x, b.y)).rgb, 1.) * (w3.x * w.y) + vec4(texture2D(before, vec2(b.x, d.y)).rgb, 1.) * (w.x * w3.y);
  return max(s.rgb / s.a, 0.);
}
void main(){
  vec2 px = 1. / size; ivec2 at = ivec2(gl_FragCoord.xy), top = ivec2(size) - 1;
  // Light in the air and corner shading are drawn smaller: gather them softly
  vec2 q = .75 / airSize; vec4 a = (texture2D(air, vUv + q * vec2(-1, -1)) + texture2D(air, vUv + q * vec2(1, -1)) + texture2D(air, vUv + q * vec2(-1, 1)) + texture2D(air, vUv + q)) * .25;
  vec3 shade = pow(vec3(max(a.a, .001)), vec3(.92, 1.06, 1.16));
  vec3 mid = vec3(0.), sum = vec3(0.), sq = vec3(0.); float depth = 1.; ivec2 near = at;
  for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){
    ivec2 i = clamp(at + ivec2(x, y), ivec2(0), top); float d = texelFetch(depths, i, 0).r; if(d < depth){ depth = d; near = i; }
    vec3 c = min(texelFetch(picture, i, 0).rgb, 60.);
    c = c * mix(vec3(1.), mix(shade, vec3(1.), smoothstep(.7, 3., dot(c, vec3(.3,.6,.1))) * .75), aoOn) + a.rgb;
    c = squeeze(c); if(x == 0 && y == 0) mid = c; sum += c; sq += c * c;
  }
  vec3 mean = sum / 9., wide = sqrt(max(sq / 9. - mean * mean, 0.)) * 1.3;
  vec4 w = toWorld * vec4(vec3((vec2(near) + .5) * px, depth) * 2. - 1., 1.); w /= w.w;
  vec4 n = nowView * w, o = oldView * w; vec2 was = vUv - (n.xy / n.w - o.xy / o.w) * .5;
  float k = fresh; if(any(lessThan(was, vec2(0.))) || any(greaterThan(was, vec2(1.))) || o.w <= 0.) k = 1.;
  vec3 old = clamp(squeeze(history(was)), mean - wide, mean + wide);
  gl_FragColor = vec4(loosen(mix(old, mid, k)), 1.);
}`;

/** The air and corner shading come from few points per frame; by themselves, many frames make them smooth */
const SETTLE = /* glsl */`
varying vec2 vUv; uniform sampler2D air, before, depths; uniform mat4 toWorld, nowView, oldView; uniform float fresh;
void main(){
  vec4 w = toWorld * vec4(vec3(vUv, min(texture2D(depths, vUv).r, .9999)) * 2. - 1., 1.); w /= w.w;
  vec4 n = nowView * w, o = oldView * w; vec2 was = vUv - (n.xy / n.w - o.xy / o.w) * .5, far = abs(was - vUv);
  float k = max(fresh, min((far.x + far.y) * 6., .12)); if(any(lessThan(was, vec2(0.))) || any(greaterThan(was, vec2(1.))) || o.w <= 0.) k = max(k, .5);
  gl_FragColor = mix(texture2D(before, was), min(texture2D(air, vUv), 30.), k);
}`;

/** The soft glow around bright things, from small copies of the picture */
const GLOW = /* glsl */`
varying vec2 vUv; uniform sampler2D sum; uniform vec2 size; uniform float wideOne;
vec3 wide(float lod){ vec2 s = exp2(lod) / size; vec3 c = vec3(0.);
  for(int i=0;i<12;i++){ float a = float(i)*2.39996, r = sqrt((float(i)+.5)/12.)*1.5; c += textureLod(sum, vUv + vec2(cos(a),sin(a))*r*s, lod).rgb; } return c / 12.; }
void main(){ gl_FragColor = vec4(wideOne > .5 ? wide(4.) * .5 + wide(5.) * .3 + wide(6.) * .2 : wide(2.) * .55 + wide(3.) * .45, 1.); }`;

// Layers: 0 everything, 1 shapes that only cast shadows, 2 details too small to see from afar
const TINY = new Set(['thread', 'seam', 'lace', 'button', 'stripe', 'patch', 'dial', 'bangle', 'string', 'badge', 'nail', 'innerRib', 'cuff', 'strap', 'rib', 'clear', 'metal']);
/** One plain shape per moving part casts its shadow, in place of the ten or twenty it is made of */
function shadowShapes(world) {
  const groups = [];
  world.traverse((o) => { if (o.isGroup && o.children.some((c) => c.isMesh && c.name && c.castShadow)) groups.push(o); });
  for (const group of groups) {
    const kinds = new Map();
    for (const c of group.children) {
      if (!c.isMesh || !c.name) continue;
      if (TINY.has(c.name)) { c.layers.set(2); continue; }
      if (!c.castShadow) continue;
      const side = c.material.shadowSide ?? { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }[c.material.side];
      if (!kinds.has(side)) kinds.set(side, []);
      kinds.get(side).push(c.geometry);
    }
    for (const [side, list] of kinds) {
      const total = (f) => list.reduce((s, g) => s + f(g), 0), points = new Float32Array(total((g) => g.attributes.position.array.length)), index = new Uint32Array(total((g) => g.index.count));
      let p = 0, n = 0;
      for (const g of list) { points.set(g.attributes.position.array, p); for (const v of g.index.array) index[n++] = v + p / 3; p += g.attributes.position.array.length; }
      const joined = new THREE.BufferGeometry();
      joined.setAttribute('position', new THREE.BufferAttribute(points, 3));
      joined.setIndex(new THREE.BufferAttribute(index, 1));
      const caster = new THREE.Mesh(joined, new THREE.MeshBasicMaterial({ shadowSide: side }));
      caster.castShadow = true;
      caster.layers.set(1);
      group.add(caster);
    }
  }
}

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const breathe = () => new Promise((r) => { setTimeout(r, 0); });

export async function createLive(canvas, shapesUrl) {
  const [shapes, logo] = await Promise.all([loadShapes(shapesUrl), new THREE.TextureLoader().loadAsync(logoUrl), document.fonts?.load('700 30px "DM Sans"').catch(() => {})]);
  logo.colorSpace = THREE.SRGBColorSpace;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.5;
  renderer.info.autoReset = false;
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  bakeTextures(renderer);
  await breathe();

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(26, 1.6, 0.3, 90), sky = eveningHdri(512);
  scene.environment = scene.background = sky;
  scene.backgroundBlurriness = 0.6;
  scene.backgroundIntensity = 0.2;
  scene.environmentIntensity = 0.36;
  scene.fog = new THREE.Fog('#1d1512', 24, 58);
  await breathe();

  const floorMirror = new Mirror(0.002), groundMirror = new Mirror(-0.46);
  const floorMaterial = mirrorFloor('tiles', floorMirror, { color: '#ffffff', strength: 1.5 });
  const groundMaterial = mirrorFloor('ground', groundMirror, { color: '#060507', strength: 1.5, glare: '0.' });
  finished.shapes = shapes;
  const { world, play } = buildRestaurant({ logo, floorMaterial });
  if (shapes.left()) throw new Error('The shapes file is out of date');
  shadowShapes(world);
  scene.add(world);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), groundMaterial);
  ground.position.y = -0.46;
  ground.receiveShadow = true;
  scene.add(ground);
  const { blocks, sun, sunColor, spots } = addLights(scene, { sunMap: 2048, lampMap: 512, sunSoft: 4.5, lampSoft: 4 });
  sun.position.copy(SUN).multiplyScalar(13);
  sun.shadow.normalBias = 0.02;
  spots.forEach((s, i) => { s.position.set(LAMPS[i].x, LAMPS[i].y - 0.02, LAMPS[i].z); s.target.position.set(LAMPS[i].x, 0, LAMPS[i].z); s.shadow.normalBias = 0.016; });
  // Shadows are drawn through a camera that looks away: it sees nothing itself, and only the layer of shadow shapes
  const away = new THREE.PerspectiveCamera(1, 1, 0.1, 0.2), one = new THREE.WebGLRenderTarget(1, 1);
  away.position.set(0, 500, 0); away.updateMatrixWorld(); away.layers.set(1);
  blocks.forEach((b) => b.layers.set(1));
  scene.traverse((o) => { if (o.isLight) o.layers.enable(1); });
  for (const l of [sun, ...spots]) { l.shadow.autoUpdate = false; l.shadow.needsUpdate = true; }
  const casting = spots.filter((s) => s.castShadow);
  await breathe();

  const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const picture = new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const airTarget = new THREE.WebGLRenderTarget(4, 4, half);
  let airOld = airTarget.clone(), airNext = airTarget.clone();
  let old = new THREE.WebGLRenderTarget(4, 4, { ...half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), next = old.clone();
  const glows = [new THREE.WebGLRenderTarget(4, 4, half), new THREE.WebGLRenderTarget(4, 4, half)];

  const quadScene = new THREE.Scene(), quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(quadScene, quadCamera); };
  const size = { value: new THREE.Vector2() }, seed = { value: 0 }, m4 = () => ({ value: new THREE.Matrix4() });
  const screen = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
  const air = screen(AIR, {
    picture: { value: null }, depths: { value: picture.depthTexture }, unproject: m4(), project: m4(), toWorld: m4(), eye: { value: new THREE.Vector3() }, sun: { value: SUN }, sunColor: { value: sunColor.clone().multiplyScalar(9.5) }, lamps: { value: LAMPS },
    windows: { value: new THREE.Vector3(...WINDOW.at) }, windowSize: { value: new THREE.Vector3(WINDOW.low, WINDOW.high, WINDOW.wide) }, seed, time: { value: 0 }, aoOn: { value: 1 }, airOn: { value: 1 }, size,
  }, { APART: 1, AO_STEPS: 8, AIR_STEPS: 9 });
  const join = screen(JOIN, { picture: { value: picture.texture }, air: { value: airTarget.texture }, before: { value: null }, depths: { value: picture.depthTexture }, toWorld: m4(), nowView: m4(), oldView: m4(), size, airSize: { value: new THREE.Vector2() }, fresh: { value: 1 }, aoOn: { value: 1 } });
  const settle = screen(SETTLE, { ...join.uniforms, air: { value: airTarget.texture }, before: { value: null }, fresh: { value: 1 } });
  const glow = screen(GLOW, { sum: { value: null }, size, wideOne: { value: 0 } });
  const finish = screen(FINISH, { sum: { value: null }, nearGlow: { value: glows[0].texture }, farGlow: { value: glows[1].texture }, size, seed, ...gradeUniforms() }, { GLOW_READY: 1 });
  const grade = grader(finish.uniforms);

  let frame = 0, cut = true, width = 0, height = 0, sizeKey = '';
  const nowView = new THREE.Matrix4(), hidden = [world.children[1], ground];

  function resize(w, h) {
    [width, height] = [Math.max(16, Math.round(w)), Math.max(16, Math.round(h))];
    if (sizeKey === `${width},${height}`) return;
    sizeKey = `${width},${height}`;
    renderer.setSize(width, height, false);
    size.value.set(width, height);
    const aw = Math.ceil(width / 2), ah = Math.ceil(height / 2);
    picture.setSize(width, height); old.setSize(width, height); next.setSize(width, height);
    [airTarget, airOld, airNext].forEach((t) => t.setSize(aw, ah)); join.uniforms.airSize.value.set(aw, ah);
    glows.forEach((g) => g.setSize(width >> 2, height >> 2));
    floorMirror.target.setSize(aw, ah); groundMirror.target.setSize(width >> 2, height >> 2);
    cut = true;
  }

  /** The studio frames its pictures 16:9; any other window sees the same picture, cropped to fill */
  function aim({ eye, look, lens, shift }) {
    const wide = width / height > 16 / 9, tall = Math.tan((lens * Math.PI) / 360) * (wide ? 16 / 9 / (width / height) : 1);
    camera.fov = (Math.atan(tall) * 360) / Math.PI;
    camera.aspect = width / height;
    camera.position.set(...eye);
    camera.lookAt(...look);
    const vw = wide ? width : (height * 16) / 9, vh = wide ? (width * 9) / 16 : height, sx = shift[0] * vw, sy = shift[1] * vh;
    camera.setViewOffset(width, height, sx, sy, width, height);
    camera.updateMatrixWorld();
    nowView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const j = (frame % 16) + 1;
    camera.setViewOffset(width, height, sx + halton(j, 2) - 0.5, sy + halton(j, 3) - 0.5, width, height);
  }

  function draw(view, time) {
    renderer.info.reset();
    play(time, view.story);
    aim(view);
    grade(...view.look2);
    frame++;
    if (cut) for (const l of [sun, ...casting]) l.shadow.needsUpdate = true;
    else if (frame % 2) sun.shadow.needsUpdate = true;
    else casting[(frame >> 1) % casting.length].shadow.needsUpdate = true;
    seed.value = (frame * 1.618) % 97;
    switches.shadowTurn.value = (frame * 0.618) % 1;
    floorMirror.jitter.value = groundMirror.jitter.value = seed.value;
    scene.updateMatrixWorld();
    renderer.setRenderTarget(one);
    renderer.render(scene, away);
    if (Math.hypot(...view.eye.map((v, i) => v - view.look[i])) < 9) camera.layers.enable(2); else camera.layers.disable(2);
    floorMirror.draw(renderer, scene, camera, hidden);
    const outside = view.eye[2] > 4.4 || view.eye[1] > 3.4 || view.eye[0] > 5.4;
    if (outside && (cut || frame % 3 === 0)) groundMirror.draw(renderer, scene, camera, [ground]);
    renderer.setRenderTarget(picture);
    renderer.render(scene, camera);

    const a = air.uniforms, u = join.uniforms;
    a.unproject.value.copy(camera.projectionMatrixInverse); a.project.value.copy(camera.projectionMatrix); a.toWorld.value.copy(camera.matrixWorld);
    a.eye.value.copy(camera.position); a.time.value = time;
    pass(air, airTarget);
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.oldView.value.copy(cut ? nowView : u.nowView.value); u.nowView.value.copy(nowView);
    settle.uniforms.fresh.value = cut ? 1 : 0.05; settle.uniforms.before.value = airOld.texture;
    pass(settle, airNext);
    [airOld, airNext] = [airNext, airOld];
    u.air.value = airOld.texture; u.fresh.value = cut ? 1 : 0.1; u.before.value = old.texture;
    pass(join, next);
    [old, next] = [next, old];
    glow.uniforms.sum.value = finish.uniforms.sum.value = old.texture;
    for (const i of [0, 1]) { glow.uniforms.wideOne.value = i; pass(glow, glows[i]); }
    pass(finish, null);
    cut = false;
  }

  return {
    resize, draw, renderer, scene, spots, sun, air, join, camera,
    /** Prepares every surface before the first picture, without stopping the page */
    async prepare(view) {
      aim(view);
      renderer.setRenderTarget(picture);
      await renderer.compileAsync(scene, camera);
    },
    /** Waits until the graphics card has really finished */
    settled() { const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
    /** The next picture has nothing to do with the last one */
    jump() { cut = true; },
    dispose() {
      scene.traverse((o) => { o.geometry?.dispose(); });
      [picture, airTarget, airOld, airNext, old, next, ...glows, floorMirror.target, groundMirror.target].forEach((t) => t.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
