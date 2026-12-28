import * as THREE from 'three';
import { AIR, addLights, eveningHdri, FINISH, gradeUniforms, grader, SUN, VERTEX } from '../src/restaurant/light.js';
import { buildRestaurant, LAMPS, WINDOW } from '../src/restaurant/scene.js';
import { mirrorFloor, switches } from '../src/restaurant/surfaces.js';
import { bakeTextures } from '../src/restaurant/textures.js';

/** Draws the scene again from below a flat floor, for that floor to mirror */
class PlanarMirror {
  constructor(height) {
    this.height = height;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.matrix = new THREE.Matrix4();
    this.jitter = { value: 0 };
    this.camera = new THREE.PerspectiveCamera();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height - 0.004);
  }

  draw(renderer, scene, camera, hide) {
    const { camera: mirror, height } = this;
    const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    const flip = (v) => v.setY(2 * height - v.y);
    mirror.position.copy(flip(camera.position.clone()));
    mirror.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(new THREE.Vector3(0, 1, 0));
    mirror.lookAt(flip(look));
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.updateMatrixWorld();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    hide.forEach((o) => { o.visible = false; });
    renderer.clippingPlanes = [this.plane];
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mirror);
    renderer.shadowMap.autoUpdate = shadows;
    renderer.clippingPlanes = [];
    hide.forEach((o) => { o.visible = true; });
  }
}

