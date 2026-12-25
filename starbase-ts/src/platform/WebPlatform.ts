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

const LOGICAL_WIDTH = 1080;
const BASE_BGM_VOLUME = 0.34;

interface WebAudioState {
  bgm: HTMLAudioElement | null;
  bgmTrack: string;
  /** 最近一次请求的曲目：即使当时被设置静音，也要记住以便重新开启时直接续播。 */
  desiredBgm: string;
  bgmEnabled: boolean;
  sfxEnabled: boolean;
  unlocked: boolean;
  pendingBgm: string | null;
  pools: Map<string, HTMLAudioElement[]>;
  poolCursor: Map<string, number>;
  unlockedByGesture: boolean;
  /** 连点节流：上次升级音阶播放时刻（毫秒）。 */
  lastPitchAt: number;
}

class WebAudioBackend implements AudioBackend {
  private state: WebAudioState = {
    bgm: null,
    bgmTrack: '',
    desiredBgm: '',
    bgmEnabled: true,
    sfxEnabled: true,
    unlocked: false,
    pendingBgm: null,
    pools: new Map(),
    poolCursor: new Map(),
    unlockedByGesture: false,
    lastPitchAt: -Infinity,
  };

  constructor() {
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  unlock(): void {
    if (this.state.unlocked) return;
    this.state.unlocked = true;
    this.state.unlockedByGesture = true;
    if (this.state.pendingBgm && this.state.bgmEnabled) {
      const track = this.state.pendingBgm;
      this.state.pendingBgm = null;
      this.playBgm(track);
    }
  }

  private ensureBgm(track: string): HTMLAudioElement {
    if (this.state.bgm) {
      if (this.state.bgmTrack !== track) {
        this.state.bgm.pause();
        this.state.bgm = null;
      } else {
        return this.state.bgm;
      }
    }
    const audio = new Audio(`audio/${track}.mp3`);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = BASE_BGM_VOLUME;
    this.state.bgm = audio;
    this.state.bgmTrack = track;
    return audio;
  }

  playBgm(track: string): void {
    this.state.desiredBgm = track;
    if (!this.state.bgmEnabled) return;
    if (!this.state.unlocked) {
      this.state.pendingBgm = track;
      return;
    }
    try {
      const audio = this.ensureBgm(track);
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      // 音频资源缺失时保持静默，不阻断游戏主循环。
    }
  }

  stopBgm(): void {
    this.state.pendingBgm = null;
    if (this.state.bgm) {
      try {
        this.state.bgm.pause();
        this.state.bgm.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }

  pauseBgm(): void {
    if (this.state.bgm) {
      try {
        this.state.bgm.pause();
      } catch {
        // ignore
      }
    }
  }

  resumeBgm(): void {
    if (!this.state.bgmEnabled) return;
    if (!this.state.unlocked) {
      const wanted = this.state.desiredBgm || this.state.bgmTrack;
      if (wanted) this.state.pendingBgm = wanted;
      return;
    }
    try {
      const wanted = this.state.desiredBgm || this.state.bgmTrack;
      if (!wanted) return;
      const audio = this.ensureBgm(wanted);
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      // ignore
    }
  }

  /** 验收探针：真实下发的音效文件名序列（不受音频解锁状态影响，仅记录已送达后端且通道开启的调用）。 */
  plays: string[] = [];
  /** 验收探针：每次播放实际生效的音量（clamp(BASE_SFX_VOLUME × 增益)）。 */
  sfxAttempts = 0;

  /**
   * 播放音效（V5.0 R1 轻柔精密仪器音景）。
   * - 实际音量 = clamp(BASE_SFX_VOLUME × 事件增益, 0, 1)，播放前写入 audio.volume；
   * - 对象池按「实际资源文件名」分池，每池 4 槽；
   * - 播放只做 currentTime = 0 + play()，禁止同步 stop()。
   */
  playSfx(name: string, opts?: SfxPlayOptions): void {
    this.sfxAttempts += 1;
    if (!this.state.sfxEnabled) return;
    this.plays.push(name);
    if (!this.state.unlocked) return;
    // opts.file 指向实际资源（连点音阶轮播），对象池按它分池。
    const resource = opts?.file || name;
    const gain = opts?.gain ?? sfxGainFor(name) ?? sfxGainFor(resource) ?? SFX_EVENT_GAIN.ui;
    const volume = sfxVolume(gain);
    // 连点节流：70ms 窗口内只播一次升级音阶，避免连点刺耳。
    if (isUpgradePitchFile(resource)) {
      const now = Date.now();
      if (now - this.state.lastPitchAt < UPGRADE_PITCH_MIN_INTERVAL_MS) return;
      this.state.lastPitchAt = now;
    }
    try {
      let pool = this.state.pools.get(resource);
      if (!pool) {
        pool = [];
        for (let i = 0; i < 4; i++) {
          const a = new Audio(`audio/${resource}.mp3`);
          a.preload = 'auto';
          a.volume = volume;
          pool.push(a);
        }
        this.state.pools.set(resource, pool);
        this.state.poolCursor.set(resource, 0);
      }
      const idx = this.state.poolCursor.get(resource) ?? 0;
      const audio = pool[idx % pool.length];
      this.state.poolCursor.set(resource, (idx + 1) % pool.length);
      // 同一资源被不同事件增益复用时（如点火手动 / 后台自动），播放前同步音量。
      if (audio.volume !== volume) audio.volume = volume;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      // ignore
    }
  }

  setBgmEnabled(enabled: boolean): void {
    this.state.bgmEnabled = enabled;
    if (!enabled) {
      this.pauseBgm();
    } else if (this.state.bgm && this.state.bgmTrack === (this.state.desiredBgm || this.state.bgmTrack)) {
      this.resumeBgm();
    } else {
      const wanted = this.state.desiredBgm || this.state.bgmTrack;
      if (wanted) this.playBgm(wanted);
    }
  }

  setSfxEnabled(enabled: boolean): void {
    this.state.sfxEnabled = enabled;
  }

  dispose(): void {
    this.stopBgm();
    this.state.pools.clear();
    this.state.bgm = null;
  }
}

export class WebPlatform implements IPlatform {
  readonly kind = 'web' as const;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  viewport: ViewportInfo;
  safe: SafeAreaInfo;
  private wechatSim: boolean;
  private hapticsEnabled = true;
  private showCbs: Array<() => void> = [];
  private hideCbs: Array<() => void> = [];
  private resizeCbs: Array<() => void> = [];

  /** 逻辑坐标(1080 宽) → 物理像素的缩放系数。 */
  get scale(): number {
    return this.viewport.pixelWidth / LOGICAL_WIDTH;
  }

  onResize(cb: () => void): void {
    this.resizeCbs.push(cb);
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    const params = new URLSearchParams(window.location.search);
    this.wechatSim = params.get('wechatSim') === '1';
    this.viewport = { pixelWidth: 1080, pixelHeight: 1920, cssWidth: 540, cssHeight: 960, dpr: 2 };
    this.safe = {
      top: 24,
      bottom: 16,
      left: 0,
      right: 0,
      capsule: null,
      wechatSim: this.wechatSim,
      dynamicIsland: null,
      logicalHeight: 1920,
      logicalWidth: LOGICAL_WIDTH,
    };
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.hideCbs.forEach((cb) => cb());
      else this.showCbs.forEach((cb) => cb());
    });
  }

  get showWeChatChrome(): boolean {
    return this.wechatSim;
  }

  resize(): void {
    const cssWidth = Math.max(1, window.innerWidth || 390);
    const cssHeight = Math.max(1, window.innerHeight || 844);
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = Math.min(3, Math.max(1, rawDpr));
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    this.canvas.width = pixelWidth;
    this.canvas.height = pixelHeight;
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.viewport = { pixelWidth, pixelHeight, cssWidth, cssHeight, dpr };
    const logicalHeight = (LOGICAL_WIDTH * cssHeight) / cssWidth;
    const s = LOGICAL_WIDTH / cssWidth; // css px -> logical units
    if (this.wechatSim) {
      // 以 WeChat iPhone 15 实际胶囊坐标（pt）做视觉压测：left 281, top 54, 87×32
      const capsule = { x: 281 * s, y: 54 * s, width: 87 * s, height: 32 * s };
      this.safe = {
        top: capsule.y + capsule.height + 14,
        bottom: 34 * s,
        left: 0,
        right: 0,
        capsule,
        wechatSim: true,
        dynamicIsland: { x: 128.5 * s, y: 11 * s, width: 133 * s, height: 36.5 * s },
        logicalHeight,
        logicalWidth: LOGICAL_WIDTH,
      };
    } else {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      this.safe = {
        top: coarse ? 46 : 26,
        bottom: coarse ? 24 : 14,
        left: 0,
        right: 0,
        capsule: null,
        wechatSim: false,
        dynamicIsland: null,
        logicalHeight,
        logicalWidth: LOGICAL_WIDTH,
      };
    }
    this.resizeCbs.forEach((cb) => cb());
  }

  onPointer(cb: (ev: PointerInput) => void): void {
    const map = (e: PointerEvent): PointerInput => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = rect.width > 0 ? 1080 / rect.width : 1;
      const sy = rect.height > 0 ? this.safe.logicalHeight / rect.height : 1;
      const typeMap: Record<string, PointerInput['type']> = {
        pointerdown: 'down', pointermove: 'move', pointerup: 'up', pointercancel: 'cancel',
      };
      return {
        type: typeMap[e.type] ?? 'move',
        x: (e.clientX - rect.left) * sx,
        y: (e.clientY - rect.top) * sy,
        pointerType: e.pointerType === 'touch' || e.pointerType === 'pen' ? e.pointerType : 'mouse',
      };
    };
    this.canvas.addEventListener('pointerdown', (e) => cb(map(e)));
    this.canvas.addEventListener('pointermove', (e) => cb(map(e)));
    this.canvas.addEventListener('pointerup', (e) => cb(map(e)));
    this.canvas.addEventListener('pointercancel', (e) => cb(map(e)));
  }

