import type { CrewPostId, CrewSpecialtyId } from '../config/crewPosts';
import type { RotationState } from '../config/rotation';

export type FacilityId =
  | 'pad1'
  | 'factory'
  | 'transport'
  | 'vab'
  | 'cryo'
  | 'asds'
  | 'pad2_deep';

export type PadId = 'pad1' | 'pad2';

export type RocketId = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8';

/** R2 基础设施分组：通用 / 工厂 / 发射 / 货运 / 回收。 */
export type TechBranch = 'common' | 'factory' | 'launch' | 'cargo' | 'recovery';

export type CrewClass = 'designer' | 'propulsion' | 'assembly' | 'pilot';

export type StationModuleId = 'core' | 'solar' | 'lab' | 'refuel' | 'obs' | 'ttcd';

export type ExpeditionId =
  | 'leo_constellation'
  | 'geo_relay'
  | 'lunar_base'
  | 'mars_outpost'
  | 'europa_station';

export type ContractGrade = 'D' | 'C' | 'B' | 'A' | 'S';

export type MissionTag = 'suborbital' | 'leo' | 'geo' | 'lunar' | 'mars' | 'deepspace';

export type TrackRole =
  | 'speed'
  | 'quality'
  | 'capacity'
  | 'maintenance'
  | 'concurrency'
  | 'calibration'
  | 'purity'
  | 'tank'
  | 'refurb'
  | 'reuse'
  | 'dock'
  | 'precision'
  | 'reliability';

export type TechEffectKey =
  | 'factoryRate'
  | 'transportRate'
  | 'vabRate'
  | 'cryoRate'
  | 'allRevenue'
  | 't1Revenue'
  | 'liquidRevenue'
  | 'deepSpaceRevenue'
  | 'payload'
  | 'launchCost'
  | 'fuelUse'
  | 'recoveryChance'
  | 'recoveryTolerance'
  | 'reuseDiscount'
  | 'refurbSpeed'
  | 'contractReward'
  | 'contractProgress'
  | 'scienceGain'
  | 'repGain'
  | 'stationIncome'
  | 'offlineCapHours'
  | 'prepRate'
  | 'lunarPayload'
  | 'marsPayload'
  | 'prestigeGain'
  | 'fuelTankCap'
  | 'stationCoreIncome'
  | 'reliability'
  | 'insuranceDiscount';

export type CrewEffectKey =
  | 'allRevenue'
  | 'scienceGain'
  | 'contractReward'
  | 'cryoRate'
  | 'loadRate'
  | 'reuseDiscount'
  | 'recoveryTolerance'
  | 'vabRate'
  | 'factoryRate'
  | 'transportRate'
  | 'challengeReward'
  | 'contractProgress'
  | 'prepRate'
  | 'reliability';

export type CrewSlot =
  | 'factory'
  | 'transport'
  | 'vab'
  | 'cryo'
  | 'asds'
  | 'pad1'
  | 'pad2_deep'
  | 'station'
  | 'launch';

export interface FacilityTrackDef {
  id: string;
  name: string;
  role: TrackRole;
  desc: string;
  effectText: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
}

export interface FacilityUnlockDef {
  cash: number;
  science: number;
  rep: number;
  tech?: string[];
}

export interface FacilityDef {
  id: FacilityId;
  stage: number;
  name: string;
  shortName: string;
  blueprintLabel: string;
  subtitle: string;
  desc: string;
  unlock: FacilityUnlockDef;
  tracks: [FacilityTrackDef, FacilityTrackDef, FacilityTrackDef];
  visualTiers: [number, number, number, number];
}

/**
 * R2：火箭四部件标识。
 * engine 主发动机（推力） / fairing 整流罩（减阻） / fins 尾翼（散热与稳态） / heatShield 隔热罩（抗热上限）。
 */
export type RocketPartId = 'engine' | 'fairing' | 'fins' | 'heatShield';

