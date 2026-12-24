/**
 * 发射场沙盘渲染器（V5.0 R1.5 极简工程蓝图版）。
 *
 * 构图（逻辑宽 1080）：舞台被 `dividerX = 735` 的垂直细虚线分成陆地与近海：
 *  - 左区 x 36–340：琥珀金 2px 线框工厂（高占舞台 58%），地下为青色虚线货运隧道；
 *  - 中区 x 350–725：地面水平轨道 + 细钢桁架塔 + 冰白 CAD 火箭（高占舞台 70%）；
 *  - 右区 x 740–1044：冷蓝线框回收高塔 + 极简波纹海面，助推器在飞行 ≥60% 后从正上方落台。
 *
 * 设计约束：
 *  - 背景只保留 `#07101B → #060C14` 微弱纵向过渡 + 32px CAD 方格 + 极暗细线弧线，无城市剪影、无大白光球；
 *  - 场景内不放任何带底框的文字气泡，只留 1 行无底框微字状态；
 *  - 火焰为分层锐利矢量多边形，尾烟为低透明度径向渐变小雾团，不过曝；
 *  - `groundY = bandBottom - 122`，地下 122px 完整容纳隧道剖面与读数，不被底板截断。
 */
import { FACILITIES } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import {
  CARGO_TRAVEL_SEC,
  DROPOFF_DESCENT_SEC,
  DROPOFF_TTL,
  RECOVERY_STAGE_GATE,
} from '../config/fieldOps';
import type { GameState, PadId, RocketId } from '../core/types';
import type { GameSimulation } from '../core/GameSimulation';
import { clamp, drawRoundRect, drawText, formatCompact, lerp } from './CanvasKit';
import type { Ctx } from './CanvasKit';
import { LAUNCH_ANIM_SEC } from './sceneModel';
import { armContactTipX, drawRocketArt } from './RocketArt';
import { cargoPhase, dropoffView } from './SceneOps';
import { DS } from '../ui/design';

export interface SceneHit {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneDrawOpts {
  W?: number;
  H?: number;
  safeTop?: number;
  safeBottom?: number;
  interactive?: boolean;
  onHit?: (hit: SceneHit) => void;
  focus?: string | null;
  lite?: boolean;
  viewTop?: number;
  viewBottom?: number;
}

export interface SceneLayout {
  W: number;
  H: number;
  safeTop: number;
  safeBottom: number;
  bandTop: number;
  bandBottom: number;
  bandH: number;
  groundY: number;
  horizonY: number;
  k: number;
  rocket: {
    cx: number;
    topY: number;
    baseY: number;
    height: number;
    towerX: number;
    towerW: number;
    towerTop: number;
  };
  factory: { x: number; y: number; w: number; h: number };
  rec: { cx: number; baseY: number; topY: number; w: number; h: number };
  dividerX: number;
  viewTop?: number;
  viewBottom?: number;
}

const C_CYAN = '#29C7E8';
const C_CYAN_SOFT = '#7FE4F7';
const C_AMBER = '#E5A93B';
const C_STEEL = '#9FB8CC';
const C_DIM = 'rgba(159,184,204,0.82)';

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
  life: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}

interface LaunchState {
  at: number;
  rocketId: RocketId;
  pad: PadId;
}

interface BoosterState {
  startT: number;
  flightId: string;
  rocketId: RocketId;
  landed: boolean;
  failed: boolean;
  rewarded: boolean;
}

export class SceneRenderer {
  /** 脐带摆臂收回量：0 = 贴合箭体，1 = 完全收回。 */
  armRetract = 0;
  /** 当前发射动画（由 update 读取 sim.fx.launch 驱动）。 */
  launch: LaunchState | null = null;
  /** 飞行进度 ≥ RECOVERY_STAGE_GATE 后生成的一级助推器返航演出。 */
  booster: BoosterState | null = null;

  private time = 0;
  private lastW = 1080;
  private lastH = 1920;
  private lastSafeTop = 0;
  private lastSafeBottom = 0;
  private lastViewTop: number | undefined;
  private lastViewBottom: number | undefined;

  private seenLaunchSeq = 0;
  private boosterFlightId: string | null = null;
  private seenKitObj: unknown = null;
  private kitAnim: { rocketId: RocketId; t0: number } | null = null;
  private kitDone = false;
  private padFlash = 0;
  private floats: FloatText[] = [];
  private sparks: Spark[] = [];

  constructor(_seed = 7351) {}

  // ───────────────────────────── 布局 ─────────────────────────────

  layout(
    W: number,
    H: number,
    safeTop: number,
    safeBottom: number,
    rocketId: RocketId = 'T1',
    viewTop?: number,
    viewBottom?: number,
  ): SceneLayout {
    const hasTop = typeof viewTop === 'number' && Number.isFinite(viewTop);
    const hasBottom = typeof viewBottom === 'number' && Number.isFinite(viewBottom);
    const bandTop = hasTop ? (viewTop as number) : safeTop + 96 + 68;
    const bandBottom = hasBottom ? (viewBottom as number) : H - safeBottom - 124;
    const bandH = Math.max(200, bandBottom - bandTop);

    // 地表线：舞台底上方 122px，下方完整留给地下货运隧道。
    const groundY = bandBottom - 122;
    const horizonY = groundY;

    // 火箭为舞台绝对主角：占舞台高约 70%，顶部留 16–20% 干净呼吸。
    const rocketH = Math.round(clamp(Math.min(0.7 * bandH, bandH - 138 - 0.16 * bandH), 180, 900));
    const baseY = groundY - 16;
    const padCx = 556;
    const towerW = 46;
    const towerX = padCx - rocketH * 0.082 - towerW - 30;
    const towerTop = baseY - rocketH * 1.06;
    const rocketTopY = baseY - rocketH;

    const facH = Math.round(0.58 * bandH);
    const factory = { x: 44, y: groundY - facH, w: 280, h: facH };

    const recH = Math.round(0.34 * bandH);
    const seaY = groundY + 22;
    const rec = { cx: 900, baseY: seaY, topY: seaY - recH, w: 120, h: recH };

    const k = clamp(bandH / 1100, 0.55, 1.0);
    void rocketId;

    return {
      W,
      H,
      safeTop,
      safeBottom,
      bandTop,
      bandBottom,
      bandH,
      groundY,
      horizonY,
      k,
      rocket: { cx: padCx, topY: rocketTopY, baseY, height: rocketH, towerX, towerW, towerTop },
      factory,
      rec,
      dividerX: 735,
      viewTop,
      viewBottom,
    };
  }

