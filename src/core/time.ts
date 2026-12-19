/**
 * 将原始帧间隔（毫秒）收敛到 [0, maxDeltaMs]。
 *
 * 首帧、切回前台、调试器断点都可能产生异常时间差；
 * 非有限值与负数一律按 0 处理，保证模拟层时间单调递增，避免倒流或瞬移。
 */
export function clampFrameDelta(deltaMs: number, maxDeltaMs = 100): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
    return 0;
  }
  const cap = Number.isFinite(maxDeltaMs) && maxDeltaMs > 0 ? maxDeltaMs : 0;
  return Math.min(deltaMs, cap);
}
