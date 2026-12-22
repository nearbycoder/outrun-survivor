import * as THREE from 'three';
import { ADD, U } from './materials.js';

const VERT = `attribute vec3 aC; attribute vec2 aS; varying vec3 vC; varying float vA, vS; uniform float uPx;
void main(){ vS = fract(float(gl_VertexID) * 0.61803); vC = aC; vA = aS.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aS.x * uPx * projectionMatrix[1][1] / -mv.z; }`;
const FBM = `float h1(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
float fb(vec2 p){ return vn(p) * 0.55 + vn(p * 2.1 + 5.2) * 0.3 + vn(p * 4.3 + 9.1) * 0.15; }`;
// Smoke is lit like a ball of cotton from the upper left and frays as it thins.
const SMOKE = `varying vec3 vC; varying float vA, vS; uniform vec3 uAmb; ${FBM} void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 >= 1.0) discard; float n = fb(p * 1.7 + vS * 37.0), d = (1.0 - r2) * smoothstep(0.62 - 0.55 * (1.0 - r2), 0.95, n + 0.42 * (1.0 - r2)); vec3 N = vec3(p.x, -p.y, sqrt(1.0 - r2)); float l = 0.62 + 0.5 * dot(N, normalize(vec3(-0.55, 0.7, 0.45))) + (n - 0.5) * 0.5; gl_FragColor = vec4(vC * uAmb * l, vA * min(1.0, d * 1.5)); }`;
// Fire: noise eroded by age, coloured by temperature.
const FIRE = `varying vec3 vC; varying float vA, vS; ${FBM} void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r = length(p); if (r >= 1.0) discard; float n = fb(p * 1.9 + vS * 41.0 + vec2(0.0, vA * 1.6)), h = clamp((1.0 - r) * 1.7 + (n - 0.62) * 1.7 - (1.0 - vA) * 0.75, 0.0, 1.0); gl_FragColor = vec4((vec3(1.7, 0.34, 0.05) * h + vec3(1.6, 0.95, 0.28) * h * h * h) * vC * smoothstep(0.0, 0.25, vA), 1.0); }`;
const SPARK = `varying vec3 vC; varying float vA; void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float d = max(0.0, 1.0 - length(p)); gl_FragColor = vec4(vC * d * d * vA, 1.0); }`;

class Points {
  constructor(scene, n, frag, add) {
    this.n = n; this.i = 0; this.live = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.sz = new Float32Array(n * 2);
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1); this.p = new Float32Array(n * 4); // s0, s1, alpha, gravity
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aC', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aS', new THREE.BufferAttribute(this.sz, 2).setUsage(THREE.DynamicDrawUsage));
    this.u = { uPx: { value: 1 }, uAmb: U.uAmb };
    this.m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, ...(add ? ADD : {}) }));
    this.m.frustumCulled = false; this.m.renderOrder = add ? 6 : 5; scene.add(this.m);
  }
  add(x, y, z, vx, vy, vz, life, s0, s1, a, r, g, b, grav = 0, drag = 1.5) {
    const i = this.i; this.i = (i + 1) % this.n; const j = i * 3, k = i * 4;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.v[j] = vx; this.v[j + 1] = vy; this.v[j + 2] = vz; this.col[j] = r; this.col[j + 1] = g; this.col[j + 2] = b;
    this.life[i] = this.max[i] = life; this.p[k] = s0; this.p[k + 1] = s1; this.p[k + 2] = a; this.p[k + 3] = grav; this.drag = drag;
  }
  update(dt) {
    const f = Math.exp(-this.drag * dt || 0);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.sz[i * 2] = 0; continue; }
      this.life[i] -= dt; const j = i * 3, k = i * 4, t = 1 - this.life[i] / this.max[i];
      this.v[j] *= f; this.v[j + 2] *= f; this.v[j + 1] = this.v[j + 1] * f - this.p[k + 3] * dt;
      this.pos[j] += this.v[j] * dt; this.pos[j + 1] += this.v[j + 1] * dt; this.pos[j + 2] += this.v[j + 2] * dt;
      this.sz[i * 2] = this.p[k] + (this.p[k + 1] - this.p[k]) * Math.sqrt(t); this.sz[i * 2 + 1] = this.life[i] > 0 ? this.p[k + 2] * Math.min(1, t * 12) * (1 - t) : 0;
    }
    const a = this.m.geometry.attributes; a.position.needsUpdate = a.aC.needsUpdate = a.aS.needsUpdate = true;
  }
}

