import { COLORS } from '../config/theme';
import { TESTING_ECONOMY, testingEconomyBadge } from '../config/economy';
import {
  drawText, drawRoundRect, drawLine, hexA, fitText, formatCompact, measureText, type Ctx,
} from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import { drawBar, drawIconBadge, drawPanel, type HitRegion, type ModalKind, type TabId, type UiHost, compact } from './UIKit';

export const TAB_H = 144;
export const TOP_H = 196;

export const TABS: Array<{ id: TabId; label: string; en: string; icon: IconName }> = [
  { id: 'home', label: '星港', en: 'STARPORT', icon: 'home' },
  { id: 'hangar', label: '机库', en: 'HANGAR', icon: 'hangar' },
  { id: 'missions', label: '任务', en: 'MISSIONS', icon: 'missions' },
  { id: 'orbit', label: '轨道站', en: 'ORBIT', icon: 'orbit' },
  { id: 'supplies', label: '补给', en: 'SUPPLY', icon: 'supplies' },
];

export function contentTop(host: UiHost & { safeTop?: number }, safeTop: number): number {
  return safeTop + TOP_H;
}

export function drawBackdrop(ctx: Ctx, W: number, H: number, time: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#07111F');
  g.addColorStop(0.5, '#091728');
  g.addColorStop(1, '#0B1A2E');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 微弱工程坐标网格
  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 72) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  // 顶部柔和星云光晕
  const rg = ctx.createRadialGradient(W * 0.84, 120, 10, W * 0.84, 120, 620);
  rg.addColorStop(0, 'rgba(71,209,255,0.10)');
  rg.addColorStop(1, 'rgba(71,209,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, 760);
  const rg2 = ctx.createRadialGradient(W * 0.12, H * 0.82, 10, W * 0.12, H * 0.82, 700);
  rg2.addColorStop(0, 'rgba(242,184,75,0.055)');
  rg2.addColorStop(1, 'rgba(242,184,75,0)');
  ctx.fillStyle = rg2;
  ctx.fillRect(0, H * 0.45, W, H * 0.6);
  // 顶部装饰星点
  for (let i = 0; i < 26; i++) {
    const px = ((i * 397 + 83) % 1080);
    const py = ((i * 211 + 47) % 900);
    const tw = 0.25 + 0.2 * Math.sin(time * 1.1 + i * 1.7);
    ctx.fillStyle = `rgba(200,230,255,${tw.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, i % 5 === 0 ? 1.8 : 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function renderTopBar(
  ctx: Ctx,
  W: number,
  safeTop: number,
  host: UiHost,
  openSettings: () => void,
): void {
  const s = host.stats;
  const y0 = safeTop;
  // 顶栏渐变底板，保证所有内容可读
  const bg = ctx.createLinearGradient(0, y0 - 24, 0, y0 + TOP_H);
  bg.addColorStop(0, 'rgba(7,17,31,0.98)');
  bg.addColorStop(0.72, 'rgba(8,20,36,0.94)');
  bg.addColorStop(1, 'rgba(8,20,36,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, y0 - 24, W, TOP_H + 24);

  // 品牌行
  drawLine(ctx, 26, y0 + 24, 26, y0 + 72, COLORS.amber, 5);
  drawText(ctx, 'PROJECT STARBASE  /  星港管理中枢', 44, y0 + 28, { size: 19, weight: 700, color: COLORS.cyan, letterSpacing: 1.6, maxWidth: 760 });
  drawText(ctx, '星港轨道计划', 42, y0 + 68, { size: 44, weight: 800, color: COLORS.amberBright, maxWidth: 720, letterSpacing: 2 });
  // 设置按钮（始终位于右侧安全区；胶囊安全区开始时 top 已避让胶囊下方）
  const gearX = W - 24 - 78;
  const pressed = host.pressedId === 'open:settings';
  drawRoundRect(ctx, gearX, y0 + 12 + (pressed ? 2 : 0), 78, 66, {
    radius: 20,
    fill: '#10263E',
    stroke: hexA(COLORS.cyan, 0.42),
    lw: 2.2,
  });
  drawIcon(ctx, 'gear', gearX + 39, y0 + 45 + (pressed ? 2 : 0), 40, COLORS.cyan, 2.8);
  host.hits.push({ id: 'open:settings', x: gearX, y: y0 + 12, w: 78, h: 66, onClick: openSettings, kind: 'button' });

  // 三货币条
  const rowY = y0 + 102;
  const gap = 12;
  const cw = (W - 40 - gap * 2) / 3;
  const chips: Array<{ label: string; value: string; rate: string; color: string; icon: IconName }> = [
    { label: '资金 · CASH', value: `¥${compact(host.state.cash)}`, rate: `+${compact(s.publicCashPerSec * 60)}/分`, color: COLORS.amber, icon: 'cash' },
    { label: '科研 · SCIENCE', value: compact(host.state.science), rate: `+${formatOne(s.stationSciencePerMin)}/分`, color: COLORS.cyan, icon: 'science' },
    { label: '声誉 · REP', value: compact(host.state.reputation), rate: `+${formatOne(s.stationRepPerMin)}/分`, color: COLORS.green, icon: 'rep' },
  ];
  chips.forEach((chip, i) => {
    const x = 20 + i * (cw + gap);
    const g = ctx.createLinearGradient(x, rowY, x, rowY + 80);
    g.addColorStop(0, '#10263F');
    g.addColorStop(1, '#0B1A2E');
    drawRoundRect(ctx, x, rowY, cw, 80, { radius: 20, fill: g, stroke: hexA(chip.color, 0.28), lw: 1.8 });
    drawIconBadge(ctx, x + 42, rowY + 40, 27, chip.icon, chip.color, { iconScale: 1.08 });
    drawText(ctx, chip.label, x + 78, rowY + 23, { size: 17, weight: 700, color: hexA(chip.color, 0.92), letterSpacing: 0.5, maxWidth: cw - 94 });
    // 数值与被动速率共用一条底行：先实测速率宽度，再把剩余宽度全部分给主数值，杜绝大额现金叠字。
    const rateW = measureText(ctx, chip.rate, 16, 700, true);
    const valueW = Math.max(64, cw - 78 - 16 - rateW - 10);
    drawText(ctx, chip.value, x + 78, rowY + 53, { size: 31, weight: 800, color: COLORS.white, mono: true, maxWidth: valueW, minSize: 18 });
    drawText(ctx, chip.rate, x + cw - 16, rowY + 56, { size: 16, weight: 700, color: COLORS.green, align: 'right', mono: true, maxWidth: Math.max(64, rateW + 2), minSize: 13 });
  });
}

function formatOne(n: number): string {
  if (n >= 100) return formatCompact(n);
  return n >= 10 ? n.toFixed(0) : n.toFixed(1);
}

export function renderTabBar(
  ctx: Ctx,
  W: number,
  H: number,
  safeBottom: number,
  host: UiHost,
  active: TabId,
  onTab: (t: TabId) => void,
): number {
  const tabY = H - safeBottom - TAB_H;
  ctx.save();
  const g = ctx.createLinearGradient(0, tabY - 26, 0, tabY + 10);
  g.addColorStop(0, 'rgba(7,17,31,0)');
  g.addColorStop(1, 'rgba(7,17,31,0.96)');
  ctx.fillStyle = g;
  ctx.fillRect(0, tabY - 26, W, 28);
  const bg = ctx.createLinearGradient(0, tabY, 0, H);
  bg.addColorStop(0, '#0D2036');
  bg.addColorStop(1, '#071322');
  ctx.fillStyle = bg;
  ctx.fillRect(0, tabY, W, H - tabY);
  drawLine(ctx, 0, tabY, W, tabY, hexA(COLORS.cyan, 0.24), 2);
  const cell = W / 5;
  TABS.forEach((tab, i) => {
    const cx = cell * i + cell / 2;
    const isActive = tab.id === active;
    const col = isActive ? COLORS.amber : '#86A5C2';
    if (isActive) {
      const rg = ctx.createRadialGradient(cx, tabY + 54, 4, cx, tabY + 54, 108);
      rg.addColorStop(0, 'rgba(242,184,75,0.22)');
      rg.addColorStop(1, 'rgba(242,184,75,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(cx - 110, tabY, 220, TAB_H);
      drawRoundRect(ctx, cx - 34, tabY - 2, 68, 5, { radius: 3, fill: COLORS.amber, shadowColor: hexA(COLORS.amber, 0.75), shadowBlur: 14, shadowY: 0 });
    }
    drawIcon(ctx, tab.icon, cx, tabY + 50, 50, col, 2.8);
    drawText(ctx, tab.label, cx, tabY + 100, { size: 25, weight: isActive ? 800 : 600, color: isActive ? COLORS.amberBright : col, align: 'center' });
    drawText(ctx, tab.en, cx, tabY + 124, { size: 13, weight: 700, color: isActive ? hexA(COLORS.amber, 0.82) : 'rgba(122,154,184,0.72)', align: 'center', mono: true, letterSpacing: 1.2 });
    host.hits.push({ id: `tab:${tab.id}`, x: cell * i, y: tabY, w: cell, h: H - tabY, onClick: () => onTab(tab.id), kind: 'tab' });
  });
  ctx.restore();
  return tabY;
}

export function renderWeChatChrome(ctx: Ctx, W: number, H: number, host: UiHost & { safe?: { capsule?: {x:number;y:number;width:number;height:number}|null; dynamicIsland?: {x:number;y:number;width:number;height:number}|null; bottom?: number } }): void {
  void host;
  void ctx;
  void W;
  void H;
}

export function drawWeChatSystemChrome(
  ctx: Ctx,
  W: number,
  H: number,
  safe: { capsule: { x: number; y: number; width: number; height: number } | null; dynamicIsland: { x: number; y: number; width: number; height: number } | null; bottom: number },
  dprMock = 1,
): void {
  const s = W / (390 * dprMock);
  // 模拟 iPhone 15 灵动岛
  if (safe.dynamicIsland) {
    const d = safe.dynamicIsland;
    drawRoundRect(ctx, d.x, d.y, d.width, d.height, { radius: d.height / 2, fill: '#000000' });
    ctx.fillStyle = 'rgba(20,32,54,0.9)';
    ctx.beginPath();
    ctx.arc(d.x + d.width - d.height * 0.55, d.y + d.height / 2, d.height * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // iOS 状态时间/信号（仅模拟模式绘制，位于灵动岛两侧）
  if (safe.dynamicIsland) {
    drawText(ctx, '9:41', 52 * s, 32 * s, { size: 30 * s, weight: 700, color: '#F3F8FF' });
    // 信号条
    for (let i = 0; i < 4; i++) {
      const bh = (8 + i * 4) * s;
      drawRoundRect(ctx, 300 * s + i * 9 * s, 39 * s - bh, 5 * s, bh, { radius: 2 * s, fill: '#F3F8FF' });
    }
    // 电池
    drawRoundRect(ctx, 346 * s, 22 * s, 38 * s, 18 * s, { radius: 5 * s, stroke: 'rgba(243,248,255,0.85)', lw: 2 * s });
    drawRoundRect(ctx, 349 * s, 25 * s, 27 * s, 12 * s, { radius: 2.5 * s, fill: '#F3F8FF' });
    drawRoundRect(ctx, 385 * s, 27 * s, 3 * s, 8 * s, { radius: 1.5 * s, fill: 'rgba(243,248,255,0.85)' });
  }
  // 微信右上角胶囊（视觉压测用，实际微信中由系统原生绘制）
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
  // Home indicator
  drawRoundRect(ctx, W / 2 - 67 * s, H - 13 * s, 134 * s, 5 * s, { radius: 3 * s, fill: 'rgba(243,248,255,0.62)' });
}

export function renderToast(ctx: Ctx, W: number, tabTop: number, text: string, color: string, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  const w = Math.min(W - 72, 960);
  const x = (W - w) / 2;
  const y = tabTop - 102;
  drawRoundRect(ctx, x, y, w, 76, {
    radius: 22,
    fill: 'rgba(8,21,37,0.97)',
    stroke: hexA(color, 0.82),
    lw: 2.4,
    shadowColor: 'rgba(0,0,0,0.5)',
    shadowBlur: 22,
    shadowY: 8,
  });
  drawRoundRect(ctx, x + 18, y + 22, 6, 32, { radius: 3, fill: color });
  drawText(ctx, text, x + 42, y + 39, { size: 26, weight: 700, color: '#F3F8FF', maxWidth: w - 68, minSize: 19 });
  ctx.restore();
}

function drawToggle(ctx: Ctx, x: number, y: number, on: boolean): void {
  drawRoundRect(ctx, x, y, 112, 58, {
    radius: 29,
    fill: on ? hexA(COLORS.green, 0.24) : '#122338',
    stroke: on ? hexA(COLORS.green, 0.85) : '#3C5975',
    lw: 2.4,
  });
  const cx = on ? x + 112 - 30 : x + 30;
  drawRoundRect(ctx, cx - 22, y + 7, 44, 44, {
    radius: 22,
    fill: on ? COLORS.green : '#7A9AB8',
    shadowColor: on ? hexA(COLORS.green, 0.5) : undefined,
    shadowBlur: 12,
    shadowY: 0,
  });
  drawText(ctx, on ? '开' : '关', on ? x + 16 : x + 70, y + 30, { size: 21, weight: 800, color: on ? COLORS.greenBright : '#A9C0D9', align: 'center' });
}

export function renderModal(
  ctx: Ctx,
  W: number,
  H: number,
  host: UiHost,
  modal: ModalKind,
  callbacks: {
    close: () => void;
    requestPrestige: () => void;
  },
): void {
  if (!modal) return;
  const overlay = ctx.createLinearGradient(0, 0, 0, H);
  overlay.addColorStop(0, 'rgba(3,9,18,0.86)');
  overlay.addColorStop(1, 'rgba(3,9,18,0.9)');
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, W, H);
  host.hits.push({ id: 'modal:mask', x: 0, y: 0, w: W, h: H, onClick: undefined, kind: 'mask' });

  if (modal === 'settings') {
    const mw = 940;
    const mx = (W - mw) / 2;
    const my = Math.max(host.safeTop + 90, H * 0.18);
    const mh = 900;
    drawPanel(ctx, mx, my, mw, mh, { radius: 36, accent: COLORS.amber, glow: true, stroke: hexA(COLORS.cyan, 0.4) });
    drawIconBadge(ctx, mx + 82, my + 82, 40, 'gear', COLORS.cyan);
    drawText(ctx, '系统设置', mx + 142, my + 68, { size: 44, weight: 800, color: COLORS.amberBright });
    drawText(ctx, 'SYSTEM SETTINGS · 偏好设置将独立持久化到本机', mx + 142, my + 110, { size: 20, weight: 600, color: COLORS.textSoft, maxWidth: mw - 280 });
    const closeX = mx + mw - 92;
    drawRoundRect(ctx, closeX, my + 42, 62, 62, { radius: 18, fill: '#10263E', stroke: '#27415C', lw: 2 });
    drawIcon(ctx, 'close', closeX + 31, my + 73, 30, '#C5DCF2', 3);
    host.hits.push({ id: 'modal:close', x: closeX, y: my + 42, w: 62, h: 62, onClick: callbacks.close, kind: 'button' });

    const rows: Array<{ key: 'bgm' | 'sfx' | 'haptics'; icon: IconName; title: string; desc: string; en: string; color: string }> = [
      { key: 'bgm', icon: 'orbit', title: '背景音乐', desc: '循环太空科幻合成器 BGM · 前后台自动暂停恢复', en: 'BGM', color: COLORS.cyan },
      { key: 'sfx', icon: 'play', title: '音效反馈', desc: '按钮 / 建造 / 升级 / 点火 / 回收 8 种提示音', en: 'SFX', color: COLORS.amber },
      { key: 'haptics', icon: 'radar', title: '触感反馈', desc: '分级震感 light / medium / heavy，关闭后严格为 0 次调用', en: 'HAPTICS', color: COLORS.green },
    ];
    rows.forEach((row, i) => {
      const ry = my + 168 + i * 142;
      drawRoundRect(ctx, mx + 36, ry, mw - 72, 122, {
        radius: 24,
        fill: host.settings[row.key] ? 'rgba(20,47,74,0.86)' : 'rgba(13,30,50,0.82)',
        stroke: host.settings[row.key] ? hexA(row.color, 0.42) : '#27415C',
        lw: 2,
      });
      drawIconBadge(ctx, mx + 102, ry + 61, 38, row.icon, row.color, { iconScale: 1.05 });
      drawText(ctx, row.title, mx + 162, ry + 40, { size: 32, weight: 800, color: COLORS.white });
      drawText(ctx, row.en, mx + 162 + fitText(ctx, row.title, 300, 32, 800).width + 16, ry + 41, { size: 19, weight: 700, color: hexA(row.color, 0.9), mono: true });
      drawText(ctx, row.desc, mx + 162, ry + 82, { size: 21, weight: 500, color: COLORS.textSoft, maxWidth: mw - 360, minSize: 17 });
      drawToggle(ctx, mx + mw - 186, ry + 32, host.settings[row.key]);
      host.hits.push({
        id: `setting:${row.key}`,
        x: mx + 36,
        y: ry,
        w: mw - 72,
        h: 122,
        onClick: () => host.setSetting(row.key, !host.settings[row.key]),
        kind: 'toggle',
      });
    });
    const btnY = my + mh - 142;
    drawRoundRect(ctx, mx + 42, btnY - 38, mw - 84, 2, { radius: 1, fill: 'rgba(71,209,255,0.16)' });
    drawRoundRect(ctx, mx + 42, btnY, mw - 84, 94, { radius: 24, fill: 'rgba(242,184,75,0.1)', stroke: hexA(COLORS.amber, 0.25), lw: 1.6 });
    drawText(ctx, 'STARBASE · TS CANVAS REBUILD', mx + 68, btnY + 48, { size: 21, weight: 700, color: COLORS.textSoft, mono: true });
    drawText(ctx, 'v3.0 · 双端原生 Canvas 2D', mx + mw - 68, btnY + 48, { size: 21, weight: 600, color: COLORS.textSoft, align: 'right' });
    return;
  }

  if (modal === 'offline') {
    const r = host.state.pendingOfflineReport;
    if (!r) return;
    const mw = 900;
    const mx = (W - mw) / 2;
    const mh = 1088;
    const my = Math.max(host.safeTop + 40, (H - mh) / 2 - 20);
    drawPanel(ctx, mx, my, mw, mh, { radius: 36, accent: COLORS.amber, glow: true, stroke: hexA(COLORS.amber, 0.4) });
    drawIconBadge(ctx, mx + 92, my + 94, 46, 'clock', COLORS.amber, { glow: true });
    drawText(ctx, '离线收益战报', mx + 162, my + 76, { size: 46, weight: 800, color: COLORS.amberBright });
    drawText(ctx, 'WELCOME BACK, DIRECTOR', mx + 162, my + 122, { size: 21, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 1.2 });
    // 离线时长摘要
    const hours = Math.floor(r.creditedSec / 3600);
    const mins = Math.round((r.creditedSec % 3600) / 60);
    drawRoundRect(ctx, mx + 40, my + 172, mw - 80, 122, { radius: 24, fill: 'rgba(8,20,36,0.86)', stroke: hexA(COLORS.cyan, 0.24), lw: 1.8 });
    drawText(ctx, '离线时长', mx + 70, my + 208, { size: 22, weight: 600, color: COLORS.textSoft });
    drawText(ctx, hours > 0 ? `${hours} 小时 ${mins} 分钟` : `${mins} 分钟`, mx + 70, my + 252, { size: 38, weight: 800, color: COLORS.white });
    drawText(ctx, `结算上限 ${r.capHours}h · 离线效率 ${Math.round(host.stats.offlineEfficiency * 100)}%`, mx + mw - 70, my + 210, { size: 21, weight: 600, color: COLORS.textSoft, align: 'right' });
    drawTagRight(ctx, mx + mw - 70, my + 236, r.capped ? '已达上限' : '已全额结算', r.capped ? COLORS.amber : COLORS.green, 20);
    // 收益三列
    const rewards: Array<{ label: string; value: string; color: string; icon: IconName }> = [
      { label: '资金', value: `+¥${compact(r.cash)}`, color: COLORS.amber, icon: 'cash' },
      { label: '科研', value: `+${compact(r.science)}`, color: COLORS.cyan, icon: 'science' },
      { label: '声誉', value: `+${compact(r.rep)}`, color: COLORS.green, icon: 'rep' },
    ];
    const cw = (mw - 96) / 3;
    rewards.forEach((rw, i) => {
      const rx = mx + 40 + i * (cw + 8);
      const ry = my + 320;
      drawRoundRect(ctx, rx, ry, cw, 208, { radius: 24, fill: 'rgba(15,37,61,0.9)', stroke: hexA(rw.color, 0.34), lw: 1.8 });
      drawIconBadge(ctx, rx + cw / 2, ry + 58, 32, rw.icon, rw.color);
      drawText(ctx, rw.value, rx + cw / 2, ry + 130, { size: 38, weight: 800, color: COLORS.white, align: 'center', mono: true, maxWidth: cw - 24, minSize: 25 });
      drawText(ctx, rw.label, rx + cw / 2, ry + 174, { size: 24, weight: 600, color: rw.color, align: 'center' });
    });
    // V3.1 透明对账：在线期望（含风险成本）→ 离线折算实际到账。
    drawRoundRect(ctx, mx + 40, my + 546, mw - 80, 232, { radius: 24, fill: 'rgba(8,20,36,0.78)', stroke: '#27415C', lw: 1.6 });
    drawText(ctx, '在线预期', mx + 68, my + 584, { size: 21, weight: 700, color: COLORS.cyan });
    drawText(ctx, `¥${compact(r.expectedOnlineCashPerMin)}/分 净现金流 · 科研 ${formatOne(r.expectedOnlineSciencePerMin)}/分 · 声誉 ${formatOne(r.expectedOnlineRepPerMin)}/分`, mx + mw - 68, my + 584, { size: 21, weight: 700, color: '#D7E8F8', align: 'right', mono: true, maxWidth: mw - 238, minSize: 15 });
    drawText(ctx, `实际到账 ¥${compact(r.cashPerMin)}/分 · 已乘离线效率 ${Math.round(host.stats.offlineEfficiency * 100)}%`, mx + 68, my + 620, { size: 21, weight: 700, color: COLORS.green, maxWidth: mw - 136, minSize: 16 });
    drawLine(ctx, mx + 68, my + 640, mx + mw - 68, my + 640, 'rgba(71,209,255,0.16)', 1.4);
    const signedCash = (n: number): string => `${n >= 0 ? '+' : '-'}${compact(Math.abs(n))}`;
    drawText(ctx, r.offlineLaunchesTotal > 0
      ? `离线自动发射：完成 ${r.offlineLaunchesTotal} 次（成功 ${formatOne(r.offlineLaunchesSucceeded)} · 失利 ${formatOne(r.offlineLaunchesFailed)}）· 净收益 ${signedCash(r.autoCash)}`
      : '离线自动发射：本轮有效窗口不足一个周期 · 净收益 +¥0', mx + 68, my + 670, { size: 22, weight: 800, color: COLORS.amberBright, maxWidth: mw - 136, minSize: 16 });
    drawText(ctx, r.stationCash > 0
      ? `轨道站被动产出：${signedCash(r.stationCash)}`
      : '轨道站未建成 · 建成后叠加被动收益', mx + 68, my + 702, { size: 22, weight: 800, color: COLORS.green, maxWidth: mw - 136, minSize: 17 });
    if (r.autoLaunchEnabled && r.autoLaunches > 0) {
      drawText(ctx, `常规自动 ${r.autoRocketId ?? host.state.activeRocket} · 单次可靠 ${(r.autoReliability * 100).toFixed(1)}% · 复合成功 ${(r.autoCompoundSuccessRate * 100).toFixed(1)}%`, mx + 68, my + 730, { size: 20, weight: 600, color: COLORS.white, maxWidth: mw - 136, minSize: 15 });
      drawText(ctx, `逐次净期望 ¥${compact(r.autoExpectedNetCash)}（已计失败成本与黑匣子）· 统一乘以离线效率 ${Math.round(host.stats.offlineEfficiency * 100)}%`, mx + 68, my + 758, { size: 18, weight: 500, color: COLORS.textSoft, maxWidth: mw - 136, minSize: 14 });
    } else {
      drawText(ctx, '下线沿用常规自动发射：需建成航材厂，或开启自动发射并具备 1 号坪产能。', mx + 68, my + 748, { size: 19, weight: 600, color: COLORS.textSoft, maxWidth: mw - 136, minSize: 15 });
    }
    // 双倍领取按钮
    const doubleLabel = r.doubled ? '双倍奖励已领取' : '双倍领取 · 激励视频';
    const dy = my + 796;
    drawRoundRect(ctx, mx + 40, dy, mw - 80, 112, {
      radius: 26,
      fill: r.doubled ? '#122338' : '#F2B84B',
      stroke: r.doubled ? '#27415C' : '#FFE3A1',
      lw: 2.4,
      shadowColor: r.doubled ? undefined : 'rgba(242,184,75,0.28)',
      shadowBlur: 20,
      shadowY: 6,
    });
    drawIcon(ctx, 'play', mx + 94, dy + 56, 44, r.doubled ? '#7A9AB8' : '#0A1626', 3);
    drawText(ctx, doubleLabel, mx + (mw - 80) / 2 + 24, dy + 42, { size: 34, weight: 800, color: r.doubled ? '#7A9AB8' : '#0A1626', align: 'center' });
    drawText(ctx, r.doubled ? '奖励已翻倍入账' : '观看激励视频使本次离线收益 ×2（开发环境模拟回调）', mx + (mw - 80) / 2 + 24, dy + 82, { size: 21, weight: 600, color: r.doubled ? '#7A9AB8' : 'rgba(10,22,38,0.76)', align: 'center', maxWidth: mw - 180 });
    if (!r.doubled) {
      host.hits.push({
        id: 'offline:double',
        x: mx + 40,
        y: dy,
        w: mw - 80,
        h: 112,
        onClick: () => {
          const res = host.sim.claimOfflineDouble();
          if (res.ok) {
            host.toast('已双倍领取离线收益', COLORS.green);
            host.sfx('cash');
            host.haptic('medium');
          }
        },
        kind: 'button',
      });
    }
    // 收下收益
    const cy2 = dy + 132;
    drawRoundRect(ctx, mx + 40, cy2, mw - 80, 94, { radius: 24, fill: '#1A4769', stroke: hexA(COLORS.cyan, 0.72), lw: 2.2 });
    drawText(ctx, r.doubled ? '已双倍领取 · 返回星港' : '直接领取 · 返回星港', mx + mw / 2, cy2 + 48, { size: 31, weight: 800, color: '#E9F8FF', align: 'center' });
    host.hits.push({
      id: 'offline:claim',
      x: mx + 40,
      y: cy2,
      w: mw - 80,
      h: 94,
      onClick: () => {
        host.sim.dismissOfflineReport();
        callbacks.close();
        host.sfx('cash');
      },
      kind: 'button',
    });
    return;
  }

  if (modal === 'prestige') {
    const mw = 900;
    const mx = (W - mw) / 2;
    const mh = 760;
    const my = Math.max(host.safeTop + 80, (H - mh) / 2);
    drawPanel(ctx, mx, my, mw, mh, { radius: 36, accent: COLORS.amber, glow: true });
    drawIconBadge(ctx, mx + 94, my + 90, 46, 'prestige', COLORS.amber, { glow: true });
    drawText(ctx, '航天新纪元', mx + 162, my + 72, { size: 46, weight: 800, color: COLORS.amberBright });
    drawText(ctx, 'PRESTIGE · 跨代跃迁确认', mx + 162, my + 118, { size: 21, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 1 });
    drawText(ctx, '开启新纪元将重置星港设施、资金、科研与空间站，', mx + 52, my + 214, { size: 27, weight: 600, color: COLORS.white });
    drawText(ctx, '但永久保留：20 项科技蓝图、已招募专家与星级、已解锁火箭。', mx + 52, my + 260, { size: 27, weight: 600, color: COLORS.white, maxWidth: mw - 100 });
    drawRoundRect(ctx, mx + 46, my + 306, mw - 92, 174, { radius: 24, fill: 'rgba(242,184,75,0.09)', stroke: hexA(COLORS.amber, 0.4), lw: 1.8 });
    drawText(ctx, '永久加成', mx + 76, my + 346, { size: 23, weight: 700, color: COLORS.amber });
    drawText(ctx, `每枚星海勋章提供 全部收益 +12%`, mx + 76, my + 400, { size: 35, weight: 800, color: COLORS.white });
    drawText(ctx, `当前勋章 ${host.state.medals} 枚 · 开启后第 ${host.state.era + 1} 纪元`, mx + 76, my + 448, { size: 23, weight: 600, color: COLORS.textSoft });
    const canPrestige = Boolean(host.state.expeditions.lunar_base?.completed || host.state.expeditions.mars_outpost?.completed);
    drawBtn(ctx, host, { id: 'prestige:cancel', x: mx + 46, y: my + mh - 142, w: 330, h: 98, label: '暂不跃迁', variant: 'ghost', onClick: callbacks.close });
    drawBtn(ctx, host, {
      id: 'prestige:confirm',
      x: mx + 400,
      y: my + mh - 142,
      w: mw - 446,
      h: 98,
      label: canPrestige ? '确认开启新纪元' : '尚未达成月球 / 火星工程',
      variant: canPrestige ? 'primary' : 'ghost',
      disabled: !canPrestige,
      onClick: () => {
        const r = host.sim.prestige();
        if (r.ok) {
          host.toast(`第 ${host.sim.state.era} 纪元开启 · 星海勋章 ×${host.sim.state.medals}`, COLORS.amber);
          callbacks.close();
        } else {
          host.toast(r.reason ?? '暂不可开启新纪元', COLORS.amber);
        }
      },
    });
  }
}

function drawTagRight(ctx: Ctx, x: number, y: number, text: string, color: string, size: number): void {
  const w = fitText(ctx, text, 360, size, 700).width + 28;
  drawRoundRect(ctx, x - w, y, w, size + 16, { radius: (size + 16) / 2, fill: hexA(color, 0.14), stroke: hexA(color, 0.55), lw: 1.6 });
  drawText(ctx, text, x - w / 2, y + (size + 16) / 2 + 1, { size, weight: 700, color, align: 'center' });
}

function drawBtn(
  ctx: Ctx,
  host: UiHost,
  s: { id: string; x: number; y: number; w: number; h: number; label: string; variant: 'primary' | 'ghost'; disabled?: boolean; onClick: () => void },
): void {
  const c = ctx;
  const disabled = Boolean(s.disabled);
  const pressed = !disabled && host.pressedId === s.id;
  const fill = disabled ? '#122338' : s.variant === 'primary' ? (pressed ? '#D99E34' : '#F2B84B') : pressed ? '#163452' : '#10263E';
  const stroke = disabled ? '#27415C' : s.variant === 'primary' ? '#FFE3A1' : '#3C5975';
  const color = disabled ? '#7A9AB8' : s.variant === 'primary' ? '#0A1626' : '#D6E8FF';
  drawRoundRect(c, s.x, s.y + (pressed ? 2 : 0), s.w, s.h, { radius: 24, fill, stroke, lw: 2.2 });
  drawText(c, s.label, s.x + s.w / 2, s.y + (pressed ? 2 : 0) + s.h / 2 + 1, { size: 31, weight: 800, color, align: 'center', maxWidth: s.w - 28, minSize: 21 });
  if (!disabled) host.hits.push({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, onClick: s.onClick, kind: 'button' });
}

export function testingBadgeText(): string {
  return testingEconomyBadge(TESTING_ECONOMY);
}
