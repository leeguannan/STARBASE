/**
 * R4：48 项成就的运行时进度计算（纯函数，可单测）。
 *
 * 与 UI 层的历史实现（`src/ui/MissionsScreen.ts` 的 `achievementProgress`）口径等价，
 * 但覆盖 `ACHIEVEMENTS` 全部 48 项（初版 24 项 + R4 新增 24 项），并做了两处增强：
 * 1. 复合条件用 `gate`（0–1）表达，`pct = min(主指标达成比, gate)`，保证 UI 进度条与「已达成」判定同源；
 * 2. 未知 id 一律返回安全默认值，绝不抛异常。
 *
 * 纯函数保证：不修改入参 state / stats，不依赖时间、随机数与 UI。
 */

import { ACHIEVEMENTS } from '../config/v3';
import { CREW_ORDER } from '../config/crew';
import { EXPEDITION_ORDER } from '../config/expeditions';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ALTITUDE_MILESTONES, milestoneBonusMult } from '../config/milestones';
import { ROCKET_ORDER } from '../config/rockets';
import { STATION_MODULE_ORDER } from '../config/station';
import { deriveStats, rocketLaunchReliability, type DerivedStats } from './formulas';
import type { GameState, RocketId } from './types';

/** 成就进度条目：统一「条件名 当前值/目标值」文本 + 进度条比例。 */
export interface AchProgress {
  label: string;
  cur: number;
  target: number;
  /** 0..1 */
  pct: number;
  text: string;
}

/** 高危档位罗马数字（与 UI 现有口径一致）。 */
const RISK_ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];
/** 试飞 / 回收评价阶梯。 */
const GRADE_LADDER = ['S', 'A', 'B', 'C'];
/** 地球同步轨道里程碑高度（km），对应 ALTITUDE_MILESTONES 中 km=35786 的一阶。 */
const GEO_SYNC_KM = 35786;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/** 计数型进度；gate 为附加解锁条件的完成度（0–1），用于复合条件成就。 */
function achCount(label: string, cur: number, target: number, gate = 1): AchProgress {
  const c = Math.max(0, Math.round(Number.isFinite(cur) ? cur : 0));
  const t = Math.max(1, Math.round(target));
  const pct = clamp01(Math.min(c / t, Number.isFinite(gate) ? gate : 1));
  return { label, cur: c, target: t, pct, text: `${label} ${c}/${t}` };
}

/** 百分比型进度（可靠率 / 加法倍率）。 */
function achPercent(label: string, curPct: number, targetPct: number, gate = 1): AchProgress {
  const c = Math.max(0, Math.round(Number.isFinite(curPct) ? curPct : 0));
  const t = Math.max(1, Math.round(targetPct));
  const pct = clamp01(Math.min(c / t, Number.isFinite(gate) ? gate : 1));
  return { label, cur: c, target: t, pct, text: `${label} ${c}%/${t}%` };
}

// ── 设施维度 ───────────────────────────────────────────────────────────────

function builtFacilityCount(state: GameState): number {
  return FACILITY_ORDER.filter((fid) => state.facilities[fid]?.built).length;
}

/** 全部产线（每设施 3 条，共 21 条）的当前等级。 */
function allTrackLevels(state: GameState): number[] {
  const out: number[] = [];
  for (const fid of FACILITY_ORDER) {
    const tracks: Record<string, number> = state.facilities[fid]?.tracks ?? {};
    for (const def of FACILITIES[fid].tracks) out.push(tracks[def.id] ?? 0);
  }
  return out;
}

function maxTrackLevel(state: GameState): number {
  const lv = allTrackLevels(state);
  return lv.length ? Math.max(...lv) : 0;
}

function sumTrackLevel(state: GameState): number {
  return allTrackLevels(state).reduce((a, b) => a + b, 0);
}

