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
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import { QUALIFICATION_THRESHOLDS } from '../config/contracts';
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

export function crewBonus(state: GameState, key: CrewEffectKey): number {
  let sum = 0;
  for (const id of Object.keys(CREW)) {
    const def = CREW[id];
    const st = state.crew[id];
    if (!st || !st.recruited || !st.assignedSlot) continue;
    if (def.effectKey !== key) continue;
    if (st.assignedSlot !== def.preferredSlot) continue;
    if (!isSlotUnlocked(state, def.preferredSlot)) continue;
    sum += def.baseBonus * st.level;
  }
  return sum;
}

export function crewBonusFor(state: GameState, crewId: string): number {
  const def = CREW[crewId];
  const st = state.crew[crewId];
  if (!def || !st || !st.recruited || !st.assignedSlot) return 0;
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
  return state.facilities[id].built ? 1 + facilityMaxedLevel(state, id) : 0;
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
  const k = 1 + INDUSTRY.stationLevelOutputPerLv * Math.max(0, level - 1);
  return { cash: def.cashPerMin * k, science: def.sciencePerMin * k, rep: def.repPerMin * k };
}

export function deriveStats(state: GameState, economy: TestingEconomyConfig = TESTING_ECONOMY): DerivedStats {
  const incomeMult = getIncomeMultiplier(economy);
  const costMult = getCostMultiplier(economy);
  const f = state.facilities;

  const facilityLevel = {} as Record<FacilityId, number>;
  for (const id of FACILITY_ORDER) facilityLevel[id] = facilityBuildingLevel(state, id);

  const lv = (id: FacilityId, track: string): number => (f[id].built ? f[id].tracks[track] ?? 0 : 0);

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
      (1 + techEffect(state, 'factoryRate')) *
      (1 + crewBonus(state, 'factoryRate'))
    : 0;
  const factoryStorage = INDUSTRY.factoryStorageBase + INDUSTRY.factoryStoragePerLv * lv('factory', 'capacity');
  const factoryQualityRevenue = INDUSTRY.factoryQualityRevenuePerLv * lv('factory', 'quality');

  const transportTripsPerSec = transportBuilt
    ? INDUSTRY.transportTripRateBase *
      (1 + INDUSTRY.transportSpeedPerLv * lv('transport', 'speed') + INDUSTRY.transportMaintPerLv * lv('transport', 'maintenance')) *
      (1 + techEffect(state, 'transportRate')) *
      (1 + crewBonus(state, 'transportRate'))
    : 0;
  const transportCapacity = INDUSTRY.transportCapacityBase + INDUSTRY.transportCapacityPerLv * lv('transport', 'capacity');
  const transportThroughput = transportTripsPerSec * transportCapacity;

  const vabStations =
    1 + INDUSTRY.vabStationThresholds.filter((th) => lv('vab', 'concurrency') >= th).length;
  const vabPartsPerSec = vabBuilt
    ? INDUSTRY.vabBasePartsPerSec *
      (1 + INDUSTRY.vabEfficiencyPerLv * lv('vab', 'efficiency')) *
      (1 + techEffect(state, 'vabRate')) *
      (1 + crewBonus(state, 'vabRate')) *
      vabStations
    : 0;
  const vabKitCap = INDUSTRY.vabKitBaseCap + vabStations;
  const vabCalibrationRevenue = INDUSTRY.vabCalibrationRevenuePerLv * lv('vab', 'calibration');

  const cryoRate = cryoBuilt
    ? INDUSTRY.cryoBaseRate *
      (1 + INDUSTRY.cryoSpeedPerLv * lv('cryo', 'speed')) *
      (1 + techEffect(state, 'cryoRate')) *
      (1 + crewBonus(state, 'cryoRate'))
    : 0;
  const cryoFuelCap = INDUSTRY.cryoTankBase + INDUSTRY.cryoTankPerLv * lv('cryo', 'tank');
  const padFuelRate = cryoBuilt
    ? INDUSTRY.padFuelRateCryoBase *
        (1 + INDUSTRY.padFuelRateCryoPerLv * lv('cryo', 'speed')) *
        (1 + techEffect(state, 'cryoRate')) *
        (1 + crewBonus(state, 'cryoRate')) *
        (1 + crewBonus(state, 'loadRate'))
    : INDUSTRY.padFuelRateBase;
  const cryoPurityRevenue = INDUSTRY.cryoPurityRevenuePerLv * lv('cryo', 'purity');

  const basePrepTech = 1 + techEffect(state, 'prepRate');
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
  const pad1QualityRevenue = INDUSTRY.pad1QualityRevenuePerLv * lv('pad1', 'quality');
  const pad2PrecisionRevenue = INDUSTRY.pad2PrecisionRevenuePerLv * lv('pad2_deep', 'precision');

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
      INDUSTRY.asdsReusePerLv * lv('asds', 'quality') +
      techEffect(state, 'reuseDiscount') +
      crewBonus(state, 'reuseDiscount'),
    0.35,
    INDUSTRY.asdsMaxReuseDiscount,
  );
  const refurbSpeed = asdsBuilt
    ? (1 + INDUSTRY.asdsRefurbSpeedPerLv * lv('asds', 'recovery')) *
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
  const stationCashPerMin = stationCashRaw * stationIncomeMult * medalBonus * incomeMult;
  const stationSciencePerMin = stationScienceRaw * stationIncomeMult * scienceMult * incomeMult;
  const stationRepPerMin = stationRepRaw * stationIncomeMult * repMult * incomeMult;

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
  };
  stats.bottleneck = diagnoseBottleneck(state, stats);
  const activeDef = ROCKETS[state.activeRocket];
  let publicCash = stationCashPerMin / 60;
  if (activeDef) {
    const cycleSec = Math.max(2, estimateCycle(state, stats, state.activeRocket));
    const q = quoteLaunch(state, state.activeRocket, stats);
    publicCash += (Math.max(0, q.net) * (60 / cycleSec) / 60) * offlineEfficiency;
  }
  stats.publicCashPerSec = publicCash;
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
  mult += INDUSTRY.rocketEngineRevenuePerLv * (rs?.subsystems.engine ?? 0);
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
  let mult = 1 + techEffect(state, 'payload') + INDUSTRY.rocketAirframePayloadPerLv * (rs?.subsystems.airframe ?? 0);
  if (def.tags.includes('lunar')) mult += techEffect(state, 'lunarPayload');
  if (def.tags.includes('mars')) mult += techEffect(state, 'marsPayload');
  void s;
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
}

