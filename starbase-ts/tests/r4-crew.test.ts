import { describe, expect, it } from 'vitest';
import { CREW, CREW_ORDER } from '../src/config/crew';
import {
  CREW_CODEX_TIERS,
  CREW_POSTS,
  CREW_POST_BASE_BONUS,
  CREW_POST_IDS,
  CREW_SPECIALTIES,
  CREW_TRAINING_POINTS_DAILY_CAP,
  crewPostDef,
  crewSpecialtyDef,
  type CrewPostId,
} from '../src/config/crewPosts';
import {
  autoAssignPosts,
  canTrainSpecialty,
  codexBonus,
  codexTier,
  crewPostBonus,
  postEffectKeys,
  postUnlocked,
  specialtyProgress,
  specialtyTotalCost,
  specialtyUpgradeCost,
  type CrewCandidate,
  type PostUnlockFlags,
} from '../src/core/crewCore';

const ALL_POST_IDS: CrewPostId[] = ['speed', 'settle', 'manufacture', 'countdown', 'recovery', 'cargo'];

/** 12 名船员的 effectKey（取自真实配置，作为映射覆盖断言的基准）。 */
const ALL_EFFECT_KEYS: string[] = Array.from(new Set(CREW_ORDER.map((id) => CREW[id].effectKey)));

function flags(overrides: Partial<PostUnlockFlags> = {}): PostUnlockFlags {
  return {
    factoryBuilt: false,
    pad1Built: false,
    pad2Built: false,
    asdsBuilt: false,
    vabBuilt: false,
    cryoBuilt: false,
    transportBuilt: false,
    stationCoreBuilt: false,
    ...overrides,
  };
}

const ALL_BUILT = flags({
  factoryBuilt: true,
  pad1Built: true,
  pad2Built: true,
  asdsBuilt: true,
  vabBuilt: true,
  cryoBuilt: true,
  transportBuilt: true,
  stationCoreBuilt: true,
});

function candidate(id: string, overrides: Partial<CrewCandidate> = {}): CrewCandidate {
  return {
    id,
    recruited: true,
    level: 1,
    effectKey: CREW[id]?.effectKey ?? 'unknown',
    ...overrides,
  };
}

/* ================================================================== *
 * 1. 岗位表结构
 * ================================================================== */

describe('CREW_POSTS 基础结构', () => {
  it('CREW_POST_IDS 长度为 6 且包含全部 6 个岗位 id', () => {
    expect(CREW_POST_IDS).toHaveLength(6);
    expect(new Set(CREW_POST_IDS).size).toBe(6);
    for (const id of ALL_POST_IDS) expect(CREW_POST_IDS).toContain(id);
    expect(CREW_POSTS).toHaveLength(6);
  });

  it('岗位元数据完整：中文名 / 英文代号 / 图标 key / 说明 ≤22 字 / 解锁提示', () => {
    const icons = new Set<string>();
    for (const p of CREW_POSTS) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.en.length).toBeGreaterThan(0);
      expect(p.icon.length).toBeGreaterThan(0);
      expect(p.unlockHint.length).toBeGreaterThan(0);
      expect([...p.desc].length).toBeLessThanOrEqual(22);
      expect(p.effectKeys.length).toBeGreaterThan(0);
      icons.add(p.icon);
    }
    expect(icons.size).toBe(6);
  });

  it('crewPostDef 未知 id 返回安全兜底而不抛异常', () => {
    const bad = crewPostDef('nope' as CrewPostId);
    expect(bad).toBeDefined();
    expect(Array.isArray(bad.effectKeys)).toBe(true);
    expect(bad.effectKeys).toHaveLength(0);
  });
});

/* ================================================================== *
 * 2. 12 个 effectKey 全覆盖
 * ================================================================== */

