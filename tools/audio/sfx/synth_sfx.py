#!/usr/bin/env python3
"""
Procedural DSP synthesis for Outrun Survivor SFX.
Generates high-craft 44.1 kHz mono WAV candidates into an output directory
for:
  - Coherent Big-Block V8 Engine loops (engine_idle, engine_low, engine_high)
  - American Police Siren loops (siren_wail, siren_yelp)
  - Helicopter rotor thump loop candidate (helicopter)
  - Crisp Outrun UI/pickup/sting/gadget one-shots (cash, ui_click, levelup,
    state_line, magnet, emp, busted_hit, pickup_chime)

All periodic loops are rendered with exact integer cycle counts and circular
filtering so start and end join sample-accurately with zero click or seam.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import numpy as np
from scipy import signal
import soundfile as sf

SR = 44100


def _soft_clip(x: np.ndarray, drive: float = 1.0) -> np.ndarray:
    return np.tanh(x * drive) / np.tanh(drive) if drive > 0 else x


def _circular_biquad_eq(x: np.ndarray, sos: np.ndarray) -> np.ndarray:
    """Apply an IIR filter seamlessly on a periodic signal by tripling and slicing the middle."""
    n = len(x)
    x3 = np.concatenate([x, x, x])
    y3 = signal.sosfilt(sos, x3)
    return y3[n : 2 * n]


def _circular_peak_eq(x: np.ndarray, freq: float, gain_db: float, q: float) -> np.ndarray:
    """Parametric peaking EQ applied circularly."""
    w0 = 2.0 * np.pi * freq / SR
    A = 10.0 ** (gain_db / 40.0)
    alpha = np.sin(w0) / (2.0 * q)
    b0 = 1.0 + alpha * A
    b1 = -2.0 * np.cos(w0)
    b2 = 1.0 - alpha * A
    a0 = 1.0 + alpha / A
    a1 = -2.0 * np.cos(w0)
    a2 = 1.0 - alpha / A
    sos = np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]])
    return _circular_biquad_eq(x, sos)


def _circular_delay(x: np.ndarray, delay_samples: float) -> np.ndarray:
    """Fractional circular delay via FFT phase shift."""
    n = len(x)
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n)
    phase = np.exp(-2j * np.pi * freqs * delay_samples)
    return np.fft.irfft(X * phase, n=n)


def _normalize_peak(x: np.ndarray, target_dbfs: float = -1.5) -> np.ndarray:
    x = x - np.mean(x)
    peak = np.max(np.abs(x))
    if peak < 1e-12:
        return x
    target = 10.0 ** (target_dbfs / 20.0)
    return (x / peak) * target


# ---------------------------------------------------------------------------
# 1. COHERENT BIG-BLOCK V8 ENGINE SUITE (idle / low / high)
# ---------------------------------------------------------------------------

def _v8_shared_exhaust_cabinet(
    left_bank: np.ndarray,
    right_bank: np.ndarray,
    load: float,
) -> np.ndarray:
    """
    Shared physical exhaust pipes + H-pipe cross-talk + glasspack muffler
    resonance so all three engine states (idle, low, high) belong to the
    exact same V8 hot rod.
    """
    # Dual exhaust lengths (left slightly longer -> 1.85ms pipe delay, subtle comb)
    left_pipe = left_bank + 0.34 * _circular_delay(left_bank, 0.00185 * SR) - 0.14 * _circular_delay(left_bank, 0.0042 * SR)
    right_pipe = right_bank + 0.30 * _circular_delay(right_bank, 0.00142 * SR) - 0.12 * _circular_delay(right_bank, 0.0036 * SR)

    # H-pipe crossover blends banks slightly
    sig = 0.56 * left_pipe + 0.44 * right_pipe
    sig += 0.22 * _circular_delay(sig, 0.0052 * SR)  # tailpipe cavity resonance (~192 Hz comb)

    # Shared big-block glasspack muffler / exhaust manifold formant signature
    # Deep chest thump (~68 Hz), hollow muscle-car throat (~175 Hz), bark (~480 Hz), rasp (~1250 Hz)
    sig = _circular_peak_eq(sig, 68.0, 6.5 - 1.5 * load, q=1.15)
    sig = _circular_peak_eq(sig, 175.0, 3.0 + 1.5 * load, q=1.35)
    sig = _circular_peak_eq(sig, 480.0, 1.0 + 3.0 * load, q=1.3)
    sig = _circular_peak_eq(sig, 1250.0, -2.5 + 3.8 * load, q=1.2)
    sig = _circular_peak_eq(sig, 2900.0, -6.0 + 3.5 * load, q=0.9)

    # Warm manifold tube asymmetric saturation (adds authentic even-order warmth)
    sig = _soft_clip(sig + 0.10 * (sig ** 2) - 0.10 * np.mean(sig ** 2), drive=1.55 + 0.85 * load)

    # Band-limit cleanly: remove sub-26Hz DC/rumble and harsh aliasing
    hp = signal.butter(2, 26.0 / (SR / 2), btype="highpass", output="sos")
    lp = signal.butter(3, (3600.0 + 4800.0 * load) / (SR / 2), btype="lowpass", output="sos")
    sig = _circular_biquad_eq(sig, hp)
    sig = _circular_biquad_eq(sig, lp)
    return sig


def synth_v8_engine(
    rpm: float,
    target_sec: float,
    load: float,
    cam_lope: float,
    supercharger: float,
    seed: int = 42,
) -> np.ndarray:
    """
    Physically-inspired 90-degree cross-plane Big-Block V8 synthesizer.
    Firing order: 1-8-4-3-6-5-7-2
      Left bank  (1,3,5,7): 0, 270, 450, 540 deg  (uneven: 270, 180, 90, 180)
      Right bank (2,4,6,8): 90, 180, 360, 630 deg (uneven: 90, 180, 270, 180)
    """
    rng = np.random.default_rng(seed)

    # 4-stroke cycle frequency = rpm / 120 Hz
    cycle_hz = rpm / 120.0
    n_cycles = max(4, int(round(target_sec * cycle_hz)))
    dur = n_cycles / cycle_hz
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    # Exact cycle phase in [0, n_cycles)
    cycle_pos = np.arange(n) * (n_cycles / n)

    left_angles_deg = [0.0, 270.0, 450.0, 540.0]
    right_angles_deg = [90.0, 180.0, 360.0, 630.0]

    # Periodic slow cam-lope RPM wobble (integer cycles over loop -> zero seam!)
    # Big-block cammed idle lopes subtly at ~1.5-2.5 Hz
    lope_mod = (
        cam_lope
        * (
            0.55 * np.sin(2.0 * np.pi * 3 * (np.arange(n) / n) + 0.4)
            + 0.30 * np.sin(2.0 * np.pi * 5 * (np.arange(n) / n) + 1.9)
            + 0.15 * np.sin(2.0 * np.pi * 7 * (np.arange(n) / n) + 0.8)
        )
    )

    # Build firing pulse trains for left & right banks
    left_bank = np.zeros(n, dtype=np.float64)
    right_bank = np.zeros(n, dtype=np.float64)

    # Pulse width scales inversely with RPM (shorter sharper pulses at high RPM)
    pulse_dur = np.clip(0.0145 * (900.0 / rpm) ** 0.72, 0.0022, 0.022)
    pulse_len = max(32, int(pulse_dur * SR * 4.5))
    tp = np.arange(pulse_len) / SR

    # Base combustion pulse shape: organic damped exhaust pressure puff (low thump + woody pipe pop)
    tau_att = max(0.00045, 0.0018 * (800.0 / rpm) ** 0.65)
    tau_dec = max(0.0022, 0.0135 * (800.0 / rpm) ** 0.78)
    f_slug = 58.0 + 0.024 * rpm  # exhaust slug fundamental

    def make_pulse(amp: float, pitch_jitter: float) -> np.ndarray:
        env = (1.0 - np.exp(-tp / tau_att)) * np.exp(-tp / tau_dec)
        # Pitch drops slightly over the exhaust puff (real pressure wave expansion!)
        f_inst = f_slug * pitch_jitter * (1.0 + 0.35 * np.exp(-tp / (tau_dec * 0.45)))
        ph_p = 2.0 * np.pi * np.cumsum(f_inst) / SR
        wave = (
            1.00 * np.sin(ph_p)
            + (0.42 + 0.35 * load) * np.sin(2.0 * ph_p + 0.35)
            + (0.20 + 0.28 * load) * np.sin(3.0 * ph_p + 0.8)
        )
        # Low-frequency pressure push (gives real chesty thump rather than buzzy saw)
        punch = (1.0 - np.exp(-tp / (tau_att * 1.1))) * np.exp(-tp / (tau_dec * 0.65))
        return amp * (0.48 * punch + 0.72 * env * wave)

    # Periodic white noise bursts for exhaust gas turbulence (shaped into low-mid puff + upper rasp!)
    raw_noise_l = rng.standard_normal(n)
    raw_noise_r = rng.standard_normal(n)
    bp_puff = signal.butter(
        2,
        [85.0 / (SR / 2), (650.0 + 1200.0 * load) / (SR / 2)],
        btype="bandpass",
        output="sos",
    )
    bp_rasp = signal.butter(
        2,
        [450.0 / (SR / 2), min(6800.0, 1900.0 + 4400.0 * load) / (SR / 2)],
        btype="bandpass",
        output="sos",
    )
    gas_puff_l = _circular_biquad_eq(raw_noise_l, bp_puff)
    gas_puff_r = _circular_biquad_eq(raw_noise_r, bp_puff)
    gas_rasp_l = _circular_biquad_eq(rng.standard_normal(n), bp_rasp)
    gas_rasp_r = _circular_biquad_eq(rng.standard_normal(n), bp_rasp)

    env_l = np.zeros(n, dtype=np.float64)
    env_r = np.zeros(n, dtype=np.float64)

    # Place every cylinder firing across all n_cycles
    for c in range(n_cycles):
        for bank_idx, (angles, bank_buf, env_buf) in enumerate(
            [(left_angles_deg, left_bank, env_l), (right_angles_deg, right_bank, env_r)]
        ):
            for cyl_i, ang in enumerate(angles):
                frac = (c + ang / 720.0) / n_cycles
                idx = int(round(frac * n)) % n
                # Lumpy big-block cam timing & amplitude variation
                jitter_samp = int(round(lope_mod[idx] * 0.009 * SR + rng.normal(0, cam_lope * 0.0018 * SR)))
                pos = (idx + jitter_samp) % n

                cyl_amp = 1.0 + 0.36 * lope_mod[idx] + rng.normal(0, 0.08 + 0.18 * cam_lope)
                cyl_amp = float(np.clip(cyl_amp, 0.35, 1.65))
                if (bank_idx == 0 and cyl_i == 3) or (bank_idx == 1 and cyl_i == 1):
                    cyl_amp *= 1.18

                pj = float(np.clip(1.0 + rng.normal(0, 0.04 + 0.045 * cam_lope), 0.86, 1.14))
                p = make_pulse(cyl_amp, pj)
                idxs = (pos + np.arange(pulse_len)) % n
                bank_buf[idxs] += p
                env_buf[idxs] += cyl_amp * np.exp(-tp / (tau_dec * 1.10))

    # Exhaust gas puffs + metallic rasp modulated tightly by cylinder exhaust valve openings
    norm_el = env_l / (np.max(env_l) + 1e-6)
    norm_er = env_r / (np.max(env_r) + 1e-6)
    puff_gain = 0.72 + 0.45 * load
    rasp_gain = 0.32 + 0.52 * load
    left_bank += puff_gain * gas_puff_l * (0.12 + 0.88 * norm_el) + rasp_gain * gas_rasp_l * (0.10 + 0.90 * norm_el)
    right_bank += puff_gain * gas_puff_r * (0.12 + 0.88 * norm_er) + rasp_gain * gas_rasp_r * (0.10 + 0.90 * norm_er)

    # Subtle low-end harmonic combustion glue (kept low so it never sounds buzzy/electronic!)
    bed = np.zeros(n, dtype=np.float64)
    orders = [
        (1.0, 0.16 * (1.0 - 0.3 * load)),
        (2.0, 0.24),
        (3.0, 0.14),
        (4.0, 0.35 + 0.25 * load),
        (6.0, 0.14 + 0.15 * load),
        (8.0, 0.20 + 0.24 * load),
        (12.0, 0.08 + 0.16 * load),
    ]
    for order, weight in orders:
        k = int(round(order * n_cycles))
        freq = k / dur
        if freq < 0.45 * SR:
            ph = 2.0 * np.pi * k * (np.arange(n) / n)
            bed += weight * np.sin(ph + 0.45 * lope_mod + (order * 0.7))

    # Feed pulses + light harmonic glue through shared dual-exhaust cabinet
    bed_mix = 0.14 + 0.12 * load
    exhaust = _v8_shared_exhaust_cabinet(
        left_bank + bed_mix * bed,
        right_bank + (bed_mix * 0.9) * _circular_delay(bed, 0.0012 * SR),
        load=load,
    )

    # Mechanical engine bay layer (valvetrain, belt, intake air rush — same car across states)
    mech_noise = rng.standard_normal(n)
    bp_mech = signal.butter(2, [900.0 / (SR / 2), 6200.0 / (SR / 2)], btype="bandpass", output="sos")
    mech = _circular_biquad_eq(mech_noise, bp_mech) * (0.045 + 0.075 * load)
    # Subtle amplitude ripple at firing rate
    fire_ripple = 1.0 + 0.18 * np.sin(2.0 * np.pi * (8 * n_cycles) * (np.arange(n) / n))
    mech *= fire_ripple

    # Intake induction roar (deep throaty carb/blower air suck under load)
    intake_noise = rng.standard_normal(n)
    bp_int = signal.butter(
        2,
        [140.0 / (SR / 2), (650.0 + 1400.0 * load) / (SR / 2)],
        btype="bandpass",
        output="sos",
    )
    intake = _circular_biquad_eq(intake_noise, bp_int) * (0.06 + 0.22 * load) * fire_ripple

    mix = exhaust + mech + intake

    # Supercharger roots/twin-screw gear whine (strong at high RPM, faint hint at low)
    if supercharger > 0.0:
        # Roots 3-lobe / twin-screw blower driven ~2.1x crank -> primary whine ~2.5-3.0 kHz at 5500 RPM
        # Lock exactly to an integer multiple of loop cycles!
        sc_target_hz = (rpm / 60.0) * 31.0  # ~2840 Hz at 5500 RPM, ~1290 Hz at 2500 RPM
        k_sc = max(1, int(round(sc_target_hz * dur)))
        t_norm = np.arange(n) / n

        # Subtle firing-rate FM coupled to crank (makes whine feel physically bolted to the V8)
        fm_dev = 0.08 * np.sin(2.0 * np.pi * (8 * n_cycles) * t_norm) + 0.04 * np.sin(
            2.0 * np.pi * (2 * n_cycles) * t_norm
        )
        whine = (
            1.00 * np.sin(2.0 * np.pi * k_sc * t_norm + fm_dev)
            + 0.34 * np.sin(2.0 * np.pi * (2 * k_sc) * t_norm + 2.0 * fm_dev + 0.5)
            + 0.22 * np.sin(2.0 * np.pi * int(round(k_sc * 0.5)) * t_norm + 0.5 * fm_dev)
            + 0.14 * np.sin(2.0 * np.pi * int(round(k_sc * 1.5)) * t_norm + 1.5 * fm_dev)
        )
        # Blower air-rush band around the whine frequency
        sc_hz = k_sc / dur
        bw_lo = max(400.0, sc_hz * 0.72)
        bw_hi = min(SR * 0.45, sc_hz * 1.38)
        bp_sc = signal.butter(2, [bw_lo / (SR / 2), bw_hi / (SR / 2)], btype="bandpass", output="sos")
        sc_air = _circular_biquad_eq(rng.standard_normal(n), bp_sc) * 0.35

        whine_sig = _soft_clip(whine + sc_air, drive=1.35)
        # Normalize whine relative to exhaust RMS so balance is precise
        rms_ex = np.sqrt(np.mean(mix ** 2)) + 1e-9
        rms_wh = np.sqrt(np.mean(whine_sig ** 2)) + 1e-9
        mix = mix + whine_sig * (rms_ex / rms_wh) * supercharger

    # Gentle final bus glue compression/saturation so level is super steady
    mix = _soft_clip(mix / (np.std(mix) * 2.8 + 1e-9), drive=1.2)
    return _normalize_peak(mix, -1.5)


# ---------------------------------------------------------------------------
# 2. AMERICAN POLICE SIRENS (siren_wail, siren_yelp)
# ---------------------------------------------------------------------------

def _police_horn_filter(x: np.ndarray, seed: int = 10) -> np.ndarray:
    """
    100W compression-driver police siren horn acoustic coloring (dry, outdoor body).
    """
    # Classic compression horn passes ~550 Hz - 3.9 kHz with resonant honk at 1.3-2.2 kHz
    hp = signal.butter(3, 520.0 / (SR / 2), btype="highpass", output="sos")
    lp = signal.butter(3, 3900.0 / (SR / 2), btype="lowpass", output="sos")
    y = _circular_biquad_eq(x, hp)
    y = _circular_biquad_eq(y, lp)
    y = _circular_peak_eq(y, 1320.0, 4.0, q=1.8)
    y = _circular_peak_eq(y, 2250.0, 1.8, q=2.0)
    y = _circular_peak_eq(y, 820.0, 2.2, q=1.4)
    # Horn throat asymmetric breakup / saturation
    y = _soft_clip(y + 0.06 * (y ** 2), drive=1.5)
    # Very subtle outdoor air texture so it doesn't sound sterile
    rng = np.random.default_rng(seed)
    air = _circular_biquad_eq(rng.standard_normal(len(x)), hp)
    air = _circular_biquad_eq(air, lp)
    y = y + 0.012 * air * (np.abs(y) + 0.25)
    return y


def synth_siren_wail(cycle_sec: float = 5.0, f_lo: float = 630.0, f_hi: float = 1520.0) -> np.ndarray:
    """
    American Federal Signal PA300-style Police Wail.
    Exact 1 full cycle (~5.0s) with integer phase wrap -> 100% seamless loop.
    """
    n = int(round(cycle_sec * SR))
    u = np.arange(n) / n  # [0, 1)

    # Asymmetric Federal Signal wail curve: rises over 42% of cycle, slower exponential fall over 58%
    rise = 0.42
    contour = np.empty(n, dtype=np.float64)
    m_up = u < rise
    u_up = u[m_up] / rise
    # Smooth S-curve rise (slightly faster start, rounded crest)
    contour[m_up] = 0.5 - 0.5 * np.cos(np.pi * (u_up ** 0.88))
    u_dn = (u[~m_up] - rise) / (1.0 - rise)
    # Smooth exponential-feeling fall back to 0
    contour[~m_up] = 0.5 + 0.5 * np.cos(np.pi * (u_dn ** 0.78))

    freq = f_lo + (f_hi - f_lo) * contour
    # Force exact integer number of carrier cycles over the loop so phase(N) == 0 mod 2pi
    raw_cycles = np.sum(freq) / SR
    target_cycles = round(raw_cycles)
    freq *= target_cycles / raw_cycles

    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    # Electronic siren amplifier output: band-limited saturated trapezoidal/square-ish wave
    # (strong fundamental + odd harmonics + slight even harmonics from compression driver)
    wave = (
        1.00 * np.sin(phase)
        + 0.22 * np.sin(2.0 * phase + 0.3)
        + 0.36 * np.sin(3.0 * phase)
        + 0.10 * np.sin(4.0 * phase + 0.5)
        + 0.18 * np.sin(5.0 * phase)
        + 0.08 * np.sin(7.0 * phase)
    )
    # Slight horn acoustic efficiency lift at higher pitch (real sirens get slightly louder at peak)
    amp_env = 0.88 + 0.12 * contour
    sig = _police_horn_filter(wave * amp_env, seed=101)
    return _normalize_peak(sig, -1.5)


def synth_siren_yelp(n_cycles: int = 9, cycle_sec: float = 0.32, f_lo: float = 650.0, f_hi: float = 1580.0) -> np.ndarray:
    """
    American Federal Signal PA300-style Police Yelp (~3.125 Hz, 9 whole cycles = 2.88s).
    Same horn timbre as wail, integer phase wrap -> 100% seamless loop.
    """
    total_sec = n_cycles * cycle_sec
    n = int(round(total_sec * SR))
    u = (np.arange(n) * n_cycles / n) % 1.0

    # Fast yelp: snappy rise (44%), crisp fall (56%)
    rise = 0.44
    contour = np.empty(n, dtype=np.float64)
    m_up = u < rise
    u_up = u[m_up] / rise
    contour[m_up] = 0.5 - 0.5 * np.cos(np.pi * (u_up ** 0.92))
    u_dn = (u[~m_up] - rise) / (1.0 - rise)
    contour[~m_up] = 0.5 + 0.5 * np.cos(np.pi * (u_dn ** 0.85))

    freq = f_lo + (f_hi - f_lo) * contour
    raw_cycles = np.sum(freq) / SR
    target_cycles = round(raw_cycles)
    freq *= target_cycles / raw_cycles

    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    wave = (
        1.00 * np.sin(phase)
        + 0.22 * np.sin(2.0 * phase + 0.3)
        + 0.36 * np.sin(3.0 * phase)
        + 0.10 * np.sin(4.0 * phase + 0.5)
        + 0.18 * np.sin(5.0 * phase)
        + 0.08 * np.sin(7.0 * phase)
    )
    amp_env = 0.90 + 0.10 * contour
    sig = _police_horn_filter(wave * amp_env, seed=102)
    return _normalize_peak(sig, -1.5)


# ---------------------------------------------------------------------------
# 3. OUTRUN UI, PICKUPS, STINGS, AND GADGET SYNTH CANDIDATES
# ---------------------------------------------------------------------------

def _adsr(n: int, att_s: float, dec_s: float, sus_lvl: float, rel_s: float) -> np.ndarray:
    a = max(1, int(att_s * SR))
    d = max(1, int(dec_s * SR))
    r = max(1, int(rel_s * SR))
    env = np.ones(n, dtype=np.float64) * sus_lvl
    if a < n:
        env[:a] = np.linspace(0.0, 1.0, a)
    d_end = min(n, a + d)
    if d_end > a:
        env[a:d_end] = np.linspace(1.0, sus_lvl, d_end - a)
    r_start = max(0, n - r)
    if r_start < n:
        env[r_start:] *= np.linspace(1.0, 0.0, n - r_start) ** 1.5
    return env


def _synth_note(
    freq: float,
    dur: float,
    wave_type: str = "analog_brass",
    detune_cents: float = 7.0,
    cutoff_start: float = 4200.0,
    cutoff_end: float = 1600.0,
    att: float = 0.006,
    rel: float = 0.12,
) -> np.ndarray:
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    sig = np.zeros(n, dtype=np.float64)

    if wave_type == "bell_soft":
        # Warm glassy FM/additive pickup chime (very gentle on the ears)
        mod = 0.55 * np.exp(-t / 0.045) * np.sin(2.0 * np.pi * (freq * 2.0) * t)
        sig = (
            1.00 * np.sin(2.0 * np.pi * freq * t + mod)
            + 0.28 * np.sin(2.0 * np.pi * (freq * 2.0) * t) * np.exp(-t / 0.08)
            + 0.10 * np.sin(2.0 * np.pi * (freq * 3.0) * t) * np.exp(-t / 0.04)
        )
        env = (1.0 - np.exp(-t / max(att, 0.003))) * np.exp(-t / max(rel, 0.04))
        # Ensure clean zero finish
        fade = min(n, int(0.015 * SR))
        env[-fade:] *= np.linspace(1.0, 0.0, fade)
        return sig * env

    # Outrun analog poly-synth voice: 3 detuned band-limited saws + sub
    ratios = [1.0, 2.0 ** (detune_cents / 1200.0), 2.0 ** (-detune_cents / 1200.0)]
    for r in ratios:
        f = freq * r
        # Additive band-limited sawtooth up to 12 kHz
        max_h = min(22, int(11500.0 / max(f, 20.0)))
        v = np.zeros(n, dtype=np.float64)
        for h in range(1, max_h + 1):
            v += ((-1) ** (h + 1)) * (1.0 / h) * np.sin(2.0 * np.pi * (f * h) * t + r * h * 0.3)
        sig += v / len(ratios)

    # Add warm sub-octave sine
    sig += 0.32 * np.sin(2.0 * np.pi * (freq * 0.5) * t)

    # Time-varying lowpass brightness sweep (approximated by crossfading bright/warm filter)
    lp_bright = signal.butter(3, min(0.47, cutoff_start / (SR / 2)), btype="lowpass", output="sos")
    lp_warm = signal.butter(3, min(0.45, cutoff_end / (SR / 2)), btype="lowpass", output="sos")
    s_b = signal.sosfilt(lp_bright, sig)
    s_w = signal.sosfilt(lp_warm, sig)
    sweep = np.exp(-t / max(0.06, dur * 0.32))
    sig = sweep * s_b + (1.0 - sweep) * s_w

    env = _adsr(n, att, min(0.12, dur * 0.25), 0.72, rel)
    return sig * env


def synth_ui_click() -> np.ndarray:
    """Crisp tactile mechanical switch click (~0.20s, zero leading silence, tight dry decay)."""
    dur = 0.205
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    rng = np.random.default_rng(701)

    # Sharp 2ms mechanical switch snap (bandpass transient)
    snap_noise = rng.standard_normal(n)
    bp = signal.butter(3, [1800.0 / (SR / 2), 6800.0 / (SR / 2)], btype="bandpass", output="sos")
    snap = signal.sosfilt(bp, snap_noise) * np.exp(-t / 0.0045)

    # Subtle woody/metallic switch housing body thock
    body = (
        0.85 * np.sin(2.0 * np.pi * (980.0 * np.exp(-t / 0.015) + 340.0) * t) * np.exp(-t / 0.014)
        + 0.45 * np.sin(2.0 * np.pi * 2450.0 * t) * np.exp(-t / 0.008)
        + 0.25 * np.sin(2.0 * np.pi * 4100.0 * t) * np.exp(-t / 0.004)
    )
    # Very subtle secondary switch settle micro-click at 22ms
    settle_t = np.maximum(0.0, t - 0.022)
    settle_mask = (t >= 0.022).astype(np.float64)
    settle = settle_mask * 0.16 * np.sin(2.0 * np.pi * 1450.0 * settle_t) * np.exp(-settle_t / 0.012)

    sig = 0.55 * snap + 0.85 * body + settle
    # Ensure clean tail fade
    fade = int(0.025 * SR)
    sig[-fade:] *= np.linspace(1.0, 0.0, fade)
    return _normalize_peak(sig, -1.5)


def synth_cash() -> np.ndarray:
    """
    Short bright pickup blip (~0.26s), plays very often so keep it soft & pleasant.
    Warm glassy ascending fifth (A5 -> E6), gentle 4ms attack, no harsh fizz.
    """
    dur = 0.265
    n = int(round(dur * SR))
    out = np.zeros(n, dtype=np.float64)

    n1 = _synth_note(880.0, 0.14, wave_type="bell_soft", att=0.004, rel=0.055)
    n2 = _synth_note(1318.51, 0.20, wave_type="bell_soft", att=0.004, rel=0.075)
    out[: len(n1)] += 0.72 * n1
    off = int(0.062 * SR)
    end = min(n, off + len(n2))
    out[off:end] += 0.92 * n2[: end - off]

    # Soft lowpass warmth so it never pierces on repeated pickups
    lp = signal.butter(2, 4800.0 / (SR / 2), btype="lowpass", output="sos")
    out = signal.sosfilt(lp, out)
    # Peak at -1.5 dBFS per spec, while smooth sine-dominant timbre keeps perceived loudness soft
    return _normalize_peak(out, -1.5)


def synth_levelup() -> np.ndarray:
    """
    Positive rising sting (~1.05s) — crisp Outrun sunset analog synth arpeggio into warm heroic chord.
    D major / Dadd9 rising figure: D4 -> F#4 -> A4 -> D5 -> E5+F#5 shimmer.
    """
    dur = 1.08
    n = int(round(dur * SR))
    out = np.zeros(n, dtype=np.float64)

    # Crisp rising arpeggio notes
    arp = [
        (0.00, 293.66, 0.26, 0.55),  # D4
        (0.07, 369.99, 0.28, 0.60),  # F#4
        (0.14, 440.00, 0.30, 0.68),  # A4
        (0.21, 587.33, 0.72, 0.85),  # D5
    ]
    for onset, freq, ndur, amp in arp:
        s = _synth_note(freq, ndur, wave_type="analog_brass", detune_cents=8.0, cutoff_start=5800.0, cutoff_end=1900.0, att=0.004, rel=0.22)
        bell = _synth_note(freq * 2.0, min(0.32, ndur), wave_type="bell_soft", att=0.003, rel=0.10)
        i0 = int(onset * SR)
        e1 = min(n, i0 + len(s))
        out[i0:e1] += amp * s[: e1 - i0]
        e2 = min(n, i0 + len(bell))
        out[i0:e2] += 0.35 * amp * bell[: e2 - i0]

    # Heroic final chord bloom at 0.26s: D4 + A4 + D5 + F#5 + A5
    chord_onset = int(0.26 * SR)
    chord_dur = dur - 0.26
    chord_freqs = [(293.66, 0.45), (440.00, 0.48), (587.33, 0.60), (739.99, 0.55), (880.00, 0.38)]
    for freq, amp in chord_freqs:
        s = _synth_note(freq, chord_dur, wave_type="analog_brass", detune_cents=10.0, cutoff_start=6400.0, cutoff_end=1500.0, att=0.015, rel=0.45)
        e = min(n, chord_onset + len(s))
        out[chord_onset:e] += amp * s[: e - chord_onset]

    # Bell crest at 0.28s
    crest = _synth_note(1174.66, 0.55, wave_type="bell_soft", att=0.004, rel=0.22)
    c0 = int(0.28 * SR)
    ce = min(n, c0 + len(crest))
    out[c0:ce] += 0.38 * crest[: ce - c0]

    # Clean highpass + warm glue saturation
    hp = signal.butter(2, 65.0 / (SR / 2), btype="highpass", output="sos")
    out = signal.sosfilt(hp, out)
    out = _soft_clip(out / (np.max(np.abs(out)) + 1e-9), drive=1.25)
    fade = int(0.04 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return _normalize_peak(out, -1.5)


def synth_state_line() -> np.ndarray:
    """
    Triumphant ~2.05s highway milestone sting (Outrun sunset brassy synth fanfare).
    Classic triumphant bVI -> bVII -> I cadence (Bb -> C -> D major) with bright bell crest & sub punch.
    Dry, zero background beat/loop.
    """
    dur = 2.08
    n = int(round(dur * SR))
    out = np.zeros(n, dtype=np.float64)

    def add_chord(onset: float, cdur: float, freqs: list[tuple[float, float]], bright: float, rel: float):
        i0 = int(onset * SR)
        for freq, amp in freqs:
            s = _synth_note(
                freq, cdur, wave_type="analog_brass", detune_cents=11.0,
                cutoff_start=bright, cutoff_end=1650.0, att=0.008, rel=rel,
            )
            e = min(n, i0 + len(s))
            out[i0:e] += amp * s[: e - i0]

    # Chord 1: Bb major punch (0.00s - 0.30s)
    add_chord(0.00, 0.32, [(116.54, 0.55), (233.08, 0.55), (293.66, 0.48), (349.23, 0.52), (466.16, 0.58)], 5200.0, 0.08)
    # Chord 2: C major lift (0.28s - 0.58s)
    add_chord(0.28, 0.34, [(130.81, 0.58), (261.63, 0.58), (329.63, 0.52), (392.00, 0.55), (523.25, 0.64)], 6000.0, 0.09)
    # Chord 3: Triumphant D major9 big brass hold (0.56s - 2.05s)
    add_chord(
        0.56, 1.48,
        [
            (73.42, 0.65),    # D2 deep sub punch
            (146.83, 0.62),   # D3
            (293.66, 0.55),   # D4
            (369.99, 0.58),   # F#4
            (440.00, 0.55),   # A4
            (587.33, 0.72),   # D5
            (739.99, 0.54),   # F#5
            (880.00, 0.40),   # A5
        ],
        7400.0,
        0.72,
    )

    # Shimmering bell flourish on the triumphant downbeat (0.56s -> 0.68s -> 0.80s)
    bells = [(0.56, 587.33, 0.35), (0.64, 739.99, 0.34), (0.72, 880.00, 0.38), (0.80, 1174.66, 0.46)]
    for onset, freq, amp in bells:
        b = _synth_note(freq, 0.75, wave_type="bell_soft", att=0.004, rel=0.30)
        i0 = int(onset * SR)
        e = min(n, i0 + len(b))
        out[i0:e] += amp * b[: e - i0]

    # Subtle sub-impact thump on the downbeat (0.56s) for weight
    t_sub = np.arange(int(0.35 * SR)) / SR
    sub_hit = np.sin(2.0 * np.pi * (85.0 * np.exp(-t_sub / 0.06) + 46.0) * t_sub) * np.exp(-t_sub / 0.14)
    i_sub = int(0.56 * SR)
    out[i_sub : i_sub + len(sub_hit)] += 0.55 * sub_hit

    hp = signal.butter(2, 42.0 / (SR / 2), btype="highpass", output="sos")
    out = signal.sosfilt(hp, out)
    out = _soft_clip(out / (np.max(np.abs(out)) + 1e-9), drive=1.35)
    fade = int(0.06 * SR)
    out[-fade:] *= np.linspace(1.0, 0.0, fade)
    return _normalize_peak(out, -1.5)


def synth_magnet() -> np.ndarray:
    """Rising electromagnetic hum (~1.15s) — coil energize sweep with 60Hz/120Hz hum & magnetic shimmer."""
    dur = 1.15
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    u = t / dur
    rng = np.random.default_rng(705)

    # Exponential rising fundamental from 62 Hz -> 235 Hz (heavy transformer coil energize)
    f_sweep = 62.0 * (3.8 ** (u ** 1.15))
    ph = 2.0 * np.pi * np.cumsum(f_sweep) / SR

    # Heavy 60Hz/120Hz AC electromagnet hum + rising resonant harmonics + slow magnetic beating
    sig = (
        0.95 * np.sin(ph)
        + 0.60 * np.sin(2.0 * ph + 0.2)
        + 0.44 * np.sin(3.0 * ph)
        + 0.28 * np.sin(5.0 * ph)
        + 0.18 * np.sin(7.0 * ph)
        + 0.28 * np.sin(ph * 1.012)
        + 0.42 * np.sin(2.0 * np.pi * 60.0 * t) * (0.45 + 0.55 * u)
        + 0.35 * np.sin(2.0 * np.pi * 120.0 * t) * (0.45 + 0.55 * u)
        + 0.20 * np.sin(2.0 * np.pi * 180.0 * t) * (0.40 + 0.60 * u)
    )
    # Subtle coil field whine rising 380 -> 1320 Hz (magnetic aura, not siren-y)
    f_hi = 380.0 * (3.5 ** (u ** 1.25))
    ph_hi = 2.0 * np.pi * np.cumsum(f_hi) / SR
    sig += 0.18 * (u ** 0.75) * np.sin(ph_hi)

    # Subtle electrical fizz
    fizz = signal.sosfilt(
        signal.butter(2, [1800.0 / (SR / 2), 7500.0 / (SR / 2)], btype="bandpass", output="sos"),
        rng.standard_normal(n),
    )
    sig += 0.09 * fizz * (u ** 0.8)

    # Envelope: immediate energize attack (8ms), builds to peak at ~82%, then tight latch release
    env = (1.0 - np.exp(-t / 0.008)) * (0.35 + 0.65 * np.sin(np.pi * np.minimum(1.0, u / 0.86) * 0.5) ** 1.2)
    rel_mask = u > 0.84
    env[rel_mask] *= np.linspace(1.0, 0.0, int(np.sum(rel_mask))) ** 1.8

    sig = _soft_clip(sig * env, drive=1.4)
    return _normalize_peak(sig, -1.5)


def synth_emp() -> np.ndarray:
    """Electrical EMP discharge (~1.35s) — massive sub-bass drop + high-voltage plasma crackle."""
    dur = 1.35
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    rng = np.random.default_rng(706)

    # Instantaneous capacitor crack + deep descending sub shockwave (260 Hz -> 34 Hz)
    f_drop = 34.0 + 230.0 * np.exp(-t / 0.09)
    ph_drop = 2.0 * np.pi * np.cumsum(f_drop) / SR
    sub = np.sin(ph_drop) * (1.0 - np.exp(-t / 0.0015)) * np.exp(-t / 0.42)

    # Mid-range electromagnetic bass-wobble sweep (900 -> 65 Hz with 42Hz ring-mod)
    f_mid = 65.0 + 860.0 * np.exp(-t / 0.14)
    ph_mid = 2.0 * np.pi * np.cumsum(f_mid) / SR
    mid = (
        np.tanh(2.2 * np.sin(ph_mid))
        * (0.65 + 0.35 * np.sin(2.0 * np.pi * (55.0 * np.exp(-t / 0.5) + 18.0) * t))
        * np.exp(-t / 0.36)
    )

    # High-voltage electrical arc crackle bursts
    noise = rng.standard_normal(n)
    bp_arc = signal.butter(3, [1600.0 / (SR / 2), 11000.0 / (SR / 2)], btype="bandpass", output="sos")
    arc = signal.sosfilt(bp_arc, noise)
    # Crackle gating impulses
    crackle_env = np.exp(-t / 0.045) * 1.4
    for _ in range(28):
        pos = int(rng.uniform(0.01, 0.72) * SR)
        w = int(rng.uniform(0.002, 0.014) * SR)
        amp = rng.uniform(0.25, 1.0) * np.exp(-(pos / SR) / 0.35)
        e = min(n, pos + w)
        crackle_env[pos:e] += amp * np.hanning(e - pos)
    arc = _soft_clip(arc * crackle_env, drive=2.2)

    sig = 0.95 * sub + 0.55 * mid + 0.52 * arc
    fade = int(0.08 * SR)
    sig[-fade:] *= np.linspace(1.0, 0.0, fade)
    return _normalize_peak(sig, -1.5)


def synth_busted_hit() -> np.ndarray:
    """Low ominous defeat brass/sub hit (~1.35s) to layer right after police radio squelch."""
    dur = 1.40
    n = int(round(dur * SR))
    t = np.arange(n) / SR

    # Heavy minor-second / fifth cinematic doom drop: D2 + A2 + Eb2 tension -> pitch sag
    sag = 1.0 - 0.045 * (t / dur) ** 1.3
    freqs = [(73.42, 0.90), (110.00, 0.55), (146.83, 0.65), (155.56, 0.42), (220.00, 0.30)]
    sig = np.zeros(n, dtype=np.float64)
    for f0, amp in freqs:
        ph = 2.0 * np.pi * np.cumsum(f0 * sag) / SR
        sig += amp * (np.sin(ph) + 0.45 * np.sin(2.0 * ph) + 0.25 * np.sin(3.0 * ph))

    # Punchy sub thud on impact
    sub_f = 42.0 + 75.0 * np.exp(-t / 0.045)
    sub = np.sin(2.0 * np.pi * np.cumsum(sub_f) / SR) * np.exp(-t / 0.38)
    sig = 0.75 * sig * (1.0 - np.exp(-t / 0.008)) * np.exp(-t / 0.65) + 0.85 * sub

    lp = signal.butter(3, 850.0 / (SR / 2), btype="lowpass", output="sos")
    sig = signal.sosfilt(lp, sig)
    sig = _soft_clip(sig, drive=1.8)
    fade = int(0.10 * SR)
    sig[-fade:] *= np.linspace(1.0, 0.0, fade)
    return _normalize_peak(sig, -1.5)


def main():
    parser = argparse.ArgumentParser(description="Synthesize procedural SFX candidates for Outrun Survivor")
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    outputs = {
        # Coherent V8 Big-Block Engine Suite (3 states of the exact same car)
        "engine_idle": synth_v8_engine(rpm=720.0, target_sec=3.333, load=0.10, cam_lope=0.92, supercharger=0.0, seed=42),
        "engine_low": synth_v8_engine(rpm=2500.0, target_sec=2.88, load=0.58, cam_lope=0.18, supercharger=0.04, seed=43),
        "engine_high": synth_v8_engine(rpm=5500.0, target_sec=2.40, load=0.95, cam_lope=0.06, supercharger=0.22, seed=44),
        # American Police Sirens (matched compression horn)
        "siren_wail": synth_siren_wail(cycle_sec=5.0, f_lo=630.0, f_hi=1520.0),
        "siren_yelp": synth_siren_yelp(n_cycles=9, cycle_sec=0.32, f_lo=650.0, f_hi=1580.0),
        # Crisp Outrun UI, Pickups, Stings, Gadgets
        "ui_click": synth_ui_click(),
        "cash": synth_cash(),
        "levelup": synth_levelup(),
        "state_line": synth_state_line(),
        "magnet": synth_magnet(),
        "emp": synth_emp(),
        "busted_hit": synth_busted_hit(),
    }

    for name, wav in outputs.items():
        p = args.out_dir / f"{name}.wav"
        sf.write(str(p), wav.astype(np.float32), SR, subtype="PCM_16")
        print(f"Wrote {p.name}: {len(wav)/SR:.3f}s, peak={20*np.log10(np.max(np.abs(wav))+1e-12):.2f} dBFS")


if __name__ == "__main__":
    main()
