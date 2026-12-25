import { CREW, CREW_ORDER } from '../config/crew';
import {
  CREW_POST_IDS,
  CREW_SPECIALTY_IDS,
  postForEffectKey,
  type CrewPostId,
  type CrewSpecialtyId,
} from '../config/crewPosts';
import { normalizeRotationState } from '../config/rotation';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import { TECHS } from '../config/tech';
import { PROTOCOL_ORDER, RISK_TIER_ORDER, WEATHER_CYCLE, ACHIEVEMENT_MAP, MANAGEMENT_EVENT_MAP } from '../config/v3';
import { SKINS } from '../config/expeditions';
import { DROPOFF_FIRST_AT } from '../config/fieldOps';
import { SAVE_VERSION, createDeviceId, createFreshState, fillContractSlots } from './state';
import type {
  ActiveFlight,
  ContractState,
  CrewSlot,
  CrewState,
  ExpeditionId,
  ExpeditionState,
  FacilityId,
  FacilityState,
  GameState,
  LaunchSummary,
  OfflineReport,
  PadId,
  PadSlotState,
  PrestigeReport,
  ProtocolId,
  RiskTier,
  MaintenanceState,
  RefurbItem,
  RocketId,
  RocketState,
  StationModuleId,
  StationModuleState,
} from './types';
import { createDefaultFtueProgress, type FtueProgress } from './types';

export const SAVE_KEY = 'project_starbase_save_v2';
/** 坏档备份键的后缀：固定为 SAVE_KEY + '.bad'（即 project_starbase_save_v2.bad）。 */
export const SAVE_BACKUP_SUFFIX = '.bad';
/** 坏档备份键：损坏的原始存档字符串会被写到这里，便于事后排查。 */
export const SAVE_BACKUP_KEY = `${SAVE_KEY}${SAVE_BACKUP_SUFFIX}`;
/** 设备标识格式：`sb-<base36 时间戳>-<base36 随机串>`。 */
const DEVICE_ID_RE = /^sb-[a-z0-9]{1,16}-[a-z0-9]{4,32}$/;
const CREW_SLOTS: CrewSlot[] = ['factory', 'transport', 'vab', 'cryo', 'asds', 'pad1', 'pad2_deep', 'station', 'launch'];
const ROCKET_IDS = ROCKET_ORDER as string[];
const FACILITY_IDS = FACILITY_ORDER as string[];
const STATION_IDS = STATION_MODULE_ORDER as string[];
const EXPEDITION_IDS = EXPEDITION_ORDER as string[];
const TECH_IDS = new Set(TECHS.map((t) => t.id));

type Dict = Record<string, unknown>;

