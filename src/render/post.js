// Post pipeline: scene -> world FX (contact shade, wet reflections, mist,
// cloud shadow) -> bloom -> grade (shockwaves, speed blur, tonemap, colour).
// Every stage can be switched off; with all of them off the scene goes straight
// to the canvas.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Bloom } from './bloom.js';
import { U } from './materials.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;

const WORLD = `
varying vec2 vUv; uniform sampler2D tC, tD; uniform mat4 uVP; uniform vec3 uR0, uRX, uRY; uniform vec2 uPx, uNF; uniform vec3 uCam, uPl, uAmb; uniform float uNight, uTime, uWet, uRain, uMpp;
${NOISE}
// World position = camera + view ray * depth: no matrices in the inner loops.
float deep(vec2 uv){ return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - (texture2D(tD, uv).r * 2.0 - 1.0) * (uNF.y - uNF.x)); }
vec3 wpos(vec2 uv){ return uCam + (uR0 + uRX * uv.x + uRY * uv.y) * deep(uv); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec4 src = texture2D(tC, vUv); vec3 col = src.rgb; float shine = clamp(1.0 - src.a, 0.0, 1.0);
  vec3 p = wpos(vUv); float n0 = ign(gl_FragCoord.xy);
  #if AO_N > 0
  {
    vec3 r = wpos(vUv + vec2(uPx.x, 0.0)) - p, l = p - wpos(vUv - vec2(uPx.x, 0.0)), u = wpos(vUv + vec2(0.0, uPx.y)) - p, d = p - wpos(vUv - vec2(0.0, uPx.y));
    vec3 N = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(d, d) ? u : d));
    float occ = 0.0, R = 2.1;
    for (int i = 0; i < AO_N; i++) {
      float k = (float(i) + n0) / float(AO_N), a = float(i) * 2.39996 + n0 * 6.2831;
      vec3 v = wpos(vUv + vec2(cos(a), sin(a)) * sqrt(k) * R / uMpp * uPx) - p; float dd = dot(v, v);
      occ += max(0.0, dot(v, N) - 0.06) / (dd + 0.25) * smoothstep(R * R * 2.2, 0.0, dd);
    }
    col *= mix(vec3(1.0), vec3(0.20, 0.17, 0.27), clamp(occ * 1.9 / float(AO_N), 0.0, 0.72));
  }
  #endif
  #if SSR_N > 0
  if (shine > 0.02) {
    vec2 g = p.xz; float drops = uRain * smoothstep(0.80, 1.0, vnoise(g * 5.0 + floor(uTime * 11.0) * 7.3));
    vec3 n = normalize(vec3((vnoise(g * 1.7 + uTime * 0.25) - 0.5) * 0.022 + drops * 0.05, 1.0, (vnoise(g * 1.7 + 31.0 - uTime * 0.2) - 0.5) * 0.022 - drops * 0.04));
    n = normalize(n + vec3(uCam.x - p.x, 0.0, uCam.z - p.z) / 250.0 * (n0 - 0.5) * 0.12);
    vec3 V = normalize(p - uCam), D = reflect(V, n), hit = vec3(0.0); vec4 q0 = uVP * vec4(p, 1.0), qd = uVP * vec4(D, 0.0); float st = 0.26, t = 0.12 + n0 * st, got = 0.0;
    for (int i = 0; i < SSR_N; i++) {
      vec4 q = q0 + qd * t; vec2 s = q.xy / q.w * 0.5 + 0.5;
      if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
      float past = q.w - deep(s);
      if (past > 0.03 && past < 1.0 + st * 1.6) {
        // Halve back towards the surface so neighbouring rays agree on what they hit.
        float a = t - st / 1.2, b = t; for (int j = 0; j < 3; j++) { float m = 0.5 * (a + b); q = q0 + qd * m; vec2 e = q.xy / q.w * 0.5 + 0.5; if (q.w - deep(e) > 0.03) { b = m; s = e; } else a = m; }
        hit = texture2D(tC, s).rgb; got = smoothstep(1.0, 0.86, max(abs(s.x * 2.0 - 1.0), abs(s.y * 2.0 - 1.0))) * smoothstep(34.0, 8.0, t); break; }
      t += st; st *= 1.2;
    }
    float fres = 0.34 + 0.66 * pow(1.0 - max(0.0, -V.y), 3.0); hit = min(hit, vec3(5.0));
    vec3 sky = uAmb * mix(vec3(0.17, 0.15, 0.17), vec3(0.05, 0.065, 0.13), uNight);
    col = mix(col, mix(sky + col * 0.75, hit * 1.05 + col * 0.35, got), shine * fres);
  }
  #endif
  float cloud = smoothstep(0.42, 0.72, vnoise(p.xz * 0.013 + uTime * 0.035) * 0.7 + vnoise(p.xz * 0.041 + uTime * 0.05) * 0.3);
  col *= 1.0 - 0.15 * cloud * (1.0 - uNight);
  // Ground mist pools under the elevated interstate, never over the car.
  float low = clamp((uPl.y - 2.5 - p.y) / 7.0, 0.0, 1.0), m = vnoise(p.xz * 0.045 + vec2(uTime * 0.16, uTime * 0.05)) * 0.65 + vnoise(p.xz * 0.13 - uTime * 0.1) * 0.35;
  col = mix(col, uAmb * mix(vec3(0.42, 0.30, 0.27), vec3(0.075, 0.10, 0.20), uNight), low * smoothstep(0.32, 0.8, m) * mix(0.16, 0.5, uNight));
  gl_FragColor = vec4(col, 1.0);
}`;

