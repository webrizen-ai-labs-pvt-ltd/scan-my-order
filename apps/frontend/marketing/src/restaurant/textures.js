import * as THREE from 'three';

/*
 * PBR texture sets, baked once on the graphics card: every material gets its own colour, relief
 * (normal), roughness, metalness and ambient-occlusion maps. They repeat without a seam and carry
 * smaller copies of themselves, so fine cloth stays calm from far away.
 */
const HEAD = /* glsl */`
varying vec2 vUv;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float pn(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  float a = h21(mod(i, per)), b = h21(mod(i + vec2(1,0), per)), c = h21(mod(i + vec2(0,1), per)), d = h21(mod(i + 1., per)); return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
float pf(vec2 uv, vec2 per){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a * pn(uv * per + float(i) * 7., per); per *= 2.; a *= .5; } return s; }
vec3 pc(vec2 uv, float n){ vec2 p = uv * n, i = floor(p), f = fract(p); float d = 9., e = 9., id = 0.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec2 g = vec2(x,y), k = mod(i+g, n); vec2 r = g + vec2(h21(k + 3.1), h21(k + 17.7)) - f; float l = dot(r,r); if(l<d){ e=d; d=l; id=h21(k+9.); } else if(l<e) e=l; } return vec3(sqrt(d), sqrt(e), id); }
`;

/** size: how many metres one repeat covers. depth: how high the relief is, in metres. c is a tint around 1. */
const SETS = {
  wood: { size: 0.62, depth: 0.0011, code: `
    float bend = pf(uv, vec2(2., 3.)) * .22, ring = pf(vec2(uv.x, uv.y + bend * .35), vec2(1., 11.));
    float band = pow(.5 + .5 * sin((uv.y * 9. + bend * 4. + ring * 1.4) * 6.28318), 1.6);
    float fibre = pn(uv * vec2(9., 300.), vec2(9., 300.)), pore = smoothstep(.74, .9, pn(uv * vec2(14., 420.), vec2(14., 420.)));
    c = mix(vec3(1.2,1.16,1.08), vec3(.72,.62,.52), band * .55 + ring * .3) * mix(.9, 1.08, fibre); c *= 1. - pore * .45;
    r = .46 + band * .12 + pore * .3 - fibre * .08; h = .7 + fibre * .16 - pore * .6 - band * .1;` },
  plaster: { size: 1.5, depth: 0.0085, code: `
    float sweep_ = pf(uv + pf(uv, vec2(3.)) * .12, vec2(3., 5.)), trowel = pow(1. - abs(2. * pn(uv * vec2(6., 9.) + sweep_ * 2., vec2(6., 9.)) - 1.), 5.), grit = pn(uv * 190., vec2(190.));
    c = vec3(1.) * mix(.9, 1.07, sweep_) * (1. - trowel * .05); c = mix(c, c * vec3(.95,.87,.75), smoothstep(.5,.8, pf(uv + .3, vec2(2.))) * .5);
    r = .82 + grit * .12 - trowel * .1; h = sweep_ * .62 + trowel * .16 + grit * .1;` },
  metal: { size: 0.5, depth: 0.00035, code: `
    float brush = pn(uv * vec2(5., 520.), vec2(5., 520.)) * .6 + pn(uv * vec2(11., 1000.), vec2(11., 1000.)) * .4, smudge = pf(uv, vec2(4.));
    float scratch = smoothstep(.975, 1., pn(uv * vec2(3., 230.) + 5., vec2(3., 230.)));
    c = vec3(1.) * mix(.92, 1.05, brush) * (1. - smoothstep(.5, .8, smudge) * .08); r = .5 + (brush - .5) * .3 + smoothstep(.45, .75, smudge) * .32 + scratch * .2; m = 1.; h = .6 + brush * .3 - scratch * .5;` },
  fabric: { size: 0.05, depth: 0.00042, code: `
    vec2 g = uv * 44., i = floor(g), f = fract(g) - .5; float over = mod(i.x + i.y, 2.);
    float warp = sqrt(max(0., 1. - pow(f.x * 2.05, 2.))) * (over > .5 ? cos(f.y * 3.14159) * .5 + .5 : .25), weft = sqrt(max(0., 1. - pow(f.y * 2.05, 2.))) * (over < .5 ? cos(f.x * 3.14159) * .5 + .5 : .25);
    float yarn = max(warp, weft), slub = pn(vec2(i.x, uv.y * 6.), vec2(44., 6.)) * .5 + pn(vec2(uv.x * 6., i.y), vec2(6., 44.)) * .5, fuzz = pn(uv * 330., vec2(330.));
    c = vec3(1.) * mix(.72, 1.07, yarn) * mix(.93, 1.07, slub) * mix(.95, 1.04, fuzz); r = .9 - yarn * .08; h = yarn * .85 + fuzz * .12;` },
  denim: { size: 0.055, depth: 0.0005, code: `
    vec2 g = uv * 52.; float d = fract((g.x + g.y * 2.) / 4.), rib = sin(d * 3.14159), thread = .5 + .5 * sin(g.y * 6.28318);
    float slub = pn(vec2(floor(g.x), uv.y * 5.), vec2(52., 5.)), white = step(.8, d) * thread;
    c = mix(vec3(.82), vec3(1.16), slub) * mix(.62, 1.08, rib); c = mix(c, vec3(2.3,2.2,2.1), white * .42); r = .9; h = rib * .7 + thread * .2;` },
  knit: { size: 0.075, depth: 0.0013, code: `
    vec2 g = uv * vec2(14., 18.), f = fract(g); float s = f.x < .5 ? 1. : -1., x = abs(f.x - .5) * 2.; float y = fract(f.y + x * .55);
    float loop_ = sin(clamp(y, 0., 1.) * 3.14159) * sin(clamp(x, .02, 1.) * 3.0), ply = .5 + .5 * sin((y * 3. + s * x * 2.) * 6.28318), fuzz = pn(uv * 260., vec2(260.));
    c = vec3(1.) * mix(.55, 1.1, loop_) * mix(.93, 1.04, ply) * mix(.93, 1.05, fuzz); r = .94; h = loop_ * .85 + ply * .07 + fuzz * .08;` },
  leather: { size: 0.09, depth: 0.00045, code: `
    vec3 a = pc(uv, 34.), b = pc(uv, 78.); float pebble = smoothstep(.02, .3, a.y - a.x), fine = smoothstep(.02, .3, b.y - b.x), wrinkle = pow(1. - abs(2. * pf(uv, vec2(5., 9.)) - 1.), 7.);
    c = vec3(1.) * mix(.8, 1.05, pebble) * mix(.95, 1.03, a.z) * (1. - wrinkle * .15); r = .5 + (1. - pebble) * .3 + pf(uv, vec2(6.)) * .2 - .1; h = pebble * .6 + fine * .15 - wrinkle * .4 + .3;` },
  granite: { size: 0.55, depth: 0.0001, code: `
    vec3 a = pc(uv, 46.), b = pc(uv, 110.), d = pc(uv, 21.);
    c = vec3(1.) * mix(.6, 1.35, a.z); c += step(.86, b.z) * smoothstep(.5, .2, b.x) * vec3(6.5, 5.6, 4.6); c += step(.93, a.z) * smoothstep(.5, .15, a.x) * vec3(8., 5.2, 2.4); c *= mix(.85, 1.1, d.z);
    r = .3 + pf(uv, vec2(5.)) * .4 + step(.86, b.z) * .1; h = .5;` },
  clay: { size: 0.34, depth: 0.0016, code: `
    float lines = .5 + .5 * sin(uv.y * 6.28318 * 46. + pn(uv * vec2(6., 20.), vec2(6., 20.)) * 2.), grit = pn(uv * 230., vec2(230.)), salt = smoothstep(.55, .8, pf(uv, vec2(4., 6.)));
    c = mix(vec3(1.) * mix(.82, 1.12, pf(uv, vec2(7.))), vec3(1.5,1.75,2.1), salt * .34) * mix(.93, 1.04, grit); r = .86 + grit * .1; h = lines * .3 + grit * .45;` },
  cement: { size: 0.9, depth: 0.0007, code: `
    float cloud = pf(uv + pf(uv, vec2(3.)) * .2, vec2(4.)), vein = pow(1. - abs(2. * pf(uv + .37, vec2(3.)) - 1.), 11.); vec3 a = pc(uv, 62.); float chip = step(.86, a.z) * smoothstep(.45, .2, a.x);
    c = vec3(1.) * mix(.78, 1.2, cloud) * (1. - vein * .28); c = mix(c, vec3(1.5,1.38,1.2), chip * .55);
    float worn = smoothstep(.4, .72, pf(uv + .7, vec2(3.))), swirl = pn(uv * 90., vec2(90.));
    r = .22 + worn * .42 + swirl * .1 + vein * .2 - chip * .1; h = .6 + cloud * .2 - vein * .35 + swirl * .05;` },
};

