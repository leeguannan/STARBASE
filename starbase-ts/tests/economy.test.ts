import { describe, expect, it } from 'vitest';
import { NORMAL_ECONOMY, TESTING_ECONOMY } from '../src/config/economy';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKET_ORDER } from '../src/config/rockets';
import { GameSimulation } from '../src/core/GameSimulation';
import { quoteLaunch } from '../src/core/formulas';
import { formatMilestones, runBot, type BotMilestones } from './bot';

function expectMonotoneNumbers(m: BotMilestones): void {
  for (const group of [m.stageBuiltMin, m.rocketUnlockedMin, m.stationBuiltMin] as Array<Record<string, number | undefined>>) {
    for (const v of Object.values(group)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v!).toBeGreaterThanOrEqual(0);
    }
  }
  expect(m.facilityTrackLevels).toHaveLength(21);
  expect(m.subsystemLevels).toHaveLength(24);
  expect(m.stationLevels).toHaveLength(6);
  expect(m.facilityTrackLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 100)).toBe(true);
  expect(m.subsystemLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 50)).toBe(true);
  expect(m.stationLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 60)).toBe(true);
  expect(Number.isFinite(m.finalCash) && m.finalCash >= 0).toBe(true);
  expect(Number.isFinite(m.finalScience) && m.finalScience >= 0).toBe(true);
}

