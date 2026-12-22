// Planar rigid-body car: bicycle model with saturating tyres, a friction
// circle, longitudinal weight transfer, and oriented-box impacts. Vertical
// motion is ballistic so crests, humps and explosions throw cars for real.
//
// Conventions: forward f = (sin h, cos h); side s = (cos h, -sin h); positive
// steer and positive yaw rate w both turn toward s.
import { clamp, wrapAngle } from './rng.js';
import { loopFrame, LOOP_R, LOOP_LANE, FUNNEL } from './roads.js';

// Tyre grip and gravity are scaled together (~3 g) to suit this map's scale:
// weight transfer, slides and air time keep realistic proportions.
export const GRAV = 26;
const LA = 1.35, LB = 1.35, L = LA + LB, HCG = 0.5;

export function makeCar(o) {
  return {
    kind: 'cop', x: 0, y: 0, z: 0, h: 0, vx: 0, vy: 0, vz: 0, w: 0, steer: 0,
    hl: 2.5, hw: 1.1, mass: 1, inertia: 2.3, top: 38, power: 15, grip: 1, brakeP: 26, steerMax: 0.62,
    edge: null, s: 0, lat: 0, tx: 0, tz: 1, inNode: null, air: false, airT: 0, loop: null, surface: 0,
    roll: 0, rollV: 0, pitch: 0, pitchV: 0, slope: 0, tumble: false, slip: 0, wall: 0, ax: 0, thr: 0, brk: 0,
    lastX: 0, lastY: 0, lastZ: 0, loopCool: 0, ...o,
  };
}

const tyre = (a) => Math.sin(1.45 * Math.atan(9 * a)); // peak near 0.13 rad, falls off beyond

