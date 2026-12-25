import { CREW_ORDER } from '../src/config/crew';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { STATION_MODULE_ORDER } from '../src/config/station';
import { EXPEDITIONS } from '../src/config/expeditions';
import { NORMAL_ECONOMY, QA_ECONOMY, type TestingEconomyConfig } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { MANAGEMENT_EVENT_MAP } from '../src/config/v3';
import { prestigeEligible, prestigeGain, quoteLaunch } from '../src/core/formulas';
import { milestoneBonusMult } from '../src/config/milestones';
import type { FacilityId, GameState, RocketId, StationModuleId } from '../src/core/types';

const TECH_ORDER = ['solid_boost','alloy_airframe','heavy_transport','rideshare','rp1_lox_cycle','grid_fins','orbital_cryo_depot','robot_assembly','vertical_recovery','methalox_regen','fast_refurb_48h','smart_dispatch','lunar_isru','full_flow_staged','mars_supply_line','dual_pad_ops','carbon_composite','nuclear_thermal','deep_energy_array','autonomous_lighthouse','recovery_parachute_rack','recovery_drag_chute','recovery_heat_reuse','recovery_catch_ring'];
const UPGRADE_ORDER: FacilityId[] = ['factory', 'transport', 'vab', 'cryo', 'pad1', 'asds', 'pad2_deep'];

export interface BotMilestones {
  stageBuiltMin: Partial<Record<FacilityId, number>>;
  rocketUnlockedMin: Partial<Record<RocketId, number>>;
  stationBuiltMin: Partial<Record<StationModuleId, number>>;
  stationAllBuiltMin: number | null;
  expeditionsCompletedMin: Partial<Record<keyof typeof EXPEDITIONS, number>>;
  techResearchedCount: number;
  techAllMin: number | null;
  crewRecruitedCount: number;
  finalCash: number;
  finalScience: number;
  finalReputation: number;
  finalTotalReputation: number;
  finalTier: number;
  totalRunsSec: number;
  activeTimeMinAfter24h: number;
  reachedAtMin: number | null;
  reachedAtDay: number | null;
  activeMinutes: number;
  launchesTotal: number;
  launchesSucceeded: number;
  launchesFailed: number;
  eventsResolved: number;
  achievementsUnlocked: number;
  achievementsClaimed: number;
  maxedFacilityTracks: number;
  maxedSubsystems: number;
  maxStationLevel: number;
  facilityTrackLevels: number[];
  subsystemLevels: number[];
  stationLevels: number[];
}

export interface BotOptions {
  maxDays?: number;
  activeMinutesPerDay?: number;
  sessionsPerDay?: number;
  stepSec?: number;
  continuous?: boolean;
  trace?: boolean;
  seed?: number;
  upgrades?: boolean;
  subsystems?: boolean;
  riskTier?: 0 | 1 | 2 | 3 | 4;
  insurance?: boolean;
  protocol?: 'fast' | 'standard' | 'strict';
}

