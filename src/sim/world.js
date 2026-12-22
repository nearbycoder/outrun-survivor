import { clamp, hash, mulberry, setSeed, wrapAngle } from './rng.js';
import { RoadNet, clearRoadCache } from './roads.js';
import { CITIES, PIECES, STATES, stateAt, cityAt, urban } from './usa.js';
import { makeCar, stepCar, collide, GRAV } from './vehicle.js';
import { COPS, makeCop, copInput, helpless, earned, formUp } from './cops.js';
import { MODS, TRAPS, rollChoices, trapStats } from './upgrades.js';
import { fireTraps, updateGadgets, blast } from './gadgets.js';

export const DAWN = 600;         // seconds to survive
export const HEAT_STEP = 100;    // seconds per star
export const TUNE = { dmg: 0.145, ramp: 0.31 }; // damage scale at the start, and how much it grows
const BASE_TOP = 38;
const MAX_COPS = 80;
export const MILES = 100 / 1609.34; // map metres -> miles at 1:100

export class World {
  constructor({ seed = 1, city = 'Los Angeles', attract = false } = {}) {
    setSeed(seed); clearRoadCache();
    this.rand = mulberry(seed * 7919 + 13);
    this.attract = attract;
    this.net = new RoadNet();
    this.pickups = new Map(); // edge -> list
    this.humps = new Map();
    this.net.onEdge = (e) => this.dress(e);
    this.net.onDropEdge = (e) => { this.pickups.delete(e); this.humps.delete(e); };
    this.events = [];
    this.cops = []; this.traffic = []; this.gadgets = []; this.orbs = []; this.bombs = [];
    this.heli = null;
    this.time = 0; this.kills = 0; this.score = 0; this.miles = 0; this.cash = 0;
    this.xp = 0; this.level = 1; this.pending = 0;
    this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.owned = {}; this.traps = {};
    this.busted = 0; this.over = null; this.won = false;
    this.states = []; this.stateIdx = -1; this.city = null; this.cities = new Set();
    this.route = []; this.routeT = 0;
    this.spawnT = 1.5; this.surge = 0; this.stars = 1; this.nextBoss = 180; this.nextBlock = 45; this.nextHeli = 250; this.trafficT = 0; this.flowT = 0; this.netT = 0; this.stateT = 0; this.formT = 0; this.lungeT = 0;
    this.stats = { dmg: {}, wrecks: {}, near: 0, air: 0, loops: 0 };

    const C = CITIES.find((c) => c.name === city) || CITIES[0];
    let piece = PIECES[0], bd = 1e9;
    for (const p of PIECES) { if (p.pts.length < 30) continue; const m = p.pts[p.pts.length >> 1], d = Math.hypot(m[0] - C.x, m[1] - C.z); if (d < bd) { bd = d; piece = p; } }
    const k = piece.pts.length >> 1, a = piece.pts[k], b = piece.pts[k + 1];
    let h = Math.atan2(b[0] - a[0], b[1] - a[1]);
    if (Math.sin(h) * -a[0] + Math.cos(h) * -a[1] < 0) h += Math.PI; // face the middle of the country
    this.net.ensure(a[0], a[1], 3);
    this.player = makeCar({
      kind: 'player', hero: true, drift: 0, driftT: 0, recover: 0, kick: 0, x: a[0], z: a[1], y: 9, h: wrapAngle(h), vx: Math.sin(h) * 20, vz: Math.cos(h) * 20, lastX: a[0], lastY: 9, lastZ: a[1],
      hl: 2.45, hw: 1.08, mass: 1.4, grip: 1.08, hp: 100, hpMax: 100, armor: 0, regen: 0, nitro: 60, nitroMax: 100, nitroRegen: 2.5, boosting: false,
      topMul: 1, accMul: 1, gripMul: 1, reach: 6.5, cdMul: 1, areaMul: 1, xpMul: 1, iframe: 0, spun: 0,
    });
    this.flow = null;
    const H = this.net.probe(a[0], a[1], 9);
    this.player.edge = H.edge; this.player.s = H.s; this.player.y = H.y;
    this.refreshFlow();
    this.checkState(true);
    if (!attract) this.take('oil');
  }