// inp: { steer -1..1, throttle 0..1, brake 0..1, drift bool, boost }
export function stepCar(c, inp, dt, net, events) {
  if (c.loop) return stepLoop(c, dt, events);
  if (c.loopCool > 0) c.loopCool -= dt;
  const sh = Math.sin(c.h), ch = Math.cos(c.h);
  let vf = c.vx * sh + c.vz * ch, vl = c.vx * ch - c.vz * sh;
  const sp = Math.abs(vf);
  c.thr = inp.throttle; c.brk = inp.brake;

  if (c.hero && !c.air && !c.tumble) { stepHero(c, inp, dt, vf, vl); vf = HV.f; vl = HV.l; }
  else if (!c.air && !c.tumble) {
    const mu = c.grip * GRAV, boost = inp.boost || 1;
    // Never ask the front tyres for much more than they can give at this speed.
    const lim = Math.min(c.steerMax, Math.atan((L * mu) / Math.max(30, vf * vf)) + 0.13);
    const drift = Math.atan2(vl, Math.max(4, sp));
    let want = inp.steer * lim;
    if (sp > 6) want += clamp(drift * (inp.drift ? 0.55 : 0.8), -0.5, 0.5) * (vf > 0 ? 1 : 0); // counter-steer
    c.steer += clamp(want - c.steer, -7 * dt, 7 * dt);

    const Nf = clamp((LB / L) - (c.ax * HCG) / (L * GRAV), 0.2, 0.8) * mu;
    const Nr = mu - Nf;
    const top = c.top * boost;
    let drive = inp.throttle * c.power * boost * clamp(1.08 - (vf / top) ** 2, -0.6, 1);
    if (vf > top) drive = -Math.min(8, (vf - top) * 1.2);
    let brF = 0, brR = 0;
    if (inp.brake > 0) {
      if (vf > 1.5) { brF = inp.brake * c.brakeP * 0.62; brR = inp.brake * c.brakeP * 0.38; }
      else drive = -inp.brake * 11 * clamp(1 + vf / 13, 0, 1); // reverse
    }
    if (inp.drift && vf > 4) brR += 5;
    const fxr = clamp(drive - Math.min(brR, Nr), -Nr, Nr), fxf = -Math.min(brF, Nf * 0.95);
    let fyf = 0, fyr = 0;
    if (sp > 3.5) {
      const af = Math.atan2(vl + LA * c.w, sp) - c.steer * Math.sign(vf), ar = Math.atan2(vl - LB * c.w, sp);
      fyf = -tyre(af) * Math.sqrt(Math.max(0.05 * Nf * Nf, Nf * Nf - fxf * fxf * 0.7));
      fyr = -tyre(ar) * Math.sqrt(Math.max(0.15 * Nr * Nr, Nr * Nr - fxr * fxr * 0.55)) * (inp.drift ? 0.5 : 1.04);
      c.slip = Math.max(0, Math.abs(ar) - 0.13) * sp * 0.12 + (brF + brR > 18 && sp > 8 ? 0.5 : 0);
      const k = 1.95;
      c.w += ((LA * fyf * Math.cos(c.steer) - LB * fyr) / k) * dt;
      c.w *= Math.exp(-1.1 * dt);
    } else {
      // Parking-lot speeds: tyres do not slip, so roll kinematically.
      c.w += ((vf * Math.tan(c.steer)) / L - c.w) * Math.min(1, 12 * dt);
      vl *= Math.exp(-10 * dt); c.slip = inp.throttle > 0.9 && vf >= 0 && vf < 3 ? 0.4 : 0;
    }
    const ax = fxr + fxf * Math.cos(c.steer) - fyf * Math.sin(c.steer) - Math.sign(vf) * (0.35 + 0.0016 * vf * vf);
    let ay = fyf * Math.cos(c.steer) + fyr;
    // Tyre force cannot reverse sideways motion within one step.
    if (Math.abs(vl) > 0.01 && Math.sign(vl) !== Math.sign(ay) && Math.abs(ay * dt) > Math.abs(vl) + Math.abs(vf * c.w * dt) + 0.4) ay = -vl / dt;
    vf += ax * dt; vl += ay * dt;
    c.ax += (ax - c.ax) * Math.min(1, 9 * dt);
    spring(c, 'roll', 'rollV', clamp(ay * 0.0062, -0.16, 0.16), dt);
    spring(c, 'pitch', 'pitchV', clamp(-ax * 0.0045, -0.08, 0.1), dt);
  } else {
    c.w *= Math.exp(-0.25 * dt); c.slip = 0;
    if (c.tumble && !c.air) {
      // Sliding on doors or roof.
      const v = Math.hypot(vf, vl), k = v > 0.01 ? Math.max(0, v - 15 * dt) / v : 0;
      vf *= k; vl *= k; c.w *= Math.exp(-2.2 * dt);
      const rest = Math.round(c.roll / Math.PI) * Math.PI;
      c.rollV += (rest - c.roll) * 60 * dt; c.rollV *= Math.exp(-6 * dt);
    }
    c.roll += c.rollV * dt;
    if (!c.tumble) { c.pitch += (clamp(-c.vy * 0.012, -0.3, 0.3) - c.pitch) * Math.min(1, 4 * dt); c.roll *= Math.exp(-2 * dt); }
  }
  c.vx = sh * vf + ch * vl; c.vz = ch * vf - sh * vl;
  c.h = wrapAngle(c.h + c.w * dt);
  c.x += c.vx * dt; c.z += c.vz * dt;
  contact(c, dt, net, events);
}

