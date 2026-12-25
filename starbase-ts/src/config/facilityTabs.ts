import type { FacilityId } from '../core/types';

/**
 * V5 主界面下半屏的设施页签映射：4 个常驻可见页签 + 1 个「更多设施」折叠槽。
 * 7 个设施的全部轨道都被无损承接，老存档的设施等级与建造状态完全沿用。
 */
export type HomeTabId = 'factory' | 'pad1' | 'transport' | 'asds' | 'more';

export interface HomeTabDef {
  id: HomeTabId;
  /** 页签文案（自然完整中文，不使用生造简称）。 */
  label: string;
  /** 该页签承接的设施，顺序即展示顺序。 */
  facilities: FacilityId[];
}

export const HOME_TABS: HomeTabDef[] = [
  { id: 'factory', label: '工厂', facilities: ['factory'] },
  { id: 'pad1', label: '发射台', facilities: ['pad1'] },
  { id: 'transport', label: '货运', facilities: ['transport'] },
  { id: 'asds', label: '回收台', facilities: ['asds'] },
  { id: 'more', label: '更多设施', facilities: ['vab', 'cryo', 'pad2_deep'] },
];

/** 折叠槽内的设施子页签文案。 */
export const MORE_FACILITY_LABEL: Record<string, string> = {
  vab: '垂直总装',
  cryo: '低温农场',
  pad2_deep: '深空发射台',
};

export function homeTabDef(tab: HomeTabId): HomeTabDef {
  const def = HOME_TABS.find((t) => t.id === tab);
  if (!def) throw new Error(`未知设施页签：${tab}`);
  return def;
}

export function homeTabFacilities(tab: HomeTabId): FacilityId[] {
  return homeTabDef(tab).facilities.slice();
}

export function homeTabOfFacility(fid: FacilityId): HomeTabId {
  for (const t of HOME_TABS) {
    if (t.facilities.includes(fid)) return t.id;
  }
  return 'more';
}

/** 全部 7 个设施（去重后按页签顺序），用于映射完整性回归测试。 */
export function allTabFacilities(): FacilityId[] {
  const out: FacilityId[] = [];
  for (const t of HOME_TABS) {
    for (const f of t.facilities) {
      if (!out.includes(f)) out.push(f);
    }
  }
  return out;
}

/**
 * 老存档迁移：进入主界面时默认落在「已经建成的那一个设施」上，
 * 没有任何设施时落在工厂页签（首发阶段的第一件事）。
 */
export function defaultHomeTab(built: Partial<Record<FacilityId, boolean>>): HomeTabId {
  const order: HomeTabId[] = ['factory', 'pad1', 'transport', 'asds', 'more'];
  for (const tab of order) {
    for (const f of homeTabFacilities(tab)) {
      if (built[f]) return tab;
    }
  }
  return 'factory';
}
