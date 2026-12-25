/**
 * R4：成就体系扩充至 48 项。
 *
 * 覆盖：
 * - 配置层：长度 48、id 唯一、初版 24 项 id 与顺序不变、新增 24 项覆盖 6 个维度；
 * - 运行时层：全空新档下 48 项全部未达成；全满档下 48 项全部达成；未知 id 安全兜底；pct 恒在 [0,1]。
 */

import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS } from '../src/config/v3';
import { CREW, CREW_ORDER } from '../src/config/crew';
import { EXPEDITION_ORDER } from '../src/config/expeditions';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ALTITUDE_MILESTONES } from '../src/config/milestones';
import { ROCKET_ORDER } from '../src/config/rockets';
import { STATION_MODULE_ORDER } from '../src/config/station';
import { TECHS } from '../src/config/tech';
import { ACHIEVEMENT_DIMENSIONS, achievementIds, achievementProgress, achievementReached } from '../src/core/achievementProgress';
import { GameSimulation } from '../src/core/GameSimulation';
import { deriveStats } from '../src/core/formulas';
import type { GameState, RocketId } from '../src/core/types';

/** 初版 24 项成就 id（顺序不可变）。 */
const ORIGINAL_IDS = [
  'first_success', 'first_failure', 'streak_5', 'streak_15', 'streak_30', 'accidents_5', 'accidents_20',
  'reliability_90', 'phoenix_95', 'reliability_96', 'risk_1', 'risk_2', 'risk_3', 'risk_4', 'challenge_first',
  'challenge_all', 'recoveries_10', 'blackbox_20', 'insured_10', 'stage4', 't8', 'station_6', 'europa', 'tech_20',
];

/** R4 维度 → 成就 id 的显式映射（测试内独立维护，不依赖 core 导出的常量）。 */
const DIMENSION_IDS: Record<string, string[]> = {
  设施: ['facility_built_5', 'facility_all_7', 'facility_track_30', 'facility_track_sum_300', 'facility_all_max'],
  火箭: ['rocket_t5', 'rocket_t7', 'rocket_parts_15', 'rocket_launch_50'],
  航程: ['ms_claimed_8', 'ms_claimed_18', 'ms_geo', 'ms_bonus_150'],
  试飞: ['trial_alt_100', 'trial_alt_360', 'trial_grade_s', 'trial_manual_5'],
  乘员: ['crew_all_12', 'crew_level_30', 'crew_posted_6'],
  深空: ['ds_station_3', 'ds_station_deep', 'ds_expedition_3', 'ds_mars'],
};

/** 全空新档。 */
function freshState(): GameState {
  return GameSimulation.fresh(1_700_000_000_000).state;
}

/**
 * 全满档：GameSimulation.fresh + 直接改 state。
 * 全部设施建成且 21 条产线满级；全部火箭解锁且四部件满级；
 * 全部轨道舱建成且满级；5 条远征全部完成；12 名航天员招募、升级并派驻；
 * 科技全解锁；里程碑全领；发射/事故/评价/回收等统计拉满。
 */
function maxedState(): GameState {
  const st = GameSimulation.fresh(1_700_000_000_000).state;

  for (const fid of FACILITY_ORDER) {
    st.facilities[fid].built = true;
    for (const t of FACILITIES[fid].tracks) st.facilities[fid].tracks[t.id] = t.maxLevel;
  }

  const byRocket = {} as Record<RocketId, number>;
  for (const rid of ROCKET_ORDER) {
    byRocket[rid] = 60;
    st.rockets[rid].unlocked = true;
    st.rockets[rid].launches = 60;
    st.rockets[rid].parts = { engine: 50, fairing: 50, fins: 50, heatShield: 50 };
  }
  st.launchesByRocket = byRocket;

  for (const sid of STATION_MODULE_ORDER) {
    st.station[sid].built = true;
    st.station[sid].level = 60;
  }

  for (const eid of EXPEDITION_ORDER) {
    st.expeditions[eid].completed = true;
    st.expeditions[eid].segmentsBuilt = 6;
    st.expeditions[eid].tons = 100;
  }

  for (const cid of CREW_ORDER) {
    st.crew[cid].recruited = true;
    st.crew[cid].level = 3;
    st.crew[cid].assignedSlot = CREW[cid].preferredSlot;
  }

  st.tech = TECHS.map((t) => t.id);

  st.launchesTotal = 80;
  st.launchesSucceeded = 60;
  st.launchesFailed = 20;

  st.management.successStreak = 30;
  st.management.bestSuccessStreak = 30;
  st.management.totalSuccesses = 60;
  st.management.totalFailures = 20;
  st.management.accidents = 20;
  st.management.blackBoxes = 60;
  st.management.insuredLosses = 10;
  st.management.highestRiskCleared = 4;
  st.management.eventsResolved = 12;
  st.management.challengeClears = [1, 2, 3, 4];

  st.flags.bestFlightAltitudeKm = 403000;
  st.flags.bestLandingGrade = 'S';
  st.flags.challengeGrades = ['S', 'A', 'B', 'C'];
  st.flags.claimedMilestones = ALTITUDE_MILESTONES.map((m) => m.km);
  st.flags.recoveriesTotal = 12;
  st.flags.manualRecoveries = 5;
  st.flags.challengesWon = 8;
  st.flags.maxPartLevel = 50;
  st.flags.maxFacilityLevel = 100;
  st.flags.maxStationLevel = 60;
  st.flags.maxReliabilityEver = 1;

  return st;
}