// The player's car: same mass, power and tyres, but with stability control. It
// goes exactly where it is pointed until the drift button is held; then the tail
// steps out to a held angle, the car turns tighter, and `drift` / `driftT` record
// which way and how long for the exit boost.
const HV = { f: 0, l: 0 };
function stepHero(c, inp, dt, vf, vl) {
  const mu = c.grip * GRAV, boost = inp.boost || 1, top = c.top * boost, v = Math.hypot(vf, vl), steer = inp.steer;
  const beta = v > 3 ? -Math.atan2(vl, vf) : 0; // how far the nose leads the direction of travel
  let ax = inp.throttle * c.power * boost * clamp(1.08 - (vf / top) ** 2, -0.6, 1), ay;
  if (vf > top) ax = -Math.min(8, (vf - top) * 1.2);
  if (inp.brake > 0) ax = vf > 1.5 ? -inp.brake * c.brakeP : -inp.brake * 11 * clamp(1 + vf / 13, 0, 1);
  ax -= Math.sign(vf) * (0.35 + 0.0016 * vf * vf);

  if (!inp.drift || v < 9 || vf < 2) { if (c.drift) c.recover = 0.5; c.drift = 0; }
  else if (!c.drift && Math.abs(steer) > 0.2) { c.drift = Math.sign(steer); c.driftT = 0; }

  if (c.drift) {
    const d = c.drift, k = steer * d, want = d * (0.42 + 0.26 * k);
    const turn = d * clamp(0.5 + 0.6 * k, -0.1, 1.1) * Math.min(2.7, (mu * 1.6) / v);
    c.w += (turn + (want - beta) * 7 - c.w) * Math.min(1, 12 * dt);
    const nv = Math.max(0, v + (ax - 4.5) * dt), a = Math.atan2(vl, vf) + turn * dt;
    vf = nv * Math.cos(a); vl = nv * Math.sin(a); ay = turn * v;
    c.driftT += dt * Math.min(1, Math.abs(beta) / 0.3);
    if (k < -0.4 && Math.abs(beta) < 0.2) { c.drift = -d; } // flick it the other way
    c.steer += clamp(clamp(-beta, -0.6, 0.6) - c.steer, -7 * dt, 7 * dt);
    c.slip = 0.45 + Math.abs(beta);
  } else {
    const sp = Math.abs(vf), yaw = Math.min(2.6, sp * 0.3, (mu * 1.25) / Math.max(6, sp));
    const want = (steer * yaw + clamp(inp.guide || 0, -yaw, yaw) * (1 - Math.min(1, Math.abs(steer) * 1.4))) * (vf < 0 ? -1 : 1);
    c.w += (want - c.w) * Math.min(1, 12 * dt);
    const g = mu * 1.75 * dt;
    vl += clamp(-vl, -g, g);
    if (c.recover > 0) { c.recover -= dt; vf = Math.sqrt(Math.max(0, v * v - vl * vl)); } // coming out of a drift keeps its speed
    vf += (ax - Math.abs(c.w * vf) * 0.05) * dt; ay = c.w * vf;
    c.steer += clamp(clamp((c.w * L * 1.6) / Math.max(4, sp), -0.6, 0.6) - c.steer, -7 * dt, 7 * dt);
    c.slip = Math.max(0, Math.abs(vl) - 2.5) * 0.12 + (inp.brake > 0.8 && vf > 12 ? 0.4 : 0) + (inp.throttle > 0.9 && vf >= 0 && vf < 3 ? 0.4 : 0);
  }
  c.ax += (ax - c.ax) * Math.min(1, 9 * dt);
  spring(c, 'roll', 'rollV', clamp(ay * 0.0045, -0.15, 0.15), dt);
  spring(c, 'pitch', 'pitchV', clamp(-ax * 0.0045, -0.08, 0.1), dt);
  HV.f = vf; HV.l = vl;
}

function spring(c, p, v, target, dt) {
  c[v] += ((target - c[p]) * 130 - c[v] * 13) * dt;
  c[p] += c[v] * dt;
}

function contact(c, dt, net, events) {
  // Guard rails: test nose and tail so glancing hits turn the car along the rail.
  const r = c.hw + 0.05, reach = c.hl - c.hw * 0.7;
  let yf = c.y, yr = c.y, ok = 0;
  c.wall = Math.max(0, c.wall - dt * 5);
  for (let e = 1; e >= -1; e -= 2) {
    const sh = Math.sin(c.h), ch = Math.cos(c.h), ox = sh * reach * e, oz = ch * reach * e;
    const H = net.probe(c.x + ox, c.z + oz, c.y, r, c.air);
    if (H.inside) { ok++; if (e > 0) yf = H.y; else yr = H.y; continue; }
    if (!H.found) continue;
    const nx = -H.nx, nz = -H.nz; // inward
    c.x += H.px - (c.x + ox); c.z += H.pz - (c.z + oz);
    ok++;
    const pv = c.w, vx = c.vx + pv * oz, vz = c.vz - pv * ox, vn = vx * nx + vz * nz;
    if (vn < 0) {
      const rn = ox * -nz + oz * nx, k = 1 / c.mass + (rn * rn) / (c.inertia * c.mass);
      const j = (-(vn < -6 ? 1.22 : 1.02) * vn) / k, tx = -nz, tz = nx, vt = vx * tx + vz * tz;
      const jt = clamp(-vt / k, -j * 0.11, j * 0.11);
      const ix = nx * j + tx * jt, iz = nz * j + tz * jt;
      c.vx += ix / c.mass; c.vz += iz / c.mass;
      c.w += (oz * ix - ox * iz) / (c.inertia * c.mass);
      if (-vn > 2.5 && events) events.push({ t: 'wall', c, v: -vn, x: H.px - nx, y: c.y, z: H.pz - nz });
      c.wall = 1; c.wallN = [nx, nz];
    }
  }
  const H = net.probe(c.x, c.z, c.y, 0, c.air);
  if (H.inside) {
    c.lastX = c.x; c.lastY = H.y; c.lastZ = c.z;
    c.inNode = H.node;
    if (H.edge) { c.edge = H.edge; c.s = H.s; c.lat = H.lat; c.tx = H.tx; c.tz = H.tz; }
    funnel(c, dt);
  } else if (!ok) {
    // Thrown clear of the map (blast on a ramp edge): put it back.
    c.x = c.lastX; c.z = c.lastZ; c.y = c.lastY; c.vx *= 0.5; c.vz *= 0.5; c.vy = 0; c.air = false;
    return;
  }
  const gy = H.inside ? H.y : Math.max(yf, yr);
  c.surface = gy;
  c.vy -= GRAV * dt;
  const ny = c.y + c.vy * dt;
  if (ny <= gy + 0.02) {
    const hit = c.vy, was = c.airT;
    c.vy = c.air ? 0 : clamp((gy - c.y) / dt, -30, 14);
    c.y = gy;
    if (c.air && was > 0.22) {
      if (events) events.push({ t: 'land', c, v: -hit, air: was, x: c.x, y: c.y, z: c.z });
      c.pitchV += clamp(-hit * 0.06, 0, 1.2);
      if (c.tumble && -hit > 5) { c.vy = -hit * 0.34; c.rollV *= 0.75; c.air = true; c.airT = 0; return; }
    }
    c.air = false; c.airT = 0;
    c.slope += (Math.atan2(yf - yr, reach * 2) - c.slope) * Math.min(1, 14 * dt);
  } else {
    c.y = ny;
    if (ny > gy + 0.3) c.air = true;
    if (c.air) { c.airT += dt; c.slope *= Math.exp(-1.5 * dt); }
  }
}

