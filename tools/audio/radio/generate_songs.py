#!/usr/bin/env python3
"""Generate comedy radio songs for Outrun Survivor using ACE-Step 1.5 XL (local MLX)."""

import argparse
import fcntl
import gc
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

# Never use or print any saved Hugging Face token
os.environ.pop("HF_TOKEN", None)
os.environ.pop("HUGGING_FACE_HUB_TOKEN", None)
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"

REPO_ROOT = Path(__file__).resolve().parents[3]
RADIO_JSON = REPO_ROOT / "src/data/radio.json"
ACESTEP_ROOT = Path.home() / ".cache/outrun-audio/music/ACE-Step-1.5"
RAW_OUT_ROOT = Path.home() / ".cache/outrun-audio/radio/raw_songs"
AUDITION_ROOT = Path.home() / ".cache/outrun-audio/radio/audition"
LOCK_PATH = Path.home() / ".cache/outrun-audio/model.lock"
FFMPEG = "/opt/homebrew/bin/ffmpeg"

sys.path.insert(0, str(ACESTEP_ROOT))

# Optional lyric adjustments ONLY if a line in radio.json refuses to sing cleanly
LYRIC_OVERRIDES: dict[str, str] = {
    "dance_1": (
        "[Intro]\nIn four hundred feet\nFeel the beat\n\n"
        "[Chorus]\nTurn left, turn right\nWe are driving in the night\n"
        "Turn left, turn right\nRecalculating life\n"
        "In four hundred feet, in four hundred feet\n"
        "Make a U-turn in my heart, and feel the heat\n\n"
        "[Verse]\nMy name is Brenda, I am in the dash\n"
        "I told you turn left and you made a crash\n"
        "I know every street, I know every lane\n"
        "I know where you went Tuesday, please explain\n\n"
        "[Chorus]\nTurn left, turn right\nWe are driving in the night\n"
        "Turn left, turn right\nRecalculating life\n\n"
        "[Verse]\nYou have reached your destination, it is a lake\n"
        "I said it with confidence, that was my mistake\n\n"
        "[Outro - spoken]\nIn four hundred feet\nBrenda is disappointed\nBrenda is disappointed"
    ),
}


def normalize_key(key_str: str) -> str:
    """Normalize key strings like 'E-flat major' to ACE-Step's 'Eb major'."""
    s = key_str.strip()
    s = s.replace("-flat", "b").replace(" flat", "b")
    s = s.replace("-sharp", "#").replace(" sharp", "#")
    return s


def load_songs(station_filter=None, song_filter=None):
    data = json.loads(RADIO_JSON.read_text(encoding="utf-8"))
    songs = []
    for st in data["stations"]:
        st_id = st["id"]
        if station_filter and st_id not in station_filter:
            continue
        for song in st.get("songs", []):
            if song_filter and song["id"] not in song_filter:
                continue
            songs.append((st_id, song))
    return songs


def get_free_memory_pct() -> int:
    res = subprocess.run(["memory_pressure"], capture_output=True, text=True, check=False)
    m = re.search(r"System-wide memory free percentage:\s*(\d+)%", res.stdout)
    return int(m.group(1)) if m else 50


def acquire_model_lock(min_free_pct: int = 35):
    LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    while True:
        free = get_free_memory_pct()
        if free < min_free_pct:
            print(f"[MEM-WAIT] memory free {free}% < {min_free_pct}%; waiting 10s...", flush=True)
            time.sleep(10)
            continue
        f = open(LOCK_PATH, "a+")
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        free2 = get_free_memory_pct()
        if free2 < min_free_pct:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)
            f.close()
            print(f"[MEM-WAIT] after lock, memory free {free2}% < {min_free_pct}%; releasing & waiting 10s...", flush=True)
            time.sleep(10)
            continue
        print(f"[LOCK] Acquired {LOCK_PATH} (memory free={free2}%)", flush=True)
        return f


def main():
    parser = argparse.ArgumentParser(description="Generate Outrun Survivor radio songs via ACE-Step 1.5")
    parser.add_argument("--stations", nargs="+", default=None, help="Station IDs to generate (e.g. country rap rnb emo)")
    parser.add_argument("--songs", nargs="+", default=None, help="Specific song IDs to generate")
    parser.add_argument("--model", default="acestep-v15-turbo", help="ACE-Step DiT model name (2B turbo keeps RAM low)")
    parser.add_argument("--lm", default="acestep-5Hz-lm-1.7B", help="ACE-Step 5Hz LM model name (1.7B saves RAM)")
    parser.add_argument("--takes", type=int, default=2, help="Number of takes per song")
    parser.add_argument("--take-start", type=int, default=1, help="Starting take index (1-based)")
    parser.add_argument("--seed-base", type=int, default=5000, help="Base seed offset")
    parser.add_argument("--steps", type=int, default=None)
    parser.add_argument("--cfg", type=float, default=None)
    parser.add_argument("--shift", type=float, default=None)
    parser.add_argument("--tag", default="turbo_17b")
    args = parser.parse_args()

    songs = load_songs(args.stations, args.songs)
    if not songs:
        print("No matching songs found.", file=sys.stderr)
        sys.exit(1)

    is_turbo = "turbo" in args.model
    steps = args.steps if args.steps is not None else (8 if is_turbo else 40)
    cfg = args.cfg if args.cfg is not None else (1.0 if is_turbo else 7.0)
    shift = args.shift if args.shift is not None else (3.0 if is_turbo else 1.5)

    lock_f = acquire_model_lock(35)
    try:
        _run_generation(songs, args, steps, cfg, shift)
    finally:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
        lock_f.close()
        print("[LOCK] Released model.lock", flush=True)


