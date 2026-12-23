import { ROCKETS } from '../config/rockets';
import { COLORS } from '../config/theme';
import type { RocketId } from '../core/types';
import { clamp, hexA, lerp } from './CanvasKit';

export type Ctx = CanvasRenderingContext2D;

/**
 * 箭体轮廓半宽系数（以 bodyHalfWidth 为单位，按距底部高度比例 f∈[0,1] 取值）。
 * 场景中的脐带摆臂端点与视觉箭体共用同一套轮廓函数，保证贴合误差 ≤ 2px。
 */
const PROFILES: Record<RocketId, (f: number) => number> = {
  T1: () => 1,
  T2: (f) => (f > 0.86 ? lerp(1, 1.1, clamp((f - 0.86) / 0.14, 0, 1)) : 1),
  T3: (f) => (f > 0.84 ? lerp(1, 1.08, clamp((f - 0.84) / 0.16, 0, 1)) : 1),
  T4: (f) => (f <= 0.69 ? 1.56 : f < 0.77 ? lerp(1.56, 1, (f - 0.69) / 0.08) : 1),
  T5: (f) =>
    f < 0.12 ? lerp(1.45, 1, clamp(f / 0.12, 0, 1)) : f > 0.88 ? lerp(1, 1.35, clamp((f - 0.88) / 0.12, 0, 1)) : 1,
  T6: (f) => (f > 0.76 ? 1.06 : 1),
  T7: (f) => (f <= 0.64 ? 1.56 : f < 0.7 ? lerp(1.56, 1, (f - 0.64) / 0.06) : 1),
  T8: (f) => (f <= 0.46 ? 1.42 : 1.08),
};

export function rocketHalfWidthAt(rocketId: RocketId, frac: number): number {
  const def = ROCKETS[rocketId];
  const f = clamp(frac, 0, 1);
  return def.bodyHalfWidth * PROFILES[rocketId](f);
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
// Vector blueprint rocket art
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

function poly(ctx: Ctx, pts: Array<[number, number]>, fill?: string | CanvasGradient, stroke?: string, lw = 2): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, fill?: string | CanvasGradient, stroke?: string, lw = 2): void {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.strokeRect(x, y, w, h);
  }
}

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
  // 外焰
  const g = ctx.createLinearGradient(0, y, 0, y + L);
  g.addColorStop(0, hexA(palette.outer, 0.95));
  g.addColorStop(0.35, hexA(palette.mid, 0.72));
  g.addColorStop(1, hexA(palette.glow, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.46, y);
  ctx.bezierCurveTo(x - w * 0.95, y + L * 0.26, x - w * 0.5, y + L * 0.66, x + Math.sin(time * 47 + seed) * w * 0.12, y + L);
  ctx.bezierCurveTo(x + w * 0.55, y + L * 0.62, x + w * 0.95, y + L * 0.24, x + w * 0.46, y);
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
  ctx.quadraticCurveTo(x - w * 0.32, y + L * 0.32, x, y + L * 0.74);
  ctx.quadraticCurveTo(x + w * 0.32, y + L * 0.32, x + w * 0.24, y);
  ctx.closePath();
  ctx.fill();
  // 马赫环
  if (diamonds) {
    for (let i = 0; i < 4; i++) {
      const dy = y + L * (0.12 + i * 0.13);
      const r = w * (0.34 - i * 0.055);
      ctx.fillStyle = hexA(palette.core, 0.62 - i * 0.11);
      ctx.beginPath();
      ctx.ellipse(x, dy, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 炽光核心
  const rg = ctx.createRadialGradient(x, y + L * 0.12, 2, x, y + L * 0.12, Math.max(18, L * 0.55));
  rg.addColorStop(0, hexA(palette.glow, 0.42));
  rg.addColorStop(0.4, hexA(palette.outer, 0.16));
  rg.addColorStop(1, hexA(palette.outer, 0));
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(x, y + L * 0.12, Math.max(18, L * 0.55), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function nozzle(ctx: Ctx, x: number, yTop: number, yBot: number, wTop: number, wBot: number): void {
  const g = ctx.createLinearGradient(x - wBot / 2, 0, x + wBot / 2, 0);
  g.addColorStop(0, '#33475C');
  g.addColorStop(0.45, '#14212F');
  g.addColorStop(1, '#0A121C');
  poly(
    ctx,
    [
      [x - wTop / 2, yTop],
      [x + wTop / 2, yTop],
      [x + wBot / 2, yBot],
      [x - wBot / 2, yBot],
    ],
    g,
    '#8FB4D4',
    1.8,
  );
  ctx.strokeStyle = 'rgba(154,232,255,0.45)';
  ctx.lineWidth = 1.2;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * wTop * 0.24, yTop + 1);
    ctx.lineTo(x + i * wBot * 0.24, yBot - 1);
    ctx.stroke();
  }
}

function bodyGradient(ctx: Ctx, w: number, tint = '#EAF3FF'): CanvasGradient {
  const g = ctx.createLinearGradient(-w, 0, w, 0);
  g.addColorStop(0, '#7F9DBB');
  g.addColorStop(0.2, tint);
  g.addColorStop(0.48, '#FFFFFF');
  g.addColorStop(0.72, tint);
  g.addColorStop(1, '#5C7A98');
  return g;
}

function accentGradient(ctx: Ctx, w: number, color: string): CanvasGradient {
  const g = ctx.createLinearGradient(-w, 0, w, 0);
  g.addColorStop(0, hexA(color, 0.55));
  g.addColorStop(0.45, hexA(color, 1));
  g.addColorStop(1, hexA(color, 0.5));
  return g;
}

function rivets(ctx: Ctx, x: number, y0: number, y1: number, step: number, color = 'rgba(154,232,255,0.38)'): void {
  ctx.fillStyle = color;
  for (let y = y0; y <= y1; y += step) {
    ctx.beginPath();
    ctx.arc(x, y, 1.25, 0, Math.PI * 2);
    ctx.fill();
  }
}

function boilerStripe(ctx: Ctx, w: number, y: number, h: number, color: string): void {
  rect(ctx, -w, y, w * 2, h, accentGradient(ctx, w, color));
  ctx.strokeStyle = 'rgba(7,17,31,0.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-w, y);
  ctx.lineTo(w, y);
  ctx.moveTo(-w, y + h);
  ctx.lineTo(w, y + h);
  ctx.stroke();
}

/** 栅格舵：深色钛合金外框、青色高光与真实网格，不随背景线稿消失。 */
function drawGridFin(ctx: Ctx, sx: number, x: number, y: number, w: number, h: number, hot = true): void {
  ctx.save();
  ctx.translate(x + sx * w / 2, y);
  ctx.rotate(sx * 0.12);
  rect(ctx, -w / 2, -h / 2, w, h, '#122A3E', hot ? '#9AE8FF' : '#6388A5', 1.8);
  ctx.strokeStyle = hot ? 'rgba(154,232,255,0.85)' : 'rgba(143,180,212,0.55)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 + w * i / 4, -h / 2);
    ctx.lineTo(-w / 2 + w * i / 4, h / 2);
    ctx.stroke();
  }
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-w / 2, -h / 2 + h * i / 4);
    ctx.lineTo(w / 2, -h / 2 + h * i / 4);
    ctx.stroke();
  }
  ctx.restore();
}

