/**
 * R3 新手引导 UI：贴靠目标控件的「引线标注」蓝图气泡。
 *
 * 视觉延续极简 2D 工程蓝图：深午夜蓝黑底 + 1px 极细描边 + 扁平科技青，
 * 气泡由「矩形标注框 + 指向目标的三角引线 + 目标微光环」三件套构成。
 *
 * 交互约束（首日引导红线）：
 * - 不拦截任何其它合法点击：只有「知道了」按钮自身注册命中区，其余区域纯绘制；
 * - 气泡永不覆盖被引导的控件本体（贴靠摆放，见 layoutFtueBubble）；
 * - 每一步只出现一次，关闭后不再出现（状态由 src/core/ftue.ts 持有）。
 */
import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText, hexA, measureText, wrapText } from '../render/CanvasKit';
import type { FtueStepDef } from '../config/ftue';
import { DS, R } from './design';
import type { HitRegion } from './UIKit';

/** 气泡锚点矩形（命中区）。 */
export interface FtueAnchorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 语义锚点 → 真实命中 id 别名（按优先级排列）。 */
const ANCHOR_ALIASES: Record<string, string[]> = {
  'home:build-factory': ['home:build:factory', 'scene:factory'],
  'home:upgrade-factory': ['home:track:factory:0', 'home:track:factory:1', 'home:track:factory:2'],
  'home:load-cargo': ['scene:pad1'],
  'home:launch': ['top:flight', 'scene:pad1'],
  'hangar:open': ['tab:hangar'],
  'hangar:upgrade-part': ['hangar:part-up:T1:0'],
  'home:claim-flight': ['home:claim-flight'],
  'home:unlock-facility': ['scene:asds'],
  'orbit:open': ['tab:orbit'],
};

/** 前缀匹配的锚点（火箭部件升级按钮等动态 id）。 */
const ANCHOR_PREFIXES: Record<string, string[]> = {
  'hangar:upgrade-part': ['hangar:part-up:'],
};

/** 解析气泡锚点：先精确命中 id，再别名，最后前缀。 */
export function resolveFtueAnchor(hits: readonly HitRegion[], anchorId: string): FtueAnchorRect | null {
  const exact = hits.find((x) => x.id === anchorId);
  if (exact) return { x: exact.x, y: exact.y, w: exact.w, h: exact.h };
  const alias = ANCHOR_ALIASES[anchorId];
  if (alias) {
    for (const id of alias) {
      const h = hits.find((x) => x.id === id);
      if (h) return { x: h.x, y: h.y, w: h.w, h: h.h };
    }
  }
  for (const p of ANCHOR_PREFIXES[anchorId] ?? []) {
    const h = hits.find((x) => x.id.startsWith(p));
    if (h) return { x: h.x, y: h.y, w: h.w, h: h.h };
  }
  return null;
}

/** 气泡排版结果。 */
export interface FtueBubbleLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 「知道了」按钮命中区（null = 本步无手动完成按钮）。 */
  ack: { x: number; y: number; w: number; h: number } | null;
  /** 引线指向的方向（null = 无锚点，退化为居中卡片）。 */
  pointer: { x: number; y: number; dir: 'left' | 'right' | 'top' | 'bottom' } | null;
}

/** 气泡常量。 */
const BUBBLE_W = 520;
const BUBBLE_PAD = 22;
const TITLE_SIZE = 27;
const BODY_SIZE = 21;
const BODY_LINE_H = 30;
const MAX_BODY_LINES = 3;
const ACK_W = 172;
const ACK_H = 54;
const GAP = 18;

/**
 * 计算气泡位置：优先贴在锚点右侧 → 左侧 → 下侧 → 上侧；
 * 都放不下时退化为底部居中卡片（不覆盖任何控件）。
 */
