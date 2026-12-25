import {
  ECONOMY_NOTES,
  INDUSTRY,
  TESTING_ECONOMY,
  getCostMultiplier,
  getIncomeMultiplier,
  type TestingEconomyConfig,
} from '../config/economy';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import { TECHS, TECH_MAP } from '../config/tech';
import { CREW } from '../config/crew';
import { crewPostDef, crewSpecialtyDef } from '../config/crewPosts';
import { codexBonus, postUnlocked, specialtyLevelGain, type PostUnlockFlags } from './crewCore';
import { ROTATION_WEEKLY_BOOST_INCOME_MULT, ROTATION_WEEKLY_BOOST_SPEED_MULT, dailyWeatherOrder } from '../config/rotation';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import { QUALIFICATION_THRESHOLDS } from '../config/contracts';
import { milestoneBonusMult } from '../config/milestones';
import {
  ACHIEVEMENT_GLOBAL_BONUS,
  MAINTENANCE_MAX_SEC,
  MAINTENANCE_MIN_SEC,
  ACCIDENT_LEARNING_MAX,
  INSURANCE_PAYOUT_RATE,
  INSURANCE_PREMIUM_RATE,
  MILESTONE_STEP,
  PROTOCOLS,
  RISK_TIERS,
  STATION_MILESTONE_MULT,
  SUBSYSTEM_MILESTONE_MULT,
  TRACK_MILESTONE_MULT,
  WEATHERS,
  WEATHER_CYCLE,
  WEATHER_PERIOD_SEC,
  flightDurationForTier,
  milestoneFactor,
  weatherAt,
} from '../config/v3';
import type { EventModifier, WeatherId } from './types';
import type {
  CrewEffectKey,
  CrewSlot,
  ExpeditionId,
  FacilityId,
  GameState,
  PadId,
  RocketId,
  StationModuleId,
  TechEffectKey,
} from './types';

export interface BottleneckInfo {
  code: string;
  label: string;
  detail: string;
  advice: string;
  severity: 'info' | 'warn' | 'ok';
}

export interface DerivedStats {
  incomeMult: number;
  costMult: number;
  facilityLevel: Record<FacilityId, number>;
  factoryRate: number;
  factoryStorage: number;
  factoryQualityRevenue: number;
  transportTripsPerSec: number;
  transportCapacity: number;
  transportThroughput: number;
  vabPartsPerSec: number;
  vabStations: number;
  vabKitCap: number;
  vabCalibrationRevenue: number;
  cryoRate: number;
  cryoFuelCap: number;
  padFuelRate: number;
  cryoPurityRevenue: number;
  padPrepRate: Record<PadId, number>;
  padCooldown: Record<PadId, number>;
  pad1QualityRevenue: number;
  pad2PrecisionRevenue: number;
  publicCashPerSec: number;
  launchCostMod: number;
  scienceMult: number;
  repMult: number;
  contractRewardMult: number;
  contractProgressBonus: number;
  recoveryChance: number;
  recoveryTolerance: number;
  reuseDiscount: number;
  refurbSpeed: number;
  refurbDockSlots: number;
  stationIncomeMult: number;
  offlineCapHours: number;
  offlineEfficiency: number;
  medalBonus: number;
  boostActive: boolean;
  qualificationLevel: number;
  stationCashPerMin: number;
  stationSciencePerMin: number;
  stationRepPerMin: number;
  depotStockCap: number;
  expCostScale: Record<string, number>;
  bottleneck: BottleneckInfo;
  achievementBonus: number;
  weatherId: ReturnType<typeof weatherAt>['id'];
  weather: ReturnType<typeof weatherAt>;
  protocolMod: number;
  accidentLearning: number;
  insurancePremiumRate: number;
}

const EMPTY_SLOT_REASON: Record<string, string> = {};

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function fmtNum(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e5) return `${(v / 1e3).toFixed(1)}K`;
  if (abs >= 1e4) return `${(v / 1e3).toFixed(2)}K`;
  if (abs >= 100) return Math.round(v).toLocaleString('en-US');
  if (abs >= 10) return (Math.round(v * 10) / 10).toFixed(abs % 1 === 0 ? 0 : 1);
  return (Math.round(v * 10) / 10).toString();
}

