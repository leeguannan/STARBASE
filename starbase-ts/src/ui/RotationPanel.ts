/**
 * R4 · 常驻轮换面板（渲染层 + 命中区）。
 *
 * 面板包含 5 个区块：
 * ① 每日签到 · 7 日循环
 * ② 累计进度 · 28 天档位（4 档，含 1 天宽限）
 * ③ 每周增益窗口
 * ④ 今日发射窗口（每日天气）
 * ⑤ 现金竞速 · 30 分钟（本地模拟对手，零联网）
 *
 * 约定
 * - 纯渲染：所有状态一律来自 `host.sim.rotationStatus(now)`，本文件不自行推导业务逻辑。
 * - 命中区：统一 `rot:` 前缀，通过 `host.hits.push({ id, x, y, w, h, onClick })` 注册。
 * - 视觉：`src/ui/design.ts` 为唯一真源（午夜蓝黑底 / 1px 细描边 / 6–10px 微圆角 /
 *   扁平翡翠绿主按钮 / 科技青高亮），禁止大圆角药丸、渐变、厚重阴影。
 */
import { WEATHERS } from '../config/v3';
import {
  ROTATION_CUMULATIVE_DAYS,
  ROTATION_GRACE_DAYS,
  ROTATION_RACE_DURATION_SEC,
  ROTATION_SIGNIN_CYCLE_DAYS,
  ROTATION_SIGNIN_REWARDS,
} from '../config/rotation';
import type { WeatherId } from '../core/types';
import type { RotationStatusView } from '../core/rotation';
import {
  clamp,
  drawLine,
  drawRoundRect,
  drawText,
  fitText,
  hexA,
  wrapText,
  type Ctx,
} from '../render/CanvasKit';
import { drawIcon } from './Icons';
import { DS, R } from './design';
import { compact, type UiHost } from './UIKit';
import { money } from './Widgets';

/** 卡片内边距。 */
const PAD = 14;
/** 区块之间的间距。 */
const BLOCK_GAP = 10;
/** 签到格子之间的间距。 */
const CELL_GAP = 6;
/** 区块标题行高度。 */
const HEAD_H = 34;

/** 竞速对手名（本地模拟委托人，按日序号确定性选取，零联网）。 */
const RIVAL_NAMES = ['北屿', '南岬', '青栎', '铜环', '雨燕', '瓦拉', '赫利俄'];

/** 奖励结构（与 config/rotation 的 RotationReward 同形）。 */
interface RewardLike {
  cash: number;
  science: number;
  rep: number;
  trainingPoints?: number;
}

/** 把奖励折算成一行可读文本。 */
function rewardText(r: RewardLike): string {
  const parts: string[] = [];
  if (r.cash > 0) parts.push(`¥${compact(r.cash)}`);
  if (r.science > 0) parts.push(`科研 ${compact(r.science)}`);
  if (r.rep > 0) parts.push(`声誉 ${compact(r.rep)}`);
  if (r.trainingPoints && r.trainingPoints > 0) parts.push(`培训 ${r.trainingPoints}`);
  return parts.join(' · ') || '无额外奖励';
}

/** 毫秒 → `Xh Ym`。 */
function hmText(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  return `${h}h ${m}m`;
}

/** 百分比修饰符 → 带符号文本。 */
function pctText(v: number): string {
  if (!Number.isFinite(v) || v === 0) return '0%';
  const p = Math.round(Math.abs(v) * 100);
  return `${v > 0 ? '+' : '-'}${p}%`;
}

/** 扁平翡翠绿主按钮（无渐变、无发光、微圆角）。 */
function primaryButton(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  pressed: boolean,
  size = 26,
): void {
  const oy = pressed ? 1 : 0;
  drawRoundRect(ctx, x, y + oy, w, h, {
    radius: R.md,
    fill: pressed ? DS.greenPressed : DS.green,
  });
  drawText(ctx, label, x + w / 2, y + h / 2 + 1 + oy, {
    size,
    weight: 900,
    color: DS.greenInk,
    align: 'center',
    baseline: 'middle',
    maxWidth: w - 20,
    minSize: 17,
  });
}

