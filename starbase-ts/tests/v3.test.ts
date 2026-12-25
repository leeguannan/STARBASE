import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { ROCKETS } from '../src/config/rockets';
import { MANAGEMENT_EVENTS, ACHIEVEMENTS, WEATHER_PERIOD_SEC, INSURANCE_PAYOUT_RATE, INSURANCE_PREMIUM_RATE } from '../src/config/v3';
import { quoteLaunch, reliabilityBreakdown, rocketPayloadTons } from '../src/core/formulas';
import { parseSave, serializeSave } from '../src/core/save';
import { nextRandom } from '../src/core/state';
import type { RiskTier, WeatherId } from '../src/core/types';

const NOW = 1735000000000;
const SEED = 20250308;

function richSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.setAutoLaunch(false);
  sim.debugGrant({ cash: 2e13, science: 1e9, rep: 1e7 });
  return sim;
}

/** 在真实整备循环中把 T1 准备好；此阶段不触碰 RNG。 */
function readyT1(sim: GameSimulation): void {
  const slot = sim.state.pipeline.pads.pad1;
  let guard = 0;
  while ((!slot.rocketOnPad || slot.prepProgress < 1 - 1e-9 || slot.fuelLoaded < ROCKETS.T1.fuelNeeded - 1e-6) && guard++ < 3000) sim.tick(0.25);
  expect(slot.rocketOnPad).toBe(true);
  expect(slot.prepProgress).toBeGreaterThanOrEqual(0.999);
  expect(slot.fuelLoaded).toBeGreaterThanOrEqual(ROCKETS.T1.fuelNeeded - 1e-6);
}

/** 寻找一个下一次 nextRandom(state) 落在指定区间的起始 rngState。 */
function rngBefore(predicate: (roll: number) => boolean): number {
  const probe = { rngState: 0 } as { rngState: number };
  for (let s = 1; s < 200000; s++) {
    probe.rngState = s;
    const roll = nextRandom(probe as never);
    if (predicate(roll)) return s;
  }
  throw new Error('no rng seed found');
}

