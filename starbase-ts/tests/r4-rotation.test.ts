/**
 * R4 · 常驻轮换引擎 单测（纯逻辑层，零 UI）。
 *
 * 覆盖：UTC+8 切日、7 天签到循环、签到幂等、28 天累计档位、断签宽限、
 * 离线补算幂等、时钟回拨拒绝、补算上限、现金竞速生命周期与确定性、
 * 增益窗口倍率、每日天气映射、脏数据归整。
 */
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ROTATION_STATE,
  ROTATION_CUMULATIVE_DAYS,
  ROTATION_CUMULATIVE_REWARDS,
  ROTATION_GRACE_DAYS,
  ROTATION_RACE_DURATION_SEC,
  ROTATION_RACE_REWARD,
  ROTATION_SIGNIN_CYCLE_DAYS,
  ROTATION_SIGNIN_REWARDS,
  ROTATION_TRAINING_POINTS_PER_DAY,
  ROTATION_WEEKLY_BOOST_DAYS,
  ROTATION_WEEKLY_BOOST_INCOME_MULT,
  ROTATION_WEEKLY_BOOST_SPEED_MULT,
  dailyWeatherId,
  dailyWeatherLabel,
  normalizeRotationState,
  rotationCumulativeProgress,
  rotationCycleDay,
  rotationDayIndex,
  weeklyBoostActive,
} from '../src/config/rotation';
import type { RotationReward, RotationState } from '../src/config/rotation';
import {
  catchUpRotation,
  claimSignIn,
  raceStatus,
  rotationMultipliers,
  rotationState,
  settleRace,
  signInStatus,
  startRace,
} from '../src/core/rotation';

const DAY_MS = 86_400_000;
const EPOCH_MS = Date.UTC(2026, 0, 1);
const TZ_OFFSET_MS = 8 * 3_600_000;

/** epoch 日序号 d 的 UTC+8 正午时间戳。 */
function msOfDay(d: number): number {
  return EPOCH_MS - TZ_OFFSET_MS + d * DAY_MS + 12 * 3_600_000;
}

/** epoch 日序号 d 的 UTC+8 零点时间戳。 */
function midnightOfDay(d: number): number {
  return EPOCH_MS - TZ_OFFSET_MS + d * DAY_MS;
}

/** 一份"干净"的空轮换状态（避免共享默认对象被测试互相影响）。 */
function freshState(): RotationState {
  return normalizeRotationState(DEFAULT_ROTATION_STATE);
}

describe('R4 轮换 · epoch 日序号与 UTC+8 对齐', () => {
  it('跨 UTC+8 零点正确切日', () => {
    expect(rotationDayIndex(midnightOfDay(0))).toBe(0);
    expect(rotationDayIndex(midnightOfDay(0) - 1)).toBe(-1);
    expect(rotationDayIndex(midnightOfDay(3))).toBe(3);
    expect(rotationDayIndex(midnightOfDay(3) - 1)).toBe(2);
    // UTC 2026-01-01T16:00:00Z == UTC+8 2026-01-02 00:00 → 已是第 1 天
    expect(rotationDayIndex(Date.UTC(2026, 0, 1, 16, 0, 0))).toBe(1);
    // UTC 2026-01-01T15:59:59Z == UTC+8 2026-01-01 23:59:59 → 仍是第 0 天
    expect(rotationDayIndex(Date.UTC(2026, 0, 1, 15, 59, 59))).toBe(0);
  });

  it('循环位与累计进度始终落在合法区间', () => {
    for (let d = -5; d <= 40; d += 1) {
      const cycle = rotationCycleDay(d);
      expect(cycle).toBeGreaterThanOrEqual(0);
      expect(cycle).toBeLessThan(ROTATION_SIGNIN_CYCLE_DAYS);
      const cum = rotationCumulativeProgress(d);
      expect(cum).toBeGreaterThanOrEqual(0);
      expect(cum).toBeLessThan(ROTATION_CUMULATIVE_DAYS);
    }
  });
});

