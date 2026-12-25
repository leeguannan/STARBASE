import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { TECH_BRANCH_META, TECH_BRANCH_ORDER, getTechsByBranch } from '../config/tech';
import { effectiveRangeKm, partRangeKm, partTierLabel } from '../core/formulas';
import { nextUnclaimedMilestone } from '../core/flight/mission';
import type { RocketId, TechBranch } from '../core/types';
import { clamp, drawLine, drawRoundRect, drawText, formatCompact, measureText, type Ctx } from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { branchIcon, drawIcon } from './Icons';
import { DS, R } from './design';
import { priceText, type Ui, type UiHost } from './UIKit';
import { drawPartBlueprint } from './PartsArt';
import { runGuardedRewardedAd } from '../platform/RewardedAd';
import { adButtonView } from './AdUi';

/** 页头高度。 */
const HEAD_H = 78;
/** 研发队列条高度。 */
const QUEUE_H = 108;
/** 主页签高度。 */
const TAB_H = 58;
/** 左右外边距。 */
const M = 20;
/** 侧栏（火箭蓝图 + 航程数据）宽度。 */
const SIDE_W = 340;
/** 左右列间距。 */
const COL_GAP = 16;
/** 部件工程卡行间距。 */
const PART_GAP = 12;
/** 科技节点卡高度区间。 */
const TECH_CARD_H_MIN = 120;
const TECH_CARD_H_MAX = 180;
/** 科技节点卡间距。 */
const TECH_CARD_GAP = 12;

/** 部件物理通道短标签。 */
const PHYSICS_SHORT: Record<string, string> = {
  drag: '减阻',
  cooling: '散热',
  heat: '抗热',
  thrust: '推力',
};

/** 基础设施分组当前选择（模块内保留，跨帧不丢）。 */
let infraBranch: TechBranch = 'common';

/** 公里数展示：大数走紧凑格式，小数保留一位。 */
function fmtKm(n: number): string {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1e5) return formatCompact(n);
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** 扁平翡翠绿矩形按钮（圆角 8px，无渐变无发光）。 */
function flatButton(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  on: boolean,
  pressed = false,
  fontSize = 26,
  sub?: string,
): void {
  drawRoundRect(ctx, x, y + (pressed ? 1 : 0), w, h, {
    radius: R.md,
    fill: on ? (pressed ? DS.greenPressed : DS.green) : DS.greenDim,
  });
  if (sub) {
    drawText(ctx, label, x + w / 2, y + h * 0.36 + (pressed ? 1 : 0), {
      size: fontSize, weight: 900, color: on ? DS.greenInk : DS.greenDimText, align: 'center', baseline: 'middle', maxWidth: w - 16, minSize: 16,
    });
    drawText(ctx, sub, x + w / 2, y + h * 0.72 + (pressed ? 1 : 0), {
      size: Math.max(15, fontSize - 8), weight: 700, color: on ? DS.greenInk : DS.greenDimText, align: 'center', baseline: 'middle', maxWidth: w - 16, minSize: 13,
    });
  } else {
    drawText(ctx, label, x + w / 2, y + h / 2 + 1 + (pressed ? 1 : 0), {
      size: fontSize, weight: 900, color: on ? DS.greenInk : DS.greenDimText, align: 'center', baseline: 'middle', maxWidth: w - 16, minSize: 16,
    });
  }
}

/** 扁平次级按钮（科技青描边，无填充药丸）。 */
function flatGhostButton(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  on: boolean,
  pressed = false,
  fontSize = 24,
  sub?: string,
): void {
  drawRoundRect(ctx, x, y + (pressed ? 1 : 0), w, h, {
    radius: R.sm,
    fill: on ? 'rgba(41,199,232,0.10)' : 'rgba(11,20,32,0.85)',
    stroke: on ? DS.cyan : DS.hair,
    lw: 1,
  });
  if (sub) {
    drawText(ctx, label, x + w / 2, y + h * 0.36 + (pressed ? 1 : 0), {
      size: fontSize, weight: 800, color: on ? DS.cyan : DS.dim, align: 'center', baseline: 'middle', maxWidth: w - 14, minSize: 15,
    });
    drawText(ctx, sub, x + w / 2, y + h * 0.72 + (pressed ? 1 : 0), {
      size: Math.max(14, fontSize - 7), weight: 700, color: on ? DS.cyanSoft : DS.dim, align: 'center', baseline: 'middle', maxWidth: w - 14, minSize: 12,
    });
  } else {
    drawText(ctx, label, x + w / 2, y + h / 2 + 1 + (pressed ? 1 : 0), {
      size: fontSize, weight: 800, color: on ? DS.cyan : DS.dim, align: 'center', baseline: 'middle', maxWidth: w - 14, minSize: 15,
    });
  }
}

