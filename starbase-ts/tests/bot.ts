import { CREW_ORDER } from '../src/config/crew';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { STATION_MODULE_ORDER } from '../src/config/station';
import { EXPEDITIONS } from '../src/config/expeditions';
import { NORMAL_ECONOMY, TESTING_ECONOMY, type TestingEconomyConfig } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { MANAGEMENT_EVENT_MAP } from '../src/config/v3';
import { quoteLaunch } from '../src/core/formulas';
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

export function runBot(economy: TestingEconomyConfig, opts: BotOptions = {}): BotMilestones {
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

  if (continuous) {
    const total = maxDays * activeMinutesPerDay * 60;
    for (let t = 0; t < total - 1e-9; t += stepSec) { sim.tick(stepSec); activeSec += stepSec; decide(); if (opts.trace && activeSec >= (lastTraceDay + 1) * 3600) { lastTraceDay = Math.floor(activeSec / 3600) - 1; snapshot(sim.state, lastTraceDay + 1, 'run'); } }
  } else {
    for (let day = 0; day < maxDays; day++) {
      const perSession = (activeMinutesPerDay * 60) / sessions;
      for (let se = 0; se < sessions; se++) {
        for (let t = 0; t < perSession - 1e-9; t += stepSec) { const dt = Math.min(stepSec, perSession - t); sim.tick(dt); activeSec += dt; decide(); }
        const rest = (86400 - activeMinutesPerDay * 60) / sessions;
        if (rest > 0) { sim.applyOfflineRewards(rest); sim.dismissOfflineReport(); }
      }
      snapshot(sim.state, day, 'day');
    }
  }
  m.totalRunsSec = activeSec;
  return m;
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
  return { normal: runBot(NORMAL_ECONOMY, { maxDays }), testing: runBot(TESTING_ECONOMY, { maxDays: 1, activeMinutesPerDay: 120, continuous: true }) };
}
