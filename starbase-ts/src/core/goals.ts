import type { GameState } from './types';
import type { RewardBundle } from '../config/economy';

/**
 * 短期目标：一条线性推进的目标序列。
 * 领完当前目标后自动切到下一条，未完成的目标会一直显示在升级区顶部。
 */
export interface GoalDef {
  id: string;
  title: string;
  desc: string;
  target: number;
  reward: RewardBundle;
}

export const GOAL_SEQUENCE: GoalDef[] = [
  { id: 'build_factory', title: '建成航材制造工厂', desc: '在厂区建成航材制造工厂，让产线开始产出箭体部件。', target: 1, reward: { cash: 420, science: 1, rep: 1 } },
  { id: 'build_transport', title: '接通重载转运系统', desc: '建成重载转运系统，把工厂部件送进总装区。', target: 1, reward: { cash: 900, science: 3, rep: 2 } },
  { id: 'build_vab', title: '建成垂直总装大楼', desc: '建成垂直总装大楼，具备完整箭体总装能力。', target: 1, reward: { cash: 2200, science: 8, rep: 5 } },
  { id: 'build_cryo', title: '建成低温推进剂农场', desc: '建成低温农场，为发射台持续供应液氧与液氢。', target: 1, reward: { cash: 3600, science: 14, rep: 8 } },
  { id: 'build_asds', title: '建成海上回收平台', desc: '建成近海回收平台，接住返航的一级助推器。', target: 1, reward: { cash: 7200, science: 22, rep: 12 } },
  { id: 'first_launch', title: '完成首次发射', desc: '在 1 号发射坪完成一次点火发射。', target: 1, reward: { cash: 600, science: 2, rep: 1 } },
  { id: 'first_recovery', title: '完成首次助推器回收', desc: '让一枚一级助推器在海上平台成功着陆。', target: 1, reward: { cash: 2600, science: 8, rep: 6 } },
  { id: 'flight_40km', title: '把有效航程推到 40 公里', desc: '单次飞行到达 40 公里以上高度。', target: 40, reward: { cash: 1800, science: 10, rep: 5 } },
  { id: 'launch_10', title: '累计完成 10 次发射', desc: '让星港累计完成 10 次发射。', target: 10, reward: { cash: 5200, science: 18, rep: 10 } },
  { id: 'contracts_3', title: '完成 3 份商业委托', desc: '按期交付 3 份委托合同。', target: 3, reward: { cash: 4200, science: 12, rep: 8 } },
  { id: 'qualification_3', title: '把资质等级提升到 3 级', desc: '资质等级达到 3 级（轨道承运资质）。', target: 3, reward: { cash: 8600, science: 30, rep: 18 } },
  { id: 'launch_50', title: '累计完成 50 次发射', desc: '让星港累计完成 50 次发射。', target: 50, reward: { cash: 26000, science: 60, rep: 30 } },
];

export interface GoalView {
  def: GoalDef;
  /** 当前进度（未超目标）。 */
  progress: number;
  /** 是否已达成。 */
  done: boolean;
  /** 是否已领取。 */
  claimed: boolean;
  /** 进度文案，例如「3 / 10 次」。 */
  progressText: string;
}

function contractsCompleted(state: GameState): number {
  return state.contracts.filter((c) => c.status === 'completed').length;
}

/** 目标当前进度值（原始单位）。 */
export function goalProgressValue(state: GameState, goal: GoalDef): number {
  switch (goal.id) {
    case 'build_factory': return state.facilities.factory.built ? 1 : 0;
    case 'build_transport': return state.facilities.transport.built ? 1 : 0;
    case 'build_vab': return state.facilities.vab.built ? 1 : 0;
    case 'build_cryo': return state.facilities.cryo.built ? 1 : 0;
    case 'build_asds': return state.facilities.asds.built ? 1 : 0;
    case 'first_launch': return state.launchesTotal;
    case 'first_recovery': return state.flags.recoveriesTotal ?? 0;
    case 'flight_40km': return Math.max(0, state.flags.bestFlightAltitudeKm);
    case 'launch_10': return state.launchesTotal;
    case 'contracts_3': return contractsCompleted(state);
    case 'qualification_3': return state.qualificationLevel;
    case 'launch_50': return state.launchesTotal;
    default: return 0;
  }
}

function progressUnit(goal: GoalDef): string {
  switch (goal.id) {
    case 'flight_40km': return '公里';
    case 'launch_10':
    case 'launch_50':
    case 'first_launch': return '次';
    case 'contracts_3': return '份';
    case 'qualification_3': return '级';
    default: return '';
  }
}

export function goalViews(state: GameState): GoalView[] {
  const claimed = state.flags.claimedGoals ?? [];
  return GOAL_SEQUENCE.map((def) => {
    const raw = goalProgressValue(state, def);
    const progress = Math.min(def.target, Math.max(0, raw));
    const unit = progressUnit(def);
    return {
      def,
      progress,
      done: progress >= def.target,
      claimed: claimed.includes(def.id),
      progressText: unit ? `${progress} / ${def.target} ${unit}` : `${progress} / ${def.target}`,
    };
  });
}

/** 当前应当展示的短期目标：第一条尚未领取的目标。 */
export function currentGoal(state: GameState): GoalView | null {
  const views = goalViews(state);
  for (const v of views) {
    if (!v.claimed) return v;
  }
  return views.length ? views[views.length - 1] : null;
}

export function goalById(state: GameState, id: string): GoalView | null {
  return goalViews(state).find((v) => v.def.id === id) ?? null;
}