/** 极细 CAD 背景网格。 */
function drawBlueprintGrid(ctx: Ctx, W: number, top: number, bottom: number, scrollY: number): void {
  ctx.save();
  ctx.strokeStyle = DS.grid;
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) {
    ctx.beginPath();
    ctx.moveTo(gx, top);
    ctx.lineTo(gx, bottom);
    ctx.stroke();
  }
  const step = 54;
  const off = ((scrollY % step) + step) % step;
  for (let gy = top - off; gy < bottom; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  ctx.restore();
}

/** 页头：图标 + 标题 + 科研点余额。 */
function drawHead(ctx: Ctx, host: UiHost, x: number, y: number, W: number): void {
  const cy = y + 30;
  drawIcon(ctx, 'hangar', x + 26, cy, 34, DS.cyan, 2.2);
  drawText(ctx, '研发', x + 62, cy - 8, { size: 40, weight: 900, color: DS.ice, baseline: 'middle' });
  drawText(ctx, '部件等级 · 基础设施科技', x + 62, cy + 20, { size: 20, weight: 600, color: DS.muted, baseline: 'middle' });
  // R3：科研图标与数值按实际文本宽度留出固定间距（不再出现图标压住数字）。
  const sciText = formatCompact(host.state.science);
  const sciW = measureText(ctx, sciText, 30, 800, true);
  const sciRight = W - x;
  drawIcon(ctx, 'science', scienceIconX(sciW, sciRight), cy, 24, DS.cyan, 2.0);
  drawText(ctx, sciText, sciRight, cy + 1, {
    size: 30, weight: 800, color: DS.ice, align: 'right', baseline: 'middle', mono: true,
  });
}

/**
 * R3 微瑕⑤：研发页右上角科研图标的横坐标（纯函数，可单测）。
 * 图标中心必须与数值文本左边缘保持至少 `gap - iconHalf` 的可见间距。
 */
export function scienceIconX(textWidth: number, rightEdge: number, gap = 26): number {
  return rightEdge - textWidth - gap;
}

/**
 * 研发队列条：左侧槽位（槽 1 = 免费槽），右侧当前项目 + 实时倒计时 + 激励视频减时。
 */
