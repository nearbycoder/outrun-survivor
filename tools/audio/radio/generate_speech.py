#!/usr/bin/env python3
"""Generate radio DJ lines and police-scanner comedy skits using Kokoro-82M (Apache-2.0, CPU)."""

import argparse
import fcntl
import json
import os
import re
import subprocess
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

# Never use or print any saved Hugging Face token
os.environ.pop("HF_TOKEN", None)
os.environ.pop("HUGGING_FACE_HUB_TOKEN", None)
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"

REPO_ROOT = Path(__file__).resolve().parents[3]
RADIO_JSON = REPO_ROOT / "src/data/radio.json"
OUT_DIR = REPO_ROOT / "public/audio/radio"
RAW_SPEECH_DIR = Path.home() / ".cache/outrun-audio/radio/raw_speech"
LOCK_PATH = Path.home() / ".cache/outrun-audio/model.lock"
FFMPEG = "/opt/homebrew/bin/ffmpeg"
SR = 24000

# Built-in Kokoro-82M voices matched to station DJ voice notes (never cloning real people)
DJ_VOICES = {
    "country": {"lang": "a", "voice": "am_michael", "speed": 0.88},  # slow friendly older male
    "rap":     {"lang": "a", "voice": "am_puck",    "speed": 1.14},  # fast hyped young male
    "rnb":     {"lang": "a", "voice": "am_onyx",    "speed": 0.84},  # very deep smooth male, slow
    "emo":     {"lang": "a", "voice": "af_nicole",  "speed": 0.90},  # monotone bored teenage female
    "metal":   {"lang": "a", "voice": "am_fenrir",  "speed": 1.08},  # energetic rough rock radio male
    "latin":   {"lang": "e", "voice": "ef_dora",    "speed": 1.03},  # energetic warm female, Spanish
    "dance":   {"lang": "b", "voice": "bm_fable",   "speed": 1.08},  # cheerful European-accented male
}

# Consistent voices per scanner character across all skits
SCANNER_VOICES = {
    "dispatch, tired middle-aged female": {"lang": "a", "voice": "af_sarah",   "speed": 0.94},
    "unit twelve, eager young male":      {"lang": "a", "voice": "am_puck",    "speed": 1.13},
    "unit nine, calm older male":         {"lang": "a", "voice": "am_michael", "speed": 0.93},
    "the sheriff, gruff southern male":   {"lang": "a", "voice": "am_onyx",    "speed": 0.88},
}


class KokoroRunner:
    def __init__(self):
        self._pipelines = {}

    def _get_pipeline(self, lang_code: str):
        if lang_code not in self._pipelines:
            from kokoro import KPipeline
            self._pipelines[lang_code] = KPipeline(lang_code=lang_code, repo_id="hexgrad/Kokoro-82M", device="cpu")
        return self._pipelines[lang_code]

    def synth(self, text: str, lang_code: str, voice: str, speed: float = 1.0) -> np.ndarray:
        pipe = self._get_pipeline(lang_code)
        chunks = []
        for _, _, audio in pipe(text, voice=voice, speed=speed):
            if audio is not None and len(audio) > 0:
                chunks.append(np.asarray(audio, dtype=np.float32))
        if not chunks:
            return np.zeros(int(0.2 * SR), dtype=np.float32)
        wav = np.concatenate(chunks, axis=0)
        # Trim outer silence cleanly
        idx = np.where(np.abs(wav) > 0.008)[0]
        if len(idx) > 0:
            s0 = max(0, int(idx[0]) - int(0.03 * SR))
            s1 = min(len(wav), int(idx[-1]) + int(0.05 * SR))
            wav = wav[s0:s1]
        return wav


