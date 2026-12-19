/**
 * 逻辑像素 → 物理像素的适配结果。
 *
 * width / height：逻辑绘制尺寸（与 wx.getWindowInfo() 的窗口尺寸一致）
 * backingWidth / backingHeight：主画布实际像素尺寸
 * scaleX / scaleY：ctx.setTransform 使用的缩放系数
 */
export interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly backingWidth: number;
  readonly backingHeight: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/**
 * 根据窗口尺寸与设备像素比计算画布尺寸。
 *
 * - 逻辑尺寸至少为 1；
 * - 像素比收敛到 [1, maxPixelRatio]，非法值按 1 处理；
 * - 画布物理尺寸取整后再反推缩放系数，保证逻辑坐标与物理像素严格对应。
 */
export function resolveViewport(
  windowWidth: number,
  windowHeight: number,
  devicePixelRatio: number,
  maxPixelRatio = 2,
): Viewport {
  const width = Number.isFinite(windowWidth) ? Math.max(1, Math.round(windowWidth)) : 1;
  const height = Number.isFinite(windowHeight) ? Math.max(1, Math.round(windowHeight)) : 1;

  const cap = Number.isFinite(maxPixelRatio) && maxPixelRatio >= 1 ? maxPixelRatio : 1;
  const requested =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const pixelRatio = Math.min(Math.max(requested, 1), cap);

  const backingWidth = Math.max(1, Math.round(width * pixelRatio));
  const backingHeight = Math.max(1, Math.round(height * pixelRatio));

  return {
    width,
    height,
    pixelRatio,
    backingWidth,
    backingHeight,
    scaleX: backingWidth / width,
    scaleY: backingHeight / height,
  };
}
