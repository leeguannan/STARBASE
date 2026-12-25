import type { FacilityId, GameState, RocketId } from '../core/types';
import { FACILITIES, FACILITY_ORDER } from './facilities';
import { claimableAltitudeMilestone } from './milestones';

/**
 * R3 新手引导（FTUE）步骤表。
 *
 * 设计约束：
 * - 纯配置：不含任何 UI 依赖，引擎（src/core/ftue.ts）按表驱动推进。
 * - 步骤文案按项目视觉规范（src/ui/design.ts）给出可直接渲染的短句：
 *   标题 ≤ 10 字、正文 ≤ 26 字，中文，扁平工程口吻。
 * - anchorId 为 UI 气泡贴靠约定值，UI 层按同名 hit id 提供锚点。
 */

/** 引导覆盖的界面页签。 */
export type FtueScreen = 'home' | 'hangar' | 'missions' | 'orbit' | 'supplies' | 'flight';

export interface FtueStepDef {
  id: string;
  screen: FtueScreen;
  anchorId: string;
  title: string;
  body: string;
  /** 触发条件：状态谓词（可能为空 = 顺序到达即触发）。 */
  when?: (state: GameState) => boolean;
  /** 前置步骤（全部完成后本步才可能出现）。 */
  requires?: string[];
  /** 完成判定：状态谓词（玩家达成即视为本步完成，自动消失）。 */
  completeWhen?: (state: GameState) => boolean;
  /** 玩家可点「知道了」手动完成的步骤（无状态达成条件）。 */
  manual?: boolean;
}

/** 飞行内三条微提示的文案（供 UI 直接渲染）。 */
export type FtueFlightTipId = 'heat' | 'fuel' | 'separation';

export const FTUE_FLIGHT_TIP_TEXT: Record<FtueFlightTipId, { title: string; body: string }> = {
  heat: { title: '高温区', body: '进入高温区，注意隔热余量与热流上升' },
  fuel: { title: '低燃料', body: '推进剂低于阈值，准备分离并切换上级' },
  separation: { title: '级间分离', body: '一级分离完成，点火上级继续爬升' },
};

// ---------------------------------------------------------------------------
// 状态谓词工具（供步骤表与测试复用）
// ---------------------------------------------------------------------------

/** 设施三条产线的等级合计。 */
export function ftueFacilityTrackTotal(state: GameState, id: FacilityId): number {
  const f = state.facilities?.[id];
  if (!f) return 0;
  let total = 0;
  for (const t of FACILITIES[id].tracks) total += Math.max(0, f.tracks?.[t.id] ?? 0);
  return total;
}

/** 除 1 号发射坪外已建成的设施数量。 */
export function ftueBuiltFacilityCount(state: GameState): number {
  let n = 0;
  for (const id of FACILITY_ORDER) {
    if (id === 'pad1') continue;
    if (state.facilities?.[id]?.built) n += 1;
  }
  return n;
}

/** 是否升级过火箭部件（任一已解锁火箭的任一部件等级 ≥ 1）。 */
export function ftueHasPartUpgrade(state: GameState): boolean {
  const rockets = state.rockets ?? {};
  for (const id of Object.keys(rockets) as RocketId[]) {
    const r = rockets[id];
    if (!r?.unlocked) continue;
    const parts = r.parts;
    if (!parts) continue;
    if ((parts.engine ?? 0) >= 1) return true;
    if ((parts.fairing ?? 0) >= 1) return true;
    if ((parts.fins ?? 0) >= 1) return true;
    if ((parts.heatShield ?? 0) >= 1) return true;
  }
  return false;
}

/** 发射台上是否停着一枚已加注的火箭（装填 / 加注完成）。 */
export function ftuePadLoaded(state: GameState): boolean {
  const pads = state.pipeline?.pads;
  if (!pads) return false;
  for (const key of ['pad1', 'pad2'] as const) {
    const slot = pads[key];
    if (!slot) continue;
    if (slot.rocketOnPad && (slot.fuelLoaded ?? 0) > 0) return true;
  }
  return false;
}

/** 是否已达成但尚未领取的航程里程碑（对应首页「飞行领取」）。 */
export function ftueMilestoneClaimable(state: GameState): boolean {
  const best = state.flags?.bestFlightAltitudeKm ?? 0;
  const claimed = state.flags?.claimedMilestones ?? [];
  return claimableAltitudeMilestone(best, claimed) !== null;
}

