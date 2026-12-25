import type {
  AudioBackend,
  HapticLevel,
  IPlatform,
  PointerInput,
  SafeAreaInfo,
  SfxPlayOptions,
  ViewportInfo,
} from './IPlatform';
import {
  AD_BUSY_REASON,
  WECHAT_AD_UNIT_IDS,
  recordLocalEvent,
  type RewardedAdResult,
  type RewardedAdSlot,
} from '../config/ads';
import {
  SFX_EVENT_GAIN,
  UPGRADE_PITCH_MIN_INTERVAL_MS,
  isUpgradePitchFile,
  sfxGainFor,
  sfxVolume,
} from '../config/audio';
import { runRewardedAd, type RewardedVideoAdFactory } from './RewardedAd';
import { noteAdPlayed } from './AdFrequency';

declare const wx: any;

const LOGICAL_WIDTH = 1080;
const BASE_BGM_VOLUME = 0.34;
const SFX_POOL_SIZE = 4;

class WeChatAudioBackend implements AudioBackend {
  private bgm: any = null;
  private bgmTrack = '';
  /** 最近一次请求的曲目，设置页重新开启 BGM 时可恢复播放。 */
  private desiredBgm = '';
  private bgmEnabled = true;
  private sfxEnabled = true;
  private playing = false;
  private interrupted = false;
  private pools: Record<string, any[]> = {};
  private cursor: Record<string, number> = {};
  /** 连点节流：上次升级音阶播放时刻（毫秒）。 */
  private lastPitchAt = -Infinity;

  constructor() {
    try {
      if (typeof wx !== 'undefined' && typeof wx.setInnerAudioOption === 'function') {
        // iOS 静音拨片不应让游戏 BGM / 音效失声；前后台生命周期统一由 App 单点管理。
        wx.setInnerAudioOption({ obeyMuteSwitch: false });
      }
      if (typeof wx !== 'undefined' && typeof wx.onAudioInterruptionBegin === 'function') {
        wx.onAudioInterruptionBegin(() => {
          if (this.playing) {
            this.interrupted = true;
            this.pauseBgm();
          }
        });
      }
      if (typeof wx !== 'undefined' && typeof wx.onAudioInterruptionEnd === 'function') {
        wx.onAudioInterruptionEnd(() => {
          if (!this.interrupted) return;
          this.interrupted = false;
          if (this.bgmEnabled) this.resumeBgm();
        });
      }
    } catch {
      // 音频生命周期注册失败时不影响主流程。
    }
  }

  unlock(): void {
    // 微信小游戏音频上下文无需 Web 手势解锁。
  }

  private ensureBgm(track: string): any {
    if (this.bgm && this.bgmTrack === track) return this.bgm;
    if (this.bgm) {
      try {
        this.bgm.stop();
        this.bgm.destroy();
      } catch {
        // ignore
      }
    }
    if (typeof wx === 'undefined' || typeof wx.createInnerAudioContext !== 'function') return null;
    try {
      const ctx = wx.createInnerAudioContext();
      ctx.src = `audio/${track}.mp3`;
      ctx.loop = true;
      ctx.volume = BASE_BGM_VOLUME;
      ctx.autoplay = false;
      ctx.obeyMuteSwitch = false;
      if (typeof ctx.onError === 'function') ctx.onError(() => undefined);
      this.bgm = ctx;
      this.bgmTrack = track;
      return ctx;
    } catch {
      return null;
    }
  }

  playBgm(track: string): void {
    this.desiredBgm = track;
    if (!this.bgmEnabled) return;
    const ctx = this.ensureBgm(track);
    if (!ctx) return;
    try {
      ctx.play();
      this.playing = true;
    } catch {
      // ignore
    }
  }

  stopBgm(): void {
    if (this.bgm) {
      try {
        this.bgm.stop();
      } catch {
        // ignore
      }
    }
    this.playing = false;
  }

  pauseBgm(): void {
    if (this.bgm) {
      try {
        this.bgm.pause();
      } catch {
        // ignore
      }
    }
    this.playing = false;
  }

  resumeBgm(): void {
    if (!this.bgmEnabled || !this.bgm) return;
    try {
      this.bgm.play();
      this.playing = true;
    } catch {
      // ignore
    }
  }

