import '@fontsource-variable/overpass';
import './ui/game.css';
import * as THREE from 'three';
import { World, DAWN } from './sim/world.js';
import { CITIES } from './sim/usa.js';
import { botInput } from './sim/bot.js';
import { Stage } from './render/stage.js';
import { FX } from './render/fx.js';
import { Views } from './render/views.js';
import { Scenery } from './render/scenery.js';
import { U } from './render/materials.js';
import { Input } from './platform/input.js';
import { Audio } from './platform/audio.js';
import { HUD, PAINTS } from './ui/hud.js';

const Q = new URLSearchParams(location.search), KEY = 'outrun-survivor';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const V = new THREE.Vector3(), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const COPC = ['#15171b', '#eef1f3', '#eef1f3', '#0b1016', '#9aa4ad'];

class App {
  constructor() {
    const s = load(); this.data = { city: 'Los Angeles', paint: 0, states: [], best: 0, ...s, set: { master: 1, music: 0.7, sfx: 0.8, engine: 0.8, siren: 0.7, mute: false, gfx: 'auto', custom: {}, fps: false, radio: 'score', steering: 'wheel', autoGas: true, help: true, shake: !matchMedia('(prefers-reduced-motion: reduce)').matches, rumble: true, ...s.set } }; this.set = this.data.set;
    this.canvas = document.getElementById('view'); this.stage = new Stage(this.canvas); this.fx = new FX(this.stage.scene); this.views = new Views(this.stage, this.fx); this.input = new Input(this.set); this.audio = new Audio(this.set); this.hud = new HUD(document.getElementById('ui'), this);
    this.audio.radio.onChange = () => this.hud.radio(); this.input.bind(this.canvas); this.input.onDevice = () => { document.body.dataset.device = this.input.device; this.hud.how(); if (this.state === 'play') this.hud.live(true); }; this.input.onAction = (c) => this.action(c); document.body.dataset.device = this.input.device;
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => this.audio.unlock()); document.addEventListener('visibilitychange', () => { if (document.hidden) { this.pause(); this.audio.ctx?.suspend(); } else this.audio.ctx?.resume(); }); addEventListener('resize', () => this.hud.redraw?.());
    if (CITIES.some((c) => c.name === Q.get('city'))) this.data.city = Q.get('city'); this.paint(); this.slow = 1; this.fps = 60; this.slowT = 0; this.last = performance.now(); this.embed = Q.has('attract'); this._bot = botInput;
    if (Q.has('gfx')) this.set.gfx = Q.get('gfx'); this.gfx(); if (Q.has('go')) { this.data.set = this.set; this.begin(this.data.city); } else this.home(); this.ready();
  }
  // Everything the run will need is compiled before the loading screen lifts.
  async ready() {
    this.views.warm(); try { await this.stage.warm(); } catch { /* compile lazily instead */ }
    this.last = performance.now(); requestAnimationFrame((t) => { this.frame(t); document.getElementById('load')?.classList.add('out'); setTimeout(() => document.getElementById('load')?.remove(), 500); });
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode */ } }
  paint() { const [, a, b] = PAINTS[this.data.paint] || PAINTS[0]; this.views.setPaint(a, b); }
  world(o) {
    this.views.reset(); this.scenery?.clear(); this.w = new World(o); this.w.startCity = o.city; this.scenery = new Scenery(this.stage.scene, this.w.net); const P = this.w.player; this.scenery.update(P.x, P.z, true); this.stage.setDay(0); this.stage.look.y = P.y; this.stage.off.set(0, 0); this.stage.follow(P, 0, true);
  }
  home() {
    this.state = 'title'; const cs = ['Las Vegas', 'Miami', 'Los Angeles', 'Denver', 'New York', 'St. Louis']; this.world({ seed: 1 + ((Math.random() * 1e6) | 0), city: cs[(Math.random() * cs.length) | 0], attract: true }); this.w.time = this.embed ? 260 : 55; if (this.embed) for (const k of ['oil', 'oil', 'barrel', 'barrel', 'emp', 'cable', 'cable']) this.w.take(k); this.w.take('barrel'); this.w.take('oil'); this.w.take('magnet');
    this.hud.live(false); this.input.active = false; this.stage.focus = this.embed ? null : { span: 60, dx: -7, dz: 7 }; if (this.embed) { this.hud.hide(); document.body.classList.add('embed'); } else this.hud.title(this.data, (c) => this.begin(c)); this.audio.music('title');
  }
  begin(city) { this.audio.unlock(); this.audio.play('ui_click', 0.6); this.city = city; this.world({ seed: Q.has('seed') ? +Q.get('seed') : 1 + ((Math.random() * 1e9) | 0), city }); this.state = 'play'; this.stage.focus = null; this.hud.hide(); this.hud.c = {}; this.hud.live(true); this.input.active = true; this.overT = 0; this.tip = 7; this.audio.music('chase_1'); this.canvas.focus(); if (Q.has('t')) this.w.time = +Q.get('t'); }
  action(c) {
    const s = this.state;
    if (c === 'blur') return this.pause();
    if (s === 'play') { if (c === 'Escape' || c === 'KeyP' || c === 'PadStart') this.pause(); else if (c === 'Tab' || c === 'PadSelect') this.toggleMap(); else if (c === 'KeyE' || c === 'DpadDown') this.tune(1); else if (c === 'KeyQ' || c === 'DpadUp') this.tune(-1); else if (c === 'KeyM') { this.set.mute = !this.set.mute; this.audio.volumes(); this.save(); this.hud.toast(this.set.mute ? 'Sound off' : 'Sound on', '', 'blue'); } return; }
    if (s === 'pause' && (c === 'Escape' || c === 'KeyP' || c === 'PadStart')) return this.resume(); if (s === 'map' && ['Escape', 'Tab', 'PadSelect', 'PadB', 'PadStart'].includes(c)) return this.resume();
    this.hud.nav(c);
  }
  resume() { this.hud.hide(); this.state = 'play'; this.input.active = true; this.input.keys.clear(); this.hud.live(true); }
  pause() { if (this.state !== 'play' || this.w.over) return; this.state = 'pause'; this.input.active = false; this.hud.pauseMenu(this.w, { resume: () => this.resume(), map: () => { this.state = 'play'; this.toggleMap(); }, opts: () => this.options('pause'), quit: () => { this.resume(); this.w.end('quit'); } }); }
  options(back) { this.hud.settings(this.set, () => { if (back === 'title') this.hud.title(this.data, (c) => this.begin(c)); else { this.state = 'play'; this.pause(); } }); }
  toggleMap() { if (this.state === 'map') return this.resume(); if (this.state !== 'play' || this.w.over) return; this.state = 'map'; this.input.active = false; this.hud.map(this.w, () => this.resume()); }
  screen(P, y = 1) { V.set(P.x, P.y + y, P.z).project(this.stage.cam); return { x: (V.x * 0.5 + 0.5) * innerWidth, y: (-V.y * 0.5 + 0.5) * innerHeight }; }
  lens(k) { this.stage.post.hit = Math.min(1, this.stage.post.hit + k); }
  gfx() { this.stage.apply(this.set); this.fx.k = this.stage.q.particles; }
  tune(d) { this.audio.unlock(); this.audio.tune(d); this.save(); }
  shake(k) { if (this.set.shake) this.stage.shake = Math.min(1, this.stage.shake + k); }

  events() {
    const { w, fx, hud, audio, stage } = this, P = w.player, live = this.state === 'play', A = (n, v, r, g, p) => live && audio.play(n, v, r, g, p), pan = (e) => ((e.x - P.x) * 0.7 - (e.z - P.z) * 0.7) / 60, at = (e, t, c) => { if (!live) return; const p = this.screen(e, 2); hud.float(p.x, p.y, t, c); }, far = (e) => Math.max(0.12, 1 - dist(e, P) / 85), rv = () => 0.88 + Math.random() * 0.26;
    for (const e of w.events) switch (e.t) {
      case 'crash': { const k = Math.min(1, e.v / 24); fx.sparks(e.x, e.y, e.z, 8 + k * 16, 8 + e.v * 0.4); fx.debris(e.x, e.y - 0.4, e.z, 3 + k * 6, 6 + k * 7, COPC); fx.puff(e.x, e.y, e.z, 2.5, 0.4, 0.4); A(e.v > 9 ? `crash_${1 + ((Math.random() * 3) | 0)}` : 'bump', far(e) * (0.35 + k * 0.55), rv(), 0.05, pan(e)); this.shake(0.22 * k * far(e)); break; }
      case 'wreck': { const s = e.type === 'boss' ? 2 : e.type === 'swat' ? 1.35 : 0.8; fx.explode(e.x, e.y, e.z, s); if (e.c.y - e.c.surface < 1.5) fx.scorch(e.x, e.c.surface, e.z, 2.6 + s * 1.6); fx.debris(e.x, e.y, e.z, 9 * s, 10, COPC, e.c.vx, e.c.vz); stage.boom(e.x, e.y, e.z, s); A('explosion', far(e) * 0.55 * Math.min(1.3, s), rv(), 0.07, pan(e)); this.shake(0.2 * s * far(e)); at(e, `+${Math.round(e.c.d.score * e.mult)}`, e.combo >= 5 ? 'big' : ''); if (e.type === 'boss') { hud.toast('The sheriff is down', '2 free upgrades', 'blue'); this.slowT = 0.9; } else if (e.combo === 8 || e.combo === 16) this.slowT = 0.45; break; }
      case 'pileup': if (live && e.n >= 5) hud.toast(`${e.n}-car pile-up`, `Multiplier peaked at ×${(1 + Math.min(e.n - 1, 19) * 0.15).toFixed(1)}`, 'warn'); break;
      case 'ram': { const k = Math.min(1, e.v / 18); fx.sparks(e.x, e.y, e.z, 5 + k * 14, 7 + e.v * 0.4); if (e.v > 7) fx.debris(e.x, e.y - 0.3, e.z, 2 + k * 3, 6, [PAINTS[this.data.paint][1], '#c9ced4', '#0b1016']); A(e.v > 8 ? `crash_${1 + ((Math.random() * 3) | 0)}` : 'bump', 0.35 + k * 0.5, rv(), 0.08); this.shake(0.16 + k * 0.4); this.lens(k * 0.8); this.input.rumble(0.3 + k * 0.7, k, 120 + k * 160); break; }
      case 'hurt': hud.hurt = Math.min(1, hud.hurt + e.v / 16); break;
      case 'wall': { const me = e.c === P; if (me || dist(e, P) < 45) { fx.sparks(e.x, e.y + 0.6, e.z, me ? 5 : 2, 6 + e.v * 0.4); if (me && e.v > 7) { A('bump', Math.min(0.7, e.v / 22), rv(), 0.15); this.shake(Math.min(0.35, e.v / 50)); this.input.rumble(0.35, 0.3, 90); } } break; }
      case 'land': if (e.c === P) { A('land', Math.min(0.8, 0.25 + e.v / 26), 1, 0.2); this.shake(Math.min(0.4, e.v / 34)); this.input.rumble(0.6, 0.2, 130); } if (dist(e, P) < 50) for (let i = 0; i < 5; i++) fx.puff(e.x, e.y + 0.3, e.z, 1.8, 0.35, 0.65, 0.8); break;
      case 'airtime': at(P, `Air ${e.s.toFixed(1)}s`, 'good'); break;
      case 'near': at(e, 'Close call', 'good'); break;
      case 'driftboost': at(P, e.big ? 'Big drift boost' : 'Drift boost', e.big ? 'big' : 'good'); A('nitro', e.big ? 0.5 : 0.3, e.big ? 1 : 1.2, 0.2); this.input.rumble(0.5, 0.4, e.big ? 200 : 110); this.data.drifts = (this.data.drifts || 0) + 1; this.save(); break;
      case 'shove': at(e, 'Shoved', 'good'); fx.sparks(e.x, e.y + 0.6, e.z, 14, 11); break;
      case 'lunge': fx.ring(e.c.x, e.c.y, e.c.z, 4, '#ffffff', 0.25); break;
      case 'spin': A('tire_screech', 0.22 * far(e.c), 1.1, 0.25); break; case 'pop': fx.sparks(e.c.x, e.c.y + 0.3, e.c.z, 6, 6); fx.puff(e.c.x, e.c.y + 0.4, e.c.z, 1.6, 0.4, 0.8); break;
      case 'boom': fx.explode(e.x, e.y, e.z, 1.5); fx.scorch(e.x, e.y, e.z, e.r * 0.62); fx.ring(e.x, e.y, e.z, e.r, '#ffb060', 0.45); stage.boom(e.x, e.y, e.z, 1.6); A('explosion', far(e), rv(), 0.05, pan(e)); this.shake(0.5 * far(e)); break;
      case 'trap': if (e.id !== 'cable') A({ oil: 'oil', barrel: 'bump' }[e.id] || e.id, { smoke: 0.28, oil: 0.9, horn: 0.3 }[e.id] || 0.45, rv(), 0.3); else A('cable', 0.4, rv(), 0.2); if (e.id === 'emp') { stage.post.shock(e.x, e.y, e.z, e.r * 1.2, 1); fx.ring(e.x, e.y, e.z, e.r, '#6fc4ff', 0.6); fx.ring(e.x, e.y, e.z, e.r * 0.7, '#b9e4ff', 0.45); for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28; fx.spark.add(e.x, e.y + 1, e.z, Math.cos(a) * e.r * 1.6, Math.random() * 3, Math.sin(a) * e.r * 1.6, 0.5, 0.9, 0.2, 1, 0.8, 2, 4.2); } } if (e.id === 'horn') for (let i = 0; i < 3; i++) setTimeout(() => fx.ring(P.x, P.y, P.z, e.r, '#fff0c8', 0.35), i * 90); if (e.id === 'smoke') for (let i = 0; i < 8; i++) fx.puff(e.x, e.y + 0.6, e.z, 4, 0.55, 0.75, 1.6); break;
      case 'cash': A('cash', 0.2, 0.95 + Math.min(0.5, (this.cashT = (this.cashT || 0) + 0.035)), 0.045); break;
      case 'salvage': at(P, `+${e.v} body`, 'good'); A('pickup', 0.45); break;
      case 'pickup': { const N = { repair: ['Repaired', '+30 body'], nitro: ['Nitro', '+60'], vacuum: ['Cash vacuum', 'Every bundle in range'], jammer: ['Scanner jammer', 'All engines dead for 4 seconds'] }[e.kind]; hud.toast(...N, 'blue'); A(e.kind === 'jammer' ? 'emp' : 'pickup', 0.6); if (e.kind === 'jammer') fx.ring(P.x, P.y, P.z, 110, '#c78bff', 0.8); break; }
      case 'jump': A('bump', 0.4, 1.3, 0.2); break; case 'loop': if (live) hud.toast('Loop-de-loop', '', 'warn'); A('nitro', 0.5); break; case 'looped': if (e.c === P) this.shake(0.25); break;
      case 'level': A('levelup', 0.6, 1, 0.5); fx.ring(P.x, P.y, P.z, 11, '#ffb52e', 0.6); break;
      case 'heat': if (live) hud.toast(`Heat level ${e.stars}`, ['', '', 'Interceptors joining the chase', 'K9 units and air support', 'SWAT trucks authorized', 'They’re calling everyone', 'Every badge in America'][e.stars], 'warn'); if (live && !w.won) audio.music(e.stars >= 5 ? 'chase_3' : e.stars >= 3 ? 'chase_2' : 'chase_1'); break;
      case 'boss': if (live) hud.toast('The sheriff is here', 'Lead other cops into the truck', 'warn'); A('horn', 0.5, 0.8); break;
      case 'roadblock': if (live) hud.toast('Roadblock ahead', 'Find the gap', 'warn'); break; case 'heli': if (live) hud.toast('Air support', 'Stay out of the red circles', 'warn'); break; case 'busting': A('siren_yelp', 0.4, 1, 1); break;
      case 'state': if (live) { if (e.first) hud.toast(w.startCity, `${e.state.name}. Drive.`); else hud.toast(`Welcome to ${e.state.name}`, e.fresh ? 'New state: +25 body, full nitro, bonus cash' : 'Back again'); if (!e.first) A('state_line', 0.65, 1, 1); if (!this.data.states.includes(e.i)) { this.data.states.push(e.i); (this.fresh ||= []).push(e.i); this.save(); } } break;
      case 'city': if (live && w.time > 3 && e.fresh && e.city.name !== w.startCity) hud.toast(e.city.name, 'City limit', 'blue'); break;
      case 'dawn': if (live) { hud.toast('Sunrise. You made it.', '+25,000. Keep going for overtime.', 'warn'); audio.music('dawn'); this.dawnT = 22; } break;
      case 'over': if (e.why !== 'quit') { if (e.why === 'wrecked') { fx.explode(e.x, e.y, e.z, 2.4); fx.debris(e.x, e.y, e.z, 26, 14, [PAINTS[this.data.paint][1], '#c9ced4', '#111'], P.vx, P.vz); stage.boom(e.x, e.y, e.z, 2.5); A('explosion', 1); this.shake(1); } else A('busted', 0.9); this.input.rumble(1, 1, 500); } audio.music(null); if (live) audio.music('gameover'); break;
    }
    this.cashT = Math.max(0, (this.cashT || 0) - 0.004); w.events.length = 0;
  }
  finish() { const w = this.w, best = w.score > this.data.best; if (best) this.data.best = Math.round(w.score); this.save(); this.state = 'over'; this.input.active = false; this.hud.live(false); this.hud.over(w, w.over, best, this.fresh || [], () => { this.fresh = []; this.begin(this.city); }, () => { this.fresh = []; this.home(); }); }

  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const raw = Math.min(0.1, (now - this.last) / 1000), { w, stage, hud } = this; this.last = now; if (raw <= 0) return; this.adapt(raw);
    const run = this.state === 'play' || this.state === 'title' || this.state === 'over'; let dt = Math.min(raw, 1 / 20);
    // brief slow motion on the biggest hits
    this.slowT = Math.max(0, this.slowT - raw); const ts = this.slowT > 0 && this.set.shake ? 0.35 : w.over ? 0.45 : 1; this.slow += (ts - this.slow) * Math.min(1, raw * 12); dt *= this.slow;
    const inp = this.input.read(w.player, raw, (P) => this.screen(P));
    if (run) {
      if (this.state === 'title') { w.update(dt, botInput(w)); if (w.time > (this.embed ? 400 : 175)) w.time = this.embed ? 260 : 60; if (w.pending) w.pending = 0; } else w.update(dt, Q.has('bot') ? botInput(w) : inp);
      this.events(); this.scenery.update(w.player.x, w.player.z); U.uTime.value += dt; stage.setDay(this.state === 'title' ? (Q.has('day') ? +Q.get('day') : 0.06) : w.won ? 1 : Math.min(1, w.time / DAWN)); this.views.update(w, dt); this.fx.update(dt, stage); stage.follow(w.player, dt);
    }
    // Teach the drift button until it has been used a few times.
    if (this.state === 'play' && !w.over && (this.data.drifts || 0) < 3 && w.time > (this.tip || 7)) { this.tip = w.time + 24; const d = this.input.device; hud.toast(`${d === 'touch' ? 'Hold DRIFT' : d === 'pad' ? 'Hold A' : 'Hold Space'} and steer to drift`, 'Let go for a boost. Your tail knocks cops aside.', 'blue'); }
    if (this.dawnT > 0 && (this.dawnT -= raw) <= 0 && this.state === 'play') this.audio.music('chase_3');
    if (this.state === 'play' || this.state === 'over') hud.update(w, raw);
    this.audio.frame(w, raw, this.state === 'play' && !w.over);
    if (this.state === 'play') { if (w.over) { this.overT += raw; if (this.overT > 2.1 || w.over === 'quit') this.finish(); } else if (w.pending > 0) { if (Q.has('bot')) { const c = w.choices(); w.take(c[(Math.random() * c.length) | 0].id); } else { this.state = 'choose'; this.input.active = false; hud.choose(w.choices(), w.level - w.pending + 1, (id) => { this.audio.play('ui_click', 0.6); w.take(id); hud.hide(); this.resume(); }); } } }
    stage.render();
  }
  // Auto graphics: step down when the machine cannot hold ~55 fps, and try one
  // step back up after a long smooth stretch, waiting longer each time it fails.
  adapt(dt) {
    this.fps += (1 / Math.min(dt, 0.06) - this.fps) * 0.03; if (this.set.fps) this.hud.fps(this.fps);
    if (document.hidden || this.state !== 'play') { this.at = 0; return; }
    this.at = (this.at || 0) + dt; this.calm = this.fps > 57.5 ? (this.calm || 0) + dt : 0;
    if (this.at > 3 && this.fps < 53) { this.at = 0; this.calm = 0; if (this.tried) { this.tried = false; this.wait = Math.min(600, this.wait * 3); } if (this.stage.slower()) this.fx.k = this.stage.q.particles; }
    else if (this.calm > (this.wait ||= 25)) { this.calm = 0; this.at = 0; this.tried = this.stage.faster(); if (this.tried) this.fx.k = this.stage.q.particles; }
  }
}
document.fonts.load('900 40px "Overpass Variable"').catch(() => {}).finally(() => { window.app = new App(); });
