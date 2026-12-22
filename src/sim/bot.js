// A simple driver: follows the road, dodges what is ahead. Runs the title
// screen and the headless balance report.
import { clamp, wrapAngle, hash, hyp, hyp3 } from './rng.js';

export function botInput(w, skill = 1) {
  const P = w.player, o = { steer: 0, throttle: 1, brake: 0, drift: false, nitro: false };
  if (!P.edge || P.edge.dead || P.loop) return o;
  const v = hyp(P.vx, P.vz), dir = Math.sin(P.h) * P.tx + Math.cos(P.h) * P.tz >= 0 ? 1 : -1;
  const next = (n, from) => { const s = w.net.straightest(n, from), alt = n.edges.filter((e) => e !== from && e.len > 40 && e.type !== 'ramp'); return hash(Math.round(n.x), Math.round(n.z), 90 + (w.time / 60 | 0)) < 0.25 && alt.length ? alt[(hash(Math.round(n.x), Math.round(n.z), 91) * alt.length) | 0] : s; };
  const p = w.net.walk(P.edge, P.s, dir, 11 + v * 0.45, next), q = w.net.walk(P.edge, P.s, dir, 14 + v * 0.95, next);
  let ang = wrapAngle(Math.atan2(p.x - P.x, p.z - P.z) - P.h);
  const turn = Math.abs(wrapAngle(Math.atan2(q.tx * q.dir, q.tz * q.dir) - P.h));
  const s = Math.sin(P.h), c = Math.cos(P.h);
  let push = 0;
  for (const k of [...w.cops, ...w.traffic, ...w.bombs]) {
    const dx = k.x - P.x, dz = k.z - P.z, al = dx * s + dz * c, sd = dx * c - dz * s, R = 14 + v * 0.7;
    if (al > 1 && al < R && Math.abs(sd) < 4.2 && Math.abs(k.y - P.y) < 3) push += -(Math.sign(sd) || 1) * (1 - al / R) * (1 - Math.abs(sd) / 5);
    if (k.wind > 0 && Math.abs(al) < 6) o.brake = 0.8 * skill; // brake-check the lunge
  }
  ang += clamp(push * skill, -0.5, 0.5);
  o.steer = clamp(ang * 2.4 - P.w * 0.2, -1, 1);
  const want = clamp(60 - turn * 32, 15, 60);
  if (v > want + 2) { o.throttle = 0; o.brake = clamp((v - want) / 8, 0, 1); }
  if (o.brake) o.throttle = 0;
  o.nitro = turn < 0.12 && P.nitro > 60;
  if (v < 3 && P.wall > 0.3 && w.time % 3 < 1) { o.throttle = 0; o.brake = 1; o.steer = -o.steer; }
  return o;
}
