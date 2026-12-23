/**
 * 构建期程序化音频合成：循环太空科幻 BGM + 8 种界面/发射 SFX。
 * 输出 16-bit PCM 单声道 WAV（无需解码库，Web Audio / wx InnerAudioContext 双端直读）。
 * 体积预算：BGM ≤ 450 KB，全部音频 ≤ 650 KB。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'src/assets/audio');
await mkdir(outDir, { recursive: true });

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const fade = (t, dur, inSec, outSec) => {
  let g = 1;
  if (inSec > 0 && t < inSec) g *= Math.sin((t / inSec) * Math.PI * 0.5) ** 2;
  if (outSec > 0 && t > dur - outSec) g *= Math.sin(((dur - t) / outSec) * Math.PI * 0.5) ** 2;
  return Math.max(0, g);
};

function writeWav(name, samples, sampleRate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(samples[i]) ? clamp(samples[i], -1, 1) : 0;
    peak = Math.max(peak, Math.abs(v));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return { buf, n, peak };
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function normalize(samples, target = 0.84) {
  let p = 0;
  for (const v of samples) p = Math.max(p, Math.abs(v));
  if (p < 1e-9) return samples;
  const g = target / p;
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh(samples[i] * g * 1.05) / Math.tanh(1.05) * target / Math.max(target, 0.001) * target;
  return samples;
}

// ============================ BGM ============================
/** 18.0s / 80 BPM / 24 beats = 6 小节 × 4 拍，D 小调梦幻合成器铺底。全部音符写入环形缓冲区，首尾严格无缝。 */
function buildBgm() {
  const sr = 11025;
  const dur = 18.0;
  const N = Math.round(sr * dur);
  const out = new Float64Array(N);
  const beat = dur / 24; // 0.75s
  const add = (startSec, lenSec, fn) => {
    const start = Math.round(startSec * sr);
    const len = Math.round(lenSec * sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const idx = ((start + i) % N + N) % N;
      out[idx] += fn(t, i / len);
    }
  };
  const chords = [
    { root: 38, notes: [50, 57, 62, 65, 64] },       // D3 A3 D4 F4 E4 (Dm add9)
    { root: 34, notes: [46, 53, 58, 62, 69] },       // Bb2 F3 Bb3 D4 A4
    { root: 41, notes: [53, 57, 60, 64, 67] },       // F3 A3 C4 E4 G4
    { root: 36, notes: [48, 55, 60, 62, 67] },       // C3 G3 C4 D4 G4
  ];
  const bars = 4;
  const chordLen = dur / bars; // 4.5s
  for (let b = 0; b < bars; b++) {
    const ch = chords[b];
    const t0 = b * chordLen;
    // 缓慢推进的和弦垫：周期型起音/释放，并叠加微小五度泛音
    for (let k = 0; k < ch.notes.length; k++) {
      const f = midi(ch.notes[k]);
      const detune = k % 2 === 0 ? 1.0 : 1.0022;
      const pan = (k - 2) * 0.07;
      const amp = (k === 0 ? 0.16 : 0.095) * (1 - Math.abs(k - 2) * 0.06);
      add(t0 - 0.75, chordLen + 2.2, (t, u) => {
        const env = fade(t, chordLen + 2.2, 1.15, 1.7);
        const lfo = 0.82 + 0.18 * Math.sin(TAU * (0.11 * t + k * 0.21));
        const w = TAU * f * detune * t;
        return amp * env * lfo * (Math.sin(w) + 0.28 * Math.sin(2 * w + 0.3) + 0.1 * Math.sin(3 * w + 0.7) * (0.5 + 0.5 * Math.sin(TAU * 0.17 * t + pan)));
      });
    }
    // 低频 root pad（两小节一轮重复）
    const rf = midi(ch.root);
    add(t0 - 0.3, chordLen + 1.1, (t) => {
      const env = fade(t, chordLen + 1.1, 0.55, 0.9);
      return 0.24 * env * (Math.sin(TAU * rf * t) + 0.18 * Math.sin(TAU * rf * 2 * t + 0.4));
    });
    // 八分音符琶音拨弦：带轻微延迟回声（环形写入保证尾音回绕到开头）
    const arpSeq = [1, 2, 3, 2, 4, 3, 2, 1];
    for (let s = 0; s < 8; s++) {
      if (b === 3 && s === 7) continue;
      const nt = ch.notes[arpSeq[s]];
      const f = midi(nt + 12);
      const start = t0 + s * (chordLen / 8);
      const vel = (s % 2 === 0 ? 0.09 : 0.062) * (b === 0 && s === 0 ? 0.001 : 1);
      add(start, 1.5, (t) => {
        const a = Math.min(1, t / 0.008) * Math.exp(-t * 4.6) * (1 - Math.exp(-t * 30));
        return vel * a * (Math.sin(TAU * f * t) + 0.32 * Math.sin(TAU * f * 2 * t) + 0.12 * Math.sin(TAU * f * 3.01 * t));
      });
      add(start + beat * 0.75, 1.1, (t) => {
        const a = Math.min(1, t / 0.01) * Math.exp(-t * 5.5);
        return vel * 0.26 * a * Math.sin(TAU * f * 0.999 * t);
      });
    }
  }
  // 星尘高频微光（周期性，首尾连续）
  for (let k = 0; k < 5; k++) {
    const f = [midi(86), midi(89), midi(93), midi(88), midi(92)][k] * 0.5;
    const cycles = Math.round(f * dur);
    const ph = k * 1.3;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      const lfo = Math.sin(TAU * (k + 1) * (i / N) + ph) ** 2;
      out[i] += 0.018 * lfo * Math.sin(TAU * (cycles / dur) * t + ph);
    }
  }
  // 柔和“呼吸”噪声垫：使用 N 周期整数窗口，确保无缝
  const rand = rng(4021);
  let lp = 0;
  for (let i = 0; i < N; i++) {
    const n = rand() * 2 - 1;
    lp += (n - lp) * 0.025;
    const breathe = 0.5 - 0.5 * Math.cos(TAU * 3 * (i / N));
    out[i] += lp * 0.09 * breathe;
  }
  // 归一化 + 软限幅
  let peak = 0;
  for (let i = 0; i < N; i++) { out[i] = Math.tanh(out[i] * 1.5); peak = Math.max(peak, Math.abs(out[i])); }
  const g = 0.86 / peak;
  const samples = new Float64Array(N);
  for (let i = 0; i < N; i++) samples[i] = out[i] * g;
  return { samples, sampleRate: sr, dur };
}

