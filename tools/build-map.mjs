// Builds src/data/usa.json, the game's map of the lower 48.
//
//   node tools/build-map.mjs <ne_10m_roads.geojson> <states-10m.json>
//
// Sources (both public domain data):
//   https://github.com/nvkelso/natural-earth-vector  geojson/ne_10m_roads.geojson
//   https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/states-10m.json (US Census Bureau)
//
// Units are game metres: Albers equal-area projection at 1:100. +x east, +z south.
import fs from 'node:fs';
import { CITIES } from './cities.mjs';

const [, , roadsPath, statesPath] = process.argv;
const SCALE = 1 / 100, R = 6371000, rad = Math.PI / 180;
const p1 = 29.5 * rad, p2 = 45.5 * rad, p0 = 38 * rad, l0 = -96 * rad;
const n = (Math.sin(p1) + Math.sin(p2)) / 2, C = Math.cos(p1) ** 2 + 2 * n * Math.sin(p1);
const rho = (p) => Math.sqrt(C - 2 * n * Math.sin(p)) / n;
const project = ([lon, lat]) => {
  const r = rho(lat * rad), t = n * (lon * rad - l0);
  return [r * Math.sin(t) * R * SCALE, -(rho(p0) - r * Math.cos(t)) * R * SCALE];
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]], L = dist(a, b);
  let far = 0, fi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = L < 1e-6 ? dist(a, p) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L;
    if (d > far) { far = d; fi = i; }
  }
  if (far <= tol) return [a, b];
  return simplify(pts.slice(0, fi + 1), tol).slice(0, -1).concat(simplify(pts.slice(fi), tol));
}

