import { ROCKETS } from '../config/rockets';
import { COLORS } from '../config/theme';
import type { RocketId } from '../core/types';
import { clamp, hexA, lerp } from './CanvasKit';

export type Ctx = CanvasRenderingContext2D;

/**
 * 视觉瘦身系数：只作用于绘制层的横向比例（场景 / 机库 / 小游戏统一走这里），
 * 让 8 代火箭更修长、接近真实运载火箭的高径比；config 中的基础尺寸与玩法数值不变。
 */
const SLIM: Record<RocketId, number> = {
  T1: 0.442,
  T2: 0.507,
  T3: 0.517,
  T4: 0.453,
  T5: 0.502,
  T6: 0.479,
  T7: 0.384,
  T8: 0.328,
};

/**
 * 屏幕空间线宽换算系数（R1.6）：drawRocketArt 内 ctx.scale(scale, scale) 会把线宽放大 scale 倍，
 * 这里在绘制期间把 lineWidth / glow 乘以 1/max(0.5, scale)，让所有描边回到屏幕像素尺度，
 * 与整屏 2px 级极细 CAD 线稿保持同一套视觉语言。仅绘制层生效，不改变任何几何/玩法数据。
 */
let LS = 1;

/** R1.6：箭体外轮廓的屏幕像素线宽（与整屏 CAD 描边同一量级）。 */
export const ROCKET_HULL_STROKE_PX = 2.2;
/** R1.6：场景脐带摆臂圆头端点的半径（屏幕像素），用于计算与箭体轮廓的精准相切位置。 */
export const ROCKET_ARM_CAP_RADIUS = 2.5;

/**
 * 箭体轮廓半宽系数（以 bodyHalfWidth × SLIM 为单位，按距底部高度比例 f∈[0,1] 取值）。
 * 场景中的脐带摆臂端点与视觉箭体共用同一套轮廓函数，保证贴合误差 ≤ 2px。
 */
const PROFILES: Record<RocketId, (f: number) => number> = {
  T1: () => 1,
  T2: (f) => (f > 0.86 ? lerp(1, 1.1, clamp((f - 0.86) / 0.14, 0, 1)) : 1),
  T3: (f) => (f > 0.84 ? lerp(1, 1.08, clamp((f - 0.84) / 0.16, 0, 1)) : 1),
  T4: () => 1,
  T5: (f) =>
    f < 0.12 ? lerp(1.45, 1, clamp(f / 0.12, 0, 1)) : f > 0.88 ? lerp(1, 1.35, clamp((f - 0.88) / 0.12, 0, 1)) : 1,
  T6: (f) => (f > 0.76 ? 1.06 : 1),
  T7: (f) => (f <= 0.6 ? 1.25 : f < 0.64 ? lerp(1.25, 1, (f - 0.6) / 0.04) : 1),
  T8: (f) => (f <= 0.46 ? 1.42 : 1.08),
};

export function rocketHalfWidthAt(rocketId: RocketId, frac: number): number {
  const def = ROCKETS[rocketId];
  const f = clamp(frac, 0, 1);
  return def.bodyHalfWidth * SLIM[rocketId] * PROFILES[rocketId](f);
}

export function rocketLeftEdgeX(rocketId: RocketId, centerX: number, frac: number): number {
  return centerX - rocketHalfWidthAt(rocketId, frac);
}

export interface UmbilicalArm {
  localHeightFrac: number;
  y: number;
  fromX: number;
  toX: number;
  /** 与火箭左外缘的偏差，理论上恒为 0。 */
  gapPx: number;
}

export interface UmbilicalGeometry {
  padCenterX: number;
  baseY: number;
  rocketHeight: number;
  rocketTopY: number;
  tower: {
    x: number;
    y: number;
    width: number;
    height: number;
    bottomY: number;
    topY: number;
    rightX: number;
    heightRatio: number;
  };
  arms: [UmbilicalArm, UmbilicalArm];
}

const TOWER_WIDTH = 46;
const TOWER_GAP = 40;
const ARM_FRACTIONS: [number, number] = [0.34, 0.6];
export const UMBILICAL_HEIGHT_RATIO = 1.12;

/**
 * 计算脐带塔与双摆臂几何。要求：
 *  - 塔高 = 当前火箭高度 × 1.12（严格落在 1.08–1.18）
 *  - 两摆臂右端严格等于火箭左外缘，绝不在头锥上方悬空
 *  - 全部随火箭高度和轮廓自动缩放，适配 8 级火箭
 */
export function umbilicalGeometry(rocketId: RocketId, padCenterX: number, baseY: number): UmbilicalGeometry {
  const def = ROCKETS[rocketId];
  const h = def.heightPx;
  const maxW = Math.max(rocketHalfWidthAt(rocketId, ARM_FRACTIONS[0]), rocketHalfWidthAt(rocketId, ARM_FRACTIONS[1]));
  const towerRightX = padCenterX - maxW - TOWER_GAP;
  const towerX = towerRightX - TOWER_WIDTH;
  const towerHeight = h * UMBILICAL_HEIGHT_RATIO;
  const towerTopY = baseY - towerHeight;
  const arms = ARM_FRACTIONS.map((frac) => {
    const y = baseY - frac * h;
    const edgeX = rocketLeftEdgeX(rocketId, padCenterX, frac);
    return {
      localHeightFrac: frac,
      y,
      fromX: towerRightX,
      toX: edgeX,
      gapPx: 0,
    };
  }) as [UmbilicalArm, UmbilicalArm];
  return {
    padCenterX,
    baseY,
    rocketHeight: h,
    rocketTopY: baseY - h,
    tower: {
      x: towerX,
      y: towerTopY,
      width: TOWER_WIDTH,
      height: towerHeight,
      bottomY: baseY,
      topY: towerTopY,
      rightX: towerRightX,
      heightRatio: towerHeight / h,
    },
    arms,
  };
}

export function validateRocketHeights(): boolean {
  return (Object.keys(ROCKETS) as RocketId[]).every((id) => {
    const r = ROCKETS[id];
    return r.heightPx >= 185 && r.heightPx <= 265;
  });
}

// ---------------------------------------------------------------------------
// V4.1 · Neon engineering-blueprint rocket line art
//   深空半透明蓝图底色 + 高对比冰白/青色发光轮廓 + CAD 内部结构线。
//   全部构型（整箭 / 上面级 / 回收一级 / 机库预览）共用同一套笔触。
// ---------------------------------------------------------------------------

interface FlamePalette {
  outer: string;
  mid: string;
  core: string;
  glow: string;
}

const FLAMES: Record<RocketId, FlamePalette> = {
  T1: { outer: '#FF7A2E', mid: '#FFC24B', core: '#FFF8DC', glow: '#FF9A3D' },
  T2: { outer: '#FF8B3D', mid: '#FFD36B', core: '#F2FBFF', glow: '#FFB14D' },
  T3: { outer: '#FF9A3D', mid: '#FFDB7A', core: '#FFFFFF', glow: '#FFB84B' },
  T4: { outer: '#FF7A35', mid: '#FFD166', core: '#FFF7D6', glow: '#FFA24A' },
  T5: { outer: '#2C8DFF', mid: '#6BE4FF', core: '#F2FDFF', glow: '#47D1FF' },
  T6: { outer: '#5B8CFF', mid: '#B8D8FF', core: '#FFFFFF', glow: '#79C7FF' },
  T7: { outer: '#FF5A36', mid: '#FFB347', core: '#FFF0C9', glow: '#FF7C4B' },
  T8: { outer: '#7D6BFF', mid: '#6BE4FF', core: '#F3ECFF', glow: '#9D8CFF' },
};

/** 每代克制的点缀色（只用于细环、栅格舵、贮箱线框与能量核心，不做大面积实心涂抹）。 */
interface BpPal {
  hi: string;
  ice: string;
  accent: string;
  flame: FlamePalette;
}

const BP: Record<RocketId, BpPal> = {
  T1: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#F2B84B', flame: FLAMES.T1 },
  T2: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#47D1FF', flame: FLAMES.T2 },
  T3: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#B9C9D8', flame: FLAMES.T3 },
  T4: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#F2B84B', flame: FLAMES.T4 },
  T5: { hi: '#F2FDFF', ice: '#6CE5FF', accent: '#9AE8FF', flame: FLAMES.T5 },
  T6: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#FFB14D', flame: FLAMES.T6 },
  T7: { hi: '#EAF8FF', ice: '#6CE5FF', accent: '#FF8B5C', flame: FLAMES.T7 },
  T8: { hi: '#EFE9FF', ice: '#6CE5FF', accent: '#9D8CFF', flame: FLAMES.T8 },
};

interface ArtOpts {
  flame?: number;
  /** 0 = 正常实体；1 = 蓝图待装/虚影 */
  ghost?: number;
  /** 升空位移（px），仅沿垂直方向。 */
  lift?: number;
  /** 发射瞬间高频抖动（只作用于尾焰/烟尘，不改变箭体 x/rotation）。 */
  time?: number;
  /** 试飞级间分离：只绘制仍在工作的上面级与真空发动机，一级由挑战层单独绘制坠落。 */
  stageSeparated?: boolean;
  /** 试飞抛罩：整流罩已分离，露出折叠/展开的蓝色太阳能帆板与载荷；此时同样只绘上面级。 */
  fairingJettisoned?: boolean;
  /** 回收构型：从待命、下落到触地始终仅绘制可复用一级，不出现二级、整流罩或载荷。 */
  boosterOnly?: boolean;
  /** 回收着陆腿已展开：由挑战层按高度/触地状态传入，待命高空保持收拢。 */
  legsDeployed?: boolean;
}

type PathFn = (c: Ctx) => void;

function polyPath(pts: Array<[number, number]>): PathFn {
  return (c) => {
    pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
    c.closePath();
  };
}

function rectPath(x: number, y: number, w: number, h: number): PathFn {
  return (c) => {
    c.moveTo(x, y);
    c.lineTo(x + w, y);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.closePath();
  };
}

/** 深空半透明蓝图透底：极弱的纵向渐变，让背景星点/网格隐约可见。 */
function bpFill(ctx: Ctx, h: number, strength = 1): CanvasGradient {
  const g = ctx.createLinearGradient(0, -h, 0, 0);
  g.addColorStop(0, `rgba(15,42,74,${0.62 * strength})`);
  g.addColorStop(0.45, `rgba(11,30,54,${0.66 * strength})`);
  g.addColorStop(1, `rgba(8,22,40,${0.74 * strength})`);
  return g;
}

/** 高对比发光描边：宽而淡的外晕 + 收紧的光晕 + 锐利亮线三层叠出霓虹感。 */
function strokeGlow(ctx: Ctx, build: PathFn, color: string, lw: number, glow = 0): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  build(ctx);
  const px = lw * LS;
  if (glow > 0) {
    // 极轻的外晕：最多 0.6 屏幕像素，保持冰白轮廓锐利干净
    const g = Math.min(glow, 0.6) * LS;
    ctx.strokeStyle = hexA(color, 0.12);
    ctx.lineWidth = px + g * 1.5;
    ctx.stroke();
    ctx.strokeStyle = hexA(color, 0.22);
    ctx.lineWidth = px + g * 0.55;
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = px;
  ctx.stroke();
  ctx.restore();
}

function shape(ctx: Ctx, build: PathFn, fill: string | CanvasGradient | null, line: string | null, lw = 2, glow = 0): void {
  if (fill) {
    ctx.save();
    ctx.beginPath();
    build(ctx);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }
  if (line) strokeGlow(ctx, build, line, lw, glow);
}

/** 内部 CAD 细线（折线 / 虚线）。 */
function cad(ctx: Ctx, pts: Array<[number, number]>, color: string, lw = 1.1, dash?: number[]): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * LS;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dash) ctx.setLineDash(dash.map((v) => v * LS));
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

function cadEllipse(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, color: string, lw = 1.05, fill?: string, dash?: number[]): void {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (dash) ctx.setLineDash(dash.map((v) => v * LS));
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * LS;
  ctx.stroke();
  ctx.restore();
}

