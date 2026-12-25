/**
 * R2 飞行界面：原创单指控温冲顶飞行模式（全屏覆盖层）。
 *
 * 视觉延续 R1.5/R1.6 的极简 2D 工程蓝图：深午夜蓝黑底 + 极细 CAD 网格 +
 * 1px 细描边 + 扁平翠绿 / 科技青，绝不使用渐变大药丸。
 * 火箭与坠落一级复用 R1.6 的 drawRocketArt（invScale 极细 CAD 线宽管线）。
 */
import type { Ctx } from '../render/CanvasKit';
import { clamp, drawCircle, drawLine, drawRoundRect, drawText, formatCompact, hexA, measureText, wrapText } from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { FLIGHT_CORRIDOR_UNITS, corridorKm, type FlightPlan } from '../core/flight/mission';
import { FlightSession } from '../core/flight/session';
import { ALTITUDE_MILESTONES } from '../config/milestones';
import { FTUE_FLIGHT_TIP_TEXT, type FtueFlightTipId } from '../config/ftue';
import { ftueFlightTipNeeded, markFtueFlightTipSeen } from '../core/ftue';
import type { GameState } from '../core/types';
import { DS, R } from './design';
import type { HitRegion } from './UIKit';
import { adButtonView } from './AdUi';

/** 飞行界面需要的宿主能力（App 实现）。 */
export interface FlightScreenHost {
  hits: HitRegion[];
  pressedId: string | null;
  /** 当前游戏状态（新手引导一次性微提示读取进度）。 */
  state: GameState;
  sfx(name: string): void;
  haptic(level: 'light' | 'medium' | 'heavy'): void;
  toast(text: string, color?: string): void;
}

/** 柔和烟团粒子（级间分离演出）。 */
interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  grow: number;
  life: number;
  max: number;
}

/** 翻滚下坠的一级箭体。 */
interface FallingStage {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  life: number;
}

/** 结算面板的一次升空结果。 */
export interface FlightOutcomeInfo {
  /** 本次达到的高度（公里）。 */
  altitudeKm: number;
  /** 是否突破目标里程碑。 */
  reached: boolean;
  /** 突破的里程碑名称。 */
  milestoneTitle: string;
  /** 自动领取的里程碑数量。 */
  claimed: number;
  /** 里程碑奖励合计。 */
  cash: number;
  science: number;
  rep: number;
}

/** 结算按钮的动作（由 App 处理广告与重开）。 */
export interface FlightActions {
  retry(): void;
  boostRetry(): void;
  exit(): void;
}

/** 温度分区（绿 → 琥珀 → 红）。 */
const TEMP_GREEN = 0.5;
const TEMP_AMBER = 0.78;

/** 起飞前画面在点火后的停留时长（秒），之后自然淡出。 */
const PREFLIGHT_HOLD_SEC = 2;

/** R3：飞行界面火箭尺寸放大倍率（相对 R2 的 210px 基准）。 */
const ROCKET_SCALE_R3 = 1.6;
/** R3：火箭基准高度（设计坐标 px）。 */
const ROCKET_HEIGHT_R3 = Math.round(210 * ROCKET_SCALE_R3);
/** R3：镜头跟随时，火箭底部保持在走廊高度的比例位置（0–1）。 */
const CAMERA_KEEP_RATIO = 0.42;
/** R3：镜头跟随的平滑时间常数（越大越黏）。 */
const CAMERA_SMOOTH = 5;

export class FlightScreen {
  readonly session: FlightSession;
  /** 本次结果（结算面板数据）。 */
  outcome: FlightOutcomeInfo | null = null;
  private smokes: SmokePuff[] = [];
  private falling: FallingStage[] = [];
  private settleAt = 0;
  private trail: Array<{ x: number; km: number }> = [];
  /** R3：镜头跟随位移（像素，正值表示画面整体下移，火箭保持在可视走廊内）。 */
  private camShift = 0;
  /** R3：一次性微提示（高温 / 低燃料 / 级间分离）已触发状态。 */
  private tipAt: Record<FtueFlightTipId, number> = { heat: -1e9, fuel: -1e9, separation: -1e9 };
  /** R3：微提示是否已被本局消费过（避免同一局反复弹出）。 */
  private tipUsed: Record<FtueFlightTipId, boolean> = { heat: false, fuel: false, separation: false };
  /** R3：级间分离提示是否已被玩家确认。 */
  private sepTipDone = false;

  constructor(plan: FlightPlan, ghost: readonly number[] = []) {
    this.session = new FlightSession(plan, ghost);
  }

  /** 推进会话与演出粒子。 */
  update(dt: number, time: number): void {
    const s = this.session;
    s.update(dt);

    // R3：镜头平滑跟随——火箭爬升越过走廊的可视上限后，镜头逐步下移把它留在画面里。
    const altPx = Math.max(0, this.groundY() - this.rocketBaseY());
    const corridor = Math.max(1, this.groundY() - this.topY());
    const want = Math.max(0, altPx - corridor * CAMERA_KEEP_RATIO);
    this.camShift += (want - this.camShift) * (1 - Math.exp(-dt * CAMERA_SMOOTH));

    // 事件 → 演出
    for (const ev of s.drainEvents()) {
      if (ev.kind === 'ignition') {
        this.spawnSmoke(this.rocketX(), this.groundY(), 16, 1);
      } else if (ev.kind === 'separation') {
        this.spawnSmoke(this.rocketX(), this.rocketBaseY(), 26, 1.5);
        // R3：首次抵达分离窗口 → 触发一次性「级间分离」微提示。
        if (!this.tipUsed.separation) this.tipAt.separation = time;
        this.falling.push({
          x: this.rocketX(),
          y: this.rocketBaseY(),
          vx: (Math.random() - 0.5) * 40,
          vy: 60,
          rot: 0,
          spin: (Math.random() - 0.5) * 2.6,
          life: 0,
        });
      } else if (ev.kind === 'reached') {
        this.spawnSmoke(this.rocketX(), this.rocketBaseY(), 30, 1.8);
      } else if (ev.kind === 'end') {
        this.settleAt = time;
      }
    }

    // 粒子推进
    for (const p of this.smokes) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 42 * dt;
      p.vx *= 0.985;
      p.r += p.grow * dt;
    }
    this.smokes = this.smokes.filter((p) => p.life < p.max);

