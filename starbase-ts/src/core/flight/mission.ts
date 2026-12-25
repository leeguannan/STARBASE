/**
 * R2 飞行任务层：把「有效航程 / 部件等级 / 里程碑」翻译成一次可玩的升空任务。
 *
 * 原创「归一化走廊」方案（100% 自研，无第三方常量或公式抄录）：
 * - 一次升空始终在固定长度 FLIGHT_CORRIDOR_UNITS 的虚拟走廊里求解，
 *   走廊内的重力、空气密度、推力全部使用本文件顶部的自研标度；
 * - 界面把走廊高度线性映射回「真实公里」：altKm = altM / 走廊长度 × 有效航程。
 *   因此 40 KM（T1 初期）到 403,000 KM（月球轨道）全量级都可玩，
 *   且「有效航程」这一条升级线直接决定本次飞行的可达比例。
 * - 4 个部件通过 partPhysicsFromLevels 换算成 4 条物理通道：
 *   发动机 → 推力倍率；整流罩 → 空气阻力倍率（越小越滑）；
 *   隔热罩 → 抗热倍率（越大升温越慢）；尾翼 → 散热速率倍率。
 */
import { ALTITUDE_MILESTONES, type AltitudeMilestone } from '../../config/milestones';
import { ROCKETS } from '../../config/rockets';
import { effectiveRangeKm, partRangeKm, partTierIndex, partTierLabel } from '../formulas';
import type { GameState, RocketId, RocketPartId, RocketPartLevels } from '../types';
import type { AscentConfig, PartPhysics } from './ascent';

// ---------------------------------------------------------------------------
// 走廊标度常数（自研，集中于模块顶部）
// ---------------------------------------------------------------------------

/** 飞行走廊长度（虚拟米）：一次升空的全部物理都发生在这段空间内。 */
export const FLIGHT_CORRIDOR_UNITS = 14_000;
/** 走廊长度换算成「模块千米单位」（ascent.ts 的 targetKm 用它）。 */
export const FLIGHT_CORRIDOR_KM = FLIGHT_CORRIDOR_UNITS / 1000;
/** 走廊重力标度（相对真实 9.80665 m/s²）：压缩后单次飞行控制在 60–120 秒。 */
const CORRIDOR_GRAVITY_SCALE = 2.2;
/** 走廊内海平面净推力（米/秒²，已扣重力）：满配时可在走廊内爬满全程。 */
const CORRIDOR_THRUST_ACCEL = 34;
/** 满燃料燃烧时长（秒）。 */
const CORRIDOR_FUEL_SECONDS = 12;
/** 二次阻力系数（走廊标度）。 */
const CORRIDOR_DRAG_COEF = 0.000008;
/** 升温速率系数（走廊标度）。 */
const CORRIDOR_HEAT_COEF = 0.08;
/** 自然降温速率系数（走廊标度）。 */
const CORRIDOR_COOL_COEF = 0.3;
/** 进入高温过载区的温度阈值（0–1）。 */
const CORRIDOR_OVERHEAT_THRESHOLD = 0.62;
/** 强制熄火温度阈值（0–1）。 */
const CORRIDOR_HARD_OVERHEAT = 1;
/** 满温后的宽限秒数：超过即过热迫停。 */
const CORRIDOR_GRACE_SECONDS = 2.5;
/** 二级续燃推力倍率。 */
const CORRIDOR_STAGE2_BOOST = 1.22;
/** 走廊大气标高（米）：低空稠密、高空稀薄。 */
const CORRIDOR_DENSITY_HEIGHT = 6_500;
/** 低空平滑保护高度（虚拟米）：起飞段推力线性爬升。 */
const CORRIDOR_PROTECT_UNITS = 500;
/** 级间分离发生在走廊的百分之多少处。 */
const CORRIDOR_SEPARATION_RATIO = 0.3;
/** 幽灵轨迹采样间隔（秒）。 */
export const FLIGHT_TRACE_STEP_SEC = 0.5;
/** 幽灵轨迹最大采样点数（防止存档无限膨胀）。 */
export const FLIGHT_TRACE_MAX_SAMPLES = 480;

