// Mirrors simulation state into the scene every frame.
import * as THREE from 'three';
import { ADD } from './materials.js';
import { buildHero, buildCop, buildCiv, buildHeli, BARS, canvasTex } from './carModels.js';
import { DRIFT } from '../sim/world.js';
import { loopFrame } from '../sim/roads.js';
import { ZERO } from './fx.js';
import { loopParts } from './scenery.js';
import { clamp, wrapAngle } from '../sim/rng.js';

const at0A = { x: 0, y: 0, z: 0 };
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = new THREE.Vector3(1, 1, 1), Cc = new THREE.Color();
const AX = new THREE.Vector3(), AY = new THREE.Vector3(), AZ = new THREE.Vector3(), PV = new THREE.Vector3();
function carMatrix(c, out) {
  if (c.loop) {
    const f = loopFrame(c.loop.lp, c.loop.phi, c.loop.lat), d = c.loop.dir;
    AZ.set(f.fx * d, f.fy * d, f.fz * d); AY.set(f.ux, f.uy, f.uz); AX.crossVectors(AY, AZ); return out.makeBasis(AX, AY, AZ).setPosition(f.x + f.ux * 0.1, f.y + 0.1, f.z + f.uz * 0.1);
  }
  E.set(-c.slope + c.pitch, c.h, c.roll); Q.setFromEuler(E);
  const pv = c.tumble ? 0.75 : 0.25; PV.set(0, pv, 0).applyQuaternion(Q); // roll about the body, not the road
  return out.compose(V.set(c.x - PV.x, c.y + pv - PV.y + 0.03, c.z - PV.z), Q, S.set(1, 1, 1));
}
const glowTex = canvasTex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.35, '#777'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
const coneTex = canvasTex(64, 128, (c, W, H) => { const im = c.createImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = y / H, sp = 0.1 + v * 0.42, d = Math.abs(x / W - 0.5) / sp, a = Math.max(0, 1 - d * d) * Math.pow(1 - v, 1.5) * Math.min(1, v * 9) * 255, i = (y * W + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = a; im.data[i + 3] = 255; } c.putImageData(im, 0, 0); });
const inst = (scene, geo, mat, n, shadow) => { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.castShadow = !!shadow; m.receiveShadow = !!shadow; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; };
const addMat = (map) => new THREE.MeshBasicMaterial({ map, ...ADD, transparent: true, depthWrite: false });
const flat = (w, l) => new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2);
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...o });
const ITEM = {
  repair: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 0.9), std('#c4242c', { emissive: '#5a0d10' })), at(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.16), std('#ddd')), 0, 0.52, 0), at(new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.92), glow('#fff', 1.4)), 0, 0, 0), at(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.93), glow('#fff', 1.4)), 0, 0, 0)); return g; },
  nitro: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.0, 6, 14), std('#1f6fd8', { metalness: 0.5, roughness: 0.25, emissive: '#0a3a8a' })), at(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.35, 10), std('#dfe5ea', { metalness: 1, roughness: 0.2 })), 0, 1.05, 0), new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.22, 16), glow('#8fe0ff', 1.8))); g.rotation.z = 0.35; return g; },
  vacuum: () => horseshoe(1), jammer: () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 0.5), std('#23272d')), at(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5, 6), std('#111')), 0.35, 1.3, 0), at(new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), glow('#c78bff', 3)), 0.35, 2.1, 0), at(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.4, 0.52), glow('#c78bff', 1.3)), 0, 0.25, 0)); return g; },
};
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
const glow = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
function horseshoe(s) { const g = new THREE.Group(), r = std('#c8202a', { roughness: 0.3 }), w = std('#e6e9ec', { metalness: 0.8, roughness: 0.25 }); g.add(new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.25, 10, 24, Math.PI), r)); for (const q of [-1, 1]) g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.7, 12), r), q * 0.75, -0.35, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.32, 12), w), q * 0.75, -0.85, 0)); g.scale.setScalar(s); return g; }

