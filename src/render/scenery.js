// Builds and streams the visible world, one lattice chunk at a time.
import * as THREE from 'three';
import { key, G, LOOP_R, LOOP_LANE, FUNNEL, loopFrame } from '../sim/roads.js';
import { biomeAt, land, stateAt, urban, cityAt, STATES, CITIES } from '../sim/usa.js';
import { hash, noise2, clamp, lerp, smooth, hyp } from '../sim/rng.js';
import { roadMat, groundMat, propMat, decalMat, U, CAM_YAW, CAM_PITCH, ADD } from './materials.js';
import { canvasTex } from './carModels.js';

const C = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const PAL = {
  desert: [C('#c08a56'), C('#a8683f')], mountain: [C('#8c8a5c'), C('#7a6b52')], plains: [C('#b59a50'), C('#8f8a45')],
  pine: [C('#5d7040'), C('#4a5c38')], green: [C('#748544'), C('#5e7239')], south: [C('#7f9048'), C('#a39a5e')],
};
const FARM = { plains: 1, green: 0.8, south: 0.45 };
const CITYC = C('#6d6863'), SAND = C('#d3b98a');

const CONC = [0.5, 0.49, 0.47], CONC_T = CONC.map((v) => v * 1.18), CONC_D = CONC.map((v) => v * 0.8), STEEL = [0.62, 0.65, 0.68], STEEL_T = STEEL.map((v) => v * 1.25), STEEL_D = STEEL.map((v) => v * 0.7);

