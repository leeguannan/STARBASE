import { COLORS } from '../config/theme';
import { ROCKETS } from '../config/rockets';
import { getSkin, SKINS } from '../config/expeditions';
import { weatherAt } from '../config/v3';
import type { GameSimulation } from '../core/GameSimulation';
import type { FacilityId, PadId, RocketId } from '../core/types';
import {
  clamp,
  drawArc,
  drawCircle,
  drawCornerMarks,
  drawCrosshair,
  drawLine,
  drawRoundRect,
  drawText,
  drawWrappedText,
  easeInOut,
  easeOutCubic,
  fitText,
  font,
  hexA,
  lerp,
  traceRoundRect,
  type Ctx,
} from './CanvasKit';
import { drawIgnitionSmoke, drawRocketArt, umbilicalGeometry } from './RocketArt';
import {
  LAUNCH_ANIM_SEC,
  SCENE_GEO,
  SCENE_H,
  SCENE_W,
  buildSceneModel,
  computeLaunchPose,
  type LaunchPose,
  type SceneFacilityView,
  type SceneModel,
} from './sceneModel';

type Pt = [number, number];
interface SampledPoint {
  x: number;
  y: number;
  angle: number;
}

function samplePolyline(points: readonly Pt[], t: number): SampledPoint {
  const total: number[] = [];
  let sum = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dy = points[i + 1][1] - points[i][1];
    sum += Math.hypot(dx, dy);
    total.push(sum);
  }
  const target = clamp(t, 0, 1) * sum;
  let prev = 0;
  for (let i = 0; i < points.length - 1; i++) {
    if (target <= total[i] || i === points.length - 2) {
      const segLen = total[i] - prev;
      const k = segLen > 0 ? clamp((target - prev) / segLen, 0, 1) : 0;
      const [x1, y1] = points[i];
      const [x2, y2] = points[i + 1];
      return {
        x: lerp(x1, x2, k),
        y: lerp(y1, y2, k),
        angle: Math.atan2(y2 - y1, x2 - x1),
      };
    }
    prev = total[i];
  }
  const last = points[points.length - 1];
  return { x: last[0], y: last[1], angle: 0 };
}

const FUEL_PIPE: Pt[] = [
  [92, 270],
  [34, 270],
  [34, 832],
  [388, 832],
  [388, 862],
];

const TRANSPORT_BLUEPRINT = { x: 318, y: 408, w: 382, h: 132 };

/** 季节化确定性伪随机，用于粒子与星空，避免渲染每帧抖动。 */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function tierOf(f: SceneFacilityView | undefined): number {
  return f ? f.tier : 0;
}

function writeTag(ctx: Ctx, x: number, y: number, text: string, color: string = COLORS.cyan, bg = 'rgba(8,22,39,0.86)'): void {
  const t = fitText(ctx, text, 300, 22, 700, false, 16);
  const w = t.width + 26;
  drawRoundRect(ctx, x, y, w, 36, { fill: bg, stroke: hexA(color, 0.5), lw: 1.4, radius: 8 });
  drawText(ctx, t.text, x + 13, y + 19, { size: t.size, weight: 700, color });
}

export class SceneRenderer {
  private stars: Array<{ x: number; y: number; r: number; a: number; phase: number; speed: number; warm: boolean }> = [];
  private launch: { rocketId: RocketId; pad: PadId; at: number; seq: number } | null = null;
  private seenLaunchSeq = 0;
  private seenTapSeq = 0;
  private tapAt = -999;
  private seenRecoverySeq = 0;
  private recoveryAt = -999;
  private seenRecapSeq = 0;
  private armRetract = 0;
  private time = 0;