/** 部件在主动飞行物理中的通道。 */
export type PartPhysics = 'thrust' | 'drag' | 'heat' | 'cooling';

export interface PartDef {
  id: RocketPartId;
  name: string;
  desc: string;
  baseCost: number;
  costGrowth: number;
  maxLevel: number;
  /** 每级提供的有效航程增量（公里）。 */
  kmPerLevel: number;
  /** 该部件在主动飞行中作用的物理通道。 */
  physics: PartPhysics;
}

/** 火箭四部件等级（单一数据源，替代旧 subsystems）。 */
export interface RocketPartLevels {
  engine: number;
  fairing: number;
  fins: number;
  heatShield: number;
}

/** R2：研发队列中的单个部件研发项目。 */
export interface ResearchJob {
  rocketId: RocketId;
  partId: RocketPartId;
  /** 完成后该部件等级被设为该值。 */
  targetLevel: number;
  totalSec: number;
  remainSec: number;
  scienceCost: number;
}

/** R2：研发队列（槽位制）。 */
export interface ResearchState {
  /** 空闲研发槽位数量；R2 初始 1 个免费槽。 */
  slots: number;
  jobs: ResearchJob[];
}

export interface RocketUnlockDef {
  cash: number;
  science: number;
  rep: number;
  stage: number;
  tech: string[];
  requiresRocket?: RocketId;
}

export interface RocketDef {
  id: RocketId;
  tier: number;
  name: string;
  codename: string;
  role: string;
  desc: string;
  stages: number;
  fuelType: 'solid' | 'rp1lox' | 'methalox' | 'hydrolox' | 'nuclear';
  fuelLabel: string;
  reusable: boolean;
  fairing: boolean;
  maxAltitudeKm: number;
  altitudeLabel: string;
  payloadTons: number;
  partsNeeded: number;
  fuelNeeded: number;
  prepTimeSec: number;
  baseRevenue: number;
  baseLaunchCost: number;
  baseScience: number;
  baseRep: number;
  tags: MissionTag[];
  /** 主场景箭体逻辑高度，严格锁定 185–265px。 */
  heightPx: number;
  /** 箭体主芯级最大半宽（逻辑 px），用于摆臂贴合与蓝图几何。 */
  bodyHalfWidth: number;
  color: string;
  accent: string;
  unlock: RocketUnlockDef;
  parts: PartDef[];
}

export interface TechDef {
  id: string;
  name: string;
  branch: TechBranch;
  tier: number;
  desc: string;
  effectText: string;
  costCash: number;
  costScience: number;
  requires: string[];
  effects: Partial<Record<TechEffectKey, number>>;
}

export interface CrewDef {
  id: string;
  name: string;
  title: string;
  crewClass: CrewClass;
  rarity: number;
  desc: string;
  effectKey: CrewEffectKey;
  baseBonus: number;
  preferredSlot: CrewSlot;
  recruitCash: number;
  recruitScience: number;
  upgradeBaseCost: number;
  upgradeGrowth: number;
  maxLevel: number;
}

export interface ContractTemplateDef {
  id: string;
  title: string;
  client: string;
  grade: ContractGrade;
  desc: string;
  tag: MissionTag | 'any';
  minTier: number;
  minPayloadTons: number;
  baseCount: number;
  rewardCash: number;
  rewardScience: number;
  rewardRep: number;
  urgentTimeSec: number;
  minLevel: number;
}

export interface StationModuleDef {
  id: StationModuleId;
  name: string;
  shortName: string;
  desc: string;
  buildCash: number;
  buildScience: number;
  buildRep: number;
  upgradeCash: number;
  upgradeScience: number;
  upgradeGrowth: number;
  maxLevel: number;
  cashPerMin: number;
  sciencePerMin: number;
  repPerMin: number;
  unlockTech?: string[];
  requiresCore?: boolean;
}

