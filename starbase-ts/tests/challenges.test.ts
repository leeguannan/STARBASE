import { describe, expect, it } from 'vitest';
import {
  createFlightState, stepFlight, adjustFlightThrottle, triggerStageSeparation,
  triggerFairingJettison, settleFlight, createLandingState, stepLanding,
  adjustLandingThrottle, fireLandingRcs, landingWindowHint,
} from '../src/challenges/Challenges';

describe('手动点火试飞 · 纯垂直弹道与窗口判定', () => {
  it('多级箭全程只推进高度，不下发任何横滚或横向位移', () => {
    const s = createFlightState('T3');
    s.phase = 'ascent';
    expect('x' in s).toBe(false);
    expect('roll' in s).toBe(false);
    expect('vx' in s).toBe(false);
    expect(() => stepFlight(s, 0.1)).not.toThrow();
    expect(s.p).toBeGreaterThan(0);
  });

  it('节流阀可调且被限制在 32%–100%', () => {
    const s = createFlightState('T3');
    s.phase = 'ascent';
    adjustFlightThrottle(s, -0.14);
    expect(s.throttle).toBeCloseTo(0.62, 5);
    for (let i = 0; i < 20; i++) adjustFlightThrottle(s, -0.1);
    expect(s.throttle).toBe(0.32);
    for (let i = 0; i < 20; i++) adjustFlightThrottle(s, 0.1);
    expect(s.throttle).toBe(1);
  });

  it('最大动压区猛推节流会累积应力并拖慢进度', () => {
    const gentle = createFlightState('T3');
    const hard = createFlightState('T3');
    gentle.phase = 'ascent';
    hard.phase = 'ascent';
    hard.p = 0.25;
    hard.throttle = 1;
    for (let i = 0; i < 40; i++) stepFlight(hard, 0.05);
    expect(hard.stress).toBeGreaterThan(0.1);
    // 同一时刻柔和节流处于几乎相同高度但无应力
    const mild = createFlightState('T3');
    mild.phase = 'ascent';
    mild.p = 0.25;
    mild.throttle = 0.7;
    for (let i = 0; i < 40; i++) stepFlight(mild, 0.05);
    expect(mild.stress).toBe(0);
    expect(mild.p).toBeGreaterThan(0.25);
  });

  it('级间分离：早于 19% 失败，19%–56% 成功并推进构型', () => {
    const early = createFlightState('T3');
    early.phase = 'ascent';
    early.p = 0.12;
    expect(triggerStageSeparation(early)).toBe('early');
    expect(early.stageIndex).toBe(0);
    const ok = createFlightState('T3');
    ok.phase = 'ascent';
    ok.p = 0.3;
    expect(triggerStageSeparation(ok)).toBe('ok');
    expect(ok.stageIndex).toBe(1);
    expect(triggerStageSeparation(ok)).toBe('already');
  });

  it('整流罩抛离：44%–86% 成功，过早/过晚均留下质量惩罚', () => {
    const early = createFlightState('T4');
    early.phase = 'ascent';
    early.p = 0.3;
    expect(triggerFairingJettison(early)).toBe('early');
    const late = createFlightState('T4');
    late.phase = 'ascent';
    late.p = 0.9;
    expect(triggerFairingJettison(late)).toBe('late');
    const ok = createFlightState('T4');
    ok.phase = 'ascent';
    ok.p = 0.52;
    expect(triggerFairingJettison(ok)).toBe('ok');
    expect(ok.fairingAnim).toBeGreaterThan(0);
    // 单级无罩探空箭不需要抛罩
    expect(triggerFairingJettison(createFlightState('T1'))).toBe('not-needed');
  });

  it('柔和节流 + 准确分离 + 准确抛罩 → S 级入轨与正收益', () => {
    const s = createFlightState('T3');
    s.phase = 'ascent';
    s.throttle = 0.76;
    let sepDone = false;
    let fairDone = false;
    for (let i = 0; i < 2000 && s.p < 1; i++) {
      if (!sepDone && s.p >= 0.2) { expect(triggerStageSeparation(s)).toBe('ok'); sepDone = true; }
      if (!fairDone && s.p >= 0.47) { expect(triggerFairingJettison(s)).toBe('ok'); fairDone = true; }
      stepFlight(s, 0.05);
    }
    expect(s.p).toBe(1);
    expect(s.stress).toBe(0);
    const result = settleFlight(s);
    expect(result.grade).toBe('S');
    expect(result.progress).toBe(1);
    expect(result.altitudeKm).toBe(500);
    expect(result.cash).toBeGreaterThan(0);
    expect(result.science).toBeGreaterThan(0);
    expect(result.rep).toBeGreaterThan(0);
  });
});

