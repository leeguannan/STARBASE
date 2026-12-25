import { describe, expect, it } from 'vitest';
import {
  createAscent,
  runAscent,
  stepAscent,
  type AscentConfig,
  type AscentState,
} from '../src/core/flight/ascent';

/** 基准升空配置：目标 40km，一级 60 秒燃料，20km 处分离。 */
function baseConfig(over: Partial<AscentConfig> = {}): AscentConfig {
  return {
    targetKm: 40,
    thrustAccel: 12,
    massFactor: 1,
    fuelSeconds: 60,
    dragCoef: 0.00004,
    heatCoef: 0.02,
    coolCoef: 0.03,
    overheatThreshold: 0.6,
    hardOverheat: 0.95,
    graceSeconds: 3,
    separationKm: 20,
    secondStageBoost: 1.2,
    lowAltProtectKm: 0.5,
    parts: { thrust: 1, drag: 1, heat: 1, cooling: 1 },
    ...over,
  };
}

/** 构造指定状态（用于单点物理对比）。 */
function makeState(over: Partial<AscentState> = {}): AscentState {
  return {
    altM: 5000,
    velMps: 200,
    fuel: 1,
    temp: 0,
    stage: 1,
    separated: false,
    shutdown: false,
    coasting: false,
    overheatGrace: 0,
    elapsed: 10,
    peakAltM: 5000,
    acc: 0,
    outcome: 'flying',
    separationAtSec: null,
    ignitionAtSec: 5,
    ...over,
  };
}

/** 可复现的线性同余伪随机数发生器（不引入任何随机依赖）。 */
function makeLcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function allFinite(state: AscentState): boolean {
  return [
    state.altM,
    state.velMps,
    state.fuel,
    state.temp,
    state.overheatGrace,
    state.elapsed,
    state.peakAltM,
    state.acc,
  ].every((v) => Number.isFinite(v));
}

