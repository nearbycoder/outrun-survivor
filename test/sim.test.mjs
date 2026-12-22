import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { botInput } from '../src/sim/bot.js';
import { RoadNet } from '../src/sim/roads.js';
import { makeCar, stepCar, collide } from '../src/sim/vehicle.js';
import { CITIES, STATES, stateAt, PIECES } from '../src/sim/usa.js';
import { makeCop } from '../src/sim/cops.js';
import { TRAPS, MODS, MAX_LEVEL, SLOTS } from '../src/sim/upgrades.js';

const DT = 1 / 60, flat = { probe: () => ({ inside: true, found: true, y: 0, edge: null, node: null }) };
const drive = (c, inp, secs) => { for (let t = 0; t < secs; t += 1 / 120) stepCar(c, inp, 1 / 120, flat, null); return c; };
const quiet = (w) => { w.cops.length = 0; w.traffic.length = 0; w.spawnT = 1e9; w.trafficT = 1e9; w.nextBlock = w.nextBoss = w.nextHeli = 1e9; };

test('cities sit in their own state', () => {
  for (const c of CITIES) {
    const near = [[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90], [160, 160], [-160, -160], [160, -160], [-160, 160]].map(([x, z]) => STATES[stateAt(c.x + x, c.z + z)]?.abbr);
    assert.ok(near.includes(c.st), `${c.name}, ${c.st} landed in ${near[0]}`);
  }
  assert.equal(STATES.length, 49);
});

test('interstate network is one connected graph', () => {
  const adj = new Map(), add = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
  for (const p of PIECES) { add(p.a, p.b); add(p.b, p.a); }
  const seen = new Set([PIECES[0].a]), q = [PIECES[0].a];
  while (q.length) for (const n of adj.get(q.pop())) if (!seen.has(n)) { seen.add(n); q.push(n); }
  assert.ok(seen.size / adj.size > 0.95, `only ${seen.size} of ${adj.size} junctions reachable`);
});

test('chunks rebuild identically and do not leak', () => {
  const n = new RoadNet(), C = CITIES[0], snap = () => [...n.chunks.values()].flatMap((c) => c.edges.map((e) => `${e.id}:${e.len.toFixed(3)}`)).sort().join();
  n.ensure(C.x, C.z, 3); const a = snap(), cells = n.grid.size, nodes = n.nodes.size;
  n.ensure(C.x + 9000, C.z - 4000, 3); n.ensure(C.x, C.z, 3);
  assert.equal(snap(), a); assert.equal(n.grid.size, cells); assert.equal(n.nodes.size, nodes);
});

test('car: accelerates and brakes', () => {
  const o = { top: 38, power: 17 };
  const c = drive(makeCar(o), { steer: 0, throttle: 1, brake: 0 }, 6); assert.ok(c.vz > 34 && c.vz < 42, `top speed ${c.vz}`);
  const b = drive({ ...c }, { steer: 0, throttle: 0, brake: 1 }, 1.7); assert.ok(b.vz < 2, `still doing ${b.vz}`);
});

test('player car: grips unless drift is held, and drifts without spinning out', () => {
  const slip = (k) => Math.abs(Math.atan2(k.vx * Math.cos(k.h) - k.vz * Math.sin(k.h), k.vx * Math.sin(k.h) + k.vz * Math.cos(k.h))), hero = (vz) => makeCar({ kind: 'player', hero: true, drift: 0, driftT: 0, recover: 0, top: 38, power: 17, grip: 1.08, mass: 1.15, vz });
  for (const v of [16, 25, 38]) {
    const g = hero(v), d = hero(v); let gs = 0, ds = 0;
    for (let t = 0; t < 1; t += 0.05) { drive(g, { steer: 1, throttle: 1, brake: 0 }, 0.05); drive(d, { steer: 1, throttle: 1, brake: 0, drift: true }, 0.05); gs = Math.max(gs, slip(g)); ds = Math.max(ds, slip(d)); }
    assert.ok(gs < 0.04, `slid ${gs} rad at ${v} m/s with no drift button`); assert.ok(ds > 0.4 && ds < 0.9, `drift angle ${ds} at ${v}`);
    const path = (k) => Math.atan2(k.vx, k.vz); assert.ok(path(d) > path(g) * 1.1, 'drifting turns tighter'); assert.ok(Math.hypot(d.vx, d.vz) > v * 0.85, 'and keeps its speed');
    drive(d, { steer: 0, throttle: 1, brake: 0 }, 0.6); assert.ok(slip(d) < 0.03 && Math.abs(d.w) < 0.1, 'straightens up on release');
  }
});

