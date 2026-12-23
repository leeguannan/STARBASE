#!/usr/bin/env python3
"""
STARBASE V4 商业级音频合成管线（numpy / scipy DSP → ffmpeg libmp3lame）。
生成 64s 无缝循环立体声 BGM（128 kbps）与 10 条多层质感 SFX（44.1 kHz MP3）。
所有声音均由物理/音乐模型合成：失谐模拟 Pad、FM 电钢/玻璃竖琴、粉红/棕噪喷流、
卷积大厅混响、软削波母带，绝不使用方波或未滤波蜂鸣。
"""
import os
import subprocess
import sys
import tempfile
import wave
import numpy as np
from scipy import signal

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'src', 'assets', 'audio')
rng = np.random.default_rng(20261223)

# ───────────────────────────── 基础 DSP ─────────────────────────────
def db(x):
    return 10.0 ** (x / 20.0)

def midi(n):
    return 440.0 * 2.0 ** ((n - 69) / 12.0)

def tt(dur):
    return np.arange(int(round(dur * SR)), dtype=np.float64) / SR

def lp(x, fc, order=2):
    sos = signal.butter(order, min(fc, SR * 0.45) / (SR / 2), 'low', output='sos')
    return signal.sosfilt(sos, x, axis=0)

def hp(x, fc, order=2):
    sos = signal.butter(order, fc / (SR / 2), 'high', output='sos')
    return signal.sosfilt(sos, x, axis=0)

def bp(x, f1, f2, order=2):
    sos = signal.butter(order, [f1 / (SR / 2), min(f2, SR * 0.45) / (SR / 2)], 'band', output='sos')
    return signal.sosfilt(sos, x, axis=0)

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

def env_ad(n, a, d, curve=4.5):
    """指数衰减包络：attack(线性) → decay(指数)。"""
    t = np.arange(n) / SR
    e = np.exp(-t / max(d, 1e-4) * curve)
    if a > 0:
        att = np.clip(t / a, 0, 1)
        e *= att
    return e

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
    """Haas 微延迟 + 轻微去相关，让单声道变立体声。"""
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
        # 早期反射簇
        for k in range(7):
            pos = int((0.011 + 0.017 * k + 0.004 * ch) * SR)
            if pos < n:
                w[pos] += (0.55 - 0.06 * k) * (1 if (k + ch) % 2 == 0 else -1)
        w = np.concatenate([np.zeros(int(predelay * SR)), w])
        ir.append(w)
    ir = np.stack(ir, axis=1)
    ir /= np.sqrt(np.sum(ir ** 2, axis=0, keepdims=True)) + 1e-12
    if width < 1.0:
        m = ir.mean(axis=1, keepdims=True)
        ir = m + (ir - m) * width
    return ir

def convolve_reverb(dry_st, ir, mix=0.25):
    """立体声卷积混响，返回与 dry 等长（含尾音截断）的湿声混合。"""
    wet = np.stack([
        signal.fftconvolve(dry_st[:, 0], ir[:, 0])[: len(dry_st)],
        signal.fftconvolve(dry_st[:, 1], ir[:, 1])[: len(dry_st)],
    ], axis=1)
    return dry_st * (1 - mix * 0.35) + wet * mix

def add_at(buf, x, at_sec, gain=1.0):
    """把（单声道或立体声）片段叠加到立体声缓冲区。"""
    s = int(round(at_sec * SR))
    if s >= len(buf):
        return
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    n = min(len(x), len(buf) - s)
    buf[s:s + n] += x[:n] * gain

def softclip(x, drive=1.0):
    return np.tanh(x * drive) / np.tanh(drive)

def normalize_peak(x, peak_db=-1.0):
    p = np.max(np.abs(x)) + 1e-12
    return x * (db(peak_db) / p)

def normalize_rms(x, rms_db=-16.0, ceiling_db=-1.0):
    rms = np.sqrt(np.mean(x ** 2)) + 1e-12
    y = x * (db(rms_db) / rms)
    peak = np.max(np.abs(y)) + 1e-12
    if peak > db(ceiling_db):
        y = softclip(y / db(ceiling_db), 1.35) * db(ceiling_db)
    return y

