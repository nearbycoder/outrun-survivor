// Keyboard, mouse, gamepad and touch, merged into one control state.
// Positive steer = left (see vehicle.js conventions).
import { clamp, wrapAngle } from '../sim/rng.js';
import { CAM_YAW } from '../render/materials.js';

const DEAD = 0.16;
export class Input {
  constructor(settings) {
    this.set = settings; this.keys = new Set(); this.mouse = { x: 0, y: 0, l: false, r: false }; this.touch = { id: null, x: 0, y: 0, ox: 0, oy: 0, on: false }; this.btn = { drift: false, nitro: false, brake: false };
    this.state = { steer: 0, throttle: 1, brake: 0, drift: false, nitro: false }; this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'; this.onDevice = null; this.onAction = null; this.pad = {}; this.steer = 0; this.active = false;
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && (this.active || e.code !== 'Tab')) { if (!(e.target instanceof HTMLButtonElement && e.code === 'Space' && !this.active)) e.preventDefault(); }
      if (e.repeat && !this.active && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault(); // still holding drift: do not press the menu button
      if (!e.repeat) { this.keys.add(e.code); this.use('keys'); this.action(e.code); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; this.action('blur'); });
  }
  bind(canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') { this.use('touch'); if (this.touch.id === null) { Object.assign(this.touch, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0, on: true }); canvas.setPointerCapture(e.pointerId); } return; }
      this.use('keys'); this.mouse[e.button === 2 ? 'r' : 'l'] = true; this.mouse.x = e.clientX; this.mouse.y = e.clientY;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.touch.id) { let x = e.clientX - this.touch.ox, y = e.clientY - this.touch.oy; const l = Math.hypot(x, y), R = 62; if (l > R) { this.touch.ox += (x / l) * (l - R); this.touch.oy += (y / l) * (l - R); x = (x / l) * R; y = (y / l) * R; } this.touch.x = x / R; this.touch.y = y / R; } else { this.mouse.x = e.clientX; this.mouse.y = e.clientY; }
    });
    const up = (e) => { if (e.pointerId === this.touch.id) { this.touch.id = null; this.touch.on = false; } else this.mouse[e.button === 2 ? 'r' : 'l'] = false; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  button(el, name) { const s = (v) => (e) => { e.preventDefault(); this.btn[name] = v; el.classList.toggle('on', v); if (v) el.setPointerCapture?.(e.pointerId); }; el.addEventListener('pointerdown', s(true)); for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, s(false)); }
  use(d) { if (this.device !== d) { this.device = d; this.onDevice?.(d); } }
  action(c) { this.onAction?.(c); }

  toward(P, sx, sy) { // screen vector (y up) -> steering
    const c = Math.cos(CAM_YAW), s = Math.sin(CAM_YAW), a = wrapAngle(Math.atan2(c * sx - s * sy, -s * sx - c * sy) - P.h);
    return clamp(a * 2.3 - P.w * 0.2, -1, 1);
  }
  read(P, dt, project) {
    const k = (...c) => c.some((x) => this.keys.has(x)), S = this.state, point = this.set.steering === 'point';
    let x = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0), y = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0), brake = 0, drift = k('Space'), nitro = k('ShiftLeft', 'ShiftRight') || this.mouse.r, gas = this.set.autoGas ? 1 : y > 0 ? 1 : 0, steer = 0, analog = false;
    if (point) { if (x || y) steer = this.toward(P, x, y); analog = true; if (!this.set.autoGas) gas = x || y ? 1 : 0; if (k('KeyX', 'ControlLeft')) brake = 1; }
    else { steer = -x; if (y < 0) brake = 1; }
    if (this.mouse.l && this.active) { const p = project(P), dx = this.mouse.x - p.x, dy = p.y - this.mouse.y; if (Math.hypot(dx, dy) > 26) { steer = this.toward(P, dx, dy * 1.25); analog = true; gas = 1; } }
    if (this.device === 'touch') {
      gas = 1; const l = Math.hypot(this.touch.x, this.touch.y); if (this.touch.on && l > 0.22) { steer = this.toward(P, this.touch.x, -this.touch.y * 1.25); analog = true; }
      drift ||= this.btn.drift; nitro ||= this.btn.nitro; if (this.btn.brake) brake = 1;
    }
    const g = [...(navigator.getGamepads?.() || [])].find((q) => q && q.connected && q.mapping === 'standard') || [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (g) {
      const b = (i) => g.buttons[i]?.value || 0, ax = g.axes[0] || 0, ay = g.axes[1] || 0, l = Math.hypot(ax, ay);
      if (l > DEAD || g.buttons.some((q) => q.pressed)) this.use('pad');
      if (this.device === 'pad') {
        if (point) { if (l > 0.3) { steer = this.toward(P, ax, -ay * 1.25); analog = true; } } else if (Math.abs(ax) > DEAD || b(14) || b(15)) { const v = b(14) ? -1 : b(15) ? 1 : Math.sign(ax) * ((Math.abs(ax) - DEAD) / (1 - DEAD)) ** 1.35; steer = -v; analog = true; }
        gas = Math.max(this.set.autoGas ? 1 : 0, b(7)); if (b(6) > 0.1) brake = b(6); drift ||= b(0) > 0.5 || b(5) > 0.5; nitro ||= b(2) > 0.5 || b(1) > 0.5 || b(4) > 0.5;
      }
      for (const [i, n] of [[9, 'PadStart'], [8, 'PadSelect'], [0, 'PadA'], [1, 'PadB'], [14, 'PadLeft'], [15, 'PadRight'], [12, 'PadUp'], [13, 'PadDown']]) { const v = b(i) > 0.5; if (v && !this.pad[i]) { this.action(n); if (i > 11 && i < 14) this.action(i === 12 ? 'DpadUp' : 'DpadDown'); } this.pad[i] = v; }
      const sx = ax < -0.6 ? -1 : ax > 0.6 ? 1 : 0, sy = ay < -0.6 ? -1 : ay > 0.6 ? 1 : 0;
      if (sx && sx !== this.pad.sx) this.action(sx < 0 ? 'PadLeft' : 'PadRight'); if (sy && sy !== this.pad.sy) this.action(sy < 0 ? 'PadUp' : 'PadDown'); this.pad.sx = sx; this.pad.sy = sy;
      this.gp = g;
    }
    // Digital keys get a short ramp so taps make small corrections.
    this.steer = analog ? steer : this.steer + clamp(steer - this.steer, -dt * (steer ? 6.5 : 11), dt * (steer ? 6.5 : 11));
    if (brake > 0) gas = 0;
    S.steer = this.steer; S.throttle = gas; S.brake = brake; S.drift = drift; S.nitro = nitro; S.guide = this.set.help; return S;
  }
  rumble(strong, weak, ms) { if (this.set.rumble && this.device === 'pad') this.gp?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {}); else if (this.set.rumble && this.device === 'touch' && strong > 0.4) navigator.vibrate?.(Math.min(60, ms / 3)); }
}
