/**
 * R3 · 离线结算最终口径（50% 效率 / 4h 基础上限 / 8–12h 成长区间 / 双领 100% / 幂等 / 时钟跳变保护）。
 *
 * 覆盖：
 * - 基础 50% 效率、4 小时上限（超出部分不计入，capped === true）；
 * - 上限可成长，成长后落在 8–12 小时区间（最低 8、最高 12）；
 * - 激励视频「领取双倍」= 100% 口径（金额翻倍且 doubled === true，重复领取幂等）；
 * - 离线领取全程幂等：同一段离线重复触发不重复发奖；
 * - 系统时钟前跳 > 120s：整段按离线公式结算，绝不产生实时全额产出。
 */
import { describe, expect, it, vi } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { offlineCapHours, offlineCapGrowth, offlineWindow } from '../src/core/offline';

const NOW = 1735000000000;
const SEED = 20250308;

/** 有空间站被动产出、且关闭自动发射（保证离线到账口径可精确断言）。 */
function offlineSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.setAutoLaunch(false);
  sim.debugGrant({ cash: 2e13, science: 1e9, rep: 1e7 });
  expect(sim.buildStationModule('core').ok).toBe(true);
  return sim;
}

describe('R3 · 离线结算最终口径', () => {
  it('基础 50% 效率、4 小时上限：超出部分不计入且 capped === true', () => {
    const sim = offlineSim();
    const s = sim.stats();
    expect(s.offlineEfficiency).toBe(0.5);
    expect(s.offlineCapHours).toBe(4);
    expect(offlineCapHours(sim.state)).toBe(4);

    const report = sim.applyOfflineRewards(100 * 3600)!;
    expect(report).not.toBeNull();
    expect(report.capHours).toBe(4);
    expect(report.creditedSec).toBe(4 * 3600);
    expect(report.capped).toBe(true);
    // 50% 效率：到账 = 站被动产出 × 时长 × 0.5
    expect(report.stationCash).toBe(Math.floor((s.stationCashPerMin / 60) * 4 * 3600 * 0.5));
    expect(report.cash).toBe(report.stationCash);
    expect(report.cashPerMin).toBeLessThan(s.stationCashPerMin);

    // 纯函数口径一致
    const win = offlineWindow(sim.state, 100 * 3600);
    expect(win.capHours).toBe(4);
    expect(win.creditedSec).toBe(4 * 3600);
    expect(win.capped).toBe(true);
    expect(win.efficiency).toBe(0.5);

    // 未触顶时 capped 为 false，且全额计入
    const short = sim.applyOfflineRewards(600)!;
    expect(short.capped).toBe(false);
    expect(short.creditedSec).toBe(600);
  });

  it('离线上限可成长：科技与空间站模块贡献，成长后落在 8–12 小时区间', () => {
    const sim = offlineSim();
    expect(offlineCapGrowth(sim.state).totalHours).toBe(0);
    expect(sim.stats().offlineCapHours).toBe(4);

    // 基础设施科技：smart_dispatch / autonomous_lighthouse / deep_energy_array 各 +4h
    for (const id of ['heavy_transport', 'robot_assembly', 'smart_dispatch']) expect(sim.researchTech(id).ok, id).toBe(true);
    expect(offlineCapGrowth(sim.state).techHours).toBe(4);
    expect(sim.stats().offlineCapHours).toBe(8);

    for (const id of ['dual_pad_ops', 'autonomous_lighthouse']) expect(sim.researchTech(id).ok, id).toBe(true);
    expect(sim.stats().offlineCapHours).toBe(12);

    // 继续叠加也不会突破 12 小时
    for (const id of ['rideshare', 'orbital_cryo_depot', 'lunar_isru', 'mars_supply_line', 'deep_energy_array']) {
      expect(sim.researchTech(id).ok, id).toBe(true);
    }
    expect(offlineCapGrowth(sim.state).techHours).toBe(12);
    expect(sim.stats().offlineCapHours).toBe(12);

    // 空间站模块：核心舱段每满 10 级提供 1 段离线储能（+4h）
    const mod = offlineSim();
    expect(mod.stats().offlineCapHours).toBe(4);
    mod.state.station.core.level = 10;
    mod.invalidate();
    expect(offlineCapGrowth(mod.state).stationHours).toBe(4);
    expect(mod.stats().offlineCapHours).toBe(8);
    mod.state.station.core.level = 20;
    mod.invalidate();
    expect(offlineCapGrowth(mod.state).stationHours).toBe(8);
    expect(mod.stats().offlineCapHours).toBe(12);
    mod.state.station.core.level = 60;
    mod.invalidate();
    expect(mod.stats().offlineCapHours).toBe(12);

    // 任何成长状态都落在 8–12 区间
    for (const level of [10, 20, 30, 40, 50, 60]) {
      const probe = offlineSim();
      probe.state.station.core.level = level;
      probe.invalidate();
      const cap = probe.stats().offlineCapHours;
      expect(cap).toBeGreaterThanOrEqual(8);
      expect(cap).toBeLessThanOrEqual(12);
    }
  });

  it('激励视频领取双倍 = 100% 效率口径，且重复领取幂等', () => {
    const sim = offlineSim();
    const s = sim.stats();
    const report = sim.applyOfflineRewards(3600)!;
    const baseCash = report.cash;
    expect(baseCash).toBe(Math.floor((s.stationCashPerMin / 60) * 3600 * 0.5));

    const cashBeforeDouble = sim.state.cash;
    const dbl = sim.claimOfflineDouble();
    expect(dbl.ok).toBe(true);
    expect(report.doubled).toBe(true);
    expect(report.cash).toBe(baseCash * 2);
    expect(sim.state.cash).toBe(cashBeforeDouble + baseCash);

    // 100% 口径（取整误差 ≤ 1）
    const fullRate = Math.floor((s.stationCashPerMin / 60) * 3600);
    expect(Math.abs(baseCash * 2 - fullRate)).toBeLessThanOrEqual(1);

    // 幂等：再领一次失败且不再发钱
    const again = sim.claimOfflineDouble();
    expect(again.ok).toBe(false);
    expect(sim.state.cash).toBe(cashBeforeDouble + baseCash);
    expect(report.cash).toBe(baseCash * 2);
  });

  it('离线领取全程幂等：同一段离线重复触发不重复发奖', () => {
    const sim = offlineSim();
    sim.state.lastSavedAt = NOW - 3600 * 1000;

    const first = sim.applyLoadOffline(NOW);
    expect(first).not.toBeNull();
    expect(first!.elapsedSec).toBeCloseTo(3600, 0);
    const cashAfterFirst = sim.state.cash;
    expect(sim.state.flags.claimedOfflineUntil).toBe(NOW);

    // 同一段离线再触发：不发奖、不抛错
    const second = sim.applyLoadOffline(NOW);
    expect(second).toBeNull();
    expect(sim.state.cash).toBe(cashAfterFirst);

    // 只结算新增窗口
    const third = sim.applyLoadOffline(NOW + 600 * 1000);
    expect(third).not.toBeNull();
    expect(third!.elapsedSec).toBeCloseTo(600, 0);
    expect(third!.creditedSec).toBe(600);
    expect(sim.state.flags.claimedOfflineUntil).toBe(NOW + 600 * 1000);
  });

  it('系统时钟前跳 > 120 秒：整段按离线公式结算，绝不按实时全额计入', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOW);
      const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
      sim.completeTutorial();
      sim.setAutoLaunch(false);
      sim.debugGrant({ cash: 2e13, science: 1e9, rep: 1e7 });
      expect(sim.buildStationModule('core').ok).toBe(true);

      sim.tick(0.1); // 建立墙钟基准
      const cashBeforeJump = sim.state.cash;

      vi.setSystemTime(NOW + 600 * 1000); // 系统时钟前跳 600 秒
      sim.tick(0.1);

      const s = sim.stats();
      const offlineCash = Math.floor((s.stationCashPerMin / 60) * 600 * 0.5);
      const realTimeCash = Math.floor((s.stationCashPerMin / 60) * 600);
      expect(offlineCash).toBeGreaterThan(0);
      expect(sim.state.cash - cashBeforeJump).toBe(offlineCash);
      // 关键断言：绝不把这段跳变当成实时产出一次性全额计入
      expect(sim.state.cash - cashBeforeJump).not.toBe(realTimeCash);

      const report = sim.state.pendingOfflineReport;
      expect(report).not.toBeNull();
      expect(report!.creditedSec).toBe(600);
      expect(report!.capped).toBe(false);
      expect(report!.cash).toBe(offlineCash);

      // 时间戳校准到当前时刻，并 emit 说明事件
      expect(sim.state.lastTickAt).toBe(NOW + 600 * 1000);
      expect(sim.state.lastSavedAt).toBe(NOW + 600 * 1000);
      expect(sim.events.some((e) => e.text.includes('时钟跳变'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