def write_mp3(name, x, bitrate='128k', channels=1):
    os.makedirs(OUT, exist_ok=True)
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    if channels == 1:
        x = x.mean(axis=1)
    x = np.clip(x, -1.0, 1.0)
    pcm = (x * 32767.0).astype('<i2')
    tmp = tempfile.NamedTemporaryFile(suffix='.wav', delete=False)
    tmp.close()
    with wave.open(tmp.name, 'wb') as w:
        w.setnchannels(pcm.shape[1] if pcm.ndim > 1 else 1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    dst = os.path.join(OUT, f'{name}.mp3')
    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', tmp.name,
           '-codec:a', 'libmp3lame', '-b:a', bitrate, '-ar', str(SR),
           '-ac', str(channels), '-map_metadata', '-1', '-id3v2_version', '0', dst]
    subprocess.run(cmd, check=True)
    os.unlink(tmp.name)
    dur = len(x) / SR
    rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)
    peak = 20 * np.log10(np.max(np.abs(x)) + 1e-12)
    print(f'  {name}.mp3  {dur:5.2f}s  {os.path.getsize(dst)/1024:6.1f} KB  peak {peak:5.1f} dBFS  rms {rms:5.1f} dBFS')

# ───────────────────────────── FM 音色 ─────────────────────────────
def epiano(freq, dur, bright=1.0, amp=1.0, decay=0.9):
    """温暖电钢琴 / 玻璃竖琴：FM 2:1 + 轻微失谐合奏，指数衰减尾音。"""
    t = tt(dur)
    ph = 2 * np.pi * freq * t
    idx = (1.5 * bright) * np.exp(-t / 0.22) + 0.25 * bright
    car = np.sin(ph + idx * np.sin(2.0 * ph + 0.3))
    car2 = np.sin(ph * 1.002 + idx * 0.8 * np.sin(2.0 * ph * 1.002))
    tine = 0.16 * bright * np.sin(ph * 3.01) * np.exp(-t / 0.09)
    env = np.clip(t / 0.004, 0, 1) * np.exp(-t / decay * 3.2)
    out = (0.62 * car + 0.34 * car2 + tine) * env
    return out * amp

def glass_bell(freq, dur=1.1, amp=1.0):
    """玻璃竖琴钟音：非整数比 FM + 高频闪烁。"""
    t = tt(dur)
    ph = 2 * np.pi * freq * t
    idx = 2.2 * np.exp(-t / 0.12)
    out = np.sin(ph + idx * np.sin(ph * 3.5)) * np.exp(-t / (dur * 0.33))
    out += 0.28 * np.sin(ph * 2.0 + 0.4) * np.exp(-t / (dur * 0.2))
    out *= np.clip(t / 0.003, 0, 1)
    return out * amp