def _run_generation(songs, args, steps, cfg, shift):

    from acestep.handler import AceStepHandler
    from acestep.llm_inference import LLMHandler
    from acestep.inference import GenerationParams, GenerationConfig, generate_music

    print(f"Initializing DiT={args.model} (MLX) and LM={args.lm} (MLX)...", flush=True)
    t0 = time.time()
    dit_handler = AceStepHandler()
    status, ok = dit_handler.initialize_service(
        project_root=str(ACESTEP_ROOT),
        config_path=args.model,
        device="mps",
        use_mlx_dit=True,
    )
    print(f"DiT init ({time.time()-t0:.1f}s): ok={ok}", flush=True)
    if not ok:
        raise RuntimeError(f"DiT init failed: {status}")

    t1 = time.time()
    llm_handler = LLMHandler()
    lm_status, lm_ok = llm_handler.initialize(
        checkpoint_dir=str(ACESTEP_ROOT / "checkpoints"),
        lm_model_path=args.lm,
        backend="mlx",
        device="mps",
    )
    print(f"LM init ({time.time()-t1:.1f}s): ok={lm_ok}", flush=True)
    if not lm_ok:
        raise RuntimeError(f"LM init failed: {lm_status}")

    AUDITION_ROOT.mkdir(parents=True, exist_ok=True)

    for song_idx, (st_id, song) in enumerate(songs):
        sid = song["id"]
        out_dir = RAW_OUT_ROOT / sid
        out_dir.mkdir(parents=True, exist_ok=True)

        lyrics = LYRIC_OVERRIDES.get(sid, song["lyrics"])
        lang = song.get("language", "en")
        keyscale = normalize_key(song["key"])
        bpm = int(song["bpm"])
        dur = float(song["secs"])
        caption = song["caption"]

        for t_num in range(args.take_start, args.take_start + args.takes):
            seed = args.seed_base + song_idx * 100 + t_num * 17 + sum(ord(c) for c in sid)
            label = f"{sid}_{args.tag}_t{t_num}_s{seed}"
            final_wav = out_dir / f"{label}.wav"
            meta_json = out_dir / f"{label}.json"
            audition_mp3 = AUDITION_ROOT / f"{label}.mp3"

            if final_wav.exists():
                print(f"[SKIP] {label} already exists", flush=True)
                continue

            print(
                f"\n=== Generating {label} | '{song['title']}' | lang={lang} bpm={bpm} key={keyscale} dur={dur}s ===",
                flush=True,
            )
            tg = time.time()
            params = GenerationParams(
                task_type="text2music",
                caption=caption,
                lyrics=lyrics,
                instrumental=False,
                vocal_language=lang,
                bpm=bpm,
                keyscale=keyscale,
                timesignature="4",
                duration=dur,
                inference_steps=steps,
                guidance_scale=cfg,
                shift=shift,
                seed=seed,
                thinking=True,
                lm_temperature=0.80,
                lm_cfg_scale=2.2,
                lm_top_p=0.9,
                lm_negative_prompt="mumbled vocals, gibberish, unintelligible singing, muffled voice, distorted clipping",
                use_cot_metas=False,
                use_cot_caption=False,
                use_cot_lyrics=False,
                use_cot_language=False,
                use_constrained_decoding=True,
            )
            config = GenerationConfig(
                batch_size=1,
                allow_lm_batch=False,
                use_random_seed=False,
                seeds=[seed],
                audio_format="wav",
            )
            res = generate_music(dit_handler, llm_handler, params, config, save_dir=str(out_dir))
            dt = time.time() - tg
            if not res.success or not res.audios:
                print(f"[ERROR] {label} failed ({dt:.1f}s): {res.error}", flush=True)
                continue

            src_path = Path(res.audios[0]["path"])
            src_path.rename(final_wav)

            # Create lightweight 128k MP3 for fast auditioning
            subprocess.run(
                [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(final_wav), "-b:a", "128k", str(audition_mp3)],
                check=True,
            )

            meta = {
                "song_id": sid,
                "station_id": st_id,
                "title": song["title"],
                "artist": song["artist"],
                "label": label,
                "model": args.model,
                "lm": args.lm,
                "seed": seed,
                "steps": steps,
                "cfg": cfg,
                "shift": shift,
                "bpm": bpm,
                "keyscale": keyscale,
                "language": lang,
                "requested_duration": dur,
                "caption": caption,
                "lyrics_overridden": sid in LYRIC_OVERRIDES,
                "elapsed_sec": round(dt, 2),
            }
            meta_json.write_text(json.dumps(meta, indent=2), encoding="utf-8")
            print(f"[OK] {final_wav.name} in {dt:.1f}s -> audition {audition_mp3.name} (mem free={get_free_memory_pct()}%)", flush=True)
            # Clear MLX / PyTorch caches between takes to keep unified memory low
            gc.collect()
            try:
                import mlx.core as mx
                mx.clear_cache()
            except Exception:
                pass
            try:
                import torch
                if torch.backends.mps.is_available():
                    torch.mps.empty_cache()
            except Exception:
                pass


if __name__ == "__main__":
    main()