// Loops are entered through a funnel that keeps traffic to its own half; the
// two halves swap sides by driving the corkscrew.
function funnel(c, dt) {
  const e = c.edge, lp = e && !c.inNode && e.loop;
  if (!lp) { c.loopSide = 0; return; }
  const ds = c.s - lp.s, a = Math.abs(ds);
  if (a > FUNNEL[1]) { c.loopSide = 0; return; }
  const side = Math.sign(ds) || 1, keep = clamp((FUNNEL[1] - a) / (FUNNEL[1] - FUNNEL[0]), 0, 1);
  const vt = c.vx * lp.tx + c.vz * lp.tz;
  if (c.loopSide && side !== c.loopSide && a < 5 && c.loopCool <= 0 && !c.air) { enterLoop(c, lp, c.loopSide < 0 ? 1 : -1, vt); return; }
  c.loopSide = side;
  // Forward half (ds<0) lives at lat<0, the far half at lat>0.
  const bound = -e.hw + (e.hw + 1.4) * keep, q = c.lat * side;
  if (q < bound) {
    const push = bound - q, nx = -c.tz * side, nz = c.tx * side, vn = c.vx * nx + c.vz * nz;
    c.x += nx * push; c.z += nz * push; c.lat += push * side;
    if (vn < 0) {
      c.vx -= nx * vn; c.vz -= nz * vn; c.wall = 1; c.wallN = [nx, nz];
      const dir = vt >= 0 ? 1 : -1, d = wrapAngle(Math.atan2(c.tx * dir, c.tz * dir) - c.h);
      c.w += (clamp(d * 5, -3, 3) - c.w) * Math.min(1, 14 * dt);
    }
  }
}
function enterLoop(c, lp, dir, vt) {
  c.loop = { lp, dir, phi: dir > 0 ? 0 : Math.PI * 2, lat: clamp(c.lat - Math.sign(-dir) * LOOP_LANE, -2.6, 2.6), v0: Math.max(34, Math.abs(vt)), v: 0, edge: c.edge };
  c.loop.v = c.loop.v0; c.w = 0; c.air = false; c.tumble = false; c.roll = 0; c.pitch = 0; c.slope = 0;
}
function stepLoop(c, dt, events) {
  const o = c.loop;
  o.v = Math.sqrt(Math.max(300, o.v0 * o.v0 - 2 * 14 * LOOP_R * (1 - Math.cos(o.phi)))); // trade speed for height
  o.phi += (o.dir * o.v * dt) / LOOP_R;
  const done = o.dir > 0 ? o.phi >= Math.PI * 2 : o.phi <= 0;
  o.phi = clamp(o.phi, 0, Math.PI * 2);
  const f = loopFrame(o.lp, o.phi, o.lat);
  c.x = f.x; c.y = f.y; c.z = f.z;
  c.vx = f.fx * o.v * o.dir; c.vz = f.fz * o.v * o.dir; c.vy = f.fy * o.v * o.dir;
  c.h = Math.atan2(o.lp.tx * o.dir, o.lp.tz * o.dir);
  c.edge = o.edge; c.s = o.lp.s; c.slip = 0;
  if (done) {
    c.loop = null; c.loopCool = 1.2; c.loopSide = o.dir; c.y = 0; c.vy = 0;
    c.x += o.lp.tx * o.dir * 0.6; c.z += o.lp.tz * o.dir * 0.6;
    c.vx = o.lp.tx * o.dir * o.v0; c.vz = o.lp.tz * o.dir * o.v0;
    if (events) events.push({ t: 'looped', c });
  }
}

