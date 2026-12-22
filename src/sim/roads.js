// Streamed road network covering the lower 48.
//
// Two layers share one graph:
//   * real interstates (src/data/usa.json) on an elevated deck
//   * procedural surface streets on a jittered lattice (some links removed ->
//     T-junctions and sweeping bends), a few carrying a hill or a loop-de-loop
// Ramps join them. Everything derives from hash(i, j), so chunks can come and
// go freely and always rebuild identically.
import { hash, clamp, lerp, smooth, hyp, hyp3 } from './rng.js';
import { PIECES, JUNCTIONS, land, urban, interstateDist } from './usa.js';

export const G = 210;          // lattice spacing (m)
export const HWY_Y = 9;        // interstate deck height
export const HALF = { street: 9.5, highway: 12.5, ramp: 7 };
export const LOOP_R = 12;
export const LOOP_LANE = 4.4;  // lateral centre of the loop entry / exit ribbons
export const FUNNEL = [26, 48]; // median wedge around a loop: full, zero
const STEP = 4;
const CELL = 24;

const even = (i, j) => ((i + j) & 1) === 0;
export const key = (cx, cz) => (cx + 16384) * 32768 + (cz + 16384); // fits a small int, so map lookups do not allocate

const surfPos = (i, j) => ({
  x: (i + (hash(i, j, 1) - 0.5) * 0.34) * G,
  z: (j + (hash(i, j, 2) - 0.5) * 0.34) * G,
});
const cache = new Map();
const memo = (k, f) => { let v = cache.get(k); if (v === undefined) { if (cache.size > 20000) cache.clear(); cache.set(k, (v = f())); } return v; };
export const clearRoadCache = () => cache.clear();
const valid = (i, j) => memo(key(i, j) * 4, () => { const p = surfPos(i, j); return land(p.x, p.z) > 0.8; });
const inland = (i, j) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (!valid(i + a, j + b)) return false; return true; };
// Away from the coast a node may lose at most one horizontal and one vertical
// link, so there are no dead ends and the lattice stays connected.
const linkOk = (i, j, di, dj, k) => {
  if (!valid(i, j) || !valid(i + di, j + dj)) return false;
  const a = surfPos(i, j), b = surfPos(i + di, j + dj);
  if (land((a.x + b.x) / 2, (a.z + b.z) / 2) < 0.7) return false;
  if (!even(i, j) || !inland(i, j) || !inland(i + di, j + dj)) return true;
  return hash(i, j, k) >= lerp(0.55, 0.15, urban(a.x, a.z));
};
const hasE = (i, j) => memo(key(i, j) * 4 + 1, () => linkOk(i, j, 1, 0, 11));
const hasS = (i, j) => memo(key(i, j) * 4 + 2, () => linkOk(i, j, 0, 1, 12));

const surfArms = (i, j) => memo(key(i, j) * 4 + 3, () => {
  const th = (hash(i, j, 5) - 0.5) * 0.7, c = Math.cos(th), s = Math.sin(th);
  const d = { E: [c, s], W: [-c, -s], S: [-s, c], N: [s, -c] };
  const has = { E: hasE(i, j), W: hasE(i - 1, j), S: hasS(i, j), N: hasS(i, j - 1) };
  const list = Object.keys(d).filter((k) => has[k]);
  if (list.length === 2) {
    const [a, b] = list.map((k) => d[k]);
    if (Math.abs(a[0] * b[0] + a[1] * b[1]) < 0.5) {
      // A corner: flow one road smoothly into the other.
      const x = a[0] - b[0], z = a[1] - b[1], l = hyp(x, z);
      d[list[0]] = [x / l, z / l];
      d[list[1]] = [-x / l, -z / l];
    }
  }
  return { d, list };
});

// Which lattice chunk streams each interstate piece.
const piecesIn = new Map();
for (const p of PIECES) {
  const k = key(Math.round(p.pts[0][0] / G), Math.round(p.pts[0][1] / G));
  if (!piecesIn.has(k)) piecesIn.set(k, []);
  piecesIn.get(k).push(p);
}