describe('R4 轮换 · 7 天签到循环', () => {
  it('连续 7 天依次给出 [0..6]，第 8 天回到 [0]', () => {
    let state = freshState();
    const claimed: RotationReward[] = [];
    for (let d = 0; d < 8; d += 1) {
      const res = claimSignIn(msOfDay(d), state);
      expect(res.ok).toBe(true);
      expect(res.reward).toEqual(ROTATION_SIGNIN_REWARDS[d % ROTATION_SIGNIN_CYCLE_DAYS]);
      claimed.push(res.reward as RotationReward);
      state = res.state;
    }
    expect(claimed[6]).toEqual(ROTATION_SIGNIN_REWARDS[6]);
    expect(claimed[7]).toEqual(ROTATION_SIGNIN_REWARDS[0]);
    expect(state.streak).toBe(8);
    expect(state.totalSignInDays).toBe(8);
    expect(state.lastSignInDay).toBe(7);
  });

  it('每日培训点不超过上限', () => {
    for (const r of ROTATION_SIGNIN_REWARDS) {
      expect(r.trainingPoints).toBeLessThanOrEqual(ROTATION_TRAINING_POINTS_PER_DAY);
    }
  });

  it('同一天重复签到 → 第二次 ok=false 且状态未变（幂等）', () => {
    const first = claimSignIn(msOfDay(0), freshState());
    expect(first.ok).toBe(true);
    const second = claimSignIn(msOfDay(0), first.state);
    expect(second.ok).toBe(false);
    expect(second.reason).toBeTruthy();
    expect(second.state.streak).toBe(first.state.streak);
    expect(second.state.totalSignInDays).toBe(first.state.totalSignInDays);
    expect(second.state.lastProcessedDay).toBe(first.state.lastProcessedDay);
    expect(second.state.lastSignInDay).toBe(first.state.lastSignInDay);
    expect(second.reward).toBeUndefined();
  });

  it('签到状态查询反映可领 / 循环位 / 下一档位', () => {
    const s0 = signInStatus(msOfDay(0), freshState());
    expect(s0.canClaim).toBe(true);
    expect(s0.cycleDay).toBe(0);
    expect(s0.reward).toEqual(ROTATION_SIGNIN_REWARDS[0]);
    expect(s0.cumulativeProgress).toBe(0);
    expect(s0.nextCumulative).toEqual(ROTATION_CUMULATIVE_REWARDS[0]);
    expect(s0.nextCumulativeDays).toBe(7);
    expect(s0.weatherId).toBe(dailyWeatherId(0));
    expect(s0.weatherLabel).toBe(dailyWeatherLabel(0));
    expect(s0.boostActive).toBe(weeklyBoostActive(0));

    let state = freshState();
    for (let d = 0; d < 7; d += 1) state = claimSignIn(msOfDay(d), state).state;
    const s7 = signInStatus(msOfDay(7), state);
    expect(s7.canClaim).toBe(true);
    expect(s7.streak).toBe(7);
    expect(s7.totalDays).toBe(7);
    expect(s7.cumulativeProgress).toBe(7);
    expect(s7.nextCumulative).toEqual(ROTATION_CUMULATIVE_REWARDS[1]);
    expect(s7.nextCumulativeDays).toBe(14);
  });
});

