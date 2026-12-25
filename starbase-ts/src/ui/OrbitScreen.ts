import { EXPEDITIONS, EXPEDITION_ORDER, SKINS } from '../config/expeditions';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { COLORS } from '../config/theme';
import { prestigeEligible, prestigeGain } from '../core/formulas';
import { OFFLINE_MAX_CAP_HOURS } from '../core/offline';
import type { ExpeditionId, StationModuleId } from '../core/types';
import { drawText, drawRoundRect, hexA, formatCompact, type Ctx } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import type { Ui, UiHost } from './UIKit';
import { drawChip, drawMiniTabs, cardBg, iconTile, sectionTitle, chipFlow, money, textW, drawBatchPills } from './Widgets';

const MODULE_ICON: Record<StationModuleId, IconName> = {
  core: 'core', solar: 'solar', lab: 'lab', refuel: 'refuel', obs: 'obs', ttcd: 'ttcd',
};

const PASSIVE_SHORT: Record<string, string> = {
  allRevenue: '全港收益', scienceGain: '科研产出', repGain: '声誉获取', stationIncome: '空间站收益', offlineCapHours: '离线上限',
};

function passiveLabel(bonus: { key: string; value: number }, capNow = 0): string {
  if (bonus.key === 'offlineCapHours') {
    // R3：离线上限有 12h 硬上限，封顶后不再显示「+Xh」以免误导。
    if (capNow >= OFFLINE_MAX_CAP_HOURS) return `${PASSIVE_SHORT[bonus.key]} 封顶 ${capNow}h`;
    return `${PASSIVE_SHORT[bonus.key]} +${bonus.value}h`;
  }
  return `${PASSIVE_SHORT[bonus.key]} +${Math.round(bonus.value * 100)}%`;
}

function expIcon(id: ExpeditionId): IconName {
  switch (id) {
    case 'leo_constellation': return 'satellite';
    case 'geo_relay': return 'radar';
    case 'lunar_base': return 'rocket';
    case 'mars_outpost': return 'obs';
    default: return 'orbit';
  }
}

/** 蓝图轨道视窗高度。 */
const BLUEPRINT_H = 250;

/** 舱段节点在轨道环上的基准角度（度），均分一圈。 */
const NODE_ANGLES = [-90, -30, 30, 90, 150, 210];

interface BlueprintNode {
  id: StationModuleId;
  name: string;
  icon: IconName;
  built: boolean;
}

interface ValueChip {
  text: string;
  color?: string;
  icon?: IconName;
}

interface ChipRow {
  chips: Array<{ text: string; color?: string; icon?: IconName; w: number }>;
}

interface ChipLayout {
  size: number;
  rows: ChipRow[];
  h: number;
}

/** 确定性伪随机：同一 seed 恒定输出 [0,1)，星点不会逐帧抖动。 */
function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** 胶囊宽度估算（与 textW 口径一致）。 */
function chipWidth(text: string, size: number, hasIcon: boolean): number {
  return Math.ceil(textW(text, size) + (hasIcon ? size + 10 : 0) + size * 0.86);
}

/**
 * 计算胶囊排布：优先整行放下（字号自适应收缩），放不下再换行。
 * 返回每行内容与总高度，供绘制前先确定卡片高度。
 */
function layoutChips(chips: ValueChip[], maxW: number, opts: {
  size?: number; minSize?: number; gapX?: number; gapY?: number; h?: number;
} = {}): ChipLayout {
  const size = opts.size ?? 23;
  const minSize = opts.minSize ?? 15;
  const gapX = opts.gapX ?? 8;
  const gapY = opts.gapY ?? 6;
  const h = opts.h ?? 40;
  if (!chips.length) return { size, rows: [], h: 0 };
  const widths = (s: number): number[] => chips.map((c) => chipWidth(c.text, s, Boolean(c.icon)));
  const sum = (ws: number[]): number => ws.reduce((a, b) => a + b, 0) + gapX * (chips.length - 1);
  // 只在 [size-4, size] 内缩字保单行；仍放不下则换行，避免小到看不清
  const fitMin = Math.max(minSize, size - 4);
  let s = size;
  let ws = widths(s);
  while (sum(ws) > maxW && s > fitMin) {
    s -= 1;
    ws = widths(s);
  }
  if (sum(ws) <= maxW) {
    return { size: s, rows: [{ chips: chips.map((c, i) => ({ ...c, w: ws[i] })) }], h };
  }
  // 单行放不下：回到可读字号并允许换行
  s = fitMin;
  ws = widths(s);
  const rows: ChipRow[] = [];
  let cur: ChipRow['chips'] = [];
  let curW = 0;
  chips.forEach((c, i) => {
    const w = ws[i];
    if (cur.length && curW + gapX + w > maxW) {
      rows.push({ chips: cur });
      cur = [];
      curW = 0;
    }
    cur.push({ ...c, w });
    curW += (cur.length > 1 ? gapX : 0) + w;
  });
  if (cur.length) rows.push({ chips: cur });
  return { size: s, rows, h: rows.length * h + (rows.length - 1) * gapY };
}