/** 已达满级（>= 该产线 maxLevel）的产线数量。 */
function maxedTrackCount(state: GameState): number {
  let n = 0;
  for (const fid of FACILITY_ORDER) {
    const tracks: Record<string, number> = state.facilities[fid]?.tracks ?? {};
    for (const def of FACILITIES[fid].tracks) if ((tracks[def.id] ?? 0) >= def.maxLevel) n++;
  }
  return n;
}

function totalTrackCount(): number {
  return FACILITY_ORDER.reduce((n, fid) => n + FACILITIES[fid].tracks.length, 0);
}

// ── 火箭维度 ───────────────────────────────────────────────────────────────

function rocketPartLevels(state: GameState, rid: RocketId): { engine: number; fairing: number; fins: number; heatShield: number } | null {
  const r = state.rockets[rid];
  if (!r) return null;
  const p = r.parts;
  return { engine: p?.engine ?? 0, fairing: p?.fairing ?? 0, fins: p?.fins ?? 0, heatShield: p?.heatShield ?? 0 };
}

/** 单支火箭中达到 level 级的部件数量（取全项目最优的一支）。 */
function bestRocketPartsAtLevel(state: GameState, level: number): number {
  let best = 0;
  for (const rid of ROCKET_ORDER) {
    const p = rocketPartLevels(state, rid);
    if (!p) continue;
    const c = [p.engine, p.fairing, p.fins, p.heatShield].filter((v) => v >= level).length;
    if (c > best) best = c;
  }
  return best;
}

/** 同一型号累计发射次数的最大值。 */
function maxRocketLaunches(state: GameState): number {
  let max = 0;
  for (const rid of ROCKET_ORDER) {
    const v = Math.max(state.launchesByRocket?.[rid] ?? 0, state.rockets[rid]?.launches ?? 0);
    if (v > max) max = v;
  }
  return max;
}

// ── 乘员维度 ───────────────────────────────────────────────────────────────

function recruitedCrewCount(state: GameState): number {
  return CREW_ORDER.filter((cid) => state.crew[cid]?.recruited).length;
}

function crewLevelSum(state: GameState): number {
  return CREW_ORDER.reduce((n, cid) => {
    const c = state.crew[cid];
    return n + (c?.recruited ? c.level ?? 0 : 0);
  }, 0);
}

function postedCrewCount(state: GameState): number {
  return CREW_ORDER.filter((cid) => {
    const c = state.crew[cid];
    return !!c?.recruited && !!c.assignedSlot;
  }).length;
}

// ── 深空维度 ───────────────────────────────────────────────────────────────

function builtStationCount(state: GameState): number {
  return STATION_MODULE_ORDER.filter((sid) => state.station[sid]?.built).length;
}

function completedExpeditionCount(state: GameState): number {
  return EXPEDITION_ORDER.filter((eid) => state.expeditions[eid]?.completed).length;
}

// ── 航程维度 ───────────────────────────────────────────────────────────────

function claimedMilestones(state: GameState): number[] {
  return state.flags.claimedMilestones ?? [];
}

/** 已领取里程碑的加法倍率累计（%）。全领为 +166%。 */
function milestoneBonusPct(state: GameState): number {
  return (milestoneBonusMult(claimedMilestones(state)) - 1) * 100;
}

// ── 主计算 ─────────────────────────────────────────────────────────────────

/**
 * 48 项成就的真实进度映射：全部取自运行时状态
 * （发射 / 连胜 / 事故 / 可靠性 / 高危 / 评价 / 回收 / 黑匣子 / 理赔 / 设施 / 火箭 /
 *  里程碑 / 试飞 / 乘员 / 轨道舱 / 远征 / 科技）。
 *
 * 未知 id 返回安全默认（pct=0），不抛异常。
 */
