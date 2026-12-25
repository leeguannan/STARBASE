import type { RewardedAdResult, RewardedAdSlot } from '../config/ads';

export type PlatformKind = 'web' | 'wechat';
export type HapticLevel = 'light' | 'medium' | 'heavy';

export interface ViewportInfo {
  /** 物理像素宽度（canvas.width） */
  pixelWidth: number;
  /** 物理像素高度（canvas.height） */
  pixelHeight: number;
  /** CSS 逻辑宽高（微信为屏幕 pt） */
  cssWidth: number;
  cssHeight: number;
  /** 实际采用的渲染倍率（封顶 3） */
  dpr: number;
}

export interface CapsuleRect {
  /** 全部为 1080 逻辑宽度坐标系 */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SafeAreaInfo {
  /** 1080 逻辑宽度坐标系下的顶部内容安全起始 Y */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** 微信右上角胶囊在逻辑坐标系中的位置 */
  capsule: CapsuleRect | null;
  /** 微信模拟模式（Web ?wechatSim=1） */
  wechatSim: boolean;
  /** Web 模拟时的灵动岛矩形（逻辑坐标） */
  dynamicIsland: CapsuleRect | null;
  /** 逻辑画布高度（1080 * cssHeight / cssWidth） */
  logicalHeight: number;
  /** 逻辑宽度固定 1080 */
  logicalWidth: number;
}

export interface AudioBackend {
  unlock(): void;
  playBgm(track: string): void;
  stopBgm(): void;
  pauseBgm(): void;
  resumeBgm(): void;
  /**
   * 播放音效。
   * @param name 逻辑音效名（如 sfx_click / sfx_upgrade），缺省即资源文件名。
   * @param opts.gain 事件增益；缺省按逻辑名查 SFX_FILE_GAIN。
   *                  实际音量 = clamp(BASE_SFX_VOLUME × gain, 0, 1)。
   * @param opts.file 实际资源文件名（不含扩展名），用于连点音阶轮播
   *                   （sfx_upgrade_p0 … sfx_upgrade_p4）。对象池按该文件名分池。
   */
  playSfx(name: string, opts?: SfxPlayOptions): void;
  setBgmEnabled(enabled: boolean): void;
  setSfxEnabled(enabled: boolean): void;
  dispose(): void;
}

/** playSfx 的可选参数。 */
export interface SfxPlayOptions {
  /** 事件增益（相对 BASE_SFX_VOLUME）。 */
  gain?: number;
  /** 实际资源文件名（不含扩展名）。 */
  file?: string;
}

export interface PlatformCallbacks {
  onShow?: () => void;
  onHide?: () => void;
}

/** 平台无关的指针输入；坐标为 1080 逻辑宽坐标系。 */
export interface PointerInput {
  type: 'down' | 'move' | 'up' | 'cancel';
  x: number;
  y: number;
  pointerType?: 'mouse' | 'touch' | 'pen' | 'unknown';
}

export interface IPlatform {
  readonly kind: PlatformKind;
  readonly canvas: {
    width: number;
    height: number;
    getContext(type: '2d'): CanvasRenderingContext2D | null;
  };
  readonly ctx: CanvasRenderingContext2D;
  readonly viewport: ViewportInfo;
  readonly safe: SafeAreaInfo;
  resize(): void;
  storageGet(key: string): string | null;
  storageSet(key: string, value: string): void;
  vibrate(level: HapticLevel): void;
  setHapticsEnabled(enabled: boolean): void;
  createAudio(): AudioBackend;
  onShow(cb: () => void): void;
  onHide(cb: () => void): void;
  raf(cb: (t: number) => void): number;
  caf(id: number): void;
  now(): number;
  /** 绑定画布/触摸输入，App 不直接接触 DOM 或 wx.Touch。 */
  onPointer(cb: (ev: PointerInput) => void): void;
  /** 仅 Web 模拟用：标记灵动岛/胶囊覆盖层由 UI 绘制 */
  readonly showWeChatChrome: boolean;
  /**
   * 激励视频广告：完整看完才发奖（rewarded=true）。
   * 提前关闭 / 加载失败 / 不支持时返回 rewarded=false 与原因，绝不抛出给调用方。
 */
  showRewardedAd(slot: RewardedAdSlot): Promise<RewardedAdResult>;

  /* ------------------------------------------------------------------ *
   * Phase 2 云接口预留：当前**不实现**任何方法体。
   * 这些方法全部是可选的（带 `?`），平台层在获得明确授权前不得提供实现，
   * 也不得在任何地方发起网络请求；调用方必须自行判断能力是否存在。
   * 任何实现都必须显式征得用户同意后方可添加。
   * ------------------------------------------------------------------ */

  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  saveToCloud?(payload: string): Promise<{ ok: boolean; reason?: string }>;
  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  loadFromCloud?(): Promise<{ ok: boolean; payload?: string; reason?: string }>;
  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  submitScore?(payload: { score: number; tag?: string }): Promise<{ ok: boolean; reason?: string }>;
  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  fetchLeaderboard?(opts?: {
    limit?: number;
  }): Promise<{ ok: boolean; rows?: { rank: number; name: string; score: number }[]; reason?: string }>;
  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  track?(event: string, params?: Record<string, string | number | boolean>): void;
  /** Phase 2 云接口预留，当前不实现；任何实现都必须显式征得用户同意。 */
  shareApp?(payload: { title: string; desc?: string; imageUrl?: string; query?: string }): void;
}
