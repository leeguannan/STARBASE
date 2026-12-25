/**
 * R4 · 星球（STARBASE）
 *
 * 模块职责：
 *  - 「星球」页的纯 Canvas 2D 渲染与交互：顶部 地球 / 月球 / 火星 / 任务 四个扁平页签；
 *    「任务」页签整体复用旧 MissionsScreen.renderMissions；
 *  - 地球 / 月球 / 火星视图：3D 线框蓝图地球仪（GlobeRenderer）+ 拖拽旋转 + 锚点索引 +
 *    选中锚点详情与操作（发射场建造、空间站 6 大模块建造/升级、深空远征任务线）；
 *  - 导出指针函数（planetPointerDown / Move / Up / Dragging / ActiveView / ResetView）供 App 转发拖拽。
 *
 * R4 视觉红线（唯一真源 src/ui/design.ts）：
 *  - 深午夜蓝黑底（DS.bgDeep #060C14）+ 极细 CAD 网格 + 1px 细描边；
 *  - 锐利 6–10px 微圆角（R.xs/sm/md），扁平翡翠绿主按钮（DS.green）、科技青高亮（DS.cyan）、
 *    琥珀微标（DS.amber）；禁止大圆角药丸、渐变按钮、厚阴影贴纸风；
 *  - 不使用任何第三方库、位图、emoji。
 *
 * 坐标空间：与同仓页面一致，全部使用 App 传入的 1080 宽设计稿坐标（ui.w = 1080、ui.h ≈ 2337）。
 * 状态来源：解锁、等级、产能、费用、进度一律实时读取 host.state / host.stats / host.sim，
 * 本文件不保存第二份真源；模块级变量只保存视角与拖拽这类纯 UI 会话状态。
 */

import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import { FACILITIES } from '../config/facilities';
import {
  PLANET_VIEWS,
  normalizePlanetView,
  type PlanetAnchorConfig,
  type PlanetViewConfig,
  type PlanetViewId,
} from '../config/planets';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { facilityEffectsSummary, monthlyStationRaw } from '../core/formulas';
import type { ActionResult } from '../core/GameSimulation';
import type { ExpeditionId, FacilityId } from '../core/types';
import {
  clamp,
  drawLine,
  drawRoundRect,
  drawText,
  drawWrappedText,
  formatCompact,
  hexA,
  measureText,
  traceRoundRect,
  wrapText,
  type Ctx,
} from '../render/CanvasKit';
import {
  GLOBE_MAX_PITCH,
  GLOBE_MIN_PITCH,
  GlobeRenderer,
  globeProject,
  type GlobeDrawOptions,
  type GlobeFrame,
} from '../render/Globe';
import { DS, R } from './design';
import { drawIcon, stationIcon, type IconName } from './Icons';
import { renderMissions } from './MissionsScreen';
import type { Ui, UiHost } from './UIKit';

// ============================================================================
// 常量与布局基线（1080 宽设计稿：标题 40 / 副标题 17 / 正文 22–26 / 微字 18–20）
// ============================================================================

const DEG = Math.PI / 180;
const MARGIN = 24;
const TAB_H = 48;
const GRID_STEP = 54;

/** 球体视口卡片高度与球半径（最外轨道环 1.66r 不越出卡片上下边：210 − 1.66×118 ≈ 14）。 */
const VIEW_CARD_H = 420;
const VIEW_R = 118;
/** 球心相对视口卡片顶部的偏移。 */
const VIEW_CENTER_DY = 210;
/** 球体拖拽热区半径倍率：r × 1.12。 */
const VIEW_HOT_RATIO = 1.12;
/** 拖拽中与拖拽/选点结束后暂停自转的秒数。 */
const DRAG_PAUSE_SEC = 2;
/** 锚点索引 chip 尺寸。 */
const CHIP_H = 50;
const CHIP_GAP = 8;
/** 任务页签（复用旧 MissionsScreen）。 */
const TASKS_TAB = 'tasks';
type PlanetTabId = PlanetViewId | typeof TASKS_TAB;

/** 各视图默认视角（弧度）：保证该视图的球面锚点尽量都落在正面。 */
const DEFAULT_VIEWS: Record<PlanetViewId, { yaw: number; pitch: number }> = {
  // 地球锚点集中在 90–123°E：yaw=-105° 时 4 个锚点全部落在正面。
  earth: { yaw: -105 * DEG, pitch: 0.35 },
  // 月球：南极基地需要负俯仰才可见，geo_relay 需 yaw 约 +143° 才落在正面。
  moon: { yaw: 2.5, pitch: -0.28 },
  // 火星：yaw=140° 时火星前哨（250°E）与木卫二深空站（120°E）同时位于正面。
  mars: { yaw: 140 * DEG, pitch: 0.25 },
};

// ============================================================================
// 模块级会话状态（与现有 UI 的伪单例风格一致）
// ============================================================================

const globe = new GlobeRenderer({
  yaw: DEFAULT_VIEWS.earth.yaw,
  pitch: DEFAULT_VIEWS.earth.pitch,
  spinSpeed: 0.06,
});

/** 当前已渲染的球体视图；null = 任务页签或尚未渲染。 */
let renderedView: PlanetViewId | null = null;
/** 上一帧记录的球体 frame（供 planetPointerDown 判定热区）。 */
let lastFrame: GlobeFrame | null = null;
/** 上一帧的 ui.time（秒），用于 dt 与拖拽后的自转暂停。 */
let lastTime = 0;
/** 自转恢复时刻（ui.time 秒）。 */
let spinResumeAt = 0;
/** 是否处于拖拽中。 */
let dragging = false;
let dragLastX = 0;
let dragLastY = 0;
/** 当前选中的锚点 id（跨视图切换时重置为该视图第一个锚点）。 */
let selectedId: string | null = null;

/** 把角度归一到 (-π, π]，避免 yaw 随拖拽无限累积后显示难看。 */
function normalizeAngle(rad: number): number {
  const turn = Math.PI * 2;
  let a = rad;
  while (a > Math.PI) a -= turn;
  while (a <= -Math.PI) a += turn;
  return a;
}

function resetGlobe(view: PlanetViewId): void {
  const d = DEFAULT_VIEWS[view];
  globe.yaw = d.yaw;
  globe.pitch = clamp(d.pitch, GLOBE_MIN_PITCH, GLOBE_MAX_PITCH);
  dragging = false;
}

// ============================================================================
// 导出的指针契约（App.ts 依赖，签名不可改）
// ============================================================================

/** 指针按下：在球体热区内且当前是地球/月球/火星视图时返回 true 并开始拖拽。 */
export function planetPointerDown(x: number, y: number): boolean {
  if (renderedView === null || !lastFrame) return false;
  const f = lastFrame;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (Math.hypot(x - f.cx, y - f.cy) > f.r * VIEW_HOT_RATIO) return false;
  dragging = true;
  dragLastX = x;
  dragLastY = y;
  spinResumeAt = lastTime + DRAG_PAUSE_SEC;
  return true;
}

/** 拖拽中：按像素增量旋转球体（GlobeRenderer.rotateBy 负责俯仰 clamp）。 */
export function planetPointerMove(x: number, y: number): void {
  if (!dragging) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const dx = x - dragLastX;
  const dy = y - dragLastY;
  dragLastX = x;
  dragLastY = y;
  if (dx === 0 && dy === 0) return;
  globe.rotateBy(dx, dy);
  spinResumeAt = lastTime + DRAG_PAUSE_SEC;
}

