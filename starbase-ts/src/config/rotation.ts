/**
 * R4 · 常驻轮换引擎 · 配置与纯常量（零 UI、零副作用）。
 *
 * 核心概念
 * - **epoch 日序号**（dayIndex）：以 `ROTATION_EPOCH_MS`（UTC 2026-01-01 00:00:00）为对齐点，
 *   叠加 **固定 UTC+8 偏移** 后取整除自然日长度得到的整数。全局（含东西半球）玩家在同一个
 *   日历日切日，避免"白天/黑夜"造成的签到错位。
 * - **签到循环**（7 天）：连续签到的第 N 天给出 `ROTATION_SIGNIN_REWARDS[(N-1) % 7]`。
 * - **累计档位**（28 天）：同一条连续记录累计到 7 / 14 / 21 / 28 天时各发一次
 *   `ROTATION_CUMULATIVE_REWARDS`，连续记录被打断（断签 ≥ 2 天）则重新累计。
 * - **每周增益窗口**：每个 7 天周期的前 `ROTATION_WEEKLY_BOOST_DAYS` 天为增益窗口。
 * - **每日天气**：与 `config/v3.ts` 的 `WEATHERS` 共用同一套 id（只读引用，不改动 v3.ts）。
 *
 * 本文件只允许出现纯函数与常量；任何随机性都必须来自"种子的哈希"，禁止 `Math.random`。
 */
import type { WeatherId } from '../core/types';
import { WEATHERS } from './v3';

/** 轮换 epoch 起点（毫秒）：UTC 2026-01-01 00:00:00。 */
export const ROTATION_EPOCH_MS: number = Date.UTC(2026, 0, 1);

/**
 * 固定时区偏移（毫秒）：UTC+8。
 * 所有自然日切分都以 `nowMs + ROTATION_TZ_OFFSET_MS - ROTATION_EPOCH_MS` 对 epoch 取整除，
 * 因此 UTC+8 的 00:00 正好是日序号边界。
 */
export const ROTATION_TZ_OFFSET_MS: number = 8 * 60 * 60 * 1000;

/** 自然日长度（毫秒）。 */
export const ROTATION_DAY_MS: number = 24 * 60 * 60 * 1000;

/** 签到循环天数。 */
export const ROTATION_SIGNIN_CYCLE_DAYS = 7;
/** 累计进度奖励周期天数（7/14/21/28 四档）。 */
export const ROTATION_CUMULATIVE_DAYS = 28;
/** 断签宽限天数：断签 1 天连续记录保留，断签 ≥ 2 天归零重新累计。 */
export const ROTATION_GRACE_DAYS = 1;
/** 每周增益窗口持续天数（每个 7 天周期的前 N 天）。 */
export const ROTATION_WEEKLY_BOOST_DAYS = 2;
/** 增益窗口内的收益倍率。 */
export const ROTATION_WEEKLY_BOOST_INCOME_MULT = 1.25;
/** 增益窗口内的速度倍率。 */
export const ROTATION_WEEKLY_BOOST_SPEED_MULT = 1.15;
/** 现金竞速时长（秒）。 */
export const ROTATION_RACE_DURATION_SEC = 1800;
/** 每日培训点发放上限（防止无限刷点）。 */
export const ROTATION_TRAINING_POINTS_PER_DAY = 3;

/** 轮换奖励结构：现金 / 科研 / 声望 / 培训点。 */
export interface RotationReward {
  cash: number;
  science: number;
  rep: number;
  trainingPoints: number;
}

/** 7 天签到循环奖励（随连续天数递增）。 */
export const ROTATION_SIGNIN_REWARDS: RotationReward[] = [
  { cash: 2000, science: 600, rep: 20, trainingPoints: 1 },
  { cash: 3200, science: 900, rep: 26, trainingPoints: 1 },
  { cash: 4800, science: 1400, rep: 34, trainingPoints: 2 },
  { cash: 7000, science: 2000, rep: 45, trainingPoints: 2 },
  { cash: 9800, science: 2800, rep: 58, trainingPoints: 2 },
  { cash: 13500, science: 3800, rep: 74, trainingPoints: 3 },
  { cash: 20000, science: 5600, rep: 100, trainingPoints: 3 },
];

/** 28 天累计进度奖励（对应第 7 / 14 / 21 / 28 天档位）。 */
export const ROTATION_CUMULATIVE_REWARDS: RotationReward[] = [
  { cash: 12000, science: 3000, rep: 60, trainingPoints: 1 },
  { cash: 26000, science: 6500, rep: 130, trainingPoints: 1 },
  { cash: 45000, science: 11000, rep: 220, trainingPoints: 2 },
  { cash: 80000, science: 20000, rep: 380, trainingPoints: 3 },
];

/** 现金竞速胜利奖励（失败无惩罚）。 */
export const ROTATION_RACE_REWARD: RotationReward = {
  cash: 30000,
  science: 8000,
  rep: 150,
  trainingPoints: 2,
};

