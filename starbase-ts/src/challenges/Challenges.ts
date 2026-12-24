import { ROCKETS } from '../config/rockets';
import type { RocketId } from '../core/types';
import type { GameSimulation } from '../core/GameSimulation';
import {
  clamp, lerp, drawRoundRect, drawText, drawLine, drawCircle, drawArc, hexA, formatCompact,
} from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { drawIcon } from '../ui/Icons';

// ============================================================================
// V4.0 「一指直觉」 · 模拟发射（一指抛级） + 模拟回收（一指反推着陆）
// 纯逻辑与渲染同文件；所有物理/判定为可单测的纯函数，管理器只负责发奖与音效。
// ============================================================================

export type ChallengeMode = 'flight' | 'landing';

/** 发射抛级判定窗口（ring 为剩余燃料环比例，从 1 收缩到 0）。 */
/**
 * V4.2 终极封版：判定窗口整体移到燃料末端（Space Frontier 式极爽递增倍率）。
 *   ring > 0.88          → ignored（开局前约 0.25s 防误触，点了不炸也不算数）
 *   0.30 < ring <= 0.88  → good（×1.15，偏早抛级，不爆炸，正常进入下一级）
 *   0.16 < ring <= 0.30  → great（×1.5，亮绿 + 激波）
 *   0.05 <= ring <= 0.16 → perfect（×2.0，亮金 + 40ms 顿帧 + 激波 + medium 震动）
 *   ring < 0.05 / 超时   → RUD（燃料烧穿过载，烟花解体 + 保底科研点）
 */
export const FLIGHT_WINDOWS = {
  IGNORE_MAX: 0.88, GOOD_MAX: 0.30, PERFECT_MAX: 0.16, PERFECT_MIN: 0.05,
} as const;
export const FLIGHT_BASE_DURATION = 2.35;
export const FLIGHT_FAST_DURATION = 1.75;
export const FLIGHT_IGNITE_SEC = 0.6;
/** GOOD（偏早抛级）倍率。 */
export const FLIGHT_GOOD_MULT = 1.15;

/**
 * 回收物理与判定参数（m / s）。
 * 手感调校说明：从 2400m / -95m/s 出发，若净减速只有 +20 左右，燃料总冲量不足以在触地前把
 * 下降率压进安全窗（实测必然以 >120m/s 砸毁）。这里把反推净加速度定为 +48（THRUST 62 + GRAVITY -14），
 * 燃料消耗 0.10/s（满箱可连续点火 10s，一次标准回收约耗 0.45–0.65），侧风 0.18/s
 * （全程不修正的漂移约 44m：仍在甲板内、但拿不到 S，需要主动左右对准）。
 */
export const LANDING = {
  START_ALT: 2400,
  START_VY: -95,
  GRAVITY: -14,
  THRUST: 62,
  FUEL_RATE: 0.1,
  WIND: 0.18,
  SAFE_SPEED: 14,
  PERFECT_SPEED: 6,
  A_SPEED: 10,
  BULLSEYE_M: 22,
  A_OFFSET_M: 40,
  DECK_HALF_M: 60,
  MAX_OFFSET_M: 160,
  MAX_VX: 24,
  STEER_GAIN: 0.05,
  PX_PER_M: 3.2,
  LEGS_ALT: 220,
  SLOWMO_SEC: 0.7,
} as const;

export interface FlightResult {
  success: boolean;
  grade: string;
  altitudeKm: number;
  science: number;
  cash: number;
  rep: number;
}

export interface FlightDebris {
  rocketId: RocketId;
  t: number;
  dir: number;
}

export interface FlightShock {
  kind: 'perfect' | 'great' | 'rud';
  t: number;
}

export interface FlightState {
  rocketId: RocketId;
  phase: 'ignite' | 'burn' | 'result';
  stageIndex: number;
  stages: number;
  ring: number;
  combo: number;
  mult: number;
  altitudeKm: number;
  result: FlightResult | null;
  // —— 内部计时与表现状态 ——
  maxAltKm: number;
  time: number;
  phaseTime: number;
  stageTime: number;
  stageDuration: number;
  perfectCount: number;
  greatCount: number;
  goodCount: number;
  score: number;
  hitStop: number;
  flashT: number;
  shakeT: number;
  explodeT: number;
  /** 爆炸特写停留：>0 时结果卡延后揭晓，让玩家先看清火球/烟花。 */
  resultDelay: number;
  popup: { text: string; kind: 'perfect' | 'great' | 'good' | 'rud'; t: number } | null;
  shock: FlightShock[];
  debris: FlightDebris[];
  tapped: boolean;
  rewarded: boolean;
  ignitionFired: boolean;
}

export function flightStageCount(rocketId: RocketId): number {
  const tier = ROCKETS[rocketId].tier;
  return tier <= 2 ? 2 : tier <= 5 ? 3 : 4;
}

export function flightStageDuration(stages: number, stageIndex: number): number {
  if (stages <= 1) return FLIGHT_FAST_DURATION;
  return lerp(FLIGHT_BASE_DURATION, FLIGHT_FAST_DURATION, clamp(stageIndex / (stages - 1), 0, 1));
}

export function createFlightState(rocketId: RocketId): FlightState {
  const rocket = ROCKETS[rocketId];
  const stages = flightStageCount(rocketId);
  return {
    rocketId, phase: 'ignite', stageIndex: 0, stages, ring: 1, combo: 0, mult: 1, altitudeKm: 0, result: null,
    maxAltKm: Math.max(1, rocket.maxAltitudeKm), time: 0, phaseTime: 0, stageTime: 0,
    stageDuration: flightStageDuration(stages, 0), perfectCount: 0, greatCount: 0, goodCount: 0, score: 0,
    hitStop: 0, flashT: 0, shakeT: 0, explodeT: -1, resultDelay: 0, popup: null, shock: [], debris: [],
    tapped: false, rewarded: false, ignitionFired: false,
  };
}

export type FlightTap = 'perfect' | 'great' | 'good' | 'ignored' | 'rud';

/** 纯判定：当前 ring 处于哪个区。 */
export function judgeFlightTap(s: FlightState): FlightTap {
  if (s.phase !== 'burn' || s.hitStop > 0) return 'ignored';
  const r = s.ring;
  // 开局防误触：燃料还剩很多时（开局约 0.25s）点了不算，也不炸。
  if (r > FLIGHT_WINDOWS.IGNORE_MAX) return 'ignored';
  // 偏早抛级：不爆炸，判 GOOD（×1.15），新手第一把就能顺利过关。
  if (r > FLIGHT_WINDOWS.GOOD_MAX) return 'good';
  // 绿区：GREAT（×1.5）。
  if (r > FLIGHT_WINDOWS.PERFECT_MAX) return 'great';
  // 末端极限金区：PERFECT（×2.0）。
  if (r >= FLIGHT_WINDOWS.PERFECT_MIN) return 'perfect';
  // 燃料烧穿过载：RUD。
  return 'rud';
}

/** 纯推进：点火倒计时 → 燃料环收缩 → 超时 ring 归零（由管理器判 RUD）。 */
export function stepFlight(s: FlightState, dt: number): void {
  if (dt <= 0) return;
  s.time += dt;
  s.flashT = Math.max(0, s.flashT - dt);
  s.shakeT = Math.max(0, s.shakeT - dt);
  if (s.explodeT >= 0) s.explodeT += dt;
  if (s.resultDelay > 0) s.resultDelay = Math.max(0, s.resultDelay - dt);
  if (s.popup) {
    s.popup.t += dt;
    if (s.popup.t > 2.4) s.popup = null;
  }
  for (const sh of s.shock) sh.t += dt;
  if (s.shock.length && s.shock[0].t > 1.2) s.shock = s.shock.filter((sh) => sh.t <= 1.2);
  for (const d of s.debris) d.t += dt;
  if (s.debris.length && s.debris[0].t > 2.6) s.debris = s.debris.filter((d) => d.t <= 2.6);
  if (s.phase === 'result') return;

  if (s.phase === 'ignite') {
    s.phaseTime += dt;
    const lift = clamp(s.phaseTime / FLIGHT_IGNITE_SEC, 0, 1);
    const igniteTarget = s.maxAltKm * 0.004 * lift * lift;
    s.altitudeKm = Math.max(s.altitudeKm, igniteTarget);
    if (s.phaseTime >= FLIGHT_IGNITE_SEC) {
      s.phase = 'burn';
      s.phaseTime = 0;
      s.stageTime = 0;
      s.ring = 1;
      s.stageDuration = flightStageDuration(s.stages, s.stageIndex);
    }
    return;
  }

  // hit-stop：完美命中后短暂冻结燃料环收缩
  if (s.hitStop > 0) {
    s.hitStop = Math.max(0, s.hitStop - dt);
    return;
  }
  s.stageTime += dt;
  s.ring = Math.max(0, 1 - s.stageTime / s.stageDuration);
  const stageFrac = clamp(s.stageTime / s.stageDuration, 0, 1);
  const target = s.maxAltKm * 0.92 * ((s.stageIndex + stageFrac * 0.86) / s.stages);
  if (s.altitudeKm < target) s.altitudeKm = Math.min(target, lerp(s.altitudeKm, target, clamp(dt * 3.2, 0, 1)));
}

