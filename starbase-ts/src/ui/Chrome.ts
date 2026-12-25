import type { Ctx } from '../render/CanvasKit';
import { drawRoundRect, drawText, drawLine, formatCompact, hexA, measureText, wrapText, clamp } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import type { ModalKind, TabId, UiHost } from './UIKit';
import { prestigeEligible, prestigeGain, effectiveRangeKm } from '../core/formulas';
import { nextUnclaimedMilestone } from '../core/flight/mission';
import { DS, R } from './design';
import { adButtonView } from './AdUi';

/** 顶栏高度（安全区下方）。R2 保持 R1.5 的极简双行排布：≤104 为视觉护栏。 */
export const TOP_H = 104;
/** 底部导航栏高度。 */
export const TAB_H = 124;
/** R1.5：首页场景带与底部导航之间的贴边安全缝。 */
export const ACTION_H = 12;

export const TABS: Array<{ id: TabId; label: string; icon: IconName }> = [
  { id: 'supplies', label: '商店', icon: 'supplies' },
  { id: 'missions', label: '星球', icon: 'orbit' },
  { id: 'home', label: '发射场', icon: 'rocket' },
  { id: 'hangar', label: '研发', icon: 'hangar' },
  { id: 'orbit', label: '控制中心', icon: 'radar' },
];

const TOP_FONT = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';

function shortNum(n: number): string {
  return formatCompact(Math.max(0, Math.floor(n)));
}

/**
 * R2 顶栏：彻底无胶囊三列排版，双行收进 104px。
 * 第一行：左=火箭图标 + 有效航程 KM ／ 中=发射场名 + 下一里程碑标题 ／ 右=纯白现金 + 极简齿轮。
 * 第二行：科研 · 声誉 · 每分钟收益 ／ 有效航程→里程碑进度条 + 数值 ／ 扁平「飞行领取」升空入口。
 */
