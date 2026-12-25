import { describe, expect, it } from 'vitest';
import {
  NORMAL_ECONOMY,
  QA_ECONOMY,
  TESTING_ECONOMY,
  getCostMultiplier,
  getIncomeMultiplier,
  isTestingEconomyActive,
  type TestingEconomyConfig,
} from '../src/config/economy';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKET_ORDER } from '../src/config/rockets';
import { GameSimulation } from '../src/core/GameSimulation';
import { quoteLaunch } from '../src/core/formulas';
import { formatMilestones, runBot, runBotAsync, type BotMilestones } from './bot';

function expectMonotoneNumbers(m: BotMilestones): void {
  for (const group of [m.stageBuiltMin, m.rocketUnlockedMin, m.stationBuiltMin] as Array<Record<string, number | undefined>>) {
    for (const v of Object.values(group)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v!).toBeGreaterThanOrEqual(0);
    }
  }
  expect(m.facilityTrackLevels).toHaveLength(21);
  expect(m.subsystemLevels).toHaveLength(32);
  expect(m.stationLevels).toHaveLength(6);
  expect(m.facilityTrackLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 100)).toBe(true);
  expect(m.subsystemLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 50)).toBe(true);
  expect(m.stationLevels.every((v) => Number.isFinite(v) && v >= 0 && v <= 60)).toBe(true);
  expect(Number.isFinite(m.finalCash) && m.finalCash >= 0).toBe(true);
  expect(Number.isFinite(m.finalScience) && m.finalScience >= 0).toBe(true);
}