// ---------------------------------------------------------------------------
// 部件 → 物理通道
// ---------------------------------------------------------------------------

/** 部件等级的归一化比例（0–1）。 */
function levelRatio(level: number): number {
  const v = Number.isFinite(level) ? level : 0;
  if (v <= 0) return 0;
  if (v >= 50) return 1;
  return v / 50;
}

/**
 * 4 部件等级 → 飞行物理修正系数。
 * 发动机 → 推力倍率（0.70 → 1.00）；整流罩 → 阻力倍率（1.35 → 0.85，越小越滑）；
 * 隔热罩 → 抗热倍率（0.80 → 1.60，越大升温越慢）；尾翼 → 散热倍率（0.70 → 1.70）。
 */
export function partPhysicsFromLevels(levels: RocketPartLevels): PartPhysics {
  const src = levels ?? ({} as RocketPartLevels);
  return {
    thrust: 0.8 + 0.2 * levelRatio(src.engine ?? 0),
    drag: 1.35 - 0.5 * levelRatio(src.fairing ?? 0),
    heat: 0.8 + 0.8 * levelRatio(src.heatShield ?? 0),
    cooling: 0.7 + 1.0 * levelRatio(src.fins ?? 0),
  };
}

// ---------------------------------------------------------------------------
// 里程碑目标
// ---------------------------------------------------------------------------

/** 下一个尚未领取的里程碑（全部领取后返回最高一档）。 */
export function nextUnclaimedMilestone(claimed: readonly number[]): AltitudeMilestone {
  const done = new Set(claimed ?? []);
  for (const m of ALTITUDE_MILESTONES) {
    if (!done.has(m.km)) return m;
  }
  return ALTITUDE_MILESTONES[ALTITUDE_MILESTONES.length - 1];
}

// ---------------------------------------------------------------------------
// 飞行计划
// ---------------------------------------------------------------------------

/** 起飞画面底部的部件徽章。 */
export interface FlightPartBadge {
  id: RocketPartId;
  name: string;
  level: number;
  tier: number;
  tierLabel: string;
  /** 当前已提供的航程增量（公里）。 */
  km: number;
  /** 再升一级可获得的航程增量（公里）。 */
  kmNext: number;
  /** 物理作用短标签。 */
  physics: string;
}

/** 一次升空任务的完整计划（界面与物理层共用同一份数据）。 */
export interface FlightPlan {
  rocketId: RocketId;
  rocketName: string;
  /** 有效航程（公里）：火箭基准 + 4 部件航程增量。 */
  rangeKm: number;
  /** 本次目标里程碑。 */
  target: AltitudeMilestone;
  targetKm: number;
  targetTitle: string;
  /** 目标占走廊的比例（0–1）。 */
  targetFraction: number;
  /** 有效航程是否足以够到目标里程碑。 */
  reachable: boolean;
  /** 个人历史最佳（公里）。 */
  bestKm: number;
  badges: FlightPartBadge[];
  /** 增程系数：1 = 常规，>1 = 激励视频「增程重试」带来的额外推力与燃料。 */
  boost: number;
  config: AscentConfig;
}

/** 4 个部件在飞行物理中的作用说明。 */
const PHYSICS_LABEL: Record<RocketPartId, string> = {
  engine: '推力',
  fairing: '减阻',
  fins: '散热',
  heatShield: '抗热',
};

/**
 * 根据存档与火箭型号生成一次飞行计划。
 *
 * @param boost 增程系数（1 = 常规）。激励视频「增程重试」会给 1.3：
 * 推力 +30%、燃料 +13.5%，走廊内的物理峰值随之抬高，
 * 线性映射回真实公里后即可飞得更高。
 */