function* runBotGen(
  economy: TestingEconomyConfig,
  opts: BotOptions = {},
): Generator<void, BotMilestones, undefined> {
  const maxDays = opts.maxDays ?? 31;
  const activeMinutesPerDay = opts.activeMinutesPerDay ?? 16;
  const sessions = opts.sessionsPerDay ?? 4;
  const stepSec = opts.stepSec ?? 2;
  const continuous = opts.continuous ?? false;
  const seed = opts.seed ?? 20250308;
  const sim = GameSimulation.fresh(1735000000000, economy, seed);
  sim.completeTutorial();
  if (opts.riskTier) sim.setRiskTier(opts.riskTier);
  if (opts.insurance) sim.setInsuranceEnabled(true);
  if (opts.protocol) sim.setProtocol(opts.protocol);
  const m: BotMilestones = {
    stageBuiltMin: {}, rocketUnlockedMin: {}, stationBuiltMin: {}, stationAllBuiltMin: null,
    expeditionsCompletedMin: {}, techResearchedCount: 0, techAllMin: null, crewRecruitedCount: 0,
    finalCash: 0, finalScience: 0, finalReputation: 0, finalTotalReputation: 0, finalTier: 1,
    totalRunsSec: 0, activeTimeMinAfter24h: 0, reachedAtMin: null, reachedAtDay: null, activeMinutes: 0,
    launchesTotal: 0, launchesSucceeded: 0, launchesFailed: 0, eventsResolved: 0, achievementsUnlocked: 0, achievementsClaimed: 0,
    maxedFacilityTracks: 0, maxedSubsystems: 0, maxStationLevel: 0, facilityTrackLevels: [], subsystemLevels: [], stationLevels: [],
  };
  const allStationDone = (s: GameState) => STATION_MODULE_ORDER.every((id) => s.station[id].built);
  const allRocketsUnlocked = (s: GameState) => ROCKET_ORDER.every((id) => s.rockets[id].unlocked);
  const allExpeditionsDone = (s: GameState) => Object.values(s.expeditions).every((e) => e.completed);
  const allTechDone = (s: GameState) => s.tech.length >= TECH_ORDER.length;
  let reachedGameTimeSec: number | null = null;
  let checkinDone = false;
  let activeSec = 0;
  let lastTraceDay = -1;

  const snapshot = (s: GameState, day: number, label: string) => {
    m.finalCash = s.cash; m.finalScience = s.science; m.finalReputation = s.reputation; m.finalTotalReputation = s.totalReputation;
    m.finalTier = ROCKETS[s.activeRocket].tier; m.techResearchedCount = s.tech.length;
    m.crewRecruitedCount = CREW_ORDER.filter((id) => s.crew[id].recruited).length; m.activeMinutes = Math.round((activeSec / 60) * 10) / 10;
    m.launchesTotal = s.launchesTotal; m.launchesSucceeded = s.launchesSucceeded; m.launchesFailed = s.launchesFailed;
    m.eventsResolved = s.management.eventsResolved; m.achievementsUnlocked = Object.values(s.achievements).filter((a) => a.unlocked).length; m.achievementsClaimed = Object.values(s.achievements).filter((a) => a.claimed).length;
    const flv = FACILITY_ORDER.flatMap((id) => FACILITIES[id].tracks.map((t) => s.facilities[id].built ? s.facilities[id].tracks[t.id] ?? 0 : 0));
    const slv = ROCKET_ORDER.flatMap((id) => ROCKETS[id].parts.map((x) => s.rockets[id].parts[x.id] ?? 0));
    m.facilityTrackLevels = flv; m.subsystemLevels = slv; m.stationLevels = STATION_MODULE_ORDER.map((id) => s.station[id].level);
    m.maxedFacilityTracks = flv.filter((x) => x >= 100).length; m.maxedSubsystems = slv.filter((x) => x >= 50).length; m.maxStationLevel = Math.max(0, ...m.stationLevels);
    if (reachedGameTimeSec !== null) m.activeTimeMinAfter24h = Math.max(0, Math.round(((reachedGameTimeSec - 86400) / 60) * 10) / 10);
    if (opts.trace && day !== lastTraceDay) {
      lastTraceDay = day;
      const st = sim.stats();
      // eslint-disable-next-line no-console
      console.log(`[BOT ${label}] day=${day + 1} activeMin=${m.activeMinutes} cash=${Math.round(s.cash)} sci=${Math.round(s.science)} rep=${Math.round(s.totalReputation)} T=${s.activeRocket} launch=${s.launchesSucceeded}/${s.launchesTotal} fac=[${FACILITY_ORDER.filter((f) => s.facilities[f].built).map((f) => f + ':' + Math.min(...FACILITIES[f].tracks.map((t) => s.facilities[f].tracks[t.id] ?? 0)) + '-' + Math.max(...FACILITIES[f].tracks.map((t) => s.facilities[f].tracks[t.id] ?? 0)).toString()).join(' ')}] stationMax=${m.maxStationLevel} tech=${s.tech.length} events=${s.management.eventsResolved} maxFac=${m.maxedFacilityTracks} maxSub=${m.maxedSubsystems} rel=${(quoteLaunch(s, s.activeRocket, st).reliability * 100).toFixed(1)}%`);
    }
  };

  const decide = () => {
    const s = sim.state;
    const tMin = Math.round((activeSec / 60) * 10) / 10;
    if (!checkinDone) { if (sim.checkIn('2026-01-01').ok) checkinDone = true; }
    for (const c of [...s.contracts]) if (c.status === 'completed') sim.claimContract(c.id);
    for (let st = 1; st <= 6; st++) sim.claimStageChest(st);
    for (const id of Object.keys(s.achievements)) if (s.achievements[id].unlocked && !s.achievements[id].claimed) sim.claimAchievement(id);
    if (s.management.activeEvent) {
      const ev = s.management.activeEvent;
      // 使用导出映射避免耦合内部字段
      const options = managementOptions(ev.id);
      const first = options[0];
      const affordable = !first.cashPct || first.cashPct >= 0 || s.cash * -first.cashPct <= s.cash * 0.3;
      sim.resolveManagementEvent(affordable ? first.id : (options[1]?.id ?? first.id));
    }
    for (const id of FACILITY_ORDER) {
      if (!s.facilities[id].built && sim.facilityStatus(id).canBuild) { sim.buildFacility(id); m.stageBuiltMin[id] = tMin; }
    }
    for (const id of ROCKET_ORDER) {
      if (!s.rockets[id].unlocked && sim.rocketStatus(id).canUnlock) { sim.unlockRocket(id); m.rocketUnlockedMin[id] = tMin; }
    }
    for (const id of TECH_ORDER) {
      if (s.tech.includes(id)) continue;
      if (sim.techResearchStatus(id).canResearch) sim.researchTech(id);
    }
    for (const id of STATION_MODULE_ORDER) {
      if (!s.station[id].built && sim.stationStatus(id).canBuild) {
        sim.buildStationModule(id); m.stationBuiltMin[id] = tMin;
        if (allStationDone(s) && m.stationAllBuiltMin === null) m.stationAllBuiltMin = tMin;
      }
    }
    for (const id of CREW_ORDER) {
      const cs = s.crew[id];
      if (!cs.recruited && sim.crewRecruitStatus(id).canRecruit && s.cash > sim.crewRecruitStatus(id).cost.cash * 2.2) sim.recruitCrew(id);
      if (cs.recruited && !cs.assignedSlot) sim.assignCrew(id);
      if (cs.recruited) { const us = sim.crewUpgradeStatus(id); if (us.canUpgrade && us.cost < s.cash * 0.04) sim.upgradeCrew(id); }
    }
    if (opts.upgrades !== false) {
      // 后续仍有大额解锁时只拿流动资金的一小部分做迭代；全链路解锁后把绝大部分现金投入满级长征。
      const nextLocked = ROCKET_ORDER.some((id) => !s.rockets[id].unlocked) || FACILITY_ORDER.some((id) => !s.facilities[id].built);
      const budgetFrac = nextLocked ? 0.24 : 0.94;
      let best: { fac: FacilityId; ti: number; cost: number } | null = null;
      for (const fac of UPGRADE_ORDER) {
        if (!s.facilities[fac].built) continue;
        for (let ti = 0; ti < 3; ti++) {
          const us = sim.facilityTrackStatus(fac, ti);
          if (!us.canUpgrade) continue;
          if (!best || us.cost < best.cost) best = { fac, ti, cost: us.cost };
        }
      }
      if (best && best.cost <= s.cash * budgetFrac) sim.upgradeFacilityTrack(best.fac, best.ti);
      if (opts.subsystems !== false) {
        let bs: { id: RocketId; si: number; cost: number } | null = null;
        for (const id of ROCKET_ORDER) {
          if (!s.rockets[id].unlocked) continue;
          for (let si = 0; si < 4; si++) {
            const us = sim.partStatus(id, si);
            if (us.canUpgrade && (!bs || us.cost < bs.cost)) bs = { id, si, cost: us.cost };
          }
        }
        if (bs && bs.cost <= s.cash * (nextLocked ? 0.12 : 0.32)) sim.upgradeRocketPart(bs.id, bs.si);
      }
    }
    for (const id of STATION_MODULE_ORDER) {
      const st = s.station[id]; if (!st.built) continue;
      const us = sim.stationStatus(id);
      if (us.canUpgrade && us.upgradeCost.cash <= s.cash * (ROCKET_ORDER.some((x) => !s.rockets[x].unlocked) ? 0.05 : 0.22) && us.upgradeCost.science <= s.science) sim.upgradeStationModule(id);
    }
    if (m.stationAllBuiltMin === null && allStationDone(s)) m.stationAllBuiltMin = tMin;
    for (const id of Object.keys(EXPEDITIONS) as (keyof typeof EXPEDITIONS)[]) {
      if (s.expeditions[id].completed && m.expeditionsCompletedMin[id] === undefined) m.expeditionsCompletedMin[id] = tMin;
    }
    if (allTechDone(s) && m.techAllMin === null) m.techAllMin = tMin;
    if (reachedGameTimeSec === null && allStationDone(s) && allExpeditionsDone(s) && allRocketsUnlocked(s) && allTechDone(s) && CREW_ORDER.every((id) => s.crew[id].recruited)) {
      reachedGameTimeSec = s.gameTimeSec; m.reachedAtMin = tMin; m.reachedAtDay = Math.floor(activeSec / (activeMinutesPerDay * 60)) + 1;
    }
    snapshot(s, 0, 'run');
  };

  /** 每 40 步（约 80 模拟秒）让出一次事件循环：长程单测走异步包装器时不会饿死 vitest RPC 心跳。 */
  let sinceYield = 0;
  const maybeYield = function* (): Generator<void, void, undefined> {
    if (++sinceYield >= 40) {
      sinceYield = 0;
      yield;
    }
  };
  if (continuous) {
    const total = maxDays * activeMinutesPerDay * 60;
    for (let t = 0; t < total - 1e-9; t += stepSec) { sim.tick(stepSec); activeSec += stepSec; decide(); yield* maybeYield(); if (opts.trace && activeSec >= (lastTraceDay + 1) * 3600) { lastTraceDay = Math.floor(activeSec / 3600) - 1; snapshot(sim.state, lastTraceDay + 1, 'run'); } }
  } else {
    for (let day = 0; day < maxDays; day++) {
      const perSession = (activeMinutesPerDay * 60) / sessions;
      for (let se = 0; se < sessions; se++) {
        for (let t = 0; t < perSession - 1e-9; t += stepSec) { const dt = Math.min(stepSec, perSession - t); sim.tick(dt); activeSec += dt; decide(); yield* maybeYield(); }
        const rest = (86400 - activeMinutesPerDay * 60) / sessions;
        if (rest > 0) { sim.applyOfflineRewards(rest); sim.dismissOfflineReport(); }
      }
      snapshot(sim.state, day, 'day');
    }
  }
  m.totalRunsSec = activeSec;
  return m;
}