describe('STARBASE v3 long-horizon management economy', () => {
  it('normal economy: staged progression over a real 31-day operator calendar, robust late game', async () => {
    const bot = await runBotAsync(NORMAL_ECONOMY, { trace: process.env.BALANCE_TRACE === '1' });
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
    // V3 目标：完整 T8 + 24 科技 + 6 站 + 5 远征落在 21–45 个运营日。
    expect(bot.reachedAtDay).toBeGreaterThanOrEqual(21);
    expect(bot.reachedAtDay).toBeLessThanOrEqual(45);
    expect(bot.reachedAtMin).toBeGreaterThan(120); // 主线通关以活跃分钟计，不是满级长征
    expect(bot.reachedAtMin).toBeLessThanOrEqual(420);

    // 31 天内所有主线系统全部走完
    expect(bot.techResearchedCount).toBe(24);
    expect(bot.crewRecruitedCount).toBe(12);
    expect(bot.techAllMin).not.toBeNull();
    expect(Object.keys(bot.expeditionsCompletedMin)).toHaveLength(5);
    expect(bot.stationAllBuiltMin).not.toBeNull();
    expect(bot.totalRunsSec).toBe(31 * 16 * 60); // 31 天 × 每日 4 段 × 4 分钟主动操作
    expectMonotoneNumbers(bot);

    // 满级长征：真实的高阶消耗曲线，后期仍有可见成长
    expect(bot.maxStationLevel).toBeGreaterThanOrEqual(55);
    expect(bot.maxStationLevel).toBeLessThanOrEqual(60);
    expect(bot.maxedSubsystems).toBe(32);
    expect(bot.maxedFacilityTracks).toBeGreaterThanOrEqual(4);
    expect(Math.min(...bot.facilityTrackLevels)).toBeGreaterThanOrEqual(50);
    expect(bot.stationLevels.every((l) => l >= 25)).toBe(true);
    expect(bot.stationLevels.filter((l) => l >= 30).length).toBeGreaterThanOrEqual(4);
    expect(bot.stationLevels.filter((l) => l >= 50).length).toBeGreaterThanOrEqual(1);
    expect(bot.achievementsClaimed).toBeGreaterThanOrEqual(15);
    expect(bot.achievementsClaimed).toBeLessThanOrEqual(48);
    expect(bot.eventsResolved).toBeGreaterThan(30);
    expect(bot.launchesSucceeded).toBeGreaterThan(300);
  }, 120_000);

  it('testing economy (default QA ×10 / ÷10) accelerates the exact same simulation to under an hour of active time', async () => {
    const testing = await runBotAsync(QA_ECONOMY, { maxDays: 2, activeMinutesPerDay: 120, continuous: true, trace: process.env.BALANCE_TRACE === '1' });
    // eslint-disable-next-line no-console
    console.log('\n[TESTING v3]\n' + formatMilestones(testing, 'TESTING v3'));
    expect(testing.stageBuiltMin.pad2_deep!).toBeLessThan(15);
    expect(testing.rocketUnlockedMin.T8!).toBeLessThan(30);
    expect(testing.stationAllBuiltMin).toBeLessThan(30);
    expect(testing.reachedAtMin).not.toBeNull();
    expect(testing.reachedAtMin!).toBeLessThan(60);
    expect(testing.techResearchedCount).toBe(24);
    expect(testing.crewRecruitedCount).toBe(12);
    expect(testing.maxStationLevel).toBeGreaterThanOrEqual(50);
    expect(testing.maxedSubsystems).toBeGreaterThanOrEqual(12);
    expectMonotoneNumbers(testing);
  }, 120_000);

  it('multiplier switch is real: testing pays 10× and charges 0.1× versus normal economy', () => {
    const normal = GameSimulation.fresh(1735000000000, NORMAL_ECONOMY, 7);
    const testing = GameSimulation.fresh(1735000000000, QA_ECONOMY, 7);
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

  it('Monte Carlo: three deterministic operator seeds all finish the main campaign without deadlock or NaN', async () => {
    const seeds = [20250308, 42, 20261222];
    const results: BotMilestones[] = [];
    for (const seed of seeds) {
      const r = await runBotAsync(NORMAL_ECONOMY, { seed });
      // eslint-disable-next-line no-console
      console.log(`[MC seed=${seed}] reachedDay=${r.reachedAtDay}, T8=${r.rocketUnlockedMin.T8} activeMin, stationMax=${r.maxStationLevel}, maxedFacility=${r.maxedFacilityTracks}/21`);
      expect(r.techResearchedCount).toBe(24);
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
  }, 180_000);
});

/**
 * SB-REVIEW-01 §1.3 P0：QA_ECONOMY 开关必须真正生效。
 * 历史缺陷：getIncomeMultiplier / getCostMultiplier 未判断 cfg.enabled，
 * 导致「把 enabled 改成 false 即可切回正式经济」是假开关，提审后仍按 10x/0.1x 运行。
 */
describe('SB-REVIEW-01 P0：经济总开关 enabled 真正参与判定', () => {
  it('enabled = true 时使用测试倍率（10x 收入 / 0.1x 成本）', () => {
    expect(getIncomeMultiplier(QA_ECONOMY)).toBe(10);
    expect(getCostMultiplier(QA_ECONOMY)).toBe(0.1);
    expect(isTestingEconomyActive(QA_ECONOMY)).toBe(true);
  });

  it('enabled = false 时必须回落正式经济倍率（0.4x 收入 / 1x 成本），而非沿用测试值', () => {
    const off: TestingEconomyConfig = { ...QA_ECONOMY, enabled: false };
    expect(getIncomeMultiplier(off)).toBe(NORMAL_ECONOMY.incomeMultiplier);
    expect(getCostMultiplier(off)).toBe(NORMAL_ECONOMY.costMultiplier);
    expect(getIncomeMultiplier(off)).not.toBe(QA_ECONOMY.incomeMultiplier);
    expect(getCostMultiplier(off)).not.toBe(QA_ECONOMY.costMultiplier);
    expect(isTestingEconomyActive(off)).toBe(false);
  });

  it('NORMAL_ECONOMY 自身解析为正式倍率（长线平衡模拟口径不被开关改写）', () => {
    expect(getIncomeMultiplier(NORMAL_ECONOMY)).toBe(0.4);
    expect(getCostMultiplier(NORMAL_ECONOMY)).toBe(1);
  });

  it('R4 封版：运行时默认开关 TESTING_ECONOMY 已关闭，页面/模拟拿到的是正式倍率', () => {
    expect(TESTING_ECONOMY.enabled).toBe(false);
    expect(isTestingEconomyActive()).toBe(false);
    expect(getIncomeMultiplier()).toBe(NORMAL_ECONOMY.incomeMultiplier);
    expect(getCostMultiplier()).toBe(NORMAL_ECONOMY.costMultiplier);
    // QA 快速通道是独立常量，不污染运行时默认值。
    expect(QA_ECONOMY).not.toBe(TESTING_ECONOMY);
    expect(getIncomeMultiplier(QA_ECONOMY)).toBe(10);
    expect(getCostMultiplier(QA_ECONOMY)).toBe(0.1);
  });

  it('模拟层读到的是「生效倍率」：同一 cfg 只切 enabled 即可改变产出口径', () => {
    const on = { enabled: true, incomeMultiplier: 10, costMultiplier: 0.1 } as TestingEconomyConfig;
    const off = { enabled: false, incomeMultiplier: 10, costMultiplier: 0.1 } as TestingEconomyConfig;
    expect(getIncomeMultiplier(on) / getIncomeMultiplier(off)).toBeCloseTo(10 / 0.4, 6);
    expect(getCostMultiplier(on) / getCostMultiplier(off)).toBeCloseTo(0.1 / 1, 6);
  });
});