// ============================ SFX ============================
const SFX_SR = 16000;
function make(dur, fn) {
  const n = Math.round(dur * SFX_SR);
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = fn(i / SFX_SR, i / n, dur);
  return s;
}
function finish(s, target = 0.82) {
  let p = 0;
  for (const v of s) p = Math.max(p, Math.abs(v));
  const g = p > 1e-8 ? target / p : 1;
  const edge = Math.min(Math.round(0.004 * SFX_SR), Math.floor(s.length / 4));
  for (let i = 0; i < s.length; i++) {
    let e = 1;
    if (i < edge) e = i / edge;
    if (i > s.length - edge) e = (s.length - i) / edge;
    s[i] = Math.tanh(s[i] * g * 1.08) * e * 0.96;
  }
  return s;
}
function bell(f, tau, t) {
  return Math.exp(-t / tau) * (Math.sin(TAU * f * t) + 0.28 * Math.sin(TAU * f * 2.01 * t) + 0.08 * Math.sin(TAU * f * 3.98 * t));
}

function buildSfx() {
  const out = {};
  // 1) 按钮点击：清脆短促
  out.sfx_click = finish(make(0.11, (t) => {
    const f = 900 - t * 1800;
    return (Math.sin(TAU * f * t) * 0.6 + Math.sin(TAU * 1350 * t) * 0.22) * Math.exp(-t * 62) + 0.08 * (Math.random() * 0 + 0) ;
  }));
  // 2) 建造完成：金属敲击 + 上扬确认和音
  {
    const rnd = rng(11);
    out.sfx_build = finish(make(0.62, (t) => {
      const hit = bell(392, 0.085, t) * 0.55 + bell(587.3, 0.07, t) * 0.34 + bell(784, 0.1, t + 0.001) * 0.22;
      const whoosh = (rnd() * 2 - 1) * Math.exp(-t * 13) * 0.16;
      const chord = t > 0.12 ? bell(523.25, 0.2, t - 0.12) * 0.3 + bell(783.99, 0.22, t - 0.12) * 0.2 : 0;
      return hit + whoosh + chord;
    }));
  }
  // 3) 升级：上行琶音 + 闪烁
  {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    out.sfx_upgrade = finish(make(0.5, (t) => {
      let v = 0;
      notes.forEach((f, i) => { const dt = t - i * 0.065; if (dt >= 0) v += bell(f, 0.15, dt) * (0.42 - i * 0.04); });
      return v + 0.09 * Math.sin(TAU * 1568 * t) * Math.sin(Math.PI * clamp(t / 0.5, 0, 1)) * Math.exp(-t * 3);
    }));
  }
  // 4) 点火轰鸣：低频引擎 + 带通噪声 + 渐强
  {
    const rnd = rng(77);
    let lp = 0, lp2 = 0;
    out.sfx_ignition = finish(make(1.55, (t, u, dur) => {
      const n = rnd() * 2 - 1;
      lp += (n - lp) * 0.18; lp2 += (lp - lp2) * 0.06;
      const env = Math.min(1, t / 0.22) * fade(t, dur, 0, 0.55);
      const f = 92 - 42 * (t / dur);
      const engine = Math.sin(TAU * f * t) * 0.5 + Math.sin(TAU * (f * 2.02) * t) * 0.22 + Math.sin(TAU * (f * 3.1) * t + Math.sin(TAU * 23 * t) * 0.6) * 0.12;
      const crackle = t > 0.15 && rnd() > 0.985 ? (rnd() * 2 - 1) * 0.8 : 0;
      return env * (engine * 0.55 + lp2 * 1.5 + lp * 0.5 + crackle);
    }), 0.86);
  }
  // 5) 级间分离：气动爆裂 + 两声金属扣锁
  {
    const rnd = rng(99);
    let hp = 0, prev = 0;
    out.sfx_separation = finish(make(0.56, (t) => {
      const n = rnd() * 2 - 1; hp = 0.82 * (hp + n - prev); prev = n;
      const burst = hp * Math.exp(-t * 22) * 0.42;
      const clampSound = (dt, f) => dt >= 0 ? bell(f, 0.05, dt) * 0.6 : 0;
      return burst + clampSound(t - 0.04, 180) + clampSound(t - 0.13, 240) + (t > 0.2 ? bell(1046.5, 0.16, t - 0.2) * 0.2 : 0);
    }));
  }
  // 6) 资金入账：双音金币
  out.sfx_cash = finish(make(0.4, (t) => {
    const a = bell(1318.5, 0.085, t) * 0.52;
    const b = t > 0.075 ? bell(1760, 0.16, t - 0.075) * 0.58 : 0;
    const c = t > 0.075 ? bell(2637, 0.07, t - 0.075) * 0.2 : 0;
    return a + b + c;
  }));
  // 7) 合同达成：四音上行号角
  {
    const notes = [587.33, 739.99, 880, 1174.66];
    out.sfx_contract = finish(make(0.82, (t) => {
      let v = 0;
      notes.forEach((f, i) => {
        const dt = t - i * 0.105;
        if (dt >= 0) v += (Math.sin(TAU * f * dt) + 0.3 * Math.sin(TAU * f * 2 * dt)) * Math.exp(-dt * (i === 3 ? 3.4 : 5.2)) * (0.36 + i * 0.05);
      });
      const shimmer = t > 0.32 ? Math.sin(TAU * 2349.3 * (t - 0.32)) * Math.exp(-(t - 0.32) * 6) * 0.14 : 0;
      return v + shimmer;
    }));
  }
  // 8) 着陆成功：下扫气声 + 触地闷响 + 明亮确认和弦
  {
    const rnd = rng(123);
    let lp = 0;
    out.sfx_landing = finish(make(0.8, (t) => {
      const n = rnd() * 2 - 1; lp += (n - lp) * 0.07;
      const desc = lp * Math.exp(-t * 7) * (t < 0.28 ? 0.5 : 0);
      const thump = t > 0.16 ? Math.sin(TAU * (74 - 28 * Math.min(1, (t - 0.16) * 4)) * (t - 0.16)) * Math.exp(-(t - 0.16) * 16) * 0.65 : 0;
      const ch = t > 0.26 ? (bell(392, 0.28, t - 0.26) * 0.42 + bell(587.33, 0.3, t - 0.26) * 0.3 + bell(783.99, 0.26, t - 0.26) * 0.24) : 0;
      return desc + thump + ch;
    }), 0.85);
  }
  // 9) 操作失败：短促下行双音提示
  out.sfx_error = finish(make(0.36, (t) => {
    let v = 0;
    if (t < 0.13) v += (Math.sin(TAU * 415.3 * t) + 0.28 * Math.sin(TAU * 830.6 * t)) * Math.sin(Math.PI * Math.min(1, t / 0.13)) * 0.55;
    if (t > 0.15) { const d = t - 0.15; v += (Math.sin(TAU * 293.66 * d) + 0.22 * Math.sin(TAU * 587.3 * d)) * Math.exp(-d * 13) * 0.62; }
    return v;
  }), 0.8);
  // 10) 发射失利：低频告警脉冲 + 下坠遥测音
  out.sfx_accident = finish(make(0.68, (t) => {
    const pulse = (t < 0.16 || (t > 0.24 && t < 0.40) || (t > 0.48 && t < 0.62)) ? 1 : 0;
    const alarm = (Math.sin(TAU * 196 * t) * 0.55 + Math.sin(TAU * 277.2 * t) * 0.22) * pulse * Math.exp(-(t % 0.24) * 4);
    const sweep = Math.sin(TAU * (520 - 330 * Math.min(1, t / 0.66)) * t) * Math.exp(-t * 3.2) * 0.3;
    const n = rng(88); const grain = (n() * 2 - 1) * Math.exp(-t * 16) * 0.28;
    return alarm + sweep + grain;
  }), 0.85);
  return out;
}

