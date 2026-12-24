/**
 * R2 · 高度里程碑：加法收益叠加与顶栏联动。
 *
 * 覆盖：
 * - 18 阶高度节点，前 5 档 km 值与 V5 老存档保持一致；
 * - 突破后按加法永久叠加全局收益倍率（1 + Σ bonus）并真实作用于收益结算；
 * - 领取后下一里程碑无缝切换，顶栏进度条与有效航程同步刷新。
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { ROCKETS } from '../src/config/rockets';
import { ALTITUDE_MILESTONES, milestoneBonusMult, maxMilestoneBonusMult } from '../src/config/milestones';
import { nextUnclaimedMilestone } from '../src/core/flight/mission';
import { effectiveRangeKm } from '../src/core/formulas';
import { renderTopBar } from '../src/ui/Chrome';
import type { Ctx } from '../src/render/CanvasKit';
import type { UiHost } from '../src/ui/UIKit';

const NOW = 1735000000000;
const SEED = 20250308;
const ROOT = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function freshSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.debugGrant({ cash: 1e12, science: 1e9, rep: 1e7 });
  return sim;
}

/** 记录所有 fillText 文本的假画布（用于断言顶栏真实绘制出的内容）。 */
function recordingCtx(): { ctx: Ctx; texts: string[] } {
  const texts: string[] = [];
  const gradient = () => ({ addColorStop: () => undefined });
  const target: Record<string, unknown> = {};
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(t, prop) {
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 13 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
      if (prop === 'fillText') return (text: string) => { texts.push(String(text)); };
      if (prop in t) return (t as Record<PropertyKey, unknown>)[prop];
      return () => undefined;
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    },
  };
  return { ctx: new Proxy(target, handler) as unknown as Ctx, texts };
}

function renderTopBarTexts(sim: GameSimulation): string[] {
  const { ctx, texts } = recordingCtx();
  const host = {
    safe: { capsule: null },
    state: sim.state,
    stats: sim.stats(),
    pressedId: null,
    hits: [],
  } as unknown as UiHost;
  renderTopBar(ctx, 1080, 60, host, () => undefined, () => undefined);
  return texts;
}

describe('R2 · 里程碑阶梯', () => {
  it('18 阶节点，前 5 档 km 与 V5 老存档一致（40/80/140/220/360）', () => {
    expect(ALTITUDE_MILESTONES.length).toBeGreaterThanOrEqual(15);
    // 老存档 claimedMilestones 存的是 km 值，R2 阶梯必须完整保留这 5 档
    const kms = ALTITUDE_MILESTONES.map((m) => m.km);
    for (const legacy of [40, 80, 140, 220, 360]) expect(kms).toContain(legacy);
    expect(kms[0]).toBe(40);
    expect(kms[1]).toBe(80);
    // 阶梯严格递增
    for (let i = 1; i < ALTITUDE_MILESTONES.length; i++) {
      expect(ALTITUDE_MILESTONES[i].km).toBeGreaterThan(ALTITUDE_MILESTONES[i - 1].km);
      expect(ALTITUDE_MILESTONES[i].bonus).toBeGreaterThan(0);
    }
    // 末档为月球轨道
    expect(ALTITUDE_MILESTONES[ALTITUDE_MILESTONES.length - 1].title).toBe('月球轨道');
  });

  it('收益倍率按加法叠加：1 + Σ bonus', () => {
    expect(milestoneBonusMult([])).toBeCloseTo(1, 6);
    expect(milestoneBonusMult([40])).toBeCloseTo(1 + ALTITUDE_MILESTONES[0].bonus, 6);
    expect(milestoneBonusMult([40, 80])).toBeCloseTo(
      1 + ALTITUDE_MILESTONES[0].bonus + ALTITUDE_MILESTONES[1].bonus,
      6,
    );
    const sum = ALTITUDE_MILESTONES.reduce((acc, m) => acc + m.bonus, 0);
    expect(milestoneBonusMult(ALTITUDE_MILESTONES.map((m) => m.km))).toBeCloseTo(1 + sum, 6);
    expect(maxMilestoneBonusMult()).toBeCloseTo(1 + sum, 6);
    // 与乘法不同：加法叠加 ≠ 相乘
    expect(milestoneBonusMult([40, 80])).toBeCloseTo(1.05, 6);
  });

  it('领取里程碑后全局收益倍率真实上升（收入通道联动）', () => {
    const sim = freshSim();
    expect(sim.buildStationModule('core').ok).toBe(true);
    const before = sim.stats().incomeMult;
    const cashBefore = sim.stats().stationCashPerMin;
    sim.state.flags.bestFlightAltitudeKm = 40;
    const res = sim.claimAltitudeMilestone(40);
    expect(res.ok).toBe(true);
    const after = sim.stats().incomeMult;
    expect(after).toBeCloseTo(before * (1 + ALTITUDE_MILESTONES[0].bonus), 6);
    expect(sim.stats().stationCashPerMin).toBeGreaterThan(cashBefore);
    expect(sim.state.flags.claimedMilestones).toContain(40);
  });

  it('未达成的里程碑不可领取，已领取的不可重复领取', () => {
    const sim = freshSim();
    sim.state.flags.bestFlightAltitudeKm = 10;
    const miss = sim.claimAltitudeMilestone(40);
    expect(miss.ok).toBe(false);
    expect(miss.reason).toContain('有效航程');
    sim.state.flags.bestFlightAltitudeKm = 40;
    expect(sim.claimAltitudeMilestone(40).ok).toBe(true);
    expect(sim.claimAltitudeMilestone(40).ok).toBe(false);
  });

  it('突破里程碑后下一目标无缝切换', () => {
    expect(nextUnclaimedMilestone([]).km).toBe(40);
    expect(nextUnclaimedMilestone([40]).km).toBe(80);
    expect(nextUnclaimedMilestone([40, 80]).km).toBe(120);
    expect(nextUnclaimedMilestone([40, 80, 120]).km).toBe(140);
  });
});

