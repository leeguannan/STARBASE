import { TESTING_ECONOMY } from '../config/economy';
import { COLORS } from '../config/theme';
import { GameSimulation } from '../core/GameSimulation';
import { parseSave, serializeSave, SAVE_KEY } from '../core/save';
import type { BannerEvent, GameState } from '../core/types';
import type { DerivedStats } from '../core/formulas';
import type { IPlatform, HapticLevel, PointerInput } from '../platform/IPlatform';
import { SceneRenderer } from '../render/SceneRenderer';
import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText } from '../render/CanvasKit';
import { ChallengeManager, type ChallengeHost } from '../challenges/Challenges';
import {
  renderTopBar, renderTabBar, renderToast, renderModal, drawWeChatSystemChrome,
} from './Chrome';
import { renderHome } from './HomeScreen';
import { renderHangar } from './HangarScreen';
import { renderMissions } from './MissionsScreen';
import { renderOrbit } from './OrbitScreen';
import { renderSupplies } from './SuppliesScreen';
import { Ui, type BatchCount, type HitRegion, type ModalKind, type TabId, type UiHost } from './UIKit';

const SETTINGS_KEY = 'project_starbase_settings_v1';
export const BGM_TRACK = 'bgm_orbital_dawn';

const SFX_FILES: Record<string, string> = {
  click: 'sfx_click',
  build: 'sfx_build',
  upgrade: 'sfx_upgrade',
  boost: 'sfx_upgrade',
  ignition: 'sfx_ignition',
  separation: 'sfx_separation',
  cash: 'sfx_cash',
  contract: 'sfx_contract',
  landing: 'sfx_landing',
  error: 'sfx_error',
  accident: 'sfx_accident',
};

interface ToastState { text: string; color: string; at: number; }
interface SettingsState { bgm: boolean; sfx: boolean; haptics: boolean; }

interface ActivePointer {
  x0: number; y0: number; startScroll: number; moved: boolean; hit: HitRegion | null; time0: number;
  lastY: number; lastT: number; vel: number;
}

export interface DebugSnapshot {
  tab: TabId; sub: string; modal: ModalKind; challenge: Record<string, unknown>;
  hits: Array<{ id: string; x: number; y: number; w: number; h: number; kind?: string }>;
  maxScroll: Record<string, number>; scroll: Record<string, number>;
  state: Record<string, unknown>; toast: string; settings: SettingsState; tutorialStep: number;
  platform: { kind: string; safe: unknown; viewport: unknown };
}

/**
 * 应用总控：纯 Canvas 游戏循环、输入分发、页面编排、存档/离线/音频/触感联动。
 * 不直接引用 document / window / wx，双端差异全部经 IPlatform 抽象隔离。
 */
export class App implements UiHost, ChallengeHost {
  readonly platform: IPlatform;
  readonly ctx: Ctx;
  sim: GameSimulation;
  state: GameState;
  stats: DerivedStats;
  get safe() { return this.platform.safe; }
  scene: SceneRenderer;
  audio: ReturnType<IPlatform['createAudio']>;
  settings: SettingsState = { bgm: true, sfx: true, haptics: true };
  activeTab: TabId = 'home';
  modal: ModalKind = null;
  hits: HitRegion[] = [];
  pressedId: string | null = null;
  time = 0;
  now = Date.now();
  safeTop: number;
  safeBottom: number;
  challenges: ChallengeManager = new ChallengeManager();
  tutorialStep = 0;
  batch: BatchCount = 1;

  private subtabs: Record<TabId, string> = { home: '', hangar: 'rockets', missions: 'contracts', orbit: 'station', supplies: 'offline' };
  private scroll: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  private maxScroll: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  private scrollVel: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  private toastState: ToastState | null = null;
  private saveTimer = 0;
  private pointer: ActivePointer | null = null;
  private modalHitStart = 0;
  private challengeHitStart = 0;
  private lastEventKey = '';
  private running = false;
  private paused = false;
  private lastFrameMs = 0;
  private lastHiddenAt = 0;
  private ui!: Ui;
  private rafBound: (t: number) => void;
  private screenHeight = 1920;