  // ---- progression -------------------------------------------------------
  xpNeed() { return 3 + Math.floor(this.level * 2.6 + this.level ** 1.7 * 0.5); }
  gain(v) {
    v *= this.player.xpMul; this.xp += v; this.cash += Math.round(v * 100); this.score += Math.round(v * 20);
    while (this.xp >= this.xpNeed()) { this.xp -= this.xpNeed(); this.level++; this.pending++; this.events.push({ t: 'level', level: this.level }); }
  }
  choices() { return rollChoices(this); }
  take(id) {
    this.pending = Math.max(0, this.pending - 1);
    if (id === '$heal') return this.heal(40);
    if (id === '$cash') { this.cash += 2500; this.score += 500; return; }
    this.owned[id] = (this.owned[id] || 0) + 1;
    if (MODS[id]) MODS[id].apply(this.player, this);
    else { const t = (this.traps[id] ||= { id, cd: 0.8, max: 1 }); t.level = this.owned[id]; t.st = trapStats(id, t.level); }
  }
  heal(v) { const P = this.player; P.hp = Math.min(P.hpMax, P.hp + v); }
  hurt(v, why) {
    const P = this.player;
    if (this.over || this.attract) return;
    v *= Math.max(0.35, 1 - P.armor);
    P.hp -= v; this.stats.dmg[why] = (this.stats.dmg[why] || 0) + v;
    this.events.push({ t: 'hurt', v, why });
    if (P.hp <= 0) { P.hp = 0; this.end('wrecked'); }
  }
  end(why) { if (this.over) return; this.over = why; this.route.push(this.player.x, this.player.z); this.events.push({ t: 'over', why, x: this.player.x, y: this.player.y, z: this.player.z }); }

  refreshFlow() { const P = this.player; if (P.edge && !P.edge.dead) this.flow = this.net.flow(P.edge, P.s); }

  checkState(first) {
    const P = this.player, i = stateAt(P.x, P.z);
    if (i >= 0 && i !== this.stateIdx) {
      this.stateIdx = i;
      const fresh = !this.states.includes(i);
      if (fresh) this.states.push(i);
      if (!first && fresh) { this.heal(25); P.nitro = P.nitroMax; this.gain(this.xpNeed() * 0.5); this.score += 1000; }
      this.events.push({ t: 'state', i, state: STATES[i], fresh, first });
    }
    const c = cityAt(P.x, P.z)?.city || null;
    if (c && c !== this.city) { this.events.push({ t: 'city', city: c, fresh: !this.cities.has(c) }); this.cities.add(c); }
    this.city = c;
  }

  // ---- roadside goods ----------------------------------------------------
  dress(e) {
    if (e.type === 'ramp') return;
    const r = (k) => hash(Math.round(e.a.x + e.b.x), Math.round(e.a.z + e.b.z), k), list = [];
    const put = (kind, s, lat, v = 1) => { const p = this.net.sample(e, s, lat); list.push({ kind, x: p.x, y: p.y, z: p.z, v, edge: e }); };
    const free = (s) => !e.loop || Math.abs(s - e.loop.s) > 52;
    if (r(51) < 0.62) {
      const n = 5 + Math.floor(r(52) * 4), s0 = 25 + r(53) * Math.max(1, e.len - 90), l0 = (r(54) - 0.5) * e.hw * 1.2, l1 = (r(55) - 0.5) * e.hw * 1.2;
      for (let q = 0; q < n; q++) { const s = s0 + q * 6.5; if (s < e.len - 8 && free(s)) put('cash', s, l0 + ((l1 - l0) * q) / n); }
    }
    const h = r(56), s = 30 + r(57) * (e.len - 60), lat = (r(58) - 0.5) * e.hw * 1.1;
    const kind = h < 0.05 ? 'repair' : h < 0.12 ? 'nitro' : h < 0.135 ? 'vacuum' : h < 0.15 ? 'jammer' : null;
    if (kind && free(s)) put(kind, s, lat);
    if (list.length) this.pickups.set(e, list);
    if (!e.feature && e.len > 90 && r(59) < 0.13) {
      const p = this.net.sample(e, e.len * (0.35 + r(60) * 0.3), (r(61) - 0.5) * e.hw * 0.9);
      this.humps.set(e, { x: p.x, y: p.y, z: p.z, tx: p.tx, tz: p.tz, w: 3.4, l: 4.5, edge: e });
    }
  }
  updatePickups(dt) {
    const P = this.player, R = P.reach;
    for (const [e, list] of this.pickups) {
      for (let q = list.length - 1; q >= 0; q--) {
        const p = list[q], dx = P.x - p.x, dz = P.z - p.z, d2 = dx * dx + dz * dz;
        if (d2 > 3600 && !p.pull) continue;
        if (Math.abs(P.y - p.y) > 5 && !p.pull) continue;
        if (d2 < R * R) p.pull = p.pull || 10;
        if (p.pull) { p.pull += 90 * dt; const d = Math.sqrt(d2) || 1, m = Math.min(d, p.pull * dt + 0.2); p.x += (dx / d) * m; p.z += (dz / d) * m; p.y += (P.y - p.y) * Math.min(1, dt * 8); }
        if (d2 < 6) { list.splice(q, 1); this.collect(p); }
      }
      if (!list.length) this.pickups.delete(e);
    }
    // Bounty from wrecks chases the car down by itself; you never drive back.
    for (let q = this.orbs.length - 1; q >= 0; q--) {
      const o = this.orbs[q];
      o.t += dt;
      const dx = P.x - o.x, dy = P.y + 0.6 - o.y, dz = P.z - o.z, d = Math.hypot(dx, dy, dz) || 1;
      if (o.t < 0.45) { o.x += o.vx * dt; o.z += o.vz * dt; o.y += o.vy * dt; o.vy -= 20 * dt; if (o.y < o.y0) { o.y = o.y0; o.vy *= -0.4; } continue; }
      const m = Math.min(d, (30 + (o.t - 0.45) * 95) * dt);
      o.x += (dx / d) * m; o.y += (dy / d) * m; o.z += (dz / d) * m;
      if (d < 2.6) { this.orbs[q] = this.orbs[this.orbs.length - 1]; this.orbs.pop(); if (o.heal) { this.heal(o.heal); this.events.push({ t: 'salvage', v: o.heal }); } else { this.gain(o.v); this.events.push({ t: 'cash', v: o.v }); } }
    }
  }
  collect(p) {
    const P = this.player;
    this.events.push({ t: p.kind === 'cash' ? 'cash' : 'pickup', kind: p.kind, x: p.x, y: p.y, z: p.z, v: p.v });
    if (p.kind === 'cash') this.gain(p.v);
    else if (p.kind === 'repair') this.heal(30);
    else if (p.kind === 'nitro') P.nitro = Math.min(P.nitroMax, P.nitro + 60);
    else if (p.kind === 'vacuum') for (const l of this.pickups.values()) for (const o of l) { if (o.kind === 'cash') o.pull = 40; }
    else if (p.kind === 'jammer') for (const c of this.cops) if (!c.dead) { c.stall = c.type === 'boss' ? 1.5 : 4; c.parked = false; }
  }

