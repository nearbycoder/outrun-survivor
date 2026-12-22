# Outrun Survivor — In-Game Radio Credits

All audio files in `public/audio/radio/` (all 14 songs, 20 DJ voice lines, and 3 police-scanner skits) are **AI-generated** locally using open-weight models whose licenses permit open-source redistribution and commercial use.

No real people or specific artists were cloned or imitated.

---

## Models & Licenses

### 1. Radio Songs (14 tracks)
- **Codebase / Pipeline:** ACE-Step 1.5 (`ace-step` v1.5.0) — https://github.com/ace-step/ACE-Step-1.5
  - **Code License:** MIT License (https://github.com/ace-step/ACE-Step-1.5/blob/main/LICENSE)
- **Audio Diffusion Models (DiT):**
  - `ACE-Step/acestep-v15-xl-turbo` (4B DiT, used for `country_1` and `rap_1`) — **MIT License** (https://huggingface.co/ACE-Step/acestep-v15-xl-turbo)
  - `ACE-Step/acestep-v15-turbo` (2B DiT, used for the remaining 12 songs to stay safely within shared unified memory) — **MIT License** (https://huggingface.co/ACE-Step/Ace-Step1.5)
- **5Hz Planner LM:** `ACE-Step/acestep-5Hz-lm-1.7B` (bundled in `ACE-Step/Ace-Step1.5`) — **MIT License** (https://huggingface.co/ACE-Step/Ace-Step1.5)
- **Core Components (`vae`, `Qwen3-Embedding-0.6B`):** bundled in `ACE-Step/Ace-Step1.5` (MIT; upstream Qwen3-Embedding-0.6B is Apache-2.0).
- **Format:** Stereo, 44.1 kHz, 128 kbps MP3, normalized to ~-14.4 LUFS with true peak ≤ -1.0 dBTP.
- **Generation Scripts:** `tools/audio/radio/generate_songs.py` and `tools/audio/radio/master_song.py`.
- **Lyric / Structure Override Note:** Lyrics and metadata were read directly from `src/data/radio.json`. One structural tag adjustment was made in `tools/audio/radio/generate_songs.py` for `dance_1`: `[Outro]` was changed to `[Outro - spoken]` and the final line `"Brenda is disappointed"` was repeated once so the model consistently delivered the punchline instead of truncating it.

### 2. DJ Lines (20 clips) & Police Scanner Skits (3 skits)
- **Model:** Kokoro-82M v1.0 (`hexgrad/Kokoro-82M`, `kokoro` Python package v0.9.4) — https://huggingface.co/hexgrad/Kokoro-82M
  - **License:** Apache License 2.0 (https://huggingface.co/hexgrad/Kokoro-82M/blob/main/README.md)
- **Built-in Voice Mapping (no voice cloning):**
  - `country` DJ (91.3 The Tailgate): `am_michael` (`en-us`, speed 0.88)
  - `rap` DJ (94.7 The Whip): `am_puck` (`en-us`, speed 1.14)
  - `rnb` DJ (97.9 Velvet): `am_onyx` (`en-us`, speed 0.84)
  - `emo` DJ (101.3 The Basement): `af_nicole` (`en-us`, speed 0.90)
  - `metal` DJ (103.5 Hairspray): `am_fenrir` (`en-us`, speed 1.08)
  - `latin` DJ (105.9 La Fuga): `ef_dora` (`es`, speed 1.03)
  - `dance` DJ (107.7 Dial-Up): `bm_fable` (`en-gb`, speed 1.08)
  - `scanner` speakers (AM 1610 Police Scanner):
    - Dispatch (`dispatch, tired middle-aged female`): `af_sarah` (speed 0.94)
    - Unit Twelve (`unit twelve, eager young male`): `am_puck` (speed 1.13)
    - Unit Nine (`unit nine, calm older male`): `am_michael` (speed 0.93)
    - Sheriff (`the sheriff, gruff southern male`): `am_onyx` (speed 0.88)
- **Post-Processing & Format:** Mono, 44.1 kHz, 96 kbps MP3, normalized to ~-15 LUFS. DJ lines use light FM broadcast EQ and compression; scanner skits use a 360–2950 Hz VHF bandpass filter, soft radio compression/hiss, synthesized squelch key-up/tail clicks, and natural comic pauses.
- **Generation Script:** `tools/audio/radio/generate_speech.py`.