describe('effectKey → 岗位 映射', () => {
  it('12 个 effectKey 全部被至少一个岗位覆盖', () => {
    const covered = new Set<string>();
    for (const p of CREW_POSTS) for (const k of p.effectKeys) covered.add(k);
    for (const key of ALL_EFFECT_KEYS) {
      expect(covered.has(key)).toBe(true);
    }
    expect(ALL_EFFECT_KEYS).toHaveLength(12);
  });

  it('岗位 effectKey 集合恰好等于真实船员 effectKey 集合（无遗漏无多余）', () => {
    const covered = new Set<string>();
    for (const p of CREW_POSTS) for (const k of p.effectKeys) covered.add(k);
    expect([...covered].sort()).toEqual([...ALL_EFFECT_KEYS].sort());
  });

  it('每个岗位至少覆盖 1 个 effectKey，且每个 effectKey 只归属一个岗位（无重复归属）', () => {
    const owner = new Map<string, CrewPostId>();
    for (const p of CREW_POSTS) {
      expect(p.effectKeys.length).toBeGreaterThanOrEqual(1);
      for (const k of p.effectKeys) {
        expect(owner.has(k)).toBe(false);
        owner.set(k, p.id);
      }
    }
    for (const key of ALL_EFFECT_KEYS) expect(owner.has(key)).toBe(true);
  });

  it('每名船员的 effectKey 都能定位到唯一岗位（postEffectKeys 反查一致）', () => {
    for (const id of CREW_ORDER) {
      const key = CREW[id].effectKey;
      const owners = CREW_POST_IDS.filter((pid) => postEffectKeys(pid).includes(key));
      expect(owners).toHaveLength(1);
    }
  });
});

/* ================================================================== *
 * 3. 岗位解锁谓词
 * ================================================================== */

describe('postUnlocked', () => {
  it('制造速度岗位：未建工厂时锁定，工厂 + 总装厂房齐备后解锁', () => {
    expect(postUnlocked('manufacture', flags())).toBe(false);
    expect(postUnlocked('manufacture', flags({ factoryBuilt: true }))).toBe(false);
    expect(postUnlocked('manufacture', flags({ vabBuilt: true }))).toBe(false);
    expect(postUnlocked('manufacture', flags({ factoryBuilt: true, vabBuilt: true }))).toBe(true);
  });

  it('至少 3 组不同设施组合给出不同解锁结果', () => {
    const cases: Array<{ post: CrewPostId; f: PostUnlockFlags; want: boolean }> = [
      { post: 'speed', f: flags({ pad1Built: true }), want: true },
      { post: 'speed', f: flags({ factoryBuilt: true }), want: false },
      { post: 'settle', f: flags({ stationCoreBuilt: true }), want: true },
      { post: 'settle', f: flags({ pad1Built: true }), want: false },
      { post: 'manufacture', f: flags({ factoryBuilt: true, vabBuilt: true }), want: true },
      { post: 'manufacture', f: flags({ factoryBuilt: true }), want: false },
      { post: 'countdown', f: flags({ pad2Built: true }), want: true },
      { post: 'recovery', f: flags({ asdsBuilt: true }), want: true },
      { post: 'recovery', f: flags({ pad1Built: true }), want: false },
      { post: 'cargo', f: flags({ transportBuilt: true, cryoBuilt: true }), want: true },
      { post: 'cargo', f: flags({ transportBuilt: true }), want: false },
    ];
    for (const c of cases) expect(postUnlocked(c.post, c.f)).toBe(c.want);
    expect(new Set(cases.map((c) => c.want)).size).toBe(2);
    expect(cases.filter((c) => c.want).length).toBeGreaterThanOrEqual(3);
    expect(cases.filter((c) => !c.want).length).toBeGreaterThanOrEqual(3);
    expect(new Set(cases.map((c) => c.f && JSON.stringify(c.f))).size).toBeGreaterThanOrEqual(3);
  });

  it('逐岗位：空 flags 全部锁定，全建成全部解锁，货运需转运 + 低温农场', () => {
    for (const id of ALL_POST_IDS) {
      expect(postUnlocked(id, flags())).toBe(false);
      expect(postUnlocked(id, ALL_BUILT)).toBe(true);
    }
    expect(postUnlocked('cargo', flags({ transportBuilt: true }))).toBe(false);
    expect(postUnlocked('cargo', flags({ cryoBuilt: true }))).toBe(false);
    expect(postUnlocked('cargo', flags({ transportBuilt: true, cryoBuilt: true }))).toBe(true);
    expect(postUnlocked('speed', flags({ pad1Built: true }))).toBe(true);
    expect(postUnlocked('settle', flags({ stationCoreBuilt: true }))).toBe(true);
    expect(postUnlocked('countdown', flags({ pad2Built: true }))).toBe(true);
    expect(postUnlocked('recovery', flags({ asdsBuilt: true }))).toBe(true);
  });

  it('未知岗位 id 返回 false，不抛异常', () => {
    expect(postUnlocked('nope' as CrewPostId, ALL_BUILT)).toBe(false);
  });
});

