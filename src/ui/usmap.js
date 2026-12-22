import { usa, CITIES, STATES } from '../sim/usa.js';

// Draws the lower 48 onto a canvas: visited states filled, interstates, cities
// and (optionally) the route driven.
export function drawUSA(cv, { visited = new Set(), route = null, start = null, hot = null, here = null, pad = 14 } = {}) {
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.max(50, r.width), H = Math.max(50, r.height);
  cv.width = W * dpr; cv.height = H * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
  const x0 = -23600, x1 = 22700, z0 = -15000, z1 = 14600, s = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (z1 - z0)), ox = (W - (x1 - x0) * s) / 2 - x0 * s, oy = (H - (z1 - z0) * s) / 2 - z0 * s, X = (x) => ox + x * s, Y = (z) => oy + z * s;
  cv._t = { X, Y }; c.lineJoin = c.lineCap = 'round';
  const trace = (i, move) => { const a = usa.arcs[i < 0 ? ~i : i], n = a.length / 2; for (let q = 0; q < n; q++) { const k = (i < 0 ? n - 1 - q : q) * 2; q || !move ? c.lineTo(X(a[k]), Y(a[k + 1])) : c.moveTo(X(a[k]), Y(a[k + 1])); } };
  usa.states.forEach(([, rings], i) => { c.beginPath(); for (const ring of rings) { ring.forEach((a, q) => trace(a, q === 0)); c.closePath(); } c.fillStyle = visited.has(i) ? '#1c6b47' : '#23342d'; c.fill('evenodd'); c.strokeStyle = '#0e1714'; c.lineWidth = 1.2; c.stroke(); });
  c.strokeStyle = 'rgba(150,178,164,.42)'; c.lineWidth = 1; for (const [, , , p] of usa.links) { c.beginPath(); for (let q = 0; q < p.length; q += 2) q ? c.lineTo(X(p[q]), Y(p[q + 1])) : c.moveTo(X(p[q]), Y(p[q + 1])); c.stroke(); }
  if (route && route.length > 2) { for (const [w, col] of [[6, '#0b120f'], [3, '#ffb52e']]) { c.beginPath(); for (let q = 0; q < route.length; q += 2) q ? c.lineTo(X(route[q]), Y(route[q + 1])) : c.moveTo(X(route[q]), Y(route[q + 1])); c.strokeStyle = col; c.lineWidth = w; c.stroke(); } }
  for (const k of CITIES) { const on = start === k.name, h = hot === k.name; c.beginPath(); c.arc(X(k.x), Y(k.z), on ? 6 : h ? 5 : 1.1 + k.size * 0.45, 0, 7); c.fillStyle = on || h ? '#ffb52e' : '#e9e4d3'; c.fill(); if (on) { c.beginPath(); c.arc(X(k.x), Y(k.z), 10, 0, 7); c.strokeStyle = '#ffb52e'; c.lineWidth = 2; c.stroke(); } }
  if (here) { c.beginPath(); c.arc(X(here.x), Y(here.z), 7, 0, 7); c.fillStyle = '#e2392b'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); }
}
export function cityNear(cv, px, py, reach = 26) { if (!cv._t) return null; let b = null, bd = reach; for (const k of CITIES) { const d = Math.hypot(cv._t.X(k.x) - px, cv._t.Y(k.z) - py); if (d < bd) { bd = d; b = k; } } return b; }
export const plate = (i, on) => `<span class="plate ${on ? 'on' : ''}" title="${STATES[i].name}">${STATES[i].abbr}</span>`;
