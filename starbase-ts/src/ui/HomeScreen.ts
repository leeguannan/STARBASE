import { COLORS } from '../config/theme';
import { FACILITIES } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import { MANAGEMENT_EVENTS, PROTOCOLS, RISK_TIERS, WEATHERS, weatherAt } from '../config/v3';
import { HOME_TABS, MORE_FACILITY_LABEL, homeTabFacilities, type HomeTabId } from '../config/facilityTabs';
import {
  ALTITUDE_MILESTONES,
  FLIGHT_PHASES,
  claimableAltitudeMilestone,
  nextAltitudeMilestone,
} from '../config/milestones';
import { MILESTONE_KM_DIGITS } from '../config/fieldOps';
import { currentGoal } from '../core/goals';
import { isBottleneckFacility } from '../core/bottleneck';
import { trackPreview } from '../core/upgradePreview';
import type { FacilityId, ProtocolId, RiskTier, WeatherId } from '../core/types';

type EventOptionDef = (typeof MANAGEMENT_EVENTS)[number]['options'][number];
import type { SceneRenderer } from '../render/SceneRenderer';
import { drawRoundRect, drawText, drawLine, formatCompact, hexA, clamp } from '../render/CanvasKit';
import { drawIcon, facilityIcon, type IconName } from './Icons';
import { drawSwitch, TAB_H } from './Chrome';
import type { BatchCount, Ui, UiHost } from './UIKit';

export interface HomeHost extends UiHost {
  /** 升级坞当前页签（工厂 / 发射台 / 货运 / 回收台 / 更多设施）。 */
  homeTab: HomeTabId;
  /** 「更多设施」折叠槽里当前展开的设施。 */
  homeFacility: FacilityId | null;
  drawer: FacilityId | null;
  drawerAt: number;
  configOpen: boolean;
  configAt: number;
  eventOpen: boolean;
  eventAt: number;
  setHomeTab(tab: HomeTabId): void;
  setHomeFacility(id: FacilityId): void;
  openBuildingDrawer(id: FacilityId): void;
  closeDrawers(): void;
  toggleConfig(): void;
  toggleEventPanel(): void;
  tapScene(id: string): void;
}

/** 里程碑条高度。 */
export const RIBBON_H = 112;
/** 「飞行领取」主按钮条高度。 */
export const RIBBON_CLAIM_H = 60;
/** 下半屏常驻升级坞总高（目标条 + 4+1 页签 + 诊断/批量行 + 三张三段式卡片）。 */
export const HOME_DOCK_H = 580;

