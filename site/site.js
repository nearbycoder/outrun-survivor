import '@fontsource-variable/overpass';
import './site.css';
import { drawUSA, cityNear } from '../src/ui/usmap.js';
import { TRAPS } from '../src/sim/upgrades.js';
import { icon } from '../src/ui/icons.js';
import radio from '../src/data/radio.json';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], calm = matchMedia('(prefers-reduced-motion: reduce)').matches, HAVE = new Set(__RADIO__);
let chase = null;

// ---- the chase ------------------------------------------------------------
const secs = $$('[data-road]').map((el) => ({ el, x: +el.dataset.road })), tally = $('.tally'), seen = new Set(); let lastY = scrollY;
function drive() {
  if (!chase) return; const H = document.documentElement.scrollHeight - innerHeight, y = scrollY, mid = y + innerHeight * 0.5; chase.progress = H > 0 ? y / H : 0;
  chase.rush = Math.min(1, chase.rush + Math.abs(y - lastY) / 700); lastY = y;
  let best = secs[0], d = 1e9; for (const s of secs) { const r = s.el.getBoundingClientRect(), a = r.top + y, b = a + r.height, k = mid < a ? a - mid : mid > b ? mid - b : 0; if (k < d) { d = k; best = s; } }
  chase.fx01 = innerWidth < 860 ? 0.5 : best.x; if (d === 0 && !seen.has(best)) { seen.add(best); if (seen.size > 1) chase.pile(2); }
}
if (calm) $('.go-stage').classList.add('still');
else import('./chase.js').then(({ Chase }) => {
  chase = new Chase($('#chase')); chase.onWreck = (n) => { tally.classList.add('on'); tally.firstChild.textContent = n; tally.classList.remove('hit'); void tally.offsetWidth; tally.classList.add('hit'); };
  if (new URLSearchParams(location.search).has('debug')) window.chase = chase;
  drive(); addEventListener('scroll', drive, { passive: true }); addEventListener('resize', drive); $('#chase').classList.add('on');
}).catch((e) => { console.warn('Chase background unavailable:', e.message); $('.go-stage').classList.add('still'); });

// ---- traps ----------------------------------------------------------------
$('#signs').innerHTML = Object.entries(TRAPS).map(([id, t]) => `<button class="trap" data-id="${id}"><span class="ic">${icon(t.icon)}</span><b>${t.name}</b><span class="what">${t.blurb}</span></button>`).join('');
let armed = 0; const fire = (el) => { const now = performance.now(); if (!chase || now - armed < 450) return; armed = now; chase.trap(el.dataset.id); el.classList.remove('fired'); void el.offsetWidth; el.classList.add('fired'); };
for (const el of $$('.trap')) { el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && fire(el)); el.addEventListener('click', () => { armed = Math.min(armed, performance.now() - 300); fire(el); }); }

// ---- map ------------------------------------------------------------------
const cv = $('#usa'), pick = $('.pick'); let hot = null;
const draw = () => drawUSA(cv, { hot, pad: 4 }), near = (e) => { const r = cv.getBoundingClientRect(); return cityNear(cv, e.clientX - r.left, e.clientY - r.top, 30); }, href = (c) => `play/?go&city=${encodeURIComponent(c.name)}`;
const show = (c) => { if (c.name === hot) return; hot = c.name; cv.style.cursor = 'pointer'; pick.innerHTML = `<a class="btn" href="${href(c)}">Start in ${c.name}, ${c.st}</a>`; draw(); };
cv.addEventListener('pointermove', (e) => { const c = near(e); if (c) show(c); });
cv.addEventListener('click', (e) => { const c = near(e); if (c) matchMedia('(pointer: coarse)').matches ? show(c) : (location.href = href(c)); });
addEventListener('resize', draw); draw(); document.fonts?.ready.then(draw);

// ---- radio ----------------------------------------------------------------
const tuner = new Audio(); let on = null; tuner.volume = 0.8;
const tracks = (s) => [...s.songs, ...(s.skits || [])];
$('#dial').innerHTML = radio.stations.map((s) => { const t = tracks(s), ok = t.some((k) => HAVE.has(k.id)), first = t.find((k) => HAVE.has(k.id)) || t[0]; return `<li><button data-s="${s.id}" ${ok ? '' : 'disabled'}><span class="fq">${s.freq}</span><span class="nm"><b>${s.name}</b><i>${s.genre}</i></span><span class="now">${first.artist ? `“${first.title}”` : first.title}${ok ? '' : ' (off air, back soon)'}</span></button></li>`; }).join('');
const next = {}; const tune = (b) => {
  const s = radio.stations.find((k) => k.id === b.dataset.s), list = tracks(s).filter((k) => HAVE.has(k.id)); if (on === b && !tuner.paused) { tuner.pause(); b.classList.remove('live'); on = null; return; }
  on?.classList.remove('live'); on = b; const i = (next[s.id] = ((next[s.id] ?? -1) + 1) % list.length), t = list[i]; b.classList.add('live'); b.querySelector('.now').textContent = t.artist ? `“${t.title}” by ${t.artist}` : t.title; tuner.src = `audio/radio/${t.id}.mp3`; tuner.play().catch(() => b.classList.remove('live'));
};
$$('#dial button').forEach((b) => (b.onclick = () => tune(b))); tuner.onended = () => { const b = on; on = null; if (b) tune(b); };

// Clips load and play only while on screen.
const io = new IntersectionObserver((es) => { for (const { target: v, isIntersecting: vis } of es) { if (vis) { if (!v.src) v.src = v.dataset.src; if (calm) v.controls = true; else v.play().catch(() => {}); } else v.pause(); } }, { rootMargin: '120px' });
$$('video').forEach((v) => io.observe(v));