/** 描边禁用态按钮（1px 细描边 + 暗色文字）。 */
function ghostButton(ctx: Ctx, x: number, y: number, w: number, h: number, label: string, size = 24): void {
  drawRoundRect(ctx, x, y, w, h, {
    radius: R.md,
    fill: 'rgba(11, 20, 32, 0.72)',
    stroke: DS.stroke,
    lw: 1,
  });
  drawText(ctx, label, x + w / 2, y + h / 2 + 1, {
    size,
    weight: 700,
    color: DS.dim,
    align: 'center',
    baseline: 'middle',
    maxWidth: w - 20,
    minSize: 16,
  });
}

/** 区块底板（1px 细描边 + 顶部极淡高光线）。 */
function card(ctx: Ctx, x: number, y: number, w: number, h: number, accent: string): void {
  drawRoundRect(ctx, x, y, w, h, {
    radius: R.md,
    fill: DS.card,
    stroke: DS.stroke,
    lw: 1,
  });
  drawLine(ctx, x + R.md, y + 1, x + w - R.md, y + 1, hexA(accent, 0.14), 1);
}

/** 区块标题行：左侧强调竖条 + 标题，右侧副标。 */
function header(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  title: string,
  right: string,
  accent: string,
): number {
  drawRoundRect(ctx, x + PAD, y + 7, 3, 20, { radius: 1.5, fill: accent });
  drawText(ctx, title, x + PAD + 12, y + 17, {
    size: 25,
    weight: 800,
    color: DS.ice,
    baseline: 'middle',
    maxWidth: w - PAD * 2 - 150,
    minSize: 17,
  });
  drawText(ctx, right, x + w - PAD, y + 17, {
    size: 18,
    weight: 600,
    color: DS.muted,
    align: 'right',
    baseline: 'middle',
    maxWidth: w * 0.46,
    minSize: 13,
  });
  return y + HEAD_H;
}

/** 注册命中区（自动裁剪到面板矩形内）。 */
function pushHit(
  host: UiHost,
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  onClick: () => void,
  top: number,
  bottom: number,
  kind = 'button',
): void {
  const y1 = Math.max(y, top);
  const y2 = Math.min(y + h, bottom);
  if (y2 - y1 < 12) return;
  host.hits.push({ id, x, y: y1, w, h: y2 - y1, onClick, kind });
}

// ---------------------------------------------------------------------------
// ① 每日签到 · 7 日循环
// ---------------------------------------------------------------------------

