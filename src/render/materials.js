import * as THREE from 'three';

// Shared uniforms, updated once per frame by the stage.
export const U = {
  uCam: { value: new THREE.Vector3() }, uPl: { value: new THREE.Vector3() },
  uNight: { value: 0 }, uTime: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 }, uAmb: { value: new THREE.Color(1, 1, 1) },
};
// Additive light that leaves alpha alone: alpha carries how shiny the ground is.
export const ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
export const CAM_YAW = Math.PI / 4;      // camera sits south-east, looks north-west
export const CAM_PITCH = 0.92;           // ~53 degrees down

const FADE_FRAG = `
  { // Screen-door cutaway: anything between the camera and the hot rod dissolves.
    vec3 fd = uPl - uCam; float ft = dot(vWP - uCam, fd) / dot(fd, fd);
    if (ft < 0.99 && vWP.y > uPl.y + 2.4) {
      float fr = smoothstep(7.0, 13.0, length(vWP - uCam - fd * ft));
      vec2 fp = mod(gl_FragCoord.xy, 4.0);
      float fb = mod(fp.x * 5.0 + fp.y * 7.0 + floor(fp.x * 0.5) * 3.0, 16.0) / 16.0 + 0.03;
      if (fr < fb) discard;
    }
  }`;

export function patch(mat, { fade = true, vert = '', vmain = '', frag = '', color = '', emissive = '', rough = '', norm = '', tail = '', key = '' } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${vert}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n vec4 wpp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n wpp = instanceMatrix * wpp;\n#endif\n vWP = (modelMatrix * wpp).xyz;\n${vmain}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; uniform vec3 uCam, uPl; uniform float uNight, uTime, uWet, uRain;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
${frag}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${fade ? FADE_FRAG : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${norm}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${tail}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emissive}`);
  };
  mat.customProgramCacheKey = () => key + fade;
  return mat;
}

// Asphalt with procedural markings. aR = (lateral m, along m, half width, type)
// type: 0 street, 1 interstate, 2 ramp, 3 plaza. aE = distance to intersection.
export const roadMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.88 }), {
  key: 'road',
  vert: 'attribute vec4 aR; attribute float aE; varying vec4 vR; varying float vE;',
  vmain: 'vR = aR; vE = aE;',
  frag: `varying vec4 vR; varying float vE;
float gSh = 0.0;
float ln(float x, float w){ float a = fwidth(x) * 0.8; return 1.0 - smoothstep(w - a, w + a, abs(x)); }`,
  color: `
    float ty = vR.w, lat = vR.x, al = vR.y, hw = vR.z;
    vec2 wp = vWP.xz;
    float n1 = vnoise(wp * 0.22), n2 = vnoise(wp * 2.3), n3 = vnoise(wp * 0.05 + 7.0);
    vec3 asp = mix(vec3(0.072,0.074,0.082), vec3(0.108,0.105,0.108), n1 * 0.6 + n2 * 0.25);
    if (ty > 0.5) asp = asp * 1.18 + vec3(0.012);
    asp *= 0.86 + 0.28 * n3;
    float mk = 0.0, yl = 0.0, wear = 0.72 + 0.28 * n2;
    if (ty < 2.5) {
      float lane = ty < 0.5 ? hw * 0.5 : hw / 3.0;
      float rut = ty < 1.5 ? abs(abs(mod(lat, lane) - lane * 0.5) - 0.85) : 9.0;
      asp *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.7, rut));
      float gate = ty < 0.5 ? smoothstep(17.5, 18.0, vE) : 1.0;
      mk = ln(abs(lat) - (hw - 1.15), 0.13);
      float dash = step(fract(al / 11.0), 0.42);
      if (ty < 0.5) { yl = max(ln(lat - 0.24, 0.11), ln(lat + 0.24, 0.11)); mk = max(mk, ln(abs(lat) - lane, 0.1) * dash); }
      else if (ty < 1.5) { yl = max(ln(lat - 0.26, 0.12), ln(lat + 0.26, 0.12)); mk = max(mk, max(ln(abs(lat) - lane, 0.11), ln(abs(lat) - lane * 2.0, 0.11)) * dash); }
      mk *= gate; yl *= gate;
      if (ty < 0.5 && vE > 18.4 && vE < 21.6 && abs(lat) < hw - 1.6) { float cw = abs(fract(lat / 1.7 + 0.25) - 0.5) * 2.0, ca = fwidth(lat / 1.7) * 2.0; mk = max(mk, smoothstep(0.5 - ca, 0.5 + ca, cw) * 0.85); }
      if (ty > 1.5) { float ch = fract((al + abs(lat) * 0.9) / 16.0); mk = max(mk, step(ch, 0.075) * step(abs(lat), 2.6)); }
    }
    if (ty > 2.5) { // junction: tyre-worn arcs, dashed guide ring, hatched centre
      float f = lat / hw, ang = al / max(f, 0.02), px = fwidth(lat); asp *= 1.0 - 0.20 * smoothstep(0.16, 0.0, abs(f - 0.52 + (n1 - 0.5) * 0.10)) - 0.10 * smoothstep(0.1, 0.0, abs(f - 0.33));
      mk = ln(lat - hw * 0.74, 0.13) * step(fract(ang * 6.366), 0.5); float isl = hw * 0.17;
      yl = max(ln(lat - isl, 0.14), smoothstep(isl - 0.3 + px, isl - 0.3, lat) * smoothstep(0.42, 0.42 + fwidth((wp.x + wp.y) * 0.55) * 1.5, abs(fract((wp.x + wp.y) * 0.55) - 0.5) * 2.0) * 0.8);
    }
    diffuseColor.rgb = mix(asp, vec3(0.74,0.72,0.66), mk * wear);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80,0.50,0.08), yl * wear);
    { float pud = smoothstep(0.36, 0.72, n1 * 0.55 + vnoise(wp * 0.09 + 3.0) * 0.45 + n2 * 0.08); gSh = uWet * (0.45 + 0.55 * pud); diffuseColor.rgb *= 1.0 - 0.42 * gSh; }`,
  rough: 'roughnessFactor = mix(roughnessFactor, 0.2, gSh * 0.8);',
  tail: 'gl_FragColor.a = 1.0 - gSh * 0.9;',
});
export const groundMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), {
  key: 'ground', fade: false,
  vert: 'attribute vec3 aW; varying vec3 vG3;', vmain: 'vG3 = aW;', frag: 'varying vec3 vG3;\n#define vW vG3.x\nvec2 tw(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }',
  // aW = (water, city, farmland)
  color: `
    { vec2 g = vWP.xz; float a = vnoise(g * 0.11), b = vnoise(tw(g, 0.6) * 0.62), c = vnoise(tw(g, 1.1) * 2.7), d = vnoise(tw(g, 2.2) * 7.5);
      float w = smoothstep(0.45, 0.6, vW + (a - 0.5) * 0.12), city = smoothstep(0.10, 0.34, vG3.y + (b - 0.5) * 0.10), big = vnoise(tw(g, 0.9) * 0.023);
      vec3 wild = diffuseColor.rgb * (0.80 + 0.34 * big) * (0.80 + 0.22 * a + 0.16 * b);
      wild *= 1.0 - 0.30 * smoothstep(0.50, 0.86, c * 0.55 + d * 0.45) + 0.16 * smoothstep(0.55, 0.9, d); // tufts and their lit tips
      wild = mix(wild, wild * vec3(1.16, 1.06, 0.80), smoothstep(0.4, 0.8, vnoise(tw(g, 1.7) * 0.055)) * 0.6);
      if (vG3.z > 0.02) { // ploughed fields: each has its own crop and direction
        vec2 f = tw(g, 0.18) / vec2(58.0, 44.0), id = floor(f), e = abs(fract(f) - 0.5); float h = h21(id + 3.7), on = step(h, 0.62) * smoothstep(0.485, 0.47, max(e.x, e.y)) * smoothstep(0.05, 0.6, vG3.z);
        float row = sin((h < 0.31 ? g.x : g.y) * 3.1 + b * 0.8) * 0.5 + 0.5; vec3 crop = h < 0.2 ? vec3(0.42, 0.33, 0.09) : h < 0.42 ? vec3(0.17, 0.25, 0.07) : vec3(0.26, 0.17, 0.10);
        wild = mix(wild, crop * (0.62 + 0.5 * row) * (0.85 + 0.3 * a), on * 0.8);
      }
      // city blocks: poured slabs, seams, stains
      vec2 s = g / 3.4, id = floor(s), e = abs(fract(s) - 0.5); float seam = smoothstep(0.5 - fwidth(s.x) - 0.012, 0.5, max(e.x, e.y)), tone = h21(id * 1.31 + 9.0), block = h21(floor(g / 27.2) + 5.0);
      vec3 slab = mix(vec3(0.150, 0.146, 0.142), vec3(0.235, 0.222, 0.205), block) * (0.90 + 0.16 * tone) * (0.86 + 0.20 * b + 0.10 * d); slab *= 1.0 - 0.34 * seam - 0.22 * smoothstep(0.62, 0.9, a * 0.5 + b * 0.5);
      diffuseColor.rgb = mix(mix(wild, slab, city), diffuseColor.rgb, w);
      vec2 q = vec2(g.x + g.y, (g.x - g.y) * 0.45) * 0.34; float wv = vnoise(q + vec2(uTime * 0.5, uTime * 0.1)) * vnoise(q * 1.9 - vec2(uTime * 0.2, uTime * 0.45));
      vec3 sea = mix(vec3(0.025,0.10,0.16), vec3(0.06,0.24,0.30), a) + vec3(0.12,0.16,0.17) * smoothstep(0.46, 0.62, wv);
      float foam = smoothstep(0.05, 0.0, abs(vW + (a - 0.5) * 0.12 - 0.5 + sin(uTime * 0.9 + a * 9.0) * 0.02));
      diffuseColor.rgb = mix(diffuseColor.rgb, sea, w) + foam * 0.35; }`,
  rough: '{ float w = smoothstep(0.5, 0.6, vW); roughnessFactor = mix(roughnessFactor, 0.16, w); }',
  norm: `{ float w = smoothstep(0.52, 0.62, vW); if (w > 0.0) { vec2 g = vWP.xz * 0.42, e = vec2(0.35, 0.0); float t = uTime * 0.55;
      // each layer is turned so glints do not line up on the noise grid
      #define WV(q) (vnoise(mat2(0.83, 0.56, -0.56, 0.83) * (q) + vec2(t, t * 0.3)) * 0.5 + vnoise(mat2(0.36, -0.93, 0.93, 0.36) * (q) * 1.9 - vec2(t * 0.7, t)) * 0.32 + vnoise(mat2(-0.62, 0.78, -0.78, -0.62) * (q) * 3.7 + vec2(t * 0.4, -t)) * 0.18)
      float h0 = WV(g); vec3 wn = normalize(vec3((h0 - WV(g + e.xy)) * 0.95, 1.0, (h0 - WV(g + e.yx)) * 0.95));
      normal = normalize(mix(normal, (viewMatrix * vec4(wn, 0.0)).xyz, w)); } }`,
  tail: '{ float w = smoothstep(0.52, 0.62, vW); gl_FragColor.a = 1.0 - max(w * 0.62, uWet * 0.12); }',
});
export const propMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: false }), {
  key: 'prop', vert: 'varying float vG;', vmain: 'vG = vColor.a * 8.0;', frag: 'varying float vG;', color: 'diffuseColor.a = 1.0;',
  emissive: 'totalEmissiveRadiance += vColor.rgb * vG * (vG > 3.0 ? 0.35 + 0.65 * uNight : uNight) ;',
});
export const decalMat = (map) => patch(new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { key: 'decal' });
// Car bodies: a rim that catches the sunset by day and the city by night.
export const carPaint = (mat, key, k = 0.5) => patch(mat, { key: `car${key}${k}`, fade: false,
  emissive: `{ float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6); totalEmissiveRadiance += (mix(vec3(1.0, 0.52, 0.26), vec3(0.24, 0.46, 1.0), uNight) * 0.7 + diffuseColor.rgb * 0.7) * fr * ${k.toFixed(2)}; }` });
