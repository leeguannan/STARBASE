/**
 * R2 · 火箭部件（4 部件）单一数据源与老存档平滑迁移。
 *
 * 覆盖：
 * - 4 部件（整流罩 / 尾翼 / 隔热罩 / 主发动机）是唯一数据源，旧的 subsystems 字段彻底消失；
 * - MK1–MK5 阶位映射与每级「+XX KM」航程增量；
 * - 升级后有效航程立即同步（顶栏与研发页读同一函数）；
 * - 4 部件增益真实作用于主动飞行物理；
 * - V5 老存档（subsystems 结构）平滑迁移到 parts，里程碑 km 值继续有效。
 */
import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { ALTITUDE_MILESTONES } from '../src/config/milestones';
import { fnv1a, parseSave, serializeSave } from '../src/core/save';
import { effectiveRangeKm, partRangeKm, partTierIndex, partTierLabel } from '../src/core/formulas';
import { partPhysicsFromLevels } from '../src/core/flight/mission';
import { runAscent } from '../src/core/flight/ascent';
import type { RocketPartLevels } from '../src/core/types';

const NOW = 1735000000000;
const SEED = 20250308;

function freshSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.debugGrant({ cash: 1e12, science: 1e9, rep: 1e7 });
  return sim;
}

describe('R2 · 4 部件单一数据源', () => {
  it('全部 8 支火箭都只暴露 4 部件定义，顺序与需求一致', () => {
    for (const id of ROCKET_ORDER) {
      const parts = ROCKETS[id].parts;
      expect(parts.map((p) => p.id)).toEqual(['fairing', 'fins', 'heatShield', 'engine']);
      expect(parts.map((p) => p.name)).toEqual(['整流罩', '尾翼', '隔热罩', '主发动机']);
      for (const p of parts) {
        expect(p.maxLevel).toBe(50);
        expect(p.kmPerLevel).toBeGreaterThan(0);
        expect(p.baseCost).toBeGreaterThan(0);
      }
    }
  });

  it('存档状态只保留 parts，subsystems 字段彻底移除', () => {
    const sim = freshSim();
    const rocket = sim.state.rockets.T1 as unknown as Record<string, unknown>;
    expect('subsystems' in rocket).toBe(false);
    expect(Object.keys(rocket.parts as object).sort()).toEqual(['engine', 'fairing', 'fins', 'heatShield']);
  });

  it('MK1–MK5 阶位由等级阈值 0/10/20/30/40 决定', () => {
    expect(partTierIndex(0)).toBe(1);
    expect(partTierIndex(9)).toBe(1);
    expect(partTierIndex(10)).toBe(2);
    expect(partTierIndex(20)).toBe(3);
    expect(partTierIndex(30)).toBe(4);
    expect(partTierIndex(40)).toBe(5);
    expect(partTierIndex(50)).toBe(5);
    expect(partTierLabel(25)).toBe('MK3');
  });

  it('升级后有效航程立即同步（顶栏 / 研发页共用同一函数）', () => {
    const sim = freshSim();
    const before = effectiveRangeKm(sim.state, 'T1');
    const engineIdx = ROCKETS.T1.parts.findIndex((p) => p.id === 'engine');
    const kmPerLevel = ROCKETS.T1.parts[engineIdx].kmPerLevel;
    expect(sim.upgradeRocketPart('T1', engineIdx).ok).toBe(true);
    const after = effectiveRangeKm(sim.state, 'T1');
    expect(after).toBeCloseTo(before + kmPerLevel, 5);
    expect(partRangeKm('T1', engineIdx, 1)).toBeCloseTo(kmPerLevel, 5);
  });

  it('4 部件增益真实作用于飞行物理（推力 / 减阻 / 抗热 / 散热）', () => {
    const bare = partPhysicsFromLevels({ engine: 0, fairing: 0, fins: 0, heatShield: 0 });
    const full = partPhysicsFromLevels({ engine: 50, fairing: 50, fins: 50, heatShield: 50 });
    expect(full.thrust).toBeGreaterThan(bare.thrust);
    expect(full.drag).toBeLessThan(bare.drag);
    expect(full.heat).toBeGreaterThan(bare.heat);
    expect(full.cooling).toBeGreaterThan(bare.cooling);

    // 相同初始条件下，升级后的部件组合飞得更高
    const cfgBare = {
      targetKm: 40,
      thrustAccel: 12,
      massFactor: 1,
      fuelSeconds: 60,
      dragCoef: 0.00004,
      heatCoef: 0.02,
      coolCoef: 0.03,
      overheatThreshold: 0.6,
      hardOverheat: 0.95,
      graceSeconds: 3,
      separationKm: 20,
      secondStageBoost: 1.2,
      lowAltProtectKm: 0.5,
      parts: bare,
    };
    const cfgFull = { ...cfgBare, parts: full };
    const hold = (): boolean => true;
    const sBare = runAscent(cfgBare, hold, 120);
    const sFull = runAscent(cfgFull, hold, 120);
    expect(sFull.peakAltM).toBeGreaterThan(sBare.peakAltM);
    expect(Number.isFinite(sFull.peakAltM)).toBe(true);
  });

  it('部件等级 → 物理通道是连续单调的（无跳变）', () => {
    const levels = (n: number): RocketPartLevels => ({ engine: n, fairing: n, fins: n, heatShield: n });
    const prev = partPhysicsFromLevels(levels(0));
    for (const lv of [1, 5, 10, 25, 40, 50]) {
      const cur = partPhysicsFromLevels(levels(lv));
      expect(cur.thrust).toBeGreaterThanOrEqual(prev.thrust);
      expect(cur.drag).toBeLessThanOrEqual(prev.drag);
      expect(cur.heat).toBeGreaterThanOrEqual(prev.heat);
      expect(cur.cooling).toBeGreaterThanOrEqual(prev.cooling);
    }
  });

  it('研发队列：槽位 1 免费，倒计时结束部件升级', () => {
    const sim = freshSim();
    expect(sim.researchQueueStatus().slots).toBe(1);
    const engineIdx = ROCKETS.T1.parts.findIndex((p) => p.id === 'engine');
    const scienceBefore = sim.state.science;
    expect(sim.enqueuePartResearch('T1', engineIdx).ok).toBe(true);
    expect(sim.state.science).toBeLessThan(scienceBefore);
    const q = sim.researchQueueStatus();
    expect(q.jobs).toHaveLength(1);
    expect(q.free).toBe(0);
    // 队列已满 → 拒绝第二个项目
    expect(sim.enqueuePartResearch('T1', engineIdx).ok).toBe(false);
    // 倒计时走完 → 部件 +1
    sim.advance(40, 0.25);
    expect(sim.state.rockets.T1.parts.engine).toBe(1);
    expect(sim.researchQueueStatus().jobs).toHaveLength(0);
  });
});