export interface ExpeditionDef {
  id: ExpeditionId;
  name: string;
  subtitle: string;
  desc: string;
  minTier: number;
  requiredTons: number;
  segmentWeights: [number, number, number];
  rewardCash: number;
  rewardScience: number;
  rewardRep: number;
  requiredStation?: StationModuleId;
  requiredTech?: string[];
  passiveBonusText: string;
  permanentBonus: { key: 'allRevenue' | 'scienceGain' | 'repGain' | 'stationIncome' | 'offlineCapHours'; value: number };
}

export interface SkinDef {
  id: string;
  name: string;
  minEra: number;
  accent: string;
  glow: string;
}

// ---------------------------------------------------------------------------
// Runtime state
// ---------------------------------------------------------------------------

export interface FacilityState {
  built: boolean;
  tracks: Record<string, number>;
}

export interface RocketState {
  unlocked: boolean;
  parts: RocketPartLevels;
  launches: number;
}

export interface CrewState {
  recruited: boolean;
  level: number;
  assignedSlot: CrewSlot | null;
  /** R4：控制中心岗位（6 大核心岗位槽）。旧档由 `assignedSlot` 迁移推导。 */
  post: CrewPostId | null;
  /** R4：船员专精方向。 */
  specialty: CrewSpecialtyId | null;
  /** R4：船员专精等级（0 = 未培养）。 */
  specialtyLevel: number;
}

export interface StationModuleState {
  built: boolean;
  level: number;
}

export interface ExpeditionState {
  tons: number;
  segmentsBuilt: number;
  completed: boolean;
}

export interface ContractState {
  id: string;
  templateId: string;
  title: string;
  client: string;
  grade: ContractGrade;
  desc: string;
  tag: MissionTag | 'any';
  minTier: number;
  minPayloadTons: number;
  count: number;
  progress: number;
  rewardCash: number;
  rewardScience: number;
  rewardRep: number;
  urgent: boolean;
  timeLimitSec: number;
  expiresAt: number | null;
  status: 'active' | 'completed' | 'expired';
}

export interface PadSlotState {
  rocketOnPad: boolean;
  rocketId: RocketId | null;
  /** 手动装配阶段（未建 VAB 时）的部件累计进度。 */
  buildParts: number;
  fuelLoaded: number;
  prepProgress: number;
  cooldown: number;
  holdSec: number;
  launchQueued: boolean;
  /** V5：手动点火的倒计时剩余秒数（T-3 → T-2 → T-1 → 点火）。 */
  countdownSec: number;
  /** V5：当前倒计时是否为手动点火（自动发射走紧凑节拍，不占用产能）。 */
  countdownManual: boolean;
  /** V3：正在执行的不可中断三段式飞行。 */
  flight: ActiveFlight | null;
  /** V3：失败后的事故检修倒计时。 */
  maintenance: MaintenanceState | null;
}

export type WeatherId = 'clear' | 'jet' | 'storm' | 'alignment';
export type ProtocolId = 'fast' | 'standard' | 'strict';
export type RiskTier = 0 | 1 | 2 | 3 | 4;
export type BatchCount = 1 | 5 | 10 | 'max';

export interface WeatherDef {
  id: WeatherId;
  name: string;
  en: string;
  desc: string;
  color: string;
  icon: string;
  successMod: number;
  prepMod: number;
  revenueMult: number;
  deepRevenueMult: number;
  payloadMult: number;
}

export interface ProtocolDef {
  id: ProtocolId;
  name: string;
  desc: string;
  prepMod: number;
  reliabilityMod: number;
}

export interface RiskTierDef {
  tier: RiskTier;
  name: string;
  codename: string;
  desc: string;
  revenueMult: number;
  successMod: number;
  depositRate: number;
  penaltyRate: number;
  repLoss: number;
  manualBonus: number;
  color: string;
}

