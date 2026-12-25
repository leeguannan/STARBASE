/**
 * R3 激励视频 · UI 频控视图。
 *
 * 单一职责：把 `AdFrequency` 的频控状态翻译成 UI 可直接消费的
 * 「能否点击 + 置灰原因文案」，供四处激励视频入口
 * （飞行增程重试 / 离线双倍 / 商店加速 / 研发减时）共用。
 *
 * 口径：
 *   - 判定顺序与 `canPlayAd` 一致：冷却 → 每日上限 → 会话上限；
 *   - 冷却中显示「冷却中 · 还剩 Ns」并置灰；
 *   - 每日/会话上限显示对应原因文案并置灰；
 *   - 可播放时显示「今日剩 N 次」，按钮保持高亮。
 */
import type { RewardedAdSlot } from '../config/ads';
import { adCooldownRemaining, adDailyRemaining, canPlayAd } from '../platform/AdFrequency';

export interface AdButtonView {
  /** 是否允许触发播放。 */
  enabled: boolean;
  /** 按钮下方（或副标题位）的提示文案。 */
  hint: string;
  /** 提示文案颜色。 */
  hintColor: string;
}

/** 读取某广告位当前的频控视图状态。 */
export function adButtonView(slot: RewardedAdSlot, now: number = Date.now()): AdButtonView {
  const decision = canPlayAd(slot, now);
  if (decision.ok) {
    const left = adDailyRemaining(slot, now);
    return {
      enabled: true,
      hint: left > 0 ? `今日剩 ${left} 次` : '可播放',
      hintColor: '#7FE4F7',
    };
  }
  const remain = adCooldownRemaining(slot, now);
  if (remain > 0) {
    return { enabled: false, hint: `冷却中 · 还剩 ${remain}s`, hintColor: '#E5A93B' };
  }
  return { enabled: false, hint: decision.reason || '暂不可播放', hintColor: '#6C879E' };
}