export function rocketGrossRevenue(state: GameState, rocketId: RocketId, stats?: DerivedStats, boost = true): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  let rev = def.baseRevenue * s.medalBonus * rocketQualityMult(state, rocketId, s);
  if (!boost && s.boostActive) rev /= ECONOMY_NOTES.boostMultiplier;
  return Math.round(rev * s.incomeMult);
}

export function rocketLaunchCost(state: GameState, rocketId: RocketId, useReuse: boolean, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  let cost = def.baseLaunchCost * s.launchCostMod;
  if (useReuse && def.reusable) cost *= 1 - s.reuseDiscount;
  return Math.round(cost * s.costMult);
}

export function rocketScienceGain(state: GameState, rocketId: RocketId, stats?: DerivedStats): number {
  const s = stats ?? deriveStats(state);
  const def = ROCKETS[rocketId];
  const rs = state.rockets[rocketId];
  let mult = s.scienceMult + INDUSTRY.rocketAvionicsSciencePerLv * (rs?.subsystems.avionics ?? 0);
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
  const revenue = rocketGrossRevenue(state, rocketId, s);
  const cost = rocketLaunchCost(state, rocketId, eligibleForReuse, s);
  return {
    revenue,
    cost,
    net: revenue - cost,
    science: rocketScienceGain(state, rocketId, s),
    rep: rocketRepGain(state, rocketId, s),
    reuseDiscount: s.reuseDiscount,
    usedReuse: eligibleForReuse,
  };
}