function drawQueueBar(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number): void {
  const h = QUEUE_H;
  const sim = host.sim;
  const q = sim.researchQueueStatus();
  drawRoundRect(ctx, x, y, w, h, { radius: R.md, fill: DS.card, stroke: DS.stroke, lw: 1 });

  // ---- 槽位指示（扁平矩形槽位，槽 1 = 免费槽） ----
  const pip = 40;
  const pipGap = 8;
  const pipY = y + 16;
  const slots = Math.max(1, q.slots);
  for (let i = 0; i < slots; i++) {
    const px = x + 16 + i * (pip + pipGap);
    const used = i < q.jobs.length;
    drawRoundRect(ctx, px, pipY, pip, pip, {
      radius: R.sm,
      fill: used ? 'rgba(41,199,232,0.14)' : DS.goalBg,
      stroke: used ? DS.cyan : DS.stroke,
      lw: 1,
    });
    drawText(ctx, used ? '研' : '空', px + pip / 2, pipY + pip / 2 + 1, {
      size: 20, weight: 800, color: used ? DS.cyan : DS.dim, align: 'center', baseline: 'middle',
    });
  }
  const pipEnd = x + 16 + slots * (pip + pipGap);

  // ---- 右侧：激励视频减时按钮 ----
  const adW = 196;
  const adH = 56;
  const adX = x + w - adW - 16;
  const adY = y + (h - adH) / 2;
  const job = q.jobs[0];
  const adOn = Boolean(job);
  // R3 激励视频频控：冷却 / 每日上限时按钮置灰并显示剩余时间。
  const adView = adButtonView('research_speedup');
  const adReady = adOn && adView.enabled;
  const adPressed = host.pressedId === 'hangar:ad-skip';
  drawRoundRect(ctx, adX, adY + (adPressed ? 1 : 0), adW, adH, {
    radius: R.sm,
    fill: adReady ? 'rgba(41,199,232,0.10)' : 'rgba(11,20,32,0.85)',
    stroke: adReady ? DS.cyan : DS.hair,
    lw: 1,
  });
  drawIcon(ctx, 'play', adX + 34, adY + adH / 2 + (adPressed ? 1 : 0), 22, adReady ? DS.cyan : DS.dim, 2.0);
  const adLabel = adOn && !adView.enabled ? adView.hint : '看广告减时';
  drawText(ctx, adLabel, adX + 58, adY + adH / 2 + 1 + (adPressed ? 1 : 0), {
    size: 23, weight: 800, color: adReady ? DS.cyan : DS.dim, baseline: 'middle', maxWidth: adW - 74, minSize: 15,
  });
  if (adOn) {
    ui.hit('hangar:ad-skip', adX, adY, adW, adH, () => {
      runGuardedRewardedAd({ slot: 'research_speedup', play: () => host.platform.showRewardedAd('research_speedup') }).then((res) => {
        if (!res.rewarded) {
          host.sfx('error');
          host.toast(res.reason || '未看完广告，减时未生效', DS.amber);
          return;
        }
        const r = sim.skipResearchTimer();
        if (r.ok) {
          host.sfx('upgrade');
          host.haptic('medium');
          host.toast('研发剩余时间已清零', DS.green);
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(r.reason || '当前没有研发项目', DS.amber);
        }
      }).catch(() => {
        host.sfx('error');
        host.toast('广告加载失败，请稍后再试', DS.amber);
      });
    }, 'primary');
  }

  // ---- 中部：当前研究项目 ----
  const projX = pipEnd + 16;
  const projW = Math.max(120, adX - 190 - projX);
  if (job) {
    const rdef = ROCKETS[job.rocketId];
    const pdef = rdef.parts.find((p) => p.id === job.partId);
    const tier = partTierLabel(job.targetLevel);
    drawText(ctx, `${pdef?.name ?? job.partId} · ${tier}`, projX, y + 36, {
      size: 27, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: projW, minSize: 18,
    });
    drawText(ctx, `${rdef.name} · 目标 Lv.${job.targetLevel} · 科研 ${formatCompact(job.scienceCost)}`, projX, y + 66, {
      size: 19, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: projW, minSize: 14,
    });
    // 细进度条
    const ratio = job.totalSec > 0 ? clamp(1 - job.remainSec / job.totalSec, 0, 1) : 1;
    const barY = y + h - 22;
    drawRoundRect(ctx, projX, barY, projW, 4, { radius: 2, fill: 'rgba(130,185,225,0.16)' });
    if (ratio > 0.002) drawRoundRect(ctx, projX, barY, Math.max(4, projW * ratio), 4, { radius: 2, fill: DS.cyan });
    // 实时倒计时
    const remain = Math.max(0, Math.ceil(job.remainSec));
    const mm = Math.floor(remain / 60);
    const ss = remain % 60;
    const clock = `${mm}:${ss < 10 ? `0${ss}` : ss}`;
    drawText(ctx, clock, adX - 24, y + 40, {
      size: 38, weight: 800, color: DS.cyan, align: 'right', baseline: 'middle', mono: true,
    });
  } else {
    drawText(ctx, '研发队列空闲', projX, y + 40, {
      size: 26, weight: 800, color: DS.iceSoft, baseline: 'middle', maxWidth: projW, minSize: 18,
    });
    drawText(ctx, `槽位 ${q.free}/${q.slots} 空闲 · 在部件卡点「研发」排入 30 秒队列`, projX, y + 70, {
      size: 19, weight: 600, color: DS.dim, baseline: 'middle', maxWidth: projW, minSize: 13,
    });
  }
}

/** 主页签：火箭部件 / 基础设施（扁平矩形，1px 细描边，选中科技青描边）。 */
function drawMainTabs(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, active: 'rockets' | 'tech'): void {
  const gap = 10;
  const tw = (w - gap) / 2;
  const items: Array<{ id: 'rockets' | 'tech'; label: string }> = [
    { id: 'rockets', label: '火箭部件' },
    { id: 'tech', label: '基础设施' },
  ];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const on = active === it.id;
    const tx = x + i * (tw + gap);
    const pressed = host.pressedId === `hangar:tab:${it.id}`;
    drawRoundRect(ctx, tx, y + (pressed ? 1 : 0), tw, TAB_H, {
      radius: R.sm,
      fill: on ? 'rgba(41,199,232,0.10)' : DS.card,
      stroke: on ? DS.cyan : DS.stroke,
      lw: 1,
    });
    drawText(ctx, it.label, tx + tw / 2, y + TAB_H / 2 + 1 + (pressed ? 1 : 0), {
      size: 30, weight: on ? 900 : 700, color: on ? DS.cyan : DS.iceSoft, align: 'center', baseline: 'middle',
    });
    ui.hit(`hangar:tab:${it.id}`, tx, y, tw, TAB_H, () => host.setSubtab('hangar', it.id), 'tab');
  }
}

// ---------------------------------------------------------------------------
// 火箭部件页
// ---------------------------------------------------------------------------