// ============================ 写入与预算校验 ============================
const report = [];
const bgm = buildBgm();
const bgmBuf = writeWav('bgm_orbital_dawn.wav', bgm.samples, bgm.sampleRate);
await writeFile(path.join(outDir, 'bgm_orbital_dawn.wav'), bgmBuf.buf);
report.push({ name: 'bgm_orbital_dawn.wav', bytes: bgmBuf.buf.length, dur: bgm.dur, sr: bgm.sampleRate, peak: bgmBuf.peak });
const sfx = buildSfx();
let total = bgmBuf.buf.length;
for (const [name, samples] of Object.entries(sfx)) {
  const w = writeWav(`${name}.wav`, samples, SFX_SR);
  await writeFile(path.join(outDir, `${name}.wav`), w.buf);
  total += w.buf.length;
  report.push({ name: `${name}.wav`, bytes: w.buf.length, dur: samples.length / SFX_SR, sr: SFX_SR, peak: w.peak });
}
console.log('[audio] generated files:');
for (const r of report) console.log(`  ${r.name.padEnd(24)} ${String(r.bytes).padStart(7)} B  ${r.dur.toFixed(2)}s  ${r.sr}Hz  peak=${r.peak.toFixed(3)}`);
const bgmBytes = bgmBuf.buf.length;
console.log(`[audio] BGM=${(bgmBytes / 1024).toFixed(1)} KB (<=450 KB), TOTAL=${(total / 1024).toFixed(1)} KB (<=650 KB), files=${report.length}`);
if (bgmBytes > 450 * 1024) throw new Error(`BGM 超过 450 KB: ${bgmBytes}`);
if (total > 650 * 1024) throw new Error(`音频总体积超过 650 KB: ${total}`);
