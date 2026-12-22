// All trap / mod data. Traps never destroy a cop by themselves: they spin,
// stall, blind, drag or throw cops so that other cops hit them.
export const MAX_LEVEL = 5;
export const SLOTS = { trap: 5, mod: 5 };

export const TRAPS = {
  oil: {
    name: 'Oil Slick', icon: 'oil', blurb: 'Dumps oil behind you. Cops that touch it spin out.',
    levels: [
      { cd: 5.0, r: 4.2, life: 9, n: 1 }, { cd: 4.4, r: 4.8, life: 10, n: 1, note: 'Bigger slicks' },
      { cd: 4.2, r: 5.0, life: 11, n: 2, note: 'Drops 2 slicks' }, { cd: 3.6, r: 5.6, life: 12, n: 2, note: 'Bigger, more often' },
      { cd: 3.2, r: 6.0, life: 13, n: 3, note: 'Drops 3 slicks' },
    ],
    evo: { name: 'Black Ice', with: 'tires', blurb: 'An endless frozen trail across the whole road.', stats: { cd: 0.9, r: 7, life: 9, n: 1 } },
  },
  spikes: {
    name: 'Spike Strip', icon: 'spikes', blurb: 'Lays spikes across the road. Shredded tyres mean wild swerving.',
    levels: [
      { cd: 7.0, w: 5, life: 14, dur: 4 }, { cd: 6.2, w: 6.5, life: 15, dur: 4.5, note: 'Wider strip' },
      { cd: 5.6, w: 7.5, life: 16, dur: 5, note: 'Wider, lasts longer' }, { cd: 4.8, w: 8.5, life: 18, dur: 5.5, note: 'More often' },
      { cd: 4.0, w: 10, life: 20, dur: 6, note: 'Kerb to kerb' },
    ],
    evo: { name: 'Razor Road', with: 'engine', blurb: 'Triple strips. Nothing on rubber gets through.', stats: { cd: 3.2, w: 12, life: 22, dur: 8, n: 3 } },
  },
  smoke: {
    name: 'Smoke Screen', icon: 'smoke', blurb: 'Cops in the cloud drive blind, into each other.',
    levels: [
      { cd: 9.0, dur: 1.2, r: 6, life: 4.5 }, { cd: 8.2, dur: 1.5, r: 6.5, life: 5, note: 'Longer burst' },
      { cd: 7.4, dur: 1.8, r: 7.2, life: 5.5, note: 'Thicker cloud' }, { cd: 6.6, dur: 2.2, r: 8, life: 6, note: 'Longer, thicker' },
      { cd: 5.8, dur: 2.6, r: 9, life: 6.5, note: 'Total whiteout' },
    ],
    evo: { name: 'Pea Soup', with: 'nitro', blurb: 'The smoke never stops.', stats: { cd: 0.2, dur: 1, r: 9, life: 6 } },
  },
  emp: {
    name: 'EMP Pulse', icon: 'emp', blurb: 'Kills engines around you. Dead cruisers make great roadblocks.',
    levels: [
      { cd: 11, r: 20, dur: 2.0 }, { cd: 10, r: 24, dur: 2.3, note: 'Wider pulse' }, { cd: 9, r: 28, dur: 2.6, note: 'Wider, longer stall' },
      { cd: 8, r: 32, dur: 3.0, note: 'More often' }, { cd: 7, r: 37, dur: 3.4, note: 'Whole-block blackout' },
    ],
    evo: { name: 'Grid Killer', with: 'scanner', blurb: 'Lights out as far as you can see.', stats: { cd: 5, r: 55, dur: 4 } },
  },
  barrel: {
    name: 'Barrel Bomb', icon: 'barrel', blurb: 'Rolls out the back and launches cops at each other.',
    levels: [
      { cd: 6.5, r: 11, f: 17, n: 1 }, { cd: 5.8, r: 12, f: 18, n: 1, note: 'Bigger blast' }, { cd: 5.5, r: 12.5, f: 19, n: 2, note: '2 barrels' },
      { cd: 4.8, r: 14, f: 21, n: 2, note: 'Bigger, more often' }, { cd: 4.4, r: 15, f: 23, n: 3, note: '3 barrels' },
    ],
    evo: { name: 'Fireworks Truck', with: 'payload', blurb: 'The whole Fourth of July, out the tailgate.', stats: { cd: 3, r: 17, f: 26, n: 5 } },
  },
  decoy: {
    name: 'Decoy Flare', icon: 'decoy', blurb: 'Every cop nearby charges the flare, from every direction.',
    levels: [
      { cd: 10, r: 50, life: 3.5, n: 1 }, { cd: 9, r: 55, life: 4, n: 1, note: 'Burns longer' }, { cd: 8, r: 65, life: 4.5, n: 1, note: 'Draws from further' },
      { cd: 7, r: 75, life: 5, n: 1, note: 'More often' }, { cd: 6.4, r: 85, life: 5.5, n: 2, note: '2 flares' },
    ],
    evo: { name: 'Doppelganger', with: 'cage', blurb: 'A fake you, irresistible to law enforcement.', stats: { cd: 5, r: 110, life: 7, n: 2 } },
  },
  magnet: {
    name: 'Scrap Magnet', icon: 'magnet', blurb: 'A junkyard magnet that drags cruisers into a heap.',
    levels: [
      { cd: 10, r: 15, life: 2.6, f: 34 }, { cd: 9, r: 17, life: 2.8, f: 37, note: 'Wider pull' }, { cd: 8, r: 19, life: 3, f: 41, note: 'Stronger' },
      { cd: 7, r: 21, life: 3.3, f: 46, note: 'More often' }, { cd: 6, r: 24, life: 3.6, f: 52, note: 'Industrial strength' },
    ],
    evo: { name: 'Junkyard Star', with: 'pickup', blurb: 'So heavy that cruisers orbit it.', stats: { cd: 5, r: 34, life: 4.5, f: 72 } },
  },
  cable: {
    name: 'Tow Cable', icon: 'cable', blurb: 'Harpoons two cops and reels them into each other.',
    levels: [
      { cd: 6, r: 36, n: 1 }, { cd: 5.2, r: 40, n: 1, note: 'Longer reach' }, { cd: 5, r: 42, n: 2, note: '2 cables' },
      { cd: 4.2, r: 46, n: 2, note: 'More often' }, { cd: 3.8, r: 50, n: 3, note: '3 cables' },
    ],
    evo: { name: 'Chain Gang', with: 'trunk', blurb: 'Everybody gets a cable.', stats: { cd: 2.8, r: 60, n: 6 } },
  },
  horn: {
    name: 'Air Horn', icon: 'horn', blurb: 'A freight-train blast that shoves flanking cops sideways.',
    levels: [
      { cd: 6, r: 12, f: 13 }, { cd: 5.4, r: 13, f: 15, note: 'Louder' }, { cd: 4.8, r: 14.5, f: 17, note: 'Louder, more often' },
      { cd: 4.2, r: 16, f: 19, note: 'Louder still' }, { cd: 3.6, r: 18, f: 22, note: 'Deafening' },
    ],
    evo: { name: 'Freight Train', with: 'repair', blurb: 'They hear it two states over.', stats: { cd: 2.5, r: 25, f: 28 } },
  },
};