function isRecord(v: unknown): v is Dict {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown, fallback: number, min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function int(v: unknown, fallback: number, min = 0, max = 1_000_000_000): number {
  return Math.floor(num(v, fallback, min, max));
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function str(v: unknown, fallback: string, maxLen = 160): string {
  return typeof v === 'string' ? v.slice(0, maxLen) : fallback;
}

/** FNV-1a 32-bit checksum over UTF-16 code units; 用于坏档检测，不用于安全用途。 */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export interface SaveEnvelope {
  version: number;
  savedAt: number;
  checksum: string;
  state: GameState;
}

export function serializeSave(state: GameState): string {
  const body = JSON.stringify(state);
  const envelope: SaveEnvelope = {
    version: SAVE_VERSION,
    savedAt: state.lastSavedAt,
    checksum: fnv1a(body),
    state,
  };
  return JSON.stringify(envelope);
}

function normalizePad(raw: unknown, fallback: PadSlotState): PadSlotState {
  const r = isRecord(raw) ? raw : {};
  const rid = typeof r.rocketId === 'string' && ROCKET_IDS.includes(r.rocketId) ? (r.rocketId as RocketId) : null;
  const onPad = bool(r.rocketOnPad, fallback.rocketOnPad) && rid !== null;
  return {
    rocketOnPad: onPad,
    rocketId: onPad ? rid : null,
    buildParts: num(r.buildParts, fallback.buildParts, 0, 10000),
    fuelLoaded: num(r.fuelLoaded, fallback.fuelLoaded, 0, 10000),
    prepProgress: num(r.prepProgress, fallback.prepProgress, 0, 1),
    cooldown: num(r.cooldown, fallback.cooldown, 0, 10000),
    holdSec: num(r.holdSec, fallback.holdSec, 0, 100),
    launchQueued: bool(r.launchQueued, fallback.launchQueued),
    countdownSec: num(r.countdownSec, 0, 0, 60),
    countdownManual: bool(r.countdownManual, false),
    flight: null,
    maintenance: null,
  };
}

function normalizeFlight(raw: unknown, pad: PadId): ActiveFlight | null {
  if (!isRecord(raw) || typeof raw.rocketId !== 'string' || !ROCKET_IDS.includes(raw.rocketId)) return null;
  const tier = int(raw.riskTier, 0, 0, 4) as RiskTier;
  if (!RISK_TIER_ORDER.includes(tier)) return null;
  const protocol = PROTOCOL_ORDER.includes(raw.protocol as ProtocolId) ? (raw.protocol as ProtocolId) : 'standard';
  const weather = WEATHER_CYCLE.includes(raw.weather as ActiveFlight['weather']) ? (raw.weather as ActiveFlight['weather']) : 'clear';
  return {
    id: str(raw.id, 'fl-migrated', 64), pad, rocketId: raw.rocketId as RocketId,
    startedAt: num(raw.startedAt, 0, 0, 1e12), durationSec: num(raw.durationSec, 5, 1, 30), elapsedSec: num(raw.elapsedSec, 0, 0, 30),
    success: bool(raw.success, false), failureReason: str(raw.failureReason, '', 160), riskTier: tier, protocol, weather,
    reliability: num(raw.reliability, 0.7, 0, 1), manual: bool(raw.manual, false), insured: bool(raw.insured, false),
    insurancePremium: num(raw.insurancePremium, 0, 0, 1e15), launchCost: num(raw.launchCost, 0, 0, 1e15), deposit: num(raw.deposit, 0, 0, 1e15),
    penaltyRate: num(raw.penaltyRate, 0, 0, 10), grossRevenue: num(raw.grossRevenue, 0, 0, 1e15), science: num(raw.science, 0, 0, 1e15), rep: num(raw.rep, 0, 0, 1e15),
    reused: bool(raw.reused, false), reuseDiscount: num(raw.reuseDiscount, 0, 0, 0.95), repLossOnFailure: num(raw.repLossOnFailure, 1, 0, 1e12), blackBoxScience: num(raw.blackBoxScience, 1, 0, 1e15),
  };
}

function normalizeMaintenance(raw: unknown): MaintenanceState | null {
  if (!isRecord(raw)) return null;
  const totalSec = num(raw.totalSec, 25, 1, 120);
  return { totalSec, remainingSec: num(raw.remainingSec, totalSec, 0, totalSec), reason: str(raw.reason, '发射失利 · 事故检修', 160), rocketId: typeof raw.rocketId === 'string' && ROCKET_IDS.includes(raw.rocketId) ? (raw.rocketId as RocketId) : null, startedAt: num(raw.startedAt, 0, 0, 1e12) };
}

function normalizeFacility(id: FacilityId, raw: unknown, fallback: FacilityState): FacilityState {
  const r = isRecord(raw) ? raw : {};
  const tracks: Record<string, number> = {};
  const rTracks = isRecord(r.tracks) ? r.tracks : {};
  for (const t of FACILITIES[id].tracks) {
    tracks[t.id] = int(rTracks[t.id], fallback.tracks[t.id] ?? 0, 0, 200);
  }
  return {
    built: id === 'pad1' ? true : bool(r.built, fallback.built),
    tracks,
  };
}

function normalizeRocket(id: RocketId, raw: unknown, fallback: RocketState): RocketState {
  const r = isRecord(raw) ? raw : {};
  const rParts = isRecord(r.parts) ? r.parts : {};
  const rSub = isRecord(r.subsystems) ? r.subsystems : {};
  const f = fallback.parts;
  // R2 迁移：老存档只有 subsystems（engine / airframe / avionics），
  // 新结构为 parts（engine / fairing / fins / heatShield）。
  // engine←engine，fairing←airframe，fins←avionics，heatShield 初始为 0。
  const hasParts = isRecord(r.parts);
  const partLevel = (part: 'engine' | 'fairing' | 'fins' | 'heatShield', legacyKey: string): number => {
    if (hasParts) return int(rParts[part], f[part], 0, 200);
    if (part === 'heatShield') return 0;
    return int(rSub[legacyKey], f[part], 0, 200);
  };
  return {
    unlocked: id === 'T1' ? true : bool(r.unlocked, fallback.unlocked),
    parts: {
      engine: partLevel('engine', 'engine'),
      fairing: partLevel('fairing', 'airframe'),
      fins: partLevel('fins', 'avionics'),
      heatShield: partLevel('heatShield', 'heatShield'),
    },
    launches: int(r.launches, fallback.launches, 0, 1_000_000_000),
  };
}

function normalizeContracts(raw: unknown, state: GameState): ContractState[] {
  if (!Array.isArray(raw)) {
    return state.contracts;
  }
  const valid: ContractState[] = [];
  for (const item of raw.slice(0, 3)) {
    if (!isRecord(item)) continue;
    const id = str(item.id, '', 64);
    const title = str(item.title, '', 80);
    const templateId = str(item.templateId, '', 80);
    const grade = ['D', 'C', 'B', 'A', 'S'].includes(String(item.grade)) ? (item.grade as ContractState['grade']) : 'D';
    const status = ['active', 'completed', 'expired'].includes(String(item.status))
      ? (item.status as ContractState['status'])
      : 'active';
    if (!id || !title) continue;
    const count = num(item.count, 1, 1, 100000);
    const progress = num(item.progress, 0, 0, count);
    const expiresAt = item.expiresAt === null || item.expiresAt === undefined ? null : num(item.expiresAt, 0, 0);
    valid.push({
      id,
      templateId: templateId || id,
      title,
      client: str(item.client, '星港商业客户', 60),
      grade,
      desc: str(item.desc, '', 220),
      tag: typeof item.tag === 'string' ? (item.tag as ContractState['tag']) : 'any',
      minTier: int(item.minTier, 1, 1, 8),
      minPayloadTons: num(item.minPayloadTons, 0, 0, 10000),
      count,
      progress: status === 'completed' ? count : progress,
      rewardCash: num(item.rewardCash, 100, 0, 1e15),
      rewardScience: num(item.rewardScience, 1, 0, 1e12),
      rewardRep: num(item.rewardRep, 1, 0, 1e12),
      urgent: bool(item.urgent, false),
      timeLimitSec: num(item.timeLimitSec, 0, 0, 1e9),
      expiresAt,
      status,
    });
  }
  const out = valid;
  // 用唯一的临时 id 填充不足 3 个槽位
  let guard = 0;
  while (out.length < 3 && guard++ < 12) {
    const before = state.contracts.length;
    const fresh = state.contracts.find((c) => !out.some((o) => o.id === c.id));
    if (fresh) {
      out.push({ ...fresh });
    } else {
      fillContractSlots(state);
      if (state.contracts.length === before) break;
      const candidate = state.contracts[guard % state.contracts.length];
      if (candidate) out.push({ ...candidate, id: `${candidate.id}-fill${out.length}` });
    }
  }
  return out.slice(0, 3);
}

function normalizeOffline(raw: unknown): OfflineReport | null {
  if (!isRecord(raw)) return null;
  const legacyCashPerMin = num(raw.cashPerMin, 0, 0, 1e15);
  const legacySciencePerMin = num(raw.sciencePerMin, 0, 0, 1e15);
  const legacyRepPerMin = num(raw.repPerMin, 0, 0, 1e15);
  const autoRocket = typeof raw.autoRocketId === 'string' && ROCKET_IDS.includes(raw.autoRocketId) ? (raw.autoRocketId as RocketId) : null;
  const cash = num(raw.cash, 0, 0, 1e15);
  const science = num(raw.science, 0, 0, 1e15);
  const rep = num(raw.rep, 0, 0, 1e15);
  return {
    elapsedSec: num(raw.elapsedSec, 0, 0, 1e12),
    creditedSec: num(raw.creditedSec, 0, 0, 1e12),
    capped: bool(raw.capped, false),
    capHours: num(raw.capHours, 8, 0.1, 48),
    cash,
    science,
    rep,
    cashPerMin: num(raw.cashPerMin, legacyCashPerMin, 0, 1e15),
    sciencePerMin: num(raw.sciencePerMin, legacySciencePerMin, 0, 1e15),
    repPerMin: num(raw.repPerMin, legacyRepPerMin, 0, 1e15),
    doubled: bool(raw.doubled, false),
    at: num(raw.at, Date.now(), 0),
    stationCash: num(raw.stationCash, cash, 0, 1e15),
    autoCash: num(raw.autoCash, 0, -1e15, 1e15),
    autoLaunches: int(raw.autoLaunches, 0, 0, 1_000_000_000),
    offlineLaunchesTotal: int(raw.offlineLaunchesTotal, int(raw.autoLaunches, 0, 0, 1_000_000_000), 0, 1_000_000_000),
    offlineLaunchesSucceeded: int(raw.offlineLaunchesSucceeded, 0, 0, 1_000_000_000),
    offlineLaunchesFailed: int(raw.offlineLaunchesFailed, 0, 0, 1_000_000_000),
    autoRocketId: autoRocket,
    autoReliability: num(raw.autoReliability, 0, 0, 1),
    autoCompoundSuccessRate: num(raw.autoCompoundSuccessRate, 0, 0, 1),
    autoExpectedNetCash: num(raw.autoExpectedNetCash, 0, -1e15, 1e15),
    autoLaunchEnabled: bool(raw.autoLaunchEnabled, false),
    expectedOnlineCashPerMin: num(raw.expectedOnlineCashPerMin, legacyCashPerMin, -1e15, 1e15),
    expectedOnlineSciencePerMin: num(raw.expectedOnlineSciencePerMin, legacySciencePerMin, -1e15, 1e15),
    expectedOnlineRepPerMin: num(raw.expectedOnlineRepPerMin, legacyRepPerMin, -1e15, 1e15),
  };
}

/** 归一化新手引导进度（旧档缺失时用默认值补齐）。 */
function normalizeFtue(raw: unknown): FtueProgress {
  const def = createDefaultFtueProgress();
  if (!isRecord(raw)) return def;
  const done = Array.isArray(raw.done)
    ? Array.from(new Set(raw.done.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 48))).slice(0, 64)
    : def.done;
  return {
    enabled: bool(raw.enabled, def.enabled),
    step: str(raw.step, def.step, 48),
    done,
    seenSeparationTip: bool(raw.seenSeparationTip, def.seenSeparationTip),
  };
}

/**
 * 将任意来源（旧版本 / 被篡改 / 部分缺失）的存档归一化为当前版本。
 * 返回 null 代表根本不是可用存档对象。
 */
export function normalizeState(raw: unknown, now = Date.now()): GameState | null {
  if (!isRecord(raw)) return null;
  const seed = int(raw.rngState, Math.floor(now % 0x7fffffff), 1, 0x7fffffff);
  const out = createFreshState(now, seed);
  const rawVersion = int(raw.version, 1, 0, 999);

  out.version = SAVE_VERSION;
  // R3：设备标识首发即持久化。旧档没有该字段时生成一个并写回（此后稳定不变）。
  const rawDeviceId = typeof raw.deviceId === 'string' ? raw.deviceId.trim() : '';
  out.deviceId = DEVICE_ID_RE.test(rawDeviceId) ? rawDeviceId : createDeviceId(now);
  out.createdAt = num(raw.createdAt, now, 0);
  out.lastTickAt = num(raw.lastTickAt, now, 0);
  out.lastSavedAt = Math.min(now + 60000, num(raw.lastSavedAt, now, 0));
  out.gameTimeSec = num(raw.gameTimeSec, 0, 0, 1e12);
  out.cash = num(raw.cash ?? raw.money ?? raw.funds, out.cash, 0, 1e18);
  out.science = num(raw.science ?? raw.sciencePoints ?? raw.rp, out.science, 0, 1e18);
  out.reputation = num(raw.reputation ?? raw.rep, out.reputation, 0, 1e18);
  out.totalReputation = num(raw.totalReputation, Math.max(out.reputation, 0), 0, 1e18);
  out.reputation = Math.min(out.reputation, out.totalReputation);
  out.qualificationLevel = int(raw.qualificationLevel, out.qualificationLevel, 1, 10);
  out.era = int(raw.era, 1, 1, 10000);
  out.medals = int(raw.medals, 0, 0, 100000);
  out.prestigeCount = int(raw.prestigeCount, Math.max(0, out.era - 1), 0, 100000);
  out.rngState = seed;
  out.autoLaunch = bool(raw.autoLaunch, rawVersion < 3 ? false : out.autoLaunch);
  out.tutorialStep = int(raw.tutorialStep, 0, 0, 3);
  out.tutorialDone = bool(raw.tutorialDone, false);
  out.launchesSucceeded = int(raw.launchesSucceeded, 0, 0, 1e12);
  out.launchesFailed = int(raw.launchesFailed, 0, 0, 1e12);
  out.protocol = PROTOCOL_ORDER.includes(raw.protocol as ProtocolId) ? (raw.protocol as ProtocolId) : 'standard';
  out.insuranceEnabled = bool(raw.insuranceEnabled, false);
  const riskRaw = int(raw.riskTier, 0, 0, 4) as RiskTier;
  out.riskTier = RISK_TIER_ORDER.includes(riskRaw) ? riskRaw : 0;
  out.activeSkinId = SKINS.some((x) => x.id === raw.activeSkinId) ? String(raw.activeSkinId) : 'classic';
  if (isRecord(raw.management)) {
    const rm = raw.management; const m = out.management;
    m.successStreak = int(rm.successStreak, 0, 0, 1e9); m.bestSuccessStreak = int(rm.bestSuccessStreak, 0, 0, 1e9);
    m.totalSuccesses = int(rm.totalSuccesses, 0, 0, 1e12); m.totalFailures = int(rm.totalFailures, 0, 0, 1e12);
    m.accidents = int(rm.accidents, 0, 0, 1e12); m.blackBoxes = int(rm.blackBoxes, 0, 0, 1e12); m.insuredLosses = int(rm.insuredLosses, 0, 0, 1e12);
    m.insurancePayoutTotal = num(rm.insurancePayoutTotal, 0, 0, 1e18); m.manualSuccessBonus = num(rm.manualSuccessBonus, 0, 0, 1e18);
    m.nextEventAtSec = num(rm.nextEventAtSec, 95, 0, 1e12); m.eventsResolved = int(rm.eventsResolved, 0, 0, 1e9); m.highestRiskCleared = int(rm.highestRiskCleared, 0, 0, 4) as RiskTier;
    if (isRecord(rm.activeEvent) && typeof rm.activeEvent.id === 'string' && MANAGEMENT_EVENT_MAP[rm.activeEvent.id]) {
      m.activeEvent = { id: rm.activeEvent.id, offeredAtSec: num(rm.activeEvent.offeredAtSec, out.gameTimeSec, 0, 1e12), expiresAtSec: num(rm.activeEvent.expiresAtSec, out.gameTimeSec + 120, 0, 1e12) };
    }
    if (Array.isArray(rm.modifiers)) m.modifiers = rm.modifiers.filter(isRecord).filter((x) => typeof x.id === 'string' && typeof x.label === 'string').slice(0, 12).map((x) => ({ id: String(x.id).slice(0, 80), label: String(x.label).slice(0, 40), successBonus: num(x.successBonus, 0, -0.5, 0.5), revenueMult: num(x.revenueMult, 1, 0.1, 5), prepMult: num(x.prepMult, 1, 0.1, 5), costMult: num(x.costMult, 1, 0.1, 5), untilSec: typeof x.untilSec === 'number' ? num(x.untilSec, 0, 0, 1e12) : null, launchesLeft: typeof x.launchesLeft === 'number' ? int(x.launchesLeft, 0, 0, 1e6) : null }));
    if (Array.isArray(rm.eventHistory)) m.eventHistory = rm.eventHistory.filter(isRecord).slice(-40).map((x) => ({ id: str(x.id, '', 40), optionId: str(x.optionId, '', 40), at: num(x.at, 0, 0, 1e12), result: str(x.result, '', 200) }));
  }
  if (isRecord(raw.achievements)) {
    for (const [id, val] of Object.entries(raw.achievements)) {
      if (!ACHIEVEMENT_MAP[id] || !isRecord(val)) continue;
      const unlocked = bool(val.unlocked, false);
      out.achievements[id] = { unlocked, claimed: unlocked && bool(val.claimed, false), at: val.at === null ? null : num(val.at, 0, 0, 1e12), ...(typeof val.claimedAt === 'number' ? { claimedAt: num(val.claimedAt, 0, 0, 1e12) } : {}) };
    }
  }

  const rFacilities = isRecord(raw.facilities) ? raw.facilities : {};
  for (const id of FACILITY_IDS) {
    const fid = id as FacilityId;
    out.facilities[fid] = normalizeFacility(fid, rFacilities[fid], out.facilities[fid]);
  }
  out.facilities.pad1.built = true;

  // R2：研发队列（槽位 + 进行中的部件研发项目）。
  if (isRecord(raw.research)) {
    const rr = raw.research;
    out.research = {
      slots: int(rr.slots, 1, 1, 4),
      jobs: Array.isArray(rr.jobs)
        ? rr.jobs.filter(isRecord).slice(0, 4).map((j) => ({
            rocketId: (ROCKET_IDS.includes(String(j.rocketId)) ? j.rocketId : 'T1') as RocketId,
            partId: (['engine', 'fairing', 'fins', 'heatShield'] as const).includes(j.partId as 'engine') ? (j.partId as 'engine' | 'fairing' | 'fins' | 'heatShield') : 'engine',
            targetLevel: int(j.targetLevel, 1, 1, 50),
            totalSec: num(j.totalSec, 30, 1, 3600),
            remainSec: num(j.remainSec, 30, 0, 3600),
            scienceCost: num(j.scienceCost, 0, 0, 1e12),
          }))
        : [],
    };
  }

  const rRockets = isRecord(raw.rockets) ? raw.rockets : {};
  for (const id of ROCKET_IDS) {
    const rid = id as RocketId;
    out.rockets[rid] = normalizeRocket(rid, rRockets[rid], out.rockets[rid]);
  }
  out.rockets.T1.unlocked = true;
  const active = typeof raw.activeRocket === 'string' && ROCKET_IDS.includes(raw.activeRocket) && out.rockets[raw.activeRocket as RocketId].unlocked
    ? (raw.activeRocket as RocketId)
    : 'T1';
  out.activeRocket = active;

  out.tech = Array.isArray(raw.tech)
    ? Array.from(new Set(raw.tech.filter((t): t is string => typeof t === 'string' && TECH_IDS.has(t))))
    : [];
  // 若 T6+ 已解锁，保留其科技前置，避免存档层级不一致导致显示卡死
  for (const id of ROCKET_IDS) {
    if (out.rockets[id as RocketId].unlocked) {
      for (const req of ROCKETS[id as RocketId].unlock.tech) {
        if (TECH_IDS.has(req) && !out.tech.includes(req)) out.tech.push(req);
      }
    }
  }

  const rCrew = isRecord(raw.crew) ? raw.crew : {};
  const usedSlots = new Set<CrewSlot>();
  const usedPosts = new Set<CrewPostId>();
  for (const id of CREW_ORDER) {
    const r = isRecord(rCrew[id]) ? (rCrew[id] as Dict) : {};
    const def = CREW[id];
    const recruited = bool(r.recruited, false);
    const level = recruited ? int(r.level, 1, 1, def.maxLevel) : 1;
    let assignedSlot: CrewSlot | null = null;
    if (recruited && typeof r.assignedSlot === 'string' && CREW_SLOTS.includes(r.assignedSlot as CrewSlot)) {
      const slot = r.assignedSlot as CrewSlot;
      const unlockedSlot = slot === 'launch' || slot === 'station' || (out.facilities[slot as FacilityId]?.built ?? false);
      if (unlockedSlot && !usedSlots.has(slot)) {
        assignedSlot = slot;
        usedSlots.add(slot);
      }
    }
    // R4：岗位（6 大核心岗位槽）。老档没有 post 字段时，由旧派驻位 + 技能归属推导，
    // 保证「已派驻即有加成」的既有进度 100% 无损。
    let post: CrewPostId | null = null;
    if (recruited) {
      if (typeof r.post === 'string' && CREW_POST_IDS.includes(r.post as CrewPostId)) {
        const p = r.post as CrewPostId;
        if (!usedPosts.has(p)) {
          post = p;
          usedPosts.add(p);
        }
      } else if (assignedSlot && assignedSlot === def.preferredSlot) {
        const derived = postForEffectKey(def.effectKey);
        if (derived && !usedPosts.has(derived)) {
          post = derived;
          usedPosts.add(derived);
        }
      }
    }
    let specialty: CrewSpecialtyId | null = null;
    if (recruited && typeof r.specialty === 'string' && CREW_SPECIALTY_IDS.includes(r.specialty as CrewSpecialtyId)) {
      specialty = r.specialty as CrewSpecialtyId;
    }
    const specialtyLevel = specialty ? int(r.specialtyLevel, 0, 0, 12) : 0;
    out.crew[id] = { recruited, level, assignedSlot, post, specialty, specialtyLevel } satisfies CrewState;
  }

  const rStation = isRecord(raw.station) ? raw.station : {};
  for (const id of STATION_IDS) {
    const sid = id as StationModuleId;
    const r = isRecord(rStation[sid]) ? (rStation[sid] as Dict) : {};
    const built = bool(r.built, false);
    out.station[sid] = {
      built: sid === 'core' ? built : built && out.station.core.built,
      level: built ? int(r.level, 1, 1, 100) : 0,
    } satisfies StationModuleState;
  }
  if (!out.station.core.built) {
    for (const id of STATION_IDS) out.station[id as StationModuleId] = { built: false, level: 0 };
  }

  const rExp = isRecord(raw.expeditions) ? raw.expeditions : {};
  for (const id of EXPEDITION_IDS) {
    const eid = id as ExpeditionId;
    const r = isRecord(rExp[eid]) ? (rExp[eid] as Dict) : {};
    const req = EXPEDITIONS[eid].requiredTons;
    const tons = num(r.tons, 0, 0, req);
    const segmentsBuilt = int(r.segmentsBuilt, 0, 0, 3);
    out.expeditions[eid] = {
      tons: Math.min(req, tons),
      segmentsBuilt,
      completed: bool(r.completed, false) && tons >= req - 1e-6,
    } satisfies ExpeditionState;
  }

  out.contracts = normalizeContracts(raw.contracts, out);
  if (out.contracts.length < 3) fillContractSlots(out);
  out.contractSeq = int(raw.contractSeq, 10000, 0, 1e12);
  out.launchesTotal = int(raw.launchesTotal, 0, 0, 1e12);
  const rBy = isRecord(raw.launchesByRocket) ? raw.launchesByRocket : {};
  for (const id of ROCKET_IDS) {
    out.launchesByRocket[id as RocketId] = int(rBy[id], 0, 0, 1e12);
  }

  const rPipe = isRecord(raw.pipeline) ? raw.pipeline : {};
  const p = out.pipeline;
  p.partsBuffer = num(rPipe.partsBuffer, p.partsBuffer, 0, 1e7);
  p.factoryProgress = num(rPipe.factoryProgress, p.factoryProgress, 0, 0.9999);
  p.transportBuffer = num(rPipe.transportBuffer, p.transportBuffer, 0, 1e7);
  p.transportProgress = num(rPipe.transportProgress, p.transportProgress, 0, 0.9999);
  p.transportInTransit = num(rPipe.transportInTransit, 0, 0, 1e7);
  p.vabProgress = num(rPipe.vabProgress, p.vabProgress, 0, 1e7);
  p.propellant = num(rPipe.propellant, p.propellant, 0, 1e8);
  p.refurbStock = int(rPipe.refurbStock, p.refurbStock, 0, 1e7);
  p.manualWorkshopProgress = num(rPipe.manualWorkshopProgress, p.manualWorkshopProgress, 0, 0.9999);
  const rPads = isRecord(rPipe.pads) ? rPipe.pads : {};
  for (const pad of ['pad1', 'pad2'] as PadId[]) {
    p.pads[pad] = normalizePad(rPads[pad], p.pads[pad]);
    const rp = isRecord(rPads[pad]) ? (rPads[pad] as Dict) : {};
    p.pads[pad].flight = normalizeFlight(rp.flight, pad);
    p.pads[pad].maintenance = p.pads[pad].flight ? null : normalizeMaintenance(rp.maintenance);
    if (p.pads[pad].flight || p.pads[pad].maintenance) { p.pads[pad].rocketOnPad = false; p.pads[pad].rocketId = null; p.pads[pad].holdSec = 0; p.pads[pad].launchQueued = false; }
  }
  if (Array.isArray(rPipe.refurbQueue)) {
    p.refurbQueue = rPipe.refurbQueue
      .filter((it): it is Dict => isRecord(it) && ROCKET_IDS.includes(String(it.rocketId)))
      .slice(0, 8)
      .map((it, idx) => ({
        id: str(it.id, `rf-migrated-${idx}`, 64),
        rocketId: it.rocketId as RocketId,
        neededSec: num(it.neededSec, 30, 1, 1e6),
        progressSec: num(it.progressSec, 0, 0, 1e6),
        source: it.source === 'challenge' ? 'challenge' : 'auto',
      } satisfies RefurbItem));
  }
  if (isRecord(rPipe.assembledKits)) {
    p.assembledKits = { ...p.assembledKits };
    for (const id of ROCKET_IDS) {
      (p.assembledKits as Record<string, number>)[id] = int((rPipe.assembledKits as Dict)[id], 0, 0, 100);
    }
  }

  const rDaily = isRecord(raw.daily) ? raw.daily : {};
  out.daily = {
    lastCheckinDate: typeof rDaily.lastCheckinDate === 'string' ? rDaily.lastCheckinDate.slice(0, 10) : null,
    streak: int(rDaily.streak, 0, 0, 7),
    totalCheckins: int(rDaily.totalCheckins, 0, 0, 1e9),
    chestsClaimed: Array.isArray(rDaily.chestsClaimed)
      ? Array.from(new Set(rDaily.chestsClaimed.filter((x): x is string => typeof x === 'string').slice(0, 16)))
      : [],
    boostUntilSec: num(rDaily.boostUntilSec, 0, 0, 1e12),
    offlineDoubleArmed: bool(rDaily.offlineDoubleArmed, false),
  };

  if (isRecord(raw.lastLaunch) && ROCKET_IDS.includes(String(raw.lastLaunch.rocketId))) {
    const l = raw.lastLaunch;
    out.lastLaunch = {
      rocketId: l.rocketId as RocketId,
      revenue: num(l.revenue, 0, 0, 1e15),
      cost: num(l.cost, 0, 0, 1e15),
      netCash: num(l.netCash, 0, -1e15, 1e15),
      science: num(l.science, 0, 0, 1e15),
      rep: num(l.rep, 0, 0, 1e15),
      reused: bool(l.reused, false),
      reuseDiscount: num(l.reuseDiscount, 0, 0, 0.9),
      recovered: bool(l.recovered, false),
      manual: bool(l.manual, false),
      pad: l.pad === 'pad2' ? 'pad2' : 'pad1',
      at: num(l.at, 0, 0),
      contractsAdvanced: int(l.contractsAdvanced, 0, 0, 100),
      expeditionTons: num(l.expeditionTons, 0, 0, 1e6),
      success: bool(l.success, true), outcome: l.success === false ? 'failed' : 'success', failureReason: str(l.failureReason, '', 160), grossRevenue: num(l.grossRevenue, num(l.revenue, 0, 0, 1e15), 0, 1e15),
      riskTier: int(l.riskTier, 0, 0, 4) as RiskTier, weather: WEATHER_CYCLE.includes(l.weather as ActiveFlight['weather']) ? (l.weather as ActiveFlight['weather']) : 'clear', protocol: PROTOCOL_ORDER.includes(l.protocol as ProtocolId) ? (l.protocol as ProtocolId) : 'standard', reliability: num(l.reliability, 0.8, 0, 1),
      insurancePayout: num(l.insurancePayout, 0, 0, 1e15), penalty: num(l.penalty, 0, 0, 1e15), depositForfeited: num(l.depositForfeited, 0, 0, 1e15), repLoss: num(l.repLoss, 0, 0, 1e12), blackBoxScience: num(l.blackBoxScience, 0, 0, 1e15), maintenanceSec: num(l.maintenanceSec, 0, 0, 120), manualBonus: num(l.manualBonus, 0, 0, 1e15),
    } satisfies LaunchSummary;
  } else {
    out.lastLaunch = null;
  }
  if (isRecord(raw.lastPrestige)) {
    const lp = raw.lastPrestige;
    out.lastPrestige = {
      era: int(lp.era, out.era, 1, 10000),
      medalsGain: int(lp.medalsGain, 0, 0, 100000),
      medals: int(lp.medals, out.medals, 0, 100000),
      bonus: num(lp.bonus, 1, 1, 1000),
      at: num(lp.at, now, 0),
    } satisfies PrestigeReport;
  } else {
    out.lastPrestige = null;
  }
  out.pendingOfflineReport = normalizeOffline(raw.pendingOfflineReport);
  if (isRecord(raw.flags)) {
    const rf = raw.flags;
    out.flags = {
      firstFactoryBuilt: bool(rf.firstFactoryBuilt, out.flags.firstFactoryBuilt),
      manualRecoveries: int(rf.manualRecoveries, 0, 0, 1e7),
      challengesWon: int(rf.challengesWon, 0, 0, 1e7),
      bestFlightAltitudeKm: num(rf.bestFlightAltitudeKm, 0, 0, 1e9),
      bestLandingGrade: typeof rf.bestLandingGrade === 'string' ? rf.bestLandingGrade.slice(0, 2) : '-',
      recoveriesTotal: int(rf.recoveriesTotal, 0, 0, 1e9), maxReliabilityEver: num(rf.maxReliabilityEver, 0, 0, 1), challengeGrades: Array.isArray(rf.challengeGrades) ? Array.from(new Set(rf.challengeGrades.filter((x): x is string => typeof x === 'string' && ['S', 'A', 'B', 'C'].includes(x)))).slice(0, 8) : [],
      claimedGoals: Array.isArray(rf.claimedGoals) ? Array.from(new Set(rf.claimedGoals.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 48))).slice(0, 64) : [],
      claimedMilestones: Array.isArray(rf.claimedMilestones) ? Array.from(new Set(rf.claimedMilestones.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1e6))).slice(0, 16) : [],
      bestFlightTrace: Array.isArray(rf.bestFlightTrace) ? rf.bestFlightTrace.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1).slice(0, 480) : [],
      maxPartLevel: int(rf.maxPartLevel ?? rf.maxSubsystemLevel, 0, 0, 200),
      // R3：这几个历史峰值同样属于「既有进度」，迁移时必须无损带过。
      maxFacilityLevel: int(rf.maxFacilityLevel, out.flags.maxFacilityLevel ?? 0, 0, 200),
      maxStationLevel: int(rf.maxStationLevel, out.flags.maxStationLevel ?? 0, 0, 200),
      totalProductionCash: num(rf.totalProductionCash, out.flags.totalProductionCash ?? 0, 0, 1e18),
      dropoffReadyAt: num(rf.dropoffReadyAt, 0, 0, 1e9),
      dropoffNextAt: num(rf.dropoffNextAt, DROPOFF_FIRST_AT, 0, 1e9),
      // R3：已领取离线的截止时间戳（毫秒）。离线结算幂等的唯一依据。
      claimedOfflineUntil: int(rf.claimedOfflineUntil, 0, 0, 1e15),
      // R3：新手引导进度。
      ftue: normalizeFtue(rf.ftue),
      // R4：乘员图鉴与培训点。
      crewCodex: Array.isArray(rf.crewCodex)
        ? Array.from(new Set(rf.crewCodex.filter((x): x is string => typeof x === 'string' && CREW_ORDER.includes(x)))).slice(0, 24)
        : [],
      crewCodexMult: num(rf.crewCodexMult, 0, 0, 10),
      trainingPoints: int(rf.trainingPoints, 0, 0, 1e6),
      trainingPointsDay: int(rf.trainingPointsDay, -1, -1, 1e9),
      trainingPointsIssued: int(rf.trainingPointsIssued, 0, 0, 1e7),
      // R4：轮换增益窗口与每日发射窗口天气。
      rotationBoostUntil: int(rf.rotationBoostUntil, 0, 0, 1e15),
      rotationDay: int(rf.rotationDay, -1, -1, 1e9),
      rotationWeather: typeof rf.rotationWeather === 'string' && ['clear', 'jet', 'storm', 'alignment'].includes(rf.rotationWeather) ? rf.rotationWeather : '',
    };
  }
  // R4：常驻轮换状态（签到 / 累计档位 / 每日天气 / 现金竞速）。
  out.rotation = normalizeRotationState(isRecord(raw.rotation) ? raw.rotation : null);
  if (out.lastLaunch) out.lastTickAt = Math.max(out.lastTickAt, 0);
  return out;
}

