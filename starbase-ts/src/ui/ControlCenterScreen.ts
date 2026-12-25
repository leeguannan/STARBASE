/**
 * R4 · 控制中心（STARBASE）
 *
 * 6 大核心岗位槽位 + 12 名船员（招募/培养/专精/上岗）+ 乘员图鉴 + 48 项成就 + 新纪元蓝图。
 *
 * 视觉红线（唯一真源 src/ui/design.ts）：
 * 深午夜蓝黑底 + 极细 CAD 网格 / 1px 细描边 / 6–10px 微圆角 / 扁平翡翠绿主按钮 / 科技青高亮。
 * 本文件不使用任何药丸按钮、渐变、厚重阴影或彩色贴纸风。
 */

import { ACHIEVEMENTS } from '../config/v3';
import { CREW, CREW_CLASS_META, CREW_EFFECT_LABELS, CREW_ORDER } from '../config/crew';
import {
  CREW_SPECIALTY_IDS,
  crewSpecialtyDef,
  type CrewPostId,
  type CrewSpecialtyId,
} from '../config/crewPosts';
import { achievementProgress } from '../core/achievementProgress';
import { specialtyUpgradeCost } from '../core/crewCore';
import { crewBonusFor } from '../core/formulas';
import type { ActionResult } from '../core/GameSimulation';
import type { CrewRecruitPack, EraPanelView, PostSlotView } from '../core/types';
import {
  clamp,
  drawLine,
  drawRoundRect,
  drawText,
  easeOutCubic,
  fitText,
  formatCompact,
  hexA,
  measureText,
  type Ctx,
} from '../render/CanvasKit';
import { DS, R } from './design';
import { drawIcon, type IconName } from './Icons';
import { drawRotationPanel } from './RotationPanel';
import type { Ui, UiHost } from './UIKit';

// ============================================================================
// 常量与映射
// ============================================================================

type SubTabId = 'posts' | 'crew' | 'codex' | 'achievements' | 'era' | 'rotation';

const SUB_IDS: SubTabId[] = ['posts', 'crew', 'codex', 'achievements', 'era', 'rotation'];

interface SubTab {
  id: SubTabId;
  label: string;
  icon: IconName;
}

const SUBS: SubTab[] = [
  { id: 'posts', label: '岗位', icon: 'radar' },
  { id: 'crew', label: '乘员', icon: 'crew' },
  { id: 'codex', label: '图鉴', icon: 'gift' },
  { id: 'achievements', label: '成就', icon: 'medal' },
  { id: 'era', label: '纪元', icon: 'prestige' },
  { id: 'rotation', label: '轮换', icon: 'flame' },
];

const MARGIN = 24;
const CREW_PER_PAGE = 6;
const ACH_PER_PAGE = 12;

/** 每个效果键给出两个可选专精方向（专精方向一经确定不可更改）。 */
const SPECIALTY_CHOICES: Record<string, [CrewSpecialtyId, CrewSpecialtyId]> = {
  allRevenue: ['throughput', 'precision'],
  scienceGain: ['precision', 'throughput'],
  contractReward: ['throughput', 'resilience'],
  cryoRate: ['throughput', 'precision'],
  loadRate: ['precision', 'throughput'],
  prepRate: ['precision', 'throughput'],
  vabRate: ['throughput', 'safety'],
  factoryRate: ['throughput', 'safety'],
  transportRate: ['throughput', 'resilience'],
  reliability: ['safety', 'resilience'],
  reuseDiscount: ['safety', 'resilience'],
  challengeReward: ['precision', 'safety'],
};

const EFFECT_FALLBACK: Record<string, { name: string; scope: string }> = {
  reliability: { name: '任务可靠性', scope: '发射任务' },
};

function effectLabel(key: string): { name: string; scope: string } {
  return CREW_EFFECT_LABELS[key] ?? EFFECT_FALLBACK[key] ?? { name: key, scope: '全局' };
}

function postIcon(post: CrewPostId): IconName {
  switch (post) {
    case 'speed':
      return 'boost';
    case 'settle':
      return 'cash';
    case 'manufacture':
      return 'factory';
    case 'countdown':
      return 'clock';
    case 'recovery':
      return 'shield';
    case 'cargo':
      return 'transport';
    default:
      return 'radar';
  }
}

function crewClassIcon(cls: string): IconName {
  switch (cls) {
    case 'designer':
      return 'tech-structure';
    case 'propulsion':
      return 'tech-propulsion';
    case 'assembly':
      return 'tech-automation';
    default:
      return 'flight';
  }
}

function moneyText(n: number): string {
  return `¥${formatCompact(Math.round(n))}`;
}

function pctText(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

// ============================================================================
// 模块内状态（分页 / 专精方向选择 / 开包动画）
// ============================================================================

interface PackAnim {
  t: number;
  dur: number;
  pack: CrewRecruitPack;
}

let packAnim: PackAnim | null = null;
let lastFrameTime = -1;
let crewPage = 0;
let achPage = 0;
const specPick: Record<string, CrewSpecialtyId> = {};

function startPack(pack: CrewRecruitPack): void {
  packAnim = { t: 0, dur: 1.2, pack };
}

function tickPack(now: number): void {
  if (lastFrameTime < 0 || now < lastFrameTime) {
    lastFrameTime = now;
    return;
  }
  const dt = Math.min(0.05, Math.max(0, now - lastFrameTime));
  lastFrameTime = now;
  if (!packAnim) return;
  packAnim.t += dt;
  if (packAnim.t >= packAnim.dur) packAnim = null;
}

// ============================================================================
// 基础绘制件（扁平 CAD 风格：1px 细边 + 微圆角）
// ============================================================================

function flatCard(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { active?: boolean; dim?: boolean; accent?: string } = {},
): void {
  const accent = opts.accent ?? DS.cyan;
  drawRoundRect(ctx, x, y, w, h, {
    radius: R.md,
    fill: opts.dim ? 'rgba(8,14,23,0.88)' : DS.card,
    stroke: opts.active ? hexA(accent, 0.55) : DS.stroke,
    lw: opts.active ? 1.3 : 1,
  });
  if (opts.active) drawCornerMarksLocal(ctx, x, y, w, h, 9, hexA(accent, 0.75), 1.4);
}

function drawCornerMarksLocal(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  color: string,
  lw: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
  ctx.restore();
}

/** 细边小标签：圆角 4px，绝不做成药丸。 */
function flatTag(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  color: string,
  size = 18,
  opts: { solid?: boolean; dim?: boolean } = {},
): number {
  const h = 26;
  const w = Math.ceil(measureText(ctx, text, size, 700) + size * 0.8);
  drawRoundRect(ctx, x, y, w, h, {
    radius: R.xs,
    fill: opts.solid ? hexA(color, 0.16) : 'rgba(10,22,36,0.82)',
    stroke: hexA(color, opts.dim ? 0.22 : 0.48),
    lw: 1,
  });
  drawText(ctx, text, x + w / 2, y + h / 2 + 0.5, {
    size,
    weight: 700,
    color: opts.dim ? DS.dim : color,
    align: 'center',
    baseline: 'middle',
    maxWidth: w - 8,
    minSize: size - 4,
  });
  return w;
}

interface BtnSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub?: string;
  color?: string;
  solid?: boolean;
  enabled?: boolean;
  icon?: IconName;
  onTap?: () => void;
}

