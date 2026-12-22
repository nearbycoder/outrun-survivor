// Renders assets/icon.svg to the favicon, touch icon and app icons in public/.
//   npm i --no-save puppeteer-core && node tools/media/icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const svg = readFileSync('assets/icon.svg', 'utf8'), square = svg.replace('rx="14"', '');
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true }), g = await b.newPage();
const png = async (src, n) => {
  await g.setViewport({ width: n, height: n });
  await g.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${src}`);
  return Buffer.from(await g.screenshot({ omitBackground: true }));
};
writeFileSync('public/apple-touch-icon.png', await png(square, 180));
for (const n of [192, 512]) writeFileSync(`public/icon-${n}.png`, await png(square, n));
const sizes = [16, 32, 48], im = []; for (const n of sizes) im.push(await png(svg, n));
const head = Buffer.alloc(6 + 16 * im.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(im.length, 4);
let at = head.length;
im.forEach((d, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = sizes[i]; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(d.length, o + 8); head.writeUInt32LE(at, o + 12); at += d.length; });
writeFileSync('public/favicon.ico', Buffer.concat([head, ...im]));
await Promise.race([b.close(), new Promise((r) => setTimeout(r, 2000))]); process.exit(0);
