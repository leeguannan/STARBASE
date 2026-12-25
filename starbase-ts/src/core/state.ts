import { ECONOMY_NOTES } from '../config/economy';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { CREW, CREW_ORDER } from '../config/crew';
import { CONTRACT_TEMPLATES, CONTRACT_GRADES, QUALIFICATION_THRESHOLDS } from '../config/contracts';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITION_ORDER, EXPEDITIONS } from '../config/expeditions';
import { DROPOFF_FIRST_AT } from '../config/fieldOps';
import { DEFAULT_ROTATION_STATE } from '../config/rotation';
import { qualificationLevelFor } from './formulas';
import { createDefaultFtueProgress } from './types';
import type {
  ContractState,
  ContractTemplateDef,
  FacilityId,
  FacilityState,
  GameState,
  RocketId,
  RocketState,
} from './types';

/** 存档版本：R2 起为 4（四部件 + 研发队列结构落盘）。R3 在 v4 内追加存档加固字段（deviceId / claimedOfflineUntil / flags.ftue），老存档自动迁移。 */
export const SAVE_VERSION = 4;

/** R3：设备唯一标识（自研格式 `sb-<base36 时间戳>-<base36 随机串>`），首发即写入存档并保持稳定。 */
export function createDeviceId(now: number = Date.now()): string {
  const ts = Math.max(0, Math.floor(Number.isFinite(now) ? now : Date.now())).toString(36);
  let rand = '';
  for (let i = 0; i < 8; i++) rand += Math.floor(Math.random() * 36).toString(36);
  return `sb-${ts}-${rand}`;
}

export { createDefaultFtueProgress };