export interface ActiveFlight {
  id: string;
  pad: PadId;
  rocketId: RocketId;
  startedAt: number;
  durationSec: number;
  elapsedSec: number;
  success: boolean;
  failureReason: string;
  riskTier: RiskTier;
  protocol: ProtocolId;
  weather: WeatherId;
  reliability: number;
  manual: boolean;
  insured: boolean;
  insurancePremium: number;
  launchCost: number;
  deposit: number;
  penaltyRate: number;
  grossRevenue: number;
  science: number;
  rep: number;
  reused: boolean;
  reuseDiscount: number;
  repLossOnFailure: number;
  blackBoxScience: number;
  emergencyLoan?: number;
}

export interface MaintenanceState {
  totalSec: number;
  remainingSec: number;
  reason: string;
  rocketId: RocketId | null;
  startedAt: number;
}

export interface EventModifier {
  id: string;
  label: string;
  successBonus: number;
  revenueMult: number;
  prepMult: number;
  costMult: number;
  untilSec: number | null;
  launchesLeft: number | null;
}

export interface ManagementEventState {
  id: string;
  offeredAtSec: number;
  expiresAtSec: number;
}

export interface AchievementState {
  unlocked: boolean;
  claimed: boolean;
  at: number | null;
  claimedAt?: number;
}

export interface ManagementState {
  successStreak: number;
  bestSuccessStreak: number;
  totalSuccesses: number;
  totalFailures: number;
  accidents: number;
  blackBoxes: number;
  insuredLosses: number;
  insurancePayoutTotal: number;
  manualSuccessBonus: number;
  activeEvent: ManagementEventState | null;
  nextEventAtSec: number;
  eventHistory: Array<{ id: string; optionId: string; at: number; result: string }>;
  modifiers: EventModifier[];
  challengeClears: number[];
  highestRiskCleared: RiskTier;
  eventsResolved: number;
}

export interface RefurbItem {
  id: string;
  rocketId: RocketId;
  neededSec: number;
  progressSec: number;
  source: 'auto' | 'challenge';
}

export interface LaunchSummary {
  rocketId: RocketId;
  revenue: number;
  cost: number;
  netCash: number;
  science: number;
  rep: number;
  reused: boolean;
  reuseDiscount: number;
  recovered: boolean;
  manual: boolean;
  pad: PadId;
  at: number;
  contractsAdvanced: number;
  expeditionTons: number;
  /** V3 终局结算字段。 */
  success: boolean;
  outcome: 'success' | 'failed';
  failureReason: string;
  grossRevenue: number;
  riskTier: RiskTier;
  weather: WeatherId;
  protocol: ProtocolId;
  reliability: number;
  insurancePayout: number;
  penalty: number;
  depositForfeited: number;
  repLoss: number;
  blackBoxScience: number;
  maintenanceSec: number;
  manualBonus: number;
  emergencyLoan?: number;
}

export interface OfflineReport {
  elapsedSec: number;
  creditedSec: number;
  capped: boolean;
  capHours: number;
  cash: number;
  science: number;
  rep: number;
  cashPerMin: number;
  sciencePerMin: number;
  repPerMin: number;
  doubled: boolean;
  at: number;
  /** V3.1：下线期间常规自动发射的期望结算明细。 */
  stationCash: number;
  autoCash: number;
  autoLaunches: number;
  /** V3.1：离线有效时长内完成的完整周期数；成功/失利为确定性取整的期望次数，恒有 成功 + 失利 = 总数。 */
  offlineLaunchesTotal: number;
  offlineLaunchesSucceeded: number;
  offlineLaunchesFailed: number;
  autoRocketId: RocketId | null;
  autoReliability: number;
  autoCompoundSuccessRate: number;
  autoExpectedNetCash: number;
  autoLaunchEnabled: boolean;
  expectedOnlineCashPerMin: number;
  expectedOnlineSciencePerMin: number;
  expectedOnlineRepPerMin: number;
}