export type LoadStatus = 'empty' | 'loaded' | 'migrated' | 'recovered';

export interface LoadResult {
  state: GameState;
  status: LoadStatus;
  notice?: string;
  /** 归一化后的存档版本（恒为 SAVE_VERSION）。 */
  version?: number;
  /** 读到的原始存档版本（v2 / v3 / v4；完全没有版本号时按 1 处理）。 */
  sourceVersion?: number;
  /** 原始信封中的校验和（裸 state 存档没有校验和）。 */
  checksum?: string;
  /** 是否已把损坏内容备份到 <SAVE_KEY>.bad。 */
  backedUp?: boolean;
  /** 坏档备份键名（backedUp 为 true 时有效）。 */
  backupKey?: string;
}

/** 解析存档字符串；任何坏档、截断、校验和不匹配都安全回退到全新存档。 */
export function parseSave(raw: string | null | undefined, now = Date.now()): LoadResult {
  const fallback = () => createFreshState(now, Math.floor(now % 0x7fffffff) + 1);
  if (!raw) return { state: fallback(), status: 'empty', version: SAVE_VERSION, sourceVersion: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: fallback(), status: 'recovered', version: SAVE_VERSION, sourceVersion: 0, notice: '存档文件损坏，已启用坏档保护并创建全新星港' };
  }
  if (!isRecord(parsed)) {
    return { state: fallback(), status: 'recovered', version: SAVE_VERSION, sourceVersion: 0, notice: '存档结构异常，已启用坏档保护并创建全新星港' };
  }
  let payload: unknown = parsed;
  let legacyVersion = 1;
  let checksum: string | undefined;
  if (isRecord(parsed.state)) {
    payload = parsed.state;
    legacyVersion = int((parsed.state as Dict).version, 1, 1, 999);
    if (typeof parsed.checksum === 'string') {
      checksum = parsed.checksum;
      const body = JSON.stringify(parsed.state);
      if (fnv1a(body) !== parsed.checksum) {
        return { state: fallback(), status: 'recovered', version: SAVE_VERSION, sourceVersion: legacyVersion, checksum, notice: '存档校验和不匹配（疑似数据损坏），已启用坏档保护' };
      }
    }
  } else {
    // 裸 state 存档（v1 / v2 / v3 早期版本）：没有信封，版本号直接读自 state 顶层。
    legacyVersion = int(parsed.version, 1, 1, 999);
  }
  const normalized = normalizeState(payload, now);
  if (!normalized) {
    return { state: fallback(), status: 'recovered', version: SAVE_VERSION, sourceVersion: legacyVersion, checksum, notice: '存档内容无法识别，已启用坏档保护并创建全新星港' };
  }
  if (legacyVersion < SAVE_VERSION) {
    return { state: normalized, status: 'migrated', version: SAVE_VERSION, sourceVersion: legacyVersion, checksum, notice: `旧版存档 v${legacyVersion} 已迁移至 v${SAVE_VERSION}` };
  }
  return { state: normalized, status: 'loaded', version: SAVE_VERSION, sourceVersion: legacyVersion, checksum };
}

