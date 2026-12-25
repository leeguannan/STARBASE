/**
 * V4.2 终极封版回归测试。
 *
 * 覆盖本次封版的四类硬性断言：
 *  1. 补给页「每小时离线收益」与 GameSimulation.applyOfflineRewards(1 小时) 实际入账严格一致（防 60 倍回归）；
 *  2. 新档前 2 发常规档静默保底成功，第 3 发恢复真实可靠率判定；
 *  3. 一屏装得下的子页面溢出量恒为 0（右下角不再出现多余的 ↓ 箭头）；
 *  4. WeChatPlatform.showRewardedAd 的状态机（有/无 adUnitId、isEnded true/false、防连点锁）。
 */
import { describe, expect, it } from 'vitest';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';
import { ROCKETS } from '../src/config/rockets';
import { offlineCashSplit, offlineHourlyCash } from '../src/core/formulas';
import { nextRandom } from '../src/core/state';
import { Ui, type UiHost, type HitRegion } from '../src/ui/UIKit';
import { renderMissions } from '../src/ui/MissionsScreen';
import { renderOrbit } from '../src/ui/OrbitScreen';
import { renderSupplies } from '../src/ui/SuppliesScreen';
import { WeChatPlatform } from '../src/platform/WeChatPlatform';
import {
  AD_BUSY_REASON,
  AD_LOAD_FAILED_REASON,
  AD_NOT_FINISHED_REASON,
  WECHAT_AD_UNIT_IDS,
} from '../src/config/ads';

const NOW = 1735000000000;
const SEED = 20250308;

const W = 1080;
// 真机验收主视口 390×844（dpr 2）→ 逻辑高度 = 1080 × 844 / 390 ≈ 2337。
const H = 2337;
// 微信端安全区（粗指针设备）上边距 46 / 下边距 24（逻辑像素）。
const SAFE_TOP = 46;
const SAFE_BOTTOM = 24;
const TOP_H = 96;
const TAB_H = 124;
const CLIP_TOP = SAFE_TOP + TOP_H;
const CLIP_BOTTOM = H - SAFE_BOTTOM - TAB_H;
// 窄屏 360×640 → 逻辑高度 1920。
const SHORT_H = 1920;

// ---------------------------------------------------------------------------
// 测试替身
// ---------------------------------------------------------------------------

function makeMockCtx(): CanvasRenderingContext2D {
  const store: Record<PropertyKey, unknown> = {
    globalAlpha: 1, lineWidth: 1, shadowBlur: 0, globalCompositeOperation: 'source-over',
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
  };
  const gradient = () => ({ addColorStop: () => {} });
  const specials: Record<string, (...args: unknown[]) => unknown> = {
    save: () => {},
    restore: () => {},
    measureText: (t: unknown) => ({ width: String(t).length * 22 }),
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
        return (...args: unknown[]) => specials[prop](...args);
      }
      return () => undefined;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return ctx as unknown as CanvasRenderingContext2D;
}

interface FakeHost {
  host: UiHost;
  hits: HitRegion[];
  toasts: string[];
}

function makeHost(sub: string, sim: GameSimulation): FakeHost {
  const hits: HitRegion[] = [];
  const toasts: string[] = [];
  const host = {
    sim,
    platform: {
      kind: 'web',
      showRewardedAd: async () => ({ rewarded: true }),
    },
    batch: 1,
    setBatch: () => {},
    state: sim.state,
    stats: sim.stats(),
    time: 0,
    now: NOW,
    hits,
    pressedId: null,
    safe: {
      top: SAFE_TOP, bottom: SAFE_BOTTOM, left: 0, right: 0,
      capsule: null, wechatSim: false, dynamicIsland: null,
      logicalHeight: H, logicalWidth: W,
    },
    safeTop: SAFE_TOP,
    safeBottom: SAFE_BOTTOM,
    toast: (text: string) => { toasts.push(text); },
    sfx: () => {},
    haptic: () => {},
    saveSoon: () => {},
    switchTab: () => {},
    setSubtab: () => {},
    subOf: () => sub,
    openModal: () => {},
    closeModal: () => {},
    settings: { bgm: true, sfx: true, haptics: true },
    setSetting: () => {},
    startChallenge: () => {},
    requestPrestige: () => {},
  } as unknown as UiHost;
  return { host, hits, toasts };
}