const GRADE = `
varying vec2 vUv; uniform sampler2D tC, tB; uniform float uGlow; uniform vec4 uShock[4]; uniform vec2 uFocus; uniform float uAsp, uBoost, uHit, uNight, uTime, uLens;
${NOISE}
vec3 tap(vec2 uv, vec2 ca){ return vec3(texture2D(tC, uv + ca).r, texture2D(tC, uv).g, texture2D(tC, uv - ca).b); }
void main(){
  vec2 uv = vUv, c = uv - 0.5; float r2 = dot(c, c), sh = 0.0;
  if (uLens > 0.5) for (int i = 0; i < 4; i++) if (uShock[i].w > 0.0) {
    vec2 d = (vUv - uShock[i].xy) * vec2(uAsp, 1.0); float l = length(d), k = (l - uShock[i].z) / 0.045, w = exp(-k * k) * uShock[i].w;
    uv -= d / max(l, 1e-4) / vec2(uAsp, 1.0) * w * 0.028; sh += w;
  }
  vec2 ca = c * (r2 * (0.0015 + 0.004 * uBoost + 0.014 * uHit) + sh * 0.004) * uLens;
  vec3 col = tap(uv, ca);
  if (uLens > 0.5 && uBoost > 0.01) {
    vec2 dir = uv - uFocus; float k = uBoost * smoothstep(0.16, 0.75, length(dir * vec2(uAsp, 1.0))) * 0.042, j = h21(gl_FragCoord.xy + fract(uTime) * 61.0) * 0.8;
    for (int i = 1; i < 8; i++) col += tap(uv - dir * k * (float(i) + j) / 8.0, ca); col /= 8.0;
  }
  if (uGlow > 0.0) col += texture2D(tB, uv).rgb * uGlow;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 o = gl_FragColor.rgb; float l = dot(o, vec3(0.2126, 0.7152, 0.0722));
  o = mix(vec3(l), o, mix(1.3, 1.2, uNight));                                    // vibrance
  o += (1.0 - l) * (1.0 - l) * mix(vec3(-0.004, 0.0, 0.020), vec3(-0.012, 0.004, 0.034), uNight) + l * l * vec3(0.022, 0.007, -0.020); // cool shadows, warm lights
  o = mix(o, o * o * (3.0 - 2.0 * o), 0.24);                                      // contrast
  o *= 1.0 - r2 * mix(0.28, 0.62, uNight);
  o += (h21(gl_FragCoord.xy + fract(uTime * 7.0) * 91.0) - 0.5) * 0.018;
  gl_FragColor = vec4(o, 1.0);
}`;

