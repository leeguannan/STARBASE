import type { RewardBundle } from './economy';

/**
 * 现场作业参数（全部自研）：
 * 回收动画的级间分离门控、发射倒计时节拍、地底货运隧道与海上委托空投节奏。
 */

/** 一级助推器只有在飞行进度达到该比例（级间分离节点）之后才允许返航。 */
export const RECOVERY_STAGE_GATE = 0.6;

/** 手动发射倒计时节拍：T-3 → T-2 → T-1 → 点火。 */
export const COUNTDOWN_LABELS = ['T-3', 'T-2', 'T-1', '点火'] as const;
/** 手动发射倒计时总时长（秒）。 */
export const COUNTDOWN_MANUAL_SEC = 3.0;
/** 自动发射的紧凑节拍（秒），保证高频自动发射不拖慢产能。 */
export const COUNTDOWN_AUTO_SEC = 1.2;
/** 倒计时每一拍占用的时长比例（等分）。 */
export const COUNTDOWN_STEP_RATIO = 1 / COUNTDOWN_LABELS.length;

/** 地底货运隧道相对地面的深度（逻辑像素）。 */
export const CARGO_TUNNEL_DEPTH = 46;
/** 地面水平转运轨的纵深偏移。 */
export const GROUND_RAIL_OFFSET = 18;
/** 单件载荷在隧道中的传送时长（秒）。 */
export const CARGO_TRAVEL_SEC = 1.6;
/** 载荷垂直装填进箭体所需时长（秒）。 */
export const CARGO_LOAD_SEC = 0.5;

/** 海上委托空投：首次出现时间、周期刷新间隔与停留时长（秒）。 */
export const DROPOFF_FIRST_AT = 22;
export const DROPOFF_INTERVAL = 75;
export const DROPOFF_TTL = 26;
/** 空投箱从海面吊装到可领取的下降时长（秒）。 */
export const DROPOFF_DESCENT_SEC = 6;
/** 点击空投拿到的委托奖励。 */
export const DROPOFF_REWARD: RewardBundle = { cash: 480, science: 2, rep: 1 };

/** 里程碑面板里的「当前/目标」显示精度。 */
export const MILESTONE_KM_DIGITS = 1;
