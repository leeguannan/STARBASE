import {
  AD_BUSY_REASON,
  AD_LOAD_FAILED_REASON,
  AD_NOT_FINISHED_REASON,
  AD_NO_FILL_REASON,
  AD_TIMEOUT_REASON,
  type RewardedAdResult,
  type RewardedAdSlot,
} from '../config/ads';
import { canPlayAd, defaultAdPlayRecorder, type AdPlayRecorder } from './AdFrequency';

/**
 * 微信激励视频适配层（平台无关部分 · R3 单例复用版）。
 *
 * 标准状态机：
 *   load() → show() → onClose(res.isEnded) → 判奖 → 恢复 BGM → 解绑回调（实例保留）
 * 判定口径：只有 `isEnded === true`（完整观看）才发奖；中途退出不发奖、不计次。
 * 所有分支都保证：不会重复发奖、不会卡死、一定会恢复 BGM、一定会解绑回调、绝不抛异常。
 *
 * R3 变更：
 *   - 同一个 adUnitId 复用同一个 `RewardedVideoAd` 实例（`getRewardedVideoAd`），
 *     不再每次 create/destroy；用 `resetRewardedAdCache` 统一释放。
 *   - 同一时刻同一个广告位只允许一个进行中的播放，并发调用直接返回 `AD_BUSY_REASON`。
 *   - 播放成功（`isEnded === true`）后才通过 `recorder` 计频控次数；
 *     加载失败 / 无填充 / 中途退出 / 超时 / show 抛错一律不计次、不发奖。
 */

export interface RewardedVideoAdCloseResult {
  isEnded?: boolean;
}

export interface RewardedVideoAdLike {
  load?: () => Promise<void> | void;
  show?: () => Promise<void> | void;
  onClose?: (cb: (res?: RewardedVideoAdCloseResult) => void) => void;
  offClose?: (cb: (res?: RewardedVideoAdCloseResult) => void) => void;
  onError?: (cb: (err: unknown) => void) => void;
  offError?: (cb: (err: unknown) => void) => void;
  destroy?: () => void;
}

export interface RewardedVideoAdFactory {
  createRewardedVideoAd(opts: { adUnitId: string }): RewardedVideoAdLike;
}

export interface RewardedAdOptions {
  /** 广告位 ID；空串直接放行（开发/验收期）。 */
  adUnitId: string;
  /** 平台广告工厂；null 表示当前环境无广告能力。 */
  factory: RewardedVideoAdFactory | null;
  /** 播放前暂停 BGM。 */
  pauseBgm?: () => void;
  /** 播放结束后恢复 BGM。 */
  resumeBgm?: () => void;
  /** 安全超时（毫秒），默认 90s；正常路径由 onClose 先行结束。 */
  timeoutMs?: number;
  /** 广告位槽位：填了才会在「完整看完」后计频控次数。 */
  slot?: RewardedAdSlot;
  /** 计次记录器，默认写 `AdFrequency` 内存态；单测可注入假记录器。 */
  recorder?: AdPlayRecorder;
  /** 取当前时间（默认 `Date.now`），单测可注入假时钟。 */
  now?: () => number;
}

/** adUnitId → 已创建实例（R3 单例缓存）。 */
const adInstanceCache = new Map<string, RewardedVideoAdLike>();
/** 正在播放中的 adUnitId（并发锁）。 */
const playingAdUnits = new Set<string>();

/**
 * 取（并在首次时创建）某个 adUnitId 的激励视频实例。
 * 同一 adUnitId 永远复用同一实例，不会反复 create/destroy。
 */
export function getRewardedVideoAd(
  adUnitId: string,
  factory: RewardedVideoAdFactory,
): RewardedVideoAdLike {
  const cached = adInstanceCache.get(adUnitId);
  if (cached) return cached;
  const ad = factory.createRewardedVideoAd({ adUnitId });
  if (!ad) throw new Error('createRewardedVideoAd 未返回实例');
  adInstanceCache.set(adUnitId, ad);
  return ad;
}

/**
 * 释放并清空全部单例缓存（切场景 / 单元测试用）。
 */
export function resetRewardedAdCache(): void {
  adInstanceCache.forEach((ad) => {
    try {
      ad.destroy?.();
    } catch {
      // ignore
    }
  });
  adInstanceCache.clear();
  playingAdUnits.clear();
}

/** 微信错误对象里「无填充」的识别特征。 */
function isNoFillError(err: unknown): boolean {
  const msg =
    err && typeof err === 'object'
      ? String((err as { errMsg?: unknown }).errMsg ?? (err as { message?: unknown }).message ?? '')
      : String(err ?? '');
  return /no[\s_-]?fill|无填充/i.test(msg);
}

/**
 * 跑一次激励视频并返回判奖结果。永不抛异常。
 */