  // ---- director ----------------------------------------------------------
  targetCops() { const m = this.time / 60; return Math.min(MAX_COPS, Math.round(6 + m * 5.4 + m * m * 0.3 + this.surge)); }
  pickType() {
    const m = this.time / 60, r = this.rand();
    if (m > 4.5 && r < Math.min(0.16, (m - 4) * 0.03)) return 'swat';
    if (m > 2.6 && r < 0.16 + Math.min(0.16, (m - 2) * 0.03)) return 'suv';
    if (m > 1.3 && r > 1 - Math.min(0.42, 0.1 + (m - 1) * 0.05)) return 'interceptor';
    return 'cruiser';
  }
  spawnPoint(behind) {
    const P = this.player, e = P.edge;
    if (!e || e.dead) return null;
    const fwd = Math.sin(P.h) * P.tx + Math.cos(P.h) * P.tz >= 0 ? 1 : -1;
    const pick = (n, from) => { const o = n.edges.filter((x) => x !== from); return o[(this.rand() * o.length) | 0]; };
    for (let tries = 0; tries < 5; tries++) {
      const p = this.net.walk(e, P.s, behind ? -fwd : fwd, 88 + this.rand() * 45, pick, (this.rand() - 0.5) * e.hw * 1.1);
      if (Math.hypot(p.x - P.x, p.z - P.z) < 72 || (p.edge.loop && Math.abs(p.s - p.edge.loop.s) < 55)) continue;
      if (!this.net.probe(p.x, p.z, p.y, 1.5).inside) continue;
      if (this.cops.some((c) => Math.abs(c.x - p.x) < 5 && Math.abs(c.z - p.z) < 6)) continue;
      return p;
    }
    return null;
  }
  spawnCop(type, behind = this.rand() < 0.78) {
    const p = this.spawnPoint(behind);
    if (!p) return null;
    const P = this.player, h = Math.atan2(-p.tx * p.dir, -p.tz * p.dir), c = makeCop(type, p, h, behind ? Math.min(30, Math.hypot(P.vx, P.vz)) : 14, BASE_TOP * (1 + this.stars * 0.012));
    c.edge = p.edge; c.s = p.s; c.tx = p.tx; c.tz = p.tz;
    this.cops.push(c);
    return c;
  }
  roadblock() {
    const P = this.player, e = P.edge;
    if (!e) return false;
    const fwd = Math.sin(P.h) * P.tx + Math.cos(P.h) * P.tz >= 0 ? 1 : -1;
    const p = this.net.walk(e, P.s, fwd, 165, (n, f) => this.net.straightest(n, f));
    const q = p.edge;
    if (p.s < 22 || p.s > q.len - 22 || (q.loop && Math.abs(p.s - q.loop.s) < 70) || q.feature === 'hill' || Math.hypot(p.x - P.x, p.z - P.z) < 90) return false;
    const gapAt = (this.rand() - 0.5) * (q.hw * 2 - 9), gap = 3.6, h = Math.atan2(p.tx, p.tz) + Math.PI / 2;
    let n = 0;
    for (const row of this.time > 260 ? [0, 9] : [0]) for (let l = -q.hw + 2.6; l <= q.hw - 2.6; l += 5.6) {
      if (Math.abs(l - gapAt) < gap + 1.6) continue;
      const a = this.net.sample(q, p.s + row * p.dir, l), c = makeCop(this.time > 330 && this.rand() < 0.3 ? 'suv' : 'cruiser', a, h + (this.rand() - 0.5) * 0.35, 0, BASE_TOP);
      c.parked = true; c.edge = q; c.s = p.s; c.tx = p.tx; c.tz = p.tz; this.cops.push(c); n++;
    }
    if (n) this.events.push({ t: 'roadblock', x: p.x, y: p.y, z: p.z });
    return n > 0;
  }
  direct(dt) {
    const stars = Math.min(6, 1 + Math.floor(this.time / HEAT_STEP));
    if (stars > this.stars) { this.stars = stars; this.surge = 5 + stars; this.events.push({ t: 'heat', stars }); }
    this.surge = Math.max(0, this.surge - dt * 0.35);
    const live = this.cops.reduce((n, c) => n + (!c.dead && !c.parked ? 1 : 0), 0);
    this.spawnT -= dt;
    if (this.spawnT <= 0 && live < this.targetCops()) {
      const pack = this.time > 20 && this.rand() < 0.4 ? 2 + ((this.rand() * Math.min(5, this.stars + 1)) | 0) : 1;
      for (let q = 0; q < pack; q++) this.spawnCop(this.pickType());
      this.spawnT = clamp(1.5 - this.time / 210, 0.2, 1.5);
    }
    if (this.time > this.nextBoss) { const b = this.spawnCop('boss', true); if (b) { const n = this.nextBoss / 180; b.hp = b.hpMax = Math.round(5 + n * 3); this.nextBoss += 180; this.events.push({ t: 'boss', c: b }); } }
    if (this.time > this.nextBlock) this.nextBlock = this.time + (this.roadblock() ? clamp(38 - this.time / 40, 20, 38) : 2.5);
    if (this.time > this.nextHeli && !this.heli) { const P = this.player; this.heli = { x: P.x - 90, y: 34, z: P.z - 60, vx: 0, vz: 0, h: 0, t: 0, drop: 5, leave: false }; this.nextHeli = this.time + 110; this.events.push({ t: 'heli' }); }
  }
  updateHeli(dt) {
    const H = this.heli, P = this.player;
    if (H) {
      H.t += dt;
      if (H.t > 40) H.leave = true;
      const gx = H.leave ? H.x + 300 : P.x + P.vx * 0.5, gz = H.leave ? H.z - 200 : P.z + P.vz * 0.5 + 6;
      H.vx += clamp((gx - H.x) * 1.4 - H.vx * 1.6, -42, 42) * dt; H.vz += clamp((gz - H.z) * 1.4 - H.vz * 1.6, -42, 42) * dt;
      H.x += H.vx * dt; H.z += H.vz * dt; H.y += (P.y + 26 - H.y) * dt;
      if (Math.hypot(H.vx, H.vz) > 3) H.h += wrapAngle(Math.atan2(H.vx, H.vz) - H.h) * Math.min(1, dt * 2.5);
      if (H.leave && H.t > 48) this.heli = null;
      H.drop -= dt;
      if (H.drop <= 0 && !H.leave && Math.hypot(H.x - P.x, H.z - P.z) < 30) {
        H.drop = Math.max(2.4, 5.4 - this.time / 200);
        const T = 1.35, j = 5, x = P.x + P.vx * T * 0.92 + (this.rand() - 0.5) * j, z = P.z + P.vz * T * 0.92 + (this.rand() - 0.5) * j;
        const p = this.net.probe(x, z, P.y, 1), ok = p.inside || p.found;
        this.bombs.push({ x: ok && !p.inside ? p.px : x, y: p.inside ? p.y : P.surface, z: ok && !p.inside ? p.pz : z, t: 0, T, r: 9, hx: H.x, hy: H.y, hz: H.z });
      }
    }
    for (let q = this.bombs.length - 1; q >= 0; q--) { const b = this.bombs[q]; b.t += dt; if (b.t >= b.T) { this.bombs.splice(q, 1); blast(this, b.x, b.y, b.z, b.r, 17, 7); } }
  }