function drawSignInBlock(
  ctx: Ctx,
  host: UiHost,
  x: number,
  y: number,
  w: number,
  st: RotationStatusView,
  top: number,
  bottom: number,
): number {
  const s = st.signIn;
  const innerW = w - PAD * 2;
  const cellW = (innerW - CELL_GAP * 6) / 7;
  const cellH = 92;
  const btnH = 48;
  const blockH = PAD + HEAD_H + 10 + cellH + 12 + btnH + PAD;

  card(ctx, x, y, w, blockH, DS.cyan);
  const hy = header(ctx, x, y + PAD, w, '每日签到 · 7 日循环', '连续签到奖励永久生效', DS.cyan);

  // 今日所在格：可签 → 今日格 = cycleDay；已签 → 今日格 = cycleDay - 1。
  const todayIndex = s.canClaim ? s.cycleDay : (s.cycleDay - 1 + ROTATION_SIGNIN_CYCLE_DAYS) % ROTATION_SIGNIN_CYCLE_DAYS;

  const cellsTop = hy + 10;
  for (let i = 0; i < ROTATION_SIGNIN_CYCLE_DAYS; i += 1) {
    const reward = ROTATION_SIGNIN_REWARDS[i];
    const bx = x + PAD + i * (cellW + CELL_GAP);
    const claimed = i < todayIndex || (i === todayIndex && !s.canClaim);
    const isToday = i === todayIndex;
    const future = !claimed && !isToday;

    drawRoundRect(ctx, bx, cellsTop, cellW, cellH, {
      radius: R.sm,
      fill: future ? 'rgba(8, 14, 24, 0.55)' : claimed ? hexA(DS.green, 0.07) : hexA(DS.cyan, 0.09),
      stroke: future ? DS.hair : claimed ? hexA(DS.green, 0.55) : hexA(DS.cyan, 0.62),
      lw: 1,
      dash: future ? [3, 3] : undefined,
    });

    drawText(ctx, `第${i + 1}天`, bx + cellW / 2, cellsTop + 17, {
      size: 17,
      weight: 700,
      color: future ? DS.dim : claimed ? DS.iceSoft : DS.ice,
      align: 'center',
      baseline: 'middle',
      maxWidth: cellW - 10,
      minSize: 12,
    });

    drawText(ctx, money(reward.cash), bx + cellW / 2, cellsTop + 41, {
      size: 20,
      weight: 800,
      color: future ? DS.dim : claimed ? DS.green : DS.cyan,
      align: 'center',
      baseline: 'middle',
      maxWidth: cellW - 8,
      minSize: 13,
    });

    drawText(ctx, `科研 ${compact(reward.science)}`, bx + cellW / 2, cellsTop + 62, {
      size: 15,
      weight: 600,
      color: future ? DS.dim : DS.muted,
      align: 'center',
      baseline: 'middle',
      maxWidth: cellW - 8,
      minSize: 11,
    });

    if (claimed) {
      drawIcon(ctx, 'check', bx + cellW - 13, cellsTop + 16, 15, DS.green, 2.4);
    } else if (isToday) {
      drawText(ctx, '今日', bx + cellW - 6, cellsTop + 16, {
        size: 15,
        weight: 800,
        color: DS.cyan,
        align: 'right',
        baseline: 'middle',
      });
    }
  }

  // 领取按钮 + 连续/累计统计
  const by = cellsTop + cellH + 12;
  const btnW = Math.min(240, innerW * 0.46);
  if (s.canClaim) {
    const pressed = host.pressedId === 'rot:signin';
    primaryButton(ctx, x + PAD, by, btnW, btnH, '领取签到', pressed, 26);
    pushHit(
      host,
      'rot:signin',
      x + PAD,
      by,
      btnW,
      btnH,
      () => {
        const res = host.sim.claimDailySignIn();
        if (!res.ok) {
          host.toast(res.reason ?? '操作失败', DS.amber);
          host.sfx('error');
          return;
        }
        host.sfx('upgrade');
        host.haptic('medium');
        host.saveSoon();
      },
      top,
      bottom,
      'primary',
    );
  } else {
    ghostButton(ctx, x + PAD, by, btnW, btnH, '今日已领取', 24);
  }

  drawText(ctx, `连续 ${s.streak} 天 · 累计 ${s.totalDays} 天`, x + w - PAD, by + btnH / 2, {
    size: 19,
    weight: 700,
    color: DS.iceSoft,
    align: 'right',
    baseline: 'middle',
    maxWidth: innerW - btnW - 16,
    minSize: 14,
  });

  return y + blockH;
}

// ---------------------------------------------------------------------------
// ② 累计进度 · 28 天档位
// ---------------------------------------------------------------------------