/** 扁平按钮：实心翡翠绿主操作 / 描边次操作 / 暗态不可用。 */
function flatBtn(ctx: Ctx, ui: Ui, b: BtnSpec): void {
  const color = b.color ?? DS.green;
  const enabled = b.enabled !== false;
  const pressed = enabled && ui.host.pressedId === b.id;
  const fill = !enabled
    ? 'rgba(13,24,37,0.85)'
    : b.solid
      ? pressed
        ? DS.greenPressed
        : color
      : pressed
        ? hexA(color, 0.22)
        : 'rgba(10,22,36,0.9)';
  const stroke = !enabled
    ? 'rgba(120,150,175,0.2)'
    : b.solid
      ? hexA(color, 0.95)
      : hexA(color, 0.42);
  const fg = !enabled ? DS.greenDimText : b.solid ? DS.greenInk : color;
  drawRoundRect(ctx, b.x, b.y, b.w, b.h, { radius: R.sm, fill, stroke, lw: 1.2 });
  const tx = b.icon ? b.x + 40 : b.x + b.w / 2;
  const align = b.icon ? 'left' : 'center';
  const maxW = b.w - (b.icon ? 50 : 16);
  if (b.sub) {
    drawText(ctx, b.label, tx, b.y + b.h * 0.35, {
      size: Math.min(24, b.h * 0.4),
      weight: 800,
      color: fg,
      align,
      baseline: 'middle',
      maxWidth: maxW,
      minSize: 13,
    });
    drawText(ctx, b.sub, tx, b.y + b.h * 0.72, {
      size: Math.min(17, b.h * 0.28),
      weight: 700,
      color: b.solid ? hexA(DS.greenInk, 0.78) : DS.muted,
      align,
      baseline: 'middle',
      maxWidth: maxW,
      minSize: 11,
    });
  } else {
    drawText(ctx, b.label, tx, b.y + b.h / 2 + 0.5, {
      size: Math.min(25, b.h * 0.44),
      weight: 800,
      color: fg,
      align,
      baseline: 'middle',
      maxWidth: maxW,
      minSize: 13,
    });
  }
  if (b.icon) drawIcon(ctx, b.icon, b.x + 22, b.y + b.h / 2, Math.min(24, b.h * 0.48), fg, 2.2);
  if (b.onTap) ui.hit(b.id, b.x, b.y, b.w, b.h, enabled ? b.onTap : undefined, 'button');
}

/** 4px 极细进度条。 */
function thinBar(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  pct: number,
  color: string,
  h = 6,
): void {
  drawRoundRect(ctx, x, y, w, h, { radius: Math.min(R.xs, h / 2), fill: 'rgba(10,22,36,0.95)', stroke: DS.hair, lw: 1 });
  const filled = clamp(pct, 0, 1);
  if (filled > 0) {
    drawRoundRect(ctx, x, y, Math.max(h, w * filled), h, { radius: Math.min(R.xs, h / 2), fill: color });
  }
}

/** 头像方块：姓名首字。 */
function nameTile(
  ctx: Ctx,
  ch: string,
  x: number,
  y: number,
  size: number,
  color: string,
  opts: { dim?: boolean; dashed?: boolean } = {},
): void {
  drawRoundRect(ctx, x, y, size, size, {
    radius: R.sm,
    fill: opts.dim ? 'rgba(12,22,34,0.9)' : hexA(color, 0.14),
    stroke: hexA(color, opts.dim ? 0.25 : 0.55),
    lw: 1,
    dash: opts.dashed ? [5, 5] : undefined,
  });
  drawText(ctx, ch, x + size / 2, y + size / 2 + 1, {
    size: size * 0.5,
    weight: 900,
    color: opts.dim ? DS.dim : color,
    align: 'center',
    baseline: 'middle',
    maxWidth: size - 6,
    minSize: 10,
  });
}

function flatTabs(
  ctx: Ctx,
  ui: Ui,
  x: number,
  y: number,
  w: number,
  items: SubTab[],
  active: string,
  onSelect: (id: string) => void,
): void {
  const h = 62;
  drawRoundRect(ctx, x, y, w, h, { radius: R.md, fill: 'rgba(8,17,29,0.92)', stroke: DS.stroke, lw: 1 });
  const gap = 8;
  const n = items.length;
  const iw = (w - gap * (n + 1)) / n;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const ix = x + gap + i * (iw + gap);
    const on = it.id === active;
    drawRoundRect(ctx, ix, y + 6, iw, h - 12, {
      radius: R.sm,
      fill: on ? hexA(DS.cyan, 0.14) : 'rgba(12,24,38,0.5)',
      stroke: on ? hexA(DS.cyan, 0.58) : 'rgba(120,160,195,0.1)',
      lw: 1,
    });
    drawIcon(ctx, it.icon, ix + 26, y + h / 2, 23, on ? DS.cyan : DS.muted, 2.2);
    drawText(ctx, it.label, ix + 46, y + h / 2 + 1, {
      size: 24,
      weight: on ? 800 : 700,
      color: on ? DS.cyan : DS.iceSoft,
      baseline: 'middle',
      maxWidth: iw - 58,
      minSize: 17,
    });
    ui.hit(`cc:tab:${it.id}`, ix, y + 6, iw, h - 12, () => onSelect(it.id), 'button');
  }
}

// ============================================================================
// 操作反馈
// ============================================================================

function applyResult(host: UiHost, res: ActionResult, okMsg?: string): boolean {
  if (res.ok) {
    host.sfx('upgrade');
    host.haptic('medium');
    host.saveSoon();
    if (okMsg ?? res.message) host.toast(okMsg ?? (res.message as string), DS.green);
    return true;
  }
  host.sfx('error');
  host.toast(res.reason ?? '操作失败', DS.amber);
  return false;
}

// ============================================================================
// 主渲染
// ============================================================================