  constructor(platform: IPlatform) {
    this.platform = platform;
    this.ctx = platform.ctx as unknown as Ctx;
    this.safeTop = platform.safe.top;
    this.safeBottom = platform.safe.bottom;
    this.loadSettings();
    const loaded = parseSave(platform.storageGet(SAVE_KEY), Date.now());
    this.sim = new GameSimulation(loaded.state, TESTING_ECONOMY);
    this.state = this.sim.state;
    this.stats = this.sim.stats();
    this.scene = new SceneRenderer();
    this.audio = platform.createAudio();
    this.audio.setBgmEnabled(this.settings.bgm);
    this.audio.setSfxEnabled(this.settings.sfx);
    platform.setHapticsEnabled(this.settings.haptics);
    this.tutorialStep = this.state.tutorialStep || 0;
    // 读档后按真实时间戳结算离线收益。
    if (loaded.status === 'loaded' || loaded.status === 'migrated') {
      const report = this.sim.applyLoadOffline(Date.now());
      if (report) this.modal = 'offline';
      if (this.state.pendingOfflineReport) this.modal = 'offline';
    }
    if (loaded.notice) this.toast(loaded.notice, COLORS.amber);
    this.lastEventKey = this.eventKeyOf(this.sim.events[this.sim.events.length - 1]);
    this.rafBound = () => this.frame();
    platform.onPointer((ev) => this.onPointer(ev));
    platform.onShow(() => this.onShow());
    platform.onHide(() => this.onHide());
    this.resize();
    // 首次手势后由平台自动解锁音频并播放待播 BGM。
    this.audio.playBgm(BGM_TRACK);
    void this.audio;
  }

