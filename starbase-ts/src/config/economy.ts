/**
 * 经济模式总开关。
 * R4 封版：`TESTING_ECONOMY.enabled` 已置为 false —— 正式构建、正式试玩默认走
 * `NORMAL_ECONOMY`（0.4× 收入 / 1× 成本）的完整长线平衡曲线；
 * 需要速通验证的单元测试与 QA 探针改用下方显式声明的 `QA_ECONOMY`（同一份数值，独立开关）。
 */
export interface TestingEconomyConfig {
  enabled: boolean;
  incomeMultiplier: number;
  costMultiplier: number;
}

export const TESTING_ECONOMY: TestingEconomyConfig = {
  enabled: false,
  incomeMultiplier: 10,
  costMultiplier: 0.1,
};

/**
 * QA / 单元测试专用快速经济（×10 收入、÷10 成本）。
 * 仅被 `tests/**` 与本地探针引用，不参与运行时默认值：正式页面拿到的永远是
 * `TESTING_ECONOMY`（enabled=false → 正式倍率），因此不存在「提审仍按测试经济跑」。
 */
export const QA_ECONOMY: TestingEconomyConfig = {
  enabled: true,
  incomeMultiplier: 10,
  costMultiplier: 0.1,
};

/** 用于长线平衡模拟的正式经济参数（与默认开关解耦）。 */
export const NORMAL_ECONOMY: TestingEconomyConfig = {
  enabled: false,
  // 正式经济收入倍率 0.4：每次上线 4 分钟、每日 4 次；T1 探空火箭单次基础发射成本 ¥90，使开局四相位风险调整后的期望为正，避免上线反而亏钱。
  incomeMultiplier: 0.4,
  costMultiplier: 1,
};

/**
 * 读取生效的收入倍率。
 *
 * 关键：`enabled` 必须真正参与判定 —— 历史上这里直接返回 cfg.incomeMultiplier，
 * 导致「把 TESTING_ECONOMY.enabled 改成 false 即可切回正式经济」成为假开关，
 * 提审后仍按 10 倍收入 / 0.1 倍成本运行（见 SB-REVIEW-01 §1.3）。
 */
export function getIncomeMultiplier(cfg: TestingEconomyConfig = TESTING_ECONOMY): number {
  return cfg.enabled ? cfg.incomeMultiplier : NORMAL_ECONOMY.incomeMultiplier;
}

/** 读取生效的成本倍率（同上，enabled 必须参与判定）。 */
export function getCostMultiplier(cfg: TestingEconomyConfig = TESTING_ECONOMY): number {
  return cfg.enabled ? cfg.costMultiplier : NORMAL_ECONOMY.costMultiplier;
}

/** 当前是否处于测试经济（供构建门禁与审计脚本读取）。 */
export function isTestingEconomyActive(cfg: TestingEconomyConfig = TESTING_ECONOMY): boolean {
  return cfg.enabled === true;
}

export const ECONOMY_NOTES = {
  startingCash: 1600,
  /** R3：离线结算基础效率定稿为 50%（激励视频双领 = 100%）。 */
  offlineEfficiency: 0.5,
  baseOfflineCapHours: 4,
  /** R3：离线上限最高 12 小时（成长区间 8–12h）。 */
  maxOfflineCapHours: 12,
  /** R3：系统时钟前跳超过该秒数时，整段按离线公式结算。 */
  offlineClockJumpSec: 120,
  manualBoost: 0.18,
  manualBoostEnergyCost: 0,
  boostDurationSec: 120,
  boostMultiplier: 2,
} as const;

