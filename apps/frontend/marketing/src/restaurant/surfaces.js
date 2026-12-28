import * as THREE from 'three';
import { maps } from './textures.js';

/**
 * Surfaces made of procedural noise: no picture files. Noise drives each one's colour, its
 * roughness (smudges, wear, grain) and its fine relief, in the object's own space.
 */
const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*noise(p); p = p*2.03 + 17.1; a *= .5; } return s; }
vec2 cells(vec3 p){ // distance to the nearest point, and that cell's own random value
  vec3 i = floor(p), f = fract(p); float d = 9., id = 0.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 g = vec3(x,y,z), r = g + h33(i+g) - f; float k = dot(r,r); if(k<d){ d=k; id=h31(i+g+7.7); } }
  return vec2(sqrt(d), id);
}
`;

// Each kind sets: c (colour), r (roughness), h (relief height, in metres)
const KINDS = {
  wood: `
    vec3 q = vPart.y < .5 ? vPos.xyz : vPart.y < 1.5 ? vPos.yxz : vPos.zyx;
    q += vPart.x * 13.7;
    float warp = fbm(q * vec3(.9, 2.2, 2.2));
    float rings = fbm(vec3(q.x * .7, q.yz * 7.) + warp * 1.6);
    float fibre = noise(vec3(q.x * 5., q.yz * 95.));
    float line = smoothstep(.35, .75, sin((rings * 9. + q.y * 6. + warp * 5.) * 3.) * .5 + .5);
    c *= mix(.55, 1.22, rings) * mix(.95, 1.03, line) * mix(.84, 1.08, fibre) * mix(.86, 1.12, vPart.x);
    r = clamp(r + (rings - .5) * .35 + (fibre - .5) * .16 - line * .05, .16, .95);
    h = line * .0002 + fibre * .0007;`,
  plaster: `
    float big = fbm(vPos * .75), mid = fbm(vPos * 4.5), fine = fbm(vPos * 34.);
    c *= mix(.88, 1.07, big) * mix(.96, 1.03, mid);
    c = mix(c, c * vec3(.93,.84,.72), smoothstep(.55,.8, fbm(vPos * vec3(1.4,.5,1.4) + 4.)) * .35);
    r = clamp(r + (mid - .5) * .25, .5, 1.);
    h = mid * .010 + fine * .0022;`,
  glaze: `
    vec2 g = (abs(vNormalO.x) > .5 ? vPos.zy : vPos.xy) / vec2(.215, .142);
    g.x += mod(floor(g.y), 2.) * .5;
    vec2 id = floor(g), f = abs(fract(g) - .5);
    float rnd = h31(vec3(id, 3.)), edge = smoothstep(.5, .455, max(f.x, f.y * 1.0));
    float cloud = fbm(vec3(g * 1.4, rnd * 9.));
    c *= mix(.62, 1.32, rnd) * mix(.8, 1.18, cloud);
    c = mix(vec3(.62,.5,.38), c, edge);
    r = mix(.9, .1 + cloud * .2 + rnd * .08, edge);
    h = edge * .004 + cloud * .003 + dot(fract(g) - .5, vec2(rnd - .5, h31(vec3(id, 9.)) - .5)) * .005;`,
  metal: `
    vec3 q = vPos * (vPart.y < .5 ? vec3(1.5, 160., 160.) : vPart.y < 1.5 ? vec3(160., 1.5, 160.) : vec3(160., 160., 1.5));
    float brush = noise(q) * .6 + noise(q * 2.1) * .4, smudge = fbm(vPos * 5.);
    c *= mix(.88, 1.05, brush);
    r = clamp(r + (brush - .5) * .16 + smoothstep(.45, .75, smudge) * .2, .08, .8);
    h = brush * .00022;`,
  cloth: `
    vec3 q = vPos * 560.;
    float weave = (sin(q.x + q.z) * sin(q.y * 1.2)) * .5 + .5, lint = fbm(vPos * 26.), fold = fbm(vPos * vec3(7., 3., 7.));
    c *= mix(.86, 1.08, weave) * mix(.84, 1.1, lint) * mix(.9, 1.08, fold);
    r = clamp(.86 + (lint - .5) * .2, .6, 1.);
    h = weave * .0005 + fold * .016;`,
  paint: `
    float smudge = fbm(vPos * 6. + vPart.x * 9.), peel = noise(vPos * 70.);
    c *= mix(.95, 1.04, smudge);
    r = clamp(r + smoothstep(.42, .75, smudge) * .22 - .05, .06, .95);
    h = peel * .00035;`,
  granite: `
    vec2 a = cells(vPos * 30.), b = cells(vPos * 71.);
    c = mix(c, c * 3.4 + .02, step(.72, a.y) * smoothstep(.5, .2, a.x));
    c = mix(c, vec3(.55,.4,.2), step(.93, b.y) * smoothstep(.45, .2, b.x) * .8);
    r = clamp(.14 + fbm(vPos * 5.) * .26, .08, .6);
    h = 0.;`,
  clay: `
    float s = fbm(vPos * 13.), dots = noise(vPos * 120.), rings = sin(vPos.y * 150.) * .5 + .5;
    c *= mix(.76, 1.16, s) * mix(.9, 1.06, dots);
    c = mix(c, vec3(.8,.72,.62), smoothstep(.6, .82, fbm(vPos * 5. + 3.)) * .3);
    r = clamp(.85 + (s - .5) * .2, .6, 1.);
    h = dots * .0009 + rings * .0006;`,
  skin: `
    float blush = fbm(vPos * 9.), pores = noise(vPos * 190.);
    c *= mix(.9, 1.1, blush); c.r *= mix(.98, 1.08, blush);
    r = clamp(r + (blush - .5) * .25, .3, .8);
    h = pores * .00022;`,
  leaf: `
    float v = fbm(vPos * 11. + vPart.x * 20.), vein = smoothstep(.42, .5, abs(fract((vPos.y * 13. + abs(vPos.x + vPos.z) * 7.)) - .5));
    c *= mix(.6, 1.35, v) * mix(1., 1.18, vein) * mix(.8, 1.2, vPart.x);
    r = clamp(.34 + (v - .5) * .4, .18, .7);
    h = v * .003 + vein * .0012;`,
  food: `
    float lump = fbm(vPos * 34.), grain = noise(vPos * 150.);
    c *= mix(.72, 1.25, lump) * mix(.9, 1.08, grain);
    r = clamp(r + (lump - .5) * .5, .15, .9);
    h = lump * .008 + grain * .0012;`,
  vinyl: `
    float tone = fbm(vPos * 7.), peel = noise(vPos * 260.);
    c *= mix(.95, 1.05, tone);
    r = clamp(r + (tone - .5) * .2, .2, .9);
    h = peel * .00008;`,
  fabric: `
    vec3 q = vPos * 1500.; float weave = sin(q.x + q.y) * sin(q.y - q.x + q.z) * .5 + .5, lint = fbm(vPos * 40.);
    c *= mix(.97, 1.02, weave) * mix(.93, 1.05, lint);
    r = clamp(r + (lint - .5) * .2, .5, 1.); h = weave * .00007 + lint * .0003;`,
  denim: `
    float twill = sin((vPos.x + vPos.z) * 1500. + vPos.y * 1300.) * .5 + .5, lint = fbm(vPos * 60.), worn = smoothstep(.45, .8, fbm(vPos * 11.));
    c = mix(c, c * 1.9 + .02, worn * .4) * mix(.72, 1.16, twill) * mix(.8, 1.15, lint);
    r = .85; h = twill * .0003 + lint * .0008;`,
  plaid: `
    vec2 u = (abs(vNormalO.y) > .8 ? vPos.xz : vec2(atan(vPos.x, vPos.z) * .13, vPos.y)) / .062;
    vec2 f = fract(u); float a = step(.5, f.x), b = step(.5, f.y);
    float la = smoothstep(.05, .03, abs(f.x - .25)) + smoothstep(.035, .02, abs(f.x - .75)), lb = smoothstep(.05, .03, abs(f.y - .25)) + smoothstep(.035, .02, abs(f.y - .75));
        c *= mix(1., .4, (a + b) * .5); c = mix(c, vec3(.012), clamp((la * step(f.x, .5) + lb * step(f.y, .5)) * .75, 0., 1.));
    c = mix(c, vec3(.8,.76,.66), clamp((la * step(.5, f.x) + lb * step(.5, f.y)) * .6, 0., 1.)); `,
  stripes: `
    float s = step(.5, fract(vPos.y / .042));
    c = mix(c, vec3(.86,.82,.72) * t.rgb * 2., s);`,
  knit: `
    float row = vPos.y * 700., col = atan(vPos.x, vPos.z) * 95.; float v = sin(col + abs(fract(row / 6.283) - .5) * 5.) * .5 + .5, k = sin(row) * .5 + .5;
    c *= mix(.7, 1.1, v * .6 + k * .4) * mix(.92, 1.06, fbm(vPos * 30.)); r = .95; h = (v * .6 + k * .4) * .0011;`,
  leather: `
    vec2 g = cells(vPos * 260.); float worn = fbm(vPos * 14.);
    c *= mix(.95, 1.04, worn); r = clamp(r + (worn - .5) * .2 + g.x * .1, .15, .8); h = smoothstep(0., .5, g.x) * .00012;`,
  hair: `
    float fine = noise(vec3(vAlong.x * 70., vAlong.y * 3., vPart.x * 50.)), wide_ = noise(vec3(vAlong.x * 15., vAlong.y * 1.5, vPart.x * 20.));
    c *= mix(.82, 1.14, fine) * mix(.86, 1.12, wide_) * mix(.88, 1.1, vPart.x); c *= mix(.8, 1.06, smoothstep(0., .4, vAlong.y));
    r = .56 + fine * .12; h = fine * .0007;`,
};

/** Baked texture set for a kind of surface: [set, relief strength, lined up with the grain] */
const BAKED = { wood: ['wood', 1, 1], plaster: ['plaster', 1], metal: ['metal', 1, 1], cloth: ['fabric', 1], fabric: ['fabric', 1], denim: ['denim', 1], plaid: ['fabric', 1], stripes: ['fabric', 1], knit: ['knit', 1], leather: ['leather', 1], granite: ['granite', 1], clay: ['clay', 1] };
/** What noise still adds on top of the textures, over larger distances */
const OVER = {
  wood: 'c *= mix(.84, 1.14, vPart.x);',
  plaster: 'c *= mix(.93, 1.05, fbm(vPos * .7));',
  metal: 'r += smoothstep(.45, .8, fbm(vPos * 3.)) * .12;',
  cloth: 'c *= mix(.93, 1.05, fbm(vPos * 6.));',
  fabric: 'c *= mix(.94, 1.04, fbm(vPos * 14.));',
  denim: 'c = mix(c, c * 1.7 + .015, smoothstep(.48, .82, fbm(vPos * 11.)) * .4);',
  knit: '', leather: 'c *= mix(.92, 1.06, fbm(vPos * 12.));', granite: 'r += smoothstep(.5, .8, fbm(vPos * 4.)) * .12;', clay: '',
};

/** Reads a set from three sides and blends them by which way the surface faces */
const READ_BAKED = `
  vec3 way = pow(abs(vNormalO), vec3(6.)); way /= way.x + way.y + way.z;
  vec3 q = vPos / BAKED_SIZE; vec3 shift = vPart.x * vec3(3.7, 5.3, 1.9) * GRAIN;
  vec2 ux = (GRAIN > .5 && vPart.y < 1.5 && vPart.y > .5 ? q.yz : q.zy), uy = (GRAIN > .5 && vPart.y > 1.5 ? q.zx : q.xz), uz = (GRAIN > .5 && vPart.y > .5 && vPart.y < 1.5 ? q.yx : q.xy);
  ux += shift.xy; uy += shift.yz; uz += shift.zx;
  vec4 t = texture2D(tintMap, ux) * way.x + texture2D(tintMap, uy) * way.y + texture2D(tintMap, uz) * way.z;
  vec4 dx = texture2D(detailMap, ux), dy = texture2D(detailMap, uy), dz = texture2D(detailMap, uz), d4 = dx * way.x + dy * way.y + dz * way.z;
  vec2 nx = dx.xy * 2. - 1., ny = dy.xy * 2. - 1., nz = dz.xy * 2. - 1.;
  if (GRAIN > .5 && vPart.y > .5 && vPart.y < 1.5) { nx = nx.yx; nz = nz.yx; } if (GRAIN > .5 && vPart.y > 1.5) ny = ny.yx;
  relief = vec3(0., nx.y, nx.x) * way.x + vec3(ny.x, 0., ny.y) * way.y + vec3(nz.x, nz.y, 0.) * way.z;
  cavity = t.a; c *= t.rgb * 2.; r = clamp(r + (d4.z - .5) * ROUGH_SPAN, .05, 1.);
