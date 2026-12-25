import type { BannerEvent, GameState } from './types';
import {
  FTUE_STEPS,
  ftueBuiltFacilityCount,
  ftueFacilityTrackTotal,
  ftueHasPartUpgrade,
  ftueStepById,
  type FtueStepDef,
} from '../config/ftue';

/**
 * R3 事件驱动、无打断的渐进式新手引导引擎（纯逻辑，不依赖任何 UI 模块）。
 *
 * 状态全部落在 `state.flags.ftue`：
 * - enabled            引导总开关（设置弹窗「操作引导」）
 * - step               当前待完成的步骤 id（'' 表示无）
 * - done               已完成的步骤 id 列表
 * - seenSeparationTip  是否已看过飞行内「级间分离」的一次性提示
 *
 * 引擎没有任何模块级可变状态，重复调用幂等，不产生重复写脏。
 */

/**
 * 引导进度结构。
 * 与 src/core/types.ts 中规划中的 `FtueProgress` 字段一一对应；
 * 此处本地声明，使引擎在共享类型落地前后都能独立编译（结构同构，可直接互传）。
 */
export interface FtueProgress {
  enabled: boolean;
  step: string;
  done: string[];
  seenSeparationTip: boolean;
}

/** 飞行内三条微提示。 */
export type FtueFlightTip = 'heat' | 'fuel' | 'separation';

/** heat / fuel 的一次性已看标记（存放在 done 列表中，不污染步骤 id 命名空间）。 */
const TIP_MARKERS: Record<'heat' | 'fuel', string> = { heat: 'tip:heat', fuel: 'tip:fuel' };

/** 事件 → 步骤的推进规则（事件本身即行为证据）。 */
const EVENT_STEP_RULES: Array<{
  types: readonly BannerEvent['type'][];
  id: string;
  test?: (state: GameState) => boolean;
}> = [
  { types: ['build'], id: 'build_factory' },
  { types: ['build'], id: 'unlock_facility', test: (s) => ftueBuiltFacilityCount(s) >= 2 },
  { types: ['upgrade'], id: 'upgrade_factory', test: (s) => ftueFacilityTrackTotal(s, 'factory') >= 1 },
  { types: ['upgrade'], id: 'upgrade_part', test: (s) => ftueHasPartUpgrade(s) },
  { types: ['tech'], id: 'open_hangar' },
  { types: ['launch'], id: 'first_launch' },
  { types: ['flight'], id: 'flight_tips' },
  { types: ['chest'], id: 'claim_flight', test: (s) => (s.flags?.claimedMilestones?.length ?? 0) > 0 },
];

// ---------------------------------------------------------------------------
// 基础存取
// ---------------------------------------------------------------------------

/** 取 flags 上的引导槽位（types.ts 落地前后都可用）。 */
function ftueSlot(state: GameState): { ftue?: FtueProgress } {
  return state.flags as unknown as { ftue?: FtueProgress };
}

/** 读取引导进度；缺失或字段损坏时返回默认进度（不写存档）。 */
export function ftueProgress(state: GameState): FtueProgress {
  const p = ftueSlot(state).ftue;
  if (!p || typeof p !== 'object') {
    return { enabled: true, step: '', done: [], seenSeparationTip: false };
  }
  const done = Array.isArray(p.done) ? p.done.filter((x): x is string => typeof x === 'string') : [];
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : true,
    step: typeof p.step === 'string' ? p.step : '',
    done,
    seenSeparationTip: p.seenSeparationTip === true,
  };
}

/** 取（必要时创建并归一化）引导进度槽位。 */
function ensureProgress(state: GameState): FtueProgress {
  const slot = ftueSlot(state);
  const cur = slot.ftue;
  if (cur && typeof cur === 'object' && Array.isArray(cur.done)) {
    if (typeof cur.enabled !== 'boolean') cur.enabled = true;
    if (typeof cur.step !== 'string') cur.step = '';
    if (typeof cur.seenSeparationTip !== 'boolean') cur.seenSeparationTip = false;
    return cur;
  }
  const fresh: FtueProgress = { enabled: true, step: '', done: [], seenSeparationTip: false };
  slot.ftue = fresh;
  return fresh;
}

function markDone(p: FtueProgress, id: string): void {
  if (!p.done.includes(id)) p.done.push(id);
}

function setStep(p: FtueProgress, id: string): void {
  if (p.step !== id) p.step = id;
}

/** 引导总开关。 */
export function ftueEnabled(state: GameState): boolean {
  return ftueProgress(state).enabled;
}

/** 设置引导总开关（关闭时清空当前步骤指针，重新开启时立即恢复）。 */
export function setFtueEnabled(state: GameState, enabled: boolean): void {
  const p = ensureProgress(state);
  p.enabled = enabled;
  if (!enabled) {
    setStep(p, '');
    return;
  }
  const def = selectStep(state, p);
  setStep(p, def ? def.id : '');
}