/** T1–T8 火箭选择 chips。 */
function drawRocketChips(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, rocketId: RocketId): number {
  const state = host.state;
  const sim = host.sim;
  const gap = 8;
  const chipW = (w - gap * (ROCKET_ORDER.length - 1)) / ROCKET_ORDER.length;
  const chipH = 64;
  for (let i = 0; i < ROCKET_ORDER.length; i++) {
    const id = ROCKET_ORDER[i];
    const def = ROCKETS[id];
    const unlocked = state.rockets[id].unlocked;
    const active = rocketId === id;
    const cx = x + i * (chipW + gap);
    const pressed = host.pressedId === `hangar:rocket:${id}`;
    const oy = pressed ? 1 : 0;
    drawRoundRect(ctx, cx, y + oy, chipW, chipH, {
      radius: R.sm,
      fill: active ? 'rgba(41,199,232,0.12)' : unlocked ? DS.goalBg : 'rgba(8,14,24,0.55)',
      stroke: active ? DS.cyan : unlocked ? DS.stroke : DS.hair,
      lw: 1,
    });
    drawText(ctx, `T${def.tier}`, cx + chipW / 2, y + oy + 25, {
      size: 27, weight: 800, color: active ? DS.cyan : unlocked ? DS.ice : DS.dim, align: 'center', baseline: 'middle',
    });
    if (unlocked) {
      drawText(ctx, active ? '现役' : '可用', cx + chipW / 2, y + oy + 47, {
        size: 17, weight: 700, color: active ? DS.green : DS.dim, align: 'center', baseline: 'middle',
      });
    } else {
      const st = sim.rocketStatus(id);
      drawText(ctx, `¥${formatCompact(st.cost.cash)}`, cx + chipW / 2, y + oy + 47, {
        size: 16, weight: 700, color: DS.dim, align: 'center', baseline: 'middle', maxWidth: chipW - 22, minSize: 11,
      });
      drawIcon(ctx, 'lock', cx + chipW - 17, y + oy + 20, 16, DS.dim, 1.8);
    }
    ui.hit(`hangar:rocket:${id}`, cx, y, chipW, chipH, () => {
      if (unlocked) {
        const res = sim.selectRocket(id);
        if (res.ok) {
          host.sfx('click');
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(res.reason || '无法切换现役火箭', DS.amber);
        }
      } else {
        const res = sim.unlockRocket(id);
        if (res.ok) {
          host.sfx('upgrade');
          host.haptic('medium');
          host.toast(res.message || `${def.name} 已解锁`, DS.green);
          host.saveSoon();
        } else {
          host.sfx('error');
          host.toast(res.reason || '暂时无法解锁', DS.amber);
        }
      }
    }, 'chip');
  }

  // 状态行：现役火箭 + 下一个待解锁火箭的解锁条件
  const lineY = y + chipH + 8;
  const def = ROCKETS[rocketId];
  drawText(ctx, `现役 T${def.tier} · ${def.name}`, x, lineY + 12, {
    size: 21, weight: 700, color: DS.ice, baseline: 'middle', maxWidth: 420, minSize: 15,
  });
  const nextLocked = ROCKET_ORDER.find((rid) => !state.rockets[rid].unlocked);
  if (nextLocked) {
    const st = sim.rocketStatus(nextLocked);
    const hint = `T${ROCKETS[nextLocked].tier} 解锁：${st.reason ?? `¥${formatCompact(st.cost.cash)}`}`;
    drawText(ctx, hint, x + w, lineY + 12, {
      size: 19, weight: 600, color: DS.muted, align: 'right', baseline: 'middle', maxWidth: 520, minSize: 13,
    });
  }
  return chipH + 8 + 30;
}

