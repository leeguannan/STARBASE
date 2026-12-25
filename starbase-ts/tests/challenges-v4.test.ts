import { describe, expect, it, vi } from 'vitest';
import { QA_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import { ROCKETS } from '../src/config/rockets';
import {
  ChallengeManager,
  createFlightState,
  stepFlight,
  judgeFlightTap,
  applyFlightHit,
  flightStageCount,
  flightStageDuration,
  createLandingState,
  stepLanding,
  landingGrade,
  predictedLandingOffset,
  landingRemainingTime,
  FLIGHT_BASE_DURATION,
  FLIGHT_FAST_DURATION,
  FLIGHT_GOOD_MULT,
  FLIGHT_IGNITE_SEC,
  FLIGHT_WINDOWS,
  LANDING,
  type ChallengeHost,
  type ChallengeMode,
  type FlightState,
  type LandingState,
} from '../src/challenges/Challenges';

const DT = 1 / 60;
const W = 1080;
const H = 1920;
const SAFE_TOP = 47;
const SAFE_BOTTOM = 34;

// ---------------------------------------------------------------------------
// 测试替身：host + 可记录调用次数的 Canvas 2D mock（无 DOM 依赖）
// ---------------------------------------------------------------------------

function makeHost(rocketId: FlightState['rocketId'] = 'T3', withAsds = true) {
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

interface MockCtx {
  ctx: CanvasRenderingContext2D;
  calls: Record<string, number>;
  depth: () => number;
  maxDepth: () => number;
}

function makeMockCtx(): MockCtx {
  const calls: Record<string, number> = {};
  let depth = 0;
  let maxDepth = 0;
  const store: Record<PropertyKey, unknown> = {
    globalAlpha: 1, lineWidth: 1, shadowBlur: 0, globalCompositeOperation: 'source-over',
  };
  const gradient = () => ({ addColorStop: () => {} });
  const specials: Record<string, (...args: unknown[]) => unknown> = {
    save: () => { depth += 1; maxDepth = Math.max(maxDepth, depth); },
    restore: () => { depth -= 1; },
    measureText: (t) => ({ width: String(t).length * 22 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createConicGradient: gradient,
    createPattern: gradient,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  const ctx = new Proxy(store, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && prop in specials) {
        return (...args: unknown[]) => {
          calls[prop] = (calls[prop] ?? 0) + 1;
          return specials[prop](...args);
        };
      }
      return (..._args: unknown[]) => {
        if (typeof prop === 'string') calls[prop] = (calls[prop] ?? 0) + 1;
        return undefined;
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, depth: () => depth, maxDepth: () => maxDepth };
}

function render(mgr: ChallengeManager, mock: MockCtx, time: number, safeTop = SAFE_TOP): void {
  mgr.render(mock.ctx, W, H, safeTop, SAFE_BOTTOM, time);
}

function tick(mgr: ChallengeManager, frames: number, dt = DT): void {
  for (let i = 0; i < frames; i++) mgr.update(dt);
}

function igniteAndBurn(mgr: ChallengeManager): void {
  let guard = 0;
  while (mgr.flight && mgr.flight.phase === 'ignite' && guard++ < 200) mgr.update(DT);
  expect(mgr.flight?.phase).toBe('burn');
}

function waitRing(mgr: ChallengeManager, test: (ring: number) => boolean, dt = DT): void {
  let guard = 0;
  while (mgr.flight && mgr.flight.phase === 'burn' && !test(mgr.flight.ring) && guard++ < 900) mgr.update(dt);
  expect(guard).toBeLessThan(900);
}

interface HitRect { id: string; x: number; y: number; w: number; h: number; }

function hitsOf(mgr: ChallengeManager): HitRect[] {
  return (mgr.snapshot() as { hits: HitRect[] }).hits;
}

// ---------------------------------------------------------------------------
// 发射：纯函数与参数
// ---------------------------------------------------------------------------

describe('V4 发射 · 世代阶梯与纯判定', () => {
  it('火箭世代决定抛级次数：T1–T2→2，T3–T5→3，T6–T8→4', () => {
    const ids = Object.keys(ROCKETS) as (keyof typeof ROCKETS)[];
    expect(ids.length).toBeGreaterThanOrEqual(8);
    const seen = new Map<number, string[]>();
    for (const id of ids) {
      const tier = ROCKETS[id].tier;
      const expected = tier <= 2 ? 2 : tier <= 5 ? 3 : 4;
      expect(flightStageCount(id)).toBe(expected);
      const s = createFlightState(id);
      expect(s.stages).toBe(expected);
      expect(s.stageIndex).toBe(0);
      expect(s.ring).toBe(1);
      expect(s.phase).toBe('ignite');
      expect(s.result).toBeNull();
      expect(s.mult).toBe(1);
      expect(s.combo).toBe(0);
      seen.set(expected, [...(seen.get(expected) ?? []), id]);
    }
    expect(seen.get(2)).toEqual(expect.arrayContaining(['T1', 'T2']));
    expect(seen.get(3)).toEqual(expect.arrayContaining(['T3', 'T4', 'T5']));
    expect(seen.get(4)).toEqual(expect.arrayContaining(['T6', 'T7', 'T8']));
  });

  it('越往后单环收缩越快：2.35s → 1.75s 线性收紧，末环最快', () => {
    expect(flightStageDuration(2, 0)).toBeCloseTo(FLIGHT_BASE_DURATION, 9);
    expect(flightStageDuration(2, 1)).toBeCloseTo(FLIGHT_FAST_DURATION, 9);
    expect(flightStageDuration(3, 0)).toBeCloseTo(2.35, 9);
    expect(flightStageDuration(3, 1)).toBeCloseTo(2.05, 9);
    expect(flightStageDuration(3, 2)).toBeCloseTo(1.75, 9);
    const d4 = [0, 1, 2, 3].map((i) => flightStageDuration(4, i));
    expect(d4[0]).toBeCloseTo(2.35, 9);
    expect(d4[3]).toBeCloseTo(1.75, 9);
    for (let i = 1; i < d4.length; i++) expect(d4[i]).toBeLessThan(d4[i - 1]);
    // 四次抛级的序列更密（同索引处时长/进度不同），但末环都收敛到同一基础快时长
    expect(flightStageDuration(4, 1)).toBeCloseTo(2.15, 9);
    expect(flightStageDuration(2, 1)).toBeCloseTo(FLIGHT_FAST_DURATION, 9);
    expect(flightStageDuration(4, 3)).toBeCloseTo(flightStageDuration(2, 1), 9);
  });

  it('窗口阈值：PERFECT 金区 [0.05,0.16]，GREAT 绿区 (0.16,0.30]，GOOD 偏早 (0.30,0.88]，其余忽略/烧穿', () => {
    const s = createFlightState('T3');
    s.phase = 'ignite';
    s.ring = 0.5;
    expect(judgeFlightTap(s)).toBe('ignored');
    s.phase = 'burn';
    const cases: Array<[number, string]> = [
      [1, 'ignored'], [0.99, 'ignored'], [0.8801, 'ignored'], [0.88, 'good'], [0.87, 'good'],
      [0.3001, 'good'], [0.30, 'great'], [0.29, 'great'], [0.1601, 'great'], [0.16, 'perfect'],
      [0.10, 'perfect'], [0.05, 'perfect'], [0.0499, 'rud'], [0.02, 'rud'], [0.0001, 'rud'],
    ];
    for (const [ring, expected] of cases) {
      s.ring = ring;
      expect(judgeFlightTap(s)).toBe(expected);
    }
    s.ring = 0.5;
    s.hitStop = 0.04;
    expect(judgeFlightTap(s)).toBe('ignored');
    expect(FLIGHT_WINDOWS.IGNORE_MAX).toBe(0.88);
    expect(FLIGHT_WINDOWS.GOOD_MAX).toBe(0.30);
    expect(FLIGHT_WINDOWS.PERFECT_MAX).toBe(0.16);
    expect(FLIGHT_WINDOWS.PERFECT_MIN).toBe(0.05);
  });

  it('stepFlight：0.6s 点火倒计时、环从 1 线性收缩到 0、hit-stop 冻结收缩', () => {
    const s = createFlightState('T3');
    expect(s.stageDuration).toBeCloseTo(2.35, 9);
    stepFlight(s, 0.59);
    expect(s.phase).toBe('ignite');
    expect(s.ring).toBe(1);
    stepFlight(s, 0.02);
    expect(s.phase).toBe('burn');
    expect(s.time).toBeCloseTo(0.61, 9);
    expect(s.ring).toBe(1);
    stepFlight(s, 0.4);
    expect(s.ring).toBeCloseTo(1 - 0.4 / 2.35, 9);
    s.hitStop = 0.04;
    const frozen = s.ring;
    stepFlight(s, 0.02);
    expect(s.ring).toBe(frozen);
    expect(s.hitStop).toBeCloseTo(0.02, 9);
    stepFlight(s, 0.02);
    expect(s.ring).toBe(frozen);
    expect(s.hitStop).toBe(0);
    stepFlight(s, 0.1);
    expect(s.ring).toBeLessThan(frozen);
    stepFlight(s, 5);
    expect(s.ring).toBe(0); // 到 0 后钳制，不出现负值
  });

  it('applyFlightHit：倍率累乘、连击、脱落级与完成信号', () => {
    const s = createFlightState('T1'); // 2 级
    s.phase = 'burn';
    expect(applyFlightHit(s, 'great')).toBe('next');
    expect(s.combo).toBe(1);
    expect(s.mult).toBe(1.5);
    expect(s.stageIndex).toBe(1);
    expect(s.ring).toBe(1);
    expect(s.debris).toHaveLength(1);
    expect(s.popup?.text).toBe('GREAT ×1.5!');
    expect(s.hitStop).toBe(0);
    expect(s.stageDuration).toBeCloseTo(FLIGHT_FAST_DURATION, 9);
    s.phase = 'burn';
    expect(applyFlightHit(s, 'perfect')).toBe('complete');
    expect(s.combo).toBe(2);
    expect(s.mult).toBeCloseTo(3, 9);
    expect(s.stageIndex).toBe(2);
    expect(s.popup?.text).toBe('PERFECT ×2.0!');
    expect(s.hitStop).toBeCloseTo(0.04, 9);
    expect(s.flashT).toBeGreaterThan(0);
    expect(s.shakeT).toBeGreaterThan(0);
    // 末级随箭体本身入轨，不再有“下一级箭体”可脱落；只有前 stages-1 次抛级留下翻滚残骸
    expect(s.debris).toHaveLength(1);
    expect(s.debris[0].rocketId).toBe('T1');
    expect(s.debris[0].t).toBe(0);
    expect(Math.abs(s.debris[0].dir)).toBe(1);
    expect(s.shock.map((x) => x.kind)).toEqual(['great', 'perfect']);
  });
});

// ---------------------------------------------------------------------------
// 发射：管理器流程
// ---------------------------------------------------------------------------

describe('V4 发射 · 管理器流程', () => {
  it('T6 四级全部 PERFECT → S 级，倍率 ×16，奖励只发一次', () => {
    const h = makeHost('T6');
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    const s = mgr.flight!;
    expect(s.stages).toBe(4);
    expect(s.rocketId).toBe('T6');
    igniteAndBurn(mgr);
    for (let stage = 0; stage < 4; stage++) {
      waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
      expect(s.stageIndex).toBe(stage);
      mgr.pointerDown(540, 1000);
      if (stage < 3) {
        expect(s.phase).toBe('burn');
        // 每次抛级都会产生一段翻滚残骸（残骸寿命 2.6s，旧级可能已翻滚出画面）
        expect(s.debris.length).toBeGreaterThanOrEqual(1);
        tick(mgr, 3);
      }
    }
    expect(s.phase).toBe('result');
    expect(s.combo).toBe(4);
    expect(s.mult).toBe(16);
    expect(s.perfectCount).toBe(4);
    expect(s.result?.success).toBe(true);
    expect(s.result?.grade).toBe('S');
    expect(s.result!.altitudeKm).toBeCloseTo(s.maxAltKm * 1.0, 1);
    expect(spy).toHaveBeenCalledTimes(1);
    const arg = spy.mock.calls[0][0];
    expect(arg.grade).toBe('S');
    expect(arg.altitudeKm).toBeCloseTo(s.result!.altitudeKm, 5);
    expect(arg.science).toBeGreaterThan(0);
    expect(arg.cash).toBeGreaterThan(0);
    expect(arg.rep).toBeGreaterThan(0);
    expect(h.sfx.filter((n) => n === 'separation')).toHaveLength(4);
    expect(h.sfx.filter((n) => n === 'ignition')).toHaveLength(1);
    expect(h.sfx.filter((n) => n === 'contract')).toHaveLength(1);
    expect(h.haptics).toEqual(['light', 'medium', 'medium', 'medium', 'medium']);
    expect(h.saves()).toBe(1);
    tick(mgr, 240);
    mgr.pointerDown(540, 1000);
    mgr.pointerUp();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
    expect(h.haptics).toHaveLength(5);
  });

  it('混合命中：3 级中 2 PERFECT + 1 GREAT → A 级；平均质量进入高度计算', () => {
    const h = makeHost('T4'); // tier 4 → 3 级
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    const s = mgr.flight!;
    expect(s.stages).toBe(3);
    igniteAndBurn(mgr);
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
    mgr.pointerDown(540, 1000); // perfect #1
    tick(mgr, 3);
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.GOOD_MAX && r > FLIGHT_WINDOWS.PERFECT_MAX);
    mgr.pointerDown(540, 1000); // great #1
    tick(mgr, 1);
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
    mgr.pointerDown(540, 1000); // perfect #2 → 完成
    expect(s.phase).toBe('result');
    expect(s.perfectCount).toBe(2);
    expect(s.greatCount).toBe(1);
    expect(s.mult).toBeCloseTo(2 * 1.5 * 2, 9);
    expect(s.result?.grade).toBe('A');
    expect(s.result?.success).toBe(true);
    const avgW = (2 * 2 + 1.5) / (2 * 3);
    expect(s.result!.altitudeKm).toBeCloseTo(+ (s.maxAltKm * (0.7 + 0.3 * avgW)).toFixed(1), 5);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].grade).toBe('A');
    expect(h.sfx).toContain('contract');
  });

  it('偏早 GOOD（0.30<ring≤0.88）→ 不爆炸、倍率 ×1.15；燃料烧穿（ring<0.05）→ RUD', () => {
    const h = makeHost('T3');
    const spy = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    const s = mgr.flight!;
    igniteAndBurn(mgr);
    waitRing(mgr, (r) => r <= 0.60 && r > FLIGHT_WINDOWS.GOOD_MAX);
    expect(judgeFlightTap(s)).toBe('good');
    mgr.pointerDown(540, 1000);
    expect(s.combo).toBe(1);
    expect(s.goodCount).toBe(1);
    expect(s.stageIndex).toBe(1);
    expect(s.phase).toBe('burn');
    expect(s.mult).toBeCloseTo(FLIGHT_GOOD_MULT, 6);
    expect(spy).not.toHaveBeenCalled();
    expect(h.haptics).toEqual(['light']);
    expect(h.sfx).toContain('separation');
    // 第二级等到燃料烧穿再点 → RUD；第 1 级已抛 → 保底 8 + min(7, 1*2 + 1) = 11
    tick(mgr, 1);
    waitRing(mgr, (r) => r < FLIGHT_WINDOWS.PERFECT_MIN);
    expect(s.phase).toBe('burn');
    expect(s.ring).toBeLessThan(FLIGHT_WINDOWS.PERFECT_MIN);
    expect(judgeFlightTap(s)).toBe('rud');
    mgr.pointerDown(540, 1000);
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(false);
    expect(s.result?.grade).toBe('F');
    expect(spy).toHaveBeenCalledTimes(1);
    const arg = spy.mock.calls[0][0];
    expect(arg.science).toBe(11);
    expect(arg.grade).toBeUndefined();
    expect(h.sfx.filter((n) => n === 'accident')).toHaveLength(1);
    expect(h.haptics).toEqual(['light', 'heavy']);
    expect(h.saves()).toBe(1);
    tick(mgr, 200);
    mgr.pointerDown(540, 1000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
  });

  it('stop() 清空状态，之后 update/pointer/render 均安全空转', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('flight', h.host);
    mgr.stop();
    expect(mgr.mode).toBeNull();
    expect(mgr.flight).toBeNull();
    expect(mgr.landing).toBeNull();
    expect(mgr.snapshot()).toMatchObject({ mode: null, hits: [], flight: null, landing: null });
    const mock = makeMockCtx();
    mgr.update(DT);
    mgr.pointerDown(100, 100);
    mgr.pointerMove(120, 100);
    mgr.pointerUp(120, 100);
    mgr.invokeButton('challenge:retry');
    mgr.invokeButton('challenge:exit');
    render(mgr, mock, 1);
    expect(h.sfx).toHaveLength(0);
    expect(h.haptics).toHaveLength(0);
    expect(h.exits()).toBe(0);
    expect(mock.calls.save ?? 0).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// snapshot / 命中矩形 / 按钮
// ---------------------------------------------------------------------------

describe('V4 指针与按钮命中', () => {
  it('snapshot 暴露全部约定字段；退出按钮矩形与绘制一致并始终可点', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    const mode: ChallengeMode = 'flight';
    mgr.start(mode, h.host);
    const mock = makeMockCtx();
    let snap = mgr.snapshot() as Record<string, any>;
    expect(snap.mode).toBe('flight');
    expect(snap.landing).toBeNull();
    expect(snap.flight).toMatchObject({
      phase: 'ignite', ring: 1, stageIndex: 0, stages: 3, combo: 0, mult: 1, altitudeKm: 0, result: null,
    });
    render(mgr, mock, 0.1);
    let hits = hitsOf(mgr);
    expect(hits.filter((x) => x.id === 'challenge:exit')).toHaveLength(1);
    const exit = hits.find((x) => x.id === 'challenge:exit')!;
    expect(exit).toEqual({ id: 'challenge:exit', x: W - 148, y: SAFE_TOP + 32, w: 76, h: 76 });
    // 不同 safeTop 下矩形随安全区移动
    render(mgr, mock, 0.2, 90);
    expect(hitsOf(mgr).find((x) => x.id === 'challenge:exit')).toEqual({ id: 'challenge:exit', x: W - 148, y: 122, w: 76, h: 76 });
    render(mgr, mock, 0.3, SAFE_TOP);

    // 坐标命中退出 → exitChallenge；ignite 阶段不会被当成抛级点击
    mgr.pointerDown(exit.x + exit.w / 2, exit.y + exit.h / 2);
    mgr.pointerUp();
    expect(h.exits()).toBe(1);
    expect(mgr.flight?.phase).toBe('ignite');
    expect(mgr.flight?.tapped).toBe(false);
    expect(h.sfx).toContain('click');
    // invokeButton 也可直接触发
    mgr.invokeButton('challenge:exit');
    expect(h.exits()).toBe(2);
    // 按钮之外的空白点击不会触发退出
    mgr.pointerDown(10, 1800);
    mgr.pointerUp();
    expect(h.exits()).toBe(2);

    // 进入 result：面板出现 retry + 返回，原顶部退出图标仍可点
    igniteAndBurn(mgr);
    tick(mgr, 300);
    expect(mgr.flight?.phase).toBe('result');
    render(mgr, mock, 3.2);
    hits = hitsOf(mgr);
    const retry = hits.find((x) => x.id === 'challenge:retry')!;
    expect(retry).toBeTruthy();
    expect(retry.w).toBeGreaterThanOrEqual(200);
    expect(retry.h).toBeGreaterThanOrEqual(80);
    expect(hits.filter((x) => x.id === 'challenge:exit')).toHaveLength(2);
    // 顶部退出中心命中顶部矩形
    mgr.pointerDown(exit.x + 10, exit.y + 10);
    mgr.pointerUp();
    expect(h.exits()).toBe(3);

    // 点击 retry 按钮矩形中心 → 重开新一局
    const clicksBefore = h.sfx.filter((n) => n === 'click').length;
    mgr.pointerDown(retry.x + retry.w / 2, retry.y + retry.h / 2);
    mgr.pointerUp();
    expect(h.sfx.filter((n) => n === 'click').length).toBe(clicksBefore + 1);
    expect(mgr.flight?.phase).toBe('ignite');
    expect(mgr.flight?.stageIndex).toBe(0);
    expect(mgr.flight?.ring).toBe(1);
    expect(mgr.flight?.result).toBeNull();
    expect(mgr.flight?.tapped).toBe(false);
    expect(mgr.flight?.combo).toBe(0);
    expect(mgr.flight?.mult).toBe(1);
    expect(h.exits()).toBe(3);

    // invokeButton retry 等价于按按钮
    igniteAndBurn(mgr);
    tick(mgr, 300);
    expect(mgr.flight?.phase).toBe('result');
    mgr.invokeButton('challenge:retry');
    expect(mgr.flight?.phase).toBe('ignite');
  });

  it('landing snapshot 暴露数值字段；退出按钮不触发油门；结果面板按钮可重开', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const mock = makeMockCtx();
    let snap = mgr.snapshot() as Record<string, any>;
    expect(snap.mode).toBe('landing');
    expect(snap.flight).toBeNull();
    expect(snap.landing).toMatchObject({
      phase: 'descent', altitude: 2400, vy: -95, throttleOn: false, propellant: 1, offset: 0, vx: 0,
      grade: null, touchdownSpeed: 0, result: null,
    });
    render(mgr, mock, 0.05);
    const hits = hitsOf(mgr);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toEqual({ id: 'challenge:exit', x: W - 148, y: SAFE_TOP + 32, w: 76, h: 76 });
    mgr.pointerDown(hits[0].x + 38, hits[0].y + 38);
    mgr.pointerUp();
    expect(h.exits()).toBe(1);
    expect(mgr.landing?.throttleOn).toBe(false);
    expect(h.sfx).toContain('click');
  });

  it('landing 按住时 pointerUp(x,y) 先应用终点滑动位移再松油门', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    mgr.pointerDown(300, 900);
    mgr.pointerUp(420, 900); // 松手前最后一帧位移 +120px 仍计入
    expect(s.throttleOn).toBe(false);
    expect(s.vx).toBeCloseTo(120 * LANDING.STEER_GAIN, 9);
    // 松手后 pointerMove 不再改变 vx，仅记录拖拽原点
    mgr.pointerMove(700, 900);
    expect(s.vx).toBeCloseTo(120 * LANDING.STEER_GAIN, 9);
    // 重新按下从新原点计算
    mgr.pointerDown(200, 900);
    mgr.pointerMove(150, 900);
    expect(s.vx).toBeCloseTo(120 * LANDING.STEER_GAIN - 50 * LANDING.STEER_GAIN, 9);
    mgr.pointerUp();
  });
});

// ---------------------------------------------------------------------------
// 回收：纯函数
// ---------------------------------------------------------------------------

describe('V4 回收 · 纯物理与评级', () => {
  it('createLandingState 初始值：2400m / -95m/s / 满油 / 无横向速度', () => {
    const s = createLandingState();
    expect(s.rocketId).toBe('T3');
    expect(s.phase).toBe('descent');
    expect(s.altitude).toBe(LANDING.START_ALT);
    expect(s.vy).toBe(-95);
    expect(s.throttleOn).toBe(false);
    expect(s.propellant).toBe(1);
    expect(s.offset).toBe(0);
    expect(s.vx).toBe(0);
    expect(s.grade).toBeNull();
    expect(s.touchdownSpeed).toBe(0);
    expect(s.result).toBeNull();
    expect(predictedLandingOffset(s)).toBe(0);
    expect(landingRemainingTime(s)).toBeGreaterThan(10);
    expect(landingRemainingTime(s)).toBeLessThan(15);
  });

  it('按住净减速 +48m/s²、松开 -14m/s²；推进剂耗尽后无法再点火', () => {
    const s = createLandingState();
    expect(LANDING.GRAVITY + LANDING.THRUST).toBeCloseTo(48, 9);
    s.throttleOn = true;
    stepLanding(s, 0.25);
    expect(s.vy).toBeCloseTo(-95 + 48 * 0.25, 6);
    expect(s.propellant).toBeCloseTo(1 - LANDING.FUEL_RATE * 0.25, 9);
    const v = s.vy;
    s.throttleOn = false;
    stepLanding(s, 0.25);
    expect(s.vy).toBeCloseTo(v - 14 * 0.25, 6);
    expect(s.propellant).toBeCloseTo(1 - LANDING.FUEL_RATE * 0.25, 9);

    // 烧完一箱 ≈ 10s；耗尽后按住也只是自由落体
    const dry = createLandingState();
    dry.throttleOn = true;
    for (let i = 0; i < 700; i++) stepLanding(dry, DT);
    expect(dry.propellant).toBe(0);
    expect(dry.phase).toBe('descent');
    const vyDry = dry.vy;
    const altDry = dry.altitude;
    stepLanding(dry, 0.1);
    expect(dry.vy).toBeCloseTo(vyDry + LANDING.GRAVITY * 0.1, 6);
    expect(dry.altitude).toBeLessThan(altDry + 50);
  });

  it('landingGrade 全阈值表', () => {
    expect(landingGrade(0, 0)).toBe('S');
    expect(landingGrade(6, 22)).toBe('S');
    expect(landingGrade(6, -22)).toBe('S');
    expect(landingGrade(6.0001, 0)).toBe('A');
    expect(landingGrade(5, 22.0001)).toBe('A');
    expect(landingGrade(10, 40)).toBe('A');
    expect(landingGrade(10, -40)).toBe('A');
    expect(landingGrade(10.0001, 0)).toBe('B');
    expect(landingGrade(0, 40.0001)).toBe('B');
    expect(landingGrade(14, 60)).toBe('B');
    expect(landingGrade(14.0001, 0)).toBe('F');
    expect(landingGrade(5, 60.0001)).toBe('F');
    expect(landingGrade(30, 10)).toBe('F');
    expect(LANDING.SAFE_SPEED).toBe(14);
    expect(LANDING.PERFECT_SPEED).toBe(6);
    expect(LANDING.BULLSEYE_M).toBe(22);
  });

  it('预测落点 = offset + vx × 预估剩余下落时间；按住/松开切换时读数不跳变', () => {
    const s = createLandingState();
    s.vx = 4;
    const t0 = landingRemainingTime(s);
    const p0 = predictedLandingOffset(s);
    expect(p0).toBeCloseTo(0 + 4 * t0, 9);
    s.throttleOn = true;
    expect(landingRemainingTime(s)).toBeCloseTo(t0, 9);
    expect(predictedLandingOffset(s)).toBe(p0);
    s.offset = 120;
    s.vx = 20;
    expect(predictedLandingOffset(s)).toBe(200); // 钳制
    s.altitude = 0;
    expect(landingRemainingTime(s)).toBe(0);
    expect(predictedLandingOffset(s)).toBe(120);
  });

  it('着陆腿展开阈值 220m：纯动力学不含渲染状态，altitude 剩余 <220 时渲染分支命中', () => {
    expect(LANDING.LEGS_ALT).toBe(220);
    const s = createLandingState();
    // 自由下落（不点火）穿过 220m；持续点火会先减速到 0 再上升，永远到不了阈值
    let guard = 0;
    while (s.altitude >= LANDING.LEGS_ALT && guard++ < 2000) stepLanding(s, DT);
    expect(s.altitude).toBeLessThan(LANDING.LEGS_ALT);
    expect(s.altitude).toBeGreaterThan(0);
    expect(s.vy).toBeLessThan(-95); // 仍在加速下坠
    expect(s.phase).toBe('descent');
  });
});

// ---------------------------------------------------------------------------
// 回收：自动飞行员只通过 pointer 输入完成一次 S 级回收
// ---------------------------------------------------------------------------

interface PilotResult {
  frames: number;
  touchdownSpeed: number;
  touchdownOffset: number;
  grade: string | null;
  success: boolean;
  presses: number;
  propellant: number;
  slowMoT: number;
}

/**
 * 只用公开的 pointerDown/pointerMove/pointerUp 驱动，不直接改 LandingState：
 * 竖直：反馈制导——把允许的下降速度看成高度的函数 vTarget = -sqrt(2·GUIDE_A·alt)。GUIDE_A 比实际
 * 净加速度 A=THRUST+GRAVITY 小，相当于“保守能量边界”：比边界更快就按住点火，追到边界上方就松开
 * 自由落体。点火时 vy 每秒 +A、边界每秒上移 GUIDE_A，两者之差会让速度追过边界再回落，形成逐帧
 * 开关的滑模微调（人手的“点按补油门”），接近地面时边界收敛到 0，触地速度稳定在 1–3m/s。
 * 全程只用公开指针事件，不碰任何内部字段。
 * 水平：点火期间用 PD 对准：目标 vx = -K·offset，通过 pointerMove 的 x 位移直接调 vx。
 */
function autopilotLanding(h: ReturnType<typeof makeHost>, renderEach?: MockCtx, existing?: ChallengeManager): PilotResult {
  const mgr = existing ?? new ChallengeManager();
  if (!existing) mgr.start('landing', h.host);
  const s = mgr.landing!;
  const GUIDE_A = 38; // 实测：60/45/40/30fps 下触地速度均 ≤ 安全完美线 6m/s，油耗约 0.52
  let holding = false;
  let fingers = 760;
  let presses = 0;
  let frames = 0;
  const K = 0.7;

  while (s.phase === 'descent' && frames < 60 * 90) {
    const vTarget = -Math.sqrt(2 * GUIDE_A * Math.max(0, s.altitude));
    const needBurn = s.vy < vTarget;
    if (needBurn && !holding) {
      holding = true;
      presses += 1;
      mgr.pointerDown(fingers, 1000);
    } else if (!needBurn && holding) {
      mgr.pointerUp(fingers, 1000);
      holding = false;
    }
    mgr.update(DT);
    frames += 1;
    if (renderEach) render(mgr, renderEach, frames * DT);
    if (s.phase !== 'descent') break;
    if (holding && s.throttleOn) {
      const vxWanted = Math.max(-10, Math.min(10, -K * s.offset));
      const dv = vxWanted - s.vx;
      const nx = Math.min(1060, Math.max(20, fingers + dv / LANDING.STEER_GAIN));
      if (Math.abs(nx - fingers) > 1e-6) {
        fingers = nx;
        mgr.pointerMove(fingers, 1000);
      }
    }
  }
  if (holding) mgr.pointerUp(fingers, 1000);
  return {
    frames, touchdownSpeed: s.touchdownSpeed, touchdownOffset: s.touchdownOffset,
    grade: s.grade, success: s.result?.success === true, presses, propellant: s.propellant, slowMoT: s.slowMoT,
  };
}

describe('V4 回收 · 可玩性与完整流程', () => {
  it('纯按住/松开即可完成 S 级回收（自动飞行员只发 pointer 事件），金币/震动/奖励一次', () => {
    const h = makeHost('T3');
    const spyL = vi.spyOn(h.sim, 'applyLandingResult');
    const spyF = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    // 反馈制导：只用公开指针输入逐帧开/关油门。允许下降速度边界 vTarget = -sqrt(2·GUIDE_A·alt)，
    // GUIDE_A=38 小于实际净加速度 A=48：点火时 vy 追得比边界快，越过边界就松开，形成逐帧点按的
    // 滑模微调；接近地面边界收敛到 0，于是能稳稳压到 6m/s 的 S 级线内。
    // 横向在点火帧内做 PD：目标 vx = -K·offset，用 pointerMove 的位移直接改变 vx。
    const GUIDE_A = 38;
    const K = 0.7;
    let holding = false;
    let presses = 0;
    let fingers = 760;
    let frames = 0;
    let touchedGround = false;
    let landedAtFrame = 0;
    while (s.phase === 'descent' && frames < 60 * 90) {
      expect(h.haptics).toHaveLength(0); // 下降途中绝不震动
      const vTarget = -Math.sqrt(2 * GUIDE_A * Math.max(0, s.altitude));
      const needBurn = s.vy < vTarget;
      if (needBurn && !holding) {
        holding = true;
        presses += 1;
        mgr.pointerDown(fingers, 1000);
      } else if (!needBurn && holding) {
        mgr.pointerUp(fingers, 1000);
        holding = false;
      }
      mgr.update(DT);
      frames += 1;
      if (s.phase !== 'descent') { touchedGround = true; landedAtFrame = frames; break; }
      if (holding && s.throttleOn) {
        const vxWanted = Math.max(-10, Math.min(10, -K * s.offset));
        const nx = Math.min(1060, Math.max(20, fingers + (vxWanted - s.vx) / LANDING.STEER_GAIN));
        if (Math.abs(nx - fingers) > 1e-6) {
          fingers = nx;
          mgr.pointerMove(fingers, 1000);
        }
      }
    }
    if (holding) mgr.pointerUp(fingers, 1000);
    expect(touchedGround).toBe(true);
    expect(presses).toBeGreaterThanOrEqual(3); // 真的是逐帧点按微调，而不是按住不放
    expect(touchedGround).toBe(true);
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(true);
    expect(s.grade).toBe('S');
    expect(s.touchdownSpeed).toBeLessThanOrEqual(LANDING.PERFECT_SPEED);
    expect(Math.abs(s.touchdownOffset)).toBeLessThanOrEqual(LANDING.BULLSEYE_M);
    expect(frames).toBeLessThan(60 * 30); // 一局约 15–20s，不是拖沓的一分钟
    expect(s.propellant).toBeGreaterThan(0.25); // 正常回收后仍有可见余量
    expect(s.propellant).toBeLessThan(0.85); // 确实消耗了推进剂
    expect(s.slowMoT).toBeGreaterThan(0); // S 级慢动作定格
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(spyL.mock.calls[0][0]).toEqual({ grade: 'S', touchdownSpeed: s.touchdownSpeed });
    expect(spyF).not.toHaveBeenCalled();
    expect(h.sfx).toEqual(['landing']);
    expect(h.haptics).toEqual(['medium']);
    expect(h.saves()).toBe(1);

    // 慢动作与金币喷泉阶段：不重复发奖、不重复震动
    // 触地瞬间金币喷泉已生成（S 成功 110 枚金色粒子），随后在慢动作里缓缓散开
    expect(s.particles.filter((p) => p.kind === 'gold').length).toBeGreaterThan(0);
    for (let i = 0; i < 180; i++) {
      mgr.update(DT);
      expect(h.haptics).toEqual(['medium']);
    }
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);
    expect(h.sfx).toEqual(['landing']);
    // 金币粒子曾经存在并逐步消散（3s 后已全部燃尽离场）
    expect(s.particles.length).toBe(0);
    expect(landedAtFrame).toBe(frames);
  });

  it('落点不修正时漂移仍在甲板内但拿不到 S；说明侧风可调且有挑战但非必死', () => {
    // 用纯函数模拟：一路只做竖直点火保持（不横滑）
    const s = createLandingState();
    // 简化：自由下落 12s 的横向漂移
    for (let i = 0; i < 12 * 60; i++) stepLanding(s, DT);
    expect(s.offset).toBeGreaterThan(10);
    expect(s.offset).toBeLessThan(LANDING.DECK_HALF_M);
    expect(Math.abs(s.vx)).toBeLessThan(4);
  });

  it('未建成 ASDS：成功走 applyFlightResult 兜底奖励，失败仍有 8 科研保底且只结算一次', () => {
    const h = makeHost('T3', false);
    const spyL = vi.spyOn(h.sim, 'applyLandingResult');
    const spyF = vi.spyOn(h.sim, 'applyFlightResult');
    const mgr = new ChallengeManager();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    s.altitude = 0.2;
    s.vy = -4;
    s.offset = 0;
    s.vx = 0;
    mgr.update(0.1);
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(true);
    expect(s.result?.grade).toBe('S');
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(spyF).toHaveBeenCalledTimes(1);
    expect(spyF.mock.calls[0][0].science).toBeGreaterThanOrEqual(36);
    expect(s.result!.science).toBeGreaterThanOrEqual(36);
    expect(h.sfx).toEqual(['landing']);
    expect(h.haptics).toEqual(['medium']);
    tick(mgr, 200);
    expect(spyL).toHaveBeenCalledTimes(1);
    expect(spyF).toHaveBeenCalledTimes(1);
    expect(h.saves()).toBe(1);

    const h2 = makeHost('T3', false);
    const spyL2 = vi.spyOn(h2.sim, 'applyLandingResult');
    const spyF2 = vi.spyOn(h2.sim, 'applyFlightResult');
    const m2 = new ChallengeManager();
    m2.start('landing', h2.host);
    const s2 = m2.landing!;
    s2.altitude = 0.2;
    s2.vy = -70;
    m2.update(0.1);
    expect(s2.result?.success).toBe(false);
    expect(s2.result?.grade).toBe('F');
    expect(spyL2).toHaveBeenCalledTimes(1);
    expect(spyF2).toHaveBeenCalledTimes(1);
    expect(spyF2.mock.calls[0][0].science).toBe(8);
    expect(s2.result!.science).toBeGreaterThanOrEqual(8);
    expect(h2.sfx).toEqual(['accident']);
    expect(h2.haptics).toEqual(['heavy']);
    tick(m2, 240);
    expect(spyL2).toHaveBeenCalledTimes(1);
    expect(spyF2).toHaveBeenCalledTimes(1);
    expect(h2.saves()).toBe(1);
  });

  it('低空触地：altitude ≤ 0 时钳制为 0 并计算 touchdownSpeed / grade；落偏甲板判 F', () => {
    const s = createLandingState();
    s.altitude = 0.2;
    s.vy = -4;
    s.offset = 70; // 超出甲板半宽 60m
    s.vx = 0;
    stepLanding(s, 0.1);
    expect(s.altitude).toBe(0);
    expect(s.phase).toBe('result');
    expect(s.grade).toBe('F');
    expect(s.touchdownSpeed).toBeCloseTo(5.4, 6);
    expect(s.touchdownOffset).toBeGreaterThan(70);
    expect(s.touchdownOffset).toBeLessThan(70.01);
    expect(s.slowMoT).toBe(0);
    expect(s.throttleOn).toBe(false);
    expect(s.engineOn).toBe(false);
    expect(s.particles.some((p) => p.kind === 'fire')).toBe(true);
    expect(s.particles.some((p) => p.kind === 'smoke')).toBe(true);
    // 已结算后继续推进不会再次触地
    const speed = s.touchdownSpeed;
    for (let i = 0; i < 60; i++) stepLanding(s, DT);
    expect(s.touchdownSpeed).toBe(speed);
    expect(s.phase).toBe('result');
  });
});

// ---------------------------------------------------------------------------
// 渲染冒烟：纯 Canvas mock，验证全流程绘制不抛错、save/restore 平衡、hits 完整
// ---------------------------------------------------------------------------

describe('V4 渲染冒烟（Canvas 2D mock）', () => {
  it('flight：ignite → burn → PERFECT/GREAT 特效 → result 全程绘制，save/restore 平衡且不触发震动', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    const mock = makeMockCtx();
    mgr.start('flight', h.host);
    const s = mgr.flight!;
    let time = 0;
    const stepAndRender = (dt = DT) => {
      mgr.update(dt);
      time += dt;
      render(mgr, mock, time);
      expect(mock.depth()).toBe(0);
    };
    for (let i = 0; i < 40; i++) stepAndRender();
    expect(s.phase).toBe('burn');
    expect(hitsOf(mgr).map((x) => x.id)).toEqual(['challenge:exit']);

    // 第一次 PERFECT（末端金区）
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
    mgr.pointerDown(540, 1100);
    mgr.pointerUp();
    expect(s.popup?.kind).toBe('perfect');
    expect(s.hitStop).toBeGreaterThan(0);
    expect(s.popup?.text).toBe('PERFECT ×2.0!');
    for (let i = 0; i < 20; i++) stepAndRender(); // 顿帧 + 激波 + 脱落级翻滚
    // 第二次 GREAT（绿区）
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.GOOD_MAX && r > FLIGHT_WINDOWS.PERFECT_MAX);
    mgr.pointerDown(540, 1100);
    mgr.pointerUp();
    expect(s.popup?.kind).toBe('great');
    for (let i = 0; i < 20; i++) stepAndRender();
    // 第三次 PERFECT → result
    waitRing(mgr, (r) => r <= FLIGHT_WINDOWS.PERFECT_MAX && r >= FLIGHT_WINDOWS.PERFECT_MIN);
    mgr.pointerDown(540, 1100);
    mgr.pointerUp();
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(true);
    for (let i = 0; i < 150; i++) stepAndRender();
    expect(hitsOf(mgr).map((x) => x.id).sort()).toEqual(['challenge:exit', 'challenge:exit', 'challenge:retry']);
    expect(mock.depth()).toBe(0);
    expect(mock.maxDepth()).toBeGreaterThan(2);
    expect(mock.calls.createLinearGradient ?? 0).toBeGreaterThan(20);
    expect(mock.calls.createRadialGradient ?? 0).toBeGreaterThan(20);
    expect(mock.calls.arc ?? 0).toBeGreaterThan(100);
    // 整个成功流程只有 ignition light + 每次 perfect medium，且各只发生一帧
    expect(h.haptics).toEqual(['light', 'medium', 'medium']);
  });

  it('flight：超时 RUD → 烟花/烟雾/抖动 → 结算面板全程绘制；再次进入 RUD 重开无残留', () => {
    const h = makeHost('T1');
    const mgr = new ChallengeManager();
    const mock = makeMockCtx();
    mgr.start('flight', h.host);
    const s = mgr.flight!;
    let time = 0;
    for (let i = 0; i < 37; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(s.phase).toBe('burn');
    let frames = 0;
    while (s.phase === 'burn' && frames++ < 300) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(false);
    expect(s.popup?.text).toBe('RUD');
    for (let i = 0; i < 160; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(mock.depth()).toBe(0);
    expect(hitsOf(mgr).map((x) => x.id).sort()).toEqual(['challenge:exit', 'challenge:exit', 'challenge:retry']);
    const retry = hitsOf(mgr).find((x) => x.id === 'challenge:retry')!;
    mgr.pointerDown(retry.x + retry.w / 2, retry.y + retry.h / 2);
    mgr.pointerUp();
    // retry 会新建一局状态，必须读取 mgr.flight 的新引用
    const fresh = mgr.flight!;
    expect(fresh).not.toBe(s);
    expect(fresh.phase).toBe('ignite');
    expect(fresh.debris).toHaveLength(0);
    expect(fresh.shock).toHaveLength(0);
    expect(fresh.popup).toBeNull();
    for (let i = 0; i < 45; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(fresh.phase).toBe('burn');
    expect(mock.depth()).toBe(0);
  });

  it('landing：无输入下坠 → 按住点火/横滑 → S 级慢动作金币雨 → 结束全程绘制', () => {
    const h = makeHost('T3');
    const spy = vi.spyOn(h.sim, 'applyLandingResult');
    const mgr = new ChallengeManager();
    const mock = makeMockCtx();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    let time = 0;
    for (let i = 0; i < 220; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(s.phase).toBe('descent');
    expect(mock.depth()).toBe(0);
    expect(mock.calls.ellipse ?? 0).toBeGreaterThan(50); // 海面波浪/驳船
    expect(mock.calls.arc ?? 0).toBeGreaterThan(100);
    mgr.pointerDown(760, 1000);
    for (let i = 0; i < 30; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    mgr.pointerMove(700, 1000);
    for (let i = 0; i < 100; i++) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(s.altitude).toBeLessThan(2400);
    expect(s.propellant).toBeLessThan(1);
    expect(mock.depth()).toBe(0);

    // 通过公开输入继续完成着陆：复用自动飞行员的目标逻辑（从全新一局开始逐帧渲染）
    const h2 = makeHost('T3');
    const mgr2 = new ChallengeManager();
    const mock2 = makeMockCtx();
    mgr2.start('landing', h2.host);
    const pilot = autopilotLanding(h2, mock2, mgr2);
    expect(pilot.success).toBe(true);
    expect(pilot.grade).toBe('S');
    expect(pilot.presses).toBeGreaterThanOrEqual(3);
    expect(mock2.depth()).toBe(0);
    expect(mock2.calls.createRadialGradient ?? 0).toBeGreaterThan(5);
    const s2 = mgr2.landing!;
    expect(s2.particles.filter((p) => p.kind === 'gold').length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled(); // 第一个管理器仅做视觉冒烟，未触地
  });

  it('landing：高速坠毁 RUD 火球与失败面板绘制；pointer 命中结果面板 retry 重开', () => {
    const h = makeHost('T3');
    const mgr = new ChallengeManager();
    const mock = makeMockCtx();
    mgr.start('landing', h.host);
    const s = mgr.landing!;
    mgr.pointerDown(540, 1000);
    mgr.pointerMove(300, 1000);
    for (let i = 0; i < 90; i++) { mgr.update(DT); render(mgr, mock, i * DT); }
    mgr.pointerUp();
    expect(s.phase).toBe('descent');
    // 直接推进到高速触地（纯等待自由落体太久，这里把状态放到低空高速）
    s.altitude = 2;
    s.vy = -80;
    s.throttleOn = true;
    let time = 0;
    while (s.phase === 'descent' && time < 2) { mgr.update(DT); time += DT; render(mgr, mock, time); }
    expect(s.phase).toBe('result');
    expect(s.result?.success).toBe(false);
    expect(s.grade).toBe('F');
    expect(h.sfx).toEqual(['accident']);
    expect(h.haptics).toEqual(['heavy']);
    for (let i = 0; i < 180; i++) { mgr.update(DT); render(mgr, mock, time + i * DT); }
    expect(mock.depth()).toBe(0);
    const hits = hitsOf(mgr);
    const retry = hits.find((x) => x.id === 'challenge:retry')!;
    expect(retry).toBeTruthy();
    // 结果界面最上层: 点 retry → 新一局 descent，奖励不重发
    mgr.pointerDown(retry.x + retry.w / 2, retry.y + retry.h / 2);
    mgr.pointerUp();
    const fresh = mgr.landing!;
    expect(fresh).not.toBe(s);
    expect(fresh.phase).toBe('descent');
    expect(fresh.result).toBeNull();
    expect(fresh.altitude).toBe(2400);
    expect(fresh.vy).toBe(-95);
    expect(fresh.propellant).toBe(1);
    expect(h.haptics).toEqual(['heavy']);
    expect(h.saves()).toBe(1);
    mgr.update(DT);
    render(mgr, mock, 99);
    expect(mock.depth()).toBe(0);
  });
});
