import type { GameSimulation } from '../core/GameSimulation';
import { IGNITION_HOLD_SEC } from '../core/GameSimulation';
import type { FacilityId, PadSlotState, RocketId, WeatherId } from '../core/types';
import { FACILITIES } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import { weatherAt } from '../config/v3';
import { drawRocketArt } from './RocketArt';
import { LAUNCH_ANIM_SEC } from './sceneModel';
import {
  RECOVERY_STAGE_GATE,
  COUNTDOWN_LABELS,
  COUNTDOWN_MANUAL_SEC,
  COUNTDOWN_AUTO_SEC,
  COUNTDOWN_STEP_RATIO,
  CARGO_TUNNEL_DEPTH,
  CARGO_TRAVEL_SEC,
  CARGO_LOAD_SEC,
  GROUND_RAIL_OFFSET,
  DROPOFF_TTL,
} from '../config/fieldOps';
import { bandTop, cargoPhase, countdownLabelIndex, dropoffView, recoveryZoneRect } from './SceneOps';
import { drawRoundRect, drawText, drawLine, drawCircle, drawArc, hexA, clamp, lerp, formatCompact, type Ctx } from './CanvasKit';

const CY = '#47D1FF';
const AM = '#F2B84B';
const GR = '#3CE39A';
const RED = '#FF5E7A';

export interface SceneHit { id: string; x: number; y: number; w: number; h: number; kind: string; }

export interface SceneDrawOpts {
  W?: number;
  H?: number;
  safeTop?: number;
  safeBottom?: number;
  interactive?: boolean;
  onHit?: (h: SceneHit) => void;
  /** 升级抽屉打开时，让选中的建筑更亮。 */
  focus?: FacilityId | null;
  /** 减少天气粒子（低端机/测试）。 */
  lite?: boolean;
  /** 场景带上边界（逻辑像素）：给了就把地面与缩放改为按可用高度自适应。 */
  viewTop?: number;
  /** 场景带下边界（逻辑像素）：给了就把地面与缩放改为按可用高度自适应。 */
  viewBottom?: number;
}

export interface BuildingBox { id: FacilityId; cx: number; x: number; y: number; w: number; h: number; top: number; bottom: number; }

export interface SceneLayout {
  W: number; H: number; safeTop: number; safeBottom: number;
  k: number; groundY: number; horizonY: number; tabY: number; actionTop: number;
  b: Record<FacilityId, BuildingBox>;
  rocket: { cx: number; padTopY: number; height: number; towerX: number; towerTop: number; towerW: number };
  asds: { cx: number; y: number; w: number };
  pad2: { cx: number; y: number; w: number };
  /** 场景带边界（仅在调用方传入时存在）。 */
  viewTop?: number;
  viewBottom?: number;
}

interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  size: number; color: string; kind: 'spark' | 'smoke' | 'mist' | 'ripple' | 'flash' | 'gold' | 'rain' | 'wind' | 'debris' | 'meteor';
  rot?: number; vr?: number; grav?: number; drag?: number;
}

interface FloatText { x: number; y: number; vy: number; life: number; max: number; text: string; color: string; size: number; weight: number; }

interface BoosterDrop { startT: number; fromX: number; fromY: number; toX: number; toY: number; dur: number; landed: boolean; splashed: boolean; rocketId: RocketId; height: number; }

function poly(ctx: Ctx, pts: Array<[number, number]>, fill?: string | CanvasGradient, stroke?: string, lw = 2, dash?: number[]): void {
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);
    ctx.stroke();
  }
  ctx.restore();
}

function glow(ctx: Ctx, color: string, blur: number, fn: () => void): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  fn();
  ctx.restore();
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill?: string, stroke?: string, lw = 2): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.restore();
}

/** 全幅动态蓝图星港渲染器：天空/天气/海面/工业建筑/发射台/火箭/粒子/浮标。 */
export class SceneRenderer {
  private stars: Array<{ x: number; y: number; r: number; a: number; phase: number; speed: number; warm: boolean }> = [];
  private launch: { rocketId: RocketId; pad: 'pad1' | 'pad2_deep'; at: number; seq: number } | null = null;
  private seenLaunchSeq = 0;
  private seenTapSeq = 0;
  private tapAt = -999;
  private seenRecoverySeq = 0;
  private recoveryAt = -999;
  private armRetract = 0;
  private time = 0;
  private seed = 9137;
  private particles: Particle[] = [];
  private floats: FloatText[] = [];
  private rngState = 0x9e3779b9;
  private seenSettleAt: number | null = null;
  private seenBuildAt = -1;
  private buildAnim: { id: FacilityId; t0: number } | null = null;
  private seenUpgradeAt = -1;
  private upgradeAnim: { id: FacilityId | null; t0: number } | null = null;
  private seenRecoveryDone = 0;
  private boltAt = -99;
  private nextBoltAt = 1.2;
  private bolts: Array<Array<[number, number]>> = [];
  private emitters = { smokeAcc: 0, rainAcc: 0, windAcc: 0, goldAcc: 0, mistAcc: 0, meteorAcc: 0, flameAcc: 0, sparkAcc: 0, cdMistAcc: 0, cdSparkAcc: 0 };
  private booster: BoosterDrop | null = null;
  private activeFlightSeq = '';
  private lastW = 1080;
  private lastH = 1920;
  private lastSafeTop = 0;
  private lastSafeBottom = 0;
  private lightningFlash = 0;
  private rocketFade = 1;
  private lastViewTop: number | undefined = undefined;
  private lastViewBottom: number | undefined = undefined;
  /** 工厂造好的箭体沿地面轨运往发射台的动画。 */
  private kitAnim: { rocketId: RocketId; t0: number; dur: number } | null = null;
  private kitArrived = false;
  private seenKitObj: unknown = null;
  private padLoadFlash = 0;
  /** 已装部件整数量，用来触发单颗收益浮字。 */
  private lastPartsInt = -1;