  // ---- traffic -----------------------------------------------------------
  updateTraffic(dt) {
    const P = this.player;
    this.trafficT -= dt;
    if (this.trafficT <= 0 && P.edge) {
      this.trafficT = 0.7;
      if (this.traffic.length < 7 + urban(P.x, P.z) * 8) {
        const p = this.spawnPoint(this.rand() < 0.15);
        if (p) {
          const dir = this.rand() < 0.5 ? 1 : -1, big = this.rand() < 0.2, lat = -dir * (p.edge.hw * (this.rand() < 0.5 ? 0.28 : 0.68)), a = this.net.sample(p.edge, p.s, lat), h = Math.atan2(a.tx * dir, a.tz * dir), v = p.edge.type === 'highway' ? 20 : 13;
          const c = makeCar({ kind: 'civ', id: (this.rand() * 1e9) | 0, x: a.x, y: a.y, z: a.z, h, vx: Math.sin(h) * v, vz: Math.cos(h) * v, lastX: a.x, lastY: a.y, lastZ: a.z, hl: big ? 3.9 : 2.4, hw: big ? 1.35 : 1.05, mass: big ? 3 : 1, inertia: big ? 6 : 2.2, top: 26, power: 8, grip: 0.9, big, v, dir, off: Math.abs(lat) / p.edge.hw, spin: 0, dead: false, life: 0, launched: 0, hue: this.rand(), edge: p.edge, s: p.s, tx: a.tx, tz: a.tz });
          this.traffic.push(c);
        }
      }
    }
    for (let q = this.traffic.length - 1; q >= 0; q--) {
      const c = this.traffic[q], d = Math.hypot(c.x - P.x, c.z - P.z);
      if (d > 190 || !c.edge || c.edge.dead || (c.life > 0 && (c.life -= dt) <= 0)) { this.traffic.splice(q, 1); continue; }
      if (c.spin > 0) c.spin -= dt;
      const i = CIV; i.steer = 0; i.throttle = 0; i.brake = 0; i.drift = false;
      if (c.life > 0) i.brake = 1;
      else if (c.spin > 0) i.drift = true;
      else {
        const along = Math.sin(c.h) * c.tx + Math.cos(c.h) * c.tz >= 0 ? 1 : -1;
        const p = this.net.walk(c.edge, c.s, along, 13, (n, f) => this.net.straightest(n, f), -c.off * c.edge.hw);
        const a = wrapAngle(Math.atan2(p.x - c.x, p.z - c.z) - c.h), v = Math.hypot(c.vx, c.vz);
        i.steer = clamp(a * 2 - c.w * 0.2, -1, 1); i.throttle = v < c.v ? 0.6 : 0; i.brake = v > c.v + 4 ? 0.4 : 0;
      }
      this.drive(c, i, dt);
    }
  }

