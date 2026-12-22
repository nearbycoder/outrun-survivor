// The car radio. Station 0 is the game's own score, which follows the heat;
// the rest stream songs with DJ breaks between them.
import data from '../data/radio.json';

const HAVE = new Set(__RADIO__), BASE = '../audio/radio/';
const list = data.stations.map((s) => ({ ...s, songs: [...s.songs, ...(s.skits || [])].filter((t) => HAVE.has(t.id)), dj: s.dj.map((_, i) => `${s.id}_dj_${i + 1}`).filter((id) => HAVE.has(id)) })).filter((s) => s.songs.length);
export const STATIONS = [{ id: 'score', freq: '88.1', name: 'The Chase', genre: 'Score' }, ...list, { id: 'off', freq: 'Off', name: 'Radio off', genre: '' }];

export class Radio {
  constructor(set) { this.set = set; this.el = null; this.live = false; this.title = ''; this.pos = {}; this.onChange = null; }
  get i() { return Math.max(0, STATIONS.findIndex((s) => s.id === this.set.radio)); }
  get station() { return STATIONS[this.i]; }
  get streaming() { return !!this.station.songs; }
  attach(ctx, out) {
    this.ctx = ctx; this.out = out; const e = (this.el = new window.Audio()); e.preload = 'none'; this.g = ctx.createGain(); this.g.gain.value = 1.25; ctx.createMediaElementSource(e).connect(this.g).connect(out);
    e.onended = () => this.next(); e.onerror = () => { if (e.src && ++this.errs < 4) this.next(); };
    const n = (this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.32, ctx.sampleRate)), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / d.length) * (Math.random() < 0.02 ? 1 : 0.35);
    this.errs = 0; if (this.live) this.run(true);
  }
  static() { if (!this.ctx) return; const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = 2400; g.gain.value = 0.3; s.connect(f).connect(g).connect(this.out); s.start(); }
  turn(d) { const n = STATIONS.length; this.tune(STATIONS[(this.i + d + n) % n].id); }
  tune(id) { this.set.radio = id; this.static(); this.title = ''; this.errs = 0; if (this.live) this.run(true); this.onChange?.(); }
  // live: is the car on the road (as opposed to menus)?
  run(live) { this.live = live; if (!this.el) return; if (!live || !this.streaming) { this.el.pause(); return; } if (this.on === this.station.id && this.el.paused && this.el.currentTime > 0) this.el.play().catch(() => {}); else this.next(true); }
  next(tuned) {
    const s = this.station; if (!s.songs || !this.live) return; this.on = s.id;
    const p = (this.pos[s.id] ||= { k: (Math.random() * s.songs.length) | 0, dj: (Math.random() * 9) | 0, talk: false });
    if (!tuned && s.dj.length && !p.talk) { p.talk = true; this.play(s.dj[p.dj++ % s.dj.length], 0); return; } // DJ break; keep the last title up
    p.talk = false; const t = s.songs[p.k++ % s.songs.length]; this.title = t.artist ? `${t.title} · ${t.artist}` : t.title; this.play(t.id, tuned && !p.heard ? Math.random() * 0.5 : 0); p.heard = true; this.onChange?.();
  }
  // Tuning in lands mid-song, like a real radio.
  play(id, from) { const e = this.el; e.src = `${BASE}${id}.mp3`; if (from) e.addEventListener('loadedmetadata', () => { if (Number.isFinite(e.duration)) e.currentTime = e.duration * from; }, { once: true }); e.play().catch(() => {}); }
}
