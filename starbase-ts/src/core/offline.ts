/**
 * R3 · 离线结算口径（canonical owner）
 * ------------------------------------------------------------------
 * 这里是「离线上限 / 离线上限成长 / 计入时长窗口」的唯一口径来源：
 * GameSimulation 的离线结算与 UI 的「离线上限 X 小时」展示都读这里，
 * 避免出现两套口径（界面显示 8 小时、实际只结算 4 小时）这类漂移。
 *
 * R3 定稿口径：
 *  - 基础效率 50%（ECONOMY_NOTES.offlineEfficiency）；
 *  - 基础上限 4 小时（ECONOMY_NOTES.baseOfflineCapHours）；
 *  - 上限可成长：基础设施科技（每项 +4h）与空间站模块（每满 10 级提供 1 段离线储能，每段 +4h），
 *    一旦存在任何成长，最终上限落在 8–12 小时区间（最低 8、最高 12）；
 *  - 激励视频「领取双倍」= 直接翻倍到 100% 效率，由 GameSimulation.claimOfflineDouble 实现。
 */
import { ECONOMY_NOTES } from '../config/economy';
import { STATION_MODULE_ORDER } from '../config/station';
import { expeditionBonus, techEffect } from './formulas';
import type { GameState } from './types';

/** 离线上限：基础上限（小时，无任何成长时的值）。 */
export const OFFLINE_BASE_CAP_HOURS = 4;
/** 离线上限：绝对下限（小时）。 */
export const OFFLINE_MIN_CAP_HOURS = 4;
/** 离线上限：存在成长时的最低值（小时）。 */
export const OFFLINE_GROWN_MIN_CAP_HOURS = 8;
/** 离线上限：绝对上限（小时）。 */
export const OFFLINE_MAX_CAP_HOURS = 12;
/** 离线基础效率（激励视频双领 = 100%）。 */
export const OFFLINE_BASE_EFFICIENCY = 0.5;
/** 空间站舱段：每多少级提供一段离线储能。 */
export const OFFLINE_STATION_LEVEL_PER_BLOCK = 10;
/** 每段离线储能提供的额外离线上限（小时）。 */
export const OFFLINE_STATION_BLOCK_HOURS = 4;
/** 系统时钟前跳阈值（秒）：超过该值即整段按离线公式结算，绝不当实时产出白送。 */
export const OFFLINE_CLOCK_JUMP_SEC = 120;

/** 离线上限的三条成长来源明细（小时）。 */
export interface OfflineCapGrowth {
  /** 基础设施科技贡献（每项 +4h）。 */
  techHours: number;
  /** 空间站模块贡献（离线储能）。 */
  stationHours: number;
  /** 已完成远征的永久加成贡献。 */
  expeditionHours: number;
  /** 合计成长值（小时）。 */
  totalHours: number;
}

/**
 * 空间站模块提供的离线上限加成（小时）。
 * 规则（自研）：每个「已建成」的舱段，每满 10 级提供 1 段离线储能，每段 +4 小时上限。
 */
export function stationOfflineCapBonus(state: GameState): number {
  let blocks = 0;
  for (const id of STATION_MODULE_ORDER) {
    const mod = state.station?.[id];
    if (!mod || !mod.built) continue;
    blocks += Math.floor(Math.max(0, mod.level) / OFFLINE_STATION_LEVEL_PER_BLOCK);
  }
  return blocks * OFFLINE_STATION_BLOCK_HOURS;
}

/** 离线上限成长明细。 */
export function offlineCapGrowth(state: GameState): OfflineCapGrowth {
  const techHours = techEffect(state, 'offlineCapHours');
  const stationHours = stationOfflineCapBonus(state);
  const expeditionHours = expeditionBonus(state, 'offlineCapHours');
  return { techHours, stationHours, expeditionHours, totalHours: techHours + stationHours + expeditionHours };
}

/**
 * 离线上限（小时）——唯一口径。
 * 无成长时 = 4；有成长时 = clamp(max(4 + 成长值, 8), 8..12)。
 */
export function offlineCapHours(state: GameState): number {
  const growth = offlineCapGrowth(state);
  if (!(growth.totalHours > 0)) return OFFLINE_BASE_CAP_HOURS;
  const raw = Math.max(OFFLINE_BASE_CAP_HOURS + growth.totalHours, OFFLINE_GROWN_MIN_CAP_HOURS);
  return Math.min(OFFLINE_MAX_CAP_HOURS, Math.max(OFFLINE_MIN_CAP_HOURS, raw));
}

/** 离线基础效率（0.5；双倍领取由 GameSimulation.claimOfflineDouble 翻倍到 100%）。 */
export function offlineEfficiency(): number {
  return ECONOMY_NOTES.offlineEfficiency;
}

/** 一次离线结算的时间窗口。 */
export interface OfflineWindow {
  /** 请求结算的离线时长（秒）。 */
  elapsedSec: number;
  /** 实际计入的时长（秒，已受上限裁剪）。 */
  creditedSec: number;
  /** 是否触达上限（超出部分不计入）。 */
  capped: boolean;
  /** 本次使用的离线上限（小时）。 */
  capHours: number;
  /** 本次使用的效率。 */
  efficiency: number;
}

/** 按离线上限裁剪离线时长，得到本次真正计入的窗口。 */
export function offlineWindow(state: GameState, elapsedSec: number): OfflineWindow {
  const capHours = offlineCapHours(state);
  const efficiency = offlineEfficiency();
  const elapsed = Number.isFinite(elapsedSec) && elapsedSec > 0 ? elapsedSec : 0;
  const capSec = capHours * 3600;
  const creditedSec = Math.min(elapsed, capSec);
  // ±1 秒容差：避免浮点噪声把「刚好触顶」误判成 capped。
  return { elapsedSec: elapsed, creditedSec, capped: elapsed > capSec + 1, capHours, efficiency };
}

/**
 * 离线窗口起点（毫秒）：max(lastSavedAt, flags.claimedOfflineUntil)。
 * claimedOfflineUntil 是「已领取离线的截止时间戳」，因此重复触发同一段离线时起点会前移，
 * 保证离线发奖全程幂等。
 */
export function offlineWindowStart(state: GameState): number {
  const saved = Number.isFinite(state.lastSavedAt) ? state.lastSavedAt : 0;
  const claimed = Number.isFinite(state.flags?.claimedOfflineUntil) ? (state.flags?.claimedOfflineUntil as number) : 0;
  return Math.max(saved, claimed);
}