const oilMat = new THREE.MeshPhysicalMaterial({ color: '#07060a', roughness: 0.08, metalness: 0.3, clearcoat: 1, transparent: true, opacity: 0.93, iridescence: 1, iridescenceIOR: 1.6, envMapIntensity: 1.6, polygonOffset: true, polygonOffsetFactor: -3 }), iceMat = new THREE.MeshPhysicalMaterial({ color: '#a9dcff', roughness: 0.04, transparent: true, opacity: 0.34, envMapIntensity: 2, polygonOffset: true, polygonOffsetFactor: -3 });
const oilGeos = [0, 1, 2].map((k) => { const s = new THREE.Shape(); for (let i = 0; i <= 26; i++) { const a = (i / 26) * 6.2832, r = 0.86 + 0.12 * Math.sin(a * 3 + k * 2) + 0.08 * Math.sin(a * 5 + k); i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); });
const GADGET = {
  oil: (g, w) => { const m = new THREE.Mesh(oilGeos[(Math.random() * 3) | 0], w.owned.oil > 5 ? iceMat : oilMat); m.receiveShadow = true; m.rotation.y = Math.random() * 6; m.userData.f = () => { const k = Math.min(1, g.t * 4) * Math.min(1, (g.life - g.t) * 1.5); m.scale.set(g.r * k + 0.01, 1, g.r * k + 0.01); m.position.set(g.x, g.y + 0.1, g.z); }; return m; },
  spikes: (g) => { const o = new THREE.Group(), n = Math.floor(g.w * 2.4), m = new THREE.InstancedMesh(new THREE.ConeGeometry(0.13, 0.5, 5), std('#e4e8ec', { metalness: 0.9, roughness: 0.25 }), n * 2), b = new THREE.Mesh(new THREE.BoxGeometry(g.w * 2, 0.08, 0.75), std('#24262a')); for (let i = 0; i < n * 2; i++) { M.makeTranslation(-g.w + ((i >> 1) + 0.5) * ((g.w * 2) / n), 0.3, i & 1 ? 0.2 : -0.2); m.setMatrixAt(i, M); } b.position.y = 0.09; m.castShadow = true; o.add(b, m); o.rotation.y = g.h; o.userData.f = () => { o.position.set(g.x, g.y, g.z); o.scale.set(Math.min(1, g.t * 5), 1, 1); }; return o; },
  barrel: (g) => { const o = new THREE.Group(), i = new THREE.Group(); i.add(new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.5, 16), std('#b52a1c', { roughness: 0.4 })), at(new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.63, 0.14, 16), std('#e6d9b8')), 0, 0.35, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.63, 0.14, 16), std('#e6d9b8')), 0, -0.35, 0)); const l = at(new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), glow('#ff4a2a', 4)), 0, 0.85, 0); i.add(l); i.children.forEach((c) => (c.castShadow = true)); i.position.y = 0.75; o.add(i); o.userData.f = () => { o.position.set(g.x, g.y, g.z); i.rotation.y = g.t * 4; i.rotation.z = Math.max(0, 0.6 - g.t) * Math.sin(g.t * 22); l.visible = (g.t * (g.t > g.fuse ? 9 : 4)) % 1 < 0.5; }; return o; },
  decoy: (g, w) => { const o = new THREE.Group(); if (w.owned.decoy > 5) { const h = buildHero('#7a2a90', '#ffd37a'); o.add(h); } else o.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.9, 8), glow('#ff3a2a', 1.5)), 0, 0.45, 0)); const p = new THREE.Mesh(flat(18, 18), addMat(glowTex)); p.position.y = 0.12; o.add(p); o.userData.f = (fx) => { o.position.set(g.x, g.y, g.z); if (w.owned.decoy > 5) o.rotation.y = g.t * 5; p.material.color.setRGB(1.6, 0.25, 0.15).multiplyScalar(0.7 + 0.3 * Math.sin(g.t * 40)); fx.spark.add(g.x, g.y + 1, g.z, (Math.random() - 0.5) * 5, 4 + Math.random() * 6, (Math.random() - 0.5) * 5, 0.5, 0.7, 0.2, 1, 4, 0.8, 0.4, 14); fx.puff(g.x, g.y + 1.2, g.z, 1.6, 0.25, 0.5, 1.2); }; return o; },
  magnet: (g) => { const o = new THREE.Group(), h = horseshoe(2.1), r = [0, 1, 2].map(() => new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, ...ADD, depthWrite: false }))); h.position.y = 2.4; o.add(h, ...r); o.userData.f = () => { o.position.set(g.x, g.y, g.z); h.rotation.y = g.t * 3; r.forEach((q, i) => { const k = 1 - ((g.t * 1.3 + i / 3) % 1); q.scale.setScalar(g.r * k + 0.01); q.position.y = 0.2; q.material.color.setRGB(1.8, 0.35, 0.5).multiplyScalar((1 - k) * 0.9); }); }; return o; },
  cable: (g) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 6).rotateX(Math.PI / 2), glow('#ffd27a', 2)); m.userData.f = () => { const { a, b } = g; V.set(a.x, a.y + 0.8, a.z); AX.set(b.x, b.y + 0.8, b.z); m.position.copy(V).lerp(AX, 0.5); m.scale.z = V.distanceTo(AX); m.lookAt(AX); }; return m; },
};