describe('R4 成就体系（48 项）', () => {
  it('配置层：48 项、id 唯一、初版 24 项顺序不变', () => {
    expect(ACHIEVEMENTS).toHaveLength(48);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(48);
    expect(ACHIEVEMENTS.slice(0, 24).map((a) => a.id)).toEqual(ORIGINAL_IDS);
    expect(achievementIds()).toEqual(ACHIEVEMENTS.map((a) => a.id));
    for (const a of ACHIEVEMENTS) {
      expect(a.reward.cash > 0 && a.reward.science > 0 && a.reward.rep > 0, a.id).toBe(true);
      expect(a.color, a.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    // 新增 24 项的文案长度受限（初版 24 项文案保持原样，不做改动）。
    for (const a of ACHIEVEMENTS.slice(24)) {
      expect(a.title.length, a.id).toBeLessThanOrEqual(8);
      expect(a.desc.length, a.id).toBeLessThanOrEqual(20);
    }
  });

  it('配置层：新增 24 项覆盖 6 个维度且分类与维度一致', () => {
    const newIds = ACHIEVEMENTS.slice(24).map((a) => a.id);
    expect(newIds).toHaveLength(24);
    const flat = Object.values(DIMENSION_IDS).flat();
    expect(flat).toHaveLength(24);
    expect(new Set(flat).size).toBe(24);
    expect([...newIds].sort()).toEqual([...flat].sort());
    // 维度规模：设施 5 / 火箭 4 / 航程 4 / 试飞 4 / 乘员 3 / 深空 4
    expect(Object.keys(DIMENSION_IDS).map((k) => DIMENSION_IDS[k].length)).toEqual([5, 4, 4, 4, 3, 4]);
    const byId = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
    for (const [dim, ids] of Object.entries(DIMENSION_IDS)) {
      for (const id of ids) {
        expect(byId.get(id), id).toBeTruthy();
        expect(byId.get(id)!.category, id).toBe(dim);
      }
    }
    // core 模块导出的维度映射与测试内映射一致（供 UI 复用同一份分组）
    expect(ACHIEVEMENT_DIMENSIONS).toEqual(DIMENSION_IDS);
  });

  it('全空新档：48 项全部未达成', () => {
    const st = freshState();
    const stats = deriveStats(st);
    for (const a of ACHIEVEMENTS) {
      expect(achievementReached(a.id, st, stats), a.id).toBe(false);
    }
  });

  it('全满档：48 项全部达成', () => {
    const st = maxedState();
    const stats = deriveStats(st);
    const missed = ACHIEVEMENTS.filter((a) => !achievementReached(a.id, st, stats)).map((a) => a.id);
    expect(missed).toEqual([]);
  });

  it('未知 id：安全兜底不抛异常', () => {
    const st = freshState();
    const stats = deriveStats(st);
    const p = achievementProgress('__not_exist__', st, stats);
    expect(p.pct).toBe(0);
    expect(p.cur).toBe(0);
    expect(p.target).toBe(1);
    expect(typeof p.text).toBe('string');
    expect(achievementReached('__not_exist__', st, stats)).toBe(false);
    expect(() => achievementProgress('', st, stats)).not.toThrow();
  });

  it('全部成就 pct ∈ [0,1]（空档与满档双校验）', () => {
    for (const st of [freshState(), maxedState()]) {
      const stats = deriveStats(st);
      for (const a of ACHIEVEMENTS) {
        const p = achievementProgress(a.id, st, stats);
        expect(Number.isFinite(p.pct), a.id).toBe(true);
        expect(p.pct, a.id).toBeGreaterThanOrEqual(0);
        expect(p.pct, a.id).toBeLessThanOrEqual(1);
      }
    }
  });

  it('进度语义：未满档时 pct ∈ (0,1)，满档时 pct = 1', () => {
    const empty = freshState();
    const emptyStats = deriveStats(empty);
    // 新档仅 1 号发射坪预建成 → 1/5
    expect(achievementProgress('facility_built_5', empty, emptyStats).pct).toBeCloseTo(0.2, 6);
    expect(achievementProgress('facility_all_7', empty, emptyStats).pct).toBeCloseTo(1 / 7, 6);

    const half = maxedState();
    half.facilities.transport.built = false;
    const halfStats = deriveStats(half);
    const p = achievementProgress('facility_built_5', half, halfStats);
    expect(p.cur).toBe(6);
    expect(p.target).toBe(5);
    expect(p.pct).toBe(1);

    const max = maxedState();
    const maxStats = deriveStats(max);
    for (const a of ACHIEVEMENTS) {
      expect(achievementProgress(a.id, max, maxStats).pct, a.id).toBe(1);
    }
  });
});
