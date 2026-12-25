import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AD_BUSY_REASON,
  AD_DAILY_LIMIT_BY_SLOT,
  AD_DAILY_LIMIT_REASON,
  AD_LOAD_FAILED_REASON,
  AD_NOT_FINISHED_REASON,
  AD_SESSION_LIMIT_REASON,
  AD_SESSION_TOTAL_LIMIT,
  AD_SLOT_COOLDOWN_SEC,
  AD_SLOT_META,
  AD_SLOT_ORDER,
  ANALYTICS_STORAGE_KEY,
  WECHAT_AD_UNIT_IDS,
  recordLocalEvent,
  type LocalAnalyticsMap,
  type RewardedAdSlot,
} from '../src/config/ads';
import {
  adCooldownRemaining,
  adDailyRemaining,
  adFrequencyState,
  adSessionRemaining,
  canPlayAd,
  noteAdPlayed,
  resetAdFrequencyForTest,
  type AdPlayRecorder,
} from '../src/platform/AdFrequency';
import {
  getRewardedVideoAd,
  resetRewardedAdCache,
  runGuardedRewardedAd,
  runRewardedAd,
  type RewardedVideoAdCloseResult,
  type RewardedVideoAdLike,
} from '../src/platform/RewardedAd';
import { WeChatPlatform } from '../src/platform/WeChatPlatform';

/* ------------------------------------------------------------------ *
 * R3 激励视频 / 频控 / 埋点 单测（全部自研断言）
 * ------------------------------------------------------------------ */

/** 期望的 7 个激励位（与需求一一对应）。 */
const EXPECTED_SLOTS: RewardedAdSlot[] = [
  'offline_double',
  'boost',
  'sea_drop',
  'flight_range',
  'research_speedup',
  'prep_rescue',
  'daily_double',
];

/** 固定基准时刻：2026-01-15 12:00:00 本地时间（同一天内可安全推进分钟数）。 */
const BASE = new Date(2026, 0, 15, 12, 0, 0).getTime();
const MIN = 60_000;

/** 假广告实例：可控制自动关闭 / 报错 / show 抛错。 */
class FakeAd implements RewardedVideoAdLike {
  closeCb?: (res?: RewardedVideoAdCloseResult) => void;
  errorCb?: (err: unknown) => void;
  loadCount = 0;
  showCount = 0;
  destroyCount = 0;
  /** show() 时是否抛错。 */
  showThrows = false;
  /** show() 后自动关闭的结果；null 表示不自动关闭（手动 emitClose）。 */
  autoClose: RewardedVideoAdCloseResult | null | undefined = { isEnded: true };
  /** show() 后自动触发 onError。 */
  autoError: unknown = null;

  load(): Promise<void> {
    this.loadCount += 1;
    return Promise.resolve();
  }

  show(): Promise<void> {
    this.showCount += 1;
    if (this.showThrows) return Promise.reject(new Error('show failed'));
    if (this.autoError !== null) {
      const err = this.autoError;
      queueMicrotask(() => this.errorCb?.(err));
      return Promise.resolve();
    }
    if (this.autoClose !== null && this.autoClose !== undefined) {
      const res = this.autoClose;
      queueMicrotask(() => this.closeCb?.(res));
    }
    return Promise.resolve();
  }

  onClose(cb: (res?: RewardedVideoAdCloseResult) => void): void {
    this.closeCb = cb;
  }

  offClose(cb: (res?: RewardedVideoAdCloseResult) => void): void {
    if (this.closeCb === cb) this.closeCb = undefined;
  }

  onError(cb: (err: unknown) => void): void {
    this.errorCb = cb;
  }

  offError(cb: (err: unknown) => void): void {
    if (this.errorCb === cb) this.errorCb = undefined;
  }

  destroy(): void {
    this.destroyCount += 1;
  }

  emitClose(res?: RewardedVideoAdCloseResult): void {
    this.closeCb?.(res);
  }
}

/** 假工厂：记录 createRewardedVideoAd 调用次数。 */
function makeFactory(ad: RewardedVideoAdLike): { factory: { createRewardedVideoAd: (o: { adUnitId: string }) => RewardedVideoAdLike }; created: number } {
  const box = {
    created: 0,
    factory: {
      createRewardedVideoAd(_o: { adUnitId: string }): RewardedVideoAdLike {
        box.created += 1;
        return ad;
      },
    },
  };
  return box;
}

