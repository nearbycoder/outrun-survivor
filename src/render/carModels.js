// Procedural cars. Bodies are lofted from cross-section curves; panel lines and
// livery are painted onto a top-down projected canvas texture, which is exactly
// the side an isometric camera sees.
import * as THREE from 'three';
import { ADD, U, carPaint } from './materials.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
function curve(keys, x) { // keys: [[x, v]...] ascending
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const k = (q) => keys[Math.min(keys.length - 1, Math.max(0, q))], [x0] = k(i), [x1] = k(i + 1);
  const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  return cr(k(i - 1)[1], k(i)[1], k(i + 1)[1], k(i + 2)[1], t);
}

// spec: { z0, z1, w, b, hs, f, hc, inner } each a key list over z
export function loft(spec, tex, stations = 40, M = 24) {
  const pos = [], uv = [], idx = [];
  const at = (z) => {
    const w = curve(spec.w, z), b = curve(spec.b, z), hs = curve(spec.hs, z), f = curve(spec.f, z), hc = curve(spec.hc, z), i = spec.inner || 0.5;
    const half = [[0.86 * w, b], [w, b + 0.42 * (hs - b)], [0.985 * w, hs - 0.05], [0.84 * w, hs + f], [i * w, hc + 0.12 * f], [0, hc + (spec.crown || 0.02)]];
    return half.concat(half.slice(0, -1).reverse().map(([x, y]) => [-x, y]));
  };
  for (let s = 0; s <= stations; s++) {
    // cluster stations toward the ends so bumpers stay round
    const t = s / stations, z = spec.z0 + (spec.z1 - spec.z0) * (0.5 - 0.5 * Math.cos(Math.PI * t)), P = at(z), n = P.length - 1;
    for (let m = 0; m <= M; m++) {
      const u = (m / M) * n, i = Math.min(n - 1, u | 0), g = (q) => P[Math.max(0, Math.min(n, q))], k = u - i;
      const x = cr(g(i - 1)[0], g(i)[0], g(i + 1)[0], g(i + 2)[0], k), y = cr(g(i - 1)[1], g(i)[1], g(i + 1)[1], g(i + 2)[1], k);
      pos.push(x, y, z); uv.push(0.5 - x / tex.w, 0.5 + z / tex.l) /* mirrored so lettering reads from above */;
    }
  }
  const W = M + 1;
  for (let s = 0; s < stations; s++) for (let m = 0; m < M; m++) { const a = s * W + m; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
  for (const s of [0, stations]) { // caps
    const base = s * W, c = pos.length / 3; let y = 0;
    for (let m = 0; m <= M; m++) y += pos[(base + m) * 3 + 1];
    pos.push(0, y / W, pos[base * 3 + 2]); uv.push(0.5, 0.5 + pos[base * 3 + 2] / tex.l);
    for (let m = 0; m < M; m++) s ? idx.push(base + m, base + m + 1, c) : idx.push(base + m, c, base + m + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const flatUV = (g, u, v) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, u, v); return g; };
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function wheel(r, w, x, z) {
  return new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2).translate(x, r, z);
}

// ---- the hero -------------------------------------------------------------
// A long-nose, short-deck V8 coupe with a blower through the hood, side pipes
// and fat rear rubber.
export function buildHero(paint = '#c3121f', stripe = '#f3ead8') {
  const g = new THREE.Group(), tex = { w: 2.6, l: 5.2 };
  const body = {
    z0: -2.42, z1: 2.5,
    w: [[-2.42, 0.78], [-2.2, 0.96], [-1.45, 1.1], [-0.55, 0.95], [0.2, 0.9], [1.35, 1.03], [2.05, 0.93], [2.5, 0.6]],
    b: [[-2.42, 0.46], [-2, 0.27], [0, 0.2], [2, 0.23], [2.5, 0.36]],
    hs: [[-2.42, 0.72], [-1.9, 0.79], [-1.35, 0.82], [-0.4, 0.72], [0.3, 0.71], [1.35, 0.76], [2.1, 0.64], [2.5, 0.48]],
    f: [[-2.42, 0.02], [-1.9, 0.1], [-1.35, 0.17], [-0.5, 0.03], [0.3, 0.02], [0.8, 0.07], [1.35, 0.14], [1.9, 0.09], [2.5, 0]],
    hc: [[-2.42, 0.76], [-1.6, 0.85], [-0.5, 0.82], [0.6, 0.79], [1.4, 0.76], [2.1, 0.64], [2.5, 0.49]],
    crown: 0.035,
  };
  const map = canvasTex(1024, 2048, (c, W, H) => {
    const X = (x) => (0.5 + x / tex.w) * W, Y = (z) => (0.5 - z / tex.l) * H, S = W / tex.w;
    c.fillStyle = paint; c.fillRect(0, 0, W, H);
    // soft shading toward the sills
    const gr = c.createLinearGradient(X(-1.1), 0, X(1.1), 0);
    gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(0.2, 'rgba(0,0,0,0)'); gr.addColorStop(0.8, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.45)');
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = stripe;
    for (const s of [-1, 1]) { c.fillRect(X(s * 0.24) - 0.115 * S, 0, 0.23 * S, H); c.fillRect(X(s * 0.41) - 0.018 * S, 0, 0.036 * S, H); }
    c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 5; c.lineJoin = 'round';
    const path = (pts, close) => { c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); if (close) c.closePath(); c.stroke(); };
    path([[-0.6, 0.72], [-0.62, 1.9], [-0.4, 2.12], [0.4, 2.12], [0.62, 1.9], [0.6, 0.72]], true); // hood
    for (const s of [-1, 1]) {
      path([[s * 1.1, 0.5], [s * 0.72, 0.52], [s * 0.7, -0.62], [s * 1.1, -0.72]]); // doors
      c.fillStyle = 'rgba(0,0,0,.75)';
      for (let q = 0; q < 3; q++) c.fillRect(X(s * 0.86) - 0.05 * S, Y(0.98 - q * 0.13), 0.1 * S, 0.055 * S); // fender gills
    }
    path([[-0.62, -1.95], [0.62, -1.95]]);
    c.fillStyle = 'rgba(10,8,8,.9)'; c.fillRect(X(-0.3), Y(1.55), 0.6 * S, 0.78 * S); // hole for the blower
  });
  const paintMat = carPaint(new THREE.MeshPhysicalMaterial({ map, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.25 }), 'hero', 0.8);
  const chrome = new THREE.MeshStandardMaterial({ color: '#e8ebef', metalness: 1, roughness: 0.14, envMapIntensity: 1.7 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#121214', roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: '#0a0a0b', roughness: 0.7 });
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };

  add(loft(body, tex, 56, 32), paintMat);
  const cabin = (gw, gh) => ({ // fastback tapering to a boat-tail
    z0: -1.95, z1: 0.62, inner: 0.55, crown: 0.015,
    w: [[-1.95, 0.3 * gw], [-1.3, 0.6 * gw], [-0.5, 0.72 * gw], [0.1, 0.7 * gw], [0.62, 0.64 * gw]],
    b: [[-1.95, 0.72], [0.62, 0.7]],
    hs: [[-1.95, 0.82], [-1.3, 0.97 * gh], [-0.55, 1.06 * gh], [-0.05, 1.05 * gh], [0.62, 0.78]],
    f: [[-1.95, 0], [-0.55, 0.05], [0, 0.04], [0.62, 0]],
    hc: [[-1.95, 0.85], [-1.35, 1.06 * gh], [-0.6, 1.21 * gh], [-0.12, 1.2 * gh], [0.62, 0.8]],
  });
  // One skin for the greenhouse: glass with the roof, pillars and split-window
  // spine painted on, so nothing can z-fight.
  const top = canvasTex(1024, 2048, (c, W, H) => {
    const X = (x) => (0.5 + x / tex.w) * W, Y = (z) => (0.5 - z / tex.l) * H, S = W / tex.w;
    c.fillStyle = '#070b10'; c.fillRect(0, 0, W, H);
    const poly = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); c.closePath(); c.fill(); };
    const roof = [[-0.62, 0.02], [0.62, 0.02], [0.66, -0.5], [0.6, -0.92], [0.05, -1.0], [0.05, -1.95], [-0.05, -1.95], [-0.05, -1.0], [-0.6, -0.92], [-0.66, -0.5]];
    poly(roof, paint); c.save(); c.beginPath(); roof.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z)))); c.clip(); c.fillStyle = stripe; for (const s of [-1, 1]) { c.fillRect(X(s * 0.24) - 0.115 * S, 0, 0.23 * S, Y(-1.0)); c.fillRect(X(s * 0.41) - 0.018 * S, 0, 0.036 * S, Y(-1.0)); } c.restore();
    for (const s of [-1, 1]) { poly([[s * 0.55, 0.03], [s * 0.63, 0.03], [s * 0.72, 0.7], [s * 0.63, 0.7]], paint); poly([[s * 0.5, -0.9], [s * 0.9, -0.8], [s * 0.6, -2], [s * 0.2, -2]], paint); poly([[s * 0.1, -1.05], [s * 0.42, -1.0], [s * 0.3, -1.62], [s * 0.1, -1.72]], '#070b10'); }
    c.fillStyle = 'rgba(150,185,215,.16)'; c.beginPath(); c.moveTo(X(-0.5), Y(0.12)); c.lineTo(X(-0.1), Y(0.12)); c.lineTo(X(-0.35), Y(0.6)); c.lineTo(X(-0.6), Y(0.6)); c.fill();
  });
  add(loft(cabin(1, 1), tex, 34, 26), new THREE.MeshPhysicalMaterial({ map: top, metalness: 0.25, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 }));

  // blower, scoop and carb hat
  add(box(0.44, 0.24, 0.62, 0, 0.9, 1.15), chrome);
  for (let q = 0; q < 6; q++) add(box(0.47, 0.018, 0.045, 0, 1.03, 0.9 + q * 0.1), chrome);
  const scoop = add(new THREE.CylinderGeometry(0.24, 0.27, 0.42, 4, 1).rotateY(Math.PI / 4).rotateX(-0.12).translate(0, 1.13, 1.17), chrome); scoop.scale.set(1, 1, 1);
  add(box(0.34, 0.12, 0.06, 0, 1.2, 1.39), dark);
  for (const x of [-0.1, 0, 0.1]) add(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12).rotateX(Math.PI / 2).translate(x, 1.2, 1.43), new THREE.MeshStandardMaterial({ color: '#d2202a', roughness: 0.4 }));
  add(new THREE.TorusGeometry(0.1, 0.035, 8, 18).translate(0, 0.9, 1.5), rubber);

  // side pipes, bumpers, lights
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.075, 0.075, 1.75, 12).rotateX(Math.PI / 2).translate(s * 1.0, 0.27, -0.1), chrome);
    add(new THREE.CylinderGeometry(0.095, 0.095, 0.3, 12).rotateX(Math.PI / 2).translate(s * 1.02, 0.27, -1.0), chrome);
    add(box(0.5, 0.07, 0.09, s * 0.52, 0.5, 2.42), chrome); add(box(0.46, 0.07, 0.09, s * 0.52, 0.55, -2.42), chrome);
    const mir = add(new THREE.SphereGeometry(0.09, 10, 8), chrome); mir.scale.set(1, 0.8, 0.7); mir.position.set(s * 0.93, 0.86, 0.42);
  }
  const head = new THREE.MeshBasicMaterial({ color: '#fff4d8' }), tail = new THREE.MeshBasicMaterial({ color: '#ff1a14' });
  for (const s of [-1, 1]) {
    for (const x of [0.5, 0.72]) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8).scale(1, 0.8, 0.6).translate(s * x, 0.56 - (x - 0.5) * 0.12, 2.3 - (x - 0.5) * 0.5), head));
    for (const x of [0.36, 0.6]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.08, 16).rotateX(Math.PI / 2).translate(s * x, 0.68, -2.4), tail));
  }
  // wheels: skinny-ish front, steamroller rear
  const wheels = [];
  const rim = (r, w) => mergeGeometries([
    new THREE.CylinderGeometry(r * 0.66, r * 0.6, w * 1.02, 20).toNonIndexed(), new THREE.TorusGeometry(r * 0.66, 0.03, 6, 22).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, w * 0.5, 0).toNonIndexed(),
  ]);
  for (const [x, z, r, w] of [[0.88, 1.42, 0.33, 0.26], [-0.88, 1.42, 0.33, 0.26], [0.92, -1.38, 0.39, 0.42], [-0.92, -1.38, 0.39, 0.42]]) {
    add(new THREE.CylinderGeometry(r * 1.13, r * 1.13, 0.2, 24).rotateZ(Math.PI / 2).translate(Math.sign(x) * (Math.abs(x) + w / 2 - 0.12), r + 0.02, z), dark);
    const p = new THREE.Group(), sp = new THREE.Group();
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 26), rubber), h = new THREE.Mesh(rim(r, w), chrome);
    t.castShadow = true; sp.add(t, h);
    for (let q = 0; q < 5; q++) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * 1.1, 0.03, 0.05), dark); b.position.y = (w / 2) * Math.sign(x) * -1.04; b.rotation.y = (q * Math.PI) / 5; sp.add(b); }
    sp.rotation.z = Math.PI / 2;
    p.position.set(x + Math.sign(x) * 0.06, r, z); p.add(sp);
    p.userData = { spin: sp, front: z > 0, r };
    g.add(p); wheels.push(p);
  }
  // exhaust flames, shown on nitro
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 5), transparent: true, opacity: 0.9, ...ADD, depthWrite: false });
  const flames = [];
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.5, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.75), flameMat); f.position.set(s * 1.02, 0.28, -1.12); f.visible = false; g.add(f); flames.push(f); }
  // neon underglow in the body colour, after dark
  const ug = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 9).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...ADD, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { uNight: U.uNight, c: { value: new THREE.Color(paint).lerp(new THREE.Color('#ff7a3a'), 0.25) } },
    vertexShader: 'varying vec2 v; void main(){ v = (uv - 0.5) * vec2(6.4, 9.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 v; uniform float uNight; uniform vec3 c; void main(){ vec2 q = max(abs(v) - vec2(0.75, 1.9), 0.0); float d = max(0.0, 1.0 - length(q) / 2.3); gl_FragColor = vec4(c * d * d * d * 2.6 * uNight, 1.0); }' }));
  ug.position.y = 0.07; ug.renderOrder = 3; g.add(ug);
  g.scale.setScalar(1.08);
  g.userData = { wheels, flames, tail, head, paintMat };
  return g;
}

