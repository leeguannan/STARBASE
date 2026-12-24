import { describe, expect, it } from 'vitest';
import {
  BALANCE_COST_MODEL,
  BALANCE_FACTORY_UPGRADES,
  BALANCE_OFFLINE,
  BALANCE_PRESTIGE,
  BALANCE_SCALE,
  computeOfflineReward,
  computePrestigeGain,
  computeSocketCost,
  computeTierMoneyMult,
  computeTierPowerMult,
  computeUnitCost,
  computeUpgradeCost,
} from './balance-targets';

/**
 * 自研平衡目标回归断言。
 *
 * 全部使用中性自研命名与自研断言，不引用任何第三方标识符或第三方素材。
 */
describe('自研平衡目标常量', () => {
  it('幂律成本模型参数自洽', () => {
    expect(BALANCE_COST_MODEL.milestoneMultiplier).toBe(1.5);
    expect(BALANCE_COST_MODEL.milestoneEveryLevels).toBe(10);
    expect(BALANCE_COST_MODEL.earlyDiscount).toHaveLength(8);
    expect(BALANCE_COST_MODEL.earlyDiscount[0]).toBe(0.35);
    expect(BALANCE_COST_MODEL.earlyDiscount.every((d) => d > 0 && d <= 1)).toBe(true);
    // 折扣阶梯单调不降
    const discounts = BALANCE_COST_MODEL.earlyDiscount;
    for (let i = 1; i < discounts.length; i++) {
      expect(discounts[i]).toBeGreaterThanOrEqual(discounts[i - 1]);
    }
    expect(BALANCE_COST_MODEL.unitBaseCost * BALANCE_COST_MODEL.unitCostGrowth).toBe(800);
    expect(BALANCE_COST_MODEL.socketBaseCost).toBe(600);
  });

  it('工厂升级表自洽：6 项、基价递增、增长系数 > 1、成本单调递增', () => {
    expect(BALANCE_FACTORY_UPGRADES).toHaveLength(6);
    expect(new Set(BALANCE_FACTORY_UPGRADES.map((u) => u.key)).size).toBe(6);
    for (const upgrade of BALANCE_FACTORY_UPGRADES) {
      expect(upgrade.baseCost).toBeGreaterThan(0);
      expect(upgrade.costGrowth).toBeGreaterThan(1);
      let previous = 0;
      for (let level = 1; level <= 20; level++) {
        const cost = computeUpgradeCost(upgrade.baseCost, upgrade.costGrowth, level, { earlyDiscount: false });
        expect(cost).toBeGreaterThan(previous);
        previous = cost;
      }
    }
    // 基价整体递增（先便宜后昂贵）
    const baseCosts = BALANCE_FACTORY_UPGRADES.map((u) => u.baseCost);
    for (let i = 1; i < baseCosts.length; i++) {
      expect(baseCosts[i]).toBeGreaterThan(baseCosts[i - 1]);
    }
  });

  it('分层缩放表与幂律倍率自洽（乘积口径）', () => {
    expect(BALANCE_SCALE.tiers).toHaveLength(3);
    for (const tier of BALANCE_SCALE.tiers) {
      expect(tier.moneyMult).toBe(computeTierMoneyMult(tier.tier));
      expect(tier.powerMult).toBe(computeTierPowerMult(tier.tier));
    }
    expect(computeTierMoneyMult(1)).toBe(1);
    expect(computeTierMoneyMult(2)).toBe(30);
    expect(computeTierMoneyMult(3)).toBe(900);
    expect(computeTierPowerMult(2)).toBe(10);
    expect(computeTierPowerMult(3)).toBe(100);
    // 缩放乘积：第 3 层 = 第 2 层 × 层级倍率
    expect(BALANCE_SCALE.tiers[2].moneyMult).toBe(BALANCE_SCALE.tiers[1].moneyMult * BALANCE_COST_MODEL.tierMoneyMult);
    expect(BALANCE_SCALE.tiers[2].powerMult).toBe(BALANCE_SCALE.tiers[1].powerMult * BALANCE_COST_MODEL.tierPowerMult);
  });

  it('离线口径自洽：50% 效率、4 h 常规段、超时 2 倍速率、8 h 计入窗口上限', () => {
    expect(BALANCE_OFFLINE.efficiency).toBe(0.5);
    expect(BALANCE_OFFLINE.capHours).toBe(4);
    expect(BALANCE_OFFLINE.overflowRateMultiplier).toBe(2);
    expect(BALANCE_OFFLINE.windowCapHours).toBe(8);
    const perSec = 10;
    // 1 h 离线 = 0.5 h 等效在线
    expect(computeOfflineReward(perSec, 3600)).toBeCloseTo(perSec * 3600 * 0.5, 6);
    // 4 h 离线 = 2 h 等效在线
    expect(computeOfflineReward(perSec, 4 * 3600)).toBeCloseTo(perSec * 2 * 3600, 6);
    // 8 h 离线 = 4 h 常规（50%）+ 4 h 翻倍（100%）= 6 h 等效在线
    expect(computeOfflineReward(perSec, 8 * 3600)).toBeCloseTo(perSec * 6 * 3600, 6);
    // 超过 8 h 不再累计
    expect(computeOfflineReward(perSec, 24 * 3600)).toBeCloseTo(computeOfflineReward(perSec, 8 * 3600), 6);
    // 单调不降
    expect(computeOfflineReward(perSec, 8 * 3600)).toBeGreaterThan(computeOfflineReward(perSec, 4 * 3600));
  });

  it('重置收益口径自洽：低于拐点为 0、达到拐点按系数结算、单调递增', () => {
    expect(BALANCE_PRESTIGE.gainCoefficient).toBe(25);
    expect(BALANCE_PRESTIGE.exponent).toBe(0.25);
    expect(computePrestigeGain(1000, BALANCE_PRESTIGE.thresholdBase - 1)).toBe(0);
    expect(computePrestigeGain(1, BALANCE_PRESTIGE.thresholdBase)).toBe(25);
    expect(computePrestigeGain(10, BALANCE_PRESTIGE.thresholdBase)).toBe(250);
    const low = computePrestigeGain(100, BALANCE_PRESTIGE.thresholdBase);
    const high = computePrestigeGain(100, BALANCE_PRESTIGE.thresholdBase * 4);
    expect(high).toBeGreaterThan(low);
  });
});