/* ================================================================== *
 * 4. 自动上岗：确定性 + 约束
 * ================================================================== */

describe('autoAssignPosts', () => {
  const mixed: CrewCandidate[] = [
    candidate('lin_zhiyuan', { recruited: false }),
    candidate('su_xinghe', { level: 3 }),
    candidate('gu_qinglan', { recruited: false }),
    candidate('chen_qingyu', { level: 5 }),
    candidate('ye_lan', { level: 2 }),
    candidate('fang_wei', { recruited: false }),
    candidate('zhou_zhu', { level: 4 }),
    candidate('qin_lan', { level: 6 }),
    candidate('wei_tong', { recruited: false }),
    candidate('shen_xing', { level: 1 }),
    candidate('lei_dong', { recruited: false }),
    candidate('bai_yu', { level: 2 }),
  ];

  it('同一输入两次调用结果完全相同（确定性）', () => {
    const a = autoAssignPosts(mixed, ALL_BUILT);
    const b = autoAssignPosts(mixed, ALL_BUILT);
    expect(a).toEqual(b);
    expect(a.assignments).toEqual(b.assignments);
    expect(a.pending).toEqual(b.pending);
  });

  it('每个岗位最多 1 人，且一名船员只占一个岗位', () => {
    const r = autoAssignPosts(mixed, ALL_BUILT);
    const assigned = Object.values(r.assignments).filter((v): v is string => v !== null);
    expect(assigned).toHaveLength(new Set(assigned).size);
  });

  it('未招募船员绝不被分配', () => {
    const r = autoAssignPosts(mixed, ALL_BUILT);
    const assigned = Object.values(r.assignments).filter((v): v is string => v !== null);
    for (const id of CREW_ORDER) {
      if (!CREW[id]) continue;
      const st = mixed.find((m) => m.id === id)!;
      if (!st.recruited) expect(assigned).not.toContain(id);
    }
  });

  it('已招募但无匹配岗位（或岗位未解锁）者进入 pending，pending 按字典序', () => {
    // 只建 1 号发射坪：仅 speed 岗位解锁，其余已招募船员一律待岗
    const r = autoAssignPosts(mixed, flags({ pad1Built: true }));
    expect(r.assignments.speed).toBe('ye_lan'); // loadRate 命中 speed，level 2
    expect(r.assignments.settle).toBeNull();
    expect(r.assignments.manufacture).toBeNull();
    expect(r.assignments.countdown).toBeNull();
    expect(r.assignments.recovery).toBeNull();
    expect(r.assignments.cargo).toBeNull();
    expect(r.pending).toEqual(['bai_yu', 'chen_qingyu', 'qin_lan', 'shen_xing', 'su_xinghe', 'zhou_zhu']);
    expect([...r.pending]).toEqual([...r.pending].sort());
  });

  it('已招募但 effectKey 不命中任何岗位者一定待岗', () => {
    const odd: CrewCandidate[] = [{ id: 'ghost', recruited: true, level: 9, effectKey: 'contractProgress' }];
    const r = autoAssignPosts(odd, ALL_BUILT);
    for (const id of ALL_POST_IDS) expect(r.assignments[id]).toBeNull();
    expect(r.pending).toEqual(['ghost']);
  });

  it('已上岗位的船员与该岗位 effectKey 严格对口', () => {
    const r = autoAssignPosts(mixed, ALL_BUILT);
    for (const pid of ALL_POST_IDS) {
      const cid = r.assignments[pid];
      if (!cid) continue;
      expect(postEffectKeys(pid)).toContain(CREW[cid].effectKey);
    }
  });
});

/* ================================================================== *
 * 5. 自动上岗：亲和度优先
 * ================================================================== */