// ---- everyone else --------------------------------------------------------
const boxy = (L, W, H, o = {}) => {
  const n = L / 2, d = o.deck ?? 0.82;
  return { z0: -n, z1: n, inner: 0.6, crown: 0.02,
    w: [[-n, W * 0.86], [-n + 0.3, W * 0.98], [0, W], [n - 0.5, W * 0.98], [n, W * 0.8]],
    b: [[-n, 0.42], [-n + 0.5, 0.26], [n - 0.5, 0.26], [n, 0.38]],
    hs: [[-n, H * 0.84], [-n + 0.5, H * d], [0, H * 0.84], [n - 0.7, H * 0.8], [n, H * 0.66]],
    f: [[-n, 0.03], [n, 0.03]], hc: [[-n, H * 0.88], [-n + 0.6, H * (d + 0.06)], [0, H * 0.9], [n - 0.7, H * 0.84], [n, H * 0.68]] };
};
const cab = (z0, z1, W, y0, y1, rakeF = 0.6, rakeR = 0.5) => ({ z0, z1, inner: 0.6, crown: 0.02,
  w: [[z0, W * 0.84], [z0 + rakeR, W * 0.86], [z1 - rakeF, W * 0.86], [z1, W * 0.84]], b: [[z0, y0 - 0.1], [z1, y0 - 0.1]],
  hs: [[z0, y0], [z0 + rakeR, y1 - 0.09], [z1 - rakeF, y1 - 0.09], [z1, y0]], f: [[z0, 0.02], [z1, 0.02]], hc: [[z0, y0 + 0.02], [z0 + rakeR, y1], [z1 - rakeF, y1], [z1, y0 + 0.02]] });

