import { describe, expect, it } from 'vitest';
import { TECHS, TECH_BRANCH_META, TECH_BRANCH_ORDER, TECH_MAP, getTechsByBranch } from '../src/config/tech';
import { BRANCH_COLORS, BRANCH_NAMES, BRANCH_NAMES_EN } from '../src/config/theme';
import { branchIcon } from '../src/ui/Icons';
import type { TechBranch, TechEffectKey } from '../src/core/types';

/** 允许出现在 effects 里的全部效果键（与 src/core/types.ts 的 TechEffectKey 保持一致）。 */
const ALLOWED_EFFECT_KEYS: TechEffectKey[] = [
  'factoryRate', 'transportRate', 'vabRate', 'cryoRate', 'allRevenue', 't1Revenue', 'liquidRevenue',
  'deepSpaceRevenue', 'payload', 'launchCost', 'fuelUse', 'recoveryChance', 'recoveryTolerance',
  'reuseDiscount', 'refurbSpeed', 'contractReward', 'contractProgress', 'scienceGain', 'repGain',
  'stationIncome', 'offlineCapHours', 'prepRate', 'lunarPayload', 'marsPayload', 'prestigeGain',
  'fuelTankCap', 'stationCoreIncome', 'reliability', 'insuranceDiscount',
];

/** R2 之前的 20 项科技及其分组内串联关系，id 与前置关系都不允许被改造。 */
const LEGACY_TECHS: Record<string, { branch: TechBranch; tier: number; requires: string[] }> = {
  solid_boost: { branch: 'common', tier: 1, requires: [] },
  rp1_lox_cycle: { branch: 'common', tier: 2, requires: ['solid_boost'] },
  methalox_regen: { branch: 'common', tier: 3, requires: ['rp1_lox_cycle'] },
  full_flow_staged: { branch: 'common', tier: 4, requires: ['methalox_regen'] },
  nuclear_thermal: { branch: 'common', tier: 5, requires: ['full_flow_staged'] },
  heavy_transport: { branch: 'factory', tier: 1, requires: [] },
  robot_assembly: { branch: 'factory', tier: 2, requires: ['heavy_transport'] },
  smart_dispatch: { branch: 'factory', tier: 3, requires: ['robot_assembly'] },
  dual_pad_ops: { branch: 'factory', tier: 4, requires: ['smart_dispatch'] },
  autonomous_lighthouse: { branch: 'factory', tier: 5, requires: ['dual_pad_ops'] },
  alloy_airframe: { branch: 'launch', tier: 1, requires: [] },
  grid_fins: { branch: 'launch', tier: 2, requires: ['alloy_airframe'] },
  vertical_recovery: { branch: 'launch', tier: 3, requires: ['grid_fins'] },
  fast_refurb_48h: { branch: 'launch', tier: 4, requires: ['vertical_recovery'] },
  carbon_composite: { branch: 'launch', tier: 5, requires: ['fast_refurb_48h'] },
  rideshare: { branch: 'cargo', tier: 1, requires: [] },
  orbital_cryo_depot: { branch: 'cargo', tier: 2, requires: ['rideshare'] },
  lunar_isru: { branch: 'cargo', tier: 3, requires: ['orbital_cryo_depot'] },
  mars_supply_line: { branch: 'cargo', tier: 4, requires: ['lunar_isru'] },
  deep_energy_array: { branch: 'cargo', tier: 5, requires: ['mars_supply_line'] },
};

const RECOVERY_CHAIN = [
  { id: 'recovery_parachute_rack', tier: 1, requires: [] },
  { id: 'recovery_drag_chute', tier: 2, requires: ['recovery_parachute_rack'] },
  { id: 'recovery_heat_reuse', tier: 3, requires: ['recovery_drag_chute'] },
  { id: 'recovery_catch_ring', tier: 4, requires: ['recovery_heat_reuse'] },
];