function estimateCycle(state: GameState, s: DerivedStats, rocketId: RocketId): number {
  const def = ROCKETS[rocketId];
  const partsPerSec = s.vabPartsPerSec > 0
    ? Math.min(s.factoryRate, s.transportThroughput, s.vabPartsPerSec)
    : Math.min(s.factoryRate > 0 ? s.factoryRate : INDUSTRY.manualWorkshopRate, INDUSTRY.padManualPartsRate);
  const fuelPerSec = s.cryoRate > 0 ? Math.min(s.cryoRate, s.padFuelRate) : INDUSTRY.basePropellantRate;
  const p = Math.max(0.001, partsPerSec);
  const fp = Math.max(0.001, fuelPerSec);
  const pads = state.tech.includes('dual_pad_ops') && state.facilities.pad2_deep.built ? 2 : 1;
  const prep = 1 / Math.max(0.001, s.padPrepRate.pad1) + def.fuelNeeded / Math.max(0.001, s.padFuelRate);
  return Math.max(def.partsNeeded / p / pads, def.fuelNeeded / fp / pads, prep + s.padCooldown.pad1 * 0.5);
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
  return {
    cash: Math.max(0, q.net * launchesPerMin),
    science: q.science * launchesPerMin,
    rep: q.rep * launchesPerMin,
    launchesPerMin,
    tonsPerMin: rocketPayloadTons(state, rocketId, s) * launchesPerMin,
  };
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

export function subsystemUpgradeCost(
  state: GameState,
  rocketId: RocketId,
  subIdx: number,
  economy: TestingEconomyConfig = TESTING_ECONOMY,
): number {
  const sub = ROCKETS[rocketId].subsystems[subIdx];
  const lv = state.rockets[rocketId].subsystems[sub.id];
  return scaledCost(sub.baseCost * Math.pow(sub.costGrowth, lv), getCostMultiplier(economy));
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
};

export function facilityEffectsSummary(state: GameState, id: FacilityId): string[] {
  const f = state.facilities[id];
  const t = (track: string) => (f.built ? f.tracks[track] ?? 0 : 0);
  switch (id) {
    case 'pad1':
      return [
        `整备速率 ${(1 / (INDUSTRY.padPrepRateBase * (1 + 0.12 * t('speed')))).toFixed(1)}s 基准`,
        `发射收益 +${Math.round(0.03 * t('quality') * 100)}%`,
        `周转冷却 ${Math.max(0.4, 2.5 - 0.06 * t('capacity')).toFixed(2)}s`,
      ];
    case 'factory':
      return [`部件产出 ${state.facilities.factory.built ? (INDUSTRY.factoryBaseRate * (1 + 0.16 * t('speed'))).toFixed(2) : '0.00'} 件/秒`, `品质收益 +${Math.round(0.04 * t('quality') * 100)}%`, `仓储上限 ${INDUSTRY.factoryStorageBase + 6 * t('capacity')} 件`];
    case 'transport':
      return [`转运吞吐 ${(INDUSTRY.transportTripRateBase * (1 + 0.12 * t('speed') + 0.05 * t('maintenance')) * (INDUSTRY.transportCapacityBase + 2 * t('capacity'))).toFixed(2)} 件/秒`, `单次运力 ${INDUSTRY.transportCapacityBase + 2 * t('capacity')} 件`, `维护加成 +${Math.round(0.05 * t('maintenance') * 100)}%`];
    case 'vab':
      return [`总装 ${state.facilities.vab.built ? (INDUSTRY.vabBasePartsPerSec * (1 + 0.14 * t('efficiency')) * (1 + [6, 16].filter((th) => t('concurrency') >= th).length)).toFixed(2) : '0.00'} 件/秒`, `并发工位 ${1 + [6, 16].filter((th) => t('concurrency') >= th).length} / 3`, `校准收益 +${Math.round(0.03 * t('calibration') * 100)}%`];
    case 'cryo':
      return [`制取 ${state.facilities.cryo.built ? (INDUSTRY.cryoBaseRate * (1 + 0.13 * t('speed'))).toFixed(2) : '0.00'} 单位/秒`, `纯度收益 +${Math.round(0.025 * t('purity') * 100)}%`, `储罐容积 ${INDUSTRY.cryoTankBase + 40 * t('tank')}`];
    case 'asds':
      return [`翻新速度 +${Math.round(0.12 * t('recovery') * 100)}%`, `复用折价 ${Math.min(70, 35 + 2 * t('quality'))}%`, `翻新泊位 ${2 + [8, 18].filter((th) => t('capacity') >= th).length} / 4`];
    case 'pad2_deep':
      return [`重载整备 +${Math.round(0.12 * t('speed') * 100)}%`, `深空收益 +${Math.round(0.04 * t('precision') * 100)}%`, `周转冷却 ${Math.max(0.4, 2.5 - 0.06 * t('capacity')).toFixed(2)}s`];
    default:
      return [];
  }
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