/**
 * 同步入口（既有调用方不变）：一口气跑完，结果与生成器内核算术完全一致。
 */
export function runBot(economy: TestingEconomyConfig, opts: BotOptions = {}): BotMilestones {
  const it = runBotGen(economy, opts);
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

/**
 * 异步入口：每 40 步让出一次事件循环。用于 economy.test 的长程日历 / 蒙特卡洛用例，
 * 避免单次同步阻塞超过 vitest worker RPC 的 60s 心跳阈值而误报未处理错误。
 * 同一随机序列、同一模拟内核 —— 结果与 `runBot` 逐位一致。
 */
export async function runBotAsync(economy: TestingEconomyConfig, opts: BotOptions = {}): Promise<BotMilestones> {
  const it = runBotGen(economy, opts);
  let step = it.next();
  while (!step.done) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    step = it.next();
  }
  return step.value;
}

function managementOptions(id: string): Array<{ id: string; cashPct?: number }> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return (MANAGEMENT_EVENT_MAP as any)[id]?.options ?? [{ id: 'accept' }, { id: 'decline' }];
}

export function formatMilestones(m: BotMilestones, label = ''): string {
  return [
    `=== ${label || 'STARBASE v3'} ===`,
    `Stage built (active min): ${Object.entries(m.stageBuiltMin).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Rockets unlocked (active min): ${Object.entries(m.rocketUnlockedMin).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Station modules (active min): ${Object.entries(m.stationBuiltMin).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Station all: ${m.stationAllBuiltMin} active min`,
    `Expeditions (active min): ${Object.entries(m.expeditionsCompletedMin).map(([k, v]) => `${k}=${v}`).join(', ')}`,
    `Techs: ${m.techResearchedCount} (all at ${m.techAllMin} min), Crew: ${m.crewRecruitedCount}`,
    `Final: day ${m.reachedAtDay}, tier T${m.finalTier}, active=${m.activeMinutes} min, cash=${Math.round(m.finalCash)}, sci=${Math.round(m.finalScience)}, rep=${Math.round(m.finalTotalReputation)}, launches=${m.launchesSucceeded}/${m.launchesTotal}, events=${m.eventsResolved}`,
    `Maxed: facilityTracks=${m.maxedFacilityTracks}/21 minLevel=${Math.min(...m.facilityTrackLevels)} maxLevel=${Math.max(...m.facilityTrackLevels)}, parts=${m.maxedSubsystems}/32 min=${Math.min(...m.subsystemLevels)} max=${Math.max(...m.subsystemLevels)}, stationMax=${m.maxStationLevel}, achievements=${m.achievementsClaimed}/${m.achievementsUnlocked}`,
  ].join('\n');
}

