import { COLORS } from '../config/theme';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import { MANAGEMENT_EVENTS, PROTOCOLS, RISK_TIERS, WEATHERS, weatherAt } from '../config/v3';
import type { FacilityId, ProtocolId, RiskTier, WeatherId } from '../core/types';

type EventOptionDef = (typeof MANAGEMENT_EVENTS)[number]['options'][number];
import type { SceneRenderer } from '../render/SceneRenderer';
import { drawRoundRect, drawText, drawLine, formatCompact, hexA, clamp } from '../render/CanvasKit';
import { drawIcon, facilityIcon, type IconName } from './Icons';
import { drawSwitch, ACTION_H, TAB_H } from './Chrome';
import type { BatchCount, Ui, UiHost } from './UIKit';

export interface HomeHost extends UiHost {
  drawer: FacilityId | null;
  drawerAt: number;
  configOpen: boolean;
  configAt: number;
  eventOpen: boolean;
  eventAt: number;
  openBuildingDrawer(id: FacilityId): void;
  closeDrawers(): void;
  toggleConfig(): void;
  toggleEventPanel(): void;
  tapScene(id: string): void;
}

const FONT = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
const TRACK_SHORT: Record<string, string> = {
  speed: '速度', quality: '收益', capacity: '工位',
  efficiency: '效率', concurrency: '并发', precision: '校准',
  purity: '纯度', tank: '储罐', recovery: '节拍', maintenance: '复用', calibration: '校准',
};
const TRACK_ICON: Record<string, IconName> = {
  speed: 'boost', quality: 'shield', capacity: 'core',
  efficiency: 'vab', concurrency: 'core', precision: 'radar',
  purity: 'cryo', tank: 'cryo', recovery: 'asds', maintenance: 'station', calibration: 'radar',
};
const TRACK_COLOR: Record<string, string> = {
  speed: '#47D1FF', quality: '#F2B84B', capacity: '#3CE39A',
  efficiency: '#47D1FF', concurrency: '#3CE39A', precision: '#F2B84B',
  purity: '#47D1FF', tank: '#3CE39A', recovery: '#47D1FF', maintenance: '#F2B84B', calibration: '#F2B84B',
};
const FACILITY_SHORT: Record<string, string> = {
  pad1: '发射坪', factory: '航材工厂', transport: '重载转运', vab: 'VAB 总装', cryo: '低温农场', asds: 'ASDS 回收', pad2_deep: '2 号工位',
};
const WEATHER_SHORT: Record<WeatherId, string> = { clear: '晴空', jet: '急流', storm: '雷暴', alignment: '冲日' };
const PROTOCOL_SHORT: Record<ProtocolId, string> = { fast: '极速', standard: '标准', strict: '严苛' };
const BATCHES: BatchCount[] = [1, 5, 10, 'max'];

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function weatherGlyph(ctx: Ui['ctx'], id: WeatherId, cx: number, cy: number, r: number, color: string, time: number): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (id === 'clear') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + time * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68);
      ctx.lineTo(cx + Math.cos(a) * r * 0.98, cy + Math.sin(a) * r * 0.98);
      ctx.stroke();
    }
  } else if (id === 'jet') {
    for (let k = -1; k <= 1; k++) {
      const off = Math.sin(time * 2.4 + k) * r * 0.12;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.95 + off, cy + k * r * 0.5);
      ctx.quadraticCurveTo(cx - r * 0.3, cy + k * r * 0.5 - r * 0.3, cx + r * 0.2 + off, cy + k * r * 0.5);
      ctx.quadraticCurveTo(cx + r * 0.6, cy + k * r * 0.5 + r * 0.22, cx + r * 0.95 + off, cy + k * r * 0.5);
      ctx.stroke();
    }
  } else if (id === 'storm') {
    ctx.beginPath();
    ctx.arc(cx - r * 0.38, cy - r * 0.12, r * 0.38, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(cx - r * 0.02, cy - r * 0.36, r * 0.42, Math.PI, Math.PI * 1.95);
    ctx.arc(cx + r * 0.42, cy - r * 0.08, r * 0.36, Math.PI * 1.3, Math.PI * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.12, cy + r * 0.08);
    ctx.lineTo(cx - r * 0.26, cy + r * 0.62);
    ctx.lineTo(cx + r * 0.02, cy + r * 0.62);
    ctx.lineTo(cx - r * 0.14, cy + r * 1.04);
    ctx.lineTo(cx + r * 0.34, cy + r * 0.44);
    ctx.lineTo(cx + r * 0.06, cy + r * 0.44);
    ctx.closePath();
    ctx.fillStyle = '#FFE08A';
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.02, r * 0.3, -0.42, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function riskShort(t: RiskTier): string {
  return t === 0 ? '常规' : ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][t] ?? String(t);
}

function optionEffectChips(o: EventOptionDef): string[] {
  const out: string[] = [];
  if (o.cashPct) out.push(`资金${o.cashPct > 0 ? '+' : ''}${Math.round(o.cashPct * 100)}%`);
  if (o.cashFlat) out.push(`¥${formatCompact(Math.abs(o.cashFlat))}`);
  if (o.science) out.push(`科研+${o.science}`);
  if (o.rep) out.push(`声誉+${o.rep}`);
  if (o.successBonus) out.push(`可靠+${Math.round(o.successBonus * 100)}%`);
  if (o.revenueMult && o.revenueMult !== 1) out.push(`收益×${o.revenueMult}`);
  if (o.prepMult && o.prepMult !== 1) out.push(`整备×${o.prepMult}`);
  if (o.costMult && o.costMult !== 1) out.push(`成本×${o.costMult}`);
  if (o.launches) out.push(`${o.launches}次`);
  if (o.durationSec) out.push(`${Math.round(o.durationSec / 60)}分`);
  return out.slice(0, 4);
}

/** 主屏：满幅动态蓝图星港 + 场景直点 + 极简操作条 + 建筑升级抽屉 / 发射配置 / 事件浮层。 */
export function renderHome(
  ui: Ui,
  host: HomeHost,
  scene: SceneRenderer,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
  safeTop: number,
): number {
  void clipTop; void clipBottom; void scrollY;
  const ctx = ui.ctx;
  const W = ui.w;
  const H = ui.h;
  const time = ui.time;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const safeBottom = host.safeBottom;
  const tabY = H - safeBottom - TAB_H;
  const actionTop = tabY - ACTION_H;

  // ---------- 1) 全幅动态星港（场景对象直接可点） ----------
  ui.clipTop = 0;
  ui.clipBottom = H;
  scene.draw(ctx, sim, {
    W, H, safeTop, safeBottom,
    interactive: true,
    focus: host.drawer,
    onHit: (h) => ui.hit(h.id, h.x, h.y, h.w, h.h, () => host.tapScene(h.id), 'scene'),
  });
  ui.clipTop = 0;
  ui.clipBottom = tabY;

  // ---------- 2) 左上角极简状态胶囊（天气 / 协议 / 风险） ----------
  const weather = weatherAt(state.gameTimeSec);
  const wid = weather.id as WeatherId;
  const wcol = (WEATHERS[wid]?.color ?? COLORS.cyan);
  const chipY = safeTop + 96 + 12;
  const chipH = 54;
  const chipW = 440;
  drawRoundRect(ctx, 20, chipY, chipW, chipH, {
    radius: chipH / 2,
    fill: 'rgba(7,19,34,0.82)',
    stroke: hexA(wcol, 0.5),
    lw: 1.8,
    shadowColor: 'rgba(0,0,0,0.35)',
    shadowBlur: 10,
    shadowY: 3,
  });
  weatherGlyph(ctx, wid, 52, chipY + chipH / 2, 15, wcol, time);
  const riskCol = RISK_TIERS[state.riskTier].color;
  drawText(ctx, `${WEATHER_SHORT[wid]} · ${PROTOCOL_SHORT[state.protocol]} · ${riskShort(state.riskTier)}`, 80, chipY + chipH / 2 + 1, {
    size: 27, weight: 700, color: '#D8EEFF', baseline: 'middle', maxWidth: 290, minSize: 21,
  });
  // 小指示点：风险档位颜色 + 保险盾
  ctx.save();
  ctx.fillStyle = riskCol;
  ctx.beginPath();
  ctx.arc(374, chipY + chipH / 2, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (state.insuranceEnabled) drawIcon(ctx, 'shield', 404, chipY + chipH / 2, 28, COLORS.green, 2.6);
  // 下拉小箭头
  ctx.save();
  ctx.strokeStyle = '#9DC7E8';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(chipW - 4, chipY + chipH / 2 - 5);
  ctx.lineTo(chipW + 4, chipY + chipH / 2 + 5);
  ctx.lineTo(chipW + 12, chipY + chipH / 2 - 5);
  ctx.stroke();
  ctx.restore();
  ui.hit('home:config', 12, chipY - 8, chipW + 30, chipH + 16, () => host.toggleConfig(), 'chip');

  // 随机事件：右侧脉动感叹号微章
  const activeEvent = state.management.activeEvent;
  if (activeEvent) {
    const ex = W - 76;
    const ey = chipY + chipH / 2;
    const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
    ctx.save();
    for (let i = 0; i < 2; i++) {
      const rr = 32 + ((time * 26 + i * 24) % 48);
      const a = Math.max(0, 1 - (rr - 32) / 48) * 0.5;
      ctx.strokeStyle = hexA(COLORS.amberBright, a);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(ex, ey, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    drawRoundRect(ctx, ex - 30, ey - 30, 60, 60, {
      radius: 30,
      fill: host.eventOpen ? '#FFD36E' : '#B8761C',
      stroke: '#FFE9B0',
      lw: 2.4,
      shadowColor: hexA(COLORS.amberBright, 0.45 + 0.35 * pulse),
      shadowBlur: 22,
      shadowY: 0,
    });
    drawText(ctx, '!', ex, ey + 2, { size: 40, weight: 900, color: host.eventOpen ? '#1A1206' : '#FFF3D0', align: 'center', baseline: 'middle' });
    ui.hit('home:event', ex - 44, ey - 44, 88, 88, () => host.toggleEventPanel(), 'chip');
  }
  // 激励加速生效：极简闪电光点
  if (stats.boostActive) {
    drawIcon(ctx, 'boost', 484, chipY + chipH / 2, 30, COLORS.amberBright, 2.8);
  }

  // ---------- 3) 底部紧凑操作条（高度 ACTION_H） ----------
  const barG = ctx.createLinearGradient(0, actionTop, 0, tabY);
  barG.addColorStop(0, 'rgba(6,18,34,0.86)');
  barG.addColorStop(1, 'rgba(4,12,24,0.98)');
  ctx.fillStyle = barG;
  ctx.fillRect(0, actionTop, W, ACTION_H);
  drawLine(ctx, 0, actionTop, W, actionTop, 'rgba(71,209,255,0.22)', 2);

  const btnY = actionTop + 12;
  const btnH = 88;
  const pad = state.pipeline.pads.pad1;
  const padRocket = pad.rocketId ? ROCKETS[pad.rocketId] : null;
  const ready = pad.rocketOnPad && pad.prepProgress >= 1 && Boolean(padRocket) && pad.fuelLoaded >= (padRocket?.fuelNeeded ?? 0);

  interface PrimarySpec { label: string; icon: IconName; color: string; pulse: boolean; enabled: boolean; action: () => void; }
  let primary: PrimarySpec;
  if (pad.maintenance) {
    const cost = sim.maintenanceRushCost('pad1');
    primary = { label: `抢修 ¥${formatCompact(Math.max(0, cost))}`, icon: 'warning', color: COLORS.red, pulse: state.cash >= cost, enabled: state.cash >= cost, action: () => host.tapScene('scene:pad1') };
  } else if (pad.launchQueued) {
    primary = { label: '点火倒计时…', icon: 'flame', color: COLORS.amberBright, pulse: true, enabled: true, action: () => host.tapScene('scene:pad1') };
  } else if (pad.rocketOnPad) {
    if (ready) primary = { label: '点火发射', icon: 'flame', color: COLORS.amberBright, pulse: true, enabled: true, action: () => host.tapScene('scene:pad1') };
    else {
      const pct = Math.floor(clamp(pad.prepProgress, 0, 1) * 100);
      primary = { label: `整备加速 ${pct}%`, icon: 'boost', color: COLORS.cyan, pulse: false, enabled: true, action: () => host.tapScene('scene:pad1') };
    }
  } else if (pad.flight) {
    primary = { label: '在轨飞行…', icon: 'rocket', color: COLORS.cyan, pulse: false, enabled: true, action: () => host.tapScene('scene:pad1') };
  } else {
    const next = FACILITY_ORDER.slice(1).find((id) => !state.facilities[id].built);
    if (next) {
      const st = sim.facilityStatus(next);
      const can = st.canBuild;
      primary = { label: `建造 ${FACILITY_SHORT[next]} ${priceTextOf(st.cost)}`, icon: facilityIcon(next), color: can ? COLORS.amberBright : '#8FA8C0', pulse: can, enabled: can, action: () => host.tapScene(`scene:${next}`) };
    } else {
      primary = { label: '整备加速', icon: 'boost', color: COLORS.cyan, pulse: false, enabled: true, action: () => host.tapScene('scene:pad1') };
    }
  }

  const pX = 20;
  const pW = 620;
  const pressedPrimary = host.pressedId === 'home:primary';
  const oy = pressedPrimary ? 3 : 0;
  if (primary.pulse && primary.enabled) {
    const a = 0.32 + 0.3 * Math.sin(time * 3.6);
    drawRoundRect(ctx, pX - 4, btnY - 4, pW + 8, btnH + 8, { radius: 34, stroke: hexA(primary.color, a), lw: 3.5, shadowColor: hexA(primary.color, a * 0.8), shadowBlur: 20, shadowY: 0 });
  }
  const pg = ctx.createLinearGradient(0, btnY, 0, btnY + btnH);
  if (!primary.enabled) {
    pg.addColorStop(0, '#152A42'); pg.addColorStop(1, '#0F2035');
  } else if (primary.color === COLORS.amberBright) {
    pg.addColorStop(0, pressedPrimary ? '#E5A93A' : '#FFD36E'); pg.addColorStop(1, pressedPrimary ? '#C18728' : '#E0A033');
  } else if (primary.color === COLORS.red) {
    pg.addColorStop(0, pressedPrimary ? '#5A2A3A' : '#6A3044'); pg.addColorStop(1, '#3E1D2C');
  } else {
    pg.addColorStop(0, pressedPrimary ? '#18405F' : '#1B4E74'); pg.addColorStop(1, pressedPrimary ? '#102B45' : '#123A5C');
  }
  drawRoundRect(ctx, pX, btnY + oy, pW, btnH, {
    radius: 30,
    fill: pg,
    stroke: primary.enabled ? (primary.color === COLORS.amberBright ? '#FFE9B0' : hexA(primary.color, 0.8)) : 'rgba(110,140,170,0.35)',
    lw: 2.4,
    shadowColor: primary.enabled && primary.color === COLORS.amberBright ? 'rgba(242,184,75,0.32)' : 'rgba(0,0,0,0.4)',
    shadowBlur: primary.color === COLORS.amberBright ? 18 : 8,
    shadowY: 4,
  });
  const dark = primary.enabled && primary.color === COLORS.amberBright;
  const ink = dark ? '#0A1626' : primary.enabled ? '#EAF8FF' : '#8FA8C0';
  drawIcon(ctx, primary.icon, pX + 58, btnY + oy + btnH / 2, 46, dark ? '#0A1626' : primary.enabled ? primary.color : '#7F9AB5', 2.8);
  drawText(ctx, primary.label, pX + pW / 2 + 22, btnY + oy + btnH / 2 + 2, {
    size: 40, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: pW - 130, minSize: 28,
  });
  if (primary.enabled) ui.hit('home:primary', pX, btnY, pW, btnH, primary.action, 'primary');

  // 右侧：试飞 / 回收 小游戏入口（回收解锁后才显示）
  const miniSpecs: Array<{ id: 'challenge:flight' | 'challenge:landing'; label: string; icon: IconName; color: string; action: () => void }> = [
    { id: 'challenge:flight', label: '试飞', icon: 'flight', color: COLORS.cyan, action: () => host.startChallenge('flight') },
  ];
  if (state.facilities.asds.built) {
    miniSpecs.push({ id: 'challenge:landing', label: '回收', icon: 'landing', color: COLORS.green, action: () => host.startChallenge('landing') });
  }
  const mW = 192;
  const mGap = 12;
  let mx = W - 20 - miniSpecs.length * mW - (miniSpecs.length - 1) * mGap;
  for (const m of miniSpecs) {
    const pressed = host.pressedId === m.id;
    const my = btnY + (pressed ? 3 : 0);
    const g = ctx.createLinearGradient(0, btnY, 0, btnY + btnH);
    g.addColorStop(0, pressed ? hexA(m.color, 0.26) : hexA(m.color, 0.14));
    g.addColorStop(1, 'rgba(10,26,44,0.95)');
    drawRoundRect(ctx, mx, my, mW, btnH, {
      radius: 26,
      fill: g,
      stroke: hexA(m.color, 0.62),
      lw: 2.2,
      shadowColor: hexA(m.color, 0.2),
      shadowBlur: 14,
      shadowY: 4,
    });
    drawIcon(ctx, m.icon, mx + mW / 2, my + 32, 44, m.color, 2.7);
    drawText(ctx, m.label, mx + mW / 2, my + 70, { size: 23, weight: 800, color: '#E6F6FF', align: 'center', baseline: 'middle' });
    // 就绪光点
    const blink = 0.55 + 0.45 * Math.sin(time * 4.4 + mx);
    ctx.save();
    ctx.fillStyle = COLORS.green;
    ctx.shadowColor = COLORS.green;
    ctx.shadowBlur = 12 * blink;
    ctx.beginPath();
    ctx.arc(mx + mW - 26, my + 22, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ui.hit(m.id, mx, btnY, mW, btnH, m.action, 'mini');
    mx += mW + mGap;
  }

  // ---------- 4) 建筑升级抽屉 ----------
  if (host.drawer) {
    const fid = host.drawer;
    const def = FACILITIES[fid];
    if (def && state.facilities[fid]?.built) {
      const at = clamp((time - host.drawerAt) / 0.24, 0, 1);
      const oyDrawer = (1 - easeOutCubic(at)) * (tabY - Math.round(H * 0.54));
      drawDrawer(ctx, ui, host, fid, tabY, oyDrawer, W, H);
    }
  }

  // ---------- 5) 发射配置浮层 ----------
  if (host.configOpen) {
    const at = clamp((time - host.configAt) / 0.16, 0, 1);
    drawConfigPanel(ctx, ui, host, safeTop, at, W);
  }

  // ---------- 6) 随机事件精简选择卡 ----------
  if (host.eventOpen && activeEvent) {
    const at = clamp((time - host.eventAt) / 0.16, 0, 1);
    drawEventPanel(ctx, ui, host, safeTop, at, W, activeEvent.id);
  }

  return 0;
}

function priceTextOf(cost: { cash?: number; science?: number; rep?: number }): string {
  const parts: string[] = [];
  if (cost.cash && cost.cash > 0) parts.push(`¥${formatCompact(Math.floor(cost.cash))}`);
  if (cost.science && cost.science > 0) parts.push(`科${formatCompact(Math.floor(cost.science))}`);
  if (cost.rep && cost.rep > 0) parts.push(`誉${formatCompact(Math.floor(cost.rep))}`);
  return parts.join(' ');
}

function drawDrawer(ctx: Ui['ctx'], ui: Ui, host: HomeHost, fid: FacilityId, tabY: number, oy: number, W: number, H: number): void {
  const def = FACILITIES[fid];
  const sim = host.sim;
  const state = host.state;
  const stats = host.stats;
  const top0 = Math.round(H * 0.54);
  const h = tabY - top0;
  const top = top0 + oy;
  if (top >= tabY - 4) return;

  // 抽屉背板
  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, 'rgba(14,34,58,0.985)');
  g.addColorStop(0.5, 'rgba(9,24,43,0.985)');
  g.addColorStop(1, 'rgba(6,16,30,0.995)');
  drawRoundRect(ctx, 0, top, W, h + 48, {
    radius: 46,
    fill: g,
    stroke: 'rgba(110,200,245,0.45)',
    lw: 2.4,
    shadowColor: 'rgba(0,0,0,0.55)',
    shadowBlur: 36,
    shadowY: -8,
  });
  drawLine(ctx, 60, top + 3, W - 60, top + 3, 'rgba(120,220,255,0.28)', 2);
  // 抓手
  drawRoundRect(ctx, W / 2 - 46, top + 16, 92, 8, { radius: 4, fill: 'rgba(150,210,245,0.4)' });

  // 头部：图样 + 短名 + 等级
  const headY = top + 44;
  const color = '#47D1FF';
  drawRoundRect(ctx, 32, headY, 88, 88, { radius: 24, fill: 'rgba(10,28,48,0.95)', stroke: hexA(color, 0.6), lw: 2.2 });
  drawIcon(ctx, facilityIcon(fid), 76, headY + 44, 56, color, 2.8);
  const lv = stats.facilityLevel[fid] ?? 0;
  drawText(ctx, FACILITY_SHORT[fid] ?? def.shortName, 142, headY + 46, { size: 40, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: 430, minSize: 30 });
  drawText(ctx, `Lv.${lv}`, 142, headY + 88, { size: 28, weight: 800, color: COLORS.amberBright, baseline: 'middle' });

  // 批量切换 ×1 ×5 ×10 ×MAX
  const batchY = headY + 104;
  const bw = 108;
  const bh = 56;
  let bx = 32;
  for (const b of BATCHES) {
    const on = host.batch === b;
    const pressed = host.pressedId === `drawer:batch:${b}`;
    drawRoundRect(ctx, bx, batchY + (pressed ? 2 : 0), bw, bh, {
      radius: 18,
      fill: on ? hexA(COLORS.amberBright, 0.92) : 'rgba(14,36,60,0.9)',
      stroke: on ? '#FFE9B0' : 'rgba(110,180,225,0.35)',
      lw: 2,
      shadowColor: on ? hexA(COLORS.amberBright, 0.35) : undefined,
      shadowBlur: on ? 14 : 0,
      shadowY: on ? 2 : 0,
    });
    drawText(ctx, b === 'max' ? 'MAX' : `×${b}`, bx + bw / 2, batchY + bh / 2 + (pressed ? 2 : 0) + 1, {
      size: 28, weight: 800, color: on ? '#1A1206' : '#BFE0F5', align: 'center', baseline: 'middle',
    });
    ui.hit(`drawer:batch:${b}`, bx, batchY, bw, bh, () => host.setBatch(b), 'batch');
    bx += bw + 10;
  }
  // 关闭按钮（右上）
  const closeX = W - 32 - 72;
  const closeY = headY + 8;
  const closePressed = host.pressedId === 'drawer:close';
  drawRoundRect(ctx, closeX, closeY + (closePressed ? 2 : 0), 72, 72, {
    radius: 36,
    fill: 'rgba(20,44,70,0.9)',
    stroke: 'rgba(140,210,245,0.45)',
    lw: 2,
  });
  drawIcon(ctx, 'close', closeX + 36, closeY + 36 + (closePressed ? 2 : 0), 32, '#CFEAFF', 3);
  ui.hit('drawer:close', closeX - 8, closeY - 8, 88, 88, () => host.closeDrawers(), 'close');

  // 三轨升级按钮
  const rowsTop = batchY + bh + 22;
  const avail = top + h - 26 - rowsTop;
  const gap = 14;
  const rowH = clamp((avail - gap * 2) / 3, 112, 168);
  for (let i = 0; i < def.tracks.length && i < 3; i++) {
    const tr = def.tracks[i];
    const st = sim.facilityTrackStatus(fid, i);
    const bs = sim.facilityTrackBatchStatus(fid, i, host.batch);
    const ry = rowsTop + i * (rowH + gap);
    const tcol = TRACK_COLOR[tr.id] ?? COLORS.cyan;
    const maxed = st.level >= st.maxLevel;
    const can = !maxed && bs.affordable && bs.levels > 0;
    const id = `drawer:track:${i}`;
    const pressed = host.pressedId === id;
    const py = pressed ? 3 : 0;
    const rg = ctx.createLinearGradient(0, ry, 0, ry + rowH);
    rg.addColorStop(0, can ? hexA(tcol, 0.2) : 'rgba(14,34,58,0.92)');
    rg.addColorStop(1, can ? 'rgba(12,34,56,0.96)' : 'rgba(9,22,40,0.94)');
    drawRoundRect(ctx, 28, ry + py, W - 56, rowH, {
      radius: 28,
      fill: rg,
      stroke: can ? hexA(tcol, 0.72) : maxed ? hexA(COLORS.amberBright, 0.5) : 'rgba(95,135,170,0.32)',
      lw: can ? 2.6 : 2,
      shadowColor: can ? hexA(tcol, 0.2) : 'rgba(0,0,0,0.3)',
      shadowBlur: can ? 16 : 8,
      shadowY: 4,
    });
    const cy = ry + py + rowH / 2;
    // 图标徽章
    drawRoundRect(ctx, 48, cy - 36, 72, 72, {
      radius: 22,
      fill: 'rgba(8,22,40,0.9)',
      stroke: hexA(tcol, can ? 0.8 : 0.35),
      lw: 2,
    });
    drawIcon(ctx, TRACK_ICON[tr.id] ?? 'boost', 84, cy, 42, can ? tcol : hexA(tcol, 0.62), 2.6);
    // 短名 + 等级
    drawText(ctx, TRACK_SHORT[tr.id] ?? tr.name, 142, cy - 18, { size: 36, weight: 900, color: can ? '#F2FAFF' : '#B9D0E4', baseline: 'middle' });
    const lvText = bs.levels > 1 && !maxed ? `Lv.${st.level} → ${Math.min(st.maxLevel, st.level + bs.levels)}` : `Lv.${st.level}/${st.maxLevel}`;
    drawText(ctx, lvText, 142, cy + 24, { size: 26, weight: 700, color: can ? hexA(tcol, 0.95) : '#8FB0CC', baseline: 'middle', maxWidth: 380, minSize: 20 });
    // 大价格（右对齐）
    const priceCol = maxed ? COLORS.amberBright : bs.affordable ? '#8CFFD2' : '#8FA8C0';
    const priceLabel = maxed ? 'MAX' : `¥${formatCompact(Math.ceil(bs.total))}`;
    drawText(ctx, priceLabel, W - 70, cy - 14, { size: 48, weight: 900, color: priceCol, align: 'right', baseline: 'middle', maxWidth: 330, minSize: 32 });
    if (!maxed) {
      drawText(ctx, bs.levels > 1 ? `+${bs.levels}` : '▲', W - 70, cy + 30, { size: 24, weight: 800, color: bs.affordable ? '#8CFFD2' : '#6F8CA8', align: 'right', baseline: 'middle' });
    }
    ui.hit(id, 28, ry, W - 56, rowH, () => {
      if (maxed) { host.sfx('error'); return; }
      const res = sim.upgradeFacilityTrackBatch(fid, i, host.batch);
      if (res.ok) { host.sfx('upgrade'); host.saveSoon(); }
      else { host.sfx('error'); host.toast(res.reason || '资金不足', COLORS.amber); }
    }, 'track');
  }
}

function drawConfigPanel(ctx: Ui['ctx'], ui: Ui, host: HomeHost, safeTop: number, at: number, W: number): void {
  const state = host.state;
  const sim = host.sim;
  // 点击面板外关闭（不发声）
  ui.hit('overlay:mask', 0, 0, W, ui.h, () => host.closeDrawers(), 'overlay-mask');
  const w = 660;
  const x = 24;
  const y = safeTop + 96 + 76 + (1 - easeOutCubic(at)) * 14;
  const h = 452;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * at;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#122A46');
  g.addColorStop(0.6, '#0B1E35');
  g.addColorStop(1, '#081627');
  drawRoundRect(ctx, x, y, w, h, {
    radius: 32,
    fill: g,
    stroke: 'rgba(110,200,245,0.55)',
    lw: 2.4,
    shadowColor: 'rgba(0,0,0,0.55)',
    shadowBlur: 30,
    shadowY: 12,
  });
  const padX = x + 24;
  const innerW = w - 48;

  // 发射协议
  drawText(ctx, '发射协议', padX + 4, y + 40, { size: 25, weight: 700, color: '#8FB4D4', baseline: 'middle' });
  const protos: ProtocolId[] = ['fast', 'standard', 'strict'];
  const pw = Math.floor((innerW - 2 * 10) / 3);
  for (let i = 0; i < protos.length; i++) {
    const pid = protos[i];
    const on = state.protocol === pid;
    const px = padX + i * (pw + 10);
    const py = y + 58;
    const pressed = host.pressedId === `config:protocol:${pid}`;
    drawRoundRect(ctx, px, py + (pressed ? 2 : 0), pw, 64, {
      radius: 20,
      fill: on ? hexA(COLORS.amberBright, 0.9) : 'rgba(14,36,60,0.9)',
      stroke: on ? '#FFE9B0' : 'rgba(110,180,225,0.32)',
      lw: 2,
    });
    drawText(ctx, PROTOCOL_SHORT[pid], px + pw / 2, py + 32 + (pressed ? 2 : 0) + 1, { size: 30, weight: 800, color: on ? '#1A1206' : '#C6E2F6', align: 'center', baseline: 'middle' });
    ui.hit(`config:protocol:${pid}`, px, py, pw, 64, () => {
      const res = sim.setProtocol(pid);
      if (res.ok) { host.sfx('click'); host.saveSoon(); } else { host.sfx('error'); host.toast(res.reason || '', COLORS.amber); }
    }, 'config');
  }

  // 风险档位
  drawText(ctx, '风险档位', padX + 4, y + 158, { size: 25, weight: 700, color: '#8FB4D4', baseline: 'middle' });
  const rw = Math.floor((innerW - 4 * 8) / 5);
  for (let t = 0; t <= 4; t++) {
    const tier = t as RiskTier;
    const def = RISK_TIERS[tier];
    if (!def) continue;
    const on = state.riskTier === tier;
    const px = padX + t * (rw + 8);
    const py = y + 176;
    const pressed = host.pressedId === `config:risk:${tier}`;
    drawRoundRect(ctx, px, py + (pressed ? 2 : 0), rw, 60, {
      radius: 18,
      fill: on ? hexA(def.color, 0.9) : 'rgba(14,36,60,0.9)',
      stroke: on ? hexA(def.color, 1) : hexA(def.color, 0.34),
      lw: 2,
    });
    drawText(ctx, riskShort(tier), px + rw / 2, py + 30 + (pressed ? 2 : 0) + 1, { size: 28, weight: 800, color: on ? '#08141F' : hexA(def.color, 0.92), align: 'center', baseline: 'middle' });
    ui.hit(`config:risk:${tier}`, px, py, rw, 60, () => {
      const res = sim.setRiskTier(tier);
      if (res.ok) { host.sfx('click'); host.saveSoon(); } else { host.sfx('error'); host.toast(res.reason || '', COLORS.amber); }
    }, 'config');
  }

  // 发射保险 / 自动发射 开关行
  const rows: Array<{ key: 'insurance' | 'auto'; label: string; icon: IconName; color: string; on: boolean; toggle: () => void }> = [
    { key: 'insurance', label: '发射保险', icon: 'shield', color: COLORS.green, on: state.insuranceEnabled, toggle: () => { sim.setInsuranceEnabled(!state.insuranceEnabled); host.saveSoon(); } },
    { key: 'auto', label: '自动发射', icon: 'rocket', color: COLORS.cyan, on: state.autoLaunch, toggle: () => { sim.setAutoLaunch(!state.autoLaunch); host.saveSoon(); } },
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = y + 254 + i * 94;
    const rx = padX;
    const pressed = host.pressedId === `config:${r.key}`;
    drawRoundRect(ctx, rx, ry + (pressed ? 2 : 0), innerW, 80, {
      radius: 24,
      fill: 'rgba(14,36,60,0.72)',
      stroke: r.on ? hexA(r.color, 0.4) : 'rgba(95,135,170,0.28)',
      lw: 2,
    });
    drawIcon(ctx, r.icon, rx + 46, ry + 40, 40, r.on ? r.color : '#7E97B0', 2.6);
    drawText(ctx, r.label, rx + 88, ry + 42, { size: 34, weight: 800, color: r.on ? '#F2FAFF' : '#B7C8DA', baseline: 'middle' });
    drawText(ctx, r.on ? '开启' : '关闭', rx + innerW - 44 - 132 - 26, ry + 42, { size: 28, weight: 700, color: r.on ? '#8CFFD2' : '#8FA3B8', align: 'right', baseline: 'middle' });
    drawSwitch(ctx, rx + innerW - 44 - 132, ry + 6, r.on);
    ui.hit(`config:${r.key}`, rx, ry, innerW, 80, () => {
      r.toggle();
    }, 'config');
  }
  ctx.restore();
}

function drawEventPanel(ctx: Ui['ctx'], ui: Ui, host: HomeHost, safeTop: number, at: number, W: number, eventId: string): void {
  const def = MANAGEMENT_EVENTS.find((e) => e.id === eventId);
  if (!def) return;
  ui.hit('overlay:mask', 0, 0, W, ui.h, () => host.closeDrawers(), 'overlay-mask');
  const w = 860;
  const x = (W - w) / 2;
  const y = safeTop + 96 + 76 + (1 - easeOutCubic(at)) * 14;
  const optH = 128;
  const h = 120 + 2 * (optH + 12) + 70;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * at;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#142A3E');
  g.addColorStop(0.55, '#0C1D31');
  g.addColorStop(1, '#081626');
  drawRoundRect(ctx, x, y, w, h, {
    radius: 34,
    fill: g,
    stroke: hexA(def.color, 0.7),
    lw: 2.6,
    shadowColor: 'rgba(0,0,0,0.55)',
    shadowBlur: 34,
    shadowY: 14,
  });
  // 标题 + 来源
  drawIcon(ctx, 'warning', x + 56, y + 58, 40, def.color, 2.6);
  drawText(ctx, def.title, x + 92, y + 60, { size: 40, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: w - 220, minSize: 30 });
  // 关闭
  const closeX = x + w - 92;
  drawRoundRect(ctx, closeX, y + 26, 64, 64, { radius: 32, fill: 'rgba(20,44,70,0.9)', stroke: 'rgba(140,210,245,0.45)', lw: 2 });
  drawIcon(ctx, 'close', closeX + 32, y + 58, 28, '#CFEAFF', 3);
  ui.hit('event:close', closeX - 8, y + 18, 80, 80, () => host.closeDrawers(), 'close');

  for (let i = 0; i < def.options.length && i < 2; i++) {
    const opt = def.options[i];
    const oy = y + 108 + i * (optH + 12);
    const ox = x + 28;
    const ow = w - 56;
    const id = `event:opt:${opt.id}`;
    const pressed = host.pressedId === id;
    const py = pressed ? 3 : 0;
    const og = ctx.createLinearGradient(0, oy, 0, oy + optH);
    og.addColorStop(0, hexA(def.color, 0.2));
    og.addColorStop(1, 'rgba(12,32,54,0.96)');
    drawRoundRect(ctx, ox, oy + py, ow, optH, {
      radius: 26,
      fill: og,
      stroke: hexA(def.color, 0.62),
      lw: 2.4,
      shadowColor: hexA(def.color, 0.18),
      shadowBlur: 14,
      shadowY: 4,
    });
    drawText(ctx, opt.label, ox + 32, oy + py + 46, { size: 36, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: ow - 110, minSize: 28 });
    const chips = optionEffectChips(opt).join('  ·  ');
    if (chips) drawText(ctx, chips, ox + 32, oy + py + 94, { size: 26, weight: 700, color: hexA(def.color, 0.96), baseline: 'middle', maxWidth: ow - 120, minSize: 20 });
    drawIcon(ctx, 'arrow-right', ox + ow - 44, oy + py + optH / 2, 34, def.color, 2.8);
    ui.hit(id, ox, oy, ow, optH, () => {
      const res = host.sim.resolveManagementEvent(opt.id);
      if (res.ok) { host.sfx('contract'); host.closeDrawers(); host.saveSoon(); }
      else { host.sfx('error'); host.toast(res.reason || '', COLORS.amber); host.closeDrawers(); }
    }, 'event-opt');
  }
  // 暂缓
  const sy = y + h - 60;
  drawText(ctx, '暂缓', x + w / 2, sy + 14, { size: 28, weight: 700, color: '#8FAECB', align: 'center', baseline: 'middle' });
  ui.hit('event:skip', x + w / 2 - 130, sy - 18, 260, 60, () => {
    host.sim.skipManagementEvent();
    host.closeDrawers();
    host.saveSoon();
  }, 'event-skip');
  ctx.restore();
}