export class Views {
  constructor(stage, fx) {
    this.stage = stage; this.fx = fx; const s = (this.scene = stage.scene);
    this.paint = null; this.setPaint('#c3121f', '#f3ead8');
    this.cops = {}; for (const t of Object.keys(BARS)) { const { geo, mat } = buildCop(t); this.cops[t] = inst(s, geo, mat, t === 'boss' ? 6 : 100, true); this.cops[t].setColorAt(0, Cc.set('#fff')); }
    this.civ = [false, true].map((b) => { const { geo, mat } = buildCiv(b); const m = inst(s, geo, mat, 24, true); m.setColorAt(0, Cc.set('#fff')); return m; });
    this.bar = inst(s, new THREE.BoxGeometry(0.5, 0.2, 0.34), new THREE.MeshBasicMaterial(), 240); this.bar.setColorAt(0, Cc);
    this.pool = inst(s, flat(1, 1), addMat(glowTex), 240); this.pool.setColorAt(0, Cc); this.pool.renderOrder = 2;
    this.cone = inst(s, flat(9, 19).translate(0, 0, 11.8).rotateY(0), addMat(coneTex), 140); this.cone.setColorAt(0, Cc); this.cone.renderOrder = 2;
    { const uv = this.cone.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i)); }
    this.cash = inst(s, new THREE.BoxGeometry(1.15, 0.42, 0.62), std('#4d9a4a', { emissive: '#1f5a22', emissiveIntensity: 0.9 }), 420, true);
    this.band = inst(s, new THREE.BoxGeometry(0.3, 0.45, 0.65), glow('#ffe9b0', 1.25), 420);
    this.orb = inst(s, new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial(), 300); this.orb.setColorAt(0, Cc);
    this.items = new Map(); this.gad = new Map(); this.humps = new Map(); this.bombs = new Map(); this.heli = null; this.t = 0;
    const ch = canvasTex(128, 128, (c) => { c.fillStyle = '#e9e2cf'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#e2571f'; for (let i = -1; i < 3; i++) { c.beginPath(); c.moveTo(0, i * 64 + 40); c.lineTo(64, i * 64); c.lineTo(128, i * 64 + 40); c.lineTo(128, i * 64 + 72); c.lineTo(64, i * 64 + 32); c.lineTo(0, i * 64 + 72); c.fill(); } });
    this.humpGeo = new THREE.BufferGeometry(); { const p = [], uv = [], ix = [], N = 14; for (let i = 0; i <= N; i++) { const z = -4.5 + (i / N) * 9, y = 0.95 * Math.cos(((z / 4.5) * Math.PI) / 2) ** 1.4; for (const x of [-3.4, 3.4]) { p.push(x, y + 0.06, z); uv.push(x < 0 ? 0 : 1, i / N * 2); } } for (let i = 0; i < N; i++) { const a = i * 2; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } const n = p.length / 3; for (const sd of [0, 1]) for (let i = 0; i < N; i++) { const a = i * 2 + sd, b = a + 2, k = p.length / 3; p.push(p[a * 3], p[a * 3 + 1], p[a * 3 + 2], p[b * 3], p[b * 3 + 1], p[b * 3 + 2], p[a * 3], 0, p[a * 3 + 2], p[b * 3], 0, p[b * 3 + 2]); uv.push(0, 0, 0, 0, 0, 0, 0, 0); sd ? ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2) : ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } void n; this.humpGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); this.humpGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); this.humpGeo.setIndex(ix); this.humpGeo.computeVertexNormals(); }
    this.humpMat = std('#fff', { map: ch, emissive: '#ffffff', emissiveMap: ch, emissiveIntensity: 0.25, side: THREE.DoubleSide });
  }
  setPaint(p, s) { if (this.hero) this.scene.remove(this.hero); this.hero = buildHero(p, s); this.scene.add(this.hero); }
  // One hidden copy of everything that only turns up mid-run, so its shaders are
  // compiled with the rest.
  warm() {
    if (this.warmed) return; const g = (this.warmed = new THREE.Group()), at0 = { x: 0, y: 0, z: 0, h: 0, r: 4, w: 4, t: 0, T: 1, life: 1, tx: 0, tz: 1, hx: 0, hy: 0, hz: 0, a: at0A, b: at0A };
    for (const k in ITEM) g.add(ITEM[k]()); for (const k in GADGET) for (const n of [1, 6]) g.add(GADGET[k](at0, { owned: { oil: n, decoy: n } }));
    g.add(buildHeli(), new THREE.Mesh(this.humpGeo, this.humpMat), new THREE.Mesh(oilGeos[0], new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })), new THREE.Mesh(oilGeos[0], new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false })), ...loopParts());
    g.traverse((o) => { o.castShadow = o.receiveShadow = o.castShadow || o.receiveShadow; }); g.visible = false; this.scene.add(g);
  }
  reset() { for (const m of [this.items, this.gad, this.humps, this.bombs]) { for (const o of m.values()) this.scene.remove(o); m.clear(); } if (this.heli) { this.scene.remove(this.heli); this.heli = null; } this.fx.trail.clear(); }

  sync(map, list, make, key = (x) => x) {
    const seen = new Set();
    for (const g of list) { const k = key(g); seen.add(k); let o = map.get(k); if (!o) { o = make(g); if (!o) continue; map.set(k, o); this.scene.add(o); } if (o.userData.f) o.userData.f(this.fx, g); }
    for (const [k, o] of map) if (!seen.has(k)) { this.scene.remove(o); map.delete(k); }
  }

  update(w, dt) {
    const { fx } = this, P = w.player, night = this.stage.night, t = (this.t += dt);
    // --- hero
    const H = this.hero, u = H.userData; carMatrix(P, M); H.matrixAutoUpdate = false; H.matrix.copy(M).scale(S.setScalar(1.08)); S.set(1, 1, 1);
    const vf = P.vx * Math.sin(P.h) + P.vz * Math.cos(P.h);
    for (const k of u.wheels) { k.userData.spin.rotation.x += (vf * dt) / k.userData.r; if (k.userData.front) k.rotation.y = P.steer; }
    u.tail.color.setRGB(...(P.brk > 0 ? [6, 0.35, 0.2] : [1.6, 0.1, 0.06])); u.head.color.setRGB(1 + night * 5, 0.95 + night * 4.4, 0.8 + night * 3.2);
    for (const f of u.flames) { f.visible = P.boosting; f.scale.set(1, 1, 0.7 + Math.random() * 0.7); }
    this.tyres(P, 'p', dt, 1);
    // Drift sparks turn blue, then orange, as the exit boost builds.
    if (P.drift && P.driftT > DRIFT[0] && Math.random() < dt * 60) for (const q of [-1, 1]) fx.sparks(P.x - Math.sin(P.h) * 1.7 + Math.cos(P.h) * q, P.y + 0.25, P.z - Math.cos(P.h) * 1.7 - Math.sin(P.h) * q, 2, 7, P.driftT > DRIFT[1] ? [4.5, 1.9, 0.4] : [0.6, 2.2, 5]);
    const hpf = P.hp / P.hpMax; if (hpf < 0.35 && Math.random() < dt * 34) { fx.puff(P.x + Math.sin(P.h) * 1.4, P.y + 1.1, P.z + Math.cos(P.h) * 1.4, 1.5, 0.5, hpf < 0.18 ? 0.1 : 0.3, 1.1, P.vx * 0.3, P.vz * 0.3); if (hpf < 0.18) fx.spark.add(P.x + Math.sin(P.h) * 1.3, P.y + 1, P.z + Math.cos(P.h) * 1.3, P.vx * 0.7, 3, P.vz * 0.7, 0.3, 1.2, 0.4, 1, 3, 1, 0.2); }

    // --- cops
    const n = {}; let bars = 0, pools = 0, cones = 0; for (const k in this.cops) n[k] = 0;
    const bar = (cx, x, y, z, r, g, b, sz) => { if (bars >= 240) return; M2.makeTranslation(x, y, z).premultiply(M).scale(S.set(sz, 1.2, 1.2)); S.set(1, 1, 1); this.bar.setMatrixAt(bars, M2); this.bar.setColorAt(bars++, Cc.setRGB(r, g, b)); };
    const pool = (x, y, z, s, r, g, b) => { if (pools >= 240) return; M2.compose(V.set(x, y + 0.13, z), Q.identity(), S.set(s, 1, s)); S.set(1, 1, 1); this.pool.setMatrixAt(pools, M2); this.pool.setColorAt(pools++, Cc.setRGB(r, g, b)); };
    const cone = (c, k) => { if (cones >= 140 || c.loop || c.tumble) return; E.set(-c.slope, c.h, 0); M2.compose(V.set(c.x, c.y + 0.15, c.z), Q.setFromEuler(E), S.set(1, 1, 1)); this.cone.setMatrixAt(cones, M2); this.cone.setColorAt(cones++, Cc.setRGB(0.9 * k, 0.78 * k, 0.52 * k)); };
    const pw = 0.45 + night * 0.55;
    for (const c of w.cops) {
      const I = this.cops[c.type]; if (n[c.type] >= I.instanceMatrix.count) continue;
      carMatrix(c, M); const i = n[c.type]++; if (c.dead && c.life < 0.7) M.scale(S.setScalar(Math.max(0.01, c.life / 0.7))); S.set(1, 1, 1); I.setMatrixAt(i, M);
      const ch = c.dead ? 0.16 : c.stall > 0 ? 0.55 : 1; I.setColorAt(i, Cc.setRGB(ch, ch, ch));
      this.tyres(c, c.id, dt, 0.6);
      if (c.dead) { if (Math.random() < dt * 16) fx.puff(c.x, c.y + 1.2, c.z, 2, 0.5, 0.12, 1.3); if (Math.random() < dt * 20) fx.spark.add(c.x + (Math.random() - 0.5) * 2, c.y + 0.8, c.z + (Math.random() - 0.5) * 2, 0, 3, 0, 0.45, 1.5, 0.5, 0.8, 2.6, 0.9, 0.18); continue; }
      const [bx, by, bz, bw] = BARS[c.type];
      if (c.stall > 0) { if (Math.random() < dt * 12) fx.sparks(c.x, c.y + 1.4, c.z, 1, 5, [0.7, 1.8, 4]); continue; }
      const ph = (t * 3.4 + c.hue * 3) % 1, L = ph < 0.5, fl = (ph * 8) % 1 < 0.62 ? 1 : 0.15;
      if (c.wind > 0) { bar(c, bx - bw * 0.27, by, bz, 7, 7, 6, bw * 0.95); bar(c, bx + bw * 0.27, by, bz, 7, 7, 6, bw * 0.95); pool(c.x, c.y, c.z, 15, 1.1, 1.0, 0.8); }
      else {
        bar(c, bx + bw * 0.27, by, bz, L ? 7 * fl : 0.5, 0.12, 0.1, bw * 0.95); bar(c, bx - bw * 0.27, by, bz, 0.08, L ? 0.12 : 0.9 * fl, L ? 0.6 : 8 * fl, bw * 0.95);
        const s = Math.cos(c.h) * 1.6 * (L ? 1 : -1), z = -Math.sin(c.h) * 1.6 * (L ? 1 : -1), k = pw * fl * 0.75; pool(c.x + s, c.y, c.z + z, c.type === 'boss' ? 24 : 15, L ? k : 0, L ? 0 : k * 0.14, L ? k * 0.04 : k * 1.15);
      }
      if (night > 0.1) cone(c, night * 0.8);
      if (c.tires > 0 && Math.random() < dt * 20) fx.sparks(c.x, c.y + 0.2, c.z, 1, 6);
    }
    for (const k in this.cops) { const I = this.cops[k]; I.count = n[k]; I.instanceMatrix.needsUpdate = true; I.instanceColor.needsUpdate = true; }
    // --- traffic
    const cn = [0, 0];
    for (const c of w.traffic) { const b = +c.big, I = this.civ[b]; if (cn[b] >= 24) continue; carMatrix(c, M); if (c.life > 0 && c.life < 0.6) M.scale(S.setScalar(c.life / 0.6)); S.set(1, 1, 1); I.setMatrixAt(cn[b], M); I.setColorAt(cn[b]++, Cc.set(CIVC[(c.hue * CIVC.length) | 0])); if (night > 0.1) cone(c, night * 0.5); }
    this.civ.forEach((I, b) => { I.count = cn[b]; I.instanceMatrix.needsUpdate = true; I.instanceColor.needsUpdate = true; });
    if (night > 0.1) cone(P, night * 0.9);

    // --- goods
    let k = 0; const extra = [];
    for (const list of w.pickups.values()) for (const p of list) {
      if (p.kind !== 'cash') { extra.push(p); continue; }
      if (k >= 420 || Math.abs(p.x - P.x) > 85 || Math.abs(p.z - P.z) > 85) continue;
      M.compose(V.set(p.x, p.y + 0.75 + Math.sin(t * 3 + p.x) * 0.15, p.z), Q.setFromEuler(E.set(0.25, t * 2 + p.z, 0)), S.set(1, 1, 1)); this.cash.setMatrixAt(k, M); this.band.setMatrixAt(k++, M);
    }
    this.cash.count = this.band.count = k; this.cash.instanceMatrix.needsUpdate = this.band.instanceMatrix.needsUpdate = true;
    k = 0; for (const o of w.orbs) { if (k >= 300) break; const s = o.heal ? 2.1 : o.v > 1 ? 1.8 : 1; this.orb.setColorAt(k, Cc.set(o.heal ? '#ff5a4a' : '#7dff8a').multiplyScalar(o.heal ? 2.6 : 1.9)); M.compose(V.set(o.x, o.y, o.z), Q.setFromEuler(E.set(t * 5, t * 7 + k, 0)), S.set(s, s, s)); this.orb.setMatrixAt(k++, M); } S.set(1, 1, 1); this.orb.count = k; this.orb.instanceMatrix.needsUpdate = this.orb.instanceColor.needsUpdate = true;
    for (const p of extra) if (Math.abs(p.x - P.x) < 80 && Math.abs(p.z - P.z) < 80) pool(p.x, p.y, p.z, 9, ...(p.kind === 'repair' ? [0.8, 0.12, 0.12] : p.kind === 'nitro' ? [0.1, 0.45, 1] : p.kind === 'vacuum' ? [0.8, 0.3, 0.4] : [0.5, 0.25, 0.9]));
    this.sync(this.items, extra, (p) => { const o = ITEM[p.kind](); o.traverse((q) => (q.castShadow = true)); o.scale.setScalar(1.25); const rz = o.rotation.z; o.userData.f = () => { o.position.set(p.x, p.y + 1.6 + Math.sin(this.t * 2.5) * 0.25, p.z); o.rotation.set(0, this.t * 1.8, rz); }; return o; });
    this.sync(this.gad, w.gadgets.filter((g) => g.type !== 'smoke'), (g) => GADGET[g.type]?.(g, w));
    for (const g of w.gadgets) if (g.type === 'smoke' && g.t < g.life * 0.8 && Math.random() < dt * 15) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * g.r * 0.75; fx.smoke.add(g.x + Math.cos(a) * r, g.y + 1 + Math.random() * 1.5, g.z + Math.sin(a) * r, 0, 0.6, 0, 1.5, 3, g.r * 0.95, 0.62, 0.74, 0.73, 0.72); }
    this.sync(this.humps, w.humps.values(), (b) => { const m = new THREE.Mesh(this.humpGeo, this.humpMat); m.position.set(b.x, b.y, b.z); m.rotation.y = Math.atan2(b.tx, b.tz); m.castShadow = m.receiveShadow = true; return m; });
    // --- air support
    this.sync(this.bombs, w.bombs, (b) => {
      const o = new THREE.Group(), r = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.7, 0.3), transparent: true, depthWrite: false })), d = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.2, 0.1), transparent: true, opacity: 0.3, depthWrite: false })), c = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.9, 4, 10), std('#2b3038'));
      r.position.y = d.position.y = 0.16; r.scale.setScalar(b.r); o.add(r, d, c); o.userData.f = () => { const k = b.t / b.T; o.position.set(b.x, b.y, b.z); d.scale.setScalar(b.r * k + 0.01); c.position.set((b.hx - b.x) * (1 - k), (b.hy - b.y) * (1 - k * k) + 0.5, (b.hz - b.z) * (1 - k)); c.rotation.x = b.t * 9; }; return o;
    });
    if (w.heli) { if (!this.heli) { this.heli = buildHeli(); this.scene.add(this.heli); } const h = w.heli, o = this.heli; o.position.set(h.x, h.y, h.z); o.rotation.set(clamp(Math.hypot(h.vx, h.vz) * 0.008, 0, 0.3), h.h, clamp(wrapAngle(Math.atan2(h.vx, h.vz) - h.h) * 0.3, -0.3, 0.3), 'YXZ'); o.userData.rotor.rotation.y += dt * 26; const gx = P.x + (h.x - P.x) * 0.25, gz = P.z + (h.z - P.z) * 0.25; pool(gx, P.y, gz, 24, 0.75, 0.78, 0.7); }
    else if (this.heli) { this.scene.remove(this.heli); this.heli = null; }
    for (const [I, c] of [[this.bar, bars], [this.pool, pools], [this.cone, cones]]) { I.count = c; I.instanceMatrix.needsUpdate = true; if (I.instanceColor) I.instanceColor.needsUpdate = true; }
  }
  tyres(c, id, dt, k) {
    const { fx } = this, on = !c.air && !c.loop && !c.dead && c.slip > 0.12, s = Math.sin(c.h), h = Math.cos(c.h);
    for (const q of [-1, 1]) {
      const x = c.x - s * 1.4 + h * q * 0.9, z = c.z - h * 1.4 - s * q * 0.9; fx.skid(id + (q > 0 ? 'a' : 'b'), x, c.y, z, on ? Math.min(0.62, c.slip * 0.7) : 0);
      if (on && Math.random() < dt * 34 * k * Math.min(1, c.slip)) fx.puff(x, c.y + 0.3, z, 1.5, 0.3 * k * Math.min(1, c.slip * 1.4), 0.72, 0.85, c.vx * 0.15, c.vz * 0.15);
    }
  }
}
const CIVC = ['#c9cdd2', '#7e8b96', '#d8c9a4', '#5c7a86', '#a6452f', '#e8e4da', '#4b5a46', '#d29a3a', '#3f4a66'];