// ---- interstates ---------------------------------------------------------
const lines = [];
for (const f of JSON.parse(fs.readFileSync(roadsPath)).features) {
  const p = f.properties;
  if (p.sov_a3 !== 'USA' || p.level !== 'Interstate' || !/^\d{1,2}[EW]?$/.test(p.name || '')) continue;
  const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const c of parts) {
    if (c[0][0] < -126 || c[0][1] < 24 || c[0][1] > 50) continue; // Alaska, Hawaii
    lines.push({ name: p.name, pts: c.map(project) });
  }
}
// Resample every line and cluster nearby samples: this both plants junctions
// where routes cross and fuses routes that share a road.
const CL = 55, nodes = [], bins = new Map(), adj = [];
const bin = (x, z) => `${Math.floor(x / CL)},${Math.floor(z / CL)}`;
function cluster(p) {
  let best = -1, bd = CL;
  const bx = Math.floor(p[0] / CL), bz = Math.floor(p[1] / CL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
    for (const q of bins.get(`${bx + i},${bz + j}`) || []) { const d = dist(nodes[q], p); if (d < bd) { bd = d; best = q; } }
  if (best >= 0) return best;
  nodes.push([p[0], p[1]]); adj.push(new Map());
  const k = bin(p[0], p[1]);
  if (!bins.has(k)) bins.set(k, []);
  bins.get(k).push(nodes.length - 1);
  return nodes.length - 1;
}
const link = (a, b, name) => { if (a !== b) { if (!adj[a].has(b)) adj[a].set(b, name); if (!adj[b].has(a)) adj[b].set(a, name); } };
for (const l of lines) {
  let prev = cluster(l.pts[0]);
  for (let i = 1; i < l.pts.length; i++) {
    const [a, b] = [l.pts[i - 1], l.pts[i]], k = Math.max(1, Math.ceil(dist(a, b) / 18));
    for (let q = 1; q <= k; q++) {
      const c = cluster([a[0] + ((b[0] - a[0]) * q) / k, a[1] + ((b[1] - a[1]) * q) / k]);
      link(prev, c, l.name); prev = c;
    }
  }
}
// Drop the long side of tiny triangles left by clustering.
for (let a = 0; a < nodes.length; a++) for (const b of [...adj[a].keys()]) for (const c of [...adj[a].keys()])
  if (b !== c && adj[b].has(c) && adj[a].has(b) && adj[a].has(c)) {
    const [x, y] = [[a, b], [b, c], [a, c]].sort((p, q) => dist(nodes[q[0]], nodes[q[1]]) - dist(nodes[p[0]], nodes[p[1]]))[0];
    adj[x].delete(y); adj[y].delete(x);
  }

// Bridge gaps in the source data: join loose ends to whatever is just ahead.
for (let a = 0; a < nodes.length; a++) {
  if (adj[a].size !== 1) continue;
  const own = new Set([a]);
  let ring = [a];
  for (let h = 0; h < 14; h++) { ring = ring.flatMap((q) => [...adj[q].keys()].filter((r) => !own.has(r))); ring.forEach((q) => own.add(q)); }
  let best = -1, bd = 190;
  for (let b = 0; b < nodes.length; b++) if (!own.has(b) && adj[b].size) { const d = dist(nodes[a], nodes[b]); if (d < bd) { bd = d; best = b; } }
  if (best >= 0) link(a, best, [...adj[a].values()][0]);
}

let chains = [];
function contract() {
  chains = [];
  const seen = new Set();
  for (let a = 0; a < nodes.length; a++) {
    if (!adj[a].size || adj[a].size === 2) continue;
    for (const first of adj[a].keys()) {
      if (seen.has(`${a}>${first}`)) continue;
      const path = [a, first], names = {};
      let p = a, c = first;
      const vote = (x, y) => { const m = adj[x].get(y); names[m] = (names[m] || 0) + 1; };
      vote(a, first);
      while (adj[c].size === 2) { const nx = [...adj[c].keys()].find((q) => q !== p); vote(c, nx); p = c; c = nx; path.push(c); }
      seen.add(`${a}>${first}`); seen.add(`${c}>${p}`);
      const len = path.reduce((s, q, i) => (i ? s + dist(nodes[q], nodes[path[i - 1]]) : 0), 0);
      chains.push({ a, b: c, path, len, name: Object.entries(names).sort((x, y) => y[1] - x[1])[0][0] });
    }
  }
}
const cut = (c) => { for (let i = 1; i < c.path.length; i++) { adj[c.path[i]].delete(c.path[i - 1]); adj[c.path[i - 1]].delete(c.path[i]); } };
for (let pass = 0; pass < 30; pass++) {
  contract();
  // stubs, then near-duplicate parallels, then junctions too close together
  let c = chains.find((q) => q.a === q.b || (q.len < 260 && (adj[q.a].size === 1 || adj[q.b].size === 1)));
  if (c) { for (const q of chains.filter((q) => q.a === q.b || (q.len < 260 && (adj[q.a].size === 1 || adj[q.b].size === 1)))) cut(q); continue; }
  const by = new Map(); let hit = false;
  for (const q of chains) {
    const k = [q.a, q.b].sort((x, y) => x - y).join();
    const o = by.get(k);
    if (o && Math.max(o.len, q.len) < 900) { cut(o.len > q.len ? o : q); hit = true; } else by.set(k, q);
  }
  if (hit) continue;
  const used = new Set();
  for (const q of chains.filter((q) => q.len < 190).sort((x, y) => x.len - y.len)) {
    if (used.has(q.a) || used.has(q.b)) continue;
    used.add(q.a); used.add(q.b); cut(q); hit = true;
    nodes[q.a] = [(nodes[q.a][0] + nodes[q.b][0]) / 2, (nodes[q.a][1] + nodes[q.b][1]) / 2];
    for (const [m, nm] of [...adj[q.b]]) { adj[q.b].delete(m); adj[m].delete(q.b); link(q.a, m, nm); }
  }
  if (!hit) break;
}
contract();
const ids = new Map(), outNodes = [];
const nid = (q) => { if (!ids.has(q)) { ids.set(q, outNodes.length); outNodes.push(nodes[q].map(Math.round)); } return ids.get(q); };
const links = chains.map((c) => [nid(c.a), nid(c.b), c.name, simplify(c.path.map((q) => nodes[q]), 14).flat().map(Math.round)]);

// ---- states --------------------------------------------------------------
const topo = JSON.parse(fs.readFileSync(statesPath)), T = topo.transform;
const skip = new Set(['02', '15', '60', '66', '69', '72', '78']);
const arcMap = new Map(), arcs = [];
const arc = (i) => {
  const k = i < 0 ? ~i : i;
  if (!arcMap.has(k)) {
    let x = 0, y = 0;
    const pts = topo.arcs[k].map(([dx, dy]) => { x += dx; y += dy; return project([x * T.scale[0] + T.translate[0], y * T.scale[1] + T.translate[1]]); });
    let s;
    if (dist(pts[0], pts[pts.length - 1]) < 1) { const h = pts.length >> 1; s = simplify(pts.slice(0, h + 1), 35).slice(0, -1).concat(simplify(pts.slice(h), 35)); } else s = simplify(pts, 35);
    arcMap.set(k, arcs.length); arcs.push(s.flat().map(Math.round));
  }
  return i < 0 ? ~arcMap.get(k) : arcMap.get(k);
};
const states = [];
for (const g of topo.objects.states.geometries) {
  if (skip.has(g.id)) continue;
  const polys = g.type === 'Polygon' ? [g.arcs] : g.arcs;
  states.push([g.properties.name, polys.flat().map((ring) => ring.map(arc))]);
}
states.sort((a, b) => (a[0] < b[0] ? -1 : 1));

const cities = CITIES.map(([name, st, lat, lon, size]) => [name, st, ...project([lon, lat]).map(Math.round), size]);
const out = { nodes: outNodes, links, arcs, states, cities };
fs.writeFileSync(new URL('../src/data/usa.json', import.meta.url), JSON.stringify(out));
console.log(`${outNodes.length} junctions, ${links.length} links, ${states.length} states, ${cities.length} cities, ${(JSON.stringify(out).length / 1024) | 0} kB`);
