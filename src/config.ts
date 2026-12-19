/**
 * 全局静态配置。与玩法、数值无关的工程级参数集中放在这里，
 * 玩法配置请在架构方案确定后于对应模块内定义。
 */
export const GAME_CONFIG = {
  name: 'STARBASE',
  version: '0.1.0',
  /** 主画布允许的最大设备像素比，避免高分屏上绘制开销失控 */
  maxPixelRatio: 2,
  /** 单帧最大推进时间（毫秒），防止切回前台时出现一次巨大的时间步 */
  maxFrameDeltaMs: 100,
} as const;