/** 左侧栏：主力火箭极细蓝图缩略图 + 有效航程 + 下一个里程碑。 */
function drawRocketSide(ctx: Ctx, host: UiHost, x: number, y: number, w: number, h: number, rocketId: RocketId): void {
  const state = host.state;
  const def = ROCKETS[rocketId];
  drawRoundRect(ctx, x, y, w, h, { radius: R.md, fill: DS.card, stroke: DS.stroke, lw: 1 });

  drawText(ctx, `T${def.tier} · ${def.name}`, x + 18, y + 34, {
    size: 28, weight: 900, color: DS.ice, baseline: 'middle', maxWidth: w - 36, minSize: 19,
  });
  drawText(ctx, `${def.codename} · ${def.role}`, x + 18, y + 62, {
    size: 17, weight: 600, color: DS.muted, baseline: 'middle', maxWidth: w - 36, minSize: 13,
  });

  // ---- 蓝图区：细钢架发射塔 + 线稿火箭 ----
  const dataH = 268;
  const bpTop = y + 82;
  const bpH = Math.max(120, h - 82 - dataH - 12);
  const groundY = bpTop + bpH;
  drawLine(ctx, x + 16, groundY, x + w - 16, groundY, 'rgba(41,199,232,0.22)', 1);
  const rocketH = clamp(bpH * 0.68, 200, 560);
  const rocketCx = x + w * 0.56;
  drawLaunchTower(ctx, x + 44, bpTop + 20, groundY - (bpTop + 20));
  drawRocketArt(ctx, rocketId, rocketCx, groundY, rocketH, host.time, { time: host.time });
  // CAD 标注尺
  const dimY = groundY + 10;
  ctx.save();
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = 'rgba(130,185,225,0.20)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 28, dimY);
  ctx.lineTo(x + w - 28, dimY);
  ctx.stroke();
  ctx.restore();
  drawLine(ctx, x + 28, dimY - 4, x + 28, dimY + 4, 'rgba(130,185,225,0.24)', 1);
  drawLine(ctx, x + w - 28, dimY - 4, x + w - 28, dimY + 4, 'rgba(130,185,225,0.24)', 1);

  const dividerY = groundY + 26;
  drawLine(ctx, x + 18, dividerY, x + w - 18, dividerY, DS.hair, 1);

  // 有效航程（顶栏同源，每帧直读 state，升级后立即同步）
  const rangeKm = effectiveRangeKm(state, rocketId);
  drawText(ctx, '有效航程', x + 18, dividerY + 28, {
    size: 21, weight: 600, color: DS.muted, baseline: 'middle',
  });
  const rangeText = fmtKm(rangeKm);
  const rangeW = measureText(ctx, rangeText, 54, 900, true);
  drawText(ctx, rangeText, x + 18, dividerY + 74, {
    size: 54, weight: 900, color: DS.ice, baseline: 'middle', mono: true,
  });
  drawText(ctx, 'KM', x + 18 + rangeW + 10, dividerY + 82, {
    size: 27, weight: 800, color: DS.cyan, baseline: 'middle',
  });

  // 下一个里程碑目标
  const milestone = nextUnclaimedMilestone(state.flags.claimedMilestones ?? []);
  drawText(ctx, '下一个里程碑目标', x + 18, dividerY + 118, {
    size: 21, weight: 600, color: DS.muted, baseline: 'middle',
  });
  drawText(ctx, `${fmtKm(milestone.km)} KM · ${milestone.title}`, x + 18, dividerY + 150, {
    size: 24, weight: 700, color: DS.cyanSoft, baseline: 'middle', maxWidth: w - 36, minSize: 15,
  });
  const ratio = milestone.km > 0 ? clamp(rangeKm / milestone.km, 0, 1) : 0;
  const barY = dividerY + 176;
  drawRoundRect(ctx, x + 18, barY, w - 36, 4, { radius: 2, fill: 'rgba(130,185,225,0.16)' });
  if (ratio > 0.002) drawRoundRect(ctx, x + 18, barY, Math.max(4, (w - 36) * ratio), 4, { radius: 2, fill: DS.cyan });
  drawText(ctx, `${Math.round(ratio * 100)}%`, x + w - 18, barY + 18, {
    size: 17, weight: 700, color: DS.dim, align: 'right', baseline: 'middle',
  });
}

/** 细钢架发射塔（1px 极细线）。 */
function drawLaunchTower(ctx: Ctx, x: number, top: number, h: number): void {
  const w = 26;
  const color = 'rgba(41,199,232,0.32)';
  drawLine(ctx, x, top, x, top + h, color, 1);
  drawLine(ctx, x + w, top, x + w, top + h, color, 1);
  const seg = 4;
  for (let i = 0; i < seg; i++) {
    const y0 = top + (h * i) / seg;
    const y1 = top + (h * (i + 1)) / seg;
    drawLine(ctx, x, y0, x + w, y0, color, 1);
    drawLine(ctx, x, y0, x + w, y1, color, 1);
  }
  drawLine(ctx, x, top + h, x + w, top + h, color, 1);
}