const TYPES = {
  cruiser: { L: 5.2, W: 1.08, H: 1.0, cab: [-1.75, 1.0, 0.98, 1.5], wheel: 0.35, bar: [0, 1.56, -0.3, 1.25], roof: [-1.15, 0.35] },
  interceptor: { L: 5.1, W: 1.08, H: 0.92, cab: [-1.9, 0.9, 0.9, 1.34, 0.85, 1.0], wheel: 0.37, bar: [0, 1.4, -0.3, 1.0], roof: [-0.85, 0.05] },
  suv: { L: 5.5, W: 1.18, H: 1.22, cab: [-2.6, 1.05, 1.2, 1.98, 0.6, 0.3], wheel: 0.43, bar: [0, 2.05, 0.05, 1.35], roof: [-2.25, 0.4] },
  swat: { L: 7.4, W: 1.38, H: 1.35, cab: [-3.6, 2.2, 1.3, 2.75, 0.7, 0.12], wheel: 0.55, bar: [0, 2.82, 1.2, 1.6], roof: [-3.45, 1.45] },
  boss: { L: 8.2, W: 1.62, H: 1.6, cab: [-3.2, 1.9, 1.55, 2.9, 0.8, 0.5], wheel: 0.72, bar: [0, 3.0, 0.2, 2.0], roof: [-2.6, 1.05] },
};
export const BARS = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.bar]));