  storageGet(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  storageSet(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // 隐私模式等场景静默降级为内存态会话。
    }
  }

  /** 验收探针：真实下发的平台震动序列。 */
  vibrates: string[] = [];
  vibrateAttempts = 0;

  vibrate(level: HapticLevel): void {
    this.vibrateAttempts += 1;
    if (!this.hapticsEnabled) return;
    this.vibrates.push(level);
    try {
      const nav = window.navigator as Navigator & { vibrate?: (pattern: number | number[]) => boolean };
      if (typeof nav.vibrate === 'function') {
        const ms = level === 'heavy' ? 40 : level === 'medium' ? 24 : 12;
        nav.vibrate(ms);
      }
    } catch {
      // ignore
    }
  }

  setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  createAudio(): AudioBackend {
    return new WebAudioBackend();
  }

  /**
   * Web 端激励视频：浏览器没有微信广告位。
   * - 未配置广告位时直接放行（开发验收期不阻塞体验）；
   * - 注入 window.__starbaseRewardedAd 钩子后按钩子结果判奖，便于 Web 端联调与单测；
   * - 其余情况按「无广告能力」处理，不发奖。
   * - R3：与微信端同一套频控口径——只有「完整看完」才计次
   *   （冷却 / 每日上限 / 会话上限由 UI 层用 `canPlayAd` 判定并置灰入口）。
   */
  async showRewardedAd(slot: RewardedAdSlot): Promise<RewardedAdResult> {
    const adUnitId = WECHAT_AD_UNIT_IDS[slot];
    if (!adUnitId) {
      // 开发/验收期：广告位 ID 未配置，直放行判奖；口径与线上一致，成功判奖即计频控次数。
      noteAdPlayed(slot, this.now());
      return { rewarded: true };
    }
    const hook = (globalThis as unknown as { __starbaseRewardedAd?: (s: RewardedAdSlot) => unknown }).__starbaseRewardedAd;
    if (typeof hook === 'function') {
      try {
        const res = await hook(slot);
        if (res && typeof res === 'object' && 'rewarded' in res) {
          const r = res as { rewarded: boolean; reason?: string };
          if (r.rewarded) noteAdPlayed(slot, this.now());
          return { rewarded: !!r.rewarded, reason: r.reason };
        }
        if (res) noteAdPlayed(slot, this.now());
        return { rewarded: !!res };
      } catch (err) {
        return { rewarded: false, reason: err instanceof Error ? err.message : '广告加载失败，请稍后再试' };
      }
    }
    const factory: RewardedVideoAdFactory | null = null;
    return runRewardedAd({
      adUnitId,
      factory,
      slot,
      recorder: { notePlayed: (s, t) => noteAdPlayed(s, t) },
      now: () => this.now(),
    });
  }

  /**
   * 炫耀式战绩分享（Web 端）：
   * - 优先使用浏览器原生分享能力 `navigator.share`（存在才调用）；
   * - 浏览器不支持时安全降级为 no-op，不抛错；
   * - 分享不发放任何奖励，也不改变任何游戏数值。
   */
  shareApp(payload: { title: string; desc?: string; imageUrl?: string; query?: string }): void {
    try {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: ShareData) => Promise<void> }) : null;
      if (!nav || typeof nav.share !== 'function') return;
      const data: ShareData = { title: payload.title };
      if (payload.desc) data.text = payload.desc;
      const href = typeof location !== 'undefined' ? location.href : '';
      if (href) data.url = href;
      const p = nav.share(data);
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      // 分享失败静默降级，绝不影响主流程。
    }
  }

  /**
   * 本地埋点（R3）：事件名与次数写入 localStorage，**不发起任何网络请求**。
   * - 只累加次数与参数名，不落参数值；
   * - 失败静默降级（隐私模式等），不抛错、不打印敏感信息。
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
    return window.requestAnimationFrame(cb);
  }

  caf(id: number): void {
    window.cancelAnimationFrame(id);
  }

  now(): number {
    return Date.now();
  }
}