  // ============================ 生命周期 ============================
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = this.platform.now();
    this.platform.raf(this.rafBound);
  }

  stop(): void {
    this.running = false;
    this.saveNow();
    this.audio.stopBgm();
  }

  private resize(): void {
    this.platform.resize();
    this.safeTop = this.platform.safe.top;
    this.safeBottom = this.platform.safe.bottom;
    this.screenHeight = this.platform.safe.logicalHeight;
  }

  private onHide(): void {
    this.saveNow();
    this.paused = true;
    this.audio.pauseBgm();
    this.lastHiddenAt = Date.now();
  }

  private onShow(): void {
    const now = Date.now();
    const from = this.lastHiddenAt || this.sim.state.lastSavedAt || now;
    const elapsedSec = Math.max(0, (now - from) / 1000);
    this.paused = false;
    this.lastFrameMs = this.platform.now();
    this.audio.resumeBgm();
    if (elapsedSec >= 15) {
      const report = this.sim.applyOfflineRewards(elapsedSec);
      if (report) this.modal = 'offline';
    }
    this.lastHiddenAt = 0;
  }

  private loadSettings(): void {
    try {
      const raw = this.platform.storageGet(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SettingsState>;
        this.settings = {
          bgm: typeof parsed.bgm === 'boolean' ? parsed.bgm : true,
          sfx: typeof parsed.sfx === 'boolean' ? parsed.sfx : true,
          haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : true,
        };
      }
    } catch {
      // 设置损坏时恢复默认
    }
  }

  private persistSettings(): void {
    try {
      this.platform.storageSet(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
  }

  // ============================ UiHost ============================
  toast(text: string, color: string = COLORS.cyan): void {
    this.toastState = { text, color, at: this.time };
  }

  sfx(name: string): void {
    const file = SFX_FILES[name] ?? name;
    this.audio.playSfx(file);
  }

  haptic(level: HapticLevel): void {
    if (!this.settings.haptics) return;
    this.platform.vibrate(level);
  }

  saveSoon(): void {
    this.saveTimer = 0.9;
  }

  saveNow(): void {
    try {
      this.sim.state.lastSavedAt = Date.now();
      this.platform.storageSet(SAVE_KEY, serializeSave(this.sim.state));
      this.saveTimer = 0;
    } catch {
      // 存储不可用时保持内存运行
    }
  }

  switchTab(tab: TabId, sub?: string): void {
    if (sub) this.subtabs[tab] = sub;
    if (this.activeTab !== tab) {
      this.activeTab = tab;
      this.scrollVel[tab] = 0;
    }
    this.scroll[tab] = 0;
    this.modal = null;
  }

  setSubtab(tab: TabId, sub: string): void {
    this.subtabs[tab] = sub;
    this.scroll[tab] = 0;
    this.scrollVel[tab] = 0;
  }

  setBatch(batch: BatchCount): void {
    this.batch = batch;
    this.sfx('click');
    this.haptic('light');
  }

  subOf(tab: TabId): string {
    return this.subtabs[tab];
  }

  openModal(kind: ModalKind): void {
    if (kind === 'offline' && !this.sim.state.pendingOfflineReport) return;
    this.modal = kind;
  }

  closeModal(): void {
    this.modal = null;
  }

  setSetting(key: keyof SettingsState, v: boolean): void {
    this.settings = { ...this.settings, [key]: v };
    this.persistSettings();
    if (key === 'bgm') this.audio.setBgmEnabled(v);
    else if (key === 'sfx') this.audio.setSfxEnabled(v);
    else if (key === 'haptics') this.platform.setHapticsEnabled(v);
    if (key === 'sfx' && v) this.audio.playSfx('sfx_click');
    if (key === 'haptics' && v) this.platform.vibrate('light');
    this.toast(`${key === 'bgm' ? '背景音乐' : key === 'sfx' ? '音效反馈' : '触感反馈'}已${v ? '开启' : '关闭'}`, v ? COLORS.green : COLORS.amber);
  }

  startChallenge(kind: 'flight' | 'landing'): void {
    if (kind === 'landing' && !this.sim.state.facilities.asds.built) {
      this.sfx('click');
      this.toast('需先建成 Stage 5 海上回收平台与翻新船坞，才能进行精准回收挑战', COLORS.amber);
      return;
    }
    this.modal = null;
    this.pointer = null;
    this.pressedId = null;
    this.challenges.start(kind, this);
    this.lastFrameMs = this.platform.now();
  }

  exitChallenge(): void {
    this.challenges.stop();
    this.pressedId = null;
    this.lastFrameMs = this.platform.now();
    this.saveSoon();
  }

  requestPrestige(): void {
    this.openModal('prestige');
  }

  // ============================ 主循环 ============================
  private frame(): void {
    if (!this.running) return;
    const nowMs = this.platform.now();
    let dt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.1);
    this.update(dt);
    this.render();
    this.platform.raf(this.rafBound);
  }

  private update(dt: number): void {
    if (this.paused) return;
    this.time += dt;
    const inChallenge = this.challenges.mode !== null;
    if (inChallenge) {
      this.challenges.update(dt);
      if (this.challenges.mode === null) {
        // exit requested from within challenge button
      }
    } else {
      this.sim.tick(dt);
      this.scene.update(dt, this.sim);
    }
    this.processEvents();
    // 惯性滚动衰减
    const tab = this.activeTab;
    if (!inChallenge && !this.modal && Math.abs(this.scrollVel[tab]) > 1) {
      const vel = this.scrollVel[tab];
      const before = this.scroll[tab];
      this.scroll[tab] = Math.max(0, Math.min(this.maxScroll[tab], before + vel * dt));
      this.scrollVel[tab] *= Math.exp(-4.6 * dt);
      if (this.scroll[tab] === before && Math.abs(vel) > 60) this.scrollVel[tab] = 0;
    }
    if (this.saveTimer > 0) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) this.saveNow();
    }
    if (this.state.pendingOfflineReport && !this.modal && !this.challenges.mode) {
      this.modal = 'offline';
    }
    this.now = Date.now();
  }

  private eventKeyOf(ev: BannerEvent | undefined): string {
    if (!ev) return '';
    return `${ev.type}|${ev.at.toFixed(3)}|${ev.text}`;
  }

  private processEvents(): void {
    const evs = this.sim.events;
    if (!evs.length) return;
    let start = 0;
    if (this.lastEventKey) {
      for (let i = evs.length - 1; i >= 0; i--) {
        if (this.eventKeyOf(evs[i]) === this.lastEventKey) { start = i + 1; break; }
      }
    }
    for (let i = start; i < evs.length; i++) this.handleEvent(evs[i]);
    const last = evs[evs.length - 1];
    this.lastEventKey = this.eventKeyOf(last);
  }

  private handleEvent(ev: BannerEvent): void {
    const t = ev.type;
    const color = ev.color ?? COLORS.cyan;
    if (t === 'launch') {
      this.sfx('ignition'); this.haptic('heavy'); this.toast(ev.text, COLORS.green);
    } else if (t === 'build') {
      this.sfx('build'); this.haptic('heavy'); this.toast(ev.text, COLORS.amber);
    } else if (t === 'upgrade' || t === 'tech' || t === 'crew' || t === 'station') {
      this.sfx('upgrade'); this.haptic('medium'); this.toast(ev.text, color);
    } else if (t === 'contract') {
      if (ev.text.startsWith('合同达成')) { this.sfx('contract'); this.haptic('medium'); }
      else { this.sfx('cash'); this.haptic('light'); }
      this.toast(ev.text, color);
    } else if (t === 'recovery_queued' || t === 'recovery' || t === 'recovery_done') {
      this.sfx(ev.text.includes('翻新完成') ? 'cash' : 'landing'); this.haptic('medium'); this.toast(ev.text, color);
    } else if (t === 'expedition' || t === 'prestige') {
      this.sfx('contract'); this.haptic('heavy'); this.toast(ev.text, color);
    } else if (t === 'accident') {
      this.sfx('accident'); this.haptic('heavy'); this.toast(ev.text, '#FF8B5C');
    } else if (t === 'boost' || t === 'chest' || t === 'daily' || t === 'offline' || t === 'challenge') {
      this.sfx('cash'); this.haptic('light'); this.toast(ev.text, color);
    } else if (t === 'info') {
      if (ev.text.includes('不足') || ev.text.includes('未') || ev.text.includes('需') || ev.text.includes('无法')) {
        this.sfx('click'); this.toast(ev.text, COLORS.amber);
      }
    }
  }

  // ============================ 输入 ============================
  private onPointer(ev: PointerInput): void {
    this.now = Date.now();
    if (this.challenges.mode) {
      if (ev.type === 'down') this.challenges.pointerDown(ev.x, ev.y);
      else if (ev.type === 'up' || ev.type === 'cancel') this.challenges.pointerUp();
      return;
    }
    if (ev.type === 'down') {
      const hit = this.hitAt(ev.x, ev.y);
      this.pointer = {
        x0: ev.x, y0: ev.y, startScroll: this.scroll[this.activeTab], moved: false, hit,
        time0: this.time, lastY: ev.y, lastT: this.time, vel: 0,
      };
      this.pressedId = hit?.id ?? null;
      this.scrollVel[this.activeTab] = 0;
    } else if (ev.type === 'move') {
      const p = this.pointer;
      if (!p) return;
      const dy = ev.y - p.y0;
      if (!p.moved && Math.abs(dy) > 12 && !this.modal) {
        p.moved = true;
        this.pressedId = null;
      }
      if (p.moved && !this.modal) {
        const tab = this.activeTab;
        const dt = Math.max(0.001, this.time - p.lastT);
        const v = -(ev.y - p.lastY) / dt;
        p.vel = p.vel * 0.65 + v * 0.35;
        const target = Math.max(0, Math.min(this.maxScroll[tab], p.startScroll - dy));
        this.scroll[tab] = target;
        p.lastY = ev.y;
        p.lastT = this.time;
      }
    } else if (ev.type === 'up' || ev.type === 'cancel') {
      const p = this.pointer;
      this.pointer = null;
      this.pressedId = null;
      if (!p) return;
      if (p.moved) {
        if (!this.modal) this.scrollVel[this.activeTab] = Math.max(-3200, Math.min(3200, p.vel));
        return;
      }
      if (ev.type === 'cancel') return;
      // 以最新渲染命中为准（同一次按压期间页面可能重排）
      const hit = this.hitAt(p.x0, p.y0) ?? p.hit;
      if (hit) this.invokeHit(hit);
    }
  }

  private hitAt(x: number, y: number): HitRegion | null {
    if (this.modal) {
      const modalHits = this.hits.slice(this.modalHitStart);
      for (let i = modalHits.length - 1; i >= 0; i--) {
        const h = modalHits[i];
        if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
      }
      return null;
    }
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }

  private invokeHit(hit: HitRegion): void {
    if (hit.id === 'modal:mask') {
      if (this.modal === 'settings' || this.modal === 'prestige') this.modal = null;
      return;
    }
    if (hit.kind === 'tab') {
      this.sfx('click'); this.haptic('light');
      hit.onClick?.();
      return;
    }
    this.sfx('click');
    this.haptic('light');
    hit.onClick?.();
  }

  // ============================ 渲染 ============================
  private render(): void {
    const ctx = this.ctx;
    const W = 1080;
    const pv = this.platform.safe;
    const H = Math.max(pv.logicalHeight, this.screenHeight);
    const scale = this.platform.viewport.pixelWidth / W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    // 每帧清屏，避免切换页签后低处内容透出上一页残留像素。
    ctx.fillStyle = COLORS.bg0;
    ctx.fillRect(0, 0, W, H + 4);
    this.hits = [];
    this.pressedId = this.pointer ? this.pressedId : null;
    this.stats = this.sim.stats();
    this.state = this.sim.state;

    if (this.challenges.mode) {
      this.challenges.render(ctx, W, H, this.safeTop, this.safeBottom, this.time);
      this.challengeHitStart = 0;
      // 挑战模式的反馈浮条固定在遥测顶栏下方的留白带，绝不遮挡节流阀/分离等关键操控。
      this.renderToastAndChrome(ctx, W, H, this.safeTop + 214 + 110);
      return;
    }

    const tabY = H - this.safeBottom - 144;
    const clipTop = this.safeTop + 196;
    const clipBottom = tabY;
    this.ui = new Ui(ctx, this, W, H, this.time);
    this.ui.clipTop = clipTop;
    this.ui.clipBottom = clipBottom;

    // 1) 各页签内容
    const scrollY = this.scroll[this.activeTab];
    let overflow = 0;
    if (this.activeTab === 'home') {
      overflow = renderHome(this.ui, this, this.scene, clipTop, clipBottom, scrollY, this.safeTop);
    } else if (this.activeTab === 'hangar') {
      overflow = renderHangar(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'missions') {
      overflow = renderMissions(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'orbit') {
      overflow = renderOrbit(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'supplies') {
      overflow = renderSupplies(this.ui, this, clipTop, clipBottom, scrollY);
    }
    this.maxScroll[this.activeTab] = Math.max(0, overflow);
    if (this.scroll[this.activeTab] > this.maxScroll[this.activeTab] + 300) this.scroll[this.activeTab] = this.maxScroll[this.activeTab];

    // 2) 顶栏 + 底部页签（命中后入栈，优先于内容）
    renderTopBar(ctx, W, this.safeTop, this, () => this.openModal('settings'));
    renderTabBar(ctx, W, H, this.safeBottom, this, this.activeTab, (t) => this.switchTab(t));

    // 2.5) 紧凑视口（如 360×640）的内容超过一屏时，提供始终可见的上滑提示。
    if (!this.modal && this.maxScroll[this.activeTab] > this.scroll[this.activeTab] + 24 && (this.activeTab !== 'home' || this.state.tutorialDone)) {
      const hintY = tabY - 54;
      drawRoundRect(ctx, 350, hintY, 380, 46, { radius: 23, fill: 'rgba(8,22,40,0.94)', stroke: 'rgba(71,209,255,0.62)', lw: 1.8, shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 12, shadowY: 3 });
      drawText(ctx, '上滑查看下方内容  ↓', 540, hintY + 30, { size: 22, weight: 700, color: '#9DE7FF', align: 'center' });
    }

    // 3) 新手指引（仅首页 & 未完成）
    if (this.activeTab === 'home' && !this.state.tutorialDone && !this.modal) {
      this.renderTutorial(ctx, W, H, tabY);
    }

    // 4) 弹窗
    this.modalHitStart = this.hits.length;
    if (this.modal) {
      renderModal(ctx, W, H, this, this.modal, {
        close: () => this.closeModal(),
        requestPrestige: () => this.requestPrestige(),
      });
    }

    // 5) Toast + 模拟微信系统胶囊（最顶层）
    this.renderToastAndChrome(ctx, W, H, tabY);

    // 6) Web 模拟微信胶囊/灵动岛置于一切 UI 之上（视觉压测）
    if (this.platform.showWeChatChrome && this.platform.safe.capsule && this.platform.safe.dynamicIsland) {
      drawWeChatSystemChrome(ctx, W, H, {
        capsule: this.platform.safe.capsule,
        dynamicIsland: this.platform.safe.dynamicIsland,
        bottom: this.platform.safe.bottom,
      });
    }
  }

  private renderToastAndChrome(ctx: Ctx, W: number, H: number, baseY: number): void {
    const t = this.toastState;
    if (t) {
      const age = this.time - t.at;
      const life = 2.6;
      if (age >= 0 && age < life) {
        let alpha = 1;
        if (age < 0.14) alpha = age / 0.14;
        else if (age > life - 0.35) alpha = Math.max(0, (life - age) / 0.35);
        renderToast(ctx, W, baseY, t.text, t.color, alpha);
      }
    }
    if (this.platform.showWeChatChrome && !this.challenges.mode && this.platform.safe.capsule && this.platform.safe.dynamicIsland) {
      drawWeChatSystemChrome(ctx, W, H, {
        capsule: this.platform.safe.capsule,
        dynamicIsland: this.platform.safe.dynamicIsland,
        bottom: this.platform.safe.bottom,
      });
    }
  }

  private renderTutorial(ctx: Ctx, W: number, H: number, tabY: number): void {
    const step = Math.max(0, Math.min(2, this.tutorialStep));
    const texts = [
      '欢迎就任星港总指挥：点击 1 号发射坪或下方「整备加速」推进首枚探空火箭整备，再点「点火发射」。',
      '星港采用真实产业链：先建航材工厂，再依次建造转运、总装与低温加注设施；机库内可升级每条产线三轨。',
      '底部可切换机库、任务、轨道站与补给；随时体验手动试飞与精准回收挑战。开始经营你的星港吧！',
    ];
    const cardH = 174;
    const y = tabY - cardH - 16;
    ctx.save();
    drawRoundRect(ctx, 22, y, W - 44, cardH, { radius: 28, fill: 'rgba(8,22,40,0.97)', stroke: 'rgba(242,184,75,0.72)', lw: 2.4, shadowColor: 'rgba(0,0,0,0.5)', shadowBlur: 20, shadowY: 6 });
    drawRoundRect(ctx, 42, y + 20, 150, 34, { radius: 17, fill: 'rgba(242,184,75,0.18)', stroke: 'rgba(242,184,75,0.6)', lw: 1.6 });
    drawText(ctx, `新手引导 ${step + 1}/3`, 117, y + 38, { size: 20, weight: 800, color: COLORS.amberBright, align: 'center' });
    drawText(ctx, 'STARBASE · 就任简报', 210, y + 38, { size: 18, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 0.8 });
    const wrapped = this.wrap(ctx, texts[step], W - 390, 24, 600, 3);
    wrapped.forEach((ln, i) => drawText(ctx, ln, 42, y + 82 + i * 32, { size: 24, weight: 600, color: '#E1F0FF', maxWidth: W - 380, minSize: 19 }));
    const bx = W - 44 - 22 - 218, by = y + 62;
    const pressed = this.pressedId === 'tutorial:next';
    drawRoundRect(ctx, bx, by + (pressed ? 2 : 0), 218, 78, { radius: 22, fill: '#F2B84B', stroke: '#FFE3A6', lw: 2.4, shadowColor: 'rgba(242,184,75,0.3)', shadowBlur: 14, shadowY: 4 });
    drawText(ctx, step >= 2 ? '开始经营' : '下一步', bx + 109, by + 40 + (pressed ? 2 : 0), { size: 30, weight: 800, color: '#0A1626', align: 'center' });
    this.hits.push({ id: 'tutorial:next', x: bx, y: by, w: 218, h: 78, kind: 'button', onClick: () => this.advanceTutorial() });
    drawText(ctx, '跳过 ›', W - 66, y + 38, { size: 22, weight: 700, color: COLORS.textSoft, align: 'right' });
    this.hits.push({ id: 'tutorial:skip', x: W - 168, y: y + 10, w: 130, h: 48, kind: 'button', onClick: () => this.skipTutorial() });
    ctx.restore();
  }

  private skipTutorial(): void {
    this.sim.completeTutorial();
    this.state.tutorialDone = true;
    this.tutorialStep = 3;
    this.toast('已跳过新手引导，可随时查看产业链诊断', COLORS.cyan);
    this.saveSoon();
  }

  private advanceTutorial(): void {
    if (this.tutorialStep >= 2) {
      this.sim.completeTutorial();
      this.state.tutorialDone = true;
      this.tutorialStep = 3;
      this.sfx('upgrade');
      this.haptic('medium');
      this.toast('新手引导完成，星港全权交由你指挥', COLORS.green);
      this.saveSoon();
    } else {
      this.tutorialStep += 1;
      this.sim.setTutorialStep(this.tutorialStep);
      this.saveSoon();
    }
  }

  private wrap(ctx: Ctx, text: string, maxWidth: number, size: number, weight: number, maxLines: number): string[] {
    ctx.save();
    ctx.font = `${weight} ${size}px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
    const out: string[] = [];
    let cur = '';
    for (const ch of text) {
      const test = cur + ch;
      if (ctx.measureText(test).width > maxWidth && cur) {
        out.push(cur);
        cur = ch;
        if (out.length >= maxLines) break;
      } else cur = test;
    }
    if (out.length < maxLines && cur) out.push(cur);
    ctx.restore();
    return out;
  }

  // ============================ 验收调试快照 ============================
  debugSnapshot(): DebugSnapshot {
    const s = this.state;
    return {
      tab: this.activeTab,
      sub: this.subtests(),
      modal: this.modal,
      challenge: this.challenges.snapshot(),
      hits: this.hits.map((h) => ({ id: h.id, x: +h.x.toFixed(1), y: +h.y.toFixed(1), w: +h.w.toFixed(1), h: +h.h.toFixed(1), kind: h.kind })),
      maxScroll: { ...this.maxScroll },
      scroll: { ...this.scroll },
      toast: this.toastState?.text ?? '',
      settings: { ...this.settings },
      tutorialStep: this.tutorialStep,
      platform: { kind: this.platform.kind, safe: this.platform.safe, viewport: this.platform.viewport },
      state: {
        cash: Math.round(s.cash), science: Math.round(s.science), reputation: Math.round(s.reputation),
        stage: s.qualificationLevel, activeRocket: s.activeRocket, gameTimeSec: +s.gameTimeSec.toFixed(1),
        facilities: Object.fromEntries(Object.entries(s.facilities).map(([id, f]) => [id, { built: f.built, tracks: f.tracks }])),
        rockets: Object.fromEntries(Object.entries(s.rockets).map(([id, r]) => [id, { unlocked: r.unlocked, subsystems: r.subsystems }])),
        tech: [...s.tech], crew: s.crew, station: s.station, expeditions: s.expeditions, contracts: s.contracts,
        pipeline: s.pipeline, autoLaunch: s.autoLaunch, tutorialDone: s.tutorialDone,
        pendingOffline: s.pendingOfflineReport, medals: s.medals, era: s.era,
        flags: s.flags, lastLaunch: s.lastLaunch,
      },
    };
  }

  private subtest(): string {
    return this.subOf(this.activeTab);
  }

  private subtests(): string {
    return this.subtest();
  }
}