/** 轮换状态（可整体存档）。 */
export interface RotationState {
  /** 已处理到的 epoch 日序号（幂等依据）。 */
  lastProcessedDay: number;
  /** 最近一次签到的 epoch 日序号；-1 表示从未签到。 */
  lastSignInDay: number;
  /** 当前连续签到天数（连续记录长度，累计档位依据）。 */
  streak: number;
  /** 累计签到总天数（跨周目不清零）。 */
  totalSignInDays: number;
  /** 已领取的 28 天累计档位（1..4，0 表示当前连续记录尚未领取）。 */
  cumulativeClaimed: number;
  /** 累计进度中断次数（断签 ≥2 天时 +1）。 */
  brokenStreakCount: number;
  /** 每日天气分配缓存：day -> weatherId。 */
  dailyWeather: Record<string, string>;
  /** 竞速状态。 */
  race: {
    /** 进行中的竞速结束时间戳（毫秒）；0 表示无。 */
    endAt: number;
    /** 本轮起始现金。 */
    startCash: number;
    /** 本轮对手起始现金。 */
    opponentStartCash: number;
    /** 本轮对手增速（现金/秒）。 */
    opponentRate: number;
    /** 本轮种子。 */
    seed: number;
    /** 结算结果：'none' | 'win' | 'lose'。 */
    result: 'none' | 'win' | 'lose';
    /** 是否已结算。 */
    settled: boolean;
  };
}

/** 默认轮换状态（全新档案）。 */
export const DEFAULT_ROTATION_STATE: RotationState = {
  lastProcessedDay: -1,
  lastSignInDay: -1,
  streak: 0,
  totalSignInDays: 0,
  cumulativeClaimed: 0,
  brokenStreakCount: 0,
  dailyWeather: {},
  race: {
    endAt: 0,
    startCash: 0,
    opponentStartCash: 0,
    opponentRate: 0,
    seed: 0,
    result: 'none',
    settled: false,
  },
};

/** 天气 id 顺序（与 `config/v3.ts` 的 `WEATHER_CYCLE` 一致）。 */
const WEATHER_ORDER: WeatherId[] = ['clear', 'jet', 'storm', 'alignment'];

/** 每日天气的可感知描述（发射窗口差异）。 */
const WEATHER_LABELS: Record<WeatherId, string> = {
  clear: '大气平稳，发射可靠性窗口好',
  jet: '风切变增强，整备耗时增加、窗口偏窄',
  storm: '雷电紧急溢价窗口，风险高但溢价高',
  alignment: '深空测控增益窗口，深空收益与载重提升',
};

/**
 * FNV-1a 风格 32 位整数混合（确定性，无 `Math.random`）。
 * 同一组输入永远得到同一输出。
 */
export function rotationHash32(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const v of values) {
    const x = v | 0;
    for (let i = 0; i < 4; i += 1) {
      h ^= (x >>> (i * 8)) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * 由种子派生的 [0, 1) 确定性伪随机（线性同余 + 雪崩混合）。
 * 禁止使用 `Math.random`，保证"同种子 + 同参数 → 同结果"。
 */
export function rotationRandom01(seed: number, salt = 0): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b9)) >>> 0;
  x = (Math.imul(x, 0x41c64e6d) + 0x3039) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x2545f491) >>> 0;
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

/** epoch 日序号（自然日）：固定 UTC+8 偏移，保证全球同一日历日切日。 */
export function rotationDayIndex(nowMs: number): number {
  const ms = Number.isFinite(nowMs) ? nowMs : 0;
  return Math.floor((ms + ROTATION_TZ_OFFSET_MS - ROTATION_EPOCH_MS) / ROTATION_DAY_MS);
}

/** 日序号在 7 天签到循环中的位置（0..6，日历锚点）。 */
export function rotationCycleDay(dayIndex: number): number {
  const d = Math.floor(Number.isFinite(dayIndex) ? dayIndex : 0);
  return ((d % ROTATION_SIGNIN_CYCLE_DAYS) + ROTATION_SIGNIN_CYCLE_DAYS) % ROTATION_SIGNIN_CYCLE_DAYS;
}

/** 日序号在 28 天累计周期中的位置（0..27；档位落在 7/14/21/28）。 */
export function rotationCumulativeProgress(dayIndex: number): number {
  const d = Math.floor(Number.isFinite(dayIndex) ? dayIndex : 0);
  return ((d % ROTATION_CUMULATIVE_DAYS) + ROTATION_CUMULATIVE_DAYS) % ROTATION_CUMULATIVE_DAYS;
}

/** 该 4 天分块的天气排列（确定性 Fisher-Yates，保证块内不重复）。 */
function baseWeatherPermutation(block: number): WeatherId[] {
  const arr: WeatherId[] = WEATHER_ORDER.slice();
  const seed = rotationHash32(block, 0x57415448);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rotationRandom01(seed, i) * (i + 1)) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** 分块排列（跨块边界也不重复：与上一块末尾相同时交换前两位）。 */