export function flightPlan(state: GameState, rocketId: RocketId, boost = 1): FlightPlan {
  const def = ROCKETS[rocketId];
  const levels: RocketPartLevels = state.rockets[rocketId]?.parts ?? {
    engine: 0,
    fairing: 0,
    fins: 0,
    heatShield: 0,
  };
  const rangeKm = effectiveRangeKm(state, rocketId);
  const claimed = state.flags.claimedMilestones ?? [];
  const target = nextUnclaimedMilestone(claimed);
  const rawFraction = rangeKm > 0 ? target.km / rangeKm : 1;
  const reachable = rawFraction <= 1;
  const targetFraction = Math.max(0.05, Math.min(1, rawFraction));
  const b = Math.max(1, Number.isFinite(boost) ? boost : 1);

  const badges: FlightPartBadge[] = def.parts.map((part, idx) => {
    const level = levels[part.id] ?? 0;
    return {
      id: part.id,
      name: part.name,
      level,
      tier: partTierIndex(level),
      tierLabel: partTierLabel(level),
      km: partRangeKm(rocketId, idx, level),
      kmNext: partRangeKm(rocketId, idx, level + 1) - partRangeKm(rocketId, idx, level),
      physics: PHYSICS_LABEL[part.id],
    };
  });

  const config: AscentConfig = {
    targetKm: targetFraction * FLIGHT_CORRIDOR_KM,
    thrustAccel: CORRIDOR_THRUST_ACCEL * b,
    massFactor: 1,
    fuelSeconds: CORRIDOR_FUEL_SECONDS * (1 + (b - 1) * 0.45),
    dragCoef: CORRIDOR_DRAG_COEF,
    heatCoef: CORRIDOR_HEAT_COEF,
    coolCoef: CORRIDOR_COOL_COEF,
    overheatThreshold: CORRIDOR_OVERHEAT_THRESHOLD,
    hardOverheat: CORRIDOR_HARD_OVERHEAT,
    graceSeconds: CORRIDOR_GRACE_SECONDS,
    separationKm: FLIGHT_CORRIDOR_KM * CORRIDOR_SEPARATION_RATIO,
    secondStageBoost: CORRIDOR_STAGE2_BOOST,
    lowAltProtectKm: CORRIDOR_PROTECT_UNITS / 1000,
    parts: partPhysicsFromLevels(levels),
    gravityScale: CORRIDOR_GRAVITY_SCALE,
    densityScaleHeightM: CORRIDOR_DENSITY_HEIGHT,
    seaLevelDensity: 1.225,
  };

  return {
    rocketId,
    rocketName: def.name,
    rangeKm,
    target,
    targetKm: target.km,
    targetTitle: target.title,
    targetFraction,
    reachable,
    bestKm: state.flags.bestFlightAltitudeKm ?? 0,
    badges,
    boost: b,
    config,
  };
}

/** 走廊高度 → 真实公里（按有效航程线性映射）。 */
export function corridorKm(plan: FlightPlan, altM: number): number {
  const alt = Math.max(0, Number.isFinite(altM) ? altM : 0);
  return (alt / FLIGHT_CORRIDOR_UNITS) * plan.rangeKm;
}

/** 真实公里 → 走廊高度（用于绘制标尺与幽灵轨迹）。 */
export function kmToCorridor(plan: FlightPlan, km: number): number {
  if (plan.rangeKm <= 0) return 0;
  return (Math.max(0, km) / plan.rangeKm) * FLIGHT_CORRIDOR_UNITS;
}

/** 幽灵轨迹采样：按固定间隔记录走廊高度比例（0–1）。 */
export function sampleTrace(
  state: AscentTraceState,
  elapsedSec: number,
  altM: number,
): AscentTraceState {
  const step = FLIGHT_TRACE_STEP_SEC;
  const next = Math.floor(elapsedSec / step) + 1;
  const samples = state.samples.slice();
  while (samples.length < next && samples.length < FLIGHT_TRACE_MAX_SAMPLES) {
    samples.push(Math.max(0, Math.min(1, altM / FLIGHT_CORRIDOR_UNITS)));
  }
  return { samples };
}

/** 轨迹采样容器。 */
export interface AscentTraceState {
  samples: number[];
}