describe('R4 轮换 · 28 天累计档位与断签宽限', () => {
  it('第 7/14/21/28 天各发一次累计奖励', () => {
    let state = freshState();
    const tiers: number[] = [];
    for (let d = 0; d < 28; d += 1) {
      const res = claimSignIn(msOfDay(d), state);
      state = res.state;
      if (res.cumulativeReward) {
        tiers.push(state.cumulativeClaimed);
        expect(res.cumulativeReward).toEqual(ROTATION_CUMULATIVE_REWARDS[tiers.length - 1]);
      }
    }
    expect(tiers).toEqual([1, 2, 3, 4]);
    expect(state.cumulativeClaimed).toBe(4);
  });

  it('累计奖励不重复发（同日再签 + 重复 catchUp 均无奖励）', () => {
    let state = freshState();
    for (let d = 0; d < 28; d += 1) state = claimSignIn(msOfDay(d), state).state;

    const again = claimSignIn(msOfDay(27), state);
    expect(again.ok).toBe(false);
    expect(again.cumulativeReward).toBeUndefined();

    const cu = catchUpRotation(msOfDay(27), state);
    expect(cu.claimedDays).toBe(0);
    expect(cu.rewards.cash).toBe(0);
    expect((cu.cumulativeRewards?.cash ?? 0)).toBe(0);
    expect(cu.state.totalSignInDays).toBe(state.totalSignInDays);
  });

  it('离线补算路径同样按档位发放且不重复', () => {
    const cu = catchUpRotation(msOfDay(28), freshState());
    expect(cu.rejected).toBe(false);
    expect(cu.claimedDays).toBe(ROTATION_CUMULATIVE_DAYS - 1);
    expect(cu.cumulativeTiers).toEqual([1, 2, 3]);
    expect(cu.cumulativeRewards?.cash).toBe(
      ROTATION_CUMULATIVE_REWARDS[0].cash + ROTATION_CUMULATIVE_REWARDS[1].cash + ROTATION_CUMULATIVE_REWARDS[2].cash,
    );
    const cu2 = catchUpRotation(msOfDay(28), cu.state);
    expect(cu2.claimedDays).toBe(0);
    expect((cu2.cumulativeRewards?.cash ?? 0)).toBe(0);
  });

  it('宽限：漏签 1 天仍可签且连续天数 +1', () => {
    let state = claimSignIn(msOfDay(0), freshState()).state;
    expect(state.streak).toBe(1);

    const grace = claimSignIn(msOfDay(2), state); // 漏签第 1 天
    expect(grace.ok).toBe(true);
    expect(grace.state.streak).toBe(2);
    expect(grace.state.brokenStreakCount).toBe(0);
    expect(grace.state.totalSignInDays).toBe(2);

    const inGrace = signInStatus(msOfDay(2), state);
    expect(inGrace.inGrace).toBe(true);
    expect(inGrace.canClaim).toBe(true);
  });

  it('断签 ≥2 天：连续天数归零重新累计，累计总天数不清零', () => {
    let state = claimSignIn(msOfDay(0), freshState()).state;
    state = claimSignIn(msOfDay(2), state).state; // 宽限签到
    const broken = claimSignIn(msOfDay(5), state); // 漏签第 3、4 天
    expect(broken.ok).toBe(true);
    expect(broken.state.streak).toBe(1);
    expect(broken.state.brokenStreakCount).toBe(1);
    expect(broken.state.cumulativeClaimed).toBe(0);
    expect(broken.state.totalSignInDays).toBe(3);
  });
});

describe('R4 轮换 · 离线补算幂等 / 时钟回拨 / 补算上限', () => {
  it('连续两次补算：第二次 claimedDays=0 且奖励不增加', () => {
    const first = catchUpRotation(msOfDay(10), freshState());
    expect(first.rejected).toBe(false);
    expect(first.claimedDays).toBe(10);
    expect(first.rewards.cash).toBeGreaterThan(0);

    const second = catchUpRotation(msOfDay(10), first.state);
    expect(second.claimedDays).toBe(0);
    expect(second.rewards.cash).toBe(0);
    expect(second.state.totalSignInDays).toBe(first.state.totalSignInDays);
    expect(second.state.lastProcessedDay).toBe(first.state.lastProcessedDay);
  });

  it('系统时钟回拨 → rejected=true 且状态不变', () => {
    const s = normalizeRotationState({
      lastProcessedDay: 5,
      lastSignInDay: 5,
      streak: 6,
      totalSignInDays: 6,
      cumulativeClaimed: 0,
      brokenStreakCount: 0,
      dailyWeather: {},
    });
    const back = catchUpRotation(msOfDay(3), s);
    expect(back.rejected).toBe(true);
    expect(back.clockRollback).toBe(true);
    expect(back.claimedDays).toBe(0);
    expect(back.rewards.cash).toBe(0);
    expect(back.state.lastProcessedDay).toBe(5);
    expect(back.state.streak).toBe(6);
    expect(back.state.totalSignInDays).toBe(6);

    const claim = claimSignIn(msOfDay(3), s);
    expect(claim.ok).toBe(false);
    expect(claim.state.lastProcessedDay).toBe(5);
    expect(claim.state.streak).toBe(6);
  });

  it('100 天未登录：补算量受 28 天窗口约束', () => {
    const gap = catchUpRotation(msOfDay(100), freshState());
    expect(gap.rejected).toBe(false);
    expect(gap.claimedDays).toBeLessThanOrEqual(ROTATION_CUMULATIVE_DAYS);
    expect(gap.claimedDays).toBe(ROTATION_CUMULATIVE_DAYS - 1);
    expect(gap.reason).toContain('截断');

    const fullCycle = ROTATION_SIGNIN_REWARDS.reduce((a, r) => a + r.cash, 0);
    expect(gap.rewards.cash).toBeLessThanOrEqual(fullCycle * 4);
    expect(gap.rewards.cash).toBeLessThan(fullCycle * 14); // 若无上限 ≈ 14 个完整循环
    expect(gap.rewards.cash).toBeGreaterThan(0);
  });
});