describe('autoAssignPosts 亲和度优先', () => {
  it('命中岗位 effectKey 的船员优先上岗，不命中的即使等级更高也只能待岗', () => {
    const cands: CrewCandidate[] = [
      { id: 'hit', recruited: true, level: 1, effectKey: 'allRevenue' },
      { id: 'miss', recruited: true, level: 99, effectKey: 'contractProgress' },
    ];
    const r = autoAssignPosts(cands, ALL_BUILT);
    expect(r.assignments.settle).toBe('hit');
    expect(r.pending).toEqual(['miss']);
  });

  it('同岗多候选：等级高者优先', () => {
    const cands: CrewCandidate[] = [
      { id: 'low', recruited: true, level: 2, effectKey: 'allRevenue' },
      { id: 'high', recruited: true, level: 8, effectKey: 'allRevenue' },
    ];
    const r = autoAssignPosts(cands, ALL_BUILT);
    expect(r.assignments.settle).toBe('high');
    expect(r.pending).toEqual(['low']);
  });

  it('同岗同等级：按船员 id 字典序稳定裁决', () => {
    const cands: CrewCandidate[] = [
      { id: 'zulu', recruited: true, level: 4, effectKey: 'allRevenue' },
      { id: 'alpha', recruited: true, level: 4, effectKey: 'allRevenue' },
    ];
    const a = autoAssignPosts(cands, ALL_BUILT);
    expect(a.assignments.settle).toBe('alpha');
    const b = autoAssignPosts([...cands].reverse(), ALL_BUILT);
    expect(b.assignments.settle).toBe('alpha');
  });
});

/* ================================================================== *
 * 6. 专精培养成本递增
 * ================================================================== */

describe('specialtyUpgradeCost', () => {
  it('现金与培训点都随等级严格递增', () => {
    for (const sp of CREW_SPECIALTIES) {
      let prevCash = -1;
      let prevPoints = -1;
      for (let lv = 0; lv < sp.maxLevel; lv++) {
        const c = specialtyUpgradeCost(sp.id, lv);
        expect(c.cash).toBeGreaterThan(prevCash);
        expect(c.points).toBeGreaterThan(prevPoints);
        prevCash = c.cash;
        prevPoints = c.points;
      }
    }
  });

  it('满级后不再产生成本', () => {
    for (const sp of CREW_SPECIALTIES) {
      expect(specialtyUpgradeCost(sp.id, sp.maxLevel)).toEqual({ cash: 0, points: 0 });
      expect(specialtyUpgradeCost(sp.id, sp.maxLevel + 5)).toEqual({ cash: 0, points: 0 });
    }
  });

  it('canTrainSpecialty 同时校验现金与培训点余额', () => {
    const p = specialtyProgress('precision', 0);
    expect(canTrainSpecialty(p, p.nextCash, p.nextPoints)).toBe(true);
    expect(canTrainSpecialty(p, p.nextCash - 1, p.nextPoints)).toBe(false);
    expect(canTrainSpecialty(p, p.nextCash, p.nextPoints - 1)).toBe(false);
    const maxed = specialtyProgress('precision', CREW_SPECIALTIES[0].maxLevel);
    expect(maxed.maxed).toBe(true);
    expect(canTrainSpecialty(maxed, 999999, 999999)).toBe(false);
  });
});

/* ================================================================== *
 * 7. 专精收益递减
 * ================================================================== */

describe('专精收益递减', () => {
  it('gain(level) - gain(level-1) 单调不增（增量递减）', () => {
    for (const sp of CREW_SPECIALTIES) {
      let prevDelta = Number.POSITIVE_INFINITY;
      for (let lv = 1; lv <= sp.maxLevel; lv++) {
        const delta = specialtyProgress(sp.id, lv).gain - specialtyProgress(sp.id, lv - 1).gain;
        expect(delta).toBeGreaterThan(0);
        expect(delta).toBeLessThanOrEqual(prevDelta + 1e-12);
        prevDelta = delta;
      }
    }
  });

  it('gain 单调递增且不超过 baseGain × maxLevel', () => {
    for (const sp of CREW_SPECIALTIES) {
      let prev = -1;
      for (let lv = 0; lv <= sp.maxLevel; lv++) {
        const g = specialtyProgress(sp.id, lv).gain;
        expect(g).toBeGreaterThan(prev);
        expect(g).toBeLessThanOrEqual(sp.baseGain * sp.maxLevel + 1e-12);
        prev = g;
      }
    }
  });
});