/** 假计次记录器：记录每次计次调用。 */
function makeRecorder(): AdPlayRecorder & { calls: Array<{ slot: RewardedAdSlot; now: number }> } {
  const rec = {
    calls: [] as Array<{ slot: RewardedAdSlot; now: number }>,
    notePlayed(slot: RewardedAdSlot, now: number) {
      rec.calls.push({ slot, now });
    },
  };
  return rec;
}

/** 让微任务与宏任务队列推进若干轮。 */
async function tick(times = 3): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

beforeEach(() => {
  resetRewardedAdCache();
  resetAdFrequencyForTest();
});

describe('R3 · 广告位配置', () => {
  it('7 个激励位枚举齐全，且广告位 ID 表键集合完全一致', () => {
    expect(Object.keys(WECHAT_AD_UNIT_IDS).sort()).toEqual([...EXPECTED_SLOTS].sort());
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('offline_double');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('boost');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('sea_drop');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('flight_range');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('research_speedup');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('prep_rescue');
    expect(WECHAT_AD_UNIT_IDS).toHaveProperty('daily_double');
    // 开发期：广告位 ID 一律留空 = 直接放行判奖。
    for (const slot of EXPECTED_SLOTS) {
      expect(WECHAT_AD_UNIT_IDS[slot]).toBe('');
    }
  });

  it('每个广告位都有中文名与用途说明，且 AD_SLOT_ORDER 覆盖全部 7 位', () => {
    for (const slot of EXPECTED_SLOTS) {
      const meta = AD_SLOT_META[slot];
      expect(meta).toBeTruthy();
      expect(meta.name.length).toBeGreaterThan(1);
      expect(meta.desc.length).toBeGreaterThan(4);
      // 中文短名必须含中文字符。
      expect(/[\u4e00-\u9fa5]/.test(meta.name)).toBe(true);
    }
    expect([...AD_SLOT_ORDER].sort()).toEqual([...EXPECTED_SLOTS].sort());
    expect(AD_SLOT_ORDER.length).toBe(7);
  });

  it('频控常量取值符合 R3 规格（每日上限 / 会话 8 次 / 冷却 120s）', () => {
    expect(AD_SESSION_TOTAL_LIMIT).toBe(8);
    expect(AD_SLOT_COOLDOWN_SEC).toBe(120);
    expect(AD_DAILY_LIMIT_BY_SLOT.offline_double).toBe(3);
    expect(AD_DAILY_LIMIT_BY_SLOT.daily_double).toBe(3);
    expect(AD_DAILY_LIMIT_BY_SLOT.sea_drop).toBe(3);
    expect(AD_DAILY_LIMIT_BY_SLOT.boost).toBe(5);
    expect(AD_DAILY_LIMIT_BY_SLOT.flight_range).toBe(5);
    expect(AD_DAILY_LIMIT_BY_SLOT.research_speedup).toBe(5);
    expect(AD_DAILY_LIMIT_BY_SLOT.prep_rescue).toBe(5);
  });
});

