import { FACILITIES } from '../config/facilities';
import { MANAGEMENT_EVENTS, RISK_TIERS, WEATHERS } from '../config/v3';
import { HOME_TABS, MORE_FACILITY_LABEL, homeTabFacilities, type HomeTabId } from '../config/facilityTabs';
import {
  ALTITUDE_MILESTONES,
  claimableAltitudeMilestone,
  milestoneBonusMult,
  nextAltitudeMilestone,
} from '../config/milestones';
import { MILESTONE_KM_DIGITS } from '../config/fieldOps';
import { GOAL_SEQUENCE, currentGoal } from '../core/goals';
import { isBottleneckFacility } from '../core/bottleneck';
import { trackPreview } from '../core/upgradePreview';
import { effectiveRangeKm, rotationWeatherAt } from '../core/formulas';
import { nextUnclaimedMilestone } from '../core/flight/mission';
import type { FacilityId, ProtocolId, RiskTier, WeatherId } from '../core/types';

type EventOptionDef = (typeof MANAGEMENT_EVENTS)[number]['options'][number];
import type { SceneRenderer } from '../render/SceneRenderer';
import { drawRoundRect, drawText, drawLine, formatCompact, hexA, clamp, measureText } from '../render/CanvasKit';
import { drawIcon, facilityIcon, type IconName } from './Icons';
import { drawSwitch, TAB_H } from './Chrome';
import { DS, R } from './design';
import type { BatchCount, Ui, UiHost } from './UIKit';

export interface HomeHost extends UiHost {
  /** 升级坞当前页签（工厂 / 发射台 / 货运 / 回收台 / 更多）。 */
  homeTab: HomeTabId;
  /** 「更多」页签里当前展开的设施。 */
  homeFacility: FacilityId | null;
  drawer: FacilityId | null;
  drawerAt: number;
  configOpen: boolean;
  configAt: number;
  eventOpen: boolean;
  eventAt: number;
  /** R2：里程碑清单浮层开关。 */
  milestoneOpen: boolean;
  setHomeTab(tab: HomeTabId): void;
  setHomeFacility(id: FacilityId): void;
  openBuildingDrawer(id: FacilityId): void;
  closeDrawers(): void;
  toggleConfig(): void;
  toggleEventPanel(): void;
  toggleMilestoneList(): void;
  /** R4：主界面轻入口 → 控制中心 · 纪元（每日签到 / 现金竞速）。 */
  openRotation(): void;
  tapScene(id: string): void;
}

/** 里程碑条高度（单行极简）。 */
export const RIBBON_H = 68;
/** 「飞行领取」主按钮占位高度（仅在可领取时出现）。 */
export const RIBBON_CLAIM_H = 62;
/** 下半屏常驻升级坞总高（目标条 + 5 页签 + 倍率条 + 横向三列纵向工程卡）。 */
export const HOME_DOCK_H = 560;