export function runBothEconomies(maxDays = 31): { normal: BotMilestones; testing: BotMilestones } {
  return { normal: runBot(NORMAL_ECONOMY, { maxDays }), testing: runBot(QA_ECONOMY, { maxDays: 1, activeMinutesPerDay: 120, continuous: true }) };
}

// ============================================================================
// R4：连续在线（90 小时）蒙特卡洛模式
// ----------------------------------------------------------------------------
// 与 runBot 的「运营日历 31 天」模式并存，互不影响：
//   runBot(...)            → 旧导出，签名/行为完全不变（31 天日历 + 离线结算）
//   runContinuousBot(...)  → 新导出，玩家全程在线连续推进 N 小时（默认 90h）
//
// 决定论：GameSimulation.fresh(now, economy, seed) 用 seed 播种内部 mulberry32，
// 本文件另有一个自写 32-bit LCG（createDeterministicRng）供策略抖动使用，
// 全程不出现 Math.random()，同一 seed 必得同一结果。
// ============================================================================

/**
 * 32-bit 线性同余（LCG）+ 整数 hash 混种。
 * 明确不使用 Math.random()：蒙特卡洛种子必须可复现。
 * s = (s * 1664525 + 1013904223) mod 2^32（Math.imul 保证 32-bit 精确乘法）。
 */
