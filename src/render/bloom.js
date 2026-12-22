// Glow: a chain of small blurs instead of one big one. The scene is shrunk five
// times (13-tap, with bright specks averaged out so sparks do not flicker), then
// each level is blurred back up and added to the next. Far cheaper than a
// full-size Gaussian stack, and the falloff is smoother.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DOWN = `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
float lum(vec3 c){ return max(c.r, max(c.g, c.b)); }
vec3 s(float x, float y){ return min(texture2D(t, vUv + vec2(x, y) * px).rgb, vec3(40.0)); }
vec3 box(vec3 a, vec3 b, vec3 c, vec3 d, inout float w){ vec3 m = (a + b + c + d) * 0.25; float k = first > 0.5 ? 1.0 / (1.0 + lum(m)) : 1.0; w *= k; return m * w; }
void main(){
  vec3 a = s(-2., 2.), b = s(0., 2.), c = s(2., 2.), d = s(-2., 0.), e = s(0., 0.), f = s(2., 0.), g = s(-2., -2.), h = s(0., -2.), i = s(2., -2.), j = s(-1., 1.), k = s(1., 1.), l = s(-1., -1.), m = s(1., -1.);
  float w0 = 0.5, w1 = 0.125, w2 = 0.125, w3 = 0.125, w4 = 0.125;
  vec3 o = box(j, k, l, m, w0) + box(a, b, d, e, w1) + box(b, c, e, f, w2) + box(d, e, g, h, w3) + box(e, f, h, i, w4); o /= w0 + w1 + w2 + w3 + w4;
  if (first > 0.5) { float v = lum(o), q = clamp(v - 0.72, 0.0, 0.56); o *= max(v - 1.0, q * q / 1.12) / max(v, 1e-4); }
  gl_FragColor = vec4(o, 1.0);
}`;
const UP = `varying vec2 vUv; uniform sampler2D t, base; uniform vec2 px; uniform float k;
vec3 s(float x, float y){ return texture2D(t, vUv + vec2(x, y) * px).rgb; }
void main(){ vec3 o = s(0., 0.) * 4.0 + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2.0 + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.); gl_FragColor = vec4(texture2D(base, vUv).rgb + o / 16.0 * k, 1.0); }`;

export class Bloom {
  constructor(levels = 5) {
    const T = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), f = (value) => ({ value }), M = (fragmentShader, uniforms) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false }));
    this.strength = 0.5; this.d = Array.from({ length: levels }, T); this.u = Array.from({ length: levels - 1 }, T);
    this.down = M(DOWN, { t: f(null), px: f(new THREE.Vector2()), first: f(1) }); this.up = M(UP, { t: f(null), base: f(null), px: f(new THREE.Vector2()), k: f(1.1) });
  }
  get texture() { return this.u[0].texture; }
  size(w, h) { this.d.forEach((t, i) => { const x = Math.max(2, w >> (i + 1)), y = Math.max(2, h >> (i + 1)); t.setSize(x, y); this.u[i]?.setSize(x, y); }); }
  render(r, src) {
    const D = this.down.material.uniforms, U = this.up.material.uniforms; let t = src;
    this.d.forEach((o, i) => { D.t.value = t.texture; D.px.value.set(1 / t.width, 1 / t.height); D.first.value = i ? 0 : 1; r.setRenderTarget(o); this.down.render(r); t = o; });
    for (let i = this.u.length - 1; i >= 0; i--) { U.t.value = t.texture; U.base.value = this.d[i].texture; U.px.value.set(1 / t.width, 1 / t.height); r.setRenderTarget(this.u[i]); this.up.render(r); t = this.u[i]; }
  }
}