const R = (a = 1) => (Math.random() - 0.5) * 2 * a;
export class FX {
  constructor(scene) {
    this.scene = scene; this.smoke = new Points(scene, 1500, SMOKE, false); this.spark = new Points(scene, 1400, SPARK, true); this.fire = new Points(scene, 700, FIRE, true); this.fire.drag = 2.2; this.k = 1; this.smoke.drag = 1.4; this.spark.drag = 1.2;
    // skid marks: ring buffer of quads
    this.SK = 1600; this.sk = 0; this.skAge = new Float32Array(this.SK); const g = (this.skG = new THREE.BufferGeometry());
    this.skP = new Float32Array(this.SK * 12); this.skA = new Float32Array(this.SK * 4); const idx = []; for (let i = 0; i < this.SK; i++) { const a = i * 4; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setAttribute('position', new THREE.BufferAttribute(this.skP, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('a', new THREE.BufferAttribute(this.skA, 1).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'attribute float a; varying float v; void main(){ v = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }', fragmentShader: 'varying float v; void main(){ gl_FragColor = vec4(0.012,0.012,0.014, v); }' }));
    m.frustumCulled = false; m.renderOrder = 1; scene.add(m); this.trail = new Map();
    // tumbling debris
    this.DN = 260; this.d = []; this.di = 0; const dg = new THREE.BoxGeometry(1, 1, 1);
    this.dm = new THREE.InstancedMesh(dg, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4 }), this.DN); this.dm.frustumCulled = false; this.dm.castShadow = true; scene.add(this.dm);
    for (let i = 0; i < this.DN; i++) { this.d.push({ life: 0 }); this.dm.setMatrixAt(i, ZERO); this.dm.setColorAt(i, new THREE.Color(1, 1, 1)); }
    // scorch marks left by explosions
    this.SC = 48; this.sc = 0; this.scT = new Float32Array(this.SC); this.scM = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: 'varying vec2 v; varying float s, k; void main(){ v = uv * 2.0 - 1.0; s = fract(float(gl_InstanceID) * 0.618) * 40.0; k = instanceColor.r; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 v; varying float s, k; ${FBM} void main(){ float r = length(v); if (r > 1.0) discard; float a = atan(v.y, v.x), n = fb(v * 2.6 + s), ray = vn(vec2(a * 3.2 + s, 1.7)); float d = smoothstep(1.0, 0.1, r + (n - 0.5) * 0.7 + (ray - 0.5) * 0.45 * r); gl_FragColor = vec4(vec3(0.010, 0.009, 0.010), d * 0.78 * k); }` }), this.SC);
    this.scM.frustumCulled = false; this.scM.renderOrder = 1; for (let i = 0; i < this.SC; i++) { this.scM.setMatrixAt(i, ZERO); this.scM.setColorAt(i, new THREE.Color(0, 0, 0)); } scene.add(this.scM);
    // expanding rings
    this.rings = []; const rg = new THREE.RingGeometry(0.945, 1, 72).rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) { const q = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ transparent: true, ...ADD, depthWrite: false, side: THREE.DoubleSide })); q.visible = false; q.renderOrder = 4; scene.add(q); this.rings.push({ m: q, t: 1, T: 1, r: 1 }); }
  }
  ring(x, y, z, r, color, T = 0.5) { const q = this.rings.find((k) => k.t >= k.T) || this.rings[0]; q.t = 0; q.T = T; q.r = r; q.c = new THREE.Color(color).multiplyScalar(2.4); q.m.position.set(x, y + 0.25, z); q.m.visible = true; }
  sparks(x, y, z, n, v = 9, c = [3.4, 1.7, 0.6]) { n *= this.k; for (let i = 0; i < n; i++) this.spark.add(x, y, z, R(v), Math.random() * v * 0.7, R(v), 0.25 + Math.random() * 0.4, 0.32, 0.1, 1, ...c, 16); }
  puff(x, y, z, s, a = 0.4, g = 0.55, life = 0.9, vx = 0, vz = 0) { this.smoke.add(x + R(0.3), y, z + R(0.3), vx + R(0.9), 0.7 + Math.random(), vz + R(0.9), life * (0.7 + Math.random() * 0.6), s * 0.5, s * 2, a, g, g, g * 1.03); }
  scorch(x, y, z, r) { const i = this.sc; this.sc = (i + 1) % this.SC; this.scT[i] = 1; M.makeRotationY(Math.random() * 6.28).scale(V.set(r, 1, r)).setPosition(x, y + 0.085, z); this.scM.setMatrixAt(i, M); this.scM.instanceMatrix.needsUpdate = true; }
  explode(x, y, z, s = 1) {
    for (let i = 0; i < 15 * s * this.k; i++) { const a = Math.random() * 6.28, v = Math.random() * 10 * s; this.fire.add(x, y + 0.6, z, Math.cos(a) * v, 2 + Math.random() * 9 * s, Math.sin(a) * v, 0.4 + Math.random() * 0.55, 2.6 * s, 5.6 * s, 1, 1.05, 1.05, 1.05, 1); }
    for (let i = 0; i < 14 * s * this.k; i++) { const a = Math.random() * 6.28, v = 2 + Math.random() * 7; this.smoke.add(x, y + 1, z, Math.cos(a) * v, 2 + Math.random() * 5, Math.sin(a) * v, 1 + Math.random() * 1.3, 2 * s, 6 * s, 0.6, 0.13, 0.12, 0.12); }
    this.sparks(x, y + 1, z, 20 * s, 18); this.ring(x, y, z, 9 * s, '#ff9a4a', 0.4);
  }
  debris(x, y, z, n, v, cols, vx = 0, vz = 0) {
    n *= this.k; for (let i = 0; i < n; i++) { const o = this.d[(this.di = (this.di + 1) % this.DN)]; Object.assign(o, { x: x + R(), y: y + 0.4, z: z + R(), vx: vx * 0.5 + R(v), vy: 3 + Math.random() * v * 0.7, vz: vz * 0.5 + R(v), rx: R(3), ry: R(3), rz: R(3), wx: R(14), wy: R(14), wz: R(14), y0: y, life: 2.2 + Math.random() * 1.6, sx: 0.12 + Math.random() * 0.7, sy: 0.05 + Math.random() * 0.12, sz: 0.12 + Math.random() * 0.55, i: this.di }); this.dm.setColorAt(this.di, COL.set(cols[(Math.random() * cols.length) | 0])); this.dm.instanceColor.needsUpdate = true; }
  }
  skid(id, x, y, z, a) {
    const p = this.trail.get(id);
    if (a <= 0) { if (p) this.trail.delete(id); return; }
    if (p) {
      const dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz); if (l < 0.45) return;
      if (l < 6) { const i = this.sk; this.sk = (i + 1) % this.SK; const nx = (-dz / l) * 0.15, nz = (dx / l) * 0.15, P = this.skP, o = i * 12, yy = y + 0.1; P.set([p.x - nx, p.y, p.z - nz, p.x + nx, p.y, p.z + nz, x - nx, yy, z - nz, x + nx, yy, z + nz], o); this.skA.set([p.a, p.a, a, a], i * 4); this.skAge[i] = 1; this.dirty = true; p.y = yy; }
      p.x = x; p.z = z; p.a = a; p.y = y + 0.1;
    } else this.trail.set(id, { x, y: y + 0.1, z, a });
  }
  update(dt, stage) {
    const px = (stage.renderer.domElement.height / 2); this.smoke.u.uPx.value = this.spark.u.uPx.value = this.fire.u.uPx.value = px; this.fire.update(dt); this.smoke.update(dt); this.spark.update(dt);
    for (const q of this.rings) if (q.t < q.T) { q.t += dt; const k = Math.min(1, q.t / q.T), e = 1 - (1 - k) ** 3; q.m.scale.setScalar(q.r * e + 0.01); q.m.material.color.copy(q.c).multiplyScalar(1 - k); if (k >= 1) q.m.visible = false; }
    for (const o of this.d) if (o.life > 0) {
      o.life -= dt; o.vy -= 24 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.rx += o.wx * dt; o.ry += o.wy * dt; o.rz += o.wz * dt;
      if (o.y < o.y0 + 0.08) { o.y = o.y0 + 0.08; o.vy *= -0.38; o.vx *= 0.6; o.vz *= 0.6; o.wx *= 0.5; o.wy *= 0.5; o.wz *= 0.5; }
      const s = Math.min(1, o.life * 2); M.compose(V.set(o.x, o.y, o.z), Q.setFromEuler(E3.set(o.rx, o.ry, o.rz)), S.set(o.sx * s, o.sy * s, o.sz * s)); this.dm.setMatrixAt(o.i, o.life > 0 ? M : ZERO); this.dm.instanceMatrix.needsUpdate = true;
    }
    this.fade = (this.fade || 0) + dt; if (this.fade > 0.25) { for (let i = 0; i < this.SC; i++) { this.scT[i] = Math.max(0, this.scT[i] - this.fade / 24); this.scM.setColorAt(i, COL.setScalar(Math.min(1, this.scT[i] * 2.5))); } this.scM.instanceColor.needsUpdate = true; const f = Math.exp(-this.fade * 0.09); for (let i = 0; i < this.skA.length; i++) this.skA[i] *= f; this.fade = 0; this.dirty = true; }
    if (this.dirty) { this.skG.attributes.position.needsUpdate = this.skG.attributes.a.needsUpdate = true; this.dirty = false; }
  }
}
export const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const COL = new THREE.Color(), M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), S = new THREE.Vector3();