def make_squelch(kind: str = "tail", rng=None) -> np.ndarray:
    """Synthesize a crisp VHF police-radio key-up click or squelch tail burst."""
    if rng is None:
        rng = np.random.default_rng(42)
    sos = signal.butter(4, [700.0 / (SR / 2), 3400.0 / (SR / 2)], btype="bandpass", output="sos")
    if kind == "open":
        n = int(0.032 * SR)
        t = np.arange(n) / SR
        noise = rng.standard_normal(n) * 0.28
        click = np.sin(2 * np.pi * 1650 * t) * np.exp(-t * 140) * 0.18
        env = np.sin(np.pi * np.linspace(0, 1, n)) ** 0.5
        out = signal.sosfilt(sos, noise + click) * env
        return (out * 0.55).astype(np.float32)
    else:
        n = int(0.068 * SR)
        t = np.arange(n) / SR
        noise = rng.standard_normal(n) * 0.35
        env = np.exp(-t * 32.0) * (1.0 - np.exp(-t * 450.0))
        out = signal.sosfilt(sos, noise) * env
        return (out * 0.60).astype(np.float32)


def process_scanner_line(wav: np.ndarray, rng) -> np.ndarray:
    """Band-pass filter, slight VHF compression/grit, plus subtle carrier hiss."""
    # Band-pass 360 Hz - 2950 Hz (classic narrowband FM police dispatch radio)
    sos_bp = signal.butter(4, [360.0 / (SR / 2), 2950.0 / (SR / 2)], btype="bandpass", output="sos")
    y = signal.sosfilt(sos_bp, wav)
    # Soft radio limiter/saturation for punchy intelligible dispatch presence
    rms = float(np.sqrt(np.mean(y ** 2) + 1e-9))
    y = y / (rms + 1e-6) * 0.18
    y = np.tanh(y * 1.9) * 0.55
    # Subtle carrier static floor while transmitter is keyed
    hiss = signal.sosfilt(sos_bp, rng.standard_normal(len(y))) * 0.012
    y = y + hiss
    # Short fade-in/out on transmission body
    fi = min(int(0.008 * SR), len(y) // 4)
    if fi > 0:
        y[:fi] *= np.linspace(0, 1, fi)
        y[-fi:] *= np.linspace(1, 0, fi)
    return y.astype(np.float32)


def encode_mono_mp3(in_wav: Path, final_mp3: Path, af_filter: str, bitrate: str = "96k"):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_mp3 = final_mp3.parent / f".{final_mp3.name}.tmp.mp3"
    # Two-pass loudnorm measurement on filtered audio
    meas_cmd = [
        FFMPEG, "-hide_banner", "-y", "-i", str(in_wav),
        "-af", f"{af_filter},loudnorm=I=-15.0:TP=-1.5:LRA=9:print_format=json",
        "-f", "null", "-",
    ]
    res = subprocess.run(meas_cmd, capture_output=True, text=True, check=True)
    m = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", res.stderr, flags=re.DOTALL)
    stats = json.loads(m[-1])
    full_af = (
        f"{af_filter},"
        f"loudnorm=I=-15.0:TP=-1.5:LRA=9:"
        f"measured_I={stats['input_i']}:measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:linear=true"
    )
    subprocess.run(
        [
            FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(in_wav),
            "-af", full_af,
            "-ar", "44100", "-ac", "1",
            "-c:a", "libmp3lame", "-b:a", bitrate,
            str(tmp_mp3),
        ],
        check=True,
    )
    os.replace(tmp_mp3, final_mp3)
    kb = final_mp3.stat().st_size / 1024.0
    print(f"[DELIVERED] {final_mp3.name} ({kb:.1f} KB, mono {bitrate})", flush=True)


def generate_dj_lines(runner: KokoroRunner, data: dict, stations_filter=None):
    dj_raw_dir = RAW_SPEECH_DIR / "dj"
    dj_raw_dir.mkdir(parents=True, exist_ok=True)

    # Light FM broadcast EQ & compression
    base_dj_af = (
        "highpass=f=85,lowpass=f=12500,"
        "equalizer=f=180:width_type=q:width=1.0:g=1.8,"
        "equalizer=f=3000:width_type=q:width=1.2:g=2.5,"
        "acompressor=threshold=-18dB:ratio=3.5:attack=5:release=65:makeup=2"
    )
    metal_dj_af = (
        "highpass=f=95,lowpass=f=11500,"
        "equalizer=f=2400:width_type=q:width=1.1:g=4.0,"
        "acompressor=threshold=-20dB:ratio=5.0:attack=3:release=50:makeup=3"
    )

    for st in data["stations"]:
        st_id = st["id"]
        if stations_filter and st_id not in stations_filter:
            continue
        dj_list = st.get("dj", [])
        if not dj_list:
            continue
        cfg = DJ_VOICES[st_id]
        af = metal_dj_af if st_id == "metal" else base_dj_af
        for idx, line in enumerate(dj_list, start=1):
            wav = runner.synth(line["text"], cfg["lang"], cfg["voice"], cfg["speed"])
            # Add tiny natural 40ms padding front and 120ms back
            padded = np.concatenate([np.zeros(int(0.04 * SR), dtype=np.float32), wav, np.zeros(int(0.12 * SR), dtype=np.float32)])
            raw_wav = dj_raw_dir / f"{st_id}_dj_{idx}.wav"
            sf.write(str(raw_wav), padded, SR, subtype="PCM_16")
            out_mp3 = OUT_DIR / f"{st_id}_dj_{idx}.mp3"
            encode_mono_mp3(raw_wav, out_mp3, af, bitrate="96k")


def generate_scanner_skits(runner: KokoroRunner, data: dict, skits_filter=None):
    skit_raw_dir = RAW_SPEECH_DIR / "scanner"
    skit_raw_dir.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1610)

    scanner_st = next(s for s in data["stations"] if s["id"] == "scanner")
    for skit in scanner_st.get("skits", []):
        skit_id = skit["id"]
        if skits_filter and skit_id not in skits_filter:
            continue

        parts = [np.zeros(int(0.08 * SR), dtype=np.float32)]
        lines = skit["lines"]
        for i, (speaker, text) in enumerate(lines):
            cfg = SCANNER_VOICES[speaker]
            raw_line = runner.synth(text, cfg["lang"], cfg["voice"], cfg["speed"])
            radio_line = process_scanner_line(raw_line, rng)
            open_sq = make_squelch("open", rng)
            tail_sq = make_squelch("tail", rng)
            parts.append(open_sq)
            parts.append(radio_line)
            parts.append(tail_sq)

            # Natural comic pause between radio transmissions
            if i < len(lines) - 1:
                # Slightly longer beat before a short deadpan punchline
                next_len = len(lines[i + 1][1])
                pause_s = 0.58 if (i == len(lines) - 2 or next_len < 30) else 0.42
                parts.append(np.zeros(int(pause_s * SR), dtype=np.float32))

        parts.append(np.zeros(int(0.15 * SR), dtype=np.float32))
        combined = np.concatenate(parts, axis=0)
        raw_wav = skit_raw_dir / f"{skit_id}.wav"
        sf.write(str(raw_wav), combined, SR, subtype="PCM_16")
        out_mp3 = OUT_DIR / f"{skit_id}.mp3"
        # Light final band-limit + loudnorm
        encode_mono_mp3(raw_wav, out_mp3, "highpass=f=300,lowpass=f=3400", bitrate="96k")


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
    p = argparse.ArgumentParser()
    p.add_argument("--only", choices=["all", "dj", "scanner"], default="all")
    p.add_argument("--stations", nargs="+", default=None)
    p.add_argument("--skits", nargs="+", default=None)
    args = p.parse_args()

    data = json.loads(RADIO_JSON.read_text(encoding="utf-8"))
    lock_f = acquire_model_lock(35)
    try:
        runner = KokoroRunner()
        if args.only in ("all", "dj"):
            generate_dj_lines(runner, data, args.stations)
        if args.only in ("all", "scanner"):
            generate_scanner_skits(runner, data, args.skits)
    finally:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
        lock_f.close()
        print("[LOCK] Released model.lock", flush=True)


if __name__ == "__main__":
    main()
