#!/usr/bin/env python3
"""Master a chosen radio song WAV to stereo 44.1kHz 128kbps MP3 at -14 LUFS (TP <= -1 dBTP) with atomic write."""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

FFMPEG = "/opt/homebrew/bin/ffmpeg"
FFPROBE = "/opt/homebrew/bin/ffprobe"
OUT_DIR = Path(__file__).resolve().parents[3] / "public/audio/radio"


def measure_loudnorm(path: str, target_i: float = -14.0, target_tp: float = -1.0, target_lra: float = 11.0):
    cmd = [
        FFMPEG, "-hide_banner", "-y", "-i", path,
        "-af", f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:print_format=json",
        "-f", "null", "-",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    m = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", res.stderr, flags=re.DOTALL)
    if not m:
        raise RuntimeError(f"Could not parse loudnorm JSON:\n{res.stderr}")
    return json.loads(m[-1])


def trim_and_clean(wav_path: Path, out_wav: Path, start_s: float = 0.0, end_s: float = -1.0, fade_out_s: float = 0.0):
    audio, sr = sf.read(str(wav_path), always_2d=True)
    s0 = int(round(start_s * sr)) if start_s > 0 else 0
    s1 = int(round(end_s * sr)) if end_s > 0 else len(audio)
    seg = audio[s0:s1].copy()

    # Auto-trim excess leading silence (keep ~30ms lead-in before first audio > -50 dBFS)
    if start_s == 0.0:
        env = np.max(np.abs(seg), axis=1)
        idx = np.where(env > 0.003)[0]
        if len(idx) > 0:
            lead = max(0, int(idx[0]) - int(0.03 * sr))
            if lead > int(0.08 * sr):
                seg = seg[lead:]

    # Auto-trim trailing dead air (> 0.6s below -55 dBFS) if end_s wasn't forced
    if end_s <= 0:
        env = np.max(np.abs(seg), axis=1)
        idx = np.where(env > 0.0018)[0]
        if len(idx) > 0:
            tail = min(len(seg), int(idx[-1]) + int(0.45 * sr))
            seg = seg[:tail]

    # Tiny 8ms de-click fade-in
    fi = min(int(0.008 * sr), len(seg) // 10)
    if fi > 0:
        seg[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]

    # Optional smooth fade-out (or gentle 150ms tail guard)
    fo_sec = fade_out_s if fade_out_s > 0 else 0.12
    fo = min(int(fo_sec * sr), len(seg) // 3)
    if fo > 0:
        t = np.linspace(0.0, np.pi / 2.0, fo)[:, None]
        seg[-fo:] *= np.cos(t) ** 2

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_wav), seg, sr, subtype="PCM_24")
    return len(seg) / sr


def main():
    p = argparse.ArgumentParser()
    p.add_argument("song_id", help="Output song ID (e.g. country_1)")
    p.add_argument("in_wav", help="Path to chosen raw WAV take")
    p.add_argument("--start", type=float, default=0.0)
    p.add_argument("--end", type=float, default=-1.0)
    p.add_argument("--fade-out", type=float, default=0.0, help="Optional fade-out duration in seconds")
    p.add_argument("--lufs", type=float, default=-14.0)
    p.add_argument("--tp", type=float, default=-1.0)
    p.add_argument("--bitrate", default="128k")
    args = p.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path.home() / ".cache/outrun-audio/radio/master_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    cleaned_wav = tmp_dir / f"{args.song_id}_clean.wav"

    dur_clean = trim_and_clean(Path(args.in_wav), cleaned_wav, args.start, args.end, args.fade_out)
    stats = measure_loudnorm(str(cleaned_wav), args.lufs, args.tp)

    af = (
        f"loudnorm=I={args.lufs}:TP={args.tp}:LRA=11:"
        f"measured_I={stats['input_i']}:measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:linear=true,"
        f"alimiter=limit=0.75:level=false:attack=2:release=40"
    )
    tmp_mp3 = OUT_DIR / f".{args.song_id}.tmp.mp3"
    final_mp3 = OUT_DIR / f"{args.song_id}.mp3"

    subprocess.run(
        [
            FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(cleaned_wav),
            "-af", af,
            "-ar", "44100", "-ac", "2",
            "-c:a", "libmp3lame", "-b:a", args.bitrate,
            str(tmp_mp3),
        ],
        check=True,
    )

    final_stats = measure_loudnorm(str(tmp_mp3), args.lufs, args.tp)
    probe = subprocess.run(
        [FFPROBE, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(tmp_mp3)],
        capture_output=True, text=True, check=True,
    )
    pdata = json.loads(probe.stdout)
    dur = float(pdata["format"]["duration"])
    kb = tmp_mp3.stat().st_size / 1024.0

    # Atomic rename into place
    os.replace(tmp_mp3, final_mp3)
    print(
        f"[DELIVERED] {final_mp3.name} | dur={dur:.2f}s (clean={dur_clean:.2f}s) | "
        f"{kb:.1f} KB | 44.1kHz stereo {args.bitrate} | "
        f"LUFS={final_stats['input_i']} | TP={final_stats['input_tp']} dBTP"
    )


if __name__ == "__main__":
    main()