// ---- prop batching --------------------------------------------------------
// Packs triangles into typed arrays: 24 bytes a vertex. Glow rides in the alpha
// of the colour (scaled by 8), so props need a single small vertex format.
const U16 = (v) => (v <= 0 ? 0 : v >= 1 ? 65535 : (v * 65535 + 0.5) | 0);
class Batch {
  constructor(n = 1024) { this.k = 0; this.cap = n; this.p = new Float32Array(n * 3); this.n = new Int8Array(n * 4); this.c = new Uint16Array(n * 4); }
  room(n) {
    if (this.k + n <= this.cap) return; while (this.k + n > this.cap) this.cap *= 2;
    for (const [f, T, w] of [['p', Float32Array, 3], ['n', Int8Array, 4], ['c', Uint16Array, 4]]) { const a = new T(this.cap * w); a.set(this[f]); this[f] = a; }
  }
  vert(x, y, z, nx, ny, nz, r, g, b, glow) {
    const k = this.k++, i = k * 3, j = k * 4;
    this.p[i] = x; this.p[i + 1] = y; this.p[i + 2] = z; this.n[j] = nx * 127; this.n[j + 1] = ny * 127; this.n[j + 2] = nz * 127;
    this.c[j] = U16(r); this.c[j + 1] = U16(g); this.c[j + 2] = U16(b); this.c[j + 3] = U16(glow / 8);
  }
  tri(a, b, c, col, glow = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
    this.room(3); const R = col[0], G2 = col[1], Bl = col[2];
    this.vert(a[0], a[1], a[2], nx, ny, nz, R, G2, Bl, glow); this.vert(b[0], b[1], b[2], nx, ny, nz, R, G2, Bl, glow); this.vert(c[0], c[1], c[2], nx, ny, nz, R, G2, Bl, glow);
  }
  quad(a, b, c, d, col, glow) { this.tri(a, b, c, col, glow); this.tri(a, c, d, col, glow); }
  add(t, x, y, z, s = 1, ry = 0, tint = null, sy = s) {
    const cs = Math.cos(ry), sn = Math.sin(ry), { p, n, c, g } = t, N = g.length; this.room(N);
    for (let v = 0, i = 0; v < N; v++, i += 3) {
      const w = tint && g[v] === 0;
      this.vert(x + (p[i] * cs + p[i + 2] * sn) * s, y + p[i + 1] * sy, z + (-p[i] * sn + p[i + 2] * cs) * s, n[i] * cs + n[i + 2] * sn, n[i + 1], -n[i] * sn + n[i + 2] * cs, w ? c[i] * tint[0] : c[i], w ? c[i + 1] * tint[1] : c[i + 1], w ? c[i + 2] * tint[2] : c[i + 2], g[v]);
    }
  }
  box(x, y, z, w, h, d, ry, col, glow = 0) {
    const cs = Math.cos(ry), sn = Math.sin(ry), P = (a, b, c) => [x + a * w * cs + c * d * sn, y + b * h, z - a * w * sn + c * d * cs];
    const v = [P(-0.5, 0, -0.5), P(0.5, 0, -0.5), P(0.5, 0, 0.5), P(-0.5, 0, 0.5), P(-0.5, 1, -0.5), P(0.5, 1, -0.5), P(0.5, 1, 0.5), P(-0.5, 1, 0.5)];
    this.quad(v[7], v[6], v[5], v[4], col, glow); this.quad(v[3], v[2], v[6], v[7], col, glow); this.quad(v[1], v[0], v[4], v[5], col, glow);
    this.quad(v[2], v[1], v[5], v[6], col, glow); this.quad(v[0], v[3], v[7], v[4], col, glow);
  }
  mesh(mat) {
    if (!this.k) return null;
    const g = new THREE.BufferGeometry(), N = this.k;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, N * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.n.slice(0, N * 4), 4, true)); g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, N * 4), 4, true));
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    return m;
  }
}
// The same drawing calls, split into tiles so the camera and the shadow map can
// each skip what they cannot see.
class Tiles {
  constructor(x0, z0, size, n) { Object.assign(this, { x0, z0, k: n / size, n }); this.t = Array.from({ length: n * n }, () => new Batch()); }
  at(x, z) { const c = (v) => Math.max(0, Math.min(this.n - 1, Math.floor(v * this.k))); return this.t[c(x - this.x0) * this.n + c(z - this.z0)]; }
  tri(a, b, c, col, g) { this.at(a[0], a[2]).tri(a, b, c, col, g); }
  quad(a, b, c, d, col, g) { this.at(a[0], a[2]).quad(a, b, c, d, col, g); }
  add(t, x, y, z, ...r) { this.at(x, z).add(t, x, y, z, ...r); }
  box(x, y, z, ...r) { this.at(x, z).box(x, y, z, ...r); }
}
function tpl(...parts) { // [geometry, colour, glow]
  const o = { p: [], n: [], c: [], g: [] };
  for (const [geo, col, glow = 0] of parts) {
    const q = geo.index ? geo.toNonIndexed() : geo, P = q.attributes.position.array, N = q.attributes.normal.array, k = C(col);
    for (let i = 0; i < P.length; i += 3) { o.p.push(P[i], P[i + 1], P[i + 2]); o.n.push(N[i], N[i + 1], N[i + 2]); o.c.push(...k); o.g.push(glow); }
  }
  for (const k in o) o[k] = new Float32Array(o[k]);
  return o;
}
const cyl = (r0, r1, h, n, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);
const blob = (r, x, y, z, sy = 1) => new THREE.IcosahedronGeometry(r, 1).scale(1, sy, 1).translate(x, y, z);
const T = {
  saguaro: tpl([cyl(0.36, 0.32, 5, 8), '#5c7a45'], [new THREE.SphereGeometry(0.33, 8, 5).translate(0, 5, 0), '#6b8a50'], [cyl(0.2, 0.2, 1.1, 7).rotateZ(1.57).translate(1.1, 2.4, 0), '#5c7a45'], [cyl(0.22, 0.2, 1.8, 7, 1.1, 2.3), '#64824b'], [cyl(0.2, 0.2, 0.9, 7).rotateZ(-1.57).translate(-0.9, 3, 0), '#5c7a45'], [cyl(0.2, 0.18, 1.3, 7, -0.9, 2.9), '#64824b']),
  shrub: tpl([blob(0.8, 0, 0.35, 0, 0.7), '#8a8450'], [blob(0.5, 0.6, 0.25, 0.3, 0.7), '#77743f']),
  rock: tpl([new THREE.DodecahedronGeometry(1, 0).scale(1.2, 0.75, 1).translate(0, 0.35, 0), '#a5714d']),
  greyrock: tpl([new THREE.DodecahedronGeometry(1, 0).scale(1.2, 0.8, 1).translate(0, 0.4, 0), '#8b8780']),
  mesa: tpl([cyl(9, 6.6, 7, 9), '#a55f3b'], [cyl(6.6, 6.2, 2.5, 9, 0, 7), '#c07a4c'], [cyl(6.4, 5.8, 1.2, 9, 0, 9.5), '#96502f']),
  pine: tpl([cyl(0.25, 0.2, 1.5, 6), '#4d3a2b'], [new THREE.ConeGeometry(1.9, 3, 8).translate(0, 2.6, 0), '#2f5138'], [new THREE.ConeGeometry(1.45, 2.6, 8).translate(0, 4.2, 0), '#36603f'], [new THREE.ConeGeometry(0.95, 2.2, 8).translate(0, 5.7, 0), '#417048']),
  oak: tpl([cyl(0.3, 0.22, 2.2, 6), '#5a4431'], [blob(1.9, 0, 3.6, 0, 0.85), '#56793a'], [blob(1.3, 1.2, 3, 0.5, 0.85), '#4b6c33'], [blob(1.2, -1, 3.1, -0.6, 0.85), '#648845']),
  palm: (() => { const parts = [[new THREE.CylinderGeometry(0.16, 0.26, 7.5, 7).translate(0, 3.75, 0), '#8c7355'], [blob(0.4, 0, 7.4, 0), '#5a4a30']];
    for (let q = 0; q < 9; q++) { const g = new THREE.PlaneGeometry(0.85, 3.2, 1, 4).translate(0, 1.6, 0), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i), k = y / 3.2; P.setX(i, P.getX(i) * (1 - k * 0.85)); P.setZ(i, k * k * 1.7 + Math.abs(P.getX(i)) * 0.3); } g.rotateX(1.2).rotateY((q * 6.283) / 9).translate(0, 7.5, 0); g.computeVertexNormals(); const b = g.clone(); b.index.array.reverse(); b.computeVertexNormals(); parts.push([g, q % 2 ? '#5d8a44' : '#4b7538'], [b, '#4b7538']); }
    return tpl(...parts); })(),
  lamp: tpl([cyl(0.12, 0.08, 7.5, 6), '#5e6368'], [new THREE.BoxGeometry(2.4, 0.1, 0.12).translate(1.1, 7.45, 0), '#5e6368'], [new THREE.BoxGeometry(0.9, 0.12, 0.35).translate(2.1, 7.38, 0), '#ffd9a0', 4]),
  barn: tpl([new THREE.BoxGeometry(9, 4.5, 13).translate(0, 2.25, 0), '#8e3429'], [new THREE.CylinderGeometry(5.1, 5.1, 13.4, 3, 1).rotateX(Math.PI / 2).rotateZ(0).scale(1.05, 0.62, 1).translate(0, 5.1, 0), '#6d6a66'], [new THREE.BoxGeometry(3, 3, 0.1).translate(0, 1.5, 6.55), '#e8dfcf']),
  silo: tpl([cyl(2, 2, 9, 12), '#b9bcbd'], [new THREE.SphereGeometry(2, 12, 6, 0, 6.3, 0, 1.57).translate(0, 9, 0), '#8f9599']),
  car: tpl([new THREE.BoxGeometry(1.9, 0.62, 4.3).translate(0, 0.62, 0), '#ffffff'], [new THREE.BoxGeometry(1.62, 0.5, 2.1).translate(0, 1.16, -0.15), '#1a2027'], [new THREE.BoxGeometry(1.5, 0.08, 1.7).translate(0, 1.44, -0.15), '#f2f2f2'], [new THREE.BoxGeometry(1.94, 0.36, 0.7).translate(0, 0.36, 1.35), '#101214'], [new THREE.BoxGeometry(1.94, 0.36, 0.7).translate(0, 0.36, -1.35), '#101214'], [new THREE.BoxGeometry(1.7, 0.14, 0.06).translate(0, 0.72, 2.15), '#fff0cf'], [new THREE.BoxGeometry(1.7, 0.14, 0.06).translate(0, 0.72, -2.15), '#a3141a']),
  hay: tpl([new THREE.CylinderGeometry(0.9, 0.9, 1.5, 12).rotateZ(1.57).translate(0, 0.9, 0), '#cfa95a']),
};
const TREES = { desert: ['saguaro', 'shrub', 'rock', 'shrub', 'shrub', 'shrub', 'rock', 'shrub'], mountain: ['pine', 'greyrock', 'pine', 'shrub'], plains: ['shrub', 'hay', 'oak', 'shrub'], pine: ['pine', 'pine', 'pine', 'greyrock'], green: ['oak', 'oak', 'shrub', 'oak'], south: ['palm', 'oak', 'shrub', 'palm'] };
const DENSITY = { desert: 72, mountain: 60, plains: 48, pine: 95, green: 62, south: 58 };
const WALLS = ['#b8a48c', '#8d5a47', '#c9c2b4', '#7d8790', '#a98f6d', '#6b7078', '#94776a', '#d0c4aa'].map(C);
const GLASSY = ['#54697c', '#3f5668', '#5d6f7a', '#6d6a78', '#3b4b5e'].map(C);
const PARKED = ['#9aa3ab', '#23262c', '#b8bcc0', '#7c2520', '#2c4a68', '#c9bfa6', '#3f4f3c', '#e4e2dc'].map(C);
const AWN = ['#b3302a', '#1f6b57', '#d08a2c', '#2b4f86', '#8a3b62'].map(C);
const WIN = [C('#ffd08a'), C('#ffe3b0'), C('#bfe0ff'), C('#ffb866')];