const FONT = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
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
const RISK_SHORT: Record<number, string> = { 0: '常规', 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ', 4: 'Ⅳ' };
const BATCHES: BatchCount[] = [1, 5, 10, 'max'];
/** 四个飞行阶段在高度进度条上的点亮位置。 */
const PHASE_AT = [0, 0.125, 0.6, 0.95];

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
  return RISK_SHORT[t] ?? String(t);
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

function priceTextOf(cost: { cash?: number; science?: number; rep?: number }): string {
  const parts: string[] = [];
  if (cost.cash && cost.cash > 0) parts.push(`¥${formatCompact(Math.floor(cost.cash))}`);
  if (cost.science && cost.science > 0) parts.push(`科研 ${formatCompact(Math.floor(cost.science))}`);
  if (cost.rep && cost.rep > 0) parts.push(`声誉 ${formatCompact(Math.floor(cost.rep))}`);
  return parts.join(' ');
}

/**
 * 主屏 4 段式：
 * ① 顶栏（Chrome.renderTopBar 绘制：航程/科研/声誉 · 发射场名+每分钟收益 · 现金）
 * ② 顶部飞行轨迹与高度里程碑条（领奖按钮紧贴其下）
 * ③ 中段活体工程蓝图沙盘（场景带 viewTop..viewBottom）
 * ④ 下半屏常驻升级区（目标条 + 4 设施页签 + 「更多设施」折叠槽 + 三段式升级卡）
 * 外加底部 5 主入口导航（Chrome.renderTabBar）。全程零抽屉、零弹窗直达升级（配置/事件浮层保留）。
 */
export function renderHome(
  ui: Ui,
  host: HomeHost,
  scene: SceneRenderer,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
  safeTop: number,
): number {
  void scrollY;
  const ctx = ui.ctx;
  const W = ui.w;
  const H = ui.h;
  const time = ui.time;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const tabY = H - host.safeBottom - TAB_H;
  const dockBottom = clipBottom;
  const dockTop = dockBottom - HOME_DOCK_H;
  const ribbonTop = clipTop + 2;
  const bestKm = state.flags.bestFlightAltitudeKm ?? 0;
  const claimedKm = state.flags.claimedMilestones ?? [];
  const claimMile = claimableAltitudeMilestone(bestKm, claimedKm);
  const nextMile = nextAltitudeMilestone(bestKm);
  const ribbonBottom = ribbonTop + RIBBON_H;
  const bandTop = ribbonBottom + (claimMile ? RIBBON_CLAIM_H : 0);
  const bandBottom = dockTop;

  // ---------- ③ 中段活体工程蓝图沙盘（仅占用里程碑条与升级坞之间的场景带） ----------
  ui.clipTop = 0;
  ui.clipBottom = H;
  scene.draw(ctx, sim, {
    W, H, safeTop, safeBottom: host.safeBottom,
    interactive: true,
    focus: null,
    viewTop: ribbonBottom,
    viewBottom: dockTop,
    onHit: (h) => ui.hit(h.id, h.x, h.y, h.w, h.h, () => host.tapScene(h.id), 'scene'),
  });
  ui.clipTop = clipTop;
  ui.clipBottom = tabY;

  // ---------- ② 飞行轨迹与高度里程碑条 ----------
  drawMilestoneRibbon(ctx, ui, host, ribbonTop, bestKm, nextMile, claimMile);

  if (claimMile) {
    const cy = ribbonBottom + 6;
    const ch = RIBBON_CLAIM_H - 12;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.8);
    const pressedClaim = host.pressedId === 'home:claim-flight';
    drawRoundRect(ctx, 20, cy - 3, W - 40, ch + 6, {
      radius: (ch + 6) / 2,
      stroke: hexA('#FFD36E', 0.35 + 0.45 * pulse),
      lw: 3,
      shadowColor: hexA('#FFD36E', 0.3 + 0.3 * pulse),
      shadowBlur: 22,
      shadowY: 0,
    });
    const cg = ctx.createLinearGradient(0, cy, 0, cy + ch);
    cg.addColorStop(0, pressedClaim ? '#E5A93A' : '#FFD978');
    cg.addColorStop(1, pressedClaim ? '#B9801F' : '#E2A233');
    drawRoundRect(ctx, 20, cy + (pressedClaim ? 3 : 0), W - 40, ch, {
      radius: ch / 2,
      fill: cg,
      stroke: '#FFEFC2',
      lw: 2.4,
      shadowColor: 'rgba(242,184,75,0.4)',
      shadowBlur: 20,
      shadowY: 6,
    });
    drawIcon(ctx, 'flight', 92, cy + ch / 2 + (pressedClaim ? 3 : 0), 40, '#1A1206', 2.8);
    drawText(
      ctx,
      `飞行领取 · ${claimMile.title}  +¥${formatCompact(claimMile.reward.cash)} · 科研 +${claimMile.reward.science} · 声誉 +${claimMile.reward.rep}`,
      W / 2 + 20,
      cy + ch / 2 + 2 + (pressedClaim ? 3 : 0),
      { size: 32, weight: 900, color: '#1A1206', align: 'center', baseline: 'middle', maxWidth: W - 220, minSize: 22 },
    );
    ui.hit('home:claim-flight', 20, cy, W - 40, ch, () => {
      const res = sim.claimAltitudeMilestone(claimMile.km);
      if (res.ok) {
        host.sfx('upgrade');
        host.haptic('medium');
        host.saveSoon();
      } else {
        host.sfx('error');
        host.toast(res.reason || '暂不可领取', COLORS.amber);
      }
    }, 'primary');
  }

  // ---------- 主行动按钮（点火 / 整备 / 抢修 / 建造）悬浮于场景带左上天空 ----------
  drawPrimaryAction(ctx, ui, host, bandTop + 10, W);

  // ---------- 右侧极简侧边徽章：天气 · 风险/协议/保险 · 事件 · 试飞 · 回收 ----------
  drawSideBadges(ctx, ui, host, W, bandTop + 14, time);

  // ---------- ④ 下半屏常驻升级区 ----------
  drawDock(ctx, ui, host, W, dockTop, time);

  // ---------- 发射配置浮层 ----------
  if (host.configOpen) {
    const at = clamp((time - host.configAt) / 0.16, 0, 1);
    drawConfigPanel(ctx, ui, host, safeTop, at, W);
  }

  // ---------- 随机事件精简选择卡 ----------
  const activeEvent = state.management.activeEvent;
  if (host.eventOpen && activeEvent) {
    const at = clamp((time - host.eventAt) / 0.16, 0, 1);
    drawEventPanel(ctx, ui, host, safeTop, at, W, activeEvent.id);
  }

  return 0;
}

