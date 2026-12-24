#!/usr/bin/env python3
"""
STARBASE V5.0 R1 音频质检（numpy + ffprobe/ffmpeg 解码）。

校验项：
- 16 个音频文件（BGM + 10 基础 SFX + 5 升级连点音阶）齐全、无多余文件、无 WAV 残留；
- 每个文件是合法 MP3 容器（ID3 或 0xFFEx 帧同步，不含 RIFF/WAVE）；
- 采样率 / 单声道 / 时长 / 峰值 / 削波 / 边界咔哒 / 逐文件体积上限；
- 升级连点音阶确实是半音阶递增（相邻级比 ≈ 2^(1/12)），且每级 ≤ 8 KB / ≤ 0.15 s；
- 点火音效频谱低频占比高（>2 kHz 能量占比 < 5%，主频 < 200 Hz）；
- 音频目录总量 ≤ 560 KB（微信主包预算硬线 500 KB）。
"""
import json
import math
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'src', 'assets', 'audio')

BGM = 'bgm_orbital_dawn.mp3'
BASE_SFX = [
    'sfx_click.mp3', 'sfx_build.mp3', 'sfx_upgrade.mp3', 'sfx_cash.mp3',
    'sfx_ignition.mp3', 'sfx_separation.mp3', 'sfx_landing.mp3',
    'sfx_contract.mp3', 'sfx_accident.mp3', 'sfx_error.mp3',
]
PITCH_STEPS = 5
PITCH_FILES = [f'sfx_upgrade_p{i}.mp3' for i in range(PITCH_STEPS)]
EXPECTED = [BGM] + BASE_SFX + PITCH_FILES

# name -> {min/max 秒, 采样率, 声道, 体积上限 KB, 起音容差 dB}
SPEC = {
    BGM: {'min': 60.0, 'max': 75.0, 'rate': 44100, 'channels': 1, 'max_kb': 400, 'attack_db': 99.0},
    'sfx_click.mp3': {'min': 0.05, 'max': 0.45, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 4.0},
    'sfx_build.mp3': {'min': 0.35, 'max': 1.8, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 6.0},
    'sfx_upgrade.mp3': {'min': 0.25, 'max': 1.5, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 8.0},
    'sfx_cash.mp3': {'min': 0.15, 'max': 1.5, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 8.0},
    'sfx_ignition.mp3': {'min': 0.5, 'max': 0.95, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 30.0},
    'sfx_separation.mp3': {'min': 0.3, 'max': 2.0, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 6.0},
    'sfx_landing.mp3': {'min': 0.5, 'max': 1.6, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 30.0},
    'sfx_contract.mp3': {'min': 0.6, 'max': 2.6, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 8.0},
    'sfx_accident.mp3': {'min': 0.5, 'max': 2.0, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 10.0},
    'sfx_error.mp3': {'min': 0.05, 'max': 0.8, 'rate': 22050, 'channels': 1, 'max_kb': 20, 'attack_db': 6.0},
}
for _n in PITCH_FILES:
    SPEC[_n] = {'min': 0.05, 'max': 0.15, 'rate': 22050, 'channels': 1, 'max_kb': 8, 'attack_db': 6.0}

PEAK_LIMIT_DBFS = -0.5
TOTAL_MIN_KB = 200
TOTAL_MAX_KB = 560        # 音频目录预算（R1 任务书上限）
TOTAL_HARD_MAX_KB = 500   # 微信主包预算硬线（audit-wechat-build.mjs 同口径）
SEMITONE = 2 ** (1 / 12)
PITCH_BASE_HZ = 880.0
PITCH_RATIO_TOL = 0.02    # 相邻级比相对 2^(1/12) 的容差
PITCH_ABS_TOL = 0.03      # 绝对频率相对基准的容差
HF_CUTOFF_HZ = 2000.0
HF_RATIO_MAX = 0.05       # >2 kHz 能量占比上限
LOW_DOMINANT_MAX_HZ = 200.0


def probe(path):
    out = subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_name,sample_rate,channels,bit_rate:format=duration,bit_rate,format_name',
        '-of', 'json', path,
    ])
    return json.loads(out.decode('utf-8'))


def decode(path):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-acodec', 'pcm_s16le', '-'])
    return np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0


def db(x):
    return 20.0 * np.log10(max(float(x), 1e-9))


def is_mp3_container(path):
    """合法 MP3：ID3v2 头或 MPEG 帧同步字（0xFFEx）；且不含 RIFF/WAVE。"""
    with open(path, 'rb') as f:
        head = f.read(16)
    if head[:4] == b'RIFF' or head[:4] == b'WAVE':
        return False, 'RIFF/WAVE'
    if head[:3] == b'ID3':
        return True, 'ID3'
    if len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0:
        return True, 'MPEG frame sync'
    return False, 'unknown container'