/* ================================================================== *
 * 8. 无无限刷点
 * ================================================================== */

describe('无无限刷点', () => {
  it('单日培训点上限是有限正整数', () => {
    expect(Number.isInteger(CREW_TRAINING_POINTS_DAILY_CAP)).toBe(true);
    expect(CREW_TRAINING_POINTS_DAILY_CAP).toBeGreaterThan(0);
    expect(Number.isFinite(CREW_TRAINING_POINTS_DAILY_CAP)).toBe(true);
  });

  it('培养到满级的总培训点消耗 > 单日上限（必须跨日积累）', () => {
    for (const sp of CREW_SPECIALTIES) {
      const total = specialtyTotalCost(sp.id);
      expect(total.points).toBeGreaterThan(CREW_TRAINING_POINTS_DAILY_CAP);
      // 单日发放上限最多支撑的等级数 < maxLevel
      const oneDayLevels = Math.floor(CREW_TRAINING_POINTS_DAILY_CAP / sp.basePoints!);
      expect(oneDayLevels).toBeLessThan(sp.maxLevel);
    }
  });

  it('连续培养 N 次的总收益增幅收敛且不线性爆炸（有界）', () => {
    for (const sp of CREW_SPECIALTIES) {
      // 连续培养：模拟从 0 级一路点满，逐级累计收益
      let cumulative = 0;
      const deltas: number[] = [];
      for (let lv = 1; lv <= sp.maxLevel; lv++) {
        const d = specialtyProgress(sp.id, lv).gain - specialtyProgress(sp.id, lv - 1).gain;
        deltas.push(d);
        cumulative += d;
      }
      // 总增幅有界：不超过 baseGain × 3（Σ n^-exp 在 exp≥1.1 时 < 2.7）
      expect(cumulative).toBeLessThanOrEqual(sp.baseGain * 3);
      expect(cumulative).toBeLessThan(0.1);
      // 不线性爆炸：后半程累计增幅显著小于前半程
      const half = Math.floor(deltas.length / 2);
      const firstHalf = deltas.slice(0, half).reduce((a, b) => a + b, 0);
      const secondHalf = deltas.slice(half).reduce((a, b) => a + b, 0);
      expect(secondHalf).toBeLessThan(firstHalf);
      // 再练 100 次（已满级）收益不再增长
      const before = specialtyProgress(sp.id, sp.maxLevel).gain;
      for (let i = 0; i < 100; i++) {
        expect(specialtyProgress(sp.id, sp.maxLevel).gain).toBeCloseTo(before, 12);
      }
    }
  });

  it('专精等级上限存在且有限', () => {
    for (const sp of CREW_SPECIALTIES) {
      expect(Number.isInteger(sp.maxLevel)).toBe(true);
      expect(sp.maxLevel).toBeGreaterThan(0);
      expect(sp.maxLevel).toBeLessThanOrEqual(20);
      expect(specialtyProgress(sp.id, sp.maxLevel).maxed).toBe(true);
    }
  });
});

/* ================================================================== *
 * 9. 图鉴档位与永久加成
 * ================================================================== */

