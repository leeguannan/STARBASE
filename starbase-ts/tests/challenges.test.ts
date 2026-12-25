import { describe, expect, it, vi } from 'vitest';
import { QA_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import {
  ChallengeManager,
  judgeFlightTap,
  predictedLandingOffset,
  stepLanding,
  landingGrade,
  LANDING,
  FLIGHT_WINDOWS,
  FLIGHT_GOOD_MULT,
  type ChallengeHost,
} from '../src/challenges/Challenges';

const DT = 1 / 60;

function makeHost(rocketId: 'T1' | 'T3' | 'T6' = 'T3', withAsds = true) {
  const sim = GameSimulation.fresh(1700000000000, QA_ECONOMY, 7);
  sim.state.activeRocket = rocketId;
  if (withAsds) sim.state.facilities.asds.built = true;
  const sfx: string[] = [];
  const haptics: string[] = [];
  const toasts: string[] = [];
  let saves = 0;
  let exits = 0;
  const host: ChallengeHost = {
    sim,
    sfx: (name) => { sfx.push(name); },
    haptic: (level) => { haptics.push(level); },
    toast: (text) => { toasts.push(text); },
    saveSoon: () => { saves += 1; },
    exitChallenge: () => { exits += 1; },
  };
  return { host, sim, sfx, haptics, toasts, saves: () => saves, exits: () => exits };
}

function tick(mgr: ChallengeManager, frames: number, dt = DT): void {
  for (let i = 0; i < frames; i++) mgr.update(dt);
}

/** 推进到 burn 阶段（0.6s 点火倒计时之后）。 */
function igniteAndBurn(mgr: ChallengeManager): void {
  let guard = 0;
  while (mgr.flight && mgr.flight.phase === 'ignite' && guard++ < 200) mgr.update(DT);
  expect(mgr.flight?.phase).toBe('burn');
}

/** 推进到燃料环进入目标区间（默认 PERFECT 区中段）。 */
function waitRing(mgr: ChallengeManager, test: (ring: number) => boolean, dt = DT): void {
  let guard = 0;
  while (mgr.flight && mgr.flight.phase === 'burn' && !test(mgr.flight.ring) && guard++ < 600) mgr.update(dt);
  expect(guard).toBeLessThan(600);
}

describe('V4 模拟发射 · 一指抛级', () => {
  it('① start 后 0.6s 内处于 ignite，随后进入 burn 并只点火一次', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    expect(mgr.mode).toBe('flight');
    expect(mgr.flight?.phase).toBe('ignite');
    expect(mgr.flight?.stages).toBe(3);
    tick(mgr, 35); // 0.583s
    expect(mgr.flight?.phase).toBe('ignite');
    expect(h.sfx).not.toContain('ignition');
    mgr.update(DT); // 0.6s
    expect(mgr.flight?.phase).toBe('burn');
    expect(mgr.flight?.ring).toBeCloseTo(1, 5);
    tick(mgr, 30);
    expect(h.sfx.filter((s) => s === 'ignition')).toHaveLength(1);
    expect(h.haptics).toEqual(['light']);
    const snap = mgr.snapshot() as { flight: Record<string, unknown> };
    expect(snap.flight.phase).toBe('burn');
    expect(snap.flight.stages).toBe(3);
  });

  it('② PERFECT / GREAT 命中推进 stageIndex、累乘 combo 与 mult，并触发顿帧与激波', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);

    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
    const s = mgr.flight!;
    expect(judgeFlightTap(s)).toBe('perfect');
    mgr.pointerDown(540, 1000);
    expect(s.stageIndex).toBe(1);
    expect(s.combo).toBe(1);
    expect(s.mult).toBe(2);
    expect(s.hitStop).toBeGreaterThan(0);
    expect(s.popup?.text).toBe('PERFECT ×2.0!');
    expect(s.shock.some((x) => x.kind === 'perfect')).toBe(true);
    expect(s.debris.length).toBe(1);
    expect(s.phase).toBe('burn');
    expect(h.sfx).toContain('separation');
    expect(h.haptics).toEqual(['light', 'medium']);
    const ringFrozen = s.ring;
    mgr.update(DT);
    expect(s.ring).toBe(ringFrozen); // 顿帧期间燃料环冻结

    tick(mgr, 5);
    // 下一级环从 1 收缩；落在绿区 (0.16, 0.30] → GREAT
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.GOOD_MAX && r > FLIGHT_WINDOWS.PERFECT_MAX);
    expect(judgeFlightTap(s)).toBe('great');
    mgr.pointerDown(540, 1000);
    expect(s.stageIndex).toBe(2);
    expect(s.combo).toBe(2);
    expect(s.mult).toBeCloseTo(3, 6);
    expect(s.popup?.text).toBe('GREAT ×1.5!');
    expect(s.phase).toBe('burn');
    // GREAT 不触发平台震动
    expect(h.haptics).toEqual(['light', 'medium']);
  });

  it('③ 开局防误触（ring>0.88）→ 忽略不炸；偏早 GOOD（0.30<ring≤0.88）→ 不爆炸、正常进入下一级', () => {
    const h = makeHost('T3');
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);
    mgr.pointerDown(540, 1000); // ring≈1，开局防误触窗口 → 忽略
    const s = mgr.flight!;
    expect(s.phase).toBe('burn');
    expect(s.stageIndex).toBe(0);
    expect(s.tapped).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(h.sfx.filter((n) => n === 'accident')).toHaveLength(0);

    // 偏早抛级：GOOD ×1.15，不爆炸，正常推进到下一级
    waitRing(mgr, (r) => r <= 0.60 && r > FLIGHT_WINDOWS.GOOD_MAX);
    mgr.pointerDown(540, 1000);
    expect(s.phase).toBe('burn');
    expect(s.stageIndex).toBe(1);
    expect(s.combo).toBe(1);
    expect(s.mult).toBeCloseTo(FLIGHT_GOOD_MULT, 6);
    expect(s.popup?.text).toBe('GOOD ×1.15');
    expect(s.goodCount).toBe(1);
    expect(spy).not.toHaveBeenCalled();
    expect(h.haptics.filter((n) => n === 'heavy')).toHaveLength(0);
  });

  it('③c 燃料烧穿（ring<0.05）点击 → RUD 解体，保底科研 8–15，奖励与 accident/heavy 只触发一次', () => {
    const h = makeHost('T3');
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);
    const s = mgr.flight!;
    waitRing(mgr, (r) => r < FLIGHT_WINDOWS.PERFECT_MIN);
    expect(judgeFlightTap(s)).toBe('rud');
    mgr.pointerDown(540, 1000);
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(false);
    expect(s.result?.grade).toBe('F');
    expect(s.result!.science).toBeGreaterThanOrEqual(8);
    expect(spy).toHaveBeenCalledTimes(1);
    const arg = spy.mock.calls[0][0];
    expect(arg.grade).toBeUndefined(); // 失败不污染挑战评级集合
    expect(arg.science).toBeGreaterThanOrEqual(8);
    expect(arg.science).toBeLessThanOrEqual(15);
    expect(h.sfx.filter((n) => n === 'accident')).toHaveLength(1);
    expect(h.haptics.filter((n) => n === 'heavy')).toHaveLength(1);
    expect(h.saves()).toBe(1);

    tick(mgr, 180);
    mgr.pointerDown(540, 1000);
    mgr.pointerDown(100, 100);
    mgr.invokeButton('challenge:retry');
    expect(mgr.flight?.phase).toBe('ignite');
    expect(mgr.flight?.stageIndex).toBe(0);
    expect(mgr.flight?.mult).toBe(1);
    tick(mgr, 10);
    mgr.pointerDown(540, 1000); // ignite 阶段点击被忽略
    expect(spy).toHaveBeenCalledTimes(1);
    tick(mgr, 30); // 进入 burn，新的一局
    expect(mgr.flight?.phase).toBe('burn');
    mgr.pointerDown(540, 1000); // 新一局开局防误触 → 仍然忽略
    expect(spy).toHaveBeenCalledTimes(1);
    waitRing(mgr, (r) => r < FLIGHT_WINDOWS.PERFECT_MIN);
    mgr.pointerDown(540, 1000); // 新一局烧穿 → 第二局 RUD
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('③b 超时未点按（ring 收缩到 0）→ RUD 且只发一次保底奖励', () => {
    const h = makeHost('T3');
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);
    const s = mgr.flight!;
    let frames = 0;
    while (s.phase === 'burn' && frames++ < 400) mgr.update(DT);
    expect(s.phase).toBe('result');
    expect(s.ring).toBe(0);
    expect(s.result?.success).toBe(false);
    expect(s.result?.grade).toBe('F');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.sfx.filter((n) => n === 'accident')).toHaveLength(1);
    expect(h.haptics.filter((n) => n === 'heavy')).toHaveLength(1);
    expect(h.saves()).toBe(1);
    tick(mgr, 300);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
  });

  it('④ 完整抛完所有级 → S 级成功结算，奖励/音效/保存各只发生一次', () => {
    const h = makeHost('T3'); // 3 级抛级
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);
    const s = mgr.flight!;
    expect(s.stages).toBe(3);
    for (let stage = 0; stage < 3; stage++) {
      waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
      expect(s.stageIndex).toBe(stage);
      mgr.pointerDown(500, 900);
      if (stage < 2) {
        expect(s.phase).toBe('burn');
        expect(s.stageIndex).toBe(stage + 1);
        tick(mgr, 3);
      }
    }
    expect(s.phase).toBe('result');
    expect(s.stageIndex).toBe(3);
    expect(s.combo).toBe(3);
    expect(s.mult).toBe(8);
    expect(s.result?.success).toBe(true);
    expect(s.result?.grade).toBe('S');
    expect(s.result!.altitudeKm).toBeCloseTo(s.maxAltKm, 0);
    expect(s.result!.science).toBeGreaterThan(0);
    expect(s.result!.cash).toBeGreaterThan(0);
    expect(s.result!.rep).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].grade).toBe('S');
    expect(h.sfx.filter((n) => n === 'separation')).toHaveLength(3);
    expect(h.sfx.filter((n) => n === 'contract')).toHaveLength(1);
    expect(h.haptics).toEqual(['light', 'medium', 'medium', 'medium']);
    expect(h.saves()).toBe(1);

    tick(mgr, 300);
    mgr.pointerDown(540, 1000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
  });

  it('④b 全部只命中 GREAT → 仍成功但评级 B，无额外震动', () => {
    const h = makeHost('T1'); // 2 级
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    igniteAndBurn(mgr);
    const s = mgr.flight!;
    expect(s.stages).toBe(2);
    for (let stage = 0; stage < 2; stage++) {
      waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.GOOD_MAX && r > FLIGHT_WINDOWS.PERFECT_MAX);
      mgr.pointerDown(540, 900);
      if (stage === 0) tick(mgr, 3);
    }
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(true);
    expect(s.result?.grade).toBe('B');
    expect(s.mult).toBeCloseTo(2.25, 6);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.haptics).toEqual(['light']);
    expect(h.sfx).toContain('cash');
  });
});

