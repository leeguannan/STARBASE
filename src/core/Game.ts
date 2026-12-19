import { GAME_CONFIG } from '../config.ts';
import type { RenderContext } from './render-context.ts';
import type { Scene } from './scene.ts';
import { clampFrameDelta } from './time.ts';
import { resolveViewport, type Viewport } from './viewport.ts';

type MainCanvas = ReturnType<typeof wx.createCanvas>;

/**
 * 小游戏主循环与宿主生命周期适配。
 *
 * - 首次 wx.createCanvas() 即屏幕主画布；
 * - 窗口尺寸变化时重新计算画布尺寸与缩放；
 * - onHide 暂停并取消帧回调，onShow 恢复且不补帧；
 * - 所有绘制都在逻辑像素坐标系下进行，场景无需关心 DPR。
 */
export class Game {
  private readonly canvas: MainCanvas;
  private readonly ctx: RenderContext;
  private readonly scene: Scene;
  private viewport: Viewport;
  private running = false;
  private paused = false;
  private frameHandle: number | null = null;
  private lastTimestamp: number | null = null;
  private elapsedMs = 0;

  constructor(scene: Scene) {
    this.scene = scene;
    this.canvas = wx.createCanvas();
    const context = this.canvas.getContext('2d') as RenderContext | null;
    if (!context) {
      throw new Error('STARBASE: 2D canvas context is unavailable');
    }
    this.ctx = context;
    this.viewport = this.measureViewport();
    this.applyViewport();
  }

  /** 启动主循环并注册宿主生命周期监听，重复调用无副作用。 */
  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.paused = false;
    wx.onWindowResize(this.handleResize);
    wx.onHide(this.handleHide);
    wx.onShow(this.handleShow);
    this.frameHandle = requestAnimationFrame(this.tick);
  }

  /** 停止主循环并注销全部监听，可在 start() 后再次调用以重启。 */
  stop(): void {
    if (!this.running) {
      return;
    }
    this.running = false;
    this.cancelPendingFrame();
    wx.offWindowResize(this.handleResize);
    wx.offHide(this.handleHide);
    wx.offShow(this.handleShow);
    this.lastTimestamp = null;
  }

  private readonly tick = (timestamp: number): void => {
    this.frameHandle = null;
    if (!this.running || this.paused) {
      return;
    }

    const rawDelta = this.lastTimestamp === null ? 0 : timestamp - this.lastTimestamp;
    const deltaMs = clampFrameDelta(rawDelta, GAME_CONFIG.maxFrameDeltaMs);
    this.lastTimestamp = timestamp;
    this.elapsedMs += deltaMs;

    this.scene.update({
      deltaSeconds: deltaMs / 1000,
      elapsedSeconds: this.elapsedMs / 1000,
    });
    this.render();
    this.frameHandle = requestAnimationFrame(this.tick);
  };

  private readonly handleResize = (): void => {
    if (!this.running) {
      return;
    }
    this.applyViewport();
    if (!this.paused) {
      this.render();
    }
  };

  private readonly handleHide = (): void => {
    if (!this.running || this.paused) {
      return;
    }
    this.paused = true;
    this.cancelPendingFrame();
    this.lastTimestamp = null;
  };

  private readonly handleShow = (): void => {
    if (!this.running || !this.paused) {
      return;
    }
    this.paused = false;
    this.lastTimestamp = null;
    this.applyViewport();
    this.frameHandle = requestAnimationFrame(this.tick);
  };

  private measureViewport(): Viewport {
    const info = wx.getWindowInfo();
    return resolveViewport(
      info.windowWidth,
      info.windowHeight,
      info.pixelRatio,
      GAME_CONFIG.maxPixelRatio,
    );
  }

  private applyViewport(): void {
    this.viewport = this.measureViewport();
    this.canvas.width = this.viewport.backingWidth;
    this.canvas.height = this.viewport.backingHeight;
    this.ctx.setTransform(this.viewport.scaleX, 0, 0, this.viewport.scaleY, 0, 0);
  }

  private render(): void {
    this.ctx.save();
    try {
      this.ctx.setTransform(this.viewport.scaleX, 0, 0, this.viewport.scaleY, 0, 0);
      this.scene.render(this.ctx, this.viewport);
    } finally {
      this.ctx.restore();
    }
  }

  private cancelPendingFrame(): void {
    if (this.frameHandle !== null) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
  }
}
