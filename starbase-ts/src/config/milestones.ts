import type { RewardBundle } from './economy';

/** 单次飞行的四段航程节点（自研命名，界面用自然完整中文）。 */
export const FLIGHT_PHASES = ['发射台', '升空', '级间分离', '回收'] as const;
export type FlightPhase = (typeof FLIGHT_PHASES)[number];

export interface AltitudeMilestone {
  /** 目标高度（公里）。 */
  km: number;
  /** 里程碑名称。 */
  title: string;
  reward: RewardBundle;
  /**
   * 突破后永久叠加的全局收益倍率增量（加法）。
   * 最终全局倍率 = 1 + Σ bonus（仅统计已领取的里程碑）。
   */
  bonus: number;
  /** 里程碑所属的 science 分层（用于界面分区展示）。 */
  band: 'atmosphere' | 'orbit' | 'cislunar';
}

/**
 * 有效航程里程碑阶梯（18 阶，R2）。
 * 前五档 km 值与 V5 老存档保持一致（40 / 80 / 140 / 220 / 360），
 * 老存档 `claimedMilestones` 记录的公里数因此继续有效。
 *
 * R3 起：奖励三件套（资金 / 科研 / 声誉）沿阶梯**严格单调递增**，
 * 消除早期阶梯间的倒挂（140 < 120、260 < 220、520 < 360），
 * 保证玩家跨档时的收益体感始终向上。
 */
export const ALTITUDE_MILESTONES: AltitudeMilestone[] = [
  { km: 40, title: '冲出稠密大气层', reward: { cash: 900, science: 4, rep: 2 }, bonus: 0.02, band: 'atmosphere' },
  { km: 80, title: '平流层巡航高度', reward: { cash: 2600, science: 10, rep: 5 }, bonus: 0.03, band: 'atmosphere' },
  { km: 120, title: '平流层顶界', reward: { cash: 7200, science: 26, rep: 14 }, bonus: 0.03, band: 'atmosphere' },
  { km: 140, title: '临近空间高度', reward: { cash: 11000, science: 40, rep: 21 }, bonus: 0.04, band: 'atmosphere' },
  { km: 160, title: '中间层巡航', reward: { cash: 15500, science: 56, rep: 29 }, bonus: 0.04, band: 'atmosphere' },
  { km: 220, title: '入轨高度', reward: { cash: 24000, science: 88, rep: 45 }, bonus: 0.05, band: 'atmosphere' },
  { km: 260, title: '卡门线之上', reward: { cash: 33000, science: 120, rep: 62 }, bonus: 0.05, band: 'atmosphere' },
  { km: 360, title: '近地轨道巡航', reward: { cash: 52000, science: 190, rep: 98 }, bonus: 0.06, band: 'orbit' },
  { km: 520, title: '低地轨道部署', reward: { cash: 78000, science: 284, rep: 146 }, bonus: 0.06, band: 'orbit' },
  { km: 720, title: '空间站轨道', reward: { cash: 115000, science: 420, rep: 216 }, bonus: 0.07, band: 'orbit' },
  { km: 1000, title: '极地轨道', reward: { cash: 165000, science: 602, rep: 310 }, bonus: 0.08, band: 'orbit' },
  { km: 1600, title: '范艾伦辐射带下缘', reward: { cash: 265000, science: 962, rep: 495 }, bonus: 0.09, band: 'orbit' },
  { km: 2600, title: '辐射带核心', reward: { cash: 390000, science: 1416, rep: 728 }, bonus: 0.1, band: 'orbit' },
  { km: 4800, title: '辐射带上缘', reward: { cash: 560000, science: 2036, rep: 1048 }, bonus: 0.12, band: 'orbit' },
  { km: 9600, title: '深空转移轨道', reward: { cash: 900000, science: 3272, rep: 1684 }, bonus: 0.14, band: 'cislunar' },
  { km: 35786, title: '地球同步轨道', reward: { cash: 2000000, science: 7272, rep: 3742 }, bonus: 0.18, band: 'cislunar' },
  { km: 384400, title: '地月转移轨道', reward: { cash: 5200000, science: 18909, rep: 9730 }, bonus: 0.22, band: 'cislunar' },
  { km: 403000, title: '月球轨道', reward: { cash: 8600000, science: 31272, rep: 16086 }, bonus: 0.28, band: 'cislunar' },
];

export function nextAltitudeMilestone(bestKm: number): AltitudeMilestone | null {
  for (const m of ALTITUDE_MILESTONES) {
    if (m.km > bestKm + 1e-6) return m;
  }
  return null;
}

export function altitudeMilestoneAt(bestKm: number): AltitudeMilestone | null {
  for (let i = ALTITUDE_MILESTONES.length - 1; i >= 0; i--) {
    if (bestKm + 1e-6 >= ALTITUDE_MILESTONES[i].km) return ALTITUDE_MILESTONES[i];
  }
  return null;
}

/** 已达成但尚未领取的里程碑（取最高的一档）。 */
export function claimableAltitudeMilestone(bestKm: number, claimed: readonly number[]): AltitudeMilestone | null {
  for (let i = ALTITUDE_MILESTONES.length - 1; i >= 0; i--) {
    const m = ALTITUDE_MILESTONES[i];
    if (bestKm + 1e-6 >= m.km && !claimed.includes(m.km)) return m;
  }
  return null;
}

/** 里程碑加法收益倍率：1 + Σ bonus（只统计已领取的里程碑）。 */
export function milestoneBonusMult(claimed: readonly number[]): number {
  let bonus = 0;
  for (const m of ALTITUDE_MILESTONES) {
    if (claimed.includes(m.km)) bonus += m.bonus;
  }
  return 1 + bonus;
}

/** 全部里程碑的收益倍率上限（界面展示用）。 */
export function maxMilestoneBonusMult(): number {
  return milestoneBonusMult(ALTITUDE_MILESTONES.map((m) => m.km));
}