function drawCumulativeBlock(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  st: RotationStatusView,
): number {
  const s = st.signIn;
  const tierTotal = ROTATION_CUMULATIVE_DAYS / ROTATION_SIGNIN_CYCLE_DAYS;
  const tier = Math.min(tierTotal, Math.floor(s.cumulativeProgress / ROTATION_SIGNIN_CYCLE_DAYS));
  const ratio = clamp(s.cumulativeProgress / ROTATION_CUMULATIVE_DAYS, 0, 1);
  const hasNext = s.nextCumulative !== null;
  const remain = hasNext ? Math.max(0, s.nextCumulativeDays - s.cumulativeProgress) : 0;
  const grace = s.inGrace;

  const blockH = PAD + HEAD_H + 8 + 26 + 8 + 10 + 10 + 26 + (grace ? 6 + 24 : 0) + PAD;
  card(ctx, x, y, w, blockH, DS.green);
  const hy = header(ctx, x, y + PAD, w, '累计进度 · 28 天档位', '连续记录累计', DS.green);

  // 档位 + 下一档提示
  drawText(ctx, `档位 ${tier} / ${tierTotal}`, x + PAD, hy + 9, {
    size: 24,
    weight: 800,
    color: DS.cyan,
    baseline: 'middle',
  });
  drawText(
    ctx,
    hasNext ? `再 ${remain} 天领取下一档` : '全部档位已领取',
    x + w - PAD,
    hy + 9,
    {
      size: 20,
      weight: 700,
      color: hasNext ? DS.iceSoft : DS.green,
      align: 'right',
      baseline: 'middle',
      maxWidth: w * 0.5,
      minSize: 14,
    },
  );

  // 进度条（1px 描边 + 7/14/21 刻度）
  const barY = hy + 26 + 8;
  const barW = w - PAD * 2;
  drawRoundRect(ctx, x + PAD, barY, barW, 10, {
    radius: 3,
    fill: 'rgba(8, 18, 32, 0.9)',
    stroke: DS.hair,
    lw: 1,
  });
  if (ratio > 0.001) {
    drawRoundRect(ctx, x + PAD, barY, Math.max(4, barW * ratio), 10, {
      radius: 3,
      fill: hexA(DS.green, 0.85),
    });
  }
  for (let t = 1; t < tierTotal; t += 1) {
    const tx = x + PAD + (barW * (t * ROTATION_SIGNIN_CYCLE_DAYS)) / ROTATION_CUMULATIVE_DAYS;
    drawLine(ctx, tx, barY + 1, tx, barY + 9, DS.strokeStrong, 1);
  }
  drawText(ctx, `${s.cumulativeProgress} / ${ROTATION_CUMULATIVE_DAYS} 天`, x + PAD, barY + 10 + 15, {
    size: 16,
    weight: 600,
    color: DS.muted,
    baseline: 'middle',
  });

  // 下一档奖励
  const rewardY = barY + 10 + 10 + 8;
  const nextText = hasNext
    ? `下一档（第 ${tier + 1} 档 · ${s.nextCumulativeDays} 天）· ${rewardText(s.nextCumulative as RewardLike)}`
    : '28 天四档奖励全部到手 · 连续记录继续累积新周期';
  drawText(ctx, nextText, x + PAD, rewardY + 13, {
    size: 19,
    weight: 700,
    color: DS.iceSoft,
    baseline: 'middle',
    maxWidth: barW,
    minSize: 14,
  });

  // 宽限提示
  if (grace) {
    const gy = rewardY + 26 + 6;
    drawIcon(ctx, 'warning', x + PAD + 9, gy + 12, 18, DS.amber, 2.2);
    drawText(ctx, `宽限 ${ROTATION_GRACE_DAYS} 天 · 断签后仍可补签`, x + PAD + 22, gy + 12, {
      size: 17,
      weight: 700,
      color: DS.amber,
      baseline: 'middle',
      maxWidth: barW - 26,
      minSize: 13,
    });
  }

  return y + blockH;
}

// ---------------------------------------------------------------------------
// ③ 每周增益窗口
// ---------------------------------------------------------------------------

function drawBoostBlock(ctx: Ctx, x: number, y: number, w: number, st: RotationStatusView, now: number): number {
  const innerW = w - PAD * 2;
  const blockH = PAD + HEAD_H + 8 + 26 + 4 + 26 + 4 + 26 + PAD;
  card(ctx, x, y, w, blockH, DS.cyan);
  const hy = header(ctx, x, y + PAD, w, '每周增益窗口', '周期前段自动开启', DS.cyan);

  const windowOn = st.boostWindowActive;
  const boostOn = st.boostActive;

  // 状态行：窗口 / 增益
  drawText(ctx, `窗口 · ${windowOn ? '已开启' : '未开启'}`, x + PAD, hy + 9, {
    size: 20,
    weight: 700,
    color: windowOn ? DS.green : DS.muted,
    baseline: 'middle',
  });
  drawText(ctx, `增益 · ${boostOn ? '生效中' : '未生效'}`, x + w - PAD, hy + 9, {
    size: 20,
    weight: 700,
    color: boostOn ? DS.green : DS.muted,
    align: 'right',
    baseline: 'middle',
    maxWidth: innerW * 0.5,
    minSize: 14,
  });

  // 剩余时间
  const remainMs = boostOn ? st.boostUntil - now : 0;
  drawText(ctx, boostOn ? `剩余 ${hmText(remainMs)}` : '增益未生效 · 签到落入窗口即可激活', x + PAD, hy + 9 + 30, {
    size: 19,
    weight: 700,
    color: boostOn ? DS.iceSoft : DS.muted,
    baseline: 'middle',
    maxWidth: innerW,
    minSize: 14,
  });

  // 倍率行
  drawText(ctx, `收益 ×${st.incomeMult.toFixed(2)} · 速度 ×${st.speedMult.toFixed(2)}`, x + PAD, hy + 9 + 60, {
    size: 20,
    weight: 800,
    color: windowOn ? DS.cyan : DS.muted,
    baseline: 'middle',
    maxWidth: innerW,
    minSize: 15,
  });

  return y + blockH;
}