export async function runRewardedAd(opts: RewardedAdOptions): Promise<RewardedAdResult> {
  const { adUnitId, factory } = opts;
  // 开发/验收期：未配置广告位 ID，直接放行（不计频控次数）。
  if (!adUnitId) return { rewarded: true };
  if (!factory) return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
  // 同位并发锁：同一广告位同时只允许一个播放。
  if (playingAdUnits.has(adUnitId)) return { rewarded: false, reason: AD_BUSY_REASON };

  let ad: RewardedVideoAdLike;
  try {
    ad = getRewardedVideoAd(adUnitId, factory);
  } catch {
    return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
  }
  if (!ad) return { rewarded: false, reason: AD_LOAD_FAILED_REASON };

  playingAdUnits.add(adUnitId);

  let settled = false;
  let resolveDone: (r: RewardedAdResult) => void = () => {};
  const done = new Promise<RewardedAdResult>((resolve) => {
    resolveDone = resolve;
  });
  const finish = (r: RewardedAdResult) => {
    if (settled) return;
    settled = true;
    resolveDone(r);
  };

  const onCloseCb = (res?: RewardedVideoAdCloseResult) => {
    finish(
      res && res.isEnded === true
        ? { rewarded: true }
        : { rewarded: false, reason: AD_NOT_FINISHED_REASON },
    );
  };
  const onErrorCb = (err?: unknown) => {
    finish({
      rewarded: false,
      reason: isNoFillError(err) ? AD_NO_FILL_REASON : AD_LOAD_FAILED_REASON,
    });
  };

  let paused = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    try {
      ad.onClose?.(onCloseCb);
      ad.onError?.(onErrorCb);
    } catch {
      // 绑定失败不影响后续流程（部分实现是可选方法）。
    }

    if (ad.load) {
      try {
        await ad.load();
      } catch {
        finish({ rewarded: false, reason: AD_LOAD_FAILED_REASON });
      }
    }
    if (!settled) {
      try {
        opts.pauseBgm?.();
        paused = true;
      } catch {
        paused = false;
      }
      try {
        await ad.show?.();
      } catch {
        finish({ rewarded: false, reason: AD_LOAD_FAILED_REASON });
      }
    }
    if (!settled) {
      timer = setTimeout(() => {
        finish({ rewarded: false, reason: AD_TIMEOUT_REASON });
      }, opts.timeoutMs ?? 90_000);
    }

    const result = await done;

    // 只有「完整看完」才计频控次数；失败路径一律不计次、不发奖、不惩罚。
    if (result.rewarded && opts.slot) {
      try {
        const recorder = opts.recorder ?? defaultAdPlayRecorder;
        recorder.notePlayed(opts.slot, (opts.now ?? Date.now)());
      } catch {
        // 计次失败不影响判奖结果。
      }
    }
    return result;
  } catch {
    return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
  } finally {
    if (timer) clearTimeout(timer);
    // 恢复 BGM：成功、失败、超时都必须恢复；恢复失败不影响判奖。
    if (paused) {
      try {
        opts.resumeBgm?.();
      } catch {
        /* ignore */
      }
    }
    try {
      ad.offClose?.(onCloseCb);
    } catch {
      // ignore
    }
    try {
      ad.offError?.(onErrorCb);
    } catch {
      // ignore
    }
    // R3：实例是单例复用，这里不 destroy。
    playingAdUnits.delete(adUnitId);
  }
}

/**
 * 带频控闸门的广告播放入口（UI 层推荐直接调这个）。
 *
 * - 先用 `canPlayAd` 判定（同位冷却 / 每日上限 / 会话上限），不通过就**不拉起广告**，
 *   直接返回中文原因（例如「广告冷却中 · 还剩 87s」），供 UI 置灰与 Toast；
 * - 通过后再播放：判奖与计次仍由 `play()` 内部（平台层 `showRewardedAd`）负责，
 *   失败路径不计次、不发奖；
 * - 永不抛异常。
 */
export async function runGuardedRewardedAd(opts: {
  /** 广告位槽位。 */
  slot: RewardedAdSlot;
  /** 实际播放动作（通常传 `() => platform.showRewardedAd(slot)`）。 */
  play: () => Promise<RewardedAdResult>;
  /** 取当前时间（默认 `Date.now`），单测可注入假时钟。 */
  now?: () => number;
}): Promise<RewardedAdResult> {
  const now = (opts.now ?? Date.now)();
  const decision = canPlayAd(opts.slot, now);
  if (!decision.ok) {
    return { rewarded: false, reason: decision.reason };
  }
  try {
    const res = await opts.play();
    if (!res || typeof res !== 'object') return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
    return { rewarded: !!res.rewarded, reason: res.reason };
  } catch {
    return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
  }
}