  private layoutNow(rocketId: RocketId = 'T1'): SceneLayout {
    return this.layout(
      this.lastW,
      this.lastH,
      this.lastSafeTop,
      this.lastSafeBottom,
      rocketId,
      this.lastViewTop,
      this.lastViewBottom,
    );
  }

  // ───────────────────────────── 时间驱动 ─────────────────────────────

  update(dt: number, sim: GameSimulation): void {
    const safeDt = clamp(dt, 0, 0.1);
    this.time += safeDt;
    const st = sim.state;
    const slot = st.pipeline.pads.pad1;

    // 发射动画
    if (sim.fx.launchSeq !== this.seenLaunchSeq) {
      this.seenLaunchSeq = sim.fx.launchSeq;
      const ev = sim.fx.launch;
      if (ev) this.launch = { at: st.gameTimeSec, rocketId: ev.rocketId, pad: ev.pad };
    }
    if (this.launch && st.gameTimeSec - this.launch.at > LAUNCH_ANIM_SEC) this.launch = null;

    // 脐带摆臂：仅在实际点火流程（手动排队/倒计时、自动点火保持、发射动画）期间收回；
    // 待机时即使 holdSec 已预热到位，摆臂也保持伸出并轻触箭体左外缘。
    const wantRetract = Boolean(
      this.launch ||
        slot.launchQueued ||
        (slot.countdownSec ?? 0) > 0 ||
        (st.autoLaunch && slot.holdSec > 0),
    );
    const rate = wantRetract ? 7.5 : 2.6;
    this.armRetract += (Number(wantRetract) - this.armRetract) * Math.min(1, safeDt * rate);
    if (this.armRetract < 0.002) this.armRetract = 0;
    if (this.armRetract > 0.998) this.armRetract = 1;

    // 助推器返航门控：只在飞行进度达到级间分离阈值后生成，一架次只生成一次。
    const fl = slot.flight;
    if (!fl) {
      this.booster = null;
      this.boosterFlightId = null;
    } else {
      const ratio = fl.elapsedSec / Math.max(0.01, fl.durationSec);
      if (this.boosterFlightId !== fl.id && ratio >= RECOVERY_STAGE_GATE) {
        this.booster = {
          startT: this.time,
          flightId: fl.id,
          rocketId: fl.rocketId,
          landed: false,
          failed: fl.success === false,
          rewarded: false,
        };
        this.boosterFlightId = fl.id;
      }
    }
    if (this.booster) {
      const tau = this.time - this.booster.startT;
      const b = this.booster;
      const L = this.layoutNow(b.rocketId);
      if (tau >= 1.6 && !b.landed) {
        b.landed = true;
        if (b.failed) {
          this.spawnSparks(L.rec.cx, L.rec.topY - 4, 22, [DS.red, '#FF9B4A', '#FFFFFF'], 190);
        } else if (!b.rewarded) {
          b.rewarded = true;
          const q = sim.launchQuote(b.rocketId);
          const saved = Math.round(q.cost * q.reuseDiscount);
          this.pushFloat(L.rec.cx - 28, L.rec.topY - 42, `+¥${formatCompact(saved)} 复用`, DS.green, 1.5);
          this.padFlash = 1;
        }
      }
      if (tau > 3.4) this.booster = null;
    }

    // 工厂成品箭体出库 → 沿地面轨道滑向发射台。
    if (sim.fx.kit && sim.fx.kit !== this.seenKitObj) {
      this.seenKitObj = sim.fx.kit;
      this.kitAnim = { rocketId: sim.fx.kit.rocketId, t0: this.time };
      this.kitDone = false;
    }
    if (this.kitAnim) {
      const tau = this.time - this.kitAnim.t0;
      if (tau >= CARGO_TRAVEL_SEC && !this.kitDone) {
        this.kitDone = true;
        const L = this.layoutNow(this.kitAnim.rocketId);
        const q = sim.launchQuote(this.kitAnim.rocketId);
        this.pushFloat(L.rocket.cx, L.groundY - 178, `+¥${formatCompact(q.revenue)}`, C_AMBER, 1.4);
        this.padFlash = 1;
      }
      if (tau >= CARGO_TRAVEL_SEC + 0.9) this.kitAnim = null;
    }

    // 浮字与火花
    this.padFlash = Math.max(0, this.padFlash - safeDt * 2.2);
    this.floats = this.floats.filter((f) => this.time - f.born < f.life);
    for (const s of this.sparks) {
      s.life -= safeDt;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      s.vy += 300 * safeDt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }

  private pushFloat(x: number, y: number, text: string, color: string, life = 1.3): void {
    this.floats.push({ x, y, text, color, born: this.time, life });
  }

  private spawnSparks(x: number, y: number, n: number, colors: string[], speed: number): void {
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI * (0.12 + Math.random() * 0.76);
      const sp = speed * (0.35 + Math.random() * 0.75);
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 30,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 40,
        life: 0.35 + Math.random() * 0.35,
        max: 0.7,
        size: 2 + Math.random() * 2.2,
        color: colors[i % colors.length],
      });
    }
  }

  // ───────────────────────────── 绘制入口 ─────────────────────────────

  draw(ctx: Ctx, sim: GameSimulation, opts: SceneDrawOpts = {}): void {
    const st = sim.state;
    const W = opts.W ?? 1080;
    const H = opts.H ?? 1920;
    const safeTop = opts.safeTop ?? 0;
    const safeBottom = opts.safeBottom ?? 0;
    this.lastW = W;
    this.lastH = H;
    this.lastSafeTop = safeTop;
    this.lastSafeBottom = safeBottom;
    this.lastViewTop = opts.viewTop;
    this.lastViewBottom = opts.viewBottom;

    const t = this.time;
    const rid = (st.activeRocket ?? 'T1') as RocketId;
    const L = this.layout(W, H, safeTop, safeBottom, rid, opts.viewTop, opts.viewBottom);
    const s = sim.stats();

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, L.bandTop, W, L.bandH);
    ctx.clip();

    this.drawBackdrop(ctx, L);
    this.drawSea(ctx, L, t);
    this.drawRecoveryTower(ctx, L, st.facilities.asds.built, t);
    this.drawBooster(ctx, L, t);
    this.drawDropoff(ctx, sim, L, t);
    this.drawGround(ctx, L);
    this.drawTunnel(ctx, sim, L, t, rid, st);
    this.drawRail(ctx, sim, L, t);
    this.drawFactory(ctx, sim, L, t, st);
    this.drawPad(ctx, L, t, st, rid);
    this.drawStageLabels(ctx, L, st, rid, s.recoveryChance);
    this.drawWeather(ctx, L, t, s.weatherId);
    this.drawSparks(ctx);
    this.drawFloats(ctx);

    ctx.restore();

    if (opts.interactive && opts.onHit) {
      opts.onHit({ id: 'scene:factory', x: 36, y: L.factory.y - 14, w: 312, h: L.factory.h + 36 });
      opts.onHit({ id: 'scene:pad1', x: 428, y: L.rocket.topY - 12, w: 300, h: L.groundY - L.rocket.topY + 36 });
      opts.onHit({ id: 'scene:asds', x: L.rec.cx - 72, y: L.rec.topY - 18, w: 144, h: L.rec.h + 48 });
      const dv = dropoffView(st.flags, st.gameTimeSec, DROPOFF_TTL);
      if (dv.visible) {
        const a = this.dropAnchor(L, dv.toReady, t);
        opts.onHit({ id: 'scene:dropoff', x: a.x - 38, y: a.y - 86, w: 76, h: 116 });
      }
    }
  }

  // ───────────────────────────── 舞台底 ─────────────────────────────

  private drawBackdrop(ctx: Ctx, L: SceneLayout): void {
    const g = ctx.createLinearGradient(0, L.bandTop, 0, L.bandBottom);
    g.addColorStop(0, '#07101B');
    g.addColorStop(0.6, '#060C14');
    g.addColorStop(1, '#050A12');
    ctx.fillStyle = g;
    ctx.fillRect(0, L.bandTop, L.W, L.bandH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, L.bandTop, L.W, L.bandH);
    ctx.clip();

    // 32px CAD 方格（单 path 一次 stroke）。
    ctx.strokeStyle = 'rgba(120,185,230,0.055)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= L.W; x += 32) {
      ctx.moveTo(x + 0.5, L.bandTop);
      ctx.lineTo(x + 0.5, L.bandBottom);
    }
    for (let y = Math.ceil(L.bandTop / 32) * 32; y <= L.bandBottom; y += 32) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(L.W, y + 0.5);
    }
    ctx.stroke();

    // 微星尘：低对比静态点，不抢主体。
    const skyH = Math.max(40, (L.groundY - L.bandTop) * 0.62);
    for (let i = 0; i < 46; i++) {
      const sx = (i * 197.31 + 13) % L.W;
      const sy = L.bandTop + 8 + ((i * 131.77 + 7) % skyH);
      ctx.fillStyle = `rgba(170,214,240,${(0.05 + (i % 5) * 0.024).toFixed(3)})`;
      ctx.fillRect(sx, sy, 2, 2);
    }

    // 极暗天体细线弧（纯线框，无光球无渐变）。
    ctx.strokeStyle = 'rgba(110,170,215,0.10)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(L.W - 250, L.groundY - L.bandH * 0.72, 310, Math.PI * 0.84, Math.PI * 1.6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(110,170,215,0.055)';
    ctx.beginPath();
    ctx.arc(L.W - 250, L.groundY - L.bandH * 0.72, 392, Math.PI * 0.88, Math.PI * 1.54);
    ctx.stroke();

    ctx.restore();
  }

  private drawSea(ctx: Ctx, L: SceneLayout, t: number): void {
    const x0 = L.dividerX + 8;
    ctx.save();
    ctx.fillStyle = 'rgba(20,64,96,0.10)';
    ctx.fillRect(x0, L.groundY + 2, L.W - x0, L.bandBottom - L.groundY - 2);
    ctx.lineCap = 'round';
    for (let row = 0; row < 8; row++) {
      const y = L.groundY + 18 + row * 13;
      const alpha = 0.2 - row * 0.014;
      ctx.strokeStyle = `rgba(41,199,232,${alpha.toFixed(3)})`;
      ctx.lineWidth = row === 0 ? 1.6 : 1;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const phase = (t * 0.35 + row * 0.11 + i * 0.27) % 1;
        const cx = x0 + 26 + i * 74 + phase * 22;
        const half = 12 + (i % 2) * 6;
        const dy = Math.sin(t * 1.1 + i + row) * 1.4;
        ctx.moveTo(cx - half, y + dy);
        ctx.quadraticCurveTo(cx, y - 3.2 + dy, cx + half, y + dy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(41,199,232,0.30)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, L.groundY + 2);
    ctx.lineTo(L.W - 10, L.groundY + 2);
    ctx.stroke();
    // 陆地 / 近海分隔：自舞台顶到底的一条垂直细虚线
    ctx.strokeStyle = 'rgba(130,185,225,0.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 9]);
    ctx.beginPath();
    ctx.moveTo(L.dividerX + 0.5, L.bandTop + 10);
    ctx.lineTo(L.dividerX + 0.5, L.bandBottom - 6);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawGround(ctx: Ctx, L: SceneLayout): void {
    ctx.save();
    ctx.fillStyle = '#050A12';
    ctx.fillRect(0, L.groundY, L.dividerX, L.bandBottom - L.groundY);
    ctx.strokeStyle = 'rgba(130,185,225,0.34)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, L.groundY + 0.5);
    ctx.lineTo(L.dividerX, L.groundY + 0.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(130,185,225,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 12; x < L.dividerX; x += 36) {
      ctx.moveTo(x + 0.5, L.groundY + 2);
      ctx.lineTo(x + 0.5, L.groundY + (x % 144 === 12 ? 8 : 5));
    }
    ctx.stroke();
    ctx.restore();
  }

  // ───────────────────────────── 右区：近海回收 ─────────────────────────────

  private drawRecoveryTower(ctx: Ctx, L: SceneLayout, built: boolean, t: number): void {
    const { cx, baseY, topY, w, h } = L.rec;
    const half = w / 2;
    const main = built ? 'rgba(94,166,216,0.88)' : 'rgba(94,166,216,0.44)';
    const brace = built ? 'rgba(94,166,216,0.52)' : 'rgba(94,166,216,0.24)';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 海面甲板横梁
    ctx.strokeStyle = 'rgba(94,166,216,0.42)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - half - 22, baseY);
    ctx.lineTo(cx + half + 22, baseY);
    ctx.stroke();

    // 双腿
    ctx.strokeStyle = main;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - half, baseY);
    ctx.lineTo(cx - half * 0.86, topY);
    ctx.moveTo(cx + half, baseY);
    ctx.lineTo(cx + half * 0.86, topY);
    ctx.stroke();

    // 节段斜撑
    const segs = 6;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = brace;
    for (let i = 0; i < segs; i++) {
      const y0 = baseY - (h * i) / segs;
      const y1 = baseY - (h * (i + 1)) / segs;
      const w0 = half * (1 - 0.14 * (i / segs));
      const w1 = half * (1 - 0.14 * ((i + 1) / segs));
      ctx.beginPath();
      ctx.moveTo(cx - w0, y0);
      ctx.lineTo(cx + w1, y1);
      ctx.moveTo(cx + w0, y0);
      ctx.lineTo(cx - w1, y1);
      ctx.moveTo(cx - w1, y1);
      ctx.lineTo(cx + w1, y1);
      ctx.stroke();
    }

    // 顶部着陆平台（椭圆环 + 靶标）
    ctx.strokeStyle = main;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, topY, half * 1.02, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = brace;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, topY + 7, half * 0.72, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = built ? 'rgba(127,228,247,0.6)' : 'rgba(127,228,247,0.24)';
    ctx.beginPath();
    ctx.moveTo(cx - 16, topY);
    ctx.lineTo(cx + 16, topY);
    ctx.moveTo(cx, topY - 5);
    ctx.lineTo(cx, topY + 5);
    ctx.stroke();

    // 天线 + 航空障碍灯
    ctx.strokeStyle = main;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, topY - 10);
    ctx.lineTo(cx, topY - 40);
    ctx.stroke();
    const blink = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(t * 1.9)), 6);
    ctx.fillStyle = `rgba(229,96,77,${((built ? 0.9 : 0.4) * blink).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx, topY - 43, 3, 0, Math.PI * 2);
    ctx.fill();

    // 侧舷标尺刻度
    ctx.strokeStyle = 'rgba(94,166,216,0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const y = topY + (h * i) / 8;
      ctx.moveTo(cx + half + 8, y);
      ctx.lineTo(cx + half + (i % 2 === 0 ? 20 : 14), y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBooster(ctx: Ctx, L: SceneLayout, t: number): void {
    const b = this.booster;
    if (!b) return;
    const tau = t - b.startT;
    const p = clamp(tau / 1.6, 0, 1);
    const e = 1 - Math.pow(1 - p, 3);
    const startY = L.bandTop + 86;
    const endY = L.rec.topY + 4;
    const baseY = lerp(startY, endY, e);
    const bh = Math.max(96, L.rec.h * 0.62);

    // 导引虚线（在箭体后方）
    ctx.save();
    ctx.strokeStyle = 'rgba(41,199,232,0.20)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 10]);
    ctx.beginPath();
    ctx.moveTo(L.rec.cx, L.bandTop + 6);
    ctx.lineTo(L.rec.cx, L.rec.topY - bh - 6);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = b.failed && p >= 1 ? 0.3 : clamp(tau / 0.18, 0, 1);
    drawRocketArt(ctx, b.rocketId, L.rec.cx, baseY, bh, t, {
      boosterOnly: true,
      legsDeployed: p >= 0.86,
      flame: b.failed ? 0 : p < 1 ? 0.8 * (1 - p * 0.3) : 0,
    });
    ctx.restore();

    // 成功落台：一圈极细绿色接收环
    if (!b.failed && p >= 1) {
      const fade = clamp(1 - (tau - 1.6) / 1.2, 0, 1);
      ctx.save();
      ctx.strokeStyle = `rgba(23,201,131,${(0.55 * fade).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(L.rec.cx, L.rec.topY + 6, 86 + (1 - fade) * 26, 15, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private dropAnchor(L: SceneLayout, toReady: number, t: number): { x: number; y: number } {
    const x = Math.min(L.W - 76, L.rec.cx + 66);
    const startY = L.bandTop + 100;
    const endY = L.rec.topY - 56;
    const p = clamp(1 - toReady / DROPOFF_DESCENT_SEC, 0, 1);
    const y = lerp(startY, endY, p) + Math.sin(t * 1.7) * (p >= 1 ? 3 : 1.5);
    return { x, y };
  }

  private drawDropoff(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number): void {
    const st = sim.state;
    const v = dropoffView(st.flags, st.gameTimeSec, DROPOFF_TTL);
    if (!v.visible) return;
    const a = this.dropAnchor(L, v.toReady, t);
    const x = a.x;
    const y = a.y;
    const ready = v.toReady <= 0;

    ctx.save();
    ctx.lineCap = 'round';
    // 伞衣
    ctx.strokeStyle = ready ? 'rgba(23,201,131,0.85)' : 'rgba(127,228,247,0.7)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y - 50, 28, Math.PI, Math.PI * 2);
    ctx.stroke();
    // 伞绳
    ctx.lineWidth = 1;
    ctx.strokeStyle = ready ? 'rgba(23,201,131,0.5)' : 'rgba(127,228,247,0.45)';
    ctx.beginPath();
    ctx.moveTo(x - 28, y - 50);
    ctx.lineTo(x - 12, y - 24);
    ctx.moveTo(x, y - 78);
    ctx.lineTo(x, y - 24);
    ctx.moveTo(x + 28, y - 50);
    ctx.lineTo(x + 12, y - 24);
    ctx.stroke();
    // 箱体
    drawRoundRect(ctx, x - 16, y - 24, 32, 28, {
      radius: 4,
      fill: 'rgba(11,20,32,0.92)',
      stroke: ready ? DS.green : C_CYAN_SOFT,
      lw: 1.8,
    });
    // 箱面菱形微标
    ctx.strokeStyle = ready ? DS.green : C_CYAN_SOFT;
    ctx.beginPath();
    ctx.moveTo(x, y - 18);
    ctx.lineTo(x + 6, y - 10);
    ctx.lineTo(x, y - 2);
    ctx.lineTo(x - 6, y - 10);
    ctx.closePath();
    ctx.stroke();
    // 可领取脉冲环
    if (ready) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
      ctx.strokeStyle = `rgba(23,201,131,${(0.22 + pulse * 0.3).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y + 26, 22 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
      this.microText(ctx, '空投可领取', x, y + 26, { align: 'center', size: 19, color: 'rgba(23,201,131,0.95)' });
    }
    ctx.restore();
  }

  // ───────────────────────────── 左区：工厂 ─────────────────────────────

  private drawFactory(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number, st: GameState): void {
    const f = L.factory;
    const built = st.facilities.factory.built;
    const line = built ? 'rgba(229,169,59,0.92)' : 'rgba(229,169,59,0.42)';
    const dim = built ? 'rgba(229,169,59,0.45)' : 'rgba(229,169,59,0.2)';
    const faint = built ? 'rgba(229,169,59,0.24)' : 'rgba(229,169,59,0.12)';
    const gy = L.groundY;
    const teeth = 4;
    const tw = f.w / teeth;
    const toothH = Math.min(44, f.h * 0.13);
    const roofY = f.y + toothH;

    ctx.save();
    ctx.lineJoin = 'miter';

    // 烟囱（画在主体后）
    const chimneys = [f.x + 66, f.x + 112];
    for (const chx of chimneys) {
      ctx.fillStyle = 'rgba(9,15,24,0.9)';
      ctx.fillRect(chx - 9, f.y - 8, 18, roofY - (f.y - 8) + 26);
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(chx - 9, f.y - 8, 18, roofY - (f.y - 8) + 26);
      ctx.strokeStyle = faint;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chx - 9, f.y + 4);
      ctx.lineTo(chx + 9, f.y + 4);
      ctx.moveTo(chx - 9, f.y + 16);
      ctx.lineTo(chx + 9, f.y + 16);
      ctx.stroke();
    }

    // 主体（带锯齿屋顶）
    ctx.beginPath();
    ctx.rect(f.x, roofY, f.w, gy - roofY);
    ctx.fillStyle = built ? 'rgba(10,16,25,0.9)' : 'rgba(8,13,20,0.55)';
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = 2.2;
    if (!built) ctx.setLineDash([9, 7]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(f.x, roofY);
    for (let i = 0; i < teeth; i++) {
      const x0 = f.x + i * tw;
      ctx.lineTo(x0, f.y);
      ctx.lineTo(x0 + tw, roofY);
    }
    ctx.closePath();
    if (built) {
      ctx.fillStyle = 'rgba(229,169,59,0.06)';
      ctx.fill();
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    ctx.stroke();

    // 楼层横线
    const bodyH = gy - roofY;
    ctx.strokeStyle = dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i <= 3; i++) {
      const y = roofY + (bodyH * i) / 4;
      ctx.moveTo(f.x + 2, y);
      ctx.lineTo(f.x + f.w - 2, y);
    }
    ctx.stroke();

    // 结构立柱
    ctx.strokeStyle = faint;
    ctx.beginPath();
    for (let i = 1; i < 8; i++) {
      const x = f.x + (f.w * i) / 8;
      ctx.moveTo(x, roofY + 2);
      ctx.lineTo(x, gy - 2);
    }
    ctx.stroke();

    // 窗格（运行态格栅感）
    if (built) {
      ctx.fillStyle = 'rgba(229,169,59,0.26)';
      const cols = 8;
      const rows = 3;
      const cw = (f.w - 40) / cols;
      for (let r = 0; r < rows; r++) {
        const y = roofY + 18 + ((bodyH - 34) * r) / (rows - 1) + 4;
        for (let c = 0; c < cols; c++) {
          if (r === 2 && c > 5) continue;
          ctx.fillRect(f.x + 20 + c * cw + 4, y, cw - 9, 8);
        }
      }
    }

    // 塔吊（桅杆 + 起重臂 + 吊索）
    const mastX = f.x + f.w - 40;
    const jibY = roofY - 46;
    const jibTip = f.x + f.w + 18;
    ctx.strokeStyle = built ? 'rgba(229,169,59,0.85)' : 'rgba(229,169,59,0.36)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(mastX, roofY + 24);
    ctx.lineTo(mastX, jibY);
    ctx.moveTo(mastX - 22, jibY + 6);
    ctx.lineTo(jibTip, jibY);
    ctx.moveTo(mastX, jibY - 16);
    ctx.lineTo(mastX + 40, jibY + 1);
    ctx.moveTo(mastX, jibY - 16);
    ctx.lineTo(mastX - 18, jibY + 5);
    ctx.stroke();
    const sway = Math.sin(t * 0.8) * 5;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mastX + 62, jibY + 1);
    ctx.lineTo(mastX + 62 + sway, jibY + 38);
    ctx.stroke();
    ctx.fillStyle = built ? 'rgba(229,169,59,0.85)' : 'rgba(229,169,59,0.36)';
    ctx.fillRect(mastX + 58 + sway, jibY + 38, 8, 8);

    // 烟囱蒸汽：低透明度上浮小团
    if (built) {
      for (let c = 0; c < chimneys.length; c++) {
        for (let i = 0; i < 3; i++) {
          const age = (t * 0.36 + i * 0.33 + c * 0.17) % 1;
          const px = chimneys[c] + Math.sin(age * 4 + i) * 7 + age * 14;
          const py = f.y - 14 - age * 62;
          const r = 8 + age * 16;
          ctx.fillStyle = `rgba(190,215,235,${(0.07 * (1 - age)).toFixed(4)})`;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 生产扫描光束：factoryProgress 在推进时一条青色竖向扫描线
    if (built) {
      const prog = st.pipeline.factoryProgress ?? 0;
      if (prog > 0.005 && prog < 0.995) {
        const sx = f.x + 14 + ((t * 0.22) % 1) * (f.w - 28);
        ctx.strokeStyle = 'rgba(41,199,232,0.30)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx, roofY + 6);
        ctx.lineTo(sx, gy - 6);
        ctx.stroke();
      }
      // 刚完成升级：琥珀色自上而下扫光
      const up = st.gameTimeSec - sim.fx.upgradeAt;
      if (up >= 0 && up < 0.9) {
        const p = up / 0.9;
        const y = lerp(roofY, gy, p);
        ctx.strokeStyle = `rgba(229,169,59,${(0.85 * (1 - p * 0.6)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(f.x + 3, y);
        ctx.lineTo(f.x + f.w - 3, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ───────────────────────────── 中区：轨道 / 发射台 ─────────────────────────────

  private drawRail(ctx: Ctx, sim: GameSimulation, L: SceneLayout, t: number): void {
    void sim;
    const y = L.groundY - 9;
    const xa = L.factory.x + L.factory.w + 4;
    const xb = L.rocket.cx - 8;
    ctx.save();
    ctx.strokeStyle = 'rgba(150,180,205,0.50)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(xa, y);
    ctx.lineTo(xb, y);
    ctx.moveTo(xa, y + 4);
    ctx.lineTo(xb, y + 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(150,180,205,0.26)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = xa; x <= xb; x += 16) {
      ctx.moveTo(x, y - 1);
      ctx.lineTo(x, y + 6);
    }
    ctx.stroke();

    const ka = this.kitAnim;
    if (ka) {
      const tau = clamp((t - ka.t0) / CARGO_TRAVEL_SEC, 0, 1);
      const e = tau < 0.5 ? 2 * tau * tau : 1 - Math.pow(-2 * tau + 2, 2) / 2;
      const kx = lerp(xa + 16, L.rocket.cx - 2, e);
      const kh = Math.round(clamp(L.rocket.height * 0.3, 72, 280));
      // 轨道上的拖车
      drawRoundRect(ctx, kx - 22, y - 6, 44, 10, { radius: 3, fill: 'rgba(15,27,41,0.95)', stroke: 'rgba(150,180,205,0.55)', lw: 1.2 });
      ctx.save();
      ctx.globalAlpha = 0.92;
      drawRocketArt(ctx, ka.rocketId, kx, y - 4, kh, t, { ghost: 0.3 });
      ctx.restore();
      ctx.fillStyle = 'rgba(127,228,247,0.75)';
      ctx.beginPath();
      ctx.arc(kx, y + 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPad(ctx: Ctx, L: SceneLayout, t: number, st: GameState, rid: RocketId): void {
    const pad = st.pipeline.pads.pad1;
    const { cx, baseY, height, towerX, towerW } = L.rocket;
    const towerTop = L.rocket.towerTop;
    const gy = L.groundY;
    const scale = height / ROCKETS[rid].heightPx;

    ctx.save();
    ctx.lineJoin = 'miter';

    // 发射台基座（梯形 + 导流槽）
    ctx.fillStyle = '#0A121C';
    ctx.strokeStyle = 'rgba(130,185,225,0.52)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 104, gy);
    ctx.lineTo(cx - 86, baseY);
    ctx.lineTo(cx + 86, baseY);
    ctx.lineTo(cx + 104, gy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(130,185,225,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -3; i <= 3; i++) {
      ctx.moveTo(cx + i * 18, baseY + 3);
      ctx.lineTo(cx + i * 22, gy - 3);
    }
    ctx.stroke();

    // 格构塔：两根主竖梁 + 横档 + X 斜撑
    ctx.strokeStyle = 'rgba(176,200,220,0.86)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(towerX, gy);
    ctx.lineTo(towerX, towerTop);
    ctx.moveTo(towerX + towerW, gy);
    ctx.lineTo(towerX + towerW, towerTop);
    ctx.stroke();
    const n = Math.max(4, Math.round((gy - towerTop) / 42));
    ctx.strokeStyle = 'rgba(159,184,204,0.44)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const y = lerp(gy, towerTop, i / n);
      ctx.moveTo(towerX, y);
      ctx.lineTo(towerX + towerW, y);
      if (i < n) {
        const y2 = lerp(gy, towerTop, (i + 1) / n);
        ctx.moveTo(towerX, y);
        ctx.lineTo(towerX + towerW, y2);
        ctx.moveTo(towerX + towerW, y);
        ctx.lineTo(towerX, y2);
      }
    }
    ctx.stroke();

    // 塔顶天线与障碍灯：倒计时/点火时转为高频暖红闪烁
    const hot = pad.countdownSec > 0 || pad.holdSec > 0 || Boolean(this.launch);
    const beacon = hot ? 0.55 + 0.45 * Math.sin(t * 18) : 0.3 + 0.35 * Math.pow(Math.abs(Math.sin(t * 1.6)), 8);
    ctx.strokeStyle = 'rgba(176,200,220,0.78)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(towerX + towerW / 2, towerTop);
    ctx.lineTo(towerX + towerW / 2, towerTop - 20);
    ctx.stroke();
    ctx.fillStyle = hot ? `rgba(255,132,104,${beacon.toFixed(3)})` : `rgba(229,96,77,${beacon.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(towerX + towerW / 2, towerTop - 24, 4, 0, Math.PI * 2);
    ctx.fill();

    // 双摆臂：贴合箭体 → 收回至塔侧
    const armFrom = towerX + towerW;
    for (const frac of [0.4, 0.63]) {
      const ay = baseY - height * frac;
      // R1.6：箭体瘦身后摆臂仍以圆头端点精准相切箭体左外缘（误差 0px，见 armContactTipX）。
      const touchX = armContactTipX(rid, cx, frac, height);
      const tipX = lerp(touchX, armFrom + 14, clamp(this.armRetract, 0, 1));
      ctx.strokeStyle = C_STEEL;
      ctx.lineCap = 'round';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(armFrom, ay);
      ctx.lineTo(tipX, ay);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(232,242,250,0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(armFrom, ay - 3);
      ctx.lineTo(tipX, ay - 3);
      ctx.stroke();
      ctx.fillStyle = '#0F1B29';
      ctx.strokeStyle = 'rgba(176,200,220,0.8)';
      ctx.lineWidth = 1.4;
      ctx.fillRect(armFrom - 7, ay - 7, 14, 14);
      ctx.strokeRect(armFrom - 7, ay - 7, 14, 14);
    }

    // 火箭本体与发射动画
    const launchP = this.launch ? (st.gameTimeSec - this.launch.at) / LAUNCH_ANIM_SEC : null;
    const launching = launchP !== null && launchP >= 0 && launchP <= 1;
    const onPad = pad.rocketOnPad && !pad.flight && !this.launch;
    let lift = 0;
    let burn = 0;
    let fade = 1;
    if (launching && launchP !== null) {
      lift = Math.pow(clamp((launchP - 0.1) / 0.9, 0, 1), 2.2) * (L.bandH + height + 160);
      burn = clamp(launchP / 0.06, 0, 1) * (1 - clamp((launchP - 0.78) / 0.22, 0, 1));
      fade = 1 - clamp((launchP - 0.8) / 0.2, 0, 1);
    } else if (pad.rocketOnPad && !pad.flight) {
      if (pad.countdownSec > 0) burn = 0.06 + 0.03 * Math.sin(t * 20);
      else if (pad.holdSec > 0) burn = clamp(pad.holdSec / 1.6, 0.2, 1) * 0.86;
    }

    const showRocket = pad.rocketOnPad && (onPad || launching);
    const drawLift = onPad ? 0 : lift;
    const drawBurn = onPad ? 0 : burn;
    if (showRocket) {
      ctx.save();
      ctx.globalAlpha = clamp(fade, 0, 1);
      drawRocketArt(ctx, rid, cx, baseY, height, t, { flame: 0, lift: drawLift });
      ctx.restore();

      // 锐利分层矢量火焰（外橙 / 中金 / 芯冰白），低亮度不过曝
      if (drawBurn > 0.02) {
        const ny = baseY - drawLift + 2;
        const flen = height * 0.24 * drawBurn * (0.94 + 0.06 * Math.sin(t * 37));
        const wob = Math.sin(t * 29) * 2.4;
        const layer = (s: number, color: string): void => {
          const len = flen * s;
          const w = 15 * s;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(cx - w, ny);
          ctx.quadraticCurveTo(cx - w * 0.72, ny + len * 0.42, cx + wob * 0.4, ny + len);
          ctx.quadraticCurveTo(cx + w * 0.72, ny + len * 0.42, cx + w, ny);
          ctx.closePath();
          ctx.fill();
        };
        layer(1.0, 'rgba(255,140,66,0.60)');
        layer(0.72, 'rgba(255,196,107,0.78)');
        layer(0.44, 'rgba(234,248,255,0.92)');
      }

      // 柔和分层白雾（径向渐变小团，低 alpha）
      const mist = drawBurn > 0.04 ? Math.min(1, drawBurn + 0.35) : pad.countdownSec > 0 ? 0.32 : 0;
      if (mist > 0.02 && onPad) {
        for (let i = 0; i < 9; i++) {
          const age = (t * 0.4 + i * 0.137) % 1;
          const side = i % 2 === 0 ? -1 : 1;
          const ox = cx + side * (28 + age * (128 + i * 5)) + Math.sin(t * 1.3 + i) * 6;
          const oy = gy - 8 - age * 30 + Math.cos(t * 1.1 + i * 1.7) * 6;
          const r = 26 + age * 64;
          const a = 0.075 * (1 - age) * mist;
          if (a <= 0.0005) continue;
          const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
          g.addColorStop(0, `rgba(232,244,252,${a.toFixed(4)})`);
          g.addColorStop(1, 'rgba(232,244,252,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(ox, oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 倒计时：箭体正上方冰青数字 3 → 2 → 1
      if (!this.launch && pad.countdownSec > 0 && pad.rocketOnPad) {
        const digit = clamp(Math.ceil(pad.countdownSec), 1, 9);
        const frac = pad.countdownSec - Math.floor(pad.countdownSec);
        const dy = L.rocket.topY - 56;
        ctx.save();
        ctx.shadowColor = 'rgba(41,199,232,0.5)';
        ctx.shadowBlur = 14;
        drawText(ctx, String(digit), cx, dy + (frac - 0.5) * 8, {
          size: 94,
          weight: 900,
          color: '#BFEFFF',
          align: 'center',
          baseline: 'middle',
          mono: true,
        });
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // ───────────────────────────── 舞台无底框微字 ─────────────────────────────

  private drawStageLabels(
    ctx: Ctx,
    L: SceneLayout,
    st: GameState,
    rid: RocketId,
    recoveryChance: number,
  ): void {
    const gy = L.groundY;
    // 左侧微字最大宽度：不得越过塔架左缘
    const towerLeft = L.rocket.towerX;
    const maxRight = Math.min(towerLeft - 12, L.rocket.cx - 40);

    // 工厂：一行微字（生产读秒 / 就绪）
    let factoryText = '工厂  未建';
    if (st.facilities.factory.built) {
      const prog = st.pipeline.factoryProgress ?? 0;
      const remain = Math.max(0, (1 - prog) / 2.2);
      factoryText = remain > 0.05 ? `工厂  ${Math.ceil(remain)}s` : '工厂  就绪';
    }
    this.microText(ctx, factoryText, 44, L.factory.y - 34, {
      color: 'rgba(229,169,59,0.92)',
      maxWidth: Math.max(60, maxRight - 44),
    });

    // 发射台：右上侧已装读数 + 等级微标
    const pad = st.pipeline.pads.pad1;
    const need = ROCKETS[rid].partsNeeded;
    const installed = pad.rocketOnPad ? need : Math.min(need, Math.floor(pad.buildParts));
    const lx = L.dividerX - 14;
    const ly = L.rocket.topY + 30;
    this.microText(ctx, `发射台 ${installed}/${need}`, lx, ly, { align: 'right', color: C_DIM });
    const maxLv = st.facilities.pad1.built
      ? Math.max(...FACILITIES.pad1.tracks.map((tr) => st.facilities.pad1.tracks[tr.id] ?? 0))
      : 0;
    const label = `▲ Lv.${maxLv}`;
    this.microText(ctx, label, lx, ly + 28, { align: 'right', size: 20, color: 'rgba(127,228,247,0.62)' });

    // 回收台：成功率 + 近海标签（纯文字，无框无底）
    this.microText(ctx, `回收台 ${Math.round(recoveryChance * 100)}%`, L.W - 24, L.rec.topY - 64, {
      align: 'right',
      color: 'rgba(94,166,216,0.95)',
    });
    this.microText(ctx, '近海回收区', L.W - 24, gy + 62, { align: 'right', color: 'rgba(127,157,180,0.72)' });
  }

  private microText(
    ctx: Ctx,
    text: string,
    x: number,
    y: number,
    opts: { align?: CanvasTextAlign; color?: string; size?: number; maxWidth?: number } = {},
  ): void {
    drawText(ctx, text, x, y, {
      size: opts.size ?? 22,
      weight: 600,
      mono: true,
      color: opts.color ?? C_DIM,
      align: opts.align ?? 'left',
      baseline: 'middle',
      letterSpacing: 1.2,
      maxWidth: opts.maxWidth,
      minSize: opts.maxWidth ? 15 : undefined,
    });
  }

  // ───────────────────────────── 地下货运隧道 ─────────────────────────────

  private drawTunnel(
    ctx: Ctx,
    sim: GameSimulation,
    L: SceneLayout,
    t: number,
    rid: RocketId,
    st: GameState,
  ): void {
    void sim;
    const slot = st.pipeline.pads.pad1;
    const need = ROCKETS[rid].partsNeeded;
    const installed = slot.rocketOnPad ? need : Math.min(need, Math.floor(slot.buildParts));
    const x0 = 60;
    // R1.6：右端略收，让 90° 立管恰好折入发射台底座右肋
    const x1 = 668;
    const y0 = L.groundY + 24;
    const th = 54;
    const y1 = y0 + th;
    const cy = y0 + th / 2;

    ctx.save();
    // 隧道双壁（青色虚线圆角框）
    drawRoundRect(ctx, x0, y0, x1 - x0, th, {
      radius: 10,
      fill: 'rgba(41,199,232,0.045)',
      stroke: 'rgba(41,199,232,0.58)',
      lw: 2,
      dash: [10, 8],
    });
    // 中心导轨
    ctx.strokeStyle = 'rgba(41,199,232,0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + 16, cy);
    ctx.lineTo(x1 - 16, cy);
    ctx.stroke();

    // 移动发光六边形载荷
    for (let i = 0; i < 4; i++) {
      const ph = cargoPhase(t, 4.2, i, 4);
      const hx = x0 + 34 + ph * (x1 - x0 - 96);
      const edge = ph < 0.05 || ph > 0.95;
      ctx.save();
      ctx.globalAlpha = edge ? 0.28 : 1;
      ctx.shadowColor = 'rgba(41,199,232,0.9)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = 'rgba(41,199,232,0.20)';
      ctx.strokeStyle = C_CYAN_SOFT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = Math.PI / 6 + (k * Math.PI) / 3;
        const px = hx + Math.cos(ang) * 13;
        const py = cy + Math.sin(ang) * 13;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // R1.6：隧道右端 90° 向上折入发射台底座的青色虚线立管，打通「地下运输 → 垂直装填」动线
    const riserX = Math.min(x1 - 26, L.rocket.cx + 82);
    const riserTop = L.rocket.baseY + 2;
    const bendR = 18;
    ctx.save();
    ctx.strokeStyle = 'rgba(41,199,232,0.82)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(riserX - bendR - 26, cy);
    ctx.lineTo(riserX - bendR, cy);
    ctx.arc(riserX - bendR, cy - bendR, bendR, Math.PI / 2, 0, true);
    ctx.lineTo(riserX, riserTop);
    ctx.stroke();
    ctx.setLineDash([]);
    // 折入端箭头：指向发射台底座内部的装填井
    ctx.fillStyle = 'rgba(127,228,247,0.95)';
    ctx.beginPath();
    ctx.moveTo(riserX, riserTop - 9);
    ctx.lineTo(riserX - 6.5, riserTop + 1);
    ctx.lineTo(riserX + 6.5, riserTop + 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 发射台垂直装填井（隧道 → 箭体）
    const px = L.rocket.cx;
    ctx.strokeStyle = 'rgba(41,199,232,0.42)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(px - 20, y0 + 4);
    ctx.lineTo(px - 20, L.groundY - 10);
    ctx.moveTo(px + 20, y0 + 4);
    ctx.lineTo(px + 20, L.groundY - 10);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!slot.rocketOnPad && !slot.flight) {
      const ph = (t * 0.8) % 1;
      const py = lerp(y1 - 8, L.groundY - 14, ph);
      ctx.save();
      ctx.shadowColor = C_CYAN;
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#BFF2FF';
      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 已装读数：隧道右下方，完整落在舞台带内
    this.microText(ctx, `已装 ${installed}/${need}`, x1 - 6, y1 + 21, {
      align: 'right',
      size: 22,
      color: installed >= need ? 'rgba(127,228,247,0.92)' : C_DIM,
    });
    ctx.restore();
  }

  // ───────────────────────────── 天气氛围（极轻量） ─────────────────────────────

  private drawWeather(ctx: Ctx, L: SceneLayout, t: number, weatherId: string): void {
    const span = Math.max(1, L.groundY - L.bandTop - 40);
    ctx.save();
    if (weatherId === 'storm') {
      ctx.strokeStyle = 'rgba(90,150,200,0.15)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 48; i++) {
        const sx = (i * 89.7 + 31) % L.W;
        const sy = L.bandTop + ((i * 137.3 + t * 560) % span);
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 9, sy + 26);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(140,200,240,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const sx = (i * 131.1 + 17) % L.W;
        const sy = L.bandTop + ((i * 73.9 + t * 340) % span);
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 6, sy + 18);
      }
      ctx.stroke();
    } else if (weatherId === 'jet') {
      ctx.strokeStyle = 'rgba(41,199,232,0.10)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const y = L.bandTop + L.bandH * (0.14 + i * 0.06);
        const off = (t * 60 * (1 + i * 0.3)) % 260;
        ctx.moveTo(60 + off, y);
        ctx.quadraticCurveTo(180 + off, y - 12, 300 + off, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // ───────────────────────────── 粒子与浮字 ─────────────────────────────

  private drawSparks(ctx: Ctx): void {
    if (this.sparks.length === 0) return;
    ctx.save();
    for (const s of this.sparks) {
      ctx.globalAlpha = clamp(s.life / s.max, 0, 1);
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x, s.y, s.size, s.size);
    }
    ctx.restore();
  }

  private drawFloats(ctx: Ctx): void {
    if (this.floats.length === 0) return;
    ctx.save();
    for (const f of this.floats) {
      const age = clamp((this.time - f.born) / f.life, 0, 1);
      const y = f.y - age * 48;
      const a = age < 0.14 ? age / 0.14 : 1 - (age - 0.14) / 0.86;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 6;
      drawText(ctx, f.text, f.x, y, {
        size: 28,
        weight: 800,
        color: f.color,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
    }
    ctx.restore();
  }
}
