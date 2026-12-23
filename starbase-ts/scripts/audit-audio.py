#!/usr/bin/env python3
"""V4 音频质检：解码每一条 MP3，检查时长、峰值、BGM 无缝电平、采样率与包体预算。"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'src', 'assets', 'audio')

SPEC = {
    'bgm_orbital_dawn.mp3': {'min': 60.0, 'max': 75.0, 'channels': 2, 'max_kb': 1100},
    'sfx_click.mp3': {'min': 0.03, 'max': 0.45, 'channels': 1, 'max_kb': 120},
    'sfx_build.mp3': {'min': 0.35, 'max': 1.8, 'channels': 1, 'max_kb': 120},
    'sfx_upgrade.mp3': {'min': 0.25, 'max': 1.5, 'channels': 1, 'max_kb': 120},
    'sfx_cash.mp3': {'min': 0.15, 'max': 1.5, 'channels': 1, 'max_kb': 120},
    'sfx_ignition.mp3': {'min': 0.8, 'max': 3.5, 'channels': 1, 'max_kb': 140},
    'sfx_separation.mp3': {'min': 0.3, 'max': 2.0, 'channels': 1, 'max_kb': 120},
    'sfx_landing.mp3': {'min': 0.6, 'max': 3.0, 'channels': 1, 'max_kb': 140},
    'sfx_contract.mp3': {'min': 0.6, 'max': 2.6, 'channels': 1, 'max_kb': 140},
    'sfx_accident.mp3': {'min': 0.6, 'max': 3.0, 'channels': 1, 'max_kb': 140},
    'sfx_error.mp3': {'min': 0.05, 'max': 0.8, 'channels': 1, 'max_kb': 120},
}
PEAK_LIMIT_DBFS = -0.5
TOTAL_MIN_KB = 500
TOTAL_MAX_KB = 1300


def probe(path):
    out = subprocess.check_output([
        'ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_name,sample_rate,channels,bit_rate:format=duration,bit_rate,format_name',
        '-of', 'json', path,
    ])
    return json.loads(out.decode('utf-8'))


def decode(path):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-acodec', 'pcm_s16le', '-'])
    return np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0


def db(x):
    return 20.0 * np.log10(max(float(x), 1e-9))


def main():
    failures = []
    rows = []
    total_bytes = 0
    wavs = [n for n in os.listdir(AUDIO) if n.lower().endswith('.wav')]
    if wavs:
        failures.append(f'legacy WAV still present: {wavs}')
    for name, spec in SPEC.items():
        path = os.path.join(AUDIO, name)
        if not os.path.exists(path):
            failures.append(f'{name}: missing')
            continue
        size = os.path.getsize(path)
        total_bytes += size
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
        pcm = decode(path)
        frames = len(pcm) // max(1, channels)
        if codec != 'mp3':
            failures.append(f'{name}: codec {codec} != mp3')
        if rate != 44100:
            failures.append(f'{name}: sample_rate {rate} != 44100')
        if channels != spec['channels']:
            failures.append(f'{name}: channels {channels} != {spec["channels"]}')
        if not (spec['min'] <= duration <= spec['max']):
            failures.append(f'{name}: duration {duration:.3f}s outside [{spec["min"]}, {spec["max"]}]')
        if frames < int(spec['min'] * 44100):
            failures.append(f'{name}: decoded frames too short ({frames})')
        peak = float(np.max(np.abs(pcm))) if len(pcm) else 0.0
        peak_db = db(peak)
        rms_db = db(np.sqrt(np.mean(pcm * pcm))) if len(pcm) else -120.0
        clip_count = int(np.sum(np.abs(pcm) >= 0.999))
        if peak_db > PEAK_LIMIT_DBFS:
            failures.append(f'{name}: peak {peak_db:.2f} dBFS > {PEAK_LIMIT_DBFS} dBFS')
        if clip_count > 0:
            failures.append(f'{name}: {clip_count} clipped samples')
        if size / 1024.0 > spec['max_kb']:
            failures.append(f'{name}: {size/1024:.1f} KB > {spec["max_kb"]} KB')
        # 单次触发 SFX：边界样本必须贴近零点、起音有短促平滑斜坡（无咔哒）。BGM 是无缝循环，单独校验接缝。
        mono = pcm.reshape(-1, channels).mean(axis=1)
        if name != 'bgm_orbital_dawn.mp3':
            edge_db = db(max(abs(float(mono[0])), abs(float(mono[-1]))))
            if edge_db > -40.0:
                failures.append(f'{name}: boundary step {edge_db:.1f} dBFS')
            # 起音 5ms 内不应出现整段峰值（那代表没有包络斜坡）。
            attack = db(np.max(np.abs(mono[:220])))
            peak_db_all = db(np.max(np.abs(mono)))
            if attack - peak_db_all > 3.0:
                failures.append(f'{name}: attack transient {attack:.1f} dBFS exceeds peak {peak_db_all:.1f}')
        seam = None
        if name == 'bgm_orbital_dawn.mp3':
            bit_rate = int(st.get('bit_rate', 0) or fmt.get('bit_rate', 0))
            if not (120000 <= bit_rate <= 136000):
                failures.append(f'{name}: bitrate {bit_rate} != ~128k')
            # 首尾各取 0.5s，比较 RMS 与样本级接缝跨度。
            n = int(0.5 * 44100) * channels
            a = pcm[:n]
            b = pcm[-n:]
            seam = abs(db(np.sqrt(np.mean(a * a))) - db(np.sqrt(np.mean(b * b))))
            if seam > 1.5:
                failures.append(f'{name}: loop seam RMS delta {seam:.2f} dB > 1.5 dB')
            jump = abs(float(pcm[-1]) - float(pcm[0]))
            if jump > 0.02:
                failures.append(f'{name}: loop sample jump {jump:.4f}')
        rows.append({
            'file': name, 'seconds': round(duration, 2), 'kb': round(size / 1024.0, 1),
            'peak_dbfs': round(peak_db, 2), 'rms_dbfs': round(rms_db, 2), 'channels': channels,
            'bitrate': int(st.get('bit_rate', 0) or fmt.get('bit_rate', 0)), 'seam_db': None if seam is None else round(seam, 2),
        })
    total_kb = total_bytes / 1024.0
    if not (TOTAL_MIN_KB <= total_kb <= TOTAL_MAX_KB):
        failures.append(f'total audio {total_kb:.1f} KB outside [{TOTAL_MIN_KB}, {TOTAL_MAX_KB}] KB')
    for row in rows:
        print(f"{row['file']:24s} {row['seconds']:6.2f}s {row['kb']:7.1f} KB peak {row['peak_dbfs']:6.2f} dBFS rms {row['rms_dbfs']:6.1f} dBFS {row['channels']}ch {row['bitrate']//1000}kbps" + ('' if row['seam_db'] is None else f" seam {row['seam_db']:.2f} dB"))
    print(f'TOTAL {len(rows)} files {total_bytes} bytes = {total_kb:.1f} KB ({total_bytes/1048576:.2f} MiB), budget {TOTAL_MIN_KB}-{TOTAL_MAX_KB} KB')
    if failures:
        print('AUDIO AUDIT FAIL')
        for f in failures:
            print('  -', f)
        sys.exit(1)
    print('AUDIO AUDIT PASS')


if __name__ == '__main__':
    main()