describe('R3 · 频控 AdFrequency', () => {
  it('同位冷却 120s：冷却期内不可播并返回剩余秒数，期满恢复', () => {
    noteAdPlayed('boost', BASE);
    expect(adCooldownRemaining('boost', BASE)).toBe(AD_SLOT_COOLDOWN_SEC);

    const mid = canPlayAd('boost', BASE + 30_000);
    expect(mid.ok).toBe(false);
    expect(mid.remainSec).toBeGreaterThan(0);
    expect(mid.remainSec).toBe(90);
    expect(mid.reason).toContain('广告冷却中');
    expect(mid.reason).toContain('90s');

    // 冷却期内其他广告位不受影响。
    expect(canPlayAd('sea_drop', BASE + 30_000).ok).toBe(true);

    // 冷却期满（>= 120s）恢复可播。
    const after = canPlayAd('boost', BASE + AD_SLOT_COOLDOWN_SEC * 1000);
    expect(after.ok).toBe(true);
    expect(after.remainSec).toBe(0);
    expect(adCooldownRemaining('boost', BASE + AD_SLOT_COOLDOWN_SEC * 1000)).toBe(0);
  });

  it('只有成功看完（noteAdPlayed）才计数；不调用则计数不变', () => {
    expect(adDailyRemaining('offline_double', BASE)).toBe(3);
    expect(adSessionRemaining(BASE)).toBe(8);

    // 模拟一次「加载失败 / 中途退出」：不调用 noteAdPlayed。
    const before = adFrequencyState();
    expect(before.sessionCount).toBe(0);

    expect(adDailyRemaining('offline_double', BASE)).toBe(3);
    expect(adSessionRemaining(BASE)).toBe(8);

    // 成功看完 → 计一次。
    noteAdPlayed('offline_double', BASE);
    expect(adDailyRemaining('offline_double', BASE)).toBe(2);
    expect(adSessionRemaining(BASE)).toBe(7);
    expect(adFrequencyState().sessionCount).toBe(1);
  });

  it('每日计次上限：超限后不可播；跨天后恢复', () => {
    const limit = AD_DAILY_LIMIT_BY_SLOT.offline_double;
    for (let i = 0; i < limit; i += 1) {
      expect(canPlayAd('offline_double', BASE + i * 200_000).ok).toBe(true);
      noteAdPlayed('offline_double', BASE + i * 200_000);
    }
    const blocked = canPlayAd('offline_double', BASE + limit * 200_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe(AD_DAILY_LIMIT_REASON);

    // 跨天（次日同一时刻）→ 当日计数重置。
    const nextDay = BASE + 24 * 60 * MIN;
    expect(adDailyRemaining('offline_double', nextDay)).toBe(limit);
    expect(canPlayAd('offline_double', nextDay).ok).toBe(true);
  });

  it('会话总上限 8 次：第 9 次被拒', () => {
    const plan: RewardedAdSlot[] = ['boost', 'boost', 'boost', 'boost', 'boost', 'flight_range', 'flight_range', 'flight_range'];
    plan.forEach((slot, i) => {
      const t = BASE + i * 200_000;
      expect(canPlayAd(slot, t).ok).toBe(true);
      noteAdPlayed(slot, t);
    });
    expect(adSessionRemaining(BASE)).toBe(0);
    const ninth = canPlayAd('sea_drop', BASE + plan.length * 200_000);
    expect(ninth.ok).toBe(false);
    expect(ninth.reason).toBe(AD_SESSION_LIMIT_REASON);
  });
});

describe('R3 · 激励视频 runRewardedAd', () => {
  it('严格判奖：isEnded===true 才发奖，且此时才计次', async () => {
    const ad = new FakeAd();
    ad.autoClose = { isEnded: true };
    const { factory } = makeFactory(ad);
    const rec = makeRecorder();

    const res = await runRewardedAd({
      adUnitId: 'adunit-success',
      factory,
      slot: 'boost',
      recorder: rec,
      now: () => BASE,
    });
    expect(res.rewarded).toBe(true);
    expect(res.reason).toBeUndefined();
    expect(rec.calls.length).toBe(1);
    expect(rec.calls[0].slot).toBe('boost');
  });

  it('中途退出 / 未结束时一律不发奖、不计次，reason = AD_NOT_FINISHED_REASON', async () => {
    for (const closeRes of [{ isEnded: false }, {} as RewardedVideoAdCloseResult]) {
      const ad = new FakeAd();
      ad.autoClose = closeRes;
      const { factory } = makeFactory(ad);
      const rec = makeRecorder();

      const res = await runRewardedAd({
        adUnitId: `adunit-notfinished-${JSON.stringify(closeRes)}`,
        factory,
        slot: 'flight_range',
        recorder: rec,
        now: () => BASE,
      });
      expect(res.rewarded).toBe(false);
      expect(res.reason).toBe(AD_NOT_FINISHED_REASON);
      expect(rec.calls.length).toBe(0);
      expect(adFrequencyState().sessionCount).toBe(0);
    }
  });

  it('失败路径（onError / show 抛错 / 无工厂）都不计次、不发奖', async () => {
    // ① onError
    const errAd = new FakeAd();
    errAd.autoError = { errMsg: 'ad error' };
    const errBox = makeFactory(errAd);
    const errRec = makeRecorder();
    const errRes = await runRewardedAd({
      adUnitId: 'adunit-error',
      factory: errBox.factory,
      slot: 'sea_drop',
      recorder: errRec,
      now: () => BASE,
    });
    expect(errRes.rewarded).toBe(false);
    expect(errRes.reason).toBe(AD_LOAD_FAILED_REASON);
    expect(errRec.calls.length).toBe(0);

    // ② show() 抛错
    const throwAd = new FakeAd();
    throwAd.showThrows = true;
    const throwBox = makeFactory(throwAd);
    const throwRec = makeRecorder();
    const throwRes = await runRewardedAd({
      adUnitId: 'adunit-throw',
      factory: throwBox.factory,
      slot: 'prep_rescue',
      recorder: throwRec,
      now: () => BASE,
    });
    expect(throwRes.rewarded).toBe(false);
    expect(throwRes.reason).toBe(AD_LOAD_FAILED_REASON);
    expect(throwRec.calls.length).toBe(0);

    // ③ 无广告工厂
    const nullRes = await runRewardedAd({
      adUnitId: 'adunit-null',
      factory: null,
      slot: 'daily_double',
      recorder: makeRecorder(),
      now: () => BASE,
    });
    expect(nullRes.rewarded).toBe(false);
    expect(nullRes.reason).toBe(AD_LOAD_FAILED_REASON);

    // 全程未成功 → 频控计数保持为 0。
    expect(adFrequencyState().sessionCount).toBe(0);
    expect(adDailyRemaining('sea_drop', BASE)).toBe(AD_DAILY_LIMIT_BY_SLOT.sea_drop);
  });

  it('BGM：成功播放前暂停、结束后恢复；show() 抛错时也恢复', async () => {
    const events: string[] = [];

    const okAd = new FakeAd();
    okAd.autoClose = { isEnded: true };
    const okBox = makeFactory(okAd);
    await runRewardedAd({
      adUnitId: 'adunit-bgm-ok',
      factory: okBox.factory,
      pauseBgm: () => events.push('pause'),
      resumeBgm: () => events.push('resume'),
      slot: 'boost',
      recorder: makeRecorder(),
      now: () => BASE,
    });
    expect(events).toEqual(['pause', 'resume']);

    // 失败路径同样恢复 BGM。
    events.length = 0;
    const badAd = new FakeAd();
    badAd.showThrows = true;
    const badBox = makeFactory(badAd);
    const badRes = await runRewardedAd({
      adUnitId: 'adunit-bgm-fail',
      factory: badBox.factory,
      pauseBgm: () => events.push('pause'),
      resumeBgm: () => events.push('resume'),
      slot: 'boost',
      recorder: makeRecorder(),
      now: () => BASE,
    });
    expect(badRes.rewarded).toBe(false);
    expect(events).toEqual(['pause', 'resume']);
  });

  it('单例复用：同一 adUnitId 只 create 一次，实例不被销毁；并发第二次返回 AD_BUSY_REASON', async () => {
    const ad = new FakeAd();
    ad.autoClose = { isEnded: true };
    const box = makeFactory(ad);

    const r1 = await runRewardedAd({ adUnitId: 'adunit-singleton', factory: box.factory, slot: 'boost' });
    const r2 = await runRewardedAd({ adUnitId: 'adunit-singleton', factory: box.factory, slot: 'boost' });
    expect(r1.rewarded).toBe(true);
    expect(r2.rewarded).toBe(true);
    expect(box.created).toBe(1);
    // 跑完不销毁实例（单例复用）。
    expect(ad.destroyCount).toBe(0);
    // 单例缓存可直接取到同一实例。
    expect(getRewardedVideoAd('adunit-singleton', box.factory)).toBe(ad);

    // 并发：第一次未结束时，第二次直接拒绝。
    const busyAd = new FakeAd();
    busyAd.autoClose = null;
    const busyBox = makeFactory(busyAd);
    const p1 = runRewardedAd({ adUnitId: 'adunit-busy', factory: busyBox.factory, slot: 'boost' });
    await tick();
    const second = await runRewardedAd({ adUnitId: 'adunit-busy', factory: busyBox.factory, slot: 'boost' });
    expect(second.rewarded).toBe(false);
    expect(second.reason).toBe(AD_BUSY_REASON);

    busyAd.emitClose({ isEnded: true });
    const first = await p1;
    expect(first.rewarded).toBe(true);

    // 释放缓存时才销毁实例。
    resetRewardedAdCache();
    expect(busyAd.destroyCount).toBe(1);
  });

  it('频控闸门：冷却中不拉起广告，冷却结束才放行', async () => {
    resetAdFrequencyForTest();
    noteAdPlayed('boost', BASE);

    let played = 0;
    const blocked = await runGuardedRewardedAd({
      slot: 'boost',
      now: () => BASE + 30_000,
      play: async () => {
        played += 1;
        return { rewarded: true };
      },
    });
    expect(blocked.rewarded).toBe(false);
    expect(blocked.reason).toContain('广告冷却中');
    expect(played).toBe(0);

    const allowed = await runGuardedRewardedAd({
      slot: 'boost',
      now: () => BASE + 120_000,
      play: async () => {
        played += 1;
        return { rewarded: true };
      },
    });
    expect(allowed.rewarded).toBe(true);
    expect(played).toBe(1);
  });
});

describe('R3 · 炫耀式分享与本地埋点', () => {
  interface WxStub {
    store: Map<string, string>;
    shared: Array<{ title: string; imageUrl?: string; query?: string }>;
    networkCalls: number;
    hasShare: boolean;
  }

  /** 造一个不走构造函数的微信平台实例（与 V4.2 单测同法），并装上 wx 桩。 */
  function fakeWechat(): { platform: WeChatPlatform; wx: WxStub } {
    const platform = Object.create(WeChatPlatform.prototype) as WeChatPlatform;
    (platform as unknown as { memoryStorage: Record<string, string> }).memoryStorage = {};
    const stub: WxStub = { store: new Map(), shared: [], networkCalls: 0, hasShare: true };
    (globalThis as unknown as { wx: unknown }).wx = {
      getStorageSync: (k: string) => stub.store.get(k) ?? '',
      setStorageSync: (k: string, v: string) => {
        stub.store.set(k, v);
      },
      shareAppMessage: (opts: { title: string; imageUrl?: string; query?: string }) => {
        stub.shared.push(opts);
      },
      // 埋点链路严禁任何网络请求：一旦调用即视为失败。
      request: () => {
        stub.networkCalls += 1;
      },
    };
    return { platform, wx: stub };
  }

  afterEach(() => {
    delete (globalThis as unknown as { wx?: unknown }).wx;
  });

  it('微信分享：调用 wx.shareAppMessage，且文案不含任何「分享得利」诱导', () => {
    const { platform, wx } = fakeWechat();
    platform.shareApp({
      title: '我在《星港轨道计划》把火箭送上了 42 KM，猜你能到哪一阶？',
      query: 'km=42',
    });
    expect(wx.shared.length).toBe(1);
    expect(wx.shared[0].title).toContain('星港轨道计划');
    expect(wx.shared[0].query).toBe('km=42');
    // 严禁诱导分享：不出现「奖励 / 得 / 邀请」等表述。
    expect(wx.shared[0].title).not.toContain('奖励');
    expect(wx.shared[0].title).not.toContain('邀请');
    expect(wx.shared[0].title).not.toContain('得');
    // 分享不发放任何奖励：不产生网络请求，也不写业务存档。
    expect(wx.networkCalls).toBe(0);
  });

  it('微信分享：wx.shareAppMessage 缺失时安全降级，不抛错', () => {
    const { platform, wx } = fakeWechat();
    wx.hasShare = false;
    delete (globalThis as unknown as { wx: { shareAppMessage?: unknown } }).wx.shareAppMessage;
    expect(() => platform.shareApp({ title: '随便分享一下' })).not.toThrow();
  });

  it('本地埋点：事件名与次数落盘、只记参数名、零网络请求', () => {
    const { platform, wx } = fakeWechat();
    platform.track('ad_offer', { slot: 'boost', ok: true });
    platform.track('ad_offer', { slot: 'boost', ok: true });
    platform.track('ad_finish', { slot: 'sea_drop' });

    const raw = wx.store.get(ANALYTICS_STORAGE_KEY);
    expect(raw).toBeTruthy();
    const map = JSON.parse(raw as string) as LocalAnalyticsMap;
    expect(map.ad_offer.count).toBe(2);
    expect(map.ad_offer.params).toEqual(['ok', 'slot']);
    expect(map.ad_finish.count).toBe(1);
    // 参数值不落盘（避免敏感信息进盘）。
    expect(raw).not.toContain('boost');
    // 严禁任何网络请求。
    expect(wx.networkCalls).toBe(0);
  });

  it('埋点存储不可用时静默降级，不抛错', () => {
    const broken = {
      get: () => {
        throw new Error('storage down');
      },
      set: () => {
        throw new Error('storage down');
      },
    };
    expect(() => recordLocalEvent(broken, 'ad_offer', { slot: 'boost' }, BASE)).not.toThrow();
  });
});