function livery(type, T, tex) {
  const swat = type === 'swat', boss = type === 'boss', icpt = type === 'interceptor';
  return canvasTex(512, 1024, (c, W, H) => {
    const X = (x) => (0.5 + x / tex.w) * W, Y = (z) => (0.5 - z / tex.l) * H, S = W / tex.w, [z0, z1, y0, y1, rf = 0.6, rr = 0.5] = T.cab, [r0, r1] = T.roof;
    const base = swat ? '#1b2129' : boss ? '#17181b' : icpt ? '#20262e' : '#15171b', pale = swat ? '#2b3540' : boss ? '#b08a3c' : icpt ? '#dfe5ea' : '#eef1f3';
    c.fillStyle = base; c.fillRect(0, 0, W, H);
    c.fillStyle = pale;
    if (!swat) { c.fillRect(0, Y(boss ? 1.3 : 0.75), W, (boss ? 2.6 : 1.75) * S); } // doors
    if (icpt) { c.fillStyle = '#2f6fd8'; c.fillRect(X(-0.12), 0, 0.24 * S, H); }
    // glass, then roof skin
    const Wc = T.W * 0.84;
    c.fillStyle = '#0b1016'; c.fillRect(X(-Wc), Y(z1 + 0.04), Wc * 2 * S, (z1 - z0 + 0.08) * S);
    c.fillStyle = 'rgba(120,160,190,.25)'; c.fillRect(X(-Wc * 0.8), Y(z1 - 0.1), Wc * 0.7 * S, 0.3 * S);
    c.fillStyle = pale; c.fillRect(X(-Wc * 0.93), Y(r1), Wc * 1.86 * S, (r1 - r0) * S);
    c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 3;
    c.strokeRect(X(-T.W * 0.74), Y(T.L / 2 - 0.35), T.W * 1.48 * S, (T.L / 2 - 0.4 - z1) * S);
    // aerial lettering, as on real patrol roofs
    const text = (s, x, z, size, col) => { c.save(); c.translate(X(x), Y(z)); c.fillStyle = col; c.font = `900 ${size * S}px "Overpass Variable", Overpass, Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, 0, 0, 1.7 * T.W * S); c.restore(); };
    if (swat) { text('SWAT', 0, -1.6, 1.0, '#e8edf0'); text('07', 0, -2.7, 0.8, '#e8edf0'); }
    else if (boss) { text('SHERIFF', 0, 2.95, 0.75, '#e9c87a'); text('★', 0, -0.9, 2.0, '#17181b'); text('No.1', 0, -3.6, 0.6, '#e9c87a'); }
    else { text('POLICE', 0, (T.L / 2 + z1) / 2, 0.52, '#eef1f3'); text(type === 'suv' ? 'K9' : icpt ? '88' : '42', 0, (r0 + r1) / 2 - (type === 'suv' ? 0.5 : 0.28), 0.78, icpt ? '#20262e' : '#15171b'); }
    c.fillStyle = '#0c0c0e'; c.fillRect(0, H - 8, 8, 8); // rubber swatch
    c.fillStyle = '#c9ced4'; c.fillRect(10, H - 8, 8, 8); // metal swatch
    c.fillStyle = '#fff3cf'; c.fillRect(20, H - 8, 8, 8); // lamp swatch
    c.fillStyle = '#c81414'; c.fillRect(30, H - 8, 8, 8);
  });
}
const SW = { rubber: [4 / 512, 4 / 1024], metal: [14 / 512, 4 / 1024], lamp: [24 / 512, 4 / 1024], tail: [34 / 512, 4 / 1024] };

export function buildCop(type) {
  const T = TYPES[type], tex = { w: T.W * 2.3, l: T.L + 0.3 }, parts = [], n = T.L / 2;
  parts.push(loft(boxy(T.L, T.W, T.H), tex, 18, 16));
  const [z0, z1, y0, y1, rf, rr] = T.cab;
  parts.push(loft(cab(z0, z1, T.W, y0, y1, rf, rr), tex, 14, 14));
  const wz = n - (type === 'swat' || type === 'boss' ? 1.35 : 0.95), rw = T.wheel;
  for (const s of [-1, 1]) for (const z of type === 'swat' ? [wz, -wz + 0.5, -wz - 0.55] : [wz, -wz]) parts.push(flatUV(wheel(rw, 0.3, s * (T.W - 0.1 + (type === 'boss' ? 0.12 : 0)), z), ...SW.rubber));
  parts.push(flatUV(box(T.W * 1.3, 0.34, 0.12, 0, 0.55, n + 0.06), ...SW.rubber)); // push bar
  for (const s of [-1, 1]) {
    parts.push(flatUV(box(0.34, 0.14, 0.1, s * T.W * 0.66, T.H * 0.66, n - 0.03), ...SW.lamp));
    parts.push(flatUV(box(0.34, 0.14, 0.08, s * T.W * 0.66, T.H * 0.74, -n - 0.01), ...SW.tail));
  }
  if (type === 'swat') parts.push(flatUV(new THREE.CylinderGeometry(0.42, 0.5, 0.22, 14).translate(0, y1 + 0.1, -0.4), ...SW.rubber));
  if (type === 'boss') for (const s of [-1, 1]) parts.push(flatUV(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 8).translate(s * 1.0, 2.6, -2.9), ...SW.metal));
  const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  const mat = carPaint(new THREE.MeshStandardMaterial({ map: livery(type, T, tex), roughness: 0.38, metalness: 0.15, envMapIntensity: 0.9 }), 'cop', 0.5);
  return { geo, mat };
}
export function buildCiv(big) {
  const T = big ? { L: 7.8, W: 1.32, H: 1.2 } : { L: 4.8, W: 1.03, H: 0.95 }, tex = { w: T.W * 2.3, l: T.L + 0.3 }, n = T.L / 2, parts = [];
  parts.push(loft(boxy(T.L, T.W, T.H), tex, 16, 14));
  parts.push(big ? box(T.W * 1.94, 2.0, 5.1, 0, 1.9, -1.25) : loft(cab(-1.7, 0.95, T.W, 0.92, 1.42), tex, 12, 12));
  if (big) { flatUV(parts[1], 0.5, 0.35); parts.push(loft(cab(1.4, 3.3, T.W, 1.2, 2.2, 0.6, 0.1), tex, 8, 10)); }
  for (const s of [-1, 1]) {
    for (const z of [n - 0.95, -n + 1]) parts.push(flatUV(wheel(big ? 0.48 : 0.34, 0.28, s * (T.W - 0.08), z), ...SW.rubber));
    parts.push(flatUV(box(0.3, 0.13, 0.1, s * T.W * 0.66, T.H * 0.66, n - 0.03), ...SW.lamp)); parts.push(flatUV(box(0.3, 0.13, 0.08, s * T.W * 0.66, T.H * 0.74, -n - 0.01), ...SW.tail));
  }
  const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  const map = canvasTex(256, 512, (c, W, H) => {
    const Y = (z) => (0.5 - z / tex.l) * H, S = W / tex.w;
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
    if (!big) { c.fillStyle = '#10151b'; c.fillRect(W * 0.13, Y(0.95), W * 0.74, 2.65 * S); c.fillStyle = '#fff'; c.fillRect(W * 0.17, Y(0.32), W * 0.66, 1.4 * S); }
    else { c.fillStyle = '#10151b'; c.fillRect(W * 0.1, Y(3.3), W * 0.8, 0.7 * S); c.fillStyle = '#e8e4da'; c.fillRect(W * 0.3, H * 0.55, W * 0.4, H * 0.2); }
    c.fillStyle = '#0c0c0e'; c.fillRect(0, H - 8, 6, 8); c.fillStyle = '#fff3cf'; c.fillRect(10, H - 8, 6, 8); c.fillStyle = '#c81414'; c.fillRect(15, H - 8, 6, 8);
  });
  return { geo, mat: carPaint(new THREE.MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.1 }), 'civ', 0.35) };
}
export function buildHeli() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: '#10233f', roughness: 0.4, metalness: 0.3 }), w = new THREE.MeshStandardMaterial({ color: '#e8edf2', roughness: 0.5 }), k = new THREE.MeshStandardMaterial({ color: '#0b0d10', roughness: 0.2 });
  const a = (geo, mat) => { const q = new THREE.Mesh(geo, mat); q.castShadow = true; g.add(q); return q; };
  a(new THREE.SphereGeometry(1.5, 20, 14).scale(0.95, 0.95, 1.7), m); a(new THREE.SphereGeometry(1.25, 18, 12).scale(0.95, 0.85, 1.1).translate(0, 0.1, 1.45), k);
  a(new THREE.CylinderGeometry(0.42, 0.16, 5.2, 10).rotateX(Math.PI / 2).translate(0, 0.35, -4.4), m); a(box(0.12, 1.5, 0.9, 0, 0.9, -6.8), w); a(box(2, 0.1, 0.5, 0, 0.4, -6.2), w);
  a(box(1.95, 0.3, 1.6, 0, -0.1, -0.4), w);
  for (const s of [-1, 1]) { a(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 6).rotateX(Math.PI / 2).translate(s * 1.15, -1.7, 0.2), k); a(box(0.08, 0.9, 0.08, s * 1.0, -1.3, 0.8), k); a(box(0.08, 0.9, 0.08, s * 1.0, -1.3, -0.5), k); }
  const rotor = new THREE.Group();
  for (let q = 0; q < 2; q++) { const b = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.36), k); b.rotation.y = (q * Math.PI) / 2; b.castShadow = true; rotor.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#aab4c0', transparent: true, opacity: 0.12, depthWrite: false }));
  rotor.add(disc); rotor.position.y = 1.65; g.add(rotor);
  g.userData.rotor = rotor; g.scale.setScalar(1.15);
  return g;
}