  constructor(seed = 7351) {
    let s = seed >>> 0;
    const rnd = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 78; i++) {
      this.stars.push({
        x: rnd() * SCENE_W,
        y: rnd() * SCENE_H,
        r: 1 + rnd() * 2.4,
        a: 0.22 + rnd() * 0.62,
        phase: rnd() * Math.PI * 2,
        speed: 0.4 + rnd() * 1.3,
        warm: rnd() > 0.82,
      });
    }
  }

  /** 每个逻辑帧调用：同步发射、回收、整备与摆臂状态。 */
  update(dt: number, sim: GameSimulation): void {
    const safeDt = clamp(dt, 0, 0.25);
    const state = sim.state;
    const fx = sim.fx;
    const now = state.gameTimeSec;
    this.time += safeDt;
    if (fx.launch && fx.launch.seq !== this.seenLaunchSeq) {
      this.launch = { rocketId: fx.launch.rocketId, pad: fx.launch.pad, at: fx.launch.at, seq: fx.launch.seq };
      this.seenLaunchSeq = fx.launch.seq;
    }
    if (this.launch) {
      const p = (now - this.launch.at) / LAUNCH_ANIM_SEC;
      if (p > 1.16 || p < -0.05) this.launch = null;
    }
    if (fx.tap && fx.tap.seq !== this.seenTapSeq) {
      this.tapAt = fx.tap.at;
      this.seenTapSeq = fx.tap.seq;
    }
    if (fx.recoverySeq !== this.seenRecoverySeq) {
      this.recoveryAt = now;
      this.seenRecoverySeq = fx.recoverySeq;
    }
    const pad1 = state.pipeline.pads.pad1;
    const launchPad1 = this.launch && this.launch.pad === 'pad1' ? this.launch : null;
    let target = 0;
    if (launchPad1) {
      const p = (now - launchPad1.at) / LAUNCH_ANIM_SEC;
      target = p < 0.52 ? 1 : 0;
    } else if (pad1.launchQueued || pad1.holdSec > 0) {
      target = 1;
    }
    const rate = target > this.armRetract ? 7.5 : 2.6;
    this.armRetract += (target - this.armRetract) * Math.min(1, safeDt * rate);
    if (Math.abs(target - this.armRetract) < 0.002) this.armRetract = target;
  }

  /** 主场景渲染（ctx 需已映射到 1032×980 场景坐标系并完成裁剪）。 */
  draw(ctx: Ctx, sim: GameSimulation): void {
    const state = sim.state;
    const fx = sim.fx;
    const now = state.gameTimeSec;
    const model = buildSceneModel(state, sim.stats().facilityLevel);
    const view = (id: FacilityId): SceneFacilityView | undefined => model.facilities.find((f) => f.id === id);

    ctx.save();
    const skin = SKINS.find((x) => x.id === state.activeSkinId) ?? getSkin(state.era);
    const palettes: Record<string, [string, string, string]> = {
      classic: ['#060F1C', '#081627', '#0B1A2E'],
      aurora: ['#021518', '#052229', '#09303A'],
      ember: ['#1B0C0C', '#281310', '#341B15'],
      nebula: ['#100B25', '#191238', '#271C50'],
    };
    const pal = palettes[skin.id] ?? palettes.classic;
    // 纪元涂装：深空底色随已装备的蓝图皮肤实时改变
    const bg = ctx.createLinearGradient(0, 0, 0, SCENE_H);
    bg.addColorStop(0, pal[0]);
    bg.addColorStop(0.45, pal[1]);
    bg.addColorStop(1, pal[2]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SCENE_W, SCENE_H);

    this.drawGrid(ctx, skin.glow, skin.accent);
    this.drawStars(ctx, now);
    this.drawCrescent(ctx);
    this.drawBlueprintLayer(ctx, model, view, now);
    this.drawCryo(ctx, model, sim, view('cryo'), now);
    this.drawFactory(ctx, model, sim, view('factory'), now);
    this.drawTransport(ctx, model, sim, view('transport'), now);
    this.drawVab(ctx, model, sim, view('vab'), now);
    this.drawFuelPipe(ctx, sim, model, now);
    this.drawAsds(ctx, model, sim, view('asds'), now);
    this.drawPad2(ctx, model, sim, view('pad2_deep'), now);
    this.drawPad1(ctx, model, sim, view('pad1'), now);
    this.drawAtmosphere(ctx, sim, now);
    this.drawWeather(ctx, weatherAt(now).id, now);
    this.drawBuildFx(ctx, sim, now);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Background
  // -------------------------------------------------------------------------

  private drawGrid(ctx: Ctx, glow: string = COLORS.cyan, accent: string = COLORS.cyan): void {
    ctx.save();
    for (let x = 0; x <= SCENE_W; x += 43) {
      const major = Math.round(x / 43) % 4 === 0;
      ctx.strokeStyle = major ? hexA(glow, 0.11) : hexA(glow, 0.048);
      ctx.lineWidth = major ? 1.3 : 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, SCENE_H);
      ctx.stroke();
    }
    for (let y = 0; y <= SCENE_H; y += 43) {
      const major = Math.round(y / 43) % 4 === 0;
      ctx.strokeStyle = major ? hexA(glow, 0.11) : hexA(glow, 0.048);
      ctx.lineWidth = major ? 1.3 : 1;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(SCENE_W, y + 0.5);
      ctx.stroke();
    }
    // 图纸坐标刻度
    ctx.strokeStyle = hexA(accent, 0.34);
    ctx.lineWidth = 1.5;
    for (let x = 86; x < SCENE_W; x += 172) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 13);
      ctx.stroke();
    }
    drawText(ctx, 'STARPORT / SECTOR A-01', 22, SCENE_H - 22, {
      size: 17,
      weight: 600,
      mono: true,
      color: 'rgba(143,232,255,0.45)',
    });
    drawText(ctx, 'SCALE 1:240  ·  REV 07', SCENE_W - 22, SCENE_H - 22, {
      size: 17,
      weight: 600,
      mono: true,
      color: 'rgba(143,232,255,0.38)',
      align: 'right',
    });
    ctx.restore();
  }

  private drawStars(ctx: Ctx, t: number): void {
    ctx.save();
    for (const s of this.stars) {
      const tw = 0.62 + 0.38 * Math.sin(t * s.speed + s.phase);
      ctx.globalAlpha = s.a * tw;
      ctx.fillStyle = s.warm ? '#FFE2AE' : '#CDEBFF';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.r > 2.6) {
        ctx.strokeStyle = s.warm ? 'rgba(255,226,174,0.36)' : 'rgba(205,235,255,0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(s.x - s.r * 3.2, s.y);
        ctx.lineTo(s.x + s.r * 3.2, s.y);
        ctx.moveTo(s.x, s.y - s.r * 3.2);
        ctx.lineTo(s.x, s.y + s.r * 3.2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawCrescent(ctx: Ctx): void {
    const cx = 598;
    const cy = 102;
    const r = 34;
    ctx.save();
    const glow = ctx.createRadialGradient(cx - 8, cy + 4, 4, cx, cy, r * 2.6);
    glow.addColorStop(0, 'rgba(255,225,160,0.22)');
    glow.addColorStop(0.5, 'rgba(242,184,75,0.06)');
    glow.addColorStop(1, 'rgba(242,184,75,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, '#FFF2CE');
    g.addColorStop(0.55, '#F2D28C');
    g.addColorStop(1, '#D8A84E');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.32, Math.PI * 1.68, false);
    ctx.arc(cx + r * 0.44, cy - r * 0.12, r * 0.82, Math.PI * 1.56, Math.PI * 0.44, true);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Blueprint layer (unbuilt facilities only)
  // -------------------------------------------------------------------------

  private drawBlueprintLayer(ctx: Ctx, model: SceneModel, view: (id: FacilityId) => SceneFacilityView | undefined, t: number): void {
    const unbuilt = (id: FacilityId): boolean => {
      const v = view(id);
      return !v || v.mode === 'blueprint';
    };
    if (unbuilt('factory')) {
      this.drawBlueprintZone(ctx, SCENE_GEO.factory.x, SCENE_GEO.factory.y, SCENE_GEO.factory.w, SCENE_GEO.factory.h, {
        stage: 1,
        title: '航材制造工厂',
        sub: 'FAB-01 · 箭体 / 发动机部件产线',
        icon: 'factory',
        t,
      });
    }
    if (unbuilt('transport')) {
      const r = TRANSPORT_BLUEPRINT;
      this.drawBlueprintZone(ctx, r.x, r.y, r.w, r.h, {
        stage: 2,
        title: '重载转运轨道',
        sub: 'RAIL-02 · 磁轨重载物流',
        icon: 'rail',
        t,
      });
      // 与蓝图框连接的虚线走向，保持画面语言一致
      ctx.save();
      ctx.setLineDash([7, 8]);
      ctx.strokeStyle = 'rgba(71,209,255,0.28)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(302, 486);
      ctx.lineTo(r.x, 486);
      ctx.stroke();
      ctx.restore();
    }
    if (unbuilt('vab')) {
      this.drawBlueprintZone(ctx, SCENE_GEO.vab.x, SCENE_GEO.vab.y, SCENE_GEO.vab.w, SCENE_GEO.vab.h, {
        stage: 3,
        title: '垂直总装大楼',
        sub: 'VAB-03 · 吊装集成',
        icon: 'vab',
        t,
      });
    }
    if (unbuilt('cryo')) {
      this.drawBlueprintZone(ctx, SCENE_GEO.cryo.x, SCENE_GEO.cryo.y, SCENE_GEO.cryo.w, SCENE_GEO.cryo.h, {
        stage: 4,
        title: '低温推进剂农场',
        sub: 'CRYO-04 · 制取 / 加注 / 脐带塔',
        icon: 'cryo',
        t,
      });
    }
    if (unbuilt('asds')) {
      const r = SCENE_GEO.asds;
      this.drawBlueprintZone(ctx, r.x, r.y, r.w, r.h, {
        stage: 5,
        title: '海上回收平台',
        sub: 'ASDS-05 · 回收 / 翻新船坞',
        icon: 'ship',
        t,
        compact: true,
      });
    }
    if (unbuilt('pad2_deep')) {
      const r = SCENE_GEO.pad2Zone;
      this.drawBlueprintZone(ctx, r.x, r.y, r.w, r.h, {
        stage: 6,
        title: '2 号重型工位 & 测控阵',
        sub: 'PAD-02 · 月球 / 火星 / 深空',
        icon: 'deep',
        t,
      });
    }
    void model;
  }

  private drawBlueprintZone(
    ctx: Ctx,
    x: number,
    y: number,
    w: number,
    h: number,
    opts: {
      stage: number;
      title: string;
      sub: string;
      icon: 'factory' | 'rail' | 'vab' | 'cryo' | 'ship' | 'deep';
      t: number;
      compact?: boolean;
    },
  ): void {
    ctx.save();
    drawRoundRect(ctx, x, y, w, h, {
      fill: 'rgba(8,21,38,0.66)',
      stroke: 'rgba(71,209,255,0.42)',
      lw: 2.2,
      radius: 16,
      dash: [11, 9],
    });
    drawCornerMarks(ctx, x, y, w, h, 22, 'rgba(143,232,255,0.9)', 3.2);

    const padV = opts.compact ? 8 : 22;
    const cx = x + w / 2;
    const cy = y + (opts.compact ? h * 0.46 : h * 0.5) + 2;
    drawCircle(ctx, cx, cy, opts.compact ? 24 : 40, 'rgba(71,209,255,0.035)', 'rgba(71,209,255,0.26)', 1.5);
    drawCrosshair(ctx, cx, cy, opts.compact ? 38 : 64, 'rgba(143,232,255,0.44)', 1.6);
    this.drawMiniIcon(ctx, opts.icon, cx, cy - 5, opts.t, 0.55);

    // Stage 徽标（左上）
    const chipW = 116;
    drawRoundRect(ctx, x + 14, y + 12, chipW, 32, {
      fill: 'rgba(14,35,58,0.92)',
      stroke: 'rgba(242,184,75,0.62)',
      lw: 1.5,
      radius: 7,
    });
    drawText(ctx, `STAGE 0${opts.stage}`, x + 14 + chipW / 2, y + 29, {
      size: 19,
      weight: 700,
      color: COLORS.amber,
      align: 'center',
      mono: true,
    });
    // 蓝图序号条码装饰
    ctx.save();
    ctx.globalAlpha = 0.4;
    for (let i = 0; i < 7; i++) {
      const bh = 8 + ((i * 7 + opts.stage * 3) % 14);
      drawLine(ctx, x + w - 48 + i * 5, y + 16, x + w - 48 + i * 5, y + 16 + bh, 'rgba(143,232,255,0.8)', 2);
    }
    ctx.restore();

    if (opts.compact) {
      const label = fitText(ctx, opts.title, w - 28, 24, 700, false, 18);
      drawText(ctx, label.text, x + 14, y + h - 36, { size: label.size, weight: 700, color: '#D8EEFF' });
      drawText(ctx, opts.sub, x + 14, y + h - 14, { size: 15, weight: 500, color: 'rgba(143,220,255,0.75)' });
    } else {
      const titleSize = fitText(ctx, opts.title, w - 32, 27, 700, false, 19);
      const subSize = fitText(ctx, opts.sub, w - 32, 18, 500, false, 14);
      const baseY = y + h - padV;
      drawText(ctx, subSize.text, cx, baseY - 12, {
        size: subSize.size,
        weight: 500,
        color: 'rgba(143,222,255,0.78)',
        align: 'center',
      });
      drawText(ctx, titleSize.text, cx, baseY - 45, {
        size: titleSize.size,
        weight: 700,
        color: '#D8EEFF',
        align: 'center',
      });
    }
    ctx.restore();
  }

  private drawMiniIcon(ctx: Ctx, kind: string, cx: number, cy: number, t: number, alpha: number): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.fillStyle = 'rgba(71,209,255,0.08)';
    const pulse = 0.75 + 0.25 * Math.sin(t * 1.4);
    if (kind === 'factory') {
      ctx.beginPath();
      ctx.moveTo(-46, 24);
      ctx.lineTo(-46, -2);
      ctx.lineTo(-26, -18);
      ctx.lineTo(-8, -2);
      ctx.lineTo(10, -18);
      ctx.lineTo(28, -2);
      ctx.lineTo(28, 24);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(36, -20, 10, 44);
      ctx.strokeRect(-32, 6, 12, 10);
      ctx.strokeRect(-10, 6, 12, 10);
      ctx.strokeRect(8, 6, 12, 10);
    } else if (kind === 'rail') {
      ctx.beginPath();
      ctx.moveTo(-48, 14);
      ctx.lineTo(8, 14);
      ctx.lineTo(30, -12);
      ctx.lineTo(50, -12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-48, 25);
      ctx.lineTo(15, 25);
      ctx.lineTo(37, -1);
      ctx.lineTo(50, -1);
      ctx.stroke();
      for (let i = -40; i <= 0; i += 12) drawLine(ctx, i, 14, i + 4, 25, COLORS.cyan, 1.8);
      ctx.strokeRect(-22, 2, 22, 9);
      ctx.strokeRect(10, -20, 16, 8);
    } else if (kind === 'vab') {
      ctx.strokeRect(-42, -10, 58, 44);
      ctx.beginPath();
      ctx.moveTo(-42, -10);
      ctx.lineTo(-13, -28);
      ctx.lineTo(16, -10);
      ctx.stroke();
      ctx.strokeRect(44, -34, 8, 62);
      drawLine(ctx, -34, -32, 48, -32, COLORS.cyan, 3);
      drawLine(ctx, 48, -34, 20, -32, hexA(COLORS.cyan, 0.7), 1.6);
      drawLine(ctx, 14, -32, 14, 4 + Math.sin(t * 1.3) * 3, hexA(COLORS.cyan, 0.8), 1.8);
      ctx.strokeRect(4, 2 + Math.sin(t * 1.3) * 3, 20, 10);
      ctx.strokeRect(-26, 4, 14, 30);
    } else if (kind === 'cryo') {
      drawCircle(ctx, -22, 6, 20, 'rgba(71,209,255,0.08)', COLORS.cyan, 2.2);
      drawCircle(ctx, 20, 12, 15, 'rgba(71,209,255,0.08)', COLORS.cyan, 2.2);
      drawLine(ctx, -42, 28, 40, 28, COLORS.cyan, 2.2);
      drawLine(ctx, -22, 26, -22, 34, COLORS.cyan, 2);
      drawLine(ctx, 20, 27, 20, 34, COLORS.cyan, 2);
      drawArc(ctx, -22, 6, 12, Math.PI * 0.15, Math.PI * 0.85, COLORS.cyan, 1.6);
      drawLine(ctx, 34, 16, 46, 16, COLORS.cyan, 2);
      drawLine(ctx, 46, 16, 46, 34, COLORS.cyan, 2);
    } else if (kind === 'ship') {
      ctx.beginPath();
      ctx.moveTo(-46, 4);
      ctx.lineTo(46, 4);
      ctx.lineTo(36, 22);
      ctx.lineTo(-36, 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(-18, -16, 36, 16);
      ctx.beginPath();
      ctx.moveTo(-18, -16);
      ctx.lineTo(-10, -28);
      ctx.lineTo(10, -28);
      ctx.lineTo(18, -16);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const x = -38 + i * 34;
        ctx.beginPath();
        ctx.arc(x, 28, 7, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
    } else {
      // deep: 第二工位 + 测控天线
      drawCircle(ctx, -28, 6, 22, 'rgba(71,209,255,0.06)', COLORS.cyan, 2.2);
      drawCircle(ctx, -28, 6, 12, null, hexA(COLORS.cyan, 0.7), 1.6);
      drawLine(ctx, -56, 6, 0, 6, hexA(COLORS.cyan, 0.7), 1.6);
      drawLine(ctx, -28, -22, -28, 34, hexA(COLORS.cyan, 0.7), 1.6);
      ctx.beginPath();
      ctx.ellipse(28, 2, 15, 24, -0.5, 0, Math.PI * 2);
      ctx.stroke();
      drawLine(ctx, 28, 2, 26 + Math.cos(t) * 3, 28, COLORS.cyan, 2.4);
      drawArc(ctx, 28, 2, 22 * pulse, -1.1, -0.2, hexA(COLORS.cyan, 0.6), 1.5);
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 1 · Factory
  // -------------------------------------------------------------------------

  private drawFactory(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const state = sim.state;
    const fx = sim.fx;
    const tier = tierOf(view);
    const { x, y, w, h } = SCENE_GEO.factory;
    const active = model.factoryActive;
    const left = x + 10;
    const right = x + w - 10;
    const roofY = y + 46;
    const bodyTop = y + 46;
    const bottom = y + h;

    ctx.save();
    // 地面细阴影
    const shadow = ctx.createRadialGradient(x + w / 2, bottom, 10, x + w / 2, bottom, w * 0.62);
    shadow.addColorStop(0, 'rgba(0,0,0,0.5)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadow;
    ctx.fillRect(x - 10, bottom - 8, w + 20, 24);

    // 厂房主体
    const bodyGrad = ctx.createLinearGradient(left, bodyTop, left, bottom);
    bodyGrad.addColorStop(0, '#12314E');
    bodyGrad.addColorStop(0.6, '#0C2238');
    bodyGrad.addColorStop(1, '#09182A');
    ctx.beginPath();
    ctx.rect(left, bodyTop, right - left, bottom - bodyTop);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#8CE7FF';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 锯齿屋顶（4–5 齿随视觉阶数增长）
    const teeth = 4 + Math.min(2, tier > 0 ? 1 : 0) + (tier >= 2 ? 1 : 0);
    const toothW = (right - left) / teeth;
    ctx.beginPath();
    ctx.moveTo(left, bodyTop);
    for (let i = 0; i < teeth; i++) {
      const tx = left + i * toothW;
      ctx.lineTo(tx + toothW * 0.16, roofY - 28);
      ctx.lineTo(tx + toothW * 0.58, roofY - 28);
      ctx.lineTo(tx + toothW * 0.58, bodyTop);
      if (i < teeth - 1) ctx.lineTo(tx + toothW, bodyTop);
    }
    ctx.lineTo(right, bodyTop);
    ctx.closePath();
    const roofGrad = ctx.createLinearGradient(left, roofY - 30, left, bodyTop);
    roofGrad.addColorStop(0, '#225A7F');
    roofGrad.addColorStop(1, '#10304C');
    ctx.fillStyle = roofGrad;
    ctx.fill();
    ctx.strokeStyle = '#A6EEFF';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 厂房灯带窗户
    const winY = bodyTop + 20;
    const winW = 22;
    for (let i = 0; i < 6; i++) {
      const wx = left + 14 + i * 31;
      const flick = 0.65 + 0.35 * Math.sin(t * 1.7 + i * 1.9);
      ctx.fillStyle = i % 3 === 1 ? hexA(COLORS.amber, 0.35 + 0.25 * flick) : hexA('#58D8FF', 0.25 + 0.3 * flick);
      ctx.fillRect(wx, winY, winW, 13);
      ctx.strokeStyle = hexA('#9FEFFF', 0.55);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(wx, winY, winW, 13);
    }
    // 结构分隔线
    ctx.strokeStyle = 'rgba(143,232,255,0.18)';
    ctx.lineWidth = 1.4;
    for (let i = 1; i < 4; i++) {
      const lx = left + ((right - left) / 4) * i;
      ctx.beginPath();
      ctx.moveTo(lx, bodyTop + 42);
      ctx.lineTo(lx, bottom);
      ctx.stroke();
    }

    // 成品出口（右侧）
    const doorX = right - 34;
    const doorY = bottom - 64;
    const doorGrad = ctx.createLinearGradient(doorX, doorY, doorX, bottom);
    doorGrad.addColorStop(0, '#040C16');
    doorGrad.addColorStop(1, hexA(COLORS.amber, 0.28));
    ctx.fillStyle = doorGrad;
    ctx.fillRect(doorX, doorY, 30, 64);
    ctx.strokeStyle = hexA(COLORS.amber, 0.8);
    ctx.lineWidth = 2;
    ctx.strokeRect(doorX, doorY, 30, 64);
    // 门楣警示条
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 === 0 ? COLORS.amber : '#13283F';
      ctx.fillRect(doorX + i * 6, doorY - 8, 6, 5);
    }

    // 成品舱段动画：最近产出时从出口送出，否则静置一个成品
    const age = sim.state.gameTimeSec - fx.factoryAt;
    const emitting = active && age >= 0 && age < 1.25;
    const k = emitting ? age / 1.25 : 0;
    const modX = emitting ? lerp(right + 2, right + 36, easeOutCubic(k)) : right + 8;
    const modY = bottom - 24;
    this.drawCapsuleModule(ctx, modX, modY, 34, 15, emitting ? 1 - k * 0.35 : 0.9);

    // 视觉阶数附加结构
    if (tier >= 1) {
      // 第二排通风烟囱与蒸汽
      ctx.fillStyle = '#143552';
      ctx.strokeStyle = '#A6EEFF';
      ctx.lineWidth = 1.8;
      ctx.fillRect(left + 176, roofY - 46, 16, 28);
      ctx.strokeRect(left + 176, roofY - 46, 16, 28);
      for (let i = 0; i < 4; i++) {
        const pk = (t * 0.32 + i * 0.25) % 1;
        const px = left + 184 + Math.sin(pk * 4 + i) * 8;
        const py = roofY - 50 - pk * 34;
        drawCircle(ctx, px, py, 5 + pk * 10, `rgba(190,235,255,${(1 - pk) * 0.16})`);
      }
    }
    if (tier >= 2) {
      // 高架管廊与控制室
      ctx.strokeStyle = hexA(COLORS.cyan, 0.75);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(left + 8, bodyTop + 46);
      ctx.lineTo(right - 40, bodyTop + 46);
      ctx.stroke();
      for (let i = 0; i < 7; i++) {
        const bx = left + 10 + i * 30;
        ctx.beginPath();
        ctx.moveTo(bx, bodyTop + 46);
        ctx.lineTo(bx + 12, bodyTop + 60);
        ctx.stroke();
      }
      ctx.fillStyle = '#0F2A44';
      ctx.strokeStyle = hexA(COLORS.amber, 0.75);
      ctx.lineWidth = 2;
      ctx.fillRect(left + 4, roofY - 18, 36, 18);
      ctx.strokeRect(left + 4, roofY - 18, 36, 18);
    }
    if (tier >= 3) {
      // 灯塔级：屋顶信标 + 斜撑 + 流光
      ctx.strokeStyle = hexA(COLORS.amber, 0.75);
      ctx.lineWidth = 2.2;
      // 信标向左收进屋顶：右上方留给 T4 徽标，光晕不侵入数字。
      const bx = right - 30;
      ctx.beginPath();
      ctx.moveTo(bx, bodyTop);
      ctx.lineTo(bx, roofY - 58);
      ctx.lineTo(bx + 18, roofY - 58);
      ctx.stroke();
      const bl = 0.45 + 0.55 * Math.max(0, Math.sin(t * 3.2));
      drawCircle(ctx, bx + 18, roofY - 58, 11, hexA(COLORS.amber, 0.18 + 0.2 * bl));
      drawCircle(ctx, bx + 18, roofY - 58, 4.5, hexA('#FFF1C2', 0.5 + 0.5 * bl));
      ctx.strokeStyle = hexA(COLORS.cyan, 0.5);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(left + 40, roofY - 28);
      ctx.lineTo(left + 70, roofY - 60);
      ctx.lineTo(left + 98, roofY - 28);
      ctx.stroke();
    }

    // 电焊蓝白火花（活动时）
    if (active) {
      for (let i = 0; i < 9; i++) {
        const cyc = (t * 1.6 + i * 0.173) % 1;
        if (cyc > 0.42) continue;
        const k2 = cyc / 0.42;
        const ox = left + 34 + hash(i + 2) * 150;
        const oy = roofY - 22 + hash(i + 9) * 12;
        const vx = (hash(i + 31) - 0.5) * 54;
        const vy = -10 - hash(i + 7) * 42;
        const px = ox + vx * k2;
        const py = oy + vy * k2 + 34 * k2 * k2;
        const a = (1 - k2) * 0.95;
        const hot = hash(i + 5) > 0.45;
        ctx.strokeStyle = hot ? `rgba(214,246,255,${a})` : `rgba(255,214,130,${a})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - vx * 0.06, py - vy * 0.06 + 1.5);
        ctx.stroke();
        drawCircle(ctx, px, py, 1.8 + (1 - k2) * 1.2, `rgba(255,248,224,${a})`);
      }
      // 焊光闪烁
      const flash = 0.5 + 0.5 * Math.sin(t * 9.3);
      drawCircle(ctx, doorX - 12, roofY + 6, 12 + flash * 4, hexA('#A9EEFF', 0.12 + flash * 0.12));
    }

    // 标签
    // 右侧预留给工程阶徽标，避免高等级三位数字与 T4 叠写。
    // Lv.100 的三位等级更长；T4 同时点亮屋顶信标，标签、光晕和徽标三者各留净空。
    const label = fitText(ctx, `航材制造工厂 · Lv.${view.level}`, tier >= 3 ? 205 : tier >= 1 ? 230 : 270, 25, 700, false, 18);
    drawText(ctx, label.text, x + 4, y - 10, { size: label.size, weight: 700, color: '#D5ECFF' });
    if (tier >= 1) {
      drawText(ctx, `T${tier + 1}`, x + 282, y - 10, { size: 19, weight: 700, mono: true, color: COLORS.amber, align: 'right' });
    }
    ctx.restore();
  }

  private drawCapsuleModule(ctx: Ctx, x: number, y: number, w: number, h: number, alpha: number): void {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.shadowColor = hexA(COLORS.cyan, 0.45);
    ctx.shadowBlur = 10;
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#B9EEFF');
    g.addColorStop(0.4, '#2C7DA6');
    g.addColorStop(1, '#12344F');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x + 5, y);
    ctx.lineTo(x + w - 5, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + 5);
    ctx.lineTo(x + w, y + h - 4);
    ctx.quadraticCurveTo(x + w, y + h, x + w - 4, y + h);
    ctx.lineTo(x + 4, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - 4);
    ctx.lineTo(x, y + 5);
    ctx.quadraticCurveTo(x, y, x + 5, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#C9F4FF';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = hexA(COLORS.amber, 0.85);
    ctx.fillRect(x + w * 0.42, y + 1.5, w * 0.16, h - 3);
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 2 · Heavy transport
  // -------------------------------------------------------------------------

  private drawTransport(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const tier = tierOf(view);
    const pts = SCENE_GEO.transport.path as unknown as Pt[];
    const now = sim.state.gameTimeSec;
    ctx.save();

    // 支撑桥墩
    for (const [px, py] of pts.slice(0, 3)) {
      drawLine(ctx, px, py + 8, px, py + 26, 'rgba(96,180,220,0.45)', 4);
      drawLine(ctx, px - 8, py + 26, px + 8, py + 26, 'rgba(96,180,220,0.55)', 3);
    }

    // 双层轨道
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const nx = -Math.sin(ang) * 5.5;
      const ny = Math.cos(ang) * 5.5;
      drawLine(ctx, x1 + nx, y1 + ny, x2 + nx, y2 + ny, 'rgba(71,209,255,0.28)', 9);
      drawLine(ctx, x1 - nx, y1 - ny, x2 - nx, y2 - ny, 'rgba(71,209,255,0.28)', 9);
      drawLine(ctx, x1 + nx, y1 + ny, x2 + nx, y2 + ny, '#8FE8FF', 2.4);
      drawLine(ctx, x1 - nx, y1 - ny, x2 - nx, y2 - ny, '#8FE8FF', 2.4);
      // 刻度枕木
      const len = Math.hypot(x2 - x1, y2 - y1);
      const count = Math.max(2, Math.floor(len / 20));
      for (let k = 0; k < count; k++) {
        const u = k / count;
        const sx = lerp(x1, x2, u);
        const sy = lerp(y1, y2, u);
        drawLine(ctx, sx + nx, sy + ny, sx - nx, sy - ny, 'rgba(158,225,255,0.4)', 1.6);
      }
      // 流光能量线
      ctx.save();
      ctx.strokeStyle = hexA(COLORS.cyan, 0.9);
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 26]);
      ctx.lineDashOffset = -(now * 62) % 38;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // 舱段运载舱沿轨道平滑移动
    const podCount = tier >= 3 ? 3 : 2;
    for (let i = 0; i < podCount; i++) {
      const u = (now * 0.085 + i / podCount + 0.08) % 1;
      const p = samplePolyline(pts, u);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.shadowColor = hexA(COLORS.cyan, 0.5);
      ctx.shadowBlur = 12;
      drawRoundRect(ctx, -19, -9, 38, 18, { fill: '#0E2B45', stroke: '#B8F1FF', lw: 2, radius: 6 });
      ctx.shadowBlur = 0;
      ctx.fillStyle = hexA(COLORS.amber, 0.85);
      ctx.fillRect(-5, -7, 8, 14);
      ctx.strokeStyle = 'rgba(143,232,255,0.6)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-14, -3);
      ctx.lineTo(-8, -3);
      ctx.moveTo(8, 3);
      ctx.lineTo(14, 3);
      ctx.stroke();
      ctx.restore();
    }

    // 视觉阶数附加结构：门架 / 信标 / 并行轨道
    const gateAt = [0.28, 0.58, 0.82];
    if (tier >= 1) {
      const gateCount = tier >= 3 ? 3 : tier >= 2 ? 2 : 1;
      for (let g = 0; g < gateCount; g++) {
        const p = samplePolyline(pts, gateAt[g]);
        ctx.save();
        ctx.translate(p.x, p.y);
        if (g === 0) {
          drawLine(ctx, -26, 10, -26, -46, hexA(COLORS.cyan, 0.65), 2.6);
          drawLine(ctx, 26, 10, 26, -46, hexA(COLORS.cyan, 0.65), 2.6);
          drawLine(ctx, -30, -46, 30, -46, '#8FE8FF', 3);
          drawLine(ctx, -26, 10, -10, -46, hexA(COLORS.cyan, 0.3), 1.5);
          drawLine(ctx, 26, 10, 10, -46, hexA(COLORS.cyan, 0.3), 1.5);
          if (tier >= 2) {
            const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.8 + g));
            drawCircle(ctx, 0, -50, 5.5, hexA(COLORS.amber, 0.35 + blink * 0.6));
          }
        } else if (g === 1) {
          drawLine(ctx, -12, -8, -12, -40, hexA(COLORS.cyan, 0.5), 2);
          drawLine(ctx, 12, -8, 12, -40, hexA(COLORS.cyan, 0.5), 2);
          drawLine(ctx, -16, -40, 16, -40, hexA(COLORS.amber, 0.65), 2.6);
          drawCircle(ctx, 0, -45, 4.5, hexA(COLORS.green, 0.5 + 0.4 * Math.sin(t * 3 + g)));
        } else {
          drawLine(ctx, -12, 0, -12, -22, hexA(COLORS.amber, 0.5), 2);
        }
        ctx.restore();
      }
    }

    // 标签（与蓝图阶段分离，不与轨道重叠）
    const label = fitText(ctx, `重载转运 · Lv.${view.level}`, tier >= 1 ? 190 : 280, 24, 700, false, 18);
    drawText(ctx, label.text, 472, 548, { size: label.size, weight: 700, color: '#D5ECFF' });
    if (tier >= 1) {
      drawText(ctx, `T${tier + 1}`, 700, 548, { size: 18, weight: 700, mono: true, color: COLORS.amber, align: 'right' });
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 3 · VAB crane
  // -------------------------------------------------------------------------

  private drawVab(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const tier = tierOf(view);
    const state = sim.state;
    const bx = 708;
    const by = 180;
    const bw = 202;
    const bh = 162;
    const bottom = by + bh; // 342
    const active = model.vabActive;
    ctx.save();

    // 建筑基座阴影
    const shadow = ctx.createLinearGradient(bx, bottom, bx, bottom + 22);
    shadow.addColorStop(0, 'rgba(0,0,0,0.45)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadow;
    ctx.fillRect(bx - 8, bottom, bw + 18, 24);

    // 主体
    const bodyGrad = ctx.createLinearGradient(bx, by, bx + bw, bottom);
    bodyGrad.addColorStop(0, '#123250');
    bodyGrad.addColorStop(0.55, '#0C223B');
    bodyGrad.addColorStop(1, '#081829');
    drawRoundRect(ctx, bx, by, bw, bh, { fill: bodyGrad, stroke: '#9BE9FF', lw: 2.5, radius: 5 });

    // 顶部桁架带
    ctx.strokeStyle = hexA(COLORS.cyan, 0.72);
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by - 20, bw, 20);
    for (let i = 0; i < 8; i++) {
      const sx = bx + i * (bw / 8);
      ctx.beginPath();
      ctx.moveTo(sx, by);
      ctx.lineTo(sx + bw / 16, by - 20);
      ctx.lineTo(sx + bw / 8, by);
      ctx.stroke();
    }

    // 厂房墙面板缝
    ctx.strokeStyle = 'rgba(143,232,255,0.16)';
    ctx.lineWidth = 1.2;
    for (let i = 1; i < 4; i++) {
      const px = bx + (bw / 4) * i;
      ctx.beginPath();
      ctx.moveTo(px, by + 14);
      ctx.lineTo(px, bottom - 4);
      ctx.stroke();
    }
    for (let i = 1; i < 3; i++) {
      const py = by + (bh / 3) * i;
      ctx.beginPath();
      ctx.moveTo(bx + 4, py);
      ctx.lineTo(bx + bw - 4, py);
      ctx.stroke();
    }

    // 总装舱门与内部暖光
    const bayX = bx + 34;
    const bayY = by + 30;
    const bayW = 134;
    const bayH = bh - 34;
    const bayGrad = ctx.createLinearGradient(bayX, bayY, bayX, bayY + bayH);
    bayGrad.addColorStop(0, '#040D18');
    bayGrad.addColorStop(0.7, '#0A1D30');
    bayGrad.addColorStop(1, '#16324A');
    ctx.fillStyle = bayGrad;
    ctx.fillRect(bayX, bayY, bayW, bayH);
    ctx.strokeStyle = hexA(COLORS.amber, 0.55);
    ctx.lineWidth = 2;
    ctx.strokeRect(bayX, bayY, bayW, bayH);

    // 舱内正在集成的箭体蓝图
    const coreX = bayX + bayW / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(bayX + 2, bayY + 2, bayW - 4, bayH - 4);
    ctx.clip();
    const pulse = 0.75 + 0.25 * Math.sin(t * 1.8);
    const miniH = 134;
    const miniBase = bayY + bayH - 4;
    // 助推器（T4 构型/高阶设施时显示）
    if (tier >= 2) {
      for (const sx of [-1, 1]) {
        drawRoundRect(ctx, coreX + sx * 34 - 7, miniBase - miniH * 0.68, 14, miniH * 0.68, {
          fill: '#122C45',
          stroke: hexA('#8FE8FF', 0.75),
          lw: 1.8,
          radius: 7,
        });
        ctx.fillStyle = hexA(COLORS.amber, 0.55);
        ctx.fillRect(coreX + sx * 34 - 7, miniBase - 18, 14, 5);
      }
    }
    drawRoundRect(ctx, coreX - 14, miniBase - miniH * 0.82, 28, miniH * 0.82, {
      fill: '#143753',
      stroke: hexA('#B7F3FF', 0.9),
      lw: 2.2,
      radius: 6,
    });
    ctx.beginPath();
    ctx.moveTo(coreX - 14, miniBase - miniH * 0.82);
    ctx.lineTo(coreX, miniBase - miniH - 2);
    ctx.lineTo(coreX + 14, miniBase - miniH * 0.82);
    ctx.closePath();
    ctx.fillStyle = '#1A4769';
    ctx.fill();
    ctx.strokeStyle = '#B7F3FF';
    ctx.stroke();
    drawLine(ctx, coreX - 13, miniBase - miniH * 0.6, coreX + 13, miniBase - miniH * 0.6, hexA(COLORS.amber, 0.8), 3);
    drawLine(ctx, coreX - 13, miniBase - miniH * 0.84, coreX + 13, miniBase - miniH * 0.84, hexA('#8FE8FF', 0.65), 2);
    drawCircle(ctx, coreX, miniBase - miniH * 0.42, 6, hexA(COLORS.cyan, 0.25 * pulse), null);
    ctx.strokeStyle = hexA(COLORS.cyan, 0.28);
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      const gx = bayX + 8 + i * 40;
      ctx.beginPath();
      ctx.moveTo(gx, bayY + bayH);
      ctx.lineTo(gx, bayY + bayH - 26);
      ctx.stroke();
    }
    ctx.restore();

    // 厂房底部泛光
    const wash = ctx.createLinearGradient(0, bottom, 0, bottom + 16);
    wash.addColorStop(0, hexA(COLORS.cyan, 0.12));
    wash.addColorStop(1, hexA(COLORS.cyan, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(bx, bottom, bw, 16);

    // 塔吊（主吊臂缓慢往复）
    const mastX1 = 924;
    const mastX2 = 940;
    const mastTop = 58;
    const mastBottom = 344;
    ctx.strokeStyle = '#A8E9FF';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(mastX1, mastBottom);
    ctx.lineTo(mastX1, mastTop);
    ctx.lineTo(mastX2, mastTop);
    ctx.lineTo(mastX2, mastBottom);
    ctx.stroke();
    ctx.strokeStyle = hexA(COLORS.cyan, 0.58);
    ctx.lineWidth = 1.6;
    for (let yy = mastBottom; yy > mastTop + 14; yy -= 24) {
      ctx.beginPath();
      ctx.moveTo(mastX1, yy);
      ctx.lineTo(mastX2, yy - 24);
      ctx.moveTo(mastX2, yy);
      ctx.lineTo(mastX1, yy - 24);
      ctx.moveTo(mastX1, yy);
      ctx.lineTo(mastX2, yy);
      ctx.stroke();
    }
    // 吊臂
    const jibY = mastTop + 10;
    const jibLeft = 716;
    const jibRight = 958;
    ctx.strokeStyle = '#B4F1FF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(jibLeft, jibY);
    ctx.lineTo(jibRight, jibY);
    ctx.stroke();
    ctx.strokeStyle = hexA(COLORS.cyan, 0.55);
    ctx.lineWidth = 1.5;
    for (let xx = jibLeft + 12; xx < jibRight - 12; xx += 20) {
      ctx.beginPath();
      ctx.moveTo(xx, jibY);
      ctx.lineTo(xx + 10, jibY - 10);
      ctx.lineTo(xx + 20, jibY);
      ctx.stroke();
    }
    // 拉索
    drawLine(ctx, mastX1 + 8, mastTop, 736, jibY, hexA(COLORS.cyan, 0.6), 1.6);
    drawLine(ctx, mastX1 + 8, mastTop, 904, jibY, hexA(COLORS.cyan, 0.6), 1.6);
    // 配重
    drawRoundRect(ctx, 930, jibY + 4, 24, 20, { fill: '#1B3A57', stroke: '#9FE8FF', lw: 1.8, radius: 4 });

    // 吊车小车与吊装舱段（缓慢往复运动）
    const swing = active ? 0.5 + 0.5 * Math.sin(t * 0.7) : 0.35;
    const swing2 = active ? 0.5 + 0.5 * Math.cos(t * 0.7) : 0.6;
    const trolleyX = lerp(748, 886, swing);
    const hookY = lerp(bayY + 18, bayY + 82, swing2);
    drawRoundRect(ctx, trolleyX - 12, jibY - 4, 24, 12, { fill: '#1A4464', stroke: '#B8F1FF', lw: 1.8, radius: 3 });
    drawLine(ctx, trolleyX, jibY + 8, trolleyX, hookY, hexA('#C9F5FF', 0.88), 2);
    drawCircle(ctx, trolleyX, hookY + 3, 4, '#F2B84B', '#FFF2C6', 1.2);
    // 吊装整流罩/助推器
    ctx.save();
    ctx.translate(trolleyX, hookY + 26);
    drawLine(ctx, -14, -17, -9, 2, 'rgba(200,240,255,0.7)', 1.4);
    drawLine(ctx, 14, -17, 9, 2, 'rgba(200,240,255,0.7)', 1.4);
    const payGrad = ctx.createLinearGradient(-16, 0, 16, 0);
    payGrad.addColorStop(0, '#1A4668');
    payGrad.addColorStop(0.5, '#3E88AD');
    payGrad.addColorStop(1, '#14334E');
    ctx.fillStyle = payGrad;
    ctx.strokeStyle = '#C6F4FF';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-13, 16);
    ctx.lineTo(-13, -2);
    ctx.quadraticCurveTo(-13, -14, 0, -18);
    ctx.quadraticCurveTo(13, -14, 13, -2);
    ctx.lineTo(13, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hexA(COLORS.amber, 0.85);
    ctx.fillRect(-13, 8, 26, 4);
    ctx.restore();

    // 视觉阶数进化
    if (tier >= 1) {
      // 外部检修走道
      ctx.strokeStyle = hexA(COLORS.amber, 0.75);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx - 4, by + 64);
      ctx.lineTo(bx - 14, by + 64);
      ctx.lineTo(bx - 14, by + 116);
      ctx.lineTo(bx - 2, by + 116);
      ctx.stroke();
      for (let i = 0; i < 4; i++) drawLine(ctx, bx - 14, by + 72 + i * 12, bx - 4, by + 72 + i * 12, hexA(COLORS.cyan, 0.7), 1.6);
    }
    if (tier >= 2) {
      // 第二副臂 + 辅助吊钩
      ctx.strokeStyle = '#9CEBFF';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(926, 128);
      ctx.lineTo(968, 108);
      ctx.stroke();
      drawLine(ctx, 926, 128, 966, 108, hexA(COLORS.cyan, 0.4), 1.2);
      const auxHook = 944 + Math.sin(t * 0.9 + 1.2) * 8;
      drawLine(ctx, auxHook, 116, auxHook, 148 + Math.sin(t * 0.9) * 8, hexA('#C9F5FF', 0.8), 1.6);
    }
    if (tier >= 3) {
      // 灯塔级：屋顶测控天线 + 警示灯带 + 全息扫描
      ctx.strokeStyle = hexA(COLORS.amber, 0.85);
      ctx.lineWidth = 2.2;
      const antX = 742;
      const antY = by - 20;
      ctx.beginPath();
      ctx.moveTo(antX, antY);
      ctx.lineTo(antX, antY - 26);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(antX - 14, antY - 26);
      ctx.quadraticCurveTo(antX, antY - 42, antX + 14, antY - 26);
      ctx.stroke();
      const sweep = (t * 0.8) % 1;
      drawLine(ctx, antX, antY - 28, antX + Math.sin(sweep * 6.28) * 22, antY - 34 - sweep * 8, hexA(COLORS.cyan, 0.55 * (1 - sweep)), 1.8);
      for (let i = 0; i < 5; i++) {
        const lx = bx + 16 + i * 38;
        const on = 0.45 + 0.55 * Math.max(0, Math.sin(t * 3 + i * 0.9));
        drawCircle(ctx, lx, by - 10, 3.2, hexA(i % 2 ? COLORS.amber : '#9FEFFF', 0.35 + on * 0.65));
      }
    }
    // 警示灯
    const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.6));
    drawCircle(ctx, mastX1 + 8, mastTop - 6, 10, hexA(COLORS.amber, 0.15 + 0.2 * blink));
    drawCircle(ctx, mastX1 + 8, mastTop - 6, 4.2, hexA('#FFE8AD', 0.45 + 0.55 * blink));

    // 标签：限制在塔吊格构梁（x≥924）左侧，避免名称与桁架/阶位徽标互相穿插。
    const label = fitText(ctx, `垂直总装大楼 · Lv.${view.level}`, 214, 25, 700, false, 18);
    drawText(ctx, label.text, bx - 6, 110, { size: label.size, weight: 700, color: '#D5ECFF' });
    void state;
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 4 · Cryo farm & fuel pipe
  // -------------------------------------------------------------------------

  private drawCryo(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const state = sim.state;
    const tier = tierOf(view);
    const defs = [
      { x: 94, y: 234, r: 41, label: 'LOX', color: '#6FE4FF' },
      { x: 185, y: 244, r: 32, label: 'CH₄', color: '#7FE9D2' },
      { x: 256, y: 249, r: 24, label: 'LOX', color: '#6FE4FF' },
      { x: 303, y: 254, r: 17, label: 'RP-1', color: '#F2B84B' },
    ];
    const count = tier >= 2 ? 4 : tier >= 1 ? 3 : 2;
    const stats = sim.stats();
    const fillRatio = clamp(state.pipeline.propellant / Math.max(1, stats.cryoFuelCap), 0.08, 1);
    const loading = state.facilities.cryo.built && (state.pipeline.pads.pad1.fuelLoaded < ROCKETS[state.activeRocket].fuelNeeded * 0.98 || state.pipeline.pads.pad1.rocketOnPad === false);

    ctx.save();
    // 地面基座
    drawLine(ctx, 54, 298, 326, 298, 'rgba(143,232,255,0.55)', 3);
    drawLine(ctx, 54, 305, 326, 305, 'rgba(71,209,255,0.22)', 5);

    // 连接管线
    ctx.strokeStyle = hexA(COLORS.cyan, 0.55);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(94, 266);
    ctx.lineTo(94, 288);
    ctx.lineTo(303, 288);
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const d = defs[i];
      // 三脚支架
      const legBottom = d.y + d.r + 24;
      ctx.strokeStyle = 'rgba(160,226,255,0.58)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(d.x - d.r * 0.62, d.y + d.r * 0.62);
      ctx.lineTo(d.x - d.r * 0.74, legBottom);
      ctx.moveTo(d.x + d.r * 0.62, d.y + d.r * 0.62);
      ctx.lineTo(d.x + d.r * 0.74, legBottom);
      ctx.moveTo(d.x, d.y + d.r);
      ctx.lineTo(d.x, legBottom);
      ctx.stroke();
      if (tier >= 2) drawLine(ctx, d.x - d.r * 0.62, d.y + d.r * 0.9, d.x + d.r * 0.62, d.y + d.r * 0.9, hexA(COLORS.cyan, 0.45), 1.5);

      // 球罐渐变
      const grad = ctx.createRadialGradient(d.x - d.r * 0.35, d.y - d.r * 0.4, d.r * 0.1, d.x, d.y, d.r * 1.05);
      grad.addColorStop(0, '#3B86AD');
      grad.addColorStop(0.42, '#174160');
      grad.addColorStop(1, '#071422');
      ctx.save();
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      // 液位
      const levelY = d.y + d.r - d.r * 2 * fillRatio;
      const liq = ctx.createLinearGradient(0, levelY, 0, d.y + d.r);
      liq.addColorStop(0, hexA(d.color, 0.34));
      liq.addColorStop(1, hexA(d.color, 0.08));
      ctx.fillStyle = liq;
      ctx.fillRect(d.x - d.r, levelY, d.r * 2, d.r * 2);
      // 经纬线
      ctx.strokeStyle = hexA('#CDF4FF', 0.24);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.r * 0.55, d.r, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(d.x - d.r, d.y);
      ctx.lineTo(d.x + d.r, d.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, d.r, d.r * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      // 轮廓与高光
      drawCircle(ctx, d.x, d.y, d.r, null, '#A6EEFF', 2.4);
      drawArc(ctx, d.x, d.y, d.r - 6, Math.PI * 1.12, Math.PI * 1.46, 'rgba(235,252,255,0.62)', 3);
      // 主罐介质名居中放在耐低温铭牌内：铭牌遮住球罐经纬/液位线，
      // 不再把字写在球体下缘的管线和基座上。CH₄ 直径 64，48px 铭牌两侧仍留 8px。
      if (i < 2) {
        drawRoundRect(ctx, d.x - 24, d.y - 12, 48, 24, {
          radius: 11,
          fill: 'rgba(4,18,31,0.88)',
          stroke: hexA(d.color, 0.56),
          lw: 1.3,
        });
        drawText(ctx, d.label, d.x, d.y + 6, { size: 16, weight: 800, mono: true, color: hexA(d.color, 0.98), align: 'center' });
      }
    }

    // 视觉阶数进化：第四球体外环 / 管线阀门 / 灯塔信标
    if (tier >= 2) {
      drawArc(ctx, defs[0].x, defs[0].y, defs[0].r + 7, -0.4, 0.9, hexA(COLORS.cyan, 0.55), 2);
      drawArc(ctx, defs[0].x, defs[0].y, defs[0].r + 7, 2.5, 3.4, hexA(COLORS.cyan, 0.4), 2);
    }
    if (tier >= 3) {
      const blink = 0.4 + 0.6 * Math.max(0, Math.sin(t * 3));
      drawCircle(ctx, defs[0].x, defs[0].y - defs[0].r - 12, 12, hexA(COLORS.amber, 0.16 + 0.16 * blink));
      drawCircle(ctx, defs[0].x, defs[0].y - defs[0].r - 12, 4.2, hexA('#FFE9B5', 0.45 + 0.55 * blink));
      drawArc(ctx, defs[1].x, defs[1].y, defs[1].r + 6, 0, Math.PI * 2, hexA(COLORS.amber, 0.35), 1.8, [8, 7]);
    }

    // 液氧冷雾粒子
    for (let i = 0; i < 18; i++) {
      const base = defs[i % count];
      const cyc = (t * (0.22 + hash(i) * 0.16) + hash(i + 17)) % 1;
      const px = base.x + Math.sin(cyc * 5 + i * 1.4) * (12 + cyc * 26) + (hash(i + 3) - 0.5) * base.r * 1.3;
      const py = base.y + base.r * 0.55 - cyc * (38 + hash(i + 11) * 38);
      const rr = 5 + cyc * 15 + hash(i + 5) * 6;
      const alpha = Math.sin(cyc * Math.PI) * 0.15;
      const fog = ctx.createRadialGradient(px, py, 1, px, py, rr);
      fog.addColorStop(0, `rgba(204,244,255,${alpha * 1.35})`);
      fog.addColorStop(0.6, `rgba(140,228,255,${alpha * 0.55})`);
      fog.addColorStop(1, 'rgba(140,228,255,0)');
      ctx.fillStyle = fog;
      ctx.beginPath();
      ctx.arc(px, py, rr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 标签
    const label = fitText(ctx, `低温推进剂农场 · Lv.${view.level}`, 286, 25, 700, false, 18);
    drawText(ctx, label.text, 48, 60, { size: label.size, weight: 700, color: '#D5ECFF' });
    // 低温农场是通用推进剂基础设施：不对仍在使用固体推进剂的探空火箭显示“固体…加注”这类错配副标题。
    const sub = fitText(ctx, `储罐液位 ${Math.round(fillRatio * 100)}% · 推进剂管路保压`, 276, 18, 500, false, 14);
    drawText(ctx, sub.text, 48, 86, { size: sub.size, weight: 500, color: 'rgba(143,222,255,0.8)', mono: false });
    if (loading) {
      const dot = 0.5 + 0.5 * Math.sin(t * 4.5);
      drawCircle(ctx, 314, 62, 4.5, hexA(COLORS.green, 0.45 + 0.55 * dot));
    }
    void model;
    ctx.restore();
  }

  private drawFuelPipe(ctx: Ctx, sim: GameSimulation, model: SceneModel, t: number): void {
    if (!model.cryoActive) return;
    const state = sim.state;
    ctx.save();
    // 管道底座
    ctx.strokeStyle = 'rgba(18,58,86,0.9)';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    FUEL_PIPE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.strokeStyle = hexA(COLORS.cyan, 0.62);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    FUEL_PIPE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    // 法兰节点
    for (const [fx, fy] of FUEL_PIPE) {
      drawCircle(ctx, fx, fy, 5.5, '#0B2239', '#8FE8FF', 1.8);
    }
    // 流动燃料脉冲
    const pad = state.pipeline.pads.pad1;
    const loading = pad.fuelLoaded < ROCKETS[pad.rocketId ?? state.activeRocket].fuelNeeded * 0.99;
    if (loading) {
      ctx.strokeStyle = hexA('#7CF1FF', 0.92);
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.setLineDash([10, 46]);
      ctx.lineDashOffset = -(t * 95) % 56;
      ctx.shadowColor = COLORS.cyan;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      FUEL_PIPE.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 5 · ASDS recovery barge + refurb dock
  // -------------------------------------------------------------------------

  private drawAsds(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const tier = tierOf(view);
    const r = SCENE_GEO.asds;
    const now = sim.state.gameTimeSec;
    const dockX = r.x + 12;
    const dockY = r.y + 66;
    const dockW = r.w - 24;
    const dockH = 44;
    ctx.save();

    // 海面波浪（仅在已建成的回收区）
    const sea = ctx.createLinearGradient(0, r.y + 48, 0, r.y + r.h);
    sea.addColorStop(0, 'rgba(12,58,88,0)');
    sea.addColorStop(0.5, 'rgba(14,66,100,0.55)');
    sea.addColorStop(1, 'rgba(8,34,58,0.75)');
    ctx.fillStyle = sea;
    ctx.fillRect(r.x - 12, r.y + 48, r.w + 24, r.h - 48);
    ctx.lineWidth = 2;
    for (let row = 0; row < 3; row++) {
      const yy = r.y + 70 + row * 20;
      ctx.strokeStyle = `rgba(98,206,255,${0.22 + row * 0.08})`;
      ctx.beginPath();
      for (let xx = r.x - 6; xx <= r.x + r.w + 6; xx += 8) {
        const wy = yy + Math.sin(xx * 0.05 + t * (1.2 + row * 0.3) + row) * 3;
        if (xx === r.x - 6) ctx.moveTo(xx, wy);
        else ctx.lineTo(xx, wy);
      }
      ctx.stroke();
    }

    // 平台甲板
    const bob = Math.sin(t * 1.2) * 1.5;
    ctx.save();
    ctx.translate(0, bob);
    const deckGrad = ctx.createLinearGradient(0, dockY, 0, dockY + dockH);
    deckGrad.addColorStop(0, '#204C6B');
    deckGrad.addColorStop(0.5, '#12324B');
    deckGrad.addColorStop(1, '#0A1E32');
    ctx.fillStyle = deckGrad;
    ctx.strokeStyle = '#A8ECFF';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(r.x + 10, dockY);
    ctx.lineTo(r.x + r.w - 10, dockY);
    ctx.lineTo(r.x + r.w - 22, dockY + dockH);
    ctx.lineTo(r.x + 22, dockY + dockH);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 着陆标志圈
    const landX = r.x + r.w * 0.42;
    const landY = dockY + dockH / 2;
    drawArc(ctx, landX, landY, 26, 0, Math.PI * 2, hexA(COLORS.amber, 0.65), 2, [6, 5]);
    drawCircle(ctx, landX, landY, 12, null, hexA(COLORS.cyan, 0.65), 1.8);
    drawLine(ctx, landX - 20, landY, landX + 20, landY, hexA(COLORS.cyan, 0.55), 1.6);
    drawLine(ctx, landX, landY - 20, landX, landY + 20, hexA(COLORS.cyan, 0.55), 1.6);
    // 船舷警示条与推进器
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = i % 2 === 0 ? hexA(COLORS.amber, 0.78) : '#122B42';
      ctx.fillRect(r.x + 42 + i * 14, dockY + dockH - 7, 14, 5);
    }
    for (const px of [r.x + 24, r.x + r.w - 24]) {
      drawRoundRect(ctx, px - 9, dockY + dockH - 2, 18, 14, { fill: '#0C2238', stroke: hexA(COLORS.cyan, 0.6), lw: 1.5, radius: 4 });
    }
    // 翻新船坞标志（右端吊臂）
    drawLine(ctx, r.x + r.w - 44, dockY, r.x + r.w - 44, dockY - 32, hexA(COLORS.cyan, 0.75), 3);
    drawLine(ctx, r.x + r.w - 44, dockY - 32, r.x + r.w - 76, dockY - 32, hexA(COLORS.amber, 0.8), 3);
    drawLine(ctx, r.x + r.w - 76, dockY - 32, r.x + r.w - 76, dockY - 12, hexA('#CFF4FF', 0.75), 1.6);
    ctx.restore();

    // 视觉阶数进化：更多翻新泊位/浮标/信标
    if (tier >= 1) {
      for (let i = 0; i < 2; i++) {
        const bx = r.x + 24 + i * 28;
        const by = dockY + 8 + Math.sin(t * 1.6 + i * 2) * 1.2;
        drawArc(ctx, bx, by, 6, 0, Math.PI * 2, hexA(COLORS.amber, 0.75), 1.8);
      }
    }
    if (tier >= 2) {
      const by = r.y + 42;
      drawCircle(ctx, r.x + r.w - 20, by, 10, hexA(COLORS.amber, 0.18), hexA(COLORS.amber, 0.75), 2);
      drawCircle(ctx, r.x + r.w - 20, by, 3, COLORS.amber);
      drawLine(ctx, r.x + r.w - 20, by + 10, r.x + r.w - 20, dockY + 2, hexA(COLORS.cyan, 0.45), 2);
    }
    if (tier >= 3) {
      const blink = 0.4 + 0.6 * Math.max(0, Math.sin(t * 3.2));
      drawCircle(ctx, landX, dockY + 6, 9, hexA(COLORS.green, 0.2 + 0.25 * blink));
      drawCircle(ctx, landX, dockY + 6, 3.2, hexA('#A8FFD9', 0.5 + 0.5 * blink));
    }

    // 回收着陆动画（真实回收事件触发）
    const age = now - this.recoveryAt;
    if (age >= 0 && age < 2.6) {
      const k = clamp(age / 2.0, 0, 1);
      const landX2 = r.x + r.w * 0.42;
      const targetY = dockY + dockH / 2 - 2;
      const startY = 772;
      const yy = lerp(startY, targetY - 22, easeOutCubic(k)) - Math.max(0, k - 0.86) * 16;
      const flameK = age < 1.8 ? 1 : Math.max(0, 1 - (age - 1.8) / 0.4);
      // 尾焰
      if (flameK > 0.02) {
        const fl = ctx.createLinearGradient(0, yy + 20, 0, yy + 58);
        fl.addColorStop(0, hexA('#FFF3D0', 0.9 * flameK));
        fl.addColorStop(0.4, hexA('#FFB347', 0.75 * flameK));
        fl.addColorStop(1, hexA('#FF7A2E', 0));
        ctx.fillStyle = fl;
        ctx.beginPath();
        ctx.moveTo(landX2 - 7, yy + 18);
        ctx.quadraticCurveTo(landX2 - 3, yy + 42, landX2, yy + 54 + Math.sin(t * 30) * 4);
        ctx.quadraticCurveTo(landX2 + 3, yy + 42, landX2 + 7, yy + 18);
        ctx.closePath();
        ctx.fill();
      }
      // 回收助推器（垂直）
      drawRoundRect(ctx, landX2 - 9, yy - 26, 18, 52, { fill: '#143650', stroke: '#D4F5FF', lw: 2, radius: 5 });
      ctx.fillStyle = hexA(COLORS.amber, 0.85);
      ctx.fillRect(landX2 - 9, yy - 8, 18, 4);
      drawLine(ctx, landX2 - 12, yy + 20, landX2 - 18, yy + 28, '#C7F3FF', 2);
      drawLine(ctx, landX2 + 12, yy + 20, landX2 + 18, yy + 28, '#C7F3FF', 2);
      if (age >= 1.85) {
        const fk = clamp((age - 1.85) / 0.6, 0, 1);
        drawArc(ctx, landX2, targetY, 14 + fk * 46, 0, Math.PI * 2, hexA(COLORS.green, (1 - fk) * 0.85), 3);
      }
    }

    // 标签
    const label = fitText(ctx, `海上回收平台 · Lv.${view.level}`, 260, 22, 700, false, 16);
    drawText(ctx, label.text, r.x + 4, r.y - 8, { size: label.size, weight: 700, color: '#D5ECFF' });
    if (sim.state.pipeline.refurbStock > 0) {
      const stock = `♻ ${sim.state.pipeline.refurbStock}`;
      drawText(ctx, stock, r.x + r.w - 4, r.y - 8, { size: 20, weight: 700, color: COLORS.green, align: 'right' });
    }
    void model;
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 6 · Pad 2 + deep-space TT&C array
  // -------------------------------------------------------------------------

  private drawPad2(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    if (!view || !view.built) return;
    const tier = tierOf(view);
    const state = sim.state;
    const { centerX, baseY } = SCENE_GEO.pad2;
    const rocketId = model.pad2Rocket ?? state.activeRocket;
    const def = ROCKETS[rocketId];
    ctx.save();

    // 测控阵列（高塔 + 天线碟）
    const radarX = 1004;
    const radarBase = 862;
    drawLine(ctx, radarX, radarBase, radarX, 612, hexA(COLORS.cyan, 0.75), 4);
    for (let i = 0; i < 6; i++) {
      drawLine(ctx, radarX - 9, radarBase - 12 - i * 40, radarX + 9, radarBase - 34 - i * 40, hexA(COLORS.cyan, 0.4), 1.6);
    }
    const dishes = [
      { y: 650, r: 23, ph: 0 },
      { y: 704, r: 17, ph: 1.4 },
      { y: 748, r: 13, ph: 2.8 },
    ];
    const dishCount = tier >= 2 ? 3 : 2;
    for (let i = 0; i < dishCount; i++) {
      const d = dishes[i];
      const sweep = state.pipeline.pads.pad2.rocketOnPad ? Math.sin(t * 0.9 + d.ph) * 0.28 : Math.sin(t * 0.35 + d.ph) * 0.12;
      ctx.save();
      ctx.translate(radarX - 8, d.y);
      ctx.rotate(-0.72 + sweep);
      const dg = ctx.createLinearGradient(-d.r, -d.r, d.r, d.r);
      dg.addColorStop(0, '#2B6F96');
      dg.addColorStop(1, '#0C2238');
      ctx.fillStyle = dg;
      ctx.strokeStyle = '#B6F1FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, d.r * 0.55, d.r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawLine(ctx, 0, 0, 0, d.r + 6, hexA(COLORS.cyan, 0.8), 2);
      drawCircle(ctx, 0, 0, 3.5, COLORS.amber);
      ctx.restore();
      // 测控波纹
      const wave = (t * 0.5 + i * 0.33) % 1;
      drawArc(ctx, radarX - 18, d.y, 10 + wave * 34, Math.PI * 0.72, Math.PI * 1.28, hexA(COLORS.cyan, (1 - wave) * 0.4), 1.8);
    }
    const blink = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2.8));
    drawCircle(ctx, radarX, 606, 8, hexA(COLORS.amber, 0.2 + 0.25 * blink));
    drawCircle(ctx, radarX, 606, 3.2, hexA('#FFEAC0', 0.5 + 0.5 * blink));

    // 2 号发射坪甲板
    const deckW = 252;
    const deckX = centerX - deckW / 2;
    const deckY = baseY;
    const deckGrad = ctx.createLinearGradient(0, deckY, 0, deckY + 46);
    deckGrad.addColorStop(0, '#1D4566');
    deckGrad.addColorStop(1, '#0A1E33');
    drawRoundRect(ctx, deckX, deckY, deckW, 46, { fill: deckGrad, stroke: '#9FE8FF', lw: 2.4, radius: 6 });
    // 导流槽
    ctx.fillStyle = '#050E19';
    ctx.beginPath();
    ctx.moveTo(centerX - 36, deckY + 4);
    ctx.lineTo(centerX + 36, deckY + 4);
    ctx.lineTo(centerX + 56, deckY + 42);
    ctx.lineTo(centerX - 56, deckY + 42);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hexA(COLORS.cyan, 0.45);
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // 警示条
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? hexA(COLORS.amber, 0.75) : '#102A42';
      ctx.fillRect(deckX + 6 + i * 9, deckY + 38, 9, 5);
      ctx.fillRect(deckX + deckW - 6 - (i + 1) * 9, deckY + 38, 9, 5);
    }
    // 甲板泛光灯
    for (const sx of [-1, 1]) {
      const lx = centerX + sx * (deckW / 2 - 14);
      drawLine(ctx, lx, deckY, lx, deckY - 36, hexA(COLORS.cyan, 0.65), 2.4);
      drawCircle(ctx, lx, deckY - 38, 5.2, hexA('#DDF7FF', 0.8));
      const beam = ctx.createLinearGradient(lx, deckY - 38, centerX, deckY - 90);
      beam.addColorStop(0, hexA('#B7F1FF', 0.14));
      beam.addColorStop(1, hexA('#B7F1FF', 0));
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(lx - 4, deckY - 38);
      ctx.lineTo(centerX + sx * 10 - 18, deckY - 96);
      ctx.lineTo(centerX + sx * 10 + 18, deckY - 96);
      ctx.closePath();
      ctx.fill();
    }

    // 第二工位火箭（静态/或正在执行 2 号坪发射动画）
    const launching = this.launch && this.launch.pad === 'pad2' ? this.launch : null;
    if (launching) {
      const p = (state.gameTimeSec - launching.at) / LAUNCH_ANIM_SEC;
      const pose = this.poseFor(launching.rocketId, 'pad2', p);
      if (pose.lift < def.heightPx + 700) {
        drawIgnitionSmoke(ctx, centerX, baseY + 2, clamp((p - 0.02) / 0.6, 0, 0.96), t, def.accent);
        drawRocketArt(ctx, launching.rocketId, centerX, baseY, undefined, t, { flame: pose.flame, lift: pose.lift });
      }
    } else {
      const ghost = state.pipeline.pads.pad2.rocketOnPad ? 0 : 0.38;
      drawRocketArt(ctx, rocketId, centerX, baseY, undefined, t, { ghost });
    }

    // 标签
    const label = fitText(ctx, `2 号重型工位 & 深空测控阵 · Lv.${view.level}`, 286, 22, 700, false, 16);
    drawText(ctx, label.text, SCENE_GEO.pad2Zone.x - 2, SCENE_GEO.pad2Zone.y + SCENE_GEO.pad2Zone.h - 8, {
      size: label.size,
      weight: 700,
      color: '#D5ECFF',
    });
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Stage 0 · Pad 1 + Umbilical tower + Rocket
  // -------------------------------------------------------------------------

  /** 复用 computeLaunchPose 并加入场景烟雾渐隐。 */
  private poseFor(rocketId: RocketId, pad: PadId, progress: number): LaunchPose {
    const geo = pad === 'pad1' ? SCENE_GEO.pad1 : SCENE_GEO.pad2;
    return computeLaunchPose(rocketId, pad, progress, geo.centerX, geo.baseY);
  }

  private drawPad1(ctx: Ctx, model: SceneModel, sim: GameSimulation, view: SceneFacilityView | undefined, t: number): void {
    const state = sim.state;
    const fx = sim.fx;
    const { centerX, baseY } = SCENE_GEO.pad1;
    const pad = state.pipeline.pads.pad1;
    const rocketId = model.rocket;
    const def = ROCKETS[rocketId];
    ctx.save();

    // 发射坪甲板（始终存在，Stage 0 即激活）
    const deckW = 372;
    const deckX = centerX - deckW / 2;
    const deckY = baseY;
    const deckGrad = ctx.createLinearGradient(0, deckY, 0, deckY + 54);
    deckGrad.addColorStop(0, '#214B6C');
    deckGrad.addColorStop(0.55, '#12304B');
    deckGrad.addColorStop(1, '#0A1D31');
    drawRoundRect(ctx, deckX, deckY, deckW, 52, { fill: deckGrad, stroke: '#A2EAFF', lw: 2.6, radius: 7 });
    // 发射台基座结构
    drawLine(ctx, deckX + 10, deckY + 10, deckX + deckW - 10, deckY + 10, 'rgba(180,240,255,0.35)', 1.6);
    // 导流槽
    const trench = ctx.createLinearGradient(0, deckY + 4, 0, deckY + 50);
    trench.addColorStop(0, '#030A12');
    trench.addColorStop(1, '#0B2238');
    ctx.fillStyle = trench;
    ctx.beginPath();
    ctx.moveTo(centerX - 58, deckY + 4);
    ctx.lineTo(centerX + 58, deckY + 4);
    ctx.lineTo(centerX + 82, deckY + 48);
    ctx.lineTo(centerX - 82, deckY + 48);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = hexA(COLORS.cyan, 0.5);
    ctx.lineWidth = 2;
    ctx.stroke();
    // 发射台固定夹具
    for (const sx of [-1, 1]) {
      ctx.fillStyle = '#1C405D';
      ctx.strokeStyle = '#B2EEFF';
      ctx.lineWidth = 2;
      ctx.fillRect(centerX + sx * 46 - 7, deckY - 7, 14, 17);
      ctx.strokeRect(centerX + sx * 46 - 7, deckY - 7, 14, 17);
    }
    // 警示条
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 === 0 ? hexA(COLORS.amber, 0.8) : '#102940';
      ctx.fillRect(deckX + 6 + i * 10, deckY + 44, 10, 5);
      ctx.fillRect(deckX + deckW - 6 - (i + 1) * 10, deckY + 44, 10, 5);
    }
    // 甲板泛光灯
    for (const sx of [-1, 1]) {
      const lx = centerX + sx * (deckW / 2 - 16);
      drawLine(ctx, lx, deckY, lx, deckY - 42, hexA(COLORS.cyan, 0.7), 2.6);
      drawCircle(ctx, lx, deckY - 44, 12, hexA('#BBF1FF', 0.1));
      drawCircle(ctx, lx, deckY - 44, 4.6, '#E8FBFF');
    }

    // 脐带塔（需 Stage 4 低温农场解锁）
    const geo = umbilicalGeometry(rocketId, centerX, baseY);
    if (model.showUmbilical) {
      this.drawUmbilical(ctx, sim, rocketId, centerX, baseY, t, model);
    }

    // 发射 / 待命 姿态
    const launching = this.launch && this.launch.pad === 'pad1' ? this.launch : null;
    let padPose: LaunchPose | null = null;
    if (launching) {
      const p = (state.gameTimeSec - launching.at) / LAUNCH_ANIM_SEC;
      padPose = this.poseFor(launching.rocketId, 'pad1', p);
      // 烟雾
      if (p > 0.01 && p < 0.75) {
        const sm = clamp((p - 0.01) / 0.5, 0, 0.98);
        drawIgnitionSmoke(ctx, centerX, baseY + 4, sm, t, def.accent);
      }
      if (padPose.lift < def.heightPx + 760) {
        drawRocketArt(ctx, launching.rocketId, centerX, baseY, undefined, t, { flame: padPose.flame, lift: padPose.lift });
      }
    } else {
      // 待命火箭（未整备完成时带 38% 蓝图虚影，仍保持主视觉地位）
      const ghost = pad.rocketOnPad ? 0 : 0.36;
      drawRocketArt(ctx, rocketId, centerX, baseY, undefined, t, { ghost });
      // 点火保持阶段（holdSec）：箭体轻微蓄势 + 浓烟，垂直 x 不变
      if (pad.holdSec > 0) {
        const k = clamp(pad.holdSec / 1.6, 0, 1);
        drawIgnitionSmoke(ctx, centerX, baseY + 4, Math.min(0.92, 0.25 + k * 0.35), t, def.accent);
      }
    }

    // 点击发射坪火花 + 进度条弹跳
    const tapAge = state.gameTimeSec - this.tapAt;
    const tapActive = tapAge >= 0 && tapAge < 0.7;
    const bounce = tapActive ? 1 + Math.sin(clamp(tapAge / 0.7, 0, 1) * Math.PI) * 0.06 : 1;
    if (tapActive) {
      const k = tapAge / 0.7;
      drawArc(ctx, centerX, baseY - 10, 56 + k * 96, Math.PI * 1.08, Math.PI * 1.92, hexA(COLORS.amber, (1 - k) * 0.8), 3.5);
      for (let i = 0; i < 10; i++) {
        const ang = Math.PI + (i / 9) * Math.PI;
        const dist = 24 + easeOutCubic(k) * 74;
        const sx = centerX + Math.cos(ang) * dist;
        const sy = baseY + Math.sin(ang) * dist * 0.5;
        drawCircle(ctx, sx, sy, 2.6 * (1 - k) + 0.6, hexA(i % 2 ? COLORS.amber : '#D9F7FF', 1 - k));
      }
    }
    // 已激活的 1 号坪显示整备进度条（仅此处允许）
    if (view?.showProgressBar) {
      const barW = 164 * bounce;
      const barH = 12 * bounce;
      const bx = centerX - barW / 2;
      const by = deckY + 28;
      drawRoundRect(ctx, bx, by, barW, barH, { fill: 'rgba(4,12,22,0.85)', stroke: hexA(COLORS.cyan, 0.65), lw: 1.6, radius: 6 });
      const partsRatio = pad.rocketOnPad ? 1 : clamp(pad.buildParts / Math.max(1, def.partsNeeded), 0, 1);
      const kitRatio = pad.rocketOnPad ? 1 : clamp(state.pipeline.assembledKits[rocketId] ?? 0, 0, 1);
      const progress = pad.rocketOnPad ? Math.max(clamp(pad.fuelLoaded / def.fuelNeeded, 0, 1), clamp(pad.prepProgress / 100, 0, 1)) : partsRatio * 0.55 + kitRatio * 0.45;
      if (progress > 0.015) {
        ctx.save();
        traceRoundRect(ctx, bx + 2, by + 2, Math.max(4, (barW - 4) * progress), barH - 4, 4);
        ctx.fillStyle = pad.rocketOnPad ? COLORS.green : COLORS.cyan;
        ctx.shadowColor = pad.rocketOnPad ? COLORS.green : COLORS.cyan;
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.restore();
      }
      const statusText = launching
        ? '升空'
        : pad.holdSec > 0
          ? `点火保持 ${Math.max(0, 1.6 - pad.holdSec).toFixed(1)}s`
          : pad.rocketOnPad
            ? pad.launchQueued
              ? '摆臂收回 · 待点火'
              : `整备 ${Math.floor(clamp(pad.prepProgress, 0, 100))}%`
            : `装配舱段 ${Math.floor(partsRatio * 100)}%`;
      // 状态药丸置于箭体右侧空白区（不压箭体、不遮挡摆臂与右侧 Stage 蓝图框）
      const statusColor = launching ? COLORS.amber : pad.rocketOnPad ? COLORS.green : COLORS.cyan;
      ctx.save();
      ctx.font = '700 22px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
      const statusW = Math.min(150, ctx.measureText(statusText).width);
      ctx.restore();
      const pillW = statusW + 28;
      const pillX = 724 - pillW;
      const pillY = 742;
      drawRoundRect(ctx, pillX, pillY, pillW, 38, {
        radius: 19,
        fill: 'rgba(6,18,32,0.94)',
        stroke: hexA(statusColor, 0.58),
        lw: 1.6,
      });
      drawCircle(ctx, pillX + 13, pillY + 19, 3.2, statusColor);
      drawText(ctx, statusText, 724 - 12, pillY + 27, {
        size: 22,
        weight: 700,
        color: statusColor,
        align: 'right',
        maxWidth: 150,
        minSize: 17,
      });
    }

    // 标签底板：与底部图纸页脚横向错开，保证三行小字不串线
    const footX = deckX - 4;
    const footY = deckY + 53;
    drawRoundRect(ctx, footX, footY, 424, 52, {
      radius: 10,
      fill: 'rgba(6,17,31,0.86)',
      stroke: 'rgba(71,209,255,0.16)',
      lw: 1.2,
    });
    const label = fitText(ctx, `1 号发射坪 · ${def.id} ${def.name}`, 396, 23, 700, false, 16);
    drawText(ctx, label.text, footX + 10, footY + 21, { size: label.size, weight: 700, color: '#D5ECFF' });
    // 火箭高度比例遥测（主场景工程感）
    drawText(ctx, `H ${def.heightPx}px · 塔高 ×1.12 · 垂直锁 X=0`, footX + 10, footY + 43, {
      size: 16,
      weight: 500,
      mono: true,
      color: 'rgba(143,222,255,0.72)',
      maxWidth: 400,
      minSize: 13,
    });

    void fx;
    void t;
    ctx.restore();
  }

  private drawUmbilical(ctx: Ctx, sim: GameSimulation, rocketId: RocketId, centerX: number, baseY: number, t: number, model: SceneModel): void {
    const state = sim.state;
    const geo = umbilicalGeometry(rocketId, centerX, baseY);
    const tower = geo.tower;
    const retract = this.armRetract;
    ctx.save();

    // 塔底基座阴影
    drawRoundRect(ctx, tower.x - 10, baseY - 4, tower.width + 20, 14, { fill: '#163B58', stroke: hexA(COLORS.cyan, 0.7), lw: 1.8, radius: 4 });

    // 塔身面板
    const towerGrad = ctx.createLinearGradient(tower.x, 0, tower.x + tower.width, 0);
    towerGrad.addColorStop(0, '#0B2036');
    towerGrad.addColorStop(0.5, '#143956');
    towerGrad.addColorStop(1, '#0A1D32');
    ctx.fillStyle = towerGrad;
    ctx.fillRect(tower.x + 3, tower.topY, tower.width - 6, tower.height + 2);
    ctx.strokeStyle = '#9FE8FF';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(tower.x + 3, tower.topY, tower.width - 6, tower.height);
    // 主立柱
    drawLine(ctx, tower.x + 7, tower.topY, tower.x + 7, baseY, '#C2F2FF', 3);
    drawLine(ctx, tower.rightX - 7, tower.topY, tower.rightX - 7, baseY, '#C2F2FF', 3);
    // 塔身桁架层
    const braceStep = 24;
    ctx.strokeStyle = hexA(COLORS.cyan, 0.62);
    ctx.lineWidth = 1.7;
    const levels = Math.floor(tower.height / braceStep);
    for (let i = 0; i <= levels; i++) {
      const yy = baseY - i * braceStep;
      if (yy < tower.topY) break;
      const up = Math.max(tower.topY, yy - braceStep);
      ctx.beginPath();
      ctx.moveTo(tower.x + 7, yy);
      ctx.lineTo(tower.rightX - 7, yy);
      ctx.moveTo(tower.x + 7, yy);
      ctx.lineTo(tower.rightX - 7, up);
      ctx.moveTo(tower.rightX - 7, yy);
      ctx.lineTo(tower.x + 7, up);
      ctx.stroke();
    }
    // 塔顶避雷针与警示灯
    drawLine(ctx, tower.x + tower.width / 2, tower.topY, tower.x + tower.width / 2, tower.topY - 22, '#B8F1FF', 2.6);
    const blink = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.8));
    drawCircle(ctx, tower.x + tower.width / 2, tower.topY - 24, 13, hexA(COLORS.amber, 0.14 + 0.22 * blink));
    drawCircle(ctx, tower.x + tower.width / 2, tower.topY - 24, 5, hexA('#FFE9B3', 0.45 + 0.55 * blink));
    // 塔顶测控小平台
    drawRoundRect(ctx, tower.x - 4, tower.topY - 2, tower.width + 8, 10, { fill: '#173E5C', stroke: '#B8F1FF', lw: 1.8, radius: 3 });

    // 垂直燃料管束
    const pipeX = tower.rightX - 15;
    drawLine(ctx, pipeX, tower.topY + 14, pipeX, baseY - 6, 'rgba(27,84,120,0.9)', 7);
    drawLine(ctx, pipeX, tower.topY + 14, pipeX, baseY - 6, hexA(COLORS.cyan, 0.72), 2.2);

    // 双摆臂（伸展时右端严格贴合火箭左外缘；点火前旋转收回）
    const pad = state.pipeline.pads.pad1;
    const loading = model.cryoActive && (pad.fuelLoaded < ROCKETS[rocketId].fuelNeeded * 0.99 || !pad.rocketOnPad);
    const ret = easeInOut(clamp(retract, 0, 1));
    for (let i = 0; i < geo.arms.length; i++) {
      const arm = geo.arms[i];
      const pivotX = tower.rightX;
      const pivotY = arm.y;
      const len = arm.toX - arm.fromX;
      const angle = -1.36 * ret; // 向上折叠，贴近塔身
      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(angle);
      // 摆臂桁架（底梁 + 上弦 + 斜撑）
      const hArm = 15;
      const armGrad = ctx.createLinearGradient(0, -hArm, len, 0);
      armGrad.addColorStop(0, '#1B486A');
      armGrad.addColorStop(1, '#2B7298');
      ctx.fillStyle = armGrad;
      ctx.strokeStyle = '#B8F1FF';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -hArm);
      ctx.lineTo(len, -hArm * 0.45);
      ctx.lineTo(len, 5);
      ctx.lineTo(0, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 斜撑
      ctx.strokeStyle = hexA(COLORS.cyan, 0.7);
      ctx.lineWidth = 1.5;
      const braces = 6;
      for (let k = 0; k < braces; k++) {
        const x0 = (len / braces) * k;
        const x1 = (len / braces) * (k + 1);
        ctx.beginPath();
        ctx.moveTo(x0, 6);
        ctx.lineTo(x1, -hArm * 0.65);
        ctx.moveTo(x0, -hArm * 0.7);
        ctx.lineTo(x1, 2);
        ctx.stroke();
      }
      // 末端对接夹爪：正对火箭外缘，中间留极小软垫像素
      ctx.fillStyle = '#F2B84B';
      ctx.strokeStyle = '#FFF1C5';
      ctx.lineWidth = 1.6;
      ctx.fillRect(len - 9, -hArm * 0.6 - 1, 9, 16);
      ctx.strokeRect(len - 9, -hArm * 0.6 - 1, 9, 16);
      // 加注管线
      if (i === 0) {
        ctx.strokeStyle = hexA('#7BF0FF', 0.9);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len * 0.92, -2);
        ctx.stroke();
        if (loading && ret < 0.25) {
          ctx.strokeStyle = '#DFFBFF';
          ctx.lineWidth = 3;
          ctx.setLineDash([8, 22]);
          ctx.lineDashOffset = -(t * 80) % 30;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(len * 0.92, -2);
          ctx.stroke();
        }
      }
      ctx.restore();
      // 转轴节点
      drawCircle(ctx, pivotX, pivotY, 7.5, '#0E2B45', '#C6F4FF', 2);
      // 收回状态由塔架动作与右侧状态药丸共同表达；不在箭体上叠印半透明说明文字。
    }

    // 塔架内升降机微光
    const liftY = tower.topY + 18 + ((t * 26) % Math.max(20, tower.height - 36));
    ctx.fillStyle = hexA('#9FEFFF', 0.5);
    ctx.fillRect(tower.x + 12, liftY, 8, 12);
    ctx.strokeStyle = hexA(COLORS.cyan, 0.5);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(tower.x + 12, liftY, 8, 12);

    // 塔顶尺寸标注（工程蓝图感）
    const ratioLabel = `TOWER ×${(tower.heightRatio).toFixed(2)}`;
    drawLine(ctx, tower.x - 24, tower.topY, tower.x - 6, tower.topY, hexA(COLORS.cyan, 0.55), 1.4);
    drawLine(ctx, tower.x - 24, baseY, tower.x - 6, baseY, hexA(COLORS.cyan, 0.55), 1.4);
    drawLine(ctx, tower.x - 18, tower.topY, tower.x - 18, baseY, hexA(COLORS.cyan, 0.45), 1.4, [4, 5]);
    ctx.save();
    ctx.translate(tower.x - 30, (tower.topY + baseY) / 2);
    ctx.rotate(-Math.PI / 2);
    drawText(ctx, ratioLabel, 0, 0, { size: 16, weight: 700, mono: true, color: hexA(COLORS.cyan, 0.85), align: 'center' });
    ctx.restore();

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Atmosphere, cash/juice and build scanline
  // -------------------------------------------------------------------------

  private drawAtmosphere(ctx: Ctx, sim: GameSimulation, t: number): void {
    // 顶部/底部轻微暗角，把视线压向星港主体
    const top = ctx.createLinearGradient(0, 0, 0, 130);
    top.addColorStop(0, 'rgba(4,10,19,0.55)');
    top.addColorStop(1, 'rgba(4,10,19,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, SCENE_W, 130);
    // 底部海面/地台暗角
    const bottom = ctx.createLinearGradient(0, SCENE_H - 120, 0, SCENE_H);
    bottom.addColorStop(0, 'rgba(4,10,19,0)');
    bottom.addColorStop(1, 'rgba(4,10,19,0.55)');
    ctx.fillStyle = bottom;
    ctx.fillRect(0, SCENE_H - 120, SCENE_W, 120);
    // 微弱扫过的雷达线：随当前纪元皮肤改变色调
    const skin = SKINS.find((x) => x.id === sim.state.activeSkinId) ?? getSkin(sim.state.era);
    const sweep = (t * 0.045) % 1;
    const sy = sweep * SCENE_H;
    ctx.strokeStyle = hexA(skin.glow, 0.1);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(SCENE_W, sy);
    ctx.stroke();
    ctx.fillStyle = hexA(skin.accent, 0.035);
    ctx.fillRect(0, Math.max(0, sy - 46), SCENE_W, 46);
  }

  /** 四种天气的实时场景层：不拦截输入，不影响几何和可读性，只改变视觉氛围。 */
  private drawWeather(ctx: Ctx, id: string, t: number): void {
    ctx.save();
    if (id === 'jet') {
      const tint = ctx.createLinearGradient(0, 0, SCENE_W, SCENE_H);
      tint.addColorStop(0, 'rgba(71,209,255,0.03)');
      tint.addColorStop(1, 'rgba(71,209,255,0.12)');
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, SCENE_W, SCENE_H);
      ctx.lineCap = 'round';
      for (let i = 0; i < 26; i++) {
        const speed = 120 + (i % 5) * 36;
        const y = ((i * 89 + t * speed * 0.23) % (SCENE_H + 140)) - 70;
        const x = ((i * 173 + t * speed) % (SCENE_W + 420)) - 160;
        const len = 70 + (i % 4) * 36;
        ctx.strokeStyle = hexA(i % 3 === 0 ? '#D8F6FF' : '#47D1FF', 0.08 + (i % 4) * 0.025);
        ctx.lineWidth = 1.4 + (i % 3) * 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + len * 0.5, y - 8, x + len, y - 22);
        ctx.stroke();
      }
    } else if (id === 'storm') {
      ctx.fillStyle = 'rgba(5,10,24,0.27)';
      ctx.fillRect(0, 0, SCENE_W, SCENE_H);
      // 压顶雷暴云与斜雨
      for (let i = 0; i < 7; i++) {
        const cx = 80 + i * 155 + Math.sin(t * 0.22 + i) * 28;
        const cy = 28 + (i % 3) * 24 + Math.sin(t * 0.35 + i * 2) * 5;
        ctx.fillStyle = `rgba(31,48,76,${0.24 + (i % 3) * 0.06})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 132, 34 + (i % 3) * 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineCap = 'round';
      for (let i = 0; i < 52; i++) {
        const x = ((i * 197 + t * (190 + (i % 5) * 42)) % (SCENE_W + 160)) - 80;
        const y = ((i * 127 + t * (620 + (i % 4) * 90)) % (SCENE_H + 90)) - 40;
        ctx.strokeStyle = hexA(i % 5 === 0 ? '#BFE9FF' : '#7FAFE0', 0.12 + (i % 4) * 0.025);
        ctx.lineWidth = 1.2 + (i % 3) * 0.45;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 17, y + 40 + (i % 3) * 11);
        ctx.stroke();
      }
      const flash = (t * 0.47) % 1;
      if (flash < 0.085) {
        const k = 1 - flash / 0.085;
        ctx.fillStyle = `rgba(180,224,255,${0.12 * k})`;
        ctx.fillRect(0, 0, SCENE_W, SCENE_H);
        ctx.strokeStyle = `rgba(225,246,255,${0.9 * k})`;
        ctx.lineWidth = 4.5;
        ctx.shadowColor = '#7FDCFF';
        ctx.shadowBlur = 28;
        ctx.beginPath();
        ctx.moveTo(766, 18); ctx.lineTo(724, 136); ctx.lineTo(778, 118); ctx.lineTo(704, 266); ctx.lineTo(742, 226); ctx.lineTo(684, 344);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    } else if (id === 'alignment') {
      const tint = ctx.createLinearGradient(0, 0, SCENE_W, SCENE_H);
      tint.addColorStop(0, 'rgba(201,155,255,0.10)');
      tint.addColorStop(0.55, 'rgba(255,122,217,0.025)');
      tint.addColorStop(1, 'rgba(91,108,255,0.10)');
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, SCENE_W, SCENE_H);
      // 行星连珠光束与星尘
      for (let i = 0; i < 3; i++) {
        const gx = 310 + i * 210 + Math.sin(t * 0.3 + i) * 10;
        const g = ctx.createLinearGradient(gx - 38, 0, gx + 38, 0);
        g.addColorStop(0, 'rgba(201,182,255,0)');
        g.addColorStop(0.5, `rgba(201,182,255,${0.075 + i * 0.012})`);
        g.addColorStop(1, 'rgba(255,122,217,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(gx - 14, 0); ctx.lineTo(gx + 14, 0); ctx.lineTo(gx + 76, SCENE_H); ctx.lineTo(gx - 76, SCENE_H); ctx.fill();
      }
      for (let i = 0; i < 24; i++) {
        const x = (i * 139 + 37) % SCENE_W;
        const y = 70 + ((i * 211 + Math.sin(t * 0.4 + i) * 22) % (SCENE_H - 140));
        const r = 1.4 + (i % 3) * 0.8;
        ctx.fillStyle = hexA(i % 2 ? '#C9B6FF' : '#FF9BE6', 0.22 + 0.16 * Math.sin(t * 1.4 + i));
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // 晴空：天顶暖金晨光与低速薄云，让窗口平稳可辨
      const g = ctx.createLinearGradient(0, 0, 0, 260);
      g.addColorStop(0, 'rgba(255,196,112,0.075)');
      g.addColorStop(1, 'rgba(255,196,112,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, SCENE_W, 260);
      for (let i = 0; i < 3; i++) {
        const cx = ((i * 330 + t * 7) % (SCENE_W + 300)) - 150;
        ctx.fillStyle = 'rgba(170,218,240,0.035)';
        ctx.beginPath(); ctx.ellipse(cx, 138 + i * 38, 210, 22, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  private drawBuildFx(ctx: Ctx, sim: GameSimulation, now: number): void {
    const fx = sim.fx;
    if (fx.build) {
      const age = now - fx.build.at;
      if (age >= 0 && age < 1.8) {
        const rect = this.facilityRect(fx.build.id);
        if (rect) {
          const k = clamp(age / 1.8, 0, 1);
          const sweepY = lerp(rect.y, rect.y + rect.h, easeOutCubic(k));
          ctx.save();
          ctx.beginPath();
          ctx.rect(rect.x - 8, rect.y - 8, rect.w + 16, rect.h + 16);
          ctx.clip();
          const g = ctx.createLinearGradient(0, sweepY - 26, 0, sweepY + 14);
          g.addColorStop(0, 'rgba(71,209,255,0)');
          g.addColorStop(0.72, `rgba(107,228,255,${0.34 * (1 - k)})`);
          g.addColorStop(0.86, `rgba(220,250,255,${0.7 * (1 - k)})`);
          g.addColorStop(1, 'rgba(71,209,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(rect.x - 8, sweepY - 26, rect.w + 16, 42);
          ctx.restore();
          drawRoundRect(ctx, rect.x - 8, rect.y - 8, rect.w + 16, rect.h + 16, {
            fill: null,
            stroke: hexA(COLORS.cyan, (1 - k) * 0.8),
            lw: 2.6,
            radius: 12,
          });
          const label = fitText(ctx, '设施落成 · 蓝图点亮', rect.w - 20, 28, 700, false, 18);
          drawText(ctx, label.text, rect.x + rect.w / 2, rect.y + rect.h + 28 - k * 10, {
            size: label.size,
            weight: 700,
            color: hexA('#FFF0C4', 1 - k * 0.7),
            align: 'center',
            alpha: 1 - k * 0.65,
          });
        }
      }
    }
    void sim;
  }

  private facilityRect(id: FacilityId): { x: number; y: number; w: number; h: number } | null {
    switch (id) {
      case 'factory':
        return { ...SCENE_GEO.factory };
      case 'transport':
        return { x: 300, y: 356, w: 408, h: 180 };
      case 'vab':
        return { x: 700, y: 56, w: 270, h: 292 };
      case 'cryo':
        return { ...SCENE_GEO.cryo };
      case 'asds':
        return { ...SCENE_GEO.asds };
      case 'pad2_deep':
        return { ...SCENE_GEO.pad2Zone };
      default:
        return { x: 300, y: 560, w: 380, h: 350 };
    }
  }
}