describe('codexTier / codexBonus', () => {
  it('未满 3 名时倍率为 0', () => {
    for (const n of [0, 1, 2]) {
      const t = codexTier(n);
      expect(t.tier).toBe(0);
      expect(t.mult).toBe(0);
      expect(codexBonus(n)).toBe(0);
      expect(t.next).toBe(3);
    }
  });

  it('集齐 3/6/9/12 名时倍率加法递增', () => {
    const t3 = codexTier(3);
    const t6 = codexTier(6);
    const t9 = codexTier(9);
    const t12 = codexTier(12);
    expect(t3.tier).toBe(1);
    expect(t6.tier).toBe(2);
    expect(t9.tier).toBe(3);
    expect(t12.tier).toBe(4);
    expect(t3.next).toBe(6);
    expect(t6.next).toBe(9);
    expect(t9.next).toBe(12);
    expect(t12.next).toBeNull();
    expect(t3.mult).toBeCloseTo(CREW_CODEX_TIERS[0].mult, 12);
    expect(t6.mult).toBeCloseTo(CREW_CODEX_TIERS[0].mult + CREW_CODEX_TIERS[1].mult, 12);
    expect(t9.mult).toBeCloseTo(CREW_CODEX_TIERS[0].mult + CREW_CODEX_TIERS[1].mult + CREW_CODEX_TIERS[2].mult, 12);
    expect(t12.mult).toBeCloseTo(
      CREW_CODEX_TIERS[0].mult + CREW_CODEX_TIERS[1].mult + CREW_CODEX_TIERS[2].mult + CREW_CODEX_TIERS[3].mult,
      12,
    );
    expect(t3.mult).toBeLessThan(t6.mult);
    expect(t6.mult).toBeLessThan(t9.mult);
    expect(t9.mult).toBeLessThan(t12.mult);
    expect(codexBonus(3)).toBeCloseTo(t3.mult, 12);
    expect(codexBonus(12)).toBeCloseTo(t12.mult, 12);
  });

  it('收集数超过 12 时封顶不再增长', () => {
    const cap = codexTier(12);
    for (const n of [13, 50, 999]) {
      const t = codexTier(n);
      expect(t.tier).toBe(cap.tier);
      expect(t.mult).toBeCloseTo(cap.mult, 12);
      expect(t.next).toBeNull();
    }
  });
});

/* ================================================================== *
 * 10. 非法输入不抛异常
 * ================================================================== */

describe('非法输入的健壮性', () => {
  it('空数组 / null 候选集返回空分配', () => {
    const r = autoAssignPosts([], ALL_BUILT);
    for (const id of ALL_POST_IDS) expect(r.assignments[id]).toBeNull();
    expect(r.pending).toEqual([]);
    const r2 = autoAssignPosts(null as unknown as CrewCandidate[], ALL_BUILT);
    expect(r2.pending).toEqual([]);
  });

  it('负等级 / 超等级被夹紧', () => {
    const p = specialtyProgress('precision', -5);
    expect(p.level).toBe(0);
    expect(p.gain).toBe(0);
    expect(p.maxed).toBe(false);
    const max = CREW_SPECIALTIES.find((s) => s.id === 'precision')!.maxLevel;
    const over = specialtyProgress('precision', max + 100);
    expect(over.level).toBe(max);
    expect(over.maxed).toBe(true);
    expect(over.nextCash).toBe(0);
    expect(over.nextPoints).toBe(0);
  });

  it('未知专精 id 返回安全默认值', () => {
    const d = crewSpecialtyDef('nope' as never);
    expect(d).toBeDefined();
    expect(d.baseGain).toBe(0);
    const p = specialtyProgress('nope' as never, 3);
    expect(p.gain).toBe(0);
    expect(p.maxed).toBe(true);
    expect(specialtyUpgradeCost('nope' as never, 0)).toEqual({ cash: 0, points: 0 });
  });

  it('未知 / 非法图鉴收集数返回 tier 0', () => {
    expect(codexTier(-10).mult).toBe(0);
    expect(codexTier(NaN).mult).toBe(0);
    expect(codexBonus(-1)).toBe(0);
  });

  it('未知船员 / 未招募船员的岗位加成为 0', () => {
    expect(crewPostBonus({ id: 'nobody', recruited: true, level: 3, effectKey: 'allRevenue' }, 'settle')).toBe(0);
    expect(crewPostBonus(candidate('lin_zhiyuan', { recruited: false }), 'settle')).toBe(0);
    expect(crewPostBonus(candidate('lin_zhiyuan', { level: 0 }), 'settle')).toBe(0);
    // 岗位不对口时无加成
    expect(crewPostBonus(candidate('lin_zhiyuan'), 'cargo')).toBe(0);
    // 对口时：baseBonus × level × (1 + CREW_POST_BASE_BONUS)
    expect(crewPostBonus(candidate('lin_zhiyuan', { level: 2 }), 'settle')).toBeCloseTo(
      CREW['lin_zhiyuan'].baseBonus * 2 * (1 + CREW_POST_BASE_BONUS),
      12,
    );
  });

  it('canTrainSpecialty 对非法入参返回 false', () => {
    expect(canTrainSpecialty(null as never, 100, 100)).toBe(false);
    expect(canTrainSpecialty(specialtyProgress('safety', 0), -1, 100)).toBe(false);
  });
});