  constructor(seed = 7351) {
    this.seed = seed;
    let s = seed >>> 0;
    const rnd = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 110; i++) {
      this.stars.push({
        x: rnd() * 1080, y: rnd() * 0.72, r: 0.8 + rnd() * 2.2,
        a: 0.2 + rnd() * 0.68, phase: rnd() * Math.PI * 2, speed: 0.35 + rnd() * 1.3, warm: rnd() > 0.84,
      });
    }
  }

  private rnd(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /** 发射台倒计时剩余秒数（字段可能尚未初始化，按 0 处理）。 */
  private countdownSecOf(slot: { countdownSec?: number }): number {
    return typeof slot.countdownSec === 'number' ? slot.countdownSec : 0;
  }

  private spawn(p: Particle): void {
    if (this.particles.length > 320) this.particles.shift();
    this.particles.push(p);
  }

  private addFloat(f: FloatText): void {
    this.floats.push(f);
    if (this.floats.length > 14) this.floats.shift();
  }

  // =========================================================================
  // 布局
  // =========================================================================
  layout(W: number, H: number, safeTop: number, safeBottom: number, rocketId: RocketId = 'T1', viewTop?: number, viewBottom?: number): SceneLayout {
    const tabY = H - safeBottom - 124;
    const actionTop = tabY - 112 - 12;
    // 场景带模式：viewTop/viewBottom 存在时，地面与缩放按可用高度自适应；
    // 不传时保持 V4 的全屏推导，行为与旧版完全一致（现有测试依赖这点）。
    const hasTop = typeof viewTop === 'number' && Number.isFinite(viewTop);
    const hasBottom = typeof viewBottom === 'number' && Number.isFinite(viewBottom);
    // 有下边界时：为地底货运隧道预留地下剖面带（CARGO_TUNNEL_DEPTH）。
    const groundY = hasBottom ? (viewBottom as number) - 14 - (hasTop ? CARGO_TUNNEL_DEPTH : 0) : actionTop - 14;
    // V4：星港主体更饱满——设施与箭体随可用高度放大，天空仍是天气演出的舞台。
    const k = clamp((groundY - (hasTop ? (viewTop as number) : safeTop + 96)) / 1620, hasTop ? 0.42 : 0.66, 1.12);
    const horizonY = groundY - 330 * k;
    const mk = (id: FacilityId, cx: number, w: number, h: number, bottom = groundY + 4): BuildingBox => ({
      id, cx, w, h, x: cx - w / 2, y: bottom - h, top: bottom - h, bottom,
    });
    const b: Record<FacilityId, BuildingBox> = {
      pad1: mk('pad1', 884, 344, 344 * k),
      factory: mk('factory', 372, 206, 182 * k),
      transport: mk('transport', 566, 112, 128 * k),
      vab: mk('vab', 146, 226, 292 * k),
      cryo: mk('cryo', 676, 104, 292 * k),
      asds: { id: 'asds', cx: 968, x: 893, y: horizonY + 128 * k, w: 150, h: 100, top: horizonY + 128 * k - 60, bottom: horizonY + 128 * k + 30 },
      pad2_deep: { id: 'pad2_deep', cx: 1012, x: 952, y: horizonY + 46 * k, w: 120, h: 110, top: horizonY + 46 * k - 80, bottom: horizonY + 46 * k + 20 },
    };
    // 场景带变矮时：把高瘦建筑（总装楼 / 加注塔）与深海工位压回带内，避免顶出画布或互相重叠。
    if (hasTop) {
      const vt = viewTop as number;
      for (const id of ['vab', 'cryo'] as FacilityId[]) {
        const bb = b[id];
        const fixed = bandTop(bb.top, bb.bottom, vt, 40);
 bb.top = fixed.top; bb.y = fixed.top; bb.h = fixed.h;
      }
      for (const id of ['asds', 'pad2_deep'] as FacilityId[]) {
        const bb = b[id];
        const minTop = vt + 40;
        if (bb.y < minTop) {
          const dy = minTop - bb.y;
          bb.y += dy; bb.top += dy; bb.bottom += dy;
        }
      }
    }
    let rocketH = ROCKETS[rocketId].heightPx * 2.1 * k;
    if (hasTop) {
      // 箭体也要留在场景带内：勤务塔塔顶不得越过上边界。
      const avail = groundY - (viewTop as number) - 52 * k - 20;
      const maxH = Math.max(60, avail / 1.12);
      if (rocketH > maxH) rocketH = maxH;
    }
    const padTopY = groundY - 52 * k;
    const towerX = 884 - 116;
    const towerTop = padTopY - rocketH * 1.12;
    const asds = { cx: 968, y: b.asds.y, w: 150 };
    const pad2 = { cx: 1012, y: b.pad2_deep.y, w: 120 };
    return {
      W, H, safeTop, safeBottom, k, groundY, horizonY, tabY, actionTop, b,
      rocket: { cx: 884, padTopY, height: rocketH, towerX, towerTop, towerW: 34 },
      asds, pad2,
      viewTop: hasTop ? (viewTop as number) : undefined,
      viewBottom: hasBottom ? (viewBottom as number) : undefined,
    };
  }

  /** 用最近一次 draw 的画布与场景带参数推导布局（update 阶段也要拿到正确坐标）。 */
  private layoutNow(rocketId: RocketId = 'T1'): SceneLayout {
    return this.layout(this.lastW, this.lastH, this.lastSafeTop, this.lastSafeBottom, rocketId, this.lastViewTop, this.lastViewBottom);
  }

  // =========================================================================
  // 更新
  // =========================================================================
  update(dt: number, sim: GameSimulation): void {
    const safeDt = clamp(dt, 0, 0.25);
    const state = sim.state;
    const fx = sim.fx;
    const now = state.gameTimeSec;
    this.time += safeDt;
    const t = this.time;
    if (fx.launch && fx.launch.seq !== this.seenLaunchSeq) {
      this.launch = { rocketId: fx.launch.rocketId, pad: fx.launch.pad as 'pad1' | 'pad2_deep', at: fx.launch.at, seq: fx.launch.seq };
      this.seenLaunchSeq = fx.launch.seq;
      this.igniteBurst();
    }
    if (this.launch) {
      const p = (now - this.launch.at) / LAUNCH_ANIM_SEC;
      if (p > 1.16 || p < -0.05) this.launch = null;
    }
    if (fx.tap && fx.tap.seq !== this.seenTapSeq) {
      this.tapAt = fx.tap.at;
      this.seenTapSeq = fx.tap.seq;
      this.tapRipple(fx.tap.pad === 'pad1' ? 884 : 1012);
    }
    if (fx.recoverySeq !== this.seenRecoverySeq) {
      this.recoveryAt = now;
      this.seenRecoverySeq = fx.recoverySeq;
    }
    if (fx.recoveryDoneSeq !== this.seenRecoveryDone) {
      this.seenRecoveryDone = fx.recoveryDoneSeq;
      this.splash(968, this.lastH * 0.8, true);
    }
    if (fx.build && fx.build.at !== this.seenBuildAt) {
      this.seenBuildAt = fx.build.at;
      this.buildAnim = { id: fx.build.id as FacilityId, t0: t };
      this.buildBurst(fx.build.id as FacilityId);
    }
    if (fx.upgradeAt !== this.seenUpgradeAt && fx.upgradeAt > 0) {
      this.seenUpgradeAt = fx.upgradeAt;
      let id: FacilityId | null = null;
      const lastEv = sim.events[sim.events.length - 1];
      if (lastEv && lastEv.type === 'upgrade') {
        for (const fid of Object.keys(FACILITIES) as FacilityId[]) {
          if (lastEv.text.startsWith(FACILITIES[fid].shortName)) { id = fid; break; }
        }
      }
      this.upgradeAnim = { id, t0: t };
    }
    // ---- 工厂总装完成：箭体沿地面轨运往发射台 ----
    if (fx.kit && fx.kit !== this.seenKitObj) {
      this.seenKitObj = fx.kit;
      this.kitAnim = { rocketId: fx.kit.rocketId, t0: t, dur: CARGO_TRAVEL_SEC };
      this.kitArrived = false;
    }
    if (this.kitAnim) {
      const kit = this.kitAnim;
      const tau = t - kit.t0;
      if (tau >= kit.dur && !this.kitArrived) {
        // 到位：发射台装填闪光 + 该箭体单颗收益浮字
        this.kitArrived = true;
        const L = this.layoutNow(kit.rocketId);
        const quote = sim.launchQuote(kit.rocketId);
        this.spawnBurst(L.rocket.cx, L.groundY - 26, 26, [CY, '#FFFFFF', AM], 260);
        this.addFloat({ x: L.rocket.cx, y: L.groundY - 130, vy: -26, life: 0, max: 2.4, text: `+¥${formatCompact(quote.revenue)}`, color: '#FFD36E', size: 40, weight: 900 });
        this.padLoadFlash = 1;
      }
      if (tau >= kit.dur + 1.2) this.kitAnim = null;
    }
    this.padLoadFlash = Math.max(0, this.padLoadFlash - safeDt * 1.6);
    // ---- 地底货运隧道：每装填一颗部件冒出一条单颗收益浮字 ----
    {
      const slot = state.pipeline.pads.pad1;
      const ridNow = (slot.rocketId ?? state.activeRocket) as RocketId;
      const needNow = Math.max(1, ROCKETS[ridNow].partsNeeded);
      const partsInt = Math.floor(slot.buildParts + 1e-6);
      if (this.lastPartsInt < 0) this.lastPartsInt = partsInt;
      if (partsInt > this.lastPartsInt && !slot.flight) {
        const Lp = this.layoutNow(ridNow);
        const quote = sim.launchQuote(ridNow);
        const per = Math.max(1, Math.round(quote.revenue / needNow));
        this.addFloat({ x: Lp.rocket.cx - 96, y: Lp.groundY - 66, vy: -28, life: 0, max: 1.5, text: `+¥${formatCompact(per)}`, color: '#FFD36E', size: 30, weight: 900 });
      }
      this.lastPartsInt = partsInt;
    }
    const pad1 = state.pipeline.pads.pad1;
    const launchPad1 = this.launch && this.launch.pad === 'pad1' ? this.launch : null;
    let target = 0;
    if (launchPad1) {
      const p = (now - launchPad1.at) / LAUNCH_ANIM_SEC;
      target = p < 0.52 ? 1 : 0;
    } else if (pad1.launchQueued || pad1.holdSec > 0 || this.countdownSecOf(pad1) > 0) {
      target = 1;
    }
    const rate = target > this.armRetract ? 7.5 : 2.6;
    this.armRetract += (target - this.armRetract) * Math.min(1, safeDt * rate);
    if (Math.abs(target - this.armRetract) < 0.002) this.armRetract = target;

    // ---- 结算浮字与烟花 ----
    const last = state.lastLaunch;
    const settleAt = last?.at ?? -1;
    if (this.seenSettleAt === null) this.seenSettleAt = settleAt;
    else if (settleAt !== this.seenSettleAt && last) {
      this.seenSettleAt = settleAt;
      this.onSettle(last);
    }

    // ---- 飞行与助推器 ----
    const flight = state.pipeline.pads.pad1.flight;
    const flightSeq = flight ? `${flight.id}|${flight.rocketId}` : '';
    if (flight && flightSeq !== this.activeFlightSeq) {
      this.activeFlightSeq = flightSeq;
      this.booster = null;
    }
    if (!flight) this.activeFlightSeq = '';
    // V5：一级助推器只有过了级间分离节点（RECOVERY_STAGE_GATE）才进入返航回收流程。
    if (flight && flight.elapsedSec / Math.max(0.01, flight.durationSec) >= RECOVERY_STAGE_GATE && !this.booster) {
      const L = this.layoutNow(flight.rocketId);
      const rocketH = L.rocket.height;
      const p = flight.elapsedSec / flight.durationSec;
      const lift = (p * p * 0.7 + p * 0.3) * (L.rocket.padTopY - (L.safeTop - 220));
      const fromY = L.rocket.padTopY - lift;
      const asdsBuilt = state.facilities.asds.built;
      const zone = recoveryZoneRect(L.W, L.horizonY, L.groundY, L.k);
      this.booster = {
        startT: t, fromX: L.rocket.cx, fromY,
        toX: asdsBuilt ? L.asds.cx : zone.x + zone.w * 0.58, toY: asdsBuilt ? L.asds.y - 6 : zone.y + zone.h * 0.62,
        dur: 2.4, landed: false, splashed: false, rocketId: flight.rocketId, height: rocketH * 0.56,
      };
      this.spawnBurst(L.rocket.cx, fromY, 14, [CY, '#FFFFFF', AM], 220);
    }
    if (this.booster) {
      const b = this.booster;
      const tau = t - b.startT;
      if (tau >= b.dur && !b.splashed) {
        b.splashed = true;
        if (state.facilities.asds.built) {
          // 落台成功：金色溅花 + 复用省下的发射成本（绿色收益浮字）
          b.landed = true;
          this.splash(b.toX, b.toY, true);
          const quote = sim.launchQuote(b.rocketId);
          const saved = Math.max(0, Math.round(quote.cost * quote.reuseDiscount));
          this.addFloat({ x: b.toX, y: b.toY - 58, vy: -30, life: 0, max: 2.4, text: `+¥${formatCompact(saved)} 复用`, color: '#7CFFC4', size: 34, weight: 900 });
        } else {
          // 未建回收船：近海溅落，红色火花
          this.splashRed(b.toX, b.toY);
        }
      }
      if (tau > b.dur + 1.6) this.booster = null;
    }

    this.emitAmbient(sim, safeDt);
    this.updateParticles(safeDt);
    this.updateFloats(safeDt);

    // 闪电调度
    const weatherId = weatherAt(state.gameTimeSec).id as WeatherId;
    if (weatherId === 'storm') {
      if (t >= this.nextBoltAt) {
        this.triggerLightning();
        this.nextBoltAt = t + 1.1 + this.rnd() * 1.9;
      }
    } else {
      this.nextBoltAt = t + 0.8;
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - safeDt * 4.6);
  }

  private igniteBurst(): void {
    const L = this.layoutNow();
    const x = L.rocket.cx;
    const y = L.rocket.padTopY;
    this.spawnBurst(x, y, 30, ['#FFF4D0', AM, '#FF9B4A', '#FFFFFF'], 360);
    for (let i = 0; i < 14; i++) {
      this.spawn({ x: x + (this.rnd() - 0.5) * 70, y: y - 6, vx: (this.rnd() - 0.5) * 180, vy: 40 + this.rnd() * 120, life: 0, max: 1.2 + this.rnd() * 1.2, size: 16 + this.rnd() * 22, color: 'rgba(210,235,255,0.55)', kind: 'smoke', drag: 0.9, grav: -20 });
    }
  }

  private tapRipple(padCx: number): void {
    const L = this.layoutNow();
    const y = padCx === L.rocket.cx ? L.rocket.padTopY - L.rocket.height * 0.4 : L.pad2.y - 60;
    for (let i = 0; i < 2; i++) this.spawn({ x: padCx, y, vx: 0, vy: 0, life: -i * 0.12, max: 0.75, size: 30 + i * 18, color: CY, kind: 'ripple', drag: 1 });
    this.spawnBurst(padCx, y, 12, [CY, '#FFFFFF', '#9DE7FF'], 200);
  }

  private buildBurst(id: FacilityId): void {
    const L = this.layoutNow();
    const bb = L.b[id];
    if (!bb) return;
    this.spawnBurst(bb.cx, bb.y + bb.h * 0.4, 26, [CY, '#FFFFFF', AM, '#9DE7FF'], 260);
  }

  private spawnBurst(x: number, y: number, n: number, colors: string[], speed: number): void {
    for (let i = 0; i < n; i++) {
      const a = this.rnd() * Math.PI * 2;
      const v = speed * (0.3 + this.rnd() * 0.8);
      this.spawn({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.45 + this.rnd() * 0.55, size: 2.4 + this.rnd() * 3.6, color: colors[Math.floor(this.rnd() * colors.length)], kind: 'spark', drag: 0.9, grav: 90 });
    }
  }

  private splash(x: number, y: number, gold: boolean): void {
    for (let i = 0; i < 3; i++) this.spawn({ x, y, vx: 0, vy: 0, life: -i * 0.16, max: 1.0, size: 24 + i * 14, color: gold ? AM : '#BFEFFF', kind: 'ripple', drag: 1 });
    this.spawnBurst(x, y - 4, 18, gold ? [AM, '#FFE7A8', '#FFFFFF'] : ['#BFEFFF', '#FFFFFF', CY], 200);
  }

  /** 回收失败：红色溅落火花（区别于落台成功的金色溅花）。 */
  private splashRed(x: number, y: number): void {
    for (let i = 0; i < 3; i++) this.spawn({ x, y, vx: 0, vy: 0, life: -i * 0.16, max: 1.0, size: 22 + i * 12, color: RED, kind: 'ripple', drag: 1 });
    this.spawnBurst(x, y - 4, 22, [RED, '#FF9B4A', '#FFFFFF'], 240);
    for (let i = 0; i < 6; i++) this.spawn({ x: x + (this.rnd() - 0.5) * 44, y: y - 6, vx: (this.rnd() - 0.5) * 130, vy: -60 - this.rnd() * 70, life: 0, max: 0.8 + this.rnd() * 0.5, size: 8 + this.rnd() * 10, color: 'rgba(255,94,122,0.6)', kind: 'smoke', drag: 0.94, grav: -20 });
  }

  private onSettle(last: NonNullable<GameSimulation['state']['lastLaunch']>): void {
    const L = this.layoutNow();
    const x = L.rocket.cx;
    const y = L.safeTop + 96 + 168;
    if (last.success) {
      this.addFloat({ x, y, vy: -26, life: 0, max: 2.2, text: `+¥${formatCompact(last.revenue)}`, color: '#7CFFC4', size: 62, weight: 900 });
      this.addFloat({ x: x - 20, y: y + 58, vy: -18, life: -0.12, max: 2.2, text: `+${Math.round(last.science)} 科研`, color: '#FFD36E', size: 34, weight: 800 });
      this.spawnBurst(x, y + 20, 30, ['#7CFFC4', '#FFD36E', '#FFFFFF', CY], 300);
      for (let i = 0; i < 8; i++) {
        this.spawn({ x: x + (this.rnd() - 0.5) * 220, y: y + 10 + (this.rnd() - 0.5) * 30, vx: (this.rnd() - 0.5) * 60, vy: -60 - this.rnd() * 60, life: -this.rnd() * 0.25, max: 1.1 + this.rnd() * 0.6, size: 4 + this.rnd() * 4, color: '#FFD36E', kind: 'gold', drag: 0.95, grav: 30 });
      }
      if (last.recovered) this.splash(L.asds.cx, L.asds.y - 4, true);
    } else {
      const bb = Math.max(1, Math.round(last.blackBoxScience));
      this.addFloat({ x, y, vy: -20, life: 0, max: 2.4, text: `💥 +${bb} 科研`, color: '#FFD36E', size: 52, weight: 900 });
      this.spawnBurst(x, y + 40, 46, ['#FF8B5C', '#FFD36E', '#FF5E7A', '#FFFFFF'], 380);
      for (let i = 0; i < 12; i++) {
        this.spawn({ x: x + (this.rnd() - 0.5) * 100, y: y + 40, vx: (this.rnd() - 0.5) * 260, vy: -40 - this.rnd() * 160, life: 0, max: 1.2 + this.rnd(), size: 18 + this.rnd() * 22, color: 'rgba(90,70,80,0.6)', kind: 'smoke', drag: 0.92, grav: -30 });
      }
    }
  }

  private triggerLightning(): void {
    const W = this.lastW;
    const H = this.lastH;
    this.boltAt = this.time;
    this.lightningFlash = 1;
    const bolts: Array<Array<[number, number]>> = [];
    const startX = 120 + this.rnd() * (W - 240);
    const topY = this.lastSafeTop + 40;
    const endY = H * (0.42 + this.rnd() * 0.14);
    let x = startX;
    let y = topY;
    const main: Array<[number, number]> = [[x, y]];
    while (y < endY) {
      x += (this.rnd() - 0.5) * 110;
      y += 34 + this.rnd() * 46;
      main.push([x, y]);
    }
    bolts.push(main);
    const branchAt = Math.floor(main.length * (0.35 + this.rnd() * 0.25));
    const bx = main[branchAt][0];
    const by = main[branchAt][1];
    bolts.push([[bx, by], [bx + 60 + this.rnd() * 50, by + 46], [bx + 96 + this.rnd() * 70, by + 120 + this.rnd() * 30]]);
    bolts.push([[bx - 10, by + 4], [bx - 70 - this.rnd() * 40, by + 60], [bx - 120 - this.rnd() * 30, by + 140]]);
    this.bolts = bolts;
  }

  private emitAmbient(sim: GameSimulation, dt: number): void {
    const state = sim.state;
    const weather = weatherAt(state.gameTimeSec).id as WeatherId;
    const W = this.lastW;
    const H = this.lastH;
    const L = this.layoutNow(state.activeRocket);
    const e = this.emitters;
    // 天气粒子
    if (weather === 'storm') {
      e.rainAcc += dt * 110;
      while (e.rainAcc >= 1) {
        e.rainAcc -= 1;
        this.spawn({ x: this.rnd() * (W + 300) - 100, y: this.lastSafeTop - 20 + this.rnd() * 200, vx: -260, vy: 980 + this.rnd() * 260, life: 0, max: 0.9 + this.rnd() * 0.3, size: 14 + this.rnd() * 18, color: 'rgba(160,205,255,0.5)', kind: 'rain', drag: 1 });
      }
    } else if (weather === 'jet') {
      e.windAcc += dt * 10;
      while (e.windAcc >= 1) {
        e.windAcc -= 1;
        const dir = this.rnd() > 0.35 ? 1 : -1;
        const y = this.lastSafeTop + 120 + this.rnd() * (L.horizonY - this.lastSafeTop - 160);
        this.spawn({ x: dir > 0 ? -200 : W + 200, y, vx: dir * (620 + this.rnd() * 520), vy: (this.rnd() - 0.5) * 60, life: 0, max: 1.6 + this.rnd() * 0.8, size: 90 + this.rnd() * 170, color: 'rgba(140,220,255,0.42)', kind: 'wind', drag: 1 });
      }
    } else if (weather === 'alignment') {
      e.goldAcc += dt * 14;
      while (e.goldAcc >= 1) {
        e.goldAcc -= 1;
        this.spawn({ x: this.rnd() * W, y: L.horizonY - this.rnd() * 120, vx: (this.rnd() - 0.5) * 20, vy: -24 - this.rnd() * 42, life: 0, max: 3 + this.rnd() * 2.5, size: 1.8 + this.rnd() * 3, color: this.rnd() > 0.4 ? '#FFD98A' : '#FFE9C0', kind: 'gold', drag: 1 });
      }
    } else {
      e.meteorAcc += dt * 0.55;
      if (e.meteorAcc >= 1) {
        e.meteorAcc = 0;
        const x0 = this.rnd() * W * 0.9;
        const y0 = this.lastSafeTop + 80 + this.rnd() * 300;
        this.spawn({ x: x0, y: y0, vx: 300 + this.rnd() * 200, vy: 140 + this.rnd() * 90, life: 0, max: 1.1, size: 90 + this.rnd() * 70, color: 'rgba(210,240,255,0.75)', kind: 'meteor', drag: 1 });
      }
    }
    // 工业烟雾（制造厂）
    if (state.facilities.factory.built) {
      e.smokeAcc += dt * 4.2;
      while (e.smokeAcc >= 1) {
        e.smokeAcc -= 1;
        const bb = L.b.factory;
        const sx = bb.x + bb.w * (0.66 + this.rnd() * 0.14);
        const sy = bb.top + 8;
        this.spawn({ x: sx, y: sy, vx: 8 + this.rnd() * 16, vy: -34 - this.rnd() * 26, life: 0, max: 2.4 + this.rnd() * 1.4, size: 9 + this.rnd() * 12, color: 'rgba(150,190,225,0.34)', kind: 'smoke', drag: 0.99, grav: -8 });
      }
    }
    // 低温白雾（加注塔）
    const cryo = state.facilities.cryo.built;
    if (cryo) {
      e.mistAcc += dt * 16;
      while (e.mistAcc >= 1) {
        e.mistAcc -= 1;
        const bb = L.b.cryo;
        const fromTop = this.rnd() > 0.45;
        const sx = bb.cx + (this.rnd() - 0.5) * 34;
        const sy = fromTop ? bb.top + 40 : bb.bottom - 28;
        this.spawn({ x: sx, y: sy, vx: (fromTop ? 14 : 46) + this.rnd() * 34, vy: fromTop ? 8 + this.rnd() * 18 : -12 - this.rnd() * 16, life: 0, max: 1.6 + this.rnd() * 1.2, size: 12 + this.rnd() * 18, color: 'rgba(225,245,255,0.34)', kind: 'mist', drag: 0.985, grav: -10 });
      }
    }
    // 发射尾焰烟雾
    const pad = state.pipeline.pads.pad1;
    const flight = pad.flight;
    const hold = pad.rocketOnPad && (pad.holdSec > 0 || pad.launchQueued);
    if ((flight && flight.elapsedSec / flight.durationSec < 0.62) || hold) {
      e.flameAcc += dt * (flight ? 46 : 18);
      while (e.flameAcc >= 1) {
        e.flameAcc -= 1;
        const strong = Boolean(flight);
        const x = L.rocket.cx + (this.rnd() - 0.5) * 22;
        const y = L.rocket.padTopY - (strong ? (flight!.elapsedSec / flight!.durationSec) * 260 : 0) - 4;
        this.spawn({ x, y, vx: (this.rnd() - 0.5) * (strong ? 150 : 70), vy: 40 + this.rnd() * (strong ? 130 : 60), life: 0, max: 1.1 + this.rnd() * 1.3, size: 14 + this.rnd() * 22, color: strong ? 'rgba(255,196,120,0.42)' : 'rgba(210,235,255,0.45)', kind: 'smoke', drag: 0.94, grav: -16 });
      }
    }
    // 机械臂焊接火花
    if (state.facilities.factory.built) {
      e.sparkAcc += dt;
      if (e.sparkAcc > 0.55) {
        e.sparkAcc = 0;
        const bb = L.b.factory;
        this.spawnBurst(bb.x + bb.w * 0.52, bb.bottom - 26, 5, ['#FFE7A8', AM, '#FFFFFF'], 110);
      }
    }
    // 手动点火倒计时：发射台底部液氧白雾 + 底部火花
    const cdSec = this.countdownSecOf(pad);
    if (cdSec > 0) {
      e.cdMistAcc += dt * 26;
      while (e.cdMistAcc >= 1) {
        e.cdMistAcc -= 1;
        const mx = L.rocket.cx + (this.rnd() - 0.5) * 118;
        const my = L.groundY - 8 - this.rnd() * 18;
        this.spawn({ x: mx, y: my, vx: (this.rnd() - 0.5) * 130, vy: -16 - this.rnd() * 26, life: 0, max: 1.2 + this.rnd() * 0.9, size: 16 + this.rnd() * 22, color: 'rgba(238,250,255,0.5)', kind: 'mist', drag: 0.97, grav: -6 });
      }
      e.cdSparkAcc += dt * 15;
      while (e.cdSparkAcc >= 1) {
        e.cdSparkAcc -= 1;
        this.spawnBurst(L.rocket.cx + (this.rnd() - 0.5) * 84, L.groundY - 4, 4, ['#FFF6D8', AM, '#FF9B4A'], 150);
      }
    }
  }

  private updateParticles(dt: number): void {
    const out: Particle[] = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life < 0) { out.push(p); continue; }
      if (p.life >= p.max) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grav) p.vy += p.grav * dt;
      if (p.drag && p.drag !== 1) { const d = Math.pow(p.drag, dt * 60); p.vx *= d; p.vy *= d; }
      if (p.vr) p.rot = (p.rot ?? 0) + p.vr * dt;
      out.push(p);
    }
    this.particles = out;
    // 闪电闪光衰减
    this.rocketFade = 1;
  }

  private updateFloats(dt: number): void {
    const out: FloatText[] = [];
    for (const f of this.floats) {
      f.life += dt;
      if (f.life < 0) { out.push(f); continue; }
      if (f.life >= f.max) continue;
      f.y += f.vy * dt;
      f.vy *= Math.pow(0.96, dt * 60);
      out.push(f);
    }
    this.floats = out;
  }

  // =========================================================================
  // 绘制主入口
  // =========================================================================
  draw(ctx: Ctx, sim: GameSimulation, opts: SceneDrawOpts = {}): void {
    const state = sim.state;
    const s = sim.stats();
    const W = opts.W ?? 1080;
    const H = opts.H ?? 1920;
    const safeTop = opts.safeTop ?? 0;
    const safeBottom = opts.safeBottom ?? 0;
    this.lastW = W; this.lastH = H; this.lastSafeTop = safeTop; this.lastSafeBottom = safeBottom;
    this.lastViewTop = opts.viewTop; this.lastViewBottom = opts.viewBottom;
    const activeId = (state.activeRocket ?? 'T1') as RocketId;
    const L = this.layout(W, H, safeTop, safeBottom, activeId, opts.viewTop, opts.viewBottom);
    const weather = weatherAt(state.gameTimeSec);
    const wid = weather.id as WeatherId;
    const t = this.time;

    this.drawSky(ctx, L, wid, t, weather.index);
    this.drawStars(ctx, L, wid, t);
    this.drawCelestial(ctx, L, wid, t);
    this.drawClouds(ctx, L, wid, t);
    this.drawWeatherBack(ctx, L, wid, t);
    this.drawSea(ctx, L, wid, t);
    this.drawFarSkyline(ctx, L, t);
    this.drawRecoveryZone(ctx, L, t);
    this.drawOffshore(ctx, sim, L, s, t);
    this.drawDropoff(ctx, sim, L, t);
    this.drawPlatform(ctx, L, t, wid);

    // 主建筑（从远到近）
    this.drawVab(ctx, sim, L, s, t);
    this.drawFactory(ctx, sim, L, s, t);
    this.drawTransport(ctx, sim, L, s, t);
    this.drawCryo(ctx, sim, L, s, t);
    this.drawPad(ctx, sim, L, s, t, wid, activeId);
    this.drawCargoTunnel(ctx, sim, L, t);
    this.drawKitTransport(ctx, L, t);
    this.drawCountdown(ctx, sim, L, t);

    this.drawWeatherFront(ctx, L, wid, t);
    this.drawLightning(ctx, L, t);
    this.drawParticles(ctx, L, t);
    if (opts.interactive) this.drawBadges(ctx, sim, L, s, t, opts);
    this.drawFloats(ctx, t);

    // 点击区域（后注册的优先命中）
    if (opts.interactive && opts.onHit) {
      const hit = opts.onHit;
      const drop = this.dropoffAnchor(sim, L, t);
      if (drop) hit({ id: 'scene:dropoff', x: drop.x - 42, y: drop.y - 78, w: 84, h: 104, kind: 'scene' });
      const padBox = L.b.pad1;
      hit({ id: 'scene:pad1', x: L.rocket.towerX - 40, y: L.rocket.towerTop - 24, w: L.rocket.cx + 54 - (L.rocket.towerX - 40), h: L.groundY + 10 - (L.rocket.towerTop - 24), kind: 'scene' });
      void padBox;
      for (const id of ['cryo', 'transport', 'factory', 'vab'] as FacilityId[]) {
        const bb = L.b[id];
        if (state.facilities[id].built) {
          hit({ id: `scene:${id}`, x: bb.x - 8, y: bb.top - 16, w: bb.w + 16, h: bb.bottom - bb.top + 26, kind: 'scene' });
        } else {
          hit({ id: `scene:${id}`, x: bb.x - 10, y: bb.top - 56, w: bb.w + 20, h: bb.bottom - bb.top + 66, kind: 'scene' });
        }
      }
      if (state.facilities.asds.built) hit({ id: 'scene:asds', x: L.asds.cx - 84, y: L.asds.y - 80, w: 168, h: 112, kind: 'scene' });
      else hit({ id: 'scene:asds', x: L.asds.cx - 84, y: L.asds.y - 70, w: 168, h: 110, kind: 'scene' });
      hit({ id: 'scene:pad2_deep', x: L.pad2.cx - 66, y: L.pad2.y - 96, w: 132, h: 124, kind: 'scene' });
    }
  }

  // =========================================================================
  // 天空
  // =========================================================================
  private drawSky(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number, weatherIndex: number): void {
    const g = ctx.createLinearGradient(0, 0, 0, L.horizonY + 40);
    if (w === 'storm') {
      g.addColorStop(0, '#04060E'); g.addColorStop(0.45, '#0A1022'); g.addColorStop(0.82, '#141F3A'); g.addColorStop(1, '#243352');
    } else if (w === 'jet') {
      g.addColorStop(0, '#05101F'); g.addColorStop(0.45, '#0A2238'); g.addColorStop(0.82, '#103E5C'); g.addColorStop(1, '#1C6285');
    } else if (w === 'alignment') {
      g.addColorStop(0, '#070620'); g.addColorStop(0.42, '#121040'); g.addColorStop(0.78, '#2A1E62'); g.addColorStop(1, '#4A3184');
    } else {
      g.addColorStop(0, '#040A18'); g.addColorStop(0.4, '#081A33'); g.addColorStop(0.76, '#0E3054'); g.addColorStop(1, '#17496F');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L.W, L.horizonY + 50);
    // 极光/星云带
    if (w === 'alignment' || w === 'clear') {
      for (let i = 0; i < 3; i++) {
        const cx = L.W * (0.2 + i * 0.32) + Math.sin(t * 0.08 + i) * 60;
        const cy = L.safeTop + 180 + i * 90;
        const rg = ctx.createRadialGradient(cx, cy, 10, cx, cy, 380);
        rg.addColorStop(0, w === 'alignment' ? 'rgba(160,110,255,0.16)' : 'rgba(60,170,255,0.10)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(cx - 380, cy - 380, 760, 760);
      }
    }
    void weatherIndex;
  }

  private drawStars(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    const dim = w === 'storm' ? 0.18 : w === 'jet' ? 0.55 : w === 'alignment' ? 1.0 : 0.9;
    const maxY = L.horizonY - 40;
    for (const st of this.stars) {
      const y = (st.y / 0.72) * (maxY - L.safeTop * 0.4) + L.safeTop * 0.3;
      if (y > maxY) continue;
      const tw = 0.62 + 0.38 * Math.sin(t * st.speed + st.phase);
      const a = st.a * dim * tw;
      if (a < 0.03) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, a);
      ctx.fillStyle = st.warm ? '#FFE2B0' : '#CFEBFF';
      ctx.beginPath();
      ctx.arc(st.x, y, st.r, 0, Math.PI * 2);
      ctx.fill();
      if (st.r > 2.3) {
        ctx.strokeStyle = st.warm ? 'rgba(255,226,176,0.5)' : 'rgba(207,235,255,0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(st.x - st.r * 3, y); ctx.lineTo(st.x + st.r * 3, y);
        ctx.moveTo(st.x, y - st.r * 3); ctx.lineTo(st.x, y + st.r * 3);
        ctx.stroke();
      }
      ctx.restore();
    }
    // 晴空微星轨
    if (w === 'clear' || w === 'alignment') {
      ctx.save();
      ctx.globalAlpha = w === 'alignment' ? 0.22 : 0.14;
      ctx.strokeStyle = '#9DD8FF';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const cx = L.W * (0.25 + i * 0.3);
        const cy = L.safeTop + 150 + i * 70;
        const r = 150 + i * 30;
        ctx.beginPath();
        ctx.arc(cx, cy, r, Math.PI * 0.08 + Math.sin(t * 0.05 + i) * 0.2, Math.PI * 0.52 + Math.sin(t * 0.05 + i) * 0.2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawCelestial(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    if (w === 'storm') return;
    if (w === 'alignment') {
      const px = L.W * 0.72;
      const py = L.safeTop + 330;
      const r = 128;
      const glowR = ctx.createRadialGradient(px, py, r * 0.4, px, py, r * 3.2);
      glowR.addColorStop(0, 'rgba(255,196,120,0.36)');
      glowR.addColorStop(0.5, 'rgba(200,130,255,0.14)');
      glowR.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glowR;
      ctx.fillRect(px - r * 3.4, py - r * 3.4, r * 6.8, r * 6.8);
      // 行星条纹
      const pg = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.1, px, py, r);
      pg.addColorStop(0, '#FFE2B0'); pg.addColorStop(0.45, '#E8A46A'); pg.addColorStop(0.8, '#9A5C8A'); pg.addColorStop(1, '#4A2C6E');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = '#FFE9C9';
      ctx.lineWidth = 6;
      for (let i = -2; i <= 2; i++) {
        const yy = py + i * 26;
        const half = Math.sqrt(Math.max(0, r * r - (i * 26) * (i * 26)));
        ctx.beginPath(); ctx.moveTo(px - half, yy); ctx.lineTo(px + half, yy); ctx.stroke();
      }
      ctx.restore();
      // 光环
      ctx.save();
      ctx.translate(px, py + 18);
      ctx.rotate(-0.32);
      ctx.strokeStyle = 'rgba(255,214,150,0.72)';
      ctx.lineWidth = 9;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.72, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,236,200,0.4)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 2.02, r * 0.44, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      // 金色光束
      for (let i = 0; i < 4; i++) {
        const a = 0.05 + 0.04 * Math.sin(t * 0.7 + i * 1.3);
        ctx.save();
        ctx.globalAlpha = a;
        const bx = px - 180 + i * 110;
        const beam = ctx.createLinearGradient(bx, py, bx - 240, L.groundY);
        beam.addColorStop(0, 'rgba(255,214,130,0.95)');
        beam.addColorStop(1, 'rgba(255,214,130,0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(bx - 14, py); ctx.lineTo(bx + 14, py); ctx.lineTo(bx - 150, L.groundY); ctx.lineTo(bx - 320, L.groundY);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      return;
    }
    // 月亮
    const mx = L.W * 0.8;
    const my = L.safeTop + 300;
    const mr = w === 'jet' ? 46 : 58;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3.4);
    halo.addColorStop(0, 'rgba(190,225,255,0.3)');
    halo.addColorStop(1, 'rgba(190,225,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(mx - mr * 3.5, my - mr * 3.5, mr * 7, mr * 7);
    ctx.fillStyle = '#E8F3FF';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = w === 'jet' ? 'rgba(160,190,215,0.28)' : 'rgba(160,195,230,0.3)';
    for (const [dx, dy, rr] of [[-18, -12, 12], [16, 8, 16], [-8, 22, 8], [26, -24, 6]] as Array<[number, number, number]>) {
      ctx.beginPath(); ctx.arc(mx + dx, my + dy, rr, 0, Math.PI * 2); ctx.fill();
    }
    // 月面遮出弯月
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = (w as string) === 'alignment' ? '#1A1446' : w === 'jet' ? '#0A2238' : '#081A33';
    ctx.beginPath(); ctx.arc(mx + mr * 0.42, my - mr * 0.18, mr * 0.92, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawClouds(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    if (w === 'storm') {
      for (let layer = 0; layer < 3; layer++) {
        const baseY = L.safeTop + 60 + layer * 105;
        const alpha = 0.5 + layer * 0.14;
        ctx.save();
        for (let i = 0; i < 7; i++) {
          const cx = ((i * 190 + t * (8 + layer * 5) + layer * 90) % (L.W + 420)) - 210;
          const cy = baseY + Math.sin(i * 1.7 + layer) * 34;
          const rg = ctx.createRadialGradient(cx, cy, 20, cx, cy, 230);
          const lit = this.lightningFlash > 0.25 ? 1 : 0;
          rg.addColorStop(0, lit ? 'rgba(150,180,255,0.62)' : `rgba(22,30,52,${alpha})`);
          rg.addColorStop(0.55, lit ? 'rgba(90,120,210,0.32)' : `rgba(16,22,42,${alpha * 0.8})`);
          rg.addColorStop(1, 'rgba(10,14,30,0)');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.ellipse(cx, cy, 240, 92 + layer * 14, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      return;
    }
    if (w === 'jet') {
      for (let i = 0; i < 6; i++) {
        const y = L.safeTop + 130 + i * 62;
        const x = ((i * 260 + t * 260) % (L.W + 520)) - 260;
        const g = ctx.createLinearGradient(x, y, x + 420, y);
        g.addColorStop(0, 'rgba(160,220,255,0)');
        g.addColorStop(0.5, 'rgba(180,230,255,0.26)');
        g.addColorStop(1, 'rgba(160,220,255,0)');
        drawRoundRect(ctx, x, y, 420, 10 + (i % 3) * 5, { radius: 8, fill: g });
      }
      return;
    }
    if (w === 'alignment') {
      for (let i = 0; i < 4; i++) {
        const x = ((i * 310 + t * 12) % (L.W + 500)) - 250;
        const y = L.safeTop + 210 + i * 56;
        const g = ctx.createLinearGradient(x, y, x + 460, y);
        g.addColorStop(0, 'rgba(200,150,255,0)');
        g.addColorStop(0.5, 'rgba(255,200,170,0.22)');
        g.addColorStop(1, 'rgba(200,150,255,0)');
        drawRoundRect(ctx, x, y, 460, 16, { radius: 8, fill: g });
      }
      return;
    }
    // clear：轻薄云带
    for (let i = 0; i < 3; i++) {
      const x = ((i * 380 + t * 10) % (L.W + 520)) - 260;
      const y = L.safeTop + 250 + i * 70;
      const g = ctx.createLinearGradient(x, y, x + 480, y);
      g.addColorStop(0, 'rgba(160,210,255,0)');
      g.addColorStop(0.5, 'rgba(170,215,255,0.12)');
      g.addColorStop(1, 'rgba(160,210,255,0)');
      drawRoundRect(ctx, x, y, 480, 14, { radius: 8, fill: g });
    }
  }

  private drawWeatherBack(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    if (w !== 'storm') return;
    // 远处雨幕（斜向暗线）
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = '#8FB8FF';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 40; i++) {
      const x = ((i * 53 + t * -120) % (L.W + 200)) + 100;
      const y = L.horizonY - ((i * 97 + t * 420) % 420);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 10, y + 40); ctx.stroke();
    }
    ctx.restore();
  }

  private drawLightning(ctx: Ctx, L: SceneLayout, t: number): void {
    if (this.lightningFlash <= 0.01) return;
    const age = t - this.boltAt;
    const a = clamp(1 - age / 0.26, 0, 1);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = 0.22 * a;
    ctx.fillStyle = '#BFD6FF';
    ctx.fillRect(0, 0, L.W, L.H);
    ctx.restore();
    const flicker = a * (0.6 + 0.4 * Math.sin(age * 70));
    ctx.save();
    ctx.shadowColor = '#9CC8FF';
    ctx.shadowBlur = 34;
    for (let bi = 0; bi < this.bolts.length; bi++) {
      const pts = this.bolts[bi];
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.strokeStyle = bi === 0 ? `rgba(235,246,255,${flicker})` : `rgba(150,200,255,${flicker * 0.8})`;
      ctx.lineWidth = bi === 0 ? 6 : 3.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  // =========================================================================
  // 海面与远景
  // =========================================================================
  private drawSea(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    const top = L.horizonY;
    const bottom = L.H;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    if (w === 'storm') { g.addColorStop(0, '#1C2C4A'); g.addColorStop(0.4, '#0E1A30'); g.addColorStop(1, '#060D1A'); }
    else if (w === 'jet') { g.addColorStop(0, '#1A5C80'); g.addColorStop(0.4, '#0E3454'); g.addColorStop(1, '#061626'); }
    else if (w === 'alignment') { g.addColorStop(0, '#4A3580'); g.addColorStop(0.35, '#221A52'); g.addColorStop(1, '#0A0A24'); }
    else { g.addColorStop(0, '#1B5E88'); g.addColorStop(0.35, '#0E3A5E'); g.addColorStop(1, '#061A2E'); }
    ctx.fillStyle = g;
    ctx.fillRect(0, top, L.W, bottom - top);
    // 海平线辉光
    const hg = ctx.createLinearGradient(0, top - 26, 0, top + 70);
    hg.addColorStop(0, 'rgba(120,220,255,0)');
    hg.addColorStop(0.32, w === 'alignment' ? 'rgba(255,200,150,0.5)' : w === 'storm' ? 'rgba(120,160,230,0.28)' : 'rgba(130,225,255,0.5)');
    hg.addColorStop(1, 'rgba(120,220,255,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, top - 26, L.W, 96);
    drawLine(ctx, 0, top, L.W, top, w === 'alignment' ? 'rgba(255,220,170,0.6)' : 'rgba(160,230,255,0.55)', 2);

    // 海面网格透视线（蓝图风）
    ctx.save();
    ctx.strokeStyle = hexA(CY, w === 'storm' ? 0.08 : 0.13);
    ctx.lineWidth = 1.2;
    const vx = L.W * 0.5;
    for (let i = -10; i <= 10; i++) {
      const bx = vx + i * 130;
      ctx.beginPath(); ctx.moveTo(vx + i * 22, top); ctx.lineTo(bx, bottom); ctx.stroke();
    }
    for (let i = 1; i <= 6; i++) {
      const yy = top + Math.pow(i / 6, 1.9) * (bottom - top);
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(L.W, yy); ctx.stroke();
    }
    ctx.restore();

    // 波光横向短划
    for (let i = 0; i < 30; i++) {
      const yy = top + 14 + Math.pow(i / 30, 1.5) * (bottom - top - 20);
      const sp = 8 + (i % 5) * 4;
      const xx = ((i * 137 + t * sp * 3) % (L.W + 160)) - 80;
      const len = 26 + (i % 4) * 22;
      const a = 0.12 + 0.12 * Math.sin(t * 1.3 + i * 1.7);
      if (a <= 0) continue;
      drawLine(ctx, xx, yy, xx + len, yy, w === 'alignment' ? `rgba(255,214,170,${a})` : `rgba(170,232,255,${a})`, 2.4);
    }
    // 起伏波线
    for (let r = 0; r < 3; r++) {
      const yy = top + 46 + r * 64;
      ctx.save();
      ctx.beginPath();
      for (let x = 0; x <= L.W; x += 24) {
        const y = yy + Math.sin(x * 0.012 + t * (1.1 + r * 0.3) + r) * (5 + r * 2);
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = hexA('#8FD8FF', 0.16 - r * 0.03);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFarSkyline(ctx: Ctx, L: SceneLayout, t: number): void {
    // 远处海上城市/发射场剪影
    ctx.save();
    ctx.globalAlpha = 0.75;
    const base = L.horizonY + 2;
    const seed = 77;
    let s = seed;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 26; i++) {
      const x = i * 44 - 10;
      const w = 20 + rnd() * 22;
      const h = 10 + rnd() * 34;
      ctx.fillStyle = 'rgba(9,24,44,0.9)';
      ctx.fillRect(x, base - h, w, h);
      ctx.strokeStyle = 'rgba(71,209,255,0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, base - h, w, h);
      if (rnd() > 0.5) {
        ctx.fillStyle = rnd() > 0.4 ? 'rgba(255,200,120,0.75)' : 'rgba(120,225,255,0.7)';
        ctx.fillRect(x + w * 0.4, base - h + 4, 3, 3);
      }
    }
    // 远处测控天线
    drawLine(ctx, 760, base, 760, base - 46, 'rgba(120,200,240,0.45)', 2);
    drawArc(ctx, 760, base - 46, 18, Math.PI * 1.1 + Math.sin(t * 0.6) * 0.3, Math.PI * 1.9 + Math.sin(t * 0.6) * 0.3, 'rgba(160,230,255,0.6)', 2.4);
    ctx.restore();
  }

  private drawOffshore(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number): void {
    const state = sim.state;
    // ---- ASDS 海上回收船 ----
    const built = state.facilities.asds.built;
    const ax = L.asds.cx;
    const ay = L.asds.y + Math.sin(t * 1.1) * 3;
    const aw = L.asds.w;
    if (built) {
      const tier = this.facilityTier(state, 'asds');
      // 船体
      poly(ctx, [[ax - aw * 0.52, ay - 14], [ax + aw * 0.52, ay - 14], [ax + aw * 0.42, ay + 16], [ax - aw * 0.42, ay + 16]], 'rgba(16,40,66,0.96)', CY, 2.4);
      drawLine(ctx, ax - aw * 0.44, ay - 6, ax + aw * 0.44, ay - 6, hexA(AM, 0.8), 2);
      // 甲板靶心
      ellipse(ctx, ax, ay - 16, 30, 8, 'rgba(60,227,154,0.16)', hexA(GR, 0.9), 2.4);
      ellipse(ctx, ax, ay - 16, 16, 4.4, undefined, hexA(GR, 0.9), 2);
      drawLine(ctx, ax - 30, ay - 16, ax + 30, ay - 16, hexA(GR, 0.7), 1.6);
      drawLine(ctx, ax, ay - 20, ax, ay - 12, hexA(GR, 0.7), 1.6);
      // 船首塔/灯
      drawLine(ctx, ax - aw * 0.34, ay - 14, ax - aw * 0.34, ay - 50, hexA(CY, 0.9), 2.4);
      drawCircle(ctx, ax - aw * 0.34, ay - 52, 4 + Math.sin(t * 4) * 1.2, '#FFE7A8');
      if (tier >= 1) {
        drawLine(ctx, ax + aw * 0.34, ay - 14, ax + aw * 0.34, ay - 42, hexA(CY, 0.8), 2);
        drawCircle(ctx, ax + aw * 0.34, ay - 44, 3, AM);
      }
      // 海面波纹
      const rg = 0.3 + 0.12 * Math.sin(t * 2.1);
      ellipse(ctx, ax, ay + 18, aw * 0.62 + rg * 14, 10 + rg * 4, undefined, hexA('#9FE8FF', 0.34), 1.8);
      ellipse(ctx, ax, ay + 22, aw * 0.8 + rg * 22, 13 + rg * 5, undefined, hexA('#9FE8FF', 0.16), 1.4);
      // 回收进度（翻新）
      if (state.pipeline.refurbQueue.length > 0) {
        const item = state.pipeline.refurbQueue[0];
        const ratio = clamp(item.progressSec / Math.max(0.01, item.neededSec), 0, 1);
        drawRoundRect(ctx, ax - 44, ay - 86, 88, 10, { radius: 5, fill: 'rgba(6,18,32,0.9)', stroke: hexA(CY, 0.4), lw: 1.4 });
        drawRoundRect(ctx, ax - 42, ay - 84, Math.max(2, 84 * ratio), 6, { radius: 3, fill: GR });
      }
    } else {
      // 未建：虚线蓝图驳船
      const pulse = 0.45 + 0.25 * Math.sin(t * 2.2);
      poly(ctx, [[ax - aw * 0.5, ay - 10], [ax + aw * 0.5, ay - 10], [ax + aw * 0.4, ay + 14], [ax - aw * 0.4, ay + 14]], hexA(CY, 0.05), hexA(CY, 0.4 + pulse * 0.2), 2, [8, 8]);
      drawLine(ctx, ax - aw * 0.3, ay - 10, ax - aw * 0.3, ay - 40, hexA(CY, 0.4), 2, [6, 6]);
      drawLine(ctx, ax - aw * 0.5, ay - 10, ax + aw * 0.5, ay - 10, hexA(CY, 0.3), 1.6, [8, 8]);
    }

    // ---- 2 号深海发射平台 ----
    const p2built = state.facilities.pad2_deep.built;
    const px = L.pad2.cx;
    const py = L.pad2.y + Math.sin(t * 0.9 + 1.2) * 2;
    const pw = L.pad2.w;
    if (p2built) {
      // 三腿半潜平台
      for (const dx of [-0.38, 0, 0.38]) drawLine(ctx, px + pw * dx, py - 6, px + pw * dx, py + 30, hexA(CY, 0.75), 3);
      poly(ctx, [[px - pw * 0.5, py - 16], [px + pw * 0.5, py - 16], [px + pw * 0.42, py - 4], [px - pw * 0.42, py - 4]], 'rgba(14,38,64,0.96)', CY, 2.2);
      drawLine(ctx, px - 10, py - 16, px - 10, py - 62, hexA(CY, 0.9), 3);
      drawLine(ctx, px + 6, py - 16, px + 6, py - 50, hexA(CY, 0.7), 2.4);
      drawLine(ctx, px - 10, py - 62, px - 26, py - 56, AM, 2.4);
      drawLine(ctx, px - 10, py - 44, px + 12, py - 40, AM, 2);
      drawCircle(ctx, px - 10, py - 66, 3.5 + Math.sin(t * 5) * 1, '#FFE7A8');
      ellipse(ctx, px, py + 30, pw * 0.6, 8, undefined, hexA('#9FE8FF', 0.28), 1.6);
    } else {
      const pulse = 0.4 + 0.22 * Math.sin(t * 2.0 + 1);
      poly(ctx, [[px - pw * 0.48, py - 14], [px + pw * 0.48, py - 14], [px + pw * 0.4, py - 4], [px - pw * 0.4, py - 4]], hexA(CY, 0.05), hexA(CY, 0.35 + pulse * 0.2), 2, [7, 7]);
      drawLine(ctx, px - pw * 0.3, py - 14, px - pw * 0.3, py - 52, hexA(CY, 0.38), 2, [6, 6]);
      drawLine(ctx, px + pw * 0.3, py - 14, px + pw * 0.3, py - 44, hexA(CY, 0.38), 2, [6, 6]);
      drawLine(ctx, px - pw * 0.36, py - 52, px + pw * 0.36, py - 52, hexA(CY, 0.38), 2, [6, 6]);
    }
    void s;
  }

  private drawPlatform(ctx: Ctx, L: SceneLayout, t: number, w: WeatherId): void {
    const gy = L.groundY;
    const bottom = L.H;
    // 平台顶面
    const g = ctx.createLinearGradient(0, gy, 0, bottom);
    g.addColorStop(0, '#0E2844');
    g.addColorStop(0.35, '#0A1C32');
    g.addColorStop(1, '#061120');
    ctx.fillStyle = g;
    ctx.fillRect(0, gy, L.W, bottom - gy);
    // 顶面透视网格
    ctx.save();
    ctx.strokeStyle = hexA(CY, w === 'storm' ? 0.1 : 0.16);
    ctx.lineWidth = 1.2;
    const vx = L.W * 0.5;
    for (let i = -12; i <= 12; i++) {
      ctx.beginPath(); ctx.moveTo(vx + i * 40, gy); ctx.lineTo(vx + i * 110, bottom); ctx.stroke();
    }
    for (let i = 1; i <= 7; i++) {
      const yy = gy + Math.pow(i / 7, 1.7) * (bottom - gy);
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(L.W, yy); ctx.stroke();
    }
    ctx.restore();
    // 平台顶缘发光
    glow(ctx, hexA(CY, 0.7), 16, () => drawLine(ctx, 0, gy, L.W, gy, hexA(CY, 0.85), 3));
    // 平台边缘灯带
    for (let i = 0; i < 18; i++) {
      const x = 30 + i * 60;
      const on = (Math.floor(t * 2 + i) % 3) !== 0;
      drawCircle(ctx, x, gy + 10, 2.6, on ? (i % 4 === 0 ? AM : '#8FE7FF') : 'rgba(80,130,170,0.4)');
    }
    // 顶缘下方刻度
    for (let i = 0; i < 54; i++) {
      const x = i * 20 + 6;
      drawLine(ctx, x, gy + 4, x, gy + (i % 5 === 0 ? 16 : 10), hexA(CY, 0.3), 1.2);
    }
  }

  private facilityTier(state: GameSimulation['state'], id: FacilityId): number {
    const tracks = state.facilities[id].tracks;
    let max = 0;
    for (const tr of FACILITIES[id].tracks) max = Math.max(max, tracks[tr.id] ?? 0);
    if (max >= 30) return 3;
    if (max >= 15) return 2;
    if (max >= 5) return 1;
    return 0;
  }

  private animPop(id: FacilityId): { scan: number; up: number } {
    const t = this.time;
    let scan = 0;
    if (this.buildAnim && this.buildAnim.id === id) {
      const dt = t - this.buildAnim.t0;
      if (dt >= 0 && dt < 1.4) scan = dt / 1.4;
    }
    let up = 0;
    if (this.upgradeAnim && (this.upgradeAnim.id === id || this.upgradeAnim.id === null)) {
      const dt = t - this.upgradeAnim.t0;
      if (dt >= 0 && dt < 0.9) up = dt / 0.9;
    }
    return { scan, up };
  }

  /** 未建蓝图：虚线轮廓 + 扫描线 + 角标。 */
  private drawBlueprint(ctx: Ctx, bb: BuildingBox, t: number, label: string): void {
    const x = bb.x;
    const y = bb.top;
    const w = bb.w;
    const h = bb.h;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    // 淡填充
    drawRoundRect(ctx, x, y, w, h, { radius: 8, fill: 'rgba(10,34,58,0.35)', stroke: hexA(CY, 0.38 + pulse * 0.18), lw: 2.2, dash: [10, 8] });
    // 扫描线
    const sy = y + ((t * 46) % Math.max(1, h));
    const sg = ctx.createLinearGradient(0, sy - 14, 0, sy + 14);
    sg.addColorStop(0, 'rgba(71,209,255,0)');
    sg.addColorStop(0.5, 'rgba(71,209,255,0.22)');
    sg.addColorStop(1, 'rgba(71,209,255,0)');
    ctx.save();
    ctx.fillStyle = sg;
    ctx.fillRect(x + 2, sy - 14, w - 4, 28);
    ctx.restore();
    drawLine(ctx, x + 4, sy, x + w - 4, sy, hexA(CY, 0.55), 1.6);
    // 角标
    const c = 16;
    for (const [px, py, sx, sy2] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as Array<[number, number, number, number]>) {
      drawLine(ctx, px, py, px + sx * c, py, AM, 2.6);
      drawLine(ctx, px, py, px, py + sy2 * c, AM, 2.6);
    }
    // 中心加号
    const cx = x + w / 2;
    const cy = y + h / 2;
    drawLine(ctx, cx - 14, cy, cx + 14, cy, hexA(CY, 0.5), 2);
    drawLine(ctx, cx, cy - 14, cx, cy + 14, hexA(CY, 0.5), 2);
    void label;
  }

  // =========================================================================
  // 建筑：总装楼 VAB
  // =========================================================================
  private drawVab(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number): void {
    const bb = L.b.vab;
    const built = sim.state.facilities.vab.built;
    if (!built) { this.drawBlueprint(ctx, bb, t, '总装楼'); return; }
    const tier = this.facilityTier(sim.state, 'vab');
    const { x, w, bottom } = bb;
    const h = bb.h;
    const top = bottom - h;
    const pop = this.animPop('vab');
    // 主楼体（带斜屋顶）
    const roofH = h * 0.16;
    const bodyG = ctx.createLinearGradient(0, top, 0, bottom);
    bodyG.addColorStop(0, 'rgba(22,58,92,0.96)');
    bodyG.addColorStop(0.55, 'rgba(12,36,62,0.96)');
    bodyG.addColorStop(1, 'rgba(8,22,40,0.98)');
    glow(ctx, hexA(CY, 0.55), 12, () => {
      poly(ctx, [[x, bottom], [x, top + roofH], [x + w * 0.5, top], [x + w, top + roofH], [x + w, bottom]], bodyG, hexA(CY, 0.95), 3);
    });
    // 屋顶桁架
    for (let i = 0; i < 5; i++) {
      const lx = x + (i + 0.5) * (w / 5);
      drawLine(ctx, lx, top + roofH - 4, lx, top + 8 + Math.abs(i - 2) * 4, hexA(CY, 0.3), 1.6);
    }
    drawLine(ctx, x + 10, top + roofH, x + w - 10, top + roofH, hexA(CY, 0.55), 2.2);
    // 顶部吊车轨道 + 小车
    drawLine(ctx, x + 8, top + roofH * 0.45, x + w - 8, top + roofH * 0.45, hexA(AM, 0.65), 2.4);
    const craneX = x + w * (0.5 + 0.32 * Math.sin(t * 0.7));
    drawRoundRect(ctx, craneX - 12, top + roofH * 0.45 - 6, 24, 12, { radius: 3, fill: AM, stroke: '#FFE9B8', lw: 1.4 });
    // 吊索 + 悬挂箭体舱段（升降）
    const lift = 10 + 8 * Math.sin(t * 0.9);
    const hookY = top + roofH * 0.45 + 6 + lift;
    drawLine(ctx, craneX, top + roofH * 0.45 + 6, craneX, hookY, hexA(AM, 0.8), 2);
    drawRoundRect(ctx, craneX - 9, hookY, 18, 30, { radius: 6, fill: 'rgba(180,225,255,0.9)', stroke: '#FFFFFF', lw: 1.6 });
    // 三扇大门
    const doorW = w * 0.24;
    const doorH = h * 0.56;
    for (let i = 0; i < 3; i++) {
      const dx = x + w * 0.08 + i * (w * 0.3);
      const dh = i === 1 ? doorH : doorH * 0.82;
      const dy = bottom - dh;
      drawRoundRect(ctx, dx, dy, doorW, dh, { radius: 10, fill: i === 1 ? 'rgba(255,196,110,0.22)' : 'rgba(10,30,52,0.9)', stroke: hexA(i === 1 ? AM : CY, 0.8), lw: 2.2 });
      // 门内箭体剪影
      drawRoundRect(ctx, dx + doorW * 0.36, dy + dh * 0.25, doorW * 0.28, dh * 0.75, { radius: 8, fill: i === 1 ? 'rgba(255,236,200,0.65)' : 'rgba(120,190,230,0.3)' });
      if (i === 1) {
        const rg = ctx.createLinearGradient(0, bottom, 0, dy);
        rg.addColorStop(0, 'rgba(255,200,110,0.42)');
        rg.addColorStop(1, 'rgba(255,200,110,0)');
        ctx.save(); ctx.globalAlpha = 0.6 + 0.2 * Math.sin(t * 2); ctx.fillStyle = rg; ctx.fillRect(dx + 4, dy + dh * 0.2, doorW - 8, dh * 0.8); ctx.restore();
      }
    }
    // 横向窗带
    for (let i = 0; i < 8; i++) {
      const wx = x + 16 + i * ((w - 32) / 8);
      const lit = ((Math.floor(t * 1.4 + i * 0.7) + i) % 4) !== 0;
      drawRoundRect(ctx, wx, top + roofH + 16, (w - 32) / 8 - 6, 10, { radius: 3, fill: lit ? hexA(CY, 0.85) : hexA(CY, 0.22) });
    }
    // 侧边标识
    drawText(ctx, 'VAB', x + w - 16, top + roofH + 52, { size: 22, weight: 800, color: hexA(CY, 0.75), align: 'right', mono: true });
    // 阶数增强
    if (tier >= 1) {
      drawLine(ctx, x + 12, bottom - 6, x + 12, top + roofH - 30, hexA(AM, 0.8), 3);
      drawCircle(ctx, x + 12, top + roofH - 32, 4 + Math.sin(t * 4) * 1.2, '#FFD36E');
    }
    if (tier >= 2) {
      drawRoundRect(ctx, x + w * 0.16, top + 2, w * 0.3, roofH * 0.5, { radius: 4, fill: 'rgba(71,209,255,0.25)', stroke: hexA(CY, 0.8), lw: 1.8 });
      drawLine(ctx, x + w * 0.3, top + 2, x + w * 0.3, top - 26, hexA(CY, 0.8), 2);
      drawCircle(ctx, x + w * 0.3, top - 28, 4, AM);
    }
    if (tier >= 3) {
      // 发光冠与外部桁架
      for (let i = 0; i < 3; i++) {
        const dx = x + w * (0.62 + i * 0.1);
        drawLine(ctx, dx, top + roofH, dx, top + roofH - 18 - i * 6, hexA(GR, 0.8), 2.4);
        drawCircle(ctx, dx, top + roofH - 20 - i * 6, 3.4, GR);
      }
      drawArc(ctx, x + w * 0.5, top + roofH * 0.9, w * 0.42, Math.PI * 1.05, Math.PI * 1.95, hexA(GR, 0.35), 3);
      // 外侧钢支撑
      for (let i = 0; i < 3; i++) {
        drawLine(ctx, x - 6, bottom - i * 50, x + 14, bottom - i * 50 - 30, hexA(CY, 0.5), 2);
      }
    }
    // 升级能量波纹
    if (pop.up > 0) {
      const r = 30 + pop.up * (w * 0.8);
      ctx.save(); ctx.globalAlpha = (1 - pop.up) * 0.8;
      ellipse(ctx, bb.cx, bb.bottom - h * 0.4, r, r * 0.42, undefined, GR, 4);
      ctx.restore();
    }
    if (pop.scan > 0) this.drawScan(ctx, bb, pop.scan, AM);
    void s;
  }

  private drawScan(ctx: Ctx, bb: BuildingBox, p: number, color: string): void {
    const y = bb.top + bb.h * clamp(p, 0, 1);
    const g = ctx.createLinearGradient(0, y - 40, 0, y + 10);
    g.addColorStop(0, 'rgba(255,214,120,0)');
    g.addColorStop(1, hexA(color, 0.5));
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(bb.x, y - 40, bb.w, 50);
    ctx.restore();
    drawLine(ctx, bb.x, y, bb.x + bb.w, y, '#FFF1CF', 3.2);
    ctx.save();
    ctx.globalAlpha = 1 - p;
    for (let i = 0; i < 10; i++) {
      const px = bb.x + ((i * 97 + p * 240) % bb.w);
      const py = bb.top + ((i * 53 + p * 130) % bb.h);
      drawCircle(ctx, px, py, 2.4, '#FFE9B8');
    }
    ctx.restore();
  }

  // =========================================================================
  // 建筑：制造厂
  // =========================================================================
  private drawFactory(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number): void {
    const bb = L.b.factory;
    const built = sim.state.facilities.factory.built;
    if (!built) { this.drawBlueprint(ctx, bb, t, '制造厂'); return; }
    const tier = this.facilityTier(sim.state, 'factory');
    const { x, w, bottom } = bb;
    const h = bb.h;
    const bodyH = h * 0.72;
    const top = bottom - bodyH;
    const pop = this.animPop('factory');
    // 锯齿屋顶（三跨）
    const g = ctx.createLinearGradient(0, top - h * 0.28, 0, bottom);
    g.addColorStop(0, 'rgba(24,62,98,0.96)');
    g.addColorStop(0.6, 'rgba(12,36,62,0.96)');
    g.addColorStop(1, 'rgba(8,22,40,0.98)');
    const teeth = 3;
    const tw = w / teeth;
    const roofRise = h * 0.26;
    const pts: Array<[number, number]> = [[x, bottom], [x, top]];
    for (let i = 0; i < teeth; i++) {
      pts.push([x + i * tw + tw * 0.02, top - roofRise]);
      pts.push([x + (i + 1) * tw, top]);
    }
    pts.push([x + w, bottom]);
    glow(ctx, hexA(CY, 0.5), 12, () => poly(ctx, pts, g, hexA(CY, 0.95), 3));
    // 屋顶玻璃天窗
    for (let i = 0; i < teeth; i++) {
      const gx = x + i * tw;
      for (let k = 0; k < 4; k++) {
        const f = (k + 0.5) / 4;
        const lx = gx + tw * 0.02 + (tw * 0.98) * f * 0.9;
        const ly = top - roofRise * (1 - f);
        drawLine(ctx, lx, ly + 6, lx + 6, ly + 14, hexA('#BFF0FF', 0.55), 2.4);
      }
    }
    // 烟囱（右侧两根）
    const chimneys = [[x + w * 0.68, h * 0.3], [x + w * 0.8, h * 0.38]];
    for (let i = 0; i < chimneys.length; i++) {
      const [cx, ch] = chimneys[i];
      drawRoundRect(ctx, cx - 8, top - ch, 16, ch + 6, { radius: 4, fill: 'rgba(18,48,78,0.98)', stroke: hexA(CY, 0.85), lw: 2.2 });
      drawLine(ctx, cx - 8, top - ch + 8, cx + 8, top - ch + 8, hexA(AM, 0.8), 2.4);
    }
    // 横向窗带（流水灯）
    for (let i = 0; i < 9; i++) {
      const wx = x + 12 + i * ((w - 24) / 9);
      const lit = (Math.floor(t * 3) + i) % 3 !== 0;
      drawRoundRect(ctx, wx, top + bodyH * 0.28, (w - 24) / 9 - 5, 12, { radius: 3, fill: lit ? hexA(i % 3 === 0 ? AM : CY, 0.86) : hexA(CY, 0.2) });
    }
    // 厂房大门
    drawRoundRect(ctx, x + w * 0.1, bottom - bodyH * 0.52, w * 0.24, bodyH * 0.52, { radius: 6, fill: 'rgba(255,190,100,0.16)', stroke: hexA(AM, 0.75), lw: 2 });
    // 机械臂（厂房前焊接）
    const armBaseX = x + w * 0.56;
    const armBaseY = bottom - bodyH * 0.12;
    const swing = Math.sin(t * 2.4) * 0.5;
    const elbowX = armBaseX + 26 * Math.cos(-0.9 + swing);
    const elbowY = armBaseY - 46 * Math.sin(0.9 - swing * 0.4);
    const tipX = elbowX + 30 * Math.cos(0.3 + swing * 1.2);
    const tipY = elbowY - 28 * Math.sin(0.9 + swing * 0.4);
    drawLine(ctx, armBaseX, armBaseY, elbowX, elbowY, AM, 6);
    drawLine(ctx, elbowX, elbowY, tipX, tipY, '#FFD98A', 4.6);
    drawCircle(ctx, armBaseX, armBaseY, 7, '#0C2238', AM, 2.4);
    drawCircle(ctx, elbowX, elbowY, 5.4, '#0C2238', AM, 2.4);
    const weld = 0.5 + 0.5 * Math.sin(t * 22);
    drawCircle(ctx, tipX, tipY, 3 + weld * 4, '#FFFFFF');
    ctx.save();
    ctx.globalAlpha = 0.45 + weld * 0.4;
    drawCircle(ctx, tipX, tipY, 10 + weld * 10, undefined, AM, 1.8);
    ctx.restore();
    // 传送带出口（右侧）
    const beltY = bottom - bodyH * 0.32;
    drawLine(ctx, x + w, beltY, x + w + 18, beltY, hexA(CY, 0.8), 3);
    for (let i = 0; i < 3; i++) {
      const bx = x + w + 4 + ((t * 34 + i * 14) % 22);
      drawRoundRect(ctx, bx, beltY - 9, 8, 8, { radius: 2, fill: hexA('#BFF0FF', 0.9) });
    }
    // 阶数增强
    if (tier >= 1) {
      drawLine(ctx, x + 10, top + 4, x + 10, top - 22, hexA(AM, 0.8), 2.4);
      drawCircle(ctx, x + 10, top - 24, 3.6, '#FFD36E');
    }
    if (tier >= 2) {
      for (let i = 0; i < 3; i++) {
        drawLine(ctx, x + w * (0.18 + i * 0.28), bottom, x + w * (0.22 + i * 0.28), bottom - bodyH * 0.9, hexA(CY, 0.28), 2);
      }
      drawRoundRect(ctx, x + w * 0.86, bottom - bodyH * 0.6, w * 0.1, bodyH * 0.6, { radius: 4, fill: 'rgba(20,52,84,0.9)', stroke: hexA(GR, 0.7), lw: 2 });
    }
    if (tier >= 3) {
      drawArc(ctx, x + w * 0.5, bottom - bodyH * 0.5, w * 0.4, Math.PI * 1.12, Math.PI * 1.88, hexA(GR, 0.45), 3);
      for (let i = 0; i < 4; i++) drawCircle(ctx, x + w * (0.2 + i * 0.2), bottom - bodyH * 0.5 - w * 0.4 * Math.sin(Math.PI * (0.12 + i * 0.253)), 3, GR);
    }
    if (pop.up > 0) {
      const r = 24 + pop.up * w * 0.75;
      ctx.save(); ctx.globalAlpha = (1 - pop.up) * 0.8;
      ellipse(ctx, bb.cx, bb.bottom - h * 0.35, r, r * 0.4, undefined, GR, 4);
      ctx.restore();
    }
    if (pop.scan > 0) this.drawScan(ctx, bb, pop.scan, AM);
    void s;
  }

  // =========================================================================
  // 建筑：转运站 + 轨道转运车
  // =========================================================================
  private drawTransport(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number): void {
    const bb = L.b.transport;
    const built = sim.state.facilities.transport.built;
    if (!built) { this.drawBlueprint(ctx, bb, t, '转运站'); return; }
    const tier = this.facilityTier(sim.state, 'transport');
    const { x, w, bottom } = bb;
    const h = bb.h;
    const top = bottom - h;
    const pop = this.animPop('transport');
    // 转运塔架
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, 'rgba(22,58,92,0.96)');
    g.addColorStop(1, 'rgba(8,22,40,0.98)');
    glow(ctx, hexA(CY, 0.5), 10, () => {
      poly(ctx, [[x + w * 0.18, bottom], [x + w * 0.24, top], [x + w * 0.76, top], [x + w * 0.82, bottom]], g, hexA(CY, 0.95), 2.8);
    });
    // 桁架交叉线
    for (let i = 0; i < 4; i++) {
      const y0 = top + (h / 4) * i;
      const y1 = y0 + h / 4;
      const xl0 = x + w * (0.24 - 0.06 * (i / 4));
      const xr0 = x + w * (0.76 + 0.06 * (i / 4));
      drawLine(ctx, xl0, y0, xr0, y1, hexA(CY, 0.36), 1.8);
      drawLine(ctx, xr0, y0, xl0, y1, hexA(CY, 0.36), 1.8);
      drawLine(ctx, xl0, y0, xr0, y0, hexA(CY, 0.5), 2);
    }
    // 顶部信号灯 + 吊臂
    drawCircle(ctx, x + w * 0.5, top - 10, 5 + Math.sin(t * 5) * 1.4, '#FFE7A8');
    drawLine(ctx, x + w * 0.5, top, x + w * 0.5, top - 10, hexA(AM, 0.9), 2.4);
    drawLine(ctx, x + w * 0.5, top + 12, x + w * 0.94, top + 4, hexA(AM, 0.9), 3.4);
    drawLine(ctx, x + w * 0.94, top + 4, x + w * 0.94, top + 22, hexA(AM, 0.8), 1.8);
    // 转运车（沿平台轨道往返）
    const active = sim.state.pipeline.transportInTransit > 0 || sim.state.pipeline.transportBuffer > 0.05;
    const span = 360;
    const phase = active ? ((t * 0.34) % 1) : 0.5 + 0.08 * Math.sin(t * 0.8);
    const tri = phase < 0.5 ? phase * 2 : 2 - phase * 2;
    const cartX = 250 + tri * span;
    const cartY = bottom + 2;
    // 轨道
    drawLine(ctx, 248, cartY + 4, 248 + span, cartY + 4, hexA(CY, 0.55), 2.6);
    drawLine(ctx, 248, cartY + 10, 248 + span, cartY + 10, hexA(CY, 0.3), 2);
    for (let i = 0; i <= 18; i++) drawLine(ctx, 252 + i * 20, cartY + 3, 252 + i * 20, cartY + 11, hexA(CY, 0.3), 1.6);
    // 小车
    const bob = Math.sin(t * 9) * (active ? 1.2 : 0);
    drawRoundRect(ctx, cartX - 26, cartY - 12 + bob, 52, 12, { radius: 4, fill: '#1C4E78', stroke: hexA(CY, 0.95), lw: 2 });
    drawCircle(ctx, cartX - 16, cartY + 2 + bob, 5, '#0B1E34', AM, 2);
    drawCircle(ctx, cartX + 16, cartY + 2 + bob, 5, '#0B1E34', AM, 2);
    // 车载箭体部件
    drawRoundRect(ctx, cartX - 9, cartY - 44 + bob, 18, 32, { radius: 8, fill: 'rgba(200,235,255,0.92)', stroke: '#FFFFFF', lw: 1.6 });
    drawLine(ctx, cartX - 9, cartY - 26 + bob, cartX + 9, cartY - 26 + bob, hexA(AM, 0.9), 2);
    // 车头灯
    drawCircle(ctx, cartX + 28, cartY - 6 + bob, 3, '#FFE7A8');
    if (tier >= 1) {
      drawRoundRect(ctx, x + w * 0.08, bottom - 26, w * 0.16, 26, { radius: 4, fill: 'rgba(16,44,72,0.95)', stroke: hexA(CY, 0.7), lw: 1.8 });
    }
    if (tier >= 2) {
      drawLine(ctx, x + w * 0.76, bottom - 20, x + w * 0.76, bottom - 60, hexA(GR, 0.75), 2.4);
      drawCircle(ctx, x + w * 0.76, bottom - 62, 3.6, GR);
    }
    if (tier >= 3) {
      drawArc(ctx, x + w * 0.5, top + 6, 22, Math.PI * 1.1, Math.PI * 1.9, hexA(GR, 0.8), 3);
    }
    if (pop.up > 0) {
      const r = 18 + pop.up * 90;
      ctx.save(); ctx.globalAlpha = (1 - pop.up) * 0.8;
      ellipse(ctx, bb.cx, bb.bottom - h * 0.4, r, r * 0.5, undefined, GR, 3.4);
      ctx.restore();
    }
    if (pop.scan > 0) this.drawScan(ctx, bb, pop.scan, AM);
    void s;
  }

  // =========================================================================
  // 建筑：低温加注塔
  // =========================================================================
  private drawCryo(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number): void {
    const bb = L.b.cryo;
    const built = sim.state.facilities.cryo.built;
    if (!built) { this.drawBlueprint(ctx, bb, t, '加注塔'); return; }
    const tier = this.facilityTier(sim.state, 'cryo');
    const { x, w, bottom } = bb;
    const h = bb.h;
    const top = bottom - h;
    const pop = this.animPop('cryo');
    const cx = bb.cx;
    const flowing = sim.state.pipeline.propellant < s.cryoFuelCap - 0.5 || sim.state.pipeline.pads.pad1.rocketOnPad;
    // 球形储罐（底部）
    const sphereR = w * 0.42;
    const sy = bottom - sphereR - 6;
    const sg = ctx.createRadialGradient(cx - sphereR * 0.35, sy - sphereR * 0.35, 4, cx, sy, sphereR);
    sg.addColorStop(0, 'rgba(120,200,245,0.9)');
    sg.addColorStop(0.55, 'rgba(30,86,134,0.95)');
    sg.addColorStop(1, 'rgba(10,32,56,0.98)');
    glow(ctx, hexA(CY, 0.5), 12, () => drawCircle(ctx, cx, sy, sphereR, sg, hexA(CY, 0.95), 2.8));
    // 球罐赤道线
    ellipse(ctx, cx, sy, sphereR, sphereR * 0.28, undefined, hexA(CY, 0.5), 1.8);
    drawLine(ctx, cx - sphereR * 0.7, sy, cx + sphereR * 0.7, sy, hexA(CY, 0.4), 1.6);
    // 支架
    for (const dx of [-0.6, 0.6]) drawLine(ctx, cx + sphereR * dx, sy + sphereR * 0.6, cx + sphereR * dx * 1.1, bottom, hexA(CY, 0.8), 3);
    // 塔身（细高）
    const towerW = w * 0.2;
    const towerG = ctx.createLinearGradient(cx - towerW / 2, 0, cx + towerW / 2, 0);
    towerG.addColorStop(0, 'rgba(18,52,86,0.96)');
    towerG.addColorStop(0.5, 'rgba(34,86,128,0.96)');
    towerG.addColorStop(1, 'rgba(14,40,68,0.98)');
    drawRoundRect(ctx, cx - towerW / 2, top, towerW, h - sphereR * 1.2, { radius: 5, fill: towerG, stroke: hexA(CY, 0.9), lw: 2.4 });
    // 塔身横档
    for (let i = 0; i < 6; i++) {
      const yy = top + 18 + i * ((h - sphereR * 1.6) / 6);
      drawLine(ctx, cx - towerW / 2, yy, cx + towerW / 2, yy, hexA(CY, 0.45), 1.6);
    }
    // 冷量流动光点
    for (let i = 0; i < 3; i++) {
      const f = ((t * (flowing ? 0.55 : 0.15) + i / 3) % 1);
      const yy = top + 10 + f * (h - sphereR * 1.6 - 10);
      drawCircle(ctx, cx, yy, 3.2, '#CFF3FF');
    }
    // 顶部排放口
    drawRoundRect(ctx, cx - towerW * 0.8, top - 8, towerW * 1.6, 10, { radius: 4, fill: '#1A4C78', stroke: hexA(CY, 0.9), lw: 2 });
    // 顶部蓝灯
    drawCircle(ctx, cx, top - 18, 4.4 + Math.sin(t * 5.2) * 1.4, '#9DE7FF');
    // 到发射台的加注管线
    const padX = L.rocket.cx - 30;
    const pipeY = bottom + 6;
    drawLine(ctx, cx + w * 0.42, sy + sphereR * 0.2, cx + w * 0.62, pipeY - 4, hexA(CY, 0.7), 4);
    drawLine(ctx, cx + w * 0.62, pipeY - 4, padX, pipeY - 4, hexA(CY, 0.7), 4);
    if (flowing) {
      for (let i = 0; i < 4; i++) {
        const f = (t * 0.9 + i / 4) % 1;
        const px = lerp(cx + w * 0.62, padX, f);
        drawCircle(ctx, px, pipeY - 4, 3.6, '#E6FAFF');
      }
    }
    // 阶数增强
    if (tier >= 1) {
      drawLine(ctx, cx - towerW * 0.9, top + 40, cx + towerW * 0.9, top + 40, hexA(AM, 0.8), 3);
    }
    if (tier >= 2) {
      drawCircle(ctx, cx + w * 0.34, bottom - 22, 12, 'rgba(20,60,96,0.95)', hexA(CY, 0.85), 2.2);
      drawCircle(ctx, cx + w * 0.34, bottom - 22, 5, flowing ? '#9DE7FF' : 'rgba(120,170,210,0.5)');
    }
    if (tier >= 3) {
      drawArc(ctx, cx, top + 16, 22, Math.PI * 0.1, Math.PI * 0.9, hexA(GR, 0.8), 3);
      drawCircle(ctx, cx, top - 30, 5, GR);
    }
    if (pop.up > 0) {
      const r = 20 + pop.up * 100;
      ctx.save(); ctx.globalAlpha = (1 - pop.up) * 0.8;
      ellipse(ctx, bb.cx, bb.bottom - h * 0.45, r, r * 0.45, undefined, GR, 3.6);
      ctx.restore();
    }
    if (pop.scan > 0) this.drawScan(ctx, bb, pop.scan, AM);
  }

  // =========================================================================
  // 发射台 + 塔架 + 摆臂 + 火箭
  // =========================================================================
  private drawPad(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number, w: WeatherId, activeId: RocketId): void {
    const state = sim.state;
    const pad = state.pipeline.pads.pad1;
    const R = L.rocket;
    const k = L.k;
    const padBuilt = state.facilities.pad1.built;
    const padTier = this.facilityTier(state, 'pad1');
    const pop = this.animPop('pad1');
    const cx = R.cx;
    const baseTop = L.groundY - 52 * k;
    const baseHalf = 172;
    const flight = pad.flight;

    // ---- 发射台基座 ----
    const bg = ctx.createLinearGradient(0, baseTop, 0, L.groundY + 6);
    bg.addColorStop(0, '#1B466C');
    bg.addColorStop(0.5, '#102C4A');
    bg.addColorStop(1, '#081828');
    glow(ctx, hexA(CY, 0.55), 14, () => {
      poly(ctx, [[cx - baseHalf, L.groundY + 6], [cx - baseHalf + 22, baseTop], [cx + baseHalf - 22, baseTop], [cx + baseHalf, L.groundY + 6]], bg, hexA(CY, 0.95), 3);
    });
    // 台面亮线
    drawLine(ctx, cx - baseHalf + 26, baseTop, cx + baseHalf - 26, baseTop, hexA('#BFF0FF', 0.9), 3);
    // 导流槽（梯形缺口）
    poly(ctx, [[cx - 34, L.groundY + 6], [cx - 22, baseTop + 14], [cx + 22, baseTop + 14], [cx + 34, L.groundY + 6]], 'rgba(4,10,18,0.9)', hexA(AM, 0.7), 2);
    // 基座斜撑与警示灯
    for (const dx of [-1, 1]) {
      drawLine(ctx, cx + dx * (baseHalf - 30), L.groundY + 2, cx + dx * (baseHalf - 70), baseTop + 6, hexA(CY, 0.4), 2);
      for (let i = 0; i < 4; i++) {
        const lx = cx + dx * (baseHalf - 40 - i * 34);
        drawCircle(ctx, lx, L.groundY - 4, 3, (Math.floor(t * 3 + i) % 2 === 0) ? AM : 'rgba(242,184,75,0.3)');
      }
    }
    // 阶数装饰
    if (padTier >= 1) {
      drawLine(ctx, cx - baseHalf + 30, baseTop + 18, cx + baseHalf - 30, baseTop + 18, hexA(AM, 0.5), 2);
    }
    if (padTier >= 2) {
      for (let i = 0; i < 3; i++) {
        const dx = cx + (i - 1) * 60;
        drawRoundRect(ctx, dx - 12, baseTop + 22, 24, 12, { radius: 3, fill: 'rgba(71,209,255,0.35)', stroke: hexA(CY, 0.8), lw: 1.6 });
      }
    }
    if (padTier >= 3) {
      drawArc(ctx, cx, baseTop, baseHalf - 40, Math.PI, Math.PI * 2, hexA(GR, 0.4), 3);
    }

    // ---- 勤务塔（脐带塔） ----
    const tx = R.towerX;
    const tw = R.towerW;
    const tTop = R.towerTop;
    const tBottom = baseTop;
    const towerG = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0);
    towerG.addColorStop(0, 'rgba(16,46,78,0.96)');
    towerG.addColorStop(0.5, 'rgba(32,82,124,0.96)');
    towerG.addColorStop(1, 'rgba(14,40,68,0.98)');
    glow(ctx, hexA(CY, 0.5), 10, () => drawRoundRect(ctx, tx - tw / 2, tTop, tw, tBottom - tTop, { radius: 6, fill: towerG, stroke: hexA(CY, 0.95), lw: 2.6 }));
    // 塔身桁架
    const segs = Math.max(6, Math.round((tBottom - tTop) / 44));
    for (let i = 0; i < segs; i++) {
      const y0 = tTop + ((tBottom - tTop) / segs) * i;
      const y1 = y0 + (tBottom - tTop) / segs;
      drawLine(ctx, tx - tw / 2 + 2, y0, tx + tw / 2 - 2, y1, hexA(CY, 0.38), 1.8);
      drawLine(ctx, tx + tw / 2 - 2, y0, tx - tw / 2 + 2, y1, hexA(CY, 0.38), 1.8);
      drawLine(ctx, tx - tw / 2, y0, tx + tw / 2, y0, hexA(CY, 0.5), 1.8);
    }
    // 塔顶避雷针 + 航空灯
    drawLine(ctx, tx, tTop, tx, tTop - 34 * k, hexA(CY, 0.9), 2.6);
    const blink = 0.55 + 0.45 * Math.sin(t * 4.2);
    ctx.save();
    ctx.globalAlpha = blink;
    drawCircle(ctx, tx, tTop - 36 * k, 6, '#FF6B6B', '#FFD0D0', 1.6);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.22 * blink;
    drawCircle(ctx, tx, tTop - 36 * k, 18, 'rgba(255,107,107,0.6)');
    ctx.restore();

    // ---- 双摆臂 ----
    const armColor = '#FFD36E';
    const armSpecs: Array<{ frac: number; retractBias: number }> = [{ frac: 0.72, retractBias: 0.0 }, { frac: 0.46, retractBias: 0.12 }];
    for (const arm of armSpecs) {
      const ay = R.padTopY - R.height * arm.frac;
      const retract = clamp(this.armRetract - arm.retractBias, 0, 1);
      const reach = 78 * k * (1 - retract);
      const fromX = tx + tw / 2;
      const toX = fromX + reach;
      const toY = ay - retract * 44 * k;
      // 机械臂本体
      ctx.save();
      ctx.strokeStyle = hexA(armColor, 0.95);
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.shadowColor = hexA(AM, 0.5);
      ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.moveTo(fromX, ay); ctx.lineTo(toX, toY); ctx.stroke();
      ctx.restore();
      // 关节
      drawCircle(ctx, fromX, ay, 7, '#0C2238', armColor, 2.4);
      drawCircle(ctx, toX, toY, 5, armColor);
      // 收起后的折叠臂
      if (retract > 0.3) {
        drawLine(ctx, fromX, ay, fromX + 6, ay - retract * 34 * k, hexA(armColor, 0.5), 4);
      }
    }

    // ---- 发射台周围的小型附属（防雷塔/摄像头/警示牌） ----
    drawLine(ctx, cx + baseHalf - 26, baseTop, cx + baseHalf - 26, baseTop - 70 * k, hexA(CY, 0.75), 2.4);
    drawCircle(ctx, cx + baseHalf - 26, baseTop - 72 * k, 3.6, '#FFD36E');
    drawLine(ctx, cx - baseHalf + 20, baseTop, cx - baseHalf + 20, baseTop - 48 * k, hexA(CY, 0.6), 2);

    // ---- 火箭：飞行 / 发射动画 / 待命 ----
    const rid: RocketId = (pad.rocketId ?? flight?.rocketId ?? activeId) as RocketId;
    const rocketH = R.height;
    let rocketVisible = true;
    let baseY = R.padTopY;
    let lift = 0;
    let flame = 0;
    let fade = 1;
    const holdRatio = pad.rocketOnPad ? clamp(pad.holdSec / IGNITION_HOLD_SEC, 0, 1) : 0;
    if (flight) {
      const p = clamp(flight.elapsedSec / Math.max(0.01, flight.durationSec), 0, 1.02);
      // 点火初段短暂停顿后急剧加速冲出天际
      const travel = p < 0.12 ? (p / 0.12) * 14 : 14 + Math.pow((p - 0.12) / 0.88, 2.05) * (R.padTopY - (L.safeTop - rocketH * 1.5));
      lift = travel * k;
      baseY = R.padTopY;
      flame = p < 0.9 ? 1.25 - p * 0.25 : 0.6;
      fade = p > 0.86 ? clamp((1.02 - p) / 0.16, 0, 1) : 1;
      // 长尾焰光柱（从火箭底部向下拖曳）
      const fy = baseY - lift;
      if (fade > 0.02) {
        const plumeLen = rocketH * (0.9 + 0.5 * Math.sin(t * 28));
        const pg = ctx.createLinearGradient(0, fy, 0, fy + plumeLen);
        pg.addColorStop(0, `rgba(255,246,214,${0.9 * fade})`);
        pg.addColorStop(0.25, `rgba(255,190,90,${0.75 * fade})`);
        pg.addColorStop(0.6, `rgba(255,120,60,${0.36 * fade})`);
        pg.addColorStop(1, 'rgba(255,90,40,0)');
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.moveTo(cx - 20 * k, fy - 4);
        ctx.lineTo(cx + 20 * k, fy - 4);
        ctx.lineTo(cx + 34 * k + Math.sin(t * 30) * 5, fy + plumeLen);
        ctx.lineTo(cx - 34 * k + Math.sin(t * 27) * 5, fy + plumeLen);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        // 烟柱尾迹（从发射台到火箭）
        const sg = ctx.createLinearGradient(0, fy, 0, R.padTopY + 40);
        sg.addColorStop(0, `rgba(200,225,250,${0.32 * fade})`);
        sg.addColorStop(1, 'rgba(200,225,250,0)');
        ctx.save();
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(cx - 16 * k, fy);
        ctx.lineTo(cx + 16 * k, fy);
        ctx.lineTo(cx + 44 * k, R.padTopY + 40);
        ctx.lineTo(cx - 44 * k, R.padTopY + 40);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (this.launch) {
      const p = (state.gameTimeSec - this.launch.at) / LAUNCH_ANIM_SEC;
      lift = Math.pow(Math.max(0, p), 2.2) * rocketH * 3.2;
      flame = p < 0.9 ? 1.2 : 0.6;
      fade = p > 0.9 ? clamp((1.16 - p) / 0.26, 0, 1) : 1;
      rocketVisible = p >= 0 && p <= 1.16;
    } else if (pad.rocketOnPad) {
      // 待命：holdSec>0 表示点火保持，喷出预热焰
      flame = holdRatio > 0 ? 0.22 + holdRatio * 0.5 + 0.06 * Math.sin(t * 24) : 0;
      lift = holdRatio > 0.9 ? Math.sin(t * 40) * 1.2 : 0;
    } else {
      rocketVisible = false;
    }

    if (rocketVisible && fade > 0.01) {
      ctx.save();
      ctx.globalAlpha = fade;
      // 待命时在发射台台面画一个能量底盘光
      if (!flight) {
        const rg = ctx.createRadialGradient(cx, R.padTopY, 4, cx, R.padTopY, 86 * k);
        rg.addColorStop(0, flame > 0.05 ? 'rgba(255,214,130,0.55)' : 'rgba(71,209,255,0.32)');
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.ellipse(cx, R.padTopY, 86 * k, 22 * k, 0, 0, Math.PI * 2); ctx.fill();
      }
      drawRocketArt(ctx, rid, cx, baseY, rocketH, t, { flame, lift, ghost: pad.rocketOnPad ? 0 : (flight ? 0 : 1) });
      ctx.restore();
    }

    // 点火瞬间：台面爆闪
    if (holdRatio > 0.05 && pad.rocketOnPad) {
      const fg = ctx.createRadialGradient(cx, R.padTopY, 2, cx, R.padTopY, 120 * k * holdRatio);
      fg.addColorStop(0, `rgba(255,236,190,${0.5 * holdRatio})`);
      fg.addColorStop(0.5, `rgba(255,170,80,${0.25 * holdRatio})`);
      fg.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.ellipse(cx, R.padTopY, 120 * k * holdRatio, 34 * k, 0, 0, Math.PI * 2); ctx.fill();
    }

    // 待命/整备中的进度环（极简，不写字）
    if (!flight && pad.rocketOnPad) {
      const ready = pad.prepProgress >= 1 && pad.fuelLoaded >= ROCKETS[rid].fuelNeeded - 1e-6;
      const ratio = ready ? 1 : (pad.prepProgress * 0.6 + Math.min(1, pad.fuelLoaded / ROCKETS[rid].fuelNeeded) * 0.4);
      if (!ready) {
        drawArc(ctx, cx, R.padTopY - rocketH * 0.42, 74 * k, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(ratio, 0, 1), hexA(CY, 0.85), 6);
        drawArc(ctx, cx, R.padTopY - rocketH * 0.42, 74 * k, -Math.PI / 2, -Math.PI * 1.5, 'rgba(71,209,255,0.14)', 6);
      } else if (state.launchesTotal === 0 || state.autoLaunch || pad.launchQueued) {
        // 可发射：克制的呼吸光环（无文字）
        const br = 0.5 + 0.5 * Math.sin(t * 3.2);
        ctx.save();
        ctx.globalAlpha = 0.25 + br * 0.4;
        drawArc(ctx, cx, R.padTopY - rocketH * 0.42, 82 * k + br * 8, 0, Math.PI * 2, '#FFE7A8', 5);
        ctx.restore();
        const rg = ctx.createRadialGradient(cx, R.padTopY - rocketH * 0.42, 10, cx, R.padTopY - rocketH * 0.42, 120 * k);
        rg.addColorStop(0, `rgba(255,214,120,${0.10 + br * 0.1})`);
        rg.addColorStop(1, 'rgba(255,214,120,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(cx, R.padTopY - rocketH * 0.42, 120 * k, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 事故检修：红色警示灯与倒计时环
    if (pad.maintenance) {
      const m = pad.maintenance;
      const ratio = clamp(m.remainingSec / Math.max(1, m.totalSec), 0, 1);
      const blink = 0.5 + 0.5 * Math.sin(t * 6);
      ctx.save();
      ctx.globalAlpha = 0.35 + blink * 0.5;
      drawCircle(ctx, cx, baseTop - 30, 16 + blink * 6, 'rgba(255,94,122,0.35)', RED, 3);
      ctx.restore();
      drawArc(ctx, cx, R.padTopY - rocketH * 0.42, 74 * k, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, RED, 6);
      drawText(ctx, `${Math.ceil(m.remainingSec)}s`, cx, R.padTopY - rocketH * 0.42, { size: 34 * k, weight: 800, color: '#FFD0D6', align: 'center', mono: true });
    }

    // ---- 助推器分离回落 ----
    if (this.booster) {
      const b = this.booster;
      const tau = t - b.startT;
      const f = clamp(tau / b.dur, 0, 1);
      const bx = lerp(b.fromX, b.toX, f) + Math.sin(f * Math.PI) * 34;
      const by = lerp(b.fromY, b.toY, Math.pow(f, 1.9));
      const flameB = tau < 0.5 ? 0.4 * (1 - tau / 0.5) : 0;
      ctx.save();
      if (tau > b.dur) ctx.globalAlpha = clamp(1 - (tau - b.dur) / 1.2, 0, 1);
      ctx.translate(bx, by);
      ctx.rotate(Math.sin(tau * 6) * 0.12 + f * 0.35);
      drawRocketArt(ctx, b.rocketId, 0, 0, b.height, t, { boosterOnly: true, flame: flameB });
      ctx.restore();
      // 轨迹线
      if (tau < b.dur) drawLine(ctx, bx, by, b.fromX, b.fromY, hexA(CY, 0.18), 2, [6, 10]);
    }

    // ---- 2 号深海工位（已建时显示火箭剪影） ----
    if (state.facilities.pad2_deep.built) {
      const pad2 = state.pipeline.pads.pad2;
      const f2 = pad2.flight;
      const p2y = L.pad2.y - 16;
      const h2 = 120 * k;
      if (f2) {
        const p = clamp(f2.elapsedSec / Math.max(0.01, f2.durationSec), 0, 1);
        const l2 = p < 0.12 ? (p / 0.12) * 8 : 8 + Math.pow((p - 0.12) / 0.88, 2) * (p2y - L.safeTop + h2 * 2);
        drawRocketArt(ctx, f2.rocketId, L.pad2.cx + 4, p2y, h2, t, { flame: 1.1, lift: l2 });
      } else if (pad2.rocketOnPad && pad2.rocketId) {
        drawRocketArt(ctx, pad2.rocketId, L.pad2.cx + 4, p2y, h2, t, { flame: pad2.holdSec > 0 ? 0.4 : 0 });
      }
    }

    if (pop.up > 0) {
      const r = 30 + pop.up * 180;
      ctx.save(); ctx.globalAlpha = (1 - pop.up) * 0.8;
      ellipse(ctx, cx, R.padTopY - rocketH * 0.4, r, r * 0.5, undefined, GR, 4);
      ctx.restore();
    }
    void w; void padBuilt; void s;
  }

  // =========================================================================
  // 天气前景与粒子
  // =========================================================================
  private drawWeatherFront(ctx: Ctx, L: SceneLayout, w: WeatherId, t: number): void {
    if (w === 'storm') {
      // 低空雨雾
      const g = ctx.createLinearGradient(0, L.horizonY - 60, 0, L.horizonY + 90);
      g.addColorStop(0, 'rgba(110,150,220,0)');
      g.addColorStop(0.5, 'rgba(110,150,220,0.12)');
      g.addColorStop(1, 'rgba(110,150,220,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, L.horizonY - 60, L.W, 150);
      // 偶尔的云内闪光
      const fl = Math.max(0, Math.sin(t * 0.7) - 0.985) * 60;
      if (fl > 0) { ctx.save(); ctx.globalAlpha = Math.min(0.25, fl); ctx.fillStyle = '#9CC8FF'; ctx.fillRect(0, 0, L.W, L.horizonY); ctx.restore(); }
    }
  }

  private drawParticles(ctx: Ctx, L: SceneLayout, t: number): void {
    for (const p of this.particles) {
      if (p.life < 0) continue;
      const k = clamp(1 - p.life / p.max, 0, 1);
      ctx.save();
      if (p.kind === 'rain') {
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.75;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.8;
        const nx = p.x + p.vx * 0.02;
        const ny = p.y + p.vy * 0.02;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
      } else if (p.kind === 'wind') {
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.7;
        const dir = p.vx > 0 ? 1 : -1;
        const g = ctx.createLinearGradient(p.x, p.y, p.x + dir * p.size, p.y);
        g.addColorStop(0, 'rgba(180,230,255,0)');
        g.addColorStop(0.5, p.color);
        g.addColorStop(1, 'rgba(180,230,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + dir * p.size, p.y - 4); ctx.stroke();
      } else if (p.kind === 'meteor') {
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.9;
        const tx = p.x - p.vx * 0.22;
        const ty = p.y - p.vy * 0.22;
        const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(1, 'rgba(160,220,255,0)');
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tx, ty); ctx.stroke();
      } else if (p.kind === 'smoke' || p.kind === 'mist') {
        const r = p.size * (0.6 + p.life * 1.6);
        const a = Math.sin(k * Math.PI) * (p.kind === 'mist' ? 0.75 : 0.85);
        ctx.globalAlpha = a;
        const rg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r);
        rg.addColorStop(0, p.color);
        rg.addColorStop(1, 'rgba(160,200,240,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'ripple') {
        const r = p.size + k * p.size * 3.2;
        ctx.globalAlpha = (1 - k) * 0.9;
        ellipse(ctx, p.x, p.y, r, r * 0.32, undefined, p.color, 3.4 * (1 - k * 0.5));
      } else if (p.kind === 'gold') {
        ctx.globalAlpha = Math.sin(k * Math.PI);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.3;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 2.6, 0, Math.PI * 2); ctx.fill();
      } else {
        // spark
        ctx.globalAlpha = Math.pow(1 - k, 0.7);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + (1 - k) * 0.8), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    void t;
  }

  private drawFloats(ctx: Ctx, t: number): void {
    for (const f of this.floats) {
      if (f.life < 0) continue;
      const k = f.life / f.max;
      const a = k < 0.12 ? k / 0.12 : k > 0.72 ? Math.max(0, (1 - k) / 0.28) : 1;
      const pop = k < 0.16 ? 0.7 + 0.3 * (k / 0.16) + 0.08 * Math.sin(k * 60) : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(f.x, f.y);
      ctx.scale(pop, pop);
      ctx.font = `${f.weight} ${f.size}px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    void t;
  }

  // =========================================================================
  // 浮标：升级箭头 / 瓶颈 / 建造价签
  // =========================================================================
  private drawBadges(ctx: Ctx, sim: GameSimulation, L: SceneLayout, s: ReturnType<GameSimulation['stats']>, t: number, opts: SceneDrawOpts): void {
    const state = sim.state;
    const cash = state.cash;
    const bn = s.bottleneck?.code ?? '';
    const bnMap: Record<string, FacilityId> = { factory: 'factory', transport: 'transport', vab: 'vab', cryo: 'cryo' };

    for (const id of ['vab', 'factory', 'transport', 'cryo', 'pad1'] as FacilityId[]) {
      const bb = L.b[id];
      const built = state.facilities[id].built;
      if (!built) continue;
      const def = FACILITIES[id];
      const tracks = state.facilities[id].tracks;
      let maxLv = 0;
      let affordable = false;
      let nextCost = Infinity;
      for (let i = 0; i < def.tracks.length; i++) {
        const lv = tracks[def.tracks[i].id] ?? 0;
        maxLv = Math.max(maxLv, lv);
        const st = sim.facilityTrackStatus(id, i);
        if (st.canUpgrade) {
          affordable = true;
          nextCost = Math.min(nextCost, st.cost);
        }
      }
      const isFocus = opts.focus === id;
      const isBn = bnMap[bn] === id;
      // 徽章锚点：发射坪跟随塔顶；其它建筑跟随屋顶，并避开右上角的瓶颈感叹号。
      let bx = bb.cx;
      let by: number;
      if (id === 'pad1') { bx = L.rocket.towerX + 2; by = L.rocket.towerTop - 74; }
      else if (id === 'cryo') { by = bb.top - 34; }
      else if (id === 'vab') { by = bb.top - 30; }
      else by = bb.top - 34;
      if (isBn) by -= 26;
      const bw = 132;
      const bh = 44;
      // 瓶颈微光：琥珀虚线框 + 感叹号徽章（先画，避免盖住升级胶囊）
      if (isBn) {
        const glowA = 0.35 + 0.3 * Math.sin(t * 2.8);
        ctx.save();
        ctx.globalAlpha = glowA;
        drawRoundRect(ctx, bb.x - 4, bb.top - 4, bb.w + 8, bb.h + 8, { radius: 12, stroke: AM, lw: 2.6, dash: [10, 10] });
        ctx.restore();
        const px = bb.cx + bb.w * 0.3;
        const py = bb.top + 8;
        drawCircle(ctx, px, py, 9 + Math.sin(t * 4) * 1.6, hexA(AM, 0.9), '#FFF0C8', 1.6);
        drawText(ctx, '!', px, py + 1, { size: 16, weight: 900, color: '#1A1206', align: 'center', baseline: 'middle' });
      }
      if (affordable && (state.autoLaunch || state.launchesTotal >= 1)) {
        // 绿色升级徽章：始终包含等级数字（未升过级显示 Lv.0），数字在胶囊内完整居中。
        const label = `▲ Lv.${maxLv}`;
        const pulse = 0.88 + 0.12 * Math.sin(t * 3.4 + bb.cx);
        ctx.save();
        ctx.globalAlpha = pulse * (isFocus ? 1 : 0.97);
        drawRoundRect(ctx, bx - bw / 2, by - bh / 2, bw, bh, {
          radius: bh / 2,
          fill: 'rgba(8,34,30,0.95)',
          stroke: hexA(GR, 0.95),
          lw: 2.2,
          shadowColor: hexA(GR, 0.55),
          shadowBlur: 14,
          shadowY: 0,
        });
        // 三角与文字分色排版：整体作为一组水平居中（不再依赖字体回退）
        const txt = `Lv.${maxLv}`;
        ctx.font = '800 26px "PingFang SC", "Noto Sans CJK SC", sans-serif';
        const tw = ctx.measureText(txt).width;
        const triW = 20;
        const gap = 8;
        const totalW = triW + gap + tw;
        const startX = bx - totalW / 2;
        const cy = by;
        ctx.beginPath();
        ctx.moveTo(startX + triW / 2, cy - 11);
        ctx.lineTo(startX + triW - 1, cy + 10);
        ctx.lineTo(startX + 1, cy + 10);
        ctx.closePath();
        ctx.fillStyle = '#8CFFD2';
        ctx.fill();
        ctx.restore();
        drawText(ctx, txt, startX + triW + gap, by + 1, { size: 26, weight: 800, color: '#8CFFD2', align: 'left', baseline: 'middle', mono: false });
      }
      void nextCost;
      void cash;
    }

    // 未建蓝图：发光建造价格标签
    for (const id of ['vab', 'factory', 'transport', 'cryo', 'asds', 'pad2_deep'] as FacilityId[]) {
      const built = state.facilities[id].built;
      if (built) continue;
      const def = FACILITIES[id];
      const unlock = def.unlock;
      const can = state.cash >= unlock.cash && state.science >= (unlock.science ?? 0) && state.reputation >= (unlock.rep ?? 0);
      // 未解锁（前置设施未建）时保持低调；只要显示价签即可
      const bb = L.b[id];
      let bx: number;
      let by: number;
      let label: string;
      const shortName: Record<string, string> = { vab: '总装厂', factory: '制造厂', transport: '转运站', cryo: '加注站' };
      if (id === 'asds') {
        // 海上回收船 / 深海台位于火箭右侧的远海，价签悬在箭体上方的天空里并带引线，避免压住火箭。
        // 远海两座基地尚未解锁时：价签在箭体右上方的天空分层悬浮，并带引线指向海面虚线基地。
        const rocketTop = L.rocket.padTopY - L.rocket.height;
        bx = Math.min(L.asds.cx - 20, L.W - 124); by = Math.min(L.asds.y - 82, rocketTop - 188);
        label = `回收船 ¥${formatCompact(unlock.cash)}`;
      } else if (id === 'pad2_deep') {
        const rocketTop = L.rocket.padTopY - L.rocket.height;
        bx = Math.min(L.pad2.cx - 24, L.W - 110);
        by = Math.max(L.safeTop + 110, Math.min(L.pad2.y - 248, rocketTop - 252));
        label = `深海台 ¥${formatCompact(unlock.cash)}`;
      } else if (id === 'cryo') {
        // 加注站价签：整体左移出右侧发射塔立柱的范围（立柱在塔顶到地面之间），右缘与塔柱保持 ≥ 12px 间距。
        label = `加注站 ¥${formatCompact(unlock.cash)}`;
        const cw = Math.max(150, label.length * 22 + 34);
        const towerLeft = L.rocket.towerX - L.rocket.towerW / 2;
        const maxRight = Math.min(towerLeft - 12, bb.cx + bb.w / 2 - 10);
        bx = Math.min(bb.cx, maxRight - cw / 2);
        by = bb.top - 32;
      } else {
        bx = bb.cx;
        by = bb.top - 32;
        label = `${shortName[id] ?? def.shortName} ¥${formatCompact(unlock.cash)}`;
      }
      // 防止标签超出屏幕
      const bw = Math.max(150, label.length * 22 + 34);
      bx = clamp(bx, bw / 2 + 8, L.W - bw / 2 - 8);
      if (by < L.safeTop + 100) by = L.safeTop + 110;
      // 远海价签的细引线：让玩家一眼看出它对应海上哪座虚线基地
      if (id === 'asds' || id === 'pad2_deep') {
        const target = id === 'asds' ? L.asds : L.pad2;
        ctx.save();
        ctx.globalAlpha = can ? 0.55 : 0.28;
        ctx.strokeStyle = hexA(CY, 0.8);
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(bx + bw * 0.28, by + 24);
        ctx.lineTo(target.cx + 6, target.y - 24);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      if (can) {
        const pulse = 0.78 + 0.22 * Math.sin(t * 4);
        ctx.globalAlpha = pulse;
        drawRoundRect(ctx, bx - bw / 2, by - 24, bw, 48, {
          radius: 24,
          fill: 'rgba(8,34,52,0.94)',
          stroke: hexA(CY, 0.95),
          lw: 2.4,
          shadowColor: hexA(CY, 0.7),
          shadowBlur: 18,
          shadowY: 0,
        });
        drawText(ctx, label, bx, by + 1, { size: 25, weight: 800, color: '#DFF7FF', align: 'center', baseline: 'middle', maxWidth: bw - 24, minSize: 20 });
      } else {
        ctx.globalAlpha = 0.62;
        drawRoundRect(ctx, bx - bw / 2, by - 24, bw, 48, {
          radius: 24,
          fill: 'rgba(8,22,38,0.82)',
          stroke: hexA(CY, 0.34),
          lw: 2,
        });
        drawText(ctx, label, bx, by + 1, { size: 25, weight: 700, color: '#9FC2DC', align: 'center', baseline: 'middle', maxWidth: bw - 24, minSize: 20 });
      }
      ctx.restore();
    }
  }

  // =========================================================================
  // R1 沙盘增强：近海回收区 / 海上委托空投 / 地底货运隧道 / 地面轨转运 / 倒计时
  // =========================================================================
  /** 右侧近海回收区：虚线蓝图隔区，飞行进度达到级间分离节点（RECOVERY_STAGE_GATE）后才亮起。 */
  private drawRecoveryZone(ctx: Ctx, L: SceneLayout, t: number): void {
    const z = recoveryZoneRect(L.W, L.horizonY, L.groundY, L.k);
    const gate = Math.round(RECOVERY_STAGE_GATE * 100);
    const pulse = 0.42 + 0.2 * Math.sin(t * 1.7);
    ctx.save();
    drawRoundRect(ctx, z.x, z.y, z.w, z.h, {
      radius: 16,
      fill: 'rgba(8,26,44,0.18)',
      stroke: hexA(CY, 0.28 + pulse * 0.22),
      lw: 2.4,
      dash: [14, 11],
    });
    // 四角定位括号
    const cl = 20;
    const cs: Array<[number, number, number, number]> = [
      [z.x + 6, z.y + 6, 1, 1], [z.x + z.w - 6, z.y + 6, -1, 1],
      [z.x + 6, z.y + z.h - 6, 1, -1], [z.x + z.w - 6, z.y + z.h - 6, -1, -1],
    ];
    for (const [px, py, sx, sy] of cs) {
      drawLine(ctx, px, py, px + sx * cl, py, hexA(CY, 0.85), 3);
      drawLine(ctx, px, py, px, py + sy * cl, hexA(CY, 0.85), 3);
    }
    // 扫描线
    const scanX = z.x + ((t * 60) % z.w);
    drawLine(ctx, scanX, z.y + 4, scanX, z.y + z.h - 4, hexA(CY, 0.16), 2);
    drawText(ctx, `近海回收区 · 级间分离 ${gate}% 后返航`, z.x + 18, z.y + 24, { size: 21, weight: 700, color: hexA('#BFF0FF', 0.9), align: 'left', baseline: 'middle', maxWidth: z.w - 36, minSize: 16 });
    ctx.restore();
  }

  /** 海上委托空投箱的锚点（未出现或已超时返回 null）。 */
  private dropoffAnchor(sim: GameSimulation, L: SceneLayout, t: number): { x: number; y: number } | null {
    const view = dropoffView(sim.state.flags, sim.state.gameTimeSec, DROPOFF_TTL);
    if (!view.visible) return null;
    const k = Math.max(0.5, L.k);
    const top = (L.viewTop ?? L.safeTop + 96) + 96;
    const x = clamp(L.W * 0.52, 90, L.W - 90);
    const bob = Math.sin(t * 1.7) * 5;
    const descend = view.toReady > 0 ? clamp(view.toReady * 22, 0, 120) : 0;
    const y = Math.max(top, L.horizonY - 46 * k - descend + bob);
    return { x, y };
  }

  /** 海上委托空投：伞降的发光补给箱，落位后可点击领取。 */
  private drawDropoff(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number): void {
    const a = this.dropoffAnchor(sim, L, t);
    if (!a) return;
    const view = dropoffView(sim.state.flags, sim.state.gameTimeSec, DROPOFF_TTL);
    const ready = view.toReady <= 0;
    const { x, y } = a;
    const k = clamp(L.k, 0.5, 1.1);
    const sw = Math.sin(t * 1.3) * 6;
    ctx.save();
    // 伞衣
    const cy = y - 74 * k;
    ctx.beginPath();
    ctx.ellipse(x + sw * 0.4, cy - 18 * k, 40 * k, 20 * k, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = hexA(AM, 0.2);
    ctx.fill();
    ctx.strokeStyle = hexA(AM, 0.9);
    ctx.lineWidth = 2.4;
    ctx.stroke();
    for (const dx of [-34, -18, 0, 18, 34]) {
      drawLine(ctx, x + sw * 0.4 + dx * k * 0.82, cy - 18 * k - Math.sqrt(Math.max(0, 1 - (dx / 40) ** 2)) * 20 * k, x + dx * k * 0.34, y - 30 * k, hexA('#FFE7A8', 0.6), 1.6);
    }
    // 箱体
    const glowA = ready ? 0.6 + 0.3 * Math.sin(t * 3.4) : 0.25;
    drawRoundRect(ctx, x - 30 * k, y - 32 * k, 60 * k, 44 * k, {
      radius: 10 * k,
      fill: 'rgba(14,40,64,0.95)',
      stroke: hexA(ready ? GR : CY, 0.9),
      lw: 2.6,
      shadowColor: hexA(ready ? GR : CY, glowA),
      shadowBlur: 20,
      shadowY: 0,
    });
    drawLine(ctx, x - 30 * k, y - 18 * k, x + 30 * k, y - 18 * k, hexA(CY, 0.6), 2);
    drawLine(ctx, x, y - 32 * k, x, y + 12 * k, hexA(AM, 0.8), 2.2);
    // 标签
    const label = ready ? '海上委托 · 可领取' : '海上委托 · 吊装中';
    const tw = 168;
    drawRoundRect(ctx, x - tw / 2, y - 78 * k, tw, 34, { radius: 17, fill: 'rgba(8,24,40,0.92)', stroke: hexA(ready ? GR : CY, 0.8), lw: 2 });
    drawText(ctx, label, x, y - 78 * k + 18, { size: 20, weight: 800, color: ready ? '#8CFFD2' : '#BDEBFF', align: 'center', baseline: 'middle' });
    // 剩余时间
    if (view.remaining > 0) {
      const total = DROPOFF_TTL + 6;
      const ratio = clamp(view.remaining / total, 0, 1);
      drawArc(ctx, x, y - 4 * k, 40 * k, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, hexA(ready ? AM : CY, 0.85), 4);
    }
    ctx.restore();
  }

  /** 地底虚线蓝图货运隧道：发光载荷传送 + 垂直装填 + 已装/容量。 */
  private drawCargoTunnel(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number): void {
    const state = sim.state;
    const pad = state.pipeline.pads.pad1;
    const k = Math.max(0.5, L.k);
    const x0 = L.b.factory.cx - 20;
    const x1 = L.rocket.cx;
    const yTop = L.groundY + 6;
    const yBot = L.groundY + CARGO_TUNNEL_DEPTH - 4;
    const midY = (yTop + yBot) / 2;
    const flow = state.facilities.factory.built;
    ctx.save();
    // 隧道虚线剖面（上/下壁）
    drawLine(ctx, x0, yTop, x1, yTop, hexA(CY, 0.34), 2.2, [12, 10]);
    drawLine(ctx, x0, yBot, x1, yBot, hexA(CY, 0.42), 2.4, [12, 10]);
    for (let i = 0; i < 7; i++) {
      const px = x0 + ((x1 - x0) / 7) * i;
      drawLine(ctx, px, yTop, px, yBot, hexA(CY, 0.12), 1.6, [6, 8]);
    }
    // 流动的发光载荷块
    if (flow) {
      const count = 4;
      for (let i = 0; i < count; i++) {
        const ph = cargoPhase(t, CARGO_TRAVEL_SEC, i, count);
        const px = x0 + (x1 - x0) * ph;
        const fade = Math.sin(ph * Math.PI);
        const s = 12 * k;
        drawRoundRect(ctx, px - s / 2, midY - s / 2, s, s, {
          radius: 3,
          fill: hexA(AM, 0.5 + 0.4 * fade),
          shadowColor: hexA(AM, 0.9),
          shadowBlur: 14,
          shadowY: 0,
        });
        drawLine(ctx, px - s, midY, px - s / 2, midY, hexA(AM, 0.4 * fade), 2);
        drawLine(ctx, px, midY, px + s, midY, hexA(AM, 0.16 * fade), 2);
      }
    }
    // 垂直装填：隧道末端向发射台箭体升起的光柱与脉冲
    const loadY = L.rocket.padTopY - L.rocket.height * 0.62;
    const load = clamp((t % CARGO_LOAD_SEC) / Math.max(0.05, CARGO_LOAD_SEC), 0, 1);
    drawLine(ctx, x1, yBot, x1, loadY, hexA(CY, 0.42), 2.6, [10, 8]);
    const py = yBot - (yBot - loadY) * load;
    drawCircle(ctx, x1, py, 6 * k, hexA(AM, 0.9), '#FFF1C8', 1.8);
    const p2 = (load + 0.5) % 1;
    drawCircle(ctx, x1, yBot - (yBot - loadY) * p2, 4 * k, hexA(CY, 0.7));
    // 已装 / 容量
    const rid = (pad.rocketId ?? state.activeRocket) as RocketId;
    const need = Math.max(1, ROCKETS[rid].partsNeeded);
    const installed = pad.rocketOnPad && !flow ? need : Math.min(need, Math.floor(pad.buildParts + 1e-6));
    drawText(ctx, `已装 ${installed}/${need}`, x1, yBot + 20, { size: 21, weight: 800, color: hexA('#BFF0FF', 0.9), align: 'center', baseline: 'middle' });
    ctx.restore();
  }

  /** 工厂造好的箭体沿地面水平轨平移至发射台。 */
  private drawKitTransport(ctx: Ctx, L: SceneLayout, t: number): void {
    const kit = this.kitAnim;
    if (!kit) return;
    const tau = t - kit.t0;
    if (tau < 0 || tau > kit.dur) return;
    const p = clamp(tau / kit.dur, 0, 1);
    const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    const k = clamp(L.k, 0.5, 1.1);
    const x0 = L.b.factory.cx + 20;
    const x1 = L.rocket.cx - 26;
    const railY = L.groundY - GROUND_RAIL_OFFSET;
    const x = lerp(x0, x1, eased);
    ctx.save();
    // 地面水平轨
    drawLine(ctx, x0, railY, x1, railY, hexA(CY, 0.55), 2.6, [16, 10]);
    drawLine(ctx, x0, railY + 6, x1, railY + 6, hexA(CY, 0.24), 2, [8, 10]);
    // 拖车
    const y = railY - 8 * k;
    drawRoundRect(ctx, x - 34 * k, y + 6, 68 * k, 10 * k, { radius: 4, fill: 'rgba(20,56,88,0.95)', stroke: hexA(CY, 0.8), lw: 2 });
    // 箭体（横卧胶囊 + 尾翼 + 顶锥）
    const bw = 74 * k;
    const bh = 26 * k;
    ctx.save();
    ctx.shadowColor = hexA(CY, 0.75);
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.ellipse(x, y - bh * 0.5, bw / 2, bh / 2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(206,238,255,0.94)';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    drawLine(ctx, x - bw * 0.28, y - bh * 0.5, x - bw * 0.28, y + bh * 0.5, hexA(AM, 0.85), 2.4);
    drawLine(ctx, x + bw * 0.2, y - bh * 0.5, x + bw * 0.2, y + bh * 0.5, hexA(AM, 0.85), 2);
    // 车头灯 + 到位闪
    drawCircle(ctx, x + bw * 0.5 + 6, y - bh * 0.5, 4, '#FFE7A8');
    if (this.padLoadFlash > 0) {
      const fr = 24 + (1 - this.padLoadFlash) * 80;
      ctx.save();
      ctx.globalAlpha = this.padLoadFlash * 0.8;
      drawCircle(ctx, L.rocket.cx, L.groundY - 16, fr, undefined, hexA(GR, 0.9), 4);
      ctx.restore();
    }
    ctx.restore();
  }

  /** 发射倒计时：手动 T-3→T-2→T-1→点火（大号），自动发射走紧凑节拍（小号低干扰）。 */
  private drawCountdown(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number): void {
    const state = sim.state;
    const pad = state.pipeline.pads.pad1;
    if (pad.flight || !pad.rocketOnPad) return;
    const R = L.rocket;
    const cd = this.countdownSecOf(pad);
    const k = clamp(L.k, 0.55, 1.05);
    if (cd > 0) {
      const idx = countdownLabelIndex(cd, COUNTDOWN_MANUAL_SEC, COUNTDOWN_STEP_RATIO);
      const label = COUNTDOWN_LABELS[idx] ?? '点火';
      const ratio = clamp(cd / COUNTDOWN_MANUAL_SEC, 0, 1);
      const cx = R.cx;
      const cy = Math.max((L.viewTop ?? L.safeTop + 96) + 54, R.padTopY - R.height - 44 * k);
      const r = 44 * k;
      ctx.save();
      drawCircle(ctx, cx, cy, r, 'rgba(8,22,38,0.88)', hexA(AM, 0.92), 3.2);
      drawArc(ctx, cx, cy, r + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - ratio), hexA('#FFD36E', 0.92), 6 * k);
      drawText(ctx, label, cx, cy + 1, { size: Math.round(42 * k), weight: 900, color: '#FFE7A8', align: 'center', baseline: 'middle' });
      ctx.restore();
      void t;
      return;
    }
    // 自动发射：紧凑节拍（依据 holdSec 进度映射 4 拍，不占用产能）
    if (state.autoLaunch && pad.holdSec > 0 && pad.prepProgress >= 1 && pad.fuelLoaded >= ROCKETS[(pad.rocketId ?? state.activeRocket) as RocketId].fuelNeeded - 1e-6) {
      const ratio = clamp(pad.holdSec / IGNITION_HOLD_SEC, 0, 1);
      const idx = Math.min(COUNTDOWN_LABELS.length - 1, Math.floor(ratio * COUNTDOWN_LABELS.length));
      const label = COUNTDOWN_LABELS[idx] ?? '点火';
      const cx = R.cx;
      const cy = Math.max((L.viewTop ?? L.safeTop + 96) + 40, R.padTopY - R.height - 30 * k);
      const r = 24 * k;
      ctx.save();
      ctx.globalAlpha = 0.82;
      drawCircle(ctx, cx, cy, r, 'rgba(8,22,38,0.72)', hexA(CY, 0.7), 2.2);
      drawArc(ctx, cx, cy, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, hexA(CY, 0.8), 3.4);
      drawText(ctx, label, cx, cy + 1, { size: Math.round(22 * k), weight: 800, color: '#DFF7FF', align: 'center', baseline: 'middle' });
      ctx.restore();
      void COUNTDOWN_AUTO_SEC;
    }
  }

}
