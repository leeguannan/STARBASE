import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText, hexA, formatCompact } from '../render/CanvasKit';
import { COLORS } from '../config/theme';
import { drawIcon, type IconName } from './Icons';
import type { BatchCount, Ui } from './UIKit';

/** 估算文本宽度（用于胶囊自适应，不依赖 ctx 字体状态）。 */
export function textW(text: string, size: number): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c > 0x2e80) w += size;
    else if (ch === ' ') w += size * 0.34;
    else if (ch === '.' || ch === ',' || ch === ':' || ch === '/' || ch === '%') w += size * 0.34;
    // 箭头在 UI 字体里接近全角（≈1em），按 0.62em 估算会让末字溢出圆角胶囊。
    else if (ch === '→') w += size;
    else if (ch === '×' || ch === '+') w += size * 0.62;
    else if (ch === '·') w += size * 0.4;
    else if (ch === '¥' || ch === '▲') w += size * 0.78;
    else if (c >= 65 && c <= 90) w += size * 0.68;
    else w += size * 0.58;
  }
  return w;
}

export interface ChipOpts {
  h?: number;
  size?: number;
  fill?: string;
  stroke?: string;
  color?: string;
  weight?: number;
  bold?: boolean;
  icon?: IconName;
}

/** 画一个圆角数值胶囊，返回占用宽度。 */
export function drawChip(ctx: Ctx, text: string, x: number, y: number, opts: ChipOpts = {}): number {
  const h = opts.h ?? 46;
  const size = opts.size ?? 26;
  const iconW = opts.icon ? size + 10 : 0;
  const tw = textW(text, size);
  const w = Math.ceil(tw + iconW + size * 0.86);
  drawRoundRect(ctx, x, y, w, h, {
    radius: h / 2,
    fill: opts.fill ?? 'rgba(10,28,48,0.86)',
    stroke: opts.stroke ?? 'rgba(100,170,220,0.32)',
    lw: 1.8,
  });
  const cy = y + h / 2 + 1;
  if (opts.icon) drawIcon(ctx, opts.icon, x + size * 0.62 + 4, y + h / 2, size + 2, opts.color ?? '#BFE6FF', 2.5);
  drawText(ctx, text, x + size * 0.43 + iconW, cy, {
    size, weight: opts.weight ?? (opts.bold ? 800 : 700), color: opts.color ?? '#D6EEFF', baseline: 'middle',
  });
  return w;
}

export interface MiniTabItem {
  id: string;
  label: string;
  icon?: IconName;
  locked?: boolean;
}

/** 紧凑子页签（高度 72）。锁态只显示图标+锁点，点击给出解锁条件提示。 */
export function drawMiniTabs(
  ctx: Ctx,
  ui: Ui,
  x: number,
  y: number,
  w: number,
  items: MiniTabItem[],
  activeId: string,
  onSelect: (id: string) => void,
  onLocked?: (id: string) => void,
): number {
  const h = 72;
  drawRoundRect(ctx, x, y, w, h, { radius: 24, fill: 'rgba(8,20,36,0.9)', stroke: 'rgba(60,100,140,0.55)', lw: 2 });
  const gap = 6;
  const cw = (w - 10 - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const bx = x + 5 + i * (cw + gap);
    const by = y + 5;
    const active = it.id === activeId && !it.locked;
    const pressed = ui.host.pressedId === `sub:${it.id}`;
    if (active) {
      const g = ctx.createLinearGradient(bx, by, bx, by + 62);
      g.addColorStop(0, '#FFD36E');
      g.addColorStop(1, '#E7A437');
      drawRoundRect(ctx, bx, by, cw, 62, { radius: 19, fill: g, shadowColor: 'rgba(242,184,75,0.28)', shadowBlur: 14, shadowY: 4 });
    } else if (pressed && !it.locked) {
      drawRoundRect(ctx, bx, by, cw, 62, { radius: 19, fill: 'rgba(71,209,255,0.12)' });
    }
    const color = active ? '#0A1626' : it.locked ? '#526C88' : '#B8D2E8';
    const label = it.label;
    const sz = Math.min(28, Math.max(22, (cw - 58) / Math.max(2.2, textW(label, 1))));
    const iconW = it.icon ? 36 : 0;
    const total = iconW + (it.icon ? 8 : 0) + textW(label, sz);
    const start = bx + (cw - total) / 2;
    if (it.icon) drawIcon(ctx, it.icon, start + 16, by + 32, 32, it.locked ? '#526C88' : active ? '#0A1626' : COLORS.cyan, 2.7);
    drawText(ctx, label, start + iconW + (it.icon ? 8 : 0), by + 33, { size: sz, weight: active ? 800 : 700, color, baseline: 'middle' });
    if (it.locked) drawIcon(ctx, 'lock', bx + cw - 24, by + 18, 22, '#6D89A6', 2.6);
    ui.hit(`sub:${it.id}`, bx, by, cw, 62, () => {
      if (it.locked) onLocked?.(it.id);
      else onSelect(it.id);
    }, 'subtab');
  });
  return y + h;
}