  drive(c, inp, dt) {
    const n = 2, h = dt / n;
    for (let q = 0; q < n; q++) stepCar(c, inp, h, this.net, this.events);
    if (c.loop || c.air) return;
    for (const b of this.humps.values()) {
      const dx = c.x - b.x, dz = c.z - b.z, al = dx * b.tx + dz * b.tz, sd = -dx * b.tz + dz * b.tx;
      if (Math.abs(al) > b.l || Math.abs(sd) > b.w || Math.abs(c.y - b.y) > 1.5) { if (c.hump === b) c.hump = null; continue; }
      const v = Math.abs(c.vx * b.tx + c.vz * b.tz);
      if (c.hump !== b && v > 13) { c.hump = b; c.vy = v * 0.23; c.y += 0.35; c.air = true; c.pitchV -= 2; if (c.kind === 'player') this.events.push({ t: 'jump' }); }
    }
  }

  // ---- collisions --------------------------------------------------------
  wreck(c, by) {
    if (c.dead) return;
    c.dead = true; c.life = 5.5; c.wind = 0; c.lunge = 0; c.spin = 0; c.stall = 0;
    this.kills++; this.combo++; this.comboT = Math.max(0.4, 1.8 - this.combo * 0.035); /* long chains get harder to hold */ this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.stats.wrecks[c.type] = (this.stats.wrecks[c.type] || 0) + 1;
    const mult = 1 + Math.min(this.combo - 1, 19) * 0.15;
    this.score += Math.round(c.d.score * mult);
    for (let v = c.d.xp * 2 + (this.combo >= 5 ? 1 : 0); v > 0;) { const u = v >= 5 ? 5 : 1; v -= u; const a = this.rand() * 6.28; this.orbs.push({ x: c.x, y: c.y + 1, y0: c.y + 0.4, z: c.z, vx: Math.cos(a) * 7, vz: Math.sin(a) * 7, vy: 8, t: -this.rand() * 0.25, v: u }); }
    if (this.kills % 20 === 0) this.orbs.push({ x: c.x, y: c.y + 1, y0: c.y + 0.4, z: c.z, vx: 0, vz: 0, vy: 9, t: -0.2, v: 0, heal: 14 }); // salvage
    if (c.type === 'boss') { this.pending += 2; this.heal(30); }
    this.events.push({ t: 'wreck', c, x: c.x, y: c.y, z: c.z, combo: this.combo, mult, type: c.type });
  }
  crash(a, b, v, x, z) {
    // Cop on cop. Two cars under control can trade paint; one that has lost it
    // is a missile.
    const need = helpless(a) || helpless(b) ? 3 : 6.5;
    if (v < need || !((a.dead && b.dead) || earned(a) || earned(b))) return;
    this.events.push({ t: 'crash', x, y: Math.max(a.y, b.y) + 0.6, z, v });
    for (const [c, o] of [[a, b], [b, a]]) {
      const k = v * Math.min(1.6, Math.sqrt(o.mass / c.mass));
      if (!c.dead && c.iframe <= 0) {
        c.hp -= v > 24 && c.type !== 'boss' ? 2 : 1; c.iframe = 0.35; c.parked = false; c.lunge = 0; c.wind = 0;
        if (c.hp <= 0) this.wreck(c, o); else { c.spin = c.type === 'boss' ? 0.25 : 0.7; }
      }
      if (c.dead && !c.tumble && k > 7) { c.tumble = true; c.air = true; c.vy = Math.max(c.vy, clamp(k * 0.34, 2, 9)); c.y += 0.32; c.rollV = (this.rand() < 0.5 ? -1 : 1) * clamp(k * 0.33, 2, 9); c.w += (this.rand() - 0.5) * k * 0.25; }
    }
  }
  collisions() {
    const P = this.player, C = this.cops, T = this.traffic;
    for (let i = 0; i < C.length; i++) {
      const a = C[i];
      for (let j = i + 1; j < C.length; j++) {
        const b = C[j];
        if (Math.abs(a.x - b.x) > 9 || Math.abs(a.z - b.z) > 9 || (a.dead && b.dead && a.life < 4 && b.life < 4)) continue;
        // Late arrivals nudge old wrecks out of the way instead of joining them.
        const w = a.dead && !b.dead && !earned(b) ? a : b.dead && !a.dead && !earned(a) ? b : null, m = w && w.mass;
        if (w) w.mass *= 0.2;
        const h = collide(a, b);
        if (w) w.mass = m;
        if (h && h.v > 0) this.crash(a, b, h.v, h.x, h.z);
      }
      for (const b of T) {
        if (Math.abs(a.x - b.x) > 9 || Math.abs(a.z - b.z) > 9) continue;
        const h = collide(a, b);
        if (h && h.v > 6) { if (!a.dead && a.hot > 0 && a.type !== 'boss' && a.type !== 'swat') a.spin = 0.9; b.spin = 2; b.life = b.life || 7; a.wind = 0; this.events.push({ t: 'crash', x: h.x, y: a.y + 0.6, z: h.z, v: h.v }); }
      }
      this.touch(P, a);
    }
    for (let i = 0; i < T.length; i++) { this.touch(P, T[i]); for (let j = i + 1; j < T.length; j++) if (Math.abs(T[i].x - T[j].x) < 9 && Math.abs(T[i].z - T[j].z) < 9) collide(T[i], T[j]); }
  }
  touch(P, c) {
    const dx = c.x - P.x, dz = c.z - P.z;
    if (Math.abs(dx) > 9 || Math.abs(dz) > 9) return;
    const rv = Math.hypot(c.vx - P.vx, c.vz - P.vz), m = c.mass, i = c.inertia;
    if (c.dead) { c.mass = Math.min(m, 1.4) * 0.16; c.inertia = i * 0.5; } // wrecks get ploughed aside, never pin the car
    const h = P.loop || c.loop ? null : collide(P, c);
    c.mass = m; c.inertia = i;
    if (h) {
      c.touched = 1;
      // Swing the tail or hit the nitro and it is the cop who gets shoved.
      const shove = (P.drift || P.boosting) && c.kind === 'cop' && !c.dead;
      if (shove && !(c.shoved > this.time)) {
        const d = Math.hypot(dx, dz) || 1, k = (P.boosting ? 11 : 9) / Math.sqrt(c.mass), g = Math.sign(dx * Math.cos(P.h) - dz * Math.sin(P.h)) || 1;
        c.shoved = this.time + 0.6; c.vx += (dx / d) * k; c.vz += (dz / d) * k; c.w += g * 3; c.hot = 3; c.wind = 0; c.parked = false;
        c.spin = Math.max(c.spin, c.type === 'boss' ? 0.3 : c.type === 'swat' ? 0.6 : 1.1); this.score += 50; this.events.push({ t: 'shove', x: c.x, y: c.y, z: c.z, c });
      }
      if (h.v > 2.5) this.events.push({ t: 'ram', x: h.x, y: P.y + 0.6, z: h.z, v: h.v, c });
      if (h.v > 3.2 && P.iframe <= 0 && !this.over) {
        const ram = c.kind === 'cop' ? (c.dead ? 0.25 : c.d.ram * (shove ? 0.3 : 1)) : 0.55;
        this.hurt(clamp((h.v - 2) * 0.8, 1.5, 14) * ram * (TUNE.dmg + TUNE.ramp * Math.min(1, this.time / 480)), c.kind === 'civ' ? 'traffic' : c.dead ? 'wreckage' : c.type); P.iframe = 0.35;
      }
      if (c.kind === 'civ' && h.v > 5) { c.spin = 2; c.life = c.life || 7; }
      if (c.lunge > 0) c.lunge = 0;
      return;
    }
    // Threading the needle refills nitro.
    if (c.touched > 0) { c.touched -= 0.02; return; }
    if (rv > 11 && !c.dead && !c.nearT && !P.air && Math.hypot(dx, dz) < 3.7 && Math.abs(c.y - P.y) < 1.5) { c.nearT = 1.6; P.nitro = Math.min(P.nitroMax, P.nitro + 7); this.score += 50; this.stats.near++; this.events.push({ t: 'near', x: c.x, y: c.y, z: c.z }); }
  }

