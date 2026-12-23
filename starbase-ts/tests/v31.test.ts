import { describe, expect, it } from 'vitest';
import { TESTING_ECONOMY, NORMAL_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { autoLaunchForecast, quoteLaunch } from '../src/core/formulas';
import { parseSave, serializeSave } from '../src/core/save';
import { WEATHERS, WEATHER_CYCLE } from '../src/config/v3';

const NOW = 1735000000000;
const SEED = 20250308;

function rich(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.setAutoLaunch(false);
  sim.debugGrant({ cash: 2e13, science: 1e9, rep: 1e7 });
  expect(sim.buildStationModule('core').ok).toBe(true);
  return sim;
}

describe('V3.1 offline operations ledger — expected net output, compound reliability, passive baseline', () => {
  it('四相天气等权的净期望逐次计入失败保费/违约金，严格低于只看成功时的毛收益', () => {
    const sim = rich();
    const s = sim.stats();
    const f = autoLaunchForecast(sim.state, s);
    expect(f.rocketId).toBe('T1');
    expect(f.cycleSec).toBeGreaterThan(1.5);
    expect(f.reliability).toBeGreaterThan(0.5);
    expect(f.reliability).toBeLessThanOrEqual(0.985);
    let successOnly = 0;
    for (const id of WEATHER_CYCLE) {
      const w = WEATHERS[id];
      const q = quoteLaunch(sim.state, 'T1', { ...s, weather: { ...w, index: 0, remainingSec: 1 } });
      successOnly += q.reliability * q.net;
    }
    successOnly /= WEATHER_CYCLE.length;
    expect(f.expectedNetCash).toBeLessThan(successOnly);
    expect(f.expectedNetCash).toBeGreaterThan(0);
    expect(f.expectedScience).toBeGreaterThan(0);
    expect(f.launchesForSec(4 * 3600)).toBe(Math.floor(4 * 3600 / f.cycleSec));
    const n = f.launchesForSec(4 * 3600);
    expect(f.compoundSuccessRate(n)).toBeCloseTo(1 - Math.pow(1 - f.reliability, n), 10);
    expect(f.compoundSuccessRate(n)).toBeGreaterThan(f.reliability);
    expect(f.compoundSuccessRate(0)).toBe(0);
  });

  it('下线默认沿用自动发射：到账 = 在轨被动 + 自动次数 × 净期望 × 离线效率，广告翻倍只加一次', () => {
    const sim = rich();
    sim.setAutoLaunch(true);
    expect(sim.buildFacility('factory').ok).toBe(true);
    const s = sim.stats();
    const f = autoLaunchForecast(sim.state, s);
    const cash0 = sim.state.cash;
    const r = sim.applyOfflineRewards(100 * 3600)!;
    const credited = 4 * 3600;
    const n = Math.floor(credited / f.cycleSec);
    const stationCash = Math.floor((s.stationCashPerMin / 60) * credited * s.offlineEfficiency);
    expect(r.capped).toBe(true);
    expect(r.stationCash).toBe(stationCash);
    expect(r.autoLaunchEnabled).toBe(true);
    expect(r.autoRocketId).toBe('T1');
    expect(r.autoLaunches).toBe(n);
    expect(r.autoReliability).toBeCloseTo(f.reliability, 10);
    expect(r.autoCompoundSuccessRate).toBeCloseTo(f.compoundSuccessRate(n), 10);
    expect(r.autoExpectedNetCash).toBeCloseTo(f.expectedNetCash, 6);
    expect(r.autoCash).toBe(Math.round(f.expectedNetCash * n * s.offlineEfficiency));
    expect(r.autoCash).toBeGreaterThan(0);
    expect(r.offlineLaunchesTotal).toBe(n);
    expect(r.offlineLaunchesSucceeded).toBe(Math.round(n * f.reliability));
    expect(r.offlineLaunchesFailed).toBe(n - r.offlineLaunchesSucceeded);
    expect(Number.isInteger(r.offlineLaunchesSucceeded)).toBe(true);
    expect(Number.isInteger(r.offlineLaunchesFailed)).toBe(true);
    expect(r.offlineLaunchesSucceeded + r.offlineLaunchesFailed).toBe(r.offlineLaunchesTotal);
    expect(r.cash).toBe(stationCash + r.autoCash);
    expect(r.cash).toBeGreaterThan(stationCash);
    expect(r.cashPerMin).toBeCloseTo(r.cash / credited * 60, 10);
    expect(r.expectedOnlineCashPerMin).toBeCloseTo(s.stationCashPerMin + f.expectedNetCashPerMin, 6);
    expect(r.expectedOnlineSciencePerMin).toBeGreaterThan(s.stationSciencePerMin);
    expect(sim.state.cash).toBe(cash0 + r.cash);
    const pending = sim.state.pendingOfflineReport!;
    const originalCash = r.cash;
    expect(sim.claimOfflineDouble().ok).toBe(true);
    expect(pending.cash).toBe(originalCash * 2);
    expect(pending.cash).toBe(r.cash);
    expect(pending.cashPerMin).toBeCloseTo(r.cash / credited * 60, 10);
    expect(pending.autoCash).toBe(r.autoCash);
    expect(pending.stationCash).toBe(r.stationCash);
    expect(pending.cashPerMin).toBeCloseTo(originalCash / credited * 120, 8);
    expect(sim.state.cash).toBe(cash0 + originalCash * 2);
    expect(sim.applyOfflineRewards(0)).toBeNull(); // 无时间推进不产出空战报
  });

  it('暂停自动发射只结算空间站被动；在飞任务仍以真实终局优先，不参与离线重复估值', () => {
    const off = rich();
    expect(off.buildFacility('factory').ok).toBe(true);
    const cash0 = off.state.cash;
    const r = off.applyOfflineRewards(4 * 3600)!;
    expect(r.autoCash).toBe(0);
    expect(r.autoLaunches).toBe(0);
    expect(r.autoRocketId).toBeNull();
    expect(r.autoLaunchEnabled).toBe(false);
    expect(r.offlineLaunchesTotal).toBe(0);
    expect(r.offlineLaunchesSucceeded).toBe(0);
    expect(r.offlineLaunchesFailed).toBe(0);
    expect(r.cash).toBe(r.stationCash);
    expect(r.cash).toBeGreaterThan(0);
    expect(off.state.cash).toBe(cash0 + r.cash);
    expect(off.state.launchesTotal).toBe(0);
  });

  it('经营选择改变真实风险回报；更低的可靠度与更高失败成本会降低预计净产值', () => {
    const sim = rich();
    const base = autoLaunchForecast(sim.state, sim.stats());
    expect(sim.setRiskTier(4).ok).toBe(true);
    const risk = autoLaunchForecast(sim.state, sim.stats());
    expect(risk.reliability).toBeLessThan(base.reliability);
    expect(risk.expectedNetCash).not.toBeCloseTo(base.expectedNetCash, 3);
    expect(sim.setProtocol('strict').ok).toBe(true);
    const strict = autoLaunchForecast(sim.state, sim.stats());
    expect(strict.reliability).toBeGreaterThan(risk.reliability);
    sim.setInsuranceEnabled(true);
    const insured = autoLaunchForecast(sim.state, sim.stats());
    expect(insured.expectedNetCash).toBeGreaterThan(risk.expectedNetCash);
  });

  it('离线战报新口径写入存档并完整恢复，不丢自动发射次数/可靠度/净期望', () => {
    const sim = rich();
    sim.setAutoLaunch(true);
    expect(sim.buildFacility('factory').ok).toBe(true);
    const r = sim.applyOfflineRewards(4 * 3600)!;
    const raw = serializeSave(sim.state);
    const parsed = parseSave(raw, NOW + 1000);
    expect(parsed.status).toBe('loaded');
    const q = parsed.state.pendingOfflineReport!;
    expect(q.autoLaunchEnabled).toBe(true);
    expect(q.autoRocketId).toBe(r.autoRocketId!);
    expect(q.autoLaunches).toBe(r.autoLaunches);
    expect(q.autoReliability).toBeCloseTo(r.autoReliability, 8);
    expect(q.autoCompoundSuccessRate).toBeCloseTo(r.autoCompoundSuccessRate, 8);
    expect(q.autoExpectedNetCash).toBeCloseTo(r.autoExpectedNetCash, 4);
    expect(q.autoCash).toBe(r.autoCash);
    expect(q.offlineLaunchesTotal).toBe(r.offlineLaunchesTotal);
    expect(q.offlineLaunchesSucceeded).toBeCloseTo(r.offlineLaunchesSucceeded, 8);
    expect(q.offlineLaunchesFailed).toBeCloseTo(r.offlineLaunchesFailed, 8);
    expect(q.stationCash).toBe(r.stationCash);
    expect(q.expectedOnlineCashPerMin).toBeCloseTo(r.expectedOnlineCashPerMin, 4);
    expect(q.cash).toBe(r.cash);
    expect(q.science).toBe(r.science);
    expect(q.rep).toBe(r.rep);
  });

  it('正式与测试经济都可复算自动净期望；开局正式经济下线为正，两种经济共享同一周期', () => {
    const normal = GameSimulation.fresh(NOW, NORMAL_ECONOMY, SEED);
    const testing = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    normal.completeTutorial(); testing.completeTutorial();
    normal.setAutoLaunch(true); testing.setAutoLaunch(true);
    normal.debugGrant({ cash: 1e8, science: 1e6, rep: 1e5 });
    testing.debugGrant({ cash: 1e8, science: 1e6, rep: 1e5 });
    expect(normal.buildFacility('factory').ok).toBe(true);
    expect(testing.buildFacility('factory').ok).toBe(true);
    const fn = autoLaunchForecast(normal.state, normal.stats());
    const ft = autoLaunchForecast(testing.state, testing.stats());
    // 正式经济 T1 基础发射成本校准为 90，四相位等权下净期望也必须为正。
    expect(fn.expectedNetCash).toBeGreaterThan(0);
    expect(ft.expectedNetCash).toBeGreaterThan(0);
    expect(ft.expectedNetCash).toBeGreaterThan(fn.expectedNetCash);
    expect(fn.cycleSec).toBe(ft.cycleSec);
    const cash0 = normal.state.cash;
    const report = normal.applyOfflineRewards(4 * 3600)!;
    expect(report.autoLaunchEnabled).toBe(true);
    expect(report.offlineLaunchesTotal).toBe(Math.floor(4 * 3600 / fn.cycleSec));
    expect(report.offlineLaunchesSucceeded).toBe(Math.round(report.offlineLaunchesTotal * fn.reliability));
    expect(report.offlineLaunchesFailed).toBe(report.offlineLaunchesTotal - report.offlineLaunchesSucceeded);
    expect(report.autoCash).toBeGreaterThan(0);
    expect(report.cash).toBe(report.autoCash);
    expect(normal.state.cash).toBe(cash0 + report.cash);
  });

  it('只有已建工厂且自动发射开启才计入挂机产线；未建厂或关闭开关均不重复结算', () => {
    const early = GameSimulation.fresh(NOW, NORMAL_ECONOMY, SEED);
    early.completeTutorial();
    expect(early.state.autoLaunch).toBe(true);
    expect(early.state.facilities.factory.built).toBe(false);
    const beforeEarly = early.state.cash;
    const quiet = early.applyOfflineRewards(4 * 3600)!;
    expect(quiet.autoLaunchEnabled).toBe(false);
    expect(quiet.offlineLaunchesTotal).toBe(0);
    expect(quiet.autoCash).toBe(0);
    expect(quiet.cash).toBe(0);
    expect(early.state.cash).toBe(beforeEarly);
    expect(early.state.launchesTotal).toBe(0);

    early.debugGrant({ cash: 1e8, science: 1e6, rep: 1e5 });
    expect(early.buildFacility('factory').ok).toBe(true);
    early.setAutoLaunch(false);
    const paused = early.applyOfflineRewards(4 * 3600)!;
    expect(paused.autoLaunchEnabled).toBe(false);
    expect(paused.offlineLaunchesTotal).toBe(0);
    expect(paused.cash).toBe(0);
    early.setAutoLaunch(true);
    const running = early.applyOfflineRewards(4 * 3600)!;
    expect(running.autoLaunchEnabled).toBe(true);
    expect(running.offlineLaunchesTotal).toBeGreaterThan(0);
    expect(running.autoCash).toBeGreaterThan(0);
  });

  it('正式经济已建航材厂的前中期阶段，四小时离线自动期望净收益同样为正', () => {
    for (const built of [1, 2, 3] as const) {
      const sim = GameSimulation.fresh(NOW, NORMAL_ECONOMY, SEED);
      sim.completeTutorial();
      sim.debugGrant({ cash: 1e8, science: 1e6, rep: 1e5 });
      if (built > 0) expect(sim.buildFacility('factory').ok).toBe(true);
      if (built > 1) expect(sim.buildFacility('transport').ok).toBe(true);
      if (built > 2) expect(sim.buildFacility('vab').ok).toBe(true);
      const before = sim.state.cash;
      const report = sim.applyOfflineRewards(4 * 3600)!;
      expect(report.offlineLaunchesTotal).toBeGreaterThan(0);
      expect(report.offlineLaunchesSucceeded).toBeGreaterThan(report.offlineLaunchesFailed);
      expect(report.autoCash).toBeGreaterThan(0);
      expect(report.cash).toBeGreaterThan(0);
      expect(sim.state.cash).toBe(before + report.cash);
    }
  });
});