/** 单个部件工程卡（宽行卡：线框图标 + 名称 + 阶位 + 航程增量 + 升级/研发）。 */
function drawPartCard(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, h: number, rocketId: RocketId, idx: number): void {
  const sim = host.sim;
  const def = ROCKETS[rocketId];
  const part = def.parts[idx];
  const st = sim.partStatus(rocketId, idx);
  const level = st.level;
  const maxed = level >= st.maxLevel;
  const curKm = partRangeKm(rocketId, idx, level);
  const nextKm = partRangeKm(rocketId, idx, Math.min(st.maxLevel, level + 1)) - curKm;
  const id = `hangar:part:${rocketId}:${idx}`;
  const pressed = host.pressedId === id;
  const oy = pressed ? 1 : 0;

  drawRoundRect(ctx, x, y + oy, w, h, {
    radius: R.md,
    fill: pressed ? DS.cardPressed : DS.card,
    stroke: DS.stroke,
    lw: 1,
  });

  // 线框图标
  const ib = Math.min(116, h - 32);
  const ix = x + 16;
  const iy = y + 16 + oy;
  drawRoundRect(ctx, ix, iy, ib, ib, {
    radius: R.sm,
    fill: 'rgba(6,14,24,0.75)',
    stroke: DS.strokeStrong,
    lw: 1,
  });
  drawPartBlueprint(ctx, ix + ib / 2, iy + ib / 2, Math.round(ib * 0.74), part.id);

  // 部件名 + MK 阶位徽章
  const tx = ix + ib + 20;
  const nameSize = 32;
  drawText(ctx, part.name, tx, y + 52 + oy, {
    size: nameSize, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: 260, minSize: 20,
  });
  const nameW = measureText(ctx, part.name, nameSize, 800, false);
  const bw = 74;
  const bh = 36;
  const bx = tx + nameW + 16;
  drawRoundRect(ctx, bx, y + 34 + oy, bw, bh, {
    radius: R.xs,
    fill: 'rgba(41,199,232,0.10)',
    stroke: DS.cyan,
    lw: 1,
  });
  drawText(ctx, partTierLabel(level), bx + bw / 2, y + 34 + bh / 2 + 1 + oy, {
    size: 22, weight: 800, color: DS.cyan, align: 'center', baseline: 'middle',
  });
  drawText(ctx, PHYSICS_SHORT[part.physics] ?? '', tx, y + 88 + oy, {
    size: 20, weight: 600, color: DS.dim, baseline: 'middle',
  });
  drawText(ctx, `等级 ${level}/${st.maxLevel}`, tx, y + 122 + oy, {
    size: 22, weight: 600, color: DS.muted, baseline: 'middle',
  });

  // 下一级增量 + 当前累计
  drawText(ctx, '下一级', tx, y + 160 + oy, {
    size: 19, weight: 600, color: DS.dim, baseline: 'middle',
  });
  drawText(ctx, `+${fmtKm(nextKm)} KM`, tx + 80, y + 158 + oy, {
    size: 32, weight: 800, color: DS.cyan, baseline: 'middle', mono: true,
  });
  drawText(ctx, `累计 +${fmtKm(curKm)} KM`, tx, y + 202 + oy, {
    size: 23, weight: 700, color: DS.iceSoft, baseline: 'middle', mono: true,
  });

  // ---- 右侧按钮组 ----
  const btnW = 216;
  const btnH = 60;
  const btnX = x + w - 16 - btnW;
  const upId = `hangar:part-up:${rocketId}:${idx}`;
  const upPressed = host.pressedId === upId;
  const canUp = !maxed && st.canUpgrade;
  const upY = y + 54 + oy;
  flatButton(ctx, btnX, upY, btnW, btnH, maxed ? 'MAX' : `升级 ${priceText({ cash: st.cost })}`, canUp, upPressed, 25);
  ui.hit(upId, btnX, upY, btnW, btnH, () => {
    if (maxed) {
      host.sfx('error');
      host.toast(`${part.name} 已达最高等级`, DS.amber);
      return;
    }
    if (!st.canUpgrade) {
      host.sfx('error');
      host.toast(st.reason ?? '资金不足', DS.amber);
      return;
    }
    const res = sim.upgradeRocketPart(rocketId, idx);
    if (res.ok) {
      host.sfx('upgrade');
      host.haptic('medium');
      host.toast(`${part.name} 升至 Lv.${level + 1} · 航程 +${fmtKm(nextKm)} KM`, DS.green);
      host.saveSoon();
    } else {
      host.sfx('error');
      host.toast(res.reason ?? '暂时无法升级', DS.amber);
    }
  }, 'primary');

  // 研发（排队 30 秒，消耗科研点）
  const sciCost = Math.max(1, Math.ceil(st.cost * 0.5));
  const queue = sim.researchQueueStatus();
  const rdId = `hangar:part-rd:${rocketId}:${idx}`;
  const rdPressed = host.pressedId === rdId;
  const canResearch = host.state.rockets[rocketId].unlocked && !maxed && host.state.science >= sciCost && queue.free > 0;
  const rdY = y + 126 + oy;
  flatGhostButton(ctx, btnX, rdY, btnW, btnH, '研发', canResearch, rdPressed, 24, `科研 ${formatCompact(sciCost)}`);
  ui.hit(rdId, btnX, rdY, btnW, btnH, () => {
    const res = sim.enqueuePartResearch(rocketId, idx);
    if (res.ok) {
      host.sfx('upgrade');
      host.toast(res.message ?? '已排入研发队列', DS.cyan);
      host.saveSoon();
    } else {
      host.sfx('error');
      host.toast(res.reason ?? '暂时无法排入研发队列', DS.amber);
    }
  }, 'secondary');
}

