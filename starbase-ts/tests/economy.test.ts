import { describe, expect, it } from 'vitest';
import { NORMAL_ECONOMY, TESTING_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { formatMilestones, runBot } from './bot';

describe('long-horizon economy calibration (normal + testing + Monte Carlo)', () => {
  it('normal economy: Stage 4 in 25–45 min, T3/T4 + station core in 3–8 h, full endgame in 30–60+ h', () => {
    const normal = runBot(NORMAL_ECONOMY, { maxHours: 90, policy: 'facilityFirst', trace: process.env.BALANCE_TRACE === '1' });
    // eslint-disable-next-line no-console
    console.log('\n[NORMAL ECONOMY]\n' + formatMilestones(normal));

    const stage4 = normal.stageBuiltMin.cryo;
    expect(stage4).toBeDefined();
    expect(stage4!).toBeGreaterThanOrEqual(25);
    expect(stage4!).toBeLessThanOrEqual(45);

    for (const key of ['T3', 'T4'] as const) {
      const m = normal.rocketUnlockedMin[key];
      expect(m, `${key} unlock`).toBeDefined();
      expect(m!).toBeGreaterThanOrEqual(180);
      expect(m!).toBeLessThanOrEqual(480);
    }
    const core = normal.stationBuiltMin.core;
    expect(core).toBeDefined();
    expect(core!).toBeGreaterThanOrEqual(180);
    expect(core!).toBeLessThanOrEqual(480);

    expect(normal.stageBuiltMin.pad2_deep).toBeDefined();
    expect(normal.rocketUnlockedMin.T6).toBeDefined();
    expect(normal.rocketUnlockedMin.T7).toBeDefined();
    expect(normal.rocketUnlockedMin.T8).toBeDefined();
    expect(normal.stationAllBuiltMin).not.toBeNull();
    expect(normal.expeditionsCompletedMin.europa_station).toBeDefined();
    expect(normal.techAllMin).not.toBeNull();
    expect(normal.crewRecruitedCount).toBe(12);
    expect(normal.reachedAtMin).not.toBeNull();
    const endgameHours = normal.reachedAtMin! / 60;
    expect(endgameHours).toBeGreaterThanOrEqual(30);
    expect(endgameHours).toBeLessThanOrEqual(65);
    expect(Number.isFinite(normal.finalCash)).toBe(true);
    expect(Number.isFinite(normal.finalScience)).toBe(true);
    expect(normal.finalTotalReputation).toBeGreaterThan(0);
    // 防止 10 分钟数值爆炸：开局前 10 分钟不可能把全部内容清空
    expect(normal.techAllMin!).toBeGreaterThan(600);
  });

  it('testing economy (default QA switch ×10 / ÷10) accelerates the exact same simulation to < 1 h', () => {
    const testing = runBot(TESTING_ECONOMY, { maxHours: 4, policy: 'facilityFirst', trace: process.env.BALANCE_TRACE === '1' });
    // eslint-disable-next-line no-console
    console.log('\n[TESTING ECONOMY]\n' + formatMilestones(testing));
    expect(testing.stageBuiltMin.cryo!).toBeLessThan(5);
    expect(testing.stationBuiltMin.core!).toBeLessThan(5);
    expect(testing.rocketUnlockedMin.T8!).toBeLessThan(30);
    expect(testing.reachedAtMin).not.toBeNull();
    expect(testing.reachedAtMin!).toBeLessThan(60);
    expect(testing.reachedAtMin!).toBeGreaterThan(10);
    expect(testing.techResearchedCount).toBe(20);
    expect(testing.crewRecruitedCount).toBe(12);
    expect(Number.isFinite(testing.finalCash)).toBe(true);
  });

  it('multiplier switch is real: testing pays 10× and charges 0.1× versus normal economy', () => {
    const normal = GameSimulation.fresh(1735000000000, NORMAL_ECONOMY, 7);
    const testing = GameSimulation.fresh(1735000000000, TESTING_ECONOMY, 7);
    expect(normal.facilityStatus('factory').cost.cash).toBe(900);
    expect(testing.facilityStatus('factory').cost.cash).toBe(90);
    const nq = normal.stats();
    const tq = testing.stats();
    expect(tq.incomeMult).toBe(10);
    expect(tq.costMult).toBe(0.1);
    const normalRevenue = normal.stats().publicCashPerSec;
    expect(testing.stats().publicCashPerSec).toBeGreaterThan(normalRevenue * 5);
    expect(nq.medalBonus).toBe(1);
  });

  it('Monte Carlo: multiple deterministic seeds finish without deadlock, NaN or > 90 h tails', () => {
    const seeds = [20250308, 42, 20261222];
    const results = [];
    for (const seed of seeds) {
      const r = runBot(NORMAL_ECONOMY, { maxHours: 90, policy: 'facilityFirst', seed });
      // eslint-disable-next-line no-console
      console.log(`[MC seed=${seed}] allDone=${r.reachedAtMin} min, T8=${r.rocketUnlockedMin.T8} min, cash=${Math.round(r.finalCash)}`);
      expect(r.reachedAtMin, `seed ${seed}`).not.toBeNull();
      expect(r.reachedAtMin!).toBeGreaterThanOrEqual(30 * 60);
      expect(r.reachedAtMin!).toBeLessThanOrEqual(90 * 60);
      expect(r.stageBuiltMin.cryo).toBeDefined();
      expect(Number.isFinite(r.finalCash)).toBe(true);
      expect(Number.isFinite(r.finalScience)).toBe(true);
      // 里程碑一旦达成便不会倒退
      expect(r.expeditionsCompletedMin.leo_constellation!).toBeLessThanOrEqual(r.expeditionsCompletedMin.geo_relay!);
      expect(r.expeditionsCompletedMin.geo_relay!).toBeLessThanOrEqual(r.expeditionsCompletedMin.lunar_base!);
      expect(r.expeditionsCompletedMin.lunar_base!).toBeLessThanOrEqual(r.expeditionsCompletedMin.mars_outpost!);
      expect(r.expeditionsCompletedMin.mars_outpost!).toBeLessThanOrEqual(r.expeditionsCompletedMin.europa_station!);
      results.push(r);
    }
    expect(results.every((r) => r.techResearchedCount === 20 && r.crewRecruitedCount === 12)).toBe(true);
  });
});
