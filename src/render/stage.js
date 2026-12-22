import * as THREE from 'three';
import { Post } from './post.js';
import { Rain } from './rain.js';
import { resolve, autoStart, AUTO_LAST } from './quality.js';
import { U, CAM_YAW, CAM_PITCH } from './materials.js';
import { clamp, lerp } from '../sim/rng.js';

const K = (t, sun, si, az, el, sky, gnd, hi, night, exp) => ({ t, sun: new THREE.Color(sun), si, az, el, sky: new THREE.Color(sky), gnd: new THREE.Color(gnd), hi, night, exp });
// One run: golden hour -> dusk -> night -> dawn. az is relative to the camera.
const DAY = [
  K(0.0, '#ffb978', 4.2, 1.95, 0.52, '#9db9ea', '#8a5f47', 1.25, 0.0, 1.24),
  K(0.12, '#ff9a55', 3.9, 2.05, 0.36, '#93a2dd', '#84533f', 1.15, 0.12, 1.22),
  K(0.24, '#ff6540', 2.5, 2.2, 0.25, '#7f7ac4', '#5c3a48', 1.15, 0.55, 1.18),
  K(0.36, '#9a8cff', 1.0, 2.4, 0.6, '#4d5bab', '#2a2440', 1.25, 0.95, 1.18),
  K(0.5, '#9dbbff', 1.15, 2.5, 0.85, '#3f549c', '#1f2136', 1.25, 1.0, 1.22),
  K(0.84, '#9dbbff', 1.15, 2.7, 0.85, '#42579f', '#212338', 1.25, 1.0, 1.22),
  K(0.94, '#ff9c8a', 2.0, 0.9, 0.3, '#8a8fd0', '#54404c', 1.2, 0.5, 1.16),
  K(1.0, '#ffd6a0', 3.9, 0.8, 0.45, '#a9c6f2', '#8b7260', 1.35, 0.0, 1.14),
];