/** 纯命中处理：累加倍率/连击、生成特效状态、切到下一子级；返回是否全部抛完。 */
export function applyFlightHit(s: FlightState, kind: 'perfect' | 'great' | 'good'): 'next' | 'complete' {
  s.tapped = true;
  const factor = kind === 'perfect' ? 2 : kind === 'great' ? 1.5 : FLIGHT_GOOD_MULT;
  if (kind === 'perfect') {
    s.perfectCount += 1;
    s.hitStop = 0.04;
    s.flashT = 0.22;
    s.shakeT = 0.34;
    s.popup = { text: 'PERFECT ×2.0!', kind: 'perfect', t: 0 };
  } else if (kind === 'great') {
    s.greatCount += 1;
    s.shakeT = 0.24;
    s.popup = { text: 'GREAT ×1.5!', kind: 'great', t: 0 };
  } else {
    // GOOD：偏早抛级，不炸、不掉链子，青白色提示 + 轻抖动。
    s.goodCount += 1;
    s.shakeT = 0.14;
    s.popup = { text: `GOOD ×${FLIGHT_GOOD_MULT.toFixed(2)}`, kind: 'good', t: 0 };
  }
  s.combo += 1;
  s.mult *= factor;
  s.score += Math.round(1000 * factor * s.mult);
  // 激波只给 GREAT / PERFECT；GOOD 走轻提示，不喧宾夺主。
  if (kind !== 'good') s.shock.push({ kind, t: 0 });
  s.stageIndex += 1;
  if (s.stageIndex >= s.stages) return 'complete';
  s.ring = 1;
  s.stageTime = 0;
  s.stageDuration = flightStageDuration(s.stages, s.stageIndex);
  s.debris.push({ rocketId: s.rocketId, t: 0, dir: s.stageIndex % 2 === 1 ? 1 : -1 });
  return 'next';
}

// ============================================================================
// 模拟回收（一指反推着陆）
// ============================================================================

export interface LandingResult {
  success: boolean;
  grade: string;
  touchdownSpeed: number;
  science?: number;
  cash?: number;
  rep?: number;
  offset?: number;
}

export interface LandingParticle {
  x: number; y: number; vx: number; vy: number; size: number; life: number; maxLife: number;
  color: string; kind: 'gold' | 'fire' | 'smoke';
}

export interface LandingState {
  rocketId: RocketId;
  phase: 'descent' | 'result';
  altitude: number;
  vy: number;
  throttleOn: boolean;
  propellant: number;
  offset: number;
  vx: number;
  grade: string | null;
  touchdownSpeed: number;
  result: LandingResult | null;
  // —— 内部状态 ——
  time: number;
  slowMoT: number;
  impactT: number;
  hasTouched: boolean;
  engineOn: boolean;
  touchdownOffset: number;
  particles: LandingParticle[];
  rewarded: boolean;
}

export function createLandingState(rocketId: RocketId = 'T3'): LandingState {
  return {
    rocketId, phase: 'descent', altitude: LANDING.START_ALT, vy: LANDING.START_VY, throttleOn: false,
    propellant: 1, offset: 0, vx: 0, grade: null, touchdownSpeed: 0, result: null,
    time: 0, slowMoT: 0, impactT: -1, hasTouched: false, engineOn: false, touchdownOffset: 0,
    particles: [], rewarded: false,
  };
}

/** 预估剩余下落时间（s）：按关闭油门后的弹道下坠估算，避免按住时读数来回跳变。 */
export function landingRemainingTime(s: LandingState): number {
  const alt = Math.max(0, s.altitude);
  if (alt <= 1e-6) return 0;
  const g = LANDING.GRAVITY;
  const disc = s.vy * s.vy - 2 * g * alt;
  const t = (-s.vy - Math.sqrt(Math.max(0, disc))) / g;
  if (t > 0 && Number.isFinite(t)) return t;
  return Math.max(0.2, alt / Math.max(20, -s.vy));
}

/** 预测落点横向偏移（m，0 = 驳船靶心）。 */
export function predictedLandingOffset(s: LandingState): number {
  return clamp(s.offset + s.vx * landingRemainingTime(s), -200, 200);
}