export class Post {
  constructor(r, scene, cam) {
    this.r = r; this.scene = scene; this.cam = cam; this.q = null; this.shocks = []; this.v = new THREE.Vector3(); this.boost = 0; this.hit = 0; this.w = this.h = 4;
    this.bloom = new Bloom();
    const M = () => new THREE.Matrix4(), f = (v) => ({ value: v });
    this.world = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: VS, fragmentShader: WORLD, defines: { AO_N: 8, SSR_N: 18 }, uniforms: { tC: f(null), tD: f(null), uVP: f(M()), uR0: f(new THREE.Vector3()), uRX: f(new THREE.Vector3()), uRY: f(new THREE.Vector3()), uNF: f(new THREE.Vector2()), uPx: f(new THREE.Vector2()), uMpp: f(1), uCam: U.uCam, uPl: U.uPl, uAmb: U.uAmb, uNight: U.uNight, uTime: U.uTime, uWet: U.uWet, uRain: U.uRain } }));
    this.grade = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: VS, fragmentShader: GRADE, uniforms: { tC: f(null), tB: f(null), uGlow: f(0), uShock: f([0, 1, 2, 3].map(() => new THREE.Vector4())), uFocus: f(new THREE.Vector2(0.5, 0.5)), uAsp: f(1), uBoost: f(0), uHit: f(0), uLens: f(1), uNight: U.uNight, uTime: U.uTime } }));
  }
  // q: { msaa, ao, ssr, bloom, lens, grade }
  set(q) {
    const was = this.q; this.q = q; const d = this.world.material.defines;
    if (d.AO_N !== q.ao || d.SSR_N !== q.ssr) { d.AO_N = q.ao; d.SSR_N = q.ssr; this.world.material.needsUpdate = true; }
    this.grade.material.uniforms.uLens.value = q.lens ? 1 : 0;
    if (!was || was.msaa !== q.msaa || was.grade !== q.grade || !!(was.ao || was.ssr) !== !!(q.ao || q.ssr)) this.alloc();
  }
  alloc() {
    this.a?.depthTexture?.dispose(); this.a?.dispose(); this.b?.dispose(); this.a = this.b = null; const q = this.q; if (!q || !q.grade) return;
    this.a = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, samples: q.msaa });
    if (q.ao || q.ssr) { this.a.depthTexture = new THREE.DepthTexture(this.w, this.h, THREE.UnsignedIntType); this.b = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType, depthBuffer: false }); }
  }
  size(w, h) { this.w = Math.max(4, Math.round(w)); this.h = Math.max(4, Math.round(h)); this.bloom.size(this.w, this.h); this.alloc(); }
  shock(x, y, z, r, k = 1) { if (this.shocks.length > 3) this.shocks.shift(); this.shocks.push({ x, y, z, r, k, t: 0 }); }
  step(dt, P, span) {
    this.boost += ((P.boosting ? 1 : 0) - this.boost) * Math.min(1, dt * 5); this.hit = Math.max(0, this.hit - dt * 2.6);
    const u = this.grade.material.uniforms, V = this.v; V.set(P.x, P.y + 0.6, P.z).project(this.cam); u.uFocus.value.set(V.x * 0.5 + 0.5, V.y * 0.5 + 0.5);
    this.shocks = this.shocks.filter((s) => (s.t += dt) < 0.55); u.uShock.value.forEach((o, i) => { const s = this.shocks[i]; if (!s) return o.set(0, 0, 0, 0); const k = s.t / 0.55; V.set(s.x, s.y + 0.6, s.z).project(this.cam); o.set(V.x * 0.5 + 0.5, V.y * 0.5 + 0.5, ((1 - (1 - k) ** 2) * s.r) / span, (1 - k) * s.k); });
    u.uBoost.value = this.boost; u.uHit.value = this.hit; u.uAsp.value = this.w / this.h; this.world.material.uniforms.uMpp.value = span / this.h;
  }
  render() {
    const { r, q, a, b, cam } = this;
    if (!q.grade) { r.setRenderTarget(null); r.render(this.scene, cam); return; }
    r.setRenderTarget(a); r.render(this.scene, cam); let out = a;
    if (b) {
      const u = this.world.material.uniforms; u.tC.value = a.texture; u.tD.value = a.depthTexture; u.uPx.value.set(1 / this.w, 1 / this.h);
      u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = cam.matrixWorld.elements, ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect;
      u.uRX.value.set(e[0], e[1], e[2]).multiplyScalar(2 * tx); u.uRY.value.set(e[4], e[5], e[6]).multiplyScalar(2 * ty);
      u.uR0.value.set(-e[8], -e[9], -e[10]).addScaledVector(u.uRX.value, -0.5).addScaledVector(u.uRY.value, -0.5); u.uNF.value.set(cam.near, cam.far);
      r.setRenderTarget(b); this.world.render(r); out = b;
    }
    const G = this.grade.material.uniforms; if (q.bloom) { this.bloom.render(r, out); G.tB.value = this.bloom.texture; } G.uGlow.value = q.bloom ? this.bloom.strength * 0.42 : 0;
    this.grade.material.uniforms.tC.value = out.texture; r.setRenderTarget(null); this.grade.render(r);
  }
}