/** 结束拖拽。 */
export function planetPointerUp(): void {
  if (dragging) spinResumeAt = lastTime + DRAG_PAUSE_SEC;
  dragging = false;
}

/** 当前是否处于拖拽中。 */
export function planetDragging(): boolean {
  return dragging;
}

/** 当前展示的球体视图；任务页签或未渲染时返回 null。 */
export function planetActiveView(): PlanetViewId | null {
  return renderedView;
}

/** 回到当前视图的默认视角：重置 yaw/pitch、清拖拽状态，并暂停自转 2 秒。 */
export function planetResetView(): void {
  if (renderedView !== null) {
    resetGlobe(renderedView);
  } else {
    globe.yaw = 0;
    globe.pitch = 0;
    dragging = false;
  }
  spinResumeAt = lastTime + DRAG_PAUSE_SEC;
}

// ============================================================================
// 数据读取小工具
// ============================================================================

function facilityBuilt(host: UiHost, id: FacilityId): boolean {
  return Boolean(host.state.facilities[id]?.built);
}

function stationBuiltCount(host: UiHost): number {
  let n = 0;
  for (const id of STATION_MODULE_ORDER) {
    if (host.state.station[id]?.built) n++;
  }
  return n;
}

/** 锚点「已解锁 / 已建成」语义：决定球面锚点是否暗色虚线。 */
function anchorUnlocked(host: UiHost, a: PlanetAnchorConfig): boolean {
  if (a.kind === 'facility') return facilityBuilt(host, a.target as FacilityId);
  if (a.kind === 'station') return stationBuiltCount(host) > 0;
  return host.sim.expeditionInfo(a.target as ExpeditionId).unlocked;
}

/** 锚点索引行状态点颜色：绿=已成 / 青=进行中 / 琥珀=可建或已解锁 / 灰=锁定。 */
function anchorDotColor(host: UiHost, a: PlanetAnchorConfig): string {
  if (a.kind === 'facility') {
    const id = a.target as FacilityId;
    if (facilityBuilt(host, id)) return DS.green;
    return host.sim.facilityStatus(id).canBuild ? DS.amber : DS.dim;
  }
  if (a.kind === 'station') {
    if (stationBuiltCount(host) > 0) return DS.green;
    return host.sim.stationStatus(a.target as 'core').canBuild ? DS.amber : DS.dim;
  }
  const info = host.sim.expeditionInfo(a.target as ExpeditionId);
  if (info.completed) return DS.green;
  if (info.active) return DS.cyan;
  return info.unlocked ? DS.amber : DS.dim;
}

/** 点选锚点 chip：球体转到该锚点正面中心附近并暂停自转。 */
function selectAnchor(host: UiHost, a: PlanetAnchorConfig): void {
  selectedId = a.id;
  globe.yaw = normalizeAngle(-a.lon * DEG);
  globe.pitch = clamp(a.lat * DEG, GLOBE_MIN_PITCH, GLOBE_MAX_PITCH);
  spinResumeAt = lastTime + DRAG_PAUSE_SEC;
  host.sfx('click');
  host.haptic('light');
}

/** 统一操作反馈：成功 upgrade + haptic + saveSoon；失败 error + amber toast。 */
function applyResult(host: UiHost, res: ActionResult, okMsg?: string): boolean {
  if (res.ok) {
    host.sfx('upgrade');
    host.haptic('medium');
    host.saveSoon();
    const msg = okMsg ?? res.message;
    if (msg) host.toast(msg, DS.green);
    return true;
  }
  host.sfx('error');
  host.toast(res.reason ?? '操作失败', DS.amber);
  return false;
}

// ============================================================================
// 基础扁平控件
// ============================================================================

interface FlatBtnOpts {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  /** 扁平翡翠绿主按钮（可点）；否则为深底细描边次级按钮。 */
  primary?: boolean;
  /** 视觉上是否可用；false 时仍可注册命中，由业务 API 返回失败原因。 */
  enabled?: boolean;
  onTap?: () => void;
}

/** 1px 细描边、R.sm 微圆角、无渐变无阴影的扁平按钮。 */
function flatButton(ctx: Ctx, ui: Ui, o: FlatBtnOpts): void {
  const pressed = ui.host.pressedId === o.id;
  const enabled = o.enabled ?? true;
  if (o.primary && enabled) {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, {
      radius: R.sm,
      fill: pressed ? DS.greenPressed : DS.green,
      stroke: hexA(DS.green, 0.9),
      lw: 1,
    });
    drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h / 2 + 1, {
      size: 22, weight: 800, color: DS.greenInk, align: 'center', baseline: 'middle',
      maxWidth: o.w - 14, minSize: 15,
    });
  } else {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, {
      radius: R.sm,
      fill: pressed ? DS.cardPressed : 'rgba(13,26,42,0.92)',
      stroke: enabled ? DS.strokeStrong : DS.stroke,
      lw: 1,
    });
    drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h / 2 + 1, {
      size: 22, weight: 700, color: enabled ? DS.ice : DS.dim, align: 'center', baseline: 'middle',
      maxWidth: o.w - 14, minSize: 15,
    });
  }
  if (o.onTap) ui.hit(o.id, o.x, o.y, o.w, o.h, o.onTap, 'button');
}

interface TagInfo {
  text: string;
  color: string;
}

/** 右对齐的极细描边状态方角标签，返回标签宽度。 */
function drawTagRight(ctx: Ctx, tag: TagInfo, rightX: number, y: number): number {
  const size = 18;
  const w = Math.ceil(measureText(ctx, tag.text, size, 700)) + 20;
  const h = 30;
  const tx = rightX - w;
  drawRoundRect(ctx, tx, y, w, h, {
    radius: R.xs,
    fill: hexA(tag.color, 0.12),
    stroke: hexA(tag.color, 0.5),
    lw: 1,
  });
  drawText(ctx, tag.text, tx + w / 2, y + h / 2 + 1, {
    size, weight: 700, color: tag.color, align: 'center', baseline: 'middle',
  });
  return w;
}

