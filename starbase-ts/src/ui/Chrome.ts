import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText, drawLine, formatCompact } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import type { ModalKind, TabId, UiHost } from './UIKit';
import { prestigeEligible, prestigeGain } from '../core/formulas';

/** 顶栏高度（安全区下方）。 */
export const TOP_H = 96;
/** 底部导航栏高度。 */
export const TAB_H = 124;
/** 首页底部操作条高度。 */
/** R1：首页不再有整条操作栏，ACTION_H 作为场景带与底部导航之间的贴边安全缝。 */
export const ACTION_H = 12;

export const TABS: Array<{ id: TabId; label: string; icon: IconName }> = [
  { id: 'supplies', label: '商店', icon: 'supplies' },
  { id: 'missions', label: '星球', icon: 'orbit' },
  { id: 'home', label: '发射场', icon: 'rocket' },
  { id: 'hangar', label: '研发', icon: 'hangar' },
  { id: 'orbit', label: '控制中心', icon: 'radar' },
];

function shortNum(n: number): string {
  return formatCompact(Math.max(0, Math.floor(n)));
}

export function renderTopBar(ctx: Ctx, W: number, safeTop: number, host: UiHost, onGear: () => void): void {
  // 避让微信右上胶囊：安全区顶已含胶囊高度；若胶囊下沿仍压到资源条，则整体再下移。
  const cap = host.safe.capsule;
  const capBottom = cap ? cap.y + cap.height + 12 : 0;
  const y = Math.max(safeTop + 16, capBottom + 16);
  const h = 64;
  // 顶部渐隐暗幕（让胶囊与场景自然融合）
  const g = ctx.createLinearGradient(0, safeTop - 4, 0, safeTop + TOP_H + 20);
  g.addColorStop(0, 'rgba(4,10,20,0.92)');
  g.addColorStop(0.72, 'rgba(4,10,20,0.55)');
  g.addColorStop(1, 'rgba(4,10,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, safeTop - 4, W, TOP_H + 24);

  const state = host.state;
  const rate = host.stats.publicCashPerSec * 60;
  const cashText = shortNum(state.cash);
  const scienceText = shortNum(state.science);
  const repText = shortNum(state.reputation);
  const km = state.flags.bestFlightAltitudeKm ?? 0;

  const pill = (x: number, w: number, icon: IconName, value: string, color: string, unit?: string) => {
    drawRoundRect(ctx, x, y, w, h, {
      radius: h / 2,
      fill: 'rgba(8,22,38,0.86)',
      stroke: 'rgba(110,190,240,0.3)',
      lw: 1.8,
      shadowColor: 'rgba(0,0,0,0.35)',
      shadowBlur: 10,
      shadowY: 3,
    });
    const isz = icon === 'cash' ? 36 : 30;
    drawIcon(ctx, icon, x + 32, y + h / 2, isz, color, 2.6);
    drawText(ctx, value, x + (unit ? 56 : 58), y + h / 2 + 1, {
      size: icon === 'cash' ? 36 : 30, weight: 800, color: '#F2FAFF', baseline: 'middle',
      maxWidth: w - (unit ? 104 : 74), minSize: 22,
    });
    if (unit) {
      drawText(ctx, unit, x + w - 16, y + h / 2 + 3, { size: 20, weight: 800, color: hexUnit(color), align: 'right', baseline: 'middle' });
    }
  };

  // 左组：有效航程（KM）｜科研｜声誉
  pill(20, 232, 'rocket', km.toFixed(1), '#9DE7FF', 'KM');
  pill(20 + 244, 164, 'science', scienceText, '#47D1FF');
  pill(20 + 244 + 176, 148, 'rep', repText, '#FF9BB0');

  // 中组：发射场名称 + 每分钟收益
  const cx = 612;
  const siteName = state.facilities.pad2_deep.built ? '星港 · 深空发射场' : '星港发射场';
  drawRoundRect(ctx, cx, y, 184, h, {
    radius: 20,
    fill: 'rgba(8,22,38,0.72)',
    stroke: 'rgba(110,190,240,0.22)',
    lw: 1.6,
  });
  drawText(ctx, siteName, cx + 92, y + 22, { size: 25, weight: 800, color: '#E6F6FF', align: 'center', baseline: 'middle', maxWidth: 168, minSize: 18 });
  drawText(ctx, `每分钟收益 +${shortNum(rate)}`, cx + 92, y + 46, { size: 21, weight: 800, color: '#6EE7A8', align: 'center', baseline: 'middle', maxWidth: 168, minSize: 14 });

  // 右组：现金（避让右上胶囊后仍保持右对齐）
  pill(806, 186, 'cash', cashText, '#F2B84B');

  // 设置齿轮（最右，最小组件，避让右上胶囊与安全区）
  const gx = W - 20 - 56;
  const pressed = host.pressedId === 'top:settings';
  drawRoundRect(ctx, gx, y + 4 + (pressed ? 2 : 0), 56, 56, {
    radius: 18,
    fill: 'rgba(10,28,48,0.9)',
    stroke: 'rgba(110,190,240,0.42)',
    lw: 2,
    shadowColor: 'rgba(0,0,0,0.35)',
    shadowBlur: 10,
    shadowY: 3,
  });
  drawIcon(ctx, 'gear', gx + 28, y + 32 + (pressed ? 2 : 0), 36, '#BFE6FF', 2.6);
  host.hits.push({ id: 'top:settings', x: gx - 6, y: y - 2, w: 68, h: 68, kind: 'tab', onClick: onGear });
}

/** 单位字符的柔和着色（保持数值高亮不被稀释）。 */
function hexUnit(base: string): string {
  return base === '#9DE7FF' ? 'rgba(157,231,255,0.72)' : 'rgba(242,250,255,0.6)';
}

/** 渐进显露：未到阶段的页签只显示锁点，不提前展示次级细节。 */
export function tabLocks(state: UiHost['state']): Partial<Record<TabId, string>> {
  const locks: Partial<Record<TabId, string>> = {};
  if (state.launchesTotal < 1) {
    locks.missions = '首次发射解锁';
  }
  if (!state.facilities.vab.built && state.launchesTotal < 4) {
    locks.orbit = '总装楼解锁';
  }
  return locks;
}

export function renderTabBar(ctx: Ctx, W: number, H: number, safeBottom: number, host: UiHost, active: TabId, onTab: (t: TabId) => void): number {
  const tabY = H - safeBottom - TAB_H;
  const g = ctx.createLinearGradient(0, tabY, 0, H);
  g.addColorStop(0, 'rgba(8,22,40,0.97)');
  g.addColorStop(1, 'rgba(4,12,24,0.99)');
  ctx.fillStyle = g;
  ctx.fillRect(0, tabY, W, TAB_H + safeBottom);
  drawLine(ctx, 0, tabY, W, tabY, 'rgba(71,209,255,0.22)', 2);

  const cellW = W / TABS.length;
  const locks = tabLocks(host.state);
  for (let i = 0; i < TABS.length; i++) {
    const t = TABS[i];
    const cx = cellW * i + cellW / 2;
    const on = t.id === active;
    const lock = locks[t.id];
    const pressed = host.pressedId === `tab:${t.id}`;
    if (on) {
      const rg = ctx.createRadialGradient(cx, tabY + 44, 2, cx, tabY + 44, 74);
      rg.addColorStop(0, 'rgba(71,209,255,0.26)');
      rg.addColorStop(1, 'rgba(71,209,255,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(cx - 76, tabY + 2, 152, TAB_H - 2);
      drawRoundRect(ctx, cx - 30, tabY + 8, 60, 6, { radius: 3, fill: '#47D1FF', shadowColor: 'rgba(71,209,255,0.7)', shadowBlur: 12, shadowY: 0 });
    }
    const color = lock ? '#3F5873' : on ? '#5FDCFF' : '#7C97B4';
    drawIcon(ctx, t.icon, cx, tabY + 48 + (pressed ? 2 : 0), 48, color, on ? 2.9 : 2.3);
    drawText(ctx, t.label, cx, tabY + 96 + (pressed ? 2 : 0), { size: 23, weight: on ? 800 : 600, color: lock ? '#3F5873' : on ? '#D6F4FF' : '#7C97B4', align: 'center', baseline: 'middle' });
    if (lock) {
      // 简洁锁点：只提示未到阶段，不展示次级细节
      drawRoundRect(ctx, cx + 18, tabY + 22, 34, 34, { radius: 17, fill: 'rgba(8,20,36,0.96)', stroke: 'rgba(100,140,175,0.4)', lw: 1.6 });
      drawIcon(ctx, 'lock', cx + 35, tabY + 39, 22, '#6D89A6', 2.6);
    }
    host.hits.push({
      id: `tab:${t.id}`, x: cellW * i, y: tabY, w: cellW, h: TAB_H, kind: 'tab',
      onClick: () => {
        if (lock) { host.sfx('error'); host.toast(lock, '#8FB4D4'); return; }
        onTab(t.id);
      },
    });
  }
  return tabY;
}

export function renderToast(ctx: Ctx, W: number, baseY: number, text: string, color: string, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.font = `700 28px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
  const tw = Math.min(W - 120, ctx.measureText(text).width + 76);
  const x = (W - tw) / 2;
  const y = baseY - 68;
  drawRoundRect(ctx, x, y, tw, 58, {
    radius: 29,
    fill: 'rgba(6,18,32,0.94)',
    stroke: color,
    lw: 2,
    shadowColor: 'rgba(0,0,0,0.45)',
    shadowBlur: 16,
    shadowY: 4,
  });
  drawText(ctx, text, W / 2, y + 30, { size: 28, weight: 700, color, align: 'center', baseline: 'middle', maxWidth: tw - 48, minSize: 22 });
  ctx.restore();
}

/** 现代标准圆角开关：开=青绿轨道+白钮靠右；关=深蓝灰轨道+浅灰钮靠左。 */
export const SWITCH_W = 132;
export const SWITCH_H = 68;
export function switchKnobCenter(x: number, y: number, on: boolean): { x: number; y: number } {
  return { x: on ? x + SWITCH_W - 36 : x + 36, y: y + SWITCH_H / 2 };
}
export function drawSwitch(ctx: Ctx, x: number, y: number, on: boolean): void {
  const w = SWITCH_W;
  const h = SWITCH_H;
  const r = h / 2;
  if (on) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#46EBA6');
    g.addColorStop(1, '#1FB57A');
    drawRoundRect(ctx, x, y, w, h, {
      radius: r,
      fill: g,
      stroke: 'rgba(180,255,225,0.85)',
      lw: 2,
      shadowColor: 'rgba(60,227,154,0.45)',
      shadowBlur: 16,
      shadowY: 0,
    });
    const { x: kx, y: ky } = switchKnobCenter(x, y, true);
    drawRoundRect(ctx, kx - 26, ky - 24, 52, 52, {
      radius: 26,
      fill: '#FFFFFF',
      shadowColor: 'rgba(6,40,30,0.45)',
      shadowBlur: 10,
      shadowY: 3,
    });
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(kx - 7, ky - 8, 8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawRoundRect(ctx, x, y, w, h, {
      radius: r,
      fill: '#14263C',
      stroke: 'rgba(120,160,200,0.38)',
      lw: 2,
    });
    const { x: kx, y: ky } = switchKnobCenter(x, y, false);
    drawRoundRect(ctx, kx - 24, ky - 22, 48, 48, {
      radius: 24,
      fill: '#A9BCCF',
      shadowColor: 'rgba(0,0,0,0.4)',
      shadowBlur: 8,
      shadowY: 3,
    });
  }
}

export interface ModalActions {
  close: () => void;
  offlineDouble: () => void;
  offlineClaim: () => void;
  prestigeConfirm: () => void;
}

export function renderModal(ctx: Ctx, W: number, H: number, host: UiHost, modal: ModalKind, actions: ModalActions): void {
  if (!modal) return;
  ctx.save();
  ctx.fillStyle = 'rgba(2,7,15,0.74)';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  host.hits.push({ id: 'modal:mask', x: 0, y: 0, w: W, h: H, kind: 'mask' });
  if (modal === 'settings') renderSettings(ctx, W, H, host, actions);
  else if (modal === 'offline') renderOffline(ctx, W, H, host, actions);
  else if (modal === 'prestige') renderPrestige(ctx, W, H, host, actions);
}

function card(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#12273F');
  g.addColorStop(0.6, '#0B1B2F');
  g.addColorStop(1, '#081524');
  drawRoundRect(ctx, x, y, w, h, {
    radius: 40,
    fill: g,
    stroke: 'rgba(110,200,245,0.5)',
    lw: 2.4,
    shadowColor: 'rgba(0,0,0,0.6)',
    shadowBlur: 40,
    shadowY: 16,
  });
}

function closeButton(ctx: Ctx, host: UiHost, x: number, y: number, actions: ModalActions): void {
  const pressed = host.pressedId === 'modal:close';
  drawRoundRect(ctx, x, y + (pressed ? 2 : 0), 72, 72, {
    radius: 36,
    fill: 'rgba(20,44,70,0.9)',
    stroke: 'rgba(140,210,245,0.45)',
    lw: 2,
  });
  drawIcon(ctx, 'close', x + 36, y + 36 + (pressed ? 2 : 0), 34, '#CFEAFF', 3);
  host.hits.push({ id: 'modal:close', x: x - 10, y: y - 10, w: 92, h: 92, kind: 'close', onClick: actions.close });
}

function renderSettings(ctx: Ctx, W: number, H: number, host: UiHost, actions: ModalActions): void {
  const w = 864;
  const h = 704;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  card(ctx, x, y, w, h);
  drawText(ctx, '设置', x + 56, y + 84, { size: 46, weight: 800, color: '#F2FAFF', baseline: 'middle' });
  closeButton(ctx, host, x + w - 56 - 72, y + 48, actions);
  drawLine(ctx, x + 44, y + 136, x + w - 44, y + 136, 'rgba(110,190,240,0.18)', 2);

  const rows: Array<{ key: 'bgm' | 'sfx' | 'haptics'; label: string; icon: IconName; color: string }> = [
    { key: 'bgm', label: '背景音乐', icon: 'boost', color: '#47D1FF' },
    { key: 'sfx', label: '游戏音效', icon: 'radar', color: '#F2B84B' },
    { key: 'haptics', label: '触感震动', icon: 'core', color: '#3CE39A' },
  ];
  const rowH = 152;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = y + 164 + i * (rowH + 16);
    const rx = x + 40;
    const rw = w - 80;
    const on = host.settings[r.key];
    drawRoundRect(ctx, rx, ry, rw, rowH, {
      radius: 30,
      fill: 'rgba(16,38,62,0.78)',
      stroke: on ? 'rgba(110,200,245,0.32)' : 'rgba(90,120,150,0.22)',
      lw: 2,
    });
    // 图标徽章
    drawRoundRect(ctx, rx + 26, ry + rowH / 2 - 38, 76, 76, {
      radius: 22,
      fill: 'rgba(10,24,42,0.9)',
      stroke: on ? r.color : 'rgba(110,140,170,0.4)',
      lw: 2,
    });
    drawIcon(ctx, r.icon, rx + 64, ry + rowH / 2, 42, on ? r.color : '#7E97B0', 2.5);
    drawText(ctx, r.label, rx + 126, ry + rowH / 2 + 2, { size: 40, weight: 700, color: on ? '#F2FAFF' : '#B7C8DA', baseline: 'middle' });
    // 状态字：开关轨道左侧外缘右对齐
    const swX = rx + rw - 44 - 132;
    drawText(ctx, on ? '开启' : '关闭', swX - 26, ry + rowH / 2 + 2, { size: 30, weight: 700, color: on ? '#8CFFD2' : '#8FA3B8', align: 'right', baseline: 'middle' });
    drawSwitch(ctx, swX, ry + rowH / 2 - 34, on);
    host.hits.push({
      id: `setting:${r.key}`,
      x: rx,
      y: ry,
      w: rw,
      h: rowH,
      kind: 'setting',
      onClick: () => host.setSetting(r.key, !host.settings[r.key]),
    });
  }
}

function fmtDuration(sec: number): string {
  const totalMin = Math.max(0, Math.floor(sec / 60));
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (hh > 0) return `${hh} 小时 ${mm} 分`;
  return `${Math.max(1, mm)} 分钟`;
}

function renderOffline(ctx: Ctx, W: number, H: number, host: UiHost, actions: ModalActions): void {
  const r = host.state.pendingOfflineReport;
  const w = 856;
  const h = 820;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  card(ctx, x, y, w, h);
  const cx = W / 2;
  // 图标
  const glow = ctx.createRadialGradient(cx, y + 128, 4, cx, y + 128, 110);
  glow.addColorStop(0, 'rgba(71,209,255,0.35)');
  glow.addColorStop(1, 'rgba(71,209,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, y + 128, 110, 0, Math.PI * 2);
  ctx.fill();
  drawRoundRect(ctx, cx - 58, y + 70, 116, 116, {
    radius: 34,
    fill: 'rgba(12,34,56,0.95)',
    stroke: 'rgba(110,220,255,0.75)',
    lw: 2.6,
  });
  drawIcon(ctx, 'offline', cx, y + 128, 66, '#6FDCFF', 2.8);
  drawText(ctx, '离线收益', cx, y + 240, { size: 46, weight: 800, color: '#F2FAFF', align: 'center', baseline: 'middle' });
  if (!r) {
    closeButton(ctx, host, x + w - 56 - 72, y + 48, actions);
    return;
  }
  drawText(ctx, fmtDuration(r.elapsedSec), cx, y + 298, { size: 28, weight: 600, color: '#8FB4D4', align: 'center', baseline: 'middle' });

  // 大数字
  drawText(ctx, `+¥${shortNum(r.cash)}`, cx, y + 410, { size: 104, weight: 900, color: '#7CFFC4', align: 'center', baseline: 'middle' });
  // 科研 / 声誉胶囊
  const pill = (px: number, icon: IconName, text: string, color: string) => {
    drawRoundRect(ctx, px, y + 482, 240, 62, { radius: 31, fill: 'rgba(10,26,44,0.9)', stroke: 'rgba(110,190,240,0.3)', lw: 2 });
    drawIcon(ctx, icon, px + 38, y + 513, 32, color, 2.6);
    drawText(ctx, text, px + 68, y + 514, { size: 34, weight: 800, color: '#EAF7FF', baseline: 'middle' });
  };
  pill(cx - 252, 'science', `+${shortNum(r.science)}`, '#47D1FF');
  pill(cx + 12, 'rep', `+${shortNum(r.rep)}`, '#FF9BB0');

  const autoN = Math.round(r.autoLaunches ?? 0);
  if (autoN > 0) {
    drawText(ctx, `自动发射 ${autoN} 次`, cx, y + 588, { size: 28, weight: 600, color: '#9DBEDC', align: 'center', baseline: 'middle' });
  }

  // 按钮
  const bw = w - 128;
  const bx = x + 64;
  const doubled = Boolean(r.doubled);
  if (!doubled) {
    const by = y + 630;
    const pressed = host.pressedId === 'offline:double';
    const g = ctx.createLinearGradient(0, by, 0, by + 104);
    g.addColorStop(0, pressed ? '#E5A93A' : '#FFD36E');
    g.addColorStop(1, pressed ? '#C18728' : '#DB9B32');
    drawRoundRect(ctx, bx, by + (pressed ? 3 : 0), bw, 104, {
      radius: 30,
      fill: g,
      stroke: '#FFE9B8',
      lw: 2.4,
      shadowColor: 'rgba(242,184,75,0.4)',
      shadowBlur: 22,
      shadowY: 6,
    });
    drawIcon(ctx, 'play', bx + 56, by + 52 + (pressed ? 3 : 0), 44, '#0A1626', 2.8);
    drawText(ctx, '看广告翻倍', bx + bw / 2 + 16, by + 53 + (pressed ? 3 : 0), { size: 42, weight: 900, color: '#0A1626', align: 'center', baseline: 'middle' });
    host.hits.push({ id: 'offline:double', x: bx, y: by, w: bw, h: 104, kind: 'button', onClick: actions.offlineDouble });

    drawText(ctx, '收下', cx, y + 772, { size: 30, weight: 700, color: '#9DBEDC', align: 'center', baseline: 'middle' });
    host.hits.push({ id: 'offline:claim', x: cx - 160, y: y + 742, w: 320, h: 60, kind: 'button', onClick: actions.offlineClaim });
  } else {
    const by = y + 680;
    const pressed = host.pressedId === 'offline:claim';
    drawRoundRect(ctx, bx, by + (pressed ? 3 : 0), bw, 104, {
      radius: 30,
      fill: '#1A5E86',
      stroke: 'rgba(120,225,255,0.8)',
      lw: 2.4,
    });
    drawText(ctx, '收下', cx, by + 53 + (pressed ? 3 : 0), { size: 42, weight: 800, color: '#F2FAFF', align: 'center', baseline: 'middle' });
    host.hits.push({ id: 'offline:claim', x: bx, y: by, w: bw, h: 104, kind: 'button', onClick: actions.offlineClaim });
  }
}

function renderPrestige(ctx: Ctx, W: number, H: number, host: UiHost, actions: ModalActions): void {
  const w = 840;
  const h = 760;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  card(ctx, x, y, w, h);
  const cx = W / 2;
  const eligible = prestigeEligible(host.state);
  const gain = prestigeGain(host.state);
  drawText(ctx, '航天新纪元', cx, y + 84, { size: 48, weight: 800, color: '#F2FAFF', align: 'center', baseline: 'middle' });
  closeButton(ctx, host, x + w - 56 - 72, y + 48, actions);
  const glow = ctx.createRadialGradient(cx, y + 240, 4, cx, y + 240, 130);
  glow.addColorStop(0, 'rgba(242,184,75,0.4)');
  glow.addColorStop(1, 'rgba(242,184,75,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, y + 240, 130, 0, Math.PI * 2);
  ctx.fill();
  drawRoundRect(ctx, cx - 70, y + 170, 140, 140, { radius: 40, fill: 'rgba(30,26,14,0.9)', stroke: 'rgba(255,214,120,0.8)', lw: 2.8 });
  drawIcon(ctx, 'prestige', cx, y + 240, 82, '#FFD36E', 2.8);
  drawText(ctx, `+${gain}`, cx, y + 384, { size: 110, weight: 900, color: '#FFD36E', align: 'center', baseline: 'middle' });
  drawText(ctx, '勋章', cx, y + 458, { size: 30, weight: 700, color: '#EAD9B0', align: 'center', baseline: 'middle' });
  // 数值胶囊
  const chip = (px: number, label: string) => {
    drawRoundRect(ctx, px, y + 500, 340, 64, { radius: 32, fill: 'rgba(10,26,44,0.9)', stroke: 'rgba(242,184,75,0.35)', lw: 2 });
    drawText(ctx, label, px + 170, y + 533, { size: 30, weight: 700, color: '#EAF7FF', align: 'center', baseline: 'middle' });
  };
  chip(cx - 356, `现有勋章 ${host.state.medals}`);
  chip(cx + 16, `全局加成 +${Math.round((host.stats.medalBonus - 1) * 100)}%`);
  const by = y + 608;
  const bx = x + 72;
  const bw = w - 144;
  const pressed = host.pressedId === 'prestige:confirm';
  drawRoundRect(ctx, bx, by + (pressed ? 3 : 0), bw, 104, {
    radius: 30,
    fill: eligible ? '#C98A2A' : '#243A52',
    stroke: eligible ? '#FFE3A1' : '#3C5670',
    lw: 2.4,
    shadowColor: eligible ? 'rgba(242,184,75,0.4)' : undefined,
    shadowBlur: eligible ? 22 : 0,
    shadowY: 6,
  });
  drawText(ctx, '启航', cx, by + 53 + (pressed ? 3 : 0), { size: 42, weight: 900, color: eligible ? '#1A1206' : '#8FA8C0', align: 'center', baseline: 'middle' });
  if (eligible) host.hits.push({ id: 'prestige:confirm', x: bx, y: by, w: bw, h: 104, kind: 'button', onClick: actions.prestigeConfirm });
  drawText(ctx, '返回', cx, y + 740 - 18, { size: 28, weight: 600, color: '#8FAECB', align: 'center', baseline: 'middle' });
  host.hits.push({ id: 'prestige:cancel', x: cx - 140, y: y + 700, w: 280, h: 52, kind: 'button', onClick: actions.close });
}

export function drawWeChatSystemChrome(
  ctx: Ctx,
  W: number,
  H: number,
  safe: { capsule: { x: number; y: number; width: number; height: number } | null; dynamicIsland: { x: number; y: number; width: number; height: number } | null; bottom: number },
  dprMock = 1,
): void {
  const s = W / (390 * dprMock);
  if (safe.dynamicIsland) {
    const d = safe.dynamicIsland;
    drawRoundRect(ctx, d.x, d.y, d.width, d.height, { radius: d.height / 2, fill: '#000000' });
    ctx.fillStyle = 'rgba(20,32,54,0.9)';
    ctx.beginPath();
    ctx.arc(d.x + d.width - d.height * 0.55, d.y + d.height / 2, d.height * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (safe.dynamicIsland) {
    drawText(ctx, '9:41', 52 * s, 32 * s, { size: 30 * s, weight: 700, color: '#F3F8FF' });
    for (let i = 0; i < 4; i++) {
      const bh = (8 + i * 4) * s;
      drawRoundRect(ctx, 300 * s + i * 9 * s, 39 * s - bh, 5 * s, bh, { radius: 2 * s, fill: '#F3F8FF' });
    }
    drawRoundRect(ctx, 346 * s, 22 * s, 38 * s, 18 * s, { radius: 5 * s, stroke: 'rgba(243,248,255,0.85)', lw: 2 * s });
    drawRoundRect(ctx, 349 * s, 25 * s, 27 * s, 12 * s, { radius: 2.5 * s, fill: '#F3F8FF' });
    drawRoundRect(ctx, 385 * s, 27 * s, 3 * s, 8 * s, { radius: 1.5 * s, fill: 'rgba(243,248,255,0.85)' });
  }
  if (safe.capsule) {
    const c = safe.capsule;
    drawRoundRect(ctx, c.x, c.y, c.width, c.height, {
      radius: c.height / 2,
      fill: 'rgba(9,18,30,0.72)',
      stroke: 'rgba(243,248,255,0.34)',
      lw: 2.4,
      shadowColor: 'rgba(0,0,0,0.35)',
      shadowBlur: 10,
      shadowY: 2,
    });
    const mid = c.y + c.height / 2;
    const dotsX = c.x + c.width * 0.265;
    for (let i = -1; i <= 1; i++) {
      ctx.fillStyle = 'rgba(243,248,255,0.92)';
      ctx.beginPath();
      ctx.arc(dotsX + i * c.height * 0.16, mid, i === 0 ? c.height * 0.075 : c.height * 0.055, 0, Math.PI * 2);
      ctx.fill();
    }
    drawLine(ctx, c.x + c.width * 0.5, c.y + c.height * 0.26, c.x + c.width * 0.5, c.y + c.height * 0.74, 'rgba(243,248,255,0.24)', 2);
    const ringX = c.x + c.width * 0.745;
    ctx.strokeStyle = 'rgba(243,248,255,0.92)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(ringX, mid, c.height * 0.21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(243,248,255,0.92)';
    ctx.beginPath();
    ctx.arc(ringX, mid, c.height * 0.085, 0, Math.PI * 2);
    ctx.fill();
  }
  drawRoundRect(ctx, W / 2 - 67 * s, H - 13 * s, 134 * s, 5 * s, { radius: 3 * s, fill: 'rgba(243,248,255,0.62)' });
}