`;

/** Light that enters soft things and comes out elsewhere: a softer, redder shadow edge, and a glow when lit from behind */
const SCATTER = /* glsl */`
#ifdef SCATTER
  { float nl = dot(geometryNormal, directLight.direction);
    vec3 wrap = scatterWidth;
    vec3 soft = clamp((nl + wrap) / (1. + wrap), 0., 1.) - clamp(nl, 0., 1.);
    vec3 through = normalize(directLight.direction + geometryNormal * .3);
    float back = pow(clamp(dot(geometryViewDir, -through), 0., 1.), 2.5) + .45 * clamp(-nl, 0., 1.);
    reflectedLight.directDiffuse += directLight.color * RECIPROCAL_PI * scatterOn * (soft * material.diffuseColor + back * scatterThrough * scatterColor); }
#endif
`;

/** Switches (1 or 0) shared by every surface, to show what each effect adds */
export const switches = { noiseOn: { value: 1 }, roughOn: { value: 1 }, scatterOn: { value: 1 }, shadowTurn: { value: 0 } };

const STRANDS = `
#ifdef STRANDS
  { vec3 H = normalize(directLight.direction + geometryViewDir), T1 = normalize(strandWay + geometryNormal * (strandShift * .35 - .06)), T2 = normalize(strandWay + geometryNormal * (strandShift * .55 + .16));
    float a = dot(T1, H), b = dot(T2, H), lit = smoothstep(-.15, .55, dot(geometryNormal, directLight.direction)) * RECIPROCAL_PI;
    reflectedLight.directSpecular += directLight.color * lit * (pow(sqrt(max(0., 1. - a * a)), 130.) * .16 + pow(sqrt(max(0., 1. - b * b)), 34.) * .22 * (material.diffuseColor * 2.6 + .03)); }
