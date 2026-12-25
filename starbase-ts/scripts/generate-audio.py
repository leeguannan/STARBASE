#!/usr/bin/env python3
"""
STARBASE V5.0 R1「轻柔精密仪器音景重混」音频合成管线
(numpy / scipy DSP → ffmpeg libmp3lame)。

100% 自研合成，禁止任何第三方音源：
- BGM  bgm_orbital_dawn : 64s 无缝循环母带 → 下混单声道 44.1 kHz / 48 kbps（≈384 KB）；
- SFX  10 条             : 单声道 22.05 kHz / 56 kbps，每条 ≤ 20 KB（轻柔精密仪器感）；
- 升级连点音阶 5 条      : 单声道 22.05 kHz / 40 kbps，每条 ≤ 8 KB、半音递增
                           （sfx_upgrade_p0 … sfx_upgrade_p4）。

产物目录 src/assets/audio/ 共 16 个 MP3，全部为合法 MPEG 容器（无 RIFF/WAVE）。
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np
from scipy import signal

SR = 44100            # 合成采样率
SR_SFX = 22050        # SFX 成品采样率（体积优先）
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'assets', 'audio')
rng = np.random.default_rng(20261223)

BGM_RATE = '48k'
SFX_RATE = '56k'
PITCH_RATE = '40k'
UPGRADE_PITCH_STEPS = 5
UPGRADE_PITCH_BASE_HZ = 880.0

# ───────────────────────────── 基础 DSP ─────────────────────────────
def db(x):
    return 10.0 ** (x / 20.0)


def midi(n):
    return 440.0 * 2.0 ** ((n - 69) / 12.0)


def tt(dur, sr=SR):
    return np.arange(int(round(dur * sr)), dtype=np.float64) / sr


def lp(x, fc, order=2):
    sos = signal.butter(order, min(fc, sr_of(x) * 0.45) / (sr_of(x) / 2), 'low', output='sos')
    return signal.sosfilt(sos, x, axis=0)


def hp(x, fc, order=2):
    sos = signal.butter(order, fc / (sr_of(x) / 2), 'high', output='sos')
    return signal.sosfilt(sos, x, axis=0)


def bp(x, f1, f2, order=2):
    sos = signal.butter(order, [f1 / (sr_of(x) / 2), min(f2, sr_of(x) * 0.45) / (sr_of(x) / 2)], 'band', output='sos')
    return signal.sosfilt(sos, x, axis=0)


def sr_of(x):
    """本脚本所有滤波器都在 SR 上运行（重采样在写盘前统一做）。"""
    return SR


def noise(n, kind='white', seed=None):
    r = np.random.default_rng(seed) if seed is not None else rng
    w = r.standard_normal(n)
    if kind == 'white':
        return w
    spec = np.fft.rfft(w)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    f[0] = 1.0
    if kind == 'pink':
        spec = spec / np.sqrt(f)
    elif kind == 'brown':
        spec = spec / f
    out = np.fft.irfft(spec, n)
    return out / (np.max(np.abs(out)) + 1e-12)


def fade_edges(x, fi=0.002, fo=0.02):
    y = x.copy()
    ni, no = int(fi * SR), int(fo * SR)
    if ni > 0:
        ramp = (np.linspace(0, 1, ni) ** 0.6)
        y[:ni] *= ramp[:, None] if y.ndim > 1 else ramp
    if no > 0:
        ramp = (np.linspace(1, 0, no) ** 1.4)
        y[-no:] *= ramp[:, None] if y.ndim > 1 else ramp
    return y


def stereo(x, pan=0.0):
    """pan ∈ [-1,1]，等功率声像；单声道转立体声。"""
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], axis=1)


def widen(x, ms=9.0):
    d = int(ms * SR / 1000)
    l = x.copy()
    r = np.concatenate([np.zeros(d), x[:-d]]) if d > 0 else x.copy()
    return np.stack([l, r], axis=1)


def make_ir(dur=2.8, decay=2.2, bright=6800.0, predelay=0.018, seed=7, width=1.0):
    """合成大厅脉冲响应：预延迟 + 指数衰减 + 频带限制 + 左右去相关。"""
    r = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    ir = []
    for ch in range(2):
        w = r.standard_normal(n) * np.exp(-t / decay * 3.0)
        w = lp(w, bright, 1)
        w = hp(w, 160, 1)
        for k in range(7):
            pos = int((0.011 + 0.017 * k + 0.004 * ch) * SR)
            if pos < n:
                w[pos] += (0.55 - 0.06 * k) * (1 if (ch + k) % 2 == 0 else -1)
        w = np.concatenate([np.zeros(int(predelay * SR)), w])
        ir.append(w)
    ir = np.stack(ir, axis=1)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True)) + 1e-12
    if width < 1.0:
        m = ir.mean(axis=1, keepdims=True)
        ir = m + (ir - m) * width
    return ir


def convolve_reverb(dry_st, ir, mix=0.25):
    wet = np.stack([
        signal.fftconvolve(dry_st[:, 0], ir[:, 0])[: len(dry_st)],
        signal.fftconvolve(dry_st[:, 1], ir[:, 1])[: len(dry_st)],
    ], axis=1)
    return dry_st * (1 - mix * 0.35) + wet * mix


def add_at(buf, x, at_sec, gain=1.0):
    s = int(round(at_sec * SR))
    if s >= len(buf):
        return
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    n = min(len(x), len(buf) - s)
    buf[s:s + n] += x[:n] * gain


def softclip(x, drive=1.0):
    return np.tanh(x * drive) / np.tanh(drive)


def normalize_peak(x, peak_db=-3.0):
    p = np.max(np.abs(x)) + 1e-12
    return x * (db(peak_db) / p)


def normalize_rms(x, rms_db=-21.0, ceiling_db=-3.0):
    """统一「轻柔」响度：RMS 目标 + 峰值上限（软削波，绝不硬切）。"""
    rms = np.sqrt(np.mean(x ** 2)) + 1e-12
    y = x * (db(rms_db) / rms)
    peak = np.max(np.abs(y)) + 1e-12
    if peak > db(ceiling_db):
        y = softclip(y / db(ceiling_db), 1.25) * db(ceiling_db)
    return y


def to_mono(x):
    return x.mean(axis=1) if x.ndim > 1 else x


def resample(x, sr_from, sr_to):
    if sr_from == sr_to:
        return x
    g = np.gcd(int(sr_from), int(sr_to))
    return signal.resample_poly(x, int(sr_to) // g, int(sr_from) // g)


# ───────────────────────────── 写盘 ─────────────────────────────
def write_mp3(name, x, rate=SR_SFX, bitrate=SFX_RATE):
    """写单声道 MP3（合法 MPEG 容器，无 ID3v2 / 无 RIFF-WAVE 残留）。"""
    os.makedirs(OUT, exist_ok=True)
    x = to_mono(np.asarray(x, dtype=np.float64))
    x = np.clip(x, -1.0, 1.0)
    pcm = (x * 32767.0).astype('<i2')
    tmp = tempfile.NamedTemporaryFile(suffix='.wav', delete=False)
    tmp.close()
    with wave.open(tmp.name, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(rate))
        w.writeframes(pcm.tobytes())
    dst = os.path.join(OUT, f'{name}.mp3')
    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', tmp.name,
           '-codec:a', 'libmp3lame', '-b:a', bitrate, '-ar', str(int(rate)),
           '-ac', '1', '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', dst]
    subprocess.run(cmd, check=True)
    os.unlink(tmp.name)
    dur = len(x) / rate
    rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)
    peak = 20 * np.log10(np.max(np.abs(x)) + 1e-12)
    print(f'  {name}.mp3  {dur:5.2f}s  {os.path.getsize(dst)/1024:6.1f} KB  '
          f'peak {peak:5.1f} dBFS  rms {rms:5.1f} dBFS  {int(rate)} Hz mono {bitrate}')


def write_sfx(name, x, bitrate=SFX_RATE):
    """SFX 统一：44.1 kHz 合成 → 单声道 → 22.05 kHz 重采样 → MP3。"""
    write_mp3(name, resample(to_mono(x), SR, SR_SFX), rate=SR_SFX, bitrate=bitrate)


# ───────────────────────────── FM 音色 ─────────────────────────────
def epiano(freq, dur, bright=1.0, amp=1.0, decay=0.9):
    """温暖电钢琴：FM 2:1 + 轻微失谐合奏，指数衰减尾音。"""
    t = tt(dur)
    ph = 2 * np.pi * freq * t
    idx = (1.5 * bright) * np.exp(-t / 0.22) + 0.25 * bright
    car = np.sin(ph + idx * np.sin(2.0 * ph + 0.3))
    car2 = np.sin(ph * 1.002 + idx * 0.8 * np.sin(2.0 * ph * 1.002))
    tine = 0.16 * bright * np.sin(ph * 3.01) * np.exp(-t / 0.09)
    env = np.clip(t / 0.004, 0, 1) * np.exp(-t / decay * 3.2)
    return (0.62 * car + 0.34 * car2 + tine) * env * amp


def glass_bell(freq, dur=1.1, amp=1.0):
    """玻璃竖琴钟音：非整数比 FM + 高频闪烁。"""
    t = tt(dur)
    ph = 2 * np.pi * freq * t
    idx = 2.2 * np.exp(-t / 0.12)
    out = np.sin(ph + idx * np.sin(ph * 3.5)) * np.exp(-t / (dur * 0.33))
    out += 0.28 * np.sin(ph * 2.0 + 0.4) * np.exp(-t / (dur * 0.2))
    out *= np.clip(t / 0.003, 0, 1)
    return out * amp


def soft_bell(freq, dur=0.5, amp=1.0, decay=0.14):
    """柔和铃音：正弦 + 弱二次/三次泛音，快衰减（清脆不刺耳）。"""
    t = tt(dur)
    x = np.sin(2 * np.pi * freq * t)
    x += 0.30 * np.sin(2 * np.pi * freq * 2.0 * t + 0.35)
    x += 0.10 * np.sin(2 * np.pi * freq * 3.01 * t + 0.9)
    env = np.clip(t / 0.004, 0, 1) * np.exp(-t / decay)
    return x * env * amp


def pad_note(freq, dur, cutoff_curve, phase_seed=0, detune=(0.0,)):
    """模拟失谐 Pad：多振荡器带限锯齿 → 时变谐波权重。"""
    n = len(cutoff_curve)
    t = np.arange(n) / SR
    r = np.random.default_rng(phase_seed)
    out = np.zeros(n)
    for d in detune:
        f = freq * 2 ** (d / 1200.0)
        ph = 2 * np.pi * f * t + r.uniform(0, 2 * np.pi)
        for h in range(1, 13):
            w = 1.0 / (1.0 + (h * f / cutoff_curve) ** 2.6)
            out += np.sin(h * ph + r.uniform(0, 0.2)) * w / h
    return out / len(detune)


# ───────────────────────────── BGM ─────────────────────────────
def build_bgm():
    """64s 无缝循环 → 下混单声道 44.1 kHz / 48 kbps（体积 ≈ 384 KB）。"""
    print('[bgm_orbital_dawn] 64s seamless loop → mono 44.1 kHz 48 kbps')
    beat = 1.0  # 60 BPM
    chord_len = 16 * beat
    chords = [
        ('Dmaj9', 38, [50, 57, 66, 73, 76], [62, 66, 69, 73, 76, 78, 81, 86]),
        ('Bm9',   35, [47, 54, 62, 69, 73], [59, 62, 66, 69, 73, 74, 78, 81]),
        ('Gmaj7', 31, [43, 50, 59, 66, 69], [55, 59, 62, 66, 69, 71, 74, 78]),
        ('A6',    33, [45, 52, 61, 66, 71], [57, 61, 64, 66, 69, 71, 76, 78]),
    ]
    N = int(round(chord_len * len(chords) * SR))
    L = int(0.06 * SR)
    tail = int(4.0 * SR)
    total = N + L + tail
    T = np.arange(total) / SR
    cutoff = 880.0 + 520.0 * np.sin(2 * np.pi * T / 16.0 - np.pi / 2) + 170.0 * np.sin(2 * np.pi * T / 7.3 + 0.8)
    cutoff = np.clip(cutoff, 380, 1700)

    pad = np.zeros((total, 2))
    ep = np.zeros((total, 2))
    bass = np.zeros((total, 2))

    for ci, (name, bass_m, pads, arps) in enumerate(chords):
        start = ci * chord_len
        n0 = int(start * SR)
        seg_n = int((chord_len + 3.2) * SR)
        seg_t = np.arange(seg_n) / SR
        win = np.ones(seg_n)
        a = int(1.6 * SR)
        rls = int(2.2 * SR)
        win[:a] = np.sin(np.linspace(0, np.pi / 2, a)) ** 2
        win[-rls:] = np.cos(np.linspace(0, np.pi / 2, rls)) ** 2
        cseg = cutoff[min(n0, total - 1): min(n0 + seg_n, total)]
        if len(cseg) < seg_n:
            cseg = np.pad(cseg, (0, seg_n - len(cseg)), mode='edge')
        for vi, m in enumerate(pads):
            f = midi(m)
            det = (-7.0, 0.0, 6.5) if vi % 2 == 0 else (-5.5, 1.5, 7.0)
            v = pad_note(f, seg_n / SR, cseg, phase_seed=100 * ci + vi, detune=det) * win
            pan = [-0.55, 0.45, -0.25, 0.6, -0.4][vi % 5]
            pan = pan * (1 if ci % 2 == 0 else -1) * 0.8
            gain = [0.95, 0.72, 0.62, 0.52, 0.42][vi % 5]
            add_at(pad, stereo(v * gain, pan), max(0.0, start - 1.6), 1.0)
        bf = midi(bass_m)
        nb = int((chord_len + 0.6) * SR)
        tb = np.arange(nb) / SR
        env_b = np.clip(tb / 1.3, 0, 1) ** 1.5 * np.clip((chord_len + 0.6 - tb) / 2.2, 0, 1) ** 1.3
        trem = 1.0 + 0.08 * np.sin(2 * np.pi * 0.25 * tb + ci)
        b = (np.sin(2 * np.pi * bf * tb) + 0.16 * np.sin(2 * np.pi * bf * 2 * tb + 0.4) + 0.05 * np.sin(2 * np.pi * bf * 3 * tb)) * env_b * trem
        add_at(bass, stereo(b, 0.0), start, 1.0)
        pattern = [0, 2, 4, 3, None, 5, 2, 6, 4, None, 1, 5, 3, 7, 4, None]
        if ci == 1:
            pattern = [0, 3, 2, 4, None, 6, 3, 5, 2, 7, 4, None, 1, 5, 3, None]
        elif ci == 2:
            pattern = [0, 2, 4, None, 5, 3, 6, 2, None, 4, 7, 5, 3, None, 6, 4]
        elif ci == 3:
            pattern = [0, 4, 2, 5, 3, None, 6, 4, 7, 2, None, 5, 3, 6, 4, None]
        for step, idx in enumerate(pattern):
            if idx is None:
                continue
            t_at = start + step * beat * 0.5 + rng.uniform(-0.006, 0.006) + (0.012 if step % 4 == 2 else 0)
            m = arps[idx % len(arps)]
            f = midi(m)
            amp = rng.uniform(0.55, 0.95) * (0.8 if step % 4 == 0 else 1.0)
            pan = rng.uniform(-0.55, 0.55) if step % 2 == 0 else rng.uniform(-0.3, 0.3)
            if idx >= 6 or step in (7, 13):
                note = glass_bell(f, 1.6, amp * 0.42)
                add_at(ep, stereo(note, pan), t_at, 1.0)
            else:
                note = epiano(f, 2.4, bright=0.75 + 0.25 * (ci % 2), amp=amp * 0.7, decay=0.85)
                add_at(ep, stereo(note, pan), t_at, 1.0)
            if step in (3, 9, 14) and ci % 2 == 0:
                add_at(ep, stereo(glass_bell(f * 2, 1.2, 0.12), -pan * 0.8), t_at + 0.25, 1.0)

    ir = make_ir(dur=3.4, decay=2.8, bright=6200, predelay=0.022, seed=11)
    pad_w = convolve_reverb(pad, ir, mix=0.34)
    ep_w = convolve_reverb(ep, ir, mix=0.42)
    bass_w = lp(bass, 260, 2)

    mix = pad_w * 0.30 + ep_w * 0.34 + bass_w * 0.34
    mix = hp(mix, 28, 2)
    mix = lp(mix, 15000, 1)
    mix = mix / (np.max(np.abs(mix)) + 1e-12) * 0.9
    mix = softclip(mix, 1.25)
    # 无缝循环：把越过循环点的尾音周期折叠回开头（等价循环卷积，无交叉淡化断点）。
    over = len(mix) - N
    final = mix[:N].copy()
    if over > 0:
        ov = min(over, N)
        final[:ov] += mix[N:N + ov]
    final = np.clip(final, -1, 1)
    # 下混单声道（微信主包体积预算），再统一响度。
    mono = to_mono(final)
    mono = normalize_rms(mono, -18.0, -2.2)
    write_mp3('bgm_orbital_dawn', mono, rate=SR, bitrate=BGM_RATE)


# ───────────────────────────── SFX：轻柔精密仪器感 ─────────────────────────────
def sfx_click():
    """清脆短促但不刺耳：纯律三度的柔和木琴点击（无噪声咔哒）。"""
    dur = 0.10
    t = tt(dur)
    f = 1180.0
    x = np.sin(2 * np.pi * f * t) * 0.78
    x += np.sin(2 * np.pi * f * 1.5 * t + 0.2) * 0.26
    x += np.sin(2 * np.pi * f * 2.0 * t + 0.5) * 0.10
    env = np.clip(t / 0.006, 0, 1) * np.exp(-t / 0.030)
    x *= env
    x = lp(x, 5200, 2)
    write_sfx('sfx_click', normalize_rms(fade_edges(x, 0.001, 0.02), -21.0, -3.0))


def sfx_build():
    """建造落位：低频机械落位 + 温暖三和弦，柔和无尖刺。"""
    dur = 0.85
    buf = np.zeros((int(dur * SR), 2))
    t = tt(0.40)
    f = 92 * np.exp(-t / 0.15) + 42
    thunk = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.12) * 0.95
    thunk += lp(noise(len(t), 'brown', 31), 220, 2) * np.exp(-t / 0.06) * 0.5
    add_at(buf, stereo(thunk, 0.0), 0.0, 1.0)
    for i, m in enumerate([62, 66, 69, 74]):
        note = epiano(midi(m), 0.9, bright=0.75, amp=0.40, decay=0.60)
        add_at(buf, stereo(note, (-0.35, 0.25, -0.15, 0.4)[i]), 0.07 + i * 0.07, 1.0)
    st = convolve_reverb(buf, make_ir(1.2, 1.0, 5200, 0.012, 33), 0.22)
    st = lp(st, 7000, 2)
    write_sfx('sfx_build', normalize_rms(fade_edges(st, 0.002, 0.06), -21.0, -3.0))


def sfx_upgrade():
    """升级完成：上行柔和三音钟（C5 → E5 → A5），不刺眼。"""
    dur = 0.70
    buf = np.zeros((int(dur * SR), 2))
    for i, (m, at, a) in enumerate([(72, 0.0, 0.52), (76, 0.06, 0.46), (81, 0.12, 0.40)]):
        add_at(buf, stereo(glass_bell(midi(m), 0.62, a), (-0.3 + i * 0.3)), at, 1.0)
    st = convolve_reverb(buf, make_ir(1.0, 0.8, 5600, 0.010, 41), 0.26)
    st = lp(st, 7500, 2)
    write_sfx('sfx_upgrade', normalize_rms(fade_edges(st, 0.002, 0.05), -21.0, -3.0))


def sfx_cash():
    """金币入账：短促柔和三音铃（C6 → F6 → 高八度弱音）。"""
    dur = 0.42
    buf = np.zeros((int(dur * SR), 2))
    for i, (f, at, a, pan) in enumerate([(1046.5, 0.0, 0.55, -0.25), (1396.9, 0.05, 0.44, 0.30),
                                         (2093.0, 0.10, 0.26, -0.10)]):
        add_at(buf, stereo(soft_bell(f, 0.36, a, decay=0.11), pan), at, 1.0)
    st = convolve_reverb(buf, make_ir(0.8, 0.6, 6000, 0.008, 51), 0.22)
    st = lp(st, 8000, 2)
    write_sfx('sfx_cash', normalize_rms(fade_edges(st, 0.002, 0.04), -21.0, -3.0))


def sfx_ignition():
    """点火：柔化为低频气流白噪（低通 ≈700 Hz）+ 40–90 Hz 缓慢上扬包络，无高频尖峰。"""
    dur = 0.85
    n = int(dur * SR)
    t = np.arange(n) / SR
    # 低频气流：白噪 → 4 阶低通 700 Hz
    air = lp(noise(n, 'white', 601), 700, 4)
    air /= (np.max(np.abs(air)) + 1e-12)
    # 缓慢上扬的低频正弦包络（40 → 90 Hz）
    env_f = 40.0 + 50.0 * (t / dur)
    lfo = (np.sin(2 * np.pi * np.cumsum(env_f) / SR) + 1.0) * 0.5
    # 起音渐强 + 尾部渐弱（无咔哒）
    env = np.clip(t / 0.14, 0, 1) ** 1.5 * (0.30 + 0.70 * lfo)
    env *= np.clip((dur - t) / 0.30, 0, 1) ** 1.4
    # 次低频推力（48 → 70 Hz）
    sub = np.sin(2 * np.pi * np.cumsum(48.0 + 22.0 * (t / dur)) / SR)
    x = 0.88 * air * env + 0.32 * sub * env
    x = hp(x, 24, 2)
    x = lp(x, 700, 4)          # 二次低通：确保 ≥6 kHz 已滚降到底
    x = softclip(x / (np.max(np.abs(x)) + 1e-12) * 1.1, 1.2)
    write_sfx('sfx_ignition', normalize_rms(fade_edges(x, 0.004, 0.10), -21.0, -3.0))


def sfx_separation():
    """级间分离：柔和气压释放 + 低幅轻金属 ping（不刺耳）。"""
    dur = 0.80
    buf = np.zeros((int(dur * SR), 2))
    t = tt(0.30)
    thud = np.sin(2 * np.pi * np.cumsum(74 * np.exp(-t / 0.07) + 38) / SR) * np.exp(-t / 0.075) * 0.9
    thud += lp(noise(len(t), 'pink', 81), 200, 2) * np.exp(-t / 0.05) * 0.55
    add_at(buf, stereo(thud, 0.0), 0.0, 1.0)
    # 轻金属脱扣：1100 / 1780 Hz，低幅度、极快衰减
    t2 = tt(0.40)
    ping = soft_bell(1100.0, 0.34, 0.34, decay=0.055) + soft_bell(1780.0, 0.34, 0.16, decay=0.038)
    add_at(buf, stereo(ping, 0.25), 0.045, 0.85)
    # 推力加速：低频上扫气流
    t3 = tt(0.60)
    sweep_f = 150 * np.exp(t3 / 0.30) + 110
    sweep = np.sin(2 * np.pi * np.cumsum(sweep_f) / SR) * np.clip(t3 / 0.06, 0, 1) * np.exp(-t3 / 0.34) * 0.30
    rush = lp(noise(len(t3), 'pink', 83), 900, 2) * np.clip(t3 / 0.08, 0, 1) * np.exp(-t3 / 0.26) * 0.55
    add_at(buf, stereo(sweep + rush, -0.15), 0.09, 1.0)
    st = convolve_reverb(buf, make_ir(1.0, 0.8, 5200, 0.012, 84), 0.20)
    st = lp(st, 6000, 2)
    write_sfx('sfx_separation', normalize_rms(fade_edges(st, 0.002, 0.08), -21.0, -3.0))


def sfx_landing():
    """回收 / 着陆：温和厚重的低频「噗—嗡」（低通噪声着地 + 58 Hz 嗡鸣），无高频尖峰。"""
    dur = 0.85
    n = int(dur * SR)
    t = np.arange(n) / SR
    # 「噗」：着地气流冲击，低通 300 Hz
    puff = lp(noise(n, 'brown', 91), 300, 3)
    puff /= (np.max(np.abs(puff)) + 1e-12)
    puff_env = np.clip(t / 0.012, 0, 1) * np.exp(-np.maximum(t - 0.02, 0) / 0.14)
    # 「嗡」：58 Hz 低频嗡鸣 + 弱二次谐波
    hum = np.sin(2 * np.pi * (58.0 - 8.0 * t / dur) * t) * np.exp(-t / 0.42)
    hum += 0.30 * np.sin(2 * np.pi * 116.0 * t + 0.4) * np.exp(-t / 0.30)
    x = 0.80 * puff * puff_env + 0.75 * hum * np.clip(t / 0.02, 0, 1)
    x = hp(x, 22, 2)
    x = lp(x, 2500, 3)          # 去掉全部高频尖峰
    x = softclip(x / (np.max(np.abs(x)) + 1e-12) * 1.1, 1.2)
    write_sfx('sfx_landing', normalize_rms(fade_edges(x, 0.004, 0.12), -21.0, -3.0))


def sfx_contract():
    """合约签署：温暖上行五音和弦，柔和收束。"""
    dur = 1.00
    buf = np.zeros((int(dur * SR), 2))
    for i, (m, at, a) in enumerate([(62, 0.0, 0.50), (66, 0.04, 0.46), (69, 0.08, 0.44),
                                    (74, 0.12, 0.40), (78, 0.16, 0.32)]):
        add_at(buf, stereo(epiano(midi(m), 1.6, 0.85, a, 1.0), (-0.4 + i * 0.2)), at, 1.0)
    st = convolve_reverb(buf, make_ir(1.8, 1.4, 5600, 0.016, 101), 0.30)
    st = lp(st, 6500, 2)
    write_sfx('sfx_contract', normalize_rms(fade_edges(st, 0.003, 0.16), -21.0, -3.0))


def sfx_accident():
    """事故：厚重的低频闷爆（全低频，无高频碎片）。"""
    dur = 0.95
    n = int(dur * SR)
    t = np.arange(n) / SR
    boom = lp(noise(n, 'brown', 111), 170, 3) * np.exp(-t / 0.34) * 1.8
    sub = np.sin(2 * np.pi * np.cumsum(62 * np.exp(-t / 0.28) + 26) / SR) * np.exp(-t / 0.30) * 1.0
    mid = lp(noise(n, 'pink', 120), 420, 2) * np.exp(-t / 0.22) * 0.9
    x = boom + sub + mid
    x *= np.clip(t / 0.014, 0, 1)
    x = lp(x, 3000, 3)          # 高频碎片全部去掉
    x = hp(x, 24, 2)
    x = softclip(x / (np.max(np.abs(x)) + 1e-12) * 1.4, 1.3)
    write_sfx('sfx_accident', normalize_rms(fade_edges(x, 0.004, 0.18), -21.0, -3.0))


def sfx_error():
    """错误提示：两声低沉柔和的短音（不刺耳）。"""
    dur = 0.38
    buf = np.zeros((int(dur * SR), 2))
    for at, m in ((0.0, 50), (0.13, 47)):
        t = tt(0.18)
        f = midi(m)
        tone = (np.sin(2 * np.pi * f * t) + 0.28 * np.sin(2 * np.pi * f * 2 * t)) * np.exp(-t / 0.06)
        tone *= np.clip(t / 0.008, 0, 1)
        tone = lp(tone, 900, 2)
        add_at(buf, stereo(tone, 0.0), at, 1.0)
    write_sfx('sfx_error', normalize_rms(fade_edges(buf, 0.002, 0.05), -21.0, -3.0))


# ───────────────────────────── 升级连点音阶 ─────────────────────────────
def sfx_upgrade_pitch(step):
    """
    升级连点音阶的一级（半音递增）：880 Hz 起，每级 ×2^(1/12)。
    轻微失谐的正弦 + 三角混合「电子木琴 / 水滴」质感，8 ms 攻击 + 指数衰减包络。
    """
    base = UPGRADE_PITCH_BASE_HZ * (2.0 ** (step / 12.0))
    dur = 0.12
    t = tt(dur)
    # 起音轻微下滑（水滴感），20 ms 内回到基准音
    glide = base * (1.0 + 0.015 * np.exp(-t / 0.018))
    s1 = np.sin(2 * np.pi * np.cumsum(glide) / SR)
    s2 = np.sin(2 * np.pi * np.cumsum(base * 1.006) / SR + 0.35)
    tri = 2 * np.abs(2 * ((base * t) % 1.0) - 1.0) - 1.0
    x = 0.60 * s1 + 0.26 * s2 + 0.14 * tri
    env = np.clip(t / 0.008, 0, 1) * np.exp(-t / 0.040)
    x *= env
    x = lp(x, 7000, 2)
    write_sfx(f'sfx_upgrade_p{step}', normalize_rms(fade_edges(x, 0.001, 0.015), -21.0, -3.0),
              bitrate=PITCH_RATE)


def build_upgrade_pitch_ladder():
    for step in range(UPGRADE_PITCH_STEPS):
        sfx_upgrade_pitch(step)


# ───────────────────────────── 产物清单 ─────────────────────────────
EXPECTED = [
    'bgm_orbital_dawn',
    'sfx_click', 'sfx_build', 'sfx_upgrade', 'sfx_cash',
    'sfx_ignition', 'sfx_separation', 'sfx_landing',
    'sfx_contract', 'sfx_accident', 'sfx_error',
] + [f'sfx_upgrade_p{i}' for i in range(UPGRADE_PITCH_STEPS)]


def prune_stale():
    """清掉不在产物清单里的历史 mp3，保证目录恰好 16 个文件。"""
    if not os.path.isdir(OUT):
        return
    for name in sorted(os.listdir(OUT)):
        if name.lower().endswith('.mp3') and name[:-4] not in EXPECTED:
            os.remove(os.path.join(OUT, name))
            print(f'  [prune] removed stale {name}')


def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:] if len(sys.argv) > 1 else None
    jobs = {
        'bgm_orbital_dawn': build_bgm,
        'sfx_click': sfx_click, 'sfx_build': sfx_build, 'sfx_upgrade': sfx_upgrade, 'sfx_cash': sfx_cash,
        'sfx_ignition': sfx_ignition, 'sfx_separation': sfx_separation, 'sfx_landing': sfx_landing,
        'sfx_contract': sfx_contract, 'sfx_accident': sfx_accident, 'sfx_error': sfx_error,
        'upgrade_pitch': build_upgrade_pitch_ladder,
    }
    for name, fn in jobs.items():
        if only and name not in only:
            continue
        fn()
    prune_stale()
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.mp3'))
    print(f'[audio] total mp3 = {total} bytes ({total / 1024:.1f} KB), files = {len(EXPECTED)}')


if __name__ == '__main__':
    main()