/** 数值胶囊：宽度受限时自动收缩字号，文字用 maxWidth/minSize 兜底不越界。 */
function valueChip(ctx: Ctx, text: string, x: number, y: number, maxW: number, opts: {
  h?: number; size?: number; minSize?: number; color?: string; fill?: string; stroke?: string; icon?: IconName;
} = {}): number {
  const h = opts.h ?? 40;
  const minSize = opts.minSize ?? 13;
  const base = opts.size ?? 23;
  let size = base;
  let w = chipWidth(text, size, Boolean(opts.icon));
  while (w > maxW && size > minSize) {
    size -= 1;
    w = chipWidth(text, size, Boolean(opts.icon));
  }
  w = Math.max(24, Math.min(w, maxW));
  drawRoundRect(ctx, x, y, w, h, {
    radius: h / 2,
    fill: opts.fill ?? 'rgba(10,28,48,0.86)',
    stroke: opts.stroke ?? 'rgba(100,170,220,0.32)',
    lw: 1.8,
  });
  const cy = y + h / 2 + 1;
  if (opts.icon) drawIcon(ctx, opts.icon, x + size * 0.62 + 4, y + h / 2, size + 2, opts.color ?? '#BFE6FF', 2.5);
  const tx = x + size * 0.43 + (opts.icon ? size + 10 : 0);
  drawText(ctx, text, tx, cy, {
    size, weight: 800, color: opts.color ?? '#D6EEFF', baseline: 'middle',
    maxWidth: Math.max(18, w - (tx - x) - size * 0.43), minSize,
  });
  return w;
}

/** 按 layoutChips 的结果逐行绘制胶囊。 */
function drawChipRows(ctx: Ctx, layout: ChipLayout, x: number, y: number, maxW: number, opts: {
  h?: number; gapX?: number; gapY?: number;
} = {}): void {
  const h = opts.h ?? 40;
  const gapX = opts.gapX ?? 8;
  const gapY = opts.gapY ?? 6;
  let ry = y;
  layout.rows.forEach((row) => {
    let cx = x;
    row.chips.forEach((c) => {
      const remain = x + maxW - cx;
      if (remain < 34) return;
      const w = Math.min(c.w, remain);
      valueChip(ctx, c.text, cx, ry, w, { h, size: layout.size, minSize: 13, color: c.color, icon: c.icon });
      cx += w + gapX;
    });
    ry += h + gapY;
  });
}

/**
 * 空间站顶部 2D 蓝图轨道视窗：深空背景 + 自转地球弧 + 轨道蓝图环 +
 * 6 个舱段节点（未建为虚线蓝图 / 已建为发光实线）+ 环绕卫星 + CAD 角标。
 */