export function layoutFtueBubble(
  ctx: Ctx,
  W: number,
  H: number,
  anchor: FtueAnchorRect | null,
  step: FtueStepDef,
  opts: { safeTop: number; safeBottom: number; showAck: boolean; stepIndex: number; stepTotal: number },
): FtueBubbleLayout {
  const w = Math.min(BUBBLE_W, W - 48);
  const bodyLines = wrapText(ctx, step.body, w - BUBBLE_PAD * 2, BODY_SIZE, 600, MAX_BODY_LINES);
  const bodyH = bodyLines.length * BODY_LINE_H;
  const titleH = 36;
  const ackH = opts.showAck ? ACK_H + 18 : 0;
  const h = BUBBLE_PAD + titleH + 6 + bodyH + ackH + BUBBLE_PAD - 4;

  const minX = 24;
  const maxX = W - 24 - w;
  const minY = opts.safeTop + 8;
  const maxY = H - opts.safeBottom - 8 - h;

  const fits = (x: number, y: number) => x >= minX - 0.5 && x <= maxX + 0.5 && y >= minY - 0.5 && y <= maxY + 0.5;

  let x = 0;
  let y = 0;
  let pointer: FtueBubbleLayout['pointer'] = null;

  if (anchor) {
    const cx = anchor.x + anchor.w / 2;
    const cy = anchor.y + anchor.h / 2;
    const rightX = anchor.x + anchor.w + GAP;
    const leftX = anchor.x - w - GAP;
    const belowY = anchor.y + anchor.h + GAP;
    const aboveY = anchor.y - h - GAP;
    const clampY = (v: number) => Math.max(minY, Math.min(maxY, v));
    const clampX = (v: number) => Math.max(minX, Math.min(maxX, v));

    if (fits(rightX, clampY(cy - h / 2))) {
      x = rightX;
      y = clampY(cy - h / 2);
      pointer = { x: anchor.x + anchor.w, y: cy, dir: 'left' };
    } else if (fits(leftX, clampY(cy - h / 2))) {
      x = leftX;
      y = clampY(cy - h / 2);
      pointer = { x: anchor.x, y: cy, dir: 'right' };
    } else if (fits(clampX(cx - w / 2), belowY)) {
      x = clampX(cx - w / 2);
      y = belowY;
      pointer = { x: cx, y: anchor.y + anchor.h, dir: 'top' };
    } else if (fits(clampX(cx - w / 2), aboveY)) {
      x = clampX(cx - w / 2);
      y = aboveY;
      pointer = { x: cx, y: anchor.y, dir: 'bottom' };
    }
  }

  if (!pointer) {
    // 退化：内容区顶部居中卡片（永不覆盖底部导航与操作条）。
    x = Math.max(minX, Math.min(maxX, (W - w) / 2));
    y = Math.min(minY, maxY);
  }

  const ack = opts.showAck
    ? { x: x + w - BUBBLE_PAD - ACK_W, y: y + h - BUBBLE_PAD - ACK_H + 4, w: ACK_W, h: ACK_H }
    : null;

  return { x, y, w, h, ack, pointer };
}

/**
 * 绘制引导气泡 + 目标微光环。
 * @param pressed 「知道了」按钮是否按下。
 */