describe('R2 机制科技树：5 分组 24 项', () => {
  it('分组顺序与分布为 5/5/5/5/4', () => {
    expect(TECH_BRANCH_ORDER).toEqual(['common', 'factory', 'launch', 'cargo', 'recovery']);
    expect(TECHS).toHaveLength(24);
    const dist = TECH_BRANCH_ORDER.map((b) => getTechsByBranch(b).length);
    expect(dist).toEqual([5, 5, 5, 5, 4]);
    for (const branch of TECH_BRANCH_ORDER) {
      const nodes = getTechsByBranch(branch);
      expect(nodes.map((t) => t.tier)).toEqual(nodes.map((_, i) => i + 1));
    }
  });

  it('原有 20 项科技的 id、分组与前置关系全部保留', () => {
    for (const [id, legacy] of Object.entries(LEGACY_TECHS)) {
      const def = TECH_MAP[id];
      expect(def, `缺少科技 ${id}`).toBeDefined();
      expect(def.branch).toBe(legacy.branch);
      expect(def.tier).toBe(legacy.tier);
      expect(def.requires).toEqual(legacy.requires);
    }
  });

  it('回收分组新增 4 项串联科技，第 1 项可直接研究', () => {
    const nodes = getTechsByBranch('recovery');
    expect(nodes.map((t) => t.id)).toEqual(RECOVERY_CHAIN.map((t) => t.id));
    for (const spec of RECOVERY_CHAIN) {
      const def = TECH_MAP[spec.id];
      expect(def.tier).toBe(spec.tier);
      expect(def.requires).toEqual(spec.requires);
      expect(def.costCash).toBeGreaterThan(0);
      expect(def.costScience).toBeGreaterThan(0);
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.desc.length).toBeGreaterThan(0);
      expect(def.effectText.length).toBeGreaterThan(0);
    }
    // 成本沿链递增
    for (let i = 1; i < RECOVERY_CHAIN.length; i++) {
      expect(TECH_MAP[RECOVERY_CHAIN[i].id].costCash).toBeGreaterThan(TECH_MAP[RECOVERY_CHAIN[i - 1].id].costCash);
    }
  });

  it('所有效果键合法，且每个科技都有效果', () => {
    for (const t of TECHS) {
      const keys = Object.keys(t.effects);
      expect(keys.length).toBeGreaterThan(0);
      for (const k of keys) expect(ALLOWED_EFFECT_KEYS).toContain(k as TechEffectKey);
      for (const v of Object.values(t.effects)) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('分组元信息齐全：中文名、短描述、扁平冷色、可用图标', () => {
    const names = TECH_BRANCH_ORDER.map((b) => TECH_BRANCH_META[b].name);
    expect(names).toEqual(['通用', '工厂', '发射', '货运', '回收']);
    for (const branch of TECH_BRANCH_ORDER) {
      const meta = TECH_BRANCH_META[branch];
      expect(meta.subtitle.length).toBeGreaterThan(0);
      expect(meta.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      // 分组图标必须与 Icons.ts 的分支图标一致，保证同一分组在各处是同一枚图标
      expect(meta.icon).toBe(branchIcon(branch));
    }
    expect(branchIcon('unknown-branch')).toBe('gear');
  });

  it('主题层分支映射同步到 5 分组', () => {
    for (const branch of TECH_BRANCH_ORDER) {
      expect(BRANCH_COLORS[branch]).toBe(TECH_BRANCH_META[branch].color);
      expect(BRANCH_NAMES[branch]).toBe(TECH_BRANCH_META[branch].name);
      expect(BRANCH_NAMES_EN[branch]).toBeTruthy();
    }
    expect(Object.keys(BRANCH_COLORS)).toHaveLength(5);
    expect(Object.keys(BRANCH_NAMES)).toHaveLength(5);
    expect(Object.keys(BRANCH_NAMES_EN)).toHaveLength(5);
    expect(Object.values(BRANCH_NAMES_EN)).toEqual(['GENERAL', 'FACTORY', 'LAUNCH', 'CARGO', 'RECOVERY']);
  });

  it('整棵树在 1e13 现金预算内可全部解锁', () => {
    const totalCash = TECHS.reduce((sum, t) => sum + t.costCash, 0);
    const totalScience = TECHS.reduce((sum, t) => sum + t.costScience, 0);
    expect(totalCash).toBeLessThan(1e13);
    expect(totalScience).toBeLessThan(1e9);
  });
});
