/**
 * 自研平衡目标常量与复算函数（唯一真源）。
 *
 * 定位：供回归断言使用的**自研数值锚点** —— 幂律成本曲线、工厂升级基价、
 * 离线结算口径、重置收益与分层缩放全部由本工程自行定义。
 *
 * 合规声明：本文档所列全部参数、公式与命名均为自研，不含任何第三方素材、
 * 第三方标识符或逆向产物；幂律成本与缩放乘法属于通用数学表达。
 *
 * 使用范围：仅由 `tests/balance-targets.test.ts` 引用，不进入生产包
 * （esbuild 只从 `src/` 入口打包），因此可放在 tests/ 下作为「测试侧真源」。
 */

/* ------------------------------------------------------------------ *
 * 1. 幂律成本模型
 * ------------------------------------------------------------------ */

/**
 * 成本 / 收入曲线的幂律参数。
 *
 * 口径：
 * - 升级成本 = 里程碑倍率 × 基价 × 增长系数^(等级-1) × 早期折扣；
 * - 每 `milestoneEveryLevels` 级触发一次 `milestoneMultiplier` 倍率；
 * - 前 8 级使用 `earlyDiscount` 阶梯折扣，之后折扣恒为 1；
 * - 单位（席位/摊位）与插槽各自是一条独立幂律曲线；
 * - 层级缩放：每升一层币值 ×`tierMoneyMult`、功率 ×`tierPowerMult`。
 */
export const BALANCE_COST_MODEL = {
  /** 里程碑倍率：每 10 级成本 ×1.5。 */
  milestoneMultiplier: 1.5,
  /** 里程碑触发间隔（级）。 */
  milestoneEveryLevels: 10,
  /** 前 8 级的早期折扣阶梯（索引 = 等级 - 1）。 */
  earlyDiscount: [0.35, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9],
  /** 单位（席位/摊位）基价。 */
  unitBaseCost: 200,
  /** 单位成本增长系数。 */
  unitCostGrowth: 4,
  /** 插槽基价。 */
  socketBaseCost: 600,
  /** 插槽成本增长系数。 */
  socketCostGrowth: 3.5,
  /** 每层币值倍率。 */
  tierMoneyMult: 30,
  /** 每层功率倍率。 */
  tierPowerMult: 10,
} as const;

/* ------------------------------------------------------------------ *
 * 2. 工厂升级基价表
 * ------------------------------------------------------------------ */

/**
 * 工厂 6 项升级的基价与增长系数。
 *
 * 口径：升级成本同样走幂律曲线（见 `computeUpgradeCost`），
 * 基价决定曲线起点，增长系数决定曲线陡峭度。
 */
export const BALANCE_FACTORY_UPGRADES = [
  { key: 'cores', baseCost: 6, costGrowth: 1.42 },
  { key: 'clock', baseCost: 8.5, costGrowth: 1.45 },
  { key: 'cooling', baseCost: 35, costGrowth: 1.22 },
  { key: 'power', baseCost: 100, costGrowth: 1.3 },
  { key: 'uplink', baseCost: 220, costGrowth: 1.3 },
  { key: 'memory', baseCost: 320, costGrowth: 1.3 },
] as const;

/* ------------------------------------------------------------------ *
 * 3. 离线结算口径
 * ------------------------------------------------------------------ */

/**
 * 离线结算口径（自研定稿）。
 *
 * - 离线收益 = 在线收益的 `efficiency` 倍（50%）；
 * - 单次离线结算的前 `capHours` 小时按该效率计入；
 * - 超出 `capHours` 的部分按 `overflowRateMultiplier` 倍速率继续计入，
 *   即按在线速率的 100% 计入；
 * - 计入窗口总量上限 `windowCapHours` 小时（4 h 常规 + 4 h 翻倍），
 *   超出部分不再累计。
 */
export const BALANCE_OFFLINE = {
  /** 离线相对在线的收益效率（0–1）。 */
  efficiency: 0.5,
  /** 常规计费段上限（小时）。 */
  capHours: 4,
  /** 超时段的速率倍率（相对常规速率）。 */
  overflowRateMultiplier: 2,
  /** 计入窗口总时长上限（小时）。 */
  windowCapHours: 8,
} as const;

/* ------------------------------------------------------------------ *
 * 4. 重置（Prestige）收益
 * ------------------------------------------------------------------ */

/**
 * 重置收益参数：收益 = floor(待结算量 × gainCoefficient × (当前量 / thresholdBase)^exponent)。
 */
export const BALANCE_PRESTIGE = {
  /** 收益系数。 */
  gainCoefficient: 25,
  /** 收益曲线拐点基数。 */
  thresholdBase: 3.5e8,
  /** 收益指数（<1 表示收敛）。 */
  exponent: 0.25,
} as const;