export function drawFtueBubble(
  ctx: Ctx,
  layout: FtueBubbleLayout,
  step: FtueStepDef,
  anchor: FtueAnchorRect | null,
  opts: { pressed: boolean; stepIndex: number; stepTotal: number },
): void {
  // 目标微光环：1px 科技青细描边 + 极弱外发光（提示「点这里」，不遮挡内容）。
  if (anchor) {
    ctx.save();
    ctx.shadowColor = hexA(DS.cyan, 0.28);
    ctx.shadowBlur = 16;
    drawRoundRect(ctx, anchor.x - 3, anchor.y - 3, anchor.w + 6, anchor.h + 6, {
      radius: R.md,
      fill: 'transparent',
      stroke: hexA(DS.cyan, 0.85),
      lw: 1.4,
    });
    ctx.restore();
  }

  // 气泡主体：深底 + 1px 极细描边 + 锐利微圆角 + 极弱外发光。
  ctx.save();
  ctx.shadowColor = hexA(DS.cyan, 0.22);
  ctx.shadowBlur = 18;
  drawRoundRect(ctx, layout.x, layout.y, layout.w, layout.h, {
    radius: R.lg,
    fill: 'rgba(9,17,27,0.975)',
    stroke: hexA(DS.cyan, 0.55),
    lw: 1,
  });
  ctx.restore();

  // 引线三角（与气泡同色描边，指向锚点）。
  if (layout.pointer) {
    const p = layout.pointer;
    const s = 13;
    ctx.beginPath();
    if (p.dir === 'left') {
      ctx.moveTo(layout.x + 0.5, p.y - s);
      ctx.lineTo(layout.x - s, p.y);
      ctx.lineTo(layout.x + 0.5, p.y + s);
    } else if (p.dir === 'right') {
      ctx.moveTo(layout.x + layout.w - 0.5, p.y - s);
      ctx.lineTo(layout.x + layout.w + s, p.y);
      ctx.lineTo(layout.x + layout.w - 0.5, p.y + s);
    } else if (p.dir === 'top') {
      ctx.moveTo(p.x - s, layout.y + 0.5);
      ctx.lineTo(p.x, layout.y - s);
      ctx.lineTo(p.x + s, layout.y + 0.5);
    } else {
      ctx.moveTo(p.x - s, layout.y + layout.h - 0.5);
      ctx.lineTo(p.x, layout.y + layout.h + s);
      ctx.lineTo(p.x + s, layout.y + layout.h - 0.5);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(9,17,27,0.975)';
    ctx.fill();
    ctx.strokeStyle = hexA(DS.cyan, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 标题 + 步骤序号。
  drawText(ctx, step.title, layout.x + BUBBLE_PAD, layout.y + BUBBLE_PAD + 12, {
    size: TITLE_SIZE,
    weight: 800,
    color: DS.cyan,
    baseline: 'middle',
    maxWidth: layout.w - BUBBLE_PAD * 2 - 90,
    minSize: 20,
  });
  drawText(ctx, `引导 ${opts.stepIndex}/${opts.stepTotal}`, layout.x + layout.w - BUBBLE_PAD, layout.y + BUBBLE_PAD + 12, {
    size: 17,
    weight: 700,
    color: DS.dim,
    align: 'right',
    baseline: 'middle',
  });

  // 正文（≤3 行，不截断语义）。
  const lines = wrapText(ctx, step.body, layout.w - BUBBLE_PAD * 2, BODY_SIZE, 600, MAX_BODY_LINES);
  let ty = layout.y + BUBBLE_PAD + TITLE_SIZE + 6 + BODY_LINE_H / 2 - 4;
  for (const line of lines) {
    drawText(ctx, line, layout.x + BUBBLE_PAD, ty, { size: BODY_SIZE, weight: 600, color: DS.iceSoft, baseline: 'middle' });
    ty += BODY_LINE_H;
  }

  // 「知道了」按钮：1px 科技青细描边扁平按钮（无药丸、无渐变）。
  const ack = layout.ack;
  if (ack) {
    const dy = opts.pressed ? 1 : 0;
    drawRoundRect(ctx, ack.x, ack.y + dy, ack.w, ack.h, {
      radius: R.md,
      fill: opts.pressed ? hexA(DS.cyan, 0.16) : 'transparent',
      stroke: DS.cyan,
      lw: 1,
    });
    drawText(ctx, '知道了', ack.x + ack.w / 2, ack.y + dy + ack.h / 2, {
      size: 23,
      weight: 800,
      color: DS.cyan,
      align: 'center',
      baseline: 'middle',
    });
  }
}

/** 步骤序号（用于气泡右上角 引导 n/N）。 */
export function ftueStepIndex(step: FtueStepDef, all: readonly FtueStepDef[]): number {
  const i = all.findIndex((s) => s.id === step.id);
  return i >= 0 ? i + 1 : 1;
}

/** 标题+正文整体宽度（供外部排版预估）。 */
export function ftueBubbleWidth(ctx: Ctx, step: FtueStepDef): number {
  const w = Math.max(measureText(ctx, step.title, TITLE_SIZE, 800), measureText(ctx, step.body, BODY_SIZE, 600));
  return Math.min(BUBBLE_W, Math.max(360, w + BUBBLE_PAD * 2 + 120));
}