/** 火箭部件页整页。 */
function drawPartsPage(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, avail: number): number {
  const rocketId = host.state.activeRocket;
  const headH = drawRocketChips(ctx, ui, host, x, y, w, rocketId);
  const colY = y + headH + 6;
  const bodyH = Math.max(600, avail - headH - 14);
  const rowH = clamp((bodyH - PART_GAP * 3) / 4, 260, 340);
  const colH = rowH * 4 + PART_GAP * 3;

  drawRocketSide(ctx, host, x, colY, SIDE_W, colH, rocketId);

  const rightX = x + SIDE_W + COL_GAP;
  const rightW = w - SIDE_W - COL_GAP;
  const def = ROCKETS[rocketId];
  for (let i = 0; i < def.parts.length; i++) {
    const cy = colY + i * (rowH + PART_GAP);
    drawPartCard(ctx, ui, host, rightX, cy, rightW, rowH, rocketId, i);
  }
  return headH + 6 + colH;
}

// ---------------------------------------------------------------------------
// 基础设施页
// ---------------------------------------------------------------------------

/** 分组选择 chips（通用 / 工厂 / 发射 / 货运 / 回收）。 */
function drawBranchChips(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number): number {
  const chipH = 56;
  const gap = 8;
  const chipW = (w - gap * (TECH_BRANCH_ORDER.length - 1)) / TECH_BRANCH_ORDER.length;
  for (let i = 0; i < TECH_BRANCH_ORDER.length; i++) {
    const b = TECH_BRANCH_ORDER[i];
    const meta = TECH_BRANCH_META[b];
    const on = infraBranch === b;
    const cx = x + i * (chipW + gap);
    const pressed = host.pressedId === `hangar:branch:${b}`;
    drawRoundRect(ctx, cx, y + (pressed ? 1 : 0), chipW, chipH, {
      radius: R.sm,
      fill: on ? 'rgba(41,199,232,0.12)' : DS.card,
      stroke: on ? DS.cyan : DS.stroke,
      lw: 1,
    });
    drawIcon(ctx, branchIcon(b), cx + chipW / 2, y + 20 + (pressed ? 1 : 0), 22, on ? DS.cyan : DS.muted, 2.0);
    drawText(ctx, meta.name, cx + chipW / 2, y + chipH - 13 + (pressed ? 1 : 0), {
      size: 22, weight: on ? 800 : 700, color: on ? DS.cyan : DS.iceSoft, align: 'center', baseline: 'middle',
    });
    ui.hit(`hangar:branch:${b}`, cx, y, chipW, chipH, () => {
      infraBranch = b;
      host.sfx('click');
    }, 'chip');
  }
  return chipH + 8;
}

/** 单个科技节点卡。 */
function drawTechCard(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, h: number, techId: string): void {
  const sim = host.sim;
  const list = getTechsByBranch(infraBranch);
  const def = list.find((t) => t.id === techId);
  if (!def) return;
  const st = sim.techResearchStatus(def.id);
  const owned = st.owned;
  const meta = TECH_BRANCH_META[def.branch];
  const id = `hangar:tech:${def.id}`;
  const pressed = host.pressedId === id;
  const oy = pressed ? 1 : 0;

  drawRoundRect(ctx, x, y + oy, w, h, {
    radius: R.md,
    fill: pressed ? DS.cardPressed : DS.card,
    stroke: owned ? 'rgba(23,201,131,0.42)' : DS.stroke,
    lw: 1,
  });

  // 图标框
  const ib = 64;
  drawRoundRect(ctx, x + 14, y + 16 + oy, ib, ib, {
    radius: R.sm,
    fill: 'rgba(6,14,24,0.75)',
    stroke: DS.strokeStrong,
    lw: 1,
  });
  drawIcon(ctx, branchIcon(def.branch), x + 14 + ib / 2, y + 16 + ib / 2 + oy, 32, meta.color, 2.0);

  // 名称 + tier 徽章
  const nameSize = 27;
  drawText(ctx, def.name, x + 92, y + 34 + oy, {
    size: nameSize, weight: 800, color: DS.ice, baseline: 'middle', maxWidth: w - 92 - 250, minSize: 17,
  });
  const nameW = measureText(ctx, def.name, nameSize, 800, false);
  const tbW = 52;
  const tbH = 28;
  const tbX = x + 92 + nameW + 12;
  drawRoundRect(ctx, tbX, y + 20 + oy, tbW, tbH, {
    radius: R.xs,
    fill: 'rgba(6,14,24,0.75)',
    stroke: meta.color,
    lw: 1,
  });
  drawText(ctx, `T${def.tier}`, tbX + tbW / 2, y + 20 + tbH / 2 + 1 + oy, {
    size: 19, weight: 800, color: meta.color, align: 'center', baseline: 'middle',
  });

  // 效果 + 前置条件提示
  drawText(ctx, def.effectText, x + 92, y + 68 + oy, {
    size: 19, weight: 600, color: DS.iceSoft, baseline: 'middle', maxWidth: w - 92 - 210, minSize: 13,
  });
  if (!owned && !st.canResearch && st.reason) {
    drawText(ctx, st.reason, x + 92, y + 96 + oy, {
      size: 17, weight: 600, color: DS.amber, baseline: 'middle', maxWidth: w - 92 - 210, minSize: 12,
    });
  }

  // 成本 + 研发按钮
  const btnW = 156;
  const btnH = 52;
  const btnX = x + w - btnW - 14;
  const btnY = y + h - btnH - 16 + oy;
  if (owned) {
    drawRoundRect(ctx, btnX, btnY, btnW, btnH, {
      radius: R.md,
      fill: 'rgba(23,201,131,0.12)',
      stroke: DS.green,
      lw: 1,
    });
    drawText(ctx, '已研发', btnX + btnW / 2, btnY + btnH / 2 + 1, {
      size: 24, weight: 800, color: DS.green, align: 'center', baseline: 'middle',
    });
  } else {
    flatButton(ctx, btnX, btnY, btnW, btnH, '研发', st.canResearch, pressed, 24);
  }
  drawText(ctx, priceText({ cash: def.costCash, science: def.costScience }), btnX + btnW, y + 34 + oy, {
    size: 20, weight: 700, color: DS.muted, align: 'right', baseline: 'middle', maxWidth: w - 24 - 180, minSize: 13,
  });

  if (!owned) {
    ui.hit(id, btnX, btnY, btnW, btnH, () => {
      const res = sim.researchTech(def.id);
      if (res.ok) {
        host.sfx('upgrade');
        host.haptic('medium');
        host.toast(res.message ?? `${def.name} 研发完成`, DS.green);
        host.saveSoon();
      } else {
        host.sfx('error');
        host.toast(res.reason ?? '暂时无法研发', DS.amber);
      }
    }, 'primary');
  }
}