export interface DailyState {
  lastCheckinDate: string | null;
  streak: number;
  totalCheckins: number;
  chestsClaimed: string[];
  boostUntilSec: number;
  offlineDoubleArmed: boolean;
}

export interface PipelineState {
  partsBuffer: number;
  factoryProgress: number;
  transportBuffer: number;
  transportProgress: number;
  transportInTransit: number;
  vabProgress: number;
  assembledKits: Record<RocketId, number>;
  propellant: number;
  pads: Record<PadId, PadSlotState>;
  refurbQueue: RefurbItem[];
  refurbStock: number;
  manualWorkshopProgress: number;
  contractProgressCarry: number;
}

export interface PrestigeReport {
  era: number;
  medalsGain: number;
  medals: number;
  bonus: number;
  at: number;
}

/** 新手引导进度（R3）。 */
export interface FtueProgress {
  /** 引导总开关（设置弹窗「操作引导」）。 */
  enabled: boolean;
  /** 当前待完成的步骤 id（'' 表示无）。 */
  step: string;
  /** 已完成的步骤 id 列表。 */
  done: string[];
  /** 是否已看过飞行内「级间分离」的一次性提示。 */
  seenSeparationTip: boolean;
}

/** 新手引导进度的默认值（R3）。旧档缺失时用它补齐。 */
export function createDefaultFtueProgress(): FtueProgress {
  return { enabled: true, step: '', done: [], seenSeparationTip: false };
}

export interface GameState {
  version: number;
  /** R3：设备唯一标识（本地生成，首发即持久化；读档/跨纪元保持不变）。 */
  deviceId: string;
  createdAt: number;
  lastTickAt: number;
  lastSavedAt: number;
  gameTimeSec: number;
  cash: number;
  science: number;
  reputation: number;
  totalReputation: number;
  qualificationLevel: number;
  era: number;
  medals: number;
  prestigeCount: number;
  facilities: Record<FacilityId, FacilityState>;
  rockets: Record<RocketId, RocketState>;
  activeRocket: RocketId;
  tech: string[];
  crew: Record<string, CrewState>;
  station: Record<StationModuleId, StationModuleState>;
  expeditions: Record<ExpeditionId, ExpeditionState>;
  contracts: ContractState[];
  contractSeq: number;
  launchesTotal: number;
  launchesByRocket: Record<RocketId, number>;
  pipeline: PipelineState;
  autoLaunch: boolean;
  tutorialStep: number;
  tutorialDone: boolean;
  daily: DailyState;
  lastLaunch: LaunchSummary | null;
  lastPrestige: PrestigeReport | null;
  rngState: number;
  pendingOfflineReport: OfflineReport | null;
  protocol: ProtocolId;
  insuranceEnabled: boolean;
  riskTier: RiskTier;
  activeSkinId: string;
  management: ManagementState;
  achievements: Record<string, AchievementState>;
  launchesSucceeded: number;
  launchesFailed: number;
  /** 属性快照没有进入存档的可变临时值（例如事件带来的下一次成功加成）。 */
  burstCash: number;
  /** R2：研发队列（槽位制）。 */
  research: ResearchState;
  /** R4：常驻轮换状态（签到 / 累计档位 / 每日天气 / 现金竞速）。 */
  rotation: RotationState;
  flags: {
    firstFactoryBuilt: boolean;
    manualRecoveries: number;
    challengesWon: number;
    bestFlightAltitudeKm: number;
    bestLandingGrade: string;
    maxFacilityLevel?: number;
    /** R2：历史最高部件等级（老存档由 maxSubsystemLevel 迁移）。 */
    maxPartLevel?: number;
    maxStationLevel?: number;
    totalProductionCash?: number;
    recoveriesTotal?: number;
    maxReliabilityEver?: number;
    challengeGrades?: string[];
    /** V5：已领取的短期目标 id 列表（线性目标条）。 */
    claimedGoals?: string[];
    /** V5：已领取的高度里程碑（公里）。 */
    claimedMilestones?: number[];
    /** R2：个人历史最佳轨迹（走廊高度比例 0–1），用于飞行界面的淡色虚影。 */
    bestFlightTrace?: number[];
    /** V5：海上委托空投的可领取时刻（游戏内秒）；0/缺失表示当前没有空投。 */
    dropoffReadyAt?: number;
    /** V5：下一次海上委托空投出现时刻（游戏内秒）。 */
    dropoffNextAt?: number;
    /** R3：已领取离线的截止时间戳（毫秒）。离线结算幂等的唯一依据：now <= 该值即不再发奖。 */
    claimedOfflineUntil?: number;
    /** R3：新手引导进度（缺失时按 createDefaultFtueProgress() 补齐）。 */
    ftue?: FtueProgress;
    /** R4：乘员图鉴（已招募乘员 id 列表，跨纪元保留）。 */
    crewCodex?: string[];
    /** R4：图鉴永久全局收益倍率（落盘，避免重复推导漂移）。 */
    crewCodexMult?: number;
    /** R4：培训点余额（用于船员专精培养）。 */
    trainingPoints?: number;
    /** R4：培训点发放日（UTC+8 日序号），用于每日发放且防刷。 */
    trainingPointsDay?: number;
    /** R4：累计发放的培训点（只增不减，用于审计防刷）。 */
    trainingPointsIssued?: number;
    /** R4：每周增益窗口激活截止时间戳（毫秒）；0/过期表示未激活。 */
    rotationBoostUntil?: number;
    /** R4：当前轮换 epoch 日序号（每日天气/签到的对齐依据）。 */
    rotationDay?: number;
    /** R4：当前发射窗口天气 id（每日轮换）。 */
    rotationWeather?: string;
  };
}