export function achievementProgress(id: string, state: GameState, stats: DerivedStats): AchProgress {
  const m = state.management;
  const flags = state.flags;
  const s = stats ?? deriveStats(state);
  const builtFacilities = builtFacilityCount(state);
  const builtStations = builtStationCount(state);
  const grades = new Set<string>(flags.challengeGrades ?? []);
  const gradeHits = GRADE_LADDER.filter((g) => grades.has(g)).length;
  const claimed = claimedMilestones(state);

  // 任意已解锁非 T1 火箭在无风险档下的最高综合可靠性。
  let bestRel = 0;
  for (const rid of ROCKET_ORDER) {
    if (rid === 'T1' || !state.rockets[rid]?.unlocked) continue;
    const rel = rocketLaunchReliability(state, rid, s, { ignoreRisk: true });
    if (rel > bestRel) bestRel = rel;
  }
  const facilityGate = Math.min(1, builtFacilities / 4);

  switch (id) {
    // ── 初版 24 项（口径与 MissionsScreen 现有实现保持一致） ──
    case 'first_success': return achCount('成功发射', state.launchesSucceeded, 1);
    case 'first_failure': return achCount('发射失败', state.launchesFailed, 1);
    case 'streak_5': return achCount('连胜', m.bestSuccessStreak, 5);
    case 'streak_15': return achCount('连胜', m.bestSuccessStreak, 15);
    case 'streak_30': return achCount('连胜', m.bestSuccessStreak, 30);
    case 'accidents_5': return achCount('事故', m.totalFailures, 5);
    case 'accidents_20': return achCount('事故', m.totalFailures, 20);
    case 'reliability_90': return achPercent('可靠率', bestRel * 100, 90, Math.min(facilityGate, state.tech.length / 5));
    case 'phoenix_95': return achPercent('可靠率', bestRel * 100, 95, Math.min(facilityGate, state.tech.length / 8, Math.min(1, m.totalFailures)));
    case 'reliability_96': return achPercent('可靠率', bestRel * 100, 96, Math.min(facilityGate, state.tech.length / 10, (flags.maxPartLevel ?? 0) / 8));
    case 'risk_1': return achCount(`高危 ${RISK_ROMAN[0]}`, m.highestRiskCleared, 1);
    case 'risk_2': return achCount(`高危 ${RISK_ROMAN[1]}`, m.highestRiskCleared, 2);
    case 'risk_3': return achCount(`高危 ${RISK_ROMAN[2]}`, m.highestRiskCleared, 3);
    case 'risk_4': return achCount(`高危 ${RISK_ROMAN[3]}`, m.highestRiskCleared, 4);
    case 'challenge_first': return achCount('试飞评价', grades.has('S') || grades.has('A') ? 1 : 0, 1);
    case 'challenge_all': return achCount('试飞评价', gradeHits, 4);
    case 'recoveries_10': return achCount('海上回收', flags.recoveriesTotal ?? 0, 10);
    case 'blackbox_20': return achCount('黑匣子', state.launchesSucceeded, 20);
    case 'insured_10': return achCount('保险理赔', m.insuredLosses, 10);
    case 'stage4': return achCount('低温农场', state.facilities.cryo?.built ? 1 : 0, 1);
    case 't8': return achCount('T8 母舰', state.rockets.T8?.unlocked ? 1 : 0, 1);
    case 'station_6': return achCount('轨道舱', builtStations, 6);
    case 'europa': return achCount('木卫二', state.expeditions.europa_station?.completed ? 1 : 0, 1);
    case 'tech_20': return achCount('科技', state.tech.length, 20);

    // ── R4 设施维度 ──
    case 'facility_built_5': return achCount('核心设施', builtFacilities, 5);
    case 'facility_all_7': return achCount('核心设施', builtFacilities, 7);
    case 'facility_track_30': return achCount('单产线等级', maxTrackLevel(state), 30);
    case 'facility_track_sum_300': return achCount('产线总等级', sumTrackLevel(state), 300);
    case 'facility_all_max': return achCount('满级产线', maxedTrackCount(state), totalTrackCount());

    // ── R4 火箭维度 ──
    case 'rocket_t5': return achCount('T5 解锁', state.rockets.T5?.unlocked ? 1 : 0, 1);
    case 'rocket_t7': return achCount('T7 解锁', state.rockets.T7?.unlocked ? 1 : 0, 1);
    case 'rocket_parts_15': return achCount('同箭达标部件', bestRocketPartsAtLevel(state, 15), 4);
    case 'rocket_launch_50': return achCount('单箭发射', maxRocketLaunches(state), 50);

    // ── R4 航程维度 ──
    case 'ms_claimed_8': return achCount('高度里程碑', claimed.length, 8);
    case 'ms_claimed_18': return achCount('高度里程碑', claimed.length, ALTITUDE_MILESTONES.length);
    case 'ms_geo': return achCount('同步轨道里程碑', claimed.includes(GEO_SYNC_KM) ? 1 : 0, 1);
    case 'ms_bonus_150': return achPercent('加法倍率', milestoneBonusPct(state), 150);

    // ── R4 试飞维度 ──
    case 'trial_alt_100': return achCount('有效航程', flags.bestFlightAltitudeKm ?? 0, 100);
    case 'trial_alt_360': return achCount('有效航程', flags.bestFlightAltitudeKm ?? 0, 360);
    case 'trial_grade_s': return achCount('S 级评价', grades.has('S') || flags.bestLandingGrade === 'S' ? 1 : 0, 1);
    case 'trial_manual_5': return achCount('手动试飞/回收', flags.challengesWon ?? 0, 5);

    // ── R4 乘员维度 ──
    case 'crew_all_12': return achCount('在册航天员', recruitedCrewCount(state), 12);
    case 'crew_level_30': return achCount('航天员等级', crewLevelSum(state), 30);
    case 'crew_posted_6': return achCount('在岗航天员', postedCrewCount(state), 6);

    // ── R4 深空维度 ──
    case 'ds_station_3': return achCount('轨道舱', builtStations, 3);
    case 'ds_station_deep': return achCount('深空舱段', (state.station.refuel?.built ? 1 : 0) + (state.station.ttcd?.built ? 1 : 0), 2);
    case 'ds_expedition_3': return achCount('远征工程', completedExpeditionCount(state), 3);
    case 'ds_mars': return achCount('火星前哨', state.expeditions.mars_outpost?.completed ? 1 : 0, 1);

    default:
      return { label: '成就', cur: 0, target: 1, pct: 0, text: '成就 0/1' };
  }
}

