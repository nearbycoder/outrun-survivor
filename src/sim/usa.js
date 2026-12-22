// Geography queries over the compact USA map (see tools/build-map.mjs).
import data from '../data/usa.json' with { type: 'json' };
import { clamp, hash, noise2 } from './rng.js';

export const usa = data;
const ABBR = { Alabama: 'AL', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY' };
const BIOME = {};
for (const [b, list] of Object.entries({
  desert: 'NV AZ NM UT CA', mountain: 'CO WY ID MT', plains: 'KS NE OK SD ND TX IA', pine: 'WA OR ME NH VT MN WI MI',
  green: 'MO AR IL IN OH KY TN WV VA PA NY CT MA RI NJ DE MD DC NC', south: 'FL LA MS AL GA SC',
})) for (const s of list.split(' ')) BIOME[s] = b;

export const STATES = data.states.map(([name]) => ({ name, abbr: ABBR[name], biome: BIOME[ABBR[name]] }));

// ---- state raster -------------------------------------------------------
const CELL = 80, X0 = -25000, Z0 = -16500, W = 620, H = 410;
const raster = new Int8Array(W * H).fill(-1);
{
  const arc = (i) => {
    const a = data.arcs[i < 0 ? ~i : i], p = [];
    for (let q = 0; q < a.length; q += 2) p.push([a[q], a[q + 1]]);
    return i < 0 ? p.reverse() : p;
  };
  data.states.forEach(([, rings], si) => {
    const segs = [];
    let zmin = 1e9, zmax = -1e9;
    for (const ring of rings) {
      const pts = ring.flatMap((i) => arc(i));
      for (let q = 0; q < pts.length; q++) {
        const a = pts[q], b = pts[(q + 1) % pts.length];
        if (a[1] !== b[1]) segs.push(a[1] < b[1] ? [a, b] : [b, a]);
        zmin = Math.min(zmin, a[1]); zmax = Math.max(zmax, a[1]);
      }
    }
    for (let r = Math.max(0, Math.floor((zmin - Z0) / CELL)); r < Math.min(H, Math.ceil((zmax - Z0) / CELL)); r++) {
      const z = Z0 + (r + 0.5) * CELL, xs = [];
      for (const [a, b] of segs) if (a[1] <= z && b[1] > z) xs.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      xs.sort((p, q) => p - q);
      for (let q = 0; q + 1 < xs.length; q += 2)
        for (let c = Math.max(0, Math.ceil((xs[q] - X0) / CELL - 0.5)); c <= Math.min(W - 1, Math.floor((xs[q + 1] - X0) / CELL - 0.5)); c++)
          raster[r * W + c] = si;
    }
  });
}
const cellAt = (c, r) => (c < 0 || r < 0 || c >= W || r >= H ? -1 : raster[r * W + c]);
export const stateAt = (x, z) => cellAt(Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL));

// 0 = open water / abroad, 1 = well inland. Bilinear, so coastlines are smooth.
export function land(x, z) {
  const u = (x - X0) / CELL - 0.5, v = (z - Z0) / CELL - 0.5, c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r;
  const L = (i, j) => (cellAt(i, j) >= 0 ? 1 : 0);
  return (L(c, r) * (1 - a) + L(c + 1, r) * a) * (1 - b) + (L(c, r + 1) * (1 - a) + L(c + 1, r + 1) * a) * b;
}
// Biome with ragged borders so state lines are not visible as colour seams.
export function biomeAt(x, z) {
  const s = stateAt(x + (noise2(x / 170, z / 170, 71) - 0.5) * 420, z + (noise2(x / 170, z / 170, 72) - 0.5) * 420);
  const t = s < 0 ? stateAt(x, z) : s;
  if (t < 0) return 'green';
  // California is palms near the ocean and desert behind the ranges.
  if (STATES[t].abbr === 'CA' && (stateAt(x - 900, z + 500) < 0 || stateAt(x, z + 900) < 0 || z < -2500)) return z < -4000 ? 'pine' : 'south';
  return STATES[t].biome;
}