describe('V3 · three-phase launch settlement', () => {
  it('点火只扣成本且飞行中零收入、零合同进度；终局才按可靠度成功结算', () => {
    const sim = richSim();
    sim.setRiskTier(1);
    readyT1(sim);
    const s = sim.stats();
    const q = quoteLaunch(sim.state, 'T1', s);
    expect(q.manualBonus).toBeGreaterThan(0);
    sim.state.rngState = rngBefore((r) => r < Math.min(0.2, q.reliability * 0.5));
    const cash0 = sim.state.cash;
    const sci0 = sim.state.science;
    const rep0 = sim.state.reputation;
    const contracts0 = JSON.stringify(sim.state.contracts);
    const total0 = sim.state.launchesTotal;
    expect(sim.firePad('pad1', true).ok).toBe(true);
    const fl = sim.state.pipeline.pads.pad1.flight!;
    expect(fl.success).toBe(true);
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront, 5);
    expect(sim.state.science).toBe(sci0);
    expect(sim.state.reputation).toBe(rep0);
    expect(sim.state.lastLaunch).toBeNull();
    expect(sim.state.launchesSucceeded).toBe(0);
    expect(JSON.stringify(sim.state.contracts)).toBe(contracts0);
    // 在途阶段：即使已经点火也不产生任何收入或合同推进
    sim.tick(fl.durationSec * 0.5);
    expect(sim.state.lastLaunch).toBeNull();
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront, 5);
    expect(JSON.stringify(sim.state.contracts)).toBe(contracts0);
    sim.tick(fl.durationSec + 0.2);
    const sum = sim.state.lastLaunch!;
    expect(sum.success).toBe(true);
    expect(sum.outcome).toBe('success');
    expect(sum.grossRevenue).toBe(Math.round(q.revenue * (1 + q.manualBonus)));
    expect(sum.manualBonus).toBeGreaterThan(0);
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront + sum.grossRevenue + q.deposit, 5);
    expect(sim.state.science).toBe(sci0 + q.science);
    expect(sim.state.reputation).toBeGreaterThan(rep0);
    expect(sim.state.launchesSucceeded).toBe(1);
    expect(sim.state.launchesTotal).toBe(total0 + 1);
    expect(sim.state.pipeline.pads.pad1.flight).toBeNull();
    expect(sim.state.pipeline.pads.pad1.maintenance).toBeNull();
  });

  it('失败：保险赔 75% 成本、押金不退、违约金实扣、只扣可支配声誉、黑匣子入账并进入检修', () => {
    const sim = richSim();
    sim.setRiskTier(4);
    sim.setInsuranceEnabled(true);
    readyT1(sim);
    const s = sim.stats();
    const q = quoteLaunch(sim.state, 'T1', s);
    expect(q.insured).toBe(true);
    expect(q.insurancePremium).toBeGreaterThan(0);
    expect(q.deposit).toBeGreaterThan(0);
    sim.state.rngState = rngBefore((r) => r > Math.max(0.95, q.reliability + 0.01));
    const cash0 = sim.state.cash;
    const rep0 = sim.state.reputation;
    const totalRep0 = sim.state.totalReputation;
    const sci0 = sim.state.science;
    const qual0 = sim.state.qualificationLevel;
    expect(sim.firePad('pad1', false).ok).toBe(true);
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront, 5);
    expect(sim.state.lastLaunch).toBeNull();
    sim.tick(8);
    const sum = sim.state.lastLaunch!;
    expect(sum.success).toBe(false);
    expect(sum.outcome).toBe('failed');
    expect(sum.failureReason.length).toBeGreaterThan(4);
    const payout = Math.round(q.cost * INSURANCE_PAYOUT_RATE);
    // V3：投保后失败由保险赔 75% 成本，同时免除违约金；押金仍不退。
    const penalty = 0;
    expect(sum.insurancePayout).toBe(payout);
    expect(sum.penalty).toBe(penalty);
    expect(sum.repLoss).toBe(q.repLossOnFailure);
    expect(sum.blackBoxScience).toBe(q.blackBoxScience);
    expect(sum.grossRevenue).toBe(0);
    expect(sum.revenue).toBe(0);
    expect(sum.maintenanceSec).toBeGreaterThanOrEqual(25);
    expect(sum.maintenanceSec).toBeLessThanOrEqual(60);
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront + payout - penalty, 5);
    expect(sim.state.science).toBe(sci0 + q.blackBoxScience);
    expect(sim.state.reputation).toBeCloseTo(rep0 - q.repLossOnFailure, 5);
    expect(sim.state.totalReputation).toBe(totalRep0);
    expect(sim.state.qualificationLevel).toBe(qual0);
    expect(sim.state.launchesFailed).toBe(1);
    expect(sim.state.management.totalFailures).toBe(1);
    expect(sim.state.management.insuredLosses).toBe(1);
    expect(sim.state.management.blackBoxes).toBe(1);
    const maint = sim.state.pipeline.pads.pad1.maintenance!;
    expect(maint).not.toBeNull();
    expect(maint.totalSec).toBe(sum.maintenanceSec);
    expect(maint.rocketId).toBe('T1');
    expect(maint.reason.length).toBeGreaterThan(3);
    // 检修期间不能再次点火；等待结束才恢复工位。
    const remainingBefore = maint.remainingSec;
    sim.tick(2);
    expect(sim.state.pipeline.pads.pad1.maintenance!.remainingSec).toBeLessThan(remainingBefore);
    expect(sim.firePad('pad1').ok).toBe(false);
    sim.advance(maint.totalSec + 0.2, 0.25);
    expect(sim.state.pipeline.pads.pad1.maintenance).toBeNull();
  });

  it('未投保失败没有赔付，仍扣罚金；现金不足时点火由过桥金补足，成功后归还本息', () => {
    const sim = richSim();
    sim.setRiskTier(2);
    sim.setInsuranceEnabled(false);
    readyT1(sim);
    let s = sim.stats();
    let q = quoteLaunch(sim.state, 'T1', s);
    sim.state.rngState = rngBefore((r) => r > 0.98);
    let cash0 = sim.state.cash;
    expect(sim.firePad('pad1').ok).toBe(true);
    sim.tick(8);
    let sum = sim.state.lastLaunch!;
    expect(sum.success).toBe(false);
    expect(sum.insurancePayout).toBe(0);
    expect(sum.penalty).toBe(Math.round(q.cost * 0.6));
    expect(sim.state.cash).toBeCloseTo(cash0 - q.totalUpfront - sum.penalty, 5);
    expect(sim.state.management.insuredLosses).toBe(0);
    sim.tick(70);

    // 新一局：清空可用现金但保留已整备工位，过桥金垫付差额。
    const poor = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED + 9);
    poor.completeTutorial();
    poor.setAutoLaunch(false);
    readyT1(poor);
    poor.state.cash = 1;
    s = poor.stats();
    q = quoteLaunch(poor.state, 'T1', s);
    expect(q.totalUpfront).toBeGreaterThan(1);
    poor.state.rngState = rngBefore((r) => r < 0.2);
    expect(poor.firePad('pad1').ok).toBe(true);
    const loan = q.totalUpfront - 1;
    expect(poor.state.pipeline.pads.pad1.flight!.emergencyLoan).toBe(loan);
    expect(poor.state.cash).toBe(0);
    poor.tick(8);
    sum = poor.state.lastLaunch!;
    expect(sum.success).toBe(true);
    expect(sum.emergencyLoan).toBe(loan);
    const repay = Math.round(loan * 1.05);
    expect(poor.state.cash).toBeCloseTo(sum.grossRevenue + q.deposit - repay, 5);
    expect(sum.netCash).toBe(sum.grossRevenue - q.cost - repay);
  });

  it('成功结算解锁成就；领取才发奖励并永久提高全局产出，重复领取无效', () => {
    const sim = richSim();
    readyT1(sim);
    sim.state.rngState = rngBefore((r) => r < 0.2);
    expect(sim.firePad('pad1').ok).toBe(true);
    sim.tick(8);
    const first = sim.state.achievements.first_success;
    expect(first?.unlocked).toBe(true);
    expect(first?.claimed).toBe(false);
    expect(sim.state.flags.maxReliabilityEver ?? 0).toBeGreaterThan(0.7);
    const cash0 = sim.state.cash;
    const bonus0 = sim.stats().achievementBonus;
    const claimed = sim.claimAchievement('first_success');
    expect(claimed.ok).toBe(true);
    expect(sim.state.achievements.first_success.claimed).toBe(true);
    expect(sim.state.achievements.first_success.claimedAt).toBeDefined();
    expect(sim.state.cash).toBeGreaterThan(cash0);
    expect(sim.stats().achievementBonus).toBeCloseTo(bonus0 + 0.0025, 6);
    expect(sim.claimAchievement('first_success').ok).toBe(false);
    expect(sim.claimAchievement('tech_20').ok).toBe(false);
  });
});