export function nextRandom(state: GameState): number {
  // mulberry32, state 存在存档中保证同档合同轮转可复现
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function pickWeighted<T>(state: GameState, items: T[], weight: (item: T) => number): T {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  if (total <= 0) return items[0];
  let r = nextRandom(state) * total;
  for (const it of items) {
    r -= Math.max(0, weight(it));
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

export function contractQualificationFactor(level: number): number {
  return 1 + 0.06 * Math.max(0, level - 1);
}

export function makeContract(
  state: GameState,
  template: ContractTemplateDef,
  urgent: boolean,
  forcedTimeLimitSec?: number,
): ContractState {
  const level = qualificationLevelFor(state.totalReputation);
  const qf = contractQualificationFactor(level);
  const urgentMult = urgent ? 2.2 : 1;
  const seq = ++state.contractSeq;
  const timeLimitSec = urgent ? forcedTimeLimitSec ?? Math.max(template.urgentTimeSec, 150) : 0;
  return {
    id: `ctr-${seq}`,
    templateId: template.id,
    title: template.title,
    client: template.client,
    grade: template.grade,
    desc: template.desc,
    tag: template.tag,
    minTier: template.minTier,
    minPayloadTons: template.minPayloadTons,
    count: template.baseCount,
    progress: 0,
    rewardCash: Math.round(template.rewardCash * qf * urgentMult),
    rewardScience: Math.max(1, Math.round(template.rewardScience * qf * urgentMult)),
    rewardRep: Math.max(1, Math.round(template.rewardRep * qf * urgentMult)),
    urgent,
    timeLimitSec,
    expiresAt: urgent ? state.gameTimeSec + timeLimitSec : null,
    status: 'active',
  };
}

export function rollContract(state: GameState, options: { urgent?: boolean; excludeIds?: string[]; forceTemplateId?: string } = {}): ContractState {
  const level = qualificationLevelFor(state.totalReputation);
  let pool = CONTRACT_TEMPLATES.filter((t) => t.minLevel <= level);
  if (pool.length === 0) pool = CONTRACT_TEMPLATES.filter((t) => t.grade === 'D');
  if (options.forceTemplateId) {
    const forced = CONTRACT_TEMPLATES.find((t) => t.id === options.forceTemplateId);
    if (forced) return makeContract(state, forced, Boolean(options.urgent));
  }
  const exclude = new Set(options.excludeIds ?? []);
  let preferred = pool.filter((t) => !exclude.has(t.id));
  if (preferred.length === 0) preferred = pool;
  const template = pickWeighted(state, preferred, (t) => {
    const rank = CONTRACT_GRADES.indexOf(t.grade);
    const targetRank = Math.min(CONTRACT_GRADES.length - 1, Math.floor((level - 1) * 0.52));
    return 1 + Math.max(0, 4 - Math.abs(targetRank - rank)) * 1.4;
  });
  const urgent = options.urgent ?? nextRandom(state) < (level >= 4 ? 0.3 : 0.22);
  return makeContract(state, template, urgent);
}

export function fillContractSlots(state: GameState): void {
  const active = state.contracts.filter((c) => c.status === 'active');
  state.contracts = active;
  while (state.contracts.length < 3) {
    state.contracts.push(
      rollContract(state, {
        excludeIds: state.contracts.map((c) => c.templateId),
      }),
    );
  }
}

export function createEmptyFacility(id: FacilityId): FacilityState {
  const tracks: Record<string, number> = {};
  for (const t of FACILITIES[id].tracks) tracks[t.id] = 0;
  return { built: false, tracks };
}

export function createEmptyRocket(id: RocketId): RocketState {
  return {
    unlocked: id === 'T1',
    parts: { engine: 0, fairing: 0, fins: 0, heatShield: 0 },
    launches: 0,
  };
}

export function createFreshState(now: number = Date.now(), seed?: number): GameState {
  const facilities = {} as Record<FacilityId, FacilityState>;
  for (const id of FACILITY_ORDER) facilities[id] = createEmptyFacility(id);
  facilities.pad1.built = true;

  const rockets = {} as Record<RocketId, RocketState>;
  for (const id of ROCKET_ORDER) rockets[id] = createEmptyRocket(id);

  const crew: GameState['crew'] = {};
  for (const id of CREW_ORDER) {
    crew[id] = { recruited: false, level: 1, assignedSlot: null, post: null, specialty: null, specialtyLevel: 0 };
  }

  const station = {} as GameState['station'];
  for (const id of STATION_MODULE_ORDER) station[id] = { built: false, level: 0 };

  const expeditions = {} as GameState['expeditions'];
  for (const id of EXPEDITION_ORDER) expeditions[id] = { tons: 0, segmentsBuilt: 0, completed: false };

  const assembledKits = {} as Record<RocketId, number>;
  for (const id of ROCKET_ORDER) assembledKits[id] = 0;
  assembledKits.T1 = 1;

  const zeroLaunches = {} as Record<RocketId, number>;
  for (const id of ROCKET_ORDER) zeroLaunches[id] = 0;

  const state: GameState = {
    version: SAVE_VERSION,
    deviceId: createDeviceId(now),
    createdAt: now,
    lastTickAt: now,
    lastSavedAt: now,
    gameTimeSec: 0,
    cash: ECONOMY_NOTES.startingCash,
    science: 0,
    reputation: 0,
    totalReputation: 0,
    qualificationLevel: 1,
    era: 1,
    medals: 0,
    prestigeCount: 0,
    facilities,
    rockets,
    activeRocket: 'T1',
    tech: [],
    crew,
    station,
    expeditions,
    contracts: [],
    contractSeq: 0,
    launchesTotal: 0,
    launchesByRocket: zeroLaunches,
    pipeline: {
      partsBuffer: 2,
      factoryProgress: 0,
      transportBuffer: 0,
      transportProgress: 0,
      transportInTransit: 0,
      vabProgress: 0,
      assembledKits,
      propellant: 8,
      pads: {
        pad1: { rocketOnPad: true, rocketId: 'T1', fuelLoaded: ROCKETS.T1.fuelNeeded, prepProgress: 1, cooldown: 0, buildParts: 0, holdSec: 0, launchQueued: false, countdownSec: 0, countdownManual: false, flight: null, maintenance: null },
        pad2: { rocketOnPad: false, rocketId: null, fuelLoaded: 0, prepProgress: 0, cooldown: 0, buildParts: 0, holdSec: 0, launchQueued: false, countdownSec: 0, countdownManual: false, flight: null, maintenance: null },
      },
      refurbQueue: [],
      refurbStock: 0,
      manualWorkshopProgress: 0,
      contractProgressCarry: 0,
    },
    autoLaunch: true,
    tutorialStep: 3,
    tutorialDone: true,
    daily: {
      lastCheckinDate: null,
      streak: 0,
      totalCheckins: 0,
      chestsClaimed: [],
      boostUntilSec: 0,
      offlineDoubleArmed: false,
    },
    lastLaunch: null,
    lastPrestige: null,
    protocol: 'standard',
    insuranceEnabled: false,
    riskTier: 0,
    activeSkinId: 'classic',
    management: {
      successStreak: 0, bestSuccessStreak: 0, totalSuccesses: 0, totalFailures: 0, accidents: 0, blackBoxes: 0,
      insuredLosses: 0, insurancePayoutTotal: 0, manualSuccessBonus: 0, activeEvent: null, nextEventAtSec: 95, eventHistory: [], modifiers: [], challengeClears: [], highestRiskCleared: 0, eventsResolved: 0,
    },
    achievements: {},
    launchesSucceeded: 0,
    launchesFailed: 0,
    burstCash: 0,
    research: { slots: 1, jobs: [] },
    rotation: {
      ...DEFAULT_ROTATION_STATE,
      dailyWeather: {},
      race: { ...DEFAULT_ROTATION_STATE.race },
    },
    rngState: (seed ?? (now ^ 0x5bd1e995)) >>> 0,
    pendingOfflineReport: null,
    flags: {
      firstFactoryBuilt: false,
      manualRecoveries: 0,
      challengesWon: 0,
      bestFlightAltitudeKm: 0,
      bestLandingGrade: '-',
      claimedGoals: [],
      claimedMilestones: [],
      dropoffReadyAt: 0,
      dropoffNextAt: DROPOFF_FIRST_AT,
      // R3：已领取离线的截止时间戳（毫秒）。离线结算幂等的唯一依据。
      claimedOfflineUntil: 0,
      // R3：新手引导进度。
      ftue: createDefaultFtueProgress(),
      // R4：乘员图鉴与培训点。
      crewCodex: [],
      crewCodexMult: 0,
      trainingPoints: 0,
      trainingPointsDay: -1,
      trainingPointsIssued: 0,
      // R4：轮换增益窗口与每日发射窗口天气。
      rotationBoostUntil: 0,
      rotationDay: -1,
      rotationWeather: '',
    },
  };
  // 开局三槽合同：D 级探空标定 + 1 个紧急窗口订单 + 随机 D 级
  const dPool = CONTRACT_TEMPLATES.filter((t) => t.grade === 'D');
  state.contracts.push(makeContract(state, dPool[0], false));
  state.contracts.push(makeContract(state, dPool[1] ?? dPool[0], true, 240));
  state.contracts.push(
    rollContract(state, {
      urgent: false,
      excludeIds: state.contracts.map((c) => c.templateId),
    }),
  );
  state.qualificationLevel = qualificationLevelFor(state.totalReputation);
  return state;
}

export function cloneState<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function unlockedRockets(state: GameState): RocketId[] {
  return ROCKET_ORDER.filter((id) => state.rockets[id]?.unlocked);
}

export function rocketStageRequirement(id: RocketId): FacilityId | null {
  const stage = ROCKETS[id].unlock.stage;
  const map: Record<number, FacilityId | null> = {
    0: null,
    1: 'factory',
    2: 'transport',
    3: 'vab',
    4: 'cryo',
    5: 'asds',
    6: 'pad2_deep',
  };
  return map[stage] ?? null;
}

export function allCrewIds(): string[] {
  return Object.keys(CREW);
}

export function expeditionList() {
  return EXPEDITION_ORDER.map((id) => EXPEDITIONS[id]);
}
