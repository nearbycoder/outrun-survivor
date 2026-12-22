// The page background: a live chase straight down the site, on the game's own
// cars, tyre model, collisions and effects. Scrolling floors it.
import * as THREE from 'three';
import { Stage } from '../src/render/stage.js';
import { FX } from '../src/render/fx.js';
import { Views } from '../src/render/views.js';
import { U, roadMat, groundMat, propMat, CAM_YAW } from '../src/render/materials.js';
import { Batch, T, building, poolMat, boardMat, BOARDS, C, PAL } from '../src/render/scenery.js';
import { makeCar, stepCar, collide } from '../src/sim/vehicle.js';
import { makeCop } from '../src/sim/cops.js';
import { hash, clamp, lerp, wrapAngle } from '../src/sim/rng.js';

const HW = 11, CH = 48, COPC = ['#15171b', '#eef1f3', '#eef1f3', '#0b1016', '#9aa4ad'], R = (a) => (Math.random() - 0.5) * 2 * a;
const X = (z) => 8 * Math.sin(z * 0.0085) + 4 * Math.sin(z * 0.021 + 1), TH = (z) => Math.atan(0.068 * Math.cos(z * 0.0085) + 0.084 * Math.cos(z * 0.021 + 1));
const at = (z, lat) => { const a = TH(z); return [X(z) + lat * Math.cos(a), z - lat * Math.sin(a)]; };
// One endless road in the shape the vehicle model expects.
const net = { probe(x, z, _y, r = 0) {
  const a = TH(z), lat = (x - X(z)) * Math.cos(a), lim = HW - 0.7 - r, inside = Math.abs(lat) <= lim, s = Math.sign(lat), nx = Math.cos(a) * s, nz = -Math.sin(a) * s;
  return { inside, found: true, y: 0, edge: null, node: null, px: x - nx * (Math.abs(lat) - lim), pz: z - nz * (Math.abs(lat) - lim), nx, nz };
} };
const land = (p) => (p < 0.17 ? 'desert' : p < 0.55 ? 'city' : p < 0.78 ? 'coast' : 'pine');

export class Chase {
  constructor(canvas) {
    this.stage = new Stage(canvas); this.fx = new FX(this.stage.scene); this.views = new Views(this.stage, this.fx); this.fx.k = this.stage.q.particles;
    this.P = makeCar({ kind: 'player', z: 0, x: X(0), h: TH(0), vz: 34, top: 40, power: 20, grip: 1.2, hp: 1, hpMax: 1, mass: 1.6 });
    this.w = { player: this.P, cops: [], traffic: [], pickups: new Map(), orbs: [], gadgets: [], humps: new Map(), bombs: [], heli: null, owned: {} };
    this.chunks = new Map(); this.progress = 0; this.fx01 = 0.7; this.side = 0.7; this.rush = 0; this.t = 0; this.wrecks = 0; this.onWreck = null; this.nextPile = 3.4; this.queue = []; this.fps = 60; this.slowT = 0; this.last = performance.now();
    for (let i = 0; i < 9; i++) this.spawn(-14 - i * 5); this.stream();
    this.frame = this.frame.bind(this); requestAnimationFrame(this.frame);
  }