describe('R2 · 老存档平滑迁移', () => {
  function legacySave(): string {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    const envelope = JSON.parse(serializeSave(sim.state)) as { state: Record<string, unknown> };
    const legacyState = envelope.state;
    legacyState.version = 3;
    // V5 老结构：只有 subsystems（engine / airframe / avionics）
    (legacyState.rockets as Record<string, unknown>).T1 = {
      unlocked: true,
      subsystems: { engine: 7, airframe: 5, avionics: 3 },
      launches: 4,
    };
    const flags = legacyState.flags as Record<string, unknown>;
    flags.claimedMilestones = [40, 80];
    flags.bestFlightAltitudeKm = 85;
    const body = JSON.stringify(legacyState);
    return JSON.stringify({ version: 3, savedAt: NOW, checksum: fnv1a(body), state: legacyState });
  }

  it('subsystems → parts 映射正确，heatShield 从 0 起算', () => {
    const parsed = parseSave(legacySave(), NOW);
    expect(parsed.status).toBe('migrated');
    const t1 = parsed.state.rockets.T1 as unknown as Record<string, unknown>;
    expect('subsystems' in t1).toBe(false);
    expect(t1.parts).toEqual({ engine: 7, fairing: 5, fins: 3, heatShield: 0 });
    expect(t1.launches).toBe(4);
  });

  it('老存档已领取的里程碑 km 值继续有效', () => {
    const parsed = parseSave(legacySave(), NOW);
    expect(parsed.state.flags.claimedMilestones).toEqual([40, 80]);
    for (const km of [40, 80, 140, 220, 360]) {
      expect(ALTITUDE_MILESTONES.some((m) => m.km === km)).toBe(true);
    }
    // 老档已领 40 / 80，下一个待领里程碑是 120
    expect(parsed.state.flags.bestFlightAltitudeKm).toBe(85);
  });

  it('迁移后再存再读，部件等级不丢失', () => {
    const parsed = parseSave(legacySave(), NOW);
    const round = parseSave(serializeSave(parsed.state), NOW);
    expect(round.status).toBe('loaded');
    expect(round.state.rockets.T1.parts).toEqual({ engine: 7, fairing: 5, fins: 3, heatShield: 0 });
  });

  it('新存档写入 parts，老的 subsystems 不再出现', () => {
    const sim = freshSim();
    const engineIdx = ROCKETS.T1.parts.findIndex((p) => p.id === 'engine');
    sim.upgradeRocketPart('T1', engineIdx);
    const raw = serializeSave(sim.state);
    expect(raw).toContain('"parts"');
    expect(raw).not.toContain('"subsystems"');
    const parsed = parseSave(raw, NOW);
    expect(parsed.state.rockets.T1.parts.engine).toBe(1);
  });
});