// ---------------------------------------------------------------------------
// 里程碑条
// ---------------------------------------------------------------------------
function drawMilestoneRibbon(
  ctx: Ui['ctx'],
  ui: Ui,
  host: HomeHost,
  top: number,
  bestKm: number,
  nextMile: ReturnType<typeof nextAltitudeMilestone>,
  claimMile: ReturnType<typeof claimableAltitudeMilestone>,
): void {
  const W = ui.w;
  const x = 16;
  const w = W - 32;
  const h = RIBBON_H;
  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, 'rgba(16,40,66,0.94)');
  g.addColorStop(1, 'rgba(7,20,36,0.94)');
  drawRoundRect(ctx, x, top, w, h, {
    radius: 30,
    fill: g,
    stroke: 'rgba(110,200,245,0.4)',
    lw: 2,
    shadowColor: 'rgba(0,0,0,0.4)',
    shadowBlur: 16,
    shadowY: 6,
  });

  const targetKm = nextMile ? nextMile.km : ALTITUDE_MILESTONES[ALTITUDE_MILESTONES.length - 1].km;
  const ratio = clamp(bestKm / Math.max(1, targetKm), 0, 1);
  const title = nextMile ? `${nextMile.title}` : '同步轨道高度 · 全部达成';

  // 左：里程碑图标 + 名称
  drawIcon(ctx, 'satellite', x + 52, top + 38, 40, '#9DE7FF', 2.6);
  drawText(ctx, title, x + 88, top + 38, { size: 30, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: 420, minSize: 22 });

  // 中：四段飞行轨迹 + 实时进度条
  const barX = x + 88;
  const barR = x + w - 300;
  const barW = Math.max(180, barR - barX);
  const barY = top + 74;
  const barH = 12;
  drawRoundRect(ctx, barX, barY, barW, barH, { radius: barH / 2, fill: 'rgba(12,30,52,0.9)', stroke: 'rgba(90,150,200,0.32)', lw: 1.5 });
  if (ratio > 0.001) {
    const fg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fg.addColorStop(0, '#2F9BE8');
    fg.addColorStop(0.6, '#47D1FF');
    fg.addColorStop(1, '#8CFFD2');
    ctx.save();
    ctx.shadowColor = 'rgba(71,209,255,0.55)';
    ctx.shadowBlur = 12;
    drawRoundRect(ctx, barX, barY, Math.max(barH, barW * ratio), barH, { radius: barH / 2, fill: fg });
    ctx.restore();
  }
  for (let i = 0; i < FLIGHT_PHASES.length; i++) {
    const px = barX + barW * PHASE_AT[i];
    const lit = ratio >= PHASE_AT[i] - 1e-6;
    const col = lit ? '#8CFFD2' : '#6F8CA8';
    // 节点
    ctx.save();
    ctx.fillStyle = lit ? '#8CFFD2' : '#12283F';
    ctx.strokeStyle = lit ? '#C8FFE8' : 'rgba(120,160,195,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, barY + barH / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    drawText(ctx, FLIGHT_PHASES[i], px, top + 100, {
      size: 19, weight: lit ? 800 : 600, color: col, align: i === 0 ? 'left' : i === FLIGHT_PHASES.length - 1 ? 'right' : 'center', baseline: 'middle',
    });
  }

  // 右：当前/目标 KM 与「里程碑 ›」
  const cur = bestKm.toFixed(MILESTONE_KM_DIGITS);
  drawText(ctx, `${cur} / ${targetKm} KM`, x + w - 24, top + 38, {
    size: 28, weight: 900, color: '#8CFFD2', align: 'right', baseline: 'middle', maxWidth: 230, minSize: 20,
  });
  drawText(ctx, '里程碑 ›', x + w - 24, top + 76, {
    size: 23, weight: 800, color: '#9DE7FF', align: 'right', baseline: 'middle',
  });
  ui.hit('home:milestone', x + w - 250, top + 4, 238, h - 8, () => {
    if (nextMile) {
      host.toast(`下一里程碑 ${nextMile.km} KM · 奖励 ¥${formatCompact(nextMile.reward.cash)}`, COLORS.cyan);
    } else {
      host.toast('全部高度里程碑已达成', COLORS.green);
    }
    if (claimMile) host.sfx('upgrade'); else host.sfx('click');
  }, 'chip');
}

// ---------------------------------------------------------------------------
// 主行动按钮（原 ACTION_H 主按钮状态机，改为场景带左上悬浮胶囊）
// ---------------------------------------------------------------------------
function drawPrimaryAction(ctx: Ui['ctx'], ui: Ui, host: HomeHost, y: number, W: number): void {
  const state = host.state;
  const sim = host.sim;
  const time = ui.time;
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
    const next = Object.keys(FACILITIES).find((id) => !state.facilities[id as FacilityId].built && id !== 'pad1') as FacilityId | undefined;
    if (next) {
      const st = sim.facilityStatus(next);
      const can = st.canBuild;
      const short = MORE_FACILITY_LABEL[next as keyof typeof MORE_FACILITY_LABEL] ?? FACILITY_SHORT[next] ?? next;
      primary = { label: `建造 ${short} ${priceTextOf(st.cost)}`, icon: facilityIcon(next), color: can ? COLORS.amberBright : '#8FA8C0', pulse: can, enabled: can, action: () => host.tapScene(`scene:${next}`) };
    } else {
      primary = { label: '整备加速', icon: 'boost', color: COLORS.cyan, pulse: false, enabled: true, action: () => host.tapScene('scene:pad1') };
    }
  }

  const btnH = 74;
  const labelSize = primary.label.length > 12 ? 29 : 34;
  const pX = 18;
  const pW = clamp(120 + primary.label.length * labelSize * 0.92, 300, 560);
  const pressed = host.pressedId === 'home:primary';
  const oy = pressed ? 3 : 0;
  void W;
  if (primary.pulse && primary.enabled) {
    const a = 0.3 + 0.3 * Math.sin(time * 3.6);
    drawRoundRect(ctx, pX - 4, y - 4, pW + 8, btnH + 8, { radius: 40, stroke: hexA(primary.color, a), lw: 3.2, shadowColor: hexA(primary.color, a * 0.8), shadowBlur: 20, shadowY: 0 });
  }
  const pg = ctx.createLinearGradient(0, y, 0, y + btnH);
  if (!primary.enabled) {
    pg.addColorStop(0, 'rgba(21,42,66,0.92)'); pg.addColorStop(1, 'rgba(15,32,53,0.92)');
  } else if (primary.color === COLORS.amberBright) {
    pg.addColorStop(0, pressed ? '#E5A93A' : '#FFD36E'); pg.addColorStop(1, pressed ? '#C18728' : '#E0A033');
  } else if (primary.color === COLORS.red) {
    pg.addColorStop(0, pressed ? '#7A3448' : '#8E3E55'); pg.addColorStop(1, pressed ? '#4A2132' : '#5A283C');
  } else {
    pg.addColorStop(0, pressed ? '#18405F' : '#1B4E74'); pg.addColorStop(1, pressed ? '#102B45' : '#123A5C');
  }
  drawRoundRect(ctx, pX, y + oy, pW, btnH, {
    radius: 37,
    fill: pg,
    stroke: primary.enabled ? (primary.color === COLORS.amberBright ? '#FFE9B0' : hexA(primary.color, 0.8)) : 'rgba(110,140,170,0.35)',
    lw: 2.4,
    shadowColor: primary.enabled && primary.color === COLORS.amberBright ? 'rgba(242,184,75,0.32)' : 'rgba(0,0,0,0.4)',
    shadowBlur: 18,
    shadowY: 4,
  });
  const dark = primary.enabled && primary.color === COLORS.amberBright;
  const ink = dark ? '#0A1626' : primary.enabled ? '#EAF8FF' : '#8FA8C0';
  drawIcon(ctx, primary.icon, pX + 48, y + oy + btnH / 2, 40, dark ? '#0A1626' : primary.enabled ? primary.color : '#7F9AB5', 2.8);
  drawText(ctx, primary.label, pX + 84, y + oy + btnH / 2 + 2, {
    size: labelSize, weight: 900, color: ink, baseline: 'middle', maxWidth: pW - 110, minSize: 22,
  });
  if (primary.enabled) ui.hit('home:primary', pX, y, pW, btnH, primary.action, 'primary');
}