function dot(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 中轴虚线。 */
function axisDash(ctx: Ctx, x: number, y0: number, y1: number, color: string, lw = 1.05): void {
  cad(ctx, [[x, y0], [x, y1]], color, lw, [8, 7]);
}

/** 贮箱椭圆封头焊缝线框。 */
function tankSeam(ctx: Ctx, cx: number, y: number, halfW: number, color: string, lw = 1.1): void {
  cadEllipse(ctx, cx, y, halfW, Math.max(3.2, halfW * 0.22), color, lw);
}

/** 环带 / 环缝：横跨箭体的主细线（可带端点小圆）。 */
function ringLine(ctx: Ctx, x0: number, x1: number, y: number, color: string, lw = 1.4, glow = 0, ticks = false): void {
  strokeGlow(ctx, (c) => { c.moveTo(x0, y); c.lineTo(x1, y); }, color, lw, glow);
  if (ticks) {
    dot(ctx, x0, y, 1.9, color);
    dot(ctx, x1, y, 1.9, color);
  }
}

/** 级间舱桁架斜撑带（上下弦杆 + 交替斜腹杆 + 竖杆）。 */
function trussBand(ctx: Ctx, xL: number, xR: number, y0: number, y1: number, color: string, bays = 4, lw = 1.05): void {
  const w = xR - xL;
  const dy = (y1 - y0) / bays;
  const pts: Array<[[number, number], [number, number]]> = [];
  const seg = (a: [number, number], b: [number, number]): void => {
    pts.push([a, b]);
  };
  seg([xL, y0], [xR, y0]);
  seg([xL, y1], [xR, y1]);
  for (let i = 0; i < bays; i++) {
    const ya = y0 + dy * i;
    const yb = y0 + dy * (i + 1);
    seg(i % 2 === 0 ? [xL, ya] : [xR, ya], i % 2 === 0 ? [xR, yb] : [xL, yb]);
    if (i > 0) seg([xL, ya], [xR, ya]);
  }
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw * LS;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [a, b] of pts) {
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.stroke();
  ctx.restore();
  void w;
}

/** 尾焰：外焰 + 内焰 + 马赫环 + 炽光核心（叠加混合，炽热通透）。 */
function drawFlamePlume(
  ctx: Ctx,
  x: number,
  y: number,
  nozW: number,
  len: number,
  palette: FlamePalette,
  time: number,
  seed: number,
  diamonds: boolean,
): void {
  if (len <= 1) return;
  const flick = 0.9 + 0.07 * Math.sin(time * 29 + seed * 2.1) + 0.04 * Math.sin(time * 61 + seed);
  const L = len * flick;
  const w = nozW;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 外层柔晕
  const halo = ctx.createRadialGradient(x, y + L * 0.28, 2, x, y + L * 0.28, Math.max(w * 1.6, L * 0.72));
  halo.addColorStop(0, hexA(palette.glow, 0.36));
  halo.addColorStop(0.55, hexA(palette.outer, 0.14));
  halo.addColorStop(1, hexA(palette.outer, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y + L * 0.28, Math.max(w * 1.6, L * 0.72), 0, Math.PI * 2);
  ctx.fill();
  // 外焰
  const g = ctx.createLinearGradient(0, y, 0, y + L);
  g.addColorStop(0, hexA(palette.outer, 0.95));
  g.addColorStop(0.35, hexA(palette.mid, 0.76));
  g.addColorStop(1, hexA(palette.glow, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.46, y);
  ctx.bezierCurveTo(x - w * 0.98, y + L * 0.26, x - w * 0.5, y + L * 0.66, x + Math.sin(time * 47 + seed) * w * 0.12, y + L);
  ctx.bezierCurveTo(x + w * 0.55, y + L * 0.62, x + w * 0.98, y + L * 0.24, x + w * 0.46, y);
  ctx.closePath();
  ctx.fill();
  // 内焰
  const g2 = ctx.createLinearGradient(0, y, 0, y + L * 0.72);
  g2.addColorStop(0, hexA(palette.core, 0.98));
  g2.addColorStop(0.4, hexA(palette.mid, 0.85));
  g2.addColorStop(1, hexA(palette.mid, 0));
  ctx.fillStyle = g2;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.24, y);
  ctx.quadraticCurveTo(x - w * 0.34, y + L * 0.32, x, y + L * 0.76);
  ctx.quadraticCurveTo(x + w * 0.34, y + L * 0.32, x + w * 0.24, y);
  ctx.closePath();
  ctx.fill();
  // 马赫环
  if (diamonds) {
    for (let i = 0; i < 4; i++) {
      const dy = y + L * (0.12 + i * 0.13);
      const r = w * (0.36 - i * 0.058);
      ctx.fillStyle = hexA(palette.core, 0.66 - i * 0.115);
      ctx.beginPath();
      ctx.ellipse(x, dy, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 炽光核心
  const rg = ctx.createRadialGradient(x, y + L * 0.12, 2, x, y + L * 0.12, Math.max(18, L * 0.55));
  rg.addColorStop(0, hexA(palette.glow, 0.46));
  rg.addColorStop(0.4, hexA(palette.outer, 0.18));
  rg.addColorStop(1, hexA(palette.outer, 0));
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(x, y + L * 0.12, Math.max(18, L * 0.55), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 发动机喷管：蓝图钟形线稿 + 冷却肋线（半透明底，不做金属实心）。 */
function nozzle(ctx: Ctx, x: number, yTop: number, yBot: number, wTop: number, wBot: number, pal: BpPal): void {
  const p: PathFn = (c) => {
    c.moveTo(x - wTop / 2, yTop);
    c.quadraticCurveTo(x - wTop * 0.62, (yTop + yBot) / 2, x - wBot / 2, yBot);
    c.lineTo(x + wBot / 2, yBot);
    c.quadraticCurveTo(x + wTop * 0.62, (yTop + yBot) / 2, x + wTop / 2, yTop);
    c.closePath();
  };
  shape(ctx, p, 'rgba(9,24,42,0.78)', hexA(pal.hi, 0.86), 1.4, 1.8);
  // 冷却肋线：自喉部放射到出口唇缘
  const ribs = [-0.62, -0.3, 0.0, 0.3, 0.62];
  ctx.save();
  ctx.strokeStyle = hexA(pal.ice, 0.34);
  ctx.lineWidth = 0.9 * LS;
  for (let i = 0; i < ribs.length; i++) {
    const k = ribs[i];
    const xt0 = x + k * wTop * 0.5;
    const xt1 = x + k * wBot * 0.5;
    const xm = x + k * lerp(wTop, wBot, 0.35) * 0.42;
    ctx.beginPath();
    ctx.moveTo(xt0, yTop + 1.2);
    ctx.quadraticCurveTo(xm, (yTop + yBot) / 2, xt1, yBot - 1.2);
    ctx.stroke();
  }
  // 出口唇缘双线
  ctx.strokeStyle = hexA(pal.hi, 0.92);
  ctx.lineWidth = 1.25 * LS;
  ctx.beginPath();
  ctx.moveTo(x - wBot / 2, yBot);
  ctx.lineTo(x + wBot / 2, yBot);
  ctx.stroke();
  ctx.restore();
}

/** 栅格舵：纯线框网格（钛灰 / 冰青 / 点缀色），不做实心黑块。 */
function drawGridFin(ctx: Ctx, sx: number, x: number, y: number, w: number, h: number, pal: BpPal, tint?: string, hot = true): void {
  const col = tint ?? pal.ice;
  const base = hot ? 1 : 0.58;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(sx * 0.1);
  shape(ctx, rectPath(-w / 2, -h / 2, w, h), `rgba(12,30,52,${0.42 * base})`, hexA(col, hot ? 0.95 : 0.6), hot ? 1.45 : 1.2, hot ? 1.3 : 0);
  // 精细网格：外框内 4×4 单元 + 中肋
  ctx.strokeStyle = hexA(col, hot ? 0.7 : 0.4);
  ctx.lineWidth = (hot ? 0.95 : 0.8) * LS;
  ctx.beginPath();
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(-w / 2 + (w * i) / 4, -h / 2);
    ctx.lineTo(-w / 2 + (w * i) / 4, h / 2);
  }
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(-w / 2, -h / 2 + (h * i) / 4);
    ctx.lineTo(w / 2, -h / 2 + (h * i) / 4);
  }
  // 对角斜撑（仅主格）
  ctx.moveTo(-w / 4, -h / 2);
  ctx.lineTo(0, 0);
  ctx.lineTo(w / 4, -h / 2);
  ctx.moveTo(-w / 4, h / 2);
  ctx.lineTo(0, 0);
  ctx.lineTo(w / 4, h / 2);
  ctx.stroke();
  ctx.restore();
}

/** 上面级真空发动机：大面积冷色钟形线稿 + 再生冷却环肋。 */
function drawVacuumEngine(ctx: Ctx, bw: number, pal: BpPal, t: number, flameLevel: number, seed: number): void {
  // 万向节与涡轮泵
  shape(ctx, rectPath(-bw * 0.42, -6, bw * 0.84, 11), 'rgba(10,26,46,0.8)', hexA(pal.hi, 0.8), 1.35, 1.6);
  cad(ctx, [[-bw * 0.68, 3.6], [bw * 0.68, 3.6]], hexA(pal.ice, 0.85), 1.3);
  // 铌合金延伸喷管：宽口钟形
  const bell: PathFn = (c) => {
    c.moveTo(-bw * 0.39, 5);
    c.bezierCurveTo(-bw * 0.58, 17, -bw * 0.94, 29, -bw * 1.32, 35);
    c.quadraticCurveTo(0, 42, bw * 1.32, 35);
    c.bezierCurveTo(bw * 0.94, 29, bw * 0.58, 17, bw * 0.39, 5);
    c.closePath();
  };
  shape(ctx, bell, 'rgba(8,22,42,0.82)', hexA(pal.hi, 0.92), 1.55, 2.2);
  // 冷却肋骨：放射线
  ctx.save();
  ctx.strokeStyle = hexA(pal.ice, 0.34);
  ctx.lineWidth = 0.9 * LS;
  for (const k of [-0.78, -0.42, 0, 0.42, 0.78]) {
    ctx.beginPath();
    ctx.moveTo(k * bw * 0.39, 6);
    ctx.bezierCurveTo(k * bw * 0.62, 17, k * bw * 1.0, 29, k * bw * 1.3, 35);
    ctx.stroke();
  }
  ctx.restore();
  // 再生冷却环
  for (const k of [0.45, 0.72]) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 7 + 28 * k, bw * (0.5 + k * 0.58), 2.6 + k * 1.6, 0, 0, Math.PI);
    ctx.strokeStyle = hexA(pal.ice, 0.3 + k * 0.28);
    ctx.lineWidth = 1.25 * LS;
    ctx.stroke();
    ctx.restore();
  }
  if (flameLevel > 0.01) {
    // 真空羽流：宽阔、半透明、带马赫环；不继承一级的火焰。
    const vacuum: FlamePalette = { outer: '#398DFF', mid: '#78D9FF', core: '#F2FDFF', glow: pal.flame.glow };
    drawFlamePlume(ctx, 0, 36, bw * 1.72, 132 * flameLevel, vacuum, t, seed, true);
    drawFlamePlume(ctx, 0, 36, bw * 0.72, 92 * flameLevel, { outer: '#A5E5FF', mid: '#E8F9FF', core: '#FFFFFF', glow: pal.flame.glow }, t, seed + 1.7, false);
  }
}

/** 抛罩后真正可见的载荷：线框太阳能帆板（蓝青玻璃栅格）、总线与通信天线。 */
function drawExposedPayload(ctx: Ctx, bw: number, h: number, t: number, pal: BpPal): void {
  const y = -h * 0.395;
  ctx.save();
  ctx.translate(0, y);
  for (const sx of [-1, 1]) {
    // 展开桁架
    cad(ctx, [[sx * bw * 0.48, 0], [sx * bw * 2.52, 0]], hexA(pal.hi, 0.9), 2.1);
    cad(ctx, [[sx * bw * 0.48, -3.2], [sx * bw * 2.5, -3.2]], hexA(pal.ice, 0.45), 0.9);
    for (let k = 0; k < 2; k++) {
      const x0 = sx * bw * (0.66 + k * 0.95);
      const ww = bw * 0.88;
      const xl = Math.min(x0, x0 + sx * ww);
      // 帆板：深蓝玻璃透底 + 发光边框 + 电池栅格（蓝图化，非实心亮蓝）
      const pg = ctx.createLinearGradient(xl, -20, xl + ww, 20);
      pg.addColorStop(0, 'rgba(28,105,242,0.42)');
      pg.addColorStop(0.5, 'rgba(66,183,255,0.30)');
      pg.addColorStop(1, 'rgba(18,82,201,0.42)');
      shape(ctx, rectPath(xl, -20, ww, 40), pg, hexA('#A7E6FF', 0.92), 1.5, 2.6);
      ctx.strokeStyle = hexA(pal.ice, 0.42);
      ctx.lineWidth = 0.85 * LS;
      ctx.beginPath();
      for (let i = 1; i < 5; i++) {
        ctx.moveTo(xl + (ww * i) / 5, -20);
        ctx.lineTo(xl + (ww * i) / 5, 20);
      }
      for (let i = 1; i < 4; i++) {
        ctx.moveTo(xl, -20 + (40 * i) / 4);
        ctx.lineTo(xl + ww, -20 + (40 * i) / 4);
      }
      ctx.stroke();
      // 电池片中点微光
      dot(ctx, xl + ww * 0.3, -10, 1.5, hexA('#9AE8FF', 0.75));
      dot(ctx, xl + ww * 0.72, 10, 1.5, hexA('#9AE8FF', 0.55));
    }
    cadEllipse(ctx, sx * bw * 0.52, 0, 3.4, 3.4, pal.hi, 1.2, '#0E2438');
  }
  // 载荷适配器（琥珀细线框）与仪器总线
  shape(ctx, polyPath([[-bw * 0.66, -14], [bw * 0.66, -14], [bw * 0.48, 16], [-bw * 0.48, 16]]), 'rgba(30,24,10,0.4)', hexA('#FFC66B', 0.9), 1.45, 2);
  cad(ctx, [[-bw * 0.56, -7], [bw * 0.56, -7]], hexA('#FFC66B', 0.5), 0.9);
  shape(ctx, rectPath(-bw * 0.48, -32, bw * 0.96, 38), 'rgba(10,24,42,0.88)', hexA(pal.hi, 0.92), 1.7, 2.2);
  shape(ctx, rectPath(-bw * 0.37, -25, bw * 0.74, 12), 'rgba(14,36,58,0.9)', hexA(pal.ice, 0.9), 1);
  for (let i = 0; i < 3; i++) dot(ctx, -bw * 0.24 + i * bw * 0.24, -10, 2.5, i === 0 ? '#7CFFD0' : i === 1 ? '#FFD37A' : '#FF9AB0');
  // 通信天线与指向碟
  cad(ctx, [[0, -32], [0, -45]], hexA(pal.hi, 0.95), 1.7);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, -46, bw * 0.52, 6, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = hexA(pal.ice, 0.2);
  ctx.fill();
  ctx.strokeStyle = hexA(pal.hi, 0.95);
  ctx.lineWidth = 1.5 * LS;
  ctx.stroke();
  ctx.restore();
  cadEllipse(ctx, 0, -46, bw * 0.52, 6, hexA(pal.ice, 0.8), 1.15);
  cad(ctx, [[-bw * 0.24, -46], [0, -12]], hexA(pal.ice, 0.45), 0.85);
  cad(ctx, [[bw * 0.24, -46], [0, -12]], hexA(pal.ice, 0.45), 0.85);
  // 星点反光
  const gl = ctx.createLinearGradient(-bw * 2, -20, bw * 0.4, 20);
  gl.addColorStop(0, 'rgba(255,255,255,0)');
  gl.addColorStop(0.45, `rgba(190,235,255,${0.1 + 0.06 * Math.sin(t * 2.2)})`);
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(-bw * 2.52, -20, bw * 5.04, 40);
  ctx.restore();
}

/** 通用整流/锥形舱段路径：底部 yBot → 肩部 ySh → 尖顶 yTip。a/tight/low 控制流线尖锐度。 */
function taper(hw: number, yBot: number, ySh: number, yTip: number, a = 0.3, tight = 0.12, low = 0.42): PathFn {
  const dy = ySh - yTip;
  return (c) => {
    c.moveTo(-hw, yBot);
    c.lineTo(-hw, ySh);
    c.bezierCurveTo(-hw, ySh - dy * a, -hw * tight, yTip + dy * low, 0, yTip);
    c.bezierCurveTo(hw * tight, yTip + dy * low, hw, ySh - dy * a, hw, ySh);
    c.lineTo(hw, yBot);
    c.closePath();
  };
}

/** 箭体外壳：深空半透蓝图底 + 高对比发光外轮廓。 */
function hull(ctx: Ctx, p: PathFn, pal: BpPal, h: number, lw = 2.2, glow = 0.4): void {
  void pal;
  void lw;
  void glow;
  // R1.6：所有箭体外轮廓统一为 2.2 屏幕像素的纯净冰白锐利细线，外晕 ≤0.6px
  shape(ctx, p, bpFill(ctx, h), '#EAF4FF', ROCKET_HULL_STROKE_PX, 0.4);
}

/** 内侧细冰青副线（双线轮廓感）。 */
function rails(ctx: Ctx, hw: number, y0: number, y1: number, pal: BpPal, alpha = 0.42): void {
  const col = hexA(pal.ice, alpha);
  for (const sx of [-1, 1]) {
    cad(ctx, [[sx * (hw - 2.6), y0], [sx * (hw - 2.6), y1]], col, 1.0);
  }
}

/** 线框尾翼/翼片：半透明透底 + 发光边 + 内部斜撑。 */
function fin(ctx: Ctx, pts: Array<[number, number]>, pal: BpPal, col?: string, inner = true): void {
  const c = col ?? hexA(pal.ice, 0.9);
  const n = pts.length;
  shape(ctx, polyPath(pts), 'rgba(10,28,50,0.42)', c, 1.7, 0.5);
  if (inner) {
    const a = pts[0];
    const b = pts[n - 2];
    cad(ctx, [[lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.82), lerp(a[1], b[1], 0.82)]], hexA(pal.ice, 0.44), 0.9);
    cad(ctx, [[lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [pts[1][0] * 0.5 + a[0] * 0.5, lerp(a[1], b[1], 0.25) - 6]], hexA(pal.ice, 0.3), 0.85);
  }
}

/** 线框紧固件小圆点。 */
function rivetLine(ctx: Ctx, x: number, y0: number, y1: number, step: number, color: string, r = 1.25): void {
  const n = Math.max(1, Math.round((y1 - y0) / step));
  for (let i = 0; i <= n; i++) dot(ctx, x, lerp(y0, y1, i / n), r, color);
}

/**
 * 分离后的上面级/抛罩载荷（蓝色线稿版）。local y=0 是真空喷口安装面。
 */
function drawUpperStageOnly(
  ctx: Ctx,
  id: RocketId,
  h: number,
  bw: number,
  def: (typeof ROCKETS)[RocketId],
  pal: BpPal,
  t: number,
  flameLevel: number,
  jettisoned: boolean,
): void {
  const baseline = jettisoned ? -h * 0.535 : -h * 0.55;
  ctx.save();
  ctx.translate(0, baseline);
  const uH = h * 0.245;
  drawVacuumEngine(ctx, bw, pal, t, flameLevel, 5.2 + def.tier * 0.37);
  const w2 = bw * 0.82;
  const tank: PathFn = (c) => {
    c.moveTo(-w2, -uH + 12);
    c.quadraticCurveTo(-w2, -uH, -w2 * 0.78, -uH);
    c.lineTo(w2 * 0.78, -uH);
    c.quadraticCurveTo(w2, -uH, w2, -uH + 12);
    c.lineTo(w2 * 0.87, -10);
    c.quadraticCurveTo(w2 * 0.72, 2, w2 * 0.42, 4);
    c.lineTo(-w2 * 0.42, 4);
    c.quadraticCurveTo(-w2 * 0.72, 2, -w2 * 0.87, -10);
    c.closePath();
  };
  hull(ctx, tank, pal, h * 0.3, 2.0, 2.8);
  // 贮箱封头焊缝、中轴、冷氦加注管
  tankSeam(ctx, 0, -uH * 0.86, w2 * 0.74, hexA(pal.ice, 0.42), 1.0);
  tankSeam(ctx, 0, -uH * 0.12, w2 * 0.72, hexA(pal.ice, 0.42), 1.0);
  axisDash(ctx, 0, -uH * 0.94, -4, hexA(pal.ice, 0.36), 0.95);
  cad(ctx, [[w2 - 4.2, -uH * 0.86], [w2 - 4.2, -uH * 0.12]], hexA(pal.ice, 0.55), 1.05);
  cad(ctx, [[-w2 + 3.6, -uH * 0.82], [-w2 + 3.6, -uH * 0.18]], hexA(pal.ice, 0.42), 0.95);
  for (let k = 0; k < 2; k++) {
    cadEllipse(ctx, 0, -uH * (0.4 + k * 0.26), w2 * 0.86, 3.2, hexA(pal.ice, 0.42), 1.0);
  }
  // 克制的点缀色环带（细线，双线夹出空槽）
  strokeGlow(ctx, rectPath(-w2 * 0.985, -uH * 0.53, w2 * 1.97, 1.9), pal.accent, 1.5, 1.8);
  strokeGlow(ctx, rectPath(-w2 * 0.985, -uH * 0.47, w2 * 1.97, 1.2), hexA(pal.accent, 0.65), 0.9, 0);
  rivetLine(ctx, w2 * 0.62, -uH * 0.9, -uH * 0.58, 9, hexA(pal.ice, 0.55), 1.05);
  for (let i = 0; i < 3; i++) dot(ctx, w2 * 0.45, -uH * (0.22 + i * 0.07), 1.9, hexA(pal.ice, 0.9));
  // 冷气姿控喷口（线框小方盒）
  for (const sx of [-1, 1]) {
    shape(ctx, rectPath(sx * bw * 0.81, -uH * 0.18, bw * 0.17, 7), 'rgba(10,26,46,0.85)', hexA(pal.ice, 0.9), 1.15, 1.2);
    shape(ctx, rectPath(sx * bw * 0.72, -uH * 0.8, 5, uH * 0.22), 'rgba(12,30,52,0.7)', hexA(pal.hi, 0.75), 1.0, 0);
  }
  if (def.fairing) {
    if (jettisoned) {
      shape(ctx, rectPath(-w2 * 0.68, -uH - 7, w2 * 1.36, 9), 'rgba(12,30,52,0.85)', hexA(pal.hi, 0.9), 1.35, 1.6);
      drawExposedPayload(ctx, bw, h, t, pal);
      ctx.save();
      ctx.globalAlpha = 0.42 + 0.1 * Math.sin(t * 3.1);
      ctx.strokeStyle = hexA(pal.ice, 0.9);
      ctx.lineWidth = 1.7 * LS;
      ctx.setLineDash([7 * LS, 6 * LS]);
      for (const sx of [-1, 1]) {
        ctx.save();
        ctx.translate(sx * (bw * 2.0 + 9), -h * 0.285);
        ctx.rotate(sx * 0.32);
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.quadraticCurveTo(sx * bw * 1.12, -4, sx * bw * 1.2, -22);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    } else {
      const dy = h * 0.465 - uH - 2;
      const fair: PathFn = (c) => {
        c.moveTo(-w2, -uH + 2);
        c.bezierCurveTo(-w2 * 1.02, -uH - 2 - dy * 0.3, -w2 * 0.85, -h * 0.43, 0, -h * 0.465);
        c.bezierCurveTo(w2 * 0.85, -h * 0.43, w2 * 1.02, -uH - 2 - dy * 0.3, w2, -uH + 2);
        c.closePath();
      };
      hull(ctx, fair, pal, h * 0.42, 2.0, 2.8);
      cad(ctx, [[0, -h * 0.463], [0, -uH]], hexA(pal.ice, 0.4), 1.0);
      cadEllipse(ctx, 0, -uH - 14, w2 * 0.9, 4, hexA(pal.ice, 0.42), 1.0);
      axisDash(ctx, 0, -h * 0.44, -uH * 0.8, hexA(pal.ice, 0.32), 0.95);
      strokeGlow(ctx, rectPath(-w2, -uH - 9, w2 * 2, 2.2), pal.accent, 1.6, 2.0);
      strokeGlow(ctx, rectPath(-w2, -uH - 3.4, w2 * 2, 1.2), hexA(pal.accent, 0.7), 0.9, 0);
      for (const sx of [-1, 1]) dot(ctx, sx * w2 * 0.58, -uH - 14, 1.8, hexA(pal.ice, 0.85));
      dot(ctx, 0, -uH - h * 0.025, 2.4, hexA(pal.accent, 0.95));
    }
  } else {
    const noseY = -h * 0.44;
    const nose: PathFn = (c) => {
      c.moveTo(-w2, -uH + 3);
      c.bezierCurveTo(-w2 * 1.05, -uH - 24, -w2 * 0.58, -h * 0.435, 0, noseY);
      c.bezierCurveTo(w2 * 0.58, -h * 0.435, w2 * 1.05, -uH - 24, w2, -uH + 3);
      c.closePath();
    };
    hull(ctx, nose, pal, h * 0.42, 2.0, 2.8);
    strokeGlow(ctx, rectPath(-w2, -uH - 9, w2 * 2, 2.2), pal.accent, 1.6, 2.0);
    cad(ctx, [[0, noseY + h * 0.02], [0, -uH]], hexA(pal.ice, 0.38), 1.0);
    cadEllipse(ctx, 0, -uH - h * 0.035, w2 * 0.86, 3.6, hexA(pal.ice, 0.42), 1.0);
    for (const sx of [-1, 1]) {
      fin(ctx, [[sx * w2 * 0.9, -uH - 6], [sx * w2 * 1.62, -uH - 1], [sx * w2 * 1.32, -uH + 12], [sx * w2 * 0.9, -uH + 9]], pal, hexA(pal.ice, 0.88), false);
    }
    for (let i = 0; i < 3; i++) dot(ctx, -w2 * 0.4 + i * w2 * 0.4, -uH * 0.62, 2.3, hexA(pal.ice, 0.95));
    dot(ctx, 0, -h * 0.383, 2.5, hexA(pal.hi, 0.95));
  }
  ctx.restore();
}

/**
 * 回收专用一级（蓝色线稿版）：平顶级间段、钛灰/青色线框栅格舵、三台海平面发动机。
 */
function drawRecoveryBooster(
  ctx: Ctx,
  id: RocketId,
  h: number,
  bw: number,
  def: (typeof ROCKETS)[RocketId],
  pal: BpPal,
  t: number,
  flameLevel: number,
  legsDeployed: boolean,
): void {
  const top = -h * 0.685;
  const bodyTop = -h * 0.635;
  // 发动机簇：海平面喷钟
  if (flameLevel > 0.01) {
    drawFlamePlume(ctx, 0, 8, bw * 1.32, 132 * flameLevel, pal.flame, t, 3.2 + def.tier, true);
    drawFlamePlume(ctx, -bw * 0.63, 4, bw * 0.64, 106 * flameLevel, pal.flame, t, 4.1 + def.tier, false);
    drawFlamePlume(ctx, bw * 0.63, 4, bw * 0.64, 106 * flameLevel, pal.flame, t, 4.7 + def.tier, false);
  }
  nozzle(ctx, 0, -12, 9, bw * 0.59, bw * 1.08, pal);
  nozzle(ctx, -bw * 0.63, -11, 4, bw * 0.45, bw * 0.76, pal);
  nozzle(ctx, bw * 0.63, -11, 4, bw * 0.45, bw * 0.76, pal);

  // 主贮箱（平顶一级）：深空透底 + 冰白发光轮廓
  const body: PathFn = (c) => {
    c.moveTo(-bw * 0.94, bodyTop);
    c.lineTo(bw * 0.94, bodyTop);
    c.lineTo(bw * 0.94, -6);
    c.lineTo(-bw * 0.94, -6);
    c.closePath();
  };
  hull(ctx, body, pal, h * 0.7, 2.05, 2.8);
  // 不锈钢腹板纵向加强筋（透明白线）
  for (const k of [-0.56, -0.2, 0.2, 0.56]) {
    cad(ctx, [[k * bw, bodyTop + 8], [k * bw, -h * 0.03]], hexA(pal.ice, 0.3), 0.95);
  }
  // 中轴、贮箱封头、隔框环线
  axisDash(ctx, 0, bodyTop + 4, -h * 0.03, hexA(pal.ice, 0.38), 1.0);
  for (const f of [0.045, 0.155, 0.255, 0.44, 0.56]) {
    cadEllipse(ctx, 0, -h * f * 0.635 * 1.52, bw * 0.9, 3.0, hexA(pal.ice, 0.34), 1.0);
  }
  // 环缝点缀：青白双线环带
  for (const y of [-h * 0.235, -h * 0.145]) {
    strokeGlow(ctx, rectPath(-bw * 0.94, y, bw * 1.88, 1.9), hexA(pal.ice, 0.85), 1.25, 1.4);
  }
  strokeGlow(ctx, (c) => { c.moveTo(-bw * 0.94, -h * 0.29); c.lineTo(-bw * 0.94, -h * 0.27); c.moveTo(bw * 0.94, -h * 0.29); c.lineTo(bw * 0.94, -h * 0.27); }, pal.accent, 1.6, 1.8);
  strokeGlow(ctx, rectPath(-bw * 0.94, -h * 0.278, bw * 1.88, 1.7), hexA(pal.accent, 0.85), 1.25, 1.4);
  rivetLine(ctx, -bw * 0.74, bodyTop + 10, -h * 0.29, 13, hexA(pal.ice, 0.42), 1.05);
  rivetLine(ctx, bw * 0.8, bodyTop + 10, -h * 0.29, 13, hexA(pal.ice, 0.42), 1.05);
  shape(ctx, rectPath(bw * 0.66, bodyTop + h * 0.07, 4.2, h * 0.34), 'rgba(10,26,46,0.7)', hexA(pal.hi, 0.78), 1.05, 0);
  for (const sx of [-1, 1]) shape(ctx, rectPath(sx * bw * 0.74 - (sx > 0 ? 0 : bw * 0.18), -h * 0.2, bw * 0.18, 7), 'rgba(10,26,46,0.8)', hexA(pal.ice, 0.9), 1.05, 0);

  // 平顶级间段：线框承载环 + 暗色透底 + 分离面高亮
  shape(ctx, rectPath(-bw * 1.02, top, bw * 2.04, h * 0.074), 'rgba(12,30,54,0.82)', hexA(pal.hi, 0.9), 1.85, 2.2);
  trussBand(ctx, -bw * 0.98, bw * 0.98, top + h * 0.016, top + h * 0.058, hexA(pal.ice, 0.42), 6, 1.0);
  strokeGlow(ctx, rectPath(-bw * 1.04, top, bw * 2.08, 1.9), hexA(pal.ice, 0.9), 1.2, 1.4);
  strokeGlow(ctx, (c) => { c.moveTo(-bw * 0.92, bodyTop + 2); c.quadraticCurveTo(0, bodyTop + 8, bw * 0.92, bodyTop + 2); }, pal.accent, 1.9, 2.0);
  for (let i = -2; i <= 2; i++) dot(ctx, i * bw * 0.32, top + 5, 1.45, hexA(pal.hi, 0.85));

  // 四片线框栅格舵（左右各一近一远）
  for (const sx of [-1, 1]) {
    drawGridFin(ctx, sx, sx * bw * 1.2, top + h * 0.012, bw * 0.64, h * 0.094, pal, pal.accent, true);
    drawGridFin(ctx, sx, sx * bw * 1.14, top + h * 0.087, bw * 0.48, h * 0.052, pal, pal.ice, true);
  }

  // 着陆腿机械连杆：展开=主承力腿+液压作动筒+脚垫；收拢=贴壁矢状锁杆
  for (const sx of [-1, 1]) {
    if (legsDeployed) {
      const hip: [number, number] = [sx * bw * 0.82, -h * 0.27];
      const knee: [number, number] = [sx * bw * 1.36, -h * 0.16];
      const foot: [number, number] = [sx * bw * 2.48, -3];
      // 主连杆（线框桁架：双线 + 中间斜撑）
      strokeGlow(ctx, polyPath([hip, knee, foot]), hexA(pal.hi, 0.95), 2.4, 2.2);
      const ox = sx * 2.2;
      for (let k = 0; k < 3; k++) {
        const f0 = k / 3;
        const f1 = (k + 1) / 3;
        const a: [number, number] = [lerp(hip[0], knee[0], f0) + ox, lerp(hip[1], knee[1], f0)];
        const b: [number, number] = [lerp(knee[0], foot[0], f1) - ox, lerp(knee[1], foot[1], f1)];
        cad(ctx, [a, b], hexA(pal.ice, 0.55), 0.95);
      }
      // 液压作动筒（伸缩双段）
      cad(ctx, [[sx * bw * 0.94, -h * 0.115], [sx * bw * 1.75, -h * 0.042]], pal.accent, 1.9);
      cad(ctx, [[sx * bw * 0.94, -h * 0.115], [sx * bw * 1.36, -h * 0.078]], hexA(pal.accent, 0.55), 3.2);
      dot(ctx, hip[0], hip[1], 3.4, hexA(pal.hi, 0.95));
      dot(ctx, knee[0], knee[1], 2.6, hexA(pal.ice, 0.9));
      // 宽脚垫（线框椭圆）
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(foot[0], foot[1], bw * 0.58, 4.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12,30,54,0.7)';
      ctx.fill();
      ctx.strokeStyle = hexA(pal.hi, 0.95);
      ctx.lineWidth = 1.55 * LS;
      ctx.stroke();
      ctx.strokeStyle = hexA(pal.ice, 0.55);
      ctx.lineWidth = 0.95 * LS;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(foot[0] + k * bw * 0.22, foot[1] - 2.2);
        ctx.lineTo(foot[0] + k * bw * 0.22 - sx * 2, foot[1] + 2.8);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // 收拢：贴壁的矢状收拢腿与锁扣
      const a: [number, number] = [sx * bw * 0.82, -h * 0.275];
      const b: [number, number] = [sx * (bw * 1.03 + 3), -h * 0.09];
      const c2: [number, number] = [sx * (bw + 4), -4];
      strokeGlow(ctx, polyPath([a, b, c2]), hexA(pal.ice, 0.75), 1.55, 1.2);
      shape(ctx, rectPath(sx > 0 ? bw - 1 : -bw - 5, -h * 0.355, 6, 9), 'rgba(10,26,46,0.85)', pal.accent, 1.25, 1.4);
      dot(ctx, c2[0], c2[1], 2.5, hexA(pal.hi, 0.9));
      cad(ctx, [[sx * bw * 0.82, -h * 0.275], [sx * bw * 0.92, -h * 0.1]], hexA(pal.ice, 0.42), 1.0);
    }
  }
  // 底部热反射弧
  ctx.save();
  ctx.strokeStyle = hexA(pal.ice, 0.45);
  ctx.lineWidth = 1.35 * LS;
  ctx.beginPath();
  ctx.moveTo(-bw * 0.88, -h * 0.06);
  ctx.quadraticCurveTo(0, -h * 0.042, bw * 0.88, -h * 0.06);
  ctx.stroke();
  ctx.restore();
}

/**
 * R1.6：场景脐带摆臂在屏幕空间的接触端点（圆头端点中心 X）。
 * 圆头半径 ROCKET_ARM_CAP_RADIUS 向右延伸，恰好与箭体外轮廓外缘相切：
 * 轮廓线中心 X = centerX - rocketHalfWidthAt·scale，外缘 = 中心 - ROCKET_HULL_STROKE_PX/2。
 */
export function armContactTipX(rocketId: RocketId, centerX: number, frac: number, heightPx: number): number {
  const scale = heightPx / ROCKETS[rocketId].heightPx;
  const outerEdge = centerX - rocketHalfWidthAt(rocketId, frac) * scale - ROCKET_HULL_STROKE_PX / 2;
  return outerEdge - ROCKET_ARM_CAP_RADIUS;
}

export function drawRocketArt(
  ctx: Ctx,
  id: RocketId,
  centerX: number,
  baseY: number,
  heightOverride: number | undefined,
  time: number,
  opts: ArtOpts = {},
): void {
  const def = ROCKETS[id];
  const H = heightOverride ?? def.heightPx;
  const scale = H / def.heightPx;
  const prevLS = LS;
  LS = 1 / Math.max(0.5, scale);
  try {
  const flameLevel = opts.flame ?? 0;
  const ghost = opts.ghost ?? 0;
  const pal = BP[id];
  const t = opts.time ?? time;
  const accent = pal.accent;

  ctx.save();
  // 箭体严格垂直：只允许垂直位移，无任何横向偏移或旋转。
  ctx.translate(centerX, baseY - (opts.lift ?? 0));
  ctx.scale(scale, scale);
  const h = def.heightPx;
  const bw = def.bodyHalfWidth * SLIM[id];

  const recovery = opts.boosterOnly === true;
  const fairingGone = opts.fairingJettisoned === true;
  const upperOnly = opts.stageSeparated === true;
  if (recovery || upperOnly) {
    ctx.globalAlpha *= 1 - ghost * 0.58;
    if (recovery) drawRecoveryBooster(ctx, id, h, bw, def, pal, t, flameLevel, opts.legsDeployed === true);
    else drawUpperStageOnly(ctx, id, h, bw, def, pal, t, flameLevel, fairingGone);
    ctx.restore();
    return;
  }
  if (fairingGone) {
    ctx.globalAlpha *= 1 - ghost * 0.58;
    drawRecoveryBooster(ctx, id, h, bw, def, pal, t, flameLevel, false);
    drawUpperStageOnly(ctx, id, h, bw, def, pal, t, 0, true);
    ctx.restore();
    return;
  }

  // 尾焰（在箭体下方，后绘的蓝图箭体形成“冷线稿 × 炽焰”的强对比）
  if (flameLevel > 0.01) {
    ctx.save();
    const baseLen = { T1: 84, T2: 92, T3: 104, T4: 108, T5: 122, T6: 116, T7: 122, T8: 132 }[id];
    const L = baseLen * flameLevel;
    const fl = pal.flame;
    switch (id) {
      case 'T1':
        drawFlamePlume(ctx, 0, 2, bw * 1.25, L, fl, t, 1.3, false);
        drawFlamePlume(ctx, 0, 2, bw * 0.62, L * 0.74, fl, t, 1.9, true);
        break;
      case 'T2':
        drawFlamePlume(ctx, 0, 2, bw * 1.34, L, fl, t, 2.1, true);
        drawFlamePlume(ctx, -bw * 0.66, 0, bw * 0.56, L * 0.82, fl, t, 2.5, false);
        drawFlamePlume(ctx, bw * 0.66, 0, bw * 0.56, L * 0.82, fl, t, 2.8, false);
        break;
      case 'T3':
        drawFlamePlume(ctx, 0, 2, bw * 1.5, L, fl, t, 3.2, true);
        drawFlamePlume(ctx, -bw * 0.66, 0, bw * 0.58, L * 0.86, fl, t, 3.8, false);
        drawFlamePlume(ctx, bw * 0.66, 0, bw * 0.58, L * 0.86, fl, t, 4.1, false);
        break;
      case 'T4': {
        const off = bw + 14;
        drawFlamePlume(ctx, 0, 2, bw * 1.42, L * 1.04, fl, t, 4.0, true);
        drawFlamePlume(ctx, -off, 0, bw * 0.8, L * 0.88, fl, t, 4.5, true);
        drawFlamePlume(ctx, off, 0, bw * 0.8, L * 0.88, fl, t, 4.9, true);
        break;
      }
      case 'T5':
        drawFlamePlume(ctx, 0, 2, bw * 1.55, L * 1.06, fl, t, 5.1, true);
        drawFlamePlume(ctx, -bw * 0.62, 0, bw * 0.78, L * 0.94, fl, t, 5.6, true);
        drawFlamePlume(ctx, bw * 0.62, 0, bw * 0.78, L * 0.94, fl, t, 5.9, true);
        drawFlamePlume(ctx, -bw * 1.1, 0, bw * 0.5, L * 0.8, fl, t, 6.0, false);
        drawFlamePlume(ctx, bw * 1.1, 0, bw * 0.5, L * 0.8, fl, t, 6.1, false);
        break;
      case 'T6':
        drawFlamePlume(ctx, 0, 2, bw * 1.7, L, fl, t, 6.2, true);
        drawFlamePlume(ctx, -bw * 0.64, 0, bw * 0.62, L * 0.8, fl, t, 6.7, false);
        drawFlamePlume(ctx, bw * 0.64, 0, bw * 0.62, L * 0.8, fl, t, 7.1, false);
        break;
      case 'T7': {
        const off = bw * 1.32 * 0.62;
        drawFlamePlume(ctx, 0, 2, bw * 1.85, L * 1.04, fl, t, 7.2, true);
        drawFlamePlume(ctx, -off, 0, bw * 1.02, L * 0.95, fl, t, 7.6, true);
        drawFlamePlume(ctx, off, 0, bw * 1.02, L * 0.95, fl, t, 7.9, true);
        break;
      }
      case 'T8': {
        const w1 = bw * 1.42;
        drawFlamePlume(ctx, 0, 2, bw * 2.0, L * 1.12, fl, t, 8.2, true);
        drawFlamePlume(ctx, -w1 * 0.46, 0, bw * 1.0, L * 0.96, fl, t, 8.6, true);
        drawFlamePlume(ctx, w1 * 0.46, 0, bw * 1.0, L * 0.96, fl, t, 8.9, true);
        drawFlamePlume(ctx, -w1 * 0.82, 0, bw * 0.56, L * 0.78, fl, t, 9.2, false);
        drawFlamePlume(ctx, w1 * 0.82, 0, bw * 0.56, L * 0.78, fl, t, 9.5, false);
        break;
      }
    }
    ctx.restore();
  }

  ctx.globalAlpha = 1 - ghost * 0.58;
  const ICE = (a: number): string => hexA(pal.ice, a * 0.72);

  switch (id) {
    case 'T1': {
      // 探空一号：单级固体探空火箭。纤细固推箭体 + 极尖 ogive 头锥 + 琥珀金细环。
      const shoulder = -h * 0.735;
      const body = taper(bw, 0, shoulder, -h, 0.26, 0.1, 0.46);
      // 线框尾翼（在箭体后侧先画）
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * bw * 0.98, -h * 0.155], [sx * bw * 1.72, -h * 0.004], [sx * bw * 1.72, -h * 0.044], [sx * bw * 0.98, -h * 0.265]], pal, hexA(pal.ice, 0.88));
        cad(ctx, [[sx * brow(bw), -h * 0.132], [sx * bw * 1.62, -h * 0.032]], ICE(0.42), 0.95);
      }
      nozzle(ctx, 0, -h * 0.085, h * 0.018, bw * 0.96, bw * 1.72, pal);
      hull(ctx, body, pal, h, 1.7, 2.4);
      rails(ctx, bw, shoulder, -h * 0.04, pal, 0.4);
      // 头锥流线骨架与尖端
      axisDash(ctx, 0, -h * 0.03, -h * 0.965, ICE(0.36), 1.0);
      cad(ctx, [[-bw * 0.52, shoulder], [-bw * 0.5, -h * 0.865]], ICE(0.4), 0.95);
      cad(ctx, [[bw * 0.52, shoulder], [bw * 0.5, -h * 0.865]], ICE(0.4), 0.95);
      dot(ctx, 0, -h, 1.7, hexA(pal.hi, 0.98));
      // 琥珀金点缀：头锥分离环 + 箭身识别环（细线，不做大面积实心）
      strokeGlow(ctx, rectPath(-bw, shoulder - 1.7, bw * 2, 1.25), hexA(accent, 0.72), 1.25, 0.4);
      strokeGlow(ctx, rectPath(-bw, shoulder + 3.6, bw * 2, 0.9), hexA(accent, 0.6), 1, 0);
      strokeGlow(ctx, rectPath(-bw, -h * 0.285, bw * 2, 1.2), hexA(accent, 0.7), 1.15, 0.35);
      strokeGlow(ctx, rectPath(-bw, -h * 0.268, bw * 2, 0.9), hexA(accent, 0.6), 1, 0);
      dot(ctx, -bw, shoulder, 2.0, hexA(accent, 0.95));
      dot(ctx, bw, shoulder, 2.0, hexA(accent, 0.95));
      // 固体发动机：药柱燃烧内腔（线框椭圆）+ 壳体焊缝 + 尾部桁架
      cadEllipse(ctx, 0, -h * 0.47, bw * 0.56, h * 0.118, hexA(pal.ice, 0.34), 1.05, undefined, [7, 6]);
      cadEllipse(ctx, 0, -h * 0.47, bw * 0.3, h * 0.072, hexA(accent, 0.62), 1.05, undefined, [5, 6]);
      cad(ctx, [[-bw * 0.56, -h * 0.47], [bw * 0.56, -h * 0.47]], hexA(pal.ice, 0.24), 0.9, [3, 7]);
      tankSeam(ctx, 0, -h * 0.61, bw * 0.82, ICE(0.46), 1.0);
      tankSeam(ctx, 0, -h * 0.688, bw * 0.82, ICE(0.34), 0.95);
      trussBand(ctx, -bw * 0.98, bw * 0.98, -h * 0.215, -h * 0.105, ICE(0.45), 3, 1.0);
      cad(ctx, [[bw - 3, shoulder + 8], [bw - 3, -h * 0.22]], ICE(0.42), 0.95);
      rivetLine(ctx, -bw * 0.72, -h * 0.655, -h * 0.335, 7, ICE(0.42), 1.0);
      rivetLine(ctx, bw * 0.72, -h * 0.655, -h * 0.335, 7, ICE(0.42), 1.0);
      break;
    }

    case 'T2': {
      // 星矢轻量级：两级半液氧煤油 + 尖整流罩。级间桁架、四机簇。
      const wf = bw * 1.1;
      const sepY = -h * 0.575;
      // 尾翼线框
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * bw * 0.98, -h * 0.05], [sx * bw * 1.72, -h * 0.004], [sx * bw * 1.72, -h * 0.03], [sx * bw * 0.98, -h * 0.135]], pal, ICE(0.86));
      }
      nozzle(ctx, 0, -h * 0.075, h * 0.02, bw * 0.52, bw * 1.02, pal);
      nozzle(ctx, -bw * 0.68, -h * 0.068, h * 0.006, bw * 0.4, bw * 0.68, pal);
      nozzle(ctx, bw * 0.68, -h * 0.068, h * 0.006, bw * 0.4, bw * 0.68, pal);
      nozzle(ctx, -bw * 0.38, -h * 0.07, h * 0.0, bw * 0.3, bw * 0.5, pal);
      nozzle(ctx, bw * 0.38, -h * 0.07, h * 0.0, bw * 0.3, bw * 0.5, pal);
      // 一级箭体
      const s1: PathFn = (c) => {
        c.moveTo(-bw, -h * 0.045); c.lineTo(-bw, sepY); c.lineTo(bw, sepY); c.lineTo(bw, -h * 0.045);
        c.quadraticCurveTo(bw * 0.86, 0, bw * 0.62, 0); c.lineTo(-bw * 0.62, 0); c.quadraticCurveTo(-bw * 0.86, 0, -bw, -h * 0.045);
        c.closePath();
      };
      hull(ctx, s1, pal, h, 1.7, 2.4);
      rails(ctx, bw, sepY, -h * 0.05, pal, 0.42);
      // 上面级 + 整流罩
      const fair: PathFn = (c) => {
        c.moveTo(-bw * 0.96, sepY + 1);
        c.lineTo(-wf, -h * 0.745);
        c.bezierCurveTo(-wf, -h * 0.745 + (h * 0.745 - h) * -0.22, -wf * 0.22, -h * 0.985, 0, -h);
        c.bezierCurveTo(wf * 0.22, -h * 0.985, wf, -h * 0.745 + (h * 0.745 - h) * -0.22, wf, -h * 0.745);
        c.lineTo(bw * 0.96, sepY + 1);
        c.closePath();
      };
      hull(ctx, fair, pal, h, 1.65, 2.3);
      // 级间段：暗色透底 + 桁架斜撑带
      shape(ctx, rectPath(-bw * 0.985, sepY, bw * 1.97, h * 0.064), 'rgba(12,30,54,0.8)', '#EAF4FF', 1.7, 0.45);
      trussBand(ctx, -bw * 0.96, bw * 0.96, sepY + 1.5, sepY + h * 0.064 - 1.5, ICE(0.55), 6, 1.0);
      strokeGlow(ctx, rectPath(-bw, sepY, bw * 2, 1.8), ICE(0.9), 1.25, 1.4);
      strokeGlow(ctx, rectPath(-bw, sepY + h * 0.064, bw * 2, 1.4), HEXL(pal, 0.75), 1.1, 1.2);
      // 头锥：分缝、锁销、尖端
      cad(ctx, [[0, -h * 0.992], [0, -h * 0.752]], ICE(0.4), 1.0);
      axisDash(ctx, 0, -h * 0.97, -h * 0.03, ICE(0.34), 1.0);
      tankSeam(ctx, 0, -h * 0.752, wf * 0.96, ICE(0.45), 1.05);
      for (const sx of [-1, 1]) dot(ctx, sx * wf * 0.62, -h * 0.752, 1.8, ICE(0.9));
      // 点亮缀：青色细环
      strokeGlow(ctx, rectPath(-wf, -h * 0.738, wf * 2, 1.7), hexA(accent, 0.72), 1.2, 0.6);
      dot(ctx, 0, -h, 1.45, hexA(pal.hi, 0.98));
      // 推进剂贮箱：双椭圆封头（一级 LOX / RP-1，上面级一枚）
      cadEllipse(ctx, 0, -h * 0.47, bw * 0.86, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.405, bw * 0.86, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.255, bw * 0.86, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.13, bw * 0.86, 4.2, ICE(0.42), 1.0);
      cad(ctx, [[bw - 3.4, sepY - 4], [bw - 3.4, -h * 0.455]], ICE(0.55), 1.05);
      cad(ctx, [[-bw + 3.4, -h * 0.05], [-bw + 3.4, sepY + 6]], ICE(0.42), 0.95);
      rivetLine(ctx, -bw * 0.62, -h * 0.55, -h * 0.36, 8, ICE(0.4), 0.95);
      break;
    }

    case 'T3': {
      // 猎鹰复用级：深蓝线稿 + 钛灰线框栅格舵 + 贴壁收拢着陆腿连杆。
      const wf = bw * 1.08;
      const sepY = -h * 0.605;
      // 收拢着陆腿：线框连杆 + 液压作动筒
      for (const sx of [-1, 1]) {
        const hinge: [number, number] = [sx * bw * 0.9, -h * 0.47];
        const elbow: [number, number] = [sx * bw * 1.42, -h * 0.385];
        const foot: [number, number] = [sx * bw * 1.12, -h * 0.012];
        strokeGlow(ctx, polyPath([hinge, elbow, foot]), hexA(pal.accent, 0.86), 1.6, 0.6);
        strokeGlow(ctx, polyPath([[hinge[0] - sx * 2.6, hinge[1] + 2], [elbow[0] - sx * 2.8, elbow[1] + 2], [foot[0] - sx * 2.2, foot[1]]]), ICE(0.75), 1.35, 0.4);
        cad(ctx, [[sx * bw * 0.98, -h * 0.105], [elbow[0] - sx * 0.6, elbow[1] + 6]], ICE(0.32), 1.4);
        cad(ctx, [[sx * bw * 0.98, -h * 0.105], [lerp(sx * bw * 0.98, elbow[0], 0.55), lerp(-h * 0.105, elbow[1], 0.55)]], hexA(accent, 0.8), 1.1);
        dot(ctx, hinge[0], hinge[1], 2.9, hexA(pal.hi, 0.95));
        dot(ctx, elbow[0], elbow[1], 2.3, hexA(accent, 0.95));
        dot(ctx, foot[0], foot[1], 1.9, ICE(0.9));
      }
      // 三机簇
      nozzle(ctx, 0, -h * 0.072, h * 0.02, bw * 0.58, bw * 1.08, pal);
      nozzle(ctx, -bw * 0.66, -h * 0.065, h * 0.004, bw * 0.42, bw * 0.7, pal);
      nozzle(ctx, bw * 0.66, -h * 0.065, h * 0.004, bw * 0.42, bw * 0.7, pal);
      // 一级
      const s1: PathFn = (c) => {
        c.moveTo(-bw, -h * 0.038); c.lineTo(-bw, sepY); c.lineTo(bw, sepY); c.lineTo(bw, -h * 0.038);
        c.quadraticCurveTo(bw * 0.88, 0, bw * 0.64, 0); c.lineTo(-bw * 0.64, 0); c.quadraticCurveTo(-bw * 0.88, 0, -bw, -h * 0.038);
        c.closePath();
      };
      hull(ctx, s1, pal, h, 1.7, 2.4);
      rails(ctx, bw, sepY, -h * 0.045, pal, 0.42);
      // 猎鹰特有：助推器顶端内凹的级间冷分离腔（浅拱线）
      cad(ctx, [[-bw * 0.94, sepY - 3], [-bw * 0.5, -h * 0.625], [bw * 0.5, -h * 0.625], [bw * 0.94, sepY - 3]], ICE(0.5), 1.05);
      // 整流罩 + 二级
      const fair: PathFn = (c) => {
        c.moveTo(-bw * 0.96, sepY + 1);
        c.lineTo(-wf, -h * 0.755);
        c.bezierCurveTo(-wf, -h * 0.755 - (h * 0.245) * 0.28, -wf * 0.2, -h * 0.982, 0, -h);
        c.bezierCurveTo(wf * 0.2, -h * 0.982, wf, -h * 0.755 + (h * 0.245) * 0.28, wf, -h * 0.755);
        c.lineTo(bw * 0.96, sepY + 1);
        c.closePath();
      };
      hull(ctx, fair, pal, h, 1.65, 2.3);
      cad(ctx, [[0, -h * 0.994], [0, -h * 0.76]], ICE(0.38), 1.0);
      axisDash(ctx, 0, -h * 0.975, -h * 0.025, ICE(0.36), 1.0);
      tankSeam(ctx, 0, -h * 0.76, wf * 0.96, ICE(0.42), 1.05);
      tankSeam(ctx, 0, -h * 0.652, bw * 0.8, ICE(0.42), 1.0);
      dot(ctx, 0, -h, 1.45, hexA(pal.hi, 0.98));
      // 钛灰点缀：栅格舵（近/远两层，纯线框）+ 细环
      for (const sx of [-1, 1]) {
        drawGridFin(ctx, sx, sx * (bw + bw * 0.32), -h * 0.568, bw * 0.66, bw * 1.24, pal, pal.accent, true);
        drawGridFin(ctx, sx, sx * (bw + bw * 0.24), -h * 0.59, bw * 0.46, bw * 0.9, pal, pal.accent, true);
      }
      strokeGlow(ctx, (c) => { c.moveTo(-bw, -h * 0.59); c.lineTo(bw, -h * 0.59); }, hexA(pal.accent, 0.72), 1.2, 0.4);
      strokeGlow(ctx, rectPath(-bw, -h * 0.578, bw * 2, 1.2), hexA(pal.accent, 0.55), 0.9, 0);
      strokeGlow(ctx, rectPath(-wf, -h * 0.742, wf * 2, 1.1), hexA(pal.ice, 0.6), 1.1, 0.4);
      for (const sx of [-1, 1]) dot(ctx, sx * wf * 0.62, -h * 0.756, 1.7, ICE(0.88));
      // 贮箱线框 + 级间桁架
      cadEllipse(ctx, 0, -h * 0.515, bw * 0.86, 4.0, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.445, bw * 0.86, 4.0, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.30, bw * 0.86, 4.0, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.18, bw * 0.86, 4.0, ICE(0.42), 1.0);
      trussBand(ctx, -bw * 0.9, bw * 0.9, -h * 0.562, -h * 0.522, ICE(0.42), 4, 0.95);
      cad(ctx, [[bw - 3.2, sepY - 5], [bw - 3.2, -h * 0.515]], ICE(0.55), 1.05);
      cad(ctx, [[-bw + 3.2, -h * 0.05], [-bw + 3.2, sepY + 6]], ICE(0.42), 0.95);
      break;
    }

    case 'T4': {
      // 泰坦重型：三芯并联重型运载。助推器在线框后层，芯级直上尖整流罩。
      const bh = bw * 0.56;
      const bc = bw + bh * 0.78;
      const bTop = -h * 0.512;
      // 两个助推器
      for (const sx of [-1, 1]) {
        nozzle(ctx, sx * bc, -h * 0.065, h * 0.016, bw * 0.38, bw * 0.76, pal);
        const bo = taper(bh, 0, bTop, -h * 0.592, 0.34, 0.18, 0.38);
        hull(ctx, bo, pal, h, 1.95, 2.8);
        cad(ctx, [[sx * (bc - bh + 3), -h * 0.03], [sx * (bc - bh + 3), bTop + 6]], hexA(pal.ice, 0.45), 1.0);
        cad(ctx, [[sx * (bc + bh - 3), -h * 0.03], [sx * (bc + bh - 3), bTop + 6]], hexA(pal.ice, 0.45), 1.0);
        cadEllipse(ctx, sx * bc, bTop, bh * 0.92, 3.2, hexA(pal.ice, 0.45), 1.0);
        cadEllipse(ctx, sx * bc, -h * 0.33, bh * 0.92, 3.2, hexA(pal.ice, 0.42), 1.0);
        cadEllipse(ctx, sx * bc, -h * 0.24, bh * 0.92, 3.2, hexA(pal.ice, 0.42), 1.0);
        cad(ctx, [[sx * bc, -h * 0.53], [sx * bc, -h * 0.03]], hexA(pal.ice, 0.32), 0.95);
        strokeGlow(ctx, rectPath(sx * bc - bh, -h * 0.46, bh * 2, 1.8), hexA(accent, 0.72), 1.2, 0.6);
        strokeGlow(ctx, rectPath(sx * bc - bh, -h * 0.44, bh * 2, 1.1), hexA(accent, 0.58), 0.85, 0);
        rivetLine(ctx, sx * bc - bh * 0.6, -h * 0.42, -h * 0.1, 11, hexA(pal.ice, 0.42), 0.95);
        for (const s2 of [-1, 1]) {
          fin(ctx, [[sx * bc + s2 * bh * 0.96, -h * 0.038], [sx * bc + s2 * bh * 1.7, -h * 0.004], [sx * bc + s2 * bh * 1.7, -h * 0.032], [sx * bc + s2 * bh * 0.96, -h * 0.12]], pal, ICE(0.78), false);
        }
      }
      // 芯级发动机：中心大喷管 + 两侧小喷管
      nozzle(ctx, 0, -h * 0.07, h * 0.022, bw * 0.56, bw * 1.08, pal);
      nozzle(ctx, -bw * 0.66, -h * 0.064, h * 0.006, bw * 0.38, bw * 0.66, pal);
      nozzle(ctx, bw * 0.66, -h * 0.064, h * 0.006, bw * 0.38, bw * 0.66, pal);
      // 芯级整流罩一体化壳段（肩部 -h*0.752 → 尖端 -h）
      const core = taper(bw, 0, -h * 0.752, -h, 0.3, 0.1, 0.44);
      hull(ctx, core, pal, h, 1.7, 2.4);
      rails(ctx, bw, -h * 0.752, -h * 0.045, pal, 0.42);
      axisDash(ctx, 0, -h * 0.975, -h * 0.025, ICE(0.36), 1.0);
      dot(ctx, 0, -h, 1.55, hexA(pal.hi, 0.98));
      // 一/二级分离与整流罩分离面
      const i1 = -h * 0.435;
      shape(ctx, rectPath(-bw * 0.985, i1, bw * 1.97, h * 0.052), 'rgba(12,30,54,0.8)', HEXL(pal, 0.8), 1.7, 2.0);
      trussBand(ctx, -bw * 0.955, bw * 0.955, i1 + 1.5, i1 + h * 0.052 - 1.5, ICE(0.52), 6, 1.0);
      strokeGlow(ctx, rectPath(-bw, i1 + h * 0.052, bw * 2, 1.4), HEXL(pal, 0.75), 1.1, 1.2);
      const i2 = -h * 0.752;
      strokeGlow(ctx, rectPath(-bw, i2, bw * 2, 2.1), hexA(accent, 0.72), 1.35, 0.6);
      strokeGlow(ctx, rectPath(-bw, i2 + 4.2, bw * 2, 1.15), hexA(accent, 0.64), 0.9, 0);
      for (const sx of [-1, 1]) dot(ctx, sx * bw, i2, 2.0, hexA(accent, 0.95));
      cad(ctx, [[0, -h * 0.995], [0, i2 - 4]], ICE(0.36), 1.0);
      // 贮箱：芯一级两枚 + 芯二级一枚
      tankSeam(ctx, 0, -h * 0.405, bw * 0.86, ICE(0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.115, bw * 0.86, ICE(0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.55, bw * 0.86, ICE(0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.47, bw * 0.86, ICE(0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.705, bw * 0.86, ICE(0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.66, bw * 0.86, ICE(0.42), 1.0);
      cad(ctx, [[bw - 3.4, i1 + h * 0.052], [bw - 3.4, -h * 0.125]], ICE(0.55), 1.05);
      cad(ctx, [[-bw + 3.4, -h * 0.055], [-bw + 3.4, i1 + 4]], ICE(0.42), 0.95);
      trussBand(ctx, -bw * 0.9, bw * 0.9, -h * 0.642, -h * 0.62, ICE(0.42), 4, 0.95);
      rivetLine(ctx, bw * 0.62, -h * 0.735, -h * 0.6, 9, ICE(0.42), 0.95);
      break;
    }

    case 'T5': {
      // 星舰超重型：不锈钢青白双线 + 迎风面隔热瓦斜线纹理 + 线框栅格舵与气动舵。
      const hotY = -h * 0.705;
      // 超重助推器顶端栅格舵（近/远）
      for (const sx of [-1, 1]) {
        drawGridFin(ctx, sx, sx * (bw + bw * 0.34), -h * 0.676, bw * 0.68, bw * 1.25, pal, pal.ice, true);
        drawGridFin(ctx, sx, sx * (bw + bw * 0.25), -h * 0.652, bw * 0.48, bw * 0.9, pal, pal.ice, true);
      }
      // 六机簇（三近三远）
      nozzle(ctx, 0, -h * 0.068, h * 0.02, bw * 0.44, bw * 0.9, pal);
      nozzle(ctx, -bw * 0.62, -h * 0.064, h * 0.008, bw * 0.38, bw * 0.76, pal);
      nozzle(ctx, bw * 0.62, -h * 0.064, h * 0.006, bw * 0.38, bw * 0.72, pal);
      nozzle(ctx, -bw * 1.12, -h * 0.06, 0, bw * 0.28, bw * 0.54, pal);
      nozzle(ctx, bw * 1.12, -h * 0.06, -h * 0.004, bw * 0.28, bw * 0.54, pal);
      // 超重助推器
      const booster: PathFn = (c) => {
        c.moveTo(-bw, -h * 0.022); c.lineTo(-bw, hotY); c.lineTo(bw, hotY); c.lineTo(bw, -h * 0.022);
        c.quadraticCurveTo(bw * 0.9, 0, bw * 0.66, 0); c.lineTo(-bw * 0.66, 0); c.quadraticCurveTo(-bw * 0.9, 0, -bw, -h * 0.022);
        c.closePath();
      };
      hull(ctx, booster, pal, h, 1.7, 2.4);
      rails(ctx, bw, hotY, -h * 0.03, pal, 0.42);
      // 不锈钢环纹（等距细环）+ 纵向焊缝
      for (let y = -h * 0.07; y > hotY + 6; y -= h * 0.058) {
        cad(ctx, [[-bw + 1.4, y], [bw - 1.4, y]], hexA(pal.ice, 0.3), 0.95);
      }
      for (const k of [-0.52, -0.16, 0.22, 0.56]) cad(ctx, [[k * bw, hotY + 6], [k * bw, -h * 0.03]], hexA(pal.ice, 0.24), 0.9);
      axisDash(ctx, 0, -h * 0.03, hotY + 4, ICE(0.32), 1.0);
      // 推进剂输送立管
      cad(ctx, [[bw - 3.4, hotY + 5], [bw - 3.4, -h * 0.052]], ICE(0.55), 1.15);
      cad(ctx, [[bw - 6.6, hotY + 8], [bw - 6.6, -h * 0.06]], hexA(pal.ice, 0.34), 0.95);
      // 热分离环（明亮青白双线）
      strokeGlow(ctx, rectPath(-bw, hotY - 2.2, bw * 2, 1.6), hexA(pal.hi, 0.82), 1.35, 0.5);
      strokeGlow(ctx, rectPath(-bw, hotY + 2.0, bw * 2, 0.9), ICE(0.65), 1.0, 0.35);
      for (let i = -4; i <= 4; i++) dot(ctx, i * bw * 0.235, hotY + 0.1, 1.35, hexA(pal.hi, 0.85));
      // 飞船段：两侧不锈钢双线 + 尖鼻
      const shipY = -h * 0.695;
      const ship = taper(bw, shipY, -h * 0.845, -h, 0.5, 0.16, 0.3);
      // 先画隔热瓦斜线（裁剪在船体内）
      ctx.save();
      ctx.beginPath();
      ship(ctx);
      ctx.clip();
      // 迎风面（左侧）斜线纹理
      ctx.strokeStyle = hexA(pal.ice, 0.34);
      ctx.lineWidth = 0.95 * LS;
      for (let d = -h * 0.02; d < h * 0.42; d += 8.5) {
        ctx.beginPath();
        ctx.moveTo(-bw * 1.05, shipY + 4 - d);
        ctx.lineTo(bw * 0.12, shipY + 4 - d - bw * 1.6);
        ctx.stroke();
      }
      ctx.restore();
      hull(ctx, ship, pal, h, 1.7, 2.4);
      // 青白双线（内侧副线紧贴外轮廓）
      rails(ctx, bw, -h * 0.83, shipY + 4, pal, 0.62);
      strokeGlow(ctx, (c) => {
        c.moveTo(-bw + 5.5, -h * 0.835);
        c.bezierCurveTo(-bw + 5.5, -h * 0.86, -bw * 0.42, -h * 0.965, 0, -h * 0.972);
        c.moveTo(bw - 5.5, -h * 0.835);
        c.bezierCurveTo(bw - 5.5, -h * 0.86, bw * 0.42, -h * 0.965, 0, -h * 0.972);
      }, hexA(pal.ice, 0.62), 1.15, 0);
      // 隔热瓦区域分界虚线（沿中轴偏左）
      cad(ctx, [[bw * 0.1, -h * 0.99], [bw * 0.1, shipY + 6]], hexA(pal.ice, 0.4), 0.95, [4, 4]);
      axisDash(ctx, 0, -h * 0.985, shipY + 10, ICE(0.3), 0.95);
      dot(ctx, 0, -h, 1.45, hexA(pal.hi, 0.98));
      // 舵面：前舵与后舵（线框，半透明透底）
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * bw * 0.96, -h * 0.722], [sx * bw * 1.56, -h * 0.752], [sx * bw * 1.56, -h * 0.792], [sx * bw * 0.96, -h * 0.775]], pal, ICE(0.9));
        fin(ctx, [[sx * bw * 0.88, -h * 0.925], [sx * bw * 1.38, -h * 0.928], [sx * bw * 1.34, -h * 0.888], [sx * bw * 0.9, -h * 0.878]], pal, ICE(0.9), false);
      }
      // 飞船舷窗（3 个冰青小圆）+ 点缀色细环
      for (let i = 0; i < 3; i++) dot(ctx, -bw * 0.42 + i * bw * 0.42, -h * 0.868, 2.1, hexA(pal.hi, 0.92));
      strokeGlow(ctx, rectPath(-bw, hotY - 6.2, bw * 2, 1.1), hexA(pal.accent, 0.66), 1.1, 0.35);
      dot(ctx, 0, -h * 0.868, 2.9, hexA(pal.ice, 0.95));
      break;
    }

    case 'T6': {
      // 月神登月型：三级半入轨 + 橙金贮箱线框（细线发光、内部斜纹填充）+ 三机并列。
      const wf = bw * 1.05;
      const i1 = -h * 0.522;
      const i2 = -h * 0.672;
      // 线框尾翼
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * bw * 0.98, -h * 0.04], [sx * bw * 1.7, -h * 0.002], [sx * bw * 1.7, -h * 0.032], [sx * bw * 0.98, -h * 0.128]], pal, ICE(0.86));
      }
      nozzle(ctx, 0, -h * 0.07, h * 0.02, bw * 0.6, bw * 1.14, pal);
      nozzle(ctx, -bw * 0.66, -h * 0.064, h * 0.006, bw * 0.36, bw * 0.64, pal);
      nozzle(ctx, bw * 0.66, -h * 0.064, h * 0.006, bw * 0.36, bw * 0.64, pal);
      // 一体化芯级轮廓（底部 0 → 整流罩尖端 -h）
      const core = taper(bw, 0, -h * 0.752, -h, 0.3, 0.105, 0.44);
      hull(ctx, core, pal, h, 1.7, 2.4);
      rails(ctx, bw, -h * 0.752, -h * 0.04, pal, 0.42);
      axisDash(ctx, 0, -h * 0.975, -h * 0.025, ICE(0.36), 1.0);
      dot(ctx, 0, -h, 1.5, hexA(pal.hi, 0.98));
      // 橙金贮箱线框：液氢主贮箱（下段圆柱边 + 上下椭圆封头）
      const tX = bw * 0.74;
      const tTop = -h * 0.478;
      const tBot = -h * 0.115;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-tX, tTop, tX * 2, tBot - tTop);
      ctx.clip();
      ctx.strokeStyle = hexA(accent, 0.3);
      ctx.lineWidth = 0.95 * LS;
      for (let d = 0; d < (tBot - tTop) + tX * 2; d += 7.5) {
        ctx.beginPath();
        ctx.moveTo(-tX, tTop + d);
        ctx.lineTo(tX, tTop + d - tX * 2);
        ctx.stroke();
      }
      ctx.restore();
      strokeGlow(ctx, rectPath(-tX, tTop, tX * 2, tBot - tTop), hexA(accent, 0.72), 1.3, 0.6);
      tankSeam(ctx, 0, tTop, tX, hexA(accent, 0.95), 1.45);
      tankSeam(ctx, 0, tBot, tX, hexA(accent, 0.95), 1.45);
      strokeGlow(ctx, rectPath(-tX, lerp(tTop, tBot, 0.56), tX * 2, 1.6), hexA(accent, 0.76), 1.15, 0.6);
      for (const k of [-0.45, 0.45]) {
        strokeGlow(ctx, rectPath(k * tX - 2.2, tTop, 4.4, tBot - tTop), hexA(accent, 0.6), 1, 0.6);
      }
      dot(ctx, 0, lerp(tTop, tBot, 0.56), 2.2, hexA(accent, 0.95));
      // 上面级（二级）液氧贮箱：两枚椭圆封头 + 级间桁架
      shape(ctx, rectPath(-bw * 0.985, i1, bw * 1.97, h * 0.05), 'rgba(12,30,54,0.8)', HEXL(pal, 0.8), 1.7, 2.0);
      trussBand(ctx, -bw * 0.955, bw * 0.955, i1 + 1.4, i1 + h * 0.05 - 1.4, ICE(0.52), 6, 1.0);
      strokeGlow(ctx, rectPath(-bw, i1 + h * 0.05, bw * 2, 1.35), HEXL(pal, 0.75), 1.1, 1.2);
      cadEllipse(ctx, 0, -h * 0.56, bw * 0.86, 4.2, ICE(0.44), 1.0);
      cadEllipse(ctx, 0, -h * 0.625, bw * 0.86, 4.2, ICE(0.44), 1.0);
      cadEllipse(ctx, 0, -h * 0.642, bw * 0.86, 3.0, HEXL(pal, 0.55), 0.95);
      // 整流罩分离面：橙金细环（与贮箱同色系）+ 分缝
      strokeGlow(ctx, rectPath(-bw, i2, bw * 2, 2.0), hexA(accent, 0.72), 1.35, 0.6);
      strokeGlow(ctx, rectPath(-bw, i2 + 4.0, bw * 2, 1.1), hexA(accent, 0.62), 0.9, 0);
      for (const sx of [-1, 1]) dot(ctx, sx * bw, i2, 2.0, hexA(accent, 0.95));
      cad(ctx, [[0, -h * 0.994], [0, i2 - 4]], ICE(0.36), 1.0);
      cadEllipse(ctx, 0, -h * 0.756, bw * 0.9, 3.4, HEXL(pal, 0.5), 1.0);
      // 登月标识：四个冰青对位小点（十字准星式）
      for (const [dx, dy] of [[-0.56, -0.72], [0.56, -0.72], [-0.56, -0.787], [0.56, -0.787]] as Array<[number, number]>) {
        strokeGlow(ctx, rectPath(dx * wf - 0.9, dy * h - 0.9, 1.8, 1.8), hexA(pal.ice, 0.85), 1.1, 0);
      }
      cad(ctx, [[bw - 3.4, -h * 0.11], [bw - 3.4, i1 - 4]], ICE(0.55), 1.05);
      cad(ctx, [[-bw + 3.4, -h * 0.05], [-bw + 3.4, i1 + 6]], ICE(0.42), 0.95);
      break;
    }

    case 'T7': {
      // 火神行星际型：宽体芯一级（5 机）+ 窄体行星际飞船（气动钝头 + 侧舷姿控翼）。
      const wb = bw * 1.25;
      const sepY = -h * 0.6;
      const wf = bw;
      // 一级尾翼
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * wb * 0.97, -h * 0.036], [sx * wb * 1.52, -h * 0.004], [sx * wb * 1.52, -h * 0.04], [sx * wb * 0.97, -h * 0.135]], pal, hexA(pal.ice, 0.86));
      }
      // 五机簇
      nozzle(ctx, 0, -h * 0.075, h * 0.02, bw * 0.62, bw * 1.2, pal);
      nozzle(ctx, -wb * 0.62, -h * 0.066, h * 0.008, bw * 0.42, bw * 0.8, pal);
      nozzle(ctx, wb * 0.62, -h * 0.066, h * 0.008, bw * 0.42, bw * 0.8, pal);
      nozzle(ctx, -wb * 0.9, -h * 0.06, 0, bw * 0.28, bw * 0.52, pal);
      nozzle(ctx, wb * 0.9, -h * 0.06, -h * 0.004, bw * 0.28, bw * 0.52, pal);
      // 宽体一级
      const s1: PathFn = (c) => {
        c.moveTo(-wb, -h * 0.02); c.lineTo(-wb, sepY); c.lineTo(wb, sepY); c.lineTo(wb, -h * 0.02);
        c.quadraticCurveTo(wb * 0.93, 0, wb * 0.74, 0); c.lineTo(-wb * 0.74, 0); c.quadraticCurveTo(-wb * 0.93, 0, -wb, -h * 0.02);
        c.closePath();
      };
      hull(ctx, s1, pal, h, 1.7, 2.4);
      rails(ctx, wb, sepY, -h * 0.03, pal, 0.42);
      // 一级结构：纵梁、贮箱封头、环带
      for (const k of [-0.56, -0.19, 0.19, 0.56]) cad(ctx, [[k * wb, sepY + 6], [k * wb, -h * 0.03]], hexA(pal.ice, 0.26), 0.9);
      axisDash(ctx, 0, -h * 0.03, sepY + 4, ICE(0.32), 1.0);
      cadEllipse(ctx, 0, -h * 0.54, wb * 0.88, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.46, wb * 0.88, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.31, wb * 0.88, 4.2, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.155, wb * 0.88, 4.2, ICE(0.42), 1.0);
      for (const f of [0.08, 0.2, 0.36]) {
        cad(ctx, [[-wb + 1.5, -h * f], [wb - 1.5, -h * f]], hexA(pal.ice, 0.3), 0.95);
      }
      strokeGlow(ctx, rectPath(-wb, -h * 0.395, wb * 2, 1.8), hexA(accent, 0.76), 1.2, 0.6);
      strokeGlow(ctx, rectPath(-wb, -h * 0.376, wb * 2, 1.0), hexA(accent, 0.58), 0.85, 0);
      // 宽→窄过渡裙段：桁架带
      const skirtY = sepY - h * 0.03;
      const skirt: PathFn = polyPath([[-wb, sepY + 1], [wb, sepY + 1], [wf * 0.98, skirtY - h * 0.035], [-wf * 0.98, skirtY - h * 0.035]]);
      shape(ctx, skirt, 'rgba(12,30,54,0.82)', HEXL(pal, 0.86), 1.7, 0.6);
      trussBand(ctx, -wf * 1.02, wf * 1.02, skirtY - h * 0.028, sepY - 4, ICE(0.55), 5, 1.0);
      // 行星际飞船舱体（二级）
      const ship: PathFn = (c) => {
        c.moveTo(-wf, -h * 0.628);
        c.lineTo(-wf, -h * 0.832);
        c.bezierCurveTo(-wf, -h * 0.832 - (h * 0.168) * 0.74, -wf * 0.58, -h * 0.985, 0, -h);
        c.bezierCurveTo(wf * 0.58, -h * 0.985, wf, -h * 0.832 - (h * 0.168) * 0.74, wf, -h * 0.832);
        c.lineTo(wf, -h * 0.628);
        c.closePath();
      };
      hull(ctx, ship, pal, h, 1.7, 2.4);
      rails(ctx, wf, -h * 0.832, -h * 0.632, pal, 0.46);
      axisDash(ctx, 0, -h * 0.985, -h * 0.63, ICE(0.32), 0.95);
      dot(ctx, 0, -h, 1.5, hexA(pal.hi, 0.98));
      // 飞船舱段：热护盾分缝、舷窗带、橙红细环
      cad(ctx, [[0, -h * 0.986], [0, -h * 0.834]], ICE(0.36), 1.0);
      tankSeam(ctx, 0, -h * 0.832, wf * 0.95, ICE(0.45), 1.0);
      strokeGlow(ctx, rectPath(-wf, -h * 0.822, wf * 2, 1.9), hexA(accent, 0.72), 1.25, 0.6);
      strokeGlow(ctx, rectPath(-wf, -h * 0.633, wf * 2, 1.9), hexA(accent, 0.76), 1.2, 0.6);
      for (let i = -1; i <= 1; i++) dot(ctx, i * wf * 0.42, -h * 0.742, 2.4, hexA(pal.hi, 0.92));
      cadEllipse(ctx, 0, -h * 0.78, wf * 0.86, 3.6, ICE(0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.69, wf * 0.86, 3.6, ICE(0.42), 1.0);
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * wf * 0.95, -h * 0.808], [sx * wf * 1.42, -h * 0.812], [sx * wf * 1.4, -h * 0.86], [sx * wf * 0.95, -h * 0.845]], pal, ICE(0.88), false);
        fin(ctx, [[sx * wf * 0.95, -h * 0.648], [sx * wf * 1.38, -h * 0.622], [sx * wf * 1.38, -h * 0.668], [sx * wf * 0.95, -h * 0.70]], pal, hexA(accent, 0.85), false);
      }
      cad(ctx, [[wf - 3.4, -h * 0.63], [wf - 3.4, -h * 0.83]], ICE(0.55), 1.05);
      break;
    }

    case 'T8': {
      // 深空核动力型：双直径箭体 + 紫青能量核心线框 + 辐射散热翼。
      const w1 = bw * 1.42;
      const w2 = bw * 1.08;
      const sepY = -h * 0.458;
      // 一级尾翼线框
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * w1 * 0.96, -h * 0.03], [sx * w1 * 1.45, -h * 0.004], [sx * w1 * 1.45, -h * 0.04], [sx * w1 * 0.96, -h * 0.125]], pal, ICE(0.84));
      }
      // 五机簇
      nozzle(ctx, 0, -h * 0.075, h * 0.02, bw * 0.9, bw * 1.8, pal);
      nozzle(ctx, -w1 * 0.46, -h * 0.068, h * 0.008, bw * 0.6, bw * 1.08, pal);
      nozzle(ctx, w1 * 0.46, -h * 0.068, h * 0.008, bw * 0.6, bw * 1.08, pal);
      nozzle(ctx, -w1 * 0.82, -h * 0.06, 0, bw * 0.34, bw * 0.62, pal);
      nozzle(ctx, w1 * 0.82, -h * 0.06, -h * 0.002, bw * 0.34, bw * 0.62, pal);
      // 辐射散热翼（画在二级外壳之前，位于后层）
      for (const sx of [-1, 1]) {
        fin(ctx, [[sx * w2 * 0.9, -h * 0.545], [sx * w2 * 1.68, -h * 0.532], [sx * w2 * 1.68, -h * 0.652], [sx * w2 * 0.9, -h * 0.665]], pal, hexA(pal.ice, 0.85), false);
        for (let k = 1; k <= 3; k++) {
          cad(ctx, [[sx * w2 * 0.92, lerp(-h * 0.665, -h * 0.545, k / 4)], [sx * (w1 + 0.5), lerp(-h * 0.652, -h * 0.532, k / 4)]], hexA(pal.ice, 0.42), 0.95);
        }
        cad(ctx, [[sx * w2 * 0.92, lerp(-h * 0.665, -h * 0.545, 0.5)], [sx * (w1 + 1), lerp(-h * 0.652, -h * 0.532, 0.5)]], hexA(pal.accent, 0.6), 1.15);
      }
      // 一级：宽体核热推进级
      const s1: PathFn = (c) => {
        c.moveTo(-w1, -h * 0.016); c.lineTo(-w1, sepY); c.lineTo(w1, sepY); c.lineTo(w1, -h * 0.016);
        c.quadraticCurveTo(w1 * 0.94, 0, w1 * 0.76, 0); c.lineTo(-w1 * 0.76, 0); c.quadraticCurveTo(-w1 * 0.94, 0, -w1, -h * 0.016);
        c.closePath();
      };
      hull(ctx, s1, pal, h, 1.7, 2.4);
      rails(ctx, w1, sepY, -h * 0.026, pal, 0.42);
      for (const k of [-0.62, -0.28, 0.08, 0.42, 0.66]) cad(ctx, [[k * w1, sepY + 6], [k * w1, -h * 0.026]], hexA(pal.ice, 0.24), 0.9);
      axisDash(ctx, 0, -h * 0.025, sepY + 4, ICE(0.32), 1.0);
      for (const f of [0.075, 0.17, 0.25, 0.36]) {
        cadEllipse(ctx, 0, -h * f, w1 * 0.88, 4.2, ICE(0.42), 1.0);
      }
      for (const f of [0.1, 0.3, 0.42]) cad(ctx, [[-w1 + 1.5, -h * f], [w1 - 1.5, -h * f]], hexA(pal.ice, 0.28), 0.95);
      // 氘/氦低温推进剂管线
      cad(ctx, [[w1 - 3.8, sepY + 6], [w1 - 3.8, -h * 0.045]], ICE(0.55), 1.15);
      cad(ctx, [[w1 - 7.2, sepY + 10], [w1 - 7.2, -h * 0.06]], hexA(pal.ice, 0.36), 0.95);
      // 分离面：明亮紫青细环 + 内凹过渡
      strokeGlow(ctx, rectPath(-w1, sepY - 1.6, w1 * 2, 2.2), hexA(pal.accent, 0.76), 1.6, 0.6);
      strokeGlow(ctx, rectPath(-w1, sepY + 2.4, w1 * 2, 1.2), hexA(pal.hi, 0.75), 1.05, 1.2);
      for (let i = -3; i <= 3; i++) dot(ctx, i * w1 * 0.27, sepY + 0.2, 1.5, hexA(pal.hi, 0.9));
      // 二级：深空飞船（尖鼻，略窄于一级）
      const ship: PathFn = taper(w2, sepY + 2, -h * 0.812, -h, 0.42, 0.22, 0.3);
      hull(ctx, ship, pal, h, 1.7, 2.4);
      rails(ctx, w2, -h * 0.812, sepY + 12, pal, 0.46);
      axisDash(ctx, 0, -h * 0.985, sepY + 10, ICE(0.32), 0.95);
      dot(ctx, 0, -h, 1.5, hexA(pal.hi, 0.98));
      cad(ctx, [[0, -h * 0.988], [0, -h * 0.815]], ICE(0.36), 1.0);
      strokeGlow(ctx, rectPath(-w2, -h * 0.812, w2 * 2, 1.8), hexA(pal.accent, 0.76), 1.4, 0.6);
      for (let i = -1; i <= 1; i++) dot(ctx, i * w2 * 0.4, -h * 0.892, 2.2, hexA(pal.hi, 0.9));
      // 能量核心线框：同心环反应堆压力容器 + 六向辐射支撑 + 脉冲光晕
      const cy = -h * 0.612;
      const pulse = 0.68 + 0.32 * Math.sin(t * 3.1 + 0.6);
      const rg = ctx.createRadialGradient(0, cy, 1, 0, cy, w2 * 0.95);
      rg.addColorStop(0, hexA(pal.accent, 0.34 * pulse));
      rg.addColorStop(0.55, hexA(pal.accent, 0.16 * pulse));
      rg.addColorStop(1, hexA(pal.accent, 0));
      ctx.save();
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, cy, w2 * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      strokeGlow(ctx, (c) => { c.arc(0, cy, w2 * 0.56, 0, Math.PI * 2); }, hexA(pal.accent, 0.72), 1.3, 0.55);
      strokeGlow(ctx, (c) => { c.arc(0, cy, w2 * 0.42, 0, Math.PI * 2); }, hexA(pal.accent, 0.62 * pulse), 1.15, 0.45);
      strokeGlow(ctx, (c) => { c.arc(0, cy, w2 * 0.2, 0, Math.PI * 2); }, hexA(pal.hi, 0.85), 1.2, 0.4);
      strokeGlow(ctx, polyPath([[0, cy - w2 * 0.085], [w2 * 0.075, cy], [0, cy + w2 * 0.085], [-w2 * 0.075, cy]]), hexA(pal.accent, 0.45 + 0.35 * pulse), 1.35, 2.4);
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 3) * i + Math.PI / 6;
        const r0 = w2 * 0.56;
        const r1 = Math.min(w2 * 0.94, w2 * (i % 3 === 0 ? 0.9 : 0.8));
        cad(ctx, [[Math.cos(ang) * r0, cy + Math.sin(ang) * r0], [Math.cos(ang) * r1, cy + Math.sin(ang) * r1]], hexA(pal.accent, 0.55), 1.05);
      }
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 3) * i + Math.PI / 6;
        dot(ctx, Math.cos(ang) * w2 * 0.56, cy + Math.sin(ang) * w2 * 0.56, 1.6, hexA(pal.hi, 0.9));
      }
      // 冷却回路（上下两条紫青虚线通向级间）
      cad(ctx, [[-w2 * 0.78, cy - w2 * 0.56], [-w2 * 0.82, sepY + 14]], hexA(pal.accent, 0.5), 1.05, [5, 5]);
      cad(ctx, [[w2 * 0.78, cy - w2 * 0.56], [w2 * 0.82, sepY + 14]], hexA(pal.accent, 0.5), 1.05, [5, 5]);
      tankSeam(ctx, 0, -h * 0.745, w2 * 0.86, hexA(pal.ice, 0.42), 1.0);
      tankSeam(ctx, 0, -h * 0.515, w2 * 0.86, hexA(pal.ice, 0.42), 1.0);
      cadEllipse(ctx, 0, -h * 0.685, w2 * 0.8, 3.0, hexA(pal.ice, 0.34), 0.95);
      break;
    }
  }
  ctx.restore();
  } finally {
    LS = prevLS;
  }
}