// Oriented-box contact between two cars. Returns closing speed (0 = no contact).
const HIT = { x: 0, z: 0, nx: 0, nz: 0, v: 0 };
export function collide(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, rr = a.hl + b.hl + 0.4;
  if (dx * dx + dz * dz > rr * rr || Math.abs(a.y - b.y) > 1.7) return null;
  const as = Math.sin(a.h), ac = Math.cos(a.h), bs = Math.sin(b.h), bc = Math.cos(b.h);
  let best = 1e9, nx = 0, nz = 0;
  for (let q = 0; q < 4; q++) {
    const ux = q === 0 ? as : q === 1 ? ac : q === 2 ? bs : bc, uz = q === 0 ? ac : q === 1 ? -as : q === 2 ? bc : -bs;
    const ra = a.hl * Math.abs(as * ux + ac * uz) + a.hw * Math.abs(ac * ux - as * uz);
    const rb = b.hl * Math.abs(bs * ux + bc * uz) + b.hw * Math.abs(bc * ux - bs * uz);
    const d = dx * ux + dz * uz, o = ra + rb - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; const g = d < 0 ? -1 : 1; nx = ux * g; nz = uz * g; }
  }
  // Contact point: average of corners of each box that lie inside the other.
  let px = 0, pz = 0, n = 0;
  for (let k = 0; k < 2; k++) {
    const p = k ? b : a, q = k ? a : b, ps = k ? bs : as, pc = k ? bc : ac, qs = k ? as : bs, qc = k ? ac : bc;
    for (let i = -1; i <= 1; i += 2) for (let j = -1; j <= 1; j += 2) {
      const cx = p.x + ps * p.hl * i + pc * p.hw * j, cz = p.z + pc * p.hl * i - ps * p.hw * j;
      const ex = cx - q.x, ez = cz - q.z;
      if (Math.abs(ex * qs + ez * qc) <= q.hl + 0.05 && Math.abs(ex * qc - ez * qs) <= q.hw + 0.05) { px += cx; pz += cz; n++; }
    }
  }
  if (n) { px /= n; pz /= n; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }
  const ima = 1 / a.mass, imb = 1 / b.mass, tot = ima + imb;
  a.x -= (nx * best * ima) / tot; a.z -= (nz * best * ima) / tot;
  b.x += (nx * best * imb) / tot; b.z += (nz * best * imb) / tot;
  const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z;
  const rvx = b.vx + b.w * rbz - a.vx - a.w * raz, rvz = b.vz - b.w * rbx - a.vz + a.w * rax;
  const vn = rvx * nx + rvz * nz;
  HIT.x = px; HIT.z = pz; HIT.nx = nx; HIT.nz = nz; HIT.v = 0;
  if (vn >= 0) return HIT;
  const ia = 1 / (a.inertia * a.mass), ib = 1 / (b.inertia * b.mass);
  const ca = raz * nx - rax * nz, cb = rbz * nx - rbx * nz, k = tot + ca * ca * ia + cb * cb * ib;
  const j = (-(vn < -5 ? 1.28 : 1.05) * vn) / k, tx = -nz, tz = nx, vt = rvx * tx + rvz * tz;
  const jt = clamp(-vt / k, -0.35 * j, 0.35 * j), ix = nx * j + tx * jt, iz = nz * j + tz * jt;
  a.vx -= ix * ima; a.vz -= iz * ima; a.w -= (raz * ix - rax * iz) * ia;
  b.vx += ix * imb; b.vz += iz * imb; b.w += (rbz * ix - rbx * iz) * ib;
  a.w = clamp(a.w, -9, 9); b.w = clamp(b.w, -9, 9);
  HIT.v = -vn;
  return HIT;
}
