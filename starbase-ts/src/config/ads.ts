/**
 * 激励视频广告配置层（微信小游戏规范适配）。
 *
 * 发版前只需改两处：
 *   ① `src/config/economy.ts` 的 `TESTING_ECONOMY.enabled` 改为 `false`；
 *   ② 在下面 `WECHAT_AD_UNIT_IDS` 填入微信公众平台后台「激励视频广告位」的 adUnitId。
 *
 * adUnitId 留空字符串 = 开发/验收期：不拉起广告、直接放行判奖，不阻塞体验。
 */

/**
 * 激励视频广告位槽位。
 * - offline_double：离线收益翻倍
 * - boost：全局收益加速
 * - flight_range：飞行结算「增程重试」（提升本次飞行可达高度）
 * - research_speed：研发队列倒计时减时
 */
export type RewardedAdSlot = 'offline_double' | 'boost' | 'flight_range' | 'research_speed';

export interface RewardedAdResult {
  /** true 表示「完整看完广告」，允许发奖。 */
  rewarded: boolean;
  /** 未发奖原因（短文案，可直接 Toast 给玩家）。 */
  reason?: string;
}

/** 微信激励视频广告位 ID：正式提审前填入后台真实 ID。 */
export const WECHAT_AD_UNIT_IDS: Record<RewardedAdSlot, string> = {
  offline_double: '',
  boost: '',
  flight_range: '',
  research_speed: '',
};

/** 广告正在播放（防连点锁）。 */
export const AD_BUSY_REASON = '广告正在播放中，请稍候';
/** 广告拉取 / 展示失败。 */
export const AD_LOAD_FAILED_REASON = '广告加载失败，请稍后再试';
/** 中途退出，未完整观看。 */
export const AD_NOT_FINISHED_REASON = '完整看完广告后才能获得奖励';
/** 无广告填充。 */
export const AD_NO_FILL_REASON = '暂时没有可播放的广告，稍后再试';
