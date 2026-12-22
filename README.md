<img src="assets/icon.svg" width="64" height="64" alt="">

# Outrun Survivor

A survivors-style car chase across a real map of America. You have a supercharged V8 and every cop in the state behind you. You can't shoot them. Make them hit each other, and stay ahead until dawn.

**[Play in your browser](https://nearbycoder.github.io/outrun-survivor/play/)** · [Website](https://nearbycoder.github.io/outrun-survivor/)

![A hot rod being chased down an interstate](public/media/share.jpg)

- **Cops only wreck when they hit another cop.** Traps spin, stall, drag, blind and launch them; the pile-up is up to you.
- **The lower 48 at 1:100.** Real interstates with their real numbers, 87 cities, every state line, plus ramps, streets, hills and loop-de-loops.
- **Real handling.** Slip-curve tyres, weight transfer, momentum-conserving collisions.
- **Nine traps, nine mods, nine evolutions.** A run is ten minutes, sunset to sunrise.
- **A car radio with eight comedy stations**: country, rap, R&B, emo, 80s metal, cumbia, eurodance and a police scanner, with DJs. Or leave it on the score, which follows the heat.
- Keyboard, mouse, controller or touch.

## Controls

| | Keyboard and mouse | Controller | Touch |
| --- | --- | --- | --- |
| Steer | A/D, arrows, or hold left button | Left stick | Drag anywhere |
| Brake, reverse | S | LT | BRAKE |
| Drift | Hold Space | Hold A or RB | Hold DRIFT |
| Nitro | Shift | X or LB | NITRO |
| Radio | Q / E | D-pad up / down | Tap the station |
| Pause / map | Esc / Tab | Start / Select | Pause button |

The car grips until you hold drift. Drifting turns tighter, and letting go gives a boost: blue sparks for a small one, orange for a big one. Swing the tail or fire the nitro into a cop to shove them at another.

Gas is automatic and the car settles along the road when you let go of the wheel; turn either off in Settings. Settings also has graphics presets (Auto steps down by itself on slower machines), individual effect toggles, and separate volumes for music, effects, engine and sirens.

## Run it

```sh
npm install
npm run dev       # site at /, game at /play/
npm test          # simulation tests
npm run balance   # bots play full runs and report difficulty
npm run build
```

Handy URL options for `/play/`: `?go` skips the menu, `?city=Denver`, `?seed=5`, `?gfx=low|medium|high|ultra`, `?bot` lets the bot drive, `?t=300` starts five minutes in.

## How it is put together

- `src/sim`: the whole game with no rendering. It runs headless in Node, which is how the tests and balance bots work.
- `src/render`: Three.js. All models are generated in code. `post.js` holds the wet-road reflections, contact shading, mist, shockwaves and colour grade.
- `src/platform`, `src/ui`: input, audio, HUD and menus.
- `tools/build-map.mjs`: turns public map data into `src/data/usa.json`.
- `site`, `index.html`: the website. `site/chase.js` is the live chase behind the page, built from the game's own cars, physics and effects. `tools/media/capture.mjs` records the stills and clips.

Sounds are plain mp3s in `public/audio`. Replace a file to replace a sound; missing ones are skipped. Radio stations, lyrics and DJ lines live in `src/data/radio.json`; a station shows up once at least one of its songs exists in `public/audio/radio`.

## Credits

Sound effects were made with [MOSS-SoundEffect v2](https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0) (Apache 2.0) and code in `tools/audio/sfx`; music with [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) (MIT), including the sung radio songs; DJs and the police scanner with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). All of it ran locally. Prompts and seeds are in the `CREDITS.md` beside the files.

Interstates from [Natural Earth](https://www.naturalearthdata.com/) and state outlines from the US Census Bureau via [us-atlas](https://github.com/topojson/us-atlas), both public domain data. Typeface: [Overpass](https://github.com/RedHatOfficial/Overpass), SIL OFL. Music, voices and some sound effects are AI-generated with open models on a local machine; see the `CREDITS.md` files in `public/audio`.

Created in [T3 Code](https://t3.codes). Code is [MIT licensed](LICENSE).