def pad_note(freq, dur, cutoff_curve, phase_seed=0, detune=(0.0,)):
    """模拟失谐 Pad：多振荡器带限锯齿 → 时变谐波权重（模拟低通呼吸）。"""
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
    print('[bgm_orbital_dawn] 64s seamless stereo 128 kbps')
    beat = 1.0  # 60 BPM
    chord_len = 16 * beat
    chords = [
        # name, bass midi, pad midis, arp midis (从低到高)
        ('Dmaj9', 38, [50, 57, 66, 73, 76], [62, 66, 69, 73, 76, 78, 81, 86]),
        ('Bm9',   35, [47, 54, 62, 69, 73], [59, 62, 66, 69, 73, 74, 78, 81]),
        ('Gmaj7', 31, [43, 50, 59, 66, 69], [55, 59, 62, 66, 69, 71, 74, 78]),
        ('A6',    33, [45, 52, 61, 66, 71], [57, 61, 64, 66, 69, 71, 76, 78]),
    ]
    N = int(round(chord_len * len(chords) * SR))  # 64 s
    L = int(0.06 * SR)
    tail = int(4.0 * SR)
    total = N + L + tail
    T = np.arange(total) / SR
    # 全局慢速呼吸截止频率（约 16s 周期 + 7.3s 次波动）
    cutoff = 880.0 + 520.0 * np.sin(2 * np.pi * T / 16.0 - np.pi / 2) + 170.0 * np.sin(2 * np.pi * T / 7.3 + 0.8)
    cutoff = np.clip(cutoff, 380, 1700)

    pad = np.zeros((total, 2))
    ep = np.zeros((total, 2))
    bass = np.zeros((total, 2))

    for ci, (name, bass_m, pads, arps) in enumerate(chords):
        start = ci * chord_len
        n0 = int(start * SR)
        # 平滑交叠窗：提前 1.6s 淡入，尾部 2.2s 淡出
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
            # 每个和弦音独立立体声位置，形成宽声场
            pan = [-0.55, 0.45, -0.25, 0.6, -0.4][vi % 5]
            pan = pan * (1 if ci % 2 == 0 else -1) * 0.8
            gain = [0.95, 0.72, 0.62, 0.52, 0.42][vi % 5]
            add_at(pad, stereo(v * gain, pan), max(0.0, start - 1.6), 1.0)
        # 次低音：根音正弦 + 少量二次谐波，缓慢呼吸
        bf = midi(bass_m)
        nb = int((chord_len + 0.6) * SR)
        tb = np.arange(nb) / SR
        env_b = np.clip(tb / 1.3, 0, 1) ** 1.5 * np.clip((chord_len + 0.6 - tb) / 2.2, 0, 1) ** 1.3
        trem = 1.0 + 0.08 * np.sin(2 * np.pi * 0.25 * tb + ci)
        b = (np.sin(2 * np.pi * bf * tb) + 0.16 * np.sin(2 * np.pi * bf * 2 * tb + 0.4) + 0.05 * np.sin(2 * np.pi * bf * 3 * tb)) * env_b * trem
        add_at(bass, stereo(b, 0.0), start, 1.0)
        # 电钢琴 / 玻璃竖琴分解和弦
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
            # 极轻的高八度闪烁装饰
            if step in (3, 9, 14) and ci % 2 == 0:
                add_at(ep, stereo(glass_bell(f * 2, 1.2, 0.12), -pan * 0.8), t_at + 0.25, 1.0)

    # 卷积混响（大厅）
    ir = make_ir(dur=3.4, decay=2.8, bright=6200, predelay=0.022, seed=11)
    pad_w = convolve_reverb(pad, ir, mix=0.34)
    ep_w = convolve_reverb(ep, ir, mix=0.42)
    bass_w = lp(bass, 260, 2)

    mix = pad_w * 0.30 + ep_w * 0.34 + bass_w * 0.34
    # 母带：高通去直流、柔和空气感高频滚降、软削波
    mix = hp(mix, 28, 2)
    mix = lp(mix, 15000, 1)
    mix = mix / (np.max(np.abs(mix)) + 1e-12) * 0.9
    mix = softclip(mix, 1.25)
    # 无缝循环：把越过循环点的尾音（Pad 余韵、竖琴/电钢衰减、大厅混响）周期折叠回开头。
    # 等价于对周期信号做循环卷积：y[n] = Σ mix[n + kN]，首尾内容天然连续，不会产生交叉淡化断点。
    over = len(mix) - N
    final = mix[:N].copy()
    if over > 0:
        ov = min(over, N)
        final[:ov] += mix[N:N + ov]
    final = normalize_rms(final, -17.5, -1.4)
    final = np.clip(final, -1, 1)
    write_mp3('bgm_orbital_dawn', final, '128k', channels=2)

# ───────────────────────────── SFX ─────────────────────────────
def sfx_click():
    t = tt(0.16)
    body = np.sin(2 * np.pi * 1850 * t) * np.exp(-t / 0.012) * 0.6
    body += np.sin(2 * np.pi * 2680 * t + 0.5) * np.exp(-t / 0.008) * 0.3
    body += np.sin(2 * np.pi * 640 * t) * np.exp(-t / 0.02) * 0.35
    tick = bp(noise(len(t), 'white'), 1800, 5200, 2) * np.exp(-t / 0.0035) * 0.45
    x = body + tick
    x = lp(x, 5600, 2)
    ir = make_ir(0.35, 0.22, 5200, 0.006, 21, width=0.6)
    st = convolve_reverb(widen(x, 4.0), ir, 0.16)
    st = fade_edges(st, 0.001, 0.03)
    write_mp3('sfx_click', normalize_peak(st, -5.5), '96k')

