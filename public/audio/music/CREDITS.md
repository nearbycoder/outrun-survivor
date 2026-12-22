# Outrun Survivor — Soundtrack Credits

All soundtrack audio files in `public/audio/music/` are **AI-generated** locally using open-weight models and mastered to stereo 44.1 kHz, 160 kbps MP3, ~-14 LUFS (true peak ≤ -1.0 dBTP), with seamless bar-aligned loops on loopable cues.

## Model & License

- **Codebase / Pipeline:** ACE-Step 1.5 (`ace-step` v1.5.0) — https://github.com/ace-step/ACE-Step-1.5
  - **Code License:** MIT License (https://github.com/ace-step/ACE-Step-1.5/blob/main/LICENSE)
- **Audio Diffusion Model (DiT):** `ACE-Step/acestep-v15-xl-turbo` (4B DiT, 8 steps, `shift=3.0`, MLX native)
  - **Model Card & License:** MIT License (https://huggingface.co/ACE-Step/acestep-v15-xl-turbo)
- **5Hz Planner LM:** `ACE-Step/acestep-5Hz-lm-1.7B` (included in `ACE-Step/Ace-Step1.5`, MLX native)
  - **Model Card & License:** MIT License (https://huggingface.co/ACE-Step/Ace-Step1.5)
- **Core Components (`vae`, `Qwen3-Embedding-0.6B`):** bundled in `ACE-Step/Ace-Step1.5` (MIT; Qwen3-Embedding-0.6B upstream Apache-2.0).

> Note on license verification: Both the official GitHub repository `LICENSE` file and the Hugging Face model cards for `ACE-Step/Ace-Step1.5` and `ACE-Step/acestep-v15-xl-turbo` declare the **MIT License**, permitting open-source redistribution and commercial use of generated audio outputs.

---

## Track Details & Prompts

All tracks were generated with `instrumental=True`, `lyrics="[Instrumental]"`, `timesignature=4`, and `use_cot_caption=False` / `use_cot_metas=False`.

### `title.mp3`
- **Role:** Title screen (loopable, 20-bar seamless loop)
- **Duration / BPM / Key:** 51.61 s | ~93 BPM (requested 95) | E minor
- **Loudness:** -14.20 LUFS | -1.30 dBTP
- **Selected Take:** `title_xl_turbo_v2_t1_s5011` (seed `5011`, chosen from 6 takes)
- **Prompt:**
  > Instrumental smoky desert-highway rock crossed with warm dark analogue synth, 95 BPM, laid-back golden sunset cruise in a V8 muscle car, gritty low twangy baritone electric guitar with dark spring reverb, deep steady pulsing analogue mono-synth bassline, live-feeling unhurried rock drums with crisp snare and steady ride, dusty cinematic American desert road thriller atmosphere, cool moody twilight swagger, no funk brass, no vocals, pure instrumental

### `chase_1.mp3`
- **Role:** Early chase (loopable, 40-bar seamless loop)
- **Duration / BPM / Key:** 77.41 s | 124 BPM | E minor
- **Loudness:** -14.42 LUFS | -1.41 dBTP
- **Selected Take:** `chase_1_xl_turbo_lm17b_t2_s2124` (seed `2124`, chosen from 3 takes)
- **Prompt:**
  > Instrumental driving desert-highway rock crossed with analogue synth, 124 BPM, confident groovy early muscle-car chase, gritty overdriven baritone surf guitar riff with spring reverb, tight punchy live rock drums with snappy snare and driving ride cymbal, deep pulsing 16th-note analogue mono-synth bassline, warm gritty vintage analog synth stabs, 1970s highway chase film soundtrack energy, swaggering locked-in groove, pure instrumental, no vocals

### `chase_2.mp3`
- **Role:** Night chase (loopable, 36-bar seamless loop)
- **Duration / BPM / Key:** 64.97 s | ~133 BPM (requested 132) | D minor
- **Loudness:** -14.42 LUFS | -1.68 dBTP
- **Selected Take:** `chase_2_xl_turbo_v2_t3_s7132` (seed `7132`, chosen from 5 takes)
- **Prompt:**
  > Instrumental urgent fast-driving nighttime desert-highway rock crossed with pulsing analogue synth, 132 BPM full-time rock beat, relentless driving live rock drums with constant driving eighth-note hi-hats and cracking snare on beats two and four, gritty overdriven baritone electric guitar chugging riffs and sharp twangy lead phrases, urgent pulsing sixteenth-note analogue bass synth, tense brooding vintage analog synth pads, dark midnight muscle-car pursuit action film score, urgent forward momentum, pure instrumental, no vocals

### `chase_3.mp3`
- **Role:** Six-star manhunt (loopable, 40-bar seamless loop)
- **Duration / BPM / Key:** 68.57 s | 140 BPM | E minor
- **Loudness:** -14.46 LUFS | -1.78 dBTP
- **Selected Take:** `chase_3_xl_turbo_v2_t3_s7140` (seed `7140`, chosen from 3 takes)
- **Prompt:**
  > Instrumental ferocious high-speed desert-highway action rock crossed with aggressive analogue synth, 140 BPM full-time fast punk-garage rock beat, relentless pounding live rock drums with rapid driving snare and crashing cymbals, blistering gritty overdriven baritone and surf guitar riffs, frantic throbbing distorted analogue bass synth, urgent searing vintage analog synth lead accents, all-out six-star police manhunt climax in a V8 muscle car, nonstop adrenaline rush, pure instrumental, no vocals

### `gameover.mp3`
- **Role:** Game-over moody sting (one-shot)
- **Duration / BPM / Key:** 11.40 s | ~84 BPM | E minor
- **Loudness:** -14.44 LUFS | -3.51 dBTP
- **Selected Take:** `gameover_xl_turbo_lm17b_t1_s1084` (seed `1084`, chosen from 3 takes)
- **Prompt:**
  > Short instrumental dramatic moody film-noir desert rock ending sting, 84 BPM, somber busted finale of a muscle-car chase, lone gritty spring-reverb baritone electric guitar striking a dark minor cadence that rings out, deep ominous descending analogue bass synth swell, single heavy live floor tom and dark ride cymbal decay, tense dusty American highway silence at the end, pure instrumental, no vocals

### `dawn.mp3`
- **Role:** Victorious sunrise cue (one-shot)
- **Duration / BPM / Key:** 21.40 s | ~102 BPM | E major
- **Loudness:** -14.43 LUFS | -3.19 dBTP
- **Selected Take:** `dawn_xl_turbo_lm17b_t1_s1102` (seed `1102`, chosen from 3 takes)
- **Prompt:**
  > Short instrumental triumphant victorious sunrise cinematic rock and warm analogue synth cue, 102 BPM, golden desert dawn after surviving an all-night highway chase, soaring bright twangy clean electric surf guitar melody with warm spring reverb, glowing warm vintage analogue brass-synth pads swelling up, uplifting live rock drum fill resolving into a proud sustained major chord fade, hopeful sun-drenched American road movie finale, pure instrumental, no vocals