function building(B, x, z, w, d, h, ry, r) {
  const glassy = h > 17, col = glassy ? GLASSY[(r(1) * GLASSY.length) | 0] : WALLS[(r(1) * WALLS.length) | 0], roof = col.map((v) => v * 0.62 + 0.03);
  const cs = Math.cos(ry), sn = Math.sin(ry), at = (a, b) => [x + a * cs + b * sn, z - a * sn + b * cs];
  B.box(x, 0, z, w, h, d, ry, col);
  B.box(x, h, z, w * 0.94, 0.25, d * 0.94, ry, roof); B.box(x, h - 0.1, z, w + 0.35, 0.45, d + 0.35, ry, col.map((v) => v * 0.8));
  for (let q = 0; q < 3; q++) { const [a, b] = at((r(20 + q) - 0.5) * w * 0.6, (r(24 + q) - 0.5) * d * 0.6); B.box(a, h + 0.2, b, 1.2 + r(28 + q) * 1.4, 0.7 + r(31 + q), 1.2 + r(33 + q), ry, [0.35, 0.35, 0.36]); }
  if (h > 24) { B.box(x, h, z, w * 0.55, h * 0.12, d * 0.55, ry, col); const [a, b] = at(0, 0); B.box(a, h * 1.12, b, 0.25, 6, 0.25, ry, [0.5, 0.5, 0.52]); B.box(a, h * 1.12 + 6, b, 0.5, 0.5, 0.5, ry, C('#ff2a1a'), 5); }
  // windows on every face; which are lit is fixed per building
  const fh = 3.1, rows = Math.floor((h - 1.2) / fh);
  for (let f = 0; f < 4; f++) {
    const len = f % 2 ? d : w, off = (f % 2 ? w : d) / 2 + 0.03, cols = Math.max(1, Math.floor(len / (glassy ? 2.4 : 2.9))), pw = len / cols, dir = f < 2 ? 1 : -1;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const u = -len / 2 + (j + 0.5) * pw, y = 1.1 + i * fh, ww = pw * (glassy ? 0.42 : 0.28), k = hash(j + f * 31, i, Math.round(x * 3 + z)), lit = k < 0.42;
      const shop = i === 0 && !glassy;
      const P = (a, yy, o = off) => { const off = o, [px, pz] = f % 2 ? at(off * dir, a * -dir) : at(a * dir, off * dir); return [px, yy, pz]; };
      if (shop) { // shopfront with an awning over every other bay
        const on = k < 0.7, m = pw * 0.44; B.quad(P(u - m, 0.45), P(u + m, 0.45), P(u + m, 2.5), P(u - m, 2.5), on ? [0.95, 0.74, 0.45] : [0.06, 0.08, 0.1], on ? 0.75 : 0);
        if ((j + f) % 2 === 0) { const c = AWN[(hash(f, Math.round(x + z), 7) * AWN.length) | 0], a = P(u - pw * 0.48, 3), b = P(u + pw * 0.48, 3), a2 = P(u - pw * 0.48, 2.5, off + 1.1), b2 = P(u + pw * 0.48, 2.5, off + 1.1); B.quad(a2, b2, b, a, c); B.quad(P(u - pw * 0.48, 2.25, off + 1.1), P(u + pw * 0.48, 2.25, off + 1.1), b2, a2, c.map((v) => v * 0.7)); }
        continue;
      }
      B.quad(P(u - ww, y), P(u + ww, y), P(u + ww, y + 1.75), P(u - ww, y + 1.75), lit ? WIN[(k * 97 | 0) % 4] : [0.05, 0.07, 0.1], lit ? 0.9 : 0);
    }
  }
}