describe('STARBASE v3 long-horizon management economy', () => {
  it('normal economy: staged progression over a real 31-day operator calendar, robust late game', () => {
    const bot = runBot(NORMAL_ECONOMY, { trace: process.env.BALANCE_TRACE === '1' });
    // eslint-disable-next-line no-console
    console.log('\n[NORMAL v3]\n' + formatMilestones(bot, 'NORMAL v3'));

    // 第一周逐步进入深空：重工业设施不是开局可选
    expect(bot.stageBuiltMin.vab).toBeGreaterThan(0);
    expect(bot.stageBuiltMin.vab!).toBeLessThanOrEqual(20);
    expect(bot.stageBuiltMin.cryo).toBeGreaterThan(0);
    expect(bot.stageBuiltMin.cryo!).toBeLessThanOrEqual(30);
    expect(bot.rocketUnlockedMin.T5!).toBeGreaterThan(0);
    expect(bot.rocketUnlockedMin.T5!).toBeLessThanOrEqual(300);
    // 8 枚火箭全部解锁，T8 在第二周（不是十分钟爆炸）
    expect(ROCKET_ORDER.every((id) => id === 'T1' || bot.rocketUnlockedMin[id] !== undefined)).toBe(true);
    expect(bot.rocketUnlockedMin.T8!).toBeGreaterThan(120);
    expect(bot.rocketUnlockedMin.T8!).toBeLessThanOrEqual(420);
    // V3 目标：完整 T8 + 20 科技 + 6 站 + 5 远征落在 21–45 个运营日。
    expect(bot.reachedAtDay).toBeGreaterThanOrEqual(21);
    expect(bot.reachedAtDay).toBeLessThanOrEqual(45);
    expect(bot.reachedAtMin).toBeGreaterThan(120); // 主线通关以活跃分钟计，不是满级长征
    expect(bot.reachedAtMin).toBeLessThanOrEqual(420);

    // 31 天内所有主线系统全部走完
    expect(bot.techResearchedCount).toBe(20);
    expect(bot.crewRecruitedCount).toBe(12);
    expect(bot.techAllMin).not.toBeNull();
    expect(Object.keys(bot.expeditionsCompletedMin)).toHaveLength(5);
    expect(bot.stationAllBuiltMin).not.toBeNull();
    expect(bot.totalRunsSec).toBe(31 * 16 * 60); // 31 天 × 每日 4 段 × 4 分钟主动操作
    expectMonotoneNumbers(bot);

    // 满级长征：真实的高阶消耗曲线，后期仍有可见成长
    expect(bot.maxStationLevel).toBeGreaterThanOrEqual(55);
    expect(bot.maxStationLevel).toBeLessThanOrEqual(60);
    expect(bot.maxedSubsystems).toBe(24);
    expect(bot.maxedFacilityTracks).toBeGreaterThanOrEqual(4);
    expect(Math.min(...bot.facilityTrackLevels)).toBeGreaterThanOrEqual(50);
    expect(bot.stationLevels.every((l) => l >= 25)).toBe(true);
    expect(bot.stationLevels.filter((l) => l >= 30).length).toBeGreaterThanOrEqual(4);
    expect(bot.stationLevels.filter((l) => l >= 50).length).toBeGreaterThanOrEqual(1);
    expect(bot.achievementsClaimed).toBeGreaterThanOrEqual(15);
    expect(bot.achievementsClaimed).toBeLessThanOrEqual(24);
    expect(bot.eventsResolved).toBeGreaterThan(30);
    expect(bot.launchesSucceeded).toBeGreaterThan(300);
  });

  it('testing economy (default QA ×10 / ÷10) accelerates the exact same simulation to under an hour of active time', () => {
    const testing = runBot(TESTING_ECONOMY, { maxDays: 2, activeMinutesPerDay: 120, continuous: true, trace: process.env.BALANCE_TRACE === '1' });
    // eslint-disable-next-line no-console
    console.log('\n[TESTING v3]\n' + formatMilestones(testing, 'TESTING v3'));
    expect(testing.stageBuiltMin.pad2_deep!).toBeLessThan(15);
    expect(testing.rocketUnlockedMin.T8!).toBeLessThan(30);
    expect(testing.stationAllBuiltMin).toBeLessThan(30);
    expect(testing.reachedAtMin).not.toBeNull();
    expect(testing.reachedAtMin!).toBeLessThan(60);
    expect(testing.techResearchedCount).toBe(20);
    expect(testing.crewRecruitedCount).toBe(12);
    expect(testing.maxStationLevel).toBeGreaterThanOrEqual(50);
    expect(testing.maxedSubsystems).toBeGreaterThanOrEqual(12);
    expectMonotoneNumbers(testing);
  });

  it('multiplier switch is real: testing pays 10× and charges 0.1× versus normal economy', () => {
    const normal = GameSimulation.fresh(1735000000000, NORMAL_ECONOMY, 7);
    const testing = GameSimulation.fresh(1735000000000, TESTING_ECONOMY, 7);
    normal.completeTutorial();
    testing.completeTutorial();
    expect(normal.techResearchStatus('solid_boost').cost.cash).toBeGreaterThan(0);
    expect(normal.techResearchStatus('solid_boost').cost.cash / testing.techResearchStatus('solid_boost').cost.cash).toBeCloseTo(10, 1);
    expect(normal.stats().incomeMult).toBe(0.4);
    expect(testing.stats().incomeMult).toBe(10);
    expect(normal.stats().costMult).toBe(1);
    expect(testing.stats().costMult).toBe(0.1);
    expect(quoteLaunch(testing.state, 'T1', testing.stats()).revenue).toBeGreaterThan(quoteLaunch(normal.state, 'T1', normal.stats()).revenue * 5);
    expect(FACILITY_ORDER).toHaveLength(7);
    expect(FACILITIES.pad2_deep.tracks).toHaveLength(3);
  });

  it('risk, protocol and insurance change real simulation odds and settlement', () => {
    const a = GameSimulation.fresh(1735000000000, NORMAL_ECONOMY, 11);
    a.completeTutorial();
    expect(a.setRiskTier(2).ok).toBe(true);
    expect(a.setProtocol('strict').ok).toBe(true);
    expect(a.setInsuranceEnabled(true).ok).toBe(true);
    expect(a.state.riskTier).toBe(2);
    expect(a.state.insuranceEnabled).toBe(true);
    const base = GameSimulation.fresh(1735000000000, NORMAL_ECONOMY, 11);
    base.completeTutorial();
    const risky = quoteLaunch(a.state, 'T4', a.stats()).reliability;
    const plain = quoteLaunch(base.state, 'T4', base.stats()).reliability;
    expect(risky).toBeGreaterThan(0);
    expect(risky).toBeLessThan(plain);
    expect(a.setRiskTier(9 as never).ok).toBe(false);
    expect(a.setProtocol('reckless' as never).ok).toBe(false);
  });

  it('Monte Carlo: three deterministic operator seeds all finish the main campaign without deadlock or NaN', () => {
    const seeds = [20250308, 42, 20261222];
    const results: BotMilestones[] = [];
    for (const seed of seeds) {
      const r = runBot(NORMAL_ECONOMY, { seed });
      // eslint-disable-next-line no-console
      console.log(`[MC seed=${seed}] reachedDay=${r.reachedAtDay}, T8=${r.rocketUnlockedMin.T8} activeMin, stationMax=${r.maxStationLevel}, maxedFacility=${r.maxedFacilityTracks}/21`);
      expect(r.techResearchedCount).toBe(20);
      expect(r.crewRecruitedCount).toBe(12);
      expect(r.rocketUnlockedMin.T8).toBeDefined();
      expect(r.stationAllBuiltMin).toBeDefined();
      expect(Object.keys(r.expeditionsCompletedMin)).toHaveLength(5);
      expect(r.maxStationLevel).toBeGreaterThanOrEqual(50);
      expect(r.maxedSubsystems).toBeGreaterThanOrEqual(12);
      expect(r.achievementsClaimed).toBeGreaterThanOrEqual(12);
      expectMonotoneNumbers(r);
      results.push(r);
    }
    for (const r of results) {
      expect(r.rocketUnlockedMin.T8!).toBeGreaterThan(60);
      expect(r.rocketUnlockedMin.T8!).toBeLessThanOrEqual(480);
      expect(r.reachedAtDay!).toBeGreaterThanOrEqual(21);
      expect(r.reachedAtDay!).toBeLessThanOrEqual(45);
    }
  });
});