const TAB_LABEL: Record<HomeTabId, string> = { factory: '工厂', pad1: '发射台', transport: '货运', asds: '回收台', more: '更多' };
const FACILITY_SHORT: Record<string, string> = {
  pad1: '1 号发射台', factory: '航材制造工厂', transport: '重载转运', vab: '垂直总装', cryo: '低温推进剂农场', asds: '海上回收平台', pad2_deep: '深空发射台',
};
const WEATHER_SHORT: Record<WeatherId, string> = { clear: '晴空', jet: '急流', storm: '雷暴', alignment: '冲日' };
const PROTOCOL_SHORT: Record<ProtocolId, string> = { fast: '极速', standard: '标准', strict: '严苛' };
const RISK_SHORT: Record<number, string> = { 0: '常规', 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ', 4: 'Ⅳ' };
const BATCHES: BatchCount[] = [1, 5, 10, 'max'];
/** 四个飞行阶段在轨道进度条上的节点位置。 */
const PHASE_AT = [0, 0.125, 0.6, 0.95];

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function weatherGlyph(ctx: Ui['ctx'], id: WeatherId, cx: number, cy: number, r: number, color: string, time: number): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.6, r * 0.16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (id === 'clear') {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + time * 0.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.66, cy + Math.sin(a) * r * 0.66);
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

/** 扁平翡翠绿矩形按钮（圆角 6–8px，无渐变无发光）。 */
function flatButton(
  ctx: Ui['ctx'], x: number, y: number, w: number, h: number, label: string,
  on: boolean, pressed = false, fontSize = 30,
): void {
  drawRoundRect(ctx, x, y + (pressed ? 1 : 0), w, h, {
    radius: R.md,
    fill: on ? (pressed ? DS.greenPressed : DS.green) : DS.greenDim,
  });
  drawText(ctx, label, x + w / 2, y + h / 2 + 1 + (pressed ? 1 : 0), {
    size: fontSize, weight: 900, color: on ? DS.greenInk : DS.greenDimText, align: 'center', baseline: 'middle', maxWidth: w - 20, minSize: 18,
  });
}

/**
 * R1.5 主屏：极简工程蓝图。
 * ① 无胶囊三列顶栏（Chrome.renderTopBar）
 * ② 单行 68px 里程碑条（可领取时其下居中一枚扁平翠绿「飞行领取」）
 * ③ 三等分宏大蓝图舞台（左工厂+地下货运隧道 ｜ 中发射台+修长火箭 ｜ x=735 虚线隔开的近海回收高塔）
 * ④ 下半屏常驻升级坞：62px 目标条 + 5 个扁平页签 + 极简倍率切换条 + 并排 3 张 225px 纵向工程卡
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
  const sim = host.sim;
  const tabY = H - host.safeBottom - TAB_H;
  const dockBottom = clipBottom;
  const dockTop = dockBottom - HOME_DOCK_H;
  const ribbonTop = clipTop + 6;
  const ribbonBottom = ribbonTop + RIBBON_H;
  const rangeKm = effectiveRangeKm(state, state.activeRocket);
  const bestKm = state.flags.bestFlightAltitudeKm ?? 0;
  const claimedKm = state.flags.claimedMilestones ?? [];
  const claimMile = claimableAltitudeMilestone(bestKm, claimedKm);
  const nextMile = nextUnclaimedMilestone(claimedKm);
  const bandTop = ribbonBottom + (claimMile ? RIBBON_CLAIM_H : 0);
  const bandBottom = dockTop;

  // ---------- ③ 三等分蓝图舞台（仅占里程碑条与升级坞之间的场景带） ----------
  ui.clipTop = 0;
  ui.clipBottom = H;
  scene.draw(ctx, sim, {
    W, H, safeTop, safeBottom: host.safeBottom,
    interactive: true,
    focus: null,
    viewTop: bandTop,
    viewBottom: bandBottom,
    onHit: (h) => ui.hit(h.id, h.x, h.y, h.w, h.h, () => host.tapScene(h.id), 'scene'),
  });
  ui.clipTop = clipTop;
  ui.clipBottom = tabY;

  // ---------- ② 单行里程碑条 ----------
  drawMilestoneRibbon(ctx, ui, host, ribbonTop, rangeKm, nextMile, claimMile);

  // 仅航程达标可领取时：里程碑条正下方居中的扁平翠绿「飞行领取」
  if (claimMile) {
    const bw = 360;
    const bh = 48;
    const bx = (W - bw) / 2;
    const by = ribbonBottom + 8;
    const pressedClaim = host.pressedId === 'home:claim-flight';
    flatButton(ctx, bx, by, bw, bh, `领取奖励  +¥${formatCompact(claimMile.reward.cash)}`, true, pressedClaim, 28);
    ui.hit('home:claim-flight', bx, by, bw, bh, () => {
      const res = sim.claimAltitudeMilestone(claimMile.km);
      if (res.ok) {
        host.sfx('upgrade');
        host.haptic('medium');
        host.saveSoon();
      } else {
        host.sfx('error');
        host.toast(res.reason || '暂不可领取', DS.amber);
      }
    }, 'primary');
  }

  // ---------- 舞台左上角 3 枚 44px 细线圆标（天气 / 协议·风险 / 保险） ----------
  drawStageBadges(ctx, ui, host, bandTop + 34, time);

  // ---------- 舞台右上角：每日轮换轻入口（签到 / 现金竞速） ----------
  drawRotationEntry(ctx, ui, host, W, bandTop + 34);

  // ---------- ④ 下半屏常驻升级坞 ----------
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

  // ---------- R2 里程碑清单浮层 ----------
  if (host.milestoneOpen) {
    drawMilestoneList(ctx, ui, host, W, H, safeTop);
  }

  return 0;
}

// ---------------------------------------------------------------------------
// 单行极简里程碑条（高 68px）
// ---------------------------------------------------------------------------

/**
 * R3 微瑕④：里程碑条的横向几何（纯函数，可单测）。
 *
 * 约束：进度条游标（移动小火箭标，宽 22px）最右可达 `barR + 11`，
 * 必须严格小于右侧 KM 读数的最小左边界，否则游标会压住数字。
 */
export function milestoneRibbonGeometry(W: number): {
  barX: number;
  barR: number;
  markerMaxRight: number;
  kmTextRight: number;
  kmTextMinLeft: number;
} {
  const barX = 322;
  // R3：进度条右端提前收口，游标永远不会压住右侧的 KM 读数。
  const barR = 640;
  const kmTextRight = W - 170;
  const kmTextWidth = 220;
  return {
    barX,
    barR,
    markerMaxRight: barR + 11,
    kmTextRight,
    kmTextMinLeft: kmTextRight - kmTextWidth,
  };
}

function drawMilestoneRibbon(
  ctx: Ui['ctx'],
  ui: Ui,
  host: HomeHost,
  top: number,
  rangeKm: number,
  nextMile: ReturnType<typeof nextAltitudeMilestone>,
  claimMile: ReturnType<typeof claimableAltitudeMilestone>,
): void {
  const W = ui.w;
  const h = RIBBON_H;
  const cy = top + h / 2;

  // 左侧：小火箭标 + 当前里程碑名
  drawIcon(ctx, 'rocket', 46, cy, 24, DS.cyan, 2.2);
  const title = nextMile ? nextMile.title : '同步轨道高度';
  drawText(ctx, title, 68, cy + 1, { size: 28, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: 250, minSize: 20 });

  // 中间：4px 轨道进度条 + 4 个微发光节点 + 移动小火箭标
  const targetKm = nextMile ? nextMile.km : ALTITUDE_MILESTONES[ALTITUDE_MILESTONES.length - 1].km;
  const ratio = clamp(rangeKm / Math.max(1, targetKm), 0, 1);
  // R3：进度条右端提前收口，游标（移动小火箭）永远不会压住右侧的 KM 读数。
  const geo = milestoneRibbonGeometry(W);
  const barX = geo.barX;
  const barR = geo.barR;
  const barW = barR - barX;
  const barY = cy - 2;
  drawRoundRect(ctx, barX, barY, barW, 4, { radius: 2, fill: 'rgba(130,185,225,0.16)' });
  if (ratio > 0.002) {
    ctx.save();
    ctx.shadowColor = 'rgba(41,199,232,0.55)';
    ctx.shadowBlur = 8;
    drawRoundRect(ctx, barX, barY, Math.max(4, barW * ratio), 4, { radius: 2, fill: DS.cyan });
    ctx.restore();
  }
  for (let i = 0; i < PHASE_AT.length; i++) {
    const px = barX + barW * PHASE_AT[i];
    const lit = ratio >= PHASE_AT[i] - 1e-6;
    ctx.save();
    if (lit) { ctx.shadowColor = 'rgba(41,199,232,0.8)'; ctx.shadowBlur = 8; }
    ctx.fillStyle = lit ? DS.cyan : '#1A2C3D';
    ctx.strokeStyle = lit ? DS.cyanSoft : 'rgba(130,185,225,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, cy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // 飞行中的小火箭标（沿进度条移动）
  const markerX = barX + barW * ratio;
  drawIcon(ctx, 'rocket', Math.max(barX, Math.min(barR, markerX)), barY - 15, 22, DS.cyanSoft, 2.2);

  // 右侧：当前/目标 KM + 里程碑 ›
  const rangeText = rangeKm >= 1000 ? String(Math.round(rangeKm)) : rangeKm.toFixed(MILESTONE_KM_DIGITS);
  drawText(ctx, `${rangeText} / ${targetKm} KM`, geo.kmTextRight, cy + 1, {
    size: 26, weight: 800, color: DS.ice, align: 'right', baseline: 'middle', maxWidth: 220, minSize: 19,
  });
  drawText(ctx, '里程碑 ›', W - 36, cy + 2, {
    size: 22, weight: 700, color: claimMile ? DS.green : DS.cyan, align: 'right', baseline: 'middle',
  });
  ui.hit('home:milestone', W - 300, top, 280, h, () => {
    host.toggleMilestoneList();
  }, 'chip');
}

// ---------------------------------------------------------------------------
// R2 里程碑清单浮层：18 阶高度节点 + 领取状态 + 全局收益倍率
// ---------------------------------------------------------------------------
function drawMilestoneList(
  ctx: Ui['ctx'],
  ui: Ui,
  host: HomeHost,
  W: number,
  H: number,
  safeTop: number,
): void {
  const state = host.state;
  const claimed = new Set(state.flags.claimedMilestones ?? []);
  const bestKm = state.flags.bestFlightAltitudeKm ?? 0;
  const rangeKm = effectiveRangeKm(state, state.activeRocket);
  const rows = ALTITUDE_MILESTONES;
  const rowH = 58;
  const pw = 960;
  const ph = 104 + rows.length * rowH + 28;
  const px = (W - pw) / 2;
  const py = Math.max(safeTop + 40, (H - host.safeBottom - ph) / 2);

  // 遮罩（点外部关闭）
  ctx.fillStyle = 'rgba(4,9,16,0.72)';
  ctx.fillRect(0, 0, W, H);
  ui.hit('home:milestone-mask', 0, 0, W, H, () => host.toggleMilestoneList(), 'overlay-mask');

  // 卡片：深底 + 1px 细边
  drawRoundRect(ctx, px, py, pw, ph, { radius: R.lg, fill: 'rgba(9,17,27,0.98)', stroke: DS.strokeStrong, lw: 1 });
  drawText(ctx, '高度里程碑 · 18 阶', px + 28, py + 44, { size: 32, weight: 800, color: DS.ice, baseline: 'middle' });
  drawText(ctx, `全局收益倍率 ×${milestoneBonusMult(state.flags.claimedMilestones ?? []).toFixed(2)}`, px + pw - 28, py + 44, {
    size: 26, weight: 800, color: DS.green, align: 'right', baseline: 'middle',
  });
  drawText(
    ctx,
    `有效航程 ${rangeKm >= 1000 ? Math.round(rangeKm) : rangeKm.toFixed(1)} KM · 最高纪录 ${bestKm.toFixed(1)} KM`,
    px + 28,
    py + 78,
    { size: 21, weight: 700, color: DS.iceSoft, baseline: 'middle' },
  );
  drawLine(ctx, px + 24, py + 96, px + pw - 24, py + 96, DS.stroke, 1);

  rows.forEach((m, i) => {
    const y = py + 104 + i * rowH;
    const cy = y + rowH / 2;
    const isClaimed = claimed.has(m.km);
    const isReached = bestKm + 1e-6 >= m.km;
    if (i % 2 === 1) {
      ctx.fillStyle = 'rgba(130,185,225,0.035)';
      ctx.fillRect(px + 12, y, pw - 24, rowH);
    }
    // 状态点
    ctx.save();
    ctx.fillStyle = isClaimed ? DS.dim : isReached ? DS.green : '#1A2C3D';
    ctx.beginPath();
    ctx.arc(px + 40, cy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const kmText = m.km >= 1000 ? m.km.toLocaleString('en-US') : String(m.km);
    const kmLabel = `${kmText} KM`;
    drawText(ctx, kmLabel, px + 212, cy, {
      size: kmLabel.length > 8 ? 22 : 25, weight: 800, color: isClaimed ? DS.muted : DS.cyan,
      align: 'right', baseline: 'middle',
    });
    drawText(ctx, m.title, px + 232, cy, {
      size: 24, weight: 700, color: isClaimed ? DS.dim : DS.iceSoft, baseline: 'middle', maxWidth: 250, minSize: 17,
    });
    drawText(ctx, `+${(m.bonus * 100).toFixed(0)}%`, px + 528, cy, {
      size: 22, weight: 800, color: isClaimed ? DS.dim : DS.green, baseline: 'middle',
    });
    drawText(ctx, `¥${formatCompact(m.reward.cash)} · 科研 ${m.reward.science} · 声誉 ${m.reward.rep}`, px + pw - 28, cy, {
      size: 21, weight: 700, color: DS.dim, align: 'right', baseline: 'middle',
    });
    if (!isClaimed && isReached) {
      ui.hit(`home:milestone-claim:${m.km}`, px + 20, y, pw - 40, rowH, () => {
        const res = host.sim.claimAltitudeMilestone(m.km);
        if (res.ok) {
          host.sfx('upgrade');
          host.haptic('medium');
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(res.reason || '暂不可领取', DS.amber);
        }
      }, 'button');
    }
  });
}

// ---------------------------------------------------------------------------
// 舞台左上角 3 枚 44px 细线圆标：天气 / 协议·风险 / 保险（安静、不抢主角）
// ---------------------------------------------------------------------------
function drawStageBadges(ctx: Ui['ctx'], ui: Ui, host: HomeHost, cy: number, time: number): void {
  const state = host.state;
  const Rr = 22;
  const step = 56;
  const cyc = cy;

  const ring = (cx: number, color: string) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cyc, Rr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  // 1) 动态天气（点击展开配置）
  const weather = rotationWeatherAt(state);
  const wid = weather.id as WeatherId;
  const wcol = WEATHERS[wid]?.color ?? DS.cyan;
  let cx = 44;
  ring(cx, 'rgba(41,199,232,0.42)');
  weatherGlyph(ctx, wid, cx, cyc, 13, wcol, time);
  ui.hit('home:config', cx - 30, cyc - 30, 60, 60, () => host.toggleConfig(), 'chip');
  cx += step;

  // 2) 风险档 / 协议（同上）
  const riskDef = RISK_TIERS[state.riskTier];
  const rcol = riskDef?.color ?? DS.amber;
  ring(cx, state.riskTier >= 3 ? hexA(DS.amber, 0.75) : 'rgba(130,185,225,0.30)');
  drawIcon(ctx, 'warning', cx, cyc, 22, rcol, 2.0);
  ui.hit('home:config', cx - 30, cyc - 30, 60, 60, () => host.toggleConfig(), 'chip');
  cx += step;

  // 3) 发射保险（细线盾；未开启时暗灰青）
  ring(cx, state.insuranceEnabled ? 'rgba(23,201,131,0.6)' : 'rgba(130,185,225,0.22)');
  drawIcon(ctx, 'shield', cx, cyc, 22, state.insuranceEnabled ? DS.green : '#3A5065', 2.0);
  ui.hit('home:config', cx - 30, cyc - 30, 60, 60, () => host.toggleConfig(), 'chip');

  // 4) 随机事件：仅在有事件时出现一枚小琥珀「!」
  if (state.management.activeEvent) {
    cx += step;
    ring(cx, hexA(DS.amber, 0.7));
    drawText(ctx, '!', cx, cyc + 1, { size: 26, weight: 900, color: DS.amber, align: 'center', baseline: 'middle' });
    ui.hit('home:event', cx - 30, cyc - 30, 60, 60, () => host.toggleEventPanel(), 'chip');
  }
}

// ---------------------------------------------------------------------------
// 舞台右上角：每日轮换轻入口（签到 / 现金竞速 → 控制中心 · 纪元）
// ---------------------------------------------------------------------------
function drawRotationEntry(ctx: Ui['ctx'], ui: Ui, host: HomeHost, W: number, cy: number): void {
  const label = '每日轮换 · 签到 / 竞速 ›';
  const tw = measureText(ctx, label, 21, 700);
  const x1 = W - 24;
  const x0 = x1 - tw;
  // 极细底线 + 科技青文字：安静、贴靠舞台右上，不压舞台中央的倒计时与箭体。
  drawLine(ctx, x0, cy + 16, x1, cy + 16, 'rgba(41,199,232,0.34)', 1);
  drawText(ctx, label, x1, cy, { size: 21, weight: 700, color: DS.cyanSoft, align: 'right', baseline: 'middle' });
  ui.hit('home:rotation', x0 - 14, cy - 28, tw + 28, 56, () => host.openRotation(), 'chip');
}

// ---------------------------------------------------------------------------
// 下半屏常驻升级坞（扁平工程卡）
// ---------------------------------------------------------------------------
function drawDock(ctx: Ui['ctx'], ui: Ui, host: HomeHost, W: number, dockTop: number, time: number): void {
  const state = host.state;
  const sim = host.sim;
  const stats = host.stats;
  const marginX = 20;
  const innerW = W - marginX * 2;

  // 面板底：纯深底 + 顶部分割细线（无圆角药丸、无渐变光晕）
  ctx.save();
  ctx.fillStyle = '#08111C';
  ctx.fillRect(0, dockTop, W, ui.h - dockTop);
  ctx.restore();
  drawLine(ctx, marginX, dockTop + 0.5, W - marginX, dockTop + 0.5, 'rgba(130,185,225,0.18)', 1);

  // ---------- ① 单行目标条（高 62px） ----------
  const gb = currentGoal(state);
  const goalY = dockTop + 14;
  const goalH = 62;
  drawRoundRect(ctx, marginX, goalY, innerW, goalH, { radius: R.md, fill: DS.goalBg, stroke: DS.stroke, lw: 1 });
  if (gb) {
    const canClaim = gb.done && !gb.claimed;
    const idx = Math.max(1, GOAL_SEQUENCE.findIndex((g) => g.id === gb.def.id) + 1);
    drawIcon(ctx, 'missions', marginX + 30, goalY + goalH / 2, 26, DS.cyan, 2.0);
    drawText(ctx, `目标 ${idx} · ${gb.def.title}`, marginX + 56, goalY + goalH / 2 + 1, {
      size: 26, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: 480, minSize: 19,
    });
    // 中间极细进度条
    const pbX = marginX + 560;
    const pbW = 300;
    const pbY = goalY + goalH / 2 - 2;
    const ratio = gb.def.target > 0 ? clamp(gb.progress / gb.def.target, 0, 1) : 0;
    drawRoundRect(ctx, pbX, pbY, pbW, 4, { radius: 2, fill: 'rgba(130,185,225,0.16)' });
    if (ratio > 0.002) drawRoundRect(ctx, pbX, pbY, Math.max(4, pbW * ratio), 4, { radius: 2, fill: canClaim ? DS.green : DS.cyan });
    // 右侧：可领取 → 扁平翠绿「领取 +¥90」；否则暗色 0/1
    const btnW = 180;
    const btnH = 42;
    const bx = marginX + innerW - btnW - 10;
    const by = goalY + (goalH - btnH) / 2;
    if (canClaim) {
      const pressed = host.pressedId === 'goal:claim';
      flatButton(ctx, bx, by, btnW, btnH, `领取 +¥${formatCompact(gb.def.reward.cash)}`, true, pressed, 24);
      ui.hit('goal:claim', bx, by, btnW, btnH, () => {
        const res = sim.claimGoal(gb.def.id);
        if (res.ok) {
          host.sfx('upgrade');
          host.haptic('medium');
          host.toast(`目标奖励已领取：+¥${formatCompact(res.rewards?.cash ?? 0)}`, DS.green);
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(res.reason || '暂不可领取', DS.amber);
        }
      }, 'claim');
    } else {
      drawText(ctx, gb.claimed ? '全部完成' : gb.progressText.replace(/\s+/g, ''), marginX + innerW - 22, goalY + goalH / 2 + 1, {
        size: 24, weight: 700, color: DS.muted, align: 'right', baseline: 'middle',
      });
    }
  }

  // ---------- ② 5 个等宽紧排扁平页签（高 62px，圆角 6px） ----------
  const tabY = goalY + goalH + 10;
  const tabH = 62;
  const tabGap = 8;
  const tabW = (innerW - tabGap * 4) / 5;
  for (let i = 0; i < HOME_TABS.length; i++) {
    const td = HOME_TABS[i];
    const on = host.homeTab === td.id;
    const tx = marginX + i * (tabW + tabGap);
    const pressed = host.pressedId === `home:tab:${td.id}`;
    const facs = homeTabFacilities(td.id);
    const builtCount = facs.filter((f) => state.facilities[f].built).length;
    const allUnbuilt = builtCount === 0;
    const bottleneckHere = facs.some((f) => state.facilities[f].built && isBottleneckFacility(f, stats.bottleneck));
    drawRoundRect(ctx, tx, tabY + (pressed ? 1 : 0), tabW, tabH, {
      radius: R.sm,
      fill: on ? DS.tabOn : DS.tabOff,
      stroke: on ? DS.tabOn : DS.stroke,
      lw: 1,
    });
    drawText(ctx, TAB_LABEL[td.id], tx + tabW / 2, tabY + tabH / 2 + 1 + (pressed ? 1 : 0), {
      size: 29, weight: on ? 900 : 700, color: on ? DS.white : allUnbuilt ? DS.dim : '#8FA8BF', align: 'center', baseline: 'middle',
    });
    if (allUnbuilt) drawIcon(ctx, 'lock', tx + tabW - 22, tabY + 18, 18, on ? 'rgba(255,255,255,0.7)' : DS.dim, 2.0);
    if (bottleneckHere) {
      ctx.save();
      ctx.fillStyle = on ? '#082030' : DS.amber;
      ctx.beginPath();
      ctx.arc(tx + 16, tabY + 16, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ui.hit(`home:tab:${td.id}`, tx, tabY, tabW, tabH, () => host.setHomeTab(td.id), 'tab');
  }

  // ---------- ③ 极简倍率切换条（右侧）＋「更多」子设施细框小 chips（左侧） ----------
  const stepY = tabY + tabH + 8;
  const stepH = 40;
  const batchW = 58;
  const batchH = 34;
  const batchGap = 4;
  const batchTotal = BATCHES.length * batchW + (BATCHES.length - 1) * batchGap;
  let bx = marginX + innerW - batchTotal;
  const batchY = stepY + (stepH - batchH) / 2;
  for (const b of BATCHES) {
    const on = host.batch === b;
    const pressed = host.pressedId === `home:batch:${b}`;
    drawRoundRect(ctx, bx, batchY + (pressed ? 1 : 0), batchW, batchH, {
      radius: R.sm,
      fill: on ? 'rgba(41,199,232,0.12)' : 'transparent',
      stroke: on ? DS.cyan : DS.stroke,
      lw: 1,
    });
    drawText(ctx, b === 'max' ? 'MAX' : `×${b}`, bx + batchW / 2, batchY + batchH / 2 + 1 + (pressed ? 1 : 0), {
      size: 20, weight: on ? 800 : 600, color: on ? DS.cyan : DS.muted, align: 'center', baseline: 'middle',
    });
    ui.hit(`home:batch:${b}`, bx, batchY, batchW, batchH, () => host.setBatch(b), 'batch');
    bx += batchW + batchGap;
  }

  const fid = activeFacility(host);
  if (host.homeTab === 'more') {
    const moreIds = homeTabFacilities('more');
    const chipAreaW = innerW - batchTotal - 14;
    const chipW = (chipAreaW - 16) / 3;
    for (let i = 0; i < moreIds.length; i++) {
      const mfid = moreIds[i];
      const on = fid === mfid;
      const cx0 = marginX + i * (chipW + 8);
      const built = state.facilities[mfid].built;
      const pressed = host.pressedId === `home:more:${mfid}`;
      drawRoundRect(ctx, cx0, batchY + (pressed ? 1 : 0), chipW, batchH, {
        radius: R.sm,
        fill: on ? 'rgba(41,199,232,0.10)' : 'transparent',
        stroke: on ? DS.cyan : DS.stroke,
        lw: 1,
      });
      drawText(ctx, MORE_FACILITY_LABEL[mfid], cx0 + 14, batchY + batchH / 2 + 1 + (pressed ? 1 : 0), {
        size: 22, weight: on ? 800 : 600, color: on ? DS.cyan : built ? DS.iceSoft : DS.dim, baseline: 'middle', maxWidth: chipW - 92, minSize: 16,
      });
      const lv = stats.facilityLevel[mfid] ?? 0;
      drawText(ctx, built ? `Lv.${lv}` : '未建', cx0 + chipW - 12, batchY + batchH / 2 + 1 + (pressed ? 1 : 0), {
        size: 18, weight: 700, color: on ? DS.cyan : built ? DS.muted : DS.dim, align: 'right', baseline: 'middle',
      });
      ui.hit(`home:more:${mfid}`, cx0, batchY, chipW, batchH, () => host.setHomeFacility(mfid), 'tab');
    }
  } else {
    drawText(ctx, `${FACILITY_SHORT[fid] ?? fid} · Lv.${stats.facilityLevel[fid] ?? 0}`, marginX + 4, stepY + stepH / 2 + 1, {
      size: 20, weight: 600, color: DS.muted, baseline: 'middle',
    });
  }

  // ---------- ④ 横向并排的纵向工程卡（每张约 225px 高） ----------
  const areaTop = stepY + stepH + 8;
  const areaBottom = dockTop + HOME_DOCK_H - 16;
  const cardH = Math.min(225, Math.max(150, areaBottom - areaTop));
  const cardY = Math.round(areaTop + Math.max(0, (areaBottom - areaTop - cardH) / 2));
  const gap = 14;
  const def = FACILITIES[fid];
  const built = state.facilities[fid].built;

  if (!built) {
    // 未建成：一张清爽的蓝图建造卡（通栏）
    const x = marginX;
    const w = innerW;
    const h = cardH;
    const st = sim.facilityStatus(fid);
    const pressed = host.pressedId === `home:build:${fid}`;
    drawRoundRect(ctx, x, cardY + (pressed ? 1 : 0), w, h, { radius: R.md, fill: DS.card, stroke: DS.stroke, lw: 1 });
    // 左侧线框图标方框
    drawRoundRect(ctx, x + 24, cardY + (h - 72) / 2, 72, 72, { radius: R.md, fill: 'transparent', stroke: DS.strokeStrong, lw: 1 });
    drawIcon(ctx, facilityIcon(fid), x + 60, cardY + h / 2, 40, DS.cyan, 2.0);
    drawText(ctx, FACILITY_SHORT[fid] ?? def.name, x + 118, cardY + h / 2 - 22, { size: 34, weight: 900, color: DS.ice, baseline: 'middle', maxWidth: 460, minSize: 24 });
    drawText(ctx, `蓝图待建 · ${def.subtitle || def.desc || ''}`, x + 118, cardY + h / 2 + 22, {
      size: 22, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: 520, minSize: 16,
    });
    const roleTag = def.tracks.map((tr) => tr.name).join(' / ');
    drawText(ctx, roleTag, x + 118, cardY + h / 2 + 56, { size: 20, weight: 600, color: DS.dim, baseline: 'middle', maxWidth: 520, minSize: 15 });
    const bw = 300;
    const bh = 62;
    const bbx = x + w - bw - 24;
    const bby = cardY + (h - bh) / 2;
    const next = fid;
    const label = `建造 ${priceTextOf(st.cost)}`;
    flatButton(ctx, bbx, bby, bw, bh, st.canBuild ? label : priceTextOf(st.cost), st.canBuild, pressed, st.canBuild ? 28 : 24);
    if (!st.canBuild) {
      drawText(ctx, '资源不足', bbx + bw / 2, bby + bh + 16, { size: 19, weight: 600, color: DS.dim, align: 'center', baseline: 'middle' });
    }
    ui.hit(`home:build:${fid}`, bbx, bby, bw, bh, () => host.tapScene(`scene:${next}`), 'build');
    return;
  }

  const isBottleneck = isBottleneckFacility(fid, stats.bottleneck);
  const cardW = (innerW - gap * 2) / 3;
  for (let i = 0; i < def.tracks.length && i < 3; i++) {
    const tr = def.tracks[i];
    const st = sim.facilityTrackStatus(fid, i);
    const bs = sim.facilityTrackBatchStatus(fid, i, host.batch);
    const pv = trackPreview(state, fid, i);
    const x = marginX + i * (cardW + gap);
    const y = cardY;
    const w = cardW;
    const h = cardH;
    const maxed = st.level >= st.maxLevel;
    const can = !maxed && bs.affordable && bs.levels > 0;
    const id = `home:track:${fid}:${i}`;
    const pressed = host.pressedId === id;
    const oy = pressed ? 1 : 0;

    // 卡底：纯深底 #0B1420 + 1px 极细描边 + 锐利微圆角 8px（无渐变、无发光）
    drawRoundRect(ctx, x, y + oy, w, h, {
      radius: R.md,
      fill: pressed ? DS.cardPressed : DS.card,
      stroke: isBottleneck && i === 0 ? hexA(DS.amber, 0.45) : DS.stroke,
      lw: 1,
    });
    const px = x + 20;
    const pwid = w - 40;

    // 第 1 行：升级项名称（白色加粗）
    drawText(ctx, tr.name, px, y + oy + 34, { size: 30, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: isBottleneck && i === 0 ? pwid - 96 : pwid, minSize: 20 });

    // 瓶颈：右上角极精致琥珀小标「生产瓶颈」
    if (isBottleneck && i === 0) {
      const tagW = 86;
      const tagH = 26;
      const tx = x + w - tagW - 16;
      const ty = y + oy + 20;
      drawRoundRect(ctx, tx, ty, tagW, tagH, { radius: R.xs, fill: 'transparent', stroke: hexA(DS.amber, 0.75), lw: 1 });
      drawText(ctx, '生产瓶颈', tx + tagW / 2, ty + tagH / 2 + 1, { size: 17, weight: 800, color: DS.amber, align: 'center', baseline: 'middle' });
    }

    // 第 2 行：等级 14/100（柔和灰青小字）
    const lvText = bs.levels > 1 && !maxed
      ? `等级 ${st.level} → ${Math.min(st.maxLevel, st.level + bs.levels)}`
      : `等级 ${st.level}/${st.maxLevel}`;
    drawText(ctx, lvText, px, y + oy + 68, { size: 22, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: pwid, minSize: 16 });

    // 第 3 行：极细 4px 青色等级进度条
    const barY = y + oy + 90;
    const lvRatio = clamp(st.level / Math.max(1, st.maxLevel), 0, 1);
    drawRoundRect(ctx, px, barY, pwid, 4, { radius: 2, fill: 'rgba(130,185,225,0.14)' });
    if (lvRatio > 0.002) drawRoundRect(ctx, px, barY, Math.max(4, pwid * lvRatio), 4, { radius: 2, fill: DS.cyan });

    // 第 4 行：数值跃迁（亮青色清晰数字）
    const jump = maxed ? '已满级' : pv ? `${pv.now} → ${pv.next}` : tr.effectText;
    drawText(ctx, jump, px, y + oy + 128, { size: 25, weight: 800, color: maxed ? DS.amber : DS.cyan, baseline: 'middle', maxWidth: pwid, minSize: 17 });

    // 第 5 行（贴底）：通栏扁平翡翠绿矩形价格按钮（不再写「点击升级」）
    const pbH = 56;
    const pbY = y + oy + h - 16 - pbH;
    const priceLabel = maxed ? 'MAX' : `¥${formatCompact(Math.ceil(bs.total))}`;
    flatButton(ctx, px, pbY, pwid, pbH, priceLabel, can, pressed, 30);

    ui.hit(id, x, y, w, h, () => {
      if (maxed) { host.sfx('error'); return; }
      const res = sim.upgradeFacilityTrackBatch(fid, i, host.batch);
      if (res.ok) {
        host.sfx('upgrade');
        host.saveSoon();
      } else {
        host.sfx('error');
        host.toast(res.reason || '资金不足', DS.amber);
      }
    }, 'track');
  }
}

/** 升级坞当前展示的设施：普通页签取该页签设施；「更多」取当前展开的设施。 */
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
  ui.hit('overlay:mask', 0, 0, W, ui.h, () => host.closeDrawers(), 'overlay-mask');
  const w = 660;
  const x = 24;
  const y = safeTop + 96 + 60 + (1 - easeOutCubic(at)) * 14;
  const h = 452;
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.65 * at;
  drawRoundRect(ctx, x, y, w, h, { radius: R.lg, fill: '#0A1420', stroke: DS.strokeStrong, lw: 1 });
  const padX = x + 24;
  const innerW = w - 48;

  drawText(ctx, '发射协议', padX + 4, y + 40, { size: 25, weight: 700, color: DS.muted, baseline: 'middle' });
  const protos: ProtocolId[] = ['fast', 'standard', 'strict'];
  const pw = Math.floor((innerW - 2 * 10) / 3);
  for (let i = 0; i < protos.length; i++) {
    const pid = protos[i];
    const on = state.protocol === pid;
    const px = padX + i * (pw + 10);
    const py = y + 58;
    const pressed = host.pressedId === `config:protocol:${pid}`;
    drawRoundRect(ctx, px, py + (pressed ? 1 : 0), pw, 64, {
      radius: R.sm,
      fill: on ? 'rgba(41,199,232,0.14)' : 'rgba(11,20,32,0.9)',
      stroke: on ? DS.cyan : DS.stroke,
      lw: 1,
    });
    drawText(ctx, PROTOCOL_SHORT[pid], px + pw / 2, py + 32 + (pressed ? 1 : 0) + 1, { size: 30, weight: 800, color: on ? DS.cyan : DS.iceSoft, align: 'center', baseline: 'middle' });
    ui.hit(`config:protocol:${pid}`, px, py, pw, 64, () => {
      const res = sim.setProtocol(pid);
      if (res.ok) { host.sfx('click'); host.saveSoon(); } else { host.sfx('error'); host.toast(res.reason || '', DS.amber); }
    }, 'config');
  }

  drawText(ctx, '风险档位', padX + 4, y + 158, { size: 25, weight: 700, color: DS.muted, baseline: 'middle' });
  const rw = Math.floor((innerW - 4 * 8) / 5);
  for (let t = 0; t <= 4; t++) {
    const tier = t as RiskTier;
    const def = RISK_TIERS[tier];
    if (!def) continue;
    const on = state.riskTier === tier;
    const px = padX + t * (rw + 8);
    const py = y + 176;
    const pressed = host.pressedId === `config:risk:${tier}`;
    drawRoundRect(ctx, px, py + (pressed ? 1 : 0), rw, 60, {
      radius: R.sm,
      fill: on ? hexA(def.color, 0.16) : 'rgba(11,20,32,0.9)',
      stroke: on ? def.color : DS.stroke,
      lw: 1,
    });
    drawText(ctx, riskShort(tier), px + rw / 2, py + 30 + (pressed ? 1 : 0) + 1, { size: 28, weight: 800, color: on ? def.color : DS.iceSoft, align: 'center', baseline: 'middle' });
    ui.hit(`config:risk:${tier}`, px, py, rw, 60, () => {
      const res = sim.setRiskTier(tier);
      if (res.ok) { host.sfx('click'); host.saveSoon(); } else { host.sfx('error'); host.toast(res.reason || '', DS.amber); }
    }, 'config');
  }

  const rows: Array<{ key: 'insurance' | 'auto'; label: string; icon: IconName; color: string; on: boolean; toggle: () => void }> = [
    { key: 'insurance', label: '发射保险', icon: 'shield', color: DS.green, on: state.insuranceEnabled, toggle: () => { sim.setInsuranceEnabled(!state.insuranceEnabled); host.saveSoon(); } },
    { key: 'auto', label: '自动发射', icon: 'rocket', color: DS.cyan, on: state.autoLaunch, toggle: () => { sim.setAutoLaunch(!state.autoLaunch); host.saveSoon(); } },
  ];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ry = y + 254 + i * 94;
    const rx = padX;
    const pressed = host.pressedId === `config:${r.key}`;
    drawRoundRect(ctx, rx, ry + (pressed ? 1 : 0), innerW, 80, { radius: R.md, fill: 'rgba(11,20,32,0.9)', stroke: DS.stroke, lw: 1 });
    drawIcon(ctx, r.icon, rx + 46, ry + 40, 40, r.on ? r.color : '#5E7488', 2.2);
    drawText(ctx, r.label, rx + 88, ry + 42, { size: 34, weight: 800, color: r.on ? DS.ice : DS.iceSoft, baseline: 'middle' });
    drawText(ctx, r.on ? '开启' : '关闭', rx + innerW - 44 - 132 - 26, ry + 42, { size: 28, weight: 700, color: r.on ? DS.green : DS.muted, align: 'right', baseline: 'middle' });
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
  drawRoundRect(ctx, x, y, w, h, { radius: R.lg, fill: '#0A1420', stroke: hexA(def.color, 0.6), lw: 1 });
  drawIcon(ctx, 'warning', x + 56, y + 58, 40, def.color, 2.2);
  drawText(ctx, def.title, x + 92, y + 60, { size: 40, weight: 900, color: DS.ice, baseline: 'middle', maxWidth: w - 220, minSize: 30 });
  const closeX = x + w - 92;
  drawRoundRect(ctx, closeX, y + 26, 64, 64, { radius: R.md, fill: 'rgba(11,20,32,0.9)', stroke: DS.stroke, lw: 1 });
  drawIcon(ctx, 'close', closeX + 32, y + 58, 28, DS.iceSoft, 2.4);
  ui.hit('event:close', closeX - 8, y + 18, 80, 80, () => host.closeDrawers(), 'close');

  for (let i = 0; i < def.options.length && i < 2; i++) {
    const opt = def.options[i];
    const oy = y + 108 + i * (optH + 12);
    const ox = x + 28;
    const ow = w - 56;
    const id = `event:opt:${opt.id}`;
    const pressed = host.pressedId === id;
    const py = pressed ? 2 : 0;
    drawRoundRect(ctx, ox, oy + py, ow, optH, { radius: R.md, fill: DS.card, stroke: hexA(def.color, 0.45), lw: 1 });
    drawText(ctx, opt.label, ox + 32, oy + py + 46, { size: 36, weight: 900, color: DS.ice, baseline: 'middle', maxWidth: ow - 110, minSize: 28 });
    const chips = optionEffectChips(opt).join('  ·  ');
    if (chips) drawText(ctx, chips, ox + 32, oy + py + 94, { size: 26, weight: 700, color: hexA(def.color, 0.96), baseline: 'middle', maxWidth: ow - 120, minSize: 20 });
    drawIcon(ctx, 'arrow-right', ox + ow - 44, oy + py + optH / 2, 34, def.color, 2.4);
    ui.hit(id, ox, oy, ow, optH, () => {
      const res = host.sim.resolveManagementEvent(opt.id);
      if (res.ok) { host.sfx('contract'); host.closeDrawers(); host.saveSoon(); }
      else { host.sfx('error'); host.toast(res.reason || '', DS.amber); host.closeDrawers(); }
    }, 'event-opt');
  }
  const sy = y + h - 60;
  drawText(ctx, '暂缓', x + w / 2, sy + 14, { size: 28, weight: 700, color: DS.muted, align: 'center', baseline: 'middle' });
  ui.hit('event:skip', x + w / 2 - 130, sy - 18, 260, 60, () => {
    host.sim.skipManagementEvent();
    host.closeDrawers();
    host.saveSoon();
  }, 'event-skip');
  ctx.restore();
}

void WEATHER_SHORT;