/** 全部 48 项 id（按配置顺序）。 */
export function achievementIds(): string[] {
  return ACHIEVEMENTS.map((a) => a.id);
}

/** 该成就是否已达成的纯判定（不含领取）。 */
export function achievementReached(id: string, state: GameState, stats: DerivedStats): boolean {
  return achievementProgress(id, state, stats).pct >= 1;
}

/**
 * R4 新增的 24 项成就 id（按配置顺序）。
 * 供 UI 分组、测试与「成就全满档」造档复用。
 */
export const NEW_ACHIEVEMENT_IDS: string[] = ACHIEVEMENTS.slice(24).map((a) => a.id);

/**
 * R4 维度 → 成就 id 映射（每项成就恰好归属一个维度）。
 * 维度名与 `AchievementDef.category` 一一对应，便于 UI 分区渲染。
 */
export const ACHIEVEMENT_DIMENSIONS: Record<string, string[]> = {
  设施: ['facility_built_5', 'facility_all_7', 'facility_track_30', 'facility_track_sum_300', 'facility_all_max'],
  火箭: ['rocket_t5', 'rocket_t7', 'rocket_parts_15', 'rocket_launch_50'],
  航程: ['ms_claimed_8', 'ms_claimed_18', 'ms_geo', 'ms_bonus_150'],
  试飞: ['trial_alt_100', 'trial_alt_360', 'trial_grade_s', 'trial_manual_5'],
  乘员: ['crew_all_12', 'crew_level_30', 'crew_posted_6'],
  深空: ['ds_station_3', 'ds_station_deep', 'ds_expedition_3', 'ds_mars'],
};