  // Steering help: with the wheel let go, the car settles along the road ahead.
  guide() {
    const P = this.player, e = P.edge;
    if (!e || e.dead || P.inNode || P.loop || P.air) return 0;
    const dir = Math.sin(P.h) * P.tx + Math.cos(P.h) * P.tz >= 0 ? 1 : -1, v = Math.hypot(P.vx, P.vz);
    const p = this.net.walk(e, P.s, dir, 4 + v * 0.3, (n, f) => this.net.straightest(n, f));
    const err = wrapAngle(Math.atan2(p.tx * p.dir, p.tz * p.dir) - P.h);
    if (Math.abs(err) > 0.75) return 0;
    const edge = clamp((Math.abs(P.lat) - e.hw + 3.4) / 2.4, 0, 1) * Math.sign(P.lat) * dir * 0.16; // ease off the rail
    return (err + edge) * 5;
  }

  // ---- main step ---------------------------------------------------------
  update(dt, input) {
    dt = Math.min(dt, 1 / 24);
    const n = Math.max(1, Math.ceil(dt / (1 / 70)));
    for (let q = 0; q < n; q++) this.step(dt / n, input);
  }
  step(dt, input) {
    const P = this.player;
    this.time += dt;
    if ((this.netT -= dt) <= 0) { this.netT = 0.25; this.net.ensure(P.x, P.z, 3); }
    if ((this.flowT -= dt) <= 0) { this.flowT = 0.22; this.refreshFlow(); }
    if ((this.stateT -= dt) <= 0) { this.stateT = 0.3; this.checkState(); }
    if ((this.routeT -= dt) <= 0) { this.routeT = 1.5; this.route.push(Math.round(P.x), Math.round(P.z)); }
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) { if (this.combo >= 3) this.events.push({ t: 'pileup', n: this.combo }); this.combo = 0; }