// =========================================================================
// R3：存档加固（写入后回读校验 + 坏档备份 + 读写一体 API）
// =========================================================================

/** 存档存储接口：微信小游戏 wx.getStorageSync / wx.setStorageSync 的最小抽象。 */
export interface SaveStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** 写入结果：ok=false 表示写入后回读校验仍然失败（已备份坏档，调用方应回退到全新存档）。 */
export interface SaveWriteResult {
  /** 是否写入并回读校验成功。 */
  ok: boolean;
  /** verified = 写入成功且回读校验通过；recovered = 回读失败但坏档已备份；failed = 存储层写入异常。 */
  status: 'verified' | 'recovered' | 'failed';
  /** 回读校验是否通过。 */
  verified: boolean;
  /** 实际尝试写入的次数（1 = 一次成功，2 = 重试后仍失败）。 */
  attempts: number;
  /** 是否已把损坏内容备份到 <SAVE_KEY>.bad。 */
  backedUp: boolean;
  /** 坏档备份键名（backedUp 为 true 时有效）。 */
  backupKey?: string;
  /** 面向玩家的中文提示。 */
  notice?: string;
  /** 实际写入的存档字符串。 */
  raw: string;
}

/**
 * 校验一个存档字符串是否为结构完整且校验和一致的信封。
 * 纯函数，便于单测：截断 JSON、缺 state、校验和不匹配都返回 false。
 */