  /**
   * 播放音效（V5.0 R1 轻柔精密仪器音景）。
   * - 实际音量 = clamp(BASE_SFX_VOLUME × 事件增益, 0, 1)，播放前写入 ctx.volume；
   * - 对象池按「实际资源文件名」分池，每池 4 槽；
   * - 播放只做 seek(0) + play()，禁止同步 stop()（避免尾音硬切与同步阻塞）。
   */
  playSfx(name: string, opts?: SfxPlayOptions): void {
    if (!this.sfxEnabled) return;
    if (typeof wx === 'undefined' || typeof wx.createInnerAudioContext !== 'function') return;
    // opts.file 指向实际资源（连点音阶轮播），对象池按它分池。
    const resource = opts?.file || name;
    const gain = opts?.gain ?? sfxGainFor(name) ?? sfxGainFor(resource) ?? SFX_EVENT_GAIN.ui;
    const volume = sfxVolume(gain);
    // 连点节流：70ms 窗口内只播一次升级音阶，避免连点刺耳。
    if (isUpgradePitchFile(resource)) {
      const now = Date.now();
      if (now - this.lastPitchAt < UPGRADE_PITCH_MIN_INTERVAL_MS) return;
      this.lastPitchAt = now;
    }
    try {
      let pool = this.pools[resource];
      if (!pool) {
        pool = [];
        for (let i = 0; i < SFX_POOL_SIZE; i++) {
          const ctx = wx.createInnerAudioContext();
          ctx.src = `audio/${resource}.mp3`;
          ctx.loop = false;
          ctx.volume = volume;
          ctx.autoplay = false;
          ctx.obeyMuteSwitch = false;
          if (typeof ctx.onError === 'function') ctx.onError(() => undefined);
          pool.push(ctx);
        }
        this.pools[resource] = pool;
        this.cursor[resource] = 0;
      }
      const idx = this.cursor[resource] ?? 0;
      const ctx = pool[idx % pool.length];
      this.cursor[resource] = (idx + 1) % pool.length;
      // 同一资源被不同事件增益复用时（如点火手动 / 后台自动），播放前同步音量。
      if (ctx.volume !== volume) ctx.volume = volume;
      // 四槽对象池：抢占最旧槽位时直接 seek(0)+play，避免 stop 造成尾音硬切和同步阻塞。
      ctx.seek(0);
      ctx.play();
    } catch {
      // ignore
    }
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (!enabled) {
      this.pauseBgm();
    } else if (this.bgm && this.bgmTrack === (this.desiredBgm || this.bgmTrack)) {
      this.resumeBgm();
    } else {
      const wanted = this.desiredBgm || this.bgmTrack;
      if (wanted) this.playBgm(wanted);
    }
  }

  setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  dispose(): void {
    this.stopBgm();
    if (this.bgm) {
      try {
        this.bgm.destroy();
      } catch {
        // ignore
      }
    }
    this.bgm = null;
    for (const key of Object.keys(this.pools)) {
      for (const ctx of this.pools[key]) {
        try {
          ctx.destroy();
        } catch {
          // ignore
        }
      }
    }
    this.pools = {};
  }
}

export class WeChatPlatform implements IPlatform {
  readonly kind = 'wechat' as const;
  readonly canvas: {
    width: number;
    height: number;
    getContext(type: '2d'): CanvasRenderingContext2D | null;
  };
  readonly ctx: CanvasRenderingContext2D;
  viewport: ViewportInfo;
  safe: SafeAreaInfo;
  private hapticsEnabled = true;
  private showCbs: Array<() => void> = [];
  private hideCbs: Array<() => void> = [];
  private memoryStorage: Record<string, string> = {};
  /** 激励视频播放锁：防连点（同一时刻只允许一个广告）。 */
  private adShowing = false;
  /** 平台创建的音频后端：广告播放前后由平台统一暂停 / 恢复 BGM。 */
  private audioBackend: WeChatAudioBackend | null = null;

  /** 逻辑坐标(1080 宽) → 物理像素的缩放系数。 */
  get scale(): number {
    return this.viewport.pixelWidth / LOGICAL_WIDTH;
  }

