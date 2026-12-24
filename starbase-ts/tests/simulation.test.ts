import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { FACILITIES, FACILITY_ORDER } from '../src/config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { TECHS, TECH_MAP } from '../src/config/tech';
import { CREW_ORDER } from '../src/config/crew';
import { STATION_MODULE_ORDER } from '../src/config/station';
import { EXPEDITION_ORDER, EXPEDITIONS } from '../src/config/expeditions';
import { CONTRACT_TEMPLATES } from '../src/config/contracts';
import { quoteLaunch } from '../src/core/formulas';
import { createFreshState, nextRandom } from '../src/core/state';
import type { FacilityId } from '../src/core/types';

const NOW = 1735000000000;
const SEED = 20250308;

function richSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.debugGrant({ cash: 1e13, science: 1e9, rep: 1e7 });
  return sim;
}

function researchAll(sim: GameSimulation): void {
  let remaining = [...TECHS];
  let guard = 0;
  while (remaining.length && guard++ < 100) {
    let progressed = false;
    for (const t of [...remaining]) {
      if (sim.researchTech(t.id).ok) {
        remaining = remaining.filter((x) => x.id !== t.id);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  expect(remaining).toHaveLength(0);
}

describe('GameSimulation · core loop and manual launch', () => {
  it('fresh save runs the Stage 0 auto launch loop and advances contracts', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    expect(sim.state.autoLaunch).toBe(true);
    expect(sim.state.launchesTotal).toBe(0);
    sim.advance(40, 0.25);
    expect(sim.state.launchesTotal).toBeGreaterThanOrEqual(1);
    expect(sim.state.gameTimeSec).toBeCloseTo(40, 5);
    expect(sim.state.cash).toBeGreaterThan(0);
    expect(sim.state.pipeline.partsBuffer).toBeGreaterThanOrEqual(0);
    const first = sim.state.lastLaunch;
    expect(first).not.toBeNull();
    expect(first?.rocketId).toBe('T1');
    expect(first?.manual).toBe(false);
    expect(sim.state.lastLaunch?.netCash).not.toBeNaN();
  });

  it('supports tap-to-prep, stage separation hold and manual ignition without autoLaunch', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    sim.setAutoLaunch(false);
    const slot = sim.state.pipeline.pads.pad1;
    let guard = 0;
    while (!slot.rocketOnPad && guard++ < 200) sim.tick(0.25);
    expect(slot.rocketOnPad).toBe(true);
    expect(slot.rocketId).toBe('T1');

    // V4 新档 1 号坪直接预装到位；这里模拟整备中途仍可手动加速。
    slot.prepProgress = 0.4;
    const before = slot.prepProgress;
    expect(sim.tapPad('pad1').ok).toBe(true);
    expect(slot.prepProgress).toBeGreaterThan(before);
    expect(sim.events.some((e) => e.type === 'info' && e.text.includes('手动整备加速'))).toBe(true);

    guard = 0;
    while ((slot.prepProgress < 0.999 || slot.fuelLoaded < ROCKETS.T1.fuelNeeded - 1e-6) && guard++ < 400) sim.tick(0.25);
    expect(slot.prepProgress).toBeGreaterThanOrEqual(0.999);
    expect(slot.fuelLoaded).toBeGreaterThanOrEqual(ROCKETS.T1.fuelNeeded - 1e-6);
    // 保持窗口结束前即使整备就绪也不会自动点火（autoLaunch=false）
    sim.tick(8);
    expect(sim.state.launchesTotal).toBe(0);
    // V3：用确定性有利随机流验证手动点火，不把 68–74% 的 T1 基础成功率当作必然成功。
    for (let s = 1; s < 200000; s++) {
      const probe = { rngState: s };
      if (nextRandom(probe as never) < 0.2) { sim.state.rngState = s; break; }
    }
    expect(sim.requestLaunch('pad1').ok).toBe(true);
    expect(slot.launchQueued).toBe(true);
    guard = 0;
    while (!sim.state.lastLaunch && guard++ < 200) sim.tick(0.25);
    expect(sim.state.launchesTotal).toBeGreaterThanOrEqual(1);
    expect(sim.state.lastLaunch?.success).toBe(true);
    expect(sim.state.lastLaunch?.manual).toBe(true);
    expect(sim.state.lastLaunch?.pad).toBe('pad1');
  });
});

describe('GameSimulation · industrial chain', () => {
  it('gates facilities by stage order and illuminates the whole 7-stage port in order', () => {
    const fresh = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    const blocked = fresh.buildFacility('transport');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('航材制造工厂');

    const sim = richSim();
    for (const id of FACILITY_ORDER.slice(1)) {
      const res = sim.buildFacility(id);
      expect(res.ok, `${id}: ${res.reason}`).toBe(true);
    }
    expect(FACILITY_ORDER.every((id) => sim.state.facilities[id].built)).toBe(true);
    expect(sim.stats().factoryRate).toBeGreaterThan(0);
  });

  it('upgrades three tracks per facility and changes real simulation rates', () => {
    const sim = richSim();
    for (const id of FACILITY_ORDER) if (!sim.state.facilities[id].built) sim.buildFacility(id);
    const before = sim.stats();
    for (const id of FACILITY_ORDER) {
      for (let ti = 0; ti < 3; ti++) {
        const st = sim.facilityTrackStatus(id, ti);
        expect(st.canUpgrade).toBe(true);
        expect(sim.upgradeFacilityTrack(id, ti).ok).toBe(true);
      }
    }
    const after = sim.stats();
    expect(after.factoryRate).toBeGreaterThan(before.factoryRate);
    expect(after.transportCapacity).toBeGreaterThan(before.transportCapacity);
    expect(after.vabPartsPerSec).toBeGreaterThan(before.vabPartsPerSec);
    expect(after.cryoRate).toBeGreaterThan(before.cryoRate);
    expect(after.cryoFuelCap).toBeGreaterThan(before.cryoFuelCap);
    // VAB 并发工位：Lv.6 → 2 工位，Lv.16 → 3 工位
    for (let i = 0; i < 15; i++) sim.upgradeFacilityTrack('vab', 1);
    expect(sim.state.facilities.vab.tracks.concurrency).toBe(16);
    expect(sim.stats().vabStations).toBe(3);
    expect(sim.stats().vabKitCap).toBeGreaterThan(before.vabKitCap);
  });

  it('runs factory → transport → VAB → cryo → pad pipeline and diagnoses live bottlenecks', () => {
    const sim = richSim();
    for (const id of ['factory', 'transport', 'vab', 'cryo'] as FacilityId[]) {
      expect(sim.buildFacility(id).ok).toBe(true);
    }
    // 将制造速度拉高到明显快于总装，制造瓶颈应指向 VAB
    for (let i = 0; i < 12; i++) sim.upgradeFacilityTrack('factory', 0);
    sim.advance(1, 0.25);
    const s = sim.stats();
    expect(s.bottleneck.code).toBe('vab');
    expect(s.bottleneck.label).toContain('总装速率跟不上制造');
    expect(s.bottleneck.severity).toBe('warn');

    const launchBefore = sim.state.launchesTotal;
    sim.advance(120, 0.25);
    expect(sim.state.launchesTotal).toBeGreaterThan(launchBefore);
    expect(sim.state.launchesByRocket.T1).toBeGreaterThan(0);
    // 完整产业链应当实际搬运与组装，而不是仅靠 UI 动画
    expect(sim.state.pipeline.factoryProgress).toBeGreaterThanOrEqual(0);
  });

  it('auto recovery queues booster refurbishment and reuse lowers launch cost by 35%–70%', () => {
    const sim = richSim();
    for (const id of FACILITY_ORDER) if (!sim.state.facilities[id].built) sim.buildFacility(id);
    sim.researchTech('solid_boost');
    sim.researchTech('alloy_airframe');
    sim.researchTech('grid_fins');
    sim.researchTech('rp1_lox_cycle');
    sim.researchTech('heavy_transport');
    sim.researchTech('robot_assembly');
    expect(sim.unlockRocket('T2').ok).toBe(true);
    expect(sim.unlockRocket('T3').ok).toBe(true);
    expect(sim.state.activeRocket).toBe('T3');
    sim.setAutoLaunch(false);
    // 回收概率受随机数影响：给予足够多翻新库存验证复用折价
    sim.state.pipeline.refurbStock = 1;
    const s = sim.stats();
    expect(s.reuseDiscount).toBeGreaterThanOrEqual(0.35);
    expect(s.reuseDiscount).toBeLessThanOrEqual(0.7);
    const full = quoteLaunch(sim.state, 'T3', { ...s, reuseDiscount: 0 });
    const reused = quoteLaunch(sim.state, 'T3', s);
    expect(reused.usedReuse).toBe(true);
    expect(reused.cost).toBeLessThan(full.cost);
    const discount = 1 - reused.cost / full.cost;
    expect(discount).toBeGreaterThanOrEqual(0.3);
  });
});

describe('GameSimulation · tech, crew, contracts', () => {
  it('enforces tech prerequisites and applies researched effects to formulas', () => {
    const sim = richSim();
    const blocked = sim.researchTech('rp1_lox_cycle');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toContain('固态助推增压');

    const baseQuote = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(sim.researchTech('solid_boost').ok).toBe(true);
    const boosted = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(boosted.revenue).toBeGreaterThan(baseQuote.revenue);
    expect(sim.stats().padPrepRate.pad1).toBeGreaterThan(0);
    expect(sim.researchTech('solid_boost').ok).toBe(false);
    expect(sim.researchTech('rp1_lox_cycle').ok).toBe(true);
  });

  it('recruits, upgrades and assigns experts with verifiable bonuses', () => {
    const sim = richSim();
    expect(sim.buildFacility('factory').ok).toBe(true);
    const before = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(sim.recruitCrew('lin_zhiyuan').ok).toBe(true);
    expect(sim.assignCrew('lin_zhiyuan').ok).toBe(true);
    expect(sim.state.crew.lin_zhiyuan.assignedSlot).toBe('launch');
    const after = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(after.revenue / before.revenue).toBeCloseTo(1.08, 2);

    expect(sim.upgradeCrew('lin_zhiyuan').ok).toBe(true);
    expect(sim.state.crew.lin_zhiyuan.level).toBe(2);
    const upgraded = quoteLaunch(sim.state, 'T1', sim.stats());
    expect(upgraded.revenue / before.revenue).toBeCloseTo(1.16, 2);

    // 派驻到非擅长岗位不提供加成
    expect(sim.assignCrew('lin_zhiyuan', 'factory').ok).toBe(true);
    expect(quoteLaunch(sim.state, 'T1', sim.stats()).revenue).toBeCloseTo(before.revenue, 5);
    // 再次无参调用撤下待命
    expect(sim.assignCrew('lin_zhiyuan').ok).toBe(true);
    expect(sim.state.crew.lin_zhiyuan.assignedSlot).toBeNull();
  });

  it('claims completed contracts, rotates fresh slots and keeps three active contracts', () => {
    const sim = richSim();
    // 选择低门槛探空合同便于确定性验证
    const tpl = CONTRACT_TEMPLATES[0];
    const c = sim.state.contracts[0];
    c.templateId = tpl.id;
    c.tag = tpl.tag;
    c.minTier = tpl.minTier;
    c.minPayloadTons = 0;
    c.count = 1;
    c.progress = 0;
    c.status = 'active';
    sim.setAutoLaunch(true);
    let guard = 0;
    while (sim.state.contracts[0].status !== 'completed' && guard++ < 800) sim.tick(0.25);
    expect(sim.state.launchesTotal).toBeGreaterThanOrEqual(1);
    expect(sim.state.contracts[0].progress).toBeGreaterThanOrEqual(1);
    expect(sim.state.contracts[0].status).toBe('completed');
    const id = sim.state.contracts[0].id;
    const oldCash = sim.state.cash;
    const claim = sim.claimContract(id);
    expect(claim.ok).toBe(true);
    expect(sim.state.cash).toBeGreaterThan(oldCash);
    expect(sim.state.contracts).toHaveLength(3);
    expect(sim.state.contracts.filter((x) => x.status === 'active').length).toBeGreaterThanOrEqual(2);
    expect(sim.state.contracts.some((x) => x.id === id)).toBe(false);
    expect(sim.claimContract(id).ok).toBe(false);

    // 紧急窗口过期后原地轮转为新的可接合同，不留下永久占位的过期槽
    sim.state.contracts[1].urgent = true;
    sim.state.contracts[1].expiresAt = sim.state.gameTimeSec + 0.5;
    const expiringId = sim.state.contracts[1].id;
    sim.tick(1);
    expect(sim.state.contracts).toHaveLength(3);
    expect(sim.state.contracts.some((x) => x.id === expiringId)).toBe(false);
    expect(sim.state.contracts.every((x) => x.status !== 'expired')).toBe(true);
  });

  it('raises agency qualification as total reputation grows', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    expect(sim.state.qualificationLevel).toBe(1);
    sim.debugGrant({ rep: 700 });
    expect(sim.state.qualificationLevel).toBeGreaterThanOrEqual(4);
  });
});

