import { clamp, wrapAngle } from './rng.js';
import { makeCar } from './vehicle.js';

export const COPS = {
  cruiser: { hp: 1, mass: 1.0, hl: 2.6, hw: 1.1, top: 1.0, power: 15, grip: 0.92, ram: 1, xp: 1, score: 100, aggro: 1 },
  interceptor: { hp: 1, mass: 0.95, hl: 2.55, hw: 1.1, top: 1.1, power: 19, grip: 1.04, ram: 1.05, xp: 2, score: 200, aggro: 1.5 },
  suv: { hp: 2, mass: 1.7, hl: 2.75, hw: 1.2, top: 0.99, power: 15, grip: 0.86, ram: 1.4, xp: 3, score: 300, aggro: 1 },
  swat: { hp: 3, mass: 3.2, hl: 3.7, hw: 1.4, top: 0.96, power: 13, grip: 0.8, ram: 1.9, xp: 6, score: 600, aggro: 0.8 },
  boss: { hp: 7, mass: 5, hl: 4.1, hw: 1.65, top: 1.03, power: 17, grip: 0.95, ram: 2.4, xp: 20, score: 3000, aggro: 1.3 },
};

let uid = 1;
export function makeCop(type, p, h, speed, base) {
  const d = COPS[type];
  return makeCar({
    id: uid++, kind: 'cop', type, d, x: p.x, y: p.y, z: p.z, h, vx: Math.sin(h) * speed, vz: Math.cos(h) * speed,
    lastX: p.x, lastY: p.y, lastZ: p.z,
    hl: d.hl, hw: d.hw, mass: d.mass, inertia: (d.hl * d.hl + d.hw * d.hw) / 3.4, power: d.power, grip: d.grip, top: d.top * base, hp: d.hp, hpMax: d.hp,
    dead: false, life: 0, spin: 0, stall: 0, blind: 0, tires: 0, launched: 0, grab: 0, parked: false, iframe: 0,
    lunge: 0, wind: 0, lungeCool: 1.5 + Math.random() * 3, side: Math.random() < 0.5 ? -1 : 1, lane: (Math.random() - 0.5) * 9, think: Math.random() * 0.2,
    los: false, ram: 0, age: 0, hue: Math.random(),
  });
}

// Anything that has lost control of its car can be wrecked by a light tap.
export const helpless = (c) => c.dead || c.parked || c.spin > 0 || c.stall > 0 || c.blind > 0 || c.tires > 0 || c.launched > 0 || c.grab > 0 || c.lunge > 0;