// ---------------------------------------------------------------------------
// ④ 今日发射窗口（每日天气）
// ---------------------------------------------------------------------------

function drawWeatherBlock(ctx: Ctx, x: number, y: number, w: number, st: RotationStatusView): number {
  const innerW = w - PAD * 2;
  const tileGap = 8;
  const tileW = (innerW - tileGap * 2) / 3;
  const tileH = 56;
  const blockH = PAD + HEAD_H + 8 + 28 + 6 + 26 + 10 + tileH + PAD;
  card(ctx, x, y, w, blockH, DS.cyan);
  const hy = header(ctx, x, y + PAD, w, '今日发射窗口', '本地日切 · 每日一换', DS.cyan);

  const rawId = st.weatherId || st.signIn.weatherId;
  const wid = (WEATHERS[rawId as WeatherId] ? rawId : 'clear') as WeatherId;
  const def = WEATHERS[wid];

  // 天气名称（rotationStatus 提供的 weatherLabel）
  const head = fitText(ctx, st.weatherLabel || def.name, innerW, 24, 800, false, 17);
  drawText(ctx, head.text, x + PAD, hy + 14, {
    size: head.size,
    weight: 800,
    color: DS.ice,
    baseline: 'middle',
    maxWidth: innerW,
    minSize: 17,
  });

  // 天气说明（v3 配置里的真实描述）
  const descLines = wrapText(ctx, def.desc, innerW, 18, 600, 1, false);
  drawText(ctx, descLines[0] ?? '', x + PAD, hy + 14 + 22, {
    size: 18,
    weight: 600,
    color: DS.muted,
    baseline: 'middle',
    maxWidth: innerW,
    minSize: 13,
  });

  // 三个小指标：可靠性 / 整备 / 载重
  const metrics: Array<{ label: string; text: string; color: string }> = [
    {
      label: '可靠性',
      text: pctText(def.successMod),
      color: def.successMod > 0 ? DS.green : def.successMod < 0 ? DS.red : DS.muted,
    },
    {
      label: '整备',
      text: pctText(def.prepMod),
      color: def.prepMod < 0 ? DS.green : def.prepMod > 0 ? DS.red : DS.muted,
    },
    {
      label: '载重',
      text: def.payloadMult > 1 ? `+${Math.round((def.payloadMult - 1) * 100)}%` : '0%',
      color: def.payloadMult > 1 ? DS.green : DS.muted,
    },
  ];

  const ty = hy + 14 + 22 + 12 + 10;
  metrics.forEach((m, i) => {
    const bx = x + PAD + i * (tileW + tileGap);
    drawRoundRect(ctx, bx, ty, tileW, tileH, {
      radius: R.sm,
      fill: 'rgba(9, 18, 30, 0.72)',
      stroke: DS.hair,
      lw: 1,
    });
    drawText(ctx, m.label, bx + tileW / 2, ty + 17, {
      size: 16,
      weight: 600,
      color: DS.muted,
      align: 'center',
      baseline: 'middle',
      maxWidth: tileW - 8,
      minSize: 12,
    });
    drawText(ctx, m.text, bx + tileW / 2, ty + 38, {
      size: 23,
      weight: 800,
      color: m.color,
      align: 'center',
      baseline: 'middle',
      maxWidth: tileW - 8,
      minSize: 15,
    });
  });

  return y + blockH;
}

