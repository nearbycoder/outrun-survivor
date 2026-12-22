// Records the marketing clips and stills from the real game.
//   npm run build && npx vite preview --port 4173 &
//   npm i --no-save puppeteer-core && node tools/media/capture.mjs [name...]
// Needs Chrome (CHROME=/path) and ffmpeg.
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:4173/', OUT = process.env.OUT || 'public/media', TMP = process.env.TMPOUT || tmpdir();
mkdirSync(OUT, { recursive: true });

// Step the simulation without rendering, then put the body back to full.
const forward = (n) => {
  const w = app.w, end = w.time + n; w.player.hpMax = w.player.hp = 1e5;
  while (w.time < end) { w.update(1 / 60, app._bot(w)); w.events.length = 0; while (w.pending) w.take(w.choices()[0].id); }
  app.scenery.update(w.player.x, w.player.z, true);
};
const own = (ids) => { const w = app.w; w.owned = {}; w.traps = {}; for (const [id, n] of Object.entries(ids)) for (let i = 0; i < n; i++) w.take(id); };
const JOBS = {
  night: { url: 'play/?go&bot&seed=5', ff: 380, own: { emp: 5, barrel: 5, oil: 5 }, secs: 8 },
  hero: { url: '', wait: 7000, still: [1920, 1200], hide: '.bar, main' },
  share: { url: '', wait: 6000, still: [1200, 630], hide: '.bar, .cta' },
};
const pick = process.argv.slice(2), names = pick.length ? pick : Object.keys(JOBS);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
for (const name of names) {
  const j = JOBS[name], g = await (await b.createBrowserContext()).newPage(), [w, h] = j.still || [1280, 800];
  await g.setViewport({ width: w, height: h }); await g.goto(BASE + j.url, { waitUntil: 'load' }); if (j.url) await g.waitForFunction('window.app?.w');
  if (j.ff) await g.evaluate(forward, j.ff);
  if (j.own) await g.evaluate(own, j.own);
  if (j.still) {
    await new Promise((r) => setTimeout(r, j.wait));
    await g.addStyleTag({ content: `${j.hide} { visibility: hidden !important; }` });
    await g.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 84 });
  } else {
    const b64 = await g.evaluate(async (secs) => {
      await new Promise((r) => setTimeout(r, 900));
      const rec = new MediaRecorder(document.getElementById('view').captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 16e6 }), parts = [];
      rec.ondataavailable = (e) => parts.push(e.data); rec.start(); const hp = setInterval(() => { app.w.player.hp = app.w.player.hpMax; app.w.busted = 0; }, 50);
      await new Promise((r) => setTimeout(r, secs * 1000)); await new Promise((r) => { rec.onstop = r; rec.stop(); }); clearInterval(hp);
      return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(new Blob(parts)); });
    }, j.secs);
    const raw = join(TMP, `${name}.webm`), ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
    writeFileSync(raw, Buffer.from(b64, 'base64'));
    ff('-i', raw, '-an', '-r', '30', '-vf', 'scale=1120:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${OUT}/${name}.mp4`);
    ff('-ss', '2', '-i', `${OUT}/${name}.mp4`, '-frames:v', '1', '-q:v', '4', `${OUT}/${name}.jpg`);
  }
  console.log(name, await g.evaluate('window.app ? Math.round(app.fps) : 60'), 'fps'); await g.close();
}
await Promise.race([b.close(), new Promise((r) => setTimeout(r, 3000))]); process.exit(0);
