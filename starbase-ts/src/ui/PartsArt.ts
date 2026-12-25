import type { Ctx } from '../render/CanvasKit';
import type { RocketPartId } from '../core/types';
import { DS } from './design';

/**
 * R2 四部件矢量线框图标：整流罩 / 尾翼 / 隔热罩 / 主发动机。
 *
 * 全部为 1.15px 极细 CAD 线稿：在 100×100 归一化画布里绘制后按 size 缩放，
 * 无填充、无位图、无文字，符合「极细蓝图」视觉红线。
 */
export function drawPartBlueprint(
  ctx: Ctx,
  cx: number,
  cy: number,
  size: number,
  partId: RocketPartId,
  color: string = DS.cyan,
): void {
  const s = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.lineWidth = 1.15 / s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  switch (partId) {
    case 'fairing':
      drawFairing(ctx);
      break;
    case 'fins':
      drawFins(ctx);
      break;
    case 'heatShield':
      drawHeatShield(ctx);
      break;
    case 'engine':
      drawEngine(ctx);
      break;
  }
  ctx.restore();
}

function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function poly(ctx: Ctx, pts: Array<[number, number]>): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p[0], p[1]);
    else ctx.lineTo(p[0], p[1]);
  });
  ctx.stroke();
}

function dashed(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.save();
  ctx.setLineDash([3.5, 3.5]);
  line(ctx, x1, y1, x2, y2);
  ctx.restore();
}

/** 整流罩：卵形头锥外廓 + 分离面 + 安装法兰。 */
function drawFairing(ctx: Ctx): void {
  // 卵形头锥外廓（宽底 + 圆弧鼻锥）
  ctx.beginPath();
  ctx.moveTo(18, 84);
  ctx.bezierCurveTo(26, 40, 38, 12, 50, 12);
  ctx.bezierCurveTo(62, 12, 74, 40, 82, 84);
  ctx.stroke();
  line(ctx, 18, 84, 82, 84);
  // 分离面（弧形对接缝）
  ctx.beginPath();
  ctx.moveTo(27, 58);
  ctx.quadraticCurveTo(50, 68, 73, 58);
  ctx.stroke();
  // 安装法兰
  line(ctx, 24, 91, 76, 91);
  line(ctx, 24, 84, 24, 91);
  line(ctx, 76, 84, 76, 91);
  dashed(ctx, 50, 6, 50, 96);
}

/** 尾翼：细箭体段 + 两侧后掠稳定翼 + 分节线。 */
function drawFins(ctx: Ctx): void {
  // 箭体段
  poly(ctx, [[44, 14], [56, 14], [56, 72], [44, 72]]);
  line(ctx, 44, 14, 56, 14);
  // 后掠稳定翼
  poly(ctx, [[44, 44], [14, 78], [14, 92], [44, 68]]);
  poly(ctx, [[56, 44], [86, 78], [86, 92], [56, 68]]);
  // 翼根与分节线
  line(ctx, 44, 44, 56, 44);
  line(ctx, 44, 58, 56, 58);
  dashed(ctx, 50, 6, 50, 96);
}

/** 隔热罩：浅弧形防热层 + 厚度剖面 + 烧蚀刻线。 */
function drawHeatShield(ctx: Ctx): void {
  const outerY = (x: number): number => {
    const t = (x - 50) / 36;
    return 68 - 62 * (1 - t * t);
  };
  const innerY = (x: number): number => {
    const t = (x - 50) / 36;
    return 68 - 46 * (1 - t * t);
  };
  ctx.beginPath();
  ctx.moveTo(14, 68);
  ctx.quadraticCurveTo(50, 6, 86, 68);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(23, 68);
  ctx.quadraticCurveTo(50, 22, 77, 68);
  ctx.stroke();
  line(ctx, 14, 68, 86, 68);
  // 烧蚀层刻线
  for (let i = 0; i < 5; i++) {
    const x0 = 29 + i * 10;
    const x1 = x0 + 6;
    line(ctx, x0, innerY(x0) + 1, x1, outerY(x1));
  }
  dashed(ctx, 50, 4, 50, 92);
}

/** 主发动机：推力室头部 + 燃烧室 + 钟形喷管 + 输注管。 */
function drawEngine(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(34, 30);
  ctx.quadraticCurveTo(50, 8, 66, 30);
  ctx.stroke();
  line(ctx, 34, 30, 38, 50);
  line(ctx, 66, 30, 62, 50);
  line(ctx, 38, 50, 62, 50);
  ctx.beginPath();
  ctx.moveTo(38, 50);
  ctx.quadraticCurveTo(30, 72, 20, 90);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(62, 50);
  ctx.quadraticCurveTo(70, 72, 80, 90);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(20, 90);
  ctx.quadraticCurveTo(50, 98, 80, 90);
  ctx.stroke();
  line(ctx, 30, 36, 30, 62);
  line(ctx, 70, 36, 70, 62);
  dashed(ctx, 50, 4, 50, 96);
}