#endif
`;
export function surface(kind, color, roughness, options = {}) {
  const { scatter, uniforms = {}, define = {}, hook, fuzz, ...rest } = options;
  const Material = rest.clearcoat || rest.sheen ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const { decal, ...looks } = rest;
  const material = new Material({ color, roughness, ...looks });
  if (decal) material.defines.DECAL = 1;
  Object.assign(material.defines, { FLAT_ROUGH: '.5' }, define);
  const baked = BAKED[kind];
  if (baked) Object.assign(material.defines, { BAKED: 1, BAKED_SIZE: maps[baked[0]].size.toFixed(4), GRAIN: baked[2] ? '1.' : '0.', ROUGH_SPAN: '.9' });
  if (kind === 'hair') material.defines.STRANDS = 1;
  if (options.fuzz) material.defines.FUZZ = 1;
  if (scatter) material.defines.SCATTER = 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, switches);
    if (baked) Object.assign(shader.uniforms, { tintMap: maps[baked[0]].tint, detailMap: maps[baked[0]].detail });
    if (fuzz) shader.uniforms.fuzzColor = { value: new THREE.Color(fuzz) };
    if (scatter) {
      shader.uniforms.scatterWidth = { value: new THREE.Vector3(...scatter.width) };
      shader.uniforms.scatterColor = { value: new THREE.Color(scatter.color) };
      shader.uniforms.scatterLeak = { value: scatter.leak || 0 };
      shader.uniforms.scatterThrough = { value: scatter.through };
    }
    if (decal) Object.assign(shader.uniforms, { decalMap: { value: decal.map }, decalGloss: { value: decal.gloss || decal.map }, decalBox: { value: new THREE.Vector4(...decal.box) }, decalShine: { value: decal.gloss ? 1 : 0 } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPart; varying vec2 vPart; varying vec3 vPos; varying vec3 vNormalO; varying vec3 vWorld; varying vec2 vAlong;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vPos = position; vNormalO = normal; vAlong = uv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
    let f = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPart; varying vec3 vPos; varying vec3 vNormalO; varying vec3 vWorld; varying vec2 vAlong;
        #ifdef BAKED
          uniform sampler2D tintMap; uniform sampler2D detailMap;
        #endif
        #ifdef FUZZ
          uniform vec3 fuzzColor;
        #endif
        uniform mat3 normalMatrix; vec3 strandWay = vec3(0.); float strandShift = 0.;
        #ifdef DECAL
          uniform sampler2D decalMap; uniform sampler2D decalGloss; uniform vec4 decalBox; uniform float decalShine;
        #endif
        uniform float noiseOn; uniform float roughOn; uniform float scatterOn;
        #ifdef SCATTER
          uniform float scatterLeak; uniform vec3 scatterWidth; uniform vec3 scatterColor; uniform float scatterThrough;
        #endif
        ${NOISE}`)
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
        (line) => `${SCATTER}\n${STRANDS}\n${line}`))
      // Some light gets past the shadow in soft things, or they could never glow from behind
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>
        #ifdef SCATTER
          #define getShadow(a,b,c,d,e,f) mix(getShadow(a,b,c,d,e,f), 1., scatterLeak)
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 c = diffuseColor.rgb; float r = roughness; float h = 0.;
        vec3 relief = vec3(0.); float cavity = 1.;
        { ${baked ? `${READ_BAKED} ${OVER[kind] ?? KINDS[kind]}` : KINDS[kind]} }
        diffuseColor.rgb = mix(diffuseColor.rgb, max(c, 0.), noiseOn); h *= noiseOn; r = mix(FLAT_ROUGH, r, roughOn);
        #ifdef DECAL
        if (vNormalO.z > .02) { vec2 du = (vPos.xy - decalBox.xy) / decalBox.zw + .5;
          if (all(greaterThan(du, vec2(0.))) && all(lessThan(du, vec2(1.)))) { vec4 d = texture2D(decalMap, du); diffuseColor.rgb = mix(diffuseColor.rgb, d.rgb, d.a);
            float g = texture2D(decalGloss, du).r * decalShine; r = mix(r, .07, g); h *= 1. - g; } }
        #endif`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = r;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          float hx = clamp(dFdx(h), -.02, .02), hy = clamp(dFdy(h), -.02, .02);
          vec3 R1 = cross(sy, normal), R2 = cross(normal, sx); float det = dot(sx, R1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (hx * R1 + hy * R2));
          normal = normalize(normal + normalMatrix * relief * noiseOn * faceDirection);
          #ifdef STRANDS
            float vx = dFdx(vAlong.y), vy = dFdy(vAlong.y); vec3 along = sx * vx + sy * vy;
            strandWay = dot(along, along) > 1e-14 ? normalize(along - normal * dot(along, normal)) : normalize(cross(normal, vec3(1., .1, .2)));
            strandShift = noise(vec3(vAlong.x * 26., vAlong.y * 2.5, vPart.x * 40.)) - .5;
          #endif
        }`);
    // Small hollows in the textures hold less light; the finest hairs of cloth and skin catch it at the edges
    f = f.replace('vec3 totalDiffuse = reflectedLight.directDiffuse', `reflectedLight.indirectDiffuse *= cavity; reflectedLight.directDiffuse *= mix(1., cavity, .5); reflectedLight.indirectSpecular *= cavity;
        #ifdef FUZZ
          { float edge = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.2); reflectedLight.indirectDiffuse += fuzzColor * edge * (reflectedLight.directDiffuse * 1.3 + reflectedLight.indirectDiffuse * 1.6); }
        #endif
        vec3 totalDiffuse = reflectedLight.directDiffuse`);
    if (hook) f = hook(f);
    shader.fragmentShader = f;
  };
  material.customProgramCacheKey = () => `${kind}|${scatter ? 1 : 0}|${decal ? 1 : 0}|${fuzz ? 1 : 0}|${hook ? hook.toString().length : 0}`;
  return material;
}

const skin = { width: [0.34, 0.15, 0.09], color: '#e8502a', through: 0.16 };

/** Same names as the first model, so its shapes can be reused */
export function makeMaterials() {
  const cloth = (c) => surface('cloth', c, 0.9, { sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.35) });
  const leaf = (c, glow) => surface('leaf', c, 0.4, { side: THREE.DoubleSide, scatter: { width: [0.35, 0.45, 0.2], color: glow, through: 1.5 } });
  return {
    slab: surface('paint', '#0c0c0f', 0.3),
    gold: surface('metal', '#e8a92c', 0.24, { metalness: 0.95 }),
    rim: surface('metal', '#b98222', 0.5, { metalness: 0.85 }),
    counterTop: surface('granite', '#191613', 0.18),
    wall: surface('plaster', '#e9d3ab', 0.92, { shadowSide: THREE.FrontSide }),
    wallTop: surface('wood', '#6b4023', 0.55),
    panel: surface('glaze', '#a93c1b', 0.2),
    wood: surface('wood', '#a9672f', 0.42, { clearcoat: 0.35, clearcoatRoughness: 0.28 }),
    woodDark: surface('wood', '#5d351b', 0.5),
    cream: surface('paint', '#efe0c2', 0.35),
    steel: surface('metal', '#c4c8ce', 0.26, { metalness: 1 }),
    dark: surface('paint', '#1c1c21', 0.45),
    black: surface('paint', '#0b0b0d', 0.22, { clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    white: surface('paint', '#f4f1ea', 0.24, { scatter: { width: [0.16, 0.13, 0.1], color: '#ffe3c0', through: 0.15 } }),
    apron: cloth('#f1ece2'),
    leaf: leaf('#2c6b34', '#8fce3a'),
    leafLight: leaf('#4d9440', '#c2ea55'),
    terracotta: surface('clay', '#b65a30', 0.85),
    cushion: cloth('#b93a1d'),
    shade: surface('paint', '#f2c15a', 0.5, { side: THREE.DoubleSide, scatter: { width: [0.6, 0.45, 0.25], color: '#ffa63a', through: 1.9, leak: 0.35 } }),
    lamp: new THREE.MeshStandardMaterial({ color: '#ffe2a0', emissive: '#ffb557', emissiveIntensity: 14 }),
    glass: glassShader(),
    curtain: surface('cloth', '#f3e7cf', 0.95, { side: THREE.DoubleSide, transparent: true, opacity: 0.9, scatter: { width: [0.7, 0.62, 0.5], color: '#ffd49a', through: 1.5, leak: 0.12 } }),
    curry: surface('food', '#c4500f', 0.3, { scatter: { width: [0.6, 0.25, 0.08], color: '#ff6a10', through: 0.9 } }),
    green: surface('food', '#5d9b2c', 0.5, { scatter: { width: [0.3, 0.5, 0.12], color: '#9be03a', through: 0.8 } }),
    rice: surface('food', '#f7efdc', 0.6, { scatter: { width: [0.4, 0.34, 0.26], color: '#ffe7c2', through: 0.5 } }),
    tomato: surface('food', '#b8210f', 0.18, { scatter: { width: [0.6, 0.15, 0.08], color: '#ff2a10', through: 1 } }),
    skinA: surface('skin', '#b87a52', 0.55, { scatter: skin }),
    skinB: surface('skin', '#835236', 0.52, { scatter: skin }),
    skinC: surface('skin', '#d9a981', 0.56, { scatter: skin }),
    hair: surface('hair', '#1b120d', 0.5),
    lips: surface('skin', '#7c3126', 0.45),
    teal: cloth('#17706c'),
    plum: cloth('#6f2a53'),
    blue: cloth('#2a54a4'),
    olive: cloth('#66742c'),
    mustard: cloth('#d8930f'),
  };
}

/** A flat floor that mirrors the room: sharp where polished, blurred and broken where noise makes it rough */
export function mirrorFloor(kind, reflection, options) {
  const uniforms = { mirrorMap: { value: reflection.target.texture }, mirrorMatrix: { value: reflection.matrix }, jitter: reflection.jitter, mirrorStrength: { value: options.strength }, tintMap: maps.cement.tint, detailMap: maps.cement.detail };
  const material = surface('paint', options.color, 0.3, {
    uniforms,
    hook: (f) => f
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nuniform sampler2D mirrorMap; uniform mat4 mirrorMatrix; uniform float jitter; uniform float mirrorStrength; uniform sampler2D tintMap; uniform sampler2D detailMap;')
      .replace(`{ ${KINDS.paint} }`, `{ ${FLOORS[kind]} }`)
      .replace('vec3 totalDiffuse = reflectedLight.directDiffuse', `
        reflectedLight.indirectSpecular *= ${options.glare === undefined ? '.15' : '0.'};${options.glare === undefined ? '' : ` reflectedLight.directSpecular *= ${options.glare}; reflectedLight.directDiffuse *= .5;`}
        { vec4 m = mirrorMatrix * vec4(vWorld, 1.);
          vec3 up = inverseTransformDirection(normal, viewMatrix);
          vec2 uv = m.xy / m.w + up.xz * .05;
          float a = h31(vec3(gl_FragCoord.xy, jitter)) * 6.283, d = sqrt(h31(vec3(gl_FragCoord.yx, jitter + 3.)));
          uv += vec2(cos(a), sin(a)) * d * roughnessFactor * roughnessFactor * .11;
          vec3 seen = textureLod(mirrorMap, uv, roughnessFactor * 4.5).rgb;
          float edge = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 5.);
          float amount = mix(.055, 1., edge) * mirrorStrength * (1. - roughnessFactor * .8);
          reflectedLight.indirectSpecular += seen * min(amount, 1.); }
        vec3 totalDiffuse = reflectedLight.directDiffuse`),
  });
  material.customProgramCacheKey = () => `mirror-${kind}`;
  return material;
}

const FLOORS = {
  // Polished cement tiles (cement comes from its baked set), two colours, each with its own tone; worn, smudged and with gritty joints
  tiles: `
    vec2 g = vWorld.xz / .74 + .5, id = floor(g), f = abs(fract(g) - .5);
    vec2 cu = vWorld.xz / ${maps.cement.size.toFixed(3)} + h31(vec3(id, 2.)) * 7.; vec4 ct = texture2D(tintMap, cu), cd = texture2D(detailMap, cu);
    float rnd = h31(vec3(id, 1.)), joint = smoothstep(.5, .489, max(f.x, f.y));
    float cloud = fbm(vec3(g * 1.7, rnd * 7.)), wear = fbm(vWorld * .8 + 5.), grit = noise(vWorld * 90.);
    vec3 pale = vec3(.71,.56,.36), warm = vec3(.36,.17,.075);
    c = mix(pale, warm, mod(id.x + id.y, 2.)) * mix(.86, 1.12, rnd) * ct.rgb * 2.; cavity = mix(1., ct.a, joint); relief = vec3(cd.x * 2. - 1., 0., cd.y * 2. - 1.) * joint;
    c = mix(vec3(.1,.075,.055) * (.7 + grit * .6), c, joint);
    r = mix(.95, clamp(.02 + cd.z * .5 + smoothstep(.4, .8, wear) * .18, .06, .7), joint);
    h = joint * .0035 + cloud * .0006 + (fract(g.x) * (rnd - .5) + fract(g.y) * (h31(vec3(id, 5.)) - .5)) * .0011;`,
  // Dark polished ground around the building, damp in patches
  ground: `
    float wet = smoothstep(.3, .75, fbm(vWorld * .4 + 2.)), grain = fbm(vWorld * 7.);
    c *= mix(.8, 1.2, grain);
    r = clamp(mix(.4, .1, wet) + grain * .1, .06, .9);
    h = (1. - wet) * grain * .0016;`,
};
export { NOISE };

/** Clear drinking glass: almost invisible straight on, bright and slightly green at the edges, with the water line showing */
export function glassShader() {
  const material = new THREE.MeshPhysicalMaterial({ color: '#f3fbff', roughness: 0.02, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.6, clearcoat: 1, clearcoatRoughness: 0.01 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      { float edge = 1. - abs(dot(normal, normalize(vViewPosition))); float f = pow(edge, 2.6);
        outgoingLight += vec3(.75, .95, .9) * f * .16; diffuseColor.a = clamp(.05 + f * .75 + dot(totalSpecular, vec3(.33)) * .8, 0., .95); }
      #include <opaque_fragment>`);
  };
  return material;
}