describe('自研平衡目标公式复算', () => {
  it('早期折扣：第 1 级 = 基价 × 0.35，第 9 级起折扣归 1', () => {
    const cores = BALANCE_FACTORY_UPGRADES.find((u) => u.key === 'cores')!;
    expect(computeUpgradeCost(cores.baseCost, cores.costGrowth, 1)).toBeCloseTo(6 * 0.35, 6);
    expect(computeUpgradeCost(cores.baseCost, cores.costGrowth, 9)).toBeCloseTo(
      computeUpgradeCost(cores.baseCost, cores.costGrowth, 9, { earlyDiscount: false }),
      6,
    );
  });

  it('里程碑倍率：每 10 级 ×1.5，跨里程碑那级额外乘一次', () => {
    const cores = BALANCE_FACTORY_UPGRADES.find((u) => u.key === 'cores')!;
    const lv9 = computeUpgradeCost(cores.baseCost, cores.costGrowth, 9, { earlyDiscount: false });
    const lv10 = computeUpgradeCost(cores.baseCost, cores.costGrowth, 10, { earlyDiscount: false });
    const lv11 = computeUpgradeCost(cores.baseCost, cores.costGrowth, 11, { earlyDiscount: false });
    const lv20 = computeUpgradeCost(cores.baseCost, cores.costGrowth, 20, { earlyDiscount: false });
    expect(lv10 / lv9).toBeCloseTo(BALANCE_COST_MODEL.milestoneMultiplier * cores.costGrowth, 6);
    expect(lv11 / lv10).toBeCloseTo(cores.costGrowth, 6);
    expect(lv20 / lv10).toBeCloseTo(Math.pow(BALANCE_COST_MODEL.milestoneMultiplier, 1) * Math.pow(cores.costGrowth, 10), 6);
  });

  it('单位与插槽价格：基价 × 增长^(n-1)', () => {
    expect(computeUnitCost(1)).toBe(200);
    expect(computeUnitCost(2)).toBe(800);
    expect(computeUnitCost(3)).toBe(3200);
    expect(computeSocketCost(1)).toBe(600);
    expect(computeSocketCost(2)).toBe(2100);
  });
});
