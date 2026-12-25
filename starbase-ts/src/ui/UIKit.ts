import type { GameSimulation } from '../core/GameSimulation';
import type { GameState } from '../core/types';
import type { DerivedStats } from '../core/formulas';
import type { IPlatform, SafeAreaInfo } from '../platform/IPlatform';
import { COLORS } from '../config/theme';
import { drawRoundRect, drawText, drawLine, hexA, fitText, formatCompact, type Ctx } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';

export type TabId = 'home' | 'hangar' | 'missions' | 'orbit' | 'supplies';
export type ModalKind = 'settings' | 'offline' | 'prestige' | 'about' | null;

export interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  onClick?: () => void;
  kind?: string;
}

export type BatchCount = 1 | 5 | 10 | 'max';

export interface UiHost {
  sim: GameSimulation;
  /** 平台能力（激励视频等），供各页面直接调用。 */
  platform: IPlatform;
  batch: BatchCount;
  setBatch(batch: BatchCount): void;
  state: GameState;
  stats: DerivedStats;
  time: number;
  now: number;
  hits: HitRegion[];
  pressedId: string | null;
  safe: SafeAreaInfo;
  safeTop: number;
  safeBottom: number;
  toast(text: string, color?: string): void;
  sfx(name: string): void;
  haptic(level: 'light' | 'medium' | 'heavy'): void;
  saveSoon(): void;
  switchTab(tab: TabId, sub?: string): void;
  setSubtab(tab: TabId, sub: string): void;
  subOf(tab: TabId): string;
  openModal(kind: ModalKind): void;
  closeModal(): void;
  settings: { bgm: boolean; sfx: boolean; haptics: boolean; ftue: boolean };
  setSetting(key: 'bgm' | 'sfx' | 'haptics' | 'ftue', v: boolean): void;
  startChallenge(kind: 'flight' | 'landing'): void;
  requestPrestige(): void;
}

export interface ButtonSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub?: string;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost' | 'success' | 'danger';
  disabled?: boolean;
  labelSize?: number;
  subSize?: number;
  onClick?: () => void;
  kind?: string;
  pulse?: number;
}

export function compact(n: number): string {
  return formatCompact(Math.max(0, Math.floor(n)));
}

export function priceText(cost: { cash?: number; science?: number; rep?: number }): string {
  const parts: string[] = [];
  if (cost.cash && cost.cash > 0) parts.push(`¥${compact(cost.cash)}`);
  if (cost.science && cost.science > 0) parts.push(`科研 ${compact(cost.science)}`);
  if (cost.rep && cost.rep > 0) parts.push(`声誉 ${compact(cost.rep)}`);
  return parts.join(' · ') || '免费';
}

export function drawPanel(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { radius?: number; accent?: string; glow?: boolean; fill?: string | CanvasGradient; stroke?: string } = {},
): void {
  const r = opts.radius ?? 26;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#10253F');
  g.addColorStop(0.55, '#0C1C31');
  g.addColorStop(1, '#0A172A');
  drawRoundRect(ctx, x, y, w, h, {
    radius: r,
    fill: opts.fill ?? g,
    stroke: opts.stroke ?? hexA(COLORS.cyan, 0.24),
    lw: 2,
    shadowColor: opts.glow ? hexA(opts.accent ?? COLORS.cyan, 0.22) : 'rgba(0,0,0,0.35)',
    shadowBlur: opts.glow ? 26 : 16,
    shadowY: 10,
  });
  // 顶部内侧高光细线
  drawLine(ctx, x + r, y + 1.5, x + w - r, y + 1.5, 'rgba(255,255,255,0.07)', 1.5);
  if (opts.accent) {
    drawRoundRect(ctx, x + 14, y + 16, 6, Math.max(20, h - 32), {
      radius: 3,
      fill: opts.accent,
      shadowColor: hexA(opts.accent, 0.55),
      shadowBlur: 12,
      shadowY: 0,
    });
  }
}

export function drawBar(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  color: string,
  bg = 'rgba(8,18,32,0.9)',
): void {
  drawRoundRect(ctx, x, y, w, h, { radius: h / 2, fill: bg, stroke: hexA(COLORS.cyan, 0.14), lw: 1.5 });
  const rw = Math.max(0, Math.min(1, ratio)) * (w - 4);
  if (rw > 1) {
    const g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, hexA(color, 0.78));
    g.addColorStop(1, color);
    drawRoundRect(ctx, x + 2, y + 2, rw, h - 4, { radius: (h - 4) / 2, fill: g });
  }
}