const INP = { steer: 0, throttle: 0, brake: 0, drift: false, boost: 1 };
export function copInput(c, w, dt) {
  const P = w.player, net = w.net;
  INP.steer = 0; INP.throttle = 0; INP.brake = 0; INP.drift = false; INP.boost = 1;
  for (const k of ['spin', 'stall', 'blind', 'tires', 'launched', 'grab', 'iframe', 'lunge', 'ram']) if (c[k] > 0) c[k] -= dt;
  c.age += dt; c.lungeCool -= dt;
  const v = Math.hypot(c.vx, c.vz), fwd = c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h);
  if (c.dead || c.stall > 0 || c.tumble) { INP.drift = c.dead; return INP; }
  if (c.parked) {
    INP.brake = v > 0.5 ? 1 : 0;
    const dx = P.x - c.x, dz = P.z - c.z;
    if ((dx * P.vx + dz * P.vz > 0 && dx * dx + dz * dz > 100 && dx * dx + dz * dz < 1600) || v > 5) { c.parked = false; c.age = 0; }
    return INP;
  }
  if (c.spin > 0) { INP.drift = true; INP.steer = Math.sign(c.w) || 1; return INP; }
  if (c.launched > 0 && c.air) return INP;

  let T = P;
  for (const g of w.gadgets) if (g.type === 'decoy') { const d = Math.hypot(g.x - c.x, g.z - c.z); if (d < g.r && Math.abs(g.y - c.y) < 4) { T = g; break; } }
  const dx = T.x - c.x, dz = T.z - c.z, d = Math.hypot(dx, dz);
  c.dist = d;
  c.think -= dt;
  if (c.think <= 0) {
    c.think = 0.16 + Math.random() * 0.08;
    c.los = d < 60 && Math.abs(T.y - c.y) < 3.5;
    for (let q = 1; q < 4 && c.los; q++) if (!net.probe(c.x + (dx * q) / 4, c.z + (dz * q) / 4, c.y + ((T.y - c.y) * q) / 4, 0.3).inside) c.los = false;
  }
  let tx, tz, want = 60;
  const pv = Math.hypot(P.vx, P.vz);
  if (c.los || !c.edge || c.edge.dead) {
    const lead = clamp(d / 45, 0, 0.7);
    tx = T.x + (T.vx || 0) * lead; tz = T.z + (T.vz || 0) * lead;
    if (T === P) {
      const ph = Math.sin(P.h), pc = Math.cos(P.h), al = -dx * ph - dz * pc, sd = -dx * pc + dz * ph; // relative to the player
      if (d < 26 && c.type !== 'swat' && pv > 9) {
        // Pull alongside, wind up (lights flare), then slam sideways.
        if (Math.abs(sd) > 1.2) c.side = Math.sign(sd);
        tx = P.x + P.vx * 0.35 + pc * c.side * 4.6 + ph * (al < -5 ? 7 : 3); tz = P.z + P.vz * 0.35 - ph * c.side * 4.6 + pc * (al < -5 ? 7 : 3);
        want = pv + clamp(-al * 1.5 + 3, -7, 13);
        if (c.wind > 0) {
          c.wind -= dt;
          if (c.wind <= 0) {
            c.lunge = 0.55; c.lungeCool = (2.2 + Math.random() * 3) / c.d.aggro;
            const f = -c.side * (11 + c.d.aggro * 2.5);
            c.vx += pc * f; c.vz += -ph * f; c.w += -c.side * 1.1;
            w.events.push({ t: 'lunge', c });
          }
        } else if (c.lungeCool <= 0 && !c.air && Math.abs(al) < 5 && Math.abs(sd) > 2.4 && Math.abs(sd) < 9) c.wind = 0.38;
      } else c.wind = 0;
    }
  } else {
    c.wind = 0;
    const e = c.edge, F = w.flow, A = F.dist.get(e.a) ?? 1e9, B = F.dist.get(e.b) ?? 1e9;
    let dir;
    if (P.edge === e) dir = P.s > c.s ? 1 : -1; else dir = B + e.len - c.s < A + c.s ? 1 : -1;
    const p = net.walk(e, c.s, dir, 13 + v * 0.42, (n) => F.next.get(n), c.lane * 0.6);
    tx = p.x; tz = p.z;
    // Brake for the bend ahead rather than ploughing into the rail.
    const q = net.walk(e, c.s, dir, 16 + v * 0.85, (n) => F.next.get(n));
    const turn = Math.abs(wrapAngle(Math.atan2(q.tx * q.dir, q.tz * q.dir) - c.h));
    want = clamp(62 - turn * 34, 15, 60);
  }
  if (c.lunge > 0) { INP.throttle = 1; return INP; }
  // Rubber band: far cops make up ground, near ones match the hot rod.
  INP.boost = d > 60 ? 1.32 : d > 30 ? 1.12 : 1;
  want = Math.min(want, c.top * INP.boost);

  let ang = wrapAngle(Math.atan2(tx - c.x, tz - c.z) - c.h);
  if (c.blind > 0) { ang = Math.sin(c.age * 3 + c.hue * 40) * 0.7; want = 26; }
  if (c.tires > 0) { ang += Math.sin(c.age * 5 + c.hue * 40) * 0.55; want = Math.min(want, 24); }
  // Swerve around wrecks and stalled cars, less well at higher speed.
  if (c.blind <= 0) {
    const sh = Math.sin(c.h), ch = Math.cos(c.h), R = 7 + v * 0.42;
    let push = 0;
    for (const o of w.cops) {
      if (o === c || Math.abs(o.y - c.y) > 2) continue;
      const ox = o.x - c.x, oz = o.z - c.z;
      if (Math.abs(ox) > R || Math.abs(oz) > R) continue;
      const al = ox * sh + oz * ch, sd = ox * ch - oz * sh;
      if (al < 0.5 || al > R) continue;
      const bad = o.dead || o.stall > 0 || o.parked || o.spin > 0;
      const width = bad ? 3 : 2.5;
      if (Math.abs(sd) < width) push += -(Math.sign(sd) || c.side) * (1 - al / R) * (bad ? 0.75 : 0.3) * (1 - Math.abs(sd) / width / 2);
    }
    ang += clamp(push, -0.6, 0.6);
  }
  if (Math.abs(ang) > 2.1 && fwd < 9 && !c.los) { INP.steer = -Math.sign(ang); INP.brake = 1; return INP; } // three-point turn
  if (c.wall > 0.5 && fwd < 3 && c.age % 2.4 < 0.9) { INP.steer = -Math.sign(ang); INP.brake = 1; return INP; }
  INP.steer = clamp(ang * 2.2 - c.w * 0.22, -1, 1);
  if (Math.abs(ang) > 0.8) want = Math.min(want, 17);
  INP.throttle = fwd < want ? 1 : 0;
  INP.brake = fwd > want + 3 ? clamp((fwd - want) / 9, 0, 1) : 0;
  if (Math.abs(ang) > 1.1 && fwd > 12) INP.drift = true;
  return INP;
}