// ---- cities -------------------------------------------------------------
export const CITIES = data.cities.map(([name, st, x, z, size]) => ({ name, st, x, z, size, r: 260 + size * 175 }));
export function cityAt(x, z) {
  let best = null, bf = 1;
  for (const c of CITIES) {
    const dx = x - c.x, dz = z - c.z;
    if (Math.abs(dx) > c.r || Math.abs(dz) > c.r) continue;
    const f = Math.hypot(dx, dz) / c.r;
    if (f < bf) { bf = f; best = c; }
  }
  return best ? { city: best, u: 1 - bf } : null;
}
export const urban = (x, z) => { const c = cityAt(x, z); return c ? clamp(c.u * 1.6, 0, 1) : 0; };

// ---- interstates --------------------------------------------------------
// Smooth each link and cut it into ~200 m pieces the road network can stream.
export const PIECES = [];
const GSTEP = 4, PIECE = 200;
export const JUNCTIONS = data.nodes.map(([x, z]) => ({ x, z, deg: 0 }));
const near = new Map();
const NB = 60, nk = (x, z) => Math.floor(x / NB) * 100003 + Math.floor(z / NB);
data.links.forEach(([a, b, name, flat], li) => {
  JUNCTIONS[a].deg++; JUNCTIONS[b].deg++;
  let p = [];
  for (let q = 0; q < flat.length; q += 2) p.push([flat[q], flat[q + 1]]);
  for (let it = 0; it < 4; it++) {
    const o = [p[0]];
    for (let q = 0; q < p.length - 1; q++) {
      const [s, e] = [p[q], p[q + 1]];
      if (q) o.push([s[0] * 0.75 + e[0] * 0.25, s[1] * 0.75 + e[1] * 0.25]);
      if (q < p.length - 2) o.push([s[0] * 0.25 + e[0] * 0.75, s[1] * 0.25 + e[1] * 0.75]);
    }
    o.push(p[p.length - 1]);
    p = o;
  }
  const cum = [0];
  for (let q = 1; q < p.length; q++) cum.push(cum[q - 1] + Math.hypot(p[q][0] - p[q - 1][0], p[q][1] - p[q - 1][1]));
  const len = cum[cum.length - 1], count = Math.max(1, Math.round(len / PIECE));
  let w = 0;
  const at = (s) => {
    while (w < p.length - 2 && cum[w + 1] < s) w++;
    while (w > 0 && cum[w] > s) w--;
    const u = clamp((s - cum[w]) / (cum[w + 1] - cum[w] || 1), 0, 1);
    return [p[w][0] + (p[w + 1][0] - p[w][0]) * u, p[w][1] + (p[w + 1][1] - p[w][1]) * u];
  };
  for (let k = 0; k < count; k++) {
    const s0 = (len * k) / count, s1 = (len * (k + 1)) / count, n = Math.max(2, Math.round((s1 - s0) / GSTEP)), pts = [];
    for (let q = 0; q <= n; q++) {
      const pt = at(s0 + ((s1 - s0) * q) / n);
      pts.push(pt);
      const kk = nk(pt[0], pt[1]);
      if (!near.has(kk)) near.set(kk, []);
      near.get(kk).push(pt[0], pt[1]);
    }
    PIECES.push({
      id: `I${li}:${k}`, name, pts, link: li, k,
      a: k === 0 ? `j${a}` : `i${li}:${k}`, b: k === count - 1 ? `j${b}` : `i${li}:${k + 1}`,
    });
  }
});
export function interstateDist(x, z, reach = 120) {
  let best = reach;
  const R = Math.ceil(reach / NB);
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const c = near.get(nk(x + i * NB, z + j * NB));
    if (c) for (let q = 0; q < c.length; q += 2) { const d = Math.hypot(c[q] - x, c[q + 1] - z); if (d < best) best = d; }
  }
  return best;
}
export const cityRand = (c, k) => hash(Math.round(c.x), Math.round(c.z), k);