export class RoadNet {
  constructor() {
    this.chunks = new Map();
    this.nodes = new Map();
    this.grid = new Map();
    this.onEdge = null;       // (edge) => void, when an edge streams in
    this.onDropEdge = null;
    this.hit = { /* fractions keep these stored as raw doubles */ inside: false, y: 0.5, edge: null, s: 0.5, lat: 0.5, tx: 0.5, tz: 0.5, nx: 0.5, nz: 0.5, px: 0.5, pz: 0.5, node: null };
  }

  node(id, x, y, z, r) {
    let n = this.nodes.get(id);
    if (!n) { n = { id, x, y, z, r, edges: [], cells: null }; this.nodes.set(id, n); }
    return n;
  }
  surfNode(i, j) {
    const id = `s${i},${j}`;
    const old = this.nodes.get(id);
    if (old) return old;
    const p = surfPos(i, j);
    const n = surfArms(i, j).list.length;
    return this.node(id, p.x, 0, p.z, n === 2 ? HALF.street : n === 1 ? 24 : 17);
  }
  hwyNode(id, pt) {
    const old = this.nodes.get(id);
    if (old) return old;
    const deg = id[0] === 'j' ? JUNCTIONS[+id.slice(1)].deg : 2;
    return this.node(id, pt[0], HWY_Y, pt[1], deg === 2 ? HALF.highway : deg === 1 ? 30 : 23);
  }

  ensure(x, z, radius) {
    const ci = Math.round(x / G), cj = Math.round(z / G);
    for (let i = ci - radius; i <= ci + radius; i++)
      for (let j = cj - radius; j <= cj + radius; j++)
        if (!this.chunks.has(key(i, j))) this.build(i, j);
    for (const [k, c] of this.chunks)
      if (Math.abs(c.i - ci) > radius + 1 || Math.abs(c.j - cj) > radius + 1) this.drop(k, c);
  }

  build(i, j) {
    const chunk = { i, j, edges: [], nodes: [] };
    this.chunks.set(key(i, j), chunk);
    const discs = new Set();
    if (valid(i, j) && surfArms(i, j).list.length) {
      const A = surfArms(i, j).d, n = this.surfNode(i, j);
      discs.add(n);
      if (hasE(i, j)) this.addEdge(chunk, `E${i},${j}`, 'street', n, this.surfNode(i + 1, j), A.E, neg(surfArms(i + 1, j).d.W), this.feature(i, j, 21, 1, 0));
      if (hasS(i, j)) this.addEdge(chunk, `S${i},${j}`, 'street', n, this.surfNode(i, j + 1), A.S, neg(surfArms(i, j + 1).d.N), this.feature(i, j, 22, 0, 1));
    }
    for (const p of piecesIn.get(key(i, j)) || []) {
      const a = this.hwyNode(p.a, p.pts[0]), b = this.hwyNode(p.b, p.pts[p.pts.length - 1]);
      discs.add(a); discs.add(b);
      const e = this.addCurve(chunk, p.id, 'highway', a, b, p.pts, null);
      e.route = p.name;
      this.addRamps(chunk, p, a, e);
    }
    for (const nd of discs) if (!nd.cells) { chunk.nodes.push(nd); this.insertDisc(nd); }
    if (this.onEdge) for (const e of chunk.edges) this.onEdge(e);
  }