def sfx_build():
    dur = 1.15
    buf = np.zeros((int(dur * SR), 2))
    # 机械落位：下扫低频 + 阻尼噪声 thunk
    t = tt(0.42)
    f = 96 * np.exp(-t / 0.16) + 44
    ph = 2 * np.pi * np.cumsum(f) / SR
    thunk = np.sin(ph) * np.exp(-t / 0.13) * 0.95
    thunk += lp(noise(len(t), 'brown', 31), 240, 2) * np.exp(-t / 0.07) * 0.55
    thunk += bp(noise(len(t), 'white', 32), 700, 2200, 2) * np.exp(-t / 0.014) * 0.22
    add_at(buf, stereo(thunk, 0.0), 0.0, 1.0)
    # 温暖上升三和弦（D4 → F#4 → A4 → D5）电钢微泛音
    for i, m in enumerate([62, 66, 69, 74]):
        note = epiano(midi(m), 1.0, bright=0.85, amp=0.42, decay=0.75)
        add_at(buf, stereo(note, (-0.35, 0.25, -0.15, 0.4)[i]), 0.07 + i * 0.075, 1.0)
    ir = make_ir(1.4, 1.1, 6800, 0.012, 33)
    st = convolve_reverb(buf, ir, 0.26)
    write_mp3('sfx_build', normalize_peak(fade_edges(st, 0.002, 0.08), -2.0), '112k')

def sfx_upgrade():
    dur = 0.95
    buf = np.zeros((int(dur * SR), 2))
    # 清透晶莹上升双泛音：E5 → B5 → E6 钟音 + 轻微上滑泛音
    for i, (m, at, a) in enumerate([(76, 0.0, 0.55), (83, 0.07, 0.48), (88, 0.15, 0.42)]):
        add_at(buf, stereo(glass_bell(midi(m), 0.85, a), (-0.3 + i * 0.3)), at, 1.0)
    t = tt(0.6)
    gl = np.sin(2 * np.pi * (1200 * t + 900 * t * t)) * np.exp(-t / 0.16) * 0.13 * np.clip(t / 0.02, 0, 1)
    add_at(buf, stereo(gl, 0.2), 0.02, 1.0)
    ir = make_ir(1.3, 1.0, 7600, 0.01, 41)
    st = convolve_reverb(buf, ir, 0.30)
    st = lp(st, 11500, 1)
    write_mp3('sfx_upgrade', normalize_peak(fade_edges(st, 0.002, 0.08), -3.5), '112k')

def sfx_cash():
    dur = 0.85
    buf = np.zeros((int(dur * SR), 2))
    # 现代柔和双频入账：两组 FM 铃音 + 极淡尾韵
    for i, (m, at, a, pan) in enumerate([(88, 0.0, 0.5, -0.25), (93, 0.055, 0.42, 0.3), (98, 0.12, 0.34, -0.1), (100, 0.165, 0.24, 0.2)]):
        add_at(buf, stereo(glass_bell(midi(m), 0.75, a), pan), at, 1.0)
    t = tt(0.5)
    shimmer = np.sin(2 * np.pi * 2637 * t) * np.exp(-t / 0.11) * 0.12 + np.sin(2 * np.pi * 3520 * t) * np.exp(-t / 0.08) * 0.08
    add_at(buf, stereo(shimmer, 0.0), 0.01, 1.0)
    ir = make_ir(1.0, 0.8, 8000, 0.008, 51)
    st = convolve_reverb(buf, ir, 0.26)
    write_mp3('sfx_cash', normalize_peak(fade_edges(st, 0.002, 0.06), -4.0), '112k')

def sfx_ignition():
    dur = 2.4
    n = int(dur * SR)
    t = np.arange(n) / SR
    buf = np.zeros((n, 2))
    # 棕噪低频推力 + 粉噪喷流 + 高频嘶声，各自独立滤波与起伏
    for ch, seed in ((0, 61), (1, 62)):
        brown = lp(noise(n, 'brown', seed), 190, 2)
        rumble_mod = 0.72 + 0.28 * np.sin(2 * np.pi * (23 + ch * 1.7) * t + ch) * np.sin(2 * np.pi * 7.1 * t + 0.3)
        jet = bp(noise(n, 'pink', seed + 10), 320, 1900, 2) * (0.75 + 0.25 * np.sin(2 * np.pi * 31 * t + ch * 0.7))
        hiss = bp(noise(n, 'white', seed + 20), 2800, 7200, 2) * 0.35 * (0.7 + 0.3 * np.sin(2 * np.pi * 17 * t + 1))
        # 50–95 Hz 次低频隆隆
        sub_f = 68 + 9 * np.sin(2 * np.pi * 1.3 * t + ch * 0.4)
        sub = np.sin(2 * np.pi * np.cumsum(sub_f) / SR) * (0.8 + 0.2 * np.sin(2 * np.pi * 27 * t + ch))
        buf[:, ch] = brown * 1.45 * rumble_mod + jet * 0.72 + hiss * 0.6 + sub * 0.85
    # 包络：0.2s 点火爆燃渐强 → 保持并微增 → 尾部渐弱
    att = np.clip(t / 0.2, 0, 1) ** 1.6
    boom = np.exp(-np.maximum(t - 0.03, 0) / 0.085) * (t < 0.9)
    env = att * (0.82 + 0.18 * np.clip((t - 0.2) / 1.4, 0, 1))
    rel = np.clip((dur - t) / 0.55, 0, 1) ** 1.4
    buf *= (env * rel)[:, None]
    # 点火爆燃瞬态
    burst = bp(noise(n, 'white', 71), 180, 3600, 2) * boom * 0.55
    thump = np.sin(2 * np.pi * (88 * np.exp(-t / 0.1) + 42) * t) * np.exp(-t / 0.12) * 0.6
    buf += stereo(burst + thump, 0.0)
    buf = hp(buf, 28, 2)
    buf = softclip(buf / (np.max(np.abs(buf)) + 1e-12) * 1.15, 1.3)
    write_mp3('sfx_ignition', normalize_peak(fade_edges(buf, 0.004, 0.12), -2.6), '128k')