/** 蓝图卡片底：DS.card + 1px DS.stroke + R.md 微圆角；accent 为左侧 2px 细色条。 */
function cardBg(ctx: Ctx, x: number, y: number, w: number, h: number, accent?: string): void {
  drawRoundRect(ctx, x, y, w, h, { radius: R.md, fill: DS.card, stroke: DS.stroke, lw: 1 });
  if (accent) drawRoundRect(ctx, x + 1, y + 12, 2, Math.max(0, h - 24), { radius: 1, fill: accent });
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

// ============================================================================
// 1) 页头（图标 + 标题 + 摘要 + 扁平页签）
// ============================================================================

function renderHeader(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  view: PlanetViewConfig,
  viewId: PlanetViewId,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
): number {
  const W = ui.w;
  const top = clipTop + 14;

  // CAD 极细底网格
  ctx.save();
  ctx.strokeStyle = 'rgba(120,185,230,0.045)';
  ctx.lineWidth = 1;
  for (let gx = MARGIN; gx < W; gx += GRID_STEP) {
    ctx.beginPath();
    ctx.moveTo(gx, clipTop);
    ctx.lineTo(gx, clipBottom);
    ctx.stroke();
  }
  for (let gy = clipTop + (((scrollY % GRID_STEP) + GRID_STEP) % GRID_STEP); gy < clipBottom; gy += GRID_STEP) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  ctx.restore();

  // 标题行：方形图标 + 标题 + 等宽副标题
  drawRoundRect(ctx, MARGIN, top + 12, 34, 34, {
    radius: R.sm,
    fill: hexA(DS.cyan, 0.10),
    stroke: hexA(DS.cyan, 0.45),
    lw: 1,
  });
  drawIcon(ctx, 'orbit', MARGIN + 17, top + 29, 22, DS.cyan, 2.2);
  drawText(ctx, '星球', MARGIN + 48, top + 26, { size: 40, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, 'PLANETS · ORBITAL BLUEPRINT', MARGIN + 48, top + 56, {
    size: 17, weight: 700, color: DS.dim, mono: true, baseline: 'middle',
  });

  // 右上角摘要：已解锁锚点数 / 总数
  let unlocked = 0;
  for (const a of view.anchors) {
    if (anchorUnlocked(host, a)) unlocked++;
  }
  const summary = `已解锁 ${unlocked}/${view.anchors.length}`;
  const sw = Math.ceil(measureText(ctx, summary, 19, 700)) + 24;
  const sx = W - MARGIN - sw;
  drawRoundRect(ctx, sx, top + 14, sw, 34, {
    radius: R.xs,
    fill: 'rgba(10,22,36,0.85)',
    stroke: DS.stroke,
    lw: 1,
  });
  drawText(ctx, summary, sx + sw / 2, top + 32, {
    size: 19, weight: 700, color: DS.cyan, align: 'center', baseline: 'middle',
  });

  // 扁平页签：地球 | 月球 | 火星 | 任务
  const subY = top + 86;
  const tabX = 20;
  const tabW = W - tabX * 2;
  const tabs: Array<{ id: PlanetTabId; label: string }> = [
    { id: 'earth', label: PLANET_VIEWS.earth.label },
    { id: 'moon', label: PLANET_VIEWS.moon.label },
    { id: 'mars', label: PLANET_VIEWS.mars.label },
    { id: TASKS_TAB, label: '任务' },
  ];
  drawRoundRect(ctx, tabX, subY, tabW, TAB_H, {
    radius: R.md, fill: 'rgba(8,17,29,0.92)', stroke: DS.stroke, lw: 1,
  });
  const gap = 6;
  const iw = (tabW - gap * (tabs.length + 1)) / tabs.length;
  for (let i = 0; i < tabs.length; i++) {
    const it = tabs[i];
    const ix = tabX + gap + i * (iw + gap);
    const on = it.id === viewId;
    const pressed = host.pressedId === `planets:tab:${it.id}`;
    drawRoundRect(ctx, ix, subY + 6, iw, TAB_H - 12, {
      radius: R.sm,
      fill: on ? hexA(DS.cyan, 0.14) : pressed ? DS.cardPressed : 'rgba(12,24,38,0.5)',
      stroke: on ? hexA(DS.cyan, 0.58) : DS.hair,
      lw: 1,
    });
    drawText(ctx, it.label, ix + iw / 2, subY + TAB_H / 2 + 1, {
      size: 24, weight: on ? 800 : 700, color: on ? DS.cyan : DS.iceSoft, align: 'center', baseline: 'middle',
    });
    ui.hit(`planets:tab:${it.id}`, ix, subY + 6, iw, TAB_H - 12, () => {
      host.setSubtab('missions', it.id);
      host.sfx('click');
    }, 'button');
  }

  return subY + TAB_H + 14;
}

// ============================================================================
// 2) 球体视口（深底 + 极淡网格 + GlobeRenderer + 选中态青色外圈与引线）
// ============================================================================

/** 布局常量：标注框高度、列内最小间距、标注列与球心的水平距离（球半径倍数）。 */
const CALLOUT_H = 32;
const CALLOUT_GAP = 38;
const CALLOUT_COL_RATIO = 1.8;

interface CalloutItem {
  a: PlanetAnchorConfig;
  px: number;
  py: number;
  locked: boolean;
  color: string;
  selected: boolean;
  side: -1 | 1;
  ly: number;
  w: number;
  x0: number;
  num: string;
  numW: number;
  labelW: number;
}

/**
 * 自绘球面锚点与蓝图标注：正面 = 细描边方框 + 中心点 + 编号/短名标注框（左右分栏、列内避让、引线），
 * 背面 = 极暗小点。选中锚点加青色外圈，转到背面时选中态保留但只显示暗点。
 */
function drawAnchorCallouts(
  ctx: Ctx,
  frame: GlobeFrame,
  view: PlanetViewConfig,
  host: UiHost,
  selected: PlanetAnchorConfig | null,
): void {
  const { cx, cy, r } = frame;
  const cols: Record<'left' | 'right', CalloutItem[]> = { left: [], right: [] };
  const selectedId = selected?.id ?? null;

  ctx.save();
  for (let i = 0; i < view.anchors.length; i++) {
    const a = view.anchors[i];
    const p = globeProject(frame, a.lat, a.lon);
    if (!p.front) {
      // 背面：极暗小点（不可命中，不画标注）
      ctx.fillStyle = hexA(DS.muted, 0.42);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    const locked = !anchorUnlocked(host, a);
    const item: CalloutItem = {
      a, px: p.x, py: p.y, locked,
      color: a.color ?? view.anchorColor,
      selected: a.id === selectedId,
      side: p.x < cx ? -1 : 1,
      ly: p.y, w: 0, x0: 0, num: '', numW: 0, labelW: 0,
    };
    (item.side < 0 ? cols.left : cols.right).push(item);
  }

  // 每列按 y 排序后做垂直避让：先向下推开，再整体收回卡片可视范围 [cy − 1.06r, cy + 1.06r]
  const minY = cy - r * 1.06;
  const maxY = cy + r * 1.06;
  for (const key of ['left', 'right'] as const) {
    const col = cols[key];
    col.sort((m, n) => m.py - n.py);
    for (let i = 1; i < col.length; i++) {
      if (col[i].ly < col[i - 1].ly + CALLOUT_GAP) col[i].ly = col[i - 1].ly + CALLOUT_GAP;
    }
    const over = col.length ? col[col.length - 1].ly - maxY : 0;
    if (over > 0) for (const it of col) it.ly -= over;
    for (let i = col.length - 2; i >= 0; i--) {
      if (col[i].ly > col[i + 1].ly - CALLOUT_GAP) col[i].ly = col[i + 1].ly - CALLOUT_GAP;
    }
    const under = col.length ? minY - col[0].ly : 0;
    if (under > 0) for (const it of col) it.ly += under;
  }

  // 标注框尺寸（编号等宽小字 + 短名）
  for (const key of ['left', 'right'] as const) {
    for (const it of cols[key]) {
      const idx = view.anchors.findIndex((a) => a.id === it.a.id) + 1;
      it.num = String(idx).padStart(2, '0');
      it.numW = measureText(ctx, it.num, 13, 700, true);
      it.labelW = measureText(ctx, it.a.label, 17, 700);
      it.w = 9 + it.numW + 6 + it.labelW + 9;
      const colX = cx + it.side * r * CALLOUT_COL_RATIO;
      it.x0 = it.side > 0 ? colX : colX - it.w;
    }
  }

  // 引线（最底层）
  for (const key of ['left', 'right'] as const) {
    for (const it of cols[key]) {
      const edgeX = it.side > 0 ? it.x0 : it.x0 + it.w;
      const elbowX = edgeX - it.side * 12;
      ctx.strokeStyle = it.selected
        ? hexA(view.activeColor, 0.85)
        : hexA(it.color, it.locked ? 0.26 : 0.45);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(it.px + it.side * 7, it.py);
      ctx.lineTo(elbowX, it.ly);
      ctx.lineTo(edgeX, it.ly);
      ctx.stroke();
    }
  }

  // 锚点方框与中心点（细描边；锁定态虚线）
  for (const key of ['left', 'right'] as const) {
    for (const it of cols[key]) {
      const alpha = it.locked ? 0.6 : 0.95;
      ctx.save();
      ctx.strokeStyle = hexA(it.color, it.locked ? 0.5 : alpha);
      ctx.lineWidth = 1;
      if (it.locked) ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.rect(it.px - 5, it.py - 5, 10, 10);
      ctx.stroke();
      if (it.locked) ctx.setLineDash([]);
      ctx.fillStyle = hexA(it.color, it.locked ? 0.7 : 1);
      ctx.beginPath();
      ctx.arc(it.px, it.py, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 选中锚点的青色外圈（正面才显示；背面保留选中态但为暗点）
  if (selected) {
    const sp = globeProject(frame, selected.lat, selected.lon);
    if (sp.front) {
      ctx.save();
      ctx.strokeStyle = hexA(view.activeColor, 0.92);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 14, 0, Math.PI * 2);
      ctx.stroke();
      // 四个方向的 3px 刻度线，强化 CAD 取景器感
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2;
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        ctx.moveTo(sp.x + c * 16.5, sp.y + sn * 16.5);
        ctx.lineTo(sp.x + c * 22, sp.y + sn * 22);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  // 标注框（最上层）
  for (const key of ['left', 'right'] as const) {
    for (const it of cols[key]) {
      const by = it.ly - CALLOUT_H / 2;
      const textColor = it.selected
        ? view.activeColor
        : it.locked
          ? DS.muted
          : DS.ice;
      drawRoundRect(ctx, it.x0, by, it.w, CALLOUT_H, {
        radius: R.xs,
        fill: it.selected ? hexA(view.activeColor, 0.14) : 'rgba(6,13,23,0.94)',
        stroke: it.selected
          ? hexA(view.activeColor, 0.8)
          : hexA(it.color, it.locked ? 0.28 : 0.46),
        lw: 1,
      });
      drawText(ctx, it.num, it.x0 + 9, it.ly + 1, {
        size: 13, weight: 700, color: hexA(it.color, it.locked ? 0.6 : 0.9),
        baseline: 'middle', mono: true,
      });
      drawText(ctx, it.a.label, it.x0 + 9 + it.numW + 6, it.ly + 1, {
        size: 17, weight: it.selected ? 800 : 700, color: textColor,
        baseline: 'middle', maxWidth: it.labelW + 2,
      });
    }
  }
  ctx.restore();
}

function drawViewport(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  view: PlanetViewConfig,
  x: number,
  y: number,
  cw: number,
  anchor: PlanetAnchorConfig | null,
): GlobeFrame {
  const cx = x + cw / 2;
  const cy = y + VIEW_CENTER_DY;
  const frame: GlobeFrame = { cx, cy, r: VIEW_R, yaw: globe.yaw, pitch: globe.pitch, time: ui.time };

  // 卡片底：纯深底 + 极细描边
  drawRoundRect(ctx, x, y, cw, VIEW_CARD_H, {
    radius: R.md, fill: DS.bgDeep, stroke: hexA(view.atmosphereColor, 0.34), lw: 1,
  });

  const opts: GlobeDrawOptions = {
    atmosphereColor: view.atmosphereColor,
    gridColor: view.gridColor,
    gridAlpha: view.gridAlpha,
    orbitTilt: view.orbitTilt,
    showOrbits: view.showOrbits,
    labelColor: DS.ice,
    showBackAnchors: false,
  };

  ctx.save();
  traceRoundRect(ctx, x + 0.5, y + 0.5, cw - 1, VIEW_CARD_H - 1, R.md - 0.5);
  ctx.clip();

  // 极淡 CAD 网格
  ctx.save();
  ctx.strokeStyle = DS.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = x + 20; gx < x + cw; gx += 22) {
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + VIEW_CARD_H);
  }
  for (let gy = y + 20; gy < y + VIEW_CARD_H; gy += 22) {
    ctx.moveTo(x, gy);
    ctx.lineTo(x + cw, gy);
  }
  ctx.stroke();
  // 中心十字基准线（虚线）
  ctx.strokeStyle = DS.gridStrong;
  ctx.setLineDash([3, 6]);
  ctx.beginPath();
  ctx.moveTo(x, cy);
  ctx.lineTo(x + cw, cy);
  ctx.moveTo(cx, y);
  ctx.lineTo(cx, y + VIEW_CARD_H);
  ctx.stroke();
  ctx.restore();

  // 球体本体（经纬线、大气、轨道环与前后遮挡全部由 GlobeRenderer 负责）
  globe.draw(ctx, frame, [], opts);

  // 锚点标注：GlobeRenderer 的内置标签在东亚四锚点（试验场与双塔发射场仅相距 5.7°）会重叠，
  // 因此关闭内置锚点层，改用 globeProject 的 front 判定自绘「极细描边小方框 + 编号/短名」，
  // 左右分栏避让并以 1px 引线连回球面；背面锚点只留极暗小点，选中态保留但不再高亮。
  drawAnchorCallouts(ctx, frame, view, host, anchor);

  // CAD 角标
  ctx.save();
  ctx.strokeStyle = hexA(view.atmosphereColor, 0.45);
  ctx.lineWidth = 1;
  const c = 12;
  const inset = 10;
  ctx.beginPath();
  ctx.moveTo(x + inset + c, y + inset);
  ctx.lineTo(x + inset, y + inset);
  ctx.lineTo(x + inset, y + inset + c);
  ctx.moveTo(x + cw - inset - c, y + inset);
  ctx.lineTo(x + cw - inset, y + inset);
  ctx.lineTo(x + cw - inset, y + inset + c);
  ctx.moveTo(x + cw - inset - c, y + VIEW_CARD_H - inset);
  ctx.lineTo(x + cw - inset, y + VIEW_CARD_H - inset);
  ctx.lineTo(x + cw - inset, y + VIEW_CARD_H - inset - c);
  ctx.moveTo(x + inset + c, y + VIEW_CARD_H - inset);
  ctx.lineTo(x + inset, y + VIEW_CARD_H - inset);
  ctx.lineTo(x + inset, y + VIEW_CARD_H - inset - c);
  ctx.stroke();
  ctx.restore();

  // 视口标注（小号等宽字，放在球体上下留白内）
  let frontCount = 0;
  for (const a of view.anchors) {
    if (globeProject(frame, a.lat, a.lon).front) frontCount++;
  }
  const noteColor = 'rgba(150,210,245,0.52)';
  drawText(ctx, `ORBIT VIEW · ${view.id.toUpperCase()}`, x + 20, y + 25, {
    size: 15, weight: 700, color: noteColor, mono: true, baseline: 'middle',
  });
  drawText(ctx, `FRONT ${frontCount}/${view.anchors.length}`, x + cw - 20, y + 25, {
    size: 15, weight: 700, color: noteColor, mono: true, align: 'right', baseline: 'middle',
  });

  ctx.restore();
  return frame;
}

/** 视口下方控制行：拖拽提示 + yaw/pitch 读数 + 「复位」扁平小按钮。 */
function drawStageControls(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, cw: number): void {
  const yawDeg = Math.round(normalizeAngle(globe.yaw) / DEG);
  const pitchDeg = Math.round(globe.pitch / DEG);
  const txt = `拖拽旋转 · yaw ${yawDeg}° · pitch ${pitchDeg}°`;
  drawText(ctx, txt, x, y + 19, {
    size: 20, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: cw - 96, minSize: 15,
  });

  const bw = 78;
  const bh = 36;
  const bx = x + cw - bw;
  const id = 'planets:reset';
  const pressed = host.pressedId === id;
  drawRoundRect(ctx, bx, y + 1, bw, bh, {
    radius: R.sm,
    fill: pressed ? DS.cardPressed : 'rgba(11,20,32,0.7)',
    stroke: DS.strokeStrong,
    lw: 1,
  });
  drawText(ctx, '复位', bx + bw / 2, y + 1 + bh / 2 + 1, {
    size: 20, weight: 700, color: DS.cyan, align: 'center', baseline: 'middle',
  });
  ui.hit(id, bx, y + 1, bw, bh, () => {
    planetResetView();
    host.sfx('click');
    host.haptic('light');
  }, 'button');
}

// ============================================================================
// 3) 锚点索引行（两列 chip：状态点 + 名称）
// ============================================================================

function drawAnchorChips(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  view: PlanetViewConfig,
  frame: GlobeFrame,
  x: number,
  y: number,
  cw: number,
): number {
  const n = view.anchors.length;
  if (n === 0) return y;
  const colW = (cw - CHIP_GAP) / 2;
  const rows = Math.ceil(n / 2);
  for (let i = 0; i < n; i++) {
    const a = view.anchors[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx0 = x + col * (colW + CHIP_GAP);
    const cy0 = y + row * (CHIP_H + CHIP_GAP);
    const id = `planets:anchor:${a.id}`;
    const isSel = a.id === selectedId;
    const front = globeProject(frame, a.lat, a.lon).front;
    const selectedFront = isSel && front;
    const pressed = host.pressedId === id;

    drawRoundRect(ctx, cx0, cy0, colW, CHIP_H, {
      radius: R.sm,
      fill: selectedFront
        ? hexA(DS.cyan, 0.13)
        : pressed
          ? DS.cardPressed
          : isSel
            ? 'rgba(11,20,32,0.55)'
            : 'rgba(11,20,32,0.92)',
      stroke: selectedFront ? hexA(DS.cyan, 0.62) : isSel ? hexA(DS.cyan, 0.24) : DS.stroke,
      lw: 1,
    });

    // 状态点（小圆点，非药丸）
    ctx.save();
    ctx.fillStyle = isSel && !front ? DS.dim : anchorDotColor(host, a);
    ctx.beginPath();
    ctx.arc(cx0 + 18, cy0 + CHIP_H / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawText(ctx, a.label, cx0 + 31, cy0 + CHIP_H / 2 + 1, {
      size: 22,
      weight: isSel ? 800 : 600,
      color: selectedFront ? DS.cyan : isSel ? DS.muted : DS.iceSoft,
      baseline: 'middle',
      maxWidth: colW - 44,
      minSize: 16,
    });

    ui.hit(id, cx0, cy0, colW, CHIP_H, () => selectAnchor(host, a), 'button');
  }
  return y + rows * CHIP_H + (rows - 1) * CHIP_GAP;
}

// ============================================================================
// 4a) 地球 · 发射场锚点详情
// ============================================================================

function renderFacilityDetail(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  anchor: PlanetAnchorConfig,
  x: number,
  y: number,
  cw: number,
  listTop: number,
  clipBottom: number,
): number {
  const id = anchor.target as FacilityId;
  const def = FACILITIES[id];
  const fstate = host.state.facilities[id];
  const built = Boolean(fstate?.built);
  const status = host.sim.facilityStatus(id);
  const summary = built ? facilityEffectsSummary(host.state, id) : [];
  const innerX = x + 18;
  const innerW = cw - 36;
  const accent = anchor.color ?? DS.cyan;

  // 已建成：标题/副标题/分割线(84) + 产能摘要 n×30 + 并行收益 + 轨道等级；未建成：费用/原因/建造按钮
  const h = built ? 158 + summary.length * 30 : 216;

  if (y + h > listTop - 30 && y < clipBottom + 30) {
    cardBg(ctx, x, y, cw, h, accent);

    const tag: TagInfo = built
      ? { text: '已建成', color: DS.green }
      : status.canBuild
        ? { text: '可建造', color: DS.amber }
        : { text: '未解锁', color: DS.muted };
    const tw = drawTagRight(ctx, tag, x + cw - 16, y + 14);

    drawText(ctx, def.name, innerX, y + 32, {
      size: 28, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: cw - 36 - tw - 12, minSize: 20,
    });
    drawText(ctx, anchor.note ?? def.subtitle, innerX, y + 64, {
      size: 18, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 14,
    });
    drawLine(ctx, innerX, y + 84, x + cw - 18, y + 84, DS.hair, 1);

    if (built) {
      let ly = y + 100;
      for (const line of summary) {
        drawRoundRect(ctx, innerX, ly - 2.5, 5, 5, { radius: 1, fill: accent });
        drawText(ctx, line, innerX + 14, ly, {
          size: 22, weight: 600, color: DS.iceSoft, baseline: 'middle', maxWidth: innerW - 16, minSize: 16,
        });
        ly += 30;
      }
      // 已建成站点接入并行收益
      ctx.save();
      ctx.fillStyle = DS.green;
      ctx.beginPath();
      ctx.arc(innerX + 2.5, ly, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      drawText(ctx, '已接入并行收益', innerX + 16, ly + 1, {
        size: 22, weight: 700, color: DS.green, baseline: 'middle',
      });
      ly += 24;
      const trackText = `轨道 ${def.tracks.map((t) => `${t.name} Lv.${fstate.tracks[t.id] ?? 0}`).join(' · ')}`;
      drawText(ctx, trackText, innerX, ly + 8, {
        size: 18, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 13,
      });
    } else {
      const costParts: string[] = [];
      if (status.cost.cash > 0) costParts.push(`¥${formatCompact(status.cost.cash)}`);
      if (status.cost.science > 0) costParts.push(`科研 ${formatCompact(status.cost.science)}`);
      drawText(ctx, `建造费用 ${costParts.length ? costParts.join(' · ') : '免费'}`, innerX, y + 112, {
        size: 22, weight: 600, color: DS.iceSoft, baseline: 'middle', maxWidth: innerW, minSize: 16,
      });
      if (status.canBuild) {
        drawText(ctx, '前置条件已满足 · 可立即建造', innerX, y + 142, {
          size: 19, weight: 600, color: DS.green, baseline: 'middle', maxWidth: innerW, minSize: 14,
        });
      } else {
        drawText(ctx, status.reason ?? '条件未满足', innerX, y + 142, {
          size: 19, weight: 600, color: DS.amber, baseline: 'middle', maxWidth: innerW, minSize: 14,
        });
      }
      flatButton(ctx, ui, {
        id: `planets:facility:build:${id}`,
        x: innerX, y: y + 158, w: innerW, h: 44,
        label: '建造', primary: status.canBuild, enabled: status.canBuild,
        onTap: () => {
          const res = host.sim.buildFacility(id);
          if (res.ok) applyResult(host, { ...res, message: res.message ?? `${def.name} 已建成` });
          else applyResult(host, res);
        },
      });
    }
  }
  return y + h + 14;
}

// ============================================================================
// 4b) 地球 · 轨道补给站（空间站 6 大模块）
// ============================================================================

function renderStationDetail(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  anchor: PlanetAnchorConfig,
  x: number,
  y: number,
  cw: number,
  listTop: number,
  clipBottom: number,
): number {
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const innerX = x + 18;
  const innerW = cw - 36;
  const accent = anchor.color ?? DS.cyan;

  // ---- 空间站概览卡 ----
  const builtCount = stationBuiltCount(host);
  const ovH = 128;
  if (y + ovH > listTop - 30 && y < clipBottom + 30) {
    cardBg(ctx, x, y, cw, ovH, accent);
    const tag: TagInfo = builtCount > 0
      ? { text: `已建成 ${builtCount}/6`, color: DS.cyan }
      : { text: '未建造', color: DS.muted };
    const tw = drawTagRight(ctx, tag, x + cw - 16, y + 14);
    drawText(ctx, '轨道补给站', innerX, y + 32, {
      size: 28, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: cw - 36 - tw - 12, minSize: 20,
    });
    drawText(ctx, anchor.note ?? '核心舱 · 六大模块', innerX, y + 62, {
      size: 18, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 14,
    });
    const ov = `+¥${formatCompact(stats.stationCashPerMin)}/分 · 科研 ${stats.stationSciencePerMin.toFixed(1)}/分 · 声誉 ${stats.stationRepPerMin.toFixed(2)}/分`;
    drawText(ctx, ov, innerX, y + 96, {
      size: 21, weight: 700, color: DS.cyan, baseline: 'middle', maxWidth: innerW, minSize: 15,
    });
  }
  y += ovH + 10;

  // ---- 6 大模块卡片 ----
  for (const mid of STATION_MODULE_ORDER) {
    const def = STATION_MODULES[mid];
    const st = sim.stationStatus(mid);
    const built = st.built;
    const raw = monthlyStationRaw(state, mid, built ? st.level : 1);
    const yieldText = `¥${formatCompact(Math.round(raw.cash))}/分 · 科研 ${raw.science.toFixed(1)}/分 · 声誉 ${raw.rep.toFixed(2)}/分`;
    const hasReason = !built && !st.canBuild;
    const ch = hasReason ? 154 : 132;

    if (y + ch > listTop - 30 && y < clipBottom + 30) {
      cardBg(ctx, x, y, cw, ch, built ? accent : undefined);

      // 名称行
      drawIcon(ctx, stationIcon(mid), innerX + 12, y + 32, 24, built ? DS.cyan : DS.dim, 2.2);
      drawText(ctx, def.name, innerX + 32, y + 33, {
        size: 26, weight: 800, color: built ? DS.ice : DS.iceSoft, baseline: 'middle',
        maxWidth: innerW - 130, minSize: 19,
      });
      if (built) {
        drawText(ctx, `Lv.${st.level}/${def.maxLevel}`, x + cw - 18, y + 33, {
          size: 21, weight: 700, color: DS.cyan, align: 'right', baseline: 'middle', mono: true,
        });
      } else {
        drawText(ctx, '未建造', x + cw - 18, y + 33, {
          size: 20, weight: 700, color: DS.dim, align: 'right', baseline: 'middle',
        });
      }

      // 每分钟产出（现金 / 科研 / 声誉）
      drawText(ctx, yieldText, innerX, y + 66, {
        size: 20, weight: 600, color: DS.iceSoft, baseline: 'middle', maxWidth: innerW, minSize: 15,
      });

      let bottomY = y + 82;
      if (hasReason) {
        drawText(ctx, st.reason ?? '需先建成核心节点舱', innerX, y + 90, {
          size: 18, weight: 600, color: DS.amber, baseline: 'middle', maxWidth: innerW, minSize: 13,
        });
        bottomY = y + 102;
      }

      // 底部行：费用/等级说明 + 建造/升级按钮
      const bw = 96;
      const bh = 38;
      const bx = x + cw - 18 - bw;
      const maxed = built && st.level >= def.maxLevel;
      let costText: string;
      if (built) {
        costText = maxed
          ? '已达最高等级'
          : `升级 ¥${formatCompact(st.upgradeCost.cash)} · 科研 ${formatCompact(st.upgradeCost.science)}`;
      } else {
        const parts: string[] = [];
        if (st.buildCost.cash > 0) parts.push(`¥${formatCompact(st.buildCost.cash)}`);
        if (st.buildCost.science > 0) parts.push(`科研 ${formatCompact(st.buildCost.science)}`);
        costText = `建造 ${parts.length ? parts.join(' · ') : '免费'}`;
      }
      drawText(ctx, costText, innerX, bottomY + bh / 2 + 1, {
        size: 19, weight: 600, color: built && maxed ? DS.green : DS.muted, baseline: 'middle',
        maxWidth: bx - 12 - innerX, minSize: 14,
      });

      if (built) {
        flatButton(ctx, ui, {
          id: `planets:station:upgrade:${mid}`, x: bx, y: bottomY, w: bw, h: bh,
          label: maxed ? '已满级' : '升级', primary: st.canUpgrade, enabled: st.canUpgrade,
          onTap: () => {
            const res = sim.upgradeStationModule(mid);
            if (res.ok) applyResult(host, { ...res, message: res.message ?? `${def.shortName} 升级完成` });
            else applyResult(host, res);
          },
        });
      } else {
        flatButton(ctx, ui, {
          id: `planets:station:build:${mid}`, x: bx, y: bottomY, w: bw, h: bh,
          label: '建造', primary: st.canBuild, enabled: st.canBuild,
          onTap: () => {
            const res = sim.buildStationModule(mid);
            if (res.ok) applyResult(host, { ...res, message: res.message ?? `${def.shortName} 已入轨` });
            else applyResult(host, res);
          },
        });
      }
    }
    y += ch + 10;
  }
  return y + 4;
}

// ============================================================================
// 4c) 月球 / 火星 · 远征锚点详情 + 远征任务线卡片
// ============================================================================

interface ExpUiState {
  unlocked: boolean;
  active: boolean;
  completed: boolean;
  color: string;
  tag: string;
}

function expUiState(host: UiHost, id: ExpeditionId): ExpUiState {
  const st = host.sim.expeditionInfo(id);
  const color = st.completed ? DS.green : st.active ? DS.cyan : st.unlocked ? DS.amber : DS.muted;
  const tag = st.completed ? '已达成' : st.active ? '补给中' : st.unlocked ? '已解锁' : '未解锁';
  return { unlocked: st.unlocked, active: st.active, completed: st.completed, color, tag };
}

/** 远征行动：当前接收吨位的工程前往发射；其余状态给出明确反馈（按钮始终可点）。 */
function onExpeditionTap(host: UiHost, id: ExpeditionId): void {
  const def = EXPEDITIONS[id];
  const info = host.sim.expeditionInfo(id);
  if (info.completed) {
    host.sfx('click');
    host.toast(`${def.name} · 已达成`, DS.green);
    return;
  }
  if (info.active) {
    host.sfx('click');
    host.switchTab('home');
    host.toast(`${def.name} · 等待发射补给`, DS.cyan);
    return;
  }
  if (info.unlocked) {
    host.sfx('click');
    host.toast(`${def.name} · 等待前序工程入轨`, DS.amber);
    return;
  }
  host.sfx('error');
  host.toast(info.reason ?? '尚未解锁', DS.amber);
}

/** 选中远征锚点后的详情卡：名称、吨位需求、永久加成、进度、是否可派遣/可完成。 */
function renderExpeditionDetail(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  anchor: PlanetAnchorConfig,
  x: number,
  y: number,
  cw: number,
  listTop: number,
  clipBottom: number,
): number {
  const id = anchor.target as ExpeditionId;
  const def = EXPEDITIONS[id];
  const es = host.state.expeditions[id];
  const info = host.sim.expeditionInfo(id);
  const uiSt = expUiState(host, id);
  const tons = es?.tons ?? 0;
  const segs = es?.segmentsBuilt ?? 0;
  const pct = clamp(tons / Math.max(1, def.requiredTons), 0, 1);
  const innerX = x + 18;
  const innerW = cw - 36;
  const accent = anchor.color ?? DS.cyan;

  // 布局游标（相对卡片顶部），高度与绘制共用同一组常量
  const descLines = wrapText(ctx, def.desc, innerW, 20, 500, 2);
  const descLineH = 28;
  const descCy = 94;
  let cur = 82 + descLines.length * descLineH;
  const progLabelCy = cur + 15;
  cur += 28;
  const barY = cur;
  const barH = 6;
  cur += barH + 12;
  const bonusCy = cur + 12;
  cur += 24;
  const showReason = !info.unlocked && Boolean(info.reason);
  let reasonCy = 0;
  if (showReason) {
    cur += 6;
    reasonCy = cur + 11;
    cur += 24;
  }
  cur += 12;
  const btnY = cur;
  const btnH = 44;
  const h = btnY + btnH + 16;

  if (y + h > listTop - 30 && y < clipBottom + 30) {
    cardBg(ctx, x, y, cw, h, accent);
    drawTagRight(ctx, { text: uiSt.tag, color: uiSt.color }, x + cw - 16, y + 14);
    drawText(ctx, def.name, innerX, y + 32, {
      size: 28, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: cw - 36 - 100, minSize: 20,
    });
    drawText(ctx, def.subtitle, innerX, y + 64, {
      size: 16, weight: 700, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 12, mono: true,
    });
    drawWrappedText(ctx, def.desc, innerX, y + descCy, innerW, {
      size: 20, weight: 500, color: DS.iceSoft, lineHeight: descLineH, maxLines: 2,
    });

    // 吨位进度
    drawText(ctx, `吨位 ${tons.toFixed(1)} / ${def.requiredTons} 吨`, innerX, y + progLabelCy, {
      size: 21, weight: 700, color: DS.iceSoft, baseline: 'middle',
    });
    drawText(ctx, `舱段 ${segs}/3`, x + cw - 18, y + progLabelCy, {
      size: 21, weight: 700, color: uiSt.completed ? DS.green : DS.cyan, align: 'right', baseline: 'middle',
    });
    drawRoundRect(ctx, innerX, y + barY, innerW, barH, {
      radius: 2, fill: '#0A192B', stroke: hexA(DS.cyan, 0.16), lw: 1,
    });
    if (pct > 0) {
      drawRoundRect(ctx, innerX, y + barY, Math.max(3, innerW * pct), barH, {
        radius: 2, fill: uiSt.completed ? DS.green : uiSt.color,
      });
    }

    // 永久加成
    drawText(ctx, `永久加成 · ${def.passiveBonusText}`, innerX, y + bonusCy, {
      size: 21, weight: 700, color: DS.green, baseline: 'middle', maxWidth: innerW, minSize: 15,
    });
    if (showReason) {
      drawText(ctx, info.reason ?? '', innerX, y + reasonCy, {
        size: 19, weight: 600, color: DS.amber, baseline: 'middle', maxWidth: innerW, minSize: 14,
      });
    }

    // 行动：仅当前正在接收吨位的工程可前往发射
    const btnLabel = uiSt.completed
      ? '已达成'
      : uiSt.active
        ? '前往发射'
        : uiSt.unlocked
          ? '等待前序工程'
          : '未解锁';
    flatButton(ctx, ui, {
      id: `planets:expedition:go:${id}`,
      x: innerX, y: y + btnY, w: innerW, h: btnH,
      label: btnLabel, primary: uiSt.active, enabled: uiSt.active,
      onTap: () => onExpeditionTap(host, id),
    });
  }
  return y + h + 14;
}

/** 远征任务线卡片：名称、吨位/舱段进度、永久加成、奖励、状态与操作按钮。 */
function renderExpeditionCard(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  id: ExpeditionId,
  x: number,
  y: number,
  cw: number,
  listTop: number,
  clipBottom: number,
): number {
  const def = EXPEDITIONS[id];
  const es = host.state.expeditions[id];
  const info = host.sim.expeditionInfo(id);
  const uiSt = expUiState(host, id);
  const tons = es?.tons ?? 0;
  const segs = es?.segmentsBuilt ?? 0;
  const pct = clamp(tons / Math.max(1, def.requiredTons), 0, 1);
  const innerX = x + 18;
  const innerW = cw - 36;
  const accent = uiSt.color;

  // 布局游标（相对卡片顶部）
  const progLabelCy = 114;
  const barY = 126;
  const barH = 6;
  const bonusCy = 157;
  const rewardCy = 181;
  const showReason = !info.unlocked && Boolean(info.reason);
  const reasonCy = 205;
  const btnY = showReason ? 228 : 204;
  const btnH = 40;
  const btnW = 108;
  const h = btnY + btnH + 14;

  if (y + h > listTop - 30 && y < clipBottom + 30) {
    cardBg(ctx, x, y, cw, h, accent);

    // 标题行：图标 + 名称 + 状态标签
    const tagW = drawTagRight(ctx, { text: uiSt.tag, color: uiSt.color }, x + cw - 16, y + 14);
    drawIcon(ctx, expIcon(id), innerX + 11, y + 32, 22, accent, 2.2);
    drawText(ctx, def.name, innerX + 31, y + 33, {
      size: 26, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: cw - 36 - 31 - tagW - 12, minSize: 19,
    });
    drawText(ctx, def.subtitle, innerX, y + 62, {
      size: 15, weight: 700, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 11, mono: true,
    });
    const descLine = wrapText(ctx, def.desc, innerW, 19, 500, 1)[0] ?? '';
    drawText(ctx, descLine, innerX, y + 88, {
      size: 19, weight: 500, color: DS.muted, baseline: 'middle', maxWidth: innerW, minSize: 14,
    });

    // 吨位进度
    drawText(ctx, `吨位 ${tons.toFixed(1)} / ${def.requiredTons} 吨`, innerX, y + progLabelCy, {
      size: 20, weight: 700, color: DS.iceSoft, baseline: 'middle',
    });
    drawText(ctx, `舱段 ${segs}/3`, x + cw - 18, y + progLabelCy, {
      size: 20, weight: 700, color: uiSt.completed ? DS.green : DS.cyan, align: 'right', baseline: 'middle',
    });
    drawRoundRect(ctx, innerX, y + barY, innerW, barH, {
      radius: 2, fill: '#0A192B', stroke: hexA(DS.cyan, 0.16), lw: 1,
    });
    if (pct > 0) {
      drawRoundRect(ctx, innerX, y + barY, Math.max(3, innerW * pct), barH, {
        radius: 2, fill: uiSt.completed ? DS.green : uiSt.color,
      });
    }

    // 永久加成
    drawText(ctx, `永久加成 · ${def.passiveBonusText}`, innerX, y + bonusCy, {
      size: 20, weight: 700, color: DS.green, baseline: 'middle', maxWidth: innerW, minSize: 15,
    });
    // 奖励
    drawText(
      ctx,
      `奖励 ¥${formatCompact(def.rewardCash)} · 科研 ${formatCompact(def.rewardScience)} · 声誉 ${formatCompact(def.rewardRep)}`,
      innerX,
      y + rewardCy,
      { size: 19, weight: 600, color: DS.iceSoft, baseline: 'middle', maxWidth: innerW, minSize: 14 },
    );
    if (showReason) {
      drawText(ctx, `未解锁 · ${info.reason ?? ''}`, innerX, y + reasonCy, {
        size: 19, weight: 600, color: DS.amber, baseline: 'middle', maxWidth: innerW, minSize: 14,
      });
    }

    // 底行：工程序号 + 操作按钮
    const orderNo = EXPEDITION_ORDER.indexOf(id) + 1;
    drawText(ctx, `工程 ${orderNo}/${EXPEDITION_ORDER.length} · 门槛 T${def.minTier}+`, innerX, y + btnY + btnH / 2 + 1, {
      size: 19, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: cw - 36 - btnW - 14, minSize: 14,
    });
    const btnLabel = uiSt.completed
      ? '已达成'
      : uiSt.active
        ? '前往发射'
        : uiSt.unlocked
          ? '排队中'
          : '未解锁';
    flatButton(ctx, ui, {
      id: `planets:expedition:go:${id}`,
      x: x + cw - 18 - btnW, y: y + btnY, w: btnW, h: btnH,
      label: btnLabel, primary: uiSt.active, enabled: uiSt.active,
      onTap: () => onExpeditionTap(host, id),
    });
  }
  return y + h;
}

/** 区块小标题：左侧 3px 青色竖标 + 标题 + 右侧摘要。高度 32。 */
function drawSectionHeader(ctx: Ctx, W: number, text: string, rightText: string, y: number): void {
  drawRoundRect(ctx, MARGIN, y + 6, 3, 16, { radius: 1, fill: DS.cyan });
  drawText(ctx, text, MARGIN + 12, y + 15, { size: 22, weight: 800, color: DS.iceSoft, baseline: 'middle' });
  if (rightText) {
    drawText(ctx, rightText, W - MARGIN, y + 15, {
      size: 18, weight: 700, color: DS.muted, align: 'right', baseline: 'middle',
    });
  }
}

// ============================================================================
// 主渲染入口
// ============================================================================

/**
 * 渲染「星球」页（由 App.ts 在 missions 页签调用）。
 * @returns 内容溢出高度（内容总底边 − clipBottom，最小 0），供 App 的滚动上限使用。
 */
export function renderPlanets(
  ui: Ui,
  host: UiHost,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const raw = host.subOf('missions');

  // ---- 任务页签：整体复用旧 MissionsScreen（其内部把未知 sub 归一化为 contracts） ----
  if (raw === TASKS_TAB) {
    renderedView = null;
    lastFrame = null;
    dragging = false;
    lastTime = ui.time;
    return renderMissions(ui, host, clipTop, clipBottom, scrollY);
  }

  const viewId = normalizePlanetView(raw);
  const view = PLANET_VIEWS[viewId];

  // ---- 视图切换：重置默认视角、默认选中第一个锚点 ----
  if (renderedView !== viewId) {
    resetGlobe(viewId);
    selectedId = view.anchors[0]?.id ?? null;
    lastTime = ui.time;
  }
  renderedView = viewId;

  // ---- 自动自转：拖拽中与操作后 2 秒内暂停 ----
  const dt = clamp(ui.time - lastTime, 0, 0.1);
  lastTime = ui.time;
  if (!dragging && ui.time >= spinResumeAt) globe.update(dt);

  const anchor = view.anchors.find((a) => a.id === selectedId) ?? view.anchors[0] ?? null;
  if (anchor && anchor.id !== selectedId) selectedId = anchor.id;

  // ---- 页头 + 页签 ----
  const listTop = renderHeader(ctx, ui, host, view, viewId, clipTop, clipBottom, scrollY);

  // ---- 列表视口裁剪（屏幕坐标；hits 只在可见范围内注册） ----
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, listTop - 4, W, Math.max(0, clipBottom - listTop + 4));
    ctx.clip();

    const x = MARGIN;
    const cw = W - MARGIN * 2;
    let y = listTop + 6 - scrollY;

    // 1) 球体视口
    const frame = drawViewport(ctx, ui, host, view, x, y, cw, anchor);
    lastFrame = frame;
    y += VIEW_CARD_H + 10;

    // 2) 拖拽提示 + yaw/pitch + 复位
    drawStageControls(ctx, ui, host, x, y, cw);
    y += 46;

    // 3) 锚点索引行
    y = drawAnchorChips(ctx, ui, host, view, frame, x, y, cw);
    y += 16;

    // 4) 选中锚点详情 / 操作区
    if (anchor) {
      if (anchor.kind === 'facility') {
        y = renderFacilityDetail(ctx, ui, host, anchor, x, y, cw, listTop, clipBottom);
      } else if (anchor.kind === 'station') {
        y = renderStationDetail(ctx, ui, host, anchor, x, y, cw, listTop, clipBottom);
      } else {
        y = renderExpeditionDetail(ctx, ui, host, anchor, x, y, cw, listTop, clipBottom);
      }
    }

    // 5) 深空远征区块：地球挂「近地起步」leo_constellation；月球/火星列出该视图全部远征任务线
    const expIds: ExpeditionId[] = viewId === 'earth' ? ['leo_constellation'] : view.expeditions;
    const sectionText = viewId === 'earth' ? '深空远征 · 近地起步' : `深空远征 · ${view.label}`;
    let expDone = 0;
    for (const eid of EXPEDITION_ORDER) {
      if (host.state.expeditions[eid]?.completed) expDone++;
    }
    drawSectionHeader(ctx, W, sectionText, `远征 ${expDone}/${EXPEDITION_ORDER.length}`, y);
    y += 32;
    for (const eid of expIds) {
      y = renderExpeditionCard(ctx, ui, host, eid, x, y, cw, listTop, clipBottom);
      y += 10;
    }
    y += 12;

    // 内容总溢出高度（scrollY 不参与：y 含 -scrollY，加回后为内容绝对底边）
    return Math.max(0, y + scrollY - clipBottom);
  } finally {
    ctx.restore();
    ui.clipTop = clipTop;
    ui.clipBottom = clipBottom;
  }
}