export async function createStage(canvas, width, height) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.5;
  renderer.autoClear = true;

  bakeTextures(renderer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, width / height, 0.3, 90);
  const sky = eveningHdri();
  scene.environment = sky;
  scene.background = sky;
  scene.backgroundBlurriness = 0.6;
  scene.backgroundIntensity = 0.2;
  scene.environmentIntensity = 0.3;

  const floorMirror = new PlanarMirror(0.002), groundMirror = new PlanarMirror(-0.46);
  const floorMaterial = mirrorFloor('tiles', floorMirror, { color: '#ffffff', strength: 1.5 });
  const groundMaterial = mirrorFloor('ground', groundMirror, { color: '#060507', strength: 1.5, glare: '0.' });
  const logo = await new THREE.TextureLoader().loadAsync(new URL('../../../../packages/shared/public/logo.png', import.meta.url).href);
  logo.colorSpace = THREE.SRGBColorSpace;
  const { world, play } = buildRestaurant({ logo, floorMaterial });
  scene.add(world);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), groundMaterial);
  ground.position.y = -0.46;
  ground.receiveShadow = true;
  scene.add(ground);
  scene.fog = new THREE.Fog('#1d1512', 24, 58);

  const { blocks, sun, sunColor, spots, bounce, fill } = addLights(scene);

  const half = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const picture = new THREE.WebGLRenderTarget(width, height, { ...half, depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
  const shaded = new THREE.WebGLRenderTarget(width, height, { ...half, depthBuffer: false });
  const sum = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter });
  const blur = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  floorMirror.target.setSize(width, height);
  groundMirror.target.setSize(width >> 1, height >> 1);

  const quadScene = new THREE.Scene(), quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);
  const pass = (material, target, clear = true) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    const auto = renderer.autoClear;
    renderer.autoClear = clear;
    renderer.render(quadScene, quadCamera);
    renderer.autoClear = auto;
  };
  const size = { value: new THREE.Vector2(width, height) }, seed = { value: 0 };
  const air = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: AIR, depthTest: false, depthWrite: false, uniforms: {
    picture: { value: picture.texture }, depths: { value: picture.depthTexture }, unproject: { value: new THREE.Matrix4() }, project: { value: new THREE.Matrix4() }, toWorld: { value: new THREE.Matrix4() },
    eye: { value: new THREE.Vector3() }, sun: { value: SUN }, sunColor: { value: sunColor.clone().multiplyScalar(9.5) }, lamps: { value: LAMPS },
    windows: { value: new THREE.Vector3(...WINDOW.at) }, windowSize: { value: new THREE.Vector3(WINDOW.low, WINDOW.high, WINDOW.wide) }, seed, time: { value: 0 }, aoOn: { value: 1 }, airOn: { value: 1 }, size } });
  const add = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: 'varying vec2 vUv; uniform sampler2D t; uniform float k; void main(){ gl_FragColor = vec4(min(texture2D(t, vUv).rgb, 60.) * k, 1.); }', uniforms: { t: { value: shaded.texture }, k: { value: 1 } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false });
  const copy = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, vUv); }', uniforms: { t: { value: sum.texture } }, depthTest: false, depthWrite: false });
  const finish = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FINISH, uniforms: { sum: { value: blur.texture }, size, seed, ...gradeUniforms() }, depthTest: false, depthWrite: false });

  const grade = grader(finish.uniforms);
  grade('cinema');
  /** Finishes the last picture again, for example with another look */
  const develop = () => pass(finish, null);

  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const right = new THREE.Vector3().crossVectors(SUN, THREE.Object3D.DEFAULT_UP).normalize(), above = new THREE.Vector3().crossVectors(right, SUN);
  const on = { noise: true, roughness: true, ao: true, hdri: true, soft: true, mirror: true, scatter: true, air: true, blur: true };

  /**
   * Draws one picture from many slightly different ones. Each has the lights at another point of
   * their real size (soft shadows), another moment while the shutter is open (motion blur) and
   * another fraction of a pixel (smooth edges).
   */
  function shoot({ time, story, eye, look, lens = 26, shift = [0, 0], samples = 32, shutter = 1 / 48 }) {
    switches.noiseOn.value = +on.noise;
    switches.roughOn.value = +on.roughness;
    switches.scatterOn.value = +on.scatter;
    air.uniforms.aoOn.value = +on.ao;
    air.uniforms.airOn.value = +on.air;
    scene.environmentIntensity = on.hdri ? 0.36 : 0;
    scene.backgroundIntensity = on.hdri ? 0.2 : 0;
    sun.shadow.radius = on.soft ? 1.5 : 0;
    spots.forEach((s) => { s.shadow.radius = on.soft ? 1.5 : 0; });
    camera.fov = lens;
    camera.updateProjectionMatrix();
    add.uniforms.k.value = 1 / samples;
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    for (let i = 0; i < samples; i++) {
      const a = halton(i + 1, 2), b = halton(i + 1, 3), c = halton(i + 1, 5), d = halton(i + 1, 7);
      const now = time + (on.blur ? ((i + 0.5) / samples) * shutter : 0);
      play(now, story === undefined ? now : typeof story === 'function' ? story(now) : story);
      camera.position.set(...(typeof eye === 'function' ? eye(now) : eye));
      camera.lookAt(...(typeof look === 'function' ? look(now) : look));
      camera.setViewOffset(width, height, a - 0.5 + shift[0] * width, b - 0.5 + shift[1] * height, width, height);
      camera.updateMatrixWorld();

      const wide = on.soft ? 0.03 : 0, r = Math.sqrt(c) * wide, t = d * Math.PI * 2;
      sun.position.copy(SUN).addScaledVector(right, Math.cos(t) * r).addScaledVector(above, Math.sin(t) * r).multiplyScalar(13);
      spots.forEach((spot, k) => {
        const rr = on.soft ? Math.sqrt(halton(i + 1 + k * 7, 5)) * 0.085 : 0, tt = halton(i + 1 + k * 5, 7) * Math.PI * 2;
        spot.position.set(LAMPS[k].x + Math.cos(tt) * rr, LAMPS[k].y - 0.02, LAMPS[k].z + Math.sin(tt) * rr);
        spot.target.position.set(LAMPS[k].x, 0, LAMPS[k].z);
      });

      renderer.shadowMap.needsUpdate = true;
      seed.value = i * 1.618 + (time * 60) % 97;
      floorMirror.jitter.value = groundMirror.jitter.value = seed.value;
      scene.updateMatrixWorld();
      // Shadows are drawn with the main picture, so the mirrors use the same ones
      renderer.setRenderTarget(picture);
      if (i === 0) renderer.render(scene, camera);
      if (!on.mirror) for (const mirror of [floorMirror, groundMirror]) { renderer.setRenderTarget(mirror.target); renderer.clear(); }
      if (on.mirror) {
        floorMirror.draw(renderer, scene, camera, [world.children[1], ground, ...blocks]);
        groundMirror.draw(renderer, scene, camera, [ground, ...blocks]);
      }
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);

      air.uniforms.unproject.value.copy(camera.projectionMatrixInverse);
      air.uniforms.project.value.copy(camera.projectionMatrix);
      air.uniforms.toWorld.value.copy(camera.matrixWorld);
      air.uniforms.eye.value.copy(camera.position);
      air.uniforms.time.value = now;
      pass(air, shaded);
      pass(add, sum, false);
    }
    camera.clearViewOffset();
    pass(copy, blur);
    pass(finish, null);
  }

  return { shoot, grade, develop, on, renderer, scene, sun, spots, air, finish, bounce, fill };
}
