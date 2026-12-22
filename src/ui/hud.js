import { STATIONS } from '../platform/radio.js';
import { icon, shield } from './icons.js';
import { drawUSA, cityNear, plate } from './usmap.js';
import { CITIES, STATES } from '../sim/usa.js';
import { TRAPS, MODS, MAX_LEVEL } from '../sim/upgrades.js';
import { DAWN, DRIFT } from '../sim/world.js';
import { CAM_YAW } from '../render/materials.js';

const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const num = (n) => Math.round(n).toLocaleString('en-US');
export const PAINTS = [['Torch red', '#c3121f', '#f3ead8'], ['Midnight', '#15181f', '#d8222c'], ['Racing green', '#0f4a35', '#f0d48a'], ['Bonneville', '#e9a21b', '#17181b'], ['Pacific', '#1a5fa8', '#f5f3ec'], ['Pearl', '#e8e4d8', '#1a4fa0']];

export class HUD {
  constructor(root, app) {
    this.app = app; this.root = root; this.c = {};
    root.innerHTML = `
<div class="hud" hidden>
  <div class="xp" role="progressbar" aria-label="Progress to next level"><i></i></div>
  <div class="tl"><div class="lvl"></div><div class="nums"><b class="score">0</b><span><em class="kills">0</em> wrecked</span></div></div>
  <div class="tc"><div class="clock"><small>DAWN IN</small><b>10:00</b></div><div class="stars" aria-label="Heat"></div></div>
  <div class="tr"><button class="mini" aria-label="Open map"><canvas width="184" height="184"></canvas></button><div class="where"><b></b><span></span></div></div>
  <div class="bc"><div class="speed"><b>0</b><small>MPH</small></div><div class="bars"><div class="bar hp"><i></i><span>BODY</span></div><div class="bar no"><i></i><span>NITRO</span></div><div class="bar dr"><i></i><span>DRIFT</span><kbd></kbd></div></div></div>
  <div class="traps"></div>
  <div class="bust" hidden><span>BUSTED</span><i></i><small>Keep moving</small></div>
  <div class="combo" hidden></div>
  <button class="radio" aria-label="Next radio station"><b></b><span></span></button>
  <button class="pausebtn" aria-label="Pause">II</button>
</div>
<div class="toasts" aria-live="polite"></div>
<div class="floats" aria-hidden="true"></div>
<div class="touch" hidden><div class="stick"><i></i></div><button class="tb nitro">NITRO</button><button class="tb drift">DRIFT</button><button class="tb brake">BRAKE</button></div>
<div class="vig" aria-hidden="true"></div>
<div class="screen" hidden></div>`;
    const q = (s) => root.querySelector(s);
    this.e = { hud: q('.hud'), xp: q('.xp i'), lvl: q('.lvl'), score: q('.score'), kills: q('.kills'), clock: q('.clock b'), clockL: q('.clock small'), stars: q('.stars'), mini: q('.mini canvas'), whereB: q('.where b'), whereS: q('.where span'), mph: q('.speed b'), hp: q('.hp i'), hpb: q('.hp'), no: q('.no i'), nob: q('.no'), dr: q('.dr i'), drb: q('.dr'), drk: q('.dr kbd'), tbd: q('.tb.drift'), traps: q('.traps'), bust: q('.bust'), bustI: q('.bust i'), combo: q('.combo'), toasts: q('.toasts'), floats: q('.floats'), touch: q('.touch'), stick: q('.stick'), knob: q('.stick i'), vig: q('.vig'), screen: q('.screen') };
    q('.mini').onclick = () => app.toggleMap(); q('.pausebtn').onclick = () => app.pause(); this.rd = q('.radio'); this.rd.onclick = () => app.tune(1);
    for (const n of ['nitro', 'drift', 'brake']) app.input.button(q(`.tb.${n}`), n);
    this.mx = this.e.mini.getContext('2d'); this.toastQ = []; this.sel = 0; this.hurt = 0;
  }
  radio() { const r = this.app.audio.radio, s = r.station; this.rd.firstChild.textContent = s.id === 'off' ? 'Radio off' : `${s.freq} ${s.name}`; this.rd.lastChild.textContent = r.title || s.genre; this.rd.style.animation = 'none'; void this.rd.offsetWidth; this.rd.style.animation = ''; }
  txt(k, v) { if (this.c[k] !== v) { this.c[k] = v; this.e[k].textContent = v; } }
  live(v) { this.e.hud.hidden = !v; this.e.touch.hidden = !(v && this.app.input.device === 'touch'); document.body.classList.toggle('playing', v); if (v) this.radio(); }