function richSim(): GameSimulation {
  const sim = GameSimulation.fresh(NOW, TESTING_ECONOMY, SEED);
  sim.completeTutorial();
  sim.setAutoLaunch(false);
  sim.debugGrant({ cash: 1e9, science: 1e6, rep: 1e5 });
  return sim;
}

/** 在真实整备循环中把 T1 准备好；此阶段不触碰 RNG。 */
function readyT1(sim: GameSimulation): void {
  const slot = sim.state.pipeline.pads.pad1;
  let guard = 0;
  while ((!slot.rocketOnPad || slot.prepProgress < 1 - 1e-9 || slot.fuelLoaded < ROCKETS.T1.fuelNeeded - 1e-6) && guard++ < 3000) sim.tick(0.25);
  expect(slot.rocketOnPad).toBe(true);
}

/** 寻找一个下一次 nextRandom(state) 落在指定区间的起始 rngState。 */
function rngBefore(predicate: (roll: number) => boolean): number {
  const probe = { rngState: 0 } as { rngState: number };
  for (let s = 1; s < 200000; s++) {
    probe.rngState = s;
    if (predicate(nextRandom(probe as never))) return s;
  }
  throw new Error('no rng seed found');
}

/** 等待飞行结算（成功或失败）。 */
function settleFlight(sim: GameSimulation): void {
  let guard = 0;
  while (sim.state.pipeline.pads.pad1.flight && guard++ < 3000) sim.tick(0.25);
  expect(sim.state.pipeline.pads.pad1.flight).toBeNull();
}

// ---------------------------------------------------------------------------
// 1. 离线每小时收益：展示口径 == 结算口径（防 60 倍回归）
// ---------------------------------------------------------------------------

describe('V4.2 · 补给页离线时薪与真实结算严格一致', () => {
  it('未开启自动发射时：展示时薪 == 结算 1 小时入账（站收口径）', () => {
    const sim = richSim();
    sim.state.station.core = { built: true, level: 1 };
    sim.invalidate();
    const s = sim.stats();
    expect(s.stationCashPerMin).toBeGreaterThan(0);

    const shown = offlineHourlyCash(sim.state, s);
    // 60 倍回归防线：闭式公式必须与展示口径同量级（旧 Bug 会差 60 倍或 1/60）
    const closedForm = Math.floor((s.stationCashPerMin / 60) * 3600 * s.offlineEfficiency);
    expect(shown).toBe(closedForm);
    expect(shown).toBeGreaterThan(0);

    const cash0 = sim.state.cash;
    const report = sim.applyOfflineRewards(3600);
    expect(report).not.toBeNull();
    expect(report!.creditedSec).toBe(3600);
    expect(report!.cash).toBe(shown);
    expect(sim.state.cash - cash0).toBe(shown);
  });

  it('开启自动发射时：展示时薪仍与结算 1 小时入账严格一致（自动发射按整次计入）', () => {
    const sim = richSim();
    sim.state.station.core = { built: true, level: 1 };
    sim.state.facilities.factory.built = true;
    sim.state.autoLaunch = true;
    sim.invalidate();
    const s = sim.stats();

    const split = offlineCashSplit(sim.state, s, 3600);
    expect(split.stationCash).toBeGreaterThan(0);
    expect(split.autoLaunches).toBeGreaterThan(0);
    const shown = offlineHourlyCash(sim.state, s);
    expect(shown).toBe(split.stationCash + split.autoCash);

    const cash0 = sim.state.cash;
    const report = sim.applyOfflineRewards(3600);
    expect(report).not.toBeNull();
    expect(report!.cash).toBe(shown);
    expect(sim.state.cash - cash0).toBe(shown);
  });

  it('结算 1 小时与展示值在任何离线时长下都不产生 60 倍漂移', () => {
    const sim = richSim();
    sim.state.station.core = { built: true, level: 1 };
    sim.invalidate();
    const s = sim.stats();
    const shown = offlineHourlyCash(sim.state, s);
    const cash0 = sim.state.cash;
    sim.applyOfflineRewards(3600);
    expect(sim.state.cash - cash0).toBe(shown);
    // 老 Bug 的量级：把「每分钟」当「每秒」再乘 3600 会得到 60 倍的荒谬数字。
    expect(shown).toBeLessThan((s.stationCashPerMin * 3600 * s.offlineEfficiency) / 10);
  });
});

