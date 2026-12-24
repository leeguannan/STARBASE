/**
 * 场景带纯函数辅助（无状态、可单测）：
 * 倒计时节拍映射、货运隧道循环相位、近海回收区几何、海上委托空投窗口、场景带内建筑顶部约束。
 * 这里只放与渲染无关的纯计算，SceneRenderer 负责把结果画出来。
 */

import { COUNTDOWN_LABELS, COUNTDOWN_STEP_RATIO } from '../config/fieldOps';

export interface SceneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 倒计时标签索引：把「剩余秒数」按等分节拍映射到 COUNTDOWN_LABELS 的下标。
 * ratio=1（倒计时刚开始）→ 下标 0（第一拍）；ratio 递减到 0 → 最后下标（点火）。
 */
export function countdownLabelIndex(countdownSec: number, totalSec: number, stepRatio: number = COUNTDOWN_STEP_RATIO): number {
  const total = Math.max(0.0001, totalSec);
  const remain = Math.max(0, Math.min(1, countdownSec / total));
  const elapsed = 1 - remain;
  const idx = Math.floor(elapsed / Math.max(0.0001, stepRatio) + 1e-6);
  return Math.max(0, Math.min(COUNTDOWN_LABELS.length - 1, idx));
}

/** 货运隧道中第 index 个载荷块的循环相位（0→1，首尾相接）。 */
export function cargoPhase(t: number, travelSec: number, index: number, count: number): number {
  const c = Math.max(1, count);
  const p = t / Math.max(0.0001, travelSec) + index / c;
  return ((p % 1) + 1) % 1;
}

/** 近海回收区（画面右侧海面）的虚线矩形。 */
export function recoveryZoneRect(W: number, horizonY: number, groundY: number, k: number): SceneRect {
  const x0 = Math.round(W * 0.58);
  const x1 = W - 26;
  const y0 = horizonY + 22 * k;
  const y1 = Math.max(y0 + 56 * k, Math.min(groundY - 10, horizonY + 300 * k));
  return { x: x0, y: y0, w: Math.max(80, x1 - x0), h: Math.max(48, y1 - y0) };
}

export interface DropoffView {
  /** 当前是否应当绘制空投箱。 */
  visible: boolean;
  /** 距离可领取时刻还有多少秒（>0 表示还在下坠途中）。 */
  toReady: number;
  /** 距离消失还有多少秒。 */
  remaining: number;
}

/** 海上委托空投的可见性与剩余时间（flags.dropoffReadyAt 为空则不可见）。 */
export function dropoffView(flags: unknown, gameTimeSec: number, ttl: number): DropoffView {
  const readyAt = (flags as { dropoffReadyAt?: number } | null | undefined)?.dropoffReadyAt;
  if (typeof readyAt !== 'number' || !(readyAt > 0)) return { visible: false, toReady: 0, remaining: 0 };
  if (gameTimeSec > readyAt + ttl) return { visible: false, toReady: 0, remaining: 0 };
  return { visible: true, toReady: readyAt - gameTimeSec, remaining: readyAt + ttl - gameTimeSec };
}

/** 场景带内的建筑顶部约束：不低于 viewTop + margin，并同步修正高度。 */
export function bandTop(top: number, bottom: number, viewTop: number, margin: number): { top: number; h: number } {
  const minTop = viewTop + margin;
  if (top >= minTop) return { top, h: bottom - top };
  return { top: minTop, h: Math.max(24, bottom - minTop) };
}