def sfx_separation():
    dur = 1.25
    buf = np.zeros((int(dur * SR), 2))
    # 气压闷响解耦
    t = tt(0.3)
    thud = np.sin(2 * np.pi * np.cumsum(74 * np.exp(-t / 0.07) + 38) / SR) * np.exp(-t / 0.075) * 0.9
    thud += bp(noise(len(t), 'pink', 81), 120, 900, 2) * np.exp(-t / 0.05) * 0.6
    add_at(buf, stereo(thud, 0.0), 0.0, 1.0)
    # 金属清脆脱扣（非谐波 FM ping）
    t2 = tt(0.5)
    ping = np.zeros(len(t2))
    for i, (f, d, a) in enumerate([(1320, 0.09, 0.5), (2140, 0.06, 0.38), (3390, 0.04, 0.26), (4970, 0.025, 0.16)]):
        ping += np.sin(2 * np.pi * f * t2 + 1.4 * np.exp(-t2 / 0.03) * np.sin(2 * np.pi * f * 1.41 * t2)) * np.exp(-t2 / d) * a
    add_at(buf, stereo(ping, 0.3), 0.045, 0.85)
    # 推力加速啸声：带通噪声 + 上升扫频
    t3 = tt(0.8)
    sweep_f = 240 * np.exp(t3 / 0.33) + 180
    sweep = np.sin(2 * np.pi * np.cumsum(sweep_f) / SR) * np.clip(t3 / 0.05, 0, 1) * np.exp(-t3 / 0.42) * 0.28
    rush = bp(noise(len(t3), 'pink', 83), 700, 3200, 2) * np.clip(t3 / 0.06, 0, 1) * np.exp(-t3 / 0.3) * 0.7
    add_at(buf, stereo(sweep + rush, -0.15), 0.08, 1.0)
    ir = make_ir(1.2, 0.9, 6500, 0.012, 84)
    st = convolve_reverb(buf, ir, 0.22)
    write_mp3('sfx_separation', normalize_peak(fade_edges(st, 0.002, 0.1), -2.0), '128k')

def sfx_landing():
    dur = 2.6
    n = int(dur * SR)
    buf = np.zeros((n, 2))
    t = np.arange(n) / SR
    # 反推尾焰渐弱
    for ch, seed in ((0, 91), (1, 92)):
        rumble = lp(noise(n, 'brown', seed), 260, 2) * 0.9 + bp(noise(n, 'pink', seed + 5), 400, 2400, 2) * 0.4
        e = np.clip(t / 0.05, 0, 1) * np.exp(-np.maximum(t - 0.35, 0) / 0.32)
        buf[:, ch] += rumble * e * 0.6
    # 液压着陆腿沉稳触地
    t2 = tt(0.45)
    thump = np.sin(2 * np.pi * np.cumsum(66 * np.exp(-t2 / 0.08) + 34) / SR) * np.exp(-t2 / 0.11) * 1.1
    thump += lp(noise(len(t2), 'brown', 93), 180, 2) * np.exp(-t2 / 0.06) * 0.5
    hyd = bp(noise(len(t2), 'white', 94), 900, 2600, 2) * np.exp(-t2 / 0.02) * 0.22
    add_at(buf, stereo(thump + hyd, 0.0), 0.62, 1.0)
    # 温暖成功三和弦（Dadd9）
    for i, (m, at) in enumerate([(62, 0.72), (66, 0.77), (69, 0.82), (76, 0.9)]):
        add_at(buf, stereo(epiano(midi(m), 1.8, 0.8, 0.36, 0.95), (-0.3, 0.25, -0.15, 0.35)[i]), at, 1.0)
    ir = make_ir(2.4, 1.9, 6800, 0.018, 95)
    st = convolve_reverb(buf, ir, 0.30)
    write_mp3('sfx_landing', normalize_peak(fade_edges(st, 0.004, 0.14), -1.8), '128k')

