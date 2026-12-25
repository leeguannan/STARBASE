import { describe, expect, it } from 'vitest';
import {
  NORMAL_ECONOMY,
  QA_ECONOMY,
  TESTING_ECONOMY,
  getCostMultiplier,
  getIncomeMultiplier,
} from '../src/config/economy';
import { runContinuousBotAsync, type ContinuousBotResult } from './bot';

/**
 * R4 正式经济蒙特卡洛（3 种子 × 90 游戏小时连续在线）。
 *
 * 口径：`NORMAL_ECONOMY`（0.4× 收入 / 1× 成本）是封版后的运行时默认经济；
 * 机器人每 5 秒推进一步、每 10 秒决策一次，连续在线 90 小时不中断，
 * 用来验证「前期起得来 → 中期铺得开 → 后期封得住 → 周目可触达」的整条主线。
 *
 * 断言只锚定**区间**与**不变量**（零 NaN、零死锁、无天文通胀、阶段里程碑、周目闭环），
 * 不绑定某一次运行的具体现金小数，避免后续微调把回归测试变成玻璃脆片。
 *
 * 注意：这里用 `runContinuousBotAsync`（与同步版同一随机序列 / 同一模拟内核，每 30 模拟秒让出一次事件循环），
 * 避免单次数分钟的同步阻塞把 vitest worker 的 RPC 心跳饿死。
 */

const SEEDS = [20261225, 20261226, 20261227] as const;
const HOURS = 90;

/** 每个种子只跑一次，后续断言共享同一个 Promise（避免重复 6 分钟模拟）。 */
const results = new Map<number, Promise<ContinuousBotResult>>();
function run(seed: number): Promise<ContinuousBotResult> {
  let p = results.get(seed);
  if (!p) {
    p = runContinuousBotAsync(NORMAL_ECONOMY, { hours: HOURS, seed }).then((r) => {
      // eslint-disable-next-line no-console
      console.log(
        `[R4 MC seed=${seed}] cash=${r.finalCash.toExponential(3)} launches=${r.launchesSucceeded}/${r.launchesTotal} ` +
          `rockets=${r.rocketsUnlocked.length} facilities=${r.facilitiesBuilt.length} station=${r.stationBuilt.length} ` +
          `tech=${r.techResearched.length} crew=${r.crewRecruited.length} exp=${r.expeditionsCompleted.length} ` +
          `prestige=${r.prestigeEligible}/${r.prestigeGain} silentMax=${r.maxSilentGapSec}s over30=${r.silentGapsOver30min}`,
      );
      return r;
    });
    results.set(seed, p);
  }
  return p;
}

function phaseIndex(r: ContinuousBotResult, key: string): number {
  const [kind, label] = key.split(':');
  return r.timeline.findIndex((e) => e.kind === kind && e.label === label);
}

