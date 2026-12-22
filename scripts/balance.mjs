// Headless balance report: node scripts/balance.mjs [runs] [skill]
// Runs are independent (one seed each), so they are spread over worker threads.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';
import { World, TUNE } from '../src/sim/world.js';
import { botInput } from '../src/sim/bot.js';
import { CITIES } from '../src/sim/usa.js';

function play(r, skill) {
  const city = CITIES[(r * 17) % CITIES.length].name, w = new World({ seed: r + 1, city });
  const t0 = performance.now(), marks = []; let maxCops = 0, slow = 0, frames = 0, v = 0;
  while (!w.over && w.time < 600) {
    w.update(1 / 60, botInput(w, skill)); frames++;
    w.events.length = 0;
    while (w.pending > 0) { const c = w.choices(); w.take(c[(w.rand() * c.length) | 0].id); }
    maxCops = Math.max(maxCops, w.cops.length);
    const P = w.player, s = Math.hypot(P.vx, P.vz); v += s; if (s < 6) slow++;
    if (!Number.isFinite(P.x + P.z + P.y)) throw new Error(`NaN in seed ${r + 1}`);
    if (Math.floor(w.time / 60) > marks.length) marks.push(`${w.level}/${w.kills}/${Math.round(P.hp)}`);
  }
  return { city, end: w.over || 'survived', t: Math.round(w.time), lvl: w.level, kills: w.kills, combo: w.bestCombo, maxCops, mph: Math.round((v / frames) * 2.6), stuck: `${Math.round((100 * slow) / frames)}%`, states: w.states.length, miles: Math.round(w.miles), loops: w.stats.loops, ms: +((performance.now() - t0) / frames).toFixed(2), marks: marks.join(' ') };
}

if (!isMainThread) {
  Object.assign(TUNE, workerData.tune);
  parentPort.on('message', (r) => parentPort.postMessage([r, play(r, workerData.skill)]));
} else {
  const runs = +(process.argv[2] || 16), skill = +(process.argv[3] || 1), rows = [];
  // Leave cores free for whatever else the machine is doing.
  const n = Math.min(runs, Math.max(1, Math.floor(os.availableParallelism() * 0.75 / (process.env.SHARE || 1))));
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { skill, tune: JSON.parse(process.env.TUNE || '{}') } });
    const feed = () => (next < runs ? w.postMessage(next++) : w.terminate().then(done));
    w.on('message', ([r, row]) => { rows[r] = row; feed(); });
    w.on('error', fail);
    feed();
  })));
  if (!process.env.QUIET) console.table(rows);
  const s = rows.map((r) => r.t).sort((a, b) => a - b), q = (f) => s[Math.min(s.length - 1, Math.floor(s.length * f))];
  console.log(`${process.env.TUNE || ''} wins ${rows.filter((r) => r.end === 'survived').length}/${runs}  kills ${Math.round(rows.reduce((t, r) => t + r.kills, 0) / runs)}  survival: p25 ${q(0.25)}s  median ${q(0.5)}s  p75 ${q(0.75)}s`);
}