    for (const f of this.falling) {
      f.life += dt;
      f.vy += 520 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.spin * dt;
    }
    this.falling = this.falling.filter((f) => f.life < 3.2);

    // 本次飞行轨迹（用于界面上的实线航迹）
    if (s.phase === 'flying' || s.phase === 'settled') {
      const last = this.trail[this.trail.length - 1];
      if (!last || Math.abs(last.km - s.currentKm) > 0.02) {
        this.trail.push({ x: this.rocketX() + Math.sin(s.elapsed * 0.7) * 10, km: s.currentKm });
        if (this.trail.length > 240) this.trail.shift();
      }
    }
  }

  // ==========================================================================
  // 布局辅助
  // ==========================================================================

  private rocketX(): number {
    return 508;
  }

  private groundY(): number {
    return this.groundYCache;
  }

  private groundYCache = 1660;

  setViewport(H: number, safeBottom: number): void {
    this.groundYCache = H - safeBottom - 190;
  }

  private topY(): number {
    return this.topYCache;
  }

  private topYCache = 260;

  setTop(y: number): void {
    this.topYCache = y;
  }

  /** 当前高度对应的屏幕纵坐标（标尺刻度 → 画面）。 */
  private altitudeY(km: number): number {
    const target = Math.max(1e-6, this.session.plan.targetKm);
    const ratio = clamp(km / target, 0, 1.08);
    const bottom = this.groundY();
    const top = this.topY();
    return bottom - ratio * (bottom - top);
  }

  /** 火箭底部的屏幕纵坐标。 */
  private rocketBaseY(): number {
    return this.altitudeY(this.session.currentKm);
  }

  /** 是否已进入燃料耗尽的惯性滑行（尾焰必须熄灭）。 */
  private get coasting(): boolean {
    const s = this.session;
    return s.ascent.coasting === true || s.fuel <= 1e-4;
  }

  // ==========================================================================
  // 渲染
  // ==========================================================================

  render(
    ctx: Ctx,
    W: number,
    H: number,
    safeTop: number,
    safeBottom: number,
    time: number,
    host: FlightScreenHost,
    actions: FlightActions,
  ): void {
    this.setViewport(H, safeBottom);
    this.setTop(safeTop + 240);
    const s = this.session;
    const plan = s.plan;

    // ---------- 背景：深午夜蓝黑 + 极细 CAD 网格 ----------
    ctx.fillStyle = DS.bgDeep;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.strokeStyle = DS.grid;
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 90) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 90) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();

    // ---------- 目标里程碑抬头（R3：起飞前画面自带标题与当前高度，抬头让位，避免叠字） ----------
    const preflightAlpha =
      s.phase === 'preflight' ? 1 : clamp(1 - (s.preflightFade - PREFLIGHT_HOLD_SEC) / 0.6, 0, 1);
    const preflightVisible = !flightHeaderVisible(s.phase, s.preflightFade);
    if (!preflightVisible) {
      drawText(ctx, plan.targetTitle, W / 2, safeTop + 52, {
        size: 30, weight: 800, color: DS.ice, align: 'center', baseline: 'middle', maxWidth: 620, minSize: 20,
      });
      drawText(ctx, `目标 ${formatKm(plan.targetKm)} KM`, W / 2, safeTop + 92, {
        size: 24, weight: 700, color: DS.cyan, align: 'center', baseline: 'middle',
      });
    }

    // ---------- 高度标尺（最右缘，通天） ----------
    this.drawRuler(ctx, W, safeTop, host);

    // ---------- 温度条（左） ----------
    this.drawTempBar(ctx, safeTop);

    // ---------- R3：FTUE「飞行提示」步骤锚点（气泡贴靠温度条所在的 HUD 左侧带） ----------
    host.hits.push({
      id: 'flight:tips',
      x: 44,
      y: this.topY() - 46,
      w: 20,
      h: Math.max(120, this.groundY() - this.topY() - 20),
      kind: 'anchor',
    });

    // ---------- 燃料条（右） ----------
    this.drawFuelBar(ctx, W, safeTop);

    // ---------- R3：飞行内一次性微提示（高温 / 低燃料 / 级间分离） ----------
    this.drawFlightTips(ctx, W, H, safeTop, safeBottom, time, host);

    // ---------- 幽灵轨迹（个人历史最佳，淡色虚影） ----------
    this.drawGhost(ctx);

    // ---------- 本次航迹 ----------
    if (this.trail.length > 1) {
      ctx.save();
      ctx.strokeStyle = hexA(DS.cyan, 0.55);
      ctx.lineWidth = 2;
      ctx.beginPath();
      this.trail.forEach((p, i) => {
        const y = this.altitudeY(p.km) + this.camShift;
        if (i === 0) ctx.moveTo(p.x, y);
        else ctx.lineTo(p.x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // ---------- 发射塔（细钢架） ----------
    this.drawTower(ctx, time);

    // ---------- 火箭 ----------
    this.drawRocket(ctx, time);

    // ---------- 分离演出：一级翻滚下坠 + 烟团 ----------
    this.drawFalling(ctx, time);
    this.drawSmokes(ctx);

    // ---------- 底部提示 ----------
    if (s.phase === 'flying') {
      // R3：底部提示的互斥规则收敛到纯函数 flightBottomHints（可单测）。
      for (const h of flightBottomHints({
        phase: s.phase,
        thrusting: s.thrusting,
        coasting: this.coasting,
        overheatGrace: s.ascent.overheatGrace,
      })) {
        const status = h.slot === 'status';
        drawText(ctx, h.text, W / 2, H - safeBottom - (status ? 100 : 62), {
          size: status ? 26 : 24,
          weight: status ? 800 : 700,
          color: status ? (h.text.startsWith('过热') ? DS.red : DS.amber) : s.thrusting ? DS.amber : DS.iceSoft,
          align: 'center',
          baseline: 'middle',
        });
      }
    }

    // ---------- 起飞前极简画面（点火 2 秒后自然淡出） ----------
    if (preflightVisible) {
      this.drawPreflight(ctx, W, H, safeTop, safeBottom, preflightAlpha, time);
    }

    // ---------- 结算面板 ----------
    if (s.phase === 'settled' && this.outcome) {
      this.drawSettlement(ctx, W, H, safeTop, safeBottom, time, host, actions);
    }
  }

  // --------------------------------------------------------------------------
  // 起飞前极简画面
  // --------------------------------------------------------------------------

  private drawPreflight(
    ctx: Ctx,
    W: number,
    H: number,
    safeTop: number,
    safeBottom: number,
    alpha: number,
    time: number,
  ): void {
    ctx.save();
    ctx.globalAlpha = alpha;

    // 顶部：目标里程碑名 + 0 KM
    drawText(ctx, this.session.plan.targetTitle, W / 2, safeTop + 120, {
      size: 34, weight: 800, color: DS.ice, align: 'center', baseline: 'middle', maxWidth: 660, minSize: 22,
    });
    drawText(ctx, '0 KM', W / 2, safeTop + 168, {
      size: 28, weight: 800, color: DS.cyanSoft, align: 'center', baseline: 'middle',
    });

    // 底部：4 个部件 MK 蓝图徽章（R3：整体下移，给「长按点火」提示留出不压箭体的空白带）
    const badges = this.session.plan.badges;
    const bw = 190;
    const gap = 18;
    const total = badges.length * bw + (badges.length - 1) * gap;
    let bx = (W - total) / 2;
    const by = preflightLayout(H, safeBottom).badgeTop;
    for (const b of badges) {
      drawRoundRect(ctx, bx, by, bw, 104, { radius: R.md, fill: hexA(DS.card, 0.92), stroke: DS.stroke, lw: 1 });
      drawPartGlyph(ctx, bx + bw / 2, by + 40, 26, b.id);
      drawText(ctx, b.name, bx + bw / 2, by + 74, {
        size: 21, weight: 700, color: DS.iceSoft, align: 'center', baseline: 'middle', maxWidth: bw - 20, minSize: 15,
      });
      drawText(ctx, b.tierLabel, bx + bw / 2, by + 94, {
        size: 18, weight: 800, color: DS.cyan, align: 'center', baseline: 'middle',
      });
      bx += bw + gap;
    }

    // 微字提示：位于箭体底部与部件徽章之间的空白区（R3）
    drawText(ctx, '长按点火 · 松开降温', W / 2, preflightLayout(H, safeBottom).hintY, {
      size: 22, weight: 700, color: DS.muted, align: 'center', baseline: 'middle',
    });

    ctx.restore();
    void time;
  }

  // --------------------------------------------------------------------------
  // 高度标尺
  // --------------------------------------------------------------------------

  private drawRuler(ctx: Ctx, W: number, safeTop: number, host: FlightScreenHost): void {
    const s = this.session;
    const plan = s.plan;
    const x = W - 62;
    const top = this.topY() - 40;
    const bottom = this.groundY();
    const h = bottom - top;

    // 通天主轴
    drawLine(ctx, x, top, x, bottom, DS.hair, 1.5);

    // 目标里程碑（标尺 0 KM → 目标）
    const target = Math.max(1e-6, plan.targetKm);

    // 当前高度数字的读数板（避免大号数字压住刻度与轴线）
    const cur = clamp(s.currentKm / target, 1e-6, 1);
    const curY = bottom - cur * h;
    const label = formatKm(s.currentKm);
    const numW = measureText(ctx, label, 46, 900);
    const plateW = numW + 30;
    const plateX = x - 26 - plateW + 13;
    const plateH = 78;
    // 读数板整体不得压到地面线以下（起飞前 0 KM 时会被抬回地面上方）
    let numY = curY - 22;
    let kmY = curY + 12;
    let plateY = numY - 30;
    const maxBottom = bottom - 6;
    if (plateY + plateH > maxBottom) {
      const shift = plateY + plateH - maxBottom;
      plateY -= shift;
      numY -= shift;
      kmY -= shift;
    }

    // 刻度：0 → 目标里程碑
    for (let i = 0; i <= 4; i++) {
      const k = i / 4;
      const y = bottom - k * h;
      const major = i % 2 === 0;
      drawLine(ctx, x - (major ? 16 : 9), y, x, y, major ? DS.strokeStrong : DS.stroke, 1);
      // 与大号高度数字重叠的刻度文字让位给读数
      if (major && Math.abs(y - curY) > 40) {
        drawText(ctx, `${formatKm(target * k)}`, x - 22, y, {
          size: 19, weight: 700, color: DS.dim, align: 'right', baseline: 'middle',
        });
      }
    }

    // 当前高度填充（亮青）
    if (cur > 0.001) {
      const y = bottom - cur * h;
      ctx.save();
      ctx.shadowColor = hexA(DS.cyan, 0.5);
      ctx.shadowBlur = 10;
      drawLine(ctx, x, y, x, bottom, DS.cyan, 3);
      ctx.restore();
    }

    // 个人纪录水平虚线
    const best = plan.bestKm;
    if (best > 0.5) {
      const by = bottom - clamp(best / target, 0, 1) * h;
      ctx.save();
      ctx.setLineDash([8, 8]);
      drawLine(ctx, x - 210, by, x, by, hexA(DS.iceSoft, 0.42), 1.4);
      ctx.restore();
      drawText(ctx, `个人纪录 ${formatKm(best)} KM`, x - 300, by, {
        size: 20, weight: 700, color: hexA(DS.iceSoft, 0.72), align: 'right', baseline: 'middle',
      });
    }

    // 当前高度大号冰白数字
    drawRoundRect(ctx, plateX, plateY, plateW, 78, {
      radius: R.sm, fill: 'rgba(6,12,20,0.86)', stroke: DS.hair, lw: 1,
    });
    drawText(ctx, label, x - 13, numY, {
      size: 46, weight: 900, color: DS.ice, align: 'right', baseline: 'middle', maxWidth: 220, minSize: 26,
    });
    drawText(ctx, 'KM', x - 13, kmY, {
      size: 20, weight: 700, color: hexA(DS.cyan, 0.9), align: 'right', baseline: 'middle',
    });

    void host;
  }

  // --------------------------------------------------------------------------
  // 温度条（左）
  // --------------------------------------------------------------------------

  private drawTempBar(ctx: Ctx, safeTop: number): void {
    const s = this.session;
    const x = 44;
    const top = this.topY() - 20;
    const bottom = this.groundY() - 40;
    const h = bottom - top;
    const w = 20;

    // 轨道
    drawRoundRect(ctx, x, top, w, h, { radius: R.xs, fill: 'rgba(11,20,32,0.85)', stroke: DS.stroke, lw: 1 });

    // 分区刻度（绿 / 琥珀 / 红）
    const zones: Array<[number, string]> = [
      [TEMP_GREEN, hexA(DS.green, 0.5)],
      [TEMP_AMBER, hexA(DS.amber, 0.6)],
    ];
    for (const [k, color] of zones) {
      const y = bottom - k * h;
      drawLine(ctx, x - 6, y, x + w + 6, y, color, 1.2);
    }

    // 温度填充
    const t = s.temp;
    const fh = t * h;
    const color = t >= TEMP_AMBER ? DS.red : t >= TEMP_GREEN ? DS.amber : DS.green;
    if (fh > 1) {
      drawRoundRect(ctx, x + 2, bottom - fh, w - 4, fh, { radius: R.xs, fill: color });
    }

    // 读数
    drawText(ctx, '温度', x + w / 2, top - 26, {
      size: 21, weight: 800, color: DS.iceSoft, align: 'center', baseline: 'middle',
    });
    drawText(ctx, `${Math.round(t * 100)}`, x + w / 2, bottom + 26, {
      size: 24, weight: 800, color: color, align: 'center', baseline: 'middle',
    });

    // 高温提示
    if (t >= TEMP_AMBER) {
      drawText(ctx, t >= 0.95 ? '临界' : '过热', x + w / 2, bottom + 58, {
        size: 19, weight: 800, color: DS.red, align: 'center', baseline: 'middle',
      });
    }
    void safeTop;
  }

  // --------------------------------------------------------------------------
  // 燃料条（右）
  // --------------------------------------------------------------------------

  private drawFuelBar(ctx: Ctx, W: number, safeTop: number): void {
    const s = this.session;
    const x = W - 296;
    const top = this.topY() - 20;
    const bottom = this.groundY() - 40;
    const h = bottom - top;
    const w = 20;

    drawRoundRect(ctx, x, top, w, h, { radius: R.xs, fill: 'rgba(11,20,32,0.85)', stroke: DS.stroke, lw: 1 });

    const f = s.fuel;
    const fh = f * h;
    if (fh > 1) {
      ctx.save();
      ctx.shadowColor = hexA(DS.cyan, 0.4);
      ctx.shadowBlur = 8;
      drawRoundRect(ctx, x + 2, bottom - fh, w - 4, fh, { radius: R.xs, fill: DS.cyan });
      ctx.restore();
    }

    // 低空起飞段：燃料消耗的平滑保护窗口
    if (s.phase === 'flying' && s.elapsed < PREFLIGHT_HOLD_SEC) {
      const y = bottom - (s.elapsed / PREFLIGHT_HOLD_SEC) * h;
      ctx.save();
      ctx.setLineDash([6, 6]);
      drawLine(ctx, x - 8, y, x + w + 8, y, hexA(DS.amber, 0.75), 1.4);
      ctx.restore();
      drawText(ctx, '起飞保护', x + w / 2, top - 26, {
        size: 20, weight: 800, color: DS.amber, align: 'center', baseline: 'middle',
      });
    } else {
      drawText(ctx, '燃料', x + w / 2, top - 26, {
        size: 21, weight: 800, color: DS.iceSoft, align: 'center', baseline: 'middle',
      });
    }

    drawText(ctx, `${Math.round(f * 100)}`, x + w / 2, bottom + 26, {
      size: 24, weight: 800, color: f > 0.15 ? DS.cyan : DS.amber, align: 'center', baseline: 'middle',
    });
    void safeTop;
  }

  /**
   * R3：飞行内一次性微提示。
   * - 高温 / 低燃料：非阻塞，短暂浮现后自动淡出；
   * - 级间分离：首次抵达分离窗口时允许 1 次轻量可点击确认（不打断飞行）。
   */
  private drawFlightTips(
    ctx: Ctx,
    W: number,
    H: number,
    safeTop: number,
    safeBottom: number,
    time: number,
    host: FlightScreenHost,
  ): void {
    const s = this.session;
    const st = host.state;
    if (!st) return;
    if (s.phase !== 'flying' && s.phase !== 'preflight') return;

    // 触发判定
    if (!this.tipUsed.heat && s.temp >= TEMP_AMBER && ftueFlightTipNeeded(st, 'heat')) {
      this.tipUsed.heat = true;
      this.tipAt.heat = time;
      markFtueFlightTipSeen(st, 'heat');
    }
    if (!this.tipUsed.fuel && s.fuel <= 0.25 && ftueFlightTipNeeded(st, 'fuel')) {
      this.tipUsed.fuel = true;
      this.tipAt.fuel = time;
      markFtueFlightTipSeen(st, 'fuel');
    }

    // R4：所有飞行内微提示统一收进**左侧 HUD 带**（温度条右侧 x=84，宽 330），
    // 纵向堆叠、互不重叠；绝不进入中轴（箭体中心 x≈508 / 一级分离演出区），
    // 避免长按点火升空后遮挡箭体与分离演出。
    const bandX = 84;
    const bandW = 330;
    let stackY = this.topY() + 30;

    // 高温提示：左侧 HUD 带，自动淡出
    if (this.tipAt.heat > -1e8) {
      const age = time - this.tipAt.heat;
      const alpha = age < 0.18 ? age / 0.18 : age > 4.2 ? Math.max(0, 1 - (age - 4.2) / 0.4) : 1;
      if (alpha > 0.02) {
        const h = this.drawTipCard(ctx, bandX, stackY, bandW, FTUE_FLIGHT_TIP_TEXT.heat, alpha, DS.red);
        stackY += h + 14;
      }
    }

    // 低燃料提示：同样收进左侧 HUD 带（不再压燃料条与中轴）
    if (this.tipAt.fuel > -1e8) {
      const age = time - this.tipAt.fuel;
      const alpha = age < 0.18 ? age / 0.18 : age > 4.2 ? Math.max(0, 1 - (age - 4.2) / 0.4) : 1;
      if (alpha > 0.02) {
        const h = this.drawTipCard(ctx, bandX, stackY, bandW, FTUE_FLIGHT_TIP_TEXT.fuel, alpha, DS.cyan);
        stackY += h + 14;
      }
    }

    // 级间分离提示：左侧 HUD 带，一次轻量点击确认（6.5s 后自动淡出，不阻塞飞行）
    if (this.tipUsed.separation && !this.sepTipDone && this.tipAt.separation > -1e8) {
      const age = time - this.tipAt.separation;
      const alpha = age > 6.5 ? Math.max(0, 1 - (age - 6.5) / 0.5) : 1;
      if (alpha > 0.02) {
        const x = bandX;
        const y = stackY;
        const h = this.drawTipCard(ctx, x, y, bandW, FTUE_FLIGHT_TIP_TEXT.separation, alpha, DS.cyan, 66);
        const bw = 150;
        const bh = 48;
        const bx = x + bandW - 22 - bw;
        const by = y + h - 20 - bh;
        const pressed = host.pressedId === 'ftue:tip-separation';
        drawRoundRect(ctx, bx, by + (pressed ? 1 : 0), bw, bh, {
          radius: R.md,
          fill: pressed ? hexA(DS.cyan, 0.16) : 'transparent',
          stroke: DS.cyan,
          lw: 1,
        });
        drawText(ctx, '知道了', bx + bw / 2, by + (pressed ? 1 : 0) + bh / 2, {
          size: 21, weight: 800, color: DS.cyan, align: 'center', baseline: 'middle',
        });
        host.hits.push({
          id: 'ftue:tip-separation',
          x: bx,
          y: by,
          w: bw,
          h: bh,
          kind: 'button',
          onClick: () => {
            this.sepTipDone = true;
            markFtueFlightTipSeen(st, 'separation');
            host.sfx('click');
          },
        });
        stackY += h + 14;
      }
    }
    void H;
    void safeBottom;
    void W;
  }

  /** 蓝图风微提示卡（返回卡片高度）。 */
  private drawTipCard(
    ctx: Ctx,
    x: number,
    y: number,
    w: number,
    tip: { title: string; body: string },
    alpha: number,
    accent: string,
    ackH = 0,
  ): number {
    const lines = wrapText(ctx, tip.body, w - 44, 19, 600, 2);
    const h = 24 + 32 + lines.length * 26 + 18 + ackH;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    drawRoundRect(ctx, x, y, w, h, {
      radius: R.md,
      fill: 'rgba(9,17,27,0.94)',
      stroke: hexA(accent, 0.55),
      lw: 1,
    });
    drawText(ctx, tip.title, x + 22, y + 24 + 14, {
      size: 25, weight: 800, color: accent, baseline: 'middle',
    });
    let ty = y + 24 + 32 + 13;
    for (const line of lines) {
      drawText(ctx, line, x + 22, ty, { size: 19, weight: 600, color: DS.iceSoft, baseline: 'middle' });
      ty += 26;
    }
    ctx.restore();
    return h;
  }

  // --------------------------------------------------------------------------
  // 幽灵轨迹（个人历史最佳）
  // --------------------------------------------------------------------------

  private drawGhost(ctx: Ctx): void {
    const ghost = this.session.ghost;
    if (!ghost || ghost.length < 3) return;
    const plan = this.session.plan;
    const target = Math.max(1e-6, plan.targetKm);
    const bottom = this.groundY();
    const top = this.topY();
    const h = bottom - top;
    ctx.save();
    ctx.setLineDash([10, 12]);
    ctx.strokeStyle = hexA(DS.iceSoft, 0.26);
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < ghost.length; i++) {
      const km = corridorKm(plan, ghost[i] * FLIGHT_CORRIDOR_UNITS);
      const y = bottom - clamp(km / target, 0, 1) * h + this.camShift;
      const x = this.rocketX() - 78 + Math.sin(i * 0.22) * 16;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // 发射塔 / 火箭 / 粒子
  // --------------------------------------------------------------------------

  private drawTower(ctx: Ctx, time: number): void {
    const base = this.groundY();
    const s = this.session;
    const fade = clamp(1 - s.altFraction / 0.16, 0, 1);
    if (fade <= 0.01) return;
    const x = this.rocketX() - 96;
    const h = 300;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.strokeStyle = DS.strokeStrong;
    ctx.lineWidth = 1.4;
    // 主柱
    drawLine(ctx, x - 16, base, x - 16, base - h, DS.strokeStrong, 1.4);
    drawLine(ctx, x + 16, base, x + 16, base - h, DS.strokeStrong, 1.4);
    // 横撑与斜撑
    for (let i = 0; i < 10; i++) {
      const y0 = base - (i * h) / 10;
      const y1 = base - ((i + 1) * h) / 10;
      drawLine(ctx, x - 16, y0, x + 16, y0, DS.stroke, 1);
      drawLine(ctx, x - 16, y0, x + 16, y1, DS.hair, 1);
      drawLine(ctx, x + 16, y0, x - 16, y1, DS.hair, 1);
    }
    // 塔顶避雷针
    drawLine(ctx, x, base - h, x, base - h - 26, DS.strokeStrong, 1.2);
    ctx.restore();
    void time;
  }

  private drawRocket(ctx: Ctx, time: number): void {
    const s = this.session;
    const plan = s.plan;
    const altPx = Math.max(0, this.groundY() - this.rocketBaseY());
    // 镜头跟随：抬升量扣除镜头位移，火箭始终留在可视走廊内。
    const lift = Math.max(0, altPx - this.camShift);
    // R3：燃料耗尽立刻熄火（尾焰归零），只剩惯性滑行。
    const flame = flightFlame({ phase: s.phase, thrusting: s.thrusting, coasting: this.coasting });
    const h = ROCKET_HEIGHT_R3;
    drawRocketArt(ctx, plan.rocketId, this.rocketX(), this.groundY(), h, time, {
      flame,
      lift,
      stageSeparated: s.stage >= 2,
    });
  }

  private drawFalling(ctx: Ctx, time: number): void {
    for (const f of this.falling) {
      const alpha = clamp(1 - f.life / 3.2, 0, 1);
      if (alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(f.x, f.y + this.camShift);
      ctx.rotate(f.rot);
      drawRocketArt(ctx, this.session.plan.rocketId, 0, 0, 150, time + f.life * 2.4, {
        boosterOnly: true,
        flame: 0,
      });
      ctx.restore();
    }
  }

  private drawSmokes(ctx: Ctx): void {
    for (const p of this.smokes) {
      const k = p.life / p.max;
      const alpha = Math.sin(k * Math.PI) * 0.4;
      if (alpha <= 0.01) continue;
      const py = p.y + this.camShift;
      const g = ctx.createRadialGradient(p.x, py, 1, p.x, py, Math.max(2, p.r));
      g.addColorStop(0, hexA('#B8D4EE', alpha));
      g.addColorStop(0.6, hexA('#7FA8CC', alpha * 0.35));
      g.addColorStop(1, hexA('#7FA8CC', 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2, p.r), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private spawnSmoke(x: number, y: number, count: number, scale: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (30 + Math.random() * 120) * scale;
      this.smokes.push({
        x: x + (Math.random() - 0.5) * 26,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.5 - 30 * scale,
        r: (8 + Math.random() * 16) * scale,
        grow: (18 + Math.random() * 26) * scale,
        life: 0,
        max: 1.1 + Math.random() * 1.2,
      });
    }
  }

  // --------------------------------------------------------------------------
  // 结算面板
  // --------------------------------------------------------------------------

  private drawSettlement(
    ctx: Ctx,
    W: number,
    H: number,
    safeTop: number,
    safeBottom: number,
    time: number,
    host: FlightScreenHost,
    actions: FlightActions,
  ): void {
    const o = this.outcome;
    if (!o) return;
    const plan = this.session.plan;
    const cw = 760;
    const ch = 660;
    const cx = (W - cw) / 2;
    const cy = Math.max(safeTop + 40, (H - safeBottom - ch) / 2);
    const appear = clamp((time - this.settleAt) / 0.28, 0, 1);

    ctx.save();
    ctx.globalAlpha = appear;

    // 深底细边蓝图卡片
    drawRoundRect(ctx, cx, cy, cw, ch, { radius: R.lg, fill: 'rgba(7,14,24,0.97)', stroke: DS.strokeStrong, lw: 1 });
    drawLine(ctx, cx + 24, cy + 116, cx + cw - 24, cy + 116, DS.stroke, 1);

    // 标题
    drawText(ctx, `已达到 ${formatKm(o.altitudeKm)} KM`, cx + cw / 2, cy + 62, {
      size: 42, weight: 900, color: DS.ice, align: 'center', baseline: 'middle', maxWidth: cw - 80, minSize: 26,
    });

    // 结果说明
    if (o.reached) {
      drawText(ctx, `突破里程碑 · ${o.milestoneTitle}`, cx + cw / 2, cy + 152, {
        size: 28, weight: 800, color: DS.green, align: 'center', baseline: 'middle', maxWidth: cw - 80, minSize: 20,
      });
      drawText(ctx, `本次领取 ${o.claimed} 个里程碑 · 全局收益 ×${(1 + this.bonusSum()).toFixed(2)}`, cx + cw / 2, cy + 194, {
        size: 23, weight: 700, color: DS.cyan, align: 'center', baseline: 'middle',
      });
    } else {
      const gap = Math.max(0, plan.targetKm - o.altitudeKm);
      drawText(ctx, `距目标还差 ${formatKm(gap)} KM`, cx + cw / 2, cy + 152, {
        size: 28, weight: 800, color: DS.amber, align: 'center', baseline: 'middle', maxWidth: cw - 80, minSize: 20,
      });
      const why = this.endReasonText();
      drawText(ctx, why, cx + cw / 2, cy + 194, {
        size: 23, weight: 700, color: DS.iceSoft, align: 'center', baseline: 'middle',
      });
    }

    // 奖励
    if (o.cash > 0 || o.science > 0 || o.rep > 0) {
      drawText(
        ctx,
        `+¥${formatCompact(o.cash)} · 科研 +${formatCompact(o.science)} · 声誉 +${formatCompact(o.rep)}`,
        cx + cw / 2,
        cy + 244,
        { size: 24, weight: 800, color: DS.iceSoft, align: 'center', baseline: 'middle' },
      );
    }

    // 按钮
    const bw = 620;
    const bx = cx + (cw - bw) / 2;
    let by = cy + 320;

    // 重试（免费，扁平翠绿）
    const retryPressed = host.pressedId === 'flight:retry';
    drawRoundRect(ctx, bx, by, bw, 92, {
      radius: R.md,
      fill: retryPressed ? DS.greenPressed : DS.green,
      stroke: 'rgba(255,255,255,0.08)',
      lw: 1,
    });
    drawText(ctx, '重试', bx + bw / 2, by + 46, {
      size: 32, weight: 900, color: DS.greenInk, align: 'center', baseline: 'middle',
    });
    host.hits.push({ id: 'flight:retry', x: bx, y: by, w: bw, h: 92, kind: 'primary', onClick: actions.retry });
    by += 108;

    // 增程重试（激励视频，次级）
    const boostPressed = host.pressedId === 'flight:boost';
    // R3 激励视频频控：冷却 / 每日上限时置灰并显示剩余时间。
    const adView = adButtonView('flight_range');
    drawRoundRect(ctx, bx, by, bw, 84, {
      radius: R.md,
      fill: adView.enabled ? (boostPressed ? DS.cardPressed : 'rgba(41,199,232,0.08)') : 'rgba(11,20,32,0.85)',
      stroke: adView.enabled ? hexA(DS.cyan, 0.55) : DS.hair,
      lw: 1,
    });
    drawText(ctx, adView.enabled ? '增程重试  ▶  激励视频' : `增程重试  ·  ${adView.hint}`, bx + bw / 2, by + 42, {
      size: 26, weight: 800, color: adView.enabled ? DS.cyan : DS.dim, align: 'center', baseline: 'middle',
    });
    host.hits.push({ id: 'flight:boost', x: bx, y: by, w: bw, h: 84, kind: 'button', onClick: actions.boostRetry });
    by += 100;

    // 返回发射场
    const exitPressed = host.pressedId === 'flight:exit';
    drawText(ctx, '返回发射场', bx + bw / 2, by + 24, {
      size: 25, weight: 700, color: exitPressed ? DS.ice : DS.muted, align: 'center', baseline: 'middle',
    });
    host.hits.push({ id: 'flight:exit', x: bx, y: by, w: bw, h: 48, kind: 'button', onClick: actions.exit });

    ctx.restore();
  }

  private endReasonText(): string {
    const s = this.session;
    if (s.endKind === 'overheat') return '过热迫停 · 隔热罩与尾翼可提升容温';
    if (s.endKind === 'fuelout') return '燃料耗尽 · 惯性滑行结束';
    return '升空结束';
  }

  private bonusSum(): number {
    const claimed = this.claimedList ?? [];
    let sum = 0;
    for (const km of claimed) {
      const m = ALTITUDE_MILESTONES.find((x) => x.km === km);
      if (m) sum += m.bonus;
    }
    return sum;
  }

  /** 结算时写入的已领取里程碑（用于显示全局倍率）。 */
  claimedList: number[] | null = null;
}

/** 公里数格式化：小于 1000 保留 1 位小数，否则取整。 */
export function formatKm(km: number): string {
  const v = Math.max(0, Number.isFinite(km) ? km : 0);
  if (v >= 10000) return formatCompact(v);
  if (v >= 1000) return String(Math.round(v));
  return v.toFixed(1);
}

/**
 * R3 微瑕②：起飞前画面的纵向布局（纯函数，可单测）。
 *
 * 约束（来自 R2 审图）：
 *   - 提示微字必须落在「箭体底座线」与「部件徽章顶边」之间的空白带内，
 *     绝不允许压住箭体；
 *   - 徽章整体下移，保证底部安全区不被侵占。
 */
export function preflightLayout(H: number, safeBottom: number): {
  groundY: number;
  badgeTop: number;
  hintY: number;
  hintHalfHeight: number;
  rocketHeight: number;
} {
  const groundY = H - safeBottom - 190;
  const badgeTop = H - safeBottom - 140;
  const hintY = badgeTop - 26;
  return { groundY, badgeTop, hintY, hintHalfHeight: 12, rocketHeight: ROCKET_HEIGHT_R3 };
}

/**
 * R3 微瑕①：抬头标题是否让位给起飞前画面（避免标题叠字）。
 * 起飞前画面可见期间（含淡出窗口）隐藏抬头标题。
 */
export function flightHeaderVisible(phase: string, preflightFade: number): boolean {
  const alpha =
    phase === 'preflight' ? 1 : clamp(1 - (preflightFade - PREFLIGHT_HOLD_SEC) / 0.6, 0, 1);
  const visible = (phase === 'preflight' || preflightFade < PREFLIGHT_HOLD_SEC + 0.6) && alpha > 0.02;
  return !visible;
}

/** R3 微瑕③：飞行中底部提示的输入。 */
export interface FlightHintInput {
  /** 当前阶段（仅 'flying' 会产生底部提示）。 */
  phase: string;
  /** 是否正在点火（长按中）。 */
  thrusting: boolean;
  /** 是否已进入燃料耗尽的惯性滑行。 */
  coasting: boolean;
  /** 过热宽限累计（>0 表示正在过热倒计时）。 */
  overheatGrace: number;
}

/** R3 微瑕③：底部提示条目（slot 决定纵向位置）。 */
export interface FlightHint {
  text: string;
  slot: 'primary' | 'status';
}

/**
 * R3 微瑕③：底部提示互斥规则（纯函数，可单测）。
 *
 * 规则：
   1. 燃料耗尽（coasting）时**只**显示「燃料耗尽 · 惯性滑行」，
 *      不再出现「长按点火 / 点火中」提示，也不与「过热迫停倒计时」并存；
 *   2. 正常飞行时显示点火提示；过热宽限累计 >0 时追加「过热迫停倒计时」。
 */
export function flightBottomHints(o: FlightHintInput): FlightHint[] {
  if (o.phase !== 'flying') return [];
  if (o.coasting) return [{ text: '燃料耗尽 · 惯性滑行', slot: 'status' }];
  const hints: FlightHint[] = [
    { text: o.thrusting ? '点火中 · 松手降温' : '长按点火 · 松开降温', slot: 'primary' },
  ];
  if (o.overheatGrace > 0) hints.push({ text: '过热迫停倒计时', slot: 'status' });
  return hints;
}

/**
 * R3 微瑕③：尾焰强度（纯函数，可单测）。
 * 燃料耗尽必须立刻熄火（返回 0），只剩惯性滑行。
 */
export function flightFlame(o: { phase: string; thrusting: boolean; coasting: boolean }): number {
  if (o.coasting) return 0;
  if (o.thrusting) return 1;
  return o.phase === 'preflight' ? 0.12 : 0.18;
}

/** 4 部件的极简线框图标（飞行界面用，与研发页同风格）。 */
export function drawPartGlyph(ctx: Ctx, cx: number, cy: number, size: number, id: string): void {
  ctx.save();
  ctx.strokeStyle = DS.cyanSoft;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  switch (id) {
    case 'engine': {
      // 喷管 + 机体
      ctx.moveTo(cx - size * 0.22, cy - size * 0.55);
      ctx.lineTo(cx + size * 0.22, cy - size * 0.55);
      ctx.lineTo(cx + size * 0.12, cy + size * 0.18);
      ctx.lineTo(cx - size * 0.12, cy + size * 0.18);
      ctx.closePath();
      ctx.moveTo(cx - size * 0.12, cy + size * 0.18);
      ctx.lineTo(cx - size * 0.34, cy + size * 0.62);
      ctx.lineTo(cx + size * 0.34, cy + size * 0.62);
      ctx.lineTo(cx + size * 0.12, cy + size * 0.18);
      ctx.moveTo(cx, cy - size * 0.55);
      ctx.lineTo(cx, cy - size * 0.86);
      break;
    }
    case 'fairing': {
      // 整流罩：尖顶 + 两条外形线
      ctx.moveTo(cx, cy - size * 0.86);
      ctx.lineTo(cx + size * 0.42, cy + size * 0.62);
      ctx.lineTo(cx - size * 0.42, cy + size * 0.62);
      ctx.closePath();
      ctx.moveTo(cx - size * 0.28, cy - size * 0.02);
      ctx.lineTo(cx + size * 0.28, cy - size * 0.02);
      break;
    }
    case 'fins': {
      // 尾翼：梯形箭体 + 两片尾翼
      ctx.moveTo(cx - size * 0.18, cy - size * 0.7);
      ctx.lineTo(cx + size * 0.18, cy - size * 0.7);
      ctx.lineTo(cx + size * 0.18, cy + size * 0.2);
      ctx.lineTo(cx - size * 0.18, cy + size * 0.2);
      ctx.closePath();
      ctx.moveTo(cx - size * 0.18, cy + size * 0.2);
      ctx.lineTo(cx - size * 0.62, cy + size * 0.74);
      ctx.moveTo(cx + size * 0.18, cy + size * 0.2);
      ctx.lineTo(cx + size * 0.62, cy + size * 0.74);
      break;
    }
    default: {
      // 隔热罩：弧形热盾 + 焦点
      ctx.moveTo(cx - size * 0.72, cy - size * 0.1);
      ctx.quadraticCurveTo(cx, cy + size * 0.86, cx + size * 0.72, cy - size * 0.1);
      ctx.moveTo(cx - size * 0.72, cy - size * 0.1);
      ctx.lineTo(cx + size * 0.72, cy - size * 0.1);
      ctx.moveTo(cx, cy - size * 0.72);
      ctx.lineTo(cx, cy - size * 0.1);
      break;
    }
  }
  ctx.stroke();
  ctx.restore();
}