describe('V3 · risk, weather, protocols and insurance transparency', () => {
  it('14 个经营事件每个都有两个真实效果选项；24 个成就奖励均为正', () => {
    expect(MANAGEMENT_EVENTS).toHaveLength(14);
    expect(new Set(MANAGEMENT_EVENTS.map((e) => e.id)).size).toBe(14);
    for (const ev of MANAGEMENT_EVENTS) {
      expect(ev.options).toHaveLength(2);
      for (const o of ev.options) {
        const effect = [o.cashPct, o.cashFlat, o.science, o.rep, o.successBonus, o.revenueMult, o.prepMult, o.costMult].some((v) => v !== undefined);
        expect(effect, `${ev.id}:${o.id}`).toBe(true);
        expect(o.result.length).toBeGreaterThan(3);
      }
    }
    expect(ACHIEVEMENTS).toHaveLength(24);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(24);
    for (const a of ACHIEVEMENTS) expect(a.reward.cash > 0 && a.reward.science > 0 && a.reward.rep > 0).toBe(true);
  });

  it('规程/风险/天气改变可靠度；高危收益倍率、雷暴溢价、深空冲日载重真实进入报价', () => {
    const sim = richSim();
    const rel = () => reliabilityBreakdown(sim.state, 'T1', sim.stats()).total;
    const base = rel();
    expect(sim.setProtocol('fast').ok).toBe(true);
    const fast = rel();
    expect(sim.setProtocol('strict').ok).toBe(true);
    const strict = rel();
    expect(fast).toBeLessThan(base);
    expect(strict).toBeGreaterThan(base);
    expect(sim.setProtocol('standard').ok).toBe(true);
    sim.setRiskTier(0);
    const rev0 = quoteLaunch(sim.state, 'T1', sim.stats()).revenue;
    sim.setRiskTier(4);
    const q4 = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(q4.riskRevenueMult).toBe(5.8);
    expect(q4.revenue / rev0).toBeCloseTo(5.8, 1);
    expect(rel()).toBeLessThan(base);
    expect(q4.deposit).toBe(Math.round(q4.cost * 1.5));
    expect(q4.penalty).toBe(Math.round(q4.cost * 1.6));
    expect(q4.manualBonus).toBeGreaterThan(0);

    // 四个天气按周期轮换：晴空、急流、雷暴、冲日
    sim.setRiskTier(0);
    sim.setProtocol('standard');
    sim.state.gameTimeSec = WEATHER_PERIOD_SEC * 0 + 1;
    sim.debugGrant({});
    const clear = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(clear.weatherId).toBe('clear');
    sim.state.gameTimeSec = WEATHER_PERIOD_SEC + 1;
    sim.debugGrant({});
    const jet = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(jet.weatherId).toBe('jet');
    expect(jet.reliability).toBeLessThan(clear.reliability);
    sim.state.gameTimeSec = WEATHER_PERIOD_SEC * 2 + 1;
    sim.debugGrant({});
    const storm = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(storm.weatherId).toBe('storm');
    expect(storm.reliability).toBeLessThan(jet.reliability);
    expect(storm.revenue / clear.revenue).toBeCloseTo(1.55, 1);
    // 冲日：T6 深空箭载重 +20%，T1 不享受深空加成
    sim.state.rockets.T6.unlocked = true;
    sim.state.gameTimeSec = WEATHER_PERIOD_SEC * 3 + 1;
    sim.debugGrant({});
    const alignTons = rocketPayloadTons(sim.state, 'T6', sim.stats());
    sim.state.gameTimeSec = 1;
    sim.debugGrant({});
    const clearTons = rocketPayloadTons(sim.state, 'T6', sim.stats());
    expect(alignTons / clearTons).toBeGreaterThan(1.15);
    sim.state.gameTimeSec = WEATHER_PERIOD_SEC * 3 + 1;
    sim.debugGrant({});
    expect(quoteLaunch(sim.state, 'T1', sim.stats()).weatherId).toBe('alignment');
  });

  it('保险按 15% 保费预付，报价透明列出 75% 赔付与违约金；关闭保险归零', () => {
    const sim = richSim();
    sim.setRiskTier(3);
    sim.setInsuranceEnabled(true);
    const s = sim.stats();
    const q = quoteLaunch(sim.state, 'T1', s);
    expect(q.insurancePremium).toBe(Math.round(q.cost * INSURANCE_PREMIUM_RATE));
    expect(q.insurancePayout).toBe(Math.round(q.cost * INSURANCE_PAYOUT_RATE));
    expect(q.deposit).toBe(Math.round(q.cost * 0.9));
    expect(q.totalUpfront).toBe(q.cost + q.insurancePremium + q.deposit);
    expect(q.insured).toBe(true);
    sim.setInsuranceEnabled(false);
    const off = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(off.insurancePremium).toBe(0);
    expect(off.insurancePayout).toBe(0);
    expect(off.deposit).toBe(Math.round(off.cost * 0.9));
    expect(off.totalUpfront).toBe(off.cost + off.deposit);
    expect(sim.state.management.insuredLosses).toBe(0);
  });

  it('经营事件二选一真实改变资源或留下限次/限时发射修正，可暂缓', () => {
    const sim = richSim();
    const m = sim.state.management;
    const t = sim.state.gameTimeSec;
    m.activeEvent = { id: 'audit_offer', offeredAtSec: t, expiresAtSec: t + 150 };
    const cash0 = sim.state.cash;
    const rel0 = reliabilityBreakdown(sim.state, 'T1', sim.stats()).total;
    const r = sim.resolveManagementEvent('accept');
    expect(r.ok).toBe(true);
    expect(sim.state.cash).toBeCloseTo(cash0 * 0.95, 3);
    expect(m.modifiers).toHaveLength(1);
    expect(m.modifiers[0].successBonus).toBe(0.03);
    expect(m.modifiers[0].launchesLeft).toBe(4);
    expect(reliabilityBreakdown(sim.state, 'T1', sim.stats()).total).toBeGreaterThan(rel0);
    expect(m.eventsResolved).toBe(1);
    expect(m.eventHistory[0].id).toBe('audit_offer');
    expect(m.activeEvent).toBeNull();
    expect(m.nextEventAtSec).toBe(t + 135);
    expect(sim.resolveManagementEvent('accept').ok).toBe(false);

    m.activeEvent = { id: 'engineer_overtime', offeredAtSec: t, expiresAtSec: t + 150 };
    const sci0 = sim.state.science;
    const rep0 = sim.state.reputation;
    expect(sim.resolveManagementEvent('rest').ok).toBe(true);
    expect(sim.state.science).toBe(sci0 + 1);
    expect(m.modifiers[1].untilSec).toBe(t + 300);
    expect(m.modifiers[1].successBonus).toBe(0.02);
    void rep0;

    m.activeEvent = { id: 'storm_warning', offeredAtSec: t, expiresAtSec: t + 150 };
    expect(sim.skipManagementEvent().ok).toBe(true);
    expect(m.activeEvent).toBeNull();
    expect(m.nextEventAtSec).toBe(t + 80);
    m.activeEvent = { id: 'lunar_data', offeredAtSec: t, expiresAtSec: t + 1 };
    sim.state.gameTimeSec = t + 2;
    expect(sim.resolveManagementEvent('open').ok).toBe(false);
  });
});

