import { COLORS, FONT_MONO, FONT_UI } from '../config/theme';

export type Ctx = CanvasRenderingContext2D;

export function font(size: number, weight: number | string = 500, mono = false): string {
  return `${weight} ${size}px ${mono ? FONT_MONO : FONT_UI}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function invLerp(a: number, b: number, v: number): number {
  if (b === a) return 0;
  return clamp((v - a) / (b - a), 0, 1);
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export function easeInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

export function hexA(hex: string, alpha: number): string {
  if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function traceRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

export interface FillOptions {
  fill?: string | CanvasGradient | null;
  stroke?: string | null;
  lw?: number;
  radius?: number;
  dash?: number[];
  shadowColor?: string;
  shadowBlur?: number;
  shadowY?: number;
}

export function drawRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, opts: FillOptions = {}): void {
  const r = opts.radius ?? 18;
  ctx.save();
  traceRoundRect(ctx, x, y, w, h, r);
  if (opts.shadowColor) {
    ctx.shadowColor = opts.shadowColor;
    ctx.shadowBlur = opts.shadowBlur ?? 18;
    ctx.shadowOffsetY = opts.shadowY ?? 8;
  }
  if (opts.fill) {
    ctx.fillStyle = opts.fill;
    ctx.fill();
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  if (opts.stroke) {
    ctx.strokeStyle = opts.stroke;
    ctx.lineWidth = opts.lw ?? 2;
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawLine(
  ctx: Ctx,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lw = 2,
  dash?: number[],
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function drawCircle(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  fill?: string | CanvasGradient | null,
  stroke?: string | null,
  lw = 2,
): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2);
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

export function drawArc(
  ctx: Ctx,
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  color: string,
  lw = 2,
  dash?: number[],
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1);
  ctx.stroke();
  ctx.restore();
}

export interface TextOptions {
  size?: number;
  weight?: number | string;
  color?: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  mono?: boolean;
  maxWidth?: number;
  /** 测量后自动缩小字号至 minSize，仍超宽则截断加省略号。 */
  minSize?: number;
  letterSpacing?: number;
  alpha?: number;
}

export function measureText(ctx: Ctx, text: string, size: number, weight: number | string = 500, mono = false): number {
  ctx.save();
  ctx.font = font(size, weight, mono);
  const w = ctx.measureText(text).width;
  ctx.restore();
  return w;
}

/** 精确测量并在必要时缩小字号，最后才做省略号截断。返回实际字号与文本。 */
export function fitText(
  ctx: Ctx,
  text: string,
  maxWidth: number,
  size: number,
  weight: number | string = 500,
  mono = false,
  minSize = Math.max(14, Math.round(size * 0.72)),
): { text: string; size: number; width: number } {
  ctx.save();
  let s = size;
  ctx.font = font(s, weight, mono);
  let w = ctx.measureText(text).width;
  while (w > maxWidth && s > minSize) {
    s -= 1;
    ctx.font = font(s, weight, mono);
    w = ctx.measureText(text).width;
  }
  let out = text;
  if (w > maxWidth) {
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const cand = text.slice(0, mid) + '…';
      ctx.font = font(s, weight, mono);
      if (ctx.measureText(cand).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    out = text.slice(0, lo) + '…';
    ctx.font = font(s, weight, mono);
    w = ctx.measureText(out).width;
  }
  ctx.restore();
  return { text: out, size: s, width: w };
}

export function drawText(ctx: Ctx, text: string, x: number, y: number, opts: TextOptions = {}): number {
  const size = opts.size ?? 28;
  const weight = opts.weight ?? 500;
  const mono = opts.mono ?? false;
  ctx.save();
  ctx.textBaseline = opts.baseline ?? 'middle';
  ctx.textAlign = opts.align ?? 'left';
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  let out = text;
  let fs = size;
  if (opts.maxWidth !== undefined && opts.maxWidth > 0) {
    const fit = fitText(ctx, text, opts.maxWidth, size, weight, mono, opts.minSize);
    out = fit.text;
    fs = fit.size;
  }
  ctx.font = font(fs, weight, mono);
  ctx.fillStyle = opts.color ?? COLORS.text;
  if (opts.letterSpacing && 'letterSpacing' in ctx) {
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${opts.letterSpacing}px`;
  }
  ctx.fillText(out, x, y);
  ctx.restore();
  return fs;
}

/** 按像素宽度换行，返回每行文本（保证不超过 maxLines，最后一行自动加省略号）。 */
export function wrapText(
  ctx: Ctx,
  text: string,
  maxWidth: number,
  size: number,
  weight: number | string = 500,
  maxLines = 3,
  mono = false,
): string[] {
  ctx.save();
  ctx.font = font(size, weight, mono);
  const lines: string[] = [];
  let cur = '';
  for (const ch of text) {
    if (ch === '\n') {
      lines.push(cur);
      cur = '';
      continue;
    }
    const test = cur + ch;
    if (ctx.measureText(test).width > maxWidth && cur.length > 0) {
      lines.push(cur);
      cur = ch;
    } else {
      cur = test;
    }
  }
  if (cur.length > 0) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = last + '…';
    ctx.restore();
    return kept;
  }
  ctx.restore();
  return lines;
}

export function drawWrappedText(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: TextOptions & { lineHeight?: number; maxLines?: number } = {},
): number {
  const size = opts.size ?? 26;
  const lines = wrapText(ctx, text, maxWidth, size, opts.weight ?? 500, opts.maxLines ?? 3, opts.mono);
  const lh = opts.lineHeight ?? Math.round(size * 1.42);
  lines.forEach((ln, i) => {
    drawText(ctx, ln, x, y + i * lh, { ...opts, maxWidth: undefined, alpha: opts.alpha });
  });
  return lines.length * lh;
}

/** 蓝图风格斜切角面板路径（工程图面板）。 */
export function traceChamferRect(ctx: Ctx, x: number, y: number, w: number, h: number, c = 18): void {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function drawCornerMarks(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  color: string,
  lw = 2.5,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'square';
  ctx.beginPath();
  // 左上
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  // 右上
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  // 右下
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  // 左下
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
  ctx.restore();
}

export function drawCrosshair(ctx: Ctx, x: number, y: number, r: number, color: string, lw = 2): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.moveTo(x - r * 1.5, y);
  ctx.lineTo(x + r * 1.5, y);
  ctx.moveTo(x, y - r * 1.5);
  ctx.lineTo(x, y + r * 1.5);
  ctx.stroke();
  ctx.restore();
}

export function dashLine(
  ctx: Ctx,
  pts: Array<[number, number]>,
  color: string,
  lw = 2,
  dash: number[] = [10, 8],
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

export function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e5) return `${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(2)}K`;
  return Math.floor(n).toLocaleString('en-US');
}

/** 计算多边形包围盒内按高度比例定位的左侧轮廓（可选通用工具）。 */
export function polyProject(points: Array<[number, number]>, x: number, y: number, scale = 1): Array<[number, number]> {
  return points.map(([px, py]) => [x + px * scale, y + py * scale]);
}
