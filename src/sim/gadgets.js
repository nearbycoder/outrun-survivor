import { trapStats } from './upgrades.js';
import { clamp } from './rng.js';

// Traps work on cops who are in the chase. Ones left behind do not farm points off screen.
const inPlay = (c) => c.kind !== 'cop' || c.dead || c.hot > 0 || c.pd < 48;
const within = (g, c, r) => { const dx = c.x - g.x, dz = c.z - g.z; return Math.abs(c.y - g.y) < 3 && dx * dx + dz * dz < r * r; };

export function fireTraps(w, dt) {
  const P = w.player;
  for (const id of Object.keys(w.traps)) {
    const t = w.traps[id];
    t.cd -= dt;
    if (t.burst) { t.burst.t -= dt; if (t.burst.t <= 0) { t.burst.n--; DROP[id](w, t.st, t.burst.i++); t.burst.t = t.burst.gap; if (t.burst.n <= 0) t.burst = null; } }
    if (t.cd > 0 || P.loop || P.air) continue;
    // Hold fire until there is someone to use it on.
    const need = { emp: t.st.r * 0.8, horn: t.st.r, cable: t.st.r }[id] || 75;
    const near = w.cops.filter((c) => !c.dead && !c.parked && Math.hypot(c.x - P.x, c.z - P.z) < need).length;
    if (near < (id === 'cable' ? 2 : 1)) { t.cd = 0.15; continue; }
    t.cd = t.st.cd * P.cdMul;
    const area = P.areaMul, st = { ...t.st };
    if (st.r) st.r *= area; if (st.w) st.w *= area;
    t.max = t.cd;
    if (FIRE[id]) FIRE[id](w, st);
    else { t.st2 = st; const n = id === 'smoke' ? Math.ceil(st.dur / 0.14) : st.n || 1, gap = id === 'smoke' ? 0.14 : id === 'barrel' ? 0.22 : 0.17; DROP[id](w, st, 0); if (n > 1) t.burst = { n: n - 1, i: 1, t: gap, gap }; }
    w.events.push({ t: 'trap', id, x: P.x, y: P.y, z: P.z, r: st.r });
  }
}
const tail = (P, back = 3.6, side = 0) => ({ x: P.x - Math.sin(P.h) * back + Math.cos(P.h) * side, y: P.surface, z: P.z - Math.cos(P.h) * back - Math.sin(P.h) * side, h: P.h });
const add = (w, g) => { g.t = 0; w.gadgets.push(g); return g; };

const DROP = {
  oil: (w, st) => { const area = w.player.areaMul; add(w, { type: 'oil', ...tail(w.player), r: st.r * (st.r > 0 ? 1 : area), life: st.life, seen: new Set() }); },
  smoke: (w, st) => add(w, { type: 'smoke', ...tail(w.player, 3.2, (w.rand() - 0.5) * 3), r: st.r, life: st.life }),
  barrel: (w, st, i) => { const p = tail(w.player, 3.4, (w.rand() - 0.5) * 3), P = w.player; add(w, { type: 'barrel', ...p, r: st.r, f: st.f, fuse: 0.75 + i * 0.05, vx: P.vx * 0.5 + (w.rand() - 0.5) * 9, vz: P.vz * 0.5 + (w.rand() - 0.5) * 9, life: 9 }); },
  spikes: (w, st) => add(w, { type: 'spikes', ...tail(w.player, 4), w: st.w, life: st.life, dur: st.dur, seen: new Set() }),
  decoy: (w, st, i) => { const p = tail(w.player, 4, i ? (w.rand() - 0.5) * 8 : 0); add(w, { type: 'decoy', ...p, r: st.r, life: st.life }); },
};
const FIRE = {
  emp: (w, st) => { for (const c of w.cops) if (within(w.player, c, st.r)) { c.stall = Math.max(c.stall, st.dur * (c.type === 'boss' ? 0.4 : 1)); c.wind = 0; } },
  magnet: (w, st) => add(w, { type: 'magnet', ...tail(w.player, 5), r: st.r, f: st.f, life: st.life }),
  horn: (w, st) => {
    const P = w.player;
    for (const c of w.cops) if (within(P, c, st.r + c.hl)) {
      const dx = c.x - P.x, dz = c.z - P.z, d = Math.hypot(dx, dz) || 1, sd = dx * Math.cos(P.h) - dz * Math.sin(P.h), k = st.f / Math.sqrt(c.mass), g = Math.sign(sd) || 1;
      c.vx += (Math.cos(P.h) * g * 0.85 + (dx / d) * 0.35) * k; c.vz += (-Math.sin(P.h) * g * 0.85 + (dz / d) * 0.35) * k;
      c.w += g * (1.5 + w.rand() * 2); c.spin = Math.max(c.spin, 0.8); c.wind = 0; c.lunge = 0;
    }
  },
  cable: (w, st) => {
    const P = w.player, pool = w.cops.filter((c) => !c.dead && c.grab <= 0 && within(P, c, st.r));
    for (let q = 0; q < st.n && pool.length > 1; q++) {
      const a = pool.splice((w.rand() * pool.length) | 0, 1)[0];
      let bi = 0, bd = 1e9;
      pool.forEach((c, i) => { const d = Math.hypot(c.x - a.x, c.z - a.z) + Math.abs(c.y - a.y) * 20; if (d < bd) { bd = d; bi = i; } });
      if (bd > 45) continue;
      const b = pool.splice(bi, 1)[0];
      a.grab = b.grab = 1.5;
      add(w, { type: 'cable', x: a.x, y: a.y, z: a.z, a, b, life: 1.5 });
    }
  },
};