  // Join an interstate piece to a nearby street corner when the geometry works.
  addRamps(chunk, p, h, e) {
    if (p.k === 0) return; // junction plazas are busy enough
    const L = p.link, K = p.k, cap = hash(L, K, 32) < 0.9 ? (hash(L, K, 33) < 0.4 ? 2 : 1) : 0;
    if (!cap) return;
    const ci = Math.round(h.x / G), cj = Math.round(h.z / G), t = [e.tx[0], e.tz[0]], found = [];
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      if (!valid(i, j)) continue;
      const arms = surfArms(i, j), s = surfPos(i, j), dx = s.x - h.x, dz = s.z - h.z, l = hyp(dx, dz);
      if (l < 80 || l > 205 || arms.list.length < 2) continue;
      const u = [dx / l, dz / l], c = u[0] * t[0] + u[1] * t[1];
      if (Math.abs(c) > 0.95) continue;
      if (arms.list.some((q) => -(arms.d[q][0] * u[0] + arms.d[q][1] * u[1]) > 0.88)) continue;
      let ok = true;
      for (const f of [0.45, 0.65, 0.85, 1]) if (interstateDist(h.x + dx * f, h.z + dz * f, 40) < 24) ok = false;
      if (ok) found.push({ i, j, u, c, r: hash(i, j, 34 + K), side: Math.sign(u[0] * -t[1] + u[1] * t[0]) });
    }
    found.sort((a, b) => a.r - b.r);
    const used = new Set();
    for (const f of found) {
      if (used.size >= cap || used.has(f.side)) continue;
      used.add(f.side);
      const sg = Math.sign(f.c) || 1;
      this.addEdge(chunk, `R${p.id},${f.i},${f.j}`, 'ramp', h, this.surfNode(f.i, f.j), norm(t[0] * sg * 0.75 + f.u[0] * 0.9, t[1] * sg * 0.75 + f.u[1] * 0.9), f.u);
    }
  }

  feature(i, j, k, di, dj) {
    const h = hash(i, j, k);
    if (h >= 0.32) return null;
    const a = surfPos(i, j), b = surfPos(i + di, j + dj);
    if (interstateDist((a.x + b.x) / 2, (a.z + b.z) / 2, 125) < 120) return null;
    return h < 0.13 ? 'loop' : 'hill';
  }

  addEdge(chunk, id, type, a, b, ta, tb, feature = null) {
    const D = hyp(b.x - a.x, b.z - a.z) * (type === 'ramp' ? 0.9 : 1.05);
    const N = 64, pts = [];
    for (let q = 0; q <= N; q++) {
      const t = q / N, t2 = t * t, t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
      pts.push([h0 * a.x + h1 * ta[0] * D + h2 * b.x + h3 * tb[0] * D, h0 * a.z + h1 * ta[1] * D + h2 * b.z + h3 * tb[1] * D]);
    }
    return this.addCurve(chunk, id, type, a, b, pts, feature);
  }
  addCurve(chunk, id, type, a, b, pts, feature) {
    const N = pts.length - 1, fx = pts.map((p) => p[0]), fz = pts.map((p) => p[1]), fs = [0];
    for (let q = 1; q <= N; q++) fs.push(fs[q - 1] + hyp(fx[q] - fx[q - 1], fz[q] - fz[q - 1]));
    const len = fs[N], n = Math.max(2, Math.round(len / STEP)), ds = len / n;
    const e = {
      id, type, a, b, len, n, ds, hw: HALF[type], feature, loop: null, dead: false, route: '',
      x: new Float64Array(n + 1), y: new Float64Array(n + 1), z: new Float64Array(n + 1),
      tx: new Float64Array(n + 1), tz: new Float64Array(n + 1), cells: [], chunk,
    };
    for (let q = 0, w = 0; q <= n; q++) {
      const s = q * ds;
      while (w < N - 1 && fs[w + 1] < s) w++;
      const u = clamp((s - fs[w]) / (fs[w + 1] - fs[w]), 0, 1);
      e.x[q] = lerp(fx[w], fx[w + 1], u);
      e.z[q] = lerp(fz[w], fz[w + 1], u);
      const v = s / len;
      if (type === 'ramp') e.y[q] = lerp(a.y, b.y, smooth(0.2, 0.9, v));
      else if (feature === 'hill') { const c = clamp((s - (len / 2 - 45)) / 90, 0, 1); e.y[q] = 6.5 * Math.sin(Math.PI * c) ** 2; }
      else e.y[q] = a.y;
    }
    for (let q = 0; q <= n; q++) {
      const p = Math.max(0, q - 1), r = Math.min(n, q + 1);
      const dx = e.x[r] - e.x[p], dz = e.z[r] - e.z[p], l = hyp(dx, dz);
      e.tx[q] = dx / l; e.tz[q] = dz / l;
    }
    if (feature === 'loop') {
      const k = n >> 1;
      e.loop = { s: k * ds, k, x: e.x[k], z: e.z[k], tx: e.tx[k], tz: e.tz[k] };
    }
    a.edges.push(e); b.edges.push(e);
    chunk.edges.push(e);
    for (let q = 0; q < n; q++) {
      const pad = e.hw + 1;
      this.cellsFor(Math.min(e.x[q], e.x[q + 1]) - pad, Math.max(e.x[q], e.x[q + 1]) + pad,
        Math.min(e.z[q], e.z[q + 1]) - pad, Math.max(e.z[q], e.z[q + 1]) + pad, { e, k: q, node: null }, e.cells);
    }
    return e;
  }
  insertDisc(nd) {
    if (nd.cells) return;
    nd.cells = [];
    this.cellsFor(nd.x - nd.r, nd.x + nd.r, nd.z - nd.r, nd.z + nd.r, { e: null, k: 0, node: nd }, nd.cells);
  }
  cellsFor(x0, x1, z0, z1, item, rec) {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz);
        let c = this.grid.get(k);
        if (!c) this.grid.set(k, (c = []));
        c.push(item);
        rec.push([k, item]);
      }
  }
  uncell(rec) {
    for (const [k, item] of rec) {
      const c = this.grid.get(k);
      if (!c) continue;
      const q = c.indexOf(item);
      if (q >= 0) { c[q] = c[c.length - 1]; c.pop(); }
      if (!c.length) this.grid.delete(k);
    }
  }
  drop(k, chunk) {
    this.chunks.delete(k);
    for (const e of chunk.edges) {
      e.dead = true;
      this.uncell(e.cells);
      for (const n of [e.a, e.b]) { n.edges.splice(n.edges.indexOf(e), 1); this.reap(n); }
      if (this.onDropEdge) this.onDropEdge(e);
    }
    for (const n of chunk.nodes) { if (n.cells) this.uncell(n.cells); n.cells = null; this.reap(n); }
  }
  reap(n) { if (!n.edges.length && !n.cells) this.nodes.delete(n.id); }

  // Which piece of road is under (x, z) near height y? Fills and returns
  // this.hit. If outside, nx/nz points outward from the closest road border and
  // px/pz is the nearest legal position.
  probe(x, z, y, r = 0, air = false) {
    const H = this.hit, c = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    H.inside = false; H.edge = null; H.node = null; H.y = -1e9;
    let best = 1e9, frac = 1e9, found = false;
    if (!c) return H;
    const lo = y - (air ? 7.5 : 1.8), hi = y + 1.4;
    for (let q = 0; q < c.length; q++) {
      const it = c[q];
      if (it.node) {
        const n = it.node;
        if (n.y < lo || n.y > hi) continue;
        const dx = x - n.x, dz = z - n.z, d = hyp(dx, dz), pen = d - (n.r - r);
        if (pen <= 0) {
          H.inside = true; H.node = n;
          if (n.y > H.y) H.y = n.y;
        } else if (!H.inside && pen < best) {
          best = pen; found = true;
          H.nx = dx / d; H.nz = dz / d; H.px = x - H.nx * pen; H.pz = z - H.nz * pen;
        }
        continue;
      }
      const e = it.e, k = it.k;
      const ax = e.x[k], az = e.z[k], bx = e.x[k + 1] - ax, bz = e.z[k + 1] - az;
      const t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0, 1);
      const sy = e.y[k] + (e.y[k + 1] - e.y[k]) * t;
      if (sy < lo || sy > hi) continue;
      const dx = x - (ax + bx * t), dz = z - (az + bz * t), d = hyp(dx, dz), pen = d - (e.hw - r);
      if (pen <= 0) {
        H.inside = true;
        if (sy > H.y) H.y = sy;
        const f = d / e.hw;
        if (f < frac) {
          frac = f; H.edge = e; H.s = (k + t) * e.ds;
          H.tx = e.tx[k]; H.tz = e.tz[k];
          H.lat = dx * -H.tz + dz * H.tx;
        }
      } else if (!H.inside && pen < best) {
        best = pen; found = true;
        H.nx = dx / d; H.nz = dz / d; H.px = x - H.nx * pen; H.pz = z - H.nz * pen;
      }
    }
    H.found = found || H.inside;
    return H;
  }

  // Signed clearance from the nearest road border, ignoring height.
  clearance(x, z, reach = 60) {
    let best = reach;
    const R = Math.ceil(reach / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = cx - R; i <= cx + R; i++) for (let j = cz - R; j <= cz + R; j++) {
      const c = this.grid.get(key(i, j));
      if (!c) continue;
      for (const it of c) {
        const a = it.node ? it.node.x : it.e.x[it.k], b = it.node ? it.node.z : it.e.z[it.k];
        const d = hyp(x - a, z - b) - (it.node ? it.node.r : it.e.hw);
        if (d < best) best = d;
      }
    }
    return best;
  }

  // Is this border point swallowed by some other road at a similar height?
  covered(x, z, y, self, inset = 0.4) {
    const c = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!c) return false;
    for (const it of c) {
      if (it.node) {
        if (it.node !== self && Math.abs(it.node.y - y) < 2 && hyp(x - it.node.x, z - it.node.z) < it.node.r - inset) return true;
        continue;
      }
      const e = it.e, k = it.k;
      if (e === self) continue;
      const ax = e.x[k], az = e.z[k], bx = e.x[k + 1] - ax, bz = e.z[k + 1] - az;
      const t = clamp(((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz), 0, 1);
      if (Math.abs(e.y[k] + (e.y[k + 1] - e.y[k]) * t - y) > 2) continue;
      if (hyp(x - ax - bx * t, z - az - bz * t) < e.hw - inset) return true;
    }
    return false;
  }

  sample(e, s, lat = 0) {
    const f = clamp(s / e.ds, 0, e.n - 1e-6), k = f | 0, u = f - k;
    const tx = lerp(e.tx[k], e.tx[k + 1], u), tz = lerp(e.tz[k], e.tz[k + 1], u);
    return {
      x: lerp(e.x[k], e.x[k + 1], u) - tz * lat, z: lerp(e.z[k], e.z[k + 1], u) + tx * lat,
      y: lerp(e.y[k], e.y[k + 1], u), tx, tz, edge: e, s, dir: 1,
    };
  }

  // Travel `dist` metres along the network from (e, s) heading `dir`.
  walk(e, s, dir, dist, next, lat = 0) {
    for (let hop = 0; hop < 6; hop++) {
      const left = dir > 0 ? e.len - s : s;
      if (dist <= left) break;
      const node = dir > 0 ? e.b : e.a, ne = next(node, e);
      if (!ne) { dist = left; break; }
      dist -= left; e = ne;
      dir = ne.a === node ? 1 : -1;
      s = dir > 0 ? 0 : ne.len;
    }
    const p = this.sample(e, s + dir * dist, lat * dir);
    p.dir = dir;
    return p;
  }

  // The exit that keeps you going straightest.
  straightest(node, from) {
    const d = armDir(from, node);
    let best = null, bd = 2;
    for (const e of node.edges) {
      if (e === from) continue;
      const o = armDir(e, node), dot = d[0] * o[0] + d[1] * o[1];
      if (dot < bd) { bd = dot; best = e; }
    }
    return best;
  }

  // Dijkstra outward from a car: dist / next-edge tables cops use to navigate.
  flow(e, s) {
    const dist = new Map(), next = new Map(), open = [];
    const push = (n, d, via) => { if (d < (dist.get(n) ?? 1e9)) { dist.set(n, d); next.set(n, via); open.push(n); } };
    push(e.a, s, e); push(e.b, e.len - s, e);
    while (open.length) {
      let bi = 0;
      for (let q = 1; q < open.length; q++) if (dist.get(open[q]) < dist.get(open[bi])) bi = q;
      const n = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      const d = dist.get(n);
      if (d > 900) continue;
      for (const x of n.edges) push(x.a === n ? x.b : x.a, d + x.len, x);
    }
    return { dist, next };
  }
}

// Unit direction leaving `node` along edge e.
export function armDir(e, node) {
  return e.a === node ? [e.tx[0], e.tz[0]] : [-e.tx[e.n], -e.tz[e.n]];
}
const neg = (v) => [-v[0], -v[1]];
const norm = (x, z) => { const l = hyp(x, z); return [x / l, z / l]; };

// Position / orientation frame on a loop-de-loop. phi: 0 -> 2*PI.
export function loopFrame(loop, phi, lat) {
  const { tx, tz } = loop, nx = -tz, nz = tx;
  const L = -LOOP_LANE + (2 * LOOP_LANE * phi) / (Math.PI * 2) + lat;
  const f = Math.sin(phi) * LOOP_R;
  return {
    x: loop.x + tx * f + nx * L, y: LOOP_R * (1 - Math.cos(phi)), z: loop.z + tz * f + nz * L,
    fx: tx * Math.cos(phi), fy: Math.sin(phi), fz: tz * Math.cos(phi),
    ux: -tx * Math.sin(phi), uy: Math.cos(phi), uz: -tz * Math.sin(phi),
  };
}