// ---- painted signage ------------------------------------------------------
const texCache = new Map();
const cached = (k, f) => { if (!texCache.has(k)) texCache.set(k, f()); return texCache.get(k); };
const FONT = '"Overpass Variable", Overpass, "Arial Narrow", sans-serif';
const shieldMat = (route) => cached('I' + route, () => decalMat(canvasTex(256, 256, (c) => {
  c.translate(128, 128); c.beginPath(); c.moveTo(0, -112); c.bezierCurveTo(35, -92, 70, -98, 92, -112); c.bezierCurveTo(128, -40, 118, 70, 0, 116); c.bezierCurveTo(-118, 70, -128, -40, -92, -112); c.bezierCurveTo(-70, -98, -35, -92, 0, -112); c.closePath();
  c.fillStyle = '#e9e4d6'; c.fill(); c.save(); c.scale(0.92, 0.92); c.clip(); c.fillStyle = '#1f4f96'; c.fillRect(-140, -140, 280, 280); c.fillStyle = '#b3262e'; c.fillRect(-140, -140, 280, 82); c.fillStyle = '#e9e4d6'; c.fillRect(-140, -60, 280, 7); c.restore();
  c.fillStyle = '#f2eee2'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 26px ${FONT}`; c.fillText('INTERSTATE', 0, -79, 150); c.font = `900 ${route.length > 2 ? 78 : 104}px ${FONT}`; c.fillText(route, 0, 22, 150);
})));
const lineMat = (a, b) => cached(`${a}|${b}`, () => decalMat(canvasTex(1024, 512, (c, W, H) => {
  c.fillStyle = 'rgba(240,234,216,.95)'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `900 200px ${FONT}`; c.fillText(a.toUpperCase(), W / 2, H * 0.36, W * 0.94); c.font = `700 92px ${FONT}`; c.fillText(b, W / 2, H * 0.74, W * 0.9);
})));
const BOARDS = [['GAS · EATS', 'NEXT 3 EXITS', '#e9b23a', '#2a1c10'], ['WORLD’S LARGEST', 'BALL OF TWINE', '#d8d0bd', '#8b2a1c'], ['LAWYER?', 'CALL GUS', '#c23127', '#fff3da'], ['PIE', '24 HOURS', '#f0e2c4', '#1f5a5e'], ['SLOW DOWN', 'HAVE A PEACH', '#e98b5a', '#3a1a12'], ['MOTEL', 'COLOR TV', '#1f5a5e', '#f3d9a0'], ['FIREWORKS', '2 MILES', '#1d2c52', '#ffcc4d']];
const boardMat = (i) => cached('b' + i, () => { const [a, b, bg, fg] = BOARDS[i]; const m = decalMat(canvasTex(512, 256, (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.strokeStyle = fg; c.lineWidth = 8; c.strokeRect(12, 12, W - 24, H - 24); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `900 92px ${FONT}`; c.fillText(a, W / 2, H * 0.4, W * 0.86); c.font = `800 52px ${FONT}`; c.fillText(b, W / 2, H * 0.72, W * 0.86); })); m.transparent = false; m.depthWrite = true; m.emissiveMap = m.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.18; return m; });

const loopMat = new THREE.MeshStandardMaterial({ color: '#39414b', transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.4, depthWrite: false });
const neonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.25, 0.25) });
const neon2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.7, 2.4) });
const poolMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...ADD, uniforms: { uNight: U.uNight, k: { value: 0.3 } },
  vertexShader: 'varying vec2 v; void main(){ v = uv * 2.0 - 1.0; vec4 q = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n q = instanceMatrix * q;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * q; }',
  fragmentShader: 'varying vec2 v; uniform float uNight, k; void main(){ float d = max(0.0, 1.0 - length(v)); gl_FragColor = vec4(vec3(1.0,0.72,0.38) * d * d * k * uNight, 1.0); }' });

// ---- landmarks ------------------------------------------------------------
const MARKS = {
  'St. Louis': (B) => { let p = null; for (let q = 0; q <= 40; q++) { const t = (q / 40) * 2 - 1, x = t * 24, y = 48 * (1 - (Math.cosh(t * 2.2) - 1) / (Math.cosh(2.2) - 1)), w = lerp(1.1, 2.6, Math.abs(t)); if (p) { const c = [0.72, 0.75, 0.8]; for (const s of [-1, 1]) B.quad([p[0], p[1], s * p[2]], [x, y, s * w], [x, y + w * 1.4, 0], [p[0], p[1] + p[2] * 1.4, 0], c), B.quad([x, y, s * w], [p[0], p[1], s * p[2]], [p[0], p[1] + p[2] * 1.4, 0], [x, y + w * 1.4, 0], c); B.quad([p[0], p[1], -p[2]], [p[0], p[1], p[2]], [x, y, w], [x, y, -w], c); } p = [x, y, w]; } },
  Seattle: (B) => { B.add(tpl([cyl(4.2, 1, 24, 6), '#d8dcdf'], [cyl(1, 2.2, 14, 6, 0, 24), '#d8dcdf'], [cyl(3, 8.5, 2, 24, 0, 37), '#eef0f0'], [cyl(8.5, 5, 2.4, 24, 0, 39), '#ffcf8a', 0.8], [cyl(5.5, 1.5, 1.8, 24, 0, 41.4), '#e2e5e6'], [cyl(0.4, 0.1, 13, 6, 0, 43), '#d8dcdf']), 0, 0, 0); },
  'Las Vegas': (B) => { B.add(tpl([new THREE.ConeGeometry(23, 27, 4).rotateY(Math.PI / 4).translate(0, 13.5, 0), '#1d1a22'], [new THREE.CylinderGeometry(0.4, 0.9, 60, 8).translate(0, 57, 0), '#cfe4ff', 3.5]), 0, 0, 0); for (let q = 0; q < 14; q++) B.box(-20 + q * 3.1, 0, 27, 1.6, 4 + ((q * 7) % 5) * 1.6, 1.2, 0, C(['#ff4d5e', '#ffc23d', '#3fd0ff', '#ff7ad1'][q % 4]), 1.6); },
  'New York': (B) => { B.box(0, 0, 0, 24, 5, 24, 0, C('#9a8f7c')); B.box(0, 5, 0, 13, 13, 13, 0, C('#b8ab92')); B.add(tpl([cyl(3.4, 2, 15, 10, 0, 18), '#6fae9b'], [blob(1.7, 0, 34.5, 0), '#7bbba7'], [cyl(0.6, 0.45, 9, 7, 2.2, 31), '#6fae9b'], [blob(1.2, 2.2, 41, 0, 1.3), '#ffc45a', 3.4]), 0, 0, 0); },
  'Los Angeles': (B) => { const L = { H: ['101', '101', '111', '101', '101'], O: ['111', '101', '101', '101', '111'], L: ['100', '100', '100', '100', '111'], Y: ['101', '101', '010', '010', '010'], W: ['101', '101', '101', '111', '101'], D: ['110', '101', '101', '101', '110'] }; [...'HOLLYWOOD'].forEach((ch, i) => L[ch].forEach((row, r) => [...row].forEach((v, k) => { if (v === '1') B.box(-32 + i * 8 + k * 1.9, (4 - r) * 2.1 + 1 + Math.sin(i * 2) * 0.5, 0, 1.95, 2.15, 0.8, 0, [0.95, 0.94, 0.9], 0.35); }))); },
  Dallas: (B) => { B.add(tpl([cyl(2.2, 1.6, 30, 10), '#b9b2a6'], [new THREE.IcosahedronGeometry(6.5, 1).translate(0, 34, 0), '#ffd37a', 0.9]), 0, 0, 0); },
  Chicago: (B) => { const k = C('#1b1e24'); for (const [x, z, h] of [[0, 0, 64], [7, 0, 52], [-7, 0, 46], [0, 7, 40], [0, -7, 52], [7, 7, 34], [-7, -7, 34]]) B.box(x, 0, z, 7, h, 7, 0, k); for (const x of [-1.6, 1.6]) B.box(x, 64, 0, 0.6, 14, 0.6, 0, [0.9, 0.9, 0.92]); for (let y = 6; y < 62; y += 4) B.box(0, y, 0, 7.15, 0.7, 7.15, 0, C('#ffdf9e'), 0.5); },
};

// A scrap of each material used by loops and road paint, for warming up shaders.
const loopParts = () => [loopMat, neonMat, neon2, shieldMat('0'), boardMat(0)].map((m) => new THREE.Mesh(QUAD, m));
export { loopParts, Batch, T, building, poolMat, boardMat, BOARDS, C, PAL };
export class Scenery {
  constructor(scene, net) {
    this.scene = scene; this.net = net; this.chunks = new Map(); this.trash = []; this.job = null; this.pools = [];
    this.marks = []; this.lots = new Map();
    for (const [name, f] of Object.entries(MARKS)) { const c = CITIES.find((q) => q.name === name); if (c) this.marks.push({ c, f, placed: null }); }
  }
  clear() { this.lots.clear(); this.job = null; for (const c of this.chunks.values()) this.drop(c); this.chunks.clear(); this.sweep(1e9); }
  // Unloading is spread out too: freeing GPU buffers can stall a frame.
  drop(c) { this.scene.remove(c.group); c.group.traverse((o) => { if (o.isInstancedMesh) this.trash.push(o); if (o.geometry && !o.userData.shared) this.trash.push(o.geometry); }); }
  sweep(n) { while (n-- > 0 && this.trash.length) this.trash.pop().dispose(); }
  update(x, z, all = false) {
    const ci = Math.round(x / G), cj = Math.round(z / G), R = 1;
    for (const [k, c] of this.chunks) if (Math.abs(c.i - ci) > R + 1 || Math.abs(c.j - cj) > R + 1) { if (this.job?.chunk === c) this.job = null; this.drop(c); this.chunks.delete(k); }
    if (all) { this.finish(); for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) if (!this.chunks.has(`${i},${j}`)) { this.start(i, j); this.finish(); } return; }
    this.sweep(1);
    // Build the nearest missing chunk a slice at a time, so no frame pays for a whole one.
    if (!this.job) {
      let best = null, bd = 1e9;
      for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) { if (this.chunks.has(`${i},${j}`)) continue; const d = hyp(i * G - x, j * G - z); if (d < bd) { bd = d; best = [i, j]; } }
      if (best) this.start(...best);
    }
    const c = this.job?.chunk; if (!c) return;
    if (c.i === ci && c.j === cj) return this.finish(); // already under the wheels
    const t = performance.now(); while (this.job && performance.now() - t < 1.2) if (this.job.steps.next().done) this.job = null;
  }
  finish() { while (this.job) if (this.job.steps.next().done) this.job = null; }
  start(i, j) { const chunk = { i, j, group: new THREE.Group() }; chunk.group.matrixAutoUpdate = false; this.chunks.set(`${i},${j}`, chunk); this.job = { chunk, steps: this.build(chunk) }; }

  *build({ i, j, group }) {
    const net = this.net, src = net.chunks.get(key(i, j)), B = new Tiles((i - 0.5) * G, (j - 0.5) * G, G, 3), pools = [];
    const surf = () => ({ p: [], n: [], r: [], e: [], i: [] }), low = surf(), high = surf(), show = (m) => { if (!m) return; m.updateMatrix(); m.matrixAutoUpdate = false; group.add(m); };
    this.pools = pools; yield;
    if (src) {
      for (const e of src.edges) { this.pools = pools; this.edge(e, e.type === 'street' ? low : high, B, group); yield; }
      for (const n of src.nodes) this.disc(n, n.y > 1 ? high : low, B);
    }
    yield; yield* this.ground(i, j, group); yield* this.props(i, j, B, group);
    for (const R of [low, high]) if (R.p.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(R.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(R.n, 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(R.r, 4)); g.setAttribute('aE', new THREE.Float32BufferAttribute(R.e, 1)); g.setIndex(R.i);
      const m = new THREE.Mesh(g, roadMat); m.receiveShadow = true; m.castShadow = R === high; show(m); yield; // streets lie flat: nothing to cast
    }
    if (pools.length) { const m = new THREE.InstancedMesh(POOL, poolMat, pools.length); m.userData.shared = true; m.renderOrder = 2; pools.forEach((p, k) => m.setMatrixAt(k, M4.makeTranslation(...p))); show(m); }
    // One tile a frame reaches the GPU.
    group.traverse((o) => { if (o !== group && o.matrixAutoUpdate) { o.updateMatrix(); o.matrixAutoUpdate = false; } }); this.scene.add(group);
    for (const t of B.t) if (t.k) { show(t.mesh(propMat)); group.updateMatrixWorld(true); yield; }
  }

  edge(e, R, B, group) {
    const net = this.net, type = e.type === 'street' ? 0 : e.type === 'highway' ? 1 : 2, base = R.p.length / 3;
    const lift = type === 0 ? 0.02 : type === 1 ? 0.05 : 0.03, nA = e.a.r > e.hw + 1, nB = e.b.r > e.hw + 1;
    const cols = [-1, -0.5, 0, 0.5, 1];
    for (let k = 0; k <= e.n; k++) {
      const s = k * e.ds, tx = e.tx[k], tz = e.tz[k], end = Math.min(nA ? s : 999, nB ? e.len - s : 999);
      const dy = (e.y[Math.min(e.n, k + 1)] - e.y[Math.max(0, k - 1)]) / (e.ds * (k === 0 || k === e.n ? 1 : 2)), l = hyp(1, dy);
      for (const c of cols) { R.p.push(e.x[k] - tz * e.hw * c, e.y[k] + lift, e.z[k] + tx * e.hw * c); R.n.push((-dy * tx) / l, 1 / l, (-dy * tz) / l); R.r.push(e.hw * c, s, e.hw, type); R.e.push(end); }
    }
    for (let k = 0; k < e.n; k++) for (let c = 0; c < 4; c++) { const a = base + k * 5 + c; R.i.push(a, a + 1, a + 5, a + 1, a + 6, a + 5); }

    // rails, kerbs, decks
    const mx = (e.a.x + e.b.x) / 2, mz = (e.a.z + e.b.z) / 2, city = urban(mx, mz) > 0.12, conc = CONC;
    const deck = type === 1, ramp = type === 2, bio = PAL[biomeAt(mx, mz)] || PAL.green, dirt = bio[1].map((v) => v * 0.85);
    const style = { solid: deck || ramp || city };
    for (const sd of [-1, 1]) {
      let prev = null;
      for (let k = 0; k <= e.n; k++) {
        const nx = -e.tz[k] * sd, nz = e.tx[k] * sd, P = (o, y) => [e.x[k] + nx * (e.hw + o), e.y[k] + y, e.z[k] + nz * (e.hw + o)];
        const hid = net.covered(e.x[k] + nx * e.hw, e.z[k] + nz * e.hw, e.y[k], e);
        const cur = { P, hid, y: e.y[k], k };
        if (prev && prev.hid !== hid) {
          let a = 0, b = 1;
          for (let it = 0; it < 6; it++) { const m = (a + b) / 2, h = this.railHidden(e, k - 1 + m, sd); if (h === prev.hid) a = m; else b = m; }
          const f = this.railPoint(e, k - 1 + (a + b) / 2, sd), clip = { ...f, hid: true, k };
          if (hid) { if (k) this.rail(B, prev, clip, sd, style); prev = null; } else prev = clip;
        }
        if (prev) {
          const q = (a, b, c, d, col, g) => (sd > 0 ? B.quad(a, b, c, d, col, g) : B.quad(d, c, b, a, col, g)), p = prev.P;
          if (!(prev.hid && hid)) {
            this.rail(B, prev, cur, sd, style);
            if (!style.solid && !hid) { const b = P(0.24, 0); B.box(b[0], b[1] - 0.2, b[2], 0.16, 0.95, 0.16, Math.atan2(nx, nz), [0.33, 0.29, 0.25]); }
            if (k % 5 === 0 && !hid) { const b = P(0.2, 0.84); B.box(b[0], b[1], b[2], 0.24, 0.16, 0.24, Math.atan2(nx, nz), sd > 0 ? C('#ff9a3c') : C('#ffe9c4'), 3.2); }
          }
          if (type === 0 && city && !hid && !prev.hid && cur.y < 0.2) q(P(0.5, 0.05), p(0.5, 0.05), p(4.2, 0.05), P(4.2, 0.05), [0.31, 0.3, 0.29]);
          if (deck || (ramp && Math.min(cur.y, prev.y) > 1.6)) { q(P(0.5, 0), p(0.5, 0), p(0.5, -1.2), P(0.5, -1.2), conc.map((v) => v * 0.72)); }
          else if (cur.y > 0.05 || prev.y > 0.05) q(P(0.4, 0.05), p(0.4, 0.05), [p(0.4 + prev.y * 1.25, 0)[0], -0.05, p(0.4 + prev.y * 1.25, 0)[2]], [P(0.4 + cur.y * 1.25, 0)[0], -0.05, P(0.4 + cur.y * 1.25, 0)[2]], ramp ? conc.map((v) => v * 0.6) : dirt);
        }
        prev = cur;
      }
    }
    if (deck || ramp) for (let k = 4; k < e.n - 1; k += 8) {
      const y = e.y[k]; if (y < 3) continue;
      const ry = Math.atan2(e.tx[k], e.tz[k]);
      let ok = true; const off = deck ? 7 : 3.4;
      for (const sd of [-1, 0, 1]) { const H = net.probe(e.x[k] - e.tz[k] * off * sd, e.z[k] + e.tx[k] * off * sd, 0, -2.5); if (H.inside && H.y < 2) ok = false; }
      if (!ok) continue;
      B.box(e.x[k], y - 2, e.z[k], e.hw * 1.7, 0.9, 1.5, ry, conc.map((v) => v * 0.7));
      for (const sd of [-1, 1]) B.box(e.x[k] - e.tz[k] * off * sd, 0, e.z[k] + e.tx[k] * off * sd, 1.3, y - 1.8, 1.3, ry, conc.map((v) => v * 0.75));
    }
    // street lamps
    if (city || deck) for (let k = 5; k < e.n - 3; k += deck ? 12 : 9) {
      const sd = k % 2 ? 1 : -1, nx = -e.tz[k] * sd, nz = e.tx[k] * sd, x = e.x[k] + nx * (e.hw + 0.9), z = e.z[k] + nz * (e.hw + 0.9);
      if (net.covered(x, z, e.y[k], e, -0.5) || (e.loop && Math.abs(k * e.ds - e.loop.s) < 40)) continue;
      B.add(T.lamp, x, e.y[k], z, 1, Math.atan2(nz, -nx));
      this.pools.push([x - nx * 5.5, e.y[k] + 0.09, z - nz * 5.5]);
    }
    if (type === 1 && e.route) for (const sd of [-1, 1]) this.decal(group, shieldMat(e.route), e, e.len * (sd > 0 ? 0.3 : 0.7), sd * e.hw * 0.5, 5.2, 5.2);
    // state lines and city limits, painted full width
    let ps = -2, pc = -1;
    for (let k = 2; k < e.n - 2; k += 2) {
      const s = stateAt(e.x[k], e.z[k]);
      if (ps >= 0 && s >= 0 && s !== ps) {
        const w = e.hw * 1.9;
        this.decal(group, lineMat(STATES[s].name, 'STATE LINE'), e, k * e.ds + 6, 0, w, w * 0.5); this.decal(group, lineMat(STATES[ps].name, 'STATE LINE'), e, k * e.ds - 6, 0, w, w * 0.5);
        const p = net.sample(e, k * e.ds); B.box(p.x, p.y + 0.02, p.z, e.hw * 2 - 2.4, 0.06, 0.5, Math.atan2(p.tx, p.tz), C('#ffb52e'), 3.3);
      }
      ps = s;
      const c = cityAt(e.x[k], e.z[k]), id = c ? CITIES.indexOf(c.city) : -1;
      if (pc >= -1 && k > 2 && id !== pc && (id >= 0 || pc >= 0)) { const q = CITIES[id >= 0 ? id : pc], w = e.hw * 1.7; this.decal(group, lineMat(q.name, id >= 0 ? 'CITY LIMIT' : 'NOW LEAVING'), e, k * e.ds, 0, w, w * 0.5); }
      pc = id;
    }
    if (e.loop) this.loop(e, group);
  }
  railPoint(e, f, sd) {
    const p = this.net.sample(e, f * e.ds), nx = -p.tz * sd, nz = p.tx * sd;
    return { y: p.y, P: (o, y) => [p.x + nx * (e.hw + o), p.y + y, p.z + nz * (e.hw + o)] };
  }
  railHidden(e, f, sd) { const { P, y } = this.railPoint(e, f, sd), q = P(0, 0); return this.net.covered(q[0], q[2], y, e); }
  rail(B, a, b, sd, { solid }) {
    const p = a.P, P = b.P, q = (i, j, k, l, col) => (sd > 0 ? B.quad(i, j, k, l, col) : B.quad(l, k, j, i, col));
    if (solid) { const h = 0.85, c = CONC; q(P(-0.12, 0), p(-0.12, 0), p(0.08, h), P(0.08, h), c); q(P(0.08, h), p(0.08, h), p(0.34, h), P(0.34, h), CONC_T); q(P(0.34, h), p(0.34, h), p(0.5, -0.1), P(0.5, -0.1), CONC_D); }
    else { q(P(0, 0.42), p(0, 0.42), p(0, 0.82), P(0, 0.82), STEEL); q(P(0, 0.82), p(0, 0.82), p(0.16, 0.82), P(0.16, 0.82), STEEL_T); q(P(0.16, 0.82), p(0.16, 0.82), p(0.16, 0.42), P(0.16, 0.42), STEEL_D); }
  }
  decal(group, mat, e, s, lat, w, h) {
    const p = this.net.sample(e, s, lat), m = new THREE.Mesh(QUAD, mat); m.userData.shared = true;
    // Upright relative to the fixed camera, whichever way the road runs.
    let a = Math.atan2(p.tx, p.tz); const up = -Math.sin(CAM_YAW) * p.tx - Math.cos(CAM_YAW) * p.tz; if (up < 0) a += Math.PI;
    m.position.set(p.x, p.y + 0.075, p.z); m.rotation.y = a; m.scale.set(w, 1, h); m.receiveShadow = true; m.renderOrder = 1; group.add(m);
  }
  loop(e, group) {
    const lp = e.loop, N = 72, pos = [], idx = [], L = [], Rr = [];
    for (let q = 0; q <= N; q++) { const phi = (q / N) * Math.PI * 2; for (const s of [-3.7, 3.7]) { const f = loopFrame(lp, phi, s); pos.push(f.x - f.ux * 0.05, f.y + 0.06, f.z - f.uz * 0.05); (s < 0 ? L : Rr).push(new THREE.Vector3(f.x, f.y + 0.15, f.z)); } }
    for (let q = 0; q < N; q++) { const a = q * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, loopMat); m.castShadow = true; m.renderOrder = 3; group.add(m);
    for (const [pts, mat] of [[L, neonMat], [Rr, neon2]]) group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.17, 5), mat));
    for (let q = 2; q < N; q += 4) { const a = L[q], b = Rr[q], t = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, a.distanceTo(b), 4), neonMat); t.position.copy(a).lerp(b, 0.5); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); group.add(t); }
    // the wedge that funnels each direction onto its own half
    const B = new Batch();
    for (const s of [-1, 1]) for (let d = FUNNEL[0] * 0.05; d < FUNNEL[1]; d += 3) {
      const A = (dd) => { const keep = clamp((FUNNEL[1] - dd) / (FUNNEL[1] - FUNNEL[0]), 0, 1), b = -e.hw + (e.hw + 0.4) * keep; return this.net.sample(e, lp.s + s * dd, b * s); };
      const a = A(d), b = A(d + 3), l = hyp(b.x - a.x, b.z - a.z);
      B.box((a.x + b.x) / 2, 0, (a.z + b.z) / 2, 0.45, 0.85, l + 0.1, Math.atan2(b.x - a.x, b.z - a.z), (Math.round(d / 3) & 1) ? C('#ff7a1a') : C('#f2ede0'), (Math.round(d / 3) & 1) ? 0.8 : 0.25);
    }
    group.add(B.mesh(propMat));
  }
  disc(n, R, B) {
    const base = R.p.length / 3, N = 56, y = n.y + (n.y > 1 ? 0.055 : 0.04), big = n.edges.some((e) => n.r > e.hw + 1);
    if (!big) return;
    R.p.push(n.x, y, n.z); R.n.push(0, 1, 0); R.r.push(0, 0, n.r, 3); R.e.push(0);
    for (let q = 0; q <= N; q++) { const a = (q / N) * Math.PI * 2; R.p.push(n.x + Math.cos(a) * n.r, y, n.z + Math.sin(a) * n.r); R.n.push(0, 1, 0); R.r.push(n.r, a, n.r, 3); R.e.push(0); if (q) R.i.push(base, base + q + 1, base + q); }
    let prev = null;
    for (let q = 0; q <= N * 4; q++) {
      const a = (q / (N * 4)) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), hid = this.net.covered(n.x + cx * n.r, n.z + cz * n.r, n.y, n, 0.2), P = (o, h) => [n.x + cx * (n.r + o), n.y + h, n.z + cz * (n.r + o)];
      if (prev && !hid && !prev.hid) { const p = prev.P, c = [0.5, 0.49, 0.47]; B.quad(p(0, 0), P(0, 0), P(0.1, 0.85), p(0.1, 0.85), c); B.quad(p(0.1, 0.85), P(0.1, 0.85), P(0.4, 0.85), p(0.4, 0.85), c.map((v) => v * 1.18)); B.quad(p(0.4, 0.85), P(0.4, 0.85), P(0.5, n.y > 1 ? -1.2 : -0.1), p(0.5, n.y > 1 ? -1.2 : -0.1), c.map((v) => v * 0.75)); }
      prev = { P, hid };
    }
    if (n.y > 3) for (const [a, b] of [[0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) { const x = n.x + a * n.r, z = n.z + b * n.r, H = this.net.probe(x, z, 0, -2); if (!(H.inside && H.y < 2)) B.box(x, 0, z, 2, n.y - 1, 2, 0.78, [0.36, 0.35, 0.34]); }
  }

  *ground(i, j, group) {
    const N = 21, S = G / N, x0 = (i - 0.5) * G, z0 = (j - 0.5) * G, pos = [], col = [], wat = [], idx = [];
    const corner = (x, z) => { let r = 0, g = 0, b = 0; for (const [dx, dz] of [[-45, 0], [45, 0], [0, -45], [0, 45]]) { const p = PAL[biomeAt(x + dx, z + dz)] || PAL.green, t = noise2(x / 60, z / 60, 61); r += lerp(p[0][0], p[1][0], t) / 4; g += lerp(p[0][1], p[1][1], t) / 4; b += lerp(p[0][2], p[1][2], t) / 4; } return [r, g, b]; };
    for (let b = 0; b <= N; b++) for (let a = 0; a <= N; a++) {
      if (a === 0 && b % 3 === 2) yield;
      const x = x0 + a * S, z = z0 + b * S, l = land(x, z), w = 1 - clamp((l - 0.25) * 2, 0, 1), cl = this.net.clearance(x, z, 48), u = urban(x, z);
      const hill = smooth(12, 46, cl) * noise2(x / 55, z / 55, 62) * 7 * (1 - clamp(u * 3, 0, 1)) * smooth(0.6, 1, l);
      const c = corner(x, z), ct = clamp(u * 2.2, 0, 0.85) * (0.75 + 0.25 * noise2(x / 14, z / 14, 63)), sd = smooth(0.9, 0.55, l);
      pos.push(x, l < 0.45 ? -0.9 : hill - 0.06, z); col.push(...c.map((v, q) => lerp(lerp(v, CITYC[q], ct), SAND[q], sd))); wat.push(w, u, u < 0.15 ? FARM[biomeAt(x, z)] || 0 : 0);
    }
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { const q = b * (N + 1) + a; idx.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aW', new THREE.Float32BufferAttribute(wat, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, groundMat); m.receiveShadow = true; group.add(m);
  }

  // Tallest thing that can stand here without hiding a road from the camera.
  headroom(x, z, half) {
    for (let d = half + 1; d < 62; d += 3) if (this.net.clearance(x - Math.sin(CAM_YAW) * d, z - Math.cos(CAM_YAW) * d, 24) < 1) return Math.max(0, d - half) * Math.tan(CAM_PITCH) + 1.5;
    return 90;
  }
  *props(i, j, B, group) {
    const x0 = (i - 0.5) * G, z0 = (j - 0.5) * G, net = this.net, placed = [];
    for (const m of this.marks) if (hyp(m.c.x - x0 - G / 2, m.c.z - z0 - G / 2) < 320 && !m.placed) {
      // first clear lot found near downtown keeps the landmark
      for (let q = 0; q < 90 && !m.placed; q++) { const a = q * 2.4, d = 12 + q * 2.6, x = m.c.x + Math.cos(a) * d, z = m.c.z + Math.sin(a) * d; if (net.chunks.size && net.clearance(x, z, 40) > 27) m.placed = [x, z]; }
    }
    for (const m of this.marks) if (m.placed && m.placed[0] >= x0 && m.placed[0] < x0 + G && m.placed[1] >= z0 && m.placed[1] < z0 + G) {
      const L = new Batch(); m.f(L); const mesh = L.mesh(propMat); mesh.position.set(m.placed[0], 0, m.placed[1]); mesh.rotation.y = CAM_YAW; group.add(mesh); placed.push([m.placed[0], m.placed[1], 30]);
    }
    this.lots.set(`${i},${j}`, placed);
    const free = (x, z, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const l of this.lots.get(`${i + a},${j + b}`) || []) if (hyp(l[0] - x, l[1] - z) < l[2] + r) return false; return true; };
    const uc = urban(x0 + G / 2, z0 + G / 2), H = (q, k) => hash(i * 1000 + q, j, k), src = net.chunks.get(key(i, j));
    const lot = (x, z, w, d, ry, q, u) => {
      const cs = Math.cos(ry), sn = Math.sin(ry), half = hyp(w, d) / 2;
      if (land(x, z) < 0.85 || !free(x, z, Math.min(w, d) * 0.5)) return false;
      for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0.5], [0, -0.5]]) if (net.clearance(x + a * w * cs + b * d * sn, z - a * w * sn + b * d * cs, 24) < 4.6) return false;
      const h = Math.min(this.headroom(x, z, Math.min(w, d) / 2), 5 + H(q, 106) * 8 + u ** 1.5 * H(q, 107) ** 1.4 * 74);
      if (h < 4) return false;
      building(B, x, z, w, d, h, ry, (k) => H(q, 110 + k)); placed.push([x, z, half * 0.8]); return true;
    };
    if (src) { let q = 200; for (const e of src.edges) { if (e.type === 'ramp') continue; for (const sd of [-1, 1]) for (let s = 14; s < e.len - 10;) { if (++q % 4 === 0) yield; const w = 10 + H(q, 104) * 10, d = 10 + H(q, 105) * 8, p = net.sample(e, Math.min(e.len, s + w / 2)), o = (e.hw + 5.2 + d / 2) * sd, u = urban(p.x, p.z); if (u > 0.03 && H(q, 103) < 0.35 + u * 1.6 && !(e.loop && Math.abs(s - e.loop.s) < 34)) lot(p.x - p.tz * o, p.z + p.tx * o, d, w, Math.atan2(p.tx, p.tz), q, u); s += w + 2 + H(q, 108) * 6 * (1.2 - u); } } }
    if (uc > 0.02) for (let q = 0; q < 110; q++) { if (q % 6 === 5) yield; const x = x0 + H(q, 101) * G, z = z0 + H(q, 102) * G, u = urban(x, z); if (H(q, 103) < u * 2.4 + 0.12) lot(x, z, 9 + H(q, 104) * 9, 9 + H(q, 105) * 9, H(q, 109) < 0.8 ? 0.02 : 0.6, q, u); }
    // parking lots fill gaps between buildings
    if (uc > 0.04) for (let q = 0; q < 26; q++) {
      if (q % 4 === 3) yield;
      const x = x0 + H(q, 151) * G, z = z0 + H(q, 152) * G, u = urban(x, z), side = H(q, 153) < 0.5, ry = side ? 0 : Math.PI / 2, n2 = 4 + ((H(q, 154) * 4) | 0), w = n2 * 2.9, cs = side ? 1 : 0, sn = side ? 0 : 1;
      if (H(q, 155) > 0.35 + u * 2 || land(x, z) < 0.95 || !free(x, z, w * 0.42)) continue;
      let ok = true; for (const [a, b] of [[-0.5, -1], [0.5, -1], [0.5, 1], [-0.5, 1], [0, 0]]) if (net.clearance(x + a * w * cs + b * 3 * sn, z - a * w * sn + b * 3 * cs, 24) < 5.2) ok = false; if (!ok) continue;
      B.box(x, -0.02, z, w + 1, 0.09, 6.4, ry, [0.085, 0.086, 0.092]);
      for (let k = 0; k <= n2; k++) { const o = -w / 2 + k * 2.9; B.box(x + o * cs, 0.05, z - o * sn, 0.12, 0.04, 5, ry, [0.62, 0.6, 0.56]); if (k < n2 && H(q * 9 + k, 156) < 0.66) { const c = PARKED[(H(q * 9 + k, 157) * PARKED.length) | 0], m = o + 1.45; B.add(T.car, x + m * cs, 0.05, z - m * sn, 1, ry + (H(q * 9 + k, 158) < 0.5 ? Math.PI : 0) + (H(q * 9 + k, 159) - 0.5) * 0.06, c); } }
      placed.push([x, z, w * 0.45]);
    }
    const bio = biomeAt(x0 + G / 2, z0 + G / 2), n = Math.round(DENSITY[bio] * 4.6 * (1 - uc * 0.7));
    for (let q = 0; q < n; q++) {
      if (q % 16 === 15) yield;
      const x = x0 + H(q, 121) * G, z = z0 + H(q, 122) * G;
      if (noise2(x / 38, z / 38, 64) < 0.3 + H(q, 127) * 0.22 || land(x, z) < 0.92) continue;
      const list = TREES[biomeAt(x, z)] || TREES.green, k = ((v) => (v === 'hay' && urban(x, z) > 0.04 ? 'shrub' : v))(list[(H(q, 123) * list.length) | 0]), s = 0.75 + H(q, 124) * 0.65, tall = k === 'pine' || k === 'palm' || k === 'saguaro' || k === 'oak';
      const cl = net.clearance(x, z, 48); if (cl < (tall ? 3.4 : 2.2) || !free(x, z, 1.5)) continue;
      if (tall && this.headroom(x, z, 1.5) < 3.4 * s) continue;
      const y = smooth(12, 46, cl) * noise2(x / 55, z / 55, 62) * 7 * (1 - clamp(urban(x, z) * 3, 0, 1)) - 0.12, v = 0.85 + H(q, 125) * 0.3;
      B.add(T[k], x, y, z, s, H(q, 126) * 6.28, [v, v, v * 0.96]);
    }
    if (uc < 0.02) for (let q = 0; q < 3; q++) {
      const x = x0 + (0.15 + H(q, 131) * 0.7) * G, z = z0 + (0.15 + H(q, 132) * 0.7) * G, cl = net.clearance(x, z, 60), y = smooth(12, 46, cl) * noise2(x / 55, z / 55, 62) * 7 - 0.6;
      if (land(x, z) < 0.95) continue;
      if (bio === 'desert' && cl > 26 && H(q, 133) < 0.6) B.add(T.mesa, x, y - 1, z, 0.8 + H(q, 134) * 0.7, H(q, 135) * 6, null, 0.7 + H(q, 136) * 0.8);
      else if ((bio === 'plains' || bio === 'green') && cl > 14 && H(q, 133) < 0.4) { const ry = H(q, 135) * 6; B.add(T.barn, x, y, z, 1, ry); if (H(q, 137) < 0.6) B.add(T.silo, x + Math.cos(ry) * 9, y, z - Math.sin(ry) * 9, 1); }
    }
    // billboards: angled at the camera so they always read
    if (H(0, 141) < 0.55) for (let q = 0; q < 12; q++) {
      const x = x0 + H(q, 142) * G, z = z0 + H(q, 143) * G, cl = net.clearance(x, z, 40);
      if (cl < 5.5 || cl > 15 || !free(x, z, 5) || land(x, z) < 0.95 || this.headroom(x, z, 2) < 9) continue;
      const ry = CAM_YAW + (H(q, 144) - 0.5) * 0.7;
      for (const s of [-3, 3]) B.box(x + Math.cos(ry) * s, -0.3, z - Math.sin(ry) * s, 0.35, 5.2, 0.35, ry, [0.3, 0.28, 0.26]);
      B.box(x, 4.4, z, 10.4, 5.3, 0.35, ry, [0.22, 0.2, 0.2]);
      const m = new THREE.Mesh(BOARD, boardMat((H(q, 145) * BOARDS.length) | 0)); m.userData.shared = true; m.position.set(x + Math.sin(ry) * 0.22, 7.05, z + Math.cos(ry) * 0.22); m.rotation.y = ry; group.add(m); break;
    }
  }
}
const M4 = new THREE.Matrix4();
const QUAD = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI);
const POOL = new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2);
const BOARD = new THREE.PlaneGeometry(10, 5);
