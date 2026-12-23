import { DAILY_CHECKIN_REWARDS, ECONOMY_NOTES, INDUSTRY, STAGE_MILESTONE_CHESTS, TESTING_ECONOMY } from '../config/economy';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { COLORS } from '../config/theme';
import { drawText, drawRoundRect, drawLine, hexA, formatCompact } from '../render/CanvasKit';
import { localDateKey } from '../core/GameSimulation';
import { autoLaunchForecast, offlineAutoLaunchActive } from '../core/formulas';
import { drawIcon } from './Icons';
import { drawIconBadge, drawPanel, compact, type Ui, type UiHost } from './UIKit';

export function renderSupplies(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = 1080;
  const sim = host.sim;
  const state = host.state;
  const stats = host.stats;
  const x = 20;
  const w = 1040;
  const listTop = clipTop + 8;
  const listH = clipBottom - listTop;
  ui.clipTop = listTop;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop, W, listH);
  ctx.clip();
  let y = listTop - scrollY;
  const mult = stats.incomeMult * stats.medalBonus;
  const autoForecast = autoLaunchForecast(state, stats);
  const offlineAutoOn = offlineAutoLaunchActive(state);
  const offlineHourly = (stats.stationCashPerMin / 60 + autoForecast.expectedNetCashPerMin * (offlineAutoOn ? 1 : 0)) * 3600 * stats.offlineEfficiency;
  const autoPerHour = offlineAutoOn ? Math.max(0, Math.floor(3600 / autoForecast.cycleSec)) : 0;

  // ============ 测试经济状态横幅 ============
  drawPanel(ctx, x, y, w, 148, { radius: 26, accent: COLORS.amber, stroke: hexA(COLORS.amber, 0.42) });
  drawIconBadge(ctx, x + 64, y + 54, 34, 'boost', COLORS.amber);
  drawText(ctx, TESTING_ECONOMY.enabled ? `测试经济模式 · ×${TESTING_ECONOMY.incomeMultiplier} / ÷${Math.round(1 / TESTING_ECONOMY.costMultiplier)}` : '正式经济 · 长线平衡', x + 110, y + 48, { size: 32, weight: 800, color: COLORS.amberBright, maxWidth: 700, minSize: 25 });
  drawText(ctx, `收入倍率 ×${TESTING_ECONOMY.enabled ? TESTING_ECONOMY.incomeMultiplier : 1} · 成本倍率 ${TESTING_ECONOMY.enabled ? `÷${Math.round(1 / TESTING_ECONOMY.costMultiplier)}` : '×1'} · 正式经济已校准为 21–45 天日常挂机长线 · 每日上线收菜 + 广告翻倍`, x + 110, y + 86, { size: 20, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 15 });
  drawRoundRect(ctx, x + 26, y + 108, w - 52, 24, { radius: 12, fill: 'rgba(9,23,42,0.72)', stroke: '#223D59', lw: 1.2 });
  drawIcon(ctx, 'check', x + 48, y + 120, 20, COLORS.green, 3);  drawText(ctx, '当前为 QA 加速验收经济；正式经济 21–45 天日常挂机长线已由多 seed 蒙特卡洛验证', x + 68, y + 121, { size: 18, weight: 600, color: COLORS.green, maxWidth: w - 112, minSize: 15 });
  y += 162;

  // ============ 离线收益 ============
  const oh = 292;
  drawPanel(ctx, x, y, w, oh, { radius: 28, accent: COLORS.cyan, stroke: hexA(COLORS.cyan, 0.34) });
  drawIconBadge(ctx, x + 66, y + 58, 34, 'offline', COLORS.cyan, { glow: true });
  drawText(ctx, '离线收益结算', x + 114, y + 48, { size: 33, weight: 800, color: COLORS.white });
  drawText(ctx, 'OFFLINE OPERATIONS · 回流时自动按上次保存时间戳结算', x + 114, y + 84, { size: 18, weight: 600, color: COLORS.cyan, mono: true, letterSpacing: 0.6, maxWidth: w - 140, minSize: 15 });
  drawText(ctx, `当前上限 ${stats.offlineCapHours} 小时`, x + w - 28, y + 54, { size: 27, weight: 800, color: COLORS.cyan, align: 'right' });
  // 离线数据卡
  const offCards: Array<{ label: string; value: string; sub: string; color: string }> = [
    { label: '离线结算效率', value: `${Math.round(ECONOMY_NOTES.offlineEfficiency * 100)}%`, sub: '按实际每分钟产值折算', color: COLORS.amber },
    { label: '预计每小时离线收益', value: `+¥${compact(Math.max(0, offlineHourly))}`, sub: autoPerHour > 0 ? `自动发射约 ${autoPerHour} 次 + 轨道站被动` : '自动发射暂停 · 仅轨道站被动', color: COLORS.green },
    { label: '结算上限成长', value: `${stats.offlineCapHours}h / ${INDUSTRY.maxOfflineHours}h`, sub: '科技研发可逐步扩展', color: COLORS.cyan },
  ];
  const ocw = (w - 60 - 24) / 3;
  offCards.forEach((oc, i) => {
    const cx = x + 30 + i * (ocw + 12);
    drawRoundRect(ctx, cx, y + 110, ocw, 104, { radius: 20, fill: 'rgba(8,20,36,0.74)', stroke: hexA(oc.color, 0.28), lw: 1.5 });
    drawText(ctx, oc.label, cx + 18, y + 140, { size: 18, weight: 600, color: COLORS.textSoft });
    drawText(ctx, oc.value, cx + 18, y + 178, { size: 32, weight: 800, color: oc.color, maxWidth: ocw - 36, minSize: 24 });
    drawText(ctx, oc.sub, cx + 18, y + 202, { size: 15, weight: 500, color: COLORS.textMuted, maxWidth: ocw - 36, minSize: 13 });
  });
  drawLine(ctx, x + 30, y + 232, x + w - 30, y + 232, '#223D59', 1.4);
  drawIcon(ctx, 'clock', x + 52, y + 260, 26, COLORS.amber, 2.6);  drawText(ctx, `离线基础 ${ECONOMY_NOTES.baseOfflineCapHours}h → 科技 ${ECONOMY_NOTES.baseOfflineCapHours + 4}h → ${ECONOMY_NOTES.baseOfflineCapHours + 8}h → ${INDUSTRY.maxOfflineHours}h · 按常规自动发射净期望 + 轨道站被动 × 离线效率`, x + 74, y + 262, { size: 19, weight: 600, color: COLORS.textSoft, maxWidth: w - 270, minSize: 15 });
  ui.button({
    id: 'supplies:offline-tech', x: x + w - 158, y: y + 238, w: 132, h: 46,
    label: '去研发', variant: 'secondary', labelSize: 22,
    onClick: () => host.switchTab('hangar', 'tech'),
  });
  y += oh + 14;

  // ============ 每日签到 ============
  const today = localDateKey(Date.now());
  const checkedToday = state.daily.lastCheckinDate === today;
  const nextDay = checkedToday ? Math.min(7, state.daily.streak || 1) : (state.daily.streak % 7) + 1;
  const sh = 362;
  drawPanel(ctx, x, y, w, sh, { radius: 28, accent: COLORS.amber, stroke: hexA(COLORS.amber, 0.34) });
  drawIconBadge(ctx, x + 66, y + 56, 34, 'calendar', COLORS.amber);
  drawText(ctx, '每日签到 · 7 日循环补给', x + 114, y + 46, { size: 32, weight: 800, color: COLORS.white });
  drawText(ctx, `已连续签到 ${state.daily.streak} 天 · 累计 ${state.daily.totalCheckins} 次 · 第 7 天可得最高额科研与资金`, x + 114, y + 82, { size: 20, weight: 600, color: COLORS.textSoft, maxWidth: 660, minSize: 16 });
  ui.button({
    id: 'supplies:checkin',
    x: x + w - 244, y: y + 24, w: 216, h: 70,
    label: checkedToday ? '今日已签到' : '每日签到',
    icon: checkedToday ? 'check' : 'calendar',
    variant: 'primary',
    disabled: checkedToday,
    labelSize: 27,
    onClick: () => {
      const r = sim.checkIn(today);
      if (r.ok) {
        host.sfx('cash');
        host.haptic('medium');
        host.toast(`签到成功（连续 ${state.daily.streak} 天），奖励已入账`, COLORS.amber);
        host.saveSoon();
      } else if (r.reason) host.toast(r.reason, COLORS.amber);
    },
  });
  // 7 天奖励轨道：两行？7 个横排卡片宽度 132 太窄；用 7 个小格宽 134，gap 8 → 7*134+6*8=986 fits within 1000.
  const dw = 134;
  const dgap = 8;
  const dx0 = x + 26;
  const dayBaseY = y + 132;
  for (let d = 1; d <= 7; d++) {
    const rw = DAILY_CHECKIN_REWARDS[d - 1];
    const dx = dx0 + (d - 1) * (dw + dgap);
    const isDone = checkedToday ? d <= state.daily.streak || (state.daily.streak === 7 && d <= 7) : d < nextDay || (state.daily.streak % 7 === 0 ? false : d < ((state.daily.streak % 7) + 1));
    const isNext = !checkedToday && d === nextDay;
    const col = isNext ? COLORS.amber : isDone ? COLORS.green : COLORS.textSoft;
    drawRoundRect(ctx, dx, dayBaseY, dw, 172, {
      radius: 18,
      fill: isNext ? 'rgba(242,184,75,0.12)' : isDone ? 'rgba(60,227,154,0.08)' : 'rgba(8,20,36,0.7)',
      stroke: isNext ? hexA(COLORS.amber, 0.85) : isDone ? hexA(COLORS.green, 0.42) : '#223D59',
      lw: isNext ? 2.4 : 1.5,
    });
    drawText(ctx, `第 ${d} 天`, dx + dw / 2, dayBaseY + 32, { size: 21, weight: 800, color: col, align: 'center' });
    drawIcon(ctx, isDone ? 'check' : d === 7 ? 'chest' : 'cash', dx + dw / 2, dayBaseY + 68, 32, col, 2.6);    drawText(ctx, `+¥${compact(Math.round(rw.cash * mult))}`, dx + dw / 2, dayBaseY + 108, { size: 20, weight: 800, color: isNext || isDone ? COLORS.amberBright : '#A9C0D9', align: 'center', mono: true, maxWidth: dw - 12, minSize: 15 });
    drawText(ctx, `科研 +${compact(Math.round(rw.science * mult))}`, dx + dw / 2, dayBaseY + 134, { size: 17, weight: 600, color: isNext || isDone ? COLORS.cyan : '#8FAAC4', align: 'center', maxWidth: dw - 12, minSize: 14 });
    drawText(ctx, isDone ? '已领取' : isNext ? (checkedToday ? '已签到' : '今日可领') : `声誉 +${compact(Math.round(rw.rep * mult))}`, dx + dw / 2, dayBaseY + 158, { size: 15, weight: 700, color: isNext ? COLORS.amber : isDone ? COLORS.green : COLORS.textMuted, align: 'center', maxWidth: dw - 10, minSize: 13 });
  }
  drawText(ctx, '签到奖励随测试经济倍率、星海勋章与累计签到循环自动放大；漏签将从第 1 天重新循环。', x + 28, y + sh - 21, { size: 18, weight: 500, color: COLORS.textMuted, maxWidth: w - 56, minSize: 15 });
  y += sh + 14;

  // ============ 阶段里程碑宝箱 ============
  const stages = Object.keys(STAGE_MILESTONE_CHESTS).map(Number).sort((a, b) => a - b);
  const chestH = 112 + stages.length * 96 + 16;
  drawPanel(ctx, x, y, w, chestH, { radius: 28, accent: COLORS.green, stroke: hexA(COLORS.green, 0.32) });
  drawIconBadge(ctx, x + 66, y + 56, 34, 'chest', COLORS.green);
  drawText(ctx, '阶段里程碑宝箱', x + 114, y + 48, { size: 32, weight: 800, color: COLORS.white });
  const claimable = stages.filter((s) => {
    const fac = FACILITY_ORDER.find((id) => FACILITIES[id].stage === s);
    return fac && state.facilities[fac].built && !state.daily.chestsClaimed.includes(`stage_${s}`);
  }).length;
  drawText(ctx, `每建成一个星港阶段即可开启一次 · 当前可领取 ${claimable} 个`, x + 114, y + 84, { size: 20, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 16 });
  stages.forEach((s, i) => {
    const rw = STAGE_MILESTONE_CHESTS[s];
    const facId = FACILITY_ORDER.find((id) => FACILITIES[id].stage === s);
    const fac = facId ? FACILITIES[facId] : null;
    const built = Boolean(facId && state.facilities[facId].built);
    const claimed = state.daily.chestsClaimed.includes(`stage_${s}`);
    const rowY = y + 112 + i * 96;
    const can = built && !claimed;
    drawRoundRect(ctx, x + 22, rowY, w - 44, 86, {
      radius: 20,
      fill: can ? 'rgba(242,184,75,0.08)' : 'rgba(8,20,36,0.66)',
      stroke: can ? hexA(COLORS.amber, 0.48) : claimed ? hexA(COLORS.green, 0.24) : '#1E3852',
      lw: can ? 1.8 : 1.4,
    });
    drawIcon(ctx, claimed ? 'check' : can ? 'chest' : 'lock', x + 62, rowY + 43, 34, claimed ? COLORS.green : can ? COLORS.amber : '#6E8BA8', 2.8);    drawText(ctx, `Stage ${s} · ${fac?.name ?? ''}`, x + 96, rowY + 38, { size: 25, weight: 800, color: built ? COLORS.white : '#93AEC8', maxWidth: 600, minSize: 20 });
    drawText(ctx, `+¥${compact(Math.round(rw.cash * mult))} · 科研 +${compact(Math.round(rw.science * mult))} · 声誉 +${compact(Math.round(rw.rep * mult))}`, x + 96, rowY + 68, { size: 18, weight: 600, color: can || claimed ? COLORS.textSoft : '#7895B3', maxWidth: 500, minSize: 14 });
    if (claimed) {
      drawRoundRect(ctx, x + w - 216, rowY + 20, 172, 46, { radius: 15, fill: '#122338', stroke: '#27415C', lw: 1.6 });
      drawText(ctx, '已领取', x + w - 130, rowY + 45, { size: 23, weight: 700, color: COLORS.green, align: 'center' });
    } else if (can) {
      ui.button({
        id: `supplies:chest:${s}`, x: x + w - 224, y: rowY + 15, w: 188, h: 56,
        label: '开启宝箱', variant: 'primary', labelSize: 25,
        onClick: () => {
          const r = sim.claimStageChest(s);
          if (r.ok) {
            host.sfx('cash');
            host.haptic('medium');
            host.toast(`Stage ${s} 里程碑宝箱奖励已入账`, COLORS.amber);
            host.saveSoon();
          } else if (r.reason) host.toast(r.reason, COLORS.amber);
        },
      });
    } else {
      drawRoundRect(ctx, x + w - 236, rowY + 20, 192, 46, { radius: 15, fill: '#122338', stroke: '#27415C', lw: 1.6 });
      drawText(ctx, `建成 Stage ${s}`, x + w - 140, rowY + 45, { size: 21, weight: 700, color: '#7A9AB8', align: 'center', maxWidth: 176, minSize: 17 });
    }
  });
  y += chestH + 14;

  // ============ 激励位 ============
  const bh = 300;
  drawPanel(ctx, x, y, w, bh, { radius: 28, accent: COLORS.cyan, stroke: hexA(COLORS.cyan, 0.34) });
  drawIconBadge(ctx, x + 66, y + 58, 34, 'boost', COLORS.cyan);
  drawText(ctx, '激励补给站', x + 114, y + 48, { size: 32, weight: 800, color: COLORS.white });
  drawText(ctx, '通过 IPlatform 激励接口提供 · 已配置开发模拟回调，不阻塞流程', x + 114, y + 84, { size: 20, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 16 });
  const boostActive = state.daily.boostUntilSec > state.gameTimeSec;
  const remain = Math.max(0, state.daily.boostUntilSec - state.gameTimeSec);
  // 两个激励位卡片
  const slotW = (w - 60 - 14) / 2;
  const slots: Array<{ id: string; title: string; line: string; button: string; color: string; icon: 'boost' | 'cash'; onClick: () => void; disabled?: boolean }> = [
    {
      id: 'supplies:boost', title: '激励加速 · 全局产出 ×2', line: boostActive ? `生效中 · 剩余 ${Math.ceil(remain)} 秒` : `观看开发模拟激励 · 立即生效 ${ECONOMY_NOTES.boostDurationSec} 秒`, button: boostActive ? '延长加速' : '启动加速', color: COLORS.cyan, icon: 'boost',
      onClick: () => {
        sim.activateBoost();
        host.sfx('boost');
        host.haptic('medium');
        host.toast('激励模拟回调成功：全局发射/空间站收益 ×2（120 秒）', COLORS.cyan);
        host.saveSoon();
      },
    },
    {
      id: 'supplies:double', title: '离线战报翻倍位', line: '下次离线战报可观看模拟激励，将离线收益 ×2 入账', button: state.daily.offlineDoubleArmed ? '已待命' : '查看说明', color: COLORS.amber, icon: 'cash',
      onClick: () => {
        host.toast('回流触发离线战报时，点击「观看激励翻倍」即可通过开发模拟回调翻倍入账', COLORS.amber);
      },
    },
  ];
  slots.forEach((sl, i) => {
    const sx = x + 26 + i * (slotW + 14);
    drawRoundRect(ctx, sx, y + 112, slotW, 160, { radius: 22, fill: 'rgba(8,20,36,0.74)', stroke: hexA(sl.color, 0.34), lw: 1.6 });
    drawIcon(ctx, sl.icon, sx + 40, y + 146, 32, sl.color, 2.8);    drawText(ctx, sl.title, sx + 68, y + 152, { size: 25, weight: 800, color: sl.color, maxWidth: slotW - 88, minSize: 20 });
    drawText(ctx, sl.line, sx + 22, y + 194, { size: 18, weight: 500, color: '#B7CDE4', maxWidth: slotW - 44, minSize: 15 });
    ui.button({
      id: sl.id, x: sx + 20, y: y + 214, w: slotW - 40, h: 48,
      label: sl.button, variant: 'secondary', labelSize: 23, onClick: sl.onClick,
    });
  });
  y += bh + 18;
  ctx.restore();
  // y 已减去 scrollY：可滚动的总溢出量必须与当前滚动位置无关。
  return Math.max(0, y + scrollY + 12 - clipBottom);
}