    // player
    P.top = BASE_TOP * P.topMul; P.power = 17 * P.accMul; P.grip = 1.08 * P.gripMul;
    if (P.iframe > 0) P.iframe -= dt;
    P.hp = Math.min(P.hpMax, P.hp + P.regen * dt);
    const v = Math.hypot(P.vx, P.vz);
    P.burn = !this.over && input.nitro && P.nitro > 0.5 && !P.air && (P.burn || P.nitro > 6);
    if (P.kick > 0) P.kick -= dt;
    P.boosting = P.burn || (P.kick > 0 && !this.over);
    P.nitro = clamp(P.nitro + (P.burn ? -30 : P.nitroRegen + (P.slip > 0.4 ? 7 : 0)) * dt, 0, P.nitroMax);
    const out = this.over;
    PIN.steer = out ? 0 : input.steer; PIN.throttle = out ? 0 : Math.max(P.boosting ? 1 : 0, input.throttle); PIN.brake = out ? 0.7 : input.brake; PIN.drift = !out && input.drift; PIN.boost = P.boosting ? 1.42 : 1; PIN.guide = input.guide === false ? 0 : this.guide();
    const wasLoop = P.loop, ox = P.x, oz = P.z, air = P.airT, drift = P.drift;
    this.drive(P, PIN, dt);
    if (drift && !P.drift && P.driftT > DRIFT[0] && !P.air && !out && v > 9) { const big = P.driftT > DRIFT[1]; P.kick = big ? 1.3 : 0.7; this.score += big ? 200 : 100; this.events.push({ t: 'driftboost', big }); }
    if (P.wall > 0.6 && P.wallN && !out) {
      // Help the nose off the rail instead of pinning the car there.
      const [nx, nz] = P.wallN, s = Math.sin(P.h), c = Math.cos(P.h), into = -(s * nx + c * nz);
      if (into > 0) { const side = c * nx - s * nz; P.w += (Math.abs(side) > 0.12 ? Math.sign(side) : input.steer || 1) * into * 11 * dt; }
    }
    if (!wasLoop && P.loop) { this.stats.loops++; this.events.push({ t: 'loop' }); }
    if (!P.air && air > 0.5) { this.stats.air += air; P.nitro = Math.min(P.nitroMax, P.nitro + air * 14); this.score += Math.round(air * 100); this.events.push({ t: 'airtime', s: air }); }
    this.miles += Math.hypot(P.x - ox, P.z - oz) * MILES;
    this.score += v * dt * 0.4;