/** 某一步是否已完成。 */
export function ftueStepDone(state: GameState, id: string): boolean {
  return ftueProgress(state).done.includes(id);
}

/** 已完成的**真实步骤** id（过滤掉提示标记）。 */
export function ftueCompletedStepIds(state: GameState): string[] {
  const done = ftueProgress(state).done;
  return FTUE_STEPS.filter((def) => done.includes(def.id)).map((def) => def.id);
}

// ---------------------------------------------------------------------------
// 步骤选择
// ---------------------------------------------------------------------------

/**
 * 选出当前应展示的步骤：第一个「未完成 + 前置已完成 + 触发条件满足」的步骤。
 * 扫描中遇到 completeWhen 已为真的步骤会直接记为 done 并继续（老存档自动跳过）。
 */
function selectStep(state: GameState, p: FtueProgress): FtueStepDef | null {
  for (const def of FTUE_STEPS) {
    if (p.done.includes(def.id)) continue;
    if (def.requires && def.requires.length > 0) {
      let ready = true;
      for (const req of def.requires) {
        if (!p.done.includes(req)) {
          ready = false;
          break;
        }
      }
      if (!ready) continue;
    }
    if (def.when && !def.when(state)) continue;
    if (def.completeWhen && def.completeWhen(state)) {
      markDone(p, def.id);
      continue;
    }
    return def;
  }
  return null;
}

/**
 * 老存档自动跳过：凡是 completeWhen(state) 已为真的步骤直接标记 done
 * （玩家已达成的事不再提示）。幂等，不重复写脏。
 */
export function syncFtueProgress(state: GameState): void {
  const p = ensureProgress(state);
  for (const def of FTUE_STEPS) {
    if (p.done.includes(def.id)) continue;
    if (def.completeWhen && def.completeWhen(state)) markDone(p, def.id);
  }
  const def = p.enabled ? selectStep(state, p) : null;
  setStep(p, def ? def.id : '');
}

/** 当前应展示的步骤；返回 null 表示当前没有需要提示的内容。 */
export function currentFtueStep(state: GameState): FtueStepDef | null {
  const p = ensureProgress(state);
  if (!p.enabled) {
    setStep(p, '');
    return null;
  }
  // 老存档自动跳过（与 syncFtueProgress 同语义，幂等）。
  for (const def of FTUE_STEPS) {
    if (p.done.includes(def.id)) continue;
    if (def.completeWhen && def.completeWhen(state)) markDone(p, def.id);
  }
  const def = selectStep(state, p);
  setStep(p, def ? def.id : '');
  return def;
}

/** 手动完成某一步（幂等），并把步骤指针推进到下一步。 */
export function completeFtueStep(state: GameState, id: string): void {
  const p = ensureProgress(state);
  markDone(p, id);
  const def = p.enabled ? selectStep(state, p) : null;
  setStep(p, def ? def.id : '');
}

// ---------------------------------------------------------------------------
// 事件驱动推进
// ---------------------------------------------------------------------------

/**
 * 事件驱动推进：吃掉 banner 事件（如 'launch' / 'build' / 'upgrade' / 'tech' / 'flight'），
 * 判定相应步骤是否可完成，然后返回当前应展示的步骤。
 */
export function advanceFtue(state: GameState, events: readonly BannerEvent[]): FtueStepDef | null {
  const p = ensureProgress(state);
  if (!p.enabled) return null;
  for (const ev of events ?? []) {
    if (!ev) continue;
    for (const rule of EVENT_STEP_RULES) {
      if (!rule.types.includes(ev.type)) continue;
      if (rule.test && !rule.test(state)) continue;
      const def = ftueStepById(rule.id);
      if (!def) continue;
      markDone(p, def.id);
    }
  }
  return currentFtueStep(state);
}

// ---------------------------------------------------------------------------
// 飞行内三条微提示
// ---------------------------------------------------------------------------

/** 该条飞行提示此刻是否需要弹出。 */
export function ftueFlightTipNeeded(state: GameState, tip: FtueFlightTip): boolean {
  if (!ftueEnabled(state)) return false;
  if (tip === 'separation') return !ftueProgress(state).seenSeparationTip;
  const p = ensureProgress(state);
  return !p.done.includes(TIP_MARKERS[tip]);
}

/** 标记某条飞行提示已看（一次性，之后永久不再出现）。 */
export function markFtueFlightTipSeen(state: GameState, tip: FtueFlightTip): void {
  const p = ensureProgress(state);
  if (tip === 'separation') {
    if (p.seenSeparationTip !== true) p.seenSeparationTip = true;
  } else {
    markDone(p, TIP_MARKERS[tip]);
  }
  const def = p.enabled ? selectStep(state, p) : null;
  setStep(p, def ? def.id : '');
}