/** 上面级真空发动机：大面积冷色喷钟与冷却管，分离后与海平面发动机簇明显不同。 */
function drawVacuumEngine(ctx: Ctx, bw: number, palette: FlamePalette, t: number, flameLevel: number, seed: number): void {
  // 万向节与涡轮泵
  rect(ctx, -bw * 0.42, -6, bw * 0.84, 12, '#243B51', '#9ABAD6', 1.5);
  rect(ctx, -bw * 0.68, 2, bw * 1.36, 4, '#7E9AB5', '#D7ECFF', 1.2);
  // 铌合金延伸喷管，宽口钟形
  const g = ctx.createLinearGradient(-bw * 1.22, 0, bw * 1.22, 0);
  g.addColorStop(0, '#263442');
  g.addColorStop(0.24, '#8E9CAB');
  g.addColorStop(0.48, '#E8F1F8');
  g.addColorStop(0.69, '#67798D');
  g.addColorStop(1, '#192633');
  ctx.beginPath();
  ctx.moveTo(-bw * 0.39, 5);
  ctx.bezierCurveTo(-bw * 0.58, 17, -bw * 0.94, 29, -bw * 1.32, 35);
  ctx.quadraticCurveTo(0, 42, bw * 1.32, 35);
  ctx.bezierCurveTo(bw * 0.94, 29, bw * 0.58, 17, bw * 0.39, 5);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#B9D6EA';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // 再生冷却环
  for (const k of [0.45, 0.72]) {
    ctx.beginPath();
    ctx.ellipse(0, 7 + 28 * k, bw * (0.5 + k * 0.58), 2.6 + k * 1.6, 0, 0, Math.PI);
    ctx.strokeStyle = `rgba(71,209,255,${0.35 + k * 0.35})`;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
  if (flameLevel > 0.01) {
    // 真空羽流：宽阔、半透明、带马赫环；不继承一级的火焰。
    const vacuum: FlamePalette = { outer: '#398DFF', mid: '#78D9FF', core: '#F2FDFF', glow: palette.glow };
    drawFlamePlume(ctx, 0, 36, bw * 1.72, 132 * flameLevel, vacuum, t, seed, true);
    drawFlamePlume(ctx, 0, 36, bw * 0.72, 92 * flameLevel, { outer: '#A5E5FF', mid: '#E8F9FF', core: '#FFFFFF', glow: palette.glow }, t, seed + 1.7, false);
  }
}

/** 抛罩后真正可见的载荷：蓝色太阳能帆板、金色隔热层、银色总线与通信天线。 */
function drawExposedPayload(ctx: Ctx, bw: number, h: number, t: number): void {
  const y = -h * 0.395;
  // 展开桁架与帆板（左右各两联，带玻璃高光和电池栅格）
  ctx.save();
  ctx.translate(0, y);
  for (const sx of [-1, 1]) {
    ctx.strokeStyle = '#A6C9E8';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(sx * bw * 0.48, 0);
    ctx.lineTo(sx * bw * 2.52, 0);
    ctx.stroke();
    for (let k = 0; k < 2; k++) {
      const x0 = sx * bw * (0.66 + k * 0.95);
      const ww = bw * 0.88;
      const xl = Math.min(x0, x0 + sx * ww);
      const pg = ctx.createLinearGradient(xl, -18, xl + ww, 18);
      pg.addColorStop(0, '#1C69F2');
      pg.addColorStop(0.48, '#42B7FF');
      pg.addColorStop(1, '#1252C9');
      ctx.shadowColor = 'rgba(71,209,255,0.7)';
      ctx.shadowBlur = 10;
      rect(ctx, xl, -20, ww, 40, pg, '#A7E6FF', 1.6);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(6,30,89,0.62)';
      ctx.lineWidth = 0.9;
      for (let i = 1; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(xl + ww * i / 5, -20);
        ctx.lineTo(xl + ww * i / 5, 20);
        ctx.stroke();
      }
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(xl, -20 + 40 * i / 4);
        ctx.lineTo(xl + ww, -20 + 40 * i / 4);
        ctx.stroke();
      }
    }
    // 面板根部铰链与冷色高光
    circle(ctx, sx * bw * 0.52, 0, 3.4, '#DFF6FF', '#47D1FF', 1.3);
  }
  // 载荷适配器、金箔与仪器总线
  poly(ctx, [[-bw * 0.66, -14], [bw * 0.66, -14], [bw * 0.48, 16], [-bw * 0.48, 16]], accentGradient(ctx, bw, '#DFA94C'), '#FFE1A0', 1.5);
  rect(ctx, -bw * 0.48, -32, bw * 0.96, 38, '#11263B', '#D9F3FF', 1.8);
  rect(ctx, -bw * 0.37, -25, bw * 0.74, 12, '#233F5A', '#7FE7FF', 1);
  for (let i = 0; i < 3; i++) circle(ctx, -bw * 0.24 + i * bw * 0.24, -10, 2.7, i === 0 ? '#3CE39A' : i === 1 ? '#FFCC66' : '#FF7088');
  // 通信天线与地球指向镜
  ctx.strokeStyle = '#D8F6FF';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -32);
  ctx.lineTo(0, -45);
  ctx.stroke();
  ctx.fillStyle = '#D8F6FF';
  ctx.beginPath();
  ctx.ellipse(0, -46, bw * 0.52, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#47D1FF';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, -46, bw * 0.52, 6, 0, 0, Math.PI * 2);
  ctx.stroke();
  // 星点反光，避免帆板与深空背景糊成一块。
  const gl = ctx.createLinearGradient(-bw * 2, -20, bw * 0.4, 20);
  gl.addColorStop(0, 'rgba(255,255,255,0)');
  gl.addColorStop(0.45, `rgba(255,255,255,${0.18 + 0.08 * Math.sin(t * 2.2)})`);
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(-bw * 2.52, -20, bw * 5.04, 40);
  ctx.restore();
}

/**
 * 分离后的上面级/抛罩载荷。只在这里使用飞行挑战的 stageSeparated/fairingJettisoned，
 * 主场景、机库蓝图与图鉴仍走原 drawRocketArt 分支，像素不受影响。
 */