export function renderControlCenter(
  ui: Ui,
  host: UiHost,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const top = clipTop + 14;
  const sim = host.sim;

  tickPack(ui.time);

  let sub = host.subOf('orbit');
  if (!SUB_IDS.includes(sub as SubTabId)) sub = 'posts';

  // CAD 极细网格
  ctx.save();
  ctx.strokeStyle = 'rgba(120,185,230,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) {
    ctx.beginPath();
    ctx.moveTo(gx, clipTop);
    ctx.lineTo(gx, clipBottom);
    ctx.stroke();
  }
  for (let gy = clipTop + (((scrollY % 54) + 54) % 54); gy < clipBottom; gy += 54) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  ctx.restore();

  // ---------------- 标题行 ----------------
  drawRoundRect(ctx, 24, top + 14, 40, 40, {
    radius: R.sm,
    fill: hexA(DS.cyan, 0.12),
    stroke: hexA(DS.cyan, 0.5),
    lw: 1,
  });
  drawIcon(ctx, 'radar', 44, top + 34, 24, DS.cyan, 2.2);
  drawText(ctx, '控制中心', 78, top + 28, {
    size: 40,
    weight: 900,
    color: DS.ice,
    baseline: 'middle',
  });
  drawText(ctx, 'CONTROL CENTER · STARBASE R4', 78, top + 60, {
    size: 17,
    weight: 700,
    color: DS.dim,
    mono: true,
    baseline: 'middle',
  });

  // 右上角：岗位页放「自动上岗」，其余页放摘要
  if (sub === 'posts') {
    flatBtn(ctx, ui, {
      id: 'cc:auto-assign',
      x: W - MARGIN - 200,
      y: top + 12,
      w: 200,
      h: 46,
      label: '自动上岗',
      color: DS.green,
      solid: true,
      onTap: () => {
        applyResult(host, sim.autoAssignPosts());
      },
    });
  } else {
    const summary =
      sub === 'crew'
        ? `已招募 ${CREW_ORDER.filter((id) => host.state.crew[id]?.recruited).length}/${CREW_ORDER.length}`
        : sub === 'codex'
          ? `图鉴 ${sim.crewCodexStatus().count}/${CREW_ORDER.length} · ×${sim.crewCodexStatus().mult.toFixed(2)}`
          : sub === 'achievements'
            ? `已领取 ${Object.values(host.state.achievements).filter((a) => a.claimed).length}/${ACHIEVEMENTS.length}`
            : sub === 'rotation'
              ? '每日轮换 · 本地零联网'
              : `第 ${sim.eraPanel().era} 纪元`;
    const tw = measureText(ctx, summary, 20, 700);
    drawRoundRect(ctx, W - MARGIN - tw - 28, top + 18, tw + 28, 34, {
      radius: R.xs,
      fill: 'rgba(10,22,36,0.85)',
      stroke: DS.stroke,
      lw: 1,
    });
    drawText(ctx, summary, W - MARGIN - 14, top + 35, {
      size: 20,
      weight: 700,
      color: DS.cyan,
      align: 'right',
      baseline: 'middle',
    });
  }

  // ---------------- 子页签 ----------------
  const subY = top + 86;
  flatTabs(ctx, ui, 20, subY, W - 40, SUBS, sub, (id) => {
    host.setSubtab('orbit', id);
    host.sfx('click');
  });

  const listTop = subY + 86;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop + 6 - scrollY;

  if (sub === 'posts') y = renderPosts(ctx, ui, host, y, listTop, clipBottom);
  else if (sub === 'crew') y = renderCrew(ctx, ui, host, y, listTop, clipBottom);
  else if (sub === 'codex') y = renderCodex(ctx, ui, host, y, listTop, clipBottom);
  else if (sub === 'achievements') y = renderAchievements(ctx, ui, host, y, listTop, clipBottom);
  else if (sub === 'era') y = renderEra(ctx, ui, host, y, listTop, clipBottom);
  else y = renderRotation(ctx, ui, host, y, listTop, clipBottom);

  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;

  // 开包反馈（屏幕坐标，不受列表裁剪影响）
  drawPackOverlay(ctx, ui);

  return Math.max(0, (y + scrollY) - clipBottom);
}

// ============================================================================
// 1) 岗位页
// ============================================================================