describe('R4 轮换 · 现金竞速（30 分钟，零联网）', () => {
  const T0 = msOfDay(0) + 3_600_000;

  it('开始后 running=true 且 remainingSec 递减', () => {
    const started = startRace(T0, freshState(), 100_000);
    expect(started.ok).toBe(true);
    expect(started.state.race.endAt).toBe(T0 + ROTATION_RACE_DURATION_SEC * 1000);

    const s1 = raceStatus(T0, started.state, 100_000);
    expect(s1.running).toBe(true);
    expect(s1.remainingSec).toBe(ROTATION_RACE_DURATION_SEC);
    expect(s1.playerCash).toBe(100_000);
    expect(s1.result).toBe('none');
    expect(s1.reward).toBeNull();

    const s2 = raceStatus(T0 + 60_000, started.state, 100_000);
    expect(s2.remainingSec).toBe(ROTATION_RACE_DURATION_SEC - 60);
    expect(s2.remainingSec).toBeLessThan(s1.remainingSec);
    expect(s2.opponentCash).toBeGreaterThanOrEqual(s1.opponentCash);
    expect(s2.delta).toBe(s2.playerCash - s2.opponentCash);
  });

  it('未到时结算被拒；同一时刻只允许一个进行中竞速', () => {
    const started = startRace(T0, freshState(), 100_000);
    const early = settleRace(T0 + 60_000, started.state, 100_000);
    expect(early.ok).toBe(false);
    expect(early.reason).toBeTruthy();

    const dup = startRace(T0 + 1_000, started.state, 100_000);
    expect(dup.ok).toBe(false);
    expect(dup.reason).toBeTruthy();
    expect(dup.state.race.endAt).toBe(started.state.race.endAt);
    expect(dup.state.race.seed).toBe(started.state.race.seed);
  });

  it('到时结算：同一 playerCash 两次结算结果一致，且已结算后幂等', () => {
    const started = startRace(T0, freshState(), 100_000);
    const endAt = started.state.race.endAt;
    const a = settleRace(endAt + 1_000, started.state, 100_000);
    const b = settleRace(endAt + 1_000, started.state, 100_000);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.result).toBe(b.result);
    expect(['win', 'lose']).toContain(a.result);

    const c = settleRace(endAt + 5_000, a.state, 100_000);
    expect(c.ok).toBe(false);
    expect(c.result).toBe(a.result);
    expect(c.state.race.settled).toBe(true);
    expect(c.state.race.result).toBe(a.result);
  });

  it('胜负判定可复现：对手更弱则胜、更强则负', () => {
    const base = {
      lastProcessedDay: -1,
      lastSignInDay: -1,
      streak: 0,
      totalSignInDays: 0,
      cumulativeClaimed: 0,
      brokenStreakCount: 0,
      dailyWeather: {},
    };
    const winState = normalizeRotationState({
      ...base,
      race: {
        endAt: T0 + ROTATION_RACE_DURATION_SEC * 1000,
        startCash: 100_000,
        opponentStartCash: 100_000,
        opponentRate: 0,
        seed: 7,
        result: 'none',
        settled: false,
      },
    });
    const win = settleRace(T0 + ROTATION_RACE_DURATION_SEC * 1000 + 1, winState, 200_000);
    expect(win.ok).toBe(true);
    expect(win.result).toBe('win');
    expect(win.reward).toEqual(ROTATION_RACE_REWARD);

    const loseState = normalizeRotationState({
      ...base,
      race: {
        endAt: T0 + ROTATION_RACE_DURATION_SEC * 1000,
        startCash: 100_000,
        opponentStartCash: 500_000,
        opponentRate: 1_000,
        seed: 7,
        result: 'none',
        settled: false,
      },
    });
    const lose = settleRace(T0 + ROTATION_RACE_DURATION_SEC * 1000 + 1, loseState, 100_000);
    expect(lose.ok).toBe(true);
    expect(lose.result).toBe('lose');
    expect(lose.reward).toBeUndefined();
  });

  it('对手曲线是 seed 的纯函数（无 Math.random）', () => {
    const started = startRace(T0, freshState(), 250_000);
    const p1 = raceStatus(T0 + 300_000, started.state, 0);
    const p2 = raceStatus(T0 + 300_000, started.state, 0);
    expect(p1.opponentCash).toBe(p2.opponentCash);
    const p3 = raceStatus(T0 + 600_000, started.state, 0);
    expect(p3.opponentCash).toBeGreaterThan(p1.opponentCash);
  });
});