describe('V4 模拟回收 · 一指反推着陆', () => {
  it('⑤ 按住反推减速并耗油，松开后重力重新加速', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    expect(s.phase).toBe('descent');
    expect(s.altitude).toBe(2400);
    expect(s.vy).toBe(-95);
    expect(s.propellant).toBe(1);
    expect(s.throttleOn).toBe(false);

    mgr.pointerDown(400, 1000);
    expect(s.throttleOn).toBe(true);
    expect(s.hasTouched).toBe(true);
    const vy0 = s.vy;
    const p0 = s.propellant;
    mgr.update(0.5);
    expect(s.throttleOn).toBe(true);
    expect(s.vy - vy0).toBeCloseTo((LANDING.GRAVITY + LANDING.THRUST) * 0.5, 5);
    expect(s.vy).toBeGreaterThan(vy0);
    expect(s.propellant).toBeCloseTo(p0 - LANDING.FUEL_RATE * 0.5, 6);
    expect(s.altitude).toBeLessThan(2400);

    mgr.pointerUp(400, 1000);
    expect(s.throttleOn).toBe(false);
    const vy1 = s.vy;
    const p1 = s.propellant;
    mgr.update(0.5);
    expect(s.vy - vy1).toBeCloseTo(LANDING.GRAVITY * 0.5, 5);
    expect(s.vy).toBeLessThan(vy1);
    expect(s.propellant).toBeCloseTo(p1, 6);
  });

  it('⑥ 按住时左右滑动改变 vx 与预测落点；松开保留惯性，侧风持续轻推', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    const pred0 = predictedLandingOffset(s);

    // 未按住时滑动不生效
    mgr.pointerMove(200, 900);
    expect(s.vx).toBe(0);

    mgr.pointerDown(400, 900);
    mgr.pointerMove(560, 900); // 右滑 160px
    expect(s.vx).toBeCloseTo(160 * LANDING.STEER_GAIN, 6);
    const predRight = predictedLandingOffset(s);
    expect(predRight).toBeGreaterThan(pred0 + 5);
    mgr.pointerUp(560, 900);
    expect(s.throttleOn).toBe(false);
    const vxAfterRelease = s.vx;
    // 松开后惯性保持（只叠加侧风）
    mgr.update(0.5);
    expect(s.vx).toBeGreaterThan(vxAfterRelease);
    expect(s.vx).toBeCloseTo(vxAfterRelease + LANDING.WIND * 0.5, 5);
    // 松开时滑动不改变 vx
    mgr.pointerMove(100, 900);
    expect(s.vx).toBeCloseTo(vxAfterRelease + LANDING.WIND * 0.5, 5);

    // 再次按住左滑 → vx 反向
    mgr.pointerDown(600, 900);
    mgr.pointerMove(300, 900); // 左滑 300px → -15 m/s
    expect(s.vx).toBeLessThan(vxAfterRelease);
    expect(s.vx).toBeCloseTo(vxAfterRelease + LANDING.WIND * 0.5 - 300 * LANDING.STEER_GAIN, 5);
    mgr.pointerUp();
  });

  it('⑥b 无输入时轻微侧风会带来恒定横向漂移', () => {
    const mgr = new ChallengeManager();
    const h = makeHost('T3');
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    for (let i = 0; i < 60; i++) stepLanding(s, DT);
    expect(s.vx).toBeCloseTo(LANDING.WIND * 1, 4);
    // 离散积分：offset = WIND·dt²·n(n+1)/2，1s（60 帧）时为 WIND·61/120 ≈ 0.0915m
    expect(s.offset).toBeCloseTo((LANDING.WIND * 61) / 120, 6);
  });

  it('⑦ 安全触地速度 + 对准靶心 → S 级回收，慢动作/金币/landing/medium 仅一次', () => {
    const h = makeHost('T3');
    const spyL = vi.spyOn(h.sim, 'applyLandingResult');
    const spyF = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    s.altitude = 0.2;
    s.vy = -4;
    s.offset = 0;
    s.vx = 0;
    s.propellant = 1;
    mgr.update(0.1);
    expect(s.phase).toBe('result');
    expect(s.altitude).toBe(0);
    expect(s.touchdownSpeed).toBeLessThanOrEqual(LANDING.PERFECT_SPEED);
    expect(s.grade).toBe('S');
    expect(s.result?.success).toBe(true);
    expect(s.result?.grade).toBe('S');
    expect(s.result?.touchdownSpeed).toBeCloseTo(s.touchdownSpeed, 2);
    expect(s.result!.science).toBeGreaterThan(0);
    expect(s.result!.cash).toBeGreaterThan(0);
    expect(s.slowMoT).toBeGreaterThan(0);
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(spyL.mock.calls[0][0].grade).toBe('S');
    expect(spyL.mock.calls[0][0].touchdownSpeed).toBeCloseTo(s.touchdownSpeed, 5);
    expect(spyF).not.toHaveBeenCalled();
    expect(h.sfx.filter((n) => n === 'landing')).toHaveLength(1);
    expect(h.sfx).not.toContain('accident');
    expect(h.haptics).toEqual(['medium']);
    expect(h.saves()).toBe(1);
    // 金币粒子
    expect(s.particles.filter((p) => p.kind === 'gold').length).toBeGreaterThan(40);

    tick(mgr, 240);
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
    expect(h.haptics).toEqual(['medium']);
  });

  it('⑦b 安全但落点偏差大 → A/B 级仍成功、奖励较低；低速落偏甲板外 → F', () => {
    const gradeA = landingPure(-8, 30);
    expect(gradeA.grade).toBe('A');
    expect(gradeA.success).toBe(true);
    const gradeB = landingPure(-10, 5);
    expect(gradeB.grade).toBe('B');
    expect(gradeB.success).toBe(true);
    const offDeck = landingPure(-5, 70);
    expect(offDeck.grade).toBe('F');
    expect(offDeck.success).toBe(false);
  });

  it('⑧ 过快触地 → RUD 失败，走最低档保底科研并只发一次事故反馈', () => {
    const h = makeHost('T3');
    const spyL = vi.spyOn(h.sim, 'applyLandingResult');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    s.altitude = 1;
    s.vy = -60;
    s.offset = 0;
    s.vx = 0;
    mgr.update(0.1);
    expect(s.phase).toBe('result');
    expect(s.touchdownSpeed).toBeGreaterThan(LANDING.SAFE_SPEED);
    expect(s.grade).toBe('F');
    expect(s.result?.success).toBe(false);
    expect(s.result?.grade).toBe('F');
    expect(s.result!.science).toBeGreaterThan(0); // 最低档 C 的保底科研（黑匣子）
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(spyL.mock.calls[0][0].grade).toBe('C');
    expect(spyL.mock.calls[0][0].touchdownSpeed).toBeCloseTo(s.touchdownSpeed, 5);
    expect(h.sfx.filter((n) => n === 'accident')).toHaveLength(1);
    expect(h.sfx).not.toContain('landing');
    expect(h.haptics).toEqual(['heavy']);
    expect(h.saves()).toBe(1);
    expect(s.particles.some((p) => p.kind === 'fire')).toBe(true);
    expect(s.particles.some((p) => p.kind === 'smoke')).toBe(true);

    tick(mgr, 300);
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
    expect(h.haptics).toEqual(['heavy']);
  });

  it('⑨ 震动只发生在白名单瞬间：点火 light、精准抛级/安全着陆 medium、RUD heavy', () => {
    // 落地过程持续按住 2 秒：无任何震动
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    mgr.pointerDown(400, 1000);
    mgr.pointerMove(420, 1000);
    tick(mgr, 120);
    mgr.pointerMove(440, 1000);
    tick(mgr, 60);
    expect(h.haptics).toHaveLength(0);
    mgr.pointerUp();

    // GREAT 全程无 medium
    const hf = makeHost('T1');
    const mf = new ChallengeManager();
    mf.start('flight', hf.host);
    igniteAndBurn(mf);
    for (let stage = 0; stage < 2; stage++) {
      waitRing(mf, (r) => r <= FLIGHT_WINDOWS.GOOD_MAX && r > FLIGHT_WINDOWS.PERFECT_MAX);
      mf.pointerDown(540, 900);
      if (stage === 0) tick(mf, 3);
    }
    expect(mf.flight?.phase).toBe('result');
    expect(hf.haptics).toEqual(['light']);

    // 完整开局只震一次 light（ignite 倒计时期间绝不震动）
    const hi = makeHost('T6');
    const mi = new ChallengeManager();
    mi.start('flight', hi.host);
    expect(hi.haptics).toHaveLength(0);
    tick(mi, 36);
    expect(hi.haptics).toEqual(['light']);
    tick(mi, 60);
    expect(hi.haptics).toEqual(['light']);
  });
});

function landingPure(vy: number, offset: number): { grade: string; success: boolean } {
  const mgr = new ChallengeManager();
  const h = makeHost('T3');
  mgr.start('landing', h.host);
  const s = mgr.landing!;
  s.altitude = 0.2;
  s.vy = vy;
  s.offset = offset;
  s.vx = 0;
  mgr.update(0.1);
  return { grade: s.result?.grade ?? '', success: s.result?.success === true };
}

// 保证纯函数评级表与管理器结果一致
describe('V4 评级阈值一致性', () => {
  it('landingGrade 边界：S ≤6m/s 且 ≤22m；A ≤10m/s 且 ≤40m；B 其余安全；F 超 14m/s 或 >60m', () => {
    expect(landingGrade(6, 22)).toBe('S');
    expect(landingGrade(6.01, 0)).toBe('A');
    expect(landingGrade(5, 22.01)).toBe('A');
    expect(landingGrade(10, 40)).toBe('A');
    expect(landingGrade(10.01, 0)).toBe('B');
    expect(landingGrade(14, 60)).toBe('B');
    expect(landingGrade(14.01, 0)).toBe('F');
    expect(landingGrade(3, 60.01)).toBe('F');
  });
});