function renderPosts(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const sim = host.sim;
  const posts = sim.postStatus();
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;
  const gap = 14;
  const colW = (cw - gap) / 2;
  const cardH = 286;

  drawText(ctx, '6 大核心岗位', x, y + 18, { size: 27, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, '岗位决定全局增益口径 · 同一岗位可叠加多名乘员', x + 168, y + 19, {
    size: 18,
    weight: 600,
    color: DS.dim,
    baseline: 'middle',
  });
  y += 44;

  for (let i = 0; i < posts.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = x + col * (colW + gap);
    const cy = y + row * (cardH + gap);
    if (cy + cardH > listTop - 30 && cy < clipBottom + 30) {
      drawPostCard(ctx, ui, host, posts[i], cx, cy, colW, cardH);
    }
  }
  y += Math.ceil(posts.length / 2) * (cardH + gap);
  return y;
}

function drawPostCard(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  p: PostSlotView,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const sim = host.sim;
  const unlocked = p.unlocked;
  const accent = unlocked ? DS.cyan : DS.dim;
  flatCard(ctx, x, y, w, h, { dim: !unlocked, active: unlocked && p.crewIds.length > 0, accent: DS.green });

  // 岗位图标 + 名称
  drawRoundRect(ctx, x + 16, y + 14, 40, 40, {
    radius: R.sm,
    fill: hexA(accent, 0.12),
    stroke: hexA(accent, 0.45),
    lw: 1,
  });
  drawIcon(ctx, postIcon(p.post), x + 36, y + 34, 24, accent, 2.2);
  drawText(ctx, p.name, x + 68, y + 30, {
    size: 30,
    weight: 900,
    color: unlocked ? DS.ice : DS.muted,
    baseline: 'middle',
    maxWidth: w - 190,
    minSize: 22,
  });
  drawText(ctx, p.en, x + 68, y + 58, {
    size: 16,
    weight: 700,
    color: DS.dim,
    mono: true,
    baseline: 'middle',
    maxWidth: w - 88,
    minSize: 12,
  });

  // 描述
  drawText(ctx, fitText(ctx, p.desc, w - 32, 19, 600).text, x + 16, y + 84, {
    size: 19,
    weight: 600,
    color: unlocked ? DS.iceSoft : DS.dim,
    baseline: 'middle',
    maxWidth: w - 32,
    minSize: 14,
  });

  // 效果标签（含该效果的实际倍率）
  let tx = x + 16;
  let row = 0;
  for (const key of p.effectKeys) {
    const label = effectLabel(key);
    let mult = 1;
    for (const cid of p.crewIds) {
      if (CREW[cid] && CREW[cid].effectKey === key) mult += crewBonusFor(host.state, cid);
    }
    const text = mult > 1.001 ? `${label.name} ×${mult.toFixed(2)}` : label.name;
    const tw = measureText(ctx, text, 17, 700) + 14;
    if (tx + tw > x + w - 16) {
      if (row >= 1) break;
      row += 1;
      tx = x + 16;
    }
    flatTag(ctx, text, tx, y + 98 + row * 28, mult > 1.001 ? DS.green : DS.cyan, 17, {
      solid: mult > 1.001,
      dim: !unlocked,
    });
    tx += tw + 8;
  }

  drawLine(ctx, x + 16, y + 158, x + w - 16, y + 158, DS.hair, 1);

  // 已上岗乘员
  if (p.crewIds.length > 0) {
    let ax = x + 16;
    for (const cid of p.crewIds.slice(0, 4)) {
      const def = CREW[cid];
      if (!def) continue;
      nameTile(ctx, def.name.slice(0, 1), ax, y + 168, 34, DS.green);
      ax += 40;
    }
    if (p.crewIds.length > 4) {
      drawText(ctx, `+${p.crewIds.length - 4}`, ax + 2, y + 185, {
        size: 18,
        weight: 800,
        color: DS.muted,
        baseline: 'middle',
      });
    }
  } else {
    drawText(ctx, unlocked ? '暂无乘员值守' : '岗位未解锁', x + 16, y + 185, {
      size: 18,
      weight: 700,
      color: DS.dim,
      baseline: 'middle',
    });
  }

  // 候选人与总加成
  const bestName = p.bestCandidate ? CREW[p.bestCandidate]?.name : null;
  drawText(
    ctx,
    bestName ? `最佳候选 ${bestName}` : unlocked ? '暂无可派驻乘员' : p.unlockHint,
    x + 16,
    y + 220,
    {
      size: 18,
      weight: 700,
      color: bestName ? DS.cyan : DS.dim,
      baseline: 'middle',
      maxWidth: w - 200,
      minSize: 13,
    },
  );
  drawText(ctx, `岗位加成 ${pctText(p.bonus)}`, x + w - 16, y + 220, {
    size: 20,
    weight: 900,
    color: p.bonus > 0 ? DS.green : DS.dim,
    align: 'right',
    baseline: 'middle',
    maxWidth: 200,
    minSize: 14,
  });

  // 操作区
  if (!unlocked) {
    drawRoundRect(ctx, x + w - 16 - 150, y + 234, 150, 38, {
      radius: R.xs,
      fill: 'rgba(13,24,37,0.9)',
      stroke: 'rgba(120,150,175,0.22)',
      lw: 1,
    });
    drawText(ctx, '未解锁', x + w - 16 - 75, y + 253, {
      size: 19,
      weight: 800,
      color: DS.greenDimText,
      align: 'center',
      baseline: 'middle',
    });
    return;
  }

  if (p.crewIds.length === 0) {
    flatBtn(ctx, ui, {
      id: `cc:assign:${p.post}`,
      x: x + w - 16 - 190,
      y: y + 234,
      w: 190,
      h: 38,
      label: '派驻最优船员',
      color: DS.green,
      solid: true,
      enabled: Boolean(p.bestCandidate),
      onTap: () => {
        if (!p.bestCandidate) {
          host.sfx('error');
          host.toast('暂无可派驻的适配乘员', DS.amber);
          return;
        }
        applyResult(host, sim.assignCrewPost(p.bestCandidate, p.post));
      },
    });
  } else {
    const shown = p.crewIds.slice(0, 2);
    let bx = x + w - 16;
    for (const cid of shown) {
      const def = CREW[cid];
      const label = def ? `撤岗 ${def.name}` : '撤岗';
      const bw = Math.ceil(measureText(ctx, label, 17, 700) + 26);
      bx -= bw;
      flatBtn(ctx, ui, {
        id: `cc:unassign:${cid}`,
        x: bx,
        y: y + 234,
        w: bw,
        h: 38,
        label,
        color: DS.amber,
        solid: false,
        onTap: () => {
          applyResult(host, sim.assignCrewPost(cid, null));
        },
      });
      bx -= 10;
    }
    if (p.crewIds.length > shown.length) {
      drawText(ctx, `+${p.crewIds.length - shown.length}`, bx - 6, y + 253, {
        size: 17,
        weight: 800,
        color: DS.muted,
        align: 'right',
        baseline: 'middle',
      });
    }
  }
}

// ============================================================================
// 2) 乘员页
// ============================================================================

function renderCrew(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const sim = host.sim;
  const posts = sim.postStatus();
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;
  const cardH = 250;
  const pages = Math.max(1, Math.ceil(CREW_ORDER.length / CREW_PER_PAGE));
  if (crewPage >= pages) crewPage = pages - 1;
  const start = crewPage * CREW_PER_PAGE;

  const recruited = CREW_ORDER.filter((id) => host.state.crew[id]?.recruited).length;
  drawText(ctx, '乘员名册', x, y + 18, { size: 27, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, `已招募 ${recruited}/${CREW_ORDER.length} · 专精方向一经确定不可更改`, x + 132, y + 19, {
    size: 18,
    weight: 600,
    color: DS.dim,
    baseline: 'middle',
  });
  y += 44;

  for (let i = start; i < Math.min(CREW_ORDER.length, start + CREW_PER_PAGE); i++) {
    const cy = y + (i - start) * (cardH + 12);
    if (cy + cardH > listTop - 30 && cy < clipBottom + 30) {
      drawCrewCard(ctx, ui, host, posts, CREW_ORDER[i], x, cy, cw, cardH);
    }
  }
  y += Math.min(CREW_ORDER.length, start + CREW_PER_PAGE) - start;
  y = listTop + 6 - scrollY + (Math.min(CREW_ORDER.length, start + CREW_PER_PAGE) - start) * (cardH + 12);
  y += drawPager(ctx, ui, x, y, cw, crewPage, pages, 'crew');
  return y;
}

function drawCrewCard(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  posts: PostSlotView[],
  crewId: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const sim = host.sim;
  const def = CREW[crewId];
  if (!def) return;
  const st = host.state.crew[crewId];
  const recruited = Boolean(st?.recruited);
  const level = Math.max(1, st?.level ?? 1);
  const cls = CREW_CLASS_META[def.crewClass];
  const rec = sim.crewRecruitStatus(crewId);
  const up = sim.crewUpgradeStatus(crewId);
  const spec = sim.crewSpecialtyStatus(crewId);

  flatCard(ctx, x, y, w, h, {
    dim: !recruited,
    active: recruited && Boolean(st?.post),
    accent: DS.green,
  });

  // A 段：头像 / 姓名 / 职业 / 等级
  nameTile(ctx, def.name.slice(0, 1), x + 16, y + 14, 52, cls.color, { dim: !recruited });
  drawText(ctx, def.name, x + 84, y + 34, {
    size: 30,
    weight: 900,
    color: recruited ? DS.ice : DS.muted,
    baseline: 'middle',
    maxWidth: 300,
    minSize: 22,
  });
  const nameW = measureText(ctx, def.name, 30, 900);
  flatTag(ctx, cls.name, x + 84 + nameW + 12, y + 21, cls.color, 17, { dim: !recruited });
  drawText(ctx, `Lv.${level}/${def.maxLevel}`, x + w - 16, y + 34, {
    size: 23,
    weight: 800,
    color: recruited ? DS.cyan : DS.dim,
    mono: true,
    align: 'right',
    baseline: 'middle',
  });
  drawText(ctx, def.title, x + 84, y + 64, {
    size: 18,
    weight: 700,
    color: recruited ? DS.iceSoft : DS.dim,
    baseline: 'middle',
    maxWidth: w - 200,
    minSize: 14,
  });

  // B 段：描述
  drawText(ctx, fitText(ctx, def.desc, w - 32, 18, 500).text, x + 16, y + 92, {
    size: 18,
    weight: 500,
    color: DS.dim,
    baseline: 'middle',
    maxWidth: w - 32,
    minSize: 13,
  });

  // C 段：效果标签
  const eff = effectLabel(def.effectKey);
  let tx = x + 16;
  tx += flatTag(ctx, eff.name, tx, y + 106, DS.cyan, 17, { dim: !recruited }) + 8;
  tx += flatTag(ctx, eff.scope, tx, y + 106, DS.iceSoft, 17, { dim: true }) + 8;
  flatTag(ctx, `基础 ${pctText(def.baseBonus)}/级`, tx, y + 106, DS.green, 17, { dim: !recruited });
  if (recruited && st?.post) {
    const postDef = posts.find((p) => p.post === st.post);
    flatTag(ctx, `在岗 · ${postDef?.name ?? st.post}`, x + w - 16 - 190, y + 106, DS.green, 17, { solid: true });
  }

  // D 段：专精
  const choices = SPECIALTY_CHOICES[def.effectKey] ?? [];
  if (!recruited) {
    drawText(ctx, '招募后可确定专精方向并持续培养', x + 16, y + 152, {
      size: 18,
      weight: 700,
      color: DS.dim,
      baseline: 'middle',
    });
  } else if (spec.specialty) {
    const specDef = crewSpecialtyDef(spec.specialty);
    drawText(ctx, `专精 ${specDef.name} Lv.${spec.level}/${spec.maxLevel} · 加成 ${pctText(spec.gain)}`, x + 16, y + 152, {
      size: 19,
      weight: 800,
      color: DS.cyan,
      baseline: 'middle',
      maxWidth: w - 340,
      minSize: 14,
    });
    const canTrain = spec.canUpgrade;
    flatBtn(ctx, ui, {
      id: `cc:train:${crewId}:${spec.specialty}`,
      x: x + w - 16 - 290,
      y: y + 134,
      w: 290,
      h: 40,
      label: spec.maxed ? '专精已满级' : '培养专精',
      sub: spec.maxed ? `上限 ${spec.maxLevel} 级` : `${moneyText(spec.nextCash)} · 培训点 ${spec.nextPoints}`,
      color: DS.cyan,
      solid: false,
      enabled: canTrain,
      onTap: () => {
        applyResult(host, sim.trainSpecialty(crewId, spec.specialty as CrewSpecialtyId));
      },
    });
  } else {
    let cx = x + 16;
    for (const sid of choices) {
      const sd = crewSpecialtyDef(sid);
      const picked = specPick[crewId] === sid;
      const label = `${sd.name}`;
      const bw = 200;
      drawRoundRect(ctx, cx, y + 134, bw, 40, {
        radius: R.sm,
        fill: picked ? hexA(DS.cyan, 0.16) : 'rgba(10,22,36,0.9)',
        stroke: picked ? hexA(DS.cyan, 0.6) : DS.stroke,
        lw: 1,
      });
      drawText(ctx, label, cx + 12, y + 148, {
        size: 19,
        weight: 800,
        color: picked ? DS.cyan : DS.iceSoft,
        baseline: 'middle',
        maxWidth: bw - 24,
        minSize: 14,
      });
      drawText(ctx, sd.desc, cx + 12, y + 165, {
        size: 14,
        weight: 600,
        color: DS.dim,
        baseline: 'middle',
        maxWidth: bw - 24,
        minSize: 11,
      });
      ui.hit(`cc:spec:${crewId}:${sid}`, cx, y + 134, bw, 40, () => {
        specPick[crewId] = sid;
        host.sfx('click');
      }, 'button');
      cx += bw + 10;
    }
    const picked = specPick[crewId];
    if (picked) {
      const cost = specialtyUpgradeCost(picked, 0);
      const affordable = host.state.cash >= cost.cash && spec.trainingPoints >= cost.points;
      flatBtn(ctx, ui, {
        id: `cc:train:${crewId}:${picked}`,
        x: cx + 6,
        y: y + 134,
        w: 250,
        h: 40,
        label: '培养专精',
        sub: `${moneyText(cost.cash)} · 培训点 ${cost.points}`,
        color: DS.green,
        solid: true,
        enabled: affordable,
        onTap: () => {
          applyResult(host, sim.trainSpecialty(crewId, picked));
        },
      });
    }
  }

  // E 段：操作
  if (!recruited) {
    flatBtn(ctx, ui, {
      id: `cc:recruit:${crewId}`,
      x: x + w - 16 - 320,
      y: y + 190,
      w: 320,
      h: 48,
      label: '招募',
      sub: rec.canRecruit ? `${moneyText(rec.cost.cash)} · 科研 ${formatCompact(rec.cost.science)}` : (rec.reason ?? '条件不足'),
      color: DS.green,
      solid: true,
      enabled: rec.canRecruit,
      onTap: () => {
        const r = sim.recruitCrew(crewId);
        if (!applyResult(host, r)) return;
        const pack = sim.takeCrewRecruitPack();
        if (pack) {
          startPack(pack);
          host.sfx('chest');
          host.haptic('heavy');
        }
      },
    });
  } else {
    flatBtn(ctx, ui, {
      id: `cc:upgrade:${crewId}`,
      x: x + w - 16 - 250,
      y: y + 190,
      w: 250,
      h: 48,
      label: '培养',
      sub: up.canUpgrade ? moneyText(up.cost) : (up.reason ?? '不可培养'),
      color: DS.green,
      solid: true,
      enabled: up.canUpgrade,
      onTap: () => {
        applyResult(host, sim.upgradeCrew(crewId));
      },
    });

    const fit = posts.filter((p) => p.unlocked && p.effectKeys.includes(def.effectKey));
    const current = st?.post ?? null;
    if (current) {
      const postDef = posts.find((p) => p.post === current);
      flatBtn(ctx, ui, {
        id: `cc:unassign:${crewId}`,
        x: x + w - 16 - 250 - 12 - 260,
        y: y + 190,
        w: 260,
        h: 48,
        label: `撤下 ${postDef?.name ?? '岗位'}`,
        sub: '释放岗位槽位',
        color: DS.amber,
        solid: false,
        onTap: () => {
          applyResult(host, sim.assignCrewPost(crewId, null));
        },
      });
    } else if (fit.length > 0) {
      const p0 = fit[0];
      flatBtn(ctx, ui, {
        id: `cc:post:${crewId}:${p0.post}`,
        x: x + w - 16 - 250 - 12 - 260,
        y: y + 190,
        w: 260,
        h: 48,
        label: `上岗 ${p0.name}`,
        sub: `适配岗位 · ${p0.en}`,
        color: DS.cyan,
        solid: false,
        onTap: () => {
          applyResult(host, sim.assignCrewPost(crewId, p0.post));
        },
      });
    } else {
      drawText(ctx, '适配岗位尚未解锁', x + w - 16 - 272 - 260, y + 214, {
        size: 18,
        weight: 700,
        color: DS.dim,
        align: 'right',
        baseline: 'middle',
        maxWidth: 260,
        minSize: 13,
      });
    }
  }
}

// ============================================================================
// 3) 图鉴页
// ============================================================================

function renderCodex(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const sim = host.sim;
  const codex = sim.crewCodexStatus();
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;

  // 顶部汇总
  const sumH = 116;
  flatCard(ctx, x, y, cw, sumH, { active: true, accent: DS.green });
  drawText(ctx, '乘员图鉴', x + 20, y + 34, { size: 28, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, `已收集 ${codex.count}/${CREW_ORDER.length}`, x + 20, y + 70, {
    size: 22,
    weight: 800,
    color: DS.iceSoft,
    baseline: 'middle',
  });
  drawText(ctx, `当前档位 T${codex.tier}`, x + 20, y + 96, {
    size: 18,
    weight: 700,
    color: DS.dim,
    baseline: 'middle',
  });
  drawText(ctx, codex.next === null ? '图鉴已满档' : `下一档还差 ${codex.next} 人`, x + 200, y + 96, {
    size: 18,
    weight: 700,
    color: DS.dim,
    baseline: 'middle',
  });
  drawText(ctx, `×${codex.mult.toFixed(2)}`, x + cw - 20, y + 58, {
    size: 46,
    weight: 900,
    color: DS.green,
    align: 'right',
    baseline: 'middle',
  });
  drawText(ctx, '全局收益倍率', x + cw - 20, y + 94, {
    size: 17,
    weight: 700,
    color: DS.dim,
    align: 'right',
    baseline: 'middle',
  });
  y += sumH + 18;

  // 12 格图鉴
  const cols = 4;
  const gap = 12;
  const cellW = (cw - gap * (cols - 1)) / cols;
  const cellH = 172;
  for (let i = 0; i < CREW_ORDER.length; i++) {
    const id = CREW_ORDER[i];
    const def = CREW[id];
    const got = codex.collected.includes(id);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = x + col * (cellW + gap);
    const cy = y + row * (cellH + gap);
    if (cy + cellH > listTop - 30 && cy < clipBottom + 30) {
      if (!got) {
        drawRoundRect(ctx, cx, cy, cellW, cellH, {
          radius: R.md,
          fill: 'rgba(8,14,23,0.88)',
          stroke: 'rgba(130,185,225,0.18)',
          lw: 1,
          dash: [5, 5],
        });
        drawText(ctx, '?', cx + cellW / 2, cy + 70, {
          size: 56,
          weight: 900,
          color: 'rgba(120,150,175,0.35)',
          align: 'center',
          baseline: 'middle',
        });
        drawText(ctx, '未收录', cx + cellW / 2, cy + 130, {
          size: 19,
          weight: 700,
          color: DS.dim,
          align: 'center',
          baseline: 'middle',
        });
        continue;
      }
      const cls = CREW_CLASS_META[def.crewClass];
      drawRoundRect(ctx, cx, cy, cellW, cellH, {
        radius: R.md,
        fill: DS.card,
        stroke: hexA(DS.green, 0.5),
        lw: 1.2,
      });
      nameTile(ctx, def.name.slice(0, 1), cx + cellW / 2 - 30, cy + 18, 60, cls.color);
      drawText(ctx, def.name, cx + cellW / 2, cy + 100, {
        size: 24,
        weight: 900,
        color: DS.ice,
        align: 'center',
        baseline: 'middle',
        maxWidth: cellW - 20,
        minSize: 17,
      });
      drawText(ctx, `${cls.name} · Lv.${host.state.crew[id]?.level ?? 1}`, cx + cellW / 2, cy + 130, {
        size: 17,
        weight: 700,
        color: DS.cyan,
        align: 'center',
        baseline: 'middle',
        maxWidth: cellW - 20,
        minSize: 13,
      });
      drawText(ctx, `图鉴 #${String(i + 1).padStart(2, '0')}`, cx + cellW / 2, cy + 152, {
        size: 14,
        weight: 600,
        color: DS.dim,
        align: 'center',
        baseline: 'middle',
      });
    }
  }
  y += Math.ceil(CREW_ORDER.length / cols) * (cellH + gap);

  drawText(ctx, '图鉴加成对全局收益永久生效，跨新纪元保留。', x + 16, y + 16, {
    size: 18,
    weight: 700,
    color: DS.muted,
    baseline: 'middle',
  });
  y += 40;
  return y;
}

// ============================================================================
// 4) 成就页
// ============================================================================

function renderAchievements(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const sim = host.sim;
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;
  const total = ACHIEVEMENTS.length;
  const claimed = ACHIEVEMENTS.filter((a) => host.state.achievements[a.id]?.claimed).length;
  const unlocked = ACHIEVEMENTS.filter((a) => host.state.achievements[a.id]?.unlocked).length;
  const pages = Math.max(1, Math.ceil(total / ACH_PER_PAGE));
  if (achPage >= pages) achPage = pages - 1;
  const start = achPage * ACH_PER_PAGE;

  drawText(ctx, '成就', x, y + 18, { size: 27, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, `已领取 ${claimed} / ${total} · 已达成 ${unlocked}`, x + 92, y + 19, {
    size: 19,
    weight: 700,
    color: DS.dim,
    baseline: 'middle',
  });
  y += 44;

  const cols = 2;
  const gap = 14;
  const colW = (cw - gap) / 2;
  const cardH = 136;
  const count = Math.min(total, start + ACH_PER_PAGE);
  for (let i = start; i < count; i++) {
    const a = ACHIEVEMENTS[i];
    const col = (i - start) % cols;
    const row = Math.floor((i - start) / cols);
    const cx = x + col * (colW + gap);
    const cy = y + row * (cardH + gap);
    if (cy + cardH > listTop - 30 && cy < clipBottom + 30) {
      drawAchievementCard(ctx, ui, host, a.id, a.title, a.desc, a.category, a.color, cx, cy, colW, cardH);
    }
  }
  y += Math.ceil((count - start) / cols) * (cardH + gap);
  y += drawPager(ctx, ui, x, y, cw, achPage, pages, 'ach');
  return y;
}

function drawAchievementCard(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  id: string,
  title: string,
  desc: string,
  category: string,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const st = host.state.achievements[id];
  const unlocked = Boolean(st?.unlocked);
  const claimed = Boolean(st?.claimed);
  const prog = achievementProgress(id, host.state, host.stats);

  flatCard(ctx, x, y, w, h, { dim: claimed || !unlocked, active: unlocked && !claimed, accent: color });

  const btnW = 132;
  drawText(ctx, title, x + 16, y + 30, {
    size: 24,
    weight: 900,
    color: unlocked ? DS.ice : DS.muted,
    baseline: 'middle',
    maxWidth: w - btnW - 44,
    minSize: 17,
  });
  flatTag(ctx, category, x + 16, y + 48, color, 16, { dim: !unlocked });

  drawText(ctx, fitText(ctx, desc, w - 32, 17, 500).text, x + 16, y + 84, {
    size: 17,
    weight: 500,
    color: DS.dim,
    baseline: 'middle',
    maxWidth: w - 32,
    minSize: 13,
  });

  drawText(ctx, prog.text, x + 16, y + 108, {
    size: 16,
    weight: 700,
    color: unlocked ? DS.cyan : DS.muted,
    mono: true,
    baseline: 'middle',
    maxWidth: w - 32,
    minSize: 12,
  });
  thinBar(ctx, x + 16, y + 120, w - 32, claimed ? 1 : prog.pct, claimed ? DS.green : color, 5);

  if (unlocked && !claimed) {
    flatBtn(ctx, ui, {
      id: `cc:ach:${id}`,
      x: x + w - 16 - btnW,
      y: y + 16,
      w: btnW,
      h: 40,
      label: '领取',
      color: DS.green,
      solid: true,
      onTap: () => {
        applyResult(host, host.sim.claimAchievement(id));
      },
    });
  } else if (claimed) {
    drawIcon(ctx, 'check', x + w - 16 - btnW + 26, y + 36, 22, DS.greenDimText, 2.4);
    drawText(ctx, '已领取', x + w - 16 - btnW + 46, y + 36, {
      size: 18,
      weight: 800,
      color: DS.greenDimText,
      baseline: 'middle',
      maxWidth: 80,
      minSize: 14,
    });
  }
}

// ============================================================================
// 5) 纪元页
// ============================================================================

function renderEra(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const panel = host.sim.eraPanel();
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;

  // 顶部汇总
  const sumH = 104;
  flatCard(ctx, x, y, cw, sumH, { active: true, accent: DS.green });
  drawText(ctx, `第 ${panel.era} 纪元`, x + 20, y + 36, {
    size: 32,
    weight: 900,
    color: DS.ice,
    baseline: 'middle',
  });
  drawText(ctx, '累计徽章', x + 20, y + 74, { size: 18, weight: 700, color: DS.dim, baseline: 'middle' });
  drawText(ctx, String(panel.medals), x + 106, y + 74, {
    size: 22,
    weight: 900,
    color: DS.cyan,
    baseline: 'middle',
  });
  drawText(ctx, '本轮预计收益', x + 200, y + 74, { size: 18, weight: 700, color: DS.dim, baseline: 'middle' });
  drawText(ctx, `+${panel.gain} 徽章`, x + 306, y + 74, {
    size: 22,
    weight: 900,
    color: DS.green,
    baseline: 'middle',
  });
  y += sumH + 18;

  // 左右蓝图栏
  const gap = 14;
  const colW = (cw - gap) / 2;
  const leftH = 64 + panel.resetItems.length * 42;
  const rightH = 64 + panel.keepItems.length * 42;
  const colH = Math.max(leftH, rightH);

  drawBlueprintColumn(ctx, x, y, colW, colH, '本轮重置', panel.resetItems, DS.amber, false);
  drawBlueprintColumn(ctx, x + colW + gap, y, colW, colH, '新纪元永久保留', panel.keepItems, DS.green, true);
  y += colH + 20;

  // 底部：转生条件
  if (panel.eligible) {
    flatBtn(ctx, ui, {
      id: 'cc:prestige',
      x: x,
      y: y,
      w: cw,
      h: 66,
      label: '开启航天新纪元',
      sub: `本轮结转 +${panel.gain} 徽章 · 永久项全部保留`,
      color: DS.green,
      solid: true,
      onTap: () => {
        host.requestPrestige();
      },
    });
    y += 66;
  } else {
    drawRoundRect(ctx, x, y, cw, 72, {
      radius: R.md,
      fill: 'rgba(10,20,32,0.9)',
      stroke: DS.stroke,
      lw: 1,
    });
    drawIcon(ctx, 'lock', x + 34, y + 36, 24, DS.dim, 2.4);
    drawText(ctx, '暂不可开启新纪元', x + 60, y + 28, {
      size: 22,
      weight: 800,
      color: DS.iceSoft,
      baseline: 'middle',
    });
    drawText(ctx, '需完成月球基地或火星先遣前哨远征工程，解锁周目条件。', x + 60, y + 54, {
      size: 17,
      weight: 600,
      color: DS.dim,
      baseline: 'middle',
      maxWidth: cw - 80,
      minSize: 13,
    });
    y += 72;
  }
  y += 20;

  return y;
}

/**
 * 轮换子页：常驻轮换引擎（7 日签到 / 28 天累计档位 / 每周增益窗口 / 每日发射窗口 / 30 分钟现金竞速）。
 * 全部按本地 epoch 周期幂等推进，零网络请求。
 */
function renderRotation(
  ctx: Ctx,
  ui: Ui,
  host: UiHost,
  y: number,
  listTop: number,
  clipBottom: number,
): number {
  const x = MARGIN;
  const cw = ui.w - MARGIN * 2;
  const rotTop = Math.max(y, listTop + 6);
  const used = drawRotationPanel(ctx, host, x, rotTop, cw, Math.max(0, clipBottom - rotTop), Date.now());
  return Math.max(0, rotTop + used - clipBottom);
}

function drawBlueprintColumn(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  items: string[],
  color: string,
  keep: boolean,
): void {
  flatCard(ctx, x, y, w, h, { active: keep, accent: color });
  drawText(ctx, title, x + 18, y + 32, {
    size: 24,
    weight: 900,
    color,
    baseline: 'middle',
    maxWidth: w - 36,
    minSize: 17,
  });
  drawLine(ctx, x + 18, y + 48, x + w - 18, y + 48, DS.hair, 1);
  let iy = y + 62;
  for (const item of items) {
    drawIcon(ctx, keep ? 'check' : 'close', x + 30, iy + 14, 18, keep ? DS.green : DS.amber, 2.2);
    drawText(ctx, item, x + 48, iy + 14, {
      size: 18,
      weight: 600,
      color: keep ? DS.iceSoft : DS.muted,
      baseline: 'middle',
      maxWidth: w - 66,
      minSize: 13,
    });
    iy += 42;
  }
}

// ============================================================================
// 分页条
// ============================================================================

function drawPager(
  ctx: Ctx,
  ui: Ui,
  x: number,
  y: number,
  w: number,
  page: number,
  pages: number,
  tag: string,
): number {
  const h = 48;
  const bw = 170;
  flatBtn(ctx, ui, {
    id: `cc:page:${tag}:prev`,
    x,
    y,
    w: bw,
    h,
    label: '‹ 上一页',
    color: DS.cyan,
    solid: false,
    enabled: page > 0,
    onTap: () => {
      if (tag === 'crew') crewPage = Math.max(0, crewPage - 1);
      else achPage = Math.max(0, achPage - 1);
    },
  });
  flatBtn(ctx, ui, {
    id: `cc:page:${tag}:next`,
    x: x + w - bw,
    y,
    w: bw,
    h,
    label: '下一页 ›',
    color: DS.cyan,
    solid: false,
    enabled: page < pages - 1,
    onTap: () => {
      if (tag === 'crew') crewPage = Math.min(pages - 1, crewPage + 1);
      else achPage = Math.min(pages - 1, achPage + 1);
    },
  });
  drawText(ctx, `第 ${page + 1} / ${pages} 页`, x + w / 2, y + h / 2 + 1, {
    size: 21,
    weight: 800,
    color: DS.iceSoft,
    align: 'center',
    baseline: 'middle',
    mono: true,
  });
  return h + 16;
}

// ============================================================================
// 开包反馈（模块内动画状态）
// ============================================================================

function drawPackOverlay(ctx: Ctx, ui: Ui): void {
  if (!packAnim) return;
  const p = clamp(packAnim.t / packAnim.dur, 0, 1);
  const e = easeOutCubic(p);
  const alpha = p < 0.78 ? Math.min(1, p * 1.8) : Math.max(0, 1 - (p - 0.78) / 0.22);
  if (alpha <= 0.001) return;

  const W = ui.w;
  const H = ui.h;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(6,12,20,0.62)';
  ctx.fillRect(0, 0, W, H);

  const cw = 640;
  const ch = 372;
  const scale = 0.86 + 0.14 * e;
  const cx = W / 2;
  const cy = H / 2;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-cw / 2, -ch / 2);

  drawRoundRect(ctx, 0, 0, cw, ch, {
    radius: R.lg,
    fill: DS.card,
    stroke: hexA(DS.cyan, 0.6),
    lw: 1.4,
  });
  drawCornerMarksLocal(ctx, 0, 0, cw, ch, 16, hexA(DS.cyan, 0.8), 1.6);

  drawText(ctx, '蓝图开箱', cw / 2, 40, {
    size: 20,
    weight: 800,
    color: DS.cyan,
    align: 'center',
    baseline: 'middle',
    mono: true,
  });
  drawText(ctx, packAnim.pack.crewName, cw / 2, 92, {
    size: 42,
    weight: 900,
    color: DS.ice,
    align: 'center',
    baseline: 'middle',
    maxWidth: cw - 80,
    minSize: 28,
  });
  drawLine(ctx, 40, 124, cw - 40, 124, DS.hair, 1);

  const rows: Array<[string, string, string]> = [
    ['现金', `+${formatCompact(packAnim.pack.cash)}`, DS.green],
    ['科研', `+${formatCompact(packAnim.pack.science)}`, DS.cyan],
    ['声誉', `+${formatCompact(packAnim.pack.rep)}`, DS.amber],
    ['培训点', `+${formatCompact(packAnim.pack.trainingPoints)}`, DS.iceSoft],
  ];
  let ry = 152;
  for (const [label, value, color] of rows) {
    drawText(ctx, label, 60, ry, {
      size: 21,
      weight: 700,
      color: DS.dim,
      baseline: 'middle',
    });
    drawText(ctx, value, cw - 60, ry, {
      size: 24,
      weight: 900,
      color,
      align: 'right',
      baseline: 'middle',
    });
    ry += 40;
  }

  if (packAnim.pack.codexTierUp) {
    const tw = measureText(ctx, '图鉴升阶', 18, 800) + 28;
    drawRoundRect(ctx, cw / 2 - tw / 2, ry + 6, tw, 34, {
      radius: R.xs,
      fill: hexA(DS.green, 0.16),
      stroke: hexA(DS.green, 0.55),
      lw: 1,
    });
    drawText(ctx, '图鉴升阶', cw / 2, ry + 23, {
      size: 18,
      weight: 800,
      color: DS.green,
      align: 'center',
      baseline: 'middle',
    });
  } else {
    drawText(ctx, '已入册乘员图鉴', cw / 2, ry + 23, {
      size: 18,
      weight: 700,
      color: DS.dim,
      align: 'center',
      baseline: 'middle',
    });
  }
  ctx.restore();
}