export const MODS = {
  engine: { name: 'Supercharger', icon: 'engine', blurb: '+5% top speed, +8% acceleration', apply: (p) => { p.topMul += 0.05; p.accMul += 0.08; } },
  tires: { name: 'Racing Slicks', icon: 'tires', blurb: '+8% grip, sharper steering', apply: (p) => { p.gripMul += 0.08; } },
  cage: { name: 'Roll Cage', icon: 'cage', blurb: '+20 max body, 8% less damage', apply: (p, w) => { p.hpMax += 20; p.armor += 0.08; w.heal(20); } },
  nitro: { name: 'Bigger Bottle', icon: 'nitro', blurb: '+25% nitro, faster refill', apply: (p) => { p.nitroMax += 25; p.nitroRegen += 1.5; } },
  pickup: { name: 'Cash Magnet', icon: 'pickup', blurb: '+35% pickup reach', apply: (p) => { p.reach *= 1.35; } },
  trunk: { name: 'Quick-Release Trunk', icon: 'trunk', blurb: 'Traps reload 8% faster', apply: (p) => { p.cdMul *= 0.92; } },
  payload: { name: 'Heavy Payload', icon: 'payload', blurb: 'Traps are 10% bigger', apply: (p) => { p.areaMul += 0.1; } },
  scanner: { name: 'Police Scanner', icon: 'scanner', blurb: '+10% cash', apply: (p) => { p.xpMul += 0.1; } },
  repair: { name: 'Pit Crew', icon: 'repair', blurb: 'Repairs 0.5 body per second', apply: (p) => { p.regen += 0.5; } },
};