  // ---- scenery -----------------------------------------------------------
  stream() {
    const c = Math.floor(this.P.z / CH); for (let i = c - 2; i <= c + 2; i++) if (!this.chunks.has(i)) { this.chunks.set(i, this.build(i)); if (this.t > 0.1) break; }
    for (const [i, g] of this.chunks) if (i < c - 2 || i > c + 3) { this.stage.scene.remove(g); g.traverse((o) => { if (!o.userData.keep) o.geometry?.dispose(); }); this.chunks.delete(i); }
  }
  build(i) {
    const g = new THREE.Group(), z0 = i * CH, N = 12, kind = land(this.progress), r = (k) => hash(i, k, 77);
    const strip = (cols, y, mat, extra) => { // cols: lateral stations
      const p = [], n = [], ix = [], ex = {}; for (const k in extra) ex[k] = [];
      for (let q = 0; q <= N; q++) for (let c = 0; c < cols.length; c++) { const z = z0 + (q / N) * CH, [px, pz] = at(z, cols[c]); p.push(px, y, pz); n.push(0, 1, 0); for (const k in extra) ex[k].push(...extra[k](cols[c], z, c)); }
      for (let q = 0; q < N; q++) for (let c = 0; c < cols.length - 1; c++) { const a = q * cols.length + c, b = a + cols.length; ix.push(a, b, b + 1, a, b + 1, a + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); for (const k in extra) geo.setAttribute(k, new THREE.Float32BufferAttribute(ex[k], ex[k].length / (p.length / 3))); geo.setIndex(ix);
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m);
    };
    strip([-HW, 0, HW], 0, roadMat, { aR: (l, z) => [l, z, HW, 1], aE: () => [99] });
    const [ca, cb] = kind === 'city' ? [C('#6d6863'), C('#5f5b58')] : kind === 'coast' ? PAL.south : PAL[kind], tint = (l, z) => { const u = (z - z0) / CH, k = lerp(hash(Math.round(l), i, 5), hash(Math.round(l), i + 1, 5), u); /* matches the next tile at the seam */ return ca.map((v, q) => lerp(v, cb[q], k)); };
    strip([-150, -70, -42, -30, -20, -HW + 0.2, HW - 0.2, 30, 60, 150], -0.06, groundMat, { color: (l, z) => (kind === 'coast' && l < -18 && l > -40 ? C('#d3b98a') : tint(l, z)), aW: (l) => [kind === 'coast' ? clamp((-l - 20) / 24, 0, 1) : 0, kind === 'city' ? 1 : 0, 0] });
    const B = new Batch(), conc = [0.52, 0.5, 0.48];
    for (const s of [-1, 1]) for (let q = 0; q < N; q++) { const z = z0 + ((q + 0.5) / N) * CH, [x, zz] = at(z, s * (HW + 0.1)); B.box(x, 0, zz, 0.5, 0.85, CH / N + 0.12, TH(z), q % 2 ? conc : conc.map((v) => v * 1.07)); B.box(x, 0.85, zz, 0.16, 0.16, 0.16, 0, [1, 0.62, 0.25], q % 3 ? 0 : 3.4); }
    { const s = i & 1 ? 1 : -1, z = z0 + 14, [x, zz] = at(z, s * (HW + 1)), [px, pz] = at(z, s * (HW - 2)); B.add(T.lamp, x, 0, zz, 1.15, s > 0 ? Math.PI : 0); const m = new THREE.Mesh(POOL, poolMat); m.userData.keep = true; m.position.set(px, 0.09, pz); m.renderOrder = 2; g.add(m); }
    if (kind === 'city') for (const s of [-1, 1]) for (let q = 0; q < 2; q++) for (let d = 0; d < 3; d++) {
      const k = q * 7 + d * 3 + (s > 0 ? 50 : 0), w = 10 + r(k) * 5, l = 13 + r(k + 1) * 6, h = d ? 14 + r(k + 2) * 26 : 7 + r(k + 2) * 12, [x, z] = at(z0 + 12 + q * 24, s * (HW + 11 + d * 17)); building(B, x, z, w, l, h, TH(z), (o) => hash(k + o, i, 9));
    } else {
      const set = { desert: ['saguaro', 'shrub', 'rock', 'shrub', 'mesa'], coast: ['palm', 'palm', 'shrub'], pine: ['pine', 'pine', 'oak', 'greyrock', 'pine'] }[kind], n = kind === 'pine' ? 46 : kind === 'coast' ? 16 : 24;
      for (let q = 0; q < n; q++) { const s = kind === 'coast' && q % 3 ? 1 : r(q) < 0.5 ? -1 : 1, name = set[(r(q + 90) * set.length) | 0], far = name === 'mesa' ? 30 : 4, lat = s * (HW + far + r(q + 200) ** 1.4 * (kind === 'coast' && s < 0 ? 12 : 62)), [x, z] = at(z0 + r(q + 300) * CH, lat), v = 0.85 + r(q + 400) * 0.3; B.add(T[name], x, 0, z, 0.8 + r(q + 500) * 0.7, r(q + 600) * 6.28, [v, v, v]); }
    }
    if (i % 3 === 0 && kind !== 'coast') { const s = i % 2 ? 1 : -1, z = z0 + 38, [x, zz] = at(z, s * (HW + 9)), m = new THREE.Mesh(BOARD, boardMat(Math.abs(i / 3) % BOARDS.length)); m.userData.keep = true; m.position.set(x, 6.4, zz + 0.25); m.rotation.x = -0.25; m.castShadow = true; g.add(m); for (const k of [-3, 3]) B.box(x + k, 0, zz - 0.4, 0.35, 5, 0.35, 0, [0.3, 0.31, 0.32]); }
    g.add(B.mesh(propMat)); this.stage.scene.add(g); return g;
  }

