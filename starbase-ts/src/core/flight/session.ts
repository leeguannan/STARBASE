/**
 * R2 飞行会话层：把 mission.ts 的飞行计划变成一局可玩的升空。
 *
 * 100% 原创单指玩法：输入只有一个「是否点火」布尔量，
 * 长按推进、松开熄火降温，物理全部走 ascent.ts 的 120Hz 定步积分。
 * 本文件不依赖 Canvas / 平台，方便单测直接驱动。
 */
import { createAscent, stepAscent, type AscentState } from './ascent';
import {
  corridorKm,
  FLIGHT_CORRIDOR_UNITS,
  FLIGHT_TRACE_MAX_SAMPLES,
  FLIGHT_TRACE_STEP_SEC,
  type FlightPlan,
} from './mission';

/** 飞行阶段：起飞前（等待长按点火）→ 飞行中 → 结算。 */
export type FlightPhase = 'preflight' | 'flying' | 'settled';

/** 升空结束的原因。 */
export type FlightEndKind = 'reached' | 'overheat' | 'fuelout';

export type FlightEventKind =
  | 'ignition'
  | 'separation'
  | 'reached'
  | 'overheat'
  | 'fuelout'
  | 'end';

export interface FlightEvent {
  kind: FlightEventKind;
  /** 事件发生时刻（秒，自点火起算）。 */
  atSec: number;
  /** 事件发生时的实时高度（公里）。 */
  altKm: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 一次升空会话。
 *
 * 轨迹采样记录的是「走廊高度比例」（0–1），与真实公里无关，
 * 这样 40 KM（T1 初期）到 403,000 KM（月球轨道）共用同一套存档格式。
 */
export class FlightSession {
  readonly plan: FlightPlan;
  phase: FlightPhase = 'preflight';
  ascent: AscentState;
  /** 玩家是否按住点火。 */
  thrust = false;
  /** 自点火起的飞行时间（秒）。 */
  elapsed = 0;
  /** 起飞前画面淡出计时（秒）：点火 2 秒后画面自然淡出。 */
  preflightFade = 0;
  /** 本次轨迹采样（走廊比例）。 */
  trace: number[] = [];
  /** 本次最高高度（公里）。 */
  peakKm = 0;
  /** 当前高度（公里）。 */
  currentKm = 0;
  /** 结束原因。 */
  endKind: FlightEndKind | null = null;
  /** 是否已发生级间分离。 */
  separated = false;
  /** 事件队列（界面层每帧取走）。 */
  private events: FlightEvent[] = [];
  /** 个人历史最佳轨迹（走廊比例），用于淡色虚影。 */
  readonly ghost: readonly number[];

  constructor(plan: FlightPlan, ghost: readonly number[] = []) {
    this.plan = plan;
    this.ghost = ghost;
    this.ascent = createAscent(plan.config);
  }

  /** 当前走廊高度比例（0–1）。 */
  get altFraction(): number {
    return clamp01(this.ascent.altM / FLIGHT_CORRIDOR_UNITS);
  }

  /** 温度（0–1 归一化）。 */
  get temp(): number {
    return clamp01(this.ascent.temp);
  }

  /** 燃料余量（0–1）。 */
  get fuel(): number {
    return clamp01(this.ascent.fuel);
  }

  /** 当前级（1 = 一级，2 = 二级）。 */
  get stage(): number {
    return this.ascent.stage;
  }

  /** 是否正在有效点火（熄火 / 过热迫停 / 已结算时为否）。 */
  get thrusting(): boolean {
    return this.thrust && this.phase === 'flying' && !this.ascent.shutdown;
  }

  /** 已达到目标里程碑。 */
  get reached(): boolean {
    return this.endKind === 'reached';
  }

  setThrust(on: boolean): void {
    this.thrust = on;
  }

  /** 推进一个渲染帧。 */
  update(dt: number): void {
    if (this.phase === 'settled') return;
    if (this.phase === 'preflight') {
      if (!this.thrust) return;
      this.phase = 'flying';
      this.preflightFade = 0;
      this.events.push({ kind: 'ignition', atSec: 0, altKm: 0 });
    }
    this.preflightFade += dt;
    const prev = this.ascent;
    this.ascent = stepAscent(this.ascent, this.plan.config, { thrust: this.thrust }, dt);
    this.elapsed = this.ascent.elapsed;
    this.currentKm = corridorKm(this.plan, this.ascent.altM);
    this.peakKm = corridorKm(this.plan, this.ascent.peakAltM);

    // 轨迹采样：固定 0.5 秒一个点，最多 FLIGHT_TRACE_MAX_SAMPLES 个。
    const next = Math.floor(this.elapsed / FLIGHT_TRACE_STEP_SEC) + 1;
    while (this.trace.length < next && this.trace.length < FLIGHT_TRACE_MAX_SAMPLES) {
      this.trace.push(this.altFraction);
    }

    if (!this.separated && this.ascent.separated) {
      this.separated = true;
      this.events.push({ kind: 'separation', atSec: this.elapsed, altKm: this.currentKm });
    }

    if (prev.outcome === 'flying' && this.ascent.outcome !== 'flying') {
      this.endKind = this.ascent.outcome as FlightEndKind;
      this.phase = 'settled';
      this.events.push({ kind: this.endKind, atSec: this.elapsed, altKm: this.currentKm });
      this.events.push({ kind: 'end', atSec: this.elapsed, altKm: this.currentKm });
    }
  }

  /** 取走并清空事件队列。 */
  drainEvents(): FlightEvent[] {
    if (!this.events.length) return [];
    const out = this.events;
    this.events = [];
    return out;
  }
}