/** 是否已有满足解锁条件、但尚未建造的进阶设施。 */
export function ftueFacilityUnlockable(state: GameState): boolean {
  for (const id of FACILITY_ORDER) {
    if (id === 'pad1') continue;
    const f = state.facilities?.[id];
    if (!f || f.built) continue;
    const idx = FACILITY_ORDER.indexOf(id);
    if (idx > 0 && !state.facilities?.[FACILITY_ORDER[idx - 1]]?.built) continue;
    const u = FACILITIES[id].unlock;
    if (u.tech && !u.tech.every((t) => (state.tech ?? []).includes(t))) continue;
    if ((state.totalReputation ?? 0) < u.rep) continue;
    if ((state.science ?? 0) < u.science) continue;
    if ((state.cash ?? 0) < u.cash) continue;
    return true;
  }
  return false;
}

/** 是否已看过飞行内「级间分离」一次性提示（存放在 state.flags.ftue）。 */
export function ftueSeenSeparationTip(state: GameState): boolean {
  const slot = state.flags as unknown as { ftue?: { seenSeparationTip?: boolean } };
  return slot.ftue?.seenSeparationTip === true;
}

// ---------------------------------------------------------------------------
// 步骤表
// ---------------------------------------------------------------------------

export const FTUE_STEPS: FtueStepDef[] = [
  {
    id: 'build_factory',
    screen: 'home',
    anchorId: 'home:build-factory',
    title: '建造工厂',
    body: '先建航材工厂，箭体产线才有货源',
    completeWhen: (s) => s.facilities?.factory?.built === true,
  },
  {
    id: 'upgrade_factory',
    screen: 'home',
    anchorId: 'home:upgrade-factory',
    title: '升级工厂',
    body: '把工厂任意产线升一级，产量立刻见效',
    requires: ['build_factory'],
    completeWhen: (s) => ftueFacilityTrackTotal(s, 'factory') >= 1,
  },
  {
    id: 'load_cargo',
    screen: 'home',
    anchorId: 'home:load-cargo',
    title: '装填货物',
    body: '在发射台完成整备与推进剂加注',
    requires: ['upgrade_factory'],
    completeWhen: (s) => ftuePadLoaded(s),
    manual: true,
  },
  {
    id: 'first_launch',
    screen: 'home',
    anchorId: 'home:launch',
    title: '首次发射',
    body: '点击发射坪点火，遥测持续回传',
    requires: ['load_cargo'],
    completeWhen: (s) => (s.launchesTotal ?? 0) >= 1,
  },
  {
    id: 'open_hangar',
    screen: 'hangar',
    anchorId: 'hangar:open',
    title: '研发页',
    body: '研发页升级火箭部件，提升有效航程',
    requires: ['first_launch'],
    completeWhen: (s) => (s.research?.jobs?.length ?? 0) > 0 || ftueHasPartUpgrade(s),
    manual: true,
  },
  {
    id: 'upgrade_part',
    screen: 'hangar',
    anchorId: 'hangar:upgrade-part',
    title: '升级部件',
    body: '优先升级发动机与整流罩，航程翻倍',
    requires: ['open_hangar'],
    completeWhen: (s) => ftueHasPartUpgrade(s),
    manual: true,
  },
  {
    id: 'claim_flight',
    screen: 'home',
    anchorId: 'home:claim-flight',
    title: '飞行领取',
    body: '飞行结束后领取里程碑奖励',
    requires: ['upgrade_part'],
    when: (s) => ftueMilestoneClaimable(s),
    completeWhen: (s) => (s.flags?.claimedMilestones?.length ?? 0) > 0,
    manual: true,
  },
  {
    id: 'flight_tips',
    screen: 'flight',
    anchorId: 'flight:tips',
    title: '飞行提示',
    body: '注意高温区、低燃料与级间分离',
    requires: ['first_launch'],
    completeWhen: (s) => ftueSeenSeparationTip(s),
    manual: true,
  },
  {
    id: 'unlock_facility',
    screen: 'home',
    anchorId: 'home:unlock-facility',
    title: '解锁设施',
    body: '声望与科研达标后解锁进阶设施',
    requires: ['claim_flight'],
    when: (s) => ftueFacilityUnlockable(s),
    completeWhen: (s) => ftueBuiltFacilityCount(s) >= 2,
    manual: true,
  },
  {
    id: 'orbit_hint',
    screen: 'orbit',
    anchorId: 'orbit:open',
    title: '控制中心',
    body: '控制中心汇总产能、订单与里程碑',
    requires: ['unlock_facility'],
    manual: true,
  },
];

/** 按 id 取步骤定义。 */
export function ftueStepById(id: string): FtueStepDef | undefined {
  return FTUE_STEPS.find((s) => s.id === id);
}

/** 步骤 id 列表（按表顺序）。 */
export function ftueStepIds(): string[] {
  return FTUE_STEPS.map((s) => s.id);
}