  constructor() {
    const canvas = wx.createCanvas();
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('WeChat Canvas 2D context unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this.viewport = { pixelWidth: 1080, pixelHeight: 1920, cssWidth: 390, cssHeight: 693, dpr: 2 };
    this.safe = {
      top: 120,
      bottom: 24,
      left: 0,
      right: 0,
      capsule: null,
      wechatSim: false,
      dynamicIsland: null,
      logicalHeight: 1920,
      logicalWidth: LOGICAL_WIDTH,
    };
    this.resize();
    if (typeof wx.onShow === 'function') {
      wx.onShow(() => {
        this.showCbs.forEach((cb) => cb());
      });
    }
    if (typeof wx.onHide === 'function') {
      wx.onHide(() => {
        this.hideCbs.forEach((cb) => cb());
      });
    }
  }

  get showWeChatChrome(): boolean {
    return false;
  }

  resize(): void {
    let win: any;
    try {
      win = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
    } catch {
      win = null;
    }
    const cssWidth = Math.max(1, Number(win?.windowWidth) || 390);
    const cssHeight = Math.max(1, Number(win?.windowHeight) || 693);
    const rawDpr = Number(win?.pixelRatio) || 2;
    const dpr = Math.min(3, Math.max(1, rawDpr));
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    this.viewport = { pixelWidth, pixelHeight, cssWidth, cssHeight, dpr };
    const s = LOGICAL_WIDTH / cssWidth;
    const logicalHeight = (LOGICAL_WIDTH * cssHeight) / cssWidth;
    let capsule: SafeAreaInfo['capsule'] = null;
    let top = 120;
    try {
      const rect = typeof wx.getMenuButtonBoundingClientRect === 'function' ? wx.getMenuButtonBoundingClientRect() : null;
      if (rect && rect.width > 0 && rect.height > 0) {
        capsule = {
          x: rect.left * s,
          y: rect.top * s,
          width: rect.width * s,
          height: rect.height * s,
        };
        // 顶部内容严格位于胶囊下方，并保留 12 逻辑 px（≥10px）间距。
        top = capsule.y + capsule.height + 12;
      } else {
        const statusBar = Number(win?.statusBarHeight) || 20;
        top = (statusBar + 44) * s + 12;
      }
    } catch {
      top = 120;
    }
    let bottom = 18;
    try {
      if (win && win.safeArea && typeof win.safeArea.bottom === 'number') {
        bottom = Math.max(10, (cssHeight - win.safeArea.bottom) * s + 6);
      }
    } catch {
      bottom = 18;
    }
    this.safe = {
      top,
      bottom,
      left: 0,
      right: 0,
      capsule,
      wechatSim: false,
      dynamicIsland: null,
      logicalHeight,
      logicalWidth: LOGICAL_WIDTH,
    };
  }

  onPointer(cb: (ev: PointerInput) => void): void {
    const map = (e: any, type: PointerInput['type']): PointerInput => {
      const t = (e && ((e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]))) || e || {};
      const cx = Number(t.clientX ?? t.pageX ?? t.x ?? 0);
      const cy = Number(t.clientY ?? t.pageY ?? t.y ?? 0);
      return {
        type,
        x: (cx / Math.max(1, this.viewport.cssWidth)) * 1080,
        y: (cy / Math.max(1, this.viewport.cssHeight)) * this.safe.logicalHeight,
        pointerType: 'touch',
      };
    };
    try {
      if (typeof wx.onTouchStart === 'function') wx.onTouchStart((e: any) => cb(map(e, 'down')));
      if (typeof wx.onTouchMove === 'function') wx.onTouchMove((e: any) => cb(map(e, 'move')));
      if (typeof wx.onTouchEnd === 'function') wx.onTouchEnd((e: any) => cb(map(e, 'up')));
      if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel((e: any) => cb(map(e, 'cancel')));
    } catch {
      // 输入绑定失败不阻断启动
    }
  }

  storageGet(key: string): string | null {
    try {
      if (typeof wx.getStorageSync === 'function') {
        const value = wx.getStorageSync(key);
        if (typeof value === 'string') return value.length > 0 ? value : null;
        if (value && typeof value === 'object') return JSON.stringify(value);
        return null;
      }
    } catch {
      // ignore
    }
    return this.memoryStorage[key] ?? null;
  }

  storageSet(key: string, value: string): void {
    this.memoryStorage[key] = value;
    try {
      if (typeof wx.setStorageSync === 'function') wx.setStorageSync(key, value);
    } catch {
      // ignore
    }
  }

  vibrate(level: HapticLevel): void {
    if (!this.hapticsEnabled) return;
    try {
      if (typeof wx.vibrateShort === 'function') {
        wx.vibrateShort({ type: level, fail: () => undefined });
      }
    } catch {
      // ignore
    }
  }

  setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  createAudio(): AudioBackend {
    this.audioBackend = new WeChatAudioBackend();
    return this.audioBackend;
  }