    // cops
    this.lungeT -= dt;
    if ((this.formT -= dt) <= 0) { this.formT = 0.2; formUp(this); }
    let crowd = 0;
    for (let q = this.cops.length - 1; q >= 0; q--) {
      const c = this.cops[q];
      if (c.nearT > 0) c.nearT = Math.max(0, c.nearT - dt);
      const i = copInput(c, this, dt);
      this.drive(c, i, dt);
      const d = (c.pd = Math.hypot(c.x - P.x, c.z - P.z));
      if (c.dead) { c.life -= dt; if (c.life <= 0) { this.events.push({ t: 'gone', x: c.x, y: c.y, z: c.z }); this.cops.splice(q, 1); continue; } }
      else if (d < 8.5 && !c.parked && c.stall <= 0 && Math.abs(c.y - P.y) < 2) crowd++;
      if (d > 235 || (d > 150 && (c.parked || (c.age > 12 && !c.los && c.type !== 'boss'))) || !c.edge || c.edge.dead) this.cops.splice(q, 1);
    }
    for (const c of this.traffic) if (c.nearT > 0) c.nearT = Math.max(0, c.nearT - dt);
    this.updateTraffic(dt);
    this.collisions();
    if (!this.over) {
      if (v < 7 && crowd >= 2 && !this.attract) { const was = this.busted; this.busted += (dt * Math.min(crowd, 4)) / 7.5; if (was < 0.3 && this.busted >= 0.3) this.events.push({ t: 'busting' }); if (this.busted >= 1) this.end('busted'); }
      else this.busted = Math.max(0, this.busted - dt * 0.8);
      fireTraps(this, dt);
      this.direct(dt);
      if (!this.won && this.time >= DAWN && !this.attract) { this.won = true; this.score += 25000; this.events.push({ t: 'dawn' }); }
      this.updatePickups(dt);
    }
    updateGadgets(this, dt);
    this.updateHeli(dt);
  }
}
export const DRIFT = [0.55, 1.3]; // seconds of drifting for a boost, and for a big one
const PIN = { guide: 0, steer: 0, throttle: 0, brake: 0, drift: false, boost: 1 };
const CIV = { steer: 0, throttle: 0, brake: 0, drift: false, boost: 1 };
export { COPS, TRAPS, MODS, STATES, GRAV };