const BATCH_LIST: BatchCount[] = [1, 5, 10, 'max'];

/** 批量倍率切换条。 */
export function drawBatchPills(
  ctx: Ctx,
  ui: Ui,
  x: number,
  y: number,
  active: BatchCount,
  onSelect: (b: BatchCount) => void,
  width = 4 * 112 + 3 * 10,
): number {
  const n = BATCH_LIST.length;
  const gap = 10;
  const bw = (width - gap * (n - 1)) / n;
  const bh = 58;
  BATCH_LIST.forEach((b, i) => {
    const on = active === b;
    const bx = x + i * (bw + gap);
    const pressed = ui.host.pressedId === `batch:${b}`;
    drawRoundRect(ctx, bx, y + (pressed ? 2 : 0), bw, bh, {
      radius: 18,
      fill: on ? hexA(COLORS.amberBright, 0.92) : 'rgba(14,36,60,0.9)',
      stroke: on ? '#FFE9B0' : 'rgba(110,180,225,0.35)',
      lw: 2,
      shadowColor: on ? hexA(COLORS.amberBright, 0.32) : undefined,
      shadowBlur: on ? 12 : 0,
      shadowY: on ? 2 : 0,
    });
    drawText(ctx, b === 'max' ? 'MAX' : `×${b}`, bx + bw / 2, y + bh / 2 + (pressed ? 2 : 0) + 1, {
      size: 27, weight: 800, color: on ? '#1A1206' : '#BFE0F5', align: 'center', baseline: 'middle',
    });
    ui.hit(`batch:${b}`, bx, y, bw, bh, () => onSelect(b), 'batch');
  });
  return y + bh;
}

/** 统一卡片底板。 */
export function cardBg(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { color?: string; active?: boolean; dim?: boolean; radius?: number } = {},
): void {
  const col = opts.color ?? COLORS.cyan;
  const r = opts.radius ?? 28;
  if (opts.dim) {
    drawRoundRect(ctx, x, y, w, h, { radius: r, fill: 'rgba(10,22,38,0.72)', stroke: 'rgba(80,110,140,0.3)', lw: 2 });
    return;
  }
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, opts.active ? hexA(col, 0.2) : 'rgba(15,36,60,0.94)');
  g.addColorStop(1, opts.active ? 'rgba(11,30,52,0.97)' : 'rgba(8,21,38,0.96)');
  drawRoundRect(ctx, x, y, w, h, {
    radius: r,
    fill: g,
    stroke: opts.active ? hexA(col, 0.8) : hexA(col, 0.26),
    lw: opts.active ? 2.6 : 2,
    shadowColor: opts.active ? hexA(col, 0.2) : 'rgba(0,0,0,0.3)',
    shadowBlur: opts.active ? 18 : 10,
    shadowY: 5,
  });
}

/** 左侧圆角图标徽章。 */
export function iconTile(ctx: Ctx, cx: number, cy: number, r: number, icon: IconName, color: string, dim = false): void {
  drawRoundRect(ctx, cx - r, cy - r, r * 2, r * 2, {
    radius: r * 0.62,
    fill: dim ? 'rgba(10,22,38,0.8)' : 'rgba(8,24,42,0.92)',
    stroke: hexA(color, dim ? 0.3 : 0.62),
    lw: 2.2,
  });
  drawIcon(ctx, icon, cx, cy, r * 1.18, dim ? hexA(color, 0.5) : color, 2.7);
}

/** 紧凑小标题。 */
export function sectionTitle(ctx: Ctx, text: string, x: number, y: number, color = '#8FB4D4'): number {
  drawRoundRect(ctx, x, y + 4, 6, 28, { radius: 3, fill: color });
  drawText(ctx, text, x + 18, y + 19, { size: 27, weight: 800, color, baseline: 'middle' });
  return y + 46;
}

/** 顶部信息胶囊行：自动换行。返回底部 y。 */
export function chipFlow(
  ctx: Ctx,
  chips: Array<{ text: string; color?: string; icon?: IconName; fill?: string; stroke?: string }>,
  x: number,
  y: number,
  maxW: number,
  opts: { h?: number; size?: number; gapX?: number; gapY?: number } = {},
): number {
  const h = opts.h ?? 44;
  const size = opts.size ?? 25;
  const gx = opts.gapX ?? 10;
  const gy = opts.gapY ?? 8;
  let cx = x;
  let cy = y;
  for (const c of chips) {
    const iconW = c.icon ? size + 10 : 0;
    const w = Math.ceil(textW(c.text, size) + iconW + size * 0.86);
    if (cx > x && cx + w > x + maxW) { cx = x; cy += h + gy; }
    drawChip(ctx, c.text, cx, cy, { h, size, icon: c.icon, color: c.color, fill: c.fill, stroke: c.stroke });
    cx += w + gx;
  }
  return cy + h;
}

export function money(n: number): string {
  return `¥${formatCompact(Math.max(0, Math.ceil(n)))}`;
}