export function createDeterministicRng(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export interface ContinuousBotOptions {
  // 连续在线时长（游戏内小时），默认 90。
  hours?: number;
  // 决定论种子（同时决定模拟内部 RNG 与策略抖动）。
  seed?: number;
  // 推进步长（游戏内秒）。GameSimulation.tick(dt) 内部把 dt 截断到 5s
  // （tick.ts: remaining = min(dt, 5)），因此 stepSec 必须 <= 5，否则实际推进的
  // 游戏时间会少于请求值；默认取 5（tick 调用次数最少）。
  stepSec?: number;
  // 策略决策间隔（游戏内秒），默认 10。
  decideEverySec?: number;
  // 采样间隔（游戏内秒），默认 1（实际受 stepSec 约束）。
  sampleEverySec?: number;
  // 是否为「下一枚火箭」预留解锁资金（true=稳健爬坡，false=更激进的升级投入）。
  reserveNextRocket?: boolean;
  // 有火箭未解锁时，可用于设施轨道升级的「盈余现金」比例 / 绝对上限。
  trackSurplusFrac?: number;
  trackCeiling?: number;
  // 火箭部件升级的盈余比例 / 绝对上限。
  partSurplusFrac?: number;
  partCeiling?: number;
  // 空间站舱段升级的盈余比例。
  stationSurplusFrac?: number;
  trace?: boolean;
}

export interface ContinuousMilestoneEvent {
  atSec: number;
  atHour: number;
  kind: 'facility' | 'rocket' | 'tech' | 'station' | 'crew' | 'expedition';
  label: string;
}

export interface ContinuousPhaseStats {
  index: number;
  label: string;
  startHour: number;
  endHour: number;
  cashStart: number;
  cashEnd: number;
  cashDelta: number;
  // 净现金增速（¥/h）= (cashEnd - cashStart) / 相位时长。
  netCashPerHour: number;
  // 毛现金流入（¥）：净变化 + 相位内升级支出，等于该相位真实赚到的现金。
  grossCashIn: number;
  // 毛现金流入速率（¥/h）。
  grossCashInPerHour: number;
  scienceStart: number;
  scienceEnd: number;
  scienceDelta: number;
  sciencePerHour: number;
  reputationStart: number;
  reputationEnd: number;
  launchesTotal: number;
  launchesSucceeded: number;
  launchesFailed: number;
  launchesPerHour: number;
  // 该相位内的代表性里程碑（设施/火箭/科技/舱段/船员/远征）。
  milestones: string[];
  // 该相位内最长的「无收益」间隔（秒）。
  maxSilentGapSec: number;
  // 该相位内超过 30 分钟的无收益间隔次数。
  silentGapsOver30min: number;
}

export interface ContinuousEconomySnapshot {
  era: number;
  medals: number;
  cash: number;
  science: number;
  reputation: number;
  totalReputation: number;
  techCount: number;
  techIds: string[];
  rocketsUnlocked: number;
  rocketIds: string[];
  crewRecruited: number;
  crewIds: string[];
  stationBuilt: number;
  stationIds: string[];
  facilitiesBuilt: number;
  facilityIds: string[];
  expeditionsCompleted: number;
  expeditionIds: string[];
  bestFlightAltitudeKm: number;
  milestoneCount: number;
  incomeMult: number;
  costMult: number;
  medalBonus: number;
}

export interface ContinuousBotResult {
  seed: number;
  hours: number;
  totalSimSec: number;
  stepSec: number;
  decideEverySec: number;
  /** 性能诊断：纯模拟推进耗时（ms）与策略决策耗时（ms）。 */
  tickMs: number;
  decideMs: number;
  finalCash: number;
  finalScience: number;
  finalReputation: number;
  finalTotalReputation: number;
  launchesTotal: number;
  launchesSucceeded: number;
  launchesFailed: number;
  successRate: number;
  facilitiesBuilt: string[];
  rocketsUnlocked: string[];
  stationBuilt: string[];
  stationLevels: number[];
  techResearched: string[];
  crewRecruited: string[];
  expeditionsCompleted: string[];
  expeditionTons: Record<string, number>;
  milestoneCount: number;
  claimedMilestoneKm: number[];
  // 全局收益倍率 = 1 + Σ 已领取高度里程碑 bonus。
  globalMultiplier: number;
  incomeMult: number;
  costMult: number;
  medalBonus: number;
  prestigeEligible: boolean;
  prestigeGain: number;
  // 全程最长无收益（现金/科研/声誉均无增量）间隔（秒）。
  maxSilentGapSec: number;
  maxSilentGapAtSec: number;
  // 全程超过 30 分钟的无收益间隔次数。
  silentGapsOver30min: number;
  // 全程毛现金流入（¥）。
  grossCashIn: number;
  // 全程升级支出（¥）。
  totalSpend: number;
  phases: ContinuousPhaseStats[];
  timeline: ContinuousMilestoneEvent[];
  // 非有限数值检查结果（正常应为空数组）。
  nonFiniteFields: string[];
  // 供测试直接调用 sim.prestige() 的实例（转生闭环验证用）。
  sim: GameSimulation;
}

// 研究优先级：远征关键科技与火箭解锁科技优先，其余按原 TECH_ORDER 兜底。
const CONTINUOUS_RESEARCH_ORDER: string[] = Array.from(new Set<string>([
  'rideshare', 'orbital_cryo_depot', 'lunar_isru', 'mars_supply_line', 'methalox_regen',
  'grid_fins', 'rp1_lox_cycle', 'full_flow_staged', 'nuclear_thermal', 'deep_energy_array',
  ...TECH_ORDER,
]));

// 舱段建造优先级：core 是所有舱段的前置，lab 直接决定「月球极地基地」能否解锁。
const CONTINUOUS_STATION_ORDER: StationModuleId[] = ['core', 'lab', 'solar', 'refuel', 'ttcd', 'obs'];

/** 抓取当前经济快照（转生前后对比用）。 */
export function snapshotContinuousEconomy(sim: GameSimulation): ContinuousEconomySnapshot {
  const s = sim.state;
  const st = sim.stats();
  const techIds = [...s.tech];
  const rocketIds = ROCKET_ORDER.filter((id) => s.rockets[id].unlocked);
  const crewIds = CREW_ORDER.filter((id) => s.crew[id].recruited);
  const stationIds = STATION_MODULE_ORDER.filter((id) => s.station[id].built);
  const facilityIds = FACILITY_ORDER.filter((id) => s.facilities[id].built);
  const expeditionIds = (Object.keys(EXPEDITIONS) as (keyof typeof EXPEDITIONS)[]).filter((id) => s.expeditions[id].completed);
  return {
    era: s.era,
    medals: s.medals,
    cash: s.cash,
    science: s.science,
    reputation: s.reputation,
    totalReputation: s.totalReputation,
    techCount: techIds.length,
    techIds,
    rocketsUnlocked: rocketIds.length,
    rocketIds,
    crewRecruited: crewIds.length,
    crewIds,
    stationBuilt: stationIds.length,
    stationIds,
    facilitiesBuilt: facilityIds.length,
    facilityIds,
    expeditionsCompleted: expeditionIds.length,
    expeditionIds,
    bestFlightAltitudeKm: s.flags.bestFlightAltitudeKm ?? 0,
    milestoneCount: (s.flags.claimedMilestones ?? []).length,
    incomeMult: st.incomeMult,
    costMult: st.costMult,
    medalBonus: st.medalBonus,
  };
}

/**
 * 连续在线蒙特卡洛：玩家全程在线连续推进 hours 小时（默认 90 小时游戏内时间）。
 *
 * 步长与理由：
 *  - 步长 stepSec 默认 5s。GameSimulation.tick 内部把 dt 截断到 5s 并以 0.25s
 *    为最小子步推进，所以 5s 是「请求时间 == 实际推进时间」的最大步长；再大只会
 *    少推进（min(dt,5) 截断），再小只会徒增 tick 调用次数。
 *  - 策略决策间隔 decideEverySec 默认 10s：管理事件 150s 内过期，10s 足以在过期前
 *    处理；发射与被动收益由模拟内部按 0.25s 粒度连续结算，与决策频率无关，因此
 *    节奏类结论不依赖细步进。
 *  - 现金流统计用「净变化 + 同窗口升级支出」重构毛流入，避免采样窗口里
 *    「先赚后花」互相抵消导致的收入漏记。
 */
function* runContinuousBotGen(
  economy: TestingEconomyConfig,
  opts: ContinuousBotOptions = {},
): Generator<void, ContinuousBotResult, undefined> {
  const hours = opts.hours ?? 90;
  const seed = opts.seed ?? 20261225;
  const stepSec = Math.min(5, Math.max(0.25, opts.stepSec ?? 5));
  const decideEverySec = Math.max(1, opts.decideEverySec ?? 10);
  const sampleEverySec = Math.max(0.25, opts.sampleEverySec ?? 1);
  const reserveNextRocket = opts.reserveNextRocket ?? true;
  const trackSurplusFrac = opts.trackSurplusFrac ?? 0.35;
  const trackCeiling = opts.trackCeiling ?? 20000;
  const partSurplusFrac = opts.partSurplusFrac ?? 0.2;
  const partCeiling = opts.partCeiling ?? 10000;
  const stationSurplusFrac = opts.stationSurplusFrac ?? 0.15;
  const totalSec = hours * 3600;
  const phaseCount = 3;
  const phaseHours = hours / phaseCount;
  const phaseLen = totalSec / phaseCount;
  const rng = createDeterministicRng((seed ^ 0x5f3759df) >>> 0);

  // 固定时间戳：保证「同 seed 同结果」（实时时钟会让天气/日历随运行时刻漂移）。
  const sim = GameSimulation.fresh(1735000000000, economy, seed);
  sim.completeTutorial();

  const phases: ContinuousPhaseStats[] = [];
  for (let i = 0; i < phaseCount; i++) {
    phases.push({
      index: i,
      label: `P${i + 1}·${(i * phaseHours).toFixed(0)}-${((i + 1) * phaseHours).toFixed(0)}h`,
      startHour: i * phaseHours, endHour: (i + 1) * phaseHours,
      cashStart: 0, cashEnd: 0, cashDelta: 0, netCashPerHour: 0, grossCashIn: 0, grossCashInPerHour: 0,
      scienceStart: 0, scienceEnd: 0, scienceDelta: 0, sciencePerHour: 0,
      reputationStart: 0, reputationEnd: 0,
      launchesTotal: 0, launchesSucceeded: 0, launchesFailed: 0, launchesPerHour: 0,
      milestones: [], maxSilentGapSec: 0, silentGapsOver30min: 0,
    });
  }
  const timeline: ContinuousMilestoneEvent[] = [];
  const phaseOf = (sec: number): ContinuousPhaseStats => phases[Math.min(phaseCount - 1, Math.max(0, Math.floor(sec / phaseLen)))];
  const record = (kind: ContinuousMilestoneEvent['kind'], label: string, atSec: number) => {
    timeline.push({ atSec, atHour: atSec / 3600, kind, label });
    const p = phaseOf(atSec);
    if (p.milestones.length < 12) p.milestones.push(`${kind}:${label}`);
  };

  // 相位边界快照
  const boundaryCash: number[] = [];
  const boundarySci: number[] = [];
  const boundaryRep: number[] = [];
  const boundaryLaunches: number[] = [];
  const boundarySucc: number[] = [];

  // 采样与静默检测
  let prevCash = sim.state.cash;
  let prevScience = sim.state.science;
  let prevRep = sim.state.reputation;
  let pendingSpend = 0;   // 上一轮决策花掉的钱，下个窗口需要加回以还原毛流入
  let lastActiveSec = 0;
  let maxSilentGapSec = 0;
  let maxSilentGapAtSec = 0;
  let silentGapsOver30min = 0;
  let curSilentGapSec = 0;
  let totalSpend = 0;
  const phaseSpend = [0, 0, 0];

  const sample = (sec: number) => {
    const s = sim.state;
    const p = phaseOf(sec);
    const dCash = s.cash - prevCash;
    const income = dCash + pendingSpend;   // 还原「本窗口真实赚到的现金」
    pendingSpend = 0;
    const dSci = s.science - prevScience;
    const dRep = s.reputation - prevRep;
    const active = income > 0 || dSci > 0 || dRep > 0;
    if (active) {
      if (curSilentGapSec > 1800) {
        silentGapsOver30min++;
        p.silentGapsOver30min++;
      }
      curSilentGapSec = 0;
      lastActiveSec = sec;
    } else {
      curSilentGapSec = sec - lastActiveSec;
      if (curSilentGapSec > maxSilentGapSec) { maxSilentGapSec = curSilentGapSec; maxSilentGapAtSec = lastActiveSec; }
      if (curSilentGapSec > p.maxSilentGapSec) p.maxSilentGapSec = curSilentGapSec;
    }
    prevCash = s.cash; prevScience = s.science; prevRep = s.reputation;
  };

  // 策略（与 runBot 同源，额外记录里程碑并支持「为下一枚火箭预留资金」）
  let checkinDone = false;
  const seenExpeditions = new Set<string>();
  const decide = (atSec: number) => {
    const s = sim.state;
    const cashBefore = s.cash;
    if (!checkinDone) { if (sim.checkIn('2026-01-01').ok) checkinDone = true; }
    for (const c of [...s.contracts]) if (c.status === 'completed') sim.claimContract(c.id);
    for (let st = 1; st <= 6; st++) sim.claimStageChest(st);
    for (const id of Object.keys(s.achievements)) if (s.achievements[id].unlocked && !s.achievements[id].claimed) sim.claimAchievement(id);
    if (s.management.activeEvent) {
      const ev = s.management.activeEvent;
      const options = managementOptions(ev.id);
      const first = options[0];
      const affordable = !first.cashPct || first.cashPct >= 0 || s.cash * -first.cashPct <= s.cash * 0.3;
      sim.resolveManagementEvent(affordable ? first.id : (options[1]?.id ?? first.id));
    }
    for (const id of FACILITY_ORDER) {
      if (!s.facilities[id].built && sim.facilityStatus(id).canBuild) { sim.buildFacility(id); record('facility', id, atSec); }
    }
    for (const id of ROCKET_ORDER) {
      if (!s.rockets[id].unlocked && sim.rocketStatus(id).canUnlock) { sim.unlockRocket(id); record('rocket', id, atSec); }
    }
    for (const id of CONTINUOUS_RESEARCH_ORDER) {
      if (s.tech.includes(id)) continue;
      if (sim.techResearchStatus(id).canResearch) { sim.researchTech(id); record('tech', id, atSec); }
    }
    for (const id of CONTINUOUS_STATION_ORDER) {
      if (!s.station[id].built && sim.stationStatus(id).canBuild) { sim.buildStationModule(id); record('station', id, atSec); }
    }
    for (const id of CREW_ORDER) {
      const cs = s.crew[id];
      if (!cs.recruited) {
        const rs = sim.crewRecruitStatus(id);
        if (rs.canRecruit && s.cash > rs.cost.cash * 2.2) { sim.recruitCrew(id); record('crew', id, atSec); }
      }
      if (cs.recruited && !cs.assignedSlot) sim.assignCrew(id);
      if (cs.recruited) {
        const us = sim.crewUpgradeStatus(id);
        if (us.canUpgrade && us.cost < s.cash * 0.04) sim.upgradeCrew(id);
      }
    }
    for (const id of (Object.keys(EXPEDITIONS) as (keyof typeof EXPEDITIONS)[])) {
      if (s.expeditions[id].completed && !seenExpeditions.has(id)) { seenExpeditions.add(id); record('expedition', id, atSec); }
    }
    // 升级预算
    const nextLocked = ROCKET_ORDER.find((id) => !s.rockets[id].unlocked);
    const reserve = reserveNextRocket && nextLocked ? ROCKETS[nextLocked].unlock.cash : 0;
    const surplus = Math.max(0, s.cash - reserve);
    const trackBudget = Math.max(surplus * trackSurplusFrac, Math.min(s.cash * 0.01, trackCeiling));
    let best: { fac: FacilityId; ti: number; cost: number } | null = null;
    for (const fac of UPGRADE_ORDER) {
      if (!s.facilities[fac].built) continue;
      for (let ti = 0; ti < 3; ti++) {
        const us = sim.facilityTrackStatus(fac, ti);
        if (!us.canUpgrade) continue;
        if (!best || us.cost < best.cost) best = { fac, ti, cost: us.cost };
      }
    }
    if (best && best.cost <= trackBudget) sim.upgradeFacilityTrack(best.fac, best.ti);
    const partBudget = Math.max(surplus * partSurplusFrac, Math.min(s.cash * 0.005, partCeiling));
    let bs: { id: RocketId; si: number; cost: number } | null = null;
    for (const id of ROCKET_ORDER) {
      if (!s.rockets[id].unlocked) continue;
      for (let si = 0; si < 4; si++) {
        const us = sim.partStatus(id, si);
        if (us.canUpgrade && (!bs || us.cost < bs.cost)) bs = { id, si, cost: us.cost };
      }
    }
    if (bs && bs.cost <= partBudget) sim.upgradeRocketPart(bs.id, bs.si);
    const stationBudget = surplus * stationSurplusFrac;
    for (const id of CONTINUOUS_STATION_ORDER) {
      if (!s.station[id].built) continue;
      const us = sim.stationStatus(id);
      if (us.canUpgrade && us.upgradeCost.cash <= stationBudget && us.upgradeCost.science <= s.science) sim.upgradeStationModule(id);
    }
    // 记账：本轮花掉的钱（用于还原毛现金流入）
    const spend = Math.max(0, cashBefore - sim.state.cash);
    if (spend > 0) {
      pendingSpend = spend;
      totalSpend += spend;
      phaseSpend[phaseOf(atSec).index] += spend;
    }
    if (opts.trace) {
      // eslint-disable-next-line no-console
      console.log(`[CONT ${seed}] t=${(atSec / 3600).toFixed(2)}h cash=${Math.round(sim.state.cash)} sci=${Math.round(sim.state.science)} T=${s.activeRocket} launch=${s.launchesSucceeded}/${s.launchesTotal}`);
    }
    void rng();   // 消耗确定性 RNG（不同种子的策略路径略有差异）
  };

  // 主循环
  let gameSec = 0;
  let nextDecideSec = 0;
  let nextSampleSec = 0;
  /** 每推进 30 模拟秒让出一次事件循环（仅供异步包装器；同步包装器直接 next() 到底）。 */
  let nextYieldSec = 30;
  let lastPhaseIndex = -1;
  let tickMs = 0;
  let decideMs = 0;
  const captureBoundary = () => {
    const s = sim.state;
    boundaryCash.push(s.cash);
    boundarySci.push(s.science);
    boundaryRep.push(s.reputation);
    boundaryLaunches.push(s.launchesTotal);
    boundarySucc.push(s.launchesSucceeded);
  };
  captureBoundary();
  while (gameSec < totalSec - 1e-9) {
    const dt = Math.min(stepSec, totalSec - gameSec);
    const t0 = Date.now();
    sim.tick(dt);
    tickMs += Date.now() - t0;
    gameSec += dt;
    const pi = phaseOf(gameSec).index;
    if (pi !== lastPhaseIndex) {
      lastPhaseIndex = pi;
      captureBoundary();
    }
    if (gameSec + 1e-9 >= nextSampleSec) { nextSampleSec += sampleEverySec; sample(gameSec); }
    if (gameSec + 1e-9 >= nextDecideSec) {
      nextDecideSec += decideEverySec;
      const t1 = Date.now();
      decide(gameSec);
      decideMs += Date.now() - t1;
    }
    if (gameSec + 1e-9 >= nextYieldSec) {
      nextYieldSec += 30;
      yield;
    }
  }
  if (curSilentGapSec > 1800) {
    silentGapsOver30min++;
    phaseOf(gameSec).silentGapsOver30min++;
  }
  captureBoundary();

  // 相位统计
  const finalState = sim.state;
  for (const p of phases) {
    const i = p.index;
    p.cashStart = boundaryCash[i] ?? 0;
    p.cashEnd = boundaryCash[i + 1] ?? finalState.cash;
    p.cashDelta = p.cashEnd - p.cashStart;
    p.netCashPerHour = p.cashDelta / phaseHours;
    p.grossCashIn = p.cashDelta + phaseSpend[i];
    p.grossCashInPerHour = p.grossCashIn / phaseHours;
    p.scienceStart = boundarySci[i] ?? 0;
    p.scienceEnd = boundarySci[i + 1] ?? finalState.science;
    p.scienceDelta = p.scienceEnd - p.scienceStart;
    p.sciencePerHour = p.scienceDelta / phaseHours;
    p.reputationStart = boundaryRep[i] ?? 0;
    p.reputationEnd = boundaryRep[i + 1] ?? finalState.reputation;
    p.launchesTotal = (boundaryLaunches[i + 1] ?? finalState.launchesTotal) - (boundaryLaunches[i] ?? 0);
    p.launchesSucceeded = (boundarySucc[i + 1] ?? finalState.launchesSucceeded) - (boundarySucc[i] ?? 0);
    p.launchesFailed = p.launchesTotal - p.launchesSucceeded;
    p.launchesPerHour = p.launchesTotal / phaseHours;
  }

  const snap = snapshotContinuousEconomy(sim);
  const expeditionTons: Record<string, number> = {};
  for (const id of Object.keys(EXPEDITIONS) as (keyof typeof EXPEDITIONS)[]) {
    expeditionTons[id] = finalState.expeditions[id].tons;
  }
  const claimedMilestoneKm = [...(finalState.flags.claimedMilestones ?? [])];
  const nonFiniteFields: string[] = [];
  const checkFinite = (label: string, value: number) => { if (!Number.isFinite(value)) nonFiniteFields.push(label); };
  checkFinite('cash', snap.cash);
  checkFinite('science', snap.science);
  checkFinite('reputation', snap.reputation);
  checkFinite('totalReputation', snap.totalReputation);
  checkFinite('incomeMult', snap.incomeMult);
  checkFinite('costMult', snap.costMult);
  checkFinite('medalBonus', snap.medalBonus);
  checkFinite('globalMultiplier', milestoneBonusMult(claimedMilestoneKm));
  for (const p of phases) {
    checkFinite(`phase${p.index}.grossCashIn`, p.grossCashIn);
    checkFinite(`phase${p.index}.netCashPerHour`, p.netCashPerHour);
    checkFinite(`phase${p.index}.maxSilentGapSec`, p.maxSilentGapSec);
  }

  return {
    seed,
    hours,
    totalSimSec: gameSec,
    stepSec,
    decideEverySec,
    tickMs,
    decideMs,
    finalCash: snap.cash,
    finalScience: snap.science,
    finalReputation: snap.reputation,
    finalTotalReputation: snap.totalReputation,
    launchesTotal: finalState.launchesTotal,
    launchesSucceeded: finalState.launchesSucceeded,
    launchesFailed: finalState.launchesFailed,
    successRate: finalState.launchesTotal > 0 ? finalState.launchesSucceeded / finalState.launchesTotal : 0,
    facilitiesBuilt: snap.facilityIds,
    rocketsUnlocked: snap.rocketIds,
    stationBuilt: snap.stationIds,
    stationLevels: STATION_MODULE_ORDER.map((id) => finalState.station[id].level),
    techResearched: snap.techIds,
    crewRecruited: snap.crewIds,
    expeditionsCompleted: snap.expeditionIds,
    expeditionTons,
    milestoneCount: snap.milestoneCount,
    claimedMilestoneKm,
    globalMultiplier: milestoneBonusMult(claimedMilestoneKm),
    incomeMult: snap.incomeMult,
    costMult: snap.costMult,
    medalBonus: snap.medalBonus,
    prestigeEligible: prestigeEligible(finalState),
    prestigeGain: prestigeGain(finalState),
    maxSilentGapSec,
    maxSilentGapAtSec,
    silentGapsOver30min,
    grossCashIn: phases.reduce((a, p) => a + p.grossCashIn, 0),
    totalSpend,
    phases,
    timeline,
    nonFiniteFields,
    sim,
  };
}

/**
 * 同步入口：一口气跑完（既有调用方、economy.test 等继续沿用，结果与异步版逐位一致）。
 */
export function runContinuousBot(economy: TestingEconomyConfig, opts: ContinuousBotOptions = {}): ContinuousBotResult {
  const it = runContinuousBotGen(economy, opts);
  let step = it.next();
  while (!step.done) step = it.next();
  return step.value;
}

/**
 * 异步入口：每 30 模拟秒让出一次事件循环。90 小时 × 3 种子的正式经济蒙特卡洛单次阻塞可达数分钟，
 * 同步跑会把 vitest worker 的 RPC 心跳（onTaskUpdate）饿死导致误报未处理错误；异步版每次让出后
 * 结果与同步版完全一致（同一随机序列、同一模拟内核）。
 */
export async function runContinuousBotAsync(
  economy: TestingEconomyConfig,
  opts: ContinuousBotOptions = {},
): Promise<ContinuousBotResult> {
  const it = runContinuousBotGen(economy, opts);
  let step = it.next();
  while (!step.done) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    step = it.next();
  }
  return step.value;
}