function drawUpperStageOnly(
  ctx: Ctx,
  id: RocketId,
  h: number,
  bw: number,
  def: (typeof ROCKETS)[RocketId],
  palette: FlamePalette,
  t: number,
  flameLevel: number,
  jettisoned: boolean,
): void {
  // 将独立的上面级放回整箭上半部的视觉位置；local y=0 是真空喷口安装面。
  const baseline = jettisoned ? -h * 0.535 : -h * 0.55;
  ctx.save();
  ctx.translate(0, baseline);
  const uH = h * 0.245;
  drawVacuumEngine(ctx, bw, palette, t, flameLevel, 5.2 + def.tier * 0.37);
  // 低温贮箱：上下收弧、金属焊缝、纵向管线。
  const w2 = bw * 0.82;
  const tank = ctx.createLinearGradient(-w2, 0, w2, 0);
  tank.addColorStop(0, '#617C99');
  tank.addColorStop(0.18, '#C8D9E9');
  tank.addColorStop(0.45, '#FFFFFF');
  tank.addColorStop(0.72, '#D1E0EB');
  tank.addColorStop(1, '#506C87');
  ctx.beginPath();
  ctx.moveTo(-w2, -uH + 12);
  ctx.quadraticCurveTo(-w2, -uH, -w2 * 0.78, -uH);
  ctx.lineTo(w2 * 0.78, -uH);
  ctx.quadraticCurveTo(w2, -uH, w2, -uH + 12);
  ctx.lineTo(w2 * 0.87, -10);
  ctx.quadraticCurveTo(w2 * 0.72, 2, w2 * 0.42, 4);
  ctx.lineTo(-w2 * 0.42, 4);
  ctx.quadraticCurveTo(-w2 * 0.72, 2, -w2 * 0.87, -10);
  ctx.closePath();
  ctx.fillStyle = tank;
  ctx.fill();
  ctx.strokeStyle = '#E8F5FF';
  ctx.lineWidth = 2.1;
  ctx.stroke();
  // 低温推进剂标识、纵向液管与金属环。
  rect(ctx, -w2 * 0.87, -uH * 0.51, w2 * 1.74, h * 0.022, accentGradient(ctx, w2, def.accent));
  rect(ctx, -w2 * 0.87, -uH * 0.43, w2 * 1.74, 2.2, 'rgba(9,24,42,0.68)');
  rect(ctx, w2 - 4.5, -uH * 0.86, 4.5, uH * 0.77, '#426786', '#A9D8F4', 1.1);
  rect(ctx, -w2 + 1.5, -uH * 0.82, 3.2, uH * 0.68, '#6387A5');
  for (let k = 0; k < 2; k++) {
    ctx.strokeStyle = 'rgba(37,67,94,0.46)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-w2 * 0.9, -uH * (0.4 + k * 0.3));
    ctx.quadraticCurveTo(0, -uH * (0.4 + k * 0.3) + 4, w2 * 0.9, -uH * (0.4 + k * 0.3));
    ctx.stroke();
  }
  rivets(ctx, -w2 * 0.62, -uH * 0.91, -uH * 0.56, 9.5, 'rgba(22,52,80,0.48)');
  for (let i = 0; i < 3; i++) circle(ctx, w2 * 0.45, -uH * (0.2 + i * 0.07), 2.2, '#47D1FF', '#0C2033', 0.8);
  // 级间分离后可见的冷气姿控喷口与低温排气。
  for (const sx of [-1, 1]) {
    rect(ctx, sx * bw * 0.81, -uH * 0.18, bw * 0.17, 7, '#263D52', '#8FD8FF', 1.2);
    rect(ctx, sx * bw * 0.72, -uH * 0.8, 5, uH * 0.22, '#5C7A97', '#C8E8FF', 1);
  }
  if (def.fairing) {
    if (jettisoned) {
      // 整流罩已完全离开：适配器环上方是真正暴露的载荷与蓝色帆板。
      rect(ctx, -w2 * 0.68, -uH - 7, w2 * 1.36, 9, '#243D54', '#A4DAFF', 1.4);
      drawExposedPayload(ctx, bw, h, t);
      // 两片整流罩远去的冷色轮廓残影（远离载荷，不遮盖帆板）。
      ctx.save();
      ctx.globalAlpha = 0.38 + 0.1 * Math.sin(t * 3.1);
      ctx.strokeStyle = '#8FC8E8';
      ctx.lineWidth = 1.8;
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
      // 级间分离但尚未到抛罩窗：载荷仍被整流罩保护，外形与整箭上面部一致。
      const fair = ctx.createLinearGradient(-w2, 0, w2, 0);
      fair.addColorStop(0, '#7D9BB8');
      fair.addColorStop(0.25, def.color);
      fair.addColorStop(0.5, '#FFFFFF');
      fair.addColorStop(0.78, def.color);
      fair.addColorStop(1, '#6686A5');
      ctx.beginPath();
      ctx.moveTo(-w2, -uH + 2);
      ctx.bezierCurveTo(-w2 * 1.02, -h * 0.37, -w2 * 0.85, -h * 0.43, 0, -h * 0.465);
      ctx.bezierCurveTo(w2 * 0.85, -h * 0.43, w2 * 1.02, -h * 0.37, w2, -uH + 2);
      ctx.closePath();
      ctx.fillStyle = fair;
      ctx.fill();
      ctx.strokeStyle = '#EEF9FF';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // 整流罩分缝、纵向锁定销与识别线。
      ctx.strokeStyle = 'rgba(30,66,98,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.463);
      ctx.quadraticCurveTo(bw * 0.16, -h * 0.37, 0, -uH);
      ctx.stroke();
      rect(ctx, -w2, -uH - 9, w2 * 2, h * 0.018, accentGradient(ctx, w2, def.accent));
      for (const sx of [-1, 1]) circle(ctx, sx * w2 * 0.58, -uH - 14, 2.1, '#D8F6FF', '#527694', 1);
      ctx.save();
      ctx.translate(0, -uH - h * 0.025);
      circle(ctx, 0, 0, 3, '#47D1FF', '#E4F8FF', 1.2);
      ctx.restore();
    }
  } else {
    // 一体化上面级/空天船：无独立整流罩，保留原箭型的钝头船体与气动舵。
    const nose = ctx.createLinearGradient(-w2, 0, w2, 0);
    nose.addColorStop(0, '#6B88A5');
    nose.addColorStop(0.2, def.color);
    nose.addColorStop(0.48, '#FFFFFF');
    nose.addColorStop(0.8, def.color);
    nose.addColorStop(1, '#597692');
    ctx.beginPath();
    ctx.moveTo(-w2, -uH + 3);
    ctx.bezierCurveTo(-w2 * 1.05, -uH - 24, -w2 * 0.58, -h * 0.435, 0, -h * 0.44);
    ctx.bezierCurveTo(w2 * 0.58, -h * 0.435, w2 * 1.05, -uH - 24, w2, -uH + 3);
    ctx.closePath();
    ctx.fillStyle = nose;
    ctx.fill();
    ctx.strokeStyle = '#E8F6FF';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    rect(ctx, -w2, -uH - 9, w2 * 2, h * 0.02, accentGradient(ctx, w2, def.accent));
    // 侧舷姿态翼与蓝光舷窗。
    for (const sx of [-1, 1]) {
      poly(ctx, [[sx * w2 * 0.86, -uH - 5], [sx * w2 * 1.67, -uH + 2], [sx * w2 * 1.35, -uH + 14], [sx * w2 * 0.88, -uH + 11]], accentGradient(ctx, w2, def.accent), '#DDF7FF', 1.6);
    }
    for (let i = 0; i < 3; i++) circle(ctx, -w2 * 0.4 + i * w2 * 0.4, -uH * 0.62, 2.7, '#55D8FF', '#E3F8FF', 1);
    circle(ctx, 0, -h * 0.383, 3, '#C9F1FF', '#47D1FF', 1);
  }
  ctx.restore();
}

/**
 * 回收专用一级：平顶级间段、深色栅格舵、三台海平面发动机，绝无上面级/整流罩。
 * legsDeployed 由挑战层控制：ready 在 800m 高空收拢，低空与 landed 展开。
 */
