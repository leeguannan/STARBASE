import { TESTING_ECONOMY } from '../config/economy';
import { ROCKETS } from '../config/rockets';
import { COLORS } from '../config/theme';
import { GameSimulation } from '../core/GameSimulation';
import { loadStateFromStorage, saveStateToStorage, type SaveStorage } from '../core/save';
import type { BannerEvent, FacilityId, GameState , PadId } from '../core/types';
import type { DerivedStats } from '../core/formulas';
import type { IPlatform, HapticLevel, PointerInput } from '../platform/IPlatform';
import { SceneRenderer } from '../render/SceneRenderer';
import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText } from '../render/CanvasKit';
import { ChallengeManager, type ChallengeHost } from '../challenges/Challenges';
import {
  renderTopBar, renderTabBar, renderToast, renderModal, drawWeChatSystemChrome,
  TOP_H, TAB_H, ACTION_H,
} from './Chrome';
import { renderHome, HOME_DOCK_H } from './HomeScreen';
import { renderHangar } from './HangarScreen';
import { renderPlanets, planetDragging, planetPointerDown, planetPointerMove, planetPointerUp } from './PlanetsScreen';
import { renderControlCenter } from './ControlCenterScreen';
import { renderSupplies } from './SuppliesScreen';
import { FlightScreen } from './FlightScreen';
import { DS } from './design';
import { Ui, type BatchCount, type HitRegion, type ModalKind, type TabId, type UiHost } from './UIKit';
import { canFireHaptic, settingFeedback } from './feedback';
import { SFX_EVENT_GAIN, UPGRADE_PITCH_STEPS, upgradePitchFile, sfxGainFor } from '../config/audio';
import { homeTabFacilities, homeTabOfFacility, type HomeTabId } from '../config/facilityTabs';
import { flightPlan } from '../core/flight/mission';
import { runGuardedRewardedAd } from '../platform/RewardedAd';
import { advanceFtue, completeFtueStep, currentFtueStep, ftueEnabled, setFtueEnabled, syncFtueProgress } from '../core/ftue';
import { FTUE_STEPS, type FtueScreen } from '../config/ftue';
import { drawFtueBubble, ftueStepIndex, layoutFtueBubble, resolveFtueAnchor } from './FtueOverlay';

/**
 * R3 微瑕⑥：底部浮条（toast）文案格式化（纯函数，可单测）。
 *
 * 规则：
   - 去句子化：只保留事件的核心短语（冒号后的说明不再堆在画面底部）；
   - **不再粗暴截断成 15 字**：浮条已支持两行完整显示，
     只有超过两行容量（约 34 字）时才做省略号收尾。
 */
export function formatToastText(text: string): string {
  let short = text.split(/[：｜]/)[0].trim();
  if (short.length > 34) short = short.slice(0, 33) + '…';
  return short;
}

const SETTINGS_KEY = 'project_starbase_settings_v1';
export const BGM_TRACK = 'bgm_orbital_dawn';

/** 逻辑音效名 → 现代质感 MP3 资产名。 */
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

/** 物理高光震动白名单的全局冷却窗（毫秒）。 */
export const HAPTIC_COOLDOWN_MS = 220;
/** 升级连点音阶的重置窗：超过该间隔视为新一轮连点。 */
const UPGRADE_COMBO_WINDOW_MS = 900;
/** 后台自动发射的节流间隔。 */
const AUTO_LAUNCH_SFX_MIN_MS = 110;

interface ToastState { text: string; color: string; at: number; }
interface SettingsState { bgm: boolean; sfx: boolean; haptics: boolean; ftue: boolean; }

interface ActivePointer {
  x0: number; y0: number; startScroll: number; moved: boolean; hit: HitRegion | null; time0: number;
  lastY: number; lastT: number; vel: number;
}

export interface DebugSnapshot {
  tab: TabId; sub: string; modal: ModalKind; challenge: Record<string, unknown>;
  hits: Array<{ id: string; x: number; y: number; w: number; h: number; kind?: string }>;
  maxScroll: Record<string, number>; scroll: Record<string, number>;
  state: Record<string, unknown>; toast: string; settings: SettingsState; tutorialStep: number;
  drawer: FacilityId | null; homeTab: HomeTabId; homeFacility: FacilityId | null; configOpen: boolean; eventOpen: boolean;
  hapticCalls: number; challengeStarts: number;
  platform: { kind: string; safe: unknown; viewport: unknown };
}

