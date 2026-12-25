import { DAILY_CHECKIN_REWARDS, ECONOMY_NOTES, INDUSTRY, STAGE_MILESTONE_CHESTS } from '../config/economy';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { COLORS } from '../config/theme';
import { localDateKey } from '../core/GameSimulation';
import { autoLaunchForecast, offlineAutoLaunchActive, offlineHourlyCash } from '../core/formulas';
import { drawText, drawRoundRect, hexA, formatCompact, type Ctx } from '../render/CanvasKit';
import { drawIcon } from './Icons';
import type { Ui, UiHost } from './UIKit';
import { drawChip, drawMiniTabs, cardBg, iconTile, sectionTitle, chipFlow, money, textW } from './Widgets';
import { runGuardedRewardedAd } from '../platform/RewardedAd';
import { adButtonView } from './AdUi';

/** 加速广告防连点锁：广告播放中忽略重复点击，避免重复发奖。 */
let boostAdBusy = false;

/** 补给：离线 / 签到 / 宝箱 / 加速。 */
export function renderSupplies(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const sim = host.sim;
  const state = host.state;
  const stats = host.stats;
  const top = clipTop + 14;

  let sub = host.subOf('supplies');
  if (!['offline', 'daily', 'chests', 'boost'].includes(sub)) sub = 'offline';

  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) { ctx.beginPath(); ctx.moveTo(gx, clipTop); ctx.lineTo(gx, clipBottom); ctx.stroke(); }
  for (let gy = clipTop + ((scrollY % 54) + 54) % 54; gy < clipBottom; gy += 54) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.restore();

  iconTile(ctx, 60, top + 36, 36, 'supplies', '#8CFFD2');
  drawText(ctx, '补给', 112, top + 38, { size: 42, weight: 900, color: '#F2FAFF', baseline: 'middle' });
  const boostActive = state.daily.boostUntilSec > state.gameTimeSec;
  if (boostActive) {
    drawChip(ctx, `×${ECONOMY_NOTES.boostMultiplier} ${Math.ceil(state.daily.boostUntilSec - state.gameTimeSec)}s`, W - 28 - 132, top + 16, { h: 42, size: 23, color: '#8CFFD2', icon: 'boost', fill: 'rgba(60,227,154,0.12)', stroke: 'rgba(60,227,154,0.5)' });
  }

  const subY = top + 86;
  drawMiniTabs(ctx, ui, 20, subY, 1040, [
    { id: 'offline', label: '离线', icon: 'offline' },
    { id: 'daily', label: '签到', icon: 'calendar' },
    { id: 'chests', label: '宝箱', icon: 'chest' },
    { id: 'boost', label: '加速', icon: 'boost' },
  ], sub, (id) => host.setSubtab('supplies', id));

  const listTop = subY + 86;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop + 8 - scrollY;
  const x = 24;
  const cw = W - 48;
  const mult = stats.incomeMult * stats.medalBonus;

  if (sub === 'offline') {
    const autoForecast = autoLaunchForecast(state, stats);
    const offlineAutoOn = offlineAutoLaunchActive(state);
    // 每小时离线收益：与 GameSimulation.applyOfflineRewards 结算 1 小时的入账金额严格一致
    // （空间站收益与自动发射净产值共用 formulas.offlineCashSplit 口径，绝不再出现 60 倍漂移）。
    const offlineHourly = offlineHourlyCash(state, stats);
    const autoPerHour = offlineAutoOn ? Math.max(0, Math.floor(3600 / autoForecast.cycleSec)) : 0;
    // 主卡：每小时离线收益
    cardBg(ctx, x, y, cw, 236, { color: COLORS.cyan, active: true });
    iconTile(ctx, x + 60, y + 56, 34, 'offline', COLORS.cyan);
    drawText(ctx, '离线收益', x + 108, y + 46, { size: 34, weight: 900, color: '#F2FAFF', baseline: 'middle' });
    drawText(ctx, `+¥${formatCompact(Math.max(0, offlineHourly))}/时`, x + 30, y + 138, { size: 56, weight: 900, color: '#8CFFD2', baseline: 'middle', maxWidth: cw - 60, minSize: 40 });
    const chips: Array<{ text: string; color?: string; icon?: any }> = [
      { text: `上限 ${stats.offlineCapHours}h`, color: '#9FE0FF', icon: 'clock' },
      { text: `效率 ${Math.round(stats.offlineEfficiency * 100)}%`, color: '#FFD98A', icon: 'boost' },
      { text: `自动 ${autoPerHour} 次/时`, color: offlineAutoOn ? '#8CFFD2' : '#8FA8C0', icon: 'rocket' },
    ];
    chipFlow(ctx, chips, x + 26, y + 176, cw - 52, { h: 42, size: 23, gapX: 8, gapY: 6 });
    y += 250;

    // 离线自动发射
    const h2 = 244;
    cardBg(ctx, x, y, cw, h2, { color: offlineAutoOn ? COLORS.green : '#6E8CA8', active: offlineAutoOn, dim: !offlineAutoOn });
    iconTile(ctx, x + 58, y + 52, 32, 'rocket', offlineAutoOn ? COLORS.green : '#8FA8C0');
    drawText(ctx, '自动发射', x + 106, y + 46, { size: 32, weight: 900, color: offlineAutoOn ? '#F2FAFF' : '#9CB6D1', baseline: 'middle' });
    // 状态提示与 formulas.offlineAutoLaunchActive 严格对齐：未建航材厂 / 已暂停 / 运行中。
    const factoryBuilt = state.facilities.factory.built;
    if (!factoryBuilt) {
      drawChip(ctx, '建航材厂后开启', x + 106, y + 92, { h: 40, size: 23, color: '#8FA8C0', icon: 'lock' });
    } else if (!state.autoLaunch) {
      drawChip(ctx, '自动发射已暂停', x + 106, y + 92, { h: 40, size: 23, color: '#FFD98A', icon: 'rocket' });
      drawAction(ctx, ui, {
        id: 'supplies:auto-launch-on', x: x + cw - 26 - 132, y: y + 88, w: 132, h: 48,
        label: '开启', color: COLORS.green, solid: true,
        onTap: () => {
          sim.setAutoLaunch(true);
          host.sfx('click');
          host.toast('自动发射已开启', COLORS.green);
          host.saveSoon();
        },
      });
    } else {
      drawChip(ctx, '自动发射运行中', x + 106, y + 92, { h: 40, size: 23, color: '#8CFFD2', icon: 'rocket' });
    }
    const chips2: Array<{ text: string; color?: string }> = offlineAutoOn
      ? [
          { text: `周期 ${Math.round(autoForecast.cycleSec)}s`, color: '#9FE0FF' },
          { text: `成功率 ${Math.round(autoForecast.reliability * 100)}%`, color: '#FFD98A' },
          { text: `净收益 ${money(autoForecast.expectedNetCashPerMin)}/分`, color: '#8CFFD2' },
        ]
      : [];
    if (chips2.length) chipFlow(ctx, chips2, x + 106, y + 142, cw - 130, { h: 40, size: 23, gapX: 8, gapY: 6 });
    // 离线翻倍状态胶囊：与上方状态/信息胶囊至少留 12px 间距，绝不压底边框。
    drawChip(ctx, state.daily.offlineDoubleArmed ? '离线翻倍 已装填' : '离线翻倍 未装填', x + 26, y + 196, { h: 36, size: 21, color: state.daily.offlineDoubleArmed ? '#FFD98A' : '#8FA8C0', icon: 'cash' });
    y += h2 + 14;

    // 待结算离线报告（若存在）
    if (state.pendingOfflineReport) {
      cardBg(ctx, x, y, cw, 120, { color: COLORS.amber, active: true });
      iconTile(ctx, x + 58, y + 60, 32, 'cash', COLORS.amberBright);
      drawText(ctx, '离线战报待领取', x + 106, y + 44, { size: 30, weight: 900, color: '#FFE9B0', baseline: 'middle' });
      drawText(ctx, `+¥${formatCompact(state.pendingOfflineReport.cash ?? 0)}`, x + 106, y + 86, { size: 34, weight: 900, color: '#8CFFD2', baseline: 'middle' });
      y += 134;
    }
    // 上限阶梯（紧凑胶囊）
    drawChip(ctx, `4h → 8h → 12h → ${INDUSTRY.maxOfflineHours}h`, x + 4, y, { h: 46, size: 23, icon: 'clock', color: '#9FE0FF' });
    y += 64;
    y += 12;
  } else if (sub === 'daily') {
    const today = localDateKey(Date.now());
    const checkedToday = state.daily.lastCheckinDate === today;
    const streak = state.daily.streak || 0;
    const nextDay = checkedToday ? Math.min(7, streak || 1) : (streak % 7) + 1;
    // 头部
    cardBg(ctx, x, y, cw, 104, { color: COLORS.amber, active: !checkedToday });
    iconTile(ctx, x + 58, y + 52, 32, 'calendar', COLORS.amberBright);
    drawText(ctx, `连续 ${streak} 天`, x + 106, y + 38, { size: 32, weight: 900, color: '#FFE9B0', baseline: 'middle' });
    const nextRw = DAILY_CHECKIN_REWARDS[nextDay - 1];
    drawChip(ctx, `今日 +¥${formatCompact(Math.round(nextRw.cash * mult))}`, x + 106, y + 62, { h: 34, size: 21, color: '#8CFFD2' });
    y += 118;
    // 7 日格
    const gap = 8;
    const cols = 4;
    const cellW = (cw - gap * (cols - 1)) / cols;
    const cellH = 126;
    for (let d = 1; d <= 7; d++) {
      const rw = DAILY_CHECKIN_REWARDS[d - 1];
      const col = (d - 1) % cols;
      const row = Math.floor((d - 1) / cols);
      const cx = x + col * (cellW + gap);
      const cy = y + row * (cellH + gap);
      const isDone = checkedToday ? d <= nextDay : d < nextDay;
      const isNext = !checkedToday && d === nextDay;
      const color = isNext ? COLORS.amberBright : isDone ? COLORS.green : '#6E8CA8';
      drawRoundRect(ctx, cx, cy, cellW, cellH, {
        radius: 20, fill: isNext ? 'rgba(242,184,75,0.14)' : isDone ? 'rgba(60,227,154,0.08)' : 'rgba(10,23,42,0.82)',
        stroke: isNext ? hexA(COLORS.amberBright, 0.9) : isDone ? hexA(COLORS.green, 0.4) : 'rgba(80,110,140,0.3)', lw: isNext ? 2.6 : 1.6,
      });
      drawText(ctx, `D${d}`, cx + cellW / 2, cy + 22, { size: 23, weight: 900, color, align: 'center', baseline: 'middle' });
      drawIcon(ctx, isDone ? 'check' : d === 7 ? 'chest' : 'cash', cx + cellW / 2, cy + 52, 26, color, 2.7);
      drawText(ctx, `¥${formatCompact(Math.round(rw.cash * mult))}`, cx + cellW / 2, cy + 80, { size: 22, weight: 800, color: isNext || isDone ? '#FFE9B0' : '#8FAAC4', align: 'center', baseline: 'middle', maxWidth: cellW - 10, minSize: 16 });
      drawText(ctx, `科研 ${formatCompact(Math.round(rw.science * mult))}`, cx + cellW / 2, cy + 105, { size: 19, weight: 700, color: isNext || isDone ? '#9FE0FF' : '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: cellW - 10, minSize: 14 });
    }
    y += Math.ceil(7 / cols) * (cellH + gap) + 8;
    drawAction(ctx, ui, {
      id: 'supplies:checkin', x, y, w: cw, h: 84,
      label: checkedToday ? '今日已签' : '签到领取', sub: checkedToday ? undefined : `+¥${formatCompact(Math.round(nextRw.cash * mult))}`,
      icon: checkedToday ? 'check' : 'gift', color: checkedToday ? '#8CFFD2' : '#FFD36E', solid: !checkedToday, enabled: !checkedToday,
      onTap: () => {
        const r = sim.checkIn(today);
        if (r.ok) { host.sfx('cash'); host.toast('奖励已入账', COLORS.green); host.saveSoon(); }
        else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
      },
    });
    y += 100;
  } else if (sub === 'chests') {
    const stages = Object.keys(STAGE_MILESTONE_CHESTS).map(Number).sort((a, b) => a - b);
    for (const s of stages) {
      const rw = STAGE_MILESTONE_CHESTS[s];
      const facId = FACILITY_ORDER.find((id) => FACILITIES[id].stage === s);
      const fac = facId ? FACILITIES[facId] : null;
      const built = Boolean(facId && state.facilities[facId].built);
      const claimed = state.daily.chestsClaimed.includes(`stage_${s}`);
      const can = built && !claimed;
      const h = 128;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        const color = can ? COLORS.amberBright : claimed ? COLORS.green : '#6E8CA8';
        cardBg(ctx, x, y, cw, h, { color, active: can, dim: !built });
        iconTile(ctx, x + 58, y + 58, 32, claimed ? 'check' : can ? 'chest' : 'lock', color, !built && !claimed);
        const bx = x + cw - 24 - 168;
        drawText(ctx, `${fac?.shortName ?? `阶段${s}`}宝箱`, x + 106, y + 40, { size: 31, weight: 900, color: built ? '#F2FAFF' : '#8FA8C0', baseline: 'middle', maxWidth: bx - x - 116, minSize: 24 });
        const chips: Array<{ text: string; color?: string }> = built || can
          ? [
              { text: `¥${formatCompact(Math.round(rw.cash * mult))}`, color: '#FFD98A' },
              { text: `科研 ${formatCompact(Math.round(rw.science * mult))}`, color: '#9FE0FF' },
              { text: `声誉 ${formatCompact(Math.round(rw.rep * mult))}`, color: '#FFB3C4' },
            ]
          : [{ text: '待建成', color: '#8FA8C0' }];
        chipFlow(ctx, chips, x + 106, y + 64, bx - x - 106 - 12, { h: 40, size: 23, gapX: 8, gapY: 6 });
        if (claimed) {
          drawChip(ctx, '已领取', bx + 34, y + (h - 44) / 2, { h: 44, size: 24, icon: 'check', color: '#8CFFD2', fill: 'rgba(60,227,154,0.1)', stroke: 'rgba(60,227,154,0.42)' });
        } else {
          drawAction(ctx, ui, {
            id: `supplies:chest:${s}`, x: bx, y: y + (h - 72) / 2, w: 168, h: 72,
            label: can ? '领取' : '未解锁', icon: can ? 'gift' : 'lock', color: can ? '#FFD36E' : '#6E8CA8', solid: can, enabled: can,
            onTap: () => {
              const r = sim.claimStageChest(s);
              if (r.ok) { host.sfx('cash'); host.toast('奖励已入账', COLORS.green); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += h + 12;
    }
    y += 12;
  } else {
    // 加速
    const remain = Math.max(0, state.daily.boostUntilSec - state.gameTimeSec);
    cardBg(ctx, x, y, cw, 236, { color: COLORS.cyan, active: boostActive });
    iconTile(ctx, x + 62, y + 60, 38, 'boost', boostActive ? '#8CFFD2' : COLORS.cyan);
    drawText(ctx, `全局产出 ×${ECONOMY_NOTES.boostMultiplier}`, x + 118, y + 46, { size: 36, weight: 900, color: boostActive ? '#8CFFD2' : '#F2FAFF', baseline: 'middle', maxWidth: cw - 140, minSize: 28 });
    drawText(ctx, boostActive ? `剩余 ${Math.ceil(remain)} 秒` : `持续 ${ECONOMY_NOTES.boostDurationSec} 秒`, x + 118, y + 90, { size: 28, weight: 800, color: '#BFE6FF', baseline: 'middle' });
    const chips: Array<{ text: string; color?: string }> = [
      { text: '发射收益', color: '#FFD98A' },
      { text: '空间站收益', color: '#FFD98A' },
      { text: '生产', color: '#FFD98A' },
    ];
    chipFlow(ctx, chips, x + 28, y + 126, cw - 56, { h: 40, size: 23, gapX: 8, gapY: 6 });
    y += 250;
    // R3 激励视频频控：冷却 / 每日上限时置灰并显示剩余时间。
    const adView = adButtonView('boost');
    drawAction(ctx, ui, {
      id: 'supplies:boost', x, y, w: cw, h: 92, label: boostActive ? '延长加速' : '启动加速',
      sub: adView.enabled ? `看广告 +${ECONOMY_NOTES.boostDurationSec}s · ${adView.hint}` : adView.hint,
      icon: 'boost', color: COLORS.cyan, solid: true, enabled: adView.enabled,
      onTap: () => {
        // 激励视频：看完才发奖；未看完 / 加载失败都不改变游戏状态。
        if (boostAdBusy) return;
        boostAdBusy = true;
        runGuardedRewardedAd({ slot: 'boost', play: () => host.platform.showRewardedAd('boost') }).then((res) => {
          boostAdBusy = false;
          if (!res.rewarded) {
            host.sfx('error');
            host.toast(res.reason || '未看完广告，加速未启动', COLORS.amber);
            return;
          }
          sim.activateBoost();
          host.sfx('boost');
          host.toast(`全局产出 ×${ECONOMY_NOTES.boostMultiplier}`, COLORS.cyan);
          host.saveSoon();
        }).catch(() => {
          boostAdBusy = false;
          host.sfx('error');
          host.toast('广告加载失败，请稍后再试', COLORS.amber);
        });
      },
    });
    if (!adView.enabled) {
      ui.hit('supplies:boost-blocked', x, y, cw, 92, () => {
        host.sfx('error');
        host.toast(adView.hint, COLORS.amber);
      }, 'button');
    }
    y += 108;
    cardBg(ctx, x, y, cw, 96, { color: COLORS.amber, active: state.daily.offlineDoubleArmed });
    iconTile(ctx, x + 56, y + 48, 30, 'cash', COLORS.amberBright);
    drawText(ctx, '离线翻倍', x + 102, y + 48, { size: 30, weight: 900, color: '#FFE9B0', baseline: 'middle' });
    drawChip(ctx, state.daily.offlineDoubleArmed ? '已装填 ×2' : '未装填', x + cw - 24 - 140, y + 26, { h: 44, size: 23, color: state.daily.offlineDoubleArmed ? '#8CFFD2' : '#8FA8C0' });
    y += 110;
    y += 12;
  }

  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;
  // 溢出量 = 内容真实底边（未减 scrollY） - 可视区底边；一屏装下即为 0（右下角不再出现多余下滑箭头）。
  return Math.max(0, (y + scrollY) - clipBottom);
}

interface ActOpts2 {
  id: string; x: number; y: number; w: number; h: number; label: string; sub?: string;
  color?: string; enabled?: boolean; solid?: boolean; icon?: any; onTap: () => void;
}

function drawAction(ctx: Ctx, ui: Ui, o: ActOpts2): void {
  const pressed = ui.host.pressedId === o.id;
  const oy = pressed ? 2 : 0;
  const col = o.color ?? '#FFD36E';
  const solid = o.solid ?? true;
  const enabled = o.enabled ?? true;
  if (!enabled) {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, { radius: 24, fill: 'rgba(16,34,54,0.9)', stroke: 'rgba(90,125,160,0.32)', lw: 2 });
    if (o.icon) drawIcon(ctx, o.icon, o.x + o.w / 2 - textW(o.label, 30) / 2 - 14, o.y + o.h / 2, 32, '#7E9AB6', 2.8);
    if (o.sub) {
      drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h * 0.36, { size: 30, weight: 800, color: '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: o.w - 80, minSize: 22 });
      drawText(ctx, o.sub, o.x + o.w / 2, o.y + o.h * 0.72, { size: 21, weight: 700, color: '#5E7A94', align: 'center', baseline: 'middle', maxWidth: o.w - 60, minSize: 16 });
    } else {
      drawText(ctx, o.label, o.x + o.w / 2 + (o.icon ? 14 : 0), o.y + o.h / 2 + 1, { size: 30, weight: 800, color: '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: o.w - 80, minSize: 22 });
    }
    return;
  }
  if (solid) {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 24, fill: col, stroke: hexA('#FFFFFF', 0.5), lw: 2, shadowColor: hexA(col, 0.3), shadowBlur: 14, shadowY: 4 });
  } else {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 24, fill: hexA(col, 0.1), stroke: hexA(col, 0.6), lw: 2 });
  }
  const ink = solid ? '#0A1626' : '#EAF7FF';
  if (o.sub) {
    const tw = Math.max(textW(o.label, 30), textW(o.sub, 22));
    const total = 36 + 10 + tw;
    const sx = o.x + (o.w - total) / 2;
    if (o.icon) drawIcon(ctx, o.icon, sx + 16, o.y + oy + o.h / 2, 34, ink, 3);
    drawText(ctx, o.label, sx + 46, o.y + oy + o.h * 0.34, { size: 30, weight: 900, color: ink, baseline: 'middle' });
    drawText(ctx, o.sub, sx + 46, o.y + oy + o.h * 0.72, { size: 22, weight: 800, color: solid ? '#3A2A08' : '#BFE6FF', baseline: 'middle' });
  } else {
    const tw = textW(o.label, 31);
    const total = (o.icon ? 38 : 0) + tw;
    const sx = o.x + (o.w - total) / 2;
    if (o.icon) drawIcon(ctx, o.icon, sx + 16, o.y + oy + o.h / 2, 34, ink, 3);
    drawText(ctx, o.label, sx + (o.icon ? 46 : 0), o.y + oy + o.h / 2 + 1, { size: 31, weight: 900, color: ink, baseline: 'middle', maxWidth: o.w - 30, minSize: 23 });
  }
  ui.hit(o.id, o.x, o.y, o.w, o.h, o.onTap, 'button');
}