/* ------------------------------------------------------------------ *
 * 5. 分层缩放表
 * ------------------------------------------------------------------ */

/**
 * 分层缩放：第 N 层的币值 / 功率倍率 = 层级倍率^(N-1)。
 * 与 `BALANCE_COST_MODEL.tierMoneyMult / tierPowerMult` 必须自洽（回归断言覆盖）。
 */
export const BALANCE_SCALE = {
  tiers: [
    { tier: 1, moneyMult: 1, powerMult: 1 },
    { tier: 2, moneyMult: 30, powerMult: 10 },
    { tier: 3, moneyMult: 900, powerMult: 100 },
  ],
} as const;

/* ------------------------------------------------------------------ *
 * 6. 复算函数（通用数学，参数全部来自上方常量）
 * ------------------------------------------------------------------ */

export interface UpgradeCostOptions {
  /** 是否套用早期折扣阶梯，默认 true。 */
  earlyDiscount?: boolean;
  /** 里程碑倍率覆盖值。 */
  milestoneMultiplier?: number;
  /** 里程碑间隔覆盖值。 */
  milestoneEveryLevels?: number;
}

/**
 * 幂律升级成本 = 里程碑倍率 × 基价 × 增长^(等级-1) × 早期折扣。
 */
export function computeUpgradeCost(
  baseCost: number,
  costGrowth: number,
  level: number,
  opts: UpgradeCostOptions = {},
): number {
  const multiplier = opts.milestoneMultiplier ?? BALANCE_COST_MODEL.milestoneMultiplier;
  const every = opts.milestoneEveryLevels ?? BALANCE_COST_MODEL.milestoneEveryLevels;
  const milestone = Math.pow(multiplier, Math.floor(level / every));
  const discount = opts.earlyDiscount === false ? 1 : (BALANCE_COST_MODEL.earlyDiscount[level - 1] ?? 1);
  return milestone * baseCost * Math.pow(costGrowth, level - 1) * discount;
}

/** 单位（席位/摊位）价格 = 基价 × 增长^(n-1)。 */
export function computeUnitCost(
  n: number,
  base: number = BALANCE_COST_MODEL.unitBaseCost,
  growth: number = BALANCE_COST_MODEL.unitCostGrowth,
): number {
  return base * Math.pow(growth, n - 1);
}

/** 插槽价格 = 基价 × 增长^(n-1)。 */
export function computeSocketCost(
  n: number,
  base: number = BALANCE_COST_MODEL.socketBaseCost,
  growth: number = BALANCE_COST_MODEL.socketCostGrowth,
): number {
  return base * Math.pow(growth, n - 1);
}

/** 第 tier 层的币值倍率。 */
export function computeTierMoneyMult(tier: number): number {
  return Math.pow(BALANCE_COST_MODEL.tierMoneyMult, tier - 1);
}

/** 第 tier 层的功率倍率。 */
export function computeTierPowerMult(tier: number): number {
  return Math.pow(BALANCE_COST_MODEL.tierPowerMult, tier - 1);
}

/**
 * 离线收益复算。
 *
 * @param onlineIncomePerSec 在线每秒收入
 * @param offlineSec 离线时长（秒）
 * @returns 本次离线结算计入的收入
 */
export function computeOfflineReward(onlineIncomePerSec: number, offlineSec: number): number {
  const windowSec = Math.min(offlineSec, BALANCE_OFFLINE.windowCapHours * 3600);
  const baseSec = Math.min(windowSec, BALANCE_OFFLINE.capHours * 3600);
  const overflowSec = windowSec - baseSec;
  const baseRate = BALANCE_OFFLINE.efficiency;
  const overflowRate = baseRate * BALANCE_OFFLINE.overflowRateMultiplier;
  return onlineIncomePerSec * (baseSec * baseRate + overflowSec * overflowRate);
}

/**
 * 重置收益复算 = floor(待结算量 × 收益系数 × (当前量 / 拐点基数)^指数)。
 */
export function computePrestigeGain(
  pending: number,
  current: number,
  opts: { gainCoefficient?: number; thresholdBase?: number; exponent?: number } = {},
): number {
  const k = opts.gainCoefficient ?? BALANCE_PRESTIGE.gainCoefficient;
  const base = opts.thresholdBase ?? BALANCE_PRESTIGE.thresholdBase;
  const exp = opts.exponent ?? BALANCE_PRESTIGE.exponent;
  if (current < base) return 0;
  return Math.floor(pending * k * Math.pow(current / base, exp));
}