function drawOrbitViewport(ctx: Ctx, time: number, x: number, y: number, w: number, h: number, nodes: BlueprintNode[]): void {
  const cx = x + w * 0.5;
  ctx.save();
  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, '#061426');
  bg.addColorStop(0.52, '#08192C');
  bg.addColorStop(1, '#040E1C');
  drawRoundRect(ctx, x, y, w, h, { radius: 22, fill: bg, stroke: 'rgba(90,160,210,0.34)', lw: 2 });
  ctx.beginPath();
  ctx.rect(x + 2, y + 2, w - 4, h - 4);
  ctx.clip();

  // 深空星云
  const neb = ctx.createRadialGradient(cx, y + h * 0.3, 8, cx, y + h * 0.55, Math.max(w, h) * 0.9);
  neb.addColorStop(0, 'rgba(30,72,118,0.5)');
  neb.addColorStop(0.5, 'rgba(11,30,52,0.32)');
  neb.addColorStop(1, 'rgba(3,9,20,0)');
  ctx.fillStyle = neb;
  ctx.fillRect(x, y, w, h);

  // 星点（确定性伪随机）
  for (let i = 0; i < 46; i++) {
    const sx = x + 6 + hash01(i * 3.1 + 1) * (w - 12);
    const sy = y + 6 + hash01(i * 7.7 + 2) * (h - 12);
    const r = 0.5 + hash01(i * 5.3 + 3) * 1.15;
    ctx.fillStyle = `rgba(214,240,255,${(0.16 + hash01(i * 2.9 + 4) * 0.5).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 蓝图细网格
  ctx.strokeStyle = 'rgba(71,209,255,0.055)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = x + 16; gx < x + w; gx += 24) { ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); }
  for (let gy = y + 22; gy < y + h; gy += 22) { ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); }
  ctx.stroke();

  // 地球：大圆弧自视窗底部升起
  const R = h * 1.15;
  const earthTop = y + h * 0.6;
  const ex = cx;
  const ey = earthTop + R;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ex, ey, R, 0, Math.PI * 2);
  ctx.clip();
  const eg = ctx.createRadialGradient(ex - R * 0.34, earthTop + R * 0.2, R * 0.05, ex, ey, R * 1.05);
  eg.addColorStop(0, '#3E97BE');
  eg.addColorStop(0.38, '#1C5680');
  eg.addColorStop(0.74, '#0E3252');
  eg.addColorStop(1, '#06182C');
  ctx.fillStyle = eg;
  ctx.fillRect(ex - R, ey - R, R * 2, R * 2);
  // 经纬网 + 晨昏阴影随相位自转
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(time * 0.045);
  ctx.strokeStyle = 'rgba(172,232,255,0.15)';
  ctx.lineWidth = 1.1;
  for (let i = -3; i <= 3; i++) {
    const k = Math.abs(i / 3);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(1.5, k * R * 0.9), R * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = -2; i <= 2; i++) {
    const b = R * 0.94 * Math.cos((i / 3) * Math.PI * 0.5);
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 0.94, Math.max(1.5, b), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  const shade = ctx.createLinearGradient(-R * 0.5, 0, R * 0.85, 0);
  shade.addColorStop(0, 'rgba(2,10,22,0)');
  shade.addColorStop(1, 'rgba(2,10,22,0.55)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.ellipse(R * 0.25, 0, R * 0.78, R * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
  // 大气辉光
  ctx.save();
  ctx.strokeStyle = 'rgba(120,225,255,0.55)';
  ctx.lineWidth = 2.2;
  ctx.shadowColor = 'rgba(90,210,255,0.85)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(ex, ey, R + 1.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(150,240,255,0.22)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(ex, ey, R + 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 轨道蓝图环 + 刻度
  const ocx = cx;
  const ocy = y + h * 0.46;
  const orx = Math.min(w * 0.4, 320);
  const ory = h * 0.32;
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = 'rgba(120,200,255,0.42)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(ocx, ocy, orx, ory, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(140,210,255,0.26)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const len = i % 9 === 0 ? 9 : 5;
    ctx.moveTo(ocx + ca * (orx - len), ocy + sa * (ory - len));
    ctx.lineTo(ocx + ca * orx, ocy + sa * ory);
  }
  ctx.stroke();

  // 舱段节点：未建为淡蓝虚线蓝图，已建为发光实线
  const spin = time * 1.6;
  const nodeAt = (i: number): { nx: number; ny: number; rx: number; ry: number } => {
    const a = ((NODE_ANGLES[i] + spin) % 360) * Math.PI / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    return { nx: ocx + ca * orx * 1.08, ny: ocy + sa * ory * 1.08, rx: ocx + ca * orx, ry: ocy + sa * ory };
  };
  nodes.forEach((n, i) => {
    const p = nodeAt(i);
    ctx.save();
    ctx.strokeStyle = n.built ? 'rgba(150,235,255,0.75)' : 'rgba(120,190,255,0.4)';
    ctx.lineWidth = n.built ? 1.8 : 1.2;
    if (!n.built) ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(p.rx, p.ry);
    ctx.lineTo(p.nx, p.ny);
    ctx.stroke();
    ctx.restore();
    if (n.built) {
      ctx.save();
      ctx.shadowColor = 'rgba(120,225,255,0.9)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = 'rgba(18,66,96,0.9)';
      ctx.beginPath();
      ctx.arc(p.nx, p.ny, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#9FE8FF';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(p.nx, p.ny, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#DFF8FF';
      ctx.beginPath();
      ctx.arc(p.nx, p.ny, 3, 0, Math.PI * 2);
      ctx.fill();
      drawIcon(ctx, n.icon, p.nx, p.ny, 14, '#BFF0FF', 2.2);
    } else {
      ctx.save();
      ctx.setLineDash([3.5, 3.5]);
      ctx.strokeStyle = 'rgba(125,195,255,0.55)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(p.nx, p.ny, 10.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      drawIcon(ctx, n.icon, p.nx, p.ny, 13, 'rgba(125,195,255,0.5)', 2.2);
    }
  });
  // 已建节点标签
  nodes.forEach((n, i) => {
    if (!n.built) return;
    const p = nodeAt(i);
    const ly = p.ny < ocy ? p.ny - 25 : p.ny + 26;
    const lx = Math.max(x + 44, Math.min(x + w - 44, p.nx));
    drawText(ctx, n.name, lx, Math.max(y + 20, Math.min(y + h - 20, ly)), {
      size: 17, weight: 800, color: '#CFEEFF', align: 'center', baseline: 'middle', maxWidth: 88, minSize: 12,
    });
  });

  // 环绕卫星与拖尾
  const satA = (time * 7 + 52) * Math.PI / 180;
  for (let i = 6; i >= 1; i--) {
    const ta = satA - i * 0.05;
    ctx.fillStyle = `rgba(190,235,255,${(0.3 - i * 0.042).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(ocx + Math.cos(ta) * orx * 1.08, ocy + Math.sin(ta) * ory * 1.08, Math.max(0.5, 2.4 - i * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  const satX = ocx + Math.cos(satA) * orx * 1.08;
  const satY = ocy + Math.sin(satA) * ory * 1.08;
  ctx.save();
  ctx.fillStyle = '#F0FCFF';
  ctx.shadowColor = 'rgba(140,230,255,0.9)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(satX, satY, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // CAD 角标与刻度尺
  ctx.strokeStyle = 'rgba(150,220,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 30, y + 10);
  ctx.lineTo(x + 10, y + 10);
  ctx.lineTo(x + 10, y + 30);
  ctx.moveTo(x + w - 30, y + 10);
  ctx.lineTo(x + w - 10, y + 10);
  ctx.lineTo(x + w - 10, y + 30);
  ctx.moveTo(x + w - 30, y + h - 10);
  ctx.lineTo(x + w - 10, y + h - 10);
  ctx.lineTo(x + w - 10, y + h - 30);
  ctx.moveTo(x + 30, y + h - 10);
  ctx.lineTo(x + 10, y + h - 10);
  ctx.lineTo(x + 10, y + h - 30);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(140,215,255,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 16; i++) {
    const tx = x + (w * i) / 16;
    const len = i % 4 === 0 ? 9 : 5;
    ctx.moveTo(tx, y + 4);
    ctx.lineTo(tx, y + 4 + len);
  }
  ctx.stroke();

  // 极简标注
  const built = nodes.filter((n) => n.built).length;
  drawText(ctx, 'ORBITAL BLUEPRINT', x + 18, y + 22, { size: 15, weight: 800, color: 'rgba(150,210,245,0.55)', mono: true, maxWidth: w - 36, minSize: 10 });
  drawText(ctx, 'STATION ASSEMBLY', x + w - 18, y + 22, { size: 15, weight: 800, color: 'rgba(150,210,245,0.55)', mono: true, align: 'right', maxWidth: w - 36, minSize: 10 });
  drawText(ctx, 'ALT 408 KM · INC 51.6°', x + 18, y + h - 16, { size: 13, weight: 700, color: 'rgba(120,180,215,0.45)', mono: true, maxWidth: w - 36, minSize: 9 });
  drawText(ctx, `NODES ${built}/${nodes.length}`, x + w - 18, y + h - 16, { size: 13, weight: 700, color: 'rgba(120,180,215,0.45)', mono: true, align: 'right', maxWidth: w - 36, minSize: 9 });
  ctx.restore();
}

/** 轨道站：空间站 / 远征 / 新纪元。 */
export function renderOrbit(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const top = clipTop + 14;

  let sub = host.subOf('orbit');
  if (!['station', 'expeditions', 'prestige'].includes(sub)) sub = 'station';
  const expLocked = !state.facilities.vab.built && state.launchesTotal < 4;

  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) { ctx.beginPath(); ctx.moveTo(gx, clipTop); ctx.lineTo(gx, clipBottom); ctx.stroke(); }
  for (let gy = clipTop + ((scrollY % 54) + 54) % 54; gy < clipBottom; gy += 54) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.restore();

  iconTile(ctx, 60, top + 36, 36, 'orbit', COLORS.cyan);
  drawText(ctx, '轨道站', 112, top + 38, { size: 42, weight: 900, color: '#F2FAFF', baseline: 'middle' });
  drawChip(ctx, `纪元 ${state.era}`, W - 28 - 118, top + 16, { h: 42, size: 23, color: '#FFE2A6', icon: 'prestige', fill: 'rgba(242,184,75,0.1)', stroke: 'rgba(242,184,75,0.38)' });

  const subY = top + 86;
  drawMiniTabs(ctx, ui, 20, subY, 1040, [
    { id: 'station', label: '空间站', icon: 'station' },
    { id: 'expeditions', label: '远征', icon: 'satellite', locked: expLocked },
    { id: 'prestige', label: '新纪元', icon: 'prestige' },
  ], sub, (id) => host.setSubtab('orbit', id), () => {
    host.sfx('error');
    host.toast('机库解锁后开启', '#8FB4D4');
  });

  const listTop = subY + 86;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop + 6 - scrollY;
  const x = 24;
  const cw = W - 48;

  if (sub === 'station') {
    const stMap = new Map<StationModuleId, ReturnType<typeof sim.stationStatus>>();
    STATION_MODULE_ORDER.forEach((id) => stMap.set(id, sim.stationStatus(id)));
    const narrow = cw < 470;
    // 空间站收益总览胶囊
    const ovChips: ValueChip[] = [
      { text: `空间站收益 +¥${formatCompact(stats.stationCashPerMin)}/分`, color: '#8CFFD2', icon: 'cash' },
      { text: `+科研 ${formatCompact(stats.stationSciencePerMin)}/分`, color: '#9FE0FF', icon: 'science' },
    ];
    if (narrow) {
      // 窄屏两个胶囊各自独占一行，避免缩字与溢出
      drawChipRows(ctx, layoutChips([ovChips[0]], cw - 4, { size: 22, minSize: 16, gapX: 16, h: 44 }), x + 2, y, cw - 4, { h: 44, gapX: 16 });
      drawChipRows(ctx, layoutChips([ovChips[1]], cw - 4, { size: 22, minSize: 16, gapX: 16, h: 44 }), x + 2, y + 50, cw - 4, { h: 44, gapX: 16 });
      y += 106;
    } else {
      const ovLayout = layoutChips(ovChips, cw - 4, { size: 24, minSize: 16, gapX: 16, h: 46 });
      drawChipRows(ctx, ovLayout, x + 2, y, cw - 4, { h: 46, gapX: 16 });
      y += 62;
    }
    // 2D 蓝图轨道视窗
    const nodes: BlueprintNode[] = STATION_MODULE_ORDER.map((id) => ({
      id,
      name: STATION_MODULES[id].shortName,
      icon: MODULE_ICON[id],
      built: stMap.get(id)!.built,
    }));
    drawOrbitViewport(ctx, host.time, x, y, cw, BLUEPRINT_H, nodes);
    y += BLUEPRINT_H + 16;
    const btnW = narrow ? 116 : 176;
    const btnH = narrow ? 54 : 70;
    const btnY = narrow ? y + 16 : y + 24;
    const bx = x + cw - 24 - btnW;
    const titleX = narrow ? x + 82 : x + 106;
    const titleMaxW = Math.max(40, bx - 12 - titleX);
    for (const id of STATION_MODULE_ORDER) {
      const def = STATION_MODULES[id];
      const st = stMap.get(id)!;
      const built = st.built;
      let up: ReturnType<typeof sim.stationBatchUpgradeStatus> | null = null;
      let maxed = false;
      // 上半部：费用 / 等级信息（暖色为费用）；下半部：产值（青色）
      const infoChips: ValueChip[] = [];
      if (built) {
        up = sim.stationBatchUpgradeStatus(id, host.batch);
        maxed = st.level >= def.maxLevel || up.levels <= 0 && up.cash <= 0 && up.science <= 0;
        infoChips.push({ text: `Lv.${st.level}/${def.maxLevel}`, color: '#9FE0FF' });
        if (maxed) infoChips.push({ text: '已满级', color: '#8CFFD2' });
        else if (host.batch === 1) infoChips.push({ text: money(st.upgradeCost.cash), color: up.affordable ? '#FFD98A' : '#8FA8C0' });
        else infoChips.push({ text: `+${up.levels}级 ¥${formatCompact(up.cash)}`, color: up.affordable ? '#FFD98A' : '#8FA8C0' });
        if (!maxed && up.science > 0) infoChips.push({ text: `科研 ${formatCompact(Math.ceil(up.science))}`, color: st.upgradeCost.science <= state.science ? '#9FE0FF' : '#8FA8C0' });
      } else {
        infoChips.push({ text: `¥${formatCompact(def.buildCash)}`, color: st.canBuild ? '#FFD98A' : '#8FA8C0' });
        infoChips.push({ text: `科研 ${formatCompact(def.buildScience)}`, color: state.science >= def.buildScience ? '#9FE0FF' : '#8FA8C0' });
        infoChips.push({ text: `声誉 ${formatCompact(def.buildRep)}`, color: state.reputation >= def.buildRep ? '#FFB3C4' : '#8FA8C0' });
      }
      const valueChips: ValueChip[] = built
        ? [
          { text: `+¥${formatCompact(def.cashPerMin * st.level)}/分`, color: '#8CFFD2' },
          { text: `+科研 ${(def.sciencePerMin * st.level).toFixed(1)}/分`, color: '#9FE0FF' },
          { text: `+声誉 ${(def.repPerMin * st.level).toFixed(2)}/分`, color: '#FFB3C4' },
        ]
        : [{ text: `+¥${formatCompact(def.cashPerMin)}/分`, color: '#8CFFD2' }];
      const infoX = narrow ? x + 24 : x + 106;
      const infoW = narrow ? cw - 48 : Math.max(60, bx - 12 - infoX);
      const infoTop = narrow ? y + 76 : y + 66;
      const infoLayout = layoutChips(infoChips, infoW, { size: 23, minSize: 15, gapX: 8, h: 40 });
      const valueTop = infoTop + infoLayout.h + 14;
      const valueLayout = layoutChips(valueChips, cw - 48, { size: 23, minSize: 15, gapX: 8, h: 40 });
      const h = Math.max(built ? 186 : 176, valueTop + valueLayout.h + 14 - y);
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        const color = '#6FD8FF';
        cardBg(ctx, x, y, cw, h, { color, active: built && st.canUpgrade, dim: !built && !st.canBuild });
        iconTile(ctx, narrow ? x + 48 : x + 58, narrow ? y + 40 : y + 56, narrow ? 28 : 34, MODULE_ICON[id], color, !built);
        drawText(ctx, def.shortName, titleX, y + 42, { size: narrow ? 30 : 33, weight: 900, color: built ? '#F2FAFF' : '#C3D6E9', baseline: 'middle', maxWidth: titleMaxW, minSize: 22 });
        if (built) {
          drawChipRows(ctx, infoLayout, infoX, infoTop, infoW, { h: 40, gapX: 8 });
          drawChipRows(ctx, valueLayout, x + 24, valueTop, cw - 48, { h: 40, gapX: 8 });
          const can = Boolean(up && up.affordable && up.levels > 0);
          drawBigBtn(ctx, ui, {
            id: `station:upgrade:${id}`, x: bx, y: btnY, w: btnW, h: btnH, label: '升级', sub: maxed ? 'MAX' : money(up ? up.cash : 0), color: can ? '#FFD36E' : '#6E8CA8', solid: can, enabled: can,
            onTap: () => {
              const r = sim.upgradeStationModuleBatch(id, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        } else {
          drawChipRows(ctx, infoLayout, infoX, infoTop, infoW, { h: 40, gapX: 8 });
          drawChipRows(ctx, valueLayout, x + 24, valueTop, cw - 48, { h: 40, gapX: 8 });
          drawBigBtn(ctx, ui, {
            id: `station:build:${id}`, x: bx, y: btnY, w: btnW, h: btnH, label: '建造', sub: money(def.buildCash), color: st.canBuild ? '#FFD36E' : '#6E8CA8', solid: st.canBuild, enabled: st.canBuild,
            onTap: () => {
              const r = sim.buildStationModule(id);
              if (r.ok) { host.sfx('build'); host.haptic('medium'); host.toast(`${def.shortName} 已入轨`, COLORS.green); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += h + 14;
    }
    if (state.station.core.built) {
      y += 2;
      drawBatchPills(ctx, ui, x + 2, y, host.batch, (b) => host.setBatch(b), cw - 4);
      y += 66;
    }
    y += 10;
  } else if (sub === 'expeditions') {
    if (expLocked) {
      drawChip(ctx, '机库解锁后开启', x + 4, y, { h: 46, size: 24, icon: 'lock', color: '#8FB4D4' });
      y += 70;
    } else {
      for (const id of EXPEDITION_ORDER) {
        const def = EXPEDITIONS[id];
        const st = sim.expeditionInfo(id);
        const es = state.expeditions[id];
        const tons = es?.tons ?? 0;
        const segs = es?.segmentsBuilt ?? 0;
        const h = 196;
        if (y + h > listTop - 30 && y < clipBottom + 30) {
          const color = st.completed ? COLORS.green : st.active ? COLORS.cyan : st.unlocked ? COLORS.amber : '#6E8CA8';
          cardBg(ctx, x, y, cw, h, { color, active: st.active || st.completed, dim: !st.unlocked });
          iconTile(ctx, x + 58, y + 54, 34, expIcon(id), color, !st.unlocked);
          const bx = x + cw - 24 - 164;
          drawText(ctx, def.name, x + 106, y + 42, { size: 32, weight: 900, color: st.unlocked ? '#F2FAFF' : '#8FA8C0', baseline: 'middle', maxWidth: bx - x - 116, minSize: 25 });
          const chips: Array<{ text: string; color?: string }> = [{ text: `T${def.minTier}+`, color: '#C6DCF0' }];
          if (st.unlocked) {
            chips.push({ text: `段 ${segs}/3`, color: st.completed ? '#8CFFD2' : '#9FE0FF' });
            chips.push({ text: `¥${formatCompact(def.rewardCash)}`, color: '#FFD98A' });
            chips.push({ text: `科研 ${formatCompact(def.rewardScience)}`, color: '#9FE0FF' });
            chips.push({ text: passiveLabel(def.permanentBonus, stats.offlineCapHours), color: '#8CFFD2' });
          } else {
            chips.push({ text: st.reason || '未解锁', color: '#8FA8C0' });
          }
          chipFlow(ctx, chips, x + 106, y + 66, bx - x - 106 - 12, { h: 38, size: 22, gapX: 7, gapY: 5 });
          // 吨位进度
          const pct = Math.max(0, Math.min(1, tons / Math.max(1, def.requiredTons)));
          const barW = cw - 48;
          drawRoundRect(ctx, x + 24, y + 146, barW, 14, { radius: 7, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
          if (pct > 0) drawRoundRect(ctx, x + 24, y + 146, Math.max(14, barW * pct), 14, { radius: 7, fill: st.completed ? COLORS.green : color });
          for (let i = 1; i < 3; i++) {
            const sx = x + 24 + barW * (i / 3);
            drawRoundRect(ctx, sx - 1.5, y + 143, 3, 20, { radius: 1.5, fill: '#0A1626' });
          }
          drawText(ctx, `${tons.toFixed(1)} / ${def.requiredTons} 吨`, x + cw - 24, y + 128, { size: 23, weight: 800, color: st.unlocked ? '#BFE6FF' : '#6E8CA8', align: 'right', baseline: 'middle' });
          if (st.active) drawText(ctx, '补给中', x + 24, y + 128, { size: 23, weight: 800, color: COLORS.cyan, baseline: 'middle' });
          else if (st.completed) drawText(ctx, '已达成', x + 24, y + 128, { size: 23, weight: 800, color: COLORS.green, baseline: 'middle' });
          drawBigBtn(ctx, ui, {
            id: `expedition:${id}`, x: bx, y: y + 24, w: 164, h: 68,
            label: st.completed ? '达成' : st.active ? '补给' : st.unlocked ? '发射' : '未解锁',
            icon: st.completed ? 'check' : st.unlocked ? 'rocket' : 'lock',
            color: st.completed ? COLORS.green : st.active ? COLORS.cyan : st.unlocked ? COLORS.amberBright : '#6E8CA8',
            solid: st.active, enabled: st.unlocked && !st.completed,
            onTap: () => { host.switchTab('home'); host.toast(`${def.name} · 等待发射补给`, color); },
          });
        }
        y += h + 14;
      }
      y += 10;
    }
  } else {
    // 新纪元
    const eligible = prestigeEligible(state);
    const gain = prestigeGain(state);
    cardBg(ctx, x, y, cw, 356, { color: COLORS.amber, active: eligible });
    drawIcon(ctx, 'prestige', x + 62, y + 62, 60, COLORS.amberBright, 2.8);
    drawText(ctx, `第 ${state.era} 纪元`, x + 116, y + 46, { size: 36, weight: 900, color: '#FFE9B0', baseline: 'middle' });
    drawText(ctx, `勋章 ${state.medals} · 收益 ×${(stats.medalBonus).toFixed(2)}`, x + 116, y + 88, { size: 26, weight: 800, color: '#C6E8FF', baseline: 'middle', maxWidth: cw - 140, minSize: 20 });
    const rows: Array<{ icon: IconName; text: string; color: string }> = [
      { icon: 'prestige', text: eligible ? `可得勋章 +${gain}` : '需完成 月球基地 / 火星前哨', color: eligible ? '#FFD36E' : '#8FB4D4' },
      { icon: 'star', text: `勋章 ${state.medals} → ${state.medals + gain}`, color: '#FFE2A6' },
      { icon: 'boost', text: `永久收益 ×${(1 + 0.12 * state.medals).toFixed(2)} → ×${(1 + 0.12 * (state.medals + gain)).toFixed(2)}`, color: '#8CFFD2' },
    ];
    rows.forEach((r, i) => {
      const ry = y + 128 + i * 40;
      drawIcon(ctx, r.icon, x + 46, ry, 30, r.color, 2.8);
      drawText(ctx, r.text, x + 76, ry + 1, { size: 27, weight: 800, color: r.color, baseline: 'middle', maxWidth: cw - 100, minSize: 21 });
    });
    drawBigBtn(ctx, ui, {
      id: 'prestige:open', x: x + 24, y: y + 258, w: cw - 48, h: 78, label: eligible ? '开启新纪元' : '未解锁', icon: eligible ? 'prestige' : 'lock', color: eligible ? '#FFD36E' : '#6E8CA8', solid: eligible, enabled: eligible,
      onTap: () => host.requestPrestige(),
    });
    y += 372;

    y = sectionTitle(ctx, '星港涂装', x + 4, y, '#8FB4D4') + 4;
    for (const sk of SKINS) {
      const unlocked = state.era >= sk.minEra;
      const active = state.activeSkinId === sk.id;
      const rh = 92;
      if (y + rh > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, rh, { color: sk.glow, active, dim: !unlocked });
        drawRoundRect(ctx, x + 22, y + 22, 72, 48, { radius: 16, fill: hexA(sk.glow, unlocked ? 0.22 : 0.06), stroke: hexA(sk.glow, unlocked ? 0.8 : 0.3), lw: 2.4 });
        drawRoundRect(ctx, x + 36, y + 32, 44, 28, { radius: 10, fill: hexA(sk.accent, unlocked ? 0.85 : 0.3) });
        drawText(ctx, sk.name, x + 112, y + 47, { size: 30, weight: 800, color: unlocked ? '#F2FAFF' : '#7E9AB6', baseline: 'middle', maxWidth: 300, minSize: 24 });
        const bx = x + cw - 24 - 152;
        if (!unlocked) {
          drawChip(ctx, `纪元 ${sk.minEra}`, bx + 36, y + 24, { h: 44, size: 23, icon: 'lock', color: '#7E9AB6', fill: 'rgba(16,34,54,0.8)', stroke: 'rgba(90,125,160,0.3)' });
        } else if (active) {
          drawChip(ctx, '使用中', bx + 30, y + 24, { h: 44, size: 23, icon: 'check', color: '#8CFFD2', fill: 'rgba(60,227,154,0.12)', stroke: 'rgba(60,227,154,0.5)' });
        } else {
          drawBigBtn(ctx, ui, {
            id: `orbit:skin:${sk.id}`, x: bx, y: y + 14, w: 152, h: 64, label: '启用', color: sk.glow, solid: true,
            onTap: () => {
              const r = sim.selectSkin(sk.id);
              if (r.ok) { host.sfx('click'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += rh + 10;
    }
    y += 12;
  }

  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;
  return Math.max(0, (y + scrollY) - clipBottom);
}

interface BigBtnOpts {
  id: string; x: number; y: number; w: number; h: number; label: string; sub?: string;
  color?: string; enabled?: boolean; solid?: boolean; icon?: IconName; onTap: () => void;
}

function drawBigBtn(ctx: Ctx, ui: Ui, o: BigBtnOpts): void {
  const pressed = ui.host.pressedId === o.id;
  const oy = pressed ? 2 : 0;
  const col = o.color ?? '#FFD36E';
  const solid = o.solid ?? true;
  const enabled = o.enabled ?? true;
  if (!enabled) {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, { radius: 20, fill: 'rgba(16,34,54,0.9)', stroke: 'rgba(90,125,160,0.32)', lw: 2 });
    drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h / 2 + 1, { size: 27, weight: 800, color: '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: o.w - 20, minSize: 20 });
    return;
  }
  if (solid) {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 20, fill: col, stroke: hexA('#FFFFFF', 0.5), lw: 2, shadowColor: hexA(col, 0.3), shadowBlur: 12, shadowY: 3 });
  } else {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 20, fill: hexA(col, 0.1), stroke: hexA(col, 0.62), lw: 2 });
  }
  const ink = solid ? '#0A1626' : '#EAF7FF';
  if (o.sub) {
    drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h * 0.34, { size: 28, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 22 });
    drawText(ctx, o.sub, o.x + o.w / 2, o.y + oy + o.h * 0.72, { size: 21, weight: 800, color: solid ? '#3A2A08' : '#BFE6FF', align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 16 });
  } else if (o.icon) {
    const tw = textW(o.label, 27);
    const total = 32 + 8 + tw;
    const sx = o.x + (o.w - total) / 2;
    drawIcon(ctx, o.icon, sx + 15, o.y + oy + o.h / 2, 30, solid ? '#0A1626' : col, 2.8);
    drawText(ctx, o.label, sx + 40, o.y + oy + o.h / 2 + 1, { size: 27, weight: 900, color: ink, baseline: 'middle', maxWidth: o.w - 46, minSize: 20 });
  } else {
    drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h / 2 + 1, { size: 28, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 22 });
  }
  ui.hit(o.id, o.x, o.y, o.w, o.h, o.onTap, 'button');
}
