import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
// Which radio clips exist, so stations with nothing to play stay off the dial.
let radio = []; try { radio = readdirSync(at('public/audio/radio')).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4)); } catch { /* none yet */ }
export default defineConfig({
  define: { __RADIO__: JSON.stringify(radio) },
  base: './', // works at a domain root and under /<repo>/ on GitHub Pages
  build: { target: 'es2022', chunkSizeWarningLimit: 900, rollupOptions: { input: { site: at('index.html'), play: at('play/index.html') } } },
});