/** 星港工业流水线基础参数（与货币倍率解耦，单位：件、秒、升）。 */
export const INDUSTRY = {
  manualWorkshopRate: 0.34,
  manualPartsCap: 24,
  basePropellantRate: 0.62,
  basePropellantCap: 60,
  padManualPartsRate: 0.5,
  padFuelRateBase: 1.15,
  padFuelRateCryoBase: 1.25,
  padFuelRateCryoPerLv: 0.15,
  padPrepRateBase: 0.1,
  padCooldownBase: 2.5,
  padCooldownPerLv: 0.06,
  tapPrepBoost: 0.16,
  tapWorkshopBoost: 0.45,
  tapBuildBoost: 0.25,
  factoryBaseRate: 0.55,
  factorySpeedPerLv: 0.16,
  factoryQualityRevenuePerLv: 0.022,
  factoryStorageBase: 16,
  factoryStoragePerLv: 6,
  transportTripRateBase: 0.55,
  transportSpeedPerLv: 0.12,
  transportMaintPerLv: 0.05,
  transportCapacityBase: 3,
  transportCapacityPerLv: 2,
  vabBasePartsPerSec: 0.48,
  vabEfficiencyPerLv: 0.14,
  vabCalibrationRevenuePerLv: 0.018,
  vabStationThresholds: [6, 16],
  vabKitBaseCap: 2,
  cryoBaseRate: 1.15,
  cryoSpeedPerLv: 0.13,
  cryoPurityRevenuePerLv: 0.014,
  cryoTankBase: 60,
  cryoTankPerLv: 40,
  asdsRefurbSpeedPerLv: 0.12,
  asdsReusePerLv: 0.02,
  asdsDockThresholds: [8, 18],
  asdsBaseDockSlots: 2,
  asdsBaseRecoveryChance: 0.55,
  asdsBaseReuseDiscount: 0.35,
  asdsMaxReuseDiscount: 0.7,
  refurbBaseSec: 18,
  refurbPerTierSec: 6,
  pad1PrepPerLv: 0.12,
  pad1QualityRevenuePerLv: 0.018,
  pad2PrepPerLv: 0.12,
  pad2PrecisionRevenuePerLv: 0.024,
  rocketEngineRevenuePerLv: 0.02,
  rocketAirframePayloadPerLv: 0.015,
  rocketAvionicsSciencePerLv: 0.015,
  rocketAvionicsRecoveryPerLv: 0.01,
  stationLevelOutputPerLv: 0.12,
  maxOfflineHours: 16,
} as const;

export interface RewardBundle {
  cash: number;
  science: number;
  rep: number;
}

/** 阶段里程碑宝箱（建造完成 Stage N 后可领取）。 */
export const STAGE_MILESTONE_CHESTS: Record<number, RewardBundle> = {
  1: { cash: 320, science: 3, rep: 1 },
  2: { cash: 760, science: 7, rep: 3 },
  3: { cash: 1900, science: 16, rep: 7 },
  4: { cash: 5200, science: 40, rep: 16 },
  5: { cash: 28000, science: 100, rep: 40 },
  6: { cash: 180000, science: 260, rep: 90 },
};

/** 每日签到 7 日循环奖励。 */
export const DAILY_CHECKIN_REWARDS: RewardBundle[] = [
  { cash: 2600, science: 25, rep: 10 },
  { cash: 5200, science: 45, rep: 16 },
  { cash: 9800, science: 80, rep: 24 },
  { cash: 18000, science: 140, rep: 36 },
  { cash: 32000, science: 240, rep: 52 },
  { cash: 56000, science: 420, rep: 80 },
  { cash: 120000, science: 900, rep: 160 },
];

/** 挑战模式参数。 */
export const CHALLENGE_CONFIG = {
  flight: {
    maxDurationSec: 34,
    stagingWindowStart: 9,
    stagingWindowEnd: 18,
    optimalStagingAt: 13.5,
    fairingWindowStart: 8,
    fairingWindowEnd: 16,
    optimalFairingAt: 11.5,
    baseAltitudeKm: 80,
    boostThrottle: 1.0,
    idleThrottle: 0.35,
    overheatLimit: 100,
    overheatPerSecAtFull: 9,
    coolPerSec: 14,
    milestoneAltitudesKm: [40, 80, 140, 220, 360],
    baseScience: 18,
    baseCash: 3200,
    baseRep: 8,
  },
  landing: {
    startAltitudeM: 2600,
    startVelocity: -46,
    gravity: 3.4,
    throttleAccel: 9.8,
    throttleResponse: 2.4,
    hoverAltitudeM: 160,
    platformHalfWidth: 1,
    idealTouchdownSpeed: 8,
    maxTouchdownSpeed: 26,
    maxDurationSec: 36,
    baseCash: 5200,
    baseScience: 22,
    baseRep: 10,
    grades: [
      { grade: 'S', maxSpeed: 5.5, label: '完美软着陆' },
      { grade: 'A', maxSpeed: 10, label: '精准着陆' },
      { grade: 'B', maxSpeed: 17, label: '合格着陆' },
      { grade: 'C', maxSpeed: 26, label: '硬着陆回收' },
    ],
  },
} as const;