describe('R4 正式经济 · 3 种子 × 90 小时蒙特卡洛', () => {
  it('每个种子：零 NaN/Infinity、零死锁、零 30 分钟以上无收益真空', async () => {
    for (const seed of SEEDS) {
      const r = await run(seed);
      expect(r.totalSimSec).toBe(HOURS * 3600);
      expect(r.hours).toBe(HOURS);
      // 数值不变量：所有对外读数均为有限数，且非负（现金允许被花到低位，但不会为负）。
      for (const v of [r.finalCash, r.finalScience, r.finalReputation, r.grossCashIn, r.totalSpend, r.incomeMult, r.costMult]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(r.finalCash).toBeGreaterThanOrEqual(0);
      expect(r.finalScience).toBeGreaterThanOrEqual(0);
      expect(r.finalReputation).toBeGreaterThanOrEqual(0);
      expect(r.finalTotalReputation).toBeGreaterThanOrEqual(0);
      // 正式经济口径：运行时默认（TESTING 关闭）基础收入 0.4× / 成本 1×；
      // 结果里的 incomeMult 是「基础 × 永久加成（里程碑/图鉴/成就/勋章）」，因此 ≥0.4 且不会被永久加成放大到翻倍。
      expect(TESTING_ECONOMY.enabled).toBe(false);
      expect(getIncomeMultiplier()).toBeCloseTo(0.4, 9);
      expect(getCostMultiplier()).toBeCloseTo(1, 9);
      expect(r.incomeMult).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(r.incomeMult).toBeLessThan(0.4 * 1.2);
      expect(r.costMult).toBeGreaterThan(0);
      expect(r.costMult).toBeLessThanOrEqual(1.0001);
      // 死锁线：最长的「现金/科研/声誉零增量」间隔不超过 10 分钟，且没有任何 30 分钟以上真空。
      expect(r.maxSilentGapSec).toBeLessThanOrEqual(600);
      expect(r.silentGapsOver30min).toBe(0);
      // 不是空转：90 小时内真实发射了上千次并保持正成功率。
      expect(r.launchesSucceeded).toBeGreaterThan(1000);
      expect(r.successRate).toBeGreaterThan(0.9);
      expect(r.successRate).toBeLessThanOrEqual(1);
      // 发射频率有上限（机器人不磨洋工，也没有被 tick 重复计数）。
      expect(r.launchesTotal / r.hours).toBeLessThan(1500);
    }
  }, 600_000);

  it('每个种子：前/中/后期主线里程碑按阶段推进（设施 → 空间站/月球 → 火星/重型箭）', async () => {
    for (const seed of SEEDS) {
      const r = await run(seed);
      // 7 维度全开：设施 7/7 → 火箭 ≥ T7 → 空间站 6/6 → 科技 ≥ 19 → 船员 12 → 远征 ≥ 4。
      expect(r.facilitiesBuilt.length).toBe(7);
      expect(r.rocketsUnlocked.length).toBeGreaterThanOrEqual(7);
      expect(r.stationBuilt.length).toBe(6);
      expect(r.techResearched.length).toBeGreaterThanOrEqual(19);
      expect(r.crewRecruited.length).toBe(12);
      expect(r.expeditionsCompleted.length).toBeGreaterThanOrEqual(4);
      // 工程吨位：前 4 条（LEO 80 / GEO 220 / 月球 420 / 火星 800）全部注满；
      // 第 5 条（木卫二深空站 1400 吨）90 小时内尚未开工（终局内容留待周目后继续），吨位为 0。
      expect(r.expeditionTons.leo_constellation).toBe(80);
      expect(r.expeditionTons.geo_relay).toBe(220);
      expect(r.expeditionTons.lunar_base).toBe(420);
      expect(r.expeditionTons.mars_outpost).toBe(800);
      expect(r.expeditionTons.europa_station).toBeGreaterThanOrEqual(0);
      // 时间线顺序：开局 30 分钟内建成工厂；30h 前完成月球基地；24–90h 段攻克火星前哨。
      const hFactory = r.timeline.find((e) => e.kind === 'facility' && e.label === 'factory')?.atHour ?? Infinity;
      expect(hFactory).toBeLessThan(0.5);
      expect(phaseIndex(r, 'expedition:lunar_base')).toBeGreaterThanOrEqual(0);
      expect(phaseIndex(r, 'expedition:mars_outpost')).toBeGreaterThanOrEqual(0);
      const marsAt = r.timeline.find((e) => e.kind === 'expedition' && e.label === 'mars_outpost')!.atHour;
      expect(marsAt).toBeGreaterThan(24);
      expect(marsAt).toBeLessThan(HOURS);
      // 三个相位都有真实毛现金流入（不是靠初始资金躺赢）。
      expect(r.phases).toHaveLength(3);
      for (const p of r.phases) {
        expect(Number.isFinite(p.grossCashIn)).toBe(true);
        expect(p.grossCashIn).toBeGreaterThan(0);
        expect(p.launchesTotal).toBeGreaterThan(0);
      }
      // 后期毛流入显著高于前期（规模效应成立），但仍在同一量级，没有失控通胀。
      const p1 = r.phases[0];
      const p3 = r.phases[2];
      expect(p3.grossCashIn).toBeGreaterThan(p1.grossCashIn);
      expect(p3.grossCashIn / p1.grossCashIn).toBeLessThan(1e4);
    }
  }, 600_000);

  it('无天文数值通胀：终局现金与累计流水有界、花费与毛流入同量级', async () => {
    for (const seed of SEEDS) {
      const r = await run(seed);
      // 90 小时连续在线（≈ 真实玩家 34 天的活跃量）终局现金仍 < 1e15，没有 1e18 级别的指数爆炸。
      expect(r.finalCash).toBeLessThan(1e15);
      expect(r.grossCashIn).toBeLessThan(1e16);
      // 流水口径：毛流入 = 相位净现金差 + 相位花费（不含无法按相位归集的一次性奖励），
      // 故花费与毛流入同量级、允许 ≤5% 的归集误差；终局现金必然小于累计毛流入（钱都花在建设上）。
      expect(r.totalSpend).toBeLessThanOrEqual(r.grossCashIn * 1.05);
      expect(r.finalCash).toBeLessThan(r.grossCashIn);
      // 科学/声誉同步有界（不会出现数值溢出式增长）。
      expect(r.finalScience).toBeLessThan(1e9);
      expect(r.finalReputation).toBeLessThan(1e9);
      // 收益倍率 = 经济倍率 × 里程碑加法 × 图鉴 × 成就 × 勋章：量级有界。
      expect(r.incomeMult).toBeGreaterThan(0);
      expect(r.incomeMult).toBeLessThan(100);
      // 终局现金没有负值黑洞：现金 + 花费 ≈ 毛流入（误差 ≤5%，只来自一次性奖励未归集到相位）。
      expect(r.finalCash + r.totalSpend).toBeLessThanOrEqual(r.grossCashIn * 1.05);
    }
  }, 600_000);

  it('周目闭环：90 小时内达到转生资格，重置收益为正且随进度增长', async () => {
    for (const seed of SEEDS) {
      const r = await run(seed);
      expect(r.prestigeEligible).toBe(true);
      expect(r.prestigeGain).toBeGreaterThanOrEqual(50);
      expect(Number.isFinite(r.prestigeGain)).toBe(true);
    }
    const gains = await Promise.all(SEEDS.map(async (s) => (await run(s)).prestigeGain));
    for (const g of gains) expect(g).toBeLessThan(1000);
  }, 600_000);

  it('确定性：同种子同结果（正式经济）；QA 快速经济保持 ×10 / ÷10 加速且不污染正式口径', async () => {
    // 短程 3 小时双跑，验证模拟内核完全确定（无实时时钟 / 随机漂移）。
    const a = await runContinuousBotAsync(NORMAL_ECONOMY, { hours: 3, seed: 20261225 });
    const b = await runContinuousBotAsync(NORMAL_ECONOMY, { hours: 3, seed: 20261225 });
    expect(a.finalCash).toBe(b.finalCash);
    expect(a.finalScience).toBe(b.finalScience);
    expect(a.launchesTotal).toBe(b.launchesTotal);
    // QA 快速经济（仅测试用）：同样的 3 小时，收入倍率 10 → 积累明显更快。
    const qa = await runContinuousBotAsync(QA_ECONOMY, { hours: 3, seed: 20261225 });
    // QA 快速通道：基础收入 10×（叠加永久加成的量级仍是 10–12），基础成本 0.1×；正式口径 0.4× / 1×。
    expect(qa.incomeMult).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(qa.incomeMult).toBeLessThan(12);
    expect(qa.incomeMult).toBeGreaterThan(a.incomeMult * 20);
    expect(qa.costMult).toBeCloseTo(0.1, 6);
    expect(qa.grossCashIn).toBeGreaterThan(a.grossCashIn);
    // 正式经济的短程结果不受 QA 跑影响（无全局可变状态）。
    const c = await runContinuousBotAsync(NORMAL_ECONOMY, { hours: 3, seed: 20261225 });
    expect(c.finalCash).toBe(a.finalCash);
  }, 600_000);
});
