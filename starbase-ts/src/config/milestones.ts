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
}

/** 有效航程里程碑阶梯：达成后可在顶栏「飞行领取」一键兑现。 */
export const ALTITUDE_MILESTONES: AltitudeMilestone[] = [
  { km: 40, title: '冲出稠密大气层', reward: { cash: 900, science: 4, rep: 2 } },
  { km: 80, title: '平流层巡航高度', reward: { cash: 2600, science: 10, rep: 5 } },
  { km: 140, title: '临近空间高度', reward: { cash: 7200, science: 22, rep: 10 } },
  { km: 220, title: '入轨高度', reward: { cash: 18000, science: 45, rep: 20 } },
  { km: 360, title: '同步轨道高度', reward: { cash: 46000, science: 90, rep: 40 } },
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