/**
 * 应用总控（V4.0 Game-First）：
 * - 主屏是满幅动态星港，交互直接发生在场景对象上；
 * - 震动只走物理高光白名单（点火 / 新建或解锁 / 小游戏精准操作 / 失利爆炸），全局 220ms 冷却；
 * - 设置开关自行掌控反馈，关闭瞬间严格零调用；
 * - 没有任何新手引导遮罩或步骤条。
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
  settings: SettingsState = { bgm: true, sfx: true, haptics: true, ftue: true };
  activeTab: TabId = 'home';
  modal: ModalKind = null;
  hits: HitRegion[] = [];
  pressedId: string | null = null;
  time = 0;
  now = Date.now();
  safeTop: number;
  safeBottom: number;
  challenges: ChallengeManager = new ChallengeManager();
  /** R2 全屏升空模式（原创单指控温飞行）。 */
  private flight: FlightScreen | null = null;
  /** 升空模式下的指针状态（长按点火 / 结算按钮）。 */
  private flightPointer: { x0: number; y0: number; hit: HitRegion | null } | null = null;
  /** R2：里程碑清单浮层开关。 */
  milestoneOpen = false;
  /** 旧存档字段保留为常量，仅用于兼容旧档结构；不再驱动任何引导。 */
  tutorialStep = 3;
  batch: BatchCount = 1;

  /** 首页建筑升级抽屉 / 发射配置 / 事件浮层。 */
  drawer: FacilityId | null = null;
  drawerAt = 0;
  configOpen = false;
  configAt = 0;
  eventOpen = false;
  eventAt = 0;
  /** R1 升级坞：当前设施页签与「更多设施」折叠槽展开项。 */
  homeTab: HomeTabId = 'factory';
  homeFacility: FacilityId | null = null;

  /** 验收计数：真实下发的震动次数与小游戏进入次数。 */
  hapticCalls = 0;
  challengeStarts = 0;

  private subtabs: Record<TabId, string> = { home: '', hangar: 'rockets', missions: 'contracts', orbit: 'station', supplies: 'offline' };
  private scroll: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  private maxScroll: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  private scrollVel: Record<TabId, number> = { home: 0, hangar: 0, missions: 0, orbit: 0, supplies: 0 };
  /** 下滑箭头触发的平滑滚动动画（null = 无动画）。 */
  private scrollAnim: { tab: TabId; from: number; to: number; t: number } | null = null;
  /** 激励视频防连点锁。 */
  private adBusy = false;
  private toastState: ToastState | null = null;
  private saveTimer = 0;
  private pointer: ActivePointer | null = null;
  /** R4 星球页：本次按压落在 3D 线框球体热区内 → 走拖拽旋转，不触发页面滚动。 */
  private planetDrag = false;
  private modalHitStart = 0;
  private lastEventKey = '';
  private running = false;
  private paused = false;
  private lastFrameMs = 0;
  private lastHiddenAt = 0;
  private ui!: Ui;
  private rafBound: (t: number) => void;
  private screenHeight = 1920;
  private hapticLast = -1e9;
  private altBucket = 0;
  /** 新档第一次必须在发射坪/主按钮亲手点火；点火后恢复自动发射循环。 */
  private firstLaunchPending = false;
  private challengeButton: string | null = null;
  private upgradeCombo = 0;
  private upgradeComboAt = -1e9;
  private lastAutoLaunchSfxAt = -1e9;

  constructor(platform: IPlatform) {
    this.platform = platform;
    this.ctx = platform.ctx as unknown as Ctx;
    this.safeTop = platform.safe.top;
    this.safeBottom = platform.safe.bottom;
    this.loadSettings();
    const loaded = loadStateFromStorage(this.storage, Date.now());
    this.sim = new GameSimulation(loaded.state, TESTING_ECONOMY);
    if (loaded.status === 'empty') {
      this.firstLaunchPending = true;
      this.sim.state.autoLaunch = false;
    }
    this.state = this.sim.state;
    // R3 新手引导：老存档自动跳过已达成步骤（幂等，不写脏）。
    syncFtueProgress(this.sim.state);
    this.stats = this.sim.stats();
    this.scene = new SceneRenderer();
    this.audio = platform.createAudio();
    this.audio.setBgmEnabled(this.settings.bgm);
    this.audio.setSfxEnabled(this.settings.sfx);
    platform.setHapticsEnabled(this.settings.haptics);
    this.tutorialStep = 3;
    // 读档后按真实时间戳结算离线收益（含离线期间的自动发射）。
    if (loaded.status === 'loaded' || loaded.status === 'migrated') {
      const report = this.sim.applyLoadOffline(Date.now());
      if (report) this.modal = 'offline';
      if (this.state.pendingOfflineReport) this.modal = 'offline';
    }
    if (loaded.notice) this.toast(loaded.notice, COLORS.amber);
    this.lastEventKey = this.eventKeyOf(this.sim.events[this.sim.events.length - 1]);
    this.altBucket = this.milestoneBucket(this.state.flags.bestFlightAltitudeKm || 0);
    this.rafBound = () => this.frame();
    platform.onPointer((ev) => this.onPointer(ev));
    platform.onShow(() => this.onShow());
    platform.onHide(() => this.onHide());
    this.resize();
    // 首次手势后由平台自动解锁音频并播放待播 BGM。
    this.audio.playBgm(BGM_TRACK);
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
          ftue: typeof parsed.ftue === 'boolean' ? parsed.ftue : true,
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
      // 忽略存储异常
    }
  }

  // ============================ UiHost ============================
  toast(text: string, color: string = COLORS.cyan): void {
    this.toastState = { text: formatToastText(text), color, at: this.time };
  }

  sfx(name: string): void {
    if (!this.settings.sfx) return;
    if (name === 'upgrade' || name === 'boost') {
      // 升级连点：900ms 内连续点击逐级升半音（五档轮播），由平台层 70ms 节流兜底。
      const nowMs = this.now;
      if (nowMs - this.upgradeComboAt > UPGRADE_COMBO_WINDOW_MS) this.upgradeCombo = 0;
      this.upgradeComboAt = nowMs;
      const step = this.upgradeCombo % UPGRADE_PITCH_STEPS;
      this.upgradeCombo += 1;
      this.audio.playSfx('sfx_upgrade', { file: upgradePitchFile(step), gain: SFX_EVENT_GAIN.upgrade });
      return;
    }
    const file = SFX_FILES[name] ?? name;
    const gain = sfxGainFor(file) ?? sfxGainFor(name);
    this.audio.playSfx(file, gain === undefined ? undefined : { gain });
  }

  // 提示条只保留关键短语，去掉冒号后的说明性从句。
  /** 白名单震动唯一出口：设置开启 + 220ms 全局冷却。调用方只能是物理高光瞬间。 */
  haptic(level: HapticLevel): void {
    if (!canFireHaptic(this.settings.haptics, this.hapticLast, this.now, HAPTIC_COOLDOWN_MS)) return;
    this.hapticLast = this.now;
    this.hapticCalls += 1;
    this.platform.vibrate(level);
  }

  saveSoon(): void {
    this.saveTimer = 0.9;
  }

  saveNow(): void {
    try {
      this.sim.state.lastSavedAt = Date.now();
      const res = saveStateToStorage(this.sim.state, this.storage, Date.now());
      this.saveTimer = 0;
      if (!res.ok) {
        // R3：写入回读校验失败时，损坏原文已备份到 <SAVE_KEY>.bad，提示玩家但绝不白屏。
        this.toast(res.notice ?? '存档写入异常，已备份损坏存档', COLORS.amber);
      }
    } catch {
      // 存储不可用时保持内存运行
    }
  }

  /** 平台存储适配成存档层 SaveStorage（platform.storageGet/storageSet 签名一致）。 */
  private get storage(): SaveStorage {
    return {
      get: (key: string) => this.platform.storageGet(key),
      set: (key: string, value: string) => this.platform.storageSet(key, value),
    };
  }

  switchTab(tab: TabId, sub?: string): void {
    // 星球页：再点底栏「星球」回到地球视图；离开时收起球体拖拽态。
    if (tab === 'missions' && !sub && this.activeTab === 'missions') sub = 'earth';
    if (this.planetDrag || planetDragging()) {
      planetPointerUp();
      this.planetDrag = false;
      this.pointer = null;
    }
    if (sub) this.subtabs[tab] = sub;
    if (this.activeTab !== tab) {
      this.activeTab = tab;
      this.scrollVel[tab] = 0;
    }
    this.scroll[tab] = 0;
    this.modal = null;
    this.closeDrawers();
  }

  /** R4：主界面「每日轮换」轻入口 → 控制中心 · 纪元并定位到轮换面板。 */
  openRotation(): void {
    this.switchTab('orbit', 'rotation');
  }

  setSubtab(tab: TabId, sub: string): void {
    this.subtabs[tab] = sub;
    this.scroll[tab] = 0;
    this.scrollVel[tab] = 0;
  }

  /** 右下角下滑箭头：平滑滚动一屏。 */
  private scrollByPage(dir: 1 | -1): void {
    const tab = this.activeTab;
    const tabBar = this.activeTab === 'home' ? ACTION_H : TAB_H;
    const viewH = Math.max(160, this.screenHeight - this.safeTop - TOP_H - tabBar);
    const max = this.maxScroll[tab];
    const to = Math.max(0, Math.min(max, this.scroll[tab] + dir * viewH));
    if (Math.abs(to - this.scroll[tab]) < 1) return;
    this.scrollAnim = { tab, from: this.scroll[tab], to, t: 0 };
    this.scrollVel[tab] = 0;
    this.sfx('click');
  }

  setBatch(batch: BatchCount): void {
    this.batch = batch;
    this.sfx('click');
    this.saveSoon();
  }

  subOf(tab: TabId): string {
    return this.subtabs[tab];
  }

  openModal(kind: ModalKind): void {
    if (kind === 'offline' && !this.sim.state.pendingOfflineReport) return;
    this.modal = kind;
    if (kind === 'settings') {
      this.configOpen = false;
      this.eventOpen = false;
    }
  }

  closeModal(): void {
    if (this.modal === 'offline') this.sim.dismissOfflineReport();
    this.modal = null;
    this.saveSoon();
  }

  /**
   * 设置开关：只由本方法控制反馈。
   * - 音效 关→开：轻播 1 次确认音；开→关：0 发声。
   * - 震动 关→开：轻震 1 次确认；开→关：0 震动（先改状态再判断）。
   * - 背景音乐只切换音乐通道，不产生任何点击音/震动。
   */
  setSetting(key: keyof SettingsState, v: boolean): void {
    const prev = this.settings[key];
    this.settings = { ...this.settings, [key]: v };
    this.persistSettings();
    const fb = settingFeedback(key, prev, v);
    if (key === 'bgm') {
      this.audio.setBgmEnabled(v);
      if (v) this.audio.playBgm(BGM_TRACK);
    } else if (key === 'sfx') {
      this.audio.setSfxEnabled(v);
      if (fb.playSfx) this.audio.playSfx(SFX_FILES.click);
    } else if (key === 'haptics') {
      this.platform.setHapticsEnabled(v);
      if (fb.vibrate) {
        this.hapticLast = this.now;
        this.hapticCalls += 1;
        this.platform.vibrate('light');
      }
    } else if (key === 'ftue') {
      // 引导总开关：关闭后立即清空当前气泡，重新开启立即恢复当前步骤。
      setFtueEnabled(this.sim.state, v);
    }
    this.saveSoon();
  }

  // ============================ 首页浮层 ============================
  openBuildingDrawer(id: FacilityId): void {
    // R1：点建筑不再弹半屏抽屉，而是把下半屏常驻升级坞切到该设施（零弹窗直达升级）。
    const tab = homeTabOfFacility(id);
    this.homeTab = tab;
    this.homeFacility = tab === 'more' ? id : null;
    this.drawer = null;
    this.drawerAt = this.time;
    this.configOpen = false;
    this.eventOpen = false;
    this.sfx('click');
  }

  /** 切换升级坞设施页签（4 常驻 + 「更多设施」折叠槽）。 */
  setHomeTab(tab: HomeTabId): void {
    this.homeTab = tab;
    if (tab === 'more') {
      if (!this.homeFacility) {
        const more = homeTabFacilities('more');
        this.homeFacility = more.find((f) => this.sim.state.facilities[f].built) ?? more[0];
      }
    } else {
      this.homeFacility = null;
    }
  }

  /** 展开「更多设施」里的具体设施。 */
  setHomeFacility(id: FacilityId): void {
    this.homeTab = 'more';
    this.homeFacility = id;
  }

  closeDrawers(): void {
    this.drawer = null;
    this.configOpen = false;
    this.eventOpen = false;
  }

  toggleConfig(): void {
    this.configOpen = !this.configOpen;
    this.configAt = this.time;
    if (this.configOpen) {
      this.drawer = null;
      this.eventOpen = false;
    }
  }

  toggleEventPanel(): void {
    this.eventOpen = !this.eventOpen;
    this.eventAt = this.time;
    if (this.eventOpen) {
      this.drawer = null;
      this.configOpen = false;
    }
  }

  /** 场景直点分发：已建设施 → 升级抽屉；未建蓝图 → 一键建造；发射台 → 整备加速/请求点火。 */
  tapScene(id: string): void {
    if (!id.startsWith('scene:')) return;
    const raw = id.slice('scene:'.length);
    if (raw === 'dropoff') {
      // 海上委托空投：点击即领取（时效窗由 sim 校验）。
      const res = this.sim.claimDropoff();
      if (res.ok) {
        this.sfx('cash');
        this.toast(res.message || '海上委托空投已接收', COLORS.green);
        this.saveSoon();
      } else {
        this.sfx('error');
        this.toast(res.reason || '空投尚未抵达', COLORS.amber);
      }
      return;
    }
    const fid = raw as FacilityId;
    if (!this.sim.state.facilities[fid]) return;
    if (fid === 'pad1' || fid === 'pad2_deep') {
      this.tapPad(fid === 'pad2_deep' ? 'pad2' : 'pad1');
      return;
    }
    const f = this.sim.state.facilities[fid];
    if (!f.built) {
      const res = this.sim.buildFacility(fid);
      if (res.ok) {
        this.sfx('build');
        this.haptic('medium');
        this.scene.update(0.0001, this.sim);
        this.toast(res.message || '建成', COLORS.green);
      } else {
        this.sfx('error');
        this.toast(res.reason || '资金不足', COLORS.amber);
      }
      return;
    }
    this.openBuildingDrawer(fid);
  }

  private tapPad(pad: PadId): void {
    const slot = this.sim.state.pipeline.pads[pad];
    if (slot.maintenance) {
      const res = this.sim.rushRepairPad(pad);
      if (res.ok) {
        this.sfx('cash');
        this.toast('抢修完成', COLORS.green);
      } else {
        this.sfx('error');
        this.toast(res.reason || '资金不足', COLORS.amber);
      }
      return;
    }
    if (slot.launchQueued) {
      this.sfx('click');
      this.toast('点火倒计时…', COLORS.amber);
      return;
    }
    const needFuel = slot.rocketId ? ROCKETS[slot.rocketId].fuelNeeded : 1;
    if (slot.rocketOnPad && slot.prepProgress >= 1 && slot.fuelLoaded >= needFuel - 1e-6) {
      const res = this.sim.requestLaunch(pad);
      if (res.ok) {
        this.sfx('click');
      } else {
        this.sfx('error');
        this.toast(res.reason || '整备中', COLORS.amber);
      }
      return;
    }
    const res = this.sim.tapPad(pad);
    this.sfx(res.ok ? 'upgrade' : 'click');
    if (res.ok) this.toast(res.message || '整备加速', COLORS.cyan);
  }

  startChallenge(kind: 'flight' | 'landing'): void {
    if (kind === 'landing' && !this.sim.state.facilities.asds.built) {
      this.sfx('error');
      this.toast('回收平台未就绪', COLORS.amber);
      return;
    }
    this.modal = null;
    this.pointer = null;
    this.pressedId = null;
    this.closeDrawers();
    this.challengeButton = null;
    this.challengeStarts += 1;
    this.challenges.start(kind, this);
    this.lastFrameMs = this.platform.now();
  }

  exitChallenge(): void {
    this.challenges.stop();
    this.pressedId = null;
    this.challengeButton = null;
    this.lastFrameMs = this.platform.now();
    this.saveSoon();
  }

  // ==========================================================================
  // R2 升空模式（原创单指控温飞行）
  // ==========================================================================

  /**
   * 进入升空模式：按当前主力火箭与四部件等级生成飞行计划。
   * @param boost 增程系数（1 = 常规；激励视频「增程重试」给 1.3）。
   */
  startFlight(boost = 1): void {
    const state = this.sim.state;
    const plan = flightPlan(state, state.activeRocket, boost);
    this.modal = null;
    this.pointer = null;
    this.flightPointer = null;
    this.pressedId = null;
    this.milestoneOpen = false;
    this.closeDrawers();
    if (this.challenges.mode) this.challenges.stop();
    this.flight = new FlightScreen(plan, state.flags.bestFlightTrace ?? []);
    this.lastFrameMs = this.platform.now();
  }

  exitFlight(): void {
    this.flight = null;
    this.flightPointer = null;
    this.pressedId = null;
    this.saveSoon();
  }

  /** 激励视频「增程重试」：完整看完后以更高推力与燃料重飞一次。 */
  private boostFlight(): void {
    if (this.adBusy) return;
    this.adBusy = true;
    runGuardedRewardedAd({
      slot: 'flight_range',
      play: () => this.platform.showRewardedAd('flight_range'),
    }).then((r) => {
      this.adBusy = false;
      if (!r.rewarded) {
        this.sfx('error');
        this.toast(r.reason || '未看完广告，本次不增程', COLORS.amber);
        return;
      }
      this.sfx('boost');
      this.startFlight(1.3);
    });
  }

  /** 升空结算：高度与轨迹写回存档，并自动领取突破的里程碑。 */
  private settleFlight(): void {
    const f = this.flight;
    if (!f || f.outcome || f.session.phase !== 'settled') return;
    const km = f.session.peakKm;
    const res = this.sim.applyAscentResult({ altitudeKm: km, trace: f.session.trace });
    f.claimedList = [...(this.sim.state.flags.claimedMilestones ?? [])];
    f.outcome = {
      altitudeKm: km,
      reached: f.session.reached,
      milestoneTitle: f.session.plan.targetTitle,
      claimed: res.claimed ?? 0,
      cash: res.rewards?.cash ?? 0,
      science: res.rewards?.science ?? 0,
      rep: res.rewards?.rep ?? 0,
    };
    if ((res.claimed ?? 0) > 0) {
      this.sfx('cash');
      this.haptic('medium');
    }
    this.saveSoon();
  }

  /** 里程碑清单浮层开关。 */
  toggleMilestoneList(): void {
    this.milestoneOpen = !this.milestoneOpen;
    this.sfx('click');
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

  update(dt: number): void {
    if (this.paused) return;
    this.time += dt;
    this.now = Date.now();
    if (this.flight) {
      this.flight.update(dt, this.time);
      this.settleFlight();
      this.sim.tick(dt);
      this.processEvents();
      if (this.saveTimer > 0) {
        this.saveTimer -= dt;
        if (this.saveTimer <= 0) this.saveNow();
      }
      return;
    }
    const inChallenge = this.challenges.mode !== null;
    if (inChallenge) {
      this.challenges.update(dt);
    } else {
      this.sim.tick(dt);
      this.scene.update(dt, this.sim);
    }
    this.processEvents();
    const tab = this.activeTab;
    if (!inChallenge && !this.modal && Math.abs(this.scrollVel[tab]) > 1) {
      const vel = this.scrollVel[tab];
      const before = this.scroll[tab];
      this.scroll[tab] = Math.max(0, Math.min(this.maxScroll[tab], before + vel * dt));
      this.scrollVel[tab] *= Math.exp(-4.6 * dt);
      if (this.scroll[tab] === before && Math.abs(vel) > 60) this.scrollVel[tab] = 0;
    }
    // 下滑箭头：平滑滚到下一屏（easeOutCubic）。
    if (this.scrollAnim && !inChallenge && !this.modal) {
      const anim = this.scrollAnim;
      anim.t = Math.min(1, anim.t + dt / 0.28);
      const k = 1 - Math.pow(1 - anim.t, 3);
      this.scroll[anim.tab] = Math.max(0, Math.min(this.maxScroll[anim.tab], anim.from + (anim.to - anim.from) * k));
      if (anim.t >= 1) this.scrollAnim = null;
    }
    if (this.saveTimer > 0) {
      this.saveTimer -= dt;
      if (this.saveTimer <= 0) this.saveNow();
    }
    if (this.state.pendingOfflineReport && !this.modal && !this.challenges.mode) {
      this.modal = 'offline';
    }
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

  private milestoneBucket(km: number): number {
    const steps = [100, 500, 1500, 5000, 15000, 50000];
    let b = 0;
    for (const s of steps) if (km >= s) b += 1;
    return b;
  }

  /**
   * 事件 → 音效 / 震动映射。震动白名单仅四类：
   * ① launch 点火离架 light；② build / 新世代火箭解锁 / 重大高度里程碑 medium；
   * ③ 小游戏精准抛级与安全着陆（由 ChallengeHost.haptic 触发）medium；
   * ④ accident 发射失利或 RUG 爆炸 heavy。其余事件一律不震。
   */
  private handleEvent(ev: BannerEvent): void {
    const t = ev.type;
    const color = ev.color ?? COLORS.cyan;
    if (t === 'launch') {
      if (this.firstLaunchPending) {
        this.firstLaunchPending = false;
        this.sim.state.autoLaunch = true;
      }
      // 手动点火温和厚重；后台自动发射衰减至 0.50 增益（约 0.14 音量）并加冷却节流。
      const lf = this.sim.fx.launch;
      const auto = lf ? !lf.manual : this.state.autoLaunch;
      if (auto) {
        if (this.settings.sfx && this.now - this.lastAutoLaunchSfxAt >= AUTO_LAUNCH_SFX_MIN_MS) {
          this.lastAutoLaunchSfxAt = this.now;
          this.audio.playSfx('sfx_ignition', { gain: SFX_EVENT_GAIN.launchAuto });
        }
      } else {
        this.sfx('ignition');
      }
      this.haptic('light'); this.toast(ev.text, COLORS.green);
    } else if (t === 'build') {
      this.sfx('build'); this.haptic('medium'); this.toast(ev.text.replace(/^Stage\s*\d+\s*[·:：-]\s*/, '').split(/[！!。]/)[0].replace(/\s*建成投产$/, ' 建成'), COLORS.amber);
    } else if (t === 'upgrade') {
      this.sfx('upgrade');
      if (ev.text.includes('解锁')) this.haptic('medium');
      this.toast(shortToast(ev.text), color);
    } else if (t === 'tech' || t === 'crew' || t === 'station') {
      this.sfx(t === 'station' ? 'build' : 'upgrade'); this.toast(ev.text, color);
    } else if (t === 'flight') {
      if (ev.text.includes('成功')) {
        this.sfx('cash');
        const b = this.milestoneBucket(this.state.flags.bestFlightAltitudeKm || 0);
        if (b > this.altBucket) { this.altBucket = b; this.haptic('medium'); }
      }
      this.toast(ev.text, color);
    } else if (t === 'accident') {
      this.sfx('accident'); this.haptic('heavy'); this.toast(ev.text, '#FF8B5C');
    } else if (t === 'contract') {
      this.sfx(ev.text.startsWith('合同达成') ? 'contract' : 'cash'); this.toast(ev.text, color);
    } else if (t === 'achievement' || t === 'expedition' || t === 'prestige') {
      this.sfx('contract'); this.toast(ev.text, color);
    } else if (t === 'recovery_queued') {
      this.sfx('landing'); this.toast(ev.text, color);
    } else if (t === 'recovery_done') {
      this.sfx('cash'); this.toast(ev.text, color);
    } else if (t === 'recovery' || t === 'challenge') {
      this.toast(ev.text, color);
    } else if (t === 'event') {
      this.sfx('contract'); this.toast(ev.text, color);
    } else if (t === 'boost' || t === 'chest' || t === 'daily' || t === 'offline') {
      this.sfx('cash'); this.toast(ev.text, color);
    } else if (t === 'info') {
      if (ev.text.includes('不足') || ev.text.includes('未') || ev.text.includes('需') || ev.text.includes('无法')) {
        this.sfx('error'); this.toast(ev.text, COLORS.amber);
      } else if (!ev.text.includes('待命') && !ev.text.includes('关闭')) {
        this.toast(ev.text, color);
      }
    } else if (t === 'weather') {
      // 天气靠天空画面表达，不弹文字条。
    }
    // R3 新手引导：事件即行为证据，推进对应步骤（引擎内部幂等）。
    advanceFtue(this.sim.state, [ev]);
  }

  // ============================ 输入 ============================
  private onPointer(ev: PointerInput): void {
    this.now = Date.now();
    if (this.flight) {
      // 升空模式：长按任意位置 = 点火推进；结算面板的按钮按普通命中处理。
      if (ev.type === 'down') {
        const hit = this.hitAt(ev.x, ev.y);
        this.flightPointer = { x0: ev.x, y0: ev.y, hit };
        this.pressedId = hit?.id ?? null;
        if (!hit) this.flight.session.setThrust(true);
      } else if (ev.type === 'up' || ev.type === 'cancel') {
        const p = this.flightPointer;
        this.flightPointer = null;
        this.flight.session.setThrust(false);
        this.pressedId = null;
        if (p?.hit && ev.type === 'up') this.invokeHit(p.hit);
      }
      return;
    }
    if (this.challenges.mode) {
      if (ev.type === 'down') {
        const snap = this.challenges.snapshot() as { hits?: Array<{ id: string; x: number; y: number; w: number; h: number }> };
        const hs = Array.isArray(snap.hits) ? snap.hits : [];
        let btn: string | null = null;
        for (let i = hs.length - 1; i >= 0; i--) {
          const h = hs[i];
          if (ev.x >= h.x && ev.x <= h.x + h.w && ev.y >= h.y && ev.y <= h.y + h.h) { btn = h.id; break; }
        }
        this.challengeButton = btn;
        if (btn) this.pressedId = btn;
        else this.challenges.pointerDown(ev.x, ev.y);
      } else if (ev.type === 'move') {
        if (!this.challengeButton) this.challenges.pointerMove(ev.x, ev.y);
      } else {
        const btn = this.challengeButton;
        this.challengeButton = null;
        this.pressedId = null;
        if (btn) {
          if (ev.type === 'up') {
            this.sfx('click');
            this.challenges.invokeButton(btn);
          }
        } else {
          this.challenges.pointerUp(ev.x, ev.y);
        }
      }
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
      this.scrollAnim = null;
      // R4 星球页：按在球体热区内 → 进入拖拽候选（无位移的抬手仍按点击处理）。
      this.planetDrag = this.activeTab === 'missions' && !this.modal && planetPointerDown(ev.x, ev.y);
    } else if (ev.type === 'move') {
      const p = this.pointer;
      if (!p) return;
      if (this.planetDrag) {
        // 球体拖拽：旋转地球仪，不滚动列表。
        p.moved = true;
        this.pressedId = null;
        planetPointerMove(ev.x, ev.y);
        p.lastY = ev.y;
        p.lastT = this.time;
        return;
      }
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
      if (this.planetDrag) {
        this.planetDrag = false;
        planetPointerUp();
        if (!p) return;
        // 拖拽结束：不给列表惯性；未位移的抬手仍按点击命中处理。
        if (p.moved) return;
        if (ev.type === 'cancel') return;
        const dHit = this.hitAt(p.x0, p.y0) ?? p.hit;
        if (dHit) this.invokeHit(dHit);
        return;
      }
      if (!p) return;
      if (p.moved) {
        if (!this.modal) this.scrollVel[this.activeTab] = Math.max(-3200, Math.min(3200, p.vel));
        return;
      }
      if (ev.type === 'cancel') return;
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

  /**
   * 通用命中分发：绝不触发震动。设置行由 setSetting 自行控制反馈；
   * 普通按钮仅播柔和点击音；关闭面板/点击遮罩完全静音。
   */
  private invokeHit(hit: HitRegion): void {
    if (hit.kind === 'mask') {
      if (this.modal === 'settings' || this.modal === 'prestige') this.modal = null;
      return;
    }
    if (hit.kind === 'setting') {
      hit.onClick?.();
      return;
    }
    if (hit.kind === 'scene') {
      hit.onClick?.();
      return;
    }
    if (hit.kind === 'overlay-mask') {
      this.closeDrawers();
      return;
    }
    this.sfx('click');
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
    ctx.fillStyle = DS.bgDeep;
    ctx.fillRect(0, 0, W, H + 4);
    this.hits = [];
    this.pressedId = this.pointer || this.challengeButton ? this.pressedId : null;
    this.stats = this.sim.stats();
    this.state = this.sim.state;

    if (this.flight) {
      this.flight.render(ctx, W, H, this.safeTop, this.safeBottom, this.time, this, {
        retry: () => this.startFlight(1),
        boostRetry: () => this.boostFlight(),
        exit: () => this.exitFlight(),
      });
      // R4 微调：飞行引导气泡只在起飞前（preflight）显示；长按点火升空后自动隐藏，
      // 绝不遮挡中轴线的升空箭体与一级分离演出。升空后的首次高温 / 低燃料 / 分离提示
      // 由 FlightScreen 内的贴边微提示卡片（温度条右侧 / 燃料条左侧 / 一次性分离确认）承担。
      if (!this.modal && this.flight.session.phase === 'preflight') {
        this.renderFtueOverlay(ctx, W, H, 'flight');
      }
      return;
    }

    if (this.challenges.mode) {
      this.challenges.render(ctx, W, H, this.safeTop, this.safeBottom, this.time);
      // 小游戏进行中只保留微信系统胶囊层；重大事件提示仅在不遮挡能量环/结果卡/开局手势提示的底部安全区显示。
      const ch = this.challenges;
      const hintShowing =
        (ch.mode === 'landing' && ch.landing !== null && !ch.landing.hasTouched && ch.landing.phase === 'descent') ||
        (ch.mode === 'flight' && ch.flight !== null && !ch.flight.tapped && ch.flight.phase === 'ignite');
      this.renderToastAndChrome(ctx, W, H, H - this.safeBottom - 60, !hintShowing);
      return;
    }

    const tabY = H - this.safeBottom - TAB_H;
    const clipTop = this.safeTop + TOP_H;
    const clipBottom = this.activeTab === 'home' ? tabY - ACTION_H : tabY;
    this.ui = new Ui(ctx, this, W, H, this.time);
    this.ui.clipTop = clipTop;
    this.ui.clipBottom = clipBottom;

    const scrollY = this.scroll[this.activeTab];
    let overflow = 0;
    if (this.activeTab === 'home') {
      overflow = renderHome(this.ui, this, this.scene, clipTop, clipBottom, scrollY, this.safeTop);
    } else if (this.activeTab === 'hangar') {
      overflow = renderHangar(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'missions') {
      overflow = renderPlanets(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'orbit') {
      overflow = renderControlCenter(this.ui, this, clipTop, clipBottom, scrollY);
    } else if (this.activeTab === 'supplies') {
      overflow = renderSupplies(this.ui, this, clipTop, clipBottom, scrollY);
    }
    this.maxScroll[this.activeTab] = Math.max(0, overflow);
    if (this.scroll[this.activeTab] > this.maxScroll[this.activeTab] + 300) this.scroll[this.activeTab] = this.maxScroll[this.activeTab];

    renderTopBar(ctx, W, this.safeTop, this, () => this.openModal('settings'), () => this.startFlight(1));
    renderTabBar(ctx, W, H, this.safeBottom, this, this.activeTab, (t) => this.switchTab(t));

    // R3 新手引导气泡：贴靠目标控件的蓝图引线标注（不拦截其它点击）。
    if (!this.modal) this.renderFtueOverlay(ctx, W, H);

    // 紧凑视口：深度页内容超过一屏时，用极简箭头提示可上滑。
    if (!this.modal && this.activeTab !== 'home' && this.maxScroll[this.activeTab] > this.scroll[this.activeTab] + 24) {
      const hintY = tabY - 46;
      drawRoundRect(ctx, W - 108, hintY, 76, 44, { radius: 22, fill: 'rgba(8,22,40,0.9)', stroke: 'rgba(71,209,255,0.5)', lw: 1.8 });
      drawText(ctx, '↓', W - 70, hintY + 24, { size: 30, weight: 800, color: '#9DE7FF', align: 'center', baseline: 'middle' });
      // 箭头是可点的：点击后平滑下滚一屏，不再只是摆设。
      this.ui.hit('app:scroll-down', W - 108, hintY, 76, 44, () => this.scrollByPage(1), 'button');
    }

    // 弹窗（设置 / 离线收益 / 新纪元）
    this.modalHitStart = this.hits.length;
    if (this.modal) {
      renderModal(ctx, W, H, this, this.modal, {
        close: () => this.closeModal(),
        offlineDouble: () => {
          // 激励视频：完整看完才发奖；未看完 / 加载失败都不改变游戏状态。
          if (this.adBusy) return;
          this.adBusy = true;
          runGuardedRewardedAd({
            slot: 'offline_double',
            play: () => this.platform.showRewardedAd('offline_double'),
          }).then((r) => {
            this.adBusy = false;
            if (!r.rewarded) {
              this.sfx('error');
              this.toast(r.reason || '未看完广告，本次不加倍', COLORS.amber);
              return;
            }
            const res = this.sim.claimOfflineDouble();
            if (res.ok) { this.sfx('cash'); this.toast(res.message || '双倍领取成功', COLORS.green); } else { this.sfx('error'); this.toast(res.reason || '已领取', COLORS.amber); }
            this.saveSoon();
          }).catch(() => {
            this.adBusy = false;
            this.sfx('error');
            this.toast('广告加载失败，请稍后再试', COLORS.amber);
          });
        },
        offlineClaim: () => {
          this.sim.dismissOfflineReport();
          this.sfx('cash');
          this.modal = null;
          this.saveSoon();
        },
        prestigeConfirm: () => {
          const res = this.sim.prestige();
          if (res.ok) { this.sfx('contract'); this.haptic('medium'); this.toast(res.message || '新纪元启航', COLORS.amber); this.modal = null; }
          else { this.sfx('error'); this.toast(res.reason || '尚未满足条件', COLORS.amber); }
          this.saveSoon();
        },
      });
    }

    // 首页提示条浮在操作条上方，绝不遮挡主行动按钮。
    const drawerOpen = Boolean(this.drawer || this.configOpen || this.eventOpen);
    // 抽屉/浮层打开时，Toast 居中浮在抽屉顶边正上方（约 0.54H 处）的上层天空带，既不碰左上天气微章，也不遮挡抽屉内容。
    this.renderToastAndChrome(ctx, W, H, this.activeTab === 'home' ? (drawerOpen ? Math.round(H * 0.54) - 18 : tabY - ACTION_H - HOME_DOCK_H - 14) : tabY);
  }

  /**
   * R3 新手引导气泡：仅在引导步骤所属页签绘制，贴靠 anchorId 对应的控件。
   * 手动步骤渲染「知道了」按钮；状态达成型步骤在玩家达成后由引擎自动推进。
   */
  private renderFtueOverlay(ctx: Ctx, W: number, H: number, screenOverride?: FtueScreen): void {
    const state = this.sim.state;
    if (!ftueEnabled(state)) return;
    const step = currentFtueStep(state);
    if (!step) return;
    if (step.screen !== (screenOverride ?? this.activeTab)) return;

    const anchor = resolveFtueAnchor(this.hits, step.anchorId);
    const showAck = step.manual === true;
    const stepIndex = ftueStepIndex(step, FTUE_STEPS);
    const layout = layoutFtueBubble(ctx, W, H, anchor, step, {
      safeTop: this.safeTop + TOP_H,
      safeBottom: this.safeBottom,
      showAck,
      stepIndex,
      stepTotal: FTUE_STEPS.length,
    });
    drawFtueBubble(ctx, layout, step, anchor, {
      pressed: showAck && this.pressedId === 'ftue:ack',
      stepIndex,
      stepTotal: FTUE_STEPS.length,
    });
    if (showAck && layout.ack) {
      const a = layout.ack;
      this.hits.push({
        id: 'ftue:ack',
        x: a.x,
        y: a.y,
        w: a.w,
        h: a.h,
        kind: 'button',
        onClick: () => {
          completeFtueStep(this.sim.state, step.id);
          this.sfx('click');
          this.saveSoon();
        },
      });
    }
  }

  private renderToastAndChrome(ctx: Ctx, W: number, H: number, baseY: number, allowToast = true): void {
    const t = allowToast ? this.toastState : null;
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
    if (this.platform.showWeChatChrome && this.platform.safe.capsule && this.platform.safe.dynamicIsland) {
      drawWeChatSystemChrome(ctx, W, H, {
        capsule: this.platform.safe.capsule,
        dynamicIsland: this.platform.safe.dynamicIsland,
        bottom: this.platform.safe.bottom,
      });
    }
  }

  // ============================ 验收调试快照 ============================
  debugSnapshot(): DebugSnapshot {
    const s = this.state;
    return {
      tab: this.activeTab,
      sub: this.subOf(this.activeTab),
      modal: this.modal,
      challenge: this.challenges.snapshot(),
      hits: this.hits.map((h) => ({ id: h.id, x: +h.x.toFixed(1), y: +h.y.toFixed(1), w: +h.w.toFixed(1), h: +h.h.toFixed(1), kind: h.kind })),
      maxScroll: { ...this.maxScroll },
      scroll: { ...this.scroll },
      toast: this.toastState?.text ?? '',
      settings: { ...this.settings },
      tutorialStep: this.tutorialStep,
      drawer: this.drawer,
      homeTab: this.homeTab,
      homeFacility: this.homeFacility,
      configOpen: this.configOpen,
      eventOpen: this.eventOpen,
      hapticCalls: this.hapticCalls,
      challengeStarts: this.challengeStarts,
      platform: { kind: this.platform.kind, safe: this.platform.safe, viewport: this.platform.viewport },
      state: {
        cash: Math.round(s.cash), science: Math.round(s.science), reputation: Math.round(s.reputation),
        stage: s.qualificationLevel, activeRocket: s.activeRocket, gameTimeSec: +s.gameTimeSec.toFixed(1),
        facilities: Object.fromEntries(Object.entries(s.facilities).map(([id, f]) => [id, { built: f.built, tracks: f.tracks }])),
        rockets: Object.fromEntries(Object.entries(s.rockets).map(([id, r]) => [id, { unlocked: r.unlocked, parts: r.parts }])),
        tech: [...s.tech], crew: s.crew, station: s.station, expeditions: s.expeditions, contracts: s.contracts,
        pipeline: s.pipeline, autoLaunch: s.autoLaunch, tutorialDone: s.tutorialDone,
        pendingOffline: s.pendingOfflineReport, medals: s.medals, era: s.era,
        flags: s.flags, lastLaunch: s.lastLaunch,
      },
    };
  }
}

/** 缩短事件提示：取分隔符前的核心短语，避免向玩家展示长句。 */
function shortToast(text: string): string {
  const t = text.split(/[：｜]/)[0].trim();
  return t.length > 12 ? `${t.slice(0, 11)}…` : t;
}