  /**
   * 微信激励视频：
   * - 未配置 adUnitId（开发验收期）直接放行，不阻塞体验；
   * - 有真实广告位时走标准 wx.createRewardedVideoAd 封装：拉取 → 展示 → 暂停 BGM
   *   → onClose(res.isEnded) 严谨判奖 → 恢复 BGM → 释放实例；
   * - 播放中再次点击直接拒绝（防连点锁），加载失败给友好提示。
   * - R3：实例按 adUnitId 单例复用（不再每次 create/destroy）；
   *   只有「完整看完」才计频控次数（冷却 / 每日上限 / 会话上限由 UI 层用
   *   `canPlayAd` 判定并置灰入口）。
   */
  async showRewardedAd(slot: RewardedAdSlot): Promise<RewardedAdResult> {
    const adUnitId = WECHAT_AD_UNIT_IDS[slot];
    if (!adUnitId) {
      // 开发/验收期：广告位 ID 未配置，直放行判奖。
      // 口径与线上保持一致（成功判奖即计频控次数），便于在开发期验收冷却 / 每日上限表现。
      noteAdPlayed(slot, this.now());
      return { rewarded: true };
    }
    if (this.adShowing) return { rewarded: false, reason: AD_BUSY_REASON };
    const factory: RewardedVideoAdFactory | null =
      typeof wx !== 'undefined' && typeof wx.createRewardedVideoAd === 'function'
        ? { createRewardedVideoAd: (opts: { adUnitId: string }) => wx.createRewardedVideoAd(opts) }
        : null;
    this.adShowing = true;
    try {
      return await runRewardedAd({
        adUnitId,
        factory,
        pauseBgm: () => this.audioBackend?.pauseBgm(),
        resumeBgm: () => this.audioBackend?.resumeBgm(),
        slot,
        recorder: { notePlayed: (s, t) => noteAdPlayed(s, t) },
        now: () => this.now(),
      });
    } finally {
      this.adShowing = false;
    }
  }

  /**
   * 炫耀式战绩分享（R3）。
   *
   * - 只调用 `wx.shareAppMessage({ title, imageUrl?, query? })`，不分享任何「得利」信息，
   *   文案不得出现「分享得奖励」「邀请好友得…」等诱导分享表述；
   * - 分享**不发放任何奖励**，也不改变任何游戏数值；
   * - `wx.shareAppMessage` 不存在（低版本 / 模拟器）时安全降级为 no-op，不抛错。
   */
  shareApp(payload: { title: string; desc?: string; imageUrl?: string; query?: string }): void {
    try {
      if (typeof wx === 'undefined' || typeof wx.shareAppMessage !== 'function') return;
      const opts: { title: string; imageUrl?: string; query?: string } = { title: payload.title };
      if (payload.imageUrl) opts.imageUrl = payload.imageUrl;
      if (payload.query) opts.query = payload.query;
      wx.shareAppMessage(opts);
    } catch {
      // 分享失败静默降级：绝不影响主流程，也绝不因此发奖。
    }
  }

  /**
   * 本地埋点（R3）：事件名与次数落盘到本地存储，**不发起任何网络请求**。
   * - 只累加次数与参数名，不落参数值，避免敏感信息进盘；
   * - 严禁调用 `wx.request` / `wx.uploadFile` 等任何网络 API；
   * - 失败静默降级，不抛错、不打印敏感信息到控制台。
   */
  track(event: string, params?: Record<string, string | number | boolean>): void {
    recordLocalEvent(
      {
        get: (key: string) => this.storageGet(key),
        set: (key: string, value: string) => this.storageSet(key, value),
      },
      event,
      params,
      this.now(),
    );
  }

  onShow(cb: () => void): void {
    this.showCbs.push(cb);
  }

  onHide(cb: () => void): void {
    this.hideCbs.push(cb);
  }

  raf(cb: (t: number) => void): number {
    const canvasRaf = (this.canvas as any).requestAnimationFrame;
    if (typeof canvasRaf === 'function') return canvasRaf.call(this.canvas, cb);
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    if (typeof g.requestAnimationFrame === 'function') return g.requestAnimationFrame(cb);
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
    return 0;
  }

  caf(id: number): void {
    const canvasCaf = (this.canvas as any).cancelAnimationFrame;
    if (typeof canvasCaf === 'function') {
      canvasCaf.call(this.canvas, id);
      return;
    }
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    if (typeof g.cancelAnimationFrame === 'function') g.cancelAnimationFrame(id);
  }

  now(): number {
    return Date.now();
  }
}