export function landingGrade(touchdownSpeed: number, offset: number): 'S' | 'A' | 'B' | 'F' {
  const speed = Math.abs(touchdownSpeed);
  const off = Math.abs(offset);
  if (speed > LANDING.SAFE_SPEED || off > LANDING.DECK_HALF_M) return 'F';
  if (speed <= LANDING.PERFECT_SPEED && off <= LANDING.BULLSEYE_M) return 'S';
  if (speed <= LANDING.A_SPEED && off <= LANDING.A_OFFSET_M) return 'A';
  return 'B';
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 纯动力学：竖直运动 + 侧风 + 推进剂消耗 + 触地判定（不发奖）。 */
export function stepLanding(s: LandingState, dt: number): void {
  if (dt <= 0) return;
  s.time += dt;
  if (s.phase === 'result') {
    if (s.slowMoT > 0) s.slowMoT = Math.max(0, s.slowMoT - dt);
    if (s.impactT >= 0) s.impactT += dt;
    updateLandingParticles(s, dt * (s.slowMoT > 0 ? 0.3 : 1));
    return;
  }
  const burn = s.throttleOn && s.propellant > 0;
  s.engineOn = burn;
  if (burn) {
    s.propellant = Math.max(0, s.propellant - LANDING.FUEL_RATE * dt);
    s.vy += (LANDING.GRAVITY + LANDING.THRUST) * dt;
  } else {
    s.vy += LANDING.GRAVITY * dt;
  }
  s.vx = clamp(s.vx + LANDING.WIND * dt, -LANDING.MAX_VX, LANDING.MAX_VX);
  s.offset = clamp(s.offset + s.vx * dt, -LANDING.MAX_OFFSET_M, LANDING.MAX_OFFSET_M);
  s.altitude += s.vy * dt;
  if (s.altitude <= 0) {
    s.altitude = 0;
    s.touchdownSpeed = Math.abs(s.vy);
    s.touchdownOffset = s.offset;
    s.grade = landingGrade(s.touchdownSpeed, s.touchdownOffset);
    s.phase = 'result';
    s.throttleOn = false;
    s.engineOn = false;
    s.impactT = 0;
    s.slowMoT = s.grade === 'F' ? 0 : LANDING.SLOWMO_SEC;
    spawnLandingParticles(s, s.grade !== 'F');
  }
}

function updateLandingParticles(s: LandingState, dt: number): void {
  if (!s.particles.length) return;
  for (const p of s.particles) {
    const g = p.kind === 'gold' ? 1350 : p.kind === 'fire' ? 360 : -70;
    p.vy += g * dt;
    p.vx *= Math.max(0, 1 - (p.kind === 'smoke' ? 0.45 : 0.7) * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  s.particles = s.particles.filter((p) => p.life > 0);
}

function spawnLandingParticles(s: LandingState, success: boolean): void {
  const rnd = mulberry(success ? 0x51a7c0de : 0xbadc0de);
  s.particles = [];
  if (success) {
    const colors = ['#FFE066', '#FFD23F', '#FFF2B0', '#FFB347', '#FFFFFF'];
    for (let i = 0; i < 110; i++) {
      const ang = -Math.PI * (0.12 + rnd() * 0.76);
      const spd = 520 + rnd() * 860;
      const life = 1.1 + rnd() * 1.0;
      s.particles.push({
        x: 540 + (rnd() - 0.5) * 180, y: 0,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        size: 6 + rnd() * 11, life, maxLife: life, color: colors[i % colors.length], kind: 'gold',
      });
    }
  } else {
    const fireCols = ['#FFF3C4', '#FFD166', '#FF9F43', '#FF6B3D', '#FF4D4D'];
    for (let i = 0; i < 84; i++) {
      const ang = -Math.PI * (0.05 + rnd() * 0.9);
      const spd = 180 + rnd() * 620;
      const life = 0.5 + rnd() * 0.75;
      s.particles.push({
        x: 540 + (rnd() - 0.5) * 120, y: 0,
        vx: Math.cos(ang) * spd * (rnd() < 0.5 ? -1 : 1), vy: Math.sin(ang) * spd,
        size: 16 + rnd() * 26, life, maxLife: life, color: fireCols[i % fireCols.length], kind: 'fire',
      });
    }
    for (let i = 0; i < 26; i++) {
      const life = 1.4 + rnd() * 1.4;
      s.particles.push({
        x: 540 + (rnd() - 0.5) * 180, y: 0, vx: (rnd() - 0.5) * 150, vy: -90 - rnd() * 190,
        size: 38 + rnd() * 54, life, maxLife: life, color: '#5B6577', kind: 'smoke',
      });
    }
  }
}

// ============================================================================
// 管理器
// ============================================================================

export interface ChallengeHost {
  sim: GameSimulation;
  sfx(name: string): void;
  haptic(level: 'light' | 'medium' | 'heavy'): void;
  toast(text: string, color?: string): void;
  saveSoon(): void;
  exitChallenge(): void;
}

interface Hit { id: string; x: number; y: number; w: number; h: number; }

function easeOut(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function signed(n: number, digits = 1): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;
}

export class ChallengeManager {
  mode: ChallengeMode | null = null;
  flight: FlightState | null = null;
  landing: LandingState | null = null;
  private hits: Hit[] = [];
  private pressed: string | null = null;
  private host: ChallengeHost | null = null;
  private dragX = 0;
  private dragging = false;

  start(mode: ChallengeMode, host: ChallengeHost): void {
    this.host = host;
    this.mode = mode;
    this.hits = [];
    this.pressed = null;
    this.dragX = 0;
    this.dragging = false;
    if (mode === 'flight') {
      this.flight = createFlightState(host.sim.state.activeRocket);
      this.landing = null;
    } else {
      this.flight = null;
      this.landing = createLandingState('T3');
    }
  }

  stop(): void {
    this.mode = null;
    this.flight = null;
    this.landing = null;
    this.hits = [];
    this.pressed = null;
    this.dragging = false;
  }

  /** 自动化验收与调试读取的只读快照。 */
  snapshot(): Record<string, unknown> {
    const f = this.flight;
    const l = this.landing;
    return {
      mode: this.mode,
      hits: this.hits.map((h) => ({ ...h })),
      flight: f ? {
        rocketId: f.rocketId, phase: f.phase, ring: +f.ring.toFixed(4), stageIndex: f.stageIndex,
        stages: f.stages, combo: f.combo, mult: +f.mult.toFixed(3), altitudeKm: +f.altitudeKm.toFixed(2),
        maxAltKm: f.maxAltKm, perfectCount: f.perfectCount, greatCount: f.greatCount, tapped: f.tapped,
        hitStop: +f.hitStop.toFixed(3), time: +f.time.toFixed(3),
        result: f.result ? { ...f.result } : null,
      } : null,
      landing: l ? {
        rocketId: l.rocketId, phase: l.phase, altitude: +l.altitude.toFixed(2), vy: +l.vy.toFixed(2),
        throttleOn: l.throttleOn, propellant: +l.propellant.toFixed(4), offset: +l.offset.toFixed(2),
        vx: +l.vx.toFixed(3), grade: l.grade, touchdownSpeed: +l.touchdownSpeed.toFixed(2),
        touchdownOffset: +l.touchdownOffset.toFixed(2), predictedOffset: +predictedLandingOffset(l).toFixed(2),
        engineOn: l.engineOn, time: +l.time.toFixed(3),
        result: l.result ? { ...l.result } : null,
      } : null,
    };
  }

  update(dt: number): void {
    const host = this.host;
    if (!host || dt <= 0 || !this.mode) return;
    if (this.mode === 'flight' && this.flight) {
      const s = this.flight;
      const was = s.phase;
      stepFlight(s, dt);
      if (was === 'ignite' && s.phase === 'burn') {
        host.sfx('ignition');
        if (!s.ignitionFired) { s.ignitionFired = true; host.haptic('light'); }
      }
      if (s.phase === 'burn' && s.ring <= 0) this.rudFlight(s, 'timeout');
      return;
    }
    if (this.mode === 'landing' && this.landing) {
      const s = this.landing;
      stepLanding(s, dt);
      if (s.phase === 'result' && !s.result) this.finishLanding(s);
    }
  }

  pointerDown(x: number, y: number): void {
    const host = this.host;
    if (!host) return;
    const hit = this.hitAt(x, y);
    if (hit) {
      this.pressed = hit.id;
      host.sfx('click');
      this.activate(hit.id);
      return;
    }
    if (this.mode === 'flight' && this.flight) {
      const s = this.flight;
      if (s.phase !== 'burn') return;
      const tap = judgeFlightTap(s);
      if (tap === 'ignored') return;
      s.tapped = true;
      if (tap === 'rud') { this.rudFlight(s, 'overload'); return; }
      const res = applyFlightHit(s, tap);
      host.sfx('separation');
      if (tap === 'perfect') host.haptic('medium');
      if (res === 'complete') this.finishFlightSuccess(s);
      return;
    }
    if (this.mode === 'landing' && this.landing) {
      const s = this.landing;
      if (s.phase !== 'descent') return;
      s.throttleOn = true;
      s.hasTouched = true;
      this.dragX = x;
      this.dragging = true;
    }
  }

  pointerMove(x: number, y: number): void {
    void y;
    if (this.mode !== 'landing' || !this.landing) return;
    const s = this.landing;
    if (s.phase !== 'descent' || !s.throttleOn) { this.dragX = x; return; }
    const dx = x - this.dragX;
    this.dragX = x;
    if (dx !== 0) {
      s.vx = clamp(s.vx + dx * LANDING.STEER_GAIN, -LANDING.MAX_VX, LANDING.MAX_VX);
      s.hasTouched = true;
    }
  }

  pointerUp(x?: number, y?: number): void {
    this.pressed = null;
    if (this.mode === 'landing' && this.landing) {
      if (x !== undefined && y !== undefined) this.pointerMove(x, y);
      this.landing.throttleOn = false;
    }
    this.dragging = false;
  }

  invokeButton(id: string): void {
    const host = this.host;
    if (!host || !this.mode) return;
    if (id !== 'challenge:exit' && id !== 'challenge:retry' && !this.hits.some((h) => h.id === id)) return;
    this.pressed = id;
    host.sfx('click');
    this.activate(id);
    this.pressed = null;
  }

  private hitAt(x: number, y: number): Hit | undefined {
    return [...this.hits].reverse().find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
  }

  private activate(id: string): void {
    const host = this.host;
    if (!host) return;
    if (id === 'challenge:exit') { host.exitChallenge(); return; }
    if (id === 'challenge:retry') {
      if (!this.mode) return;
      this.start(this.mode, host);
      return;
    }
  }

  // ---------------------------- 结算（每局仅一次） ----------------------------

  private rudFlight(s: FlightState, reason: 'overload' | 'timeout'): void {
    const host = this.host;
    if (!host || s.result) return;
    s.tapped = true;
    s.phase = 'result';
    s.ring = reason === 'timeout' ? 0 : s.ring;
    s.explodeT = 0;
    s.resultDelay = reason === 'timeout' ? 0.85 : 0.7;
    s.shakeT = 0.8;
    s.flashT = 0.3;
    s.popup = { text: 'RUD', kind: 'rud', t: 0 };
    s.shock.push({ kind: 'rud', t: 0 });
    const altitudeKm = +Math.max(0, Math.min(s.maxAltKm, s.altitudeKm)).toFixed(2);
    const science = 8 + Math.min(7, s.stageIndex * 2 + (reason === 'overload' ? 1 : 0));
    const r = host.sim.applyFlightResult({ altitudeKm, science, cash: 0, rep: 0 });
    const rewards = r.rewards ?? { cash: 0, science, rep: 0 };
    s.result = { success: false, grade: 'F', altitudeKm, science: rewards.science, cash: rewards.cash, rep: rewards.rep };
    s.rewarded = true;
    host.sfx('accident');
    host.haptic('heavy');
    host.saveSoon();
  }

  private finishFlightSuccess(s: FlightState): void {
    const host = this.host;
    if (!host || s.result) return;
    const r = ROCKETS[s.rocketId];
    const avgW = (2 * s.perfectCount + 1.5 * s.greatCount + FLIGHT_GOOD_MULT * s.goodCount) / (2 * s.stages);
    const grade: 'S' | 'A' | 'B' = s.perfectCount === s.stages ? 'S' : s.perfectCount >= Math.ceil(s.stages / 2) ? 'A' : 'B';
    const gradeMult = grade === 'S' ? 1.25 : grade === 'A' ? 1.05 : 0.85;
    const altitudeKm = +Math.max(0.2, s.maxAltKm * (0.7 + 0.3 * avgW)).toFixed(1);
    s.phase = 'result';
    s.altitudeKm = altitudeKm;
    const progress = clamp(altitudeKm / s.maxAltKm, 0, 1);
    const science = Math.max(1, Math.round((r.baseScience * 1.5 + 6 + r.tier * 3) * (0.6 + 0.8 * progress) * gradeMult));
    const cash = Math.max(1, Math.round(r.baseRevenue * 0.22 * (0.5 + progress) * gradeMult));
    const rep = Math.max(1, Math.round((r.baseRep * 1.4 + 2 + r.tier) * (0.55 + progress) * gradeMult));
    const res = host.sim.applyFlightResult({ altitudeKm, science, cash, rep, grade });
    const rw = res.rewards ?? { cash, science, rep };
    s.result = { success: true, grade, altitudeKm, science: rw.science, cash: rw.cash, rep: rw.rep };
    s.rewarded = true;
    host.sfx(grade === 'S' || grade === 'A' ? 'contract' : 'cash');
    host.saveSoon();
  }

  private finishLanding(s: LandingState): void {
    const host = this.host;
    if (!host || s.result) return;
    const grade = s.grade ?? 'F';
    const success = grade !== 'F';
    const td = +Math.abs(s.vy).toFixed(2);
    const off = +s.touchdownOffset.toFixed(2);
    s.touchdownSpeed = td;
    s.touchdownOffset = off;
    s.throttleOn = false;
    s.engineOn = false;
    let rewards: { cash?: number; science?: number; rep?: number } = {};
    const r = host.sim.applyLandingResult({ grade: success ? (grade as 'S' | 'A' | 'B') : 'C', touchdownSpeed: td });
    if (r.ok && r.rewards) {
      rewards = r.rewards;
    } else {
      // 未建成 ASDS 时的兜底：仍然发放保底科研（失败固定 8）
      const fbScience = success ? Math.max(8, Math.round(36 * (grade === 'S' ? 1.5 : grade === 'A' ? 1.2 : 0.9))) : 8;
      const fr = host.sim.applyFlightResult({ altitudeKm: 0, science: fbScience, cash: 0, rep: 0 });
      rewards = fr.rewards ?? { cash: 0, science: fbScience, rep: 0 };
    }
    s.result = { success, grade, touchdownSpeed: td, science: rewards.science, cash: rewards.cash, rep: rewards.rep, offset: off };
    s.rewarded = true;
    host.sfx(success ? 'landing' : 'accident');
    host.haptic(success ? 'medium' : 'heavy');
    host.saveSoon();
  }

  // ------------------------------- 渲染入口 -------------------------------

  render(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    this.hits = [];
    if (!this.mode) return;
    ctx.save();
    ctx.fillStyle = '#030812';
    ctx.fillRect(0, 0, W, H);
    if (this.mode === 'flight' && this.flight) this.renderFlight(ctx, W, H, safeTop, safeBottom, time);
    else if (this.mode === 'landing' && this.landing) this.renderLanding(ctx, W, H, safeTop, safeBottom, time);
    ctx.restore();
  }

  private drawExit(ctx: CanvasRenderingContext2D, W: number, safeTop: number): void {
    const x = W - 148;
    const y = safeTop + 32;
    const size = 76;
    this.hits.push({ id: 'challenge:exit', x, y, w: size, h: size });
    const down = this.pressed === 'challenge:exit';
    drawRoundRect(ctx, x, y + (down ? 3 : 0), size, size, {
      radius: 22, fill: 'rgba(8,22,40,0.72)', stroke: hexA('#9AE8FF', 0.55), lw: 2.2,
    });
    drawIcon(ctx, 'close', x + size / 2, y + size / 2 + (down ? 3 : 0), 34, '#DDF4FF', 2.8);
  }

  private drawActionButton(
    ctx: CanvasRenderingContext2D, id: string, label: string, x: number, y: number, w: number, h: number,
    style: 'primary' | 'secondary' | 'danger', cx: number, baseY: number,
  ): void {
    this.hits.push({ id, x, y, w, h });
    const down = this.pressed === id;
    const palette = style === 'primary'
      ? { fill: '#F2B84B', stroke: '#FFE3A6', text: '#102033' }
      : style === 'danger'
        ? { fill: '#8A2F3A', stroke: '#FF9CA8', text: '#FFF1F2' }
        : { fill: '#10283F', stroke: '#3B86B8', text: '#DDF4FF' };
    const dy = down ? 4 : 0;
    drawRoundRect(ctx, x, y + dy, w, h, {
      radius: Math.min(28, h / 2), fill: palette.fill, stroke: palette.stroke, lw: 2.6,
      shadowColor: 'rgba(0,0,0,0.4)', shadowBlur: 14, shadowY: 6,
    });
    drawText(ctx, label, cx, baseY + dy, { size: 40, weight: 900, color: palette.text, align: 'center', maxWidth: w - 30, minSize: 28 });
  }

  // ============================ 小游戏 1：模拟发射 ============================

  private renderFlight(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    const s = this.flight!;
    const altFrac = clamp(s.altitudeKm / Math.max(1, s.maxAltKm), 0, 1);
    const flying = s.phase !== 'result' || s.result?.success === true;
    const speed = s.phase === 'ignite' ? 0.1 + 0.1 * clamp(s.phaseTime / FLIGHT_IGNITE_SEC, 0, 1)
      : s.phase === 'burn' ? 0.35 + 0.65 * Math.min(1, altFrac * 6 + s.stageIndex * 0.18) : 0.6;
    const atmo = s.phase === 'ignite' ? 1 : clamp(1 - altFrac * 5.5, 0, 1);

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#010208');
    bg.addColorStop(0.5, '#040A18');
    bg.addColorStop(1, '#08142A');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 大气色带：起飞阶段底部蓝白，随高度上升迅速褪为深空
    if (atmo > 0.01) {
      const ag = ctx.createLinearGradient(0, H * 0.42, 0, H);
      ag.addColorStop(0, 'rgba(40,110,220,0)');
      ag.addColorStop(0.62, `rgba(52,132,236,${(0.34 * atmo).toFixed(3)})`);
      ag.addColorStop(1, `rgba(140,200,255,${(0.5 * atmo).toFixed(3)})`);
      ctx.fillStyle = ag;
      ctx.fillRect(0, H * 0.42, W, H * 0.58);
    }

    // 抖动镜头（只在猛烈点火/命中/RUD 时）
    const shakeAmp = s.shakeT > 0 ? 30 * Math.min(1, s.shakeT * 2.4) : (s.phase === 'burn' ? 2.2 : 0);
    const shx = Math.sin(time * 93) * shakeAmp + Math.sin(time * 57 + 1.3) * shakeAmp * 0.55;
    const shy = Math.cos(time * 81) * shakeAmp * 0.7;

    ctx.save();
    ctx.translate(shx, shy);

    // 星空：随速度向下加速流动
    this.drawFlightStars(ctx, W, H, time, speed, s.phase === 'burn' || (s.phase === 'ignite' && s.phaseTime > 0.42));
    if (s.phase === 'burn' || (s.phase === 'result' && s.result?.success)) this.drawSpeedLines(ctx, W, H, time, speed);
    if (s.phase === 'ignite' && s.phaseTime > 0.42) this.drawSpeedLines(ctx, W, H, time, 0.25 * s.phaseTime / FLIGHT_IGNITE_SEC);

    const centerX = W / 2;
    const ringCy = H * 0.47;
    const ringR = 226;
    const rocketH = 400 - Math.min(s.stageIndex, 3) * 26;
    const baseY = ringCy + rocketH * 0.5;

    // 正在燃烧的箭体
    if (flying && s.phase !== 'ignite') {
      // 发动机尾焰底部辉光
      const glowR = 150 + 24 * Math.sin(time * 41);
      const eg = ctx.createRadialGradient(centerX, baseY + 40, 10, centerX, baseY + 40, glowR);
      eg.addColorStop(0, s.stageIndex > 0 ? 'rgba(160,224,255,0.55)' : 'rgba(255,196,92,0.55)');
      eg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(centerX - glowR, baseY - 60, glowR * 2, glowR * 2 + 130);
    }
    if (flying) {
      const flame = s.phase === 'ignite' ? 0.16 * clamp(s.phaseTime / FLIGHT_IGNITE_SEC, 0, 1) : (s.phase === 'result' ? 0.85 : 1);
      drawRocketArt(ctx, s.rocketId, centerX, baseY, rocketH, time, {
        flame: s.stageIndex > 0 ? flame * 0.9 : flame,
        stageSeparated: s.stageIndex > 0,
      });
    }

    // 已脱落子级：翻滚向后下方飞出
    for (const d of s.debris) {
      const t = d.t;
      if (t > 2.4) continue;
      const alpha = clamp(1 - (t - 1.3) / 1.1, 0, 1);
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(centerX + d.dir * (t * 250 + t * t * 230), baseY + t * t * 560 + t * 70);
      ctx.rotate(d.dir * (t * 2.1 + t * t * 1.5));
      drawRocketArt(ctx, d.rocketId, 0, 0, 240, time + t * 2.6, { boosterOnly: true, flame: 0 });
      ctx.restore();
    }

    // 燃料能量环（仅飞行中）
    if (s.phase !== 'result') {
      const burning = s.phase === 'burn';
      const inPerfect = burning && s.ring >= FLIGHT_WINDOWS.PERFECT_MIN && s.ring <= FLIGHT_WINDOWS.PERFECT_MAX;
      const inGreat = burning && s.ring > FLIGHT_WINDOWS.PERFECT_MAX && s.ring <= FLIGHT_WINDOWS.GOOD_MAX;
      const inGood = burning && s.ring > FLIGHT_WINDOWS.GOOD_MAX && s.ring <= FLIGHT_WINDOWS.IGNORE_MAX;
      const inDanger = burning && s.ring < FLIGHT_WINDOWS.PERFECT_MIN;
      // 末端加速脉动：越接近归零，脉动越快、越红（不看字也能读懂“越晚越爽”）。
      const endK = burning ? clamp((FLIGHT_WINDOWS.GOOD_MAX - s.ring) / FLIGHT_WINDOWS.GOOD_MAX, 0, 1) : 0;
      const pulseHz = lerp(7, 26, endK * endK);
      const pulse = Math.sin(time * pulseHz);
      const R = ringR + (inPerfect ? pulse * 4.5 : inGreat ? pulse * 4 : inDanger ? pulse * 5.5 : 0);
      const cx = centerX;
      const cy = ringCy;
      // 环面角度：ring=1 → 12 点（满环）；燃烧前沿顺时针扫过；ring=0 → 回到 12 点（烧穿归零）。
      const END_A = -Math.PI / 2 + Math.PI * 2;
      const a = (v: number): number => -Math.PI / 2 + (1 - v) * Math.PI * 2;
      const RZ = R * 0.8;

      // 外圈光晕
      const halo = ctx.createRadialGradient(cx, cy, R * 0.62, cx, cy, R * 1.32);
      const haloCol = inPerfect ? '255,214,102' : inGreat ? '60,227,154' : inDanger ? '255,90,80' : inGood ? '150,225,255' : '120,205,255';
      halo.addColorStop(0, `rgba(${haloCol},0)`);
      halo.addColorStop(0.55, `rgba(${haloCol},${inPerfect ? 0.2 : inGreat ? 0.15 : inDanger ? 0.22 : inGood ? 0.09 : 0.07})`);
      halo.addColorStop(1, `rgba(${haloCol},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(cx - R * 1.35, cy - R * 1.35, R * 2.7, R * 2.7);

      // 轨道底环
      drawArc(ctx, cx, cy, R, 0, Math.PI * 2, 'rgba(140,190,235,0.16)', 4);

     // 黄金区弧段（内圈）：绿 GREAT / 金 PERFECT
     ctx.save();
     ctx.lineCap = 'butt';
      // GOOD 区（偏早抛级）：极淡青白，暗示“也能过”，不抢黄金区。
      drawArc(ctx, cx, cy, RZ, a(FLIGHT_WINDOWS.IGNORE_MAX), a(FLIGHT_WINDOWS.GOOD_MAX), 'rgba(150,225,255,0.18)', 16);
      // 绿区 GREAT（×1.5）
      ctx.shadowColor = 'rgba(60,227,154,0.75)';
      ctx.shadowBlur = 18;
      drawArc(ctx, cx, cy, RZ, a(FLIGHT_WINDOWS.GOOD_MAX), a(FLIGHT_WINDOWS.PERFECT_MAX), 'rgba(60,227,154,0.66)', 18);
      // 金区 PERFECT（×2.0）
      ctx.shadowColor = 'rgba(255,206,64,0.95)';
      ctx.shadowBlur = 26;
      drawArc(ctx, cx, cy, RZ, a(FLIGHT_WINDOWS.PERFECT_MAX), a(FLIGHT_WINDOWS.PERFECT_MIN), '#FFD54A', 22);
      ctx.shadowBlur = 0;
      drawArc(ctx, cx, cy, RZ, a(FLIGHT_WINDOWS.PERFECT_MAX), a(FLIGHT_WINDOWS.PERFECT_MIN), 'rgba(255,250,220,0.85)', 5);
      // 末端小红危线：再晚一点就烧穿过载（燃尽归零位）。
      ctx.shadowColor = 'rgba(255,90,80,0.9)';
      ctx.shadowBlur = inDanger ? 16 + Math.abs(pulse) * 18 : 14;
      drawArc(ctx, cx, cy, RZ, a(FLIGHT_WINDOWS.PERFECT_MIN), END_A, inDanger ? 'rgba(255,104,94,0.98)' : 'rgba(255,104,94,0.6)', 20);
      ctx.restore();
      // 区域刻度
      for (const v of [FLIGHT_WINDOWS.IGNORE_MAX, FLIGHT_WINDOWS.GOOD_MAX, FLIGHT_WINDOWS.PERFECT_MAX, FLIGHT_WINDOWS.PERFECT_MIN]) {
        const ang = a(v);
        drawLine(ctx, cx + Math.cos(ang) * (RZ - 15), cy + Math.sin(ang) * (RZ - 15), cx + Math.cos(ang) * (RZ + 15), cy + Math.sin(ang) * (RZ + 15), 'rgba(230,246,255,0.75)', 3);
      }

      // 剩余燃料主弧
      const ring = clamp(s.ring, 0, 1);
      const headA = a(ring);
      let col = '#EAF7FF';
      let glow = '#6FD4FF';
      if (inPerfect) { col = '#FFE066'; glow = '#FFC233'; }
      else if (inGreat) { col = '#6CFFB0'; glow = '#2BE08A'; }
      else if (inGood) { col = '#D6F4FF'; glow = '#79DCFF'; }
      else if (inDanger) { col = '#FF9A90'; glow = '#FF4D4D'; }
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = col;
      ctx.lineWidth = inPerfect ? 40 : inGreat ? 36 : inDanger ? 34 : 32;
      ctx.shadowColor = glow;
      ctx.shadowBlur = inPerfect ? 60 : inGreat ? 46 : inDanger ? 44 + Math.abs(pulse) * 26 : 30;
      ctx.beginPath();
      ctx.arc(cx, cy, R, headA, END_A);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(cx, cy, R, headA, END_A);
      ctx.stroke();
      // 燃烧前沿亮点：末端脉动加粗，越晚点越醒目。
      const ex = cx + Math.cos(headA) * R;
      const ey = cy + Math.sin(headA) * R;
      const headR = (inPerfect ? 17 : inGreat ? 15 : inDanger ? 16 : 13) + (endK > 0.2 ? Math.abs(pulse) * 4 : 0);
      drawCircle(ctx, ex, ey, headR, '#FFFFFF', glow, 5);
      drawCircle(ctx, cx + Math.cos(END_A) * R, cy + Math.sin(END_A) * R, 11, col, null);
      ctx.restore();

    }

    // 激波扩散环
    for (const sh of s.shock) {
      if (sh.kind === 'rud') continue;
      const k = clamp(sh.t / 0.75, 0, 1);
      const rr = ringR + easeOut(k) * (sh.kind === 'perfect' ? 460 : 320);
      const alpha = (1 - k) * (sh.kind === 'perfect' ? 0.9 : 0.7);
      ctx.save();
      ctx.shadowColor = sh.kind === 'perfect' ? '#FFD96B' : '#5CFFB0';
      ctx.shadowBlur = 30;
      drawCircle(ctx, centerX, ringCy, rr, null, hexA(sh.kind === 'perfect' ? '#FFE27A' : '#7CFFC0', alpha), 12 * (1 - k) + 2);
      drawCircle(ctx, centerX, ringCy, rr * 0.72, null, hexA('#9AE8FF', alpha * 0.6), 4);
      ctx.restore();
    }

    // RUD 烟花解体
    if (s.explodeT >= 0) this.drawRudExplosion(ctx, centerX, ringCy, s.explodeT);

    ctx.restore();

    // 命中顿帧白闪 / 过载红闪
    if (s.flashT > 0) {
      const a = clamp(s.flashT / 0.22, 0, 1) * (s.explodeT >= 0 ? 0.42 : 0.28);
      ctx.fillStyle = s.explodeT >= 0 ? `rgba(255,70,60,${a.toFixed(3)})` : `rgba(255,236,180,${a.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 中央大字
    if (s.popup) {
      const p = s.popup;
      const life = p.kind === 'rud' ? 1.8 : 0.95;
      const k = clamp(p.t / life, 0, 1);
      if (k < 1) {
        const alpha = clamp((1 - k) * 1.4, 0, 1);
        const rise = easeOut(k) * 46;
        const size = p.kind === 'rud' ? 180 : p.kind === 'perfect' ? 86 : p.kind === 'great' ? 74 : 64;
        const color = p.kind === 'rud' ? '#FF5C5C' : p.kind === 'perfect' ? '#FFE066' : p.kind === 'great' ? '#7CFFC0' : '#BFF0FF';
        ctx.save();
        ctx.shadowColor = p.kind === 'rud' ? 'rgba(255,40,40,0.85)'
          : p.kind === 'perfect' ? 'rgba(255,190,50,0.85)'
          : p.kind === 'great' ? 'rgba(50,227,154,0.8)'
          : 'rgba(120,220,255,0.8)';
        ctx.shadowBlur = 34;
        // 命中大字放在激波扩散环之外（环外上方，不压住发光燃料环）
        const popY = p.kind === 'rud' ? H * 0.305 : ringCy - ringR * 1.34 - 128 - rise * 0.45;
        drawText(ctx, p.text, W / 2, popY, {
          size, weight: 900, color, align: 'center', alpha, maxWidth: W - 80, minSize: 52, letterSpacing: 2,
        });
        ctx.restore();
      }
    }

    // 顶部 HUD：仅大号实时高度 + 连击倍率徽章
    this.drawFlightHud(ctx, W, safeTop, s);
    this.drawExit(ctx, W, safeTop);

    if (s.phase !== 'result' && !s.tapped) this.drawFlightHint(ctx, W, H, safeBottom, time);
    if (s.phase === 'result' && s.resultDelay <= 0) this.drawFlightResult(ctx, W, H, safeTop, safeBottom, time);
  }

  private drawFlightStars(ctx: CanvasRenderingContext2D, W: number, H: number, time: number, speed: number, streaks: boolean): void {
    ctx.save();
    const span = H + 320;
    for (let i = 0; i < 120; i++) {
      const depth = 0.3 + ((i * 53) % 100) / 100 * 0.7;
      const bx = ((i * 397 + 71) % 1000) / 1000 * W;
      const baseSpeed = 70 + depth * 320 * (0.4 + speed * 2.4);
      const yy = ((i * 157 + Math.floor(time * baseSpeed)) % Math.floor(span)) - 160;
      const len = 3 + depth * (7 + (streaks ? speed * 70 : 0));
      const alpha = 0.26 + depth * 0.6;
      const col = i % 5 === 0 ? `rgba(255,211,138,${alpha.toFixed(2)})` : i % 3 === 0 ? `rgba(124,219,255,${alpha.toFixed(2)})` : `rgba(226,242,255,${alpha.toFixed(2)})`;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4 + depth * 2;
      ctx.beginPath();
      ctx.moveTo(bx, yy);
      ctx.lineTo(bx, yy + len);
      ctx.stroke();
      if (i % 13 === 0) drawCircle(ctx, bx, yy, 2.2 + depth * 1.5, col, null);
    }
    ctx.restore();
  }

  private drawSpeedLines(ctx: CanvasRenderingContext2D, W: number, H: number, time: number, speed: number): void {
    ctx.save();
    const count = 22;
    for (let i = 0; i < count; i++) {
      const x = ((i * 173 + 37) % 1000) / 1000 * W;
      const depth = 0.4 + ((i * 37) % 100) / 100 * 0.6;
      const span = H + 500;
      const v = 900 + depth * 1700 * (0.5 + speed);
      const y = ((i * 311 + Math.floor(time * v)) % Math.floor(span)) - 250;
      const len = (60 + depth * 190) * (0.45 + speed * 0.8);
      const grad = ctx.createLinearGradient(0, y, 0, y + len);
      grad.addColorStop(0, 'rgba(160,225,255,0)');
      grad.addColorStop(0.5, `rgba(170,230,255,${(0.08 + depth * 0.13).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(160,225,255,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.5 + depth * 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawRudExplosion(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number): void {
    const cols = ['#FFE066', '#FF9F43', '#FF5C5C', '#FFD37A', '#FF7A4A', '#FFFFFF'];
    const life = clamp(1 - t / 1.35, 0, 1);
    if (life <= 0) return;
    const grow = Math.min(1, t / 0.22);
    ctx.save();
    // 1) 外层暗红冲击波烟环
    const shockR = 70 + easeOut(clamp(t / 0.55, 0, 1)) * 250;
    const shockA = clamp(1 - t / 0.75, 0, 1) * 0.55;
    if (shockA > 0.01) {
      const sg = ctx.createRadialGradient(cx, cy, shockR * 0.72, cx, cy, shockR * 1.12);
      sg.addColorStop(0, 'rgba(60,24,18,0)');
      sg.addColorStop(0.55, `rgba(58,26,20,${(shockA * 0.9).toFixed(3)})`);
      sg.addColorStop(0.85, `rgba(255,120,60,${(shockA * 0.5).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(40,18,14,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(cx - shockR * 1.2, cy - shockR * 1.2, shockR * 2.4, shockR * 2.4);
    }
    // 2) 翻滚浓烟团（后层，向外翻涌并上浮）
    for (let i = 0; i < 12; i++) {
      const a = i * 2.399 + 0.4;
      const rr = (26 + (i % 4) * 20 + 108 * grow) * (1 + (1 - life) * 0.45);
      const sx = cx + Math.cos(a) * rr * 1.42;
      const sy = cy + Math.sin(a) * rr * 0.86 - t * 46;
      const sr = (34 + (i % 5) * 14) * (0.7 + grow * 0.7 + (1 - life) * 0.4);
      const lighting = clamp(1 - rr / 230, 0, 1) * life;
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, sr);
      sg.addColorStop(0, `rgba(${Math.round(120 + 110 * lighting)},${Math.round(66 + 70 * lighting)},${Math.round(46 + 30 * lighting)},${(0.82 * life).toFixed(3)})`);
      sg.addColorStop(0.55, `rgba(44,30,32,${(0.72 * life).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(16,14,24,0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 3) 持续燃烧的火球核心（体积先膨胀后回缩，随生命周期升温→冷却）
    const cr = (52 + 136 * Math.sin(Math.min(1, t / 0.9) * Math.PI * 0.5)) * (0.86 + 0.14 * life);
    const heat = clamp(life * 1.25, 0, 1);
    const cg = ctx.createRadialGradient(cx, cy + 8, 2, cx, cy + 8, cr);
    cg.addColorStop(0, `rgba(255,252,232,${(0.98 * heat).toFixed(3)})`);
    cg.addColorStop(0.18, `rgba(255,226,110,${(0.95 * heat).toFixed(3)})`);
    cg.addColorStop(0.42, `rgba(255,150,56,${(0.86 * heat).toFixed(3)})`);
    cg.addColorStop(0.68, `rgba(226,70,32,${(0.6 * heat).toFixed(3)})`);
    cg.addColorStop(1, 'rgba(120,20,10,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy + 8, cr, 0, Math.PI * 2);
    ctx.fill();
    // 4) 火舌：从核心边缘卷出的灼热丝带
    for (let i = 0; i < 18; i++) {
      const a = i * 0.698 + t * 2.2;
      const r0 = cr * 0.42;
      const r1 = cr * (0.78 + 0.2 * Math.sin(t * 9 + i));
      const bend = Math.sin(t * 7 + i * 1.7) * 22;
      ctx.strokeStyle = i % 3 === 0 ? `rgba(255,240,180,${(0.85 * heat).toFixed(3)})` : i % 3 === 1 ? `rgba(255,160,64,${(0.8 * heat).toFixed(3)})` : `rgba(255,92,52,${(0.75 * heat).toFixed(3)})`;
      ctx.lineWidth = 12 + (i % 4) * 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + 8 + Math.sin(a) * r0);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + 0.28) * ((r0 + r1) / 2), cy + 8 + Math.sin(a + 0.28) * ((r0 + r1) / 2) + bend,
        cx + Math.cos(a) * r1, cy + 8 + Math.sin(a) * r1,
      );
      ctx.stroke();
    }
    // 5) 四散火花（带拖尾，受重力下坠）
    for (let i = 0; i < 64; i++) {
      const ang = i * 2.399 + (i % 7) * 0.31;
      const spd = 260 + ((i * 97) % 620);
      const drag = 1 - Math.exp(-t * 1.5);
      const px = cx + Math.cos(ang) * spd * drag;
      const py = cy + Math.sin(ang) * spd * drag + 380 * t * t;
      const alpha = clamp(1 - t / 2.1, 0, 1);
      if (alpha <= 0) continue;
      const col = cols[i % cols.length];
      const stretch = 0.1 + 0.1 * clamp(t * 2, 0, 1);
      const tx = px - Math.cos(ang) * (spd * stretch);
      const ty = py - Math.sin(ang) * (spd * stretch) + 64 * t;
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = 16;
      drawLine(ctx, tx, ty, px, py, hexA(col, alpha * 0.95), 7 + (i % 3) * 4);
      ctx.restore();
      if (i % 3 === 0) drawCircle(ctx, px, py, 6 + (i % 3) * 2, hexA('#FFF6D8', alpha), hexA(col, alpha * 0.6), 3);
    }
    // 6) 中心白热核（最后叠加在最前层）
    const hr = cr * 0.34 * (0.55 + 0.45 * heat);
    const hg = ctx.createRadialGradient(cx, cy + 4, 1, cx, cy + 4, hr);
    hg.addColorStop(0, `rgba(255,255,248,${(0.98 * heat).toFixed(3)})`);
    hg.addColorStop(0.5, `rgba(255,232,140,${(0.85 * heat).toFixed(3)})`);
    hg.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, cy + 4, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawFlightHud(ctx: CanvasRenderingContext2D, W: number, safeTop: number, s: FlightState): void {
    const alt = s.altitudeKm;
    const altText = alt >= 1000 ? `${formatCompact(alt)} km` : `${alt.toFixed(alt < 10 ? 2 : 1)} km`;
    ctx.save();
    ctx.shadowColor = 'rgba(71,209,255,0.35)';
    ctx.shadowBlur = 16;
    drawText(ctx, altText, 56, safeTop + 132, {
      size: 92, weight: 900, color: '#F3F8FF', mono: true, maxWidth: W - 330, minSize: 54, letterSpacing: 1,
    });
    ctx.shadowBlur = 0;
    if (s.mult > 1) {
      const badge = s.mult < 10 ? `×${s.mult.toFixed(1)}` : `×${Math.round(s.mult)}`;
      const bw = 220;
      const bx = W - 56 - bw - 110;
      const by = safeTop + 118;
      const glow = 0.45 + 0.3 * Math.sin(s.time * 5.2);
      drawRoundRect(ctx, bx, by, bw, 72, {
        radius: 36, fill: 'rgba(64,44,8,0.82)', stroke: hexA('#FFD54A', 0.7), lw: 2.6,
        shadowColor: hexA('#FFC233', glow), shadowBlur: 22, shadowY: 0,
      });
      drawText(ctx, badge, bx + bw / 2, by + 38, { size: 46, weight: 900, color: '#FFE066', align: 'center', mono: true });
    }
    ctx.restore();
  }

  private drawFlightHint(ctx: CanvasRenderingContext2D, W: number, H: number, safeBottom: number, time: number): void {
    const y0 = H - safeBottom - 176;
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
    const alpha = 0.34 + 0.26 * pulse;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawCircle(ctx, W / 2, y0, 62 + pulse * 14, null, hexA('#9AE8FF', 0.55), 3);
    drawCircle(ctx, W / 2, y0, 54, 'rgba(71,209,255,0.14)', hexA('#9AE8FF', 0.76), 2.4);
    // 极简手指：食指轮廓
    drawRoundRect(ctx, W / 2 - 13, y0 - 34, 26, 62, { radius: 13, fill: 'rgba(243,248,255,0.92)' });
    drawRoundRect(ctx, W / 2 + 4, y0 - 6, 30, 22, { radius: 11, fill: 'rgba(243,248,255,0.8)' });
    drawText(ctx, '轻点抛级', W / 2, y0 + 108, {
      size: 34, weight: 800, color: '#DDF4FF', align: 'center', letterSpacing: 3,
    });
    ctx.restore();
  }

  private drawFlightResult(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    const s = this.flight!;
    const res = s.result;
    if (!res) return;
    void time;
    ctx.fillStyle = 'rgba(2,6,14,0.58)';
    ctx.fillRect(0, 0, W, H);
    const pw = Math.min(900, W - 120);
    const px = (W - pw) / 2;
    const ph = 640;
    const py = Math.min(H - safeBottom - ph - 60, H * 0.54);
    const success = res.success;
    drawRoundRect(ctx, px, py, pw, ph, {
      radius: 40, fill: 'rgba(8,20,38,0.94)', stroke: hexA(success ? '#FFD54A' : '#FF6B6B', 0.62), lw: 3,
      shadowColor: success ? 'rgba(255,190,60,0.28)' : 'rgba(255,70,70,0.32)', shadowBlur: 44, shadowY: 10,
    });
    drawText(ctx, success ? '发射成功' : '过载解体', W / 2, py + 64, {
      size: 40, weight: 900, color: success ? '#8CF5C7' : '#FF8A80', align: 'center', letterSpacing: 4,
    });
    // 评级大字
    const bigGrade = success ? res.grade : 'RUD';
    const gradeColor = !success ? '#FF5C5C' : res.grade === 'S' ? '#FFE066' : res.grade === 'A' ? '#7CFFC0' : '#8FD8FF';
    ctx.save();
    ctx.shadowColor = gradeColor;
    ctx.shadowBlur = 34;
    drawText(ctx, bigGrade, W / 2, py + 178, { size: success ? 150 : 118, weight: 900, color: gradeColor, align: 'center', mono: true });
    ctx.restore();
    // 最终高度
    const alt = res.altitudeKm;
    const altText = alt >= 1000 ? `${formatCompact(alt)} km` : `${alt.toFixed(alt < 10 ? 2 : 1)} km`;
    drawText(ctx, altText, W / 2, py + 292, { size: 78, weight: 900, color: '#F3F8FF', align: 'center', mono: true, maxWidth: pw - 80, minSize: 44 });
    const chipY = py + 370;
    const chips = success
      ? [`×${s.mult < 10 ? s.mult.toFixed(1) : Math.round(s.mult)}`, `+¥${formatCompact(res.cash)}`, `⚙ +${formatCompact(res.science)}`]
      : [`第${Math.min(s.stageIndex + 1, s.stages)}级`, `+${formatCompact(res.science)} 科研`];
    this.drawResultChips(ctx, W, chipY, chips, success);
    // 按钮
    const bw = 356;
    const bh = 112;
    const by = py + ph - 154;
    this.drawActionButton(ctx, 'challenge:retry', '再来一次', px + 58, by, bw, bh, 'primary', px + 58 + bw / 2, by + 58);
    this.drawActionButton(ctx, 'challenge:exit', '返回', px + pw - 58 - bw, by, bw, bh, 'secondary', px + pw - 58 - bw / 2, by + 58);
  }

  /** 结果卡上的紧凑数值胶囊：图标/短数值，绝不堆段落。 */
  private drawResultChips(ctx: CanvasRenderingContext2D, W: number, cy: number, chips: string[], good: boolean, perRow = 3, rowGap = 62): void {
    const fs = 30;
    ctx.save();
    ctx.font = `800 ${fs}px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
    const widths = chips.map((c) => Math.min(360, ctx.measureText(c).width + 48));
    const gap = 14;
    const rows: number[][] = [];
    let row: number[] = [];
    let acc = 0;
    widths.forEach((w, i) => {
      if (row.length >= perRow || (acc + w > W - 110 && row.length > 0)) { rows.push(row); row = []; acc = 0; }
      row.push(i); acc += w + gap;
    });
    if (row.length) rows.push(row);
    rows.forEach((r, ri) => {
      const total = r.reduce((a, i) => a + widths[i], 0) + gap * (r.length - 1);
      let x = (W - total) / 2;
      for (const i of r) {
        drawRoundRect(ctx, x, cy + ri * rowGap - 27, widths[i], 54, {
          radius: 27, fill: good ? 'rgba(60,227,154,0.1)' : 'rgba(255,186,72,0.1)',
          stroke: good ? hexA('#3CE39A', 0.4) : hexA('#FFB84A', 0.42), lw: 1.8,
        });
        drawText(ctx, chips[i], x + widths[i] / 2, cy + ri * rowGap, { size: fs, weight: 800, color: good ? '#8CF5C7' : '#FFD37A', align: 'center', baseline: 'middle', maxWidth: widths[i] - 24, minSize: 22 });
        x += widths[i] + gap;
      }
    });
    ctx.restore();
  }

  /** 推进剂弧条：紧贴发动机外缘的一圈青蓝余量，低于 20% 转红。 */
  private drawPropGauge(ctx: CanvasRenderingContext2D, W: number, safeTop: number, prop: number): void {
    const gx = W - 132 + 15;
    const gy = safeTop + 330 + 620 + 62;
    const r = 30;
    const frac = clamp(prop, 0, 1);
    const low = prop < 0.2;
    ctx.save();
    drawArc(ctx, gx, gy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2, 'rgba(120,160,200,0.2)', 9);
    if (frac > 0.005) drawArc(ctx, gx, gy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, low ? '#FF7A66' : '#58E6FF', 9);
    ctx.restore();
  }

  // ============================ 小游戏 2：模拟回收 ============================

  private renderLanding(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    const s = this.landing!;
    const cx = W / 2;
    const seaY = H - safeBottom - 300;
    const bob = Math.sin(time * 0.9) * 3;
    const deckY = seaY - 14 + bob;
    const rocketH = 360;
    const PX = LANDING.PX_PER_M;
    const success = s.result?.success === true;
    const failed = s.phase === 'result' && s.result !== null && !success;

    // 夜空
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#02040C');
    bg.addColorStop(0.55, '#06122A');
    bg.addColorStop(0.86, '#0A2340');
    bg.addColorStop(1, '#061426');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    for (let i = 0; i < 90; i++) {
      const x = ((i * 389 + 53) % 1000) / 1000 * W;
      const y = ((i * 223 + 17) % 1000) / 1000 * seaY * 0.9;
      const a = 0.25 + ((i * 17) % 50) / 100 + 0.12 * Math.sin(time * 1.8 + i);
      drawCircle(ctx, x, y, 1.6 + (i % 3), `rgba(220,238,255,${clamp(a, 0, 1).toFixed(3)})`, null);
    }
    ctx.restore();

    // 海面
    const sea = ctx.createLinearGradient(0, seaY, 0, H);
    sea.addColorStop(0, '#0E3A5C');
    sea.addColorStop(0.3, '#0A2744');
    sea.addColorStop(1, '#04101E');
    ctx.fillStyle = sea;
    ctx.fillRect(0, seaY, W, H - seaY);
    ctx.save();
    for (let row = 0; row < 10; row++) {
      const wy = seaY + 12 + row * 26;
      ctx.strokeStyle = `rgba(71,209,255,${(0.3 - row * 0.024).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 22) {
        const yy = wy + Math.sin(x * 0.016 + time * (1.1 + row * 0.1) + row * 1.9) * (3 + row * 0.7);
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 无人驳船
    const bw = 640;
    const bx = cx - bw / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, seaY + 34, bw * 0.6, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    drawRoundRect(ctx, bx, deckY + 4, bw, 62, { radius: 16, fill: '#14304A', stroke: '#58B7E8', lw: 3 });
    drawRoundRect(ctx, bx + 18, deckY, bw - 36, 18, { radius: 8, fill: '#1E4666', stroke: '#7FD8FF', lw: 2 });
    drawRoundRect(ctx, bx + 40, deckY + 28, bw - 80, 10, { radius: 5, fill: 'rgba(71,209,255,0.22)' });
    for (const lx of [bx + 24, bx + bw - 24]) {
      const on = Math.sin(time * 4.2 + lx) > 0;
      drawCircle(ctx, lx, deckY + 12, 7, on ? '#FFD37A' : '#8B6B2D', null);
      drawCircle(ctx, lx, deckY + 12, 16, hexA('#F2B84B', on ? 0.22 : 0.08), null);
    }
    ctx.restore();

    // 激光靶心：十字 + 同心圆 + 落点虚线
    const pred = predictedLandingOffset(s);
    const predX = clamp(cx + pred * PX, 34, W - 34);
    const onTarget = Math.abs(s.offset) <= LANDING.BULLSEYE_M;
    const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
    ctx.save();
    const tg = ctx.createRadialGradient(cx, deckY, 4, cx, deckY, 150);
    tg.addColorStop(0, `rgba(70,255,160,${0.34 + 0.18 * pulse})`);
    tg.addColorStop(1, 'rgba(70,255,160,0)');
    ctx.fillStyle = tg;
    ctx.fillRect(cx - 150, deckY - 150, 300, 300);
    ctx.shadowColor = '#3CFFA0';
    ctx.shadowBlur = 26;
    for (let i = 0; i < 3; i++) {
      const rr = 118 - i * 36;
      ctx.beginPath();
      ctx.ellipse(cx, deckY, rr, rr * 0.3, 0, 0, Math.PI * 2);
      ctx.strokeStyle = i === 2 ? 'rgba(160,255,210,0.96)' : hexA('#3CFFA0', 0.78);
      ctx.lineWidth = i === 2 ? 4 : 3;
      ctx.stroke();
    }
    drawLine(ctx, cx - 170, deckY, cx + 170, deckY, hexA('#3CFFA0', 0.72), 3);
    drawLine(ctx, cx, deckY - 44, cx, deckY + 44, hexA('#3CFFA0', 0.72), 3);
    ctx.restore();

    // 预计落点虚线（从箭体底部垂直到甲板）
    const altFrac = clamp(s.altitude / LANDING.START_ALT, 0, 1);
    const bottomY = deckY - altFrac * (deckY - (safeTop + 520));
    const rx = clamp(cx + s.offset * PX, 40, W - 40);
    if (s.phase === 'descent') {
      const lineCol = Math.abs(pred) <= LANDING.BULLSEYE_M ? '#4DFFB0' : Math.abs(pred) <= LANDING.A_OFFSET_M ? '#FFD54A' : '#FF7A6B';
      ctx.save();
      ctx.shadowColor = lineCol;
      ctx.shadowBlur = 12;
      drawLine(ctx, rx, bottomY + 4, predX, deckY - 4, hexA(lineCol, 0.9), 5, [16, 13]);
      ctx.restore();
      // 落点标记
      ctx.save();
      ctx.translate(predX, deckY);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 4;
      ctx.strokeRect(-14, -14, 28, 28);
      ctx.restore();
      drawText(ctx, `落点 ${signed(pred, 0)} m`, clamp(predX, 110, W - 110), deckY + 54, {
        size: 26, weight: 800, color: lineCol, align: 'center', mono: true,
      });
    }

    // 助推器
    if (!failed) {
      const jitter = s.phase === 'descent' && s.engineOn ? Math.sin(time * 83) * 2.6 : 0;
      const rxx = rx + jitter;
      const ryy = bottomY + (s.phase === 'descent' && s.engineOn ? Math.cos(time * 71) * 2.2 : 0);
      const tilt = s.phase === 'descent' ? clamp(s.vx * 0.32, -9, 9) : 0;
      ctx.save();
      ctx.translate(rxx, ryy);
      ctx.rotate((tilt * Math.PI) / 180);
      const flame = s.phase === 'descent' && s.engineOn ? 1 : 0;
      drawRocketArt(ctx, s.rocketId, 0, 0, rocketH, time, {
        boosterOnly: true, legsDeployed: s.altitude < LANDING.LEGS_ALT || (success && s.phase === 'result'), flame,
      });
      // 蓝白马赫环尾焰
      if (s.phase === 'descent' && s.engineOn) {
        ctx.save();
        const flick = 1 + Math.sin(time * 47) * 0.08;
        const g = ctx.createRadialGradient(0, 120, 4, 0, 120, 110);
        g.addColorStop(0, 'rgba(150,225,255,0.6)');
        g.addColorStop(1, 'rgba(60,140,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-110, 10, 220, 240);
        for (let j = 0; j < 6; j++) {
          const cy = 34 + j * 34 * flick;
          const sz = (34 - j * 4.2) * flick;
          ctx.save();
          ctx.translate(0, cy + (time * 190 % 30));
          ctx.rotate(Math.PI / 4);
          ctx.shadowColor = '#66CCFF';
          ctx.shadowBlur = 22;
          ctx.fillStyle = j % 2 === 0 ? 'rgba(196,240,255,0.92)' : 'rgba(120,205,255,0.85)';
          ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.fillRect(-sz / 5, -sz / 5, sz / 2.5, sz / 2.5);
          ctx.restore();
        }
        ctx.restore();
      }
      ctx.restore();

      // 剩余推进剂弧条（围绕发动机一圈）
      if (s.phase === 'descent') {
        const arcCx = rxx;
        const arcCy = ryy - 36;
        const ar = 104;
        const a0 = Math.PI * 0.72;
        const a1 = Math.PI * 2.28;
        ctx.save();
        ctx.lineCap = 'round';
        drawArc(ctx, arcCx, arcCy, ar, a0, a1, 'rgba(120,180,230,0.2)', 10);
        if (s.propellant > 0.005) {
          drawArc(ctx, arcCx, arcCy, ar, a0, a0 + (a1 - a0) * s.propellant, s.propellant < 0.2 ? '#FF8A70' : '#58E6FF', 12);
        }
        ctx.restore();
      }
    }

    // 着陆/坠毁粒子
    this.drawLandingParticles(ctx, s, deckY);
    // 触地冲击环
    if (s.phase === 'result' && s.impactT >= 0 && s.impactT < 0.8) {
      const k = clamp(s.impactT / 0.8, 0, 1);
      const ix = clamp(cx + s.touchdownOffset * PX, 40, W - 40);
      ctx.save();
      ctx.shadowColor = success ? '#FFD96B' : '#FF6B4A';
      ctx.shadowBlur = 24;
      drawCircle(ctx, ix, deckY - 8, 40 + easeOut(k) * 260, null, hexA(success ? '#FFE27A' : '#FF7A5C', (1 - k) * 0.85), 10 * (1 - k) + 2);
      ctx.restore();
    }

    // 垂直速度条（助推器一侧）
    this.drawSpeedGauge(ctx, W, safeTop, s);
    // 顶部紧凑 HUD
    this.drawLandingHud(ctx, W, safeTop, s);
    this.drawExit(ctx, W, safeTop);

    // 开局底部极简提示（半透明，触屏后立即消失）
    if (s.phase === 'descent' && !s.hasTouched && s.time < 1.5) {
      const y0 = H - safeBottom - 176;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.4);
      const alpha = (0.42 + 0.28 * pulse) * clamp((1.5 - s.time) / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      drawCircle(ctx, W / 2, y0, 56 + pulse * 12, null, hexA('#9AE8FF', 0.55), 3);
      drawCircle(ctx, W / 2, y0, 50, 'rgba(71,209,255,0.14)', hexA('#9AE8FF', 0.76), 2.4);
      drawRoundRect(ctx, W / 2 - 13, y0 - 32, 26, 58, { radius: 13, fill: 'rgba(243,248,255,0.92)' });
      drawRoundRect(ctx, W / 2 + 4, y0 - 6, 28, 22, { radius: 11, fill: 'rgba(243,248,255,0.8)' });
      drawText(ctx, '按住反推 · 左右对准', W / 2, y0 + 102, { size: 34, weight: 800, color: '#DDF4FF', align: 'center', letterSpacing: 2 });
      ctx.restore();
    }

    // 结果文案
    if (s.phase === 'result' && s.result) {
      if (success) {
        const appear = s.slowMoT > 0.4 ? 0 : clamp((0.4 - s.slowMoT) / 0.2, 0, 1);
        if (appear > 0) {
          ctx.save();
          ctx.globalAlpha = appear;
          ctx.shadowColor = s.result.grade === 'S' ? 'rgba(255,214,102,0.9)' : 'rgba(60,227,154,0.9)';
          ctx.shadowBlur = 36;
          drawText(ctx, s.result.grade === 'S' ? 'S 级回收！' : `${s.result.grade} 级回收成功`, W / 2, H * 0.335, {
            size: 112, weight: 900, color: s.result.grade === 'S' ? '#FFE066' : '#8CF5C7', align: 'center', maxWidth: W - 100, minSize: 72, letterSpacing: 4,
          });
          ctx.restore();
        }
      } else {
        const k = clamp(s.impactT / 0.9, 0, 1);
        ctx.save();
        ctx.globalAlpha = clamp((1 - k) * 1.6, 0, 1);
        ctx.shadowColor = 'rgba(255,50,40,0.9)';
        ctx.shadowBlur = 34;
        drawText(ctx, 'RUD', W / 2, H * 0.335, { size: 170, weight: 900, color: '#FF5C5C', align: 'center', mono: true });
        ctx.restore();
      }
      this.drawLandingResult(ctx, W, H, safeTop, safeBottom);
    }
  }

  private drawSpeedGauge(ctx: CanvasRenderingContext2D, W: number, safeTop: number, s: LandingState): void {
    const gx = W - 132;
    const gw = 30;
    const gy = safeTop + 330;
    const gh = 620;
    const speed = Math.abs(s.vy);
    const maxSpeed = 140;
    ctx.save();
    drawRoundRect(ctx, gx, gy, gw, gh, { radius: 15, fill: 'rgba(8,22,40,0.78)', stroke: hexA('#58B7E8', 0.4), lw: 2 });
    const frac = (v: number): number => clamp(v / maxSpeed, 0, 1) * gh;
    // 绿色安全区（底部）
    drawRoundRect(ctx, gx + 4, gy + gh - frac(LANDING.SAFE_SPEED), gw - 8, frac(LANDING.SAFE_SPEED), { radius: 8, fill: 'rgba(60,227,154,0.85)' });
    // 琥珀 caution 14–30
    drawRoundRect(ctx, gx + 4, gy + gh - frac(30), gw - 8, frac(30) - frac(LANDING.SAFE_SPEED), { radius: 4, fill: 'rgba(255,180,70,0.55)' });
    // 红色危险区 30–140
    drawRoundRect(ctx, gx + 4, gy, gw - 8, gh - frac(30), { radius: 8, fill: 'rgba(255,90,80,0.42)' });
    // 当前速度指示
    const my = gy + gh - clamp(speed / maxSpeed, 0, 1) * gh;
    const mcol = speed <= LANDING.SAFE_SPEED ? '#8CF5C7' : speed <= 30 ? '#FFD37A' : '#FF8A70';
    drawLine(ctx, gx - 14, my, gx + gw + 14, my, '#FFFFFF', 4);
    ctx.beginPath();
    ctx.moveTo(gx - 16, my);
    ctx.lineTo(gx - 34, my - 12);
    ctx.lineTo(gx - 34, my + 12);
    ctx.closePath();
    ctx.fillStyle = mcol;
    ctx.fill();
    ctx.restore();
    this.drawPropGauge(ctx, W, safeTop, s.propellant);
  }

  private drawLandingHud(ctx: CanvasRenderingContext2D, W: number, safeTop: number, s: LandingState): void {
    const alt = Math.max(0, s.altitude);
    const altText = alt >= 1000 ? `${(alt / 1000).toFixed(2)} km` : `${Math.round(alt)} m`;
    const speed = Math.abs(s.vy);
    const vyCol = s.phase === 'result' ? (s.result?.success ? '#8CF5C7' : '#FF8A70') : speed <= LANDING.SAFE_SPEED ? '#8CF5C7' : speed <= 30 ? '#FFD37A' : '#FF8A70';
    ctx.save();
    ctx.shadowColor = 'rgba(71,209,255,0.32)';
    ctx.shadowBlur = 14;
    drawText(ctx, altText, 56, safeTop + 128, { size: 88, weight: 900, color: '#F3F8FF', mono: true, maxWidth: W - 330, minSize: 52 });
    ctx.shadowBlur = 0;
    drawText(ctx, `${signed(s.vy, 1)} m/s`, 60, safeTop + 206, { size: 52, weight: 800, color: vyCol, mono: true, maxWidth: W - 330, minSize: 34 });
    ctx.restore();
  }

  private drawLandingParticles(ctx: CanvasRenderingContext2D, s: LandingState, deckY: number): void {
    if (!s.particles.length) return;
    // 粒子 x 以 1080 逻辑宽坐标系中心(540)为基准
    const nativeW = 1080;
    ctx.save();
    for (const p of s.particles) {
      const k = clamp(p.life / p.maxLife, 0, 1);
      const px = p.x;
      const py = deckY - 20 + p.y;
      if (p.kind === 'gold') {
        ctx.save();
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 14;
        drawCircle(ctx, px, py, p.size * (0.5 + 0.5 * k), hexA(p.color, Math.min(1, k * 1.6)), null);
        ctx.restore();
      } else if (p.kind === 'fire') {
        drawCircle(ctx, px, py, p.size * (0.4 + 0.6 * k), hexA(p.color, Math.min(1, k * 1.4) * 0.9), null);
      } else {
        drawCircle(ctx, px, py, p.size * (1.3 - 0.3 * k), `rgba(92,104,122,${(0.3 * k).toFixed(3)})`, null);
      }
    }
    // 坠毁火球核心
    if (s.phase === 'result' && s.result && !s.result.success && s.impactT >= 0 && s.impactT < 0.7) {
      const ix = clamp(540 + s.touchdownOffset * LANDING.PX_PER_M, 40, nativeW - 40);
      const k = clamp(s.impactT / 0.7, 0, 1);
      const rr = 80 + easeOut(k) * 240;
      const fg = ctx.createRadialGradient(ix, deckY - 30, 4, ix, deckY - 30, rr);
      fg.addColorStop(0, `rgba(255,250,220,${(0.95 * (1 - k)).toFixed(3)})`);
      fg.addColorStop(0.4, `rgba(255,170,60,${(0.85 * (1 - k)).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(255,70,40,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(ix - rr, deckY - 30 - rr, rr * 2, rr * 2);
    }
    ctx.restore();
  }

  private drawLandingResult(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number): void {
    void safeTop;
    const s = this.landing!;
    const res = s.result;
    if (!res) return;
    const success = res.success;
    const pw = Math.min(900, W - 120);
    const px = (W - pw) / 2;
    const ph = 640;
    const py = Math.min(H - safeBottom - ph - 56, H * 0.54);
    drawRoundRect(ctx, px, py, pw, ph, {
      radius: 40, fill: 'rgba(8,20,38,0.94)', stroke: hexA(success ? '#FFD54A' : '#FF6B6B', 0.62), lw: 3,
      shadowColor: success ? 'rgba(255,190,60,0.28)' : 'rgba(255,70,70,0.32)', shadowBlur: 44, shadowY: 10,
    });
    drawText(ctx, success ? '回收成功' : '回收失败', W / 2, py + 58, {
      size: 38, weight: 900, color: success ? '#8CF5C7' : '#FF8A80', align: 'center', letterSpacing: 4,
    });
    const grade = res.grade;
    const gradeColor = success ? (grade === 'S' ? '#FFE066' : grade === 'A' ? '#7CFFC0' : '#8FD8FF') : '#FF5C5C';
    ctx.save();
    ctx.shadowColor = gradeColor;
    ctx.shadowBlur = 30;
    drawText(ctx, success ? `${grade} 级` : 'RUD', W / 2, py + 160, { size: 120, weight: 900, color: gradeColor, align: 'center', mono: true });
    ctx.restore();
    this.drawResultChips(ctx, W, py + 288, [
      `触地 ${res.touchdownSpeed.toFixed(1)} m/s`,
      `偏移 ${signed(res.offset ?? 0, 1)} m`,
      ...(success && res.rep ? [`誉 +${formatCompact(res.rep)}`] : []),
    ], success && res.grade === 'S', 3, 60);
    this.drawResultChips(ctx, W, py + 368, success
      ? [`+¥${formatCompact(res.cash ?? 0)}`, `⚙ +${formatCompact(res.science ?? 0)}`]
      : [`⚙ +${formatCompact(res.science ?? 0)} 科研`], success, 3, 60);
    const bw = 356;
    const bh = 108;
    const by = py + ph - 140;
    this.drawActionButton(ctx, 'challenge:retry', '再来一次', px + 58, by, bw, bh, 'primary', px + 58 + bw / 2, by + bh / 2);
    this.drawActionButton(ctx, 'challenge:exit', '返回', px + pw - 58 - bw, by, bw, bh, 'secondary', px + pw - 58 - bw / 2, by + bh / 2);
  }
}