def sfx_contract():
    dur = 2.4
    buf = np.zeros((int(dur * SR), 2))
    for i, (m, at, a) in enumerate([(62, 0.0, 0.5), (69, 0.04, 0.44), (74, 0.08, 0.44), (78, 0.13, 0.4), (86, 0.2, 0.3)]):
        add_at(buf, stereo(epiano(midi(m), 2.0, 0.95, a, 1.1), (-0.4 + i * 0.2)), at, 1.0)
    add_at(buf, stereo(glass_bell(midi(86), 1.6, 0.3), 0.3), 0.2, 1.0)
    ir = make_ir(2.8, 2.3, 7200, 0.02, 101)
    st = convolve_reverb(buf, ir, 0.36)
    write_mp3('sfx_contract', normalize_peak(fade_edges(st, 0.003, 0.2), -3.0), '128k')

def sfx_accident():
    dur = 2.6
    n = int(dur * SR)
    t = np.arange(n) / SR
    buf = np.zeros((n, 2))
    for ch, seed in ((0, 111), (1, 112)):
        # 厚重低频爆炸：棕噪低通 + 次低频下扫
        boom = lp(noise(n, 'brown', seed), 160, 2) * np.exp(-t / 0.42) * 1.8
        sub = np.sin(2 * np.pi * np.cumsum(64 * np.exp(-t / 0.3) + 26) / SR) * np.exp(-t / 0.34) * 1.1
        mid = bp(noise(n, 'pink', seed + 9), 180, 1400, 2) * np.exp(-t / 0.26) * 0.95
        debris = bp(noise(n, 'white', seed + 19), 1800, 6500, 2) * np.exp(-t / 0.5) * 0.3
        crackle = (rng.random(n) > 0.9992).astype(float) * np.exp(-t / 0.55) * 2.2
        crackle = bp(crackle, 1200, 5200, 1)
        buf[:, ch] = boom + sub + mid + debris + crackle
    # 爆炸起音 12ms + 后期滤波衰减
    att = np.clip(t / 0.012, 0, 1)
    tail = np.exp(-np.maximum(t - 0.6, 0) / 0.6)
    buf *= (att * tail)[:, None]
    buf = lp(buf, 7200, 1)
    buf = hp(buf, 26, 2)
    buf = softclip(buf / (np.max(np.abs(buf)) + 1e-12) * 1.5, 1.35)
    write_mp3('sfx_accident', normalize_peak(fade_edges(buf, 0.004, 0.2), -1.0), '128k')

def sfx_error():
    dur = 0.42
    buf = np.zeros((int(dur * SR), 2))
    for at, m in ((0.0, 50), (0.13, 47)):
        t = tt(0.18)
        f = midi(m)
        tone = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t)) * np.exp(-t / 0.055) * np.clip(t / 0.006, 0, 1)
        tone = lp(tone, 900, 2)
        add_at(buf, stereo(tone, 0.0), at, 1.0)
    write_mp3('sfx_error', normalize_peak(fade_edges(buf, 0.002, 0.05), -7.0), '96k')

def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:] if len(sys.argv) > 1 else None
    jobs = {
        'bgm_orbital_dawn': build_bgm,
        'sfx_click': sfx_click, 'sfx_build': sfx_build, 'sfx_upgrade': sfx_upgrade, 'sfx_cash': sfx_cash,
        'sfx_ignition': sfx_ignition, 'sfx_separation': sfx_separation, 'sfx_landing': sfx_landing,
        'sfx_contract': sfx_contract, 'sfx_accident': sfx_accident, 'sfx_error': sfx_error,
    }
    for name, fn in jobs.items():
        if only and name not in only:
            continue
        fn()
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.mp3'))
    print(f'[audio] total mp3 = {total / 1024:.1f} KB')

if __name__ == '__main__':
    main()