export const maps = Object.fromEntries(Object.keys(SETS).map((k) => [k, { tint: { value: null }, detail: { value: null }, size: SETS[k].size }]));

/** Draws all sets. Must run before the first picture. */
export function bakeTextures(renderer, size = 1024) {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  scene.add(quad);
  const before = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  for (const [name, set] of Object.entries(SETS)) {
    const make = (last) => {
      const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
      quad.material = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', depthTest: false, fragmentShader: `${HEAD}
        void look(vec2 uv, out vec3 c, out float r, out float m, out float h){ uv = fract(uv); c = vec3(1.); r = .5; m = 0.; h = .5; ${set.code} }
        void main(){ vec3 c; float r, m, h; look(vUv, c, r, m, h); float e = 1. / ${size}.;
          float hx, hy, lx, ly, k; vec3 q; look(vUv + vec2(e, 0.), q, k, k, hx); look(vUv - vec2(e, 0.), q, k, k, lx); look(vUv + vec2(0., e), q, k, k, hy); look(vUv - vec2(0., e), q, k, k, ly);
          ${last ? `float metres = ${(set.size / size).toFixed(8)} * 2.; vec2 slope = -vec2(hx - lx, hy - ly) * ${set.depth.toFixed(6)} / metres; vec3 n = normalize(vec3(slope, 1.));
          gl_FragColor = vec4(n.xy * .5 + .5, clamp(r, 0., 1.), m);` : `float round_ = 0.; for(int i=0;i<8;i++){ float a = float(i) * .785398; vec3 qq; float r2, m2, h2; look(vUv + vec2(cos(a), sin(a)) * e * 5., qq, r2, m2, h2); round_ += max(h2 - h, 0.); }
          gl_FragColor = vec4(clamp(c * .5, 0., 1.), clamp(1. - round_ * .16, 0., 1.));`} }` });
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      quad.material.dispose();
      return target.texture;
    };
    maps[name].tint.value = make(false);
    maps[name].detail.value = make(true);
  }
  renderer.setRenderTarget(null);
  renderer.toneMapping = before;
}