describe('R4 轮换 · 增益窗口倍率与每日天气', () => {
  it('窗口内倍率 > 1，窗口外 = 1', () => {
    const state = freshState();
    const inWindow = rotationMultipliers(msOfDay(0), state);
    expect(inWindow.incomeMult).toBeGreaterThan(1);
    expect(inWindow.incomeMult).toBe(ROTATION_WEEKLY_BOOST_INCOME_MULT);
    expect(inWindow.speedMult).toBe(ROTATION_WEEKLY_BOOST_SPEED_MULT);

    const outWindow = rotationMultipliers(msOfDay(ROTATION_WEEKLY_BOOST_DAYS), state);
    expect(outWindow.incomeMult).toBe(1);
    expect(outWindow.speedMult).toBe(1);

    expect(weeklyBoostActive(0)).toBe(true);
    expect(weeklyBoostActive(ROTATION_WEEKLY_BOOST_DAYS - 1)).toBe(true);
    expect(weeklyBoostActive(ROTATION_WEEKLY_BOOST_DAYS)).toBe(false);
  });

  it('连续 28 天天气 id 均属于 4 种合法集合，且标签非空', () => {
    const legal = new Set(['clear', 'jet', 'storm', 'alignment']);
    const seen = new Set<string>();
    for (let d = 0; d < 28; d += 1) {
      const id = dailyWeatherId(d);
      expect(legal.has(id)).toBe(true);
      seen.add(id);
      expect(dailyWeatherLabel(d).length).toBeGreaterThan(0);
    }
    expect(seen.size).toBe(4);
  });

  it('宽限天数为 1 时连续记录判定一致', () => {
    expect(ROTATION_GRACE_DAYS).toBe(1);
    let state = claimSignIn(msOfDay(0), freshState()).state;
    state = claimSignIn(msOfDay(0 + ROTATION_GRACE_DAYS + 1), state).state;
    expect(state.streak).toBe(2);
    expect(state.brokenStreakCount).toBe(0);
  });
});

describe('R4 轮换 · 脏数据归整', () => {
  it('normalizeRotationState 对垃圾输入返回合法默认值且不抛异常', () => {
    const garbage: unknown[] = [undefined, null, 'nonsense', 42, [], { a: 1 }, NaN];
    for (const g of garbage) {
      expect(() => normalizeRotationState(g)).not.toThrow();
      const n = normalizeRotationState(g);
      expect(typeof n.lastProcessedDay).toBe('number');
      expect(Number.isFinite(n.lastProcessedDay)).toBe(true);
      expect(typeof n.streak).toBe('number');
      expect(n.streak).toBeGreaterThanOrEqual(0);
      expect(typeof n.dailyWeather).toBe('object');
      expect(n.race.result === 'none' || n.race.result === 'win' || n.race.result === 'lose').toBe(true);
      expect(n.race.endAt).toBeGreaterThanOrEqual(0);
    }

    const broken = normalizeRotationState({
      lastProcessedDay: 'x',
      lastSignInDay: null,
      streak: NaN,
      totalSignInDays: -5,
      cumulativeClaimed: 99,
      brokenStreakCount: 'nope',
      dailyWeather: 'not-a-map',
      race: 5,
    });
    expect(broken.lastProcessedDay).toBe(DEFAULT_ROTATION_STATE.lastProcessedDay);
    expect(broken.streak).toBe(0);
    expect(broken.totalSignInDays).toBe(0);
    expect(broken.cumulativeClaimed).toBeLessThanOrEqual(4);
    expect(broken.brokenStreakCount).toBe(0);
    expect(broken.dailyWeather).toEqual({});
    expect(broken.race.endAt).toBe(0);
    expect(broken.race.result).toBe('none');

    expect(rotationState('junk')).toEqual(DEFAULT_ROTATION_STATE);
  });

  it('天气缓存只保留合法 weatherId', () => {
    const n = normalizeRotationState({
      dailyWeather: { '0': 'clear', '1': 'bogus', 'x': 'jet', '2': 'storm' },
    });
    expect(n.dailyWeather).toEqual({ '0': 'clear', '2': 'storm' });
  });
});
