/**
 * 广告频控模块（R3 自研，纯 TypeScript，不依赖任何平台 API）。
 *
 * 语义口径（与 `src/config/ads.ts` 的频控常量一一对应）：
 *   - 每个广告位有「每日计次上限」：跨天自动重置；
 *   - 全局有「单会话上限」：会话计数不跨会话；
 *   - 每个广告位有「冷却时间」：完整看完一次后冷却 N 秒；
 *   - **只有完整看完广告才计次**：加载失败 / 无填充 / 中途退出都不调用 `noteAdPlayed`，
 *     因此既不扣次数也不惩罚玩家。
 *
 * 状态全部在内存里，UI 可直接读剩余次数与剩余秒数做置灰展示；
 * 如需跨启动持久化，可调用 `adFrequencyState` / `importAdFrequencyState`。
 */

import {
  AD_COOLDOWN_REASON_PREFIX,
  AD_DAILY_LIMIT_BY_SLOT,
  AD_DAILY_LIMIT_REASON,
  AD_SESSION_LIMIT_REASON,
  AD_SESSION_TOTAL_LIMIT,
  AD_SLOT_COOLDOWN_SEC,
  type RewardedAdSlot,
} from '../config/ads';

/** 单个广告位的计数状态。 */
export interface AdSlotState {
  /** 该计数所属的自然日（本地时区 YYYY-MM-DD），跨天即重置 count。 */
  dateKey: string;
  /** 当日已成功看完的次数。 */
  count: number;
  /** 最近一次成功看完的时间戳（毫秒），-Infinity 表示从未播放过。 */
  lastPlayedAt: number;
}

/** 频控整体状态（可序列化，便于持久化）。 */
export interface AdFrequencyState {
  slots: Record<string, AdSlotState>;
  sessionCount: number;
}

/** 播放准入判定结果。 */
export interface AdPlayDecision {
  /** 是否允许播放。 */
  ok: boolean;
  /** 不允许时的中文短句（可直接 Toast）。 */
  reason?: string;
  /** 剩余秒数（冷却剩余）；其余情况为 0。 */
  remainSec: number;
}

/** 计次记录器：广告链路在「完整看完」后回调一次。 */
export interface AdPlayRecorder {
  notePlayed(slot: RewardedAdSlot, now: number): void;
}

const slotStates = new Map<RewardedAdSlot, AdSlotState>();
let sessionCount = 0;

/** 取本地自然日键（YYYY-MM-DD）。 */
export function adDateKey(now: number): string {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function stateOf(slot: RewardedAdSlot, now: number): AdSlotState {
  let s = slotStates.get(slot);
  if (!s) {
    s = { dateKey: adDateKey(now), count: 0, lastPlayedAt: -Infinity };
    slotStates.set(slot, s);
    return s;
  }
  // 跨天：清零当日计数，但保留 lastPlayedAt（冷却与自然日无关）。
  const today = adDateKey(now);
  if (s.dateKey !== today) {
    s.dateKey = today;
    s.count = 0;
  }
  return s;
}

/**
 * 同位冷却剩余秒数（0 表示可播）。
 */
export function adCooldownRemaining(slot: RewardedAdSlot, now: number): number {
  const s = stateOf(slot, now);
  if (!Number.isFinite(s.lastPlayedAt)) return 0;
  const elapsed = now - s.lastPlayedAt;
  const total = AD_SLOT_COOLDOWN_SEC * 1000;
  if (elapsed >= total) return 0;
  if (elapsed < 0) return AD_SLOT_COOLDOWN_SEC;
  return Math.ceil((total - elapsed) / 1000);
}

/**
 * 该广告位今日剩余可播次数。
 */
export function adDailyRemaining(slot: RewardedAdSlot, now: number): number {
  const s = stateOf(slot, now);
  const limit = AD_DAILY_LIMIT_BY_SLOT[slot] ?? 0;
  return Math.max(0, limit - s.count);
}

/**
 * 本场会话剩余可播总次数。
 */
export function adSessionRemaining(now: number): number {
  void now;
  return Math.max(0, AD_SESSION_TOTAL_LIMIT - sessionCount);
}

/**
 * 播放准入判定：冷却 → 每日上限 → 会话上限。
 */
export function canPlayAd(slot: RewardedAdSlot, now: number): AdPlayDecision {
  const cooldown = adCooldownRemaining(slot, now);
  if (cooldown > 0) {
    return {
      ok: false,
      reason: `${AD_COOLDOWN_REASON_PREFIX} · 还剩 ${cooldown}s`,
      remainSec: cooldown,
    };
  }
  const daily = adDailyRemaining(slot, now);
  if (daily <= 0) {
    return { ok: false, reason: AD_DAILY_LIMIT_REASON, remainSec: 0 };
  }
  const session = adSessionRemaining(now);
  if (session <= 0) {
    return { ok: false, reason: AD_SESSION_LIMIT_REASON, remainSec: 0 };
  }
  return { ok: true, remainSec: 0 };
}

/**
 * 计一次「成功看完」。**只允许在完整看完广告后调用**。
 */
export function noteAdPlayed(slot: RewardedAdSlot, now: number): void {
  const s = stateOf(slot, now);
  s.count += 1;
  s.lastPlayedAt = now;
  sessionCount += 1;
}

/**
 * 读取当前频控快照（只读副本）。
 */
export function adFrequencyState(): AdFrequencyState {
  const slots: Record<string, AdSlotState> = {};
  slotStates.forEach((v, k) => {
    slots[k] = { dateKey: v.dateKey, count: v.count, lastPlayedAt: v.lastPlayedAt };
  });
  return { slots, sessionCount };
}

/**
 * 导入频控状态（用于跨启动持久化；会覆盖当前内存状态）。
 */
export function importAdFrequencyState(state: AdFrequencyState | null | undefined): void {
  slotStates.clear();
  sessionCount = 0;
  if (!state) return;
  const entries = Object.entries(state.slots ?? {});
  for (const [slot, v] of entries) {
    if (!v) continue;
    slotStates.set(slot as RewardedAdSlot, {
      dateKey: String(v.dateKey ?? adDateKey(Date.now())),
      count: Number(v.count) || 0,
      lastPlayedAt: Number.isFinite(v.lastPlayedAt) ? Number(v.lastPlayedAt) : -Infinity,
    });
  }
  sessionCount = Number(state.sessionCount) || 0;
}

/**
 * 重置全部频控状态（仅供单测 / 新会话开始时使用）。
 */
export function resetAdFrequencyForTest(): void {
  slotStates.clear();
  sessionCount = 0;
}

/**
 * 默认计次记录器：写本模块的内存态频控。
 */
export const defaultAdPlayRecorder: AdPlayRecorder = {
  notePlayed: (slot: RewardedAdSlot, now: number) => noteAdPlayed(slot, now),
};