const C1 = new THREE.Color(), smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class Stage {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color('#1a2030');
    this.cam = new THREE.PerspectiveCamera(20, 1, 30, 420);
    this.hemi = new THREE.HemisphereLight('#fff', '#444', 1); this.scene.add(this.hemi);
    const s = (this.sun = new THREE.DirectionalLight('#fff', 3)); s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048); s.shadow.camera.near = 10; s.shadow.camera.far = 420; s.shadow.bias = -0.0006; s.shadow.normalBias = 0.06;
    this.scene.add(s, s.target);
    this.head = new THREE.SpotLight('#ffe2b0', 0, 62, 0.5, 0.65, 1.1); this.scene.add(this.head, this.head.target);
    this.flash = new THREE.PointLight('#ff9a4a', 0, 38, 1.5); this.scene.add(this.flash);
    this.scene.environment = this.env();
    this.set = { gfx: 'auto' }; this.auto = this.best = autoStart(r); this.look = new THREE.Vector3(); this.off = new THREE.Vector2(); this.shake = 0; this.zoom = 1; this.span = 64; this.focus = null;
    this.post = new Post(r, this.scene, this.cam); this.bloom = this.post.bloom; this.rain = new Rain(this.scene);
    this.apply(); addEventListener('resize', () => this.resize());
  }
  env() {
    // A tiny sunset studio: warm horizon, cool zenith, two long softboxes.
    const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 32, 24);
    s.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }', fragmentShader: 'varying vec3 d; void main(){ float y = d.y; vec3 c = mix(vec3(1.5,0.62,0.28), vec3(0.22,0.33,0.62), smoothstep(0.0,0.55,y)); c = mix(vec3(0.2,0.19,0.2), c, smoothstep(-0.06,0.05,y)); gl_FragColor = vec4(c,1.0); }' })));
    for (const [x, z, w] of [[-14, 10, 26], [16, -8, 20]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.4, 4.6), side: THREE.DoubleSide })); m.position.set(x, 22, z); m.lookAt(0, 0, 0); s.add(m); }
    const p = new THREE.PMREMGenerator(this.renderer), t = p.fromScene(s, 0.02).texture; p.dispose();
    return t;
  }
  // Apply graphics settings; safe to call at any time, including mid-run.
  apply(set = this.set) {
    this.set = set; const q = (this.q = resolve(set, this.auto)), s = this.sun, m = [0, 1024, 2048, 4096][q.shadows];
    s.castShadow = m > 0; if (m && s.shadow.mapSize.x !== m) { s.shadow.mapSize.set(m, m); s.shadow.map?.dispose(); s.shadow.map = null; }
    const grade = q.bloom || q.lens || q.reflect || q.shade, top = set.gfx === 'ultra';
    this.post.set({ grade, msaa: q.res < 0.8 ? 2 : 4, ao: q.shade ? (top ? 14 : 8) : 0, ssr: q.reflect ? (top ? 26 : 18) : 0, bloom: q.bloom, lens: q.lens });
    this.rain.on = q.rain; this.resize();
  }
  // Auto quality: give up the most expensive things first.
  slower() { if (this.set.gfx !== 'auto' || this.auto >= AUTO_LAST) return false; this.auto++; this.apply(); return true; }
  faster() { if (this.set.gfx !== 'auto' || this.auto <= this.best) return false; this.auto--; this.apply(); return true; }
  // Compile every shader the run can need while the loading screen is up.
  async warm() { const r = this.renderer; r.setRenderTarget(this.post.a); const p = r.compileAsync(this.scene, this.cam); r.setRenderTarget(null); await Promise.race([p, new Promise((k) => setTimeout(k, 6000))]); }
  resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 1.75) * this.q.res;
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.post.size(w * dpr, h * dpr);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  setDay(f) {
    let i = 0; while (i < DAY.length - 2 && f > DAY[i + 1].t) i++;
    const a = DAY[i], b = DAY[i + 1], u = clamp((f - a.t) / (b.t - a.t), 0, 1), n = lerp(a.night, b.night, u);
    this.sun.color.lerpColors(a.sun, b.sun, u); this.sun.intensity = lerp(a.si, b.si, u);
    this.hemi.color.lerpColors(a.sky, b.sky, u); this.hemi.groundColor.lerpColors(a.gnd, b.gnd, u); this.hemi.intensity = lerp(a.hi, b.hi, u);
    this.az = CAM_YAW + lerp(a.az, b.az, u); this.el = lerp(a.el, b.el, u);
    U.uNight.value = n; this.night = n; this.renderer.toneMappingExposure = lerp(a.exp, b.exp, u);
    U.uRain.value = smoothstep(0.38, 0.45, f) * (1 - smoothstep(0.66, 0.74, f)); U.uWet.value = smoothstep(0.24, 0.42, f) * (1 - smoothstep(0.9, 1, f)) * 0.95 + 0.05;
    U.uAmb.value.copy(this.hemi.color).multiplyScalar(0.55).add(C1.copy(this.sun.color).multiplyScalar(0.42)).multiplyScalar(lerp(0.95, 0.72, n));
    this.scene.environmentIntensity = lerp(0.75, 0.32, n); this.bloom.strength = lerp(0.3, 0.6, n);
  }
  follow(P, dt, snap) {
    const v = Math.hypot(P.vx, P.vz), k = snap ? 1 : 1 - Math.exp(-dt * 2.2), port = Math.min(1, innerWidth / innerHeight);
    // Look where the car is going, but keep the pursuit in frame.
    this.off.x += (P.vx * 0.34 - this.off.x) * k; this.off.y += (P.vz * 0.34 - this.off.y) * k;
    const kk = snap ? 1 : 1 - Math.exp(-dt * 14);
    this.look.x = P.x + this.off.x; this.look.z = P.z + this.off.y; this.look.y += (P.y - this.look.y) * (snap ? 1 : 1 - Math.exp(-dt * 5)); void kk;
    const target = this.focus?.span ?? lerp(58, 72, clamp(v / 50, 0, 1)) / Math.max(0.62, Math.sqrt(port));
    this.span += (target - this.span) * (snap ? 1 : 1 - Math.exp(-dt * 1.6));
    const pitch = this.focus?.pitch ?? CAM_PITCH, yaw = CAM_YAW + (this.focus?.yaw ?? 0), D = this.span / 2 / Math.tan((this.cam.fov * Math.PI) / 360);
    this.shake = Math.max(0, this.shake - dt * 2.4); const sh = this.shake * this.shake * 1.7, t = performance.now() * 0.001;
    const lx = this.look.x + (this.focus?.dx ?? 0), lz = this.look.z + (this.focus?.dz ?? 0);
    this.cam.position.set(lx + Math.sin(yaw) * Math.cos(pitch) * D, this.look.y + Math.sin(pitch) * D, lz + Math.cos(yaw) * Math.cos(pitch) * D);
    this.cam.up.set(0, 1, 0); this.cam.lookAt(lx, this.look.y, lz);
    this.cam.translateX(Math.sin(t * 71) * sh); this.cam.translateY(Math.sin(t * 83 + 2) * sh);
    this.cam.near = Math.max(4, D - 130); this.cam.far = D + 190; this.cam.updateProjectionMatrix();
    U.uCam.value.copy(this.cam.position); U.uPl.value.set(P.x, P.y + 0.6, P.z);
    // Shadow frustum snaps to texels so edges do not crawl.
    const R = this.span * 0.98 * Math.max(1, Math.min(1.5, this.cam.aspect * 0.72)), c = this.sun.shadow.camera;
    if (Math.abs(c.right - R) > 3) { c.left = c.bottom = -R; c.right = c.top = R; c.updateProjectionMatrix(); }
    const tx = (2 * R) / this.sun.shadow.mapSize.x, sx = Math.round(lx / tx) * tx, sz = Math.round(lz / tx) * tx;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + Math.sin(this.az) * Math.cos(this.el) * 200, Math.sin(this.el) * 200, sz + Math.cos(this.az) * Math.cos(this.el) * 200);
    const hs = Math.sin(P.h), hc = Math.cos(P.h);
    this.head.intensity = 150 * clamp(this.night * 1.3, 0, 1); this.head.position.set(P.x + hs * 1.5, P.y + 2.6, P.z + hc * 1.5); this.head.target.position.set(P.x + hs * 24, P.y - 0.6, P.z + hc * 24);
    this.flash.intensity *= Math.exp(-dt * 9); this.cam.updateMatrixWorld(); this.post.step(dt, P, this.span); this.rain.update(this.look, this.span, dt);
  }
  boom(x, y, z, k = 1) { this.flash.position.set(x, y + 4, z); this.flash.intensity = 130 * Math.min(1.4, k); this.post.shock(x, y, z, 13 * k, Math.min(1, 0.6 * k)); }
  render() { this.post.render(); }
}