describe('V3 · 100/50/60 progression, atomic batches and offline', () => {
  it('设施轨 100 级、火箭子系统 50 级、站 60 级；×5/×10/MAX 一次扣款并到达真实上限', () => {
    const sim = richSim();
    expect(sim.buildFacility('factory').ok).toBe(true);
    expect(sim.buildStationModule('core').ok).toBe(true);
    let cash = sim.state.cash;
    const f5 = sim.facilityTrackBatchStatus('factory', 0, 5);
    expect(f5.levels).toBe(5);
    expect(f5.total).toBeGreaterThan(0);
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 5).ok).toBe(true);
    expect(sim.state.facilities.factory.tracks.speed).toBe(5);
    expect(sim.state.cash).toBeCloseTo(cash - f5.total, 4);
    cash = sim.state.cash;
    const f10 = sim.facilityTrackBatchStatus('factory', 0, 10);
    expect(f10.levels).toBe(10);
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 10).ok).toBe(true);
    expect(sim.state.facilities.factory.tracks.speed).toBe(15);
    expect(sim.state.cash).toBeCloseTo(cash - f10.total, 4);
    const fmax = sim.facilityTrackBatchStatus('factory', 0, 'max');
    expect(fmax.levels).toBe(85);
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 'max').ok).toBe(true);
    expect(sim.state.facilities.factory.tracks.speed).toBe(100);
    // 建筑展示等级随最高轨成长但封顶 100，不再出现 Lv.101。
    expect(sim.stats().facilityLevel.factory).toBe(100);
    expect(sim.facilityTrackBatchStatus('factory', 0, 'max').levels).toBe(0);
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 1).ok).toBe(false);

    // R2：部件顺序为 [整流罩, 尾翼, 隔热罩, 主发动机]，按 id 定位主发动机索引
    const engineIdx = ROCKETS.T1.parts.findIndex((p) => p.id === 'engine');
    expect(engineIdx).toBeGreaterThanOrEqual(0);
    const s5 = sim.partBatchUpgradeStatus('T1', engineIdx, 5);
    expect(s5.levels).toBe(5);
    expect(sim.upgradeRocketPartBatch('T1', engineIdx, 5).ok).toBe(true);
    expect(sim.state.rockets.T1.parts.engine).toBe(5);
    const smax = sim.partBatchUpgradeStatus('T1', engineIdx, 'max');
    expect(smax.levels).toBe(45);
    expect(sim.upgradeRocketPartBatch('T1', engineIdx, 'max').ok).toBe(true);
    expect(sim.state.rockets.T1.parts.engine).toBe(50);
    expect(sim.partBatchUpgradeStatus('T1', engineIdx, 5).levels).toBe(0);

    const st5 = sim.stationBatchUpgradeStatus('core', 5);
    expect(st5.levels).toBe(5);
    const cs0 = sim.state.cash; const ss0 = sim.state.science;
    expect(sim.upgradeStationModuleBatch('core', 5).ok).toBe(true);
    expect(sim.state.station.core.level).toBe(6);
    expect(sim.state.cash).toBeCloseTo(cs0 - st5.cash, 4);
    expect(sim.state.science).toBeCloseTo(ss0 - st5.science, 4);
    const stmax = sim.stationBatchUpgradeStatus('core', 'max');
    expect(stmax.levels).toBe(54);
    expect(sim.upgradeStationModuleBatch('core', 'max').ok).toBe(true);
    expect(sim.state.station.core.level).toBe(60);
    expect(sim.upgradeStationModuleBatch('core', 1).ok).toBe(false);
    expect(sim.state.flags.maxFacilityLevel).toBe(100);
    expect(sim.state.flags.maxPartLevel).toBe(50);
    expect(sim.state.flags.maxStationLevel).toBe(60);
  });

  it('不足总价时批量升级原子失败；每 10 级触发里程碑强反馈', () => {
    const sim = richSim();
    expect(sim.buildFacility('factory').ok).toBe(true);
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 9).ok).toBe(true);
    const rate9 = sim.stats().factoryRate;
    expect(sim.upgradeFacilityTrackBatch('factory', 0, 1).ok).toBe(true);
    const rate10 = sim.stats().factoryRate;
    expect(rate10 / rate9).toBeGreaterThan(1.4);
    expect(rate10 / rate9).toBeLessThan(2.0);
    const cash = sim.state.cash;
    sim.state.cash = 1;
    const before = sim.state.facilities.factory.tracks.speed;
    const r = sim.upgradeFacilityTrackBatch('factory', 0, 5);
    expect(r.ok).toBe(false);
    expect(sim.state.facilities.factory.tracks.speed).toBe(before);
    expect(sim.state.cash).toBe(1);
    sim.state.cash = cash;
  });

  it('离线基础 4h，科技依次提升到 8 / 12h（R3 封顶 12h）；只结算站被动产出，广告翻倍', () => {
    const sim = richSim();
    expect(sim.buildStationModule('core').ok).toBe(true);
    const s = sim.stats();
    expect(s.offlineCapHours).toBe(4);
    expect(s.stationCashPerMin).toBeGreaterThan(0);
    const sci0 = sim.state.science;
    const r = sim.applyOfflineRewards(100 * 3600)!;
    expect(r).not.toBeNull();
    expect(r.capHours).toBe(4);
    expect(r.creditedSec).toBe(4 * 3600);
    expect(r.capped).toBe(true);
    expect(r.cash).toBe(Math.floor((s.stationCashPerMin / 60) * 4 * 3600 * s.offlineEfficiency));
    expect(r.stationCash).toBe(r.cash);
    expect(r.autoCash).toBe(0);
    expect(r.cashPerMin).toBeCloseTo(r.cash / r.creditedSec * 60, 6);
    expect(r.cashPerMin).toBeLessThan(s.stationCashPerMin); // 实际到账口径已乘离线效率
    const afterBase = sim.state.pendingOfflineReport!;
    expect(afterBase.doubled).toBe(false);
    const baseCash = r.cash;
    const cashBeforeDouble = sim.state.cash;
    expect(sim.claimOfflineDouble().ok).toBe(true);
    expect(sim.state.pendingOfflineReport!.doubled).toBe(true);
    expect(sim.state.pendingOfflineReport!.cash).toBe(baseCash * 2);
    expect(sim.state.cash).toBe(cashBeforeDouble + baseCash);
    expect(sim.claimOfflineDouble().ok).toBe(false);
    expect(sim.state.science).toBeGreaterThan(sci0);

    for (const id of ['heavy_transport', 'robot_assembly', 'smart_dispatch']) expect(sim.researchTech(id).ok, id).toBe(true);
    expect(sim.stats().offlineCapHours).toBe(8);
    expect(sim.applyOfflineRewards(100 * 3600)!.creditedSec).toBe(8 * 3600);
    for (const id of ['dual_pad_ops', 'autonomous_lighthouse']) expect(sim.researchTech(id).ok, id).toBe(true);
    expect(sim.stats().offlineCapHours).toBe(12);
    for (const id of ['rideshare', 'orbital_cryo_depot', 'lunar_isru', 'mars_supply_line', 'deep_energy_array']) expect(sim.researchTech(id).ok, id).toBe(true);
    // R3 口径变更：离线上限成长区间收敛到 8–12 小时，封顶 12 小时（不再随科技无限增长）。
    expect(sim.stats().offlineCapHours).toBe(12);
    const r12 = sim.applyOfflineRewards(100 * 3600)!;
    expect(r12.capHours).toBe(12);
    expect(r12.creditedSec).toBe(12 * 3600);
    // 离线不产生新的主动发射，也不会凭空估算主动发射收入
    expect(sim.state.launchesTotal).toBe(0);
    expect(r12.cash).toBe(Math.floor((sim.stats().stationCashPerMin / 60) * 12 * 3600 * sim.stats().offlineEfficiency));
  });

  it('离线期间到站的在飞任务按真实终局结算；随后被动收益不再乘发射成功率', () => {
    const sim = richSim();
    expect(sim.buildStationModule('core').ok).toBe(true);
    readyT1(sim);
    const q = quoteLaunch(sim.state, 'T1', sim.stats());
    sim.state.rngState = rngBefore((r) => r < 0.2);
    expect(sim.firePad('pad1').ok).toBe(true);
    const cashAfterUpfront = sim.state.cash;
    const r = sim.applyOfflineRewards(q.flightSec + 30)!;
    const sum = sim.state.lastLaunch!;
    expect(sum.success).toBe(true);
    expect(sim.state.pipeline.pads.pad1.flight).toBeNull();
    expect(sim.state.launchesTotal).toBe(1);
    expect(sim.state.launchesSucceeded).toBe(1);
    const s = sim.stats();
    const passive = Math.floor((s.stationCashPerMin / 60) * r.creditedSec * s.offlineEfficiency);
    expect(r.cash).toBe(passive);
    expect(sim.state.cash).toBeCloseTo(cashAfterUpfront + sum.grossRevenue + q.deposit + passive, 4);
  });

  it('V3 设置/经营/成就/在飞任务写入存档并可恢复；跨纪元自动应用新涂装且可切回旧皮肤', () => {
    const sim = richSim();
    sim.setProtocol('strict');
    sim.setRiskTier(2);
    sim.setInsuranceEnabled(true);
    sim.state.era = 1;
    expect(sim.selectSkin('aurora').ok).toBe(true);
    expect(sim.selectSkin('ember').ok).toBe(false);
    sim.state.management.activeEvent = { id: 'audit_offer', offeredAtSec: 10, expiresAtSec: 160 };
    readyT1(sim);
    const q = quoteLaunch(sim.state, 'T1', sim.stats());
    sim.state.rngState = rngBefore((r) => r < 0.2);
    expect(sim.firePad('pad1').ok).toBe(true);
    const raw = serializeSave(sim.state);
    const parsed = parseSave(raw, NOW);
    expect(parsed.status).toBe('loaded');
    const b = parsed.state;
    expect(b.protocol).toBe('strict');
    expect(b.riskTier).toBe(2);
    expect(b.insuranceEnabled).toBe(true);
    expect(b.activeSkinId).toBe('aurora');
    expect(b.management.activeEvent?.id).toBe('audit_offer');
    expect(b.pipeline.pads.pad1.flight?.rocketId).toBe('T1');
    expect(b.pipeline.pads.pad1.flight?.reliability).toBeCloseTo(q.reliability, 6);
    expect(b.pipeline.pads.pad1.flight?.riskTier).toBe(2);
    expect(b.pipeline.pads.pad1.flight?.protocol).toBe('strict');

    // 新纪元自动应用解锁皮肤，同时保留手动切回旧主题的能力
    const oldEra = richSim();
    oldEra.debugCompleteExpeditions(['lunar_base']);
    expect(oldEra.state.activeSkinId).toBe('classic');
    const p = oldEra.prestige();
    expect(p.ok).toBe(true);
    expect(oldEra.state.era).toBe(2);
    expect(oldEra.state.activeSkinId).toBe('ember');
    expect(oldEra.selectSkin('classic').ok).toBe(true);
    expect(oldEra.state.activeSkinId).toBe('classic');
    expect(oldEra.selectSkin('aurora').ok).toBe(true);
    expect(oldEra.selectSkin('ember').ok).toBe(true);
    expect(oldEra.selectSkin('nebula').ok).toBe(false);
  });
});