/** Steam that curls and thins out as it climbs. One upright card, turned to the viewer; `power` is how hard it is boiling */
export function steamShader() {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, power: { value: 0.4 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 c = modelViewMatrix * vec4(0., position.y, 0., 1.); c.x += position.x; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float power; ${NOISE}
      void main(){ float y = vUv.y, x = (vUv.x - .5) * 2.; float t = time * .55;
        x += (fbm(vec3(y * 2.2 - t * 1.3, 3., t * .3)) - .5) * 1.3 * y; float body = smoothstep(.22 + y * .75, 0., abs(x));
        vec3 p = vec3(x * 1.5, y * 3.2 - t * 1.9, t * .35); float w = fbm(p + fbm(p * 1.4 + 4.) * 1.5);
        float a = body * smoothstep(.32, .78, w) * smoothstep(0., .09, y) * smoothstep(1., .35, y) * power;
        gl_FragColor = vec4(vec3(1., .9, .78) * .95, a); }` });
}

/** The order on its way: a ribbon of light with sparks running along it. `head` moves from 0 to 1 */
export function orderShader() {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { time: { value: 0 }, head: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float time; uniform float head; ${NOISE}
      void main(){ float k = vUv.x, behind = head - k; if (behind < 0. || behind > .5) discard;
        float tail = pow(1. - behind / .5, 2.2), core = pow(clamp(dot(normalize(vN), normalize(vV)), 0., 1.), 1.5);
        float flow = .55 + .9 * smoothstep(.45, .8, noise(vec3(k * 46. - time * 9., vUv.y * 5., time * 2.)));
        float spark = smoothstep(.93, 1., noise(vec3(k * 130. - time * 16., vUv.y * 11., 2.)));
        vec3 c = mix(vec3(1., .34, .04), vec3(1., .82, .38), tail) * flow * tail * core * 5.5 + vec3(1., .93, .7) * (spark * 9. * tail + smoothstep(.03, 0., behind) * 14.);
        gl_FragColor = vec4(c, 1.); }` });
}

/** Glowing screens: tiny light dots close up, a soft reflection of the room across the glass */
export function screenShader(texture, brightness = 1.6) {
  const material = new THREE.MeshPhysicalMaterial({ color: '#000000', roughness: 0.14, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: brightness, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.6 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 g = vEmissiveMapUv * vec2(420., 230.), w = fwidth(g); vec2 d = smoothstep(.5, .28, abs(fract(g) - .5)); totalEmissiveRadiance *= mix(1., .72 + .5 * d.x * d.y, smoothstep(.9, .3, max(w.x, w.y))); }`);
  };
  return material;
}