def dominant_freq(x, sr, lo, hi, zoom=8):
    n = len(x)
    if n < 16:
        return 0.0
    w = np.hanning(n)
    spec = np.abs(np.fft.rfft(x * w, n * zoom))
    freqs = np.fft.rfftfreq(n * zoom, 1.0 / sr)
    mask = (freqs >= lo) & (freqs <= hi)
    if not np.any(mask):
        return 0.0
    return float(freqs[mask][np.argmax(spec[mask])])


def band_energy_ratio(x, sr, cutoff):
    n = len(x)
    spec = np.abs(np.fft.rfft(x * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    total = float(spec.sum()) + 1e-18
    return float(spec[freqs > cutoff].sum()) / total


def main():
    failures = []
    notes = []
    rows = []
    total_bytes = 0

    if not os.path.isdir(AUDIO):
        print('AUDIO AUDIT FAIL')
        print('  - missing audio dir:', AUDIO)
        sys.exit(1)

    present = sorted(n for n in os.listdir(AUDIO) if n.lower().endswith('.mp3'))
    stale = [n for n in os.listdir(AUDIO) if n.lower().endswith('.wav')]
    if stale:
        failures.append(f'legacy WAV still present: {stale}')
    missing = [n for n in EXPECTED if n not in present]
    extra = [n for n in present if n not in EXPECTED]
    if missing:
        failures.append(f'missing audio files: {missing}')
    if extra:
        failures.append(f'unexpected audio files: {extra}')
    if len(present) != len(EXPECTED):
        failures.append(f'audio file count {len(present)} != {len(EXPECTED)}')

    decoded = {}
    for name in EXPECTED:
        path = os.path.join(AUDIO, name)
        if not os.path.exists(path):
            continue
        size = os.path.getsize(path)
        total_bytes += size
        spec = SPEC[name]

        ok, kind = is_mp3_container(path)
        if not ok:
            failures.append(f'{name}: not a valid MP3 container ({kind})')

        info = probe(path)
        streams = info.get('streams', [])
        fmt = info.get('format', {})
        if not streams:
            failures.append(f'{name}: no audio stream')
            continue
        st = streams[0]
        duration = float(fmt.get('duration', 0))
        rate = int(st.get('sample_rate', 0))
        channels = int(st.get('channels', 0))
        codec = st.get('codec_name', '')
        bitrate = int(st.get('bit_rate', 0) or fmt.get('bit_rate', 0))
        pcm = decode(path)
        decoded[name] = (pcm, rate)
        frames = len(pcm) // max(1, channels)

        if codec != 'mp3':
            failures.append(f'{name}: codec {codec} != mp3')
        if rate != spec['rate']:
            failures.append(f'{name}: sample_rate {rate} != {spec["rate"]}')
        if channels != spec['channels']:
            failures.append(f'{name}: channels {channels} != {spec["channels"]} (必须单声道)')
        if not (spec['min'] <= duration <= spec['max']):
            failures.append(f'{name}: duration {duration:.3f}s outside [{spec["min"]}, {spec["max"]}]')
        if frames < int(spec['min'] * spec['rate']):
            failures.append(f'{name}: decoded frames too short ({frames})')
        peak = float(np.max(np.abs(pcm))) if len(pcm) else 0.0
        peak_db = db(peak)
        rms_db = db(np.sqrt(np.mean(pcm * pcm))) if len(pcm) else -120.0
        clip_count = int(np.sum(np.abs(pcm) >= 0.999))
        if peak_db > PEAK_LIMIT_DBFS:
            failures.append(f'{name}: peak {peak_db:.2f} dBFS > {PEAK_LIMIT_DBFS} dBFS')
        if clip_count > 0:
            failures.append(f'{name}: {clip_count} clipped samples')
        if rms_db < -40.0:
            failures.append(f'{name}: rms {rms_db:.1f} dBFS 近乎静音')
        if size / 1024.0 > spec['max_kb']:
            failures.append(f'{name}: {size/1024:.1f} KB > {spec["max_kb"]} KB')

        mono = pcm.reshape(-1, channels).mean(axis=1)
        seam = None
        if name != BGM:
            edge_db = db(max(abs(float(mono[0])), abs(float(mono[-1]))))
            if edge_db > -40.0:
                failures.append(f'{name}: boundary step {edge_db:.1f} dBFS')
            attack = db(np.max(np.abs(mono[: int(0.005 * rate)])))
            peak_db_all = db(np.max(np.abs(mono)))
            if attack - peak_db_all > spec['attack_db']:
                failures.append(f'{name}: attack transient {attack:.1f} dBFS exceeds peak {peak_db_all:.1f}')
        else:
            if not (46000 <= bitrate <= 50000):
                failures.append(f'{name}: bitrate {bitrate} != ~48k')
            n = int(0.5 * rate) * channels
            a = pcm[:n]
            b = pcm[-n:]
            seam = abs(db(np.sqrt(np.mean(a * a))) - db(np.sqrt(np.mean(b * b))))
            if seam > 1.5:
                failures.append(f'{name}: loop seam RMS delta {seam:.2f} dB > 1.5 dB')
            jump = abs(float(pcm[-1]) - float(pcm[0]))
            if jump > 0.02:
                failures.append(f'{name}: loop sample jump {jump:.4f}')

        rows.append({
            'file': name, 'seconds': round(duration, 3), 'bytes': size,
            'kb': round(size / 1024.0, 1), 'peak_dbfs': round(peak_db, 2),
            'rms_dbfs': round(rms_db, 2), 'channels': channels, 'rate': rate,
            'bitrate': bitrate, 'seam_db': None if seam is None else round(seam, 2),
        })

    # ── 升级连点音阶：半音阶递增 ──
    freqs = []
    for i, name in enumerate(PITCH_FILES):
        if name not in decoded:
            continue
        pcm, rate = decoded[name]
        mono = pcm.reshape(-1, 1).mean(axis=1)
        f = dominant_freq(mono, rate, 500.0, 1600.0)
        freqs.append((name, f))
        target = PITCH_BASE_HZ * (SEMITONE ** i)
        if abs(f - target) / target > PITCH_ABS_TOL:
            failures.append(f'{name}: dominant {f:.1f} Hz != 半音阶目标 {target:.1f} Hz (±{PITCH_ABS_TOL*100:.0f}%)')
    for i in range(len(freqs) - 1):
        n0, f0 = freqs[i]
        n1, f1 = freqs[i + 1]
        if f0 <= 0 or f1 <= 0:
            failures.append(f'{n0} → {n1}: 主频识别失败')
            continue
        ratio = f1 / f0
        if abs(ratio - SEMITONE) / SEMITONE > PITCH_RATIO_TOL:
            failures.append(f'{n0} → {n1}: 音高比 {ratio:.5f} 不是半音 ({SEMITONE:.5f} ±{PITCH_RATIO_TOL*100:.0f}%)')

    # ── 点火：低频气流白噪（高频占比低、主频低） ──
    for name in ('sfx_ignition.mp3', 'sfx_landing.mp3'):
        if name not in decoded:
            continue
        pcm, rate = decoded[name]
        mono = pcm.reshape(-1, 1).mean(axis=1)
        ratio = band_energy_ratio(mono, rate, HF_CUTOFF_HZ)
        dom = dominant_freq(mono, rate, 20.0, 1000.0)
        if ratio > HF_RATIO_MAX:
            failures.append(f'{name}: 高频能量占比 {ratio*100:.2f}% > {HF_RATIO_MAX*100:.0f}%（点火须低频气流）')
        if dom > LOW_DOMINANT_MAX_HZ:
            failures.append(f'{name}: 主频 {dom:.0f} Hz > {LOW_DOMINANT_MAX_HZ:.0f} Hz（应为低频质感）')
        notes.append(f'{name}: >2kHz 能量占比 {ratio*100:.3f}%，主频 {dom:.0f} Hz')

    # ── 总量预算 ──
    total_kb = total_bytes / 1024.0
    if not (TOTAL_MIN_KB <= total_kb <= TOTAL_MAX_KB):
        failures.append(f'total audio {total_kb:.1f} KB outside [{TOTAL_MIN_KB}, {TOTAL_MAX_KB}] KB')
    if total_kb > TOTAL_HARD_MAX_KB:
        failures.append(f'total audio {total_kb:.1f} KB > 微信主包预算 {TOTAL_HARD_MAX_KB} KB')

    for row in rows:
        print(f"{row['file']:24s} {row['seconds']:6.3f}s {row['bytes']:7d} B {row['kb']:6.1f} KB "
              f"peak {row['peak_dbfs']:6.2f} dBFS rms {row['rms_dbfs']:6.1f} dBFS "
              f"{row['channels']}ch {row['rate']}Hz {row['bitrate']//1000}kbps"
              + ('' if row['seam_db'] is None else f" seam {row['seam_db']:.2f} dB"))
    if freqs:
        print('升级音阶主频: ' + ' → '.join(f'{f:.1f}Hz' for _, f in freqs)
              + '  (相邻比 ' + ', '.join(f'{freqs[i+1][1]/freqs[i][1]:.4f}' for i in range(len(freqs)-1))
              + f' vs 半音 {SEMITONE:.4f})')
    for n in notes:
        print('频谱: ' + n)
    print(f'TOTAL {len(rows)} files {total_bytes} bytes = {total_kb:.1f} KB '
          f'(预算 {TOTAL_MIN_KB}-{TOTAL_MAX_KB} KB / 微信硬线 {TOTAL_HARD_MAX_KB} KB)')
    if failures:
        print('AUDIO AUDIT FAIL')
        for f in failures:
            print('  -', f)
        sys.exit(1)
    print('AUDIO AUDIT PASS')


if __name__ == '__main__':
    main()