function weatherPermutation(block: number): WeatherId[] {
  const perm = baseWeatherPermutation(block);
  if (block > 0) {
    const prev = baseWeatherPermutation(block - 1);
    if (perm[0] === prev[prev.length - 1]) {
      const tmp = perm[0];
      perm[0] = perm[1];
      perm[1] = tmp;
    }
  }
  return perm;
}

/** 每日天气 id（与 `WEATHERS` 的 id 对齐）：'clear' | 'jet' | 'storm' | 'alignment'。 */
export function dailyWeatherId(dayIndex: number): string {
  const d = Math.floor(Number.isFinite(dayIndex) ? dayIndex : 0);
  const block = Math.floor(d / WEATHER_ORDER.length);
  const idx = ((d % WEATHER_ORDER.length) + WEATHER_ORDER.length) % WEATHER_ORDER.length;
  return weatherPermutation(block)[idx];
}

/**
 * 当日发射窗口顺序：以每日轮换事件选出的「当日主天气」开头，其余三种按固定顺序补齐。
 *
 * 关键口径：一天之内四种天气各占等量窗口 —— 每日轮换改变的是窗口排布与首窗，
 * 而不是让某一种天气长期霸占，因此经济曲线不会被某一种天气系统性放大或压缩
 * （正式经济蒙特卡洛要求可复现、无天气偏置）。
 */
export function dailyWeatherOrder(featured: string): WeatherId[] {
  const main = (WEATHER_ORDER as string[]).indexOf(featured) >= 0 ? (featured as WeatherId) : WEATHER_ORDER[0];
  return [main, ...WEATHER_ORDER.filter((w) => w !== main)];
}

/** 每日天气的可感知中文短描述（发射窗口差异）。 */
export function dailyWeatherLabel(dayIndex: number): string {
  const id = dailyWeatherId(dayIndex) as WeatherId;
  const def = WEATHERS[id];
  const name = def ? def.name : id;
  return `${name} · ${WEATHER_LABELS[id] ?? ''}`;
}

/** 该日是否处于每周增益窗口（每个 7 天周期的前 N 天）。 */
export function weeklyBoostActive(dayIndex: number): boolean {
  return rotationCycleDay(dayIndex) < ROTATION_WEEKLY_BOOST_DAYS;
}

/** 把任意输入规整为合法的 `RotationState`（永不抛异常）。 */
export function normalizeRotationState(raw: unknown): RotationState {
  const src: Record<string, unknown> =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const readInt = (value: unknown, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.trunc(value);
  };
  const readNum = (value: unknown, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return value;
  };
  const clamp = (value: number, lo: number, hi: number): number =>
    value < lo ? lo : value > hi ? hi : value;

  const maxTier = ROTATION_CUMULATIVE_DAYS / ROTATION_SIGNIN_CYCLE_DAYS;

  const dailyWeather: Record<string, string> = {};
  const dw = src.dailyWeather;
  if (dw && typeof dw === 'object' && !Array.isArray(dw)) {
    for (const key of Object.keys(dw as Record<string, unknown>)) {
      const value = (dw as Record<string, unknown>)[key];
      if (!/^-?\d+$/.test(key)) continue;
      if (typeof value !== 'string') continue;
      if ((WEATHER_ORDER as string[]).indexOf(value) < 0) continue;
      dailyWeather[key] = value;
    }
  }

  const raceSrc: Record<string, unknown> =
    src.race && typeof src.race === 'object' && !Array.isArray(src.race)
      ? (src.race as Record<string, unknown>)
      : {};
  const raceResult: 'none' | 'win' | 'lose' =
    raceSrc.result === 'win' || raceSrc.result === 'lose' ? raceSrc.result : 'none';

  return {
    lastProcessedDay: readInt(src.lastProcessedDay, DEFAULT_ROTATION_STATE.lastProcessedDay),
    lastSignInDay: readInt(src.lastSignInDay, DEFAULT_ROTATION_STATE.lastSignInDay),
    streak: Math.max(0, readInt(src.streak, DEFAULT_ROTATION_STATE.streak)),
    totalSignInDays: Math.max(0, readInt(src.totalSignInDays, DEFAULT_ROTATION_STATE.totalSignInDays)),
    cumulativeClaimed: clamp(readInt(src.cumulativeClaimed, 0), 0, maxTier),
    brokenStreakCount: Math.max(0, readInt(src.brokenStreakCount, 0)),
    dailyWeather,
    race: {
      endAt: Math.max(0, readInt(raceSrc.endAt, 0)),
      startCash: Math.max(0, readNum(raceSrc.startCash, 0)),
      opponentStartCash: Math.max(0, readNum(raceSrc.opponentStartCash, 0)),
      opponentRate: Math.max(0, readNum(raceSrc.opponentRate, 0)),
      seed: readInt(raceSrc.seed, 0),
      result: raceResult,
      settled: raceSrc.settled === true,
    },
  };
}