export function blast(w, x, y, z, r, f, hurt = 0) {
  w.events.push({ t: 'boom', x, y, z, r });
  for (const c of [...w.cops, ...w.traffic]) {
    const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz);
    if (d > r + c.hl || Math.abs(c.y - y) > 5 || c.loop || !inPlay(c)) continue;
    const k = (f * clamp(1.25 - d / (r + 2), 0.35, 1)) / Math.sqrt(c.mass), u = d > 0.3 ? [dx / d, dz / d] : [1, 0];
    c.vx += u[0] * k; c.vz += u[1] * k; c.vy = Math.max(c.vy, k * 0.42); c.air = true; c.w += (w.rand() - 0.5) * 9; c.rollV += (w.rand() - 0.5) * k * 0.35;
    c.launched = 1.5; c.wind = 0; c.parked = false; c.spin = Math.max(c.spin || 0, 1.3);
  }
  if (hurt) {
    const P = w.player, d = Math.hypot(P.x - x, P.z - z);
    if (d < r && Math.abs(P.y - y) < 4 && !P.loop) { w.hurt(hurt * (1.2 - d / r), 'bomb'); const k = 9 * (1 - d / r); P.vx += ((P.x - x) / (d || 1)) * k; P.vz += ((P.z - z) / (d || 1)) * k; }
  }
}

export function updateGadgets(w, dt) {
  const G = w.gadgets;
  for (let q = G.length - 1; q >= 0; q--) {
    const g = G[q];
    g.t += dt;
    let gone = g.t > g.life;
    if (g.type === 'oil') {
      for (const c of w.cops) if (inPlay(c) && !c.dead && !c.air && !c.loop && !g.seen.has(c) && within(g, c, g.r)) {
        g.seen.add(c); c.wind = 0;
        if (c.type === 'boss') { c.spin = 0.5; continue; }
        c.spin = 1.7; c.w = (w.rand() < 0.5 ? -1 : 1) * (3.5 + w.rand() * 3); w.events.push({ t: 'spin', c });
      }
    } else if (g.type === 'spikes') {
      const s = Math.sin(g.h), k = Math.cos(g.h);
      for (const c of w.cops) if (inPlay(c) && !c.dead && !c.air && !c.loop && !g.seen.has(c) && Math.abs(c.y - g.y) < 2) {
        const dx = c.x - g.x, dz = c.z - g.z;
        if (Math.abs(dx * s + dz * k) < 2.2 && Math.abs(dx * k - dz * s) < g.w + 0.8) { g.seen.add(c); c.tires = g.dur; c.w += (w.rand() - 0.5) * 5; w.events.push({ t: 'pop', c }); }
      }
    } else if (g.type === 'smoke') {
      const r = g.r * Math.min(1, 0.4 + g.t * 2);
      if (g.t < g.life * 0.85) for (const c of w.cops) if (inPlay(c) && !c.dead && within(g, c, r)) { c.blind = Math.max(c.blind, 1.1); c.wind = 0; }
    } else if (g.type === 'barrel') {
      const f = Math.exp(-1.2 * dt);
      g.x += g.vx * dt; g.z += g.vz * dt; g.vx *= f; g.vz *= f;
      const H = w.net.probe(g.x, g.z, g.y, 0.6);
      if (!H.inside && H.found) { g.x = H.px; g.z = H.pz; g.vx *= -0.4; g.vz *= -0.4; } else if (H.inside) g.y = H.y;
      let hit = g.t > 3.2;
      if (g.t > g.fuse) for (const c of w.cops) if (inPlay(c) && !c.dead && within(g, c, g.r * 0.45)) hit = true;
      if (hit) { gone = true; blast(w, g.x, g.y, g.z, g.r, g.f); }
    } else if (g.type === 'magnet') {
      for (const c of w.cops) if (inPlay(c) && !c.loop && within(g, c, g.r)) {
        const dx = g.x - c.x, dz = g.z - c.z, d = Math.max(2.5, Math.hypot(dx, dz)), k = g.f * (c.type === 'boss' ? 0.3 : 1);
        c.vx += (dx / d) * k * dt - c.vx * 1.7 * dt; c.vz += (dz / d) * k * dt - c.vz * 1.7 * dt; c.grab = 0.3; c.wind = 0;
      }
    } else if (g.type === 'cable') {
      const { a, b } = g, dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, k = 62 * dt;
      if (a.dead || b.dead || d > 70) gone = true;
      else {
        const m = a.mass + b.mass;
        a.vx += (dx / d) * k * (b.mass / m) * 2; a.vz += (dz / d) * k * (b.mass / m) * 2; b.vx -= (dx / d) * k * (a.mass / m) * 2; b.vz -= (dz / d) * k * (a.mass / m) * 2;
        a.grab = b.grab = 0.4; g.x = a.x; g.z = a.z;
      }
    }
    if (gone) { G[q] = G[G.length - 1]; G.pop(); }
  }
}
export { trapStats };