test('collisions conserve momentum', () => {
  const a = makeCar({ z: 0, vz: 20, mass: 1 }), b = makeCar({ z: 4.8, vz: -10, mass: 2, x: 0.6 }), m = () => a.vz * a.mass + b.vz * b.mass, before = m(), h = collide(a, b);
  assert.ok(h.v > 25); assert.ok(Math.abs(m() - before) < 1e-9); assert.ok(Math.abs(a.w) > 0, 'off-centre hits spin cars');
});

test('nothing but another cop can wreck a cop', () => {
  for (const id of Object.keys(TRAPS)) {
    const w = new World({ seed: 3 }); quiet(w); w.owned = {}; w.traps = {}; for (let i = 0; i < MAX_LEVEL; i++) w.take(id);
    const P = w.player, back = w.net.walk(P.edge, P.s, Math.sin(P.h) * P.tx + Math.cos(P.h) * P.tz > 0 ? -1 : 1, 16, (n, f) => w.net.straightest(n, f));
    const c = makeCop('cruiser', back, P.h, 20, 38); c.edge = back.edge; c.s = back.s; w.cops.push(c);
    for (let t = 0; t < 12; t += DT) { P.hp = 100; w.spawnT = 1e9; w.trafficT = 1e9; w.update(DT, botInput(w)); }
    assert.equal(w.kills, 0, `${id} wrecked a lone cop`);
  }
  const w = new World({ seed: 3 }); quiet(w);
  const mk = (z) => { const c = makeCop('cruiser', { x: w.player.x, y: w.player.y, z: w.player.z + z }, 0, 0, 38); w.cops.push(c); return c; }, a = mk(300), b = mk(304); a.vz = 25;
  w.collisions(); assert.equal(w.kills, 0, 'no points for a crash the player had no part in');
  a.z = b.z - 4; a.vz = 25; b.vz = 0; a.hot = 1;
  w.collisions(); assert.equal(w.kills, 2, 'two cops in the chase wreck each other'); assert.ok(a.dead && b.dead);
});

test('a dodged side slam takes out the cop on the far side', () => {
  let hits = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const w = new World({ seed, city: 'Dallas' }); quiet(w); w.traps = {}; const P = w.player, s = Math.sin(P.h), c = Math.cos(P.h);
    for (const q of [-1, 1]) { const k = makeCop('cruiser', { x: P.x + c * q * 4.8, y: P.y, z: P.z - s * q * 4.8 }, P.h, 20, 38); k.edge = P.edge; k.s = P.s; k.lungeCool = q < 0 ? 0.6 : 99; w.cops.push(k); }
    for (let t = 0; t < 8 && !w.kills; t += DT) { P.hp = 100; w.spawnT = w.trafficT = 1e9; const duck = w.cops.some((k) => k.wind > 0 || k.lunge > 0); w.update(DT, { steer: 0, throttle: duck ? 0 : 0.55, brake: duck ? 1 : 0 }); }
    if (w.kills) hits++;
  }
  assert.ok(hits >= 4, `worked ${hits} times out of 6`);
});

test('every trap has five levels and a valid evolution; slots are enforced', () => {
  for (const [id, t] of Object.entries(TRAPS)) { assert.equal(t.levels.length, MAX_LEVEL, id); assert.ok(MODS[t.evo.with], id); }
  const w = new World({ seed: 9 }); for (let i = 0; i < 80; i++) { const c = w.choices(); assert.ok(c.length); w.take(c[i % c.length].id); }
  assert.ok(Object.keys(w.owned).filter((k) => TRAPS[k]).length <= SLOTS.trap); assert.ok(Object.keys(w.owned).filter((k) => MODS[k]).length <= SLOTS.mod);
});

for (const [seed, city] of [[1, 'Los Angeles'], [2, 'New York'], [3, 'Miami'], [4, 'Denver']]) test(`three minutes from ${city} stay finite and on the road`, { concurrency: true }, () => {
  const w = new World({ seed, city }); let off = 0, frames = 0;
  while (w.time < 180) {
    w.player.hp = w.player.hpMax; w.busted = 0; w.update(DT, botInput(w)); w.events.length = 0; while (w.pending) w.take(w.choices()[0].id);
    const P = w.player; assert.ok([P.x, P.y, P.z, P.vx, P.vz, P.h].every(Number.isFinite)); frames++;
    if (!P.loop && !w.net.probe(P.x, P.z, P.y, 0, true).inside) off++;
  }
  assert.ok(off / frames < 0.01, `off road ${off}/${frames} frames`); assert.ok(w.kills > 20); assert.ok(w.miles > 100);
});