function brow(bw: number): number {
  return bw * 0.98;
}

function HEXL(pal: BpPal, a: number): string {
  return hexA(pal.hi, a);
}

function circle(ctx: Ctx, cx: number, cy: number, r: number, fill?: string, stroke?: string, lw = 1.6): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw * LS;
    ctx.stroke();
  }
  ctx.restore();
}

/** 点火瞬间的烟火尘（保持旧版接口，供场景与旧管线调用）。 */
export function drawIgnitionSmoke(
  ctx: Ctx,
  padCenterX: number,
  baseY: number,
  progress: number,
  time: number,
  accent = '#FFB347',
): void {
  const p = clamp(progress, 0, 1);
  if (p <= 0 || p >= 1) return;
  ctx.save();
  const spread = 40 + 300 * p;
  const alpha = Math.sin(p * Math.PI) * 0.55;
  for (let i = 0; i < 14; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const k = i / 14;
    const px = padCenterX + side * (spread * (0.2 + k * 0.9)) + Math.sin(time * 5 + i) * 12;
    const py = baseY - 8 - 24 * p * (1 - k) + Math.cos(time * 4 + i) * 8;
    const r = (28 + 48 * p) * (0.55 + k * 0.75);
    const rg = ctx.createRadialGradient(px, py, 2, px, py, r);
    const c = i % 3 === 0 ? accent : '#B8D4EE';
    rg.addColorStop(0, hexA(c, alpha * 0.8));
    rg.addColorStop(0.7, hexA(c, alpha * 0.25));
    rg.addColorStop(1, hexA(c, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