// ---------------------------------------------------------------------------
// 右侧极简侧边徽章
// ---------------------------------------------------------------------------
function drawSideBadges(ctx: Ui['ctx'], ui: Ui, host: HomeHost, W: number, top: number, time: number): void {
  const state = host.state;
  const R = 26;
  const cy = top + R + 2;
  const step = 62;
  let cx = W - 48;

  const badge = (icon: IconName | null, color: string, pulse = 0) => {
    if (pulse > 0) {
      ctx.save();
      ctx.strokeStyle = hexA(color, 0.35 * pulse);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    drawRoundRect(ctx, cx - R, cy - R, R * 2, R * 2, {
      radius: R * 0.72,
      fill: 'rgba(7,20,36,0.86)',
      stroke: hexA(color, 0.62),
      lw: 2,
      shadowColor: 'rgba(0,0,0,0.35)',
      shadowBlur: 10,
      shadowY: 3,
    });
    if (icon) drawIcon(ctx, icon, cx, cy + 1, 30, color, 2.5);
  };

  // 1) 动态天气（点击展开发射配置）
  const weather = weatherAt(state.gameTimeSec);
  const wid = weather.id as WeatherId;
  const wcol = WEATHERS[wid]?.color ?? COLORS.cyan;
  badge(null, wcol);
  weatherGlyph(ctx, wid, cx, cy, 14, wcol, time);
  if (state.insuranceEnabled) {
    ctx.save();
    ctx.fillStyle = '#06131F';
    ctx.beginPath();
    ctx.arc(cx + R - 6, cy + R - 8, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawIcon(ctx, 'shield', cx + R - 6, cy + R - 8, 20, COLORS.green, 2.4);
  }
  ui.hit('home:config', cx - R - 6, cy - R - 6, R * 2 + 12, R * 2 + 12, () => host.toggleConfig(), 'chip');
  cx -= step;

  // 2) 高风险协议 / 风险档位（同样挂到配置浮层）
  const riskDef = RISK_TIERS[state.riskTier];
  const rcol = riskDef?.color ?? COLORS.amber;
  badge('warning', rcol, state.riskTier >= 3 ? 0.6 + 0.4 * Math.sin(time * 4.2) : 0);
  ui.hit('home:config', cx - R - 6, cy - R - 6, R * 2 + 12, R * 2 + 12, () => host.toggleConfig(), 'chip');
  cx -= step;

  // 3) 随机事件
  const activeEvent = state.management.activeEvent;
  if (activeEvent) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
    badge('warning', COLORS.amberBright, pulse);
    drawText(ctx, '!', cx, cy + 2, { size: 32, weight: 900, color: '#FFE9B0', align: 'center', baseline: 'middle' });
    ui.hit('home:event', cx - R - 6, cy - R - 6, R * 2 + 12, R * 2 + 12, () => host.toggleEventPanel(), 'chip');
    cx -= step;
  }

  // 4) 试飞小游戏
  badge('flight', COLORS.cyan);
  ui.hit('challenge:flight', cx - R - 6, cy - R - 6, R * 2 + 12, R * 2 + 12, () => host.startChallenge('flight'), 'mini');
  cx -= step;

  // 5) 回收小游戏（回收平台建成后）
  if (state.facilities.asds.built) {
    badge('landing', COLORS.green);
    ui.hit('challenge:landing', cx - R - 6, cy - R - 6, R * 2 + 12, R * 2 + 12, () => host.startChallenge('landing'), 'mini');
  }
}

// ---------------------------------------------------------------------------
// 下半屏常驻升级区
// ---------------------------------------------------------------------------
function drawDock(ctx: Ui['ctx'], ui: Ui, host: HomeHost, W: number, dockTop: number, time: number): void {
  const state = host.state;
  const sim = host.sim;
  const stats = host.stats;
  const g = ctx.createLinearGradient(0, dockTop, 0, dockTop + HOME_DOCK_H);
  g.addColorStop(0, 'rgba(11,28,50,0.975)');
  g.addColorStop(0.45, 'rgba(8,22,40,0.98)');
  g.addColorStop(1, 'rgba(5,15,28,0.99)');
  drawRoundRect(ctx, 0, dockTop, W, HOME_DOCK_H + 80, {
    radius: 42,
    fill: g,
    stroke: 'rgba(110,200,245,0.42)',
    lw: 2.2,
    shadowColor: 'rgba(0,0,0,0.5)',
    shadowBlur: 30,
    shadowY: -8,
  });
  drawLine(ctx, 60, dockTop + 2, W - 60, dockTop + 2, 'rgba(120,220,255,0.26)', 2);

  // ---------- 单行线性目标条 ----------
  const gb = currentGoal(state);
  const goalY = dockTop + 12;
  const goalH = 64;
  const gx = 20;
  const gw = W - 40;
  drawRoundRect(ctx, gx, goalY, gw, goalH, {
    radius: 22,
    fill: 'rgba(13,36,60,0.92)',
    stroke: gb && gb.done && !gb.claimed ? hexA(COLORS.amberBright, 0.8) : 'rgba(100,170,220,0.34)',
    lw: 2,
  });
  if (gb) {
    const canClaim = gb.done && !gb.claimed;
    const claimablePulse = canClaim ? 0.55 + 0.45 * Math.sin(time * 4) : 0;
    drawIcon(ctx, canClaim ? 'gift' : 'missions', gx + 40, goalY + goalH / 2, 34, canClaim ? COLORS.amberBright : COLORS.cyan, 2.6);
    drawText(ctx, `目标 · ${gb.def.title}`, gx + 72, goalY + 22, { size: 27, weight: 800, color: '#F2FAFF', baseline: 'middle', maxWidth: gw - 380, minSize: 20 });
    // 进度条
    const pbX = gx + 72;
    const pbW = Math.max(160, gw - 380 - 72);
    const pbY = goalY + 42;
    const ratio = gb.def.target > 0 ? clamp(gb.progress / gb.def.target, 0, 1) : 0;
    drawRoundRect(ctx, pbX, pbY, pbW, 10, { radius: 5, fill: 'rgba(12,30,52,0.9)', stroke: 'rgba(90,150,200,0.3)', lw: 1.2 });
    if (ratio > 0.001) drawRoundRect(ctx, pbX, pbY, Math.max(10, pbW * ratio), 10, { radius: 5, fill: canClaim ? '#FFD36E' : '#47D1FF' });
    drawText(ctx, gb.progressText, gx + 72 + pbW + 16, goalY + goalH / 2 + 1, { size: 24, weight: 800, color: canClaim ? '#FFE08A' : '#9DE7FF', baseline: 'middle' });
    // 一键领取 / 进行中
    const btnW = 196;
    const btnH = 48;
    const bx = gx + gw - btnW - 10;
    const by = goalY + (goalH - btnH) / 2;
    if (canClaim) {
      const pressed = host.pressedId === 'goal:claim';
      const bg = ctx.createLinearGradient(0, by, 0, by + btnH);
      bg.addColorStop(0, '#FFE08A');
      bg.addColorStop(1, '#E2A233');
      drawRoundRect(ctx, bx, by - 2, btnW, btnH + 4, { radius: (btnH + 4) / 2, stroke: hexA('#FFD36E', 0.3 + 0.5 * claimablePulse), lw: 3 });
      drawRoundRect(ctx, bx, by + (pressed ? 2 : 0), btnW, btnH, {
        radius: btnH / 2, fill: bg, stroke: '#FFEFC2', lw: 2,
        shadowColor: 'rgba(242,184,75,0.45)', shadowBlur: 16, shadowY: 3,
      });
      drawText(ctx, '一键领取', bx + btnW / 2, by + btnH / 2 + 1 + (pressed ? 2 : 0), { size: 27, weight: 900, color: '#1A1206', align: 'center', baseline: 'middle' });
      ui.hit('goal:claim', bx, by - 4, btnW, btnH + 8, () => {
        const res = sim.claimGoal(gb.def.id);
        if (res.ok) {
          host.sfx('upgrade');
          host.haptic('medium');
          host.toast(`目标奖励已领取：+¥${formatCompact(res.rewards?.cash ?? 0)}`, COLORS.green);
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(res.reason || '暂不可领取', COLORS.amber);
        }
      }, 'claim');
    } else {
      drawRoundRect(ctx, bx, by, btnW, btnH, { radius: btnH / 2, fill: 'rgba(14,36,60,0.9)', stroke: 'rgba(100,170,220,0.3)', lw: 1.8 });
      drawText(ctx, gb.claimed ? '目标全部完成' : '进行中…', bx + btnW / 2, by + btnH / 2 + 1, { size: 24, weight: 800, color: '#8FB4D4', align: 'center', baseline: 'middle' });
    }
  }

  // ---------- 常驻 4 设施页签 + 「更多设施」折叠槽 ----------
  const tabRowY = dockTop + 86;
  const tabRowH = 68;
  const tabs = HOME_TABS;
  const tabW = Math.floor((W - 40 - (tabs.length - 1) * 8) / tabs.length);
  for (let i = 0; i < tabs.length; i++) {
    const td = tabs[i];
    const on = host.homeTab === td.id;
    const tx = 20 + i * (tabW + 8);
    const pressed = host.pressedId === `home:tab:${td.id}`;
    const facs = homeTabFacilities(td.id);
    const builtCount = facs.filter((f) => state.facilities[f].built).length;
    const allUnbuilt = builtCount === 0;
    const bottleneckHere = facs.some((f) => state.facilities[f].built && isBottleneckFacility(f, stats.bottleneck));
    const ty = tabRowY + (pressed ? 2 : 0);
    if (on) {
      const tg = ctx.createLinearGradient(0, ty, 0, ty + tabRowH);
      tg.addColorStop(0, '#FFD978');
      tg.addColorStop(1, '#D99A2C');
      drawRoundRect(ctx, tx, ty, tabW, tabRowH, {
        radius: 22, fill: tg, stroke: '#FFEFC2', lw: 2.2,
        shadowColor: 'rgba(242,184,75,0.35)', shadowBlur: 16, shadowY: 4,
      });
    } else {
      drawRoundRect(ctx, tx, ty, tabW, tabRowH, {
        radius: 22, fill: 'rgba(13,36,60,0.86)', stroke: 'rgba(100,170,220,0.3)', lw: 1.8,
      });
    }
    const ink = on ? '#1A1206' : allUnbuilt ? '#7C95AC' : '#D6ECFF';
    drawText(ctx, td.label, tx + tabW / 2, ty + tabRowH / 2 + 1, { size: td.id === 'more' ? 28 : 32, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: tabW - 28, minSize: 20 });
    if (allUnbuilt) {
      drawIcon(ctx, 'lock', tx + tabW - 26, ty + 22, 22, on ? '#3A2A08' : '#7C95AC', 2.4);
    }
    if (bottleneckHere) {
      ctx.save();
      ctx.fillStyle = on ? '#7A1F1F' : '#FFB454';
      ctx.beginPath();
      ctx.arc(tx + 22, ty + 20, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ui.hit(`home:tab:${td.id}`, tx, tabRowY, tabW, tabRowH, () => host.setHomeTab(td.id), 'tab');
  }

  // ---------- 诊断行 / 「更多设施」子设施 chips + 批量选择 ----------
  const infoY = dockTop + 164;
  const infoH = 54;
  if (host.homeTab === 'more') {
    const moreIds = homeTabFacilities('more');
    const chipW = 216;
    for (let i = 0; i < moreIds.length; i++) {
      const fid = moreIds[i];
      const on = activeFacility(host) === fid;
      const cx0 = 20 + i * (chipW + 7);
      const built = state.facilities[fid].built;
      const pressed = host.pressedId === `home:more:${fid}`;
      drawRoundRect(ctx, cx0, infoY + (pressed ? 2 : 0), chipW, infoH, {
        radius: 18,
        fill: on ? hexA(COLORS.cyan, 0.22) : 'rgba(13,36,60,0.82)',
        stroke: on ? hexA(COLORS.cyan, 0.78) : 'rgba(100,170,220,0.28)',
        lw: on ? 2.2 : 1.6,
      });
      drawIcon(ctx, built ? facilityIcon(fid) : 'lock', cx0 + 30, infoY + infoH / 2 + (pressed ? 2 : 0), 26, on ? COLORS.cyan : built ? '#9DC7E8' : '#6F8CA8', 2.4);
      const lv = stats.facilityLevel[fid] ?? 0;
      drawText(ctx, `${MORE_FACILITY_LABEL[fid]}`, cx0 + 54, infoY + infoH / 2 + 1 + (pressed ? 2 : 0), {
        size: 24, weight: 800, color: on ? '#F2FAFF' : built ? '#C6E2F6' : '#7C95AC', baseline: 'middle', maxWidth: 96, minSize: 16,
      });
      drawText(ctx, built ? `Lv.${lv}` : '未建', cx0 + chipW - 12, infoY + infoH / 2 + 2 + (pressed ? 2 : 0), {
        size: 19, weight: 800, color: built ? hexA(COLORS.cyan, 0.9) : '#7C95AC', align: 'right', baseline: 'middle',
      });
      ui.hit(`home:more:${fid}`, cx0, infoY, chipW, infoH, () => host.setHomeFacility(fid), 'tab');
    }
  } else {
    const b = stats.bottleneck;
    const warn = b?.severity === 'warn';
    drawText(ctx, warn ? `产出链诊断 · ${b.label}：${b.detail}` : '产出链诊断 · 产线运行平稳，没有明显短板', 30, infoY + infoH / 2 + 1, {
      size: 22, weight: 700, color: warn ? '#FFB454' : '#8FB4D4', baseline: 'middle', maxWidth: W - 40 - 290, minSize: 16,
    });
  }
  // 批量选择（×1 ×5 ×10 MAX）
  const batchW = 62;
  const batchH = 46;
  const batchTotal = BATCHES.length * batchW + (BATCHES.length - 1) * 7;
  let bx = 20 + (W - 40) - batchTotal;
  for (const b of BATCHES) {
    const on = host.batch === b;
    const pressed = host.pressedId === `home:batch:${b}`;
    drawRoundRect(ctx, bx, infoY + (infoH - batchH) / 2 + (pressed ? 2 : 0), batchW, batchH, {
      radius: 14,
      fill: on ? hexA(COLORS.amberBright, 0.92) : 'rgba(13,36,60,0.9)',
      stroke: on ? '#FFE9B0' : 'rgba(100,170,220,0.32)',
      lw: 1.8,
    });
    drawText(ctx, b === 'max' ? 'MAX' : `×${b}`, bx + batchW / 2, infoY + infoH / 2 + 1 + (pressed ? 2 : 0), {
      size: 22, weight: 800, color: on ? '#1A1206' : '#BFE0F5', align: 'center', baseline: 'middle',
    });
    ui.hit(`home:batch:${b}`, bx, infoY, batchW, infoH, () => host.setBatch(b), 'batch');
    bx += batchW + 7;
  }

  // ---------- 三段式升级卡 ----------
  const fid = activeFacility(host);
  const def = FACILITIES[fid];
  const built = state.facilities[fid].built;
  const cardX = 20;
  const cardW = W - 40;
  const cardsTop = dockTop + 230;
  const cardH = 104;
  const cardGap = 12;

  if (!built) {
    // 未建成：直接给建造卡
    const st = sim.facilityStatus(fid);
    const cg = ctx.createLinearGradient(0, cardsTop, 0, cardsTop + 220);
    cg.addColorStop(0, 'rgba(16,40,66,0.94)');
    cg.addColorStop(1, 'rgba(9,24,42,0.96)');
    drawRoundRect(ctx, cardX, cardsTop, cardW, 220, {
      radius: 28, fill: cg, stroke: st.canBuild ? hexA(COLORS.amberBright, 0.7) : 'rgba(100,150,190,0.32)', lw: 2.2,
    });
    drawRoundRect(ctx, cardX + 20, cardsTop + 28, 76, 76, { radius: 22, fill: 'rgba(8,22,40,0.9)', stroke: 'rgba(110,190,240,0.4)', lw: 2 });
    drawIcon(ctx, facilityIcon(fid), cardX + 58, cardsTop + 66, 46, st.canBuild ? COLORS.amberBright : '#8FA8C0', 2.6);
    drawText(ctx, `${FACILITY_LABEL_CN[fid]} · 尚未建成`, cardX + 112, cardsTop + 48, { size: 34, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: cardW - 140, minSize: 24 });
    drawText(ctx, def.subtitle || def.desc || '', cardX + 112, cardsTop + 92, { size: 23, weight: 600, color: '#9DC7E8', baseline: 'middle', maxWidth: cardW - 140, minSize: 16 });
    const bBtnW = 240;
    const bBtnH = 62;
    const bbx = cardX + cardW - bBtnW - 20;
    const bby = cardsTop + 220 - bBtnH - 20;
    const pressedB = host.pressedId === `home:build:${fid}`;
    const bg2 = ctx.createLinearGradient(0, bby, 0, bby + bBtnH);
    bg2.addColorStop(0, st.canBuild ? '#FFD978' : '#22405C');
    bg2.addColorStop(1, st.canBuild ? '#D99A2C' : '#16293F');
    drawRoundRect(ctx, bbx, bby + (pressedB ? 2 : 0), bBtnW, bBtnH, {
      radius: 31, fill: bg2, stroke: st.canBuild ? '#FFEFC2' : 'rgba(100,140,175,0.4)', lw: 2,
    });
    drawText(ctx, st.canBuild ? `建造 ${priceTextOf(st.cost)}` : (st.reason || '尚未满足条件'), bbx + bBtnW / 2, bby + bBtnH / 2 + 1 + (pressedB ? 2 : 0), {
      size: st.canBuild ? 27 : 23, weight: 900, color: st.canBuild ? '#1A1206' : '#9FB6CC', align: 'center', baseline: 'middle', maxWidth: bBtnW - 24, minSize: 18,
    });
    ui.hit(`home:build:${fid}`, bbx, bby, bBtnW, bBtnH, () => host.tapScene(`scene:${fid}`), 'build');
    return;
  }

  const isBottleneck = isBottleneckFacility(fid, stats.bottleneck);
  for (let i = 0; i < def.tracks.length && i < 3; i++) {
    const tr = def.tracks[i];
    const st = sim.facilityTrackStatus(fid, i);
    const bs = sim.facilityTrackBatchStatus(fid, i, host.batch);
    const pv = trackPreview(state, fid, i);
    const y = cardsTop + i * (cardH + cardGap);
    const tcol = TRACK_COLOR[tr.id] ?? COLORS.cyan;
    const maxed = st.level >= st.maxLevel;
    const can = !maxed && bs.affordable && bs.levels > 0;
    const id = `home:track:${fid}:${i}`;
    const pressed = host.pressedId === id;
    const oy = pressed ? 3 : 0;
    const cg = ctx.createLinearGradient(0, y, 0, y + cardH);
    cg.addColorStop(0, can ? hexA(tcol, 0.16) : 'rgba(14,34,58,0.92)');
    cg.addColorStop(1, can ? 'rgba(10,28,48,0.96)' : 'rgba(8,20,38,0.94)');
    drawRoundRect(ctx, cardX, y + oy, cardW, cardH, {
      radius: 26,
      fill: cg,
      stroke: isBottleneck ? hexA(COLORS.amberBright, 0.85) : can ? hexA(tcol, 0.6) : 'rgba(95,135,170,0.3)',
      lw: isBottleneck ? 2.8 : can ? 2.2 : 1.8,
      shadowColor: isBottleneck ? hexA(COLORS.amberBright, 0.25) : can ? hexA(tcol, 0.18) : 'rgba(0,0,0,0.3)',
      shadowBlur: isBottleneck || can ? 16 : 8,
      shadowY: 4,
    });
    // 左：图标徽章
    drawRoundRect(ctx, cardX + 16, y + oy + 22, 60, 60, {
      radius: 18, fill: 'rgba(8,22,40,0.88)', stroke: hexA(tcol, can ? 0.76 : 0.34), lw: 2,
    });
    drawIcon(ctx, TRACK_ICON[tr.id] ?? 'boost', cardX + 46, y + oy + 52, 36, can ? tcol : hexA(tcol, 0.66), 2.5);
    // 第一段：名称 + 等级/上限
    const tName = tr.name;
    drawText(ctx, tName, cardX + 92, y + oy + 34, {
      size: 30, weight: 900, color: can ? '#F2FAFF' : '#C4D8EA', baseline: 'middle', maxWidth: 300, minSize: 22,
    });
    const nameW = Math.min(300, tName.length * 30);
    const lvText = bs.levels > 1 && !maxed ? `Lv.${st.level} → ${Math.min(st.maxLevel, st.level + bs.levels)}` : `Lv.${st.level}/${st.maxLevel}`;
    drawText(ctx, lvText, cardX + 92 + nameW + 16, y + oy + 36, { size: 23, weight: 800, color: hexA(tcol, 0.95), baseline: 'middle', maxWidth: 240, minSize: 16 });
    // 第二段：当前值 → 下一档
    const arrow = maxed ? '已满级' : `${pv ? pv.now : '—'}  →  ${pv ? pv.next : '—'}`;
    drawText(ctx, `▲ ${arrow}`, cardX + 92, y + oy + 74, {
      size: 24, weight: 700, color: maxed ? COLORS.amberBright : can ? '#9DE7FF' : '#7FA3C0', baseline: 'middle', maxWidth: 620, minSize: 17,
    });
    // 第三段：升级价格按钮
    const pbW = 220;
    const pbH = 72;
    const pbx = cardX + cardW - pbW - 16;
    const pby = y + oy + 16;
    const pressedP = pressed;
    const label = maxed ? 'MAX' : `¥${formatCompact(Math.ceil(bs.total))}`;
    if (can) {
      const pg = ctx.createLinearGradient(0, pby, 0, pby + pbH);
      pg.addColorStop(0, '#FFE08A');
      pg.addColorStop(1, '#E2A233');
      drawRoundRect(ctx, pbx, pby + (pressedP ? 2 : 0), pbW, pbH, {
        radius: 24, fill: pg, stroke: '#FFEFC2', lw: 2.2,
        shadowColor: 'rgba(242,184,75,0.4)', shadowBlur: 16, shadowY: 4,
      });
    } else {
      drawRoundRect(ctx, pbx, pby + (pressedP ? 2 : 0), pbW, pbH, {
        radius: 24, fill: maxed ? hexA(COLORS.amberBright, 0.16) : 'rgba(14,36,60,0.9)',
        stroke: maxed ? hexA(COLORS.amberBright, 0.55) : 'rgba(95,135,170,0.34)', lw: 1.8,
      });
    }
    const pInk = can ? '#1A1206' : maxed ? COLORS.amberBright : '#8FA8C0';
    drawText(ctx, label, pbx + pbW / 2, pby + 26 + (pressedP ? 2 : 0), { size: 36, weight: 900, color: pInk, align: 'center', baseline: 'middle', maxWidth: pbW - 30, minSize: 24 });
    const subText = maxed ? '等级上限' : bs.levels > 1 ? `+${bs.levels} 级` : can ? '点击升级' : (st.canUpgrade ? bs.affordable ? '升级' : '资源不足' : (st.reason || '不可升级'));
    drawText(ctx, subText, pbx + pbW / 2, pby + 56 + (pressedP ? 2 : 0), { size: 20, weight: 800, color: can ? '#3A2A08' : maxed ? COLORS.amberBright : '#7F9AB5', align: 'center', baseline: 'middle', maxWidth: pbW - 24, minSize: 15 });

    // 瓶颈角标（右上角，压在卡片上沿）
    if (isBottleneck && i === 0) {
      const tw = 138;
      const th = 34;
      const txx = cardX + cardW - 250 - tw - 22;
      const tyy = y + 14 + oy;
      const pg2 = ctx.createLinearGradient(0, tyy, 0, tyy + th);
      pg2.addColorStop(0, '#FFE08A');
      pg2.addColorStop(1, '#F2A23A');
      drawRoundRect(ctx, txx, tyy, tw, th, {
        radius: th / 2, fill: pg2, stroke: '#FFF2CC', lw: 1.8,
        shadowColor: 'rgba(242,184,75,0.55)', shadowBlur: 14, shadowY: 2,
      });
      drawText(ctx, '生产瓶颈', txx + tw / 2, tyy + th / 2 + 1, { size: 22, weight: 900, color: '#1A1206', align: 'center', baseline: 'middle' });
    }

    ui.hit(id, cardX, y, cardW, cardH, () => {
      if (maxed) { host.sfx('error'); return; }
      const res = sim.upgradeFacilityTrackBatch(fid, i, host.batch);
      if (res.ok) {
        host.sfx('upgrade');
        host.saveSoon();
      } else {
        host.sfx('error');
        host.toast(res.reason || '资金不足', COLORS.amber);
      }
    }, 'track');
  }
}

const FACILITY_LABEL_CN: Record<FacilityId, string> = {
  pad1: '1 号发射坪', factory: '航材制造工厂', transport: '重载转运系统', vab: '垂直总装大楼',
  cryo: '低温推进剂农场', asds: '海上回收平台', pad2_deep: '深空发射工位',
};

/** 升级坞当前展示的设施：普通页签取该页签设施；「更多设施」取当前展开的折叠设施。 */
function activeFacility(host: HomeHost): FacilityId {
  if (host.homeTab !== 'more') return homeTabFacilities(host.homeTab)[0];
  if (host.homeFacility) return host.homeFacility;
  const more = homeTabFacilities('more');
  const built = more.find((f) => host.state.facilities[f].built);
  return built ?? more[0];
}

// ---------------------------------------------------------------------------
// 发射配置浮层（协议 / 风险档 / 保险 / 自动发射）
// ---------------------------------------------------------------------------
function drawConfigPanel(ctx: Ui['ctx'], ui: Ui, host: HomeHost, safeTop: number, at: number, W: number): void {
  const state = host.state;
  const sim = host.sim;
  // 点击面板外关闭（不发声）
  ui.hit('overlay:mask', 0, 0, W, ui.h, () => host.closeDrawers(), 'overlay-mask');
  const w = 660;
  const x = 24;
  const y = safeTop + 96 + 60 + (1 - easeOutCubic(at)) * 14;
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

// ---------------------------------------------------------------------------
// 随机事件精简选择卡
// ---------------------------------------------------------------------------
function drawEventPanel(ctx: Ui['ctx'], ui: Ui, host: HomeHost, safeTop: number, at: number, W: number, eventId: string): void {
  const def = MANAGEMENT_EVENTS.find((e) => e.id === eventId);
  if (!def) return;
  ui.hit('overlay:mask', 0, 0, W, ui.h, () => host.closeDrawers(), 'overlay-mask');
  const w = 860;
  const x = (W - w) / 2;
  const y = safeTop + 96 + 60 + (1 - easeOutCubic(at)) * 14;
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

void FONT;
void PROTOCOLS;
void ROCKETS;
void WEATHER_SHORT;
void FACILITY_SHORT;