  // ---- chase -------------------------------------------------------------
  spawn(dz = -58 - Math.random() * 16) {
    const p = this.progress, k = Math.random(), type = p > 0.55 && k < 0.22 ? 'swat' : p > 0.3 && k < 0.45 ? 'suv' : p > 0.15 && k < 0.65 ? 'interceptor' : 'cruiser', z = this.P.z + dz, lat = R(6.5), [x, zz] = at(z, lat);
    const c = makeCop(type, { x, y: 0, z: zz }, TH(z), Math.max(24, this.P.vz) + 16, 1); Object.assign(c, { top: 62, power: 32, grip: 1.25, slotZ: -(8 + Math.random() * 20), slotX: lat, spin: 0, life: 9, foe: null, joining: dz < -36 }); this.w.cops.push(c); return c;
  }
  steerTo(c, lat, gain = 3) { const zt = c.z + 9 + Math.max(0, c.vz) * 0.24, [tx, tz] = at(zt, lat); return clamp(wrapAngle(Math.atan2(tx - c.x, tz - c.z) - c.h) * gain, -1, 1); }
  // Set two cops on each other; whoever is close behind joins in.
  pile(n = 1) {
    const live = this.w.cops.filter((c) => !c.dead && !c.foe && !c.spin && !c.joining).sort((a, b) => b.z - a.z);
    for (let i = 0; i < n && live.length > 1; i++) { const a = live.shift(); live.sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z)); const b = live.shift(); a.foe = b; b.foe = a; a.foeT = b.foeT = 1.6; }
  }
  wreck(c, x = c.x, z = c.z, k = 1) {
    if (c.dead) return; c.dead = true; c.life = 9; c.foe = null; c.air = c.tumble = true; c.vy = 6 + Math.random() * 6 * k; c.rollV = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 6); c.w = R(5);
    const { fx, stage } = this, s = c.type === 'swat' ? 1.35 : 0.95; fx.explode(x, 0.6, z, s); fx.debris(c.x, 0.4, c.z, 9, 10, COPC, c.vx, c.vz); if (this.t - (this.boomT || -9) > 0.12) { this.boomT = this.t; stage.boom(x, 0, z, 0.9); stage.shake = Math.min(0.55, stage.shake + 0.22); } this.wrecks++; this.onWreck?.(this.wrecks);
  }
  spinOut(c, t = 1.6) { if (!c.dead && !c.spin) { c.spin = t; c.w = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 3); c.vx += R(7); } }
  burst(x, z, r) { const { fx, stage } = this; fx.explode(x, 0.6, z, 1.4); stage.boom(x, 0, z, 1.2); for (const c of this.w.cops) { const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz) || 1; if (d < r && !c.dead) { c.vx += (dx / d) * 15; c.vz += (dz / d) * 9; c.vy = 7; c.air = true; this.spinOut(c, 2); } } }
  // Fire one of the game's traps at whoever is behind the car.
  trap(id) {
    const { P, fx, stage, w } = this, back = (d) => { const [x, z] = at(P.z - d, clamp((P.x - X(P.z)), -6, 6)); return { x, y: 0, z, t: 0, h: TH(P.z - d) }; }, live = w.cops.filter((c) => !c.dead && c.z < P.z + 4 && c.z > P.z - 46), add = (o) => (w.gadgets.push(o), o);
    if (live.length < 4) for (let i = live.length; i < 5; i++) live.push(this.spawn(-22 - i * 7));
    if (id === 'oil') for (let i = 0; i < 3; i++) add({ ...back(5 + i * 5), type: 'oil', r: 4.4, life: 7 });
    else if (id === 'spikes') add({ ...back(6), type: 'spikes', w: 6, life: 6 });
    else if (id === 'barrel') { add({ ...back(7), type: 'barrel', fuse: 0.55, life: 0.75, vz: P.vz * 0.8 }); }
    else if (id === 'magnet') add({ ...back(12), type: 'magnet', r: 24, life: 2.6, vz: P.vz * 0.55 });
    else if (id === 'decoy') add({ ...back(12), type: 'decoy', r: 24, life: 2.6, vz: P.vz * 0.5 });
    else if (id === 'smoke') add({ ...back(9), type: 'smoke', r: 9, life: 3.4, vz: P.vz * 0.6 });
    else if (id === 'cable') { this.pile(1); const a = live.find((c) => c.foe); if (a) add({ type: 'cable', a, b: a.foe, t: 0, life: 1.2 }); }
    else if (id === 'emp') { stage.post.shock(P.x, 0, P.z, 40, 1); fx.ring(P.x, 0, P.z, 34, '#6fc4ff', 0.6); for (const c of live) c.stall = 2.4; this.queue.push([0.5, () => this.pile(2)]); }
    else if (id === 'horn') { for (let i = 0; i < 3; i++) this.queue.push([i * 0.09, () => fx.ring(P.x, 0, P.z, 26, '#fff0c8', 0.4)]); stage.post.shock(P.x, 0, P.z, 30, 0.8); for (const c of live) { c.vx += Math.sign(X(c.z) - c.x || 1) * -14; this.spinOut(c, 1.4); } }
    this.nextPile = Math.max(this.nextPile, 3);
  }
  gadgets(dt) {
    const { w, P } = this; for (const g of w.gadgets) {
      g.t += dt; if (g.vz) { g.z += g.vz * dt; g.x = lerp(g.x, X(g.z), dt * 2); }
      for (const c of w.cops) { if (c.dead) continue; const dx = g.x - c.x, dz = g.z - c.z, d = Math.hypot(dx, dz) || 1;
        if (g.type === 'oil' && d < g.r) this.spinOut(c); else if (g.type === 'spikes' && Math.abs(dz) < 1.5 && Math.abs(dx) < g.w) { c.tires = 3; this.spinOut(c, 2.4); } else if (g.type === 'smoke' && d < g.r) { c.slotX = R(9); if (Math.random() < dt * 3) this.spinOut(c, 1); }
        else if ((g.type === 'magnet' || g.type === 'decoy') && d < g.r) { c.vx += (dx / d) * 46 * dt; c.vz += (dz / d) * 46 * dt; if (d < 6) this.spinOut(c, 1); } }
      if (g.type === 'barrel' && g.t >= g.life) this.burst(g.x, g.z, 14);
    }
    w.gadgets = w.gadgets.filter((g) => g.t < g.life && g.z !== null && !(g.z < P.z - 80));
  }
  step(dt) {
    const { P, w, fx } = this, boost = this.rush > 0.25; this.t += dt; P.boosting = boost;
    const weave = 4.2 * Math.sin(this.t * 0.62) + 1.8 * Math.sin(this.t * 1.37); stepCar(P, { steer: this.steerTo(P, weave), throttle: 1, brake: 0, boost: 1 + this.rush * 0.65 }, dt, net, null);
    for (const q of this.queue) q[0] -= dt; const due = this.queue.filter((q) => q[0] <= 0); this.queue = this.queue.filter((q) => q[0] > 0); due.forEach((q) => q[1]());
    if ((this.nextPile -= dt) <= 0) { this.pile(); this.nextPile = 3.4 + Math.random() * 2.4; }
    this.gadgets(dt);
    for (const c of w.cops) {
      if (c.joining && c.z > P.z - 33) c.joining = false; if (c.dead && (c.old = c.life < 8.1)) { /* spent wreck: later arrivals weave past it */ } if (c.dead) c.life -= dt;
      if (c.tires > 0) c.tires -= dt; if (c.stall > 0) c.stall -= dt; if (c.spin > 0) c.spin = Math.max(0, c.spin - dt);
      if (c.dead) { stepCar(c, { steer: 0, throttle: 0, brake: 0 }, dt, net, null); continue; }
      let lat = c.slotX, gap = P.z + c.slotZ - c.z, steer; const free = c.spin > 0 || c.stall > 0;
      if (c.foe) { c.foeT -= dt; if (c.foe.dead || c.foeT <= 0) c.foe = null; else { const f = c.foe; lat = (f.x - X(f.z)); gap = f.z - c.z; const d = Math.hypot(f.x - c.x, f.z - c.z) || 1; c.vx += ((f.x - c.x) / d) * 24 * dt; } }
      steer = this.steerTo(c, lat, c.foe ? 4 : 2.6); const want = P.vz + gap * 1.1; stepCar(c, { steer: free ? 0 : steer, throttle: free ? 0 : clamp((want - c.vz) * 0.35 + 0.5, 0, 1), brake: !free && c.vz > want + 4 ? 0.6 : 0 }, dt, net, null);
    }
    for (let i = 0; i < w.cops.length; i++) {
      const a = w.cops[i]; for (let j = i + 1; j < w.cops.length; j++) { const b = w.cops[j]; if (a.dead && b.dead) continue; if (a.joining || b.joining) continue; if ((a.dead && a.old) || (b.dead && b.old)) continue; const h = collide(a, b); if (!h || h.v < 1) continue; fx.sparks(h.x, 0.8, h.z, 5 + h.v, 9); const soft = a.foe === b || a.spin || b.spin || a.stall > 0 || b.stall > 0 || a.dead || b.dead; if (h.v > (soft ? 3 : 9)) { this.wreck(a, h.x, h.z); this.wreck(b, h.x, h.z); } }
      const h = collide(P, a); if (h && h.v > 2) fx.sparks(h.x, 0.7, h.z, 6, 8);
    }
    w.cops = w.cops.filter((c) => c.z > P.z - 84 && c.life > 0 && c.z < P.z + 70); const live = w.cops.reduce((n, c) => n + !c.dead, 0), want = (innerWidth < 760 ? 6 : 9) + Math.round(this.progress * 3); if (live < want && Math.random() < dt * 9) this.spawn(-50 - Math.random() * 14);
    const heli = this.progress > 0.3 && this.progress < 0.8; if (heli && !w.heli) w.heli = { x: P.x - 30, y: 26, z: P.z - 70, vx: 0, vz: P.vz, h: 0 }; if (w.heli) { const o = w.heli, tz = P.z + (heli ? -17 : -120), tx = P.x + 9 * Math.sin(this.t * 0.5); o.vx = (tx - o.x) * 1.2; o.vz = P.vz + (tz - o.z) * 1.1; o.x += o.vx * dt; o.z += o.vz * dt; o.h = Math.atan2(o.vx, o.vz); if (!heli && o.z < P.z - 90) w.heli = null; }
  }
  frame(now) {
    requestAnimationFrame(this.frame); const raw = Math.min(0.1, (now - this.last) / 1000); this.last = now; if (raw <= 0 || document.hidden) return;
    this.fps += (1 / raw - this.fps) * 0.03; if ((this.slowT += raw) > 4 && this.fps < 45) { this.slowT = 1; if (this.stage.slower()) this.fx.k = this.stage.q.particles; }
    const { stage, P } = this, dt = Math.min(raw, 1 / 20); for (let i = 0; i < 3; i++) this.step(dt / 3); this.stream(); this.rush *= Math.exp(-raw * 2.2);
    const f = clamp(this.progress, 0, 1), day = f < 0.86 ? lerp(0.1, 0.66, clamp(f / 0.6, 0, 1)) + clamp((f - 0.6) / 0.26, 0, 1) * 0.26 : lerp(0.92, 1, (f - 0.86) / 0.14); this.day = day;
    U.uTime.value += dt; stage.setDay(day); this.views.update(this.w, dt); this.fx.update(dt, stage);
    this.side += (this.fx01 - this.side) * Math.min(1, raw * 2.6); const asp = innerWidth / innerHeight, span = (asp < 0.8 ? 84 : 60) * (1 + this.rush * 0.1), look = X(P.z - 4) - (this.side - 0.5) * span * asp;
    stage.focus = { span, pitch: 0.96, yaw: -CAM_YAW, dx: look - P.x, dz: asp < 0.8 ? 15 : -5 }; stage.off.set(0, 0); stage.follow({ x: P.x, y: 0, z: P.z, h: P.h, vx: 0, vz: 0, boosting: P.boosting }, dt, false); stage.render();
  }
}
const POOL = new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2), BOARD = new THREE.PlaneGeometry(9, 4.5);