describe('V3 · accident maintenance recovery branches', () => {
  it('失败后检修 25–60s；资金抢修按报价扣款即复工，激励清理 0 成本，自然倒计时到点解除', () => {
    const sim = richSim();
    const failRoll = () => { sim.state.rngState = rngBefore((r) => r > 0.99); };
    const launchToAccident = (): void => {
      // V4.2：新档前 2 发常规档静默保底成功，这里是常规档以外的中局场景，
      // 需要真实可靠率判定，因此把累计发射数推过保底线。
      sim.state.launchesTotal = Math.max(sim.state.launchesTotal, 2);
      readyT1(sim);
      failRoll();
      expect(sim.firePad('pad1').ok).toBe(true);
      let guard = 0;
      while (sim.state.pipeline.pads.pad1.maintenance === null && guard++ < 400) sim.tick(0.25);
      const m = sim.state.pipeline.pads.pad1.maintenance!;
      expect(m).not.toBeNull();
      expect(m.totalSec).toBeGreaterThanOrEqual(25);
      expect(m.totalSec).toBeLessThanOrEqual(60);
      expect(m.remainingSec).toBeGreaterThan(0);
      expect(sim.state.lastLaunch!.success).toBe(false);
    };

    const failures0 = sim.state.management.totalFailures;
    launchToAccident();
    const m1 = sim.state.pipeline.pads.pad1.maintenance!;
    expect(sim.maintenanceRushCost('pad1')).toBeGreaterThan(0);
    const cash0 = sim.state.cash;
    const rep0 = sim.state.reputation;
    const totalRep0 = sim.state.totalReputation;
    const quote = sim.maintenanceRushCost('pad1');
    expect(sim.rushRepairPad('pad1').ok).toBe(true);
    expect(sim.state.pipeline.pads.pad1.maintenance).toBeNull();
    expect(cash0 - sim.state.cash).toBeCloseTo(quote, 5);
    // 抢修只改变工位可用性，不抹去事故学习或历史记录。
    expect(sim.state.reputation).toBe(rep0);
    expect(sim.state.totalReputation).toBe(totalRep0);
    expect(sim.state.management.totalFailures).toBe(failures0 + 1);
    expect(sim.rushRepairPad('pad1').ok).toBe(false);

    launchToAccident();
    const m2 = sim.state.pipeline.pads.pad1.maintenance!;
    expect(m2.totalSec).toBeGreaterThanOrEqual(25);
    const cash1 = sim.state.cash;
    const rep1 = sim.state.reputation;
    expect(sim.clearMaintenanceWithIncentive('pad1').ok).toBe(true);
    expect(sim.state.pipeline.pads.pad1.maintenance).toBeNull();
    expect(sim.state.cash).toBe(cash1);
    expect(sim.state.reputation).toBe(rep1);
    expect(sim.clearMaintenanceWithIncentive('pad1').ok).toBe(false);

    launchToAccident();
    const m3 = sim.state.pipeline.pads.pad1.maintenance!;
    sim.advance(Math.max(0, m3.remainingSec - 0.5), 0.25);
    expect(sim.state.pipeline.pads.pad1.maintenance).not.toBeNull();
    sim.advance(1, 0.25);
    expect(sim.state.pipeline.pads.pad1.maintenance).toBeNull();
    expect(sim.state.pipeline.pads.pad1.flight).toBeNull();
    // 三种恢复路径不改变已记录的事故数量与过桥金/黑匣子累计。
    expect(sim.state.management.totalFailures).toBe(failures0 + 3);
  });
});
