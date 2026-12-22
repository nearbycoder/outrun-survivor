// File-based mixer. Missing files are skipped, so any sound can be swapped by
// dropping a new mp3 into public/audio.
import { clamp } from '../sim/rng.js';
import { Radio } from './radio.js';

const BASE = '../audio/'; // relative to /play/, so it also works under /<repo>/ on Pages
const LOOPS = ['engine_idle', 'engine_low', 'engine_high', 'siren_wail', 'siren_yelp', 'tire_screech', 'scrape', 'helicopter'];
const SHOTS = ['crash_1', 'crash_2', 'crash_3', 'bump', 'explosion', 'oil', 'spikes', 'smoke', 'emp', 'magnet', 'cable', 'horn', 'decoy', 'nitro', 'cash', 'pickup', 'levelup', 'state_line', 'busted', 'land', 'ui_click'];
const TRACKS = ['title', 'chase_1', 'chase_2', 'chase_3', 'gameover', 'dawn'];

export class Audio {
  constructor(set) { this.set = set; this.buf = {}; this.loops = {}; this.last = {}; this.track = null; this.want = null; this.rpm = 0.2; this.gear = 1; this.radio = new Radio(set); this.driving = false; }
  // Browsers only allow sound after a gesture.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = C.createGain(); const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; this.master.connect(comp).connect(C.destination);
    this.sfx = C.createGain(); this.mus = C.createGain(); this.duck = C.createGain(); this.eng = C.createGain(); this.sir = C.createGain(); this.eng.connect(this.sfx); this.sir.connect(this.sfx); this.sfx.connect(this.master); this.mus.connect(this.duck).connect(this.master); this.volumes();
    for (const n of LOOPS) this.load(`sfx/${n}`, n).then((b) => b && this.startLoop(n, b));
    for (const n of SHOTS) this.load(`sfx/${n}`, n);
    this.radio.attach(C, this.duck); if (this.want) this.music(this.want, true);
  }
  volumes() { if (!this.ctx) return; const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(this.set.mute ? 0 : 0.9 * this.set.master, t, 0.02); this.sfx.gain.setTargetAtTime(this.set.sfx, t, 0.02); this.eng.gain.setTargetAtTime(this.set.engine * 1.25, t, 0.02); this.sir.gain.setTargetAtTime(this.set.siren * 1.4, t, 0.02); this.mus.gain.setTargetAtTime(this.set.music * 0.55, t, 0.02); }
  async load(path, name) { try { const r = await fetch(`${BASE}${path}.mp3`); if (!r.ok || !/audio|octet/.test(r.headers.get('content-type') || 'audio')) return null; return (this.buf[name] = await this.ctx.decodeAudioData(await r.arrayBuffer())); } catch { return null; } }
  startLoop(n, b) {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0;
    // MP3 encoders pad both ends with silence; loop only the audible part.
    const d = b.getChannelData(0); let a = 0, z = d.length - 1; while (a < z && Math.abs(d[a]) < 0.004) a++; while (z > a && Math.abs(d[z]) < 0.004) z--; if (z - a > b.sampleRate * 0.3) { s.loopStart = a / b.sampleRate; s.loopEnd = z / b.sampleRate; }
    s.connect(g).connect(n.startsWith('engine') ? this.eng : n.startsWith('siren') ? this.sir : this.sfx); s.start(0, s.loopStart); this.loops[n] = { s, g };
  }
  loop(n, vol, rate = 1) { const l = this.loops[n]; if (!l) return; const t = this.ctx.currentTime; l.g.gain.setTargetAtTime(vol, t, 0.05); l.s.playbackRate.setTargetAtTime(rate, t, 0.05); }
  play(n, vol = 1, rate = 1, gap = 0.04, pan = 0) {
    if (!this.ctx || !this.buf[n]) return; const t = this.ctx.currentTime; if (t - (this.last[n] || -1) < gap) return; this.last[n] = t;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner(); s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = vol; p.pan.value = clamp(pan, -1, 1); s.connect(g).connect(p).connect(this.sfx); s.start();
  }
  async music(n, force) {
    // On the road the radio decides; menus and endings always use the score.
    this.driving = /^(chase|dawn)/.test(n || ''); const score = !this.driving || this.radio.station.id === 'score'; if (this.radio.live !== this.driving) this.radio.run(this.driving);
    if (this.want === n && !force) return; this.want = n; if (!this.ctx) return;
    const old = this.track; this.track = null; if (old) { old.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5); setTimeout(() => old.s.stop(), 2600); }
    if (!n || !score) return; const b = this.buf['m_' + n] || (await this.load(`music/${n}`, 'm_' + n)); if (!b || this.want !== n || this.track) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = b; s.loop = n !== 'gameover' && n !== 'dawn'; if (s.loop) { const d = b.getChannelData(0); let a = 0, z = d.length - 1; while (a < z && Math.abs(d[a]) < 0.002) a++; while (z > a && Math.abs(d[z]) < 0.002) z--; s.loopStart = a / b.sampleRate; s.loopEnd = z / b.sampleRate; }
    g.gain.value = 0; g.gain.setTargetAtTime(1, this.ctx.currentTime, old ? 0.5 : 0.08); s.connect(g).connect(this.mus); s.start(0, s.loopStart || 0); this.track = { s, g };
  }
  tune(d) { this.radio.turn(d); if (this.driving) this.music(this.want, true); }
  frame(w, dt, live) {
    if (!this.ctx) return; const P = w.player, v = Math.hypot(P.vx, P.vz);
    // Four-speed box: revs climb in each gear and drop on the shift.
    const G = [0, 13, 23, 33, 60]; if (v > G[this.gear] * 0.97 && this.gear < 4) { this.gear++; this.shift = 0.18; } else if (this.gear > 1 && v < G[this.gear - 1] * 0.78) this.gear--;
    this.shift = Math.max(0, (this.shift || 0) - dt); const lo = this.gear > 1 ? G[this.gear - 1] * 0.45 : 0, r = clamp((v - lo) / (G[this.gear] - lo), 0, 1), target = clamp(0.12 + r * 0.8 + (P.air ? 0.25 : 0) + (P.slip > 0.4 ? 0.12 : 0) + (P.boosting ? 0.14 : 0), 0, 1.15) * (this.shift ? 0.75 : 1);
    this.rpm += (target - this.rpm) * Math.min(1, dt * 9); const q = this.rpm, on = live ? 1 : 0, load = 0.55 + 0.45 * P.thr;
    this.loop('engine_idle', on * 0.5 * clamp(1 - q * 3.2, 0, 1), 0.9 + q); this.loop('engine_low', on * 0.42 * load * clamp(q * 4, 0, 1) * clamp(1.5 - q * 1.7, 0, 1), 0.62 + q * 0.95); this.loop('engine_high', on * 0.4 * load * clamp((q - 0.42) * 2.6, 0, 1), 0.58 + q * 0.5);
    let d1 = 1e9, n = 0; for (const c of w.cops) if (!c.dead && !c.parked && c.stall <= 0) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < d1) d1 = d; if (d < 70) n++; }
    const near = clamp(1 - d1 / 110, 0, 1) ** 1.6; this.loop('siren_wail', on * near * 0.2, 1); this.loop('siren_yelp', on * near * clamp((n - 3) / 9, 0, 1) * 0.15, 1.02);
    this.loop('tire_screech', on * clamp(P.slip - 0.1, 0, 0.8) * 0.42, 0.9 + clamp(v / 80, 0, 0.3)); this.loop('scrape', on * (P.wall > 0.4 && v > 9 ? 0.3 : 0), 0.9 + v / 120);
    this.loop('helicopter', on * (w.heli ? clamp(1.2 - Math.hypot(w.heli.x - P.x, w.heli.z - P.z) / 90, 0, 1) * 0.42 : 0), 1);
  }
}