  update(w, dt) {
    const P = w.player, v = Math.hypot(P.vx, P.vz);
    this.txt('score', num(w.score)); this.txt('kills', num(w.kills)); this.txt('mph', String(Math.round(v * 3.1)));
    if (w.won) { this.txt('clockL', 'OVERTIME'); this.txt('clock', mmss(w.time - DAWN)); } else { this.txt('clockL', 'DAWN IN'); this.txt('clock', mmss(Math.max(0, DAWN - w.time))); }
    if (this.c.lv !== w.level) { this.c.lv = w.level; this.e.lvl.innerHTML = shield(w.level); }
    this.e.xp.style.transform = `scaleX(${Math.min(1, w.xp / w.xpNeed())})`;
    if (this.c.st !== w.stars) { this.c.st = w.stars; this.e.stars.innerHTML = Array.from({ length: 6 }, (_, i) => `<i class="${i < w.stars ? 'on' : ''}">★</i>`).join(''); this.e.stars.setAttribute('aria-label', `Heat ${w.stars} of 6`); }
    const h = P.hp / P.hpMax; this.e.hp.style.transform = `scaleX(${h})`; this.e.hpb.classList.toggle('low', h < 0.3); this.e.no.style.transform = `scaleX(${P.nitro / P.nitroMax})`; this.e.nob.classList.toggle('on', P.boosting);
    const dk = P.drift ? Math.min(1, P.driftT / DRIFT[1]) : 0, dl = !P.drift ? '' : P.driftT > DRIFT[1] ? 'b2' : P.driftT > DRIFT[0] ? 'b1' : 'b0'; this.e.dr.style.transform = `scaleX(${dk})`; this.txt('drk', { touch: '', pad: 'A' }[this.app.input.device] ?? 'Space');
    if (this.c.dl !== dl) { this.c.dl = dl; this.e.drb.className = `bar dr ${dl}`; this.e.tbd.classList.remove('b0', 'b1', 'b2'); if (dl) this.e.tbd.classList.add(dl); }
    const st = w.stateIdx >= 0 ? STATES[w.stateIdx].name : '', rt = P.edge?.route; this.txt('whereB', w.city ? w.city.name : rt ? `Interstate ${rt}` : 'Back roads'); this.txt('whereS', st);
    const b = w.busted > 0.02; if (this.e.bust.hidden === b) this.e.bust.hidden = !b; if (b) this.e.bustI.style.transform = `scaleX(${Math.min(1, w.busted)})`;
    if (w.combo >= 3) { this.e.combo.hidden = false; if (this.c.cb !== w.combo) { this.c.cb = w.combo; this.e.combo.innerHTML = `<b>${w.combo}</b><span>car pile-up</span>`; this.e.combo.style.animation = 'none'; void this.e.combo.offsetWidth; this.e.combo.style.animation = ''; } } else if (!this.e.combo.hidden) { this.e.combo.hidden = true; this.c.cb = 0; }
    const ids = Object.keys(w.owned).map((k) => k + w.owned[k]).join(); if (this.c.ids !== ids) { this.c.ids = ids; this.e.traps.innerHTML = Object.keys(w.owned).map((k) => { const l = w.owned[k], t = TRAPS[k]; return `<div class="tr-i ${t ? (l > MAX_LEVEL ? 'evo' : 'trap') : 'mod'}" data-k="${k}" title="${t ? (l > MAX_LEVEL ? t.evo.name : t.name) : MODS[k].name}">${icon((t || MODS[k]).icon)}<i></i><em>${l > MAX_LEVEL ? '★' : l}</em></div>`; }).join(''); this.cds = [...this.e.traps.querySelectorAll('.trap,.evo')].map((el) => [el.dataset.k, el.querySelector('i')]); }
    for (const [k, el] of this.cds || []) { const t = w.traps[k]; el.style.transform = `scaleY(${Math.max(0, Math.min(1, t.cd / (t.max || 1)))})`; }
    this.hurt = Math.max(0, this.hurt - dt * 1.8); this.e.vig.style.opacity = Math.min(1, this.hurt + (h < 0.3 ? 0.35 + 0.15 * Math.sin(performance.now() / 160) : 0)).toFixed(2);
    this.mt = (this.mt || 0) - dt; if (this.mt <= 0) { this.mt = 0.06; this.minimap(w); }
    if (this.app.input.device === 'touch') { const t = this.app.input.touch; this.e.stick.style.opacity = t.on ? 1 : 0; if (t.on) { this.e.stick.style.transform = `translate(${t.ox}px,${t.oy}px)`; this.e.knob.style.transform = `translate(${t.x * 46}px,${t.y * 46}px)`; } }
  }
  minimap(w) {
    const c = this.mx, P = w.player, S = 184, s = 0.44, h = P.edge && P.y > 5; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S); c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 2, 0, 7); c.clip(); c.fillStyle = 'rgba(16,28,23,.86)'; c.fillRect(0, 0, S, S);
    c.translate(S / 2, S / 2); c.rotate(CAM_YAW); c.scale(s, s); c.translate(-P.x, -P.z); c.lineCap = 'round';
    for (const lay of h ? [0, 1] : [1, 0]) for (const ch of w.net.chunks.values()) for (const e of ch.edges) { const hi = e.type !== 'street'; if (+hi !== lay) continue; if (Math.abs(e.x[0] - P.x) > 480 || Math.abs(e.z[0] - P.z) > 480) continue; c.beginPath(); for (let k = 0; k <= e.n; k += 4) k ? c.lineTo(e.x[k], e.z[k]) : c.moveTo(e.x[k], e.z[k]); c.lineTo(e.x[e.n], e.z[e.n]); c.lineWidth = e.type === 'highway' ? 22 : e.type === 'ramp' ? 12 : 13; c.strokeStyle = e.type === 'highway' ? (h ? '#5b93e0' : '#36598a') : e.type === 'ramp' ? '#4a77b4' : e.feature === 'loop' ? '#e08a2e' : h ? '#56645d' : '#a5b3aa'; c.stroke(); }
    const dot = (x, z, r, f) => { c.beginPath(); c.arc(x, z, r, 0, 7); c.fillStyle = f; c.fill(); }, fl = performance.now() % 500 < 250;
    for (const l of w.pickups.values()) for (const p of l) if (p.kind !== 'cash') dot(p.x, p.z, 9, p.kind === 'repair' ? '#ff6a5e' : p.kind === 'nitro' ? '#59b7ff' : '#cf9bff');
    for (const k of w.cops) if (!k.dead) dot(k.x, k.z, k.type === 'boss' ? 17 : 8.5, k.parked ? '#ffb52e' : fl ? '#ff3d3d' : '#4d7bff');
    c.translate(P.x, P.z); c.rotate(-P.h); c.beginPath(); c.moveTo(0, 19); c.lineTo(12, -13); c.lineTo(0, -7); c.lineTo(-12, -13); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.restore();
  }

  toast(title, sub = '', cls = '') {
    const el = $(`<div class="toast ${cls}"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>`); this.e.toasts.append(el); while (this.e.toasts.children.length > 2) this.e.toasts.firstChild.remove(); setTimeout(() => el.classList.add('out'), 2300); setTimeout(() => el.remove(), 2700);
  }
  float(x, y, text, cls = '') { if (this.e.floats.children.length > 22) return; const el = $(`<b class="${cls}">${text}</b>`); el.style.left = `${x}px`; el.style.top = `${y}px`; this.e.floats.append(el); setTimeout(() => el.remove(), 850); }

  // ---- screens -----------------------------------------------------------
  show(html, cls) { const s = this.e.screen; s.className = `screen ${cls}`; s.innerHTML = html; s.hidden = false; this.sel = 0; this.items = [...s.querySelectorAll('[data-nav]')]; return s; }
  hide() { this.e.screen.hidden = true; this.e.screen.innerHTML = ''; this.items = []; }
  focus(i) { if (!this.items?.length) return; this.sel = (i + this.items.length) % this.items.length; this.items[this.sel].focus({ preventScroll: false }); }
  nav(code) {
    if (this.e.screen.hidden || !this.items?.length) return;
    const d = { ArrowRight: 1, ArrowDown: 1, PadRight: 1, PadDown: 1, KeyD: 1, ArrowLeft: -1, ArrowUp: -1, PadLeft: -1, PadUp: -1, KeyA: -1 }[code];
    const a = document.activeElement, ctl = a?.matches?.('input,select');
    if (code === 'Escape' || code === 'PadB') return this.e.screen.querySelector('[data-back]')?.click();
    if (d && ctl) {
      if (!code.startsWith('Pad')) return; // the browser already handles arrow keys here
      if (code === 'PadLeft' || code === 'PadRight') { if (a.type === 'range') d > 0 ? a.stepUp(2) : a.stepDown(2); else if (a.type === 'checkbox') a.checked = d > 0; else a.selectedIndex = Math.max(0, Math.min(a.options.length - 1, a.selectedIndex + d)); a.dispatchEvent(new Event('input')); return; }
    }
    if (d) { const k = this.items.indexOf(a); this.focus(k < 0 ? (d > 0 ? 0 : -1) : k + d); } else if (code === 'PadA') (this.items.includes(a) ? a : this.items[0]).click();
    else if (/^Digit[1-4]$/.test(code) && this.e.screen.classList.contains('choose')) this.items[+code[5] - 1]?.click();
  }

  title(save, begin) {
    const seen = new Set(save.states); let city = save.city;
    const s = this.show(`
<div class="t-left">
  <h1><span>Outrun</span><span>Survivor</span></h1>
  <p class="lede">Every cop in the state is behind you. You can’t shoot them. Make them hit each other, and stay ahead until dawn.</p>
  <button class="go" data-nav>Drive</button>
  <div class="paints" role="group" aria-label="Paint">${PAINTS.map(([n, a, b], i) => `<button data-p="${i}" aria-label="${n}" title="${n}" class="${i === save.paint ? 'on' : ''}" style="--a:${a};--b:${b}"></button>`).join('')}</div>
  <p class="how"></p>
</div>
<div class="t-map">
  <div class="mhead"><h2>Start in <b class="cn"></b></h2><button class="link opts" data-nav>Settings</button></div>
  <canvas class="usa" role="img" aria-label="Map of the United States. Choose a starting city."></canvas>
  <div class="mfoot"><label>City <select data-nav>${[...CITIES].sort((a, b) => (a.name < b.name ? -1 : 1)).map((c) => `<option value="${c.name}|${c.st}">${c.name}, ${c.st}</option>`).join('')}</select></label><span><b>${seen.size}</b> of 48 states crossed</span>${save.best ? `<span>Best <b>${num(save.best)}</b></span>` : ''}</div>
</div>`, 'title');
    const cv = s.querySelector('.usa'), cn = s.querySelector('.cn'), sel = s.querySelector('select'); let hot = null;
    const draw = () => { const c = CITIES.find((q) => q.name === city) || CITIES[0]; cn.textContent = `${c.name}, ${c.st}`; sel.value = `${c.name}|${c.st}`; drawUSA(cv, { visited: seen, start: city, hot }); };
    const pos = (e) => { const r = cv.getBoundingClientRect(); return cityNear(cv, e.clientX - r.left, e.clientY - r.top); };
    cv.onpointermove = (e) => { const c = pos(e); if ((c?.name || null) !== hot) { hot = c?.name || null; cv.style.cursor = c ? 'pointer' : ''; cv.title = c ? `${c.name}, ${c.st}` : ''; draw(); } };
    cv.onpointerup = (e) => { const c = pos(e); if (c) { city = save.city = c.name; this.app.save(); this.app.audio.play('ui_click', 0.5); draw(); } };
    sel.onchange = () => { city = save.city = sel.value.split('|')[0]; this.app.save(); draw(); };
    s.querySelector('.go').onclick = () => begin(city);
    s.querySelector('.opts').onclick = () => this.app.options('title');
    for (const b of s.querySelectorAll('.paints button')) b.onclick = () => { save.paint = +b.dataset.p; this.app.save(); this.app.paint(); s.querySelectorAll('.paints button').forEach((q) => q.classList.toggle('on', q === b)); };
    this.how(); this.redraw = draw; requestAnimationFrame(draw); document.fonts?.ready.then(draw); this.focus(0);
  }
  how() {
    const h = this.e.screen.querySelector('.how'); if (!h) return; const d = this.app.input.device, pt = this.app.set.steering === 'point';
    h.innerHTML = d === 'touch' ? 'Drag anywhere to steer. Buttons on the right for drift, brake and nitro.' : d === 'pad' ? `<kbd>LS</kbd> steer <kbd>LT</kbd> brake <kbd>A</kbd> drift <kbd>X</kbd> nitro <kbd>☰</kbd> pause` : pt ? '<kbd>WASD</kbd> point the car <kbd>X</kbd> brake <kbd>Space</kbd> drift <kbd>Shift</kbd> nitro' : '<kbd>A</kbd><kbd>D</kbd> steer <kbd>S</kbd> brake <kbd>Space</kbd> drift <kbd>Shift</kbd> nitro <kbd>Tab</kbd> map<br>Or hold the left mouse button to steer at the cursor, right button for nitro.';
  }
  choose(list, level, done) {
    const s = this.show(`<h2>Next exit, level ${level}</h2><div class="cards">${list.map((c, i) => `
<button class="sign ${c.kind}" data-nav style="--d:${i * 55}ms"><span class="tab">${c.kind === 'evo' ? 'EVOLUTION' : c.kind === 'bonus' ? 'BONUS' : c.level === 1 ? 'NEW' : `LEVEL ${c.level}`}</span><span class="ic">${icon(c.icon)}</span><b>${c.name}</b><p>${c.text}</p>${c.evoWith && c.level === 1 ? `<small>Evolves with ${c.evoWith}</small>` : c.from ? `<small>Replaces ${c.from}</small>` : ''}</button>`).join('')}</div>`, 'choose');
    let ok = false; setTimeout(() => (ok = true), 450); // ignore the button you were already mashing
    s.querySelectorAll('.sign').forEach((b, i) => (b.onclick = () => ok && done(list[i].id))); this.focus(0);
  }
  map(w, close) {
    const s = this.show(`<div class="bigmap"><canvas></canvas><div class="mline"><b>${num(w.miles)} miles</b><span>${w.states.map((i) => plate(i, true)).join('')}</span><button class="go sm" data-nav>Keep driving</button></div></div>`, 'mapv');
    s.querySelector('.go').onclick = close; const cv = s.querySelector('canvas'); this.redraw = () => drawUSA(cv, { visited: new Set(w.states), route: w.route, here: w.player }); requestAnimationFrame(this.redraw); this.focus(0);
  }
  pauseMenu(w, a) { const s = this.show(`<div class="panel"><h2>Pulled over</h2><button class="go" data-nav data-a="resume">Keep driving</button><button class="alt" data-nav data-a="map">Map</button><button class="alt" data-nav data-a="opts">Settings</button><button class="alt" data-nav data-a="quit">End run</button></div>`, 'pausev'); s.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => a[b.dataset.a]())); this.focus(0); }
  settings(set, back) {
    const { app } = this, q = () => app.stage.q, val = (k) => (k in q() ? q()[k] : set[k]);
    const sw = (k, l) => `<label class="row"><span>${l}</span><input type="checkbox" data-nav data-k="${k}"></label>`;
    const rg = (k, l, a = 0, b = 1, s = 0.05) => `<label class="row"><span>${l}</span><span class="rg"><output></output><input type="range" data-nav min="${a}" max="${b}" step="${s}" data-k="${k}"></span></label>`;
    const se = (k, l, o) => `<label class="row"><span>${l}</span><select data-nav data-k="${k}">${o.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
    const s = this.show(`<div class="panel wide"><h2>Settings</h2><div class="setcols">
<section><h3>Graphics</h3>${se('gfx', 'Quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['custom', 'Custom']])}${rg('res', 'Resolution', 0.5, 1.5)}${se('shadows', 'Shadows', [[0, 'Off'], [1, 'Low'], [2, 'High'], [3, 'Ultra']])}${sw('reflect', 'Wet road reflections')}${sw('shade', 'Contact shading')}${sw('bloom', 'Glow')}${sw('lens', 'Shockwaves and speed blur')}${sw('rain', 'Rain')}${rg('particles', 'Smoke and debris', 0.2, 1, 0.1)}${sw('fps', 'Show frame rate')}</section>
<section><h3>Sound</h3>${se('radio', 'Radio', STATIONS.map((t) => [t.id, t.id === 'off' ? 'Off' : `${t.freq} ${t.name}`]))}${rg('master', 'Master')}${rg('music', 'Music')}${rg('sfx', 'Effects')}${rg('engine', 'Engine')}${rg('siren', 'Sirens')}${sw('mute', 'Mute everything')}</section>
<section><h3>Driving</h3>${se('steering', 'Steering', [['wheel', 'Left and right'], ['point', 'Go where I push']])}${sw('autoGas', 'Automatic gas')}${sw('help', 'Steering help')}${sw('shake', 'Screen shake')}${sw('rumble', 'Rumble')}</section></div><button class="go" data-nav data-back>Done</button></div>`, 'pausev setv');
    const els = [...s.querySelectorAll('[data-k]')], paint = () => els.forEach((i) => { const v = val(i.dataset.k); if (i.type === 'checkbox') i.checked = !!v; else i.value = v; const o = i.parentNode.querySelector('output'); if (o) o.textContent = `${Math.round(v * 100)}%`; });
    for (const i of els) i.oninput = () => {
      const k = i.dataset.k, v = i.type === 'checkbox' ? i.checked : i.type === 'range' || k === 'shadows' ? +i.value : i.value;
      if (k === 'gfx') { if (v === 'custom') set.custom = { ...q() }; set.gfx = v; } else if (k in q()) { set.custom = { ...q(), [k]: v }; set.gfx = 'custom'; } else if (k === 'radio') { app.audio.unlock(); app.audio.radio.tune(v); if (app.audio.driving) app.audio.music(app.audio.want, true); } else set[k] = v;
      if (k === 'gfx' || k in q()) app.gfx(); if (k === 'fps' && !v) this.fps(null);
      app.save(); app.audio.volumes(); paint(); if (['sfx', 'master'].includes(k)) app.audio.play('cash', 0.5, 1, 0.12);
    };
    paint(); s.querySelector('[data-back]').onclick = back; this.focus(0);
  }
  fps(v) { if (v === null) { this.fpsEl?.remove(); this.fpsEl = null; return; } if (!this.fpsEl) { this.fpsEl = document.createElement('div'); this.fpsEl.className = 'fps'; document.body.append(this.fpsEl); } const t = `${Math.round(v)} fps`; if (this.fpsEl.textContent !== t) this.fpsEl.textContent = t; }
  over(w, why, best, fresh, again, home) {
    const s = this.show(`<div class="endmap"><canvas></canvas></div><div class="panel end"><h2 class="${why}">${why === 'busted' ? 'Busted' : why === 'quit' ? 'Run over' : 'Wrecked'}</h2><p>${w.won ? 'You made it past dawn. ' : ''}${num(w.miles)} miles from ${w.startCity}${w.city && w.city.name !== w.startCity ? ` to ${w.city.name}` : ''}, ${w.states.length} ${w.states.length === 1 ? 'state' : 'states'}.</p>
<dl><div><dt>Score</dt><dd>${num(w.score)}${best ? '<em>Best yet</em>' : ''}</dd></div><div><dt>Time</dt><dd>${mmss(w.time)}</dd></div><div><dt>Cops wrecked</dt><dd>${num(w.kills)}</dd></div><div><dt>Biggest pile-up</dt><dd>${w.bestCombo}</dd></div><div><dt>Level</dt><dd>${w.level}</dd></div><div><dt>Close calls</dt><dd>${w.stats.near}</dd></div></dl>
<div class="plates">${w.states.map((i) => `<span class="pw">${plate(i, true)}${fresh.includes(i) ? '<em>new</em>' : ''}</span>`).join('')}</div><button class="go" data-nav>Drive again</button><button class="alt" data-nav>Change city</button></div>`, 'overv');
    const cv = s.querySelector('canvas'); this.redraw = () => drawUSA(cv, { visited: new Set(w.states), route: w.route, here: w.player }); requestAnimationFrame(this.redraw);
    s.querySelector('.go').onclick = again; s.querySelector('.alt').onclick = home; setTimeout(() => this.focus(0), 500);
  }
}