describe('R2 升空物理引擎', () => {
  it('高温过载区推力加成生效：阈值上下的同高度推力差为正', () => {
    const cfg = baseConfig();
    const cold = makeState({ temp: 0.5 });
    const hot = makeState({ temp: 0.85 });
    expect(cold.temp).toBeLessThan(cfg.overheatThreshold);
    expect(hot.temp).toBeGreaterThan(cfg.overheatThreshold);

    const coldNext = stepAscent(cold, cfg, { thrust: true }, 1 / 120);
    const hotNext = stepAscent(hot, cfg, { thrust: true }, 1 / 120);
    const coldDelta = coldNext.velMps - cold.velMps;
    const hotDelta = hotNext.velMps - hot.velMps;

    expect(hotDelta).toBeGreaterThan(coldDelta);
    // 过载加成上限 +45%，此处温度接近硬阈值，增益应相当可观。
    expect(hotDelta - coldDelta).toBeGreaterThan(0.01);
  });

  it('过热迫停：持续点火直到 outcome=overheat 且 shutdown=true', () => {
    const cfg = baseConfig({ fuelSeconds: 400, targetKm: 500 });
    const end = runAscent(cfg, () => true);
    expect(end.outcome).toBe('overheat');
    expect(end.shutdown).toBe(true);
    expect(end.overheatGrace).toBeGreaterThan(cfg.graceSeconds);
    expect(end.temp).toBeGreaterThanOrEqual(cfg.hardOverheat);
    expect(allFinite(end)).toBe(true);
  });

  it('燃料耗尽：转入无动力惯性滑行，顶点后 outcome=fuelout 并冻结', () => {
    const cfg = baseConfig({ fuelSeconds: 5, targetKm: 500 });

    // 燃料耗尽瞬间：仍在滑行（惯性爬升），高度继续上升。
    let state = createAscent(cfg);
    for (let i = 0; i < 120 * 5; i += 1) {
      state = stepAscent(state, cfg, { thrust: true }, 1 / 120);
    }
    expect(state.fuel).toBe(0);
    expect(state.coasting).toBe(true);
    expect(state.outcome).toBe('flying');
    const burnAlt = state.altM;

    // 惯性滑行段：无推力，靠初速度继续爬升。
    const coasting = stepAscent(state, cfg, { thrust: false }, 1 / 120);
    expect(coasting.altM).toBeGreaterThan(burnAlt);
    expect(coasting.coasting).toBe(true);

    // 滑行到顶点：速度归零，任务结束并冻结。
    const end = runAscent(cfg, () => true);
    expect(end.outcome).toBe('fuelout');
    expect(end.fuel).toBe(0);

    let frozen = end;
    for (let i = 0; i < 30; i += 1) {
      frozen = stepAscent(frozen, cfg, { thrust: true }, 0.1);
    }
    expect(frozen.altM).toBe(end.altM);
    expect(frozen.velMps).toBeLessThanOrEqual(end.velMps);
    expect(allFinite(frozen)).toBe(true);
  });

  it('级间分离：达到 separationKm 后 stage=2、separated=true，二级平均速度高于一级', () => {
    const cfg = baseConfig({ fuelSeconds: 120, targetKm: 100 });
    const samples: { elapsed: number; vel: number; stage: 1 | 2 }[] = [];
    let state = createAscent(cfg);
    for (let i = 0; i < 120 * 120; i += 1) {
      state = stepAscent(state, cfg, { thrust: true }, 1 / 120);
      samples.push({ elapsed: state.elapsed, vel: state.velMps, stage: state.stage });
      if (state.outcome !== 'flying') break;
    }

    expect(state.separated).toBe(true);
    expect(state.stage).toBe(2);
    expect(state.separationAtSec).not.toBeNull();
    expect(state.separationAtSec as number).toBeGreaterThan(0);

    const stage1 = samples.filter((s) => s.stage === 1).map((s) => s.vel);
    const stage2 = samples.filter((s) => s.stage === 2).map((s) => s.vel);
    expect(stage1.length).toBeGreaterThan(0);
    expect(stage2.length).toBeGreaterThan(0);
    const avg = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(avg(stage2)).toBeGreaterThan(avg(stage1));
  });

  it('部件增益：thrust 更高者飞得更高', () => {
    const low = baseConfig({ targetKm: 500, parts: { thrust: 1, drag: 1, heat: 1, cooling: 1 } });
    const high = baseConfig({ targetKm: 500, parts: { thrust: 1.25, drag: 1, heat: 1, cooling: 1 } });
    const lowEnd = runAscent(low, () => true);
    const highEnd = runAscent(high, () => true);
    expect(highEnd.altM).toBeGreaterThan(lowEnd.altM);
    expect(highEnd.peakAltM).toBeGreaterThan(lowEnd.peakAltM);
  });

  it('部件增益：drag 更低者飞得更高', () => {
    const normal = baseConfig({ targetKm: 500, parts: { thrust: 1, drag: 1, heat: 1, cooling: 1 } });
    const slick = baseConfig({ targetKm: 500, parts: { thrust: 1, drag: 0.6, heat: 1, cooling: 1 } });
    const normalEnd = runAscent(normal, () => true);
    const slickEnd = runAscent(slick, () => true);
    expect(slickEnd.altM).toBeGreaterThan(normalEnd.altM);
  });

  it('部件增益：heat 更高者更不容易过热迫停', () => {
    const fragile = baseConfig({ fuelSeconds: 400, targetKm: 500, parts: { thrust: 1, drag: 1, heat: 1, cooling: 1 } });
    const shielded = baseConfig({ fuelSeconds: 400, targetKm: 500, parts: { thrust: 1, drag: 1, heat: 2, cooling: 1 } });
    const fragileEnd = runAscent(fragile, () => true);
    const shieldedEnd = runAscent(shielded, () => true);
    // 抗热更好 → 更晚触顶迫停 → 飞得更高。
    expect(fragileEnd.outcome).toBe('overheat');
    expect(fragileEnd.shutdown).toBe(true);
    expect(shieldedEnd.altM).toBeGreaterThan(fragileEnd.altM);
  });

  it('部件增益：cooling 更高者降温更快', () => {
    const cfg = baseConfig({ parts: { thrust: 1, drag: 1, heat: 1, cooling: 2 } });
    const normal = baseConfig({ parts: { thrust: 1, drag: 1, heat: 1, cooling: 1 } });
    const hotState = makeState({ temp: 0.5 });
    const coolNext = stepAscent(hotState, cfg, { thrust: false }, 1 / 120);
    const normalNext = stepAscent(hotState, normal, { thrust: false }, 1 / 120);
    const coolDrop = hotState.temp - coolNext.temp;
    const normalDrop = hotState.temp - normalNext.temp;
    expect(coolDrop).toBeGreaterThan(normalDrop);
    expect(coolNext.temp).toBeLessThan(normalNext.temp);
  });

  it('100 次确定性模拟：无 NaN/Infinity，最终高度落在合理区间', () => {
    const cfg = baseConfig();
    const upperBound = cfg.targetKm * 1000 * 1.35;
    for (let run = 0; run < 100; run += 1) {
      const rand = makeLcg(20240617 + run * 7919);
      let state = createAscent(cfg);
      const strategy = (s: AscentState): boolean => {
        // 起飞段必须点火，否则高度恒为 0。
        if (s.elapsed < 3) return true;
        return 0.2 + 0.75 * rand() > 0.35;
      };
      for (let i = 0; i < 120 * 200; i += 1) {
        state = stepAscent(state, cfg, { thrust: strategy(state) }, 1 / 120);
        expect(allFinite(state)).toBe(true);
        if (state.outcome !== 'flying') break;
      }
      expect(state.altM).toBeGreaterThan(0);
      expect(state.altM).toBeLessThanOrEqual(upperBound);
      expect(state.peakAltM).toBeLessThanOrEqual(upperBound);
    }
  });

  it('固定步长确定性：同样输入序列两次 runAscent 结果完全一致', () => {
    const cfg = baseConfig();
    const randA = makeLcg(4242);
    const randB = makeLcg(4242);
    const strategyA = (s: AscentState): boolean => (s.elapsed < 3 ? true : randA() > 0.4);
    const strategyB = (s: AscentState): boolean => (s.elapsed < 3 ? true : randB() > 0.4);
    const a = runAscent(cfg, strategyA);
    const b = runAscent(cfg, strategyB);
    expect(a).toEqual(b);

    // 固定步长与外部帧率无关：1/60 帧推进与 1/120 定步推进结果一致。
    const pattern = (stepIndex: number): boolean => stepIndex % 8 < 4;
    let fine = createAscent(cfg);
    for (let i = 0; i < 120 * 60; i += 1) {
      fine = stepAscent(fine, cfg, { thrust: pattern(i) }, 1 / 120);
      if (fine.outcome !== 'flying') break;
    }
    let coarse = createAscent(cfg);
    for (let f = 0; f < 60 * 60; f += 1) {
      coarse = stepAscent(coarse, cfg, { thrust: pattern(f * 2) }, 1 / 60);
      if (coarse.outcome !== 'flying') break;
    }
    expect(coarse.elapsed).toBeCloseTo(fine.elapsed, 9);
    expect(coarse.altM).toBeCloseTo(fine.altM, 6);
    expect(coarse.velMps).toBeCloseTo(fine.velMps, 6);
  });

  it('健壮性：dt 为 0/负数/超大值、fuel=0、temp 越界均不产生 NaN 或 Infinity', () => {
    const cfg = baseConfig();
    const state = makeState({ fuel: 0, temp: 5, altM: 12000, velMps: -30 });

    const zero = stepAscent(state, cfg, { thrust: true }, 0);
    expect(zero.altM).toBe(state.altM);
    expect(allFinite(zero)).toBe(true);

    const negative = stepAscent(state, cfg, { thrust: true }, -3);
    expect(negative.altM).toBe(state.altM);
    expect(allFinite(negative)).toBe(true);

    const huge = stepAscent(state, cfg, { thrust: true }, 5);
    expect(allFinite(huge)).toBe(true);
    expect(huge.altM).toBeGreaterThanOrEqual(0);
    expect(huge.fuel).toBeGreaterThanOrEqual(0);
    expect(huge.fuel).toBeLessThanOrEqual(1);
    expect(huge.temp).toBeGreaterThanOrEqual(0);
    expect(huge.temp).toBeLessThanOrEqual(1);

    const badTemp = stepAscent(makeState({ temp: -3 }), cfg, { thrust: true }, 1 / 120);
    expect(badTemp.temp).toBeGreaterThanOrEqual(0);
    expect(allFinite(badTemp)).toBe(true);
  });
});
