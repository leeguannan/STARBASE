import {
  AD_LOAD_FAILED_REASON,
  AD_NOT_FINISHED_REASON,
  type RewardedAdResult,
} from '../config/ads';

/**
 * 微信激励视频适配层（平台无关部分）。
 *
 * 标准状态机：
 *   load() → show() → onClose(res.isEnded) → 判奖 → 恢复 BGM → destroy()
 * 判定口径：只有 `isEnded === true`（完整观看）才发奖；中途退出不发奖。
 * 所有分支都保证：不会重复发奖、不会卡死、一定会释放实例与恢复 BGM。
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
  /** 广告位 ID；空串直接放行。 */
  adUnitId: string;
  /** 平台广告工厂；null 表示当前环境无广告能力。 */
  factory: RewardedVideoAdFactory | null;
  /** 播放前暂停 BGM。 */
  pauseBgm?: () => void;
  /** 播放结束后恢复 BGM。 */
  resumeBgm?: () => void;
  /** 安全超时（毫秒），默认 90s；正常路径由 onClose 先行结束。 */
  timeoutMs?: number;
}

/**
 * 跑一次激励视频并返回判奖结果。永不抛异常。
 */
export async function runRewardedAd(opts: RewardedAdOptions): Promise<RewardedAdResult> {
  const { adUnitId, factory } = opts;
  if (!adUnitId) return { rewarded: true };
  if (!factory) return { rewarded: false, reason: AD_LOAD_FAILED_REASON };

  let ad: RewardedVideoAdLike;
  try {
    ad = factory.createRewardedVideoAd({ adUnitId });
  } catch {
    return { rewarded: false, reason: AD_LOAD_FAILED_REASON };
  }
  if (!ad) return { rewarded: false, reason: AD_LOAD_FAILED_REASON };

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
  const onErrorCb = () => {
    finish({ rewarded: false, reason: AD_LOAD_FAILED_REASON });
  };
  ad.onClose?.(onCloseCb);
  ad.onError?.(onErrorCb);

  let paused = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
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
    timer = setTimeout(() => {
      finish({ rewarded: false, reason: AD_LOAD_FAILED_REASON });
    }, opts.timeoutMs ?? 90_000);
    return await done;
  } finally {
    if (timer) clearTimeout(timer);
    if (paused) {
      try {
        opts.resumeBgm?.();
      } catch {
        /* 恢复 BGM 失败不影响判奖 */
      }
    }
    ad.offClose?.(onCloseCb);
    ad.offError?.(onErrorCb);
    try {
      ad.destroy?.();
    } catch {
      /* ignore */
    }
  }
}