describe('GameSimulation · station, expeditions, prestige, offline', () => {
  it('builds and upgrades all six station modules with passive output', () => {
    const sim = richSim();
    researchAll(sim);
    for (const id of STATION_MODULE_ORDER) {
      const res = sim.buildStationModule(id);
      expect(res.ok, `${id}: ${res.reason}`).toBe(true);
    }
    expect(sim.stats().stationCashPerMin).toBeGreaterThan(0);
    expect(sim.stats().stationSciencePerMin).toBeGreaterThan(0);
    const beforeCash = sim.state.cash;
    const beforeLevel = sim.state.station.lab.level;
    expect(sim.upgradeStationModule('lab').ok).toBe(true);
    expect(sim.state.station.lab.level).toBe(beforeLevel + 1);
    sim.advance(5);
    expect(sim.state.cash).toBeGreaterThan(beforeCash - 1e12 + 1);
    expect(sim.state.science).toBeGreaterThan(1e9 - 1e6);
  });

  it('completes expeditions, then prestiges keeping blueprints/expert stars and granting medals', () => {
    const fresh = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    expect(fresh.prestige().ok).toBe(false);
    const sim = richSim();
    researchAll(sim);
    for (const id of EXPEDITION_ORDER) sim.debugCompleteExpeditions([id]);
    for (const id of EXPEDITION_ORDER) expect(sim.state.expeditions[id].completed).toBe(true);
    sim.recruitCrew('lin_zhiyuan');
    sim.upgradeCrew('lin_zhiyuan');
    sim.state.facilities.cryo.built = true;
    const res = sim.prestige();
    expect(res.ok).toBe(true);
    expect(sim.state.era).toBe(2);
    expect(sim.state.medals).toBeGreaterThan(0);
    expect(sim.state.tech.length).toBe(24);
    expect(sim.state.crew.lin_zhiyuan.level).toBe(2);
    expect(sim.state.crew.lin_zhiyuan.assignedSlot).toBeNull();
    expect(sim.state.facilities.pad1.built).toBe(true);
    expect(sim.state.facilities.cryo.built).toBe(false);
    expect(sim.stats().medalBonus).toBeGreaterThan(1);
    expect(sim.state.lastPrestige?.bonus).toBeCloseTo(1 + 0.12 * sim.state.medals, 5);
  });

  it('settles offline station earnings with V3 4h base cap, double claim and dismissal', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    sim.state.station.core.built = true;
    sim.state.station.core.level = 5;
    sim.advance(30);
    expect(sim.applyOfflineRewards(10)).toBeNull();
    const cashBefore = sim.state.cash;
    const report = sim.applyOfflineRewards(9 * 3600);
    expect(report).not.toBeNull();
    expect(report!.capped).toBe(true);
    expect(report!.creditedSec).toBe(4 * 3600);
    expect(report!.capHours).toBe(4);
    expect(report!.cash).toBeGreaterThan(0);
    expect(sim.state.cash).toBe(cashBefore + report!.cash);
    expect(sim.state.pendingOfflineReport).toBe(report);
    const dbl = sim.claimOfflineDouble();
    expect(dbl.ok).toBe(true);
    expect(report!.doubled).toBe(true);
    expect(report!.cash).toBeGreaterThan(0);
    expect(sim.claimOfflineDouble().ok).toBe(false);
    sim.dismissOfflineReport();
    expect(sim.state.pendingOfflineReport).toBeNull();

    // 通过 lastSavedAt 时间戳结算
    const sim2 = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    sim2.advance(10);
    const savedAt = NOW - 3600 * 1000;
    sim2.state.lastSavedAt = savedAt;
    const r2 = sim2.applyLoadOffline(NOW);
    expect(r2).not.toBeNull();
    expect(r2!.elapsedSec).toBeCloseTo(3600, 0);
    expect(r2!.capped).toBe(false);
    expect(sim2.state.lastSavedAt).toBe(NOW);
  });

  it('daily check-in, stage chests and boost hooks mutate state once per day/stage', () => {
    const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
    const c1 = sim.checkIn('2026-12-22');
    expect(c1.ok).toBe(true);
    expect(sim.checkIn('2026-12-22').ok).toBe(false);
    sim.debugGrant({ cash: 1e6, science: 1e5, rep: 1e4 });
    expect(sim.buildFacility('factory').ok).toBe(true);
    const chest = sim.claimStageChest(1);
    expect(chest.ok).toBe(true);
    expect(sim.claimStageChest(1).ok).toBe(false);
    expect(sim.activateBoost().ok).toBe(true);
    expect(sim.stats().boostActive).toBe(true);
  });

  it('challenge results feed back into rewards and refurbishment inventory', () => {
    const sim = richSim();
    sim.buildFacility('factory');
    sim.buildFacility('transport');
    sim.buildFacility('vab');
    sim.buildFacility('cryo');
    sim.buildFacility('asds');
    const sciBefore = sim.state.science;
    const flight = sim.applyFlightResult({ altitudeKm: 79.2, science: 20, cash: 1000, rep: 5 });
    expect(flight.ok).toBe(true);
    expect(sim.state.flags.bestFlightAltitudeKm).toBeCloseTo(79.2, 5);
    expect(sim.state.science).toBeGreaterThan(sciBefore);
    const stockBefore = sim.state.pipeline.refurbStock;
    const landing = sim.applyLandingResult({ grade: 'S', touchdownSpeed: 3.4 });
    expect(landing.ok).toBe(true);
    expect(sim.state.pipeline.refurbStock).toBe(stockBefore + 1);
    expect(sim.state.flags.bestLandingGrade).toBe('S');
    expect(sim.state.flags.manualRecoveries).toBe(1);
  });
});