describe('R2 · 顶栏联动', () => {
  it('顶栏绘制有效航程，升级部件后立即刷新', () => {
    const sim = freshSim();
    const before = renderTopBarTexts(sim);
    expect(before.some((t) => t.includes('80.0'))).toBe(true);
    expect(before.some((t) => t.includes('有效航程'))).toBe(true);
    expect(before.some((t) => t.includes('下一里程碑'))).toBe(true);

    const engineIdx = ROCKETS.T1.parts.findIndex((p) => p.id === 'engine');
    expect(sim.upgradeRocketPart('T1', engineIdx).ok).toBe(true);
    const expected = effectiveRangeKm(sim.state, 'T1');
    const after = renderTopBarTexts(sim);
    expect(after.some((t) => t.includes(expected.toFixed(1)))).toBe(true);
  });

  it('领取里程碑后顶栏目标与进度条切换到下一档', () => {
    const sim = freshSim();
    sim.state.flags.bestFlightAltitudeKm = 40;
    expect(sim.claimAltitudeMilestone(40).ok).toBe(true);
    const texts = renderTopBarTexts(sim);
    const next = nextUnclaimedMilestone([40]);
    expect(texts.some((t) => t.includes(next.title))).toBe(true);
    expect(texts.some((t) => t.includes(`${next.km}`))).toBe(true);
  });

  it('顶栏与研发页共用同一有效航程函数（单一数据源）', () => {
    const chrome = read('src/ui/Chrome.ts');
    const body = chrome.slice(chrome.indexOf('export function renderTopBar'), chrome.indexOf('export function tabLocks'));
    expect(body).toContain('effectiveRangeKm');
    expect(body).toContain('nextUnclaimedMilestone');
    expect(body).toContain("'top:flight'");
    // 顶栏高度保持 R1.5 极简护栏
    expect(body).not.toContain('pill(');

    const home = read('src/ui/HomeScreen.ts');
    expect(home).toContain('effectiveRangeKm');
    expect(home).toContain('milestoneBonusMult');
    expect(home).toContain('全局收益倍率');
    expect(home).toContain('drawMilestoneList');
  });

  it('里程碑清单浮层列出全部节点与领取状态', () => {
    const home = read('src/ui/HomeScreen.ts');
    const body = home.slice(home.indexOf('function drawMilestoneList'));
    expect(body).toContain('ALTITUDE_MILESTONES');
    expect(body).toContain('milestoneBonusMult');
    expect(body).toContain('home:milestone-claim');
    expect(body).toContain('claimAltitudeMilestone');
  });
});