export function verifySaveEnvelope(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!isRecord(parsed)) return false;
  if (!isRecord(parsed.state)) return false;
  if (typeof parsed.checksum !== 'string') return false;
  return fnv1a(JSON.stringify(parsed.state)) === parsed.checksum;
}

/**
 * 把损坏的原始存档字符串备份到 <SAVE_KEY>.bad。
 * 默认不覆盖已存在的 .bad（保留首次捕获的坏档现场）；传 overwrite=true 时才用最新坏档覆盖。
 * 永不抛错：存储层异常一律返回 false。
 */
export function backupBadSave(raw: string | null | undefined, storage: SaveStorage, overwrite = false): boolean {
  if (!raw) return false;
  try {
    if (!overwrite) {
      const existing = storage.get(SAVE_BACKUP_KEY);
      if (existing) return false;
    }
    storage.set(SAVE_BACKUP_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

/**
 * 写入存档并回读验证：序列化 → 写入 → 回读 → 重新校验 checksum。
 * 回读失败时重试一次；仍失败则把损坏内容备份为 <SAVE_KEY>.bad 并返回失败状态（永不崩、永不白屏）。
 *
 * 副作用：会把 state.lastSavedAt 推进到 now（不早于原值），保证下次离线窗口从本次存档时刻起算。
 */
export function saveStateToStorage(state: GameState, storage: SaveStorage, now = Date.now()): SaveWriteResult {
  if (Number.isFinite(now) && now > 0) state.lastSavedAt = Math.max(state.lastSavedAt, now);
  const raw = serializeSave(state);
  const maxAttempts = 2;
  let attempts = 0;
  let lastRead: string | null = null;
  while (attempts < maxAttempts) {
    attempts += 1;
    try {
      storage.set(SAVE_KEY, raw);
    } catch {
      // 存储层写入异常：再试一次；仍失败按 failed 返回（不抛错）。
      if (attempts >= maxAttempts) {
        const backedUp = backupBadSave(raw, storage);
        return {
          ok: false,
          status: 'failed',
          verified: false,
          attempts,
          backedUp,
          backupKey: backedUp ? SAVE_BACKUP_KEY : undefined,
          notice: `存档写入失败，原始内容已备份为 ${SAVE_BACKUP_KEY}`,
          raw,
        };
      }
      continue;
    }
    try {
      lastRead = storage.get(SAVE_KEY);
    } catch {
      lastRead = null;
    }
    if (verifySaveEnvelope(lastRead)) {
      return { ok: true, status: 'verified', verified: true, attempts, backedUp: false, raw };
    }
  }
  const backedUp = backupBadSave(lastRead ?? raw, storage);
  return {
    ok: false,
    status: 'recovered',
    verified: false,
    attempts,
    backedUp,
    backupKey: backedUp ? SAVE_BACKUP_KEY : undefined,
    notice: `存档写入后回读校验失败，原始内容已备份为 ${SAVE_BACKUP_KEY}`,
    raw,
  };
}

/**
 * 从存储读取存档：读主键 → 解析。
 * 解析失败 / 校验和不匹配 / 归一化失败时，把原始坏档备份到 <SAVE_KEY>.bad 并回退到全新存档（status 'recovered'）。
 * 正常存档 status 'loaded'；旧版本 status 'migrated'。
 */
export function loadStateFromStorage(storage: SaveStorage, now = Date.now()): LoadResult {
  let raw: string | null = null;
  try {
    raw = storage.get(SAVE_KEY);
  } catch {
    raw = null;
  }
  const res = parseSave(raw, now);
  if (res.status === 'recovered' && raw) {
    const backedUp = backupBadSave(raw, storage);
    return {
      ...res,
      backedUp,
      backupKey: backedUp ? SAVE_BACKUP_KEY : undefined,
      notice: `${res.notice ?? '存档损坏'}；损坏内容已备份为 ${SAVE_BACKUP_KEY}`,
    };
  }
  return { ...res, backedUp: false };
}