export function fmtInt(v: number): string {
  return Math.floor(v).toLocaleString('en-US');
}

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${h}h ${m}m`;
  }
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function fmtTimeShort(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  if (s >= 60) return `${Math.floor(s / 60)}分${(s % 60).toString().padStart(2, '0')}秒`;
  return `${s}秒`;
}

export function techEffect(state: GameState, key: TechEffectKey): number {
  let sum = 0;
  for (const id of state.tech) {
    const def = TECH_MAP[id];
    if (!def) continue;
    const v = def.effects[key];
    if (v) sum += v;
  }
  return sum;
}

export function isSlotUnlocked(state: GameState, slot: CrewSlot): boolean {
  if (slot === 'launch') return state.facilities.pad1.built;
  if (slot === 'station') return state.station.core.built;
  return state.facilities[slot].built;
}

/**
 * R4：岗位解锁旗标（由当前设施状态推导，供纯函数 `postUnlocked` 使用）。
 */
export function postUnlockFlags(state: GameState): PostUnlockFlags {
  const f = state.facilities;
  return {
    factoryBuilt: f.factory.built,
    pad1Built: f.pad1.built,
    pad2Built: f.pad2_deep.built,
    asdsBuilt: f.asds.built,
    vabBuilt: f.vab.built,
    cryoBuilt: f.cryo.built,
    transportBuilt: f.transport.built,
    stationCoreBuilt: state.station.core.built,
  };
}

/**
 * R4：单个船员的加成系数（专精增量）。
 * 专精收益按 `baseGain / n^decayExp` 递减收敛，并有等级硬上限，无法无限刷点。
 */
export function crewSpecialtyGain(state: GameState, crewId: string): number {
  const st = state.crew[crewId];
  if (!st || !st.specialty || st.specialtyLevel <= 0) return 0;
  const def = crewSpecialtyDef(st.specialty);
  let gain = 0;
  for (let lv = 1; lv <= Math.min(st.specialtyLevel, def.maxLevel); lv++) {
    gain += specialtyLevelGain(def, lv);
  }
  return gain;
}

/**
 * R4：乘员图鉴永久全局收益倍率（加法：1 + Σ 档位加成）。
 * 跨纪元保留于 `flags.crewCodex`。
 */
export function crewCodexMultiplier(state: GameState): number {
  return 1 + codexBonus((state.flags.crewCodex ?? []).length);
}

/**
 * R4：每周增益窗口倍率。
 * 增益窗口由玩家在窗口期内签到主动激活（`flags.rotationBoostUntil`），
 * 因此默认恒为 1 —— 经济曲线在任何时刻都是可复现的。
 */
export function rotationBoostMult(state: GameState, nowMs: number = Date.now()): number {
  const until = state.flags.rotationBoostUntil ?? 0;
  return until > nowMs ? ROTATION_WEEKLY_BOOST_INCOME_MULT : 1;
}

/**
 * R4：每周增益窗口的速度倍率（全局节拍）。
 */
export function rotationSpeedMult(state: GameState, nowMs: number = Date.now()): number {
  const until = state.flags.rotationBoostUntil ?? 0;
  return until > nowMs ? ROTATION_WEEKLY_BOOST_SPEED_MULT : 1;
}

/**
 * R4：当前发射窗口天气。
 * 每日轮换一次（由轮换引擎按 epoch 日序号分配），状态存于 `flags.rotationWeather`，
 * 保证派生统计不依赖墙上时钟（离线补算与蒙特卡洛都保持可复现）。
 */
export function rotationWeatherAt(state: GameState): ReturnType<typeof weatherAt> {
  const t = Math.max(0, state.gameTimeSec);
  // 每日轮换事件选出的「当日主天气」排在窗口序列首位，其余三种依次补齐；
  // 四种天气在一个循环内等量出现 → 长期经济口径不被单一天气偏置。
  const order = dailyWeatherOrder(state.flags.rotationWeather ?? '');
  const id = order[Math.floor(t / WEATHER_PERIOD_SEC) % order.length];
  const index = WEATHER_CYCLE.indexOf(id);
  return { ...WEATHERS[id], index: index < 0 ? 0 : index, remainingSec: WEATHER_PERIOD_SEC - (t % WEATHER_PERIOD_SEC) };
}

export function crewBonus(state: GameState, key: CrewEffectKey): number {
  let sum = 0;
  for (const id of Object.keys(CREW)) {
    const def = CREW[id];
    const st = state.crew[id];
    if (!st || !st.recruited) continue;
    if (def.effectKey !== key) continue;
    if (st.post) {
      // R4 岗位路径：岗位承接该技能，且岗位解锁（或旧派驻位已解锁）时生效。
      const postDef = crewPostDef(st.post);
      if (!postDef.effectKeys.includes(def.effectKey)) continue;
      const unlocked =
        postUnlocked(st.post, postUnlockFlags(state)) || isSlotUnlocked(state, def.preferredSlot);
      if (!unlocked) continue;
      sum += def.baseBonus * st.level * (1 + crewSpecialtyGain(state, id));
      continue;
    }
    if (!st.assignedSlot) continue;
    if (st.assignedSlot !== def.preferredSlot) continue;
    if (!isSlotUnlocked(state, def.preferredSlot)) continue;
    sum += def.baseBonus * st.level;
  }
  return sum;
}

export function crewBonusFor(state: GameState, crewId: string): number {
  const def = CREW[crewId];
  const st = state.crew[crewId];
  if (!def || !st || !st.recruited) return 0;
  if (st.post) {
    const postDef = crewPostDef(st.post);
    if (!postDef.effectKeys.includes(def.effectKey)) return 0;
    const unlocked = postUnlocked(st.post, postUnlockFlags(state)) || isSlotUnlocked(state, def.preferredSlot);
    if (!unlocked) return 0;
    return def.baseBonus * st.level * (1 + crewSpecialtyGain(state, crewId));
  }
  if (!st.assignedSlot) return 0;
  if (st.assignedSlot !== def.preferredSlot || !isSlotUnlocked(state, def.preferredSlot)) return 0;
  return def.baseBonus * st.level;
}

export function slotLabel(slot: CrewSlot): string {
  if (slot === 'launch') return '发射任务';
  if (slot === 'station') return '轨道空间站';
  return FACILITIES[slot].shortName;
}

export function expeditionBonus(state: GameState, key: string): number {
  let sum = 0;
  for (const id of EXPEDITION_ORDER) {
    if (!state.expeditions[id]?.completed) continue;
    const b = EXPEDITIONS[id].permanentBonus;
    if (b.key === key) sum += b.value;
  }
  return sum;
}

export function completedExpeditions(state: GameState): number {
  return EXPEDITION_ORDER.filter((id) => state.expeditions[id]?.completed).length;
}

export function facilityMaxedLevel(state: GameState, id: FacilityId): number {
  const f = state.facilities[id];
  let m = 0;
  for (const t of FACILITIES[id].tracks) m = Math.max(m, f.tracks[t.id] ?? 0);
  return m;
}

export function facilityBuildingLevel(state: GameState, id: FacilityId): number {
  if (!state.facilities[id].built) return 0;
  // 建筑等级以已建 Lv.1 为起点随最高轨成长，但不得越过轨道上限（100）显示成 Lv.101。
  const cap = Math.max(...FACILITIES[id].tracks.map((t) => t.maxLevel));
  return Math.min(cap, 1 + facilityMaxedLevel(state, id));
}

export function stationModuleLevel(state: GameState, id: StationModuleId): number {
  return state.station[id]?.built ? state.station[id].level : 0;
}

export function qualificationLevelFor(totalReputation: number): number {
  let lvl = 1;
  for (let i = 0; i < QUALIFICATION_THRESHOLDS.length; i++) {
    if (totalReputation >= QUALIFICATION_THRESHOLDS[i]) lvl = i + 1;
  }
  return lvl;
}

export function expeditionUnlockReason(state: GameState, id: ExpeditionId): string | null {
  const def = EXPEDITIONS[id];
  const idx = EXPEDITION_ORDER.indexOf(id);
  if (idx > 0 && !state.expeditions[EXPEDITION_ORDER[idx - 1]].completed) {
    return `需先建成「${EXPEDITIONS[EXPEDITION_ORDER[idx - 1]].name}」`;
  }
  if (def.requiredTech) {
    for (const t of def.requiredTech) {
      if (!state.tech.includes(t)) return `需研发「${TECH_MAP[t]?.name ?? t}」`;
    }
  }
  if (def.requiredStation) {
    const m = state.station[def.requiredStation];
    if (!m?.built) return `需建成空间站「${STATION_MODULES[def.requiredStation].name}」`;
  }
  return null;
}

export function monthlyStationRaw(state: GameState, id: StationModuleId, level: number): {
  cash: number;
  science: number;
  rep: number;
} {
  const def = STATION_MODULES[id];
  const k =
    (1 + INDUSTRY.stationLevelOutputPerLv * Math.max(0, level - 1)) *
    milestoneFactor(level, MILESTONE_STEP, STATION_MILESTONE_MULT);
  return { cash: def.cashPerMin * k, science: def.sciencePerMin * k, rep: def.repPerMin * k };
}

export function deriveStats(state: GameState, economy: TestingEconomyConfig = TESTING_ECONOMY): DerivedStats {
  // R2：高度里程碑突破后按加法永久叠加全局收益倍率（1 + Σ bonus）。
  // R4：叠加乘员图鉴永久倍率与已激活的每周增益窗口倍率。
  const incomeMult =
    getIncomeMultiplier(economy) *
    milestoneBonusMult(state.flags.claimedMilestones ?? []) *
    crewCodexMultiplier(state) *
    rotationBoostMult(state);
  const costMult = getCostMultiplier(economy);
  const f = state.facilities;

  const facilityLevel = {} as Record<FacilityId, number>;
  for (const id of FACILITY_ORDER) facilityLevel[id] = facilityBuildingLevel(state, id);

  const lv = (id: FacilityId, track: string): number => (f[id].built ? f[id].tracks[track] ?? 0 : 0);
  const tm = (level: number): number => milestoneFactor(level, MILESTONE_STEP, TRACK_MILESTONE_MULT);
  // R4：发射窗口天气改为每日轮换（状态化，保持派生统计可复现）。
  const weather = rotationWeatherAt(state);
  const protocol = PROTOCOLS[state.protocol] ?? PROTOCOLS.standard;
  const eventPrepMult = (state.management?.modifiers ?? [])
    .filter((m) => (m.untilSec === null || m.untilSec > state.gameTimeSec) && (m.launchesLeft === null || m.launchesLeft > 0))
    .reduce((acc, m) => acc * (m.prepMult || 1), 1);

  // ------------------------- 工业流水线 -------------------------
  const factoryBuilt = f.factory.built;
  const transportBuilt = f.transport.built;
  const vabBuilt = f.vab.built;
  const cryoBuilt = f.cryo.built;
  const asdsBuilt = f.asds.built;
  const pad2Built = f.pad2_deep.built;

  const factoryRate = factoryBuilt
    ? INDUSTRY.factoryBaseRate *
      (1 + INDUSTRY.factorySpeedPerLv * lv('factory', 'speed')) *
      tm(lv('factory', 'speed')) *
      (1 + techEffect(state, 'factoryRate')) *
      (1 + crewBonus(state, 'factoryRate'))
    : 0;
  const factoryStorage = (INDUSTRY.factoryStorageBase + INDUSTRY.factoryStoragePerLv * lv('factory', 'capacity')) * tm(lv('factory', 'capacity'));
  const factoryQualityRevenue = INDUSTRY.factoryQualityRevenuePerLv * lv('factory', 'quality') * tm(lv('factory', 'quality'));

  const transportTripsPerSec = transportBuilt
    ? INDUSTRY.transportTripRateBase *
      (1 + INDUSTRY.transportSpeedPerLv * lv('transport', 'speed') + INDUSTRY.transportMaintPerLv * lv('transport', 'maintenance')) *
      tm(lv('transport', 'speed')) * tm(lv('transport', 'maintenance')) *
      (1 + techEffect(state, 'transportRate')) *
      (1 + crewBonus(state, 'transportRate'))
    : 0;
  const transportCapacity = (INDUSTRY.transportCapacityBase + INDUSTRY.transportCapacityPerLv * lv('transport', 'capacity')) * tm(lv('transport', 'capacity'));
  const transportThroughput = transportTripsPerSec * transportCapacity;

  const vabStations =
    1 + INDUSTRY.vabStationThresholds.filter((th) => lv('vab', 'concurrency') >= th).length;
  const vabPartsPerSec = vabBuilt
    ? INDUSTRY.vabBasePartsPerSec *
      (1 + INDUSTRY.vabEfficiencyPerLv * lv('vab', 'efficiency')) *
      tm(lv('vab', 'efficiency')) *
      (1 + techEffect(state, 'vabRate')) *
      (1 + crewBonus(state, 'vabRate')) *
      vabStations
    : 0;
  const vabKitCap = INDUSTRY.vabKitBaseCap + vabStations;
  const vabCalibrationRevenue = INDUSTRY.vabCalibrationRevenuePerLv * lv('vab', 'calibration') * tm(lv('vab', 'calibration'));

  const cryoRate = cryoBuilt
    ? INDUSTRY.cryoBaseRate *
      (1 + INDUSTRY.cryoSpeedPerLv * lv('cryo', 'speed')) *
      tm(lv('cryo', 'speed')) *
      (1 + techEffect(state, 'cryoRate')) *
      (1 + crewBonus(state, 'cryoRate'))
    : 0;
  const cryoFuelCap = (INDUSTRY.cryoTankBase + INDUSTRY.cryoTankPerLv * lv('cryo', 'tank')) * tm(lv('cryo', 'tank'));
  const padFuelRate = cryoBuilt
    ? INDUSTRY.padFuelRateCryoBase *
        (1 + INDUSTRY.padFuelRateCryoPerLv * lv('cryo', 'speed')) *
        tm(lv('cryo', 'speed')) *
        (1 + techEffect(state, 'cryoRate')) *
        (1 + crewBonus(state, 'cryoRate')) *
        (1 + crewBonus(state, 'loadRate'))
    : INDUSTRY.padFuelRateBase;
  const cryoPurityRevenue = INDUSTRY.cryoPurityRevenuePerLv * lv('cryo', 'purity') * tm(lv('cryo', 'purity'));

  const basePrepTech = (1 + techEffect(state, 'prepRate')) * (1 + protocol.prepMod + weather.prepMod) * eventPrepMult;
  const padPrepRate: Record<PadId, number> = {
    pad1:
      INDUSTRY.padPrepRateBase *
      (1 + INDUSTRY.pad1PrepPerLv * lv('pad1', 'speed')) *
      basePrepTech *
      (1 + crewBonus(state, 'prepRate')),
    pad2: pad2Built
      ? INDUSTRY.padPrepRateBase *
        (1 + INDUSTRY.pad2PrepPerLv * lv('pad2_deep', 'speed')) *
        basePrepTech *
        (1 + crewBonus(state, 'prepRate'))
      : 0,
  };
  const padCooldown: Record<PadId, number> = {
    pad1: Math.max(0.4, INDUSTRY.padCooldownBase - INDUSTRY.padCooldownPerLv * lv('pad1', 'capacity')),
    pad2: Math.max(0.4, INDUSTRY.padCooldownBase - INDUSTRY.padCooldownPerLv * lv('pad2_deep', 'capacity')),
  };
  const pad1QualityRevenue = INDUSTRY.pad1QualityRevenuePerLv * lv('pad1', 'quality') * tm(lv('pad1', 'quality'));
  const pad2PrecisionRevenue = INDUSTRY.pad2PrecisionRevenuePerLv * lv('pad2_deep', 'precision') * tm(lv('pad2_deep', 'precision'));

  const depotStockCap = vabKitCap;

  // ------------------------- 复利倍率 -------------------------
  const medalBonus = 1 + 0.12 * state.medals;
  const boostActive = state.daily.boostUntilSec > state.gameTimeSec;
  const launchCostMod = Math.max(0.5, 1 - techEffect(state, 'launchCost'));
  const scienceMult = (1 + techEffect(state, 'scienceGain') + crewBonus(state, 'scienceGain') + expeditionBonus(state, 'scienceGain')) * medalBonus;
  const repMult = (1 + techEffect(state, 'repGain') + expeditionBonus(state, 'repGain')) * medalBonus;
  const contractRewardMult = 1 + techEffect(state, 'contractReward') + crewBonus(state, 'contractReward');
  const contractProgressBonus = techEffect(state, 'contractProgress') + crewBonus(state, 'contractProgress');
  const recoveryChance = clamp(
    (asdsBuilt ? INDUSTRY.asdsBaseRecoveryChance : 0) +
      techEffect(state, 'recoveryChance') +
      techEffect(state, 'recoveryTolerance') * 0.2 +
      crewBonus(state, 'recoveryTolerance') * 0.2,
    0,
    0.95,
  );
  const recoveryTolerance = 1 + techEffect(state, 'recoveryTolerance') + crewBonus(state, 'recoveryTolerance');
  const reuseDiscount = clamp(
    INDUSTRY.asdsBaseReuseDiscount +
      INDUSTRY.asdsReusePerLv * lv('asds', 'quality') * tm(lv('asds', 'quality')) +
      techEffect(state, 'reuseDiscount') +
      crewBonus(state, 'reuseDiscount'),
    0.35,
    INDUSTRY.asdsMaxReuseDiscount,
  );
  const refurbSpeed = asdsBuilt
    ? (1 + INDUSTRY.asdsRefurbSpeedPerLv * lv('asds', 'recovery')) * tm(lv('asds', 'recovery')) *
      (1 + techEffect(state, 'refurbSpeed')) *
      (1 + crewBonus(state, 'cryoRate') * 0)
    : 0;
  const refurbDockSlots = INDUSTRY.asdsBaseDockSlots + INDUSTRY.asdsDockThresholds.filter((th) => lv('asds', 'capacity') >= th).length;
  const stationIncomeMult = 1 + techEffect(state, 'stationIncome') + expeditionBonus(state, 'stationIncome');
  const offlineCapHours = Math.min(
    INDUSTRY.maxOfflineHours,
    ECONOMY_NOTES.baseOfflineCapHours + techEffect(state, 'offlineCapHours') + expeditionBonus(state, 'offlineCapHours'),
  );
  const offlineEfficiency = ECONOMY_NOTES.offlineEfficiency;
  const qualificationLevel = qualificationLevelFor(state.totalReputation);

  // ------------------------- 空间站产出 -------------------------
  let stationCashRaw = 0;
  let stationScienceRaw = 0;
  let stationRepRaw = 0;
  for (const id of STATION_MODULE_ORDER) {
    const m = state.station[id];
    if (!m?.built) continue;
    const raw = monthlyStationRaw(state, id, m.level);
    stationCashRaw += raw.cash;
    stationScienceRaw += raw.science;
    stationRepRaw += raw.rep;
  }
  const achievementBonus = 1 + Object.values(state.achievements ?? {}).filter((a) => a.claimed).length * ACHIEVEMENT_GLOBAL_BONUS;
  const accidentLearning = Math.min(ACCIDENT_LEARNING_MAX, (state.management?.totalFailures ?? 0) * 0.005);
  const stationCashPerMin = stationCashRaw * stationIncomeMult * medalBonus * incomeMult * achievementBonus;
  const stationSciencePerMin = stationScienceRaw * stationIncomeMult * scienceMult * incomeMult * achievementBonus;
  const stationRepPerMin = stationRepRaw * stationIncomeMult * repMult * incomeMult * achievementBonus;

  const stats: DerivedStats = {
    incomeMult,
    costMult,
    facilityLevel,
    factoryRate,
    factoryStorage,
    factoryQualityRevenue,
    transportTripsPerSec,
    transportCapacity,
    transportThroughput,
    vabPartsPerSec,
    vabStations,
    vabKitCap,
    vabCalibrationRevenue,
    cryoRate,
    cryoFuelCap,
    padFuelRate,
    cryoPurityRevenue,
    padPrepRate,
    padCooldown,
    pad1QualityRevenue,
    pad2PrecisionRevenue,
    publicCashPerSec: 0,
    launchCostMod,
    scienceMult,
    repMult,
    contractRewardMult,
    contractProgressBonus,
    recoveryChance,
    recoveryTolerance,
    reuseDiscount,
    refurbSpeed,
    refurbDockSlots,
    stationIncomeMult,
    offlineCapHours,
    offlineEfficiency,
    medalBonus,
    boostActive,
    qualificationLevel,
    stationCashPerMin,
    stationSciencePerMin,
    stationRepPerMin,
    depotStockCap,
    expCostScale: {},
    bottleneck: { code: 'ok', label: '产线待命', detail: '', advice: '', severity: 'info' },
    achievementBonus,
    weatherId: weather.id,
    weather,
    protocolMod: protocol.reliabilityMod,
    accidentLearning,
    insurancePremiumRate: Math.max(0.05, INSURANCE_PREMIUM_RATE - techEffect(state, 'insuranceDiscount')),
  };
  stats.bottleneck = diagnoseBottleneck(state, stats);
  // V3：顶栏与挂机只计入在轨被动产出；常规发射是主动经营，不再伪装成被动收入。
  stats.publicCashPerSec = stationCashPerMin / 60;
  return stats;
}

export function invalidateStatsCache(_state: GameState): void {
  // stats 为每次派生即时计算，不保留跨状态缓存，避免状态变更后读到陈旧派生值。
}

export function rocketQualityMult(state: GameState, rocketId: RocketId, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  const rs = state.rockets[rocketId];
  const f = state.facilities;
  const lv = (id: FacilityId, track: string): number => (f[id].built ? f[id].tracks[track] ?? 0 : 0);
  let mult = 1;
  mult += s.factoryQualityRevenue + s.vabCalibrationRevenue + s.pad1QualityRevenue + s.cryoPurityRevenue;
  if (def.tier >= 6) mult += s.pad2PrecisionRevenue;
  mult += INDUSTRY.rocketEngineRevenuePerLv * (rs?.parts.engine ?? 0) * milestoneFactor(rs?.parts.engine ?? 0, MILESTONE_STEP, SUBSYSTEM_MILESTONE_MULT);
  if (def.tier === 1) mult += techEffect(state, 't1Revenue');
  if (def.fuelType === 'rp1lox' || def.fuelType === 'methalox' || def.fuelType === 'hydrolox') {
    mult += techEffect(state, 'liquidRevenue');
  }
  if (def.tier >= 6) mult += techEffect(state, 'deepSpaceRevenue');
  mult += techEffect(state, 'allRevenue');
  mult += expeditionBonus(state, 'allRevenue');
  mult += crewBonus(state, 'allRevenue');
  mult += lv('vab', 'calibration') * 0; // calibration 已在 s.vabCalibrationRevenue 中计入
  if (s.boostActive) mult *= ECONOMY_NOTES.boostMultiplier;
  return mult;
}

export function rocketPayloadTons(state: GameState, rocketId: RocketId, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  const rs = state.rockets[rocketId];
  let mult = 1 + techEffect(state, 'payload') + INDUSTRY.rocketAirframePayloadPerLv * (rs?.parts.fairing ?? 0) * milestoneFactor(rs?.parts.fairing ?? 0, MILESTONE_STEP, SUBSYSTEM_MILESTONE_MULT);
  if (def.tags.includes('lunar')) mult += techEffect(state, 'lunarPayload');
  if (def.tags.includes('mars')) mult += techEffect(state, 'marsPayload');
  if (def.tier >= 6 && s.weather?.payloadMult > 1) mult *= s.weather.payloadMult;
  return round2(def.payloadTons * mult);
}

export function rocketAudienceLabel(def: { tags: string[]; fuelType: string; tier: number }): string {
  if (def.tags.includes('suborbital')) return '亚轨道';
  if (def.tags.includes('leo')) return '近地轨道';
  if (def.tags.includes('geo')) return '同步轨道';
  if (def.tags.includes('lunar')) return '月球';
  if (def.tags.includes('mars')) return '火星';
  return '深空';
}

export interface LaunchQuote {
  revenue: number;
  cost: number;
  net: number;
  science: number;
  rep: number;
  reuseDiscount: number;
  usedReuse: boolean;
  /** V3：以下字段用于把一次发射从「即时结算」升级为带风险与保险的真实工程。 */
  reliability: number;
  riskTier: number;
  riskRevenueMult: number;
  weatherId: string;
  weatherLabel: string;
  protocolLabel: string;
  deposit: number;
  insurancePremium: number;
  totalUpfront: number;
  insured: boolean;
  insurancePayout: number;
  penalty: number;
  repLossOnFailure: number;
  blackBoxScience: number;
  manualBonus: number;
  flightSec: number;
}

export interface ReliabilityPart {
  label: string;
  delta: number;
}

export interface ReliabilityBreakdown {
  base: number;
  parts: ReliabilityPart[];
  total: number;
}

function activeEventMods(state: GameState): EventModifier[] {
  return (state.management?.modifiers ?? []).filter((m) => (m.untilSec === null || m.untilSec > state.gameTimeSec) && (m.launchesLeft === null || m.launchesLeft > 0));
}

export function activeEventMultiplier(state: GameState, key: 'revenueMult' | 'costMult' | 'prepMult' | 'successBonus'): number {
  let value = 1;
  for (const m of activeEventMods(state)) {
    if (key === 'successBonus') value += m.successBonus || 0;
    else value *= m[key] || 1;
  }
  return value;
}

/** 可靠性逐项可审计：底数、天气、规程、风险档、科技、专家、设施、航电、事故学习与临时事件。 */
export function reliabilityBreakdown(state: GameState, rocketId: RocketId, stats?: DerivedStats, opts?: { ignoreRisk?: boolean }): ReliabilityBreakdown {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  // T1 在标准规程/晴空下约 72%，随科技、质量、飞控、专家与事故学习成长至 99.5%。
  const base = 0.68 - Math.max(0, def.tier - 1) * 0.012;
  const padQ = state.facilities.pad1.built ? state.facilities.pad1.tracks.quality ?? 0 : 0;
  const vabCal = state.facilities.vab.built ? state.facilities.vab.tracks.calibration ?? 0 : 0;
  const avionics = state.rockets[rocketId]?.parts.fins ?? 0;
  const risk = RISK_TIERS[opts?.ignoreRisk ? 0 : state.riskTier] ?? RISK_TIERS[0];
  const parts: ReliabilityPart[] = [];
  const add = (label: string, delta: number) => { if (Math.abs(delta) > 1e-9) parts.push({ label, delta }); };
  add('箭型基础', 0);
  add(`天气 · ${s.weather.name}`, s.weather.successMod);
  add(`规程 · ${PROTOCOLS[state.protocol]?.name ?? '标准流程'}`, s.protocolMod);
  add(`风险档 · ${risk.name}`, risk.successMod);
  add('可靠性科技', techEffect(state, 'reliability'));
  add('专家把关', crewBonus(state, 'reliability'));
  add('1 号坪质量轨', Math.min(0.07, padQ * 0.0012));
  add('VAB 精密校准', Math.min(0.035, vabCal * 0.0007));
  add('航电飞控', Math.min(0.06, avionics * 0.0015));
  add('事故复盘学习', s.accidentLearning);
  add('临时事件', activeEventMultiplier(state, 'successBonus') - 1);
  const total = clamp(parts.reduce((acc, p) => acc + p.delta, base), 0.35, 0.995);
  return { base, parts, total };
}

export function rocketLaunchReliability(state: GameState, rocketId: RocketId, stats?: DerivedStats, opts?: { ignoreRisk?: boolean }): number {
  return reliabilityBreakdown(state, rocketId, stats, opts).total;
}

export function rocketGrossRevenue(state: GameState, rocketId: RocketId, stats?: DerivedStats, boost = true): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  let rev = def.baseRevenue * s.medalBonus * rocketQualityMult(state, rocketId, s) * s.achievementBonus;
  const weather = s.weather ?? weatherAt(state.gameTimeSec);
  rev *= weather.revenueMult;
  if (def.tier >= 6) rev *= weather.deepRevenueMult;
  const risk = RISK_TIERS[state.riskTier] ?? RISK_TIERS[0];
  rev *= risk.revenueMult;
  rev *= activeEventMultiplier(state, 'revenueMult');
  if (!boost && s.boostActive) rev /= ECONOMY_NOTES.boostMultiplier;
  return Math.round(rev * s.incomeMult);
}

export function rocketLaunchCost(state: GameState, rocketId: RocketId, useReuse: boolean, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  let cost = def.baseLaunchCost * s.launchCostMod * activeEventMultiplier(state, 'costMult');
  if (useReuse && def.reusable) cost *= 1 - s.reuseDiscount;
  return Math.round(cost * s.costMult);
}

export function rocketScienceGain(state: GameState, rocketId: RocketId, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  const rs = state.rockets[rocketId];
  let mult = s.scienceMult + INDUSTRY.rocketAvionicsSciencePerLv * (rs?.parts.fins ?? 0) * milestoneFactor(rs?.parts.fins ?? 0, MILESTONE_STEP, SUBSYSTEM_MILESTONE_MULT);
  if (s.boostActive) mult *= ECONOMY_NOTES.boostMultiplier;
  return Math.max(1, Math.round(def.baseScience * mult * s.incomeMult));
}

export function rocketRepGain(state: GameState, rocketId: RocketId, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  let mult = s.repMult;
  if (s.boostActive) mult *= ECONOMY_NOTES.boostMultiplier;
  return Math.max(1, Math.round(def.baseRep * mult * s.incomeMult));
}

export function rocketNetLaunchCash(state: GameState, rocketId: RocketId, useReuse: boolean, economy?: TestingEconomyConfig): number {
  const s = deriveStats(state, economy);
  return rocketGrossRevenue(state, rocketId, s) - rocketLaunchCost(state, rocketId, useReuse, s);
}

export function quoteLaunch(state: GameState, rocketId: RocketId, stats?: DerivedStats): LaunchQuote {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  const eligibleForReuse = def.reusable && s.refurbSpeed > 0 && state.pipeline.refurbStock > 0;
  const risk = RISK_TIERS[state.riskTier] ?? RISK_TIERS[0];
  const revenue = rocketGrossRevenue(state, rocketId, s);
  const cost = rocketLaunchCost(state, rocketId, eligibleForReuse, s);
  const insured = !!state.insuranceEnabled;
  const insurancePremium = insured ? Math.round(cost * s.insurancePremiumRate) : 0;
  const deposit = Math.round(cost * risk.depositRate);
  const reliability = rocketLaunchReliability(state, rocketId, s);
  const baseRepLoss = Math.max(1, Math.round(def.baseRep * risk.repLoss));
  return {
    revenue,
    cost,
    net: revenue - cost - insurancePremium,
    science: rocketScienceGain(state, rocketId, s),
    rep: rocketRepGain(state, rocketId, s),
    reuseDiscount: s.reuseDiscount,
    usedReuse: eligibleForReuse,
    reliability,
    riskTier: state.riskTier,
    riskRevenueMult: risk.revenueMult,
    weatherId: s.weather.id,
    weatherLabel: s.weather.name,
    protocolLabel: PROTOCOLS[state.protocol]?.name ?? '标准流程',
    deposit,
    insurancePremium,
    totalUpfront: cost + insurancePremium + deposit,
    insured,
    insurancePayout: insured ? Math.round(cost * INSURANCE_PAYOUT_RATE) : 0,
    // 投保后由保险人承担违约责任；未投保才按风险档预留违约金。
    penalty: insured ? 0 : Math.round(cost * risk.penaltyRate),
    repLossOnFailure: baseRepLoss,
    blackBoxScience: Math.max(1, Math.round(def.baseScience * 0.2 * s.scienceMult * s.incomeMult * (1 + risk.tier * 0.15))),
    manualBonus: risk.manualBonus,
    flightSec: flightDurationForTier(def.tier),
  };
}

function estimateCycle(state: GameState, s: DerivedStats, rocketId: RocketId, reliabilityOverride?: number): number {
  const def = ROCKETS[rocketId];
  const partsPerSec = s.vabPartsPerSec > 0
    ? Math.min(s.factoryRate, s.transportThroughput, s.vabPartsPerSec)
    : Math.min(s.factoryRate > 0 ? s.factoryRate : INDUSTRY.manualWorkshopRate, INDUSTRY.padManualPartsRate);
  const fuelPerSec = s.cryoRate > 0 ? Math.min(s.cryoRate, s.padFuelRate) : INDUSTRY.basePropellantRate;
  const p = Math.max(0.001, partsPerSec);
  const fp = Math.max(0.001, fuelPerSec);
  const pads = state.tech.includes('dual_pad_ops') && state.facilities.pad2_deep.built ? 2 : 1;
  const prep = 1 / Math.max(0.001, s.padPrepRate.pad1) + def.fuelNeeded / Math.max(0.001, s.padFuelRate);
  // V3.1：周期必须反映实际风控规程/天气/风险下的可靠性；失败才触发事故检修。
  const reliability = clamp(reliabilityOverride ?? rocketLaunchReliability(state, rocketId, s), 0.35, 0.985);
  const flight = flightDurationForTier(def.tier);
  const expectedMaintenance = (1 - reliability) * (MAINTENANCE_MIN_SEC + (MAINTENANCE_MAX_SEC - MAINTENANCE_MIN_SEC) * 0.4);
  return Math.max(def.partsNeeded / p / pads, def.fuelNeeded / fp / pads, prep + s.padCooldown.pad1 * 0.5 + flight + expectedMaintenance);
}

export function estimateLaunchOutputsPerMin(state: GameState, s: DerivedStats, rocketId: RocketId): {
  cash: number;
  science: number;
  rep: number;
  launchesPerMin: number;
  tonsPerMin: number;
} {
  const cycle = Math.max(1.5, estimateCycle(state, s, rocketId));
  const launchesPerMin = 60 / cycle;
  const q = quoteLaunch(state, rocketId, s);
  const p = q.reliability;
  return {
    cash: Math.max(0, q.net * launchesPerMin * p),
    science: q.science * launchesPerMin * p,
    rep: q.rep * launchesPerMin * p,
    launchesPerMin,
    tonsPerMin: rocketPayloadTons(state, rocketId, s) * launchesPerMin * p,
  };
}

export interface AutoLaunchForecast {
  rocketId: RocketId;
  reliability: number;
  cycleSec: number;
  expectedNetCash: number;
  expectedScience: number;
  expectedRep: number;
  expectedNetCashPerMin: number;
  expectedSciencePerMin: number;
  expectedRepPerMin: number;
  /** 从下线时起，按有效离线秒数可完成的完整常规发射周期；不足一个周期不结算。 */
  launchesForSec: (seconds: number) => number;
  /** 确定性期望的成/败次数：四舍五入到整次，两者之和恒为总次数（并非随机抽样）。 */
  outcomesFor: (launches: number) => { succeeded: number; failed: number };
  compoundSuccessRate: (launches: number) => number;
}

/**
 * V3.1 常规自动发射的长期期望。天气按四相周期等权平均；每次尝试分别计入
 * 成功到账、失败没收的押金、保费、赔付与违约金，避免把毛收入当作净产值。
 */
export function autoLaunchForecast(state: GameState, s: DerivedStats, rocketId: RocketId = state.activeRocket): AutoLaunchForecast {
  let reliability = 0;
  let expectedNetCash = 0;
  let expectedScience = 0;
  let expectedRep = 0;
  for (let i = 0; i < WEATHER_CYCLE.length; i++) {
    const weather = { ...WEATHERS[WEATHER_CYCLE[i]], index: i, remainingSec: WEATHER_PERIOD_SEC };
    const si = { ...s, weather };
    const q = quoteLaunch(state, rocketId, si);
    const p = clamp(q.reliability, 0, 1);
    const successGain = q.revenue + q.deposit - q.cost - q.insurancePremium;
    const failureGain = -q.cost - q.insurancePremium - q.deposit + q.insurancePayout - q.penalty;
    reliability += p;
    expectedNetCash += p * successGain + (1 - p) * failureGain;
    expectedScience += p * q.science + (1 - p) * q.blackBoxScience;
    expectedRep += p * q.rep - (1 - p) * q.repLossOnFailure;
  }
  const n = WEATHER_CYCLE.length;
  reliability /= n;
  expectedNetCash /= n;
  expectedScience /= n;
  expectedRep /= n;
  // 检修均值是失败概率×该构型/风险档的真实检修时长，周期内已包含飞行与失败检修。
  const cycleSec = Math.max(1.5, estimateCycle(state, s, rocketId, reliability));
  return {
    rocketId,
    reliability,
    cycleSec,
    expectedNetCash,
    expectedScience,
    expectedRep,
    expectedNetCashPerMin: (expectedNetCash / cycleSec) * 60,
    expectedSciencePerMin: (expectedScience / cycleSec) * 60,
    expectedRepPerMin: (expectedRep / cycleSec) * 60,
    launchesForSec: (seconds: number) => Math.max(0, Math.floor(seconds / cycleSec)),
    outcomesFor: (launches: number) => {
      const total = Math.max(0, launches);
      const succeeded = Math.min(total, Math.round(total * reliability));
      return { succeeded, failed: total - succeeded };
    },
    compoundSuccessRate: (launches: number) => launches <= 0 || reliability <= 0 ? 0 : 1 - Math.pow(1 - reliability, launches),
  };
}

/**
 * 下线是否延续常规自动发射：必须有 Stage 1 工厂提供常规产能，且玩家没有
 * 关闭自动发射。只有发射坪但尚未建厂时，不把试射估算成挂机产线。
 */
export function offlineAutoLaunchActive(state: GameState): boolean {
  return state.facilities.factory.built && state.autoLaunch;
}

/** 离线现金结算口径：空间站收益 + 常规自动发射净产值。 */
export interface OfflineCashSplit {
  stationCash: number;
  autoCash: number;
  total: number;
  autoLaunches: number;
}

/**
 * 离线现金结算的唯一口径（canonical owner）。
 * 展示用的「每小时离线收益」与 GameSimulation.applyOfflineRewards 的实际入账都走这里，
 * 因此界面上的时薪与结算 1 小时拿到的钱严格一致，不会再出现 60 倍/小时漂移。
 * 闭式近似等价于 (stationCashPerMin + (自动开启 ? expectedNetCashPerMin : 0)) * 60 * offlineEfficiency，
 * 区别只是自动发射按 floor(秒 / 周期) 的整次结算，与真实挂机一致。
 */
export function offlineCashSplit(
  state: GameState,
  s: DerivedStats,
  creditedSec: number,
  forecast?: AutoLaunchForecast,
): OfflineCashSplit {
  const efficiency = s.offlineEfficiency;
  const fc = forecast ?? autoLaunchForecast(state, s);
  const stationCash = Math.floor((s.stationCashPerMin / 60) * creditedSec * efficiency);
  const autoLaunches = offlineAutoLaunchActive(state) ? fc.launchesForSec(creditedSec) : 0;
  const autoCash = autoLaunches > 0 ? Math.round(fc.expectedNetCash * autoLaunches * efficiency) : 0;
  return { stationCash, autoCash, total: stationCash + autoCash, autoLaunches };
}

/** 每小时离线收益（展示口径）：与结算 1 小时的入账金额严格一致。 */
export function offlineHourlyCash(state: GameState, s: DerivedStats): number {
  return offlineCashSplit(state, s, 3600).total;
}

export function diagnoseBottleneck(state: GameState, s: DerivedStats): BottleneckInfo {
  const f = state.facilities;
  const p = state.pipeline;
  if (!f.factory.built) {
    return {
      code: 'manual',
      label: '瓶颈：手工装配工位',
      detail: '1 号发射坪以手工方式装配套件，节拍较慢。',
      advice: '点击发射坪手动整备，攒够资金后建造航材制造工厂',
      severity: 'warn',
    };
  }
  if (!f.transport.built) {
    return {
      code: 'no_transport',
      label: '瓶颈：尚未接通重载转运',
      detail: '厂房成品仓正在堆积，总装区只能人工领料。',
      advice: '建造重载转运系统，打通工厂到总装区的物流动脉',
      severity: 'warn',
    };
  }
  if (!f.vab.built) {
    return {
      code: 'no_vab',
      label: '瓶颈：手工总装节拍受限',
      detail: '整箭仍依赖发射坪手工拼装，无法消化厂房产能。',
      advice: '建造垂直总装大楼（VAB），用塔吊集成整箭',
      severity: 'warn',
    };
  }
  if (!f.cryo.built) {
    return {
      code: 'no_cryo',
      label: '瓶颈：推进剂产能不足',
      detail: f.cryo.built ? '' : '尚无低温推进剂农场，只能依靠少量基础推进剂缓冲。',
      advice: '建造低温推进剂农场与发射脐带塔，提高制取与加注流速',
      severity: 'warn',
    };
  }
  const def = ROCKETS[state.activeRocket];
  const fuelPerPart = def.fuelNeeded / Math.max(1, def.partsNeeded);
  const cryoAsParts = s.cryoRate / Math.max(0.05, fuelPerPart);
  const factory = s.factoryRate;
  const transport = s.transportThroughput;
  const vab = s.vabPartsPerSec;
  const cap = s.factoryStorage;
  const depot = s.vabKitCap;

  if (p.partsBuffer >= cap * 0.96) {
    return {
      code: 'buffer_full',
      label: '瓶颈：成品部件仓满，转运跟不上制造',
      detail: `部件仓 ${Math.floor(p.partsBuffer)}/${cap}，制造工厂即将停线。`,
      advice: '升级重载转运「转运速率 / 单次运力」或扩建工厂仓储',
      severity: 'warn',
    };
  }
  if (cryoAsParts < Math.min(factory, transport, vab) * 0.92) {
    return {
      code: 'cryo',
      label: '瓶颈：推进剂产能不足',
      detail: `制取流速仅相当于 ${cryoAsParts.toFixed(1)} 件/秒的整箭需求，慢于前段产线。`,
      advice: '升级低温农场「加注流速 / 储罐容积」，或派驻推进专家',
      severity: 'warn',
    };
  }
  if (transport < Math.min(factory, vab) * 0.92) {
    return {
      code: 'transport',
      label: '瓶颈：转运速率跟不上制造',
      detail: `磁轨吞吐 ${transport.toFixed(1)} 件/秒，部件正在厂房与轨道间积压。`,
      advice: '升级重载转运「转运速率 / 单次运力 / 轨道维护」',
      severity: 'warn',
    };
  }
  if (vab < Math.min(factory, transport) * 0.92) {
    return {
      code: 'vab',
      label: '瓶颈：总装速率跟不上制造',
      detail: `VAB 总装节拍 ${vab.toFixed(1)} 件/秒，落后于前端供给。`,
      advice: '升级 VAB「总装效率 / 并发工位」，或派驻总装厂长',
      severity: 'warn',
    };
  }
  if (factory < Math.min(transport, vab, cryoAsParts) * 0.92) {
    return {
      code: 'factory',
      label: '瓶颈：制造产能不足 · 航材工厂需要扩建',
      detail: `工厂仅产出 ${factory.toFixed(1)} 件/秒，后段工位等待来料。`,
      advice: '升级航材工厂「制造速度 / 仓储上限」',
      severity: 'warn',
    };
  }
  if ((p.assembledKits[state.activeRocket] ?? 0) >= depot) {
    return {
      code: 'depot_full',
      label: '瓶颈：整箭库存积压，发射坪整备偏慢',
      detail: `${def.name} 成品已达 ${depot} 发库存上限，VAB 即将暂停。`,
      advice: '升级发射坪「整备速度 / 整备容量」，或提升科技整备倍率',
      severity: 'warn',
    };
  }
  return {
    code: 'balanced',
    label: '产业链畅通 · 星港全速运转',
    detail: `制造 ${factory.toFixed(1)} · 转运 ${transport.toFixed(1)} · 总装 ${vab.toFixed(1)} 件/秒`,
    advice: '可继续囤积整箭、推进合同与深空远征',
    severity: 'ok',
  };
}

// ---------------------------------------------------------------------------
// Cost & unlock helpers
// ---------------------------------------------------------------------------

export function scaledCost(base: number, mult: number): number {
  if (base <= 0) return 0;
  return Math.max(1, Math.round(base * mult));
}

export function facilityUnlockCost(state: GameState, id: FacilityId, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = FACILITIES[id];
  const m = getCostMultiplier(economy);
  return { cash: scaledCost(def.unlock.cash, m), science: scaledCost(def.unlock.science, m) };
}

export function trackUpgradeCost(
  state: GameState,
  id: FacilityId,
  trackIdx: number,
  economy: TestingEconomyConfig = TESTING_ECONOMY,
): number {
  const track = FACILITIES[id].tracks[trackIdx];
  const lv = state.facilities[id].tracks[track.id] ?? 0;
  return scaledCost(track.baseCost * Math.pow(track.costGrowth, lv), getCostMultiplier(economy));
}

export function partUpgradeCost(
  state: GameState,
  rocketId: RocketId,
  partIdx: number,
  economy: TestingEconomyConfig = TESTING_ECONOMY,
): number {
  const part = ROCKETS[rocketId].parts[partIdx];
  const lv = state.rockets[rocketId].parts[part.id];
  return scaledCost(part.baseCost * Math.pow(part.costGrowth, lv), getCostMultiplier(economy));
}

export function rocketUnlockCost(rocketId: RocketId, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = ROCKETS[rocketId];
  const m = getCostMultiplier(economy);
  return { cash: scaledCost(def.unlock.cash, m), science: scaledCost(def.unlock.science, m) };
}

export function techCost(techId: string, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = TECH_MAP[techId];
  const m = getCostMultiplier(economy);
  return { cash: scaledCost(def.costCash, m), science: scaledCost(def.costScience, m) };
}

export function crewRecruitCost(crewId: string, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = CREW[crewId];
  const m = getCostMultiplier(economy);
  return { cash: scaledCost(def.recruitCash, m), science: scaledCost(def.recruitScience, m) };
}

export function crewUpgradeCost(state: GameState, crewId: string, economy: TestingEconomyConfig = TESTING_ECONOMY): number {
  const def = CREW[crewId];
  const lv = state.crew[crewId]?.level ?? 1;
  return scaledCost(def.upgradeBaseCost * Math.pow(def.upgradeGrowth, lv - 1), getCostMultiplier(economy));
}

export function maxCrewLevel(crewId: string): number {
  return CREW[crewId]?.maxLevel ?? 1;
}

export function crewBonusLabel(crewId: string, level: number): string {
  const def = CREW[crewId];
  const label = CREW_EFFECT_LABEL[def.effectKey] ?? def.effectKey;
  return `${label} +${Math.round(def.baseBonus * level * 100)}%`;
}

export const CREW_EFFECT_LABEL: Record<string, string> = {
  allRevenue: '全港发射收益',
  scienceGain: '科研产出',
  contractReward: '合同报酬',
  cryoRate: '制取与加注速率',
  loadRate: '加注流速',
  prepRate: '整备速率',
  vabRate: '总装效率',
  factoryRate: '部件产出',
  transportRate: '转运速率',
  recoveryTolerance: '回收容错',
  reuseDiscount: '复用折价',
  challengeReward: '挑战奖励',
  contractProgress: '合同进度',
  reliability: '发射可靠性',
  insuranceDiscount: '保险折扣',
};

export function facilityEffectsSummary(state: GameState, id: FacilityId, economy: TestingEconomyConfig = TESTING_ECONOMY): string[] {
  const s = deriveStats(state, economy);
  const f = state.facilities[id];
  const t = (track: string) => (f.built ? f.tracks[track] ?? 0 : 0);
  const ms = (lv: number) => `下个里程碑 Lv.${(Math.floor(lv / MILESTONE_STEP) + 1) * MILESTONE_STEP}`;
  switch (id) {
    case 'pad1':
      return [`整备速率 ${s.padPrepRate.pad1.toFixed(2)} /秒（${ms(t('speed'))}）`, `发射收益 +${Math.round(s.pad1QualityRevenue * 100)}%`, `周转冷却 ${s.padCooldown.pad1.toFixed(2)}s`];
    case 'factory':
      return [`部件产出 ${s.factoryRate.toFixed(2)} 件/秒`, `品质收益 +${Math.round(s.factoryQualityRevenue * 100)}%`, `仓储上限 ${Math.round(s.factoryStorage)} 件`];
    case 'transport':
      return [`转运吞吐 ${s.transportThroughput.toFixed(2)} 件/秒`, `单次运力 ${s.transportCapacity.toFixed(1)} 件`, `维护加成 +${Math.round(INDUSTRY.transportMaintPerLv * t('maintenance') * 100)}%`];
    case 'vab':
      return [`总装 ${s.vabPartsPerSec.toFixed(2)} 件/秒`, `并发工位 ${s.vabStations} / 3`, `校准收益 +${Math.round(s.vabCalibrationRevenue * 100)}%`];
    case 'cryo':
      return [`制取 ${s.cryoRate.toFixed(2)} 单位/秒`, `纯度收益 +${Math.round(s.cryoPurityRevenue * 100)}%`, `储罐容积 ${Math.round(s.cryoFuelCap)} 单位`];
    case 'asds':
      return [`翻新速度 ×${s.refurbSpeed.toFixed(2)}`, `复用折价 ${Math.round(s.reuseDiscount * 100)}%`, `翻新泊位 ${s.refurbDockSlots} / 4`];
    case 'pad2_deep':
      return [`重载整备 ${s.padPrepRate.pad2.toFixed(2)} /秒`, `深空收益 +${Math.round(s.pad2PrecisionRevenue * 100)}%`, `周转冷却 ${s.padCooldown.pad2.toFixed(2)}s`];
    default:
      return [];
  }
}

/** 批量升级的几何级数和，受最大等级约束；UI 与原子批量接口共用。 */
export function geometricUpgradeTotal(baseCost: number, growth: number, currentLevel: number, count: number | 'max', maxLevel: number, costMult: number): { total: number; levels: number } {
  const levels = count === 'max' ? Math.max(0, maxLevel - currentLevel) : Math.max(0, Math.min(Math.floor(count), maxLevel - currentLevel));
  let total = 0;
  for (let i = 0; i < levels; i++) total += scaledCost(baseCost * Math.pow(growth, currentLevel + i), costMult);
  return { total, levels };
}

export function trackBatchUpgradeCost(state: GameState, id: FacilityId, trackIdx: number, count: number | 'max', economy: TestingEconomyConfig = TESTING_ECONOMY): { total: number; levels: number } {
  const track = FACILITIES[id].tracks[trackIdx];
  return geometricUpgradeTotal(track.baseCost, track.costGrowth, state.facilities[id].tracks[track.id] ?? 0, count, track.maxLevel, getCostMultiplier(economy));
}

export function partBatchUpgradeCost(state: GameState, rocketId: RocketId, partIdx: number, count: number | 'max', economy: TestingEconomyConfig = TESTING_ECONOMY): { total: number; levels: number } {
  const part = ROCKETS[rocketId].parts[partIdx];
  return geometricUpgradeTotal(part.baseCost, part.costGrowth, state.rockets[rocketId].parts[part.id] ?? 0, count, part.maxLevel, getCostMultiplier(economy));
}

/** R2：部件阶位（MK1–MK5）由等级阈值 0 / 10 / 20 / 30 / 40 决定。 */
export const PART_TIER_THRESHOLDS = [0, 10, 20, 30, 40] as const;

export function partTierIndex(level: number): number {
  let tier = 1;
  for (let i = 0; i < PART_TIER_THRESHOLDS.length; i++) {
    if (level >= PART_TIER_THRESHOLDS[i]) tier = i + 1;
  }
  return tier;
}

export function partTierLabel(level: number): string {
  return `MK${partTierIndex(level)}`;
}

/** R2：单部件已提供的有效航程增量（公里）。 */
export function partRangeKm(rocketId: RocketId, partIdx: number, level: number): number {
  const part = ROCKETS[rocketId].parts[partIdx];
  return Math.round(level * part.kmPerLevel * 100) / 100;
}

/**
 * R2：有效航程 = 火箭基准航程 + Σ 部件 KM 增量。
 * 顶栏与研发页共用该函数，保证升级后立即同步。
 */
export function effectiveRangeKm(state: GameState, rocketId: RocketId): number {
  const def = ROCKETS[rocketId];
  const levels = state.rockets[rocketId]?.parts;
  let sum = 0;
  for (const part of def.parts) sum += (levels?.[part.id] ?? 0) * part.kmPerLevel;
  return Math.round((def.maxAltitudeKm + sum) * 10) / 10;
}

export function stationBatchUpgradeCost(state: GameState, id: StationModuleId, count: number | 'max', economy: TestingEconomyConfig = TESTING_ECONOMY): { cash: number; science: number; levels: number } {
  const def = STATION_MODULES[id];
  const st = state.station[id];
  if (!st.built) return { cash: 0, science: 0, levels: 0 };
  const m = getCostMultiplier(economy);
  const maxLevel = def.maxLevel;
  const levels = count === 'max' ? Math.max(0, maxLevel - st.level) : Math.max(0, Math.min(Math.floor(count), maxLevel - st.level));
  let cash = 0; let science = 0;
  for (let i = 0; i < levels; i++) {
    cash += scaledCost(def.upgradeCash * Math.pow(def.upgradeGrowth, st.level - 1 + i), m);
    science += scaledCost(def.upgradeScience * Math.pow(def.upgradeGrowth, st.level - 1 + i), m);
  }
  return { cash, science, levels };
}

export function techStatus(state: GameState, techId: string): 'owned' | 'available' | 'locked' {
  if (state.tech.includes(techId)) return 'owned';
  const def = TECH_MAP[techId];
  if (!def) return 'locked';
  for (const req of def.requires) {
    if (!state.tech.includes(req)) return 'locked';
  }
  return 'available';
}

export function nextTechUnlockPreview(state: GameState): string[] {
  return TECHS.filter((t) => techStatus(state, t.id) === 'available').map((t) => t.id);
}

export function offlineCapHoursFor(state: GameState): number {
  return Math.min(INDUSTRY.maxOfflineHours, ECONOMY_NOTES.baseOfflineCapHours + techEffect(state, 'offlineCapHours') + expeditionBonus(state, 'offlineCapHours'));
}

export function prestigeEligible(state: GameState): boolean {
  return Boolean(state.expeditions.lunar_base?.completed || state.expeditions.mars_outpost?.completed);
}

export function prestigeGain(state: GameState): number {
  if (!prestigeEligible(state)) return 0;
  const completed = completedExpeditions(state);
  const base = 1 + completed * 2 + state.era + Math.floor(state.totalReputation / 2500);
  return Math.max(1, Math.round(base * (1 + techEffect(state, 'prestigeGain'))));
}

export function expeditionStatus(state: GameState, id: ExpeditionId): { unlocked: boolean; reason: string | null; active: boolean; completed: boolean } {
  const completed = Boolean(state.expeditions[id]?.completed);
  const reason = completed ? null : expeditionUnlockReason(state, id);
  const unlocked = completed || reason === null;
  let active = false;
  if (unlocked && !completed) {
    // 最早一个未完成且已解锁的工程接收发射吨位
    for (const eid of EXPEDITION_ORDER) {
      if (state.expeditions[eid]?.completed) continue;
      if (expeditionUnlockReason(state, eid) === null) {
        active = eid === id;
      }
      break;
    }
  }
  return { unlocked, reason, active, completed };
}

export function emptyReason(): string {
  return EMPTY_SLOT_REASON['empty'] ?? '';
}

export function stationNextUpgradeCost(state: GameState, id: StationModuleId, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = STATION_MODULES[id];
  const st = state.station[id];
  const level = st?.built ? st.level : 0;
  const m = getCostMultiplier(economy);
  const exp = Math.max(0, level - 1);
  return {
    cash: scaledCost(def.upgradeCash * Math.pow(def.upgradeGrowth, exp), m),
    science: scaledCost(def.upgradeScience * Math.pow(def.upgradeGrowth, exp * 0.9), m),
  };
}

export function stationBuildCost(id: StationModuleId, economy: TestingEconomyConfig = TESTING_ECONOMY) {
  const def = STATION_MODULES[id];
  const m = getCostMultiplier(economy);
  return { cash: scaledCost(def.buildCash, m), science: scaledCost(def.buildScience, m) };
}