export function drawTag(
  ctx: Ctx,
  x: number,
  y: number,
  text: string,
  color: string,
  opts: { size?: number; align?: 'left' | 'center' | 'right'; fill?: string; padX?: number; h?: number } = {},
): number {
  const size = opts.size ?? 22;
  const h = opts.h ?? Math.round(size * 1.62);
  const padX = opts.padX ?? 16;
  const measure = fitText(ctx, text, 480, size, 700);
  const w = Math.ceil(measure.width + padX * 2);
  let px = x;
  if (opts.align === 'center') px = x - w / 2;
  else if (opts.align === 'right') px = x - w;
  drawRoundRect(ctx, px, y, w, h, {
    radius: h / 2,
    fill: opts.fill ?? hexA(color, 0.14),
    stroke: hexA(color, 0.58),
    lw: 1.8,
  });
  drawText(ctx, text, px + w / 2, y + h / 2 + 1, { size, weight: 700, color, align: 'center', baseline: 'middle' });
  return w;
}

export function drawIconBadge(
  ctx: Ctx,
  cx: number,
  cy: number,
  r: number,
  icon: IconName,
  color: string,
  opts: { fill?: string; glow?: boolean; iconScale?: number } = {},
): void {
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
  g.addColorStop(0, hexA(color, 0.24));
  g.addColorStop(0.7, hexA(color, 0.09));
  g.addColorStop(1, hexA(color, 0.04));
  drawRoundRect(ctx, cx - r, cy - r, r * 2, r * 2, {
    radius: r * 0.32,
    fill: opts.fill ?? '#0C2238',
    stroke: hexA(color, 0.56),
    lw: 2.2,
    shadowColor: opts.glow ? hexA(color, 0.28) : undefined,
    shadowBlur: 18,
    shadowY: 4,
  });
  ctx.save();
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  drawIcon(ctx, icon, cx, cy, r * (opts.iconScale ?? 1.18), color, 2.6);
}

export class Ui {
  readonly ctx: Ctx;
  readonly host: UiHost;
  readonly w: number;
  readonly h: number;

  constructor(ctx: Ctx, host: UiHost, w: number, h: number, time: number) {
    this.ctx = ctx;
    this.host = host;
    this.w = w;
    this.h = h;
    this.time = time;
  }

  time: number;

  hit(id: string, x: number, y: number, w: number, h: number, onClick?: () => void, kind = 'button'): void {
    // 只注册视口内可见部分，避免滚动列表中的隐藏按钮被误点
    const top = this.clipTop > 0 ? this.clipTop : 0;
    const bottom = this.clipBottom > 0 ? this.clipBottom : this.h;
    const y1 = Math.max(y, top);
    const y2 = Math.min(y + h, bottom);
    if (y2 - y1 < 12) return;
    if (x + w < 0 || x > this.w) return;
    this.host.hits.push({ id, x, y: y1, w, h: y2 - y1, onClick, kind });
  }

  clipTop = 0;
  clipBottom = 0;

  panel(x: number, y: number, w: number, h: number, opts?: Parameters<typeof drawPanel>[5]): void {
    drawPanel(this.ctx, x, y, w, h, opts);
  }

