import { CREW_ORDER } from '../src/config/crew';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { STATION_MODULE_ORDER } from '../src/config/station';
import { EXPEDITIONS } from '../src/config/expeditions';
import { NORMAL_ECONOMY, TESTING_ECONOMY, type TestingEconomyConfig } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { quoteLaunch } from '../src/core/formulas';
import type { FacilityId, GameState, RocketId, StationModuleId } from '../src/core/types';

const TECH_ORDER = [
  'solid_boost',
  'alloy_airframe',
  'heavy_transport',
  'rideshare',
  'rp1_lox_cycle',
  'grid_fins',
  'orbital_cryo_depot',
  'robot_assembly',
  'vertical_recovery',
  'methalox_regen',
  'fast_refurb_48h',
  'smart_dispatch',
  'lunar_isru',
  'full_flow_staged',
  'mars_supply_line',
  'dual_pad_ops',
  'carbon_composite',
  'nuclear_thermal',
  'deep_energy_array',
  'autonomous_lighthouse',
];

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
}

export interface BotOptions {
  maxHours?: number;
  stepSec?: number;
  claimChests?: boolean;
  checkin?: boolean;
  crew?: boolean;
  upgrades?: boolean;
  policy?: 'balanced' | 'facilityFirst';
  trace?: boolean;
  seed?: number;
}

export interface BotSnapshot {
  min: number;
  cash: number;
  science: number;
  totalRep: number;
  launches: number;
  activeRocket: RocketId;
  stage: number;
  facilities: string;
  quoteNet: number;
  cycleHint: number;
}

const UPGRADE_ORDER: FacilityId[] = ['vab', 'factory', 'transport', 'cryo', 'pad1', 'asds', 'pad2_deep'];

function bottleneckFacility(sim: GameSimulation): FacilityId {
  const b = sim.stats().bottleneck;
  if (b.code === 'vab') return 'vab';
  if (b.code === 'cryo') return 'cryo';
  if (b.code === 'factory' || b.code === 'depot_full') return 'factory';
  if (b.code === 'transport') return 'transport';
  if (b.code === 'buffer_full') return sim.state.facilities.pad2_deep.built ? 'pad2_deep' : 'pad1';
  return sim.state.facilities.vab.built ? 'vab' : 'factory';
}