/** R4：控制中心岗位槽位视图。 */
export interface PostSlotView {
  post: CrewPostId;
  name: string;
  en: string;
  desc: string;
  icon: string;
  effectKeys: string[];
  unlockHint: string;
  unlocked: boolean;
  crewIds: string[];
  bonus: number;
  bestCandidate: string | null;
}

/** R4：船员专精视图。 */
export interface CrewSpecialtyView {
  crewId: string;
  crewName: string;
  specialty: CrewSpecialtyId | null;
  level: number;
  maxLevel: number;
  gain: number;
  nextCash: number;
  nextPoints: number;
  maxed: boolean;
  canUpgrade: boolean;
  reason: string | null;
  trainingPoints: number;
}

/** R4：乘员图鉴视图。 */
export interface CrewCodexView {
  collected: string[];
  count: number;
  tier: number;
  next: number | null;
  mult: number;
}

/** R4：招募开包反馈。 */
export interface CrewRecruitPack {
  crewId: string;
  crewName: string;
  cash: number;
  science: number;
  rep: number;
  trainingPoints: number;
  codexTierUp: boolean;
}

/** R4：太空计划周目蓝图面板。 */
export interface EraPanelView {
  era: number;
  medals: number;
  gain: number;
  eligible: boolean;
  resetItems: string[];
  keepItems: string[];
}

export interface BannerEvent {
  type:
    | 'launch'
    | 'build'
    | 'upgrade'
    | 'tech'
    | 'contract'
    | 'crew'
    | 'station'
    | 'expedition'
    | 'prestige'
    | 'recovery'
    | 'recovery_queued'
    | 'recovery_done'
    | 'offline'
    | 'daily'
    | 'chest'
    | 'boost'
    | 'challenge'
    | 'flight'
    | 'weather'
    | 'event'
    | 'achievement'
    | 'accident'
    | 'insurance'
    | 'info';
  text: string;
  color?: string;
  at: number;
}

export interface CouponResult {
  ok: boolean;
  reason?: string;
}