/** 基础设施页整页。 */
function drawInfraPage(ctx: Ctx, ui: Ui, host: UiHost, x: number, y: number, w: number, avail: number): number {
  const meta = TECH_BRANCH_META[infraBranch];
  const headH = drawBranchChips(ctx, ui, host, x, y, w);
  drawText(ctx, `${meta.name} · ${meta.subtitle}`, x, y + headH + 14, {
    size: 21, weight: 700, color: DS.muted, baseline: 'middle',
  });
  const listTop = y + headH + 34;
  const list = getTechsByBranch(infraBranch);
  const cardH = clamp(Math.floor((avail - headH - 40) / Math.max(1, list.length + 1)), TECH_CARD_H_MIN, TECH_CARD_H_MAX);
  // 科技树连线：先画连线（随后被卡片填充遮住卡片内段，只留跨卡间隙的树干线）
  const linkX = x + 46;
  for (let i = 1; i < list.length; i++) {
    const y0 = listTop + (i - 1) * (cardH + TECH_CARD_GAP) + 16 + 32;
    const y1 = listTop + i * (cardH + TECH_CARD_GAP) + 16 + 32;
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(41,199,232,0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(linkX, y0);
    ctx.lineTo(linkX, y1);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(linkX, y1, 3.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(41,199,232,0.45)';
    ctx.stroke();
  }
  for (let i = 0; i < list.length; i++) {
    const cy = listTop + i * (cardH + TECH_CARD_GAP);
    drawTechCard(ctx, ui, host, x, cy, w, cardH, list[i].id);
  }
  return headH + 34 + list.length * (cardH + TECH_CARD_GAP);
}

// ---------------------------------------------------------------------------
// 页面入口
// ---------------------------------------------------------------------------

/**
 * 研发页（R2）：研发队列槽 + 双页签（火箭部件 / 基础设施）。
 * 页面内容整体可滚动，所有数值每帧直读 state，升级后顶栏航程立即同步。
 */
export function renderHangar(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const contentW = W - M * 2;

  drawBlueprintGrid(ctx, W, clipTop, clipBottom, scrollY);

  let y = clipTop + 22;
  drawHead(ctx, host, M, y, W);
  y += HEAD_H;

  drawQueueBar(ctx, ui, host, M, y, contentW);
  y += QUEUE_H + 10;

  const raw = host.subOf('hangar');
  const sub: 'rockets' | 'tech' = raw === 'tech' ? 'tech' : 'rockets';
  drawMainTabs(ctx, ui, host, M, y, contentW, sub);
  y += TAB_H + 12;

  const listTop = y;
  const avail = Math.max(600, clipBottom - listTop);
  ui.clipTop = listTop - 6;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 6, W, clipBottom - listTop + 6);
  ctx.clip();
  const cy = listTop - scrollY;
  const contentH = sub === 'tech'
    ? drawInfraPage(ctx, ui, host, M, cy, contentW, avail)
    : drawPartsPage(ctx, ui, host, M, cy, contentW, avail);
  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;

  // 溢出量 = 内容真实底边（未减 scrollY） - 可视区底边；一屏装下即为 0。
  return Math.max(0, listTop + contentH - clipBottom);
}
