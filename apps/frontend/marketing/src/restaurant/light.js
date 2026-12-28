import * as THREE from 'three';
import { LAMPS } from './scene.js';
import { NOISE } from './surfaces.js';

export const SUN = new THREE.Vector3(-1, 0.56, 0.3).normalize(); // towards the sun, low outside the windows

/**
 * An evening sky in real light values (the sun is hundreds of times brighter than the sky),
 * made by calculation. It lights the scene and shows in every shiny surface.
 */
export function eveningHdri(w = 1024) {
  const h = w / 2, data = new Float32Array(w * h * 4);
  const rand = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  const bulbs = Array.from({ length: 130 }, (_, i) => ({ a: rand(i) * Math.PI * 2, e: (rand(i + 500) - 0.35) * 0.32, s: 0.006 + rand(i + 900) * 0.017, p: 3 + rand(i + 40) * 22, warm: rand(i + 77) }));
  const mix = (a, b, t) => a + (b - a) * t;
  const sunA = Math.atan2(SUN.z, SUN.x), sunE = Math.asin(SUN.y);
  for (let y = 0; y < h; y++) {
    const e = Math.PI * (0.5 - (y + 0.5) / h);
    for (let x = 0; x < w; x++) {
      const a = ((x + 0.5) / w) * Math.PI * 2 - Math.PI;
      const near = Math.cos(e) * Math.cos(sunE) * Math.cos(a - sunA) + Math.sin(e) * Math.sin(sunE);
      const up = Math.max(0, Math.sin(e)), low = Math.exp(-Math.abs(e) * 5.5), glow = Math.pow(Math.max(0, near), 6);
      let c = [mix(0.10, 0.035, up) + low * 0.32, mix(0.11, 0.06, up) + low * 0.17, mix(0.17, 0.15, up) + low * 0.13];
      if (e < 0) c = c.map((v, k) => v * mix(0.45, 0.1, Math.min(1, -e * 1.6)) * [1.1, 0.95, 0.85][k]);
      c = [c[0] + glow * 1.9, c[1] + glow * 0.85, c[2] + glow * 0.26];
      const disc = Math.pow(Math.max(0, near), 1600) * 260;
      c = [c[0] + disc, c[1] + disc * 0.72, c[2] + disc * 0.38];
      // A long soft panel opposite the sun gives glass and metal something clean to mirror
      const side = Math.cos(a - sunA - Math.PI * 0.86), panel = side > 0.93 && e > 0.28 && e < 0.95 ? 2.1 : 0;
      c = [c[0] + panel, c[1] + panel * 0.93, c[2] + panel * 0.82];
      const i = ((h - 1 - y) * w + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 1;
    }
  }
  for (const b of bulbs) for (let y = Math.max(0, Math.floor((0.5 - (b.e + b.s) / Math.PI) * h) - 1); y < Math.min(h, (0.5 - (b.e - b.s) / Math.PI) * h + 1); y++) for (let k = -Math.ceil((b.s / Math.PI) * h) - 1; k <= (b.s / Math.PI) * h + 1; k++) {
    const x = (Math.floor(((b.a + Math.PI) / (Math.PI * 2)) * w) + k + w * 2) % w, a = ((x + 0.5) / w) * Math.PI * 2 - Math.PI, e = Math.PI * (0.5 - (y + 0.5) / h);
    const da = Math.atan2(Math.sin(a - b.a), Math.cos(a - b.a)), de = e - b.e, i = ((h - 1 - y) * w + x) * 4;
    if (da * da + de * de < b.s * b.s) { data[i] += b.p; data[i + 1] += b.p * mix(0.42, 0.75, b.warm); data[i + 2] += b.p * mix(0.1, 0.5, b.warm); }
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The sun, the lamps, and light that has bounced around */
export function addLights(scene, { sunMap = 4096, lampMap = 1024, sunSoft = 1.5, lampSoft = 1.5 } = {}) {
  // A roof and two walls that only the light can see: the sun may enter by the windows alone
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const block = (w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), unseen); o.position.set(x, y, z); o.castShadow = true; scene.add(o); return o; };
  const blocks = [block(10.6, 0.06, 8.4, 0, 2.92, 0), block(10.6, 3, 0.06, 0, 1.5, 4.1), block(0.06, 3, 8.4, 5.35, 1.5, 0)];

  const sunColor = new THREE.Color('#ffb063');
  const sun = new THREE.DirectionalLight(sunColor, 34);
  sun.castShadow = true;
  sun.shadow.mapSize.set(sunMap, sunMap);
  Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 5.5, bottom: -5.5, near: 1, far: 26 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  sun.shadow.radius = sunSoft;
  scene.add(sun, sun.target);
  const spots = LAMPS.map((at, i) => {
    const spot = new THREE.SpotLight('#ffac55', i < 5 ? 9.5 : 8, 6, i < 5 ? 0.98 : 0.8, 0.75, 1.7);
    spot.castShadow = i < 5;
    spot.shadow.mapSize.set(lampMap, lampMap);
    spot.shadow.camera.near = 0.12;
    spot.shadow.bias = -0.0006;
    spot.shadow.normalBias = 0.012;
    spot.shadow.radius = lampSoft;
    scene.add(spot, spot.target);
    return spot;
  });
  // Warm light that has bounced around the room, and a cooler one from the open side
  const bounce = new THREE.HemisphereLight('#ffd2a0', '#7a3f1c', 0.24);
  const fill = new THREE.DirectionalLight('#c9c4e8', 0.75);
  fill.position.set(6, 6, 9);
  scene.add(bounce, fill);
  return { blocks, sun, sunColor, spots, bounce, fill };
}

export const VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** Contact shading in corners, and light made visible by the air it passes through */
export const AIR = /* glsl */`
varying vec2 vUv;
uniform sampler2D picture; uniform sampler2D depths;
uniform mat4 unproject; uniform mat4 toWorld; uniform mat4 project;
uniform vec3 eye; uniform vec3 sun; uniform vec3 sunColor; uniform vec3 lamps[8]; uniform vec3 windows; uniform vec3 windowSize;
#ifndef AO_STEPS
  #define AO_STEPS 18
  #define AIR_STEPS 34
#endif
uniform float seed; uniform float time; uniform float aoOn; uniform float airOn; uniform vec2 size;
${NOISE}
vec3 viewAt(vec2 uv){ vec4 p = unproject * vec4(vec3(uv, texture2D(depths, uv).r) * 2. - 1., 1.); return p.xyz / p.w; }

float occlusion(vec2 uv, vec3 p, float spin){
  vec2 px = 1. / size;
  vec3 l = p - viewAt(uv - vec2(px.x,0)), r = viewAt(uv + vec2(px.x,0)) - p, d = p - viewAt(uv - vec2(0,px.y)), u = viewAt(uv + vec2(0,px.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
  float dark = 0., total = 0.;
  const float reach = .62;
  for(int i = 0; i < AO_STEPS; i++){
    float k = (float(i) + h31(vec3(uv * size, seed + 9.))) / float(AO_STEPS);
    float a = float(i) * 2.39996 + spin * 6.283, up = 1. - k * .96;
    vec3 dir = vec3(cos(a) * sqrt(1. - up * up), sin(a) * sqrt(1. - up * up), up);
    vec3 t = normalize(cross(n, abs(n.y) < .9 ? vec3(0,1,0) : vec3(1,0,0))), b = cross(n, t);
    float far = reach * mix(.06, 1., k * k * .7 + h31(vec3(uv.yx * size, seed + float(i))) * .3);
    vec3 q = p + n * .012 + (t * dir.x + b * dir.y + n * dir.z) * far;
    vec4 s = project * vec4(q, 1.); vec2 suv = s.xy / s.w * .5 + .5;
    float gap = viewAt(suv).z - q.z;
    dark += step(.008, gap) * smoothstep(1.3, .45, gap / reach); total += 1.;
  }
  return 1. - dark / total;
}

float beam(vec3 p){ // is this point of air lit by the sun through a window?
  float t = (-5.15 - p.x) / sun.x; if(t < 0.) return 0.;
  vec3 q = p + sun * t; float soft = .012 + t * .022, lit = 0.;
  float tall = smoothstep(windowSize.x - soft, windowSize.x + soft, q.y) * smoothstep(windowSize.y + soft, windowSize.y - soft, q.y);
  tall *= 1. - .85 * smoothstep(.022 + soft, .022, abs(q.y - (windowSize.x + windowSize.y) * .5 - .18));
  for(int i = 0; i < 3; i++){
    float d = q.z - windows[i], half_ = windowSize.z * .5;
    float w = smoothstep(half_ + soft, half_ - soft, abs(d));
    w *= 1. - .85 * smoothstep(.022 + soft, .022, abs(abs(d) - windowSize.z / 6.));
    lit += w;
  }
  return lit * tall;
}

void main(){
  #ifdef APART
    vec3 color = vec3(0.); float shade = 1.; // light and shading by themselves, joined with the picture later
  #else
    vec3 color = texture2D(picture, vUv).rgb;
  #endif
  float depth = texture2D(depths, vUv).r;
  vec3 p = viewAt(vUv);
  float spin = h31(vec3(gl_FragCoord.xy, seed));
  if(aoOn > 0. && depth < 1.){
    float ao = pow(occlusion(vUv, p, spin), 1.55);
    #ifdef APART
      shade = ao;
    #else
    float bright = dot(color, vec3(.3,.6,.1));
    color *= mix(vec3(1.), mix(pow(vec3(ao), vec3(.92, 1.06, 1.16)), vec3(1.), smoothstep(.7, 3., bright) * .75), aoOn);
    #endif
  }
  if(airOn > 0.){
    vec3 world = (toWorld * vec4(p, 1.)).xyz, ray = world - eye; float far = depth < 1. ? length(ray) : 60.; ray = normalize(ray);
    vec3 a = (vec3(-5.05, .0, -3.9) - eye) / ray, b = (vec3(5.6, 2.95, 4.4) - eye) / ray, lo = min(a, b), hi = max(a, b);
    float near = max(max(lo.x, lo.y), max(lo.z, 0.)), end = min(min(hi.x, min(hi.y, hi.z)), far);
    if(end > near){
      const int STEPS = AIR_STEPS; float len = (end - near) / float(STEPS); vec3 glow = vec3(0.);
      float g = .55, mu = dot(ray, sun), phase = (1. - g*g) / pow(1. + g*g - 2.*g*mu, 1.5) * .55 + .35;
      for(int i = 0; i < STEPS; i++){
        vec3 q = eye + ray * (near + (float(i) + h31(vec3(gl_FragCoord.xy, seed + 21.))) * len);
        float dust = .35 + 1.3 * smoothstep(.28, .72, fbm(q * vec3(1.1, 1.6, 1.1) + vec3(-time * .11, time * .035, time * .05)));
        glow += sunColor * beam(q) * dust * phase * .052;
        for(int k = 0; k < 8; k++){
          vec3 d = q - lamps[k]; float below = -d.y; if(below < .02) continue;
          float spread = length(d.xz) / below, size_ = k < 5 ? 1.15 : .85;
          float cone = smoothstep(size_, size_ * .35, spread);
          glow += vec3(1., .56, .2) * cone * dust * .022 / (.16 + dot(d, d) * 1.4);
        }
      }
      color += glow * len * airOn;
    }
  }
  #ifdef APART
    gl_FragColor = vec4(color, shade);
  #else
    gl_FragColor = vec4(color, 1.);
  #endif
}`;

/**
 * Colour grading, in the order a colourist works: white balance and exposure on the light itself,
 * film tone, then shadows / middle / highlights, split tones, contrast and saturation.
 * [r, g, b] values: lift moves the shadows, gamma the middle, gain the highlights.
 */
export const LOOKS = {
  none: { bloom: 0.1, halo: 0, fringe: 0, vignette: 0.2, grain: 0.004 },
  cinema: { exposure: 1.06, balance: [1.0, 0.985, 0.985], lift: [-0.012, 0.0, 0.016], gamma: [1.02, 1.0, 1.0], gain: [1.02, 1.0, 0.985], shadows: [-0.03, 0.006, 0.045], lights: [0.02, 0.002, -0.022], contrast: 1.34, pivot: 0.43, saturation: 1.1, vibrance: 0.2, bloom: 0.085, halo: 0.5, fringe: 0.9, vignette: 0.62, grain: 0.016 },
  golden: { exposure: 1.12, balance: [1.07, 1.0, 0.88], lift: [0.012, 0.004, -0.004], gamma: [1.07, 1.03, 0.98], gain: [1.05, 1.0, 0.9], shadows: [0.02, 0.0, -0.01], lights: [0.03, 0.012, -0.045], contrast: 1.2, pivot: 0.44, saturation: 1.12, vibrance: 0.15, bloom: 0.14, halo: 0.8, fringe: 0.5, vignette: 0.45, grain: 0.012 },
  fresh: { exposure: 1.22, balance: [0.86, 1.0, 1.3], lift: [0.008, 0.01, 0.016], gamma: [1.08, 1.1, 1.12], gain: [1.02, 1.02, 1.02], shadows: [-0.012, 0.006, 0.02], lights: [0.008, 0.004, -0.01], contrast: 1.24, pivot: 0.47, saturation: 1.12, vibrance: 0.25, bloom: 0.06, halo: 0.2, fringe: 0.3, vignette: 0.25, grain: 0.006 },
  night: { exposure: 0.72, balance: [0.84, 0.96, 1.4], lift: [-0.018, -0.004, 0.03], gamma: [0.96, 0.98, 1.06], gain: [1.04, 1.0, 1.0], shadows: [-0.045, -0.004, 0.075], lights: [0.05, 0.018, -0.03], contrast: 1.38, pivot: 0.42, saturation: 1.02, vibrance: 0.3, bloom: 0.13, halo: 0.7, fringe: 1.1, vignette: 0.75, grain: 0.02 },
};
export const FINISH = /* glsl */`
varying vec2 vUv; uniform sampler2D sum; uniform sampler2D nearGlow; uniform sampler2D farGlow; uniform vec2 size; uniform float seed;
uniform float exposure, bloom, halo, fringe, vignette, grain, contrast, pivot, saturation, vibrance;
uniform vec3 balance, lift, gamma_, gain, shadows, lights;
${NOISE}
vec3 wide(vec2 uv, float lod){ vec2 s = exp2(lod) / size; vec3 c = vec3(0.);
  for(int i=0;i<12;i++){ float a = float(i)*2.39996, r = sqrt((float(i)+.5)/12.)*1.5; c += textureLod(sum, uv + vec2(cos(a),sin(a))*r*s, lod).rgb; } return c / 12.; }
void main(){
  vec2 v = vUv - .5; vec2 off = v * dot(v, v) * .0058 * fringe;
  vec3 c = vec3(texture2D(sum, vUv + off).r, texture2D(sum, vUv).g, texture2D(sum, vUv - off).b);
  #ifdef GLOW_READY
    vec3 near = texture2D(nearGlow, vUv).rgb, far = texture2D(farGlow, vUv).rgb;
  #else
    vec3 near = wide(vUv, 2.) * .55 + wide(vUv, 3.) * .45, far = wide(vUv, 4.) * .5 + wide(vUv, 5.) * .3 + wide(vUv, 6.) * .2;
  #endif
  c = mix(c, near * .5 + far * .5, bloom);
  c += max(far - 1.5, 0.) * vec3(1., .24, .05) * .11 * halo; // red glow that film keeps around bright lights
  c *= balance * exposure * (1. - smoothstep(.12, .85, dot(v, v) * 2.) * vignette);
  gl_FragColor = vec4(max(c, 0.), 1.);
  #include <tonemapping_fragment>
  { vec3 t = pow(clamp(gl_FragColor.rgb, 0., 1.), vec3(1. / 2.2));
    t = pow(max(t * gain + lift * (1. - t), 0.), 1. / gamma_);
    float l = dot(t, vec3(.2126, .7152, .0722));
    t += shadows * (1. - smoothstep(.0, .55, l)) * smoothstep(0., .12, l + .04) + lights * smoothstep(.4, .95, l);
    t = pivot + (t - pivot) * contrast; t = t / (1. + max(t - .86, 0.) * .55); t = max(t, t * .3);
    l = dot(t, vec3(.2126, .7152, .0722)); float most = max(t.r, max(t.g, t.b)), least = min(t.r, min(t.g, t.b));
    t = mix(vec3(l), t, saturation + vibrance * (1. - clamp((most - least) * 1.6, 0., 1.)));
    gl_FragColor.rgb = pow(clamp(t, 0., 1.), vec3(2.2)); }
  #include <colorspace_fragment>
  float l2 = dot(gl_FragColor.rgb, vec3(.33)); gl_FragColor.rgb += (h31(vec3(gl_FragCoord.xy, seed)) + h31(vec3(gl_FragCoord.yx, seed + 5.)) - 1.) * grain * (1. - l2 * .6);
}`;

const PLAIN = { exposure: 1, bloom: 0, halo: 0, fringe: 0, vignette: 0, grain: 0, contrast: 1, pivot: 0.42, saturation: 1, vibrance: 0, balance: [1, 1, 1], lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], shadows: [0, 0, 0], lights: [0, 0, 0] };
export const gradeUniforms = () => Object.fromEntries(Object.entries(PLAIN).map(([k, v]) => [k === 'gamma' ? 'gamma_' : k, { value: Array.isArray(v) ? new THREE.Vector3() : 0 }]));
/** Picks a look from LOOKS (or takes one's own values), or a mix of two: k of the way to the second */
export const grader = (uniforms) => (look, next, k = 0) => {
  const full = (l) => ({ ...PLAIN, ...(typeof l === 'string' ? LOOKS[l] : l) }), from = full(look), to = next ? full(next) : from;
  for (const n in from) {
    const u = uniforms[n === 'gamma' ? 'gamma_' : n];
    if (Array.isArray(from[n])) u.value.set(...from[n].map((v, i) => v + (to[n][i] - v) * k)); else u.value = from[n] + (to[n] - from[n]) * k;
  }
};