// ---------------------------------------------------------------------------
// 2. 新档前 2 发静默保底成功
// ---------------------------------------------------------------------------

describe('V4.2 · 新档前两发静默保底', () => {
  it('常规档前 2 发即使随机数落在失败区间也必定成功', () => {
    const sim = richSim();
    expect(sim.state.launchesTotal).toBe(0);

    for (let i = 0; i < 2; i++) {
      readyT1(sim);
      // 强制下一次掷骰落在「必定失败」区间：若无保底，这里必然炸箭。
      sim.state.rngState = rngBefore((r) => r > 0.999);
      expect(sim.firePad('pad1', true).ok).toBe(true);
      const flight = sim.state.pipeline.pads.pad1.flight!;
      expect(flight.success).toBe(true);
      settleFlight(sim);
      expect(sim.state.lastLaunch!.success).toBe(true);
      expect(sim.state.launchesSucceeded).toBe(i + 1);
    }
    expect(sim.state.launchesTotal).toBe(2);
  });

  it('第 3 发恢复真实可靠率判定：随机失败即失败（并进入检修）', () => {
    const sim = richSim();
    // 先打满两次保底
    for (let i = 0; i < 2; i++) {
      readyT1(sim);
      sim.state.rngState = rngBefore((r) => r > 0.999);
      expect(sim.firePad('pad1', true).ok).toBe(true);
      settleFlight(sim);
    }
    expect(sim.state.launchesTotal).toBe(2);

    readyT1(sim);
    sim.state.rngState = rngBefore((r) => r > 0.999);
    expect(sim.firePad('pad1', true).ok).toBe(true);
    const flight = sim.state.pipeline.pads.pad1.flight!;
    expect(flight.success).toBe(false);
    settleFlight(sim);
    expect(sim.state.lastLaunch!.success).toBe(false);
    expect(sim.state.pipeline.pads.pad1.maintenance).not.toBeNull();
  });

  it('保底只在常规档生效：非 0 风险档不享受静默保护', () => {
    const sim = richSim();
    sim.setRiskTier(1);
    readyT1(sim);
    sim.state.rngState = rngBefore((r) => r > 0.999);
    expect(sim.firePad('pad1', true).ok).toBe(true);
    expect(sim.state.pipeline.pads.pad1.flight!.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 3. 短页面溢出量恒为 0（无多余 ↓ 箭头）
// ---------------------------------------------------------------------------

describe('V4.2 · 一屏装得下的子页面无溢出', () => {
  const cases: Array<{ name: string; tab: 'missions' | 'orbit' | 'supplies'; sub: string }> = [
    { name: '合同', tab: 'missions', sub: 'contracts' },
    { name: '空间站', tab: 'orbit', sub: 'station' },
    { name: '远征', tab: 'orbit', sub: 'expeditions' },
    { name: '新纪元', tab: 'orbit', sub: 'prestige' },
    { name: '离线', tab: 'supplies', sub: 'offline' },
    { name: '签到', tab: 'supplies', sub: 'daily' },
    { name: '宝箱', tab: 'supplies', sub: 'chests' },
    { name: '加速', tab: 'supplies', sub: 'boost' },
  ];

  for (const c of cases) {
    it(`${c.name}页在 1080×2337 逻辑分辨率下溢出量为 0`, () => {
      const sim = richSim();
      // 解锁全部子页（远征需要机库、乘员/挑战需要相应设施）
      sim.state.facilities.vab.built = true;
      sim.state.launchesTotal = Math.max(sim.state.launchesTotal, 6);
      sim.state.facilities.asds.built = true;
      sim.invalidate();
      const { host } = makeHost(c.sub, sim);
      const ctx = makeMockCtx();
      const ui = new Ui(ctx, host, W, H, 0);
      const overflow =
        c.tab === 'missions' ? renderMissions(ui, host, CLIP_TOP, CLIP_BOTTOM, 0)
        : c.tab === 'orbit' ? renderOrbit(ui, host, CLIP_TOP, CLIP_BOTTOM, 0)
        : renderSupplies(ui, host, CLIP_TOP, CLIP_BOTTOM, 0);
      expect(overflow).toBe(0);
    });
  }

  it('空间站页在核心舱已建成（出现批量操作胶囊）时仍然零溢出', () => {
    const sim = richSim();
    sim.state.station.core = { built: true, level: 1 };
    sim.invalidate();
    const { host } = makeHost('station', sim);
    const ui = new Ui(makeMockCtx(), host, W, H, 0);
    expect(renderOrbit(ui, host, CLIP_TOP, CLIP_BOTTOM, 0)).toBe(0);
  });

  it('溢出公式 = 内容真实底边 - 可视区底边（可视区缩 200px → 溢出恰好 +200，且 scrollY 不参与）', () => {
    const sim = richSim();
    const { host } = makeHost('station', sim);
    const ui = new Ui(makeMockCtx(), host, W, H, 0);
    const full = renderOrbit(ui, host, CLIP_TOP, CLIP_BOTTOM, 0);
    expect(full).toBe(0);
    const ui2 = new Ui(makeMockCtx(), host, W, H, 0);
    const squeezed = renderOrbit(ui2, host, CLIP_TOP, 1200, 0);
    const squeezed2 = renderOrbit(ui2, host, CLIP_TOP, 1000, 0);
    expect(squeezed).toBeGreaterThan(0);
    expect(squeezed2 - squeezed).toBe(200);
    // scrollY 不参与溢出量计算：滚动 300px 后溢出量不变（公式里必须把 scrollY 加回）
    const ui3 = new Ui(makeMockCtx(), host, W, H, 0);
    expect(renderOrbit(ui3, host, CLIP_TOP, 1200, 300)).toBe(squeezed);
  });

  it('窄屏 360×640（逻辑高度 1920）下超出部分如实计入溢出量', () => {
    const sim = richSim();
    const { host } = makeHost('station', sim);
    const ui = new Ui(makeMockCtx(), host, W, SHORT_H, 0);
    const shortClipBottom = SHORT_H - SAFE_BOTTOM - TAB_H;
    const overflow = renderOrbit(ui, host, CLIP_TOP, shortClipBottom, 0);
    expect(overflow).toBeGreaterThan(0);
  });

  it('滚动到底部后溢出量仍为 0（内容总底边不随 scrollY 漂移）', () => {
    const sim = richSim();
    const { host } = makeHost('offline', sim);
    const ctx = makeMockCtx();
    const ui = new Ui(ctx, host, W, H, 0);
    const overflow = renderSupplies(ui, host, CLIP_TOP, CLIP_BOTTOM, 0);
    expect(overflow).toBe(0);
    // 用一个伪造的 scrollY 再次渲染，溢出量必须一致（说明公式含 scrollY）
    const ui2 = new Ui(makeMockCtx(), host, W, H, 0);
    const overflow2 = renderSupplies(ui2, host, CLIP_TOP, CLIP_BOTTOM, 300);
    expect(overflow2).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 4. 微信激励视频广告状态机
// ---------------------------------------------------------------------------

interface FakeAd {
  load: () => Promise<void>;
  show: () => Promise<void>;
  onClose: (cb: (res?: { isEnded?: boolean }) => void) => void;
  offClose: (cb: (res?: { isEnded?: boolean }) => void) => void;
  onError: (cb: (err: unknown) => void) => void;
  offError: (cb: (err: unknown) => void) => void;
  destroy: () => void;
}

function makeFakeAd(opts: { isEnded: boolean; fail?: 'load' | 'show' }): { ad: FakeAd; destroyed: () => number } {
  let closeCb: ((res?: { isEnded?: boolean }) => void) | null = null;
  let destroyCount = 0;
  const ad: FakeAd = {
    load: async () => { if (opts.fail === 'load') throw new Error('load failed'); },
    show: async () => {
      if (opts.fail === 'show') throw new Error('show failed');
      setTimeout(() => closeCb?.({ isEnded: opts.isEnded }), 0);
    },
    onClose: (cb) => { closeCb = cb; },
    offClose: () => { closeCb = null; },
    onError: () => {},
    offError: () => {},
    destroy: () => { destroyCount += 1; },
  };
  return { ad, destroyed: () => destroyCount };
}

function makeWechatPlatform(): { platform: WeChatPlatform; bgm: string[] } {
  const platform = Object.create(WeChatPlatform.prototype) as WeChatPlatform;
  const bgm: string[] = [];
  (platform as unknown as { adShowing: boolean }).adShowing = false;
  (platform as unknown as { audioBackend: unknown }).audioBackend = {
    pauseBgm: () => { bgm.push('pause'); },
    resumeBgm: () => { bgm.push('resume'); },
  };
  return { platform, bgm };
}

describe('V4.2 · 微信激励视频适配层状态机', () => {
  it('adUnitId 为空（开发验收期）→ 直接放行，且不创建广告实例', async () => {
    const { platform, bgm } = makeWechatPlatform();
    let created = 0;
    (globalThis as unknown as { wx: unknown }).wx = {
      createRewardedVideoAd: () => { created += 1; return makeFakeAd({ isEnded: true }).ad; },
    };
    const res = await platform.showRewardedAd('offline_double');
    expect(res).toEqual({ rewarded: true });
    expect(created).toBe(0);
    expect(bgm).toEqual([]);
    delete (globalThis as unknown as { wx?: unknown }).wx;
  });

  it('完整看完广告（isEnded=true）→ 发奖，BGM 暂停/恢复各一次，实例单例复用不销毁', async () => {
    const { platform, bgm } = makeWechatPlatform();
    const { ad, destroyed } = makeFakeAd({ isEnded: true });
    let opts: { adUnitId: string } | null = null;
    (globalThis as unknown as { wx: unknown }).wx = {
      createRewardedVideoAd: (o: { adUnitId: string }) => { opts = o; return ad; },
    };
    const prev = WECHAT_AD_UNIT_IDS.offline_double;
    WECHAT_AD_UNIT_IDS.offline_double = 'adunit-test-001';
    try {
      const res = await platform.showRewardedAd('offline_double');
      expect(res).toEqual({ rewarded: true });
      expect(opts!.adUnitId).toBe('adunit-test-001');
      expect(bgm).toEqual(['pause', 'resume']);
      // R3：同一广告位实例只创建一次、跑完不销毁（destroy 仅在 resetRewardedAdCache 时发生）。
      expect(destroyed()).toBe(0);
    } finally {
      WECHAT_AD_UNIT_IDS.offline_double = prev;
      delete (globalThis as unknown as { wx?: unknown }).wx;
    }
  });

  it('中途退出（isEnded=false）→ 不发奖，实例单例复用不销毁并恢复 BGM', async () => {
    const { platform, bgm } = makeWechatPlatform();
    const { ad, destroyed } = makeFakeAd({ isEnded: false });
    (globalThis as unknown as { wx: unknown }).wx = { createRewardedVideoAd: () => ad };
    const prev = WECHAT_AD_UNIT_IDS.boost;
    WECHAT_AD_UNIT_IDS.boost = 'adunit-test-002';
    try {
      const res = await platform.showRewardedAd('boost');
      expect(res.rewarded).toBe(false);
      expect(res.reason).toBe(AD_NOT_FINISHED_REASON);
      expect(bgm).toEqual(['pause', 'resume']);
      expect(destroyed()).toBe(0);
    } finally {
      WECHAT_AD_UNIT_IDS.boost = prev;
      delete (globalThis as unknown as { wx?: unknown }).wx;
    }
  });

  it('广告加载/展示失败 → 友好失败提示，不发奖', async () => {
    const { platform } = makeWechatPlatform();
    const { ad } = makeFakeAd({ isEnded: true, fail: 'load' });
    (globalThis as unknown as { wx: unknown }).wx = { createRewardedVideoAd: () => ad };
    const prev = WECHAT_AD_UNIT_IDS.offline_double;
    WECHAT_AD_UNIT_IDS.offline_double = 'adunit-test-003';
    try {
      const res = await platform.showRewardedAd('offline_double');
      expect(res.rewarded).toBe(false);
      expect(res.reason).toBe(AD_LOAD_FAILED_REASON);
    } finally {
      WECHAT_AD_UNIT_IDS.offline_double = prev;
      delete (globalThis as unknown as { wx?: unknown }).wx;
    }
  });

  it('环境无广告能力（无 wx）→ 加载失败原因，不抛异常', async () => {
    const { platform } = makeWechatPlatform();
    delete (globalThis as unknown as { wx?: unknown }).wx;
    const prev = WECHAT_AD_UNIT_IDS.offline_double;
    WECHAT_AD_UNIT_IDS.offline_double = 'adunit-test-004';
    try {
      const res = await platform.showRewardedAd('offline_double');
      expect(res.rewarded).toBe(false);
      expect(res.reason).toBe(AD_LOAD_FAILED_REASON);
    } finally {
      WECHAT_AD_UNIT_IDS.offline_double = prev;
    }
  });

  it('防连点锁：广告播放期间再次调用直接返回「广告进行中」', async () => {
    const { platform } = makeWechatPlatform();
    let closeCb: ((res?: { isEnded?: boolean }) => void) | null = null;
    const ad: FakeAd = {
      load: async () => {},
      show: async () => { /* 保持挂起，不触发 onClose */ },
      onClose: (cb) => { closeCb = cb; },
      offClose: () => { closeCb = null; },
      onError: () => {},
      offError: () => {},
      destroy: () => {},
    };
    (globalThis as unknown as { wx: unknown }).wx = { createRewardedVideoAd: () => ad };
    const prev = WECHAT_AD_UNIT_IDS.offline_double;
    WECHAT_AD_UNIT_IDS.offline_double = 'adunit-test-005';
    try {
      const first = platform.showRewardedAd('offline_double');
      const second = await platform.showRewardedAd('offline_double');
      expect(second.rewarded).toBe(false);
      expect(second.reason).toBe(AD_BUSY_REASON);
      const trigger = closeCb as unknown as ((res?: { isEnded?: boolean }) => void) | null;
      trigger?.({ isEnded: true });
      const firstRes = await first;
      expect(firstRes.rewarded).toBe(true);
    } finally {
      WECHAT_AD_UNIT_IDS.offline_double = prev;
      delete (globalThis as unknown as { wx?: unknown }).wx;
    }
  });
});