  button(spec: ButtonSpec): void {
    const c = this.ctx;
    const { x, y, w, h } = spec;
    const variant = spec.variant ?? 'secondary';
    const disabled = Boolean(spec.disabled);
    const pressed = !disabled && this.host.pressedId === spec.id;
    const oy = pressed ? 3 : 0;
    const r = Math.min(24, h * 0.28);
    let fill: string | CanvasGradient;
    let stroke: string;
    let lw = 2.2;
    let labelColor: string;
    let subColor: string;
    let iconColor: string;
    if (disabled) {
      fill = '#122338';
      stroke = '#27415C';
      labelColor = '#7A9AB8';
      subColor = '#7A9AB8';
      iconColor = '#7A9AB8';
    } else if (variant === 'primary') {
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, pressed ? '#E5A93A' : '#FFD36E');
      g.addColorStop(0.5, pressed ? '#D99E34' : '#F2B84B');
      g.addColorStop(1, pressed ? '#C18728' : '#DB9B32');
      fill = g;
      stroke = '#FFE3A1';
      lw = 2.5;
      labelColor = '#0A1626';
      subColor = 'rgba(10,22,38,0.78)';
      iconColor = '#0A1626';
    } else if (variant === 'success') {
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, pressed ? '#1B7658' : '#22936C');
      g.addColorStop(1, pressed ? '#155E46' : '#17694F');
      fill = g;
      stroke = hexA(COLORS.green, 0.85);
      labelColor = '#F0FFF8';
      subColor = '#B6F5D8';
      iconColor = COLORS.green;
    } else if (variant === 'ghost') {
      fill = pressed ? 'rgba(23,48,78,0.9)' : 'rgba(13,32,54,0.82)';
      stroke = '#27415C';
      labelColor = '#C5DCF2';
      subColor = '#8FAECB';
      iconColor = COLORS.cyan;
    } else if (variant === 'danger') {
      fill = pressed ? '#4A2433' : '#3A1E2B';
      stroke = hexA(COLORS.red, 0.75);
      labelColor = '#FFE6E6';
      subColor = '#F4B8BE';
      iconColor = COLORS.red;
    } else {
      const g = c.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, pressed ? '#18405F' : '#1A4769');
      g.addColorStop(1, pressed ? '#102B45' : '#113654');
      fill = g;
      stroke = hexA(COLORS.cyan, 0.72);
      labelColor = '#E9F8FF';
      subColor = '#A4D8EE';
      iconColor = COLORS.cyan;
    }
    drawRoundRect(c, x, y + oy, w, h, {
      radius: r,
      fill,
      stroke,
      lw,
      shadowColor: disabled ? undefined : variant === 'primary' ? 'rgba(242,184,75,0.28)' : 'rgba(0,0,0,0.36)',
      shadowBlur: variant === 'primary' ? 20 : 10,
      shadowY: pressed ? 2 : 5,
    });
    if (spec.pulse && spec.pulse > 0 && !disabled) {
      const a = 0.35 + 0.35 * Math.sin(this.time * 4.2);
      drawRoundRect(c, x - 3, y + oy - 3, w + 6, h + 6, {
        radius: r + 3,
        stroke: hexA(variant === 'primary' ? COLORS.amberBright : COLORS.cyan, a * spec.pulse),
        lw: 3,
      });
    }
    const hasSub = Boolean(spec.sub);
    const iconSize = Math.min(46, h * 0.5);
    const labelSize = spec.labelSize ?? Math.min(36, h * (hasSub ? 0.32 : 0.42));
    const subSize = spec.subSize ?? Math.min(24, h * 0.21);
    if (spec.icon) {
      const ix = x + Math.min(46, h * 0.4);
      drawIcon(c, spec.icon, ix, y + oy + h / 2, iconSize, iconColor, 2.6);
    }
    const tx = x + w / 2 + (spec.icon ? 14 : 0);
    const maxW = w - (spec.icon ? 88 : 32);
    if (hasSub) {
      drawText(c, spec.label, tx, y + oy + h * 0.36, {
        size: labelSize, weight: 800, color: labelColor, align: 'center', maxWidth: maxW, minSize: Math.max(20, labelSize - 6),
      });
      drawText(c, spec.sub as string, tx, y + oy + h * 0.71, {
        size: subSize, weight: 600, color: subColor, align: 'center', maxWidth: maxW, minSize: 16, mono: false,
      });
    } else {
      drawText(c, spec.label, tx, y + oy + h / 2 + 1, {
        size: labelSize, weight: 800, color: labelColor, align: 'center', maxWidth: maxW, minSize: Math.max(19, labelSize - 7),
      });
    }
    if (!disabled) {
      this.hit(spec.id, x, y, w, h, spec.onClick, spec.kind ?? 'button');
    }
  }

  toastColorText(text: string, x: number, y: number, opts: { size?: number; color?: string; align?: CanvasTextAlign; weight?: number; mono?: boolean } = {}): void {
    drawText(this.ctx, text, x, y, opts);
  }
}

export function drawToastColor(ctx: Ctx, text: string): void {
  void ctx;
  void text;
}