function drawRecoveryBooster(ctx: Ctx, id: RocketId, h: number, bw: number, def: (typeof ROCKETS)[RocketId], palette: FlamePalette, t: number, flameLevel: number, legsDeployed: boolean): void {
  const top = -h * 0.685;
  const bodyTop = -h * 0.635;
  const stroke = '#E6F4FF';
  const body = bodyGradient(ctx, bw, def.color);
  // 发动机簇：海平面喷钟（与上面的真空钟明显不同）。
  if (flameLevel > 0.01) {
    drawFlamePlume(ctx, 0, 6, bw * 1.32, 128 * flameLevel, palette, t, 3.2 + def.tier, true);
    drawFlamePlume(ctx, -bw * 0.62, 4, bw * 0.62, 104 * flameLevel, palette, t, 4.1 + def.tier, false);
    drawFlamePlume(ctx, bw * 0.62, 4, bw * 0.62, 104 * flameLevel, palette, t, 4.7 + def.tier, false);
  }
  nozzle(ctx, 0, -12, 8, bw * 0.59, bw * 1.04);
  nozzle(ctx, -bw * 0.63, -11, 4, bw * 0.45, bw * 0.74);
  nozzle(ctx, bw * 0.63, -11, 4, bw * 0.45, bw * 0.74);
  // 热防护裙、主贮箱与四道纵向加强梁
  rect(ctx, -bw * 0.94, bodyTop, bw * 1.88, h * 0.635 - 10, body, stroke, 2.3);
  for (const sx of [-1, 1]) {
    const g = ctx.createLinearGradient(sx * bw * 0.5, 0, sx * bw, 0);
    g.addColorStop(0, 'rgba(20,42,64,0)');
    g.addColorStop(1, 'rgba(16,38,61,0.65)');
    rect(ctx, sx > 0 ? bw * 0.52 : -bw, bodyTop + 3, bw * 0.48, h * 0.635 - 16, g);
  }
  rect(ctx, -bw * 0.94, -h * 0.145, bw * 1.88, h * 0.078, accentGradient(ctx, bw, '#102235'));
  rect(ctx, -bw * 0.94, -h * 0.235, bw * 1.88, h * 0.026, accentGradient(ctx, bw, def.accent));
  rect(ctx, -bw * 0.94, -h * 0.278, bw * 1.88, 2.4, 'rgba(9,24,42,0.58)');
  rect(ctx, bw * 0.68, bodyTop + h * 0.07, 4, h * 0.39, '#35536F', '#A7D5F2', 1);
  rivets(ctx, -bw * 0.68, bodyTop + 9, -h * 0.29, 12, 'rgba(24,55,83,0.46)');
  rivets(ctx, bw * 0.79, bodyTop + 9, -h * 0.29, 12, 'rgba(24,55,83,0.46)');
  // 发动机防护瓦与冷气姿控喷口
  for (const sx of [-1, 1]) rect(ctx, sx * bw * 0.74, -h * 0.198, bw * 0.18, 8, '#1A3147', '#8BD5F4', 1.1);
  // 平顶级间段：深色承力框、锁定环与连接器；没有任何上面级继续向上。
  rect(ctx, -bw * 1.02, top, bw * 2.04, h * 0.074, '#142B3E', '#8AB6D1', 2);
  rect(ctx, -bw * 0.91, top + 3, bw * 1.82, h * 0.021, 'rgba(111,170,207,0.28)');
  ctx.beginPath();
  ctx.moveTo(-bw * 0.92, bodyTop + 2);
  ctx.quadraticCurveTo(0, bodyTop + 8, bw * 0.92, bodyTop + 2);
  ctx.strokeStyle = accentGradient(ctx, bw, def.accent);
  ctx.lineWidth = 2.4;
  ctx.stroke();
  for (let i = -2; i <= 2; i++) rect(ctx, i * bw * 0.32 - 3, top + 4, 6, 5, '#5F89A8', '#B7DDF2', 0.8);
  // 四片栅格舵：左右各一近一远，全部展开在顶部迎风面。
  for (const sx of [-1, 1]) {
    drawGridFin(ctx, sx, sx * bw * 1.19, top + h * 0.012, bw * 0.62, h * 0.094, true);
    drawGridFin(ctx, sx, sx * bw * 1.12, top + h * 0.087, bw * 0.46, h * 0.052, false);
  }
  // 收拢/展开两级着陆腿。展开时每侧可见主承力腿、液压作动筒和宽脚垫。
  for (const sx of [-1, 1]) {
    if (legsDeployed) {
      const hip: [number, number] = [sx * bw * 0.82, -h * 0.27];
      const knee: [number, number] = [sx * bw * 1.36, -h * 0.16];
      const foot: [number, number] = [sx * bw * 2.48, -4];
      ctx.strokeStyle = '#9EBBD3';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hip[0], hip[1]);
      ctx.lineTo(knee[0], knee[1]);
      ctx.lineTo(foot[0], foot[1]);
      ctx.stroke();
      ctx.strokeStyle = '#EAF7FF';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(hip[0] - sx * 2, hip[1]);
      ctx.lineTo(knee[0], knee[1]);
      ctx.lineTo(foot[0] - sx * 3, foot[1] - 1);
      ctx.stroke();
      // 液压活塞：深色缸体、高光活塞杆、暖色警示环
      ctx.strokeStyle = '#2C4B64';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(sx * bw * 0.94, -h * 0.115);
      ctx.lineTo(sx * bw * 1.75, -h * 0.042);
      ctx.stroke();
      ctx.strokeStyle = def.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx * bw * 0.94, -h * 0.115);
      ctx.lineTo(sx * bw * 1.75, -h * 0.042);
      ctx.stroke();
      circle(ctx, hip[0], hip[1], 4.5, '#244158', '#D8EFFF', 1.7);
      circle(ctx, knee[0], knee[1], 3.4, '#E3F5FF', '#416987', 1.3);
      ctx.fillStyle = '#B6CEE2';
      ctx.strokeStyle = '#F2FBFF';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(foot[0], foot[1], bw * 0.56, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(9,24,42,0.7)';
      ctx.lineWidth = 1;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(foot[0] + k * bw * 0.22, foot[1] - 2.4);
        ctx.lineTo(foot[0] + k * bw * 0.22 - sx * 2, foot[1] + 3.2);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    } else {
      // 收拢状态：沿一级外壁的矢状收拢腿与锁扣，保持干净平顶轮廓。
      ctx.strokeStyle = '#9FBAD0';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(sx * bw * 0.82, -h * 0.275);
      ctx.lineTo(sx * (bw * 1.03 + 3), -h * 0.09);
      ctx.lineTo(sx * (bw + 4), -4);
      ctx.stroke();
      ctx.strokeStyle = '#D6E8F6';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx * bw * 0.82, -h * 0.275);
      ctx.lineTo(sx * (bw * 1.03 + 3), -h * 0.09);
      ctx.stroke();
      rect(ctx, sx > 0 ? bw - 1 : -bw - 5, -h * 0.355, 6, 9, def.accent, '#F5FCFF', 1);
      circle(ctx, sx * (bw + 4), -4, 3.1, '#1C334A', '#C9E5F9', 1.4);
    }
  }
  // 底部热反射与防热瓦纹理
  ctx.strokeStyle = 'rgba(8,20,34,0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-bw * 0.88, -h * 0.06);
  ctx.quadraticCurveTo(0, -h * 0.042, bw * 0.88, -h * 0.06);
  ctx.stroke();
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
  const w = def.bodyHalfWidth * scale;
  const flameLevel = opts.flame ?? 0;
  const ghost = opts.ghost ?? 0;
  const palette = FLAMES[id];
  const t = opts.time ?? time;
  const accent = def.accent;

  ctx.save();
  // 箭体严格垂直：只允许垂直位移，无任何横向偏移或旋转。
  ctx.translate(centerX, baseY - (opts.lift ?? 0));
  ctx.scale(scale, scale);
  // 使用原始设计高度坐标系，保证所有级间细节一致。
  const h = def.heightPx;
  const bw = def.bodyHalfWidth;

  // 飞行挑战专属构型。抛罩早于级间分离时仍是完整两级堆叠：一级托着
  // 已露载荷的上面级，绝不能因为整流罩消失就把一级也一并隐藏。
  const recovery = opts.boosterOnly === true;
  const fairingGone = opts.fairingJettisoned === true;
  const upperOnly = opts.stageSeparated === true;
  if (recovery || upperOnly) {
    ctx.globalAlpha *= 1 - ghost * 0.58;
    if (recovery) drawRecoveryBooster(ctx, id, h, bw, def, palette, t, flameLevel, opts.legsDeployed === true);
    else drawUpperStageOnly(ctx, id, h, bw, def, palette, t, flameLevel, fairingGone);
    ctx.restore();
    return;
  }
  if (fairingGone) {
    ctx.globalAlpha *= 1 - ghost * 0.58;
    drawRecoveryBooster(ctx, id, h, bw, def, palette, t, flameLevel, false);
    drawUpperStageOnly(ctx, id, h, bw, def, palette, t, 0, true);
    ctx.restore();
    return;
  }

  // 尾焰（在箭体下方，先绘制）
  if (flameLevel > 0.01) {
    ctx.save();
    const baseLen = {
      T1: 74,
      T2: 84,
      T3: 96,
      T4: 100,
      T5: 112,
      T6: 108,
      T7: 112,
      T8: 120,
    }[id];
    const L = baseLen * flameLevel;
    switch (id) {
      case 'T1':
        drawFlamePlume(ctx, 0, 0, bw * 1.0, L, palette, t, 1.3, false);
        break;
      case 'T2':
        drawFlamePlume(ctx, 0, 0, bw * 1.2, L, palette, t, 2.1, true);
        break;
      case 'T3':
        drawFlamePlume(ctx, 0, 0, bw * 1.55, L, palette, t, 3.2, true);
        drawFlamePlume(ctx, -bw * 0.55, -1, bw * 0.55, L * 0.88, palette, t, 3.8, false);
        drawFlamePlume(ctx, bw * 0.55, -1, bw * 0.55, L * 0.88, palette, t, 4.1, false);
        break;
      case 'T4': {
        const off = bw + 14;
        drawFlamePlume(ctx, 0, 0, bw * 1.35, L * 1.06, palette, t, 4.0, true);
        drawFlamePlume(ctx, -off, 0, bw * 0.82, L * 0.9, palette, t, 4.5, false);
        drawFlamePlume(ctx, off, 0, bw * 0.82, L * 0.9, palette, t, 4.9, false);
        break;
      }
      case 'T5':
        drawFlamePlume(ctx, 0, 0, bw * 2.05, L * 1.1, palette, t, 5.1, true);
        drawFlamePlume(ctx, -bw * 0.7, -1, bw * 0.8, L * 0.92, palette, t, 5.6, true);
        drawFlamePlume(ctx, bw * 0.7, -1, bw * 0.8, L * 0.92, palette, t, 5.9, true);
        break;
      case 'T6':
        drawFlamePlume(ctx, 0, 0, bw * 1.75, L, palette, t, 6.2, true);
        drawFlamePlume(ctx, -bw * 0.62, -1, bw * 0.62, L * 0.8, palette, t, 6.7, false);
        drawFlamePlume(ctx, bw * 0.62, -1, bw * 0.62, L * 0.8, palette, t, 7.1, false);
        break;
      case 'T7': {
        const off = bw + 17;
        drawFlamePlume(ctx, 0, 0, bw * 1.5, L * 1.04, palette, t, 7.2, true);
        drawFlamePlume(ctx, -off, 0, bw * 0.95, L * 0.95, palette, t, 7.6, true);
        drawFlamePlume(ctx, off, 0, bw * 0.95, L * 0.95, palette, t, 7.9, true);
        break;
      }
      case 'T8': {
        const off = bw + 15;
        drawFlamePlume(ctx, 0, 0, bw * 1.55, L * 1.15, palette, t, 8.2, true);
        drawFlamePlume(ctx, -bw * 0.8, 0, bw * 0.7, L * 0.95, palette, t, 8.6, true);
        drawFlamePlume(ctx, bw * 0.8, 0, bw * 0.7, L * 0.95, palette, t, 8.9, true);
        drawFlamePlume(ctx, -off, 0, bw * 0.7, L * 0.75, palette, t, 9.2, false);
        drawFlamePlume(ctx, off, 0, bw * 0.7, L * 0.75, palette, t, 9.5, false);
        break;
      }
    }
    ctx.restore();
  }

  ctx.globalAlpha = 1 - ghost * 0.58;
  const strokeColor = ghost > 0.5 ? COLORS.cyan : '#E6F4FF';
  const body = bodyGradient(ctx, bw, def.color);
  const accentFill = accentGradient(ctx, bw, accent);

  switch (id) {
    case 'T1': {
      // 尾翼
      poly(
        ctx,
        [
          [-bw, -h * 0.25],
          [-bw * 2.05, 0],
          [-bw * 1.25, 0],
          [-bw, -h * 0.13],
        ],
        accentFill,
        strokeColor,
        2.2,
      );
      poly(
        ctx,
        [
          [bw, -h * 0.25],
          [bw * 2.05, 0],
          [bw * 1.25, 0],
          [bw, -h * 0.13],
        ],
        accentFill,
        strokeColor,
        2.2,
      );
      poly(
        ctx,
        [
          [-bw * 0.24, -h * 0.14],
          [0, -h * 0.02],
          [bw * 0.24, -h * 0.14],
          [bw * 0.12, -h * 0.24],
          [-bw * 0.12, -h * 0.24],
        ],
        accentFill,
        strokeColor,
        1.8,
      );
      nozzle(ctx, 0, -14, 2, bw * 0.75, bw * 1.42);
      // 箭体：尖拱头锥 + 圆柱段
      ctx.beginPath();
      ctx.moveTo(-bw, -h + 50);
      ctx.quadraticCurveTo(-bw * 0.86, -h + 18, 0, -h);
      ctx.quadraticCurveTo(bw * 0.86, -h + 18, bw, -h + 50);
      ctx.lineTo(bw, -10);
      ctx.lineTo(-bw, -10);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      // 头锥涂装
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-bw, -h + 50);
      ctx.quadraticCurveTo(-bw * 0.86, -h + 18, 0, -h);
      ctx.quadraticCurveTo(bw * 0.86, -h + 18, bw, -h + 50);
      ctx.closePath();
      ctx.fillStyle = accentFill;
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#0A1727';
      rect(ctx, -bw, -h * 0.56, bw * 2 * 0.36, 15, '#0B1A2E');
      rect(ctx, bw * 0.28, -h * 0.56, bw * 2 * 0.24, 15, accent);
      boilerStripe(ctx, bw, -h * 0.3, 9, '#F2B84B');
      boilerStripe(ctx, bw, -h * 0.74, 5, '#0B1A2E');
      rivets(ctx, -bw * 0.62, -h * 0.7, -22, 16);
      // 侧面线缆管
      rect(ctx, bw - 2.5, -h + 58, 4.5, h - 78, '#314C66', strokeColor, 1.2);
      break;
    }
    case 'T2': {
      // 尾翼
      poly(
        ctx,
        [
          [-bw, -h * 0.16],
          [-bw * 1.9, 0],
          [-bw * 1.18, 0],
          [-bw, -h * 0.08],
        ],
        accentFill,
        strokeColor,
        2,
      );
      poly(
        ctx,
        [
          [bw, -h * 0.16],
          [bw * 1.9, 0],
          [bw * 1.18, 0],
          [bw, -h * 0.08],
        ],
        accentFill,
        strokeColor,
        2,
      );
      nozzle(ctx, 0, -12, 2, bw * 0.8, bw * 1.35);
      nozzle(ctx, -bw * 0.56, -10, 1, bw * 0.46, bw * 0.75);
      nozzle(ctx, bw * 0.56, -10, 1, bw * 0.46, bw * 0.75);
      // 一级
      rect(ctx, -bw, -h * 0.56, bw * 2, h * 0.56 - 8, body, strokeColor, 2.3);
      // 级间段
      rect(ctx, -bw * 0.92, -h * 0.62, bw * 1.84, h * 0.07, '#1A2B3E', strokeColor, 2);
      ctx.fillStyle = '#0B1728';
      for (let i = 0; i < 5; i++) rect(ctx, -bw * 0.7 + i * bw * 0.31, -h * 0.602, bw * 0.14, h * 0.032, '#081321');
      // 二级
      const w2 = bw * 0.88;
      rect(ctx, -w2, -h * 0.8, w2 * 2, h * 0.18, body, strokeColor, 2.2);
      // 整流罩
      ctx.beginPath();
      ctx.moveTo(-w2, -h * 0.8);
      ctx.bezierCurveTo(-bw * 1.18, -h * 0.86, -bw * 1.06, -h * 0.93, 0, -h);
      ctx.bezierCurveTo(bw * 1.06, -h * 0.93, bw * 1.18, -h * 0.86, w2, -h * 0.8);
      ctx.lineTo(w2, -h * 0.775);
      ctx.lineTo(-w2, -h * 0.775);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      // 整流罩分缝
      ctx.strokeStyle = 'rgba(11,26,46,0.65)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(0, -h * 0.78);
      ctx.moveTo(-w2, -h * 0.86);
      ctx.quadraticCurveTo(0, -h * 0.82, w2, -h * 0.86);
      ctx.stroke();
      boilerStripe(ctx, bw, -h * 0.26, h * 0.032, '#47D1FF');
      boilerStripe(ctx, bw, -h * 0.1, h * 0.024, '#F2B84B');
      // 栅格/电缆
      rect(ctx, bw - 2, -h * 0.54, 4, h * 0.42, '#36536F', strokeColor, 1.1);
      // 小栅格舵
      for (const sx of [-1, 1]) {
        ctx.strokeStyle = hexA('#47D1FF', 0.9);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx * (bw + 1.5) - (sx < 0 ? 7 : 0), -h * 0.6, 7, 9);
      }
      rivets(ctx, -bw * 0.6, -h * 0.52, -20, 18);
      break;
    }
    case 'T3': {
      // 着陆腿（收拢）
      for (const sx of [-1, 1]) {
        ctx.strokeStyle = '#B7D2EA';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx * bw * 0.8, -h * 0.26);
        ctx.lineTo(sx * (bw + 6), -h * 0.08);
        ctx.lineTo(sx * (bw + 4), -2);
        ctx.stroke();
        circle(ctx, sx * (bw + 4), -2, 3.5, '#1A2C41', strokeColor, 1.6);
      }
      // 发动机簇
      nozzle(ctx, -bw * 0.58, -12, 2, bw * 0.48, bw * 0.8);
      nozzle(ctx, bw * 0.58, -12, 2, bw * 0.48, bw * 0.8);
      nozzle(ctx, 0, -12, 3, bw * 0.56, bw * 0.95);
      // 一级
      rect(ctx, -bw, -h * 0.66, bw * 2, h * 0.66 - 8, body, strokeColor, 2.3);
      // 级间段黑带
      rect(ctx, -bw * 0.96, -h * 0.72, bw * 1.92, h * 0.065, '#132436', strokeColor, 2);
      // 栅格舵 ×4（一级顶部两侧）
      for (const sx of [-1, 1]) {
        const gx = sx > 0 ? bw + 2 : -bw - 10;
        rect(ctx, gx, -h * 0.655, 8, 14, 'rgba(71,209,255,0.22)', '#9AE8FF', 1.6);
        ctx.strokeStyle = 'rgba(154,232,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(gx + 3, -h * 0.655);
        ctx.lineTo(gx + 3, -h * 0.655 + 14);
        ctx.moveTo(gx, -h * 0.655 + 5);
        ctx.lineTo(gx + 8, -h * 0.655 + 5);
        ctx.moveTo(gx, -h * 0.655 + 10);
        ctx.lineTo(gx + 8, -h * 0.655 + 10);
        ctx.stroke();
      }
      // 二级
      const w2 = bw * 0.9;
      rect(ctx, -w2, -h * 0.86, w2 * 2, h * 0.15, body, strokeColor, 2.2);
      // 整流罩
      ctx.beginPath();
      ctx.moveTo(-w2, -h * 0.85);
      ctx.bezierCurveTo(-bw * 1.1, -h * 0.9, -bw * 0.96, -h * 0.96, 0, -h);
      ctx.bezierCurveTo(bw * 0.96, -h * 0.96, bw * 1.1, -h * 0.9, w2, -h * 0.85);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      // 涂装与标识
      boilerStripe(ctx, bw, -h * 0.24, h * 0.045, '#0B1A2E');
      boilerStripe(ctx, bw, -h * 0.32, h * 0.022, '#47D1FF');
      boilerStripe(ctx, bw, -h * 0.56, h * 0.014, '#F2B84B');
      rect(ctx, -w2, -h * 0.79, w2 * 2, h * 0.02, accent);
      // 冷气喷口与管线
      rect(ctx, bw - 2.5, -h * 0.55, 5, h * 0.4, '#36536F', strokeColor, 1.2);
      for (let i = 0; i < 3; i++) rect(ctx, -bw * 0.6, -h * 0.18 - i * 8, bw * 0.36, 3, 'rgba(71,209,255,0.75)');
      rivets(ctx, -bw * 0.63, -h * 0.5, -20, 17);
      break;
    }
    case 'T4': {
      const bh = bw * 0.48;
      const bx = bw + 4 + bh;
      // 助推器尾焰喷口/尾翼
      for (const sx of [-1, 1]) {
        nozzle(ctx, sx * bx, -12, 2, bh * 1.0, bh * 1.55);
        nozzle(ctx, sx * bx, -11, 1, bh * 0.6, bh * 0.95);
        poly(
          ctx,
          [
            [sx * (bx + bh * 0.8), -h * 0.15],
            [sx * (bx + bh * 1.55), 0],
            [sx * (bx + bh * 0.7), 0],
          ],
          accentFill,
          strokeColor,
          2,
        );
      }
      nozzle(ctx, -bw * 0.52, -12, 2, bw * 0.44, bw * 0.74);
      nozzle(ctx, bw * 0.52, -12, 2, bw * 0.44, bw * 0.74);
      nozzle(ctx, 0, -12, 3, bw * 0.56, bw * 0.95);
      // 双助推器
      for (const sx of [-1, 1]) {
        const x0 = sx * bx;
        rect(ctx, x0 - bh, -h * 0.66, bh * 2, h * 0.66 - 8, body, strokeColor, 2.2);
        // 助推器头锥
        ctx.beginPath();
        ctx.moveTo(x0 - bh, -h * 0.66);
        ctx.quadraticCurveTo(x0 - bh * 0.85, -h * 0.72, x0, -h * 0.74);
        ctx.quadraticCurveTo(x0 + bh * 0.85, -h * 0.72, x0 + bh, -h * 0.66);
        ctx.closePath();
        ctx.fillStyle = accentGradient(ctx, bh, accent);
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.1;
        ctx.stroke();
        boilerStripe(ctx, bh, -h * 0.3, h * 0.035, '#0B1A2E');
        boilerStripe(ctx, bh, -h * 0.38, h * 0.018, '#47D1FF');
        ctx.save();
        ctx.translate(x0, 0);
        boilerStripe(ctx, bh, -h * 0.54, h * 0.022, '#F2B84B');
        ctx.restore();
        // 助推器分离连接杆
        ctx.strokeStyle = '#9CC3E3';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(sx * bw, -h * 0.2);
        ctx.lineTo(sx * (bx - bh), -h * 0.2);
        ctx.moveTo(sx * bw, -h * 0.56);
        ctx.lineTo(sx * (bx - bh), -h * 0.56);
        ctx.stroke();
      }
      // 芯级
      rect(ctx, -bw, -h * 0.79, bw * 2, h * 0.79 - 8, body, strokeColor, 2.3);
      rect(ctx, -bw * 0.94, -h * 0.79, bw * 1.88, h * 0.075, '#15293E', strokeColor, 2);
      // 芯级整流罩
      ctx.beginPath();
      ctx.moveTo(-bw * 0.94, -h * 0.79);
      ctx.bezierCurveTo(-bw * 1.08, -h * 0.86, -bw * 0.96, -h * 0.94, 0, -h);
      ctx.bezierCurveTo(bw * 0.96, -h * 0.94, bw * 1.08, -h * 0.86, bw * 0.94, -h * 0.79);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      boilerStripe(ctx, bw, -h * 0.2, h * 0.05, '#0B1A2E');
      boilerStripe(ctx, bw, -h * 0.27, h * 0.02, '#47D1FF');
      boilerStripe(ctx, bw, -h * 0.42, h * 0.025, '#F2B84B');
      boilerStripe(ctx, bw * 0.94, -h * 0.86, h * 0.012, '#FF8B5C');
      ctx.strokeStyle = 'rgba(11,26,46,0.6)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(0, -h * 0.8);
      ctx.stroke();
      rivets(ctx, -bw * 0.58, -h * 0.74, -20, 16);
      break;
    }
    case 'T5': {
      // 后襟翼
      poly(
        ctx,
        [
          [-bw, -h * 0.12],
          [-bw * 1.42, -h * 0.02],
          [-bw * 1.38, -h * 0.075],
          [-bw * 0.96, -h * 0.2],
        ],
        '#23374D',
        strokeColor,
        2.2,
      );
      poly(
        ctx,
        [
          [bw, -h * 0.12],
          [bw * 1.42, -h * 0.02],
          [bw * 1.38, -h * 0.075],
          [bw * 0.96, -h * 0.2],
        ],
        '#23374D',
        strokeColor,
        2.2,
      );
      // 六台发动机简化三喷口
      nozzle(ctx, -bw * 0.68, -12, 2, bw * 0.44, bw * 0.72);
      nozzle(ctx, bw * 0.68, -12, 2, bw * 0.44, bw * 0.72);
      nozzle(ctx, 0, -12, 3, bw * 0.62, bw * 1.05);
      // 超重助推器
      rect(ctx, -bw, -h * 0.7, bw * 2, h * 0.7 - 8, body, strokeColor, 2.5);
      // 不锈钢环纹
      ctx.strokeStyle = 'rgba(71,209,255,0.22)';
      ctx.lineWidth = 1.2;
      for (let y = -h * 0.1; y > -h * 0.68; y -= h * 0.065) {
        ctx.beginPath();
        ctx.moveTo(-bw + 1, y);
        ctx.lineTo(bw - 1, y);
        ctx.stroke();
      }
      // 热分离环
      rect(ctx, -bw * 0.985, -h * 0.72, bw * 1.97, h * 0.035, '#0B1728', strokeColor, 2);
      ctx.fillStyle = accent;
      for (let i = -4; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(i * bw * 0.19, -h * 0.702, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      // 舰体
      const w2 = bw * 0.97;
      const shipBottom = -h * 0.7;
      const shipTop = -h * 0.985;
      ctx.beginPath();
      ctx.moveTo(-w2, shipBottom);
      ctx.lineTo(-w2, -h * 0.93);
      ctx.quadraticCurveTo(-w2 * 0.9, -h, 0, -h);
      ctx.quadraticCurveTo(w2 * 0.9, -h, w2, -h * 0.93);
      ctx.lineTo(w2, shipBottom);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // 迎风面隔热瓦（左侧深色）
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-w2, shipBottom);
      ctx.lineTo(-w2, -h * 0.93);
      ctx.quadraticCurveTo(-w2 * 0.9, -h, 0, -h);
      ctx.lineTo(-w2 * 0.24, -h);
      ctx.lineTo(-w2 * 0.24, shipBottom);
      ctx.closePath();
      ctx.fillStyle = '#0E1D2F';
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = 'rgba(71,209,255,0.2)';
      ctx.lineWidth = 1.1;
      for (let y = -h * 0.72; y > -h * 0.97; y -= h * 0.035) {
        ctx.beginPath();
        ctx.moveTo(-w2 + 2, y);
        ctx.lineTo(-w2 * 0.3, y);
        ctx.stroke();
      }
      // 前襟翼
      poly(
        ctx,
        [
          [-w2 * 0.86, -h * 0.9],
          [-bw * 1.34, -h * 0.875],
          [-bw * 1.3, -h * 0.925],
          [-w2 * 0.72, -h * 0.955],
        ],
        '#23374D',
        strokeColor,
        2.1,
      );
      poly(
        ctx,
        [
          [w2 * 0.86, -h * 0.9],
          [bw * 1.34, -h * 0.875],
          [bw * 1.3, -h * 0.925],
          [w2 * 0.72, -h * 0.955],
        ],
        '#23374D',
        strokeColor,
        2.1,
      );
      // 舷窗带
      for (let i = 0; i < 5; i++) {
        rect(ctx, -w2 * 0.35 + i * w2 * 0.18, -h * 0.9, w2 * 0.09, 4, '#9AE8FF');
      }
      boilerStripe(ctx, bw, -h * 0.57, h * 0.02, accent);
      boilerStripe(ctx, bw, -h * 0.46, h * 0.012, '#0B1A2E');
      // 栅格舵 ×2
      for (const sx of [-1, 1]) {
        const gx = sx > 0 ? bw + 1 : -bw - 8;
        rect(ctx, gx, -h * 0.685, 7, 12, 'rgba(71,209,255,0.25)', '#9AE8FF', 1.4);
      }
      rivets(ctx, bw * 0.56, -h * 0.66, -h * 0.1, 22);
      break;
    }
    case 'T6': {
      // 芯级喷口
      nozzle(ctx, -bw * 0.6, -12, 2, bw * 0.48, bw * 0.78);
      nozzle(ctx, bw * 0.6, -12, 2, bw * 0.48, bw * 0.78);
      nozzle(ctx, 0, -12, 3, bw * 0.62, bw * 1.02);
      // 一级橙色绝热芯级
      const coreGrad = ctx.createLinearGradient(-bw, 0, bw, 0);
      coreGrad.addColorStop(0, '#9E5A24');
      coreGrad.addColorStop(0.35, '#F2A44B');
      coreGrad.addColorStop(0.58, '#FFD28C');
      coreGrad.addColorStop(1, '#A45B24');
      rect(ctx, -bw, -h * 0.56, bw * 2, h * 0.56 - 8, coreGrad, strokeColor, 2.4);
      // 芯级环带
      ctx.strokeStyle = 'rgba(70,32,10,0.6)';
      ctx.lineWidth = 1.5;
      for (let y = -h * 0.08; y > -h * 0.54; y -= h * 0.06) {
        ctx.beginPath();
        ctx.moveTo(-bw + 1, y);
        ctx.lineTo(bw - 1, y);
        ctx.stroke();
      }
      boilerStripe(ctx, bw, -h * 0.2, h * 0.026, '#0B1A2E');
      boilerStripe(ctx, bw, -h * 0.46, h * 0.018, '#47D1FF');
      // 上面级
      const w2 = bw * 0.88;
      rect(ctx, -w2, -h * 0.77, w2 * 2, h * 0.215, body, strokeColor, 2.2);
      rect(ctx, -w2 * 0.94, -h * 0.6, w2 * 1.88, h * 0.044, '#14273B', strokeColor, 1.8);
      // 登月着陆器（下降级金色八角 + 上升级 + 4 着陆腿）
      const ly = -h * 0.77;
      ctx.strokeStyle = '#C3DDF4';
      ctx.lineWidth = 2.4;
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * w2 * 0.62, ly);
        ctx.lineTo(sx * bw * 1.14, ly + 9);
        ctx.lineTo(sx * bw * 1.04, ly + 26);
        ctx.stroke();
        ctx.fillStyle = '#415B75';
        ctx.beginPath();
        ctx.ellipse(sx * bw * 1.04, ly + 27, 5.2, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const gold = ctx.createLinearGradient(-bw, 0, bw, 0);
      gold.addColorStop(0, '#8B6320');
      gold.addColorStop(0.4, '#F2C14B');
      gold.addColorStop(0.62, '#FFE7A0');
      gold.addColorStop(1, '#8F6321');
      rect(ctx, -bw * 0.94, ly - 15, bw * 1.88, 17, gold, strokeColor, 2);
      ctx.fillStyle = 'rgba(90,55,10,0.45)';
      for (let i = 0; i < 5; i++) rect(ctx, -bw * 0.82 + i * bw * 0.34, ly - 13, 2, 13, 'rgba(90,55,10,0.45)');
      // 上升级
      const uw = bw * 0.6;
      ctx.beginPath();
      ctx.moveTo(-uw, ly - 15);
      ctx.lineTo(-uw, ly - 30);
      ctx.lineTo(-uw * 0.55, ly - 38);
      ctx.lineTo(uw * 0.55, ly - 38);
      ctx.lineTo(uw, ly - 30);
      ctx.lineTo(uw, ly - 15);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.1;
      ctx.stroke();
      rect(ctx, -uw * 0.62, ly - 31, uw * 0.42, 5, '#47D1FF');
      rect(ctx, uw * 0.1, ly - 27, uw * 0.3, 6, '#0B1A2E');
      // 逃逸塔桁架
      ctx.strokeStyle = '#B6D6F4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-uw * 0.42, ly - 38);
      ctx.lineTo(-uw * 0.14, -h + 6);
      ctx.moveTo(uw * 0.42, ly - 38);
      ctx.lineTo(uw * 0.14, -h + 6);
      ctx.moveTo(-uw * 0.34, ly - 46);
      ctx.lineTo(uw * 0.34, ly - 46);
      ctx.moveTo(-uw * 0.2, ly - 54);
      ctx.lineTo(uw * 0.2, ly - 54);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(-5, -h + 11);
      ctx.lineTo(5, -h + 11);
      ctx.closePath();
      ctx.fill();
      for (const y of [-h * 0.2, -h * 0.33, -h * 0.47]) {
        circle(ctx, -bw * 0.52, y, 2, '#081321');
      }
      rivets(ctx, bw * 0.62, -h * 0.53, -h * 0.1, 20);
      break;
    }
    case 'T7': {
      const bh = bw * 0.5;
      const bx = bw + 5 + bh;
      for (const sx of [-1, 1]) {
        nozzle(ctx, sx * bx, -12, 2, bh, bh * 1.55);
        nozzle(ctx, sx * (bx + bh * 0.36), -11, 1, bh * 0.52, bh * 0.86);
        // 助推器
        const x0 = sx * bx;
        rect(ctx, x0 - bh, -h * 0.6, bh * 2, h * 0.6 - 8, body, strokeColor, 2.2);
        ctx.beginPath();
        ctx.moveTo(x0 - bh, -h * 0.6);
        ctx.quadraticCurveTo(x0 - bh * 0.9, -h * 0.66, x0, -h * 0.69);
        ctx.quadraticCurveTo(x0 + bh * 0.9, -h * 0.66, x0 + bh, -h * 0.6);
        ctx.closePath();
        ctx.fillStyle = accentGradient(ctx, bh, accent);
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.1;
        ctx.stroke();
        boilerStripe(ctx, bh, -h * 0.24, h * 0.036, '#0B1A2E');
        boilerStripe(ctx, bh, -h * 0.32, h * 0.018, '#FF8B5C');
        boilerStripe(ctx, bh, -h * 0.47, h * 0.02, '#47D1FF');
        // 助推器尾翼
        poly(
          ctx,
          [
            [sx * (bx + bh * 0.8), -h * 0.14],
            [sx * (bx + bh * 1.52), 0],
            [sx * (bx + bh * 0.65), 0],
          ],
          accentFill,
          strokeColor,
          2,
        );
        ctx.strokeStyle = '#9CC3E3';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(sx * bw, -h * 0.22);
        ctx.lineTo(sx * (bx - bh), -h * 0.22);
        ctx.moveTo(sx * bw, -h * 0.5);
        ctx.lineTo(sx * (bx - bh), -h * 0.5);
        ctx.stroke();
      }
      // 芯级
      rect(ctx, -bw, -h, bw * 2, h - 8, body, strokeColor, 2.4);
      // 橙色绝热贮箱段
      const tank = ctx.createLinearGradient(-bw, 0, bw, 0);
      tank.addColorStop(0, '#974A21');
      tank.addColorStop(0.42, '#F08B45');
      tank.addColorStop(0.62, '#FFC58D');
      tank.addColorStop(1, '#9D4B21');
      rect(ctx, -bw + 1.5, -h * 0.56, (bw - 1.5) * 2, h * 0.3, tank);
      boilerStripe(ctx, bw, -h * 0.24, h * 0.044, '#0B1A2E');
      boilerStripe(ctx, bw, -h * 0.55, h * 0.02, '#0B1A2E');
      boilerStripe(ctx, bw, -h * 0.585, h * 0.016, '#47D1FF');
      // 顶部乘员/货物整流罩
      ctx.beginPath();
      ctx.moveTo(-bw, -h * 0.76);
      ctx.quadraticCurveTo(-bw * 0.95, -h * 0.9, -bw * 0.42, -h * 0.98);
      ctx.lineTo(bw * 0.42, -h * 0.98);
      ctx.quadraticCurveTo(bw * 0.95, -h * 0.9, bw, -h * 0.76);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      rect(ctx, -bw, -h * 0.76, bw * 2, h * 0.026, '#0B1A2E');
      // 火星任务徽章
      circle(ctx, 0, -h * 0.86, bw * 0.42, '#5B1E14', '#FF8B5C', 2);
      circle(ctx, -bw * 0.08, -h * 0.86 + 2, bw * 0.15, '#FF8B5C');
      ctx.strokeStyle = '#FFB58F';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.86, bw * 0.55, bw * 0.2, -0.4, 0, Math.PI * 2);
      ctx.stroke();
      // 辐射散热片
      for (const sx of [-1, 1]) {
        poly(
          ctx,
          [
            [sx * bw, -h * 0.64],
            [sx * (bw + 3), -h * 0.63],
            [sx * (bw + 3), -h * 0.52],
            [sx * bw, -h * 0.5],
          ],
          'rgba(157,140,255,0.35)',
          '#B6ACFF',
          1.6,
        );
      }
      // 舷窗
      for (let i = 0; i < 4; i++) rect(ctx, -bw * 0.6 + i * bw * 0.34, -h * 0.79, bw * 0.16, 4, '#47D1FF');
      rivets(ctx, -bw * 0.58, -h * 0.72, -h * 0.32, 20);
      break;
    }
    case 'T8': {
      const bh = bw * 0.36;
      const bx = bw + 12;
      // 外挂推进舱（低温推进剂/反应堆散热）
      for (const sx of [-1, 1]) {
        nozzle(ctx, sx * bx, -10, 2, bh, bh * 1.45);
        rect(ctx, sx * bx - bh, -h * 0.46, bh * 2, h * 0.46 - 7, body, strokeColor, 2.2);
        ctx.beginPath();
        ctx.moveTo(sx * bx - bh, -h * 0.46);
        ctx.lineTo(sx * bx - bh * 0.55, -h * 0.52);
        ctx.lineTo(sx * bx + bh * 0.55, -h * 0.52);
        ctx.lineTo(sx * bx + bh, -h * 0.46);
        ctx.closePath();
        ctx.fillStyle = accentGradient(ctx, bh, accent);
        ctx.fill();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.stroke();
        boilerStripe(ctx, bh, -h * 0.18, h * 0.03, '#0B1A2E');
        boilerStripe(ctx, bh, -h * 0.26, h * 0.018, '#9D8CFF');
        boilerStripe(ctx, bh, -h * 0.36, h * 0.014, '#47D1FF');
        ctx.strokeStyle = '#A6C6E6';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(sx * bw * 1.1, -h * 0.12);
        ctx.lineTo(sx * (bx - bh), -h * 0.12);
        ctx.moveTo(sx * bw * 1.1, -h * 0.38);
        ctx.lineTo(sx * (bx - bh), -h * 0.38);
        ctx.stroke();
      }
      // 底部主推进段 + 三台核热钟形喷口
      nozzle(ctx, -bw * 0.66, -24, 2, bw * 0.55, bw * 0.92);
      nozzle(ctx, bw * 0.66, -24, 2, bw * 0.55, bw * 0.92);
      nozzle(ctx, 0, -26, 4, bw * 0.72, bw * 1.22);
      // 底部推进舱
      rect(ctx, -bw * 1.1, -h * 0.14, bw * 2.2, h * 0.14 - 12, body, strokeColor, 2.4);
      boilerStripe(ctx, bw * 1.1, -h * 0.105, h * 0.018, '#9D8CFF');
      // 桁架脊柱
      const trussTop = -h * 0.5;
      const trussBot = -h * 0.14;
      const tw = bw * 0.5;
      ctx.strokeStyle = '#B7D4EF';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-tw, trussBot);
      ctx.lineTo(-tw, trussTop);
      ctx.moveTo(tw, trussBot);
      ctx.lineTo(tw, trussTop);
      ctx.stroke();
      ctx.lineWidth = 1.8;
      const rungs = 5;
      for (let i = 0; i < rungs; i++) {
        const y0 = lerp(trussBot, trussTop, i / rungs);
        const y1 = lerp(trussBot, trussTop, (i + 1) / rungs);
        ctx.beginPath();
        ctx.moveTo(-tw, y0);
        ctx.lineTo(tw, y1);
        ctx.moveTo(tw, y0);
        ctx.lineTo(-tw, y1);
        ctx.stroke();
      }
      // 中心推进剂球罐
      circle(ctx, 0, lerp(trussBot, trussTop, 0.48), tw * 0.56, '#19324C', '#9AE8FF', 2);
      // 旋转居住环 + 散热翼
      const ringY = -h * 0.6;
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, ringY, bw * 1.08, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#B6ACFF';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, ringY, bw * 1.08, 12, 0, 0.3, Math.PI * 0.9);
      ctx.stroke();
      ctx.restore();
      // 散热板阵列（左右）
      for (const sx of [-1, 1]) {
        poly(
          ctx,
          [
            [sx * bw * 0.28, -h * 0.68],
            [sx * bw * 1.08, -h * 0.69],
            [sx * bw * 1.08, -h * 0.56],
            [sx * bw * 0.28, -h * 0.57],
          ],
          'rgba(71,209,255,0.16)',
          '#9AE8FF',
          1.8,
        );
        ctx.strokeStyle = 'rgba(154,232,255,0.55)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 6; i++) {
          const xx = sx * lerp(bw * 0.28, bw * 1.08, i / 6);
          ctx.beginPath();
          ctx.moveTo(xx, -h * 0.68);
          ctx.lineTo(xx, -h * 0.57);
          ctx.stroke();
        }
      }
      // 中轴舰体
      const sw = bw * 0.62;
      rect(ctx, -sw, -h * 0.93, sw * 2, h * 0.34, body, strokeColor, 2.4);
      boilerStripe(ctx, sw, -h * 0.72, h * 0.018, '#9D8CFF');
      boilerStripe(ctx, sw, -h * 0.79, h * 0.025, '#0B1A2E');
      boilerStripe(ctx, sw, -h * 0.86, h * 0.012, '#47D1FF');
      // 顶部深空天线碟 + 探针
      ctx.strokeStyle = '#B7D4EF';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.93);
      ctx.lineTo(0, -h * 0.975);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.955, bw * 0.62, 7, 0, Math.PI, Math.PI * 2);
      ctx.strokeStyle = '#9AE8FF';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      circle(ctx, 0, -h * 0.975, 3.4, '#F2B84B');
      // 核热反应堆辉光
      const rg = ctx.createRadialGradient(0, -h * 0.38, 2, 0, -h * 0.38, 20);
      rg.addColorStop(0, 'rgba(157,140,255,0.75)');
      rg.addColorStop(1, 'rgba(157,140,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, -h * 0.38, 20, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, 0, -h * 0.38, 4.5, '#C8BEFF');
      // 舷窗
      for (let i = 0; i < 3; i++) rect(ctx, -sw * 0.5 + i * sw * 0.44, -h * 0.895, sw * 0.24, 4, '#47D1FF');
      break;
    }
  }

  // 蓝图待装/虚影扫描线
  if (ghost > 0.05) {
    ctx.globalAlpha = ghost * 0.55;
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 7]);
    ctx.strokeRect(-bw - 6, -h - 4, bw * 2 + 12, h + 4);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function circle(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  fill?: string | CanvasGradient,
  stroke?: string,
  lw = 2,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** 火箭底部烟云与冲击环（非箭体部分，带随机扰动，不影响 x=0/rotation=0 约束）。 */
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