describe('一级精准回收 · 制导动力学与 S/A/B/C 评级', () => {
  it('40% 节流提供接近悬停的净加速度，燃料随节流消耗', () => {
    const s = createLandingState();
    s.phase = 'descent';
    s.throttle = 0.4;
    s.alt = 800;
    const initialFuel = s.fuel;
    stepLanding(s, 1);
    // (24.5 * 0.4 - 9.8) ≈ 0 → 下降率略降，不直接坠地
    // 24.5 × 0.4 = 9.8，恰好抵消重力：垂直速度几乎不变。
    expect(s.downSpeed).toBeCloseTo(55, 6);
    expect(s.fuel).toBeCloseTo(initialFuel - 0.4 * 2.15, 6);
    expect(s.alt).toBeGreaterThan(700);
  });

  it('无油门时重力加速，且节流按钮只能取值 0–1', () => {
    const s = createLandingState();
    s.phase = 'descent';
    stepLanding(s, 1);
    expect(s.downSpeed).toBeCloseTo(55 + 9.8, 5);
    adjustLandingThrottle(s, 2);
    expect(s.throttle).toBe(1);
    adjustLandingThrottle(s, -9);
    expect(s.throttle).toBe(0);
  });

  it('RCS 左右脉冲各改变约 2.4 m/s 并限幅', () => {
    const s = createLandingState();
    s.phase = 'descent';
    fireLandingRcs(s, 1);
    expect(s.vx).toBeCloseTo(2.4, 6);
    expect(s.rcsAnim).toBeGreaterThan(0);
    fireLandingRcs(s, -1);
    expect(s.vx).toBeCloseTo(0, 6);
    for (let i = 0; i < 10; i++) fireLandingRcs(s, 1);
    expect(s.vx).toBe(10);
  });

  it.each([
    { speed: 3, grade: 'S' },
    { speed: 6, grade: 'A' },
    { speed: 10, grade: 'B' },
    { speed: 15, grade: 'C' },
  ] as const)('触地速度 $speed m/s、甲板中心命中 → $grade 级', ({ speed, grade }) => {
    const s = createLandingState();
    s.phase = 'descent';
    s.alt = 0.01;
    s.downSpeed = speed;
    s.x = 540;
    s.throttle = 0;
    stepLanding(s, 0.01);
    expect(s.phase).toBe('landed');
    expect(s.grade).toBe(grade);
  });

  it('S 级还要求横向偏差不超过 2.4m；A 级要求不超过 4.8m', () => {
    const s = createLandingState();
    s.phase = 'descent';
    s.alt = 0.01;
    s.downSpeed = 3;
    s.x = 540 + 3 * 22;
    s.throttle = 0;
    stepLanding(s, 0.01);
    expect(s.phase).toBe('landed');
    expect(s.offsetM).toBeCloseTo(3, 4);
    expect(s.grade).toBe('A');
  });

  it('触地超 20 m/s 或偏离甲板超过 7.2m 均判定坠毁', () => {
    const fast = createLandingState();
    fast.phase = 'descent';
    fast.alt = 0.01;
    fast.downSpeed = 21;
    fast.throttle = 0;
    stepLanding(fast, 0.01);
    expect(fast.phase).toBe('crashed');
    expect(fast.crashReason).toContain('超出结构极限');

    const miss = createLandingState();
    miss.phase = 'descent';
    miss.alt = 0.01;
    miss.downSpeed = 3;
    miss.x = 540 + 7.3 * 22;
    miss.throttle = 0;
    stepLanding(miss, 0.01);
    expect(miss.phase).toBe('crashed');
    expect(miss.crashReason).toContain('坠海');
  });

  it('阶段提示随高度/速度从自由下降到着陆窗口切换', () => {
    const s = createLandingState();
    expect(landingWindowHint(s)).toBe('等待开始下降');
    s.phase = 'descent';
    expect(landingWindowHint(s)).toBe('自由下降 · 寻找制动点');
    s.alt = 130; // 制动距离约 103m，进入 130 ≤ 103 + 35 的制动提示窗口
    expect(landingWindowHint(s)).toBe('制动窗口 · 提高节流阀');
    s.alt = 18;
    s.downSpeed = 12;
    expect(landingWindowHint(s)).toBe('着陆窗口 · 立即反推');
    s.downSpeed = 9;
    expect(landingWindowHint(s)).toBe('着陆窗口 · 保持垂直姿态');
    s.downSpeed = 1.2;
    s.alt = 20;
    expect(landingWindowHint(s)).toBe('悬停窗口 · 轻收油门触地');
  });
});
