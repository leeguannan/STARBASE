/**
 * 激励视频广告配置层（微信小游戏规范适配 · R3 正式化）。
 *
 * 发版前只需改两处：
 *   ① `src/config/economy.ts` 的 `TESTING_ECONOMY.enabled` 改为 `false`；
 *   ② 在下面 `WECHAT_AD_UNIT_IDS` 填入微信公众平台后台「激励视频广告位」的 adUnitId。
 *
 * adUnitId 留空字符串 = 开发/验收期：不拉起广告、直接放行判奖，不阻塞体验。
 *
 * R3 自研约定（全部为本项目自有命名与取值，未引用任何第三方常量表）：
 *   - 广告位共 7 个，全部为「非强制」激励位：玩家不点广告不会丢失任何必需进度；
 *   - 频控三件套：每槽每日计次上限 / 全局单会话上限 / 同位冷却秒数；
 *   - 只有「完整看完广告」才计次，加载失败、无填充、中途退出一律不计次、不发奖。
 */

/**
 * 激励视频广告位槽位（共 7 位，非强制）。
 * - offline_double：离线收益翻倍
 * - boost：生产 2× 加速（120s）
 * - sea_drop：海上随机委托空投
 * - flight_range：试飞增程重试（提升本次飞行可达高度）
 * - research_speedup：研发队列减时（R3 正式命名，由旧槽位标识符机械改名而来）
 * - prep_rescue：整备加速 / 事故免修救援
 * - daily_double：每日签到双倍
 */
export type RewardedAdSlot =
  | 'offline_double'
  | 'boost'
  | 'sea_drop'
  | 'flight_range'
  | 'research_speedup'
  | 'prep_rescue'
  | 'daily_double';

export interface RewardedAdResult {
  /** true 表示「完整看完广告」，允许发奖。 */
  rewarded: boolean;
  /** 未发奖原因（短文案，可直接 Toast 给玩家）。 */
  reason?: string;
}

/**
 * 广告位展示顺序（UI 遍历用）。
 * 顺序按「离线 / 每日（被动领取）→ 生产 / 研发（成长）→ 飞行 / 空投 / 整备（操作）」编排，
 * 保证同一屏里的广告入口顺序稳定，不会因对象键序变化而跳动。
 */
export const AD_SLOT_ORDER: readonly RewardedAdSlot[] = [
  'offline_double',
  'daily_double',
  'boost',
  'research_speedup',
  'flight_range',
  'sea_drop',
  'prep_rescue',
] as const;

/** 每个广告位的中文短名与用途说明（UI 气泡 / 设置页 / 频控提示统一引用这里）。 */
export const AD_SLOT_META: Record<RewardedAdSlot, { name: string; desc: string }> = {
  offline_double: { name: '离线双倍', desc: '离线收益翻倍，离线越久拿得越多' },
  daily_double: { name: '签到双倍', desc: '每日签到奖励翻倍，不影响签到本身' },
  boost: { name: '生产加速', desc: '生产与空间站收益 2×，持续 120 秒' },
  research_speedup: { name: '研发减时', desc: '研发队列倒计时减时，立即完成当前项目' },
  flight_range: { name: '增程重试', desc: '试飞增程重试，提升本次飞行可达高度' },
  sea_drop: { name: '海上空投', desc: '随机委托空投，补一份海域委托物资' },
  prep_rescue: { name: '整备救援', desc: '整备加速，或免费修复一次事故损伤' },
};

/** 微信激励视频广告位 ID：正式提审前填入后台真实 ID。 */
export const WECHAT_AD_UNIT_IDS: Record<RewardedAdSlot, string> = {
  offline_double: '',
  boost: '',
  sea_drop: '',
  flight_range: '',
  research_speedup: '',
  prep_rescue: '',
  daily_double: '',
};

/* ------------------------------------------------------------------ *
 * 频控常量（R3 自研取值）
 * ------------------------------------------------------------------ */

/**
 * 每个广告位「每日计次上限」。
 * 取值口径：产出型入口（离线 / 签到 / 空投）每天 3 次，
 * 成长与操作型入口（加速 / 研发 / 增程 / 整备）每天 5 次。
 */