export function renderTopBar(
  ctx: Ctx,
  W: number,
  safeTop: number,
  host: UiHost,
  onGear: () => void,
  onFlight: () => void,
): void {
  // 自然避让微信右上胶囊：safeTop 已含胶囊底 + 12，若胶囊下沿更低则整体下移。
  const cap = host.safe.capsule;
  const capBottom = cap ? cap.y + cap.height + 12 : 0;
  const y = Math.max(safeTop + 8, capBottom + 10);
  const state = host.state;
  const rate = host.stats.publicCashPerSec * 60;
  const rangeKm = effectiveRangeKm(state, state.activeRocket);
  const nextMile = nextUnclaimedMilestone(state.flags.claimedMilestones ?? []);
  const claimable = rangeKm >= nextMile.km;
  const cashText = shortNum(state.cash);
  const scienceText = shortNum(state.science);
  const repText = shortNum(state.reputation);

  // 顶部微弱过渡（#07101B → 透明），无边框、无药丸底。
  const g = ctx.createLinearGradient(0, safeTop - 44, 0, safeTop + TOP_H + 18);
  g.addColorStop(0, DS.bgTop);
  g.addColorStop(0.84, 'rgba(7,16,27,0.95)');
  g.addColorStop(1, 'rgba(6,12,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, safeTop - 44, W, TOP_H + 62);

  // ---------------- 左列 ----------------
  const lx = 34;
  drawIcon(ctx, 'rocket', lx + 10, y + 20, 26, DS.cyan, 2.2);
  const kmText = rangeKm >= 1000 ? String(Math.round(rangeKm)) : rangeKm.toFixed(1);
  drawText(ctx, kmText, lx + 32, y + 22, { size: 36, weight: 800, color: DS.ice, baseline: 'middle' });
  ctx.save();
  ctx.font = `800 36px ${TOP_FONT}`;
  const kmW = ctx.measureText(kmText).width;
  ctx.restore();
  const kmX = lx + 32 + kmW + 8;
  drawText(ctx, 'KM', kmX, y + 26, { size: 19, weight: 700, color: 'rgba(41,199,232,0.82)', baseline: 'middle' });
  drawText(ctx, '有效航程', kmX + 32, y + 26, { size: 19, weight: 700, color: DS.dim, baseline: 'middle' });

  // ---------------- 中列 ----------------
  const cx = W / 2;
  const siteName = state.facilities.pad2_deep.built ? '星港 · 深空发射场' : '星港发射场';
  drawText(ctx, siteName, cx, y + 16, { size: 26, weight: 800, color: DS.ice, align: 'center', baseline: 'middle', maxWidth: 380, minSize: 20 });
  drawText(ctx, `下一里程碑 · ${nextMile.title}`, cx, y + 44, {
    size: 19, weight: 700, color: DS.iceSoft, align: 'center', baseline: 'middle', maxWidth: 400, minSize: 16,
  });

  // ---------------- 右列 ----------------
  const cashLabel = `¥${cashText}`;
  drawText(ctx, cashLabel, W - 92, y + 22, { size: 40, weight: 900, color: DS.white, align: 'right', baseline: 'middle', maxWidth: 250, minSize: 26 });
  ctx.save();
  ctx.font = `900 40px ${TOP_FONT}`;
  const cashW = ctx.measureText(cashLabel).width;
  ctx.restore();
  // 极简线框现金图标：安静地落在金额左侧
  drawIcon(ctx, 'cash', Math.max(720, W - 92 - cashW - 30), y + 22, 28, DS.iceSoft, 2.0);

  // 极简线框齿轮（无底框）
  const gx = W - 50;
  const gy = y + 22;
  const pressed = host.pressedId === 'top:settings';
  drawIcon(ctx, 'gear', gx, gy + (pressed ? 1 : 0), 34, pressed ? DS.ice : DS.iceSoft, 2.0);
  host.hits.push({ id: 'top:settings', x: gx - 32, y: gy - 32, w: 64, h: 64, kind: 'tab', onClick: onGear });

  // ---------------- 第二行：科研 · 声誉 · 收益 ----------------
  drawIcon(ctx, 'science', lx + 12, y + 66, 22, DS.cyan, 2.0);
  drawText(ctx, scienceText, lx + 28, y + 68, { size: 24, weight: 700, color: DS.iceSoft, baseline: 'middle', maxWidth: 92, minSize: 18 });
  drawIcon(ctx, 'rep', lx + 136, y + 66, 22, DS.cyan, 2.0);
  drawText(ctx, repText, lx + 152, y + 68, { size: 24, weight: 700, color: DS.iceSoft, baseline: 'middle', maxWidth: 92, minSize: 18 });
  drawText(ctx, '每分钟收益', lx + 258, y + 68, { size: 19, weight: 700, color: DS.dim, baseline: 'middle' });
  drawText(ctx, `¥${shortNum(rate)}/分钟`, lx + 362, y + 68, {
    size: 21, weight: 900, color: DS.green, baseline: 'middle', maxWidth: 120, minSize: 16,
  });

  // R3：顶栏第二行不再重复主屏里程碑条的迷你进度条（两处同款进度条会互相干扰阅读），
  // 里程碑进度只在主屏里程碑条上呈现，顶栏保留标题级的「下一里程碑 · xxx」。
  // ---------------- 右侧：「飞行领取」升空入口 ----------------
  const fbW = 176;
  const fbH = 42;
  const fbX = W - 34 - fbW;
  const fbY = y + 45;
  const fbPressed = host.pressedId === 'top:flight';
  drawRoundRect(ctx, fbX, fbY, fbW, fbH, {
    radius: R.md,
    fill: claimable
      ? (fbPressed ? DS.greenPressed : DS.green)
      : (fbPressed ? 'rgba(41,199,232,0.20)' : 'rgba(41,199,232,0.08)'),
    stroke: claimable ? 'rgba(255,255,255,0.08)' : hexA(DS.cyan, 0.55),
    lw: 1,
  });
  drawText(ctx, '飞行领取', fbX + fbW / 2, fbY + fbH / 2, {
    size: 23, weight: 900, color: claimable ? DS.greenInk : DS.cyan, align: 'center', baseline: 'middle',
  });
  host.hits.push({ id: 'top:flight', x: fbX, y: fbY, w: fbW, h: fbH, kind: 'primary', onClick: onFlight });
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

/**
 * R1.5 底部 5 主入口导航：纯深底 #070E18 + 顶部分割细线；
 * 选中项仅用扁平微亮青蓝块衬底（无光晕、无渐变）。
 */
export function renderTabBar(ctx: Ctx, W: number, H: number, safeBottom: number, host: UiHost, active: TabId, onTab: (t: TabId) => void): number {
  const tabY = H - safeBottom - TAB_H;
  ctx.save();
  ctx.fillStyle = DS.navBg;
  ctx.fillRect(0, tabY, W, TAB_H + safeBottom);
  ctx.restore();
  drawLine(ctx, 0, tabY, W, tabY, 'rgba(130,185,225,0.18)', 1);

  const cellW = W / TABS.length;
  const locks = tabLocks(host.state);
  for (let i = 0; i < TABS.length; i++) {
    const t = TABS[i];
    const cx = cellW * i + cellW / 2;
    const on = t.id === active;
    const lock = locks[t.id];
    const pressed = host.pressedId === `tab:${t.id}`;
    const oy = pressed ? 1 : 0;
    if (on) {
      drawRoundRect(ctx, cx - 96, tabY + 10, 192, 100, {
        radius: R.md,
        fill: 'rgba(41,199,232,0.11)',
        stroke: 'rgba(41,199,232,0.34)',
        lw: 1,
      });
      ctx.save();
      ctx.fillStyle = DS.cyan;
      ctx.fillRect(cx - 26, tabY + 1, 52, 3);
      ctx.restore();
    }
    const icolor = lock ? '#3A5065' : on ? DS.ice : '#7C95AC';
    const tcolor = lock ? '#3F556A' : on ? DS.ice : '#7C95AC';
    drawIcon(ctx, t.icon, cx, tabY + 46 + oy, 44, icolor, on ? 2.4 : 2.0);
    drawText(ctx, t.label, cx, tabY + 92 + oy, { size: 22, weight: on ? 800 : 600, color: tcolor, align: 'center', baseline: 'middle' });
    if (lock) {
      drawIcon(ctx, 'lock', cx + 24, tabY + 28, 18, '#4A6076', 2.0);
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

/**
 * R3 底部浮条（toast）：文案**不再截断**——超长文案自动折成 2 行完整显示；
 * 浮条高度随行数向上生长，始终锚在底部导航之上，不会向下压住底部卡片。
 */
export function renderToast(ctx: Ctx, W: number, baseY: number, text: string, color: string, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  const size = 26;
  const weight = 600;
  const maxTextW = W - 128;
  const lines = wrapText(ctx, text, maxTextW, size, weight, 2);
  let lineW = 0;
  for (const ln of lines) lineW = Math.max(lineW, measureText(ctx, ln, size, weight, false));
  const tw = Math.min(W - 40, Math.max(280, lineW + 60));
  const lh = 36;
  const boxH = Math.max(52, lines.length * lh + 16);
  const x = (W - tw) / 2;
  // 锚点：底边固定在 baseY - 10 之上，多行时向上生长。
  const y = baseY - 62 - (boxH - 52);
  // 扁平深底 + 1px 细边（无大圆角、无光晕）
  drawRoundRect(ctx, x, y, tw, boxH, { radius: 8, fill: 'rgba(8,17,28,0.96)', stroke: color, lw: 1.2 });
  ctx.fillStyle = color;
  ctx.fillRect(x + 18, y + boxH / 2 - 6, 4, 12);
  lines.forEach((ln, i) => {
    drawText(ctx, ln, W / 2 + 4, y + 8 + lh * i + lh / 2, {
      size, weight, color, align: 'center', baseline: 'middle',
    });
  });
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

/**
 * R3 蓝图风弹窗外壳：深午夜蓝黑底 + 1px 细描边 + 四角工程角标 + 极细标题分隔线。
 * 严禁亮黄渐变大药丸 / 粗白边贴纸风。
 */
function blueprintModal(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  drawRoundRect(ctx, x, y, w, h, {
    radius: R.lg,
    fill: 'rgba(9,17,27,0.985)',
    stroke: DS.strokeStrong,
    lw: 1,
  });
  // 四角工程角标（1px 极细）
  const c = 20;
  ctx.save();
  ctx.strokeStyle = hexA(DS.cyan, 0.45);
  ctx.lineWidth = 1;
  const corner = (px: number, py: number, sx: number, sy: number) => {
    ctx.beginPath();
    ctx.moveTo(px + sx * c, py);
    ctx.lineTo(px, py);
    ctx.lineTo(px, py + sy * c);
    ctx.stroke();
  };
  corner(x, y, 1, 1);
  corner(x + w, y, -1, 1);
  corner(x, y + h, 1, -1);
  corner(x + w, y + h, -1, -1);
  ctx.restore();
}

/** R3 扁平开关（1px 描边轨道 + 扁平冰白钮，无渐变无光晕）。 */
function flatToggle(ctx: Ctx, x: number, y: number, on: boolean): void {
  const w = 104;
  const h = 56;
  drawRoundRect(ctx, x, y, w, h, {
    radius: h / 2,
    fill: on ? 'rgba(23,201,131,0.14)' : 'rgba(11,20,32,0.9)',
    stroke: on ? hexA(DS.green, 0.75) : DS.hair,
    lw: 1,
  });
  const kx = on ? x + w - h / 2 : x + h / 2;
  ctx.save();
  ctx.fillStyle = on ? DS.green : DS.dim;
  ctx.beginPath();
  ctx.arc(kx, y + h / 2, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** R3 扁平图标徽章（1px 细描边方框，无渐变）。 */
function flatBadge(ctx: Ctx, cx: number, cy: number, r: number, icon: IconName, color: string): void {
  drawRoundRect(ctx, cx - r, cy - r, r * 2, r * 2, {
    radius: R.sm,
    fill: 'rgba(6,14,24,0.75)',
    stroke: DS.strokeStrong,
    lw: 1,
  });
  drawIcon(ctx, icon, cx, cy, Math.round(r * 1.05), color, 2.2);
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
  const w = 888;
  const h = 880;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  blueprintModal(ctx, x, y, w, h);
  drawText(ctx, '设置', x + 40, y + 56, { size: 40, weight: 800, color: DS.ice, baseline: 'middle' });
  drawText(ctx, '运行参数 · 操作引导', x + 40, y + 92, { size: 21, weight: 600, color: DS.muted, baseline: 'middle' });
  // 极简 × 关闭（无药丸底）
  const closeX = x + w - 52;
  const closeY = y + 52;
  const closePressed = host.pressedId === 'modal:close';
  drawIcon(ctx, 'close', closeX, closeY + (closePressed ? 1 : 0), 30, closePressed ? DS.ice : DS.iceSoft, 2.2);
  host.hits.push({ id: 'modal:close', x: closeX - 32, y: closeY - 32, w: 64, h: 64, kind: 'close', onClick: actions.close });
  drawLine(ctx, x + 40, y + 120, x + w - 40, y + 120, DS.hair, 1);

  const rows: Array<{ key: 'bgm' | 'sfx' | 'haptics' | 'ftue'; label: string; sub: string; icon: IconName; color: string }> = [
    { key: 'bgm', label: '背景音乐', sub: 'BGM', icon: 'boost', color: DS.cyan },
    { key: 'sfx', label: '游戏音效', sub: 'SFX', icon: 'radar', color: DS.amber },
    { key: 'haptics', label: '触感震动', sub: 'HAPTIC', icon: 'core', color: DS.green },
    { key: 'ftue', label: '操作引导', sub: 'GUIDE', icon: 'hangar', color: DS.cyanSoft },
  ];
  const rowH = 150;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = y + 152 + i * (rowH + 14);
    const rx = x + 32;
    const rw = w - 64;
    const on = host.settings[r.key];
    drawRoundRect(ctx, rx, ry, rw, rowH, {
      radius: R.md,
      fill: DS.card,
      stroke: on ? DS.strokeStrong : DS.hair,
      lw: 1,
    });
    flatBadge(ctx, rx + 56, ry + rowH / 2, 34, r.icon, on ? r.color : DS.dim);
    drawText(ctx, r.label, rx + 108, ry + rowH / 2 - 14, { size: 32, weight: 700, color: DS.ice, baseline: 'middle' });
    drawText(ctx, r.sub, rx + 108, ry + rowH / 2 + 24, { size: 18, weight: 600, color: DS.dim, baseline: 'middle' });
    const swX = rx + rw - 40 - 104;
    drawText(ctx, on ? '开启' : '关闭', swX - 18, ry + rowH / 2 + 1, {
      size: 24, weight: 700, color: on ? DS.green : DS.muted, align: 'right', baseline: 'middle',
    });
    flatToggle(ctx, swX, ry + rowH / 2 - 28, on);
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
  // 引导开关说明
  drawText(ctx, '关闭后不再出现任何操作引导气泡，已完成步骤不会重复。', x + 40, y + h - 40, {
    size: 19, weight: 600, color: DS.dim, baseline: 'middle', maxWidth: w - 80, minSize: 15,
  });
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
  const doubled = Boolean(r?.doubled);
  const w = 900;
  const h = 880;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  blueprintModal(ctx, x, y, w, h);
  const cx = W / 2;
  // 标题行
  drawIcon(ctx, 'offline', x + 62, y + 62, 34, DS.cyan, 2.2);
  drawText(ctx, '欢迎回来', x + 96, y + 54, { size: 40, weight: 800, color: DS.ice, baseline: 'middle' });
  drawText(ctx, doubled ? '离线结算 · 激励视频双倍已入账 · 等效 100% 效率' : '离线结算 · 收益已按 50% 效率折算', x + 96, y + 92, { size: 20, weight: 600, color: doubled ? DS.green : DS.muted, baseline: 'middle' });
  drawLine(ctx, x + 40, y + 124, x + w - 40, y + 124, DS.hair, 1);
  if (!r) {
    drawText(ctx, '离线期间没有可结算的收益。', cx, y + h / 2, {
      size: 26, weight: 600, color: DS.muted, align: 'center', baseline: 'middle',
    });
    return;
  }

  // ---- 离线时长 + 上限进度条 ----
  const capHours = Math.max(1, host.stats.offlineCapHours ?? 4);
  const capSec = capHours * 3600;
  const elapsed = Math.max(0, r.elapsedSec);
  const capped = elapsed >= capSec - 1;
  drawText(ctx, `离线 ${fmtDuration(elapsed)}`, cx, y + 168, {
    size: 30, weight: 700, color: DS.iceSoft, align: 'center', baseline: 'middle',
  });
  const barW = w - 160;
  const barX = x + 80;
  const barY = y + 208;
  drawRoundRect(ctx, barX, barY, barW, 6, { radius: 3, fill: 'rgba(130,185,225,0.16)' });
  const ratio = clamp(elapsed / capSec, 0, 1);
  if (ratio > 0.002) {
    drawRoundRect(ctx, barX, barY, Math.max(6, barW * ratio), 6, { radius: 3, fill: capped ? DS.green : DS.cyan });
  }
  drawText(ctx, `离线上限 ${capHours} 小时`, barX, barY + 26, {
    size: 19, weight: 600, color: DS.dim, baseline: 'middle',
  });
  drawText(ctx, capped ? '已达上限' : `已达 ${Math.round(ratio * 100)}%`, barX + barW, barY + 26, {
    size: 19, weight: 700, color: capped ? DS.green : DS.cyanSoft, align: 'right', baseline: 'middle',
  });

  // ---- 醒目翠绿主收益 ----
  drawText(ctx, `+¥${shortNum(r.cash)}`, cx, y + 336, {
    size: 96, weight: 900, color: DS.green, align: 'center', baseline: 'middle',
  });
  drawText(ctx, '离线现金收益', cx, y + 396, {
    size: 20, weight: 600, color: DS.muted, align: 'center', baseline: 'middle',
  });

  // ---- 科研 / 声誉（扁平细边） ----
  const chip = (px: number, icon: IconName, text: string, color: string) => {
    drawRoundRect(ctx, px, y + 432, 236, 62, {
      radius: R.sm,
      fill: 'rgba(6,14,24,0.75)',
      stroke: DS.stroke,
      lw: 1,
    });
    drawIcon(ctx, icon, px + 36, y + 463, 28, color, 2.2);
    drawText(ctx, text, px + 64, y + 464, { size: 30, weight: 800, color: DS.ice, baseline: 'middle' });
  };
  chip(cx - 248, 'science', `+${shortNum(r.science)}`, DS.cyan);
  chip(cx + 12, 'rep', `+${shortNum(r.rep)}`, DS.amber);

  // ---- 离线发射统计 ----
  const autoN = Math.round(r.autoLaunches ?? 0);
  drawText(ctx, doubled ? `离线自动发射 ${autoN} 次 · 已双倍入账 · 等效 100% 效率` : `离线自动发射 ${autoN} 次 · 效率 ${Math.round((host.stats.offlineEfficiency ?? 0.5) * 100)}%`, cx, y + 532, {
    size: 22, weight: 600, color: DS.iceSoft, align: 'center', baseline: 'middle',
  });

  // ---- 按钮：扁平翠绿主按钮 + 次级文本 ----
  const bw = w - 160;
  const bx = x + 80;
  if (!doubled) {
    const by = y + 592;
    const bh = 92;
    const pressed = host.pressedId === 'offline:double';
    // R3 激励视频频控：冷却 / 达到每日上限时按钮置灰，并显示剩余时间。
    const ad = adButtonView('offline_double');
    const oy = pressed && ad.enabled ? 2 : 0;
    const ink = ad.enabled ? DS.greenInk : DS.dim;
    drawRoundRect(ctx, bx, by + (pressed ? 2 : 0), bw, bh, {
      radius: R.md,
      fill: ad.enabled ? (pressed ? DS.greenPressed : DS.green) : 'rgba(16,30,45,0.92)',
      stroke: ad.enabled ? 'rgba(255,255,255,0.08)' : DS.hair,
      lw: 1,
    });
    drawIcon(ctx, 'play', bx + 56, by + bh / 2 + oy, 32, ink, 2.4);
    drawText(ctx, '领取双倍', bx + bw / 2 + 18, by + bh / 2 + 1 + oy, {
      size: 38, weight: 900, color: ink, align: 'center', baseline: 'middle',
    });
    host.hits.push({ id: 'offline:double', x: bx, y: by, w: bw, h: bh, kind: 'button', onClick: actions.offlineDouble });

    drawText(ctx, ad.hint, cx, by + bh + 22, {
      size: 20, weight: 700, color: ad.hintColor, align: 'center', baseline: 'middle',
    });
    drawText(ctx, '普通领取', cx, y + 762, { size: 26, weight: 700, color: DS.muted, align: 'center', baseline: 'middle' });
    host.hits.push({ id: 'offline:claim', x: cx - 160, y: y + 732, w: 320, h: 60, kind: 'button', onClick: actions.offlineClaim });
  } else {
    const by = y + 620;
    const bh = 92;
    const pressed = host.pressedId === 'offline:claim';
    drawRoundRect(ctx, bx, by + (pressed ? 2 : 0), bw, bh, {
      radius: R.md,
      fill: 'rgba(23,201,131,0.12)',
      stroke: DS.green,
      lw: 1,
    });
    drawText(ctx, '收下', cx, by + bh / 2 + 1 + (pressed ? 2 : 0), {
      size: 38, weight: 900, color: DS.green, align: 'center', baseline: 'middle',
    });
    host.hits.push({ id: 'offline:claim', x: bx, y: by, w: bw, h: bh, kind: 'button', onClick: actions.offlineClaim });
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
