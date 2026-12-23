import { ACHIEVEMENTS, MANAGEMENT_EVENT_MAP, PROTOCOLS, PROTOCOL_ORDER, RISK_TIERS, RISK_TIER_ORDER, WEATHER_PERIOD_SEC } from '../config/v3';
import { reliabilityBreakdown } from '../core/formulas';
import { COLORS } from '../config/theme';
import { drawRoundRect, drawText, drawWrappedText, fitText, hexA } from '../render/CanvasKit';
import { compact, drawPanel, priceText, type Ui, type UiHost } from './UIKit';

/** 经营管理：规程、风险、保险、可靠性构成、经营抉择与永久成就。所有控件只驱动纯模拟层接口。 */
export function renderManagement(ui: Ui, host: UiHost, listTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const hostSim = host.sim;
  const state = host.state;
  const stats = host.stats;
  const W = 1080;
  const x = 20;
  const w = 1040;
  ui.clipTop = listTop;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop, W, clipBottom - listTop);
  ctx.clip();
  let y = listTop + 12 - scrollY;
  const weather = stats.weather;
  const bonusBanner = (text: string, color: string) => {
    drawRoundRect(ctx, x, y, w, 58, { radius: 18, fill: hexA(color, 0.11), stroke: hexA(color, 0.42), lw: 2 });
    drawText(ctx, fitText(ctx, text, w - 32, 23, 700, false, 18).text, x + 16, y + 37, { size: 23, color, weight: 700 });
    y += 74;
  };

  // ---------------- 自动遥测：当前飞行与最近一次结算 ----------------
  const active = state.pipeline.pads.pad1.flight ?? state.pipeline.pads.pad2.flight;
  const last = state.lastLaunch;
  ui.panel(x, y, w, 164, { radius: 24, accent: active ? COLORS.amber : COLORS.cyan });
  drawText(ctx, active ? '飞行遥测进行中' : '最近一次飞行结算', x + 24, y + 40, { size: 24, weight: 800, color: COLORS.amber });
  if (active) {
    const remain = Math.max(0, active.durationSec - active.elapsedSec);
    drawText(ctx, `${active.rocketId} · 剩余 ${remain.toFixed(1)}s`, x + w - 24, y + 40, { size: 22, color: COLORS.cyan, align: 'right', weight: 700 });
    drawRoundRect(ctx, x + 24, y + 64, w - 48, 14, { radius: 7, fill: '#142C43' });
    drawRoundRect(ctx, x + 24, y + 64, Math.max(10, (w - 48) * Math.min(1, active.elapsedSec / active.durationSec)), 14, { radius: 7, fill: active.success ? COLORS.green : COLORS.amber });
    drawWrappedText(ctx, `预估可靠度 ${(active.reliability * 100).toFixed(1)}% · 收益与风险仅在抵达终局后揭晓；离线时在飞任务也会持续推进。`, x + 24, y + 102, w - 48, { size: 21, color: '#BFD6EB', maxLines: 2, lineHeight: 27 });
  } else if (last) {
    const ok = last.outcome === 'success';
    const netText = `${last.netCash >= 0 ? '+' : '-'}¥${compact(Math.abs(Math.round(last.netCash)))}`;
    drawText(ctx, `${last.rocketId} · ${ok ? '入轨成功' : '发射失利'} · 净现金 ${netText}`, x + 24, y + 74, { size: 25, weight: 700, color: ok ? COLORS.green : '#FF8B5C', maxWidth: w - 48, minSize: 19 });
    const detail = ok
      ? `营收 ${priceText({ cash: Math.round(last.revenue) })} · 科研 +${Math.round(last.science)}${last.recovered ? ' · 一级已回收' : ''}${last.emergencyLoan ? ` · 归还过桥金 ${priceText({ cash: last.emergencyLoan })}` : ''}`
      : `${last.failureReason} · 检修 ${last.maintenanceSec}s${last.insurancePayout ? ` · 赔付 ${priceText({ cash: last.insurancePayout })}` : ' · 未投保'}${last.penalty > 0 ? ` · 违约金 ${priceText({ cash: last.penalty })}` : ''}${last.depositForfeited > 0 ? ` · 没收押金 ${priceText({ cash: last.depositForfeited })}` : ''}${last.blackBoxScience ? ` · 黑匣子科研 +${Math.round(last.blackBoxScience)}` : ''}`;
    drawWrappedText(ctx, detail, x + 24, y + 108, w - 48, { size: 21, color: '#BFD6EB', maxLines: 2, lineHeight: 27 });
  } else {
    drawWrappedText(ctx, '尚无飞行记录。点火后进入 4.5–7 秒在轨时序，收入、押金与保险赔付只在终局结算。', x + 24, y + 76, w - 48, { size: 22, color: '#A9C0D9', maxLines: 2, lineHeight: 29 });
  }
  y += 184;

  // ---------------- 天气 ----------------
  ui.panel(x, y, w, 152, { radius: 24, accent: weather.color });
  drawText(ctx, '轨道气象 · 动态窗口', x + 24, y + 40, { size: 24, weight: 800, color: COLORS.amber });
  drawText(ctx, `切换倒计时 ${Math.ceil(weather.remainingSec)}s / ${WEATHER_PERIOD_SEC}s`, x + w - 24, y + 40, { size: 20, color: '#9DB8D2', align: 'right' });
  drawText(ctx, `${weather.name}  ${weather.en}`, x + 24, y + 80, { size: 29, weight: 800, color: weather.color });
  drawWrappedText(ctx, weather.desc, x + 24, y + 110, w - 48, { size: 22, color: '#C9DCEF', maxLines: 2, lineHeight: 28 });
  y += 172;

  // 事件结果回执：仍在生效的修正以真实剩余时长/发射次数展示，过期或耗尽后自动消失。
  const activeMods = state.management.modifiers;
  for (const mod of activeMods.slice(0, 3)) {
    const parts: string[] = [];
    if (mod.successBonus !== 0) parts.push(`可靠 ${mod.successBonus > 0 ? '+' : ''}${(mod.successBonus * 100).toFixed(1)}%`);
    if (mod.revenueMult !== 1) parts.push(`收益 ×${mod.revenueMult.toFixed(2)}`);
    if (mod.prepMult !== 1) parts.push(`整备 ×${mod.prepMult.toFixed(2)}`);
    if (mod.costMult !== 1) parts.push(`成本 ×${mod.costMult.toFixed(2)}`);
    if (mod.launchesLeft !== null) parts.push(`余 ${mod.launchesLeft} 次发射`);
    else if (mod.untilSec !== null) parts.push(`余 ${Math.max(0, Math.ceil(mod.untilSec - state.gameTimeSec))}s`);
    bonusBanner(`生效中 · ${mod.label}：${parts.join(' · ') || '已记录经营结果'}`, mod.successBonus < 0 || mod.revenueMult < 1 || mod.costMult > 1 ? COLORS.amber : COLORS.green);
  }

  // ---------------- 发射规程 ----------------
  drawText(ctx, '发射规程 · 整备效率与可靠性的取舍', x + 6, y + 30, { size: 26, weight: 800, color: '#E6F2FF' });
  y += 50;
  const pGap = 12;
  const pW = (w - pGap * 2) / 3;
  PROTOCOL_ORDER.forEach((id, i) => {
    const def = PROTOCOLS[id];
    const bx = x + i * (pW + pGap);
    const on = state.protocol === id;
    drawRoundRect(ctx, bx, y, pW, 122, { radius: 20, fill: on ? hexA(COLORS.cyan, 0.16) : '#0C1D32', stroke: on ? COLORS.cyan : '#25425F', lw: on ? 2.6 : 1.8 });
    drawText(ctx, def.name, bx + pW / 2, y + 36, { size: 26, weight: 800, color: on ? COLORS.cyan : '#C5D9EE', align: 'center' });
    drawText(ctx, `整备 ${def.prepMod >= 0 ? '+' : ''}${Math.round(def.prepMod * 100)}% · 可靠性 ${def.reliabilityMod >= 0 ? '+' : ''}${Math.round(def.reliabilityMod * 100)}%`, bx + pW / 2, y + 72, { size: 20, color: '#A9C2DB', align: 'center', maxWidth: pW - 16, minSize: 16 });
    drawText(ctx, on ? '● 当前执行中' : '点击切换', bx + pW / 2, y + 102, { size: 18, color: on ? COLORS.green : '#7FA3C6', align: 'center' });
    ui.hit(`mgmt:protocol:${id}`, bx, y, pW, 122, () => {
      const r = hostSim.setProtocol(id);
      host.sfx(r.ok ? 'click' : 'error'); host.haptic('light'); host.toast(r.ok ? `发射规程：${def.name}` : r.reason ?? '切换失败', r.ok ? COLORS.cyan : COLORS.amber); host.saveSoon();
    });
  });
  y += 146;

  // ---------------- 风险等级 × 保险 ----------------
  drawText(ctx, '商业风险 · 押金、违约金与保险', x + 6, y + 30, { size: 26, weight: 800, color: '#E6F2FF' });
  y += 50;
  const rGap = 8;
  const rW = (w - rGap * 4) / 5;
  RISK_TIER_ORDER.forEach((tier, i) => {
    const def = RISK_TIERS[tier];
    const bx = x + i * (rW + rGap);
    const on = state.riskTier === tier;
    drawRoundRect(ctx, bx, y, rW, 68, { radius: 16, fill: on ? hexA(def.color, 0.2) : '#0C1D32', stroke: on ? def.color : '#25425F', lw: on ? 2.5 : 1.8 });
    drawText(ctx, tier === 0 ? '常规' : `高危 ${['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][tier - 1]}`, bx + rW / 2, y + 30, { size: 23, weight: 800, color: on ? def.color : '#C5D9EE', align: 'center', maxWidth: rW - 10, minSize: 18 });
    drawText(ctx, `×${def.revenueMult}`, bx + rW / 2, y + 54, { size: 18, color: on ? def.color : '#88A8C8', align: 'center', weight: 700 });
    ui.hit(`mgmt:risk:${tier}`, bx, y, rW, 68, () => {
      const r = hostSim.setRiskTier(tier);
      host.sfx(r.ok ? 'click' : 'error'); host.haptic('light'); host.toast(r.ok ? `风险等级：${def.name}` : r.reason ?? '切换失败', r.ok ? def.color : COLORS.amber); host.saveSoon();
    });
  });
  y += 84;
  const risk = RISK_TIERS[state.riskTier] ?? RISK_TIERS[0];
  const insOn = state.insuranceEnabled;
  const riskPanelH = insOn ? 156 : 148;
  ui.panel(x, y, w, riskPanelH, { radius: 20, accent: risk.color });
  drawText(ctx, fitText(ctx, risk.desc, w - 48, 22, 600, false, 18).text, x + 24, y + 36, { size: 22, color: '#C9DCEF', weight: 600 });
  drawText(ctx, `押金 ${Math.round(risk.depositRate * 100)}% · 违约金 ${Math.round(risk.penaltyRate * 100)}% · 失败声望 -${risk.repLoss}`, x + 24, y + 72, { size: 21, color: '#9DB8D2', maxWidth: w - 48 });
  ui.button({
    id: 'mgmt:insurance', x: x + 24, y: y + 92, w: w - 48, h: 48,
    label: insOn ? `保险已投保 · 保费 ${Math.round(stats.insurancePremiumRate * 100)}% 发射成本 · 失败赔付 75%` : `保险未投保 · 开通后每次发射预付 ${Math.round(stats.insurancePremiumRate * 100)}% 成本，失败赔 75%`,
    variant: insOn ? 'success' : 'ghost', labelSize: 21,
    onClick: () => {
      const r = hostSim.setInsuranceEnabled(!insOn);
      host.sfx(r.ok ? 'click' : 'error'); host.haptic('light'); host.toast(r.message ?? (insOn ? '保险已关闭' : '保险已开启'), insOn ? COLORS.amber : COLORS.green); host.saveSoon();
    },
  });
  y += riskPanelH + 22;

  // ---------------- 经营抉择 ----------------
  drawText(ctx, '经营抉择 · 会真实改变成本、收益或可靠性的限时事件', x + 6, y + 28, { size: 25, weight: 800, color: '#E6F2FF', maxWidth: w - 12, minSize: 20 });
  y += 46;
  const ev = state.management.activeEvent;
  if (ev) {
    const remaining = Math.max(0, Math.ceil(ev.expiresAtSec - state.gameTimeSec));
    const evTop = y;
    ui.panel(x, evTop, w, 326, { radius: 24, accent: COLORS.amber, glow: true });
    drawText(ctx, '星港经营抉择 · 限时待决', x + 24, evTop + 38, { size: 23, color: COLORS.amber, weight: 800 });
    drawText(ctx, `剩余 ${remaining}s`, x + w - 24, evTop + 38, { size: 23, color: COLORS.amber, weight: 800, align: 'right' });
    // 文案由配置驱动；按钮只提交所选方案 ID，全部数值结算留在模拟层。
    const info = MANAGEMENT_EVENT_MAP[ev.id];
    drawText(ctx, info?.title ?? '星港经营事件', x + 24, evTop + 96, { size: 29, weight: 800, color: '#F6E3B6' });
    drawWrappedText(ctx, info?.desc ?? '查看经营选项并按需决策。', x + 24, evTop + 126, w - 48, { size: 21, color: '#BDD4EA', maxLines: 2, lineHeight: 26 });
    const btnY = evTop + 170;
    (info?.options ?? []).slice(0, 2).forEach((opt, i) => {
      const bw = (w - 48 - 14) / 2;
      ui.button({
        id: `mgmt:event:${opt.id}`, x: x + 24 + i * (bw + 14), y: btnY, w: bw, h: 82,
        label: opt.label, sub: opt.desc, labelSize: 23, subSize: 17, variant: i === 0 ? 'primary' : 'secondary',
        onClick: () => {
          const r = hostSim.resolveManagementEvent(opt.id);
          host.sfx(r.ok ? 'contract' : 'error'); host.haptic('medium'); host.toast(r.ok ? r.message ?? '已执行抉择' : r.reason ?? '无法执行', r.ok ? COLORS.green : COLORS.amber); host.saveSoon();
        },
      });
    });
    ui.button({
      id: 'mgmt:event:skip', x: x + 24, y: btnY + 92, w: w - 48, h: 44, label: '暂缓处理 · 按常规流程执行', variant: 'ghost', labelSize: 20,
      onClick: () => { const r = hostSim.skipManagementEvent(); host.sfx('click'); host.toast(r.ok ? '已暂缓，团队按常规流程继续' : r.reason ?? '', COLORS.amber); host.saveSoon(); },
    });
    // 卡片实际高度 326；从卡片顶起算，避免后续可靠性/成就内容压进事件按钮区。
    y = evTop + 326 + 22;
  } else {
    ui.panel(x, y, w, 104, { radius: 22 });
    const wait = Math.max(0, Math.ceil(state.management.nextEventAtSec - state.gameTimeSec));
    drawWrappedText(ctx, `目前没有待决事件。下一份协办方案预计 ${wait}s 后送达，每次抉择在 150s 内有效。`, x + 24, y + 42, w - 48, { size: 22, color: '#A9C2DB', maxLines: 2, lineHeight: 29 });
    y += 122;
  }

  // ---------------- 可靠性构成 ----------------
  drawText(ctx, '发射可靠性构成 · 每个百分点都来自真实系统', x + 6, y + 28, { size: 25, weight: 800, color: '#E6F2FF', maxWidth: w - 12, minSize: 19 });
  y += 48;
  const rb = reliabilityBreakdown(state, state.activeRocket, stats);
  const pct = Math.round(rb.total * 1000) / 10;
  const rows = [{ label: '箭型基础可靠度', delta: rb.base }, ...rb.parts].slice(0, 18);
  const rowCount = Math.ceil(rows.length / 2);
  ui.panel(x, y, w, 114 + rowCount * 38, { radius: 24, accent: pct >= 95 ? COLORS.green : COLORS.cyan });
  drawText(ctx, `${state.activeRocket} 综合可靠度 ${pct}%`, x + 32, y + 44, { size: 30, weight: 800, color: pct >= 95 ? COLORS.green : COLORS.amber });
  drawText(ctx, `风险等级与天气已计入 · 失败后靠事故学习修复`, x + w - 24, y + 44, { size: 20, color: '#9DB8D2', align: 'right' });
  y += 70;
  rows.forEach((part, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const px = x + 24 + col * ((w - 48) / 2);
    const py = y + row * 38;
    const positive = part.delta >= 0;
    drawText(ctx, `· ${part.label}`, px, py, { size: 21, color: '#BCD4EA', maxWidth: (w - 48) / 2 - 92, minSize: 17 });
    drawText(ctx, `${positive ? '+' : ''}${(part.delta * 100).toFixed(2)}%`, px + (w - 48) / 2 - 12, py, { size: 21, weight: 700, color: positive ? COLORS.green : '#FF8B5C', align: 'right' });
  });
  y += rowCount * 38 + 20;

  // ---------------- 成就 ----------------
  const unlocked = Object.values(state.achievements).filter((a) => a.unlocked).length;
  const claimed = Object.values(state.achievements).filter((a) => a.claimed).length;
  drawText(ctx, `永久成就 · 已解锁 ${unlocked}/24 · 已领取 ${claimed}/24 · 全局产出 +${(stats.achievementBonus - 1) * 100 | 0}%`, x + 6, y + 28, { size: 25, weight: 800, color: '#E6F2FF', maxWidth: w - 12, minSize: 19 });
  y += 48;
  const aGap = 14;
  const aW = (w - aGap) / 2;
  ACHIEVEMENTS.forEach((a, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = x + col * (aW + aGap);
    const by = y + row * 188;
    const cur = state.achievements[a.id];
    const on = Boolean(cur?.unlocked);
    const done = Boolean(cur?.claimed);
    drawRoundRect(ctx, bx, by, aW, 172, { radius: 20, fill: on ? hexA(a.color, 0.08) : '#0A172A', stroke: on ? hexA(a.color, 0.5) : '#1D354E', lw: 1.8 });
    drawText(ctx, fitText(ctx, a.title, aW - 100, 24, 800, false, 18).text, bx + 20, by + 38, { size: 24, weight: 800, color: on ? a.color : '#6885A2' });
    drawText(ctx, done ? '已领取' : on ? '可领取' : '未解锁', bx + aW - 16, by + 38, { size: 18, color: done ? COLORS.green : on ? COLORS.amber : '#6885A2', align: 'right', weight: 700 });
    drawWrappedText(ctx, a.desc, bx + 20, by + 70, aW - 40, { size: 19, color: on ? '#B8D0E8' : '#5F7C99', maxLines: 2, lineHeight: 25 });
    drawText(ctx, `奖励 ${priceText(a.reward)}`, bx + 20, by + 148, { size: 18, color: on ? COLORS.amber : '#5F7C99', maxWidth: aW - 40, minSize: 15 });
    if (on && !done) ui.hit(`mgmt:ach:${a.id}`, bx + aW - 134, by + 118, 118, 42, () => {
      const r = hostSim.claimAchievement(a.id);
      host.sfx(r.ok ? 'cash' : 'error'); host.haptic('medium'); host.toast(r.ok ? `成就奖励已入账：${r.message}` : r.reason ?? '', r.ok ? COLORS.green : COLORS.amber); host.saveSoon();
    }, 'ach');
    if (on && !done) {
      drawRoundRect(ctx, bx + aW - 134, by + 118, 118, 42, { radius: 14, fill: COLORS.amber });
      drawText(ctx, '领取', bx + aW - 75, by + 145, { size: 20, weight: 800, color: '#0A1626', align: 'center' });
    }
  });
  y += Math.ceil(ACHIEVEMENTS.length / 2) * 188 + 30;
  ctx.restore();
  return y + scrollY;
}
