import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { DJ_FILES, songIds } from './radio-files.mjs';

const radio = JSON.parse(readFileSync(new URL('../src/data/radio.json', import.meta.url)));
test('radio data is complete and ids are unique', () => {
  const ids = songIds(radio); assert.equal(new Set(ids).size, ids.length);
  for (const s of radio.stations) { assert.ok(s.freq && s.name && s.genre); assert.ok(s.songs.length + (s.skits?.length || 0) >= 2, s.id); for (const t of s.songs) assert.ok(t.title && t.artist && t.lyrics.includes('[Chorus]'), t.id); }
});
test('every radio file belongs to a listed song or DJ line', () => {
  const dir = new URL('../public/audio/radio/', import.meta.url); if (!existsSync(dir)) return;
  const known = new Set([...songIds(radio), ...DJ_FILES(radio)]);
  for (const f of readdirSync(dir)) if (f.endsWith('.mp3')) assert.ok(known.has(f.slice(0, -4)), `${f} is not in radio.json, so it would never play`);
});