// ---------------------------------------------------------------------------
// ⑤ 现金竞速 · 30 分钟（本地模拟对手）
// ---------------------------------------------------------------------------

function drawRaceBlock(
  ctx: Ctx,
  host: UiHost,
  x: number,
  y: number,
  w: number,
  st: RotationStatusView,
  now: number,
  top: number,
  bottom: number,
): number {
  const r = st.race;
  const innerW = w - PAD * 2;
  const btnH = 48;
  const hasRace = r.endAt > 0;
  const running = r.running;
  const settled = r.result !== 'none';

  const bodyRows = settled ? 3 : running ? 3 : 2;
  const barH = running ? 10 : 0;
  const blockH = PAD + HEAD_H + 8 + 26 + bodyRows * 26 + (barH ? barH + 12 : 0) + 10 + btnH + PAD;

  card(ctx, x, y, w, blockH, DS.amber);
  const hy = header(ctx, x, y + PAD, w, '现金竞速 · 30 分钟', '本地模拟对手 · 零联网', DS.amber);

  const rival = RIVAL_NAMES[Math.abs(st.dayIndex) % RIVAL_NAMES.length];
  let rowY = hy + 8;

  if (!hasRace) {
    // 未开始
    drawIcon(ctx, 'flame', x + PAD + 9, rowY + 13, 19, DS.amber, 2.2);
    drawText(ctx, `对手：模拟委托人 · ${rival}`, x + PAD + 24, rowY + 13, {
      size: 21,
      weight: 800,
      color: DS.ice,
      baseline: 'middle',
      maxWidth: innerW - 26,
      minSize: 15,
    });
    rowY += 26;
    drawText(ctx, '30 分钟内把现金跑到对手之上即获胜 · 失败无惩罚', x + PAD, rowY + 13, {
      size: 18,
      weight: 600,
      color: DS.muted,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 13,
    });
  } else if (running) {
    // 进行中
    const elapsed = clamp(1 - r.remainingSec / ROTATION_RACE_DURATION_SEC, 0, 1);
    drawRoundRect(ctx, x + PAD, rowY, innerW, 10, {
      radius: 3,
      fill: 'rgba(8, 18, 32, 0.9)',
      stroke: DS.hair,
      lw: 1,
    });
    if (elapsed > 0.001) {
      drawRoundRect(ctx, x + PAD, rowY, Math.max(4, innerW * elapsed), 10, {
        radius: 3,
        fill: hexA(DS.cyan, 0.85),
      });
    }
    rowY += 10 + 12;
    drawText(ctx, `剩余 ${hmText(r.remainingSec * 1000)}`, x + PAD, rowY + 12, {
      size: 18,
      weight: 700,
      color: DS.muted,
      baseline: 'middle',
    });
    drawText(ctx, `进度 ${Math.round(elapsed * 100)}%`, x + w - PAD, rowY + 12, {
      size: 18,
      weight: 700,
      color: DS.muted,
      align: 'right',
      baseline: 'middle',
    });
    rowY += 26;

    const lead = r.delta >= 0;
    drawText(ctx, `你 ${money(r.playerCash)}`, x + PAD, rowY + 13, {
      size: 22,
      weight: 800,
      color: lead ? DS.green : DS.amber,
      baseline: 'middle',
      maxWidth: innerW * 0.55,
      minSize: 15,
    });
    drawText(ctx, `对手 ${money(r.opponentCash)}`, x + w - PAD, rowY + 13, {
      size: 22,
      weight: 800,
      color: lead ? DS.iceSoft : DS.amber,
      align: 'right',
      baseline: 'middle',
      maxWidth: innerW * 0.55,
      minSize: 15,
    });
    rowY += 26;

    drawText(ctx, '离线期间对手也会推进', x + PAD, rowY + 13, {
      size: 18,
      weight: 600,
      color: DS.muted,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 13,
    });
  } else if (settled) {
    // 已结算
    const win = r.result === 'win';
    drawText(ctx, win ? '竞速胜利 · 奖励已入账' : '竞速惜败 · 无惩罚', x + PAD, rowY + 13, {
      size: 22,
      weight: 800,
      color: win ? DS.green : DS.amber,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 16,
    });
    rowY += 26;
    drawText(ctx, `你 ${money(r.playerCash)} · 对手 ${money(r.opponentCash)}`, x + PAD, rowY + 13, {
      size: 19,
      weight: 700,
      color: DS.iceSoft,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 14,
    });
    rowY += 26;
    drawText(ctx, win && r.reward ? `奖励 ${rewardText(r.reward)}` : '本轮无奖励 · 可直接再来一局', x + PAD, rowY + 13, {
      size: 19,
      weight: 700,
      color: win ? DS.green : DS.muted,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 14,
    });
  } else {
    // 已到时、未结算
    drawText(ctx, '本轮已结束 · 结算后发放奖励', x + PAD, rowY + 13, {
      size: 21,
      weight: 800,
      color: DS.ice,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 15,
    });
    rowY += 26;
    drawText(ctx, `你 ${money(r.playerCash)} · 对手 ${money(r.opponentCash)}`, x + PAD, rowY + 13, {
      size: 19,
      weight: 700,
      color: DS.iceSoft,
      baseline: 'middle',
      maxWidth: innerW,
      minSize: 14,
    });
  }

  // 按钮行：最后一行正文画在 rowY + 13（18–22px 字高约 22px），按钮需再让出一整行行距，绝不与正文贴叠。
  const by = rowY + 36;
  const btnW = Math.min(240, innerW * 0.46);

  if (running) {
    ghostButton(ctx, x + PAD, by, btnW, btnH, '竞速进行中', 24);
  } else if (!settled && hasRace) {
    // 时间已到但未结算 → 结算并领取奖励
    const pressed = host.pressedId === 'rot:race-settle';
    primaryButton(ctx, x + PAD, by, btnW, btnH, '领取奖励', pressed, 26);
    pushHit(
      host,
      'rot:race-settle',
      x + PAD,
      by,
      btnW,
      btnH,
      () => {
        const res = host.sim.settleCashRace();
        if (!res.ok) {
          host.toast(res.reason ?? '操作失败', DS.amber);
          host.sfx('error');
          return;
        }
        host.sfx('upgrade');
        host.haptic('medium');
        host.saveSoon();
      },
      top,
      bottom,
      'primary',
    );
  } else {
    // 未开始或已结算 → 开始新一局
    const pressed = host.pressedId === 'rot:race-start';
    primaryButton(ctx, x + PAD, by, btnW, btnH, settled ? '再来一局' : '开始竞速', pressed, 26);
    pushHit(
      host,
      'rot:race-start',
      x + PAD,
      by,
      btnW,
      btnH,
      () => {
        const res = host.sim.startCashRace();
        if (!res.ok) {
          host.toast(res.reason ?? '操作失败', DS.amber);
          host.sfx('error');
          return;
        }
        host.sfx('click');
        host.haptic('medium');
        host.saveSoon();
      },
      top,
      bottom,
      'primary',
    );
  }

  return y + blockH;
}

// ---------------------------------------------------------------------------
// 面板入口
// ---------------------------------------------------------------------------

/**
 * 在 (x, y, w, h) 区域内绘制整个常驻轮换面板，返回实际占用高度。
 *
 * 命中区 id：`rot:signin` / `rot:race-start` / `rot:race-settle`。
 */
export function drawRotationPanel(
  ctx: Ctx,
  host: UiHost,
  x: number,
  y: number,
  w: number,
  h: number,
  now: number,
): number {
  const st = host.sim.rotationStatus(now);
  const top = y;
  const bottom = y + h;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, Math.max(0, w), Math.max(0, h));
  ctx.clip();

  let cy = y;
  cy = drawSignInBlock(ctx, host, x, cy, w, st, top, bottom) + BLOCK_GAP;
  cy = drawCumulativeBlock(ctx, x, cy, w, st) + BLOCK_GAP;
  cy = drawBoostBlock(ctx, x, cy, w, st, now) + BLOCK_GAP;
  cy = drawWeatherBlock(ctx, x, cy, w, st) + BLOCK_GAP;
  cy = drawRaceBlock(ctx, host, x, cy, w, st, now, top, bottom);

  ctx.restore();

  return Math.max(0, cy - y);
}