/** Lightweight rational player bot used for long-horizon economy validation. */
export function runBot(economy: TestingEconomyConfig, opts: BotOptions = {}): BotMilestones {
  const maxHours = opts.maxHours ?? 90;
  const stepSec = opts.stepSec ?? 2;
  const claimChests = opts.claimChests ?? true;
  const checkin = opts.checkin ?? true;
  const useCrew = opts.crew ?? true;
  const useUpgrades = opts.upgrades ?? true;
  const policy = opts.policy ?? 'balanced';

  const sim = GameSimulation.fresh(1735000000000, economy, opts.seed ?? 20250308);
  const m: BotMilestones = {
    stageBuiltMin: {},
    rocketUnlockedMin: {},
    stationBuiltMin: {},
    stationAllBuiltMin: null,
    expeditionsCompletedMin: {},
    techResearchedCount: 0,
    techAllMin: null,
    crewRecruitedCount: 0,
    finalCash: 0,
    finalScience: 0,
    finalReputation: 0,
    finalTotalReputation: 0,
    finalTier: 1,
    totalRunsSec: maxHours * 3600,
    activeTimeMinAfter24h: 0,
    reachedAtMin: null,
  };
  const allStationDone = (s: GameState) => STATION_MODULE_ORDER.every((id) => s.station[id].built);
  const allRocketsUnlocked = (s: GameState) => ROCKET_ORDER.every((id) => s.rockets[id].unlocked);
  const allExpeditionsDone = (s: GameState) => Object.values(s.expeditions).every((e) => e.completed);
  const allTechDone = (s: GameState) => s.tech.length >= TECH_ORDER.length;

  let finalDoneMin: number | null = null;
  let nextCheckinDone = false;
  let nextTraceMin = opts.trace ? 1 : Infinity;
  const traceMins = [1, 3, 5, 10, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 960, 1440, 1800, 2400, 3000, 3600];

  const mark = (tSec: number) => Math.round((tSec / 60) * 10) / 10;

  for (let elapsed = 0; elapsed < maxHours * 3600; elapsed += stepSec) {
    sim.tick(stepSec);
    const s = sim.state;
    const tMin = mark(s.gameTimeSec);
    if (opts.trace && s.gameTimeSec / 60 >= nextTraceMin) {
      const idx = traceMins.indexOf(nextTraceMin);
      nextTraceMin = idx + 1 < traceMins.length ? traceMins[idx + 1] : Infinity;
      const b = sim.stats().bottleneck;
      const q = quoteLaunch(s, s.activeRocket, sim.stats());
      // eslint-disable-next-line no-console
      console.log(`[BOT ${tMin}m] cash=${Math.round(s.cash)} sci=${Math.round(s.science)} rep=${Math.round(s.totalReputation)} launches=${s.launchesTotal} active=${s.activeRocket} bottleneck=${b.code} qNet=${q.net} fac=${FACILITY_ORDER.filter((f) => s.facilities[f].built).map((f) => f + ':' + Math.max(0, ...Object.values(s.facilities[f].tracks))).join(',')}`);
    }

    for (const c of [...s.contracts]) {
      if (c.status === 'completed') sim.claimContract(c.id);
    }

    if (checkin && !nextCheckinDone) {
      const r = sim.checkIn('2026-01-01');
      if (r.ok) nextCheckinDone = true;
    }

    if (claimChests) {
      for (let st = 1; st <= 6; st++) sim.claimStageChest(st);
    }

    // 1) Next facility first (Stage progression)
    for (const id of FACILITY_ORDER) {
      if (!s.facilities[id].built && sim.facilityStatus(id).canBuild) {
        sim.buildFacility(id);
        m.stageBuiltMin[id] = tMin;
      }
    }

    // 2) Rockets: unlock next affordable rocket
    for (const id of ROCKET_ORDER) {
      if (!s.rockets[id].unlocked && sim.rocketStatus(id).canUnlock) {
        sim.unlockRocket(id);
        m.rocketUnlockedMin[id] = tMin;
      }
    }

    // 3) Tech tree in a sensible dependency-respecting order
    for (const id of TECH_ORDER) {
      if (s.tech.includes(id)) continue;
      const st = sim.techResearchStatus(id);
      if (!st.canResearch) continue;
      sim.researchTech(id);
      m.techResearchedCount = s.tech.length;
      if (allTechDone(s) && m.techAllMin === null) m.techAllMin = tMin;
    }

    // 4) Station modules (core first, then cheap ones)
    for (const id of STATION_MODULE_ORDER) {
      const st = sim.stationStatus(id);
      if (st.canBuild) {
        sim.buildStationModule(id);
        m.stationBuiltMin[id] = tMin;
        if (allStationDone(s) && m.stationAllBuiltMin === null) m.stationAllBuiltMin = tMin;
      }
    }

    // 5) Crew
    if (useCrew) {
      for (const id of CREW_ORDER) {
        const cs = s.crew[id];
        const rs = sim.crewRecruitStatus(id);
        if (rs.canRecruit) {
          const nextFac = FACILITY_ORDER.find((f) => !s.facilities[f].built);
          const reserve = nextFac ? sim.facilityStatus(nextFac).cost.cash * 0.6 : 0;
          if (s.cash - rs.cost.cash >= reserve) {
            sim.recruitCrew(id);
            m.crewRecruitedCount++;
          }
        }
        if (cs.recruited && !cs.assignedSlot) sim.assignCrew(id);
        if (cs.recruited) {
          const us = sim.crewUpgradeStatus(id);
          if (us.canUpgrade && us.cost <= s.cash * 0.08) sim.upgradeCrew(id);
        }
      }
    }

    // 6) Facility upgrades: feed the bottleneck, keep some reserve for the next facility
    if (useUpgrades && s.gameTimeSec >= 45) {
      const nextFac = FACILITY_ORDER.find((f) => !s.facilities[f].built);
      let reserve = 0;
      if (nextFac) {
        const fs = sim.facilityStatus(nextFac);
        const blockedByResources = fs.reason?.includes('声誉') || fs.reason?.includes('科研');
        if (!blockedByResources && s.cash >= fs.cost.cash * 0.45) reserve = fs.cost.cash;
      }
      const nextRocket = ROCKET_ORDER.find((id) => !s.rockets[id].unlocked);
      if (nextRocket) {
        const rs = sim.rocketStatus(nextRocket);
        const cashBound = !rs.reason || rs.reason.includes('资金');
        if (cashBound && rs.cost.cash > 0 && s.cash >= rs.cost.cash * 0.35) {
          reserve = Math.max(reserve, rs.cost.cash);
        }
      }
      const primary = bottleneckFacility(sim);
      const order = [primary, ...UPGRADE_ORDER.filter((x) => x !== primary)];
      let bought = false;
      for (const fac of order) {
        if (!s.facilities[fac].built) continue;
        for (let ti = 0; ti < 3; ti++) {
          const us = sim.facilityTrackStatus(fac, ti);
          if (!us.canUpgrade) continue;
          if (s.cash - us.cost < reserve) continue;
          if (us.cost > s.cash * 0.7) continue;
          if (ti === 2 && fac !== primary && us.level >= 6) continue;
          sim.upgradeFacilityTrack(fac, ti);
          bought = true;
          break;
        }
        if (bought) break;
      }
    }

    // 7) Station upgrades when flush with cash
    for (const id of STATION_MODULE_ORDER) {
      const st = s.station[id];
      if (!st.built) continue;
      const us = sim.stationStatus(id);
      if (us.canUpgrade && us.upgradeCost.cash <= s.cash * 0.06 && s.launchesTotal > 4) {
        sim.upgradeStationModule(id);
      }
    }

    // Track station completion even if it happens through other paths
    if (m.stationAllBuiltMin === null && allStationDone(s)) m.stationAllBuiltMin = tMin;

    for (const id of Object.keys(EXPEDITIONS) as (keyof typeof EXPEDITIONS)[]) {
      if (s.expeditions[id].completed && m.expeditionsCompletedMin[id] === undefined) {
        m.expeditionsCompletedMin[id] = tMin;
      }
    }

    if (finalDoneMin === null && allStationDone(s) && allExpeditionsDone(s) && allRocketsUnlocked(s) && allTechDone(s)) {
      finalDoneMin = tMin;
      m.reachedAtMin = tMin;
    }

    if (s.gameTimeSec > 24 * 3600) m.activeTimeMinAfter24h = Math.round(((s.gameTimeSec - 24 * 3600) / 60) * 10) / 10;
    m.finalCash = s.cash;
    m.finalScience = s.science;
    m.finalReputation = s.reputation;
    m.finalTotalReputation = s.totalReputation;
    m.finalTier = ROCKETS[s.activeRocket].tier;
    m.techResearchedCount = s.tech.length;
    m.crewRecruitedCount = CREW_ORDER.filter((id) => s.crew[id].recruited).length;
  }
  return m;
}

export function formatMilestones(m: BotMilestones): string {
  const lines: string[] = [];
  lines.push(`Stage built (min): ${Object.entries(m.stageBuiltMin).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  lines.push(`Rockets unlocked (min): ${Object.entries(m.rocketUnlockedMin).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  lines.push(`Station modules (min): ${Object.entries(m.stationBuiltMin).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  lines.push(`Station all: ${m.stationAllBuiltMin} min`);
  lines.push(`Expeditions (min): ${Object.entries(m.expeditionsCompletedMin).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  lines.push(`Techs: ${m.techResearchedCount} (all at ${m.techAllMin} min), Crew: ${m.crewRecruitedCount}`);
  lines.push(`Final: tier T${m.finalTier}, cash=${Math.round(m.finalCash)}, sci=${Math.round(m.finalScience)}, totalRep=${Math.round(m.finalTotalReputation)}, allDone=${m.reachedAtMin} min`);
  return lines.join('\n');
}

export function runBothEconomies(maxHours = 90): { normal: BotMilestones; testing: BotMilestones } {
  return {
    normal: runBot(NORMAL_ECONOMY, { maxHours }),
    testing: runBot(TESTING_ECONOMY, { maxHours: Math.min(maxHours, 12) }),
  };
}