export function rollChoices(w, n = 3) {
  const p = w.player, own = w.owned, pool = [];
  const traps = Object.keys(TRAPS).filter((k) => own[k]), mods = Object.keys(MODS).filter((k) => own[k]);
  for (const [k, d] of Object.entries(TRAPS)) {
    const l = own[k] || 0;
    if (l > MAX_LEVEL) continue;
    if (l === MAX_LEVEL) { if (own[d.evo.with]) pool.push({ id: k, evo: true, wt: 6 }); continue; }
    if (!l && traps.length >= SLOTS.trap) continue;
    pool.push({ id: k, wt: l ? 1.7 : traps.length < 2 ? 1.6 : 0.9 });
  }
  for (const k of Object.keys(MODS)) {
    const l = own[k] || 0;
    if (l >= MAX_LEVEL || (!l && mods.length >= SLOTS.mod)) continue;
    pool.push({ id: k, wt: (l ? 0.9 : 0.75) * (traps.length < 1 ? 0.2 : 1) });
  }
  const out = [];
  while (out.length < n && pool.length) {
    // Early picks always include a trap: mods alone wreck nobody.
    if (out.length === n - 1 && traps.length < 4 && !out.some((c) => c.kind !== 'mod')) { const t = pool.filter((c) => TRAPS[c.id]); if (t.length) { pool.length = 0; pool.push(...t); } }
    let r = w.rand() * pool.reduce((s, c) => s + c.wt, 0), i = 0;
    while (i < pool.length - 1 && (r -= pool[i].wt) > 0) i++;
    out.push(describe(w, pool.splice(i, 1)[0]));
  }
  if (!out.length) out.push({ id: '$heal', kind: 'bonus', icon: 'repair', name: 'Roadside Repair', text: 'Restore 40 body', level: 0 }, { id: '$cash', kind: 'bonus', icon: 'pickup', name: 'Duffel Bag', text: '+$2,500', level: 0 });
  return out;
}
function describe(w, { id, evo }) {
  const l = w.owned[id] || 0;
  if (MODS[id]) return { id, kind: 'mod', icon: MODS[id].icon, name: MODS[id].name, text: MODS[id].blurb, level: l + 1 };
  const t = TRAPS[id];
  if (evo) return { id, kind: 'evo', icon: t.icon, name: t.evo.name, text: t.evo.blurb, level: MAX_LEVEL + 1, from: t.name };
  return { id, kind: 'trap', icon: t.icon, name: t.name, text: l ? t.levels[l].note : t.blurb, level: l + 1, evoWith: MODS[t.evo.with].name };
}
export const trapStats = (id, level) => (level > MAX_LEVEL ? TRAPS[id].evo.stats : TRAPS[id].levels[level - 1]);