export const AD_DAILY_LIMIT_BY_SLOT: Record<RewardedAdSlot, number> = {
  offline_double: 3,
  boost: 5,
  sea_drop: 3,
  flight_range: 5,
  research_speedup: 5,
  prep_rescue: 5,
  daily_double: 3,
};

/**
 * 全局单会话广告上限：一场会话（一次启动到退出）内所有广告位合计最多 8 次。
 * 目的是避免「一个会话里连刷广告」把数值节奏打穿。
 */
export const AD_SESSION_TOTAL_LIMIT = 8;

/** 同一位广告位的冷却时间（秒）：完整看完一次后，该位需等待 120 秒才能再看。 */
export const AD_SLOT_COOLDOWN_SEC = 120;

/* ------------------------------------------------------------------ *
 * 文案常量
 * ------------------------------------------------------------------ */

/** 广告正在播放（防连点锁）。 */
export const AD_BUSY_REASON = '广告正在播放中，请稍候';
/** 广告拉取 / 展示失败。 */
export const AD_LOAD_FAILED_REASON = '广告加载失败，请稍后再试';
/** 中途退出，未完整观看。 */
export const AD_NOT_FINISHED_REASON = '完整看完广告后才能获得奖励';
/** 无广告填充。 */
export const AD_NO_FILL_REASON = '暂时没有可播放的广告，稍后再试';
/** 播放超时（安全兜底，正常路径由 onClose 先行结束）。 */
export const AD_TIMEOUT_REASON = '广告播放超时，请稍后再试';
/** 同位冷却中（剩余秒数由频控模块拼接）。 */
export const AD_COOLDOWN_REASON_PREFIX = '广告冷却中';
/** 该广告位今日次数已用完。 */
export const AD_DAILY_LIMIT_REASON = '今日该广告次数已用完';
/** 本场会话广告次数已用完。 */
export const AD_SESSION_LIMIT_REASON = '本场会话广告次数已用完';

/* ------------------------------------------------------------------ *
 * R3 本地埋点（纯本地，零网络请求）
 * ------------------------------------------------------------------ */

/** 本地埋点存储键（沿用项目 `project_starbase_*` 命名约定）。 */
export const ANALYTICS_STORAGE_KEY = 'project_starbase_analytics_v1';

/** 单条本地事件：次数 + 最近一次发生时刻 + 参与参数名（只记名不记值）。 */
export interface LocalAnalyticsEvent {
  count: number;
  lastAt: number;
  params: string[];
}

/** 本地事件表：事件名 → 计数。 */
export type LocalAnalyticsMap = Record<string, LocalAnalyticsEvent>;

/** 本地存储适配器（微信 / Web 各自的 storageGet / storageSet）。 */
export interface AnalyticsStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** 本地埋点最多保留的事件种数，超出后按「最近最少使用」淘汰。 */
export const ANALYTICS_MAX_EVENTS = 64;

/**
 * 记一条本地事件：只累加计数与参数名，不落参数值、不发任何网络请求。
 * 全程不抛异常（存储不可用时静默降级）。
 */
export function recordLocalEvent(
  store: AnalyticsStore,
  event: string,
  params?: Record<string, string | number | boolean>,
  now: number = Date.now(),
): void {
  if (!event) return;
  try {
    const raw = store.get(ANALYTICS_STORAGE_KEY);
    let map: LocalAnalyticsMap = {};
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        map = parsed as LocalAnalyticsMap;
      }
    }
    const prev = map[event];
    const paramNames = params ? Object.keys(params).sort() : [];
    map[event] = {
      count: (typeof prev?.count === 'number' ? prev.count : 0) + 1,
      lastAt: now,
      params: paramNames,
    };
    const keys = Object.keys(map);
    if (keys.length > ANALYTICS_MAX_EVENTS) {
      keys
        .sort((a, b) => (map[a]?.lastAt ?? 0) - (map[b]?.lastAt ?? 0))
        .slice(0, keys.length - ANALYTICS_MAX_EVENTS)
        .forEach((k) => {
          delete map[k];
        });
    }
    store.set(ANALYTICS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 埋点失败不影响主流程（严禁抛错，也严禁在此处发网络请求）。
  }
}
