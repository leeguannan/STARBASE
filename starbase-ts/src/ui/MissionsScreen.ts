import {
  CONTRACT_GRADE_META, MISSION_TAG_LABEL, QUALIFICATION_THRESHOLDS, QUALIFICATION_TITLES,
} from '../config/contracts';
import { CREW, CREW_CLASS_META, CREW_ORDER } from '../config/crew';
import { COLORS } from '../config/theme';
import { drawText, drawRoundRect, drawLine, hexA, fitText, drawWrappedText, formatCompact } from '../render/CanvasKit';
import { crewBonusFor, crewBonusLabel, isSlotUnlocked, slotLabel } from '../core/formulas';
import type { CrewClass } from '../core/types';
import { drawIcon } from './Icons';
import { drawIconBadge, drawPanel, priceText, compact, type Ui, type UiHost } from './UIKit';
import { renderSubtabs } from './HangarScreen';
import { renderManagement } from './ManagementScreen';

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function renderMissions(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = 1080;
  const sim = host.sim;
  const state = host.state;
  const sub = host.subOf('missions');
  renderSubtabs(
    ui, 20, clipTop + 8, 1040,
    [
      { id: 'contracts', label: '商业合同', icon: 'contract' },
      { id: 'crew', label: '乘员专家', icon: 'crew' },
      { id: 'qualification', label: '航天资质', icon: 'medal' },
      { id: 'management', label: '经营管理', icon: 'shield' },
    ],
    sub,
    (id) => host.setSubtab('missions', id),
  );
  const listTop = clipTop + 94;
  if (sub === 'management') return renderManagement(ui, host, listTop, clipBottom, scrollY);
  const listH = clipBottom - listTop;
  ui.clipTop = listTop;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop, W, listH);
  ctx.clip();
  let y = listTop + 8 - scrollY;
  const x = 20;
  const w = 1040;

  if (sub === 'contracts') {
    // ---------------- 头部：常驻三槽 / 资质 / 紧急窗口 ----------------
    const active = state.contracts.filter((c) => c.status === 'active' || c.status === 'completed');
    const claimable = state.contracts.filter((c) => c.status === 'completed').length;
    const urgent = state.contracts.find((c) => c.urgent && c.status === 'active' && c.expiresAt !== null);
    drawPanel(ctx, x, y, w, 174, { radius: 26, accent: COLORS.amber, stroke: hexA(COLORS.amber, 0.34) });
    drawIconBadge(ctx, x + 66, y + 58, 34, 'contract', COLORS.amber, { glow: true });
    drawText(ctx, '商业合同调度台', x + 114, y + 48, { size: 33, weight: 800, color: COLORS.white });
    drawText(ctx, `常驻 ${active.length} / 3 槽 · 完成合同立即轮转 · 可领取 ${claimable} 份`, x + 114, y + 86, { size: 22, weight: 600, color: COLORS.textSoft, maxWidth: 680, minSize: 18 });
    drawRoundRect(ctx, x + w - 316, y + 26, 290, 62, { radius: 18, fill: 'rgba(242,184,75,0.1)', stroke: hexA(COLORS.amber, 0.45), lw: 1.8 });
    drawIcon(ctx, 'medal', x + w - 282, y + 57, 34, COLORS.amber, 2.8);
    drawText(ctx, `航天资质 Lv.${state.qualificationLevel}`, x + w - 160, y + 59, { size: 25, weight: 800, color: COLORS.amberBright, align: 'center', maxWidth: 210, minSize: 20 });
    const urgentText = urgent
      ? `紧急窗口进行中：${urgent.title} · 剩余 ${fmtClock((urgent.expiresAt ?? 0) - state.gameTimeSec)} · 溢价 ×2.2`
      : '紧急发射窗口：限时高倍溢价订单将随机刷新，完成后立刻轮转新合同';
    drawRoundRect(ctx, x + 22, y + 112, w - 44, 44, { radius: 14, fill: urgent ? 'rgba(255,107,107,0.12)' : 'rgba(9,23,42,0.6)', stroke: urgent ? hexA(COLORS.red, 0.55) : '#223D59', lw: 1.4 });
    drawIcon(ctx, urgent ? 'clock' : 'radar', x + 52, y + 134, 24, urgent ? COLORS.red : COLORS.cyan, 2.6);
    drawText(ctx, urgentText, x + 74, y + 135, { size: 20, weight: 700, color: urgent ? '#FFB8B8' : COLORS.textSoft, maxWidth: w - 118, minSize: 16 });
    y += 186;

    // ---------------- 3 个常驻合同槽 ----------------
    state.contracts.forEach((c, idx) => {
      const meta = CONTRACT_GRADE_META[c.grade];
      const h = 348;
      const done = c.status === 'completed';
      const expired = c.status === 'expired';
      const urgentNow = c.urgent && c.status === 'active';
      const accent = done ? COLORS.green : urgentNow ? COLORS.red : meta.color;
      drawPanel(ctx, x, y, w, h, { radius: 26, accent, stroke: hexA(accent, done ? 0.62 : 0.3), glow: done });
      // 等级徽章
      drawRoundRect(ctx, x + 24, y + 24, 72, 72, { radius: 20, fill: meta.fill, stroke: meta.color, lw: 2.4 });
      drawText(ctx, c.grade, x + 60, y + 62, { size: 42, weight: 800, color: meta.color, align: 'center', mono: true });
      // 标题与客户
      drawText(ctx, c.title, x + 114, y + 48, { size: 33, weight: 800, color: COLORS.white, maxWidth: 590, minSize: 25 });
      drawText(ctx, `${c.client} · 槽位 #${idx + 1} · ${meta.label}`, x + 114, y + 86, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: 600, minSize: 17 });
      // 右上角状态标
      if (done) {
        drawRoundRect(ctx, x + w - 214, y + 26, 188, 54, { radius: 18, fill: 'rgba(60,227,154,0.14)', stroke: hexA(COLORS.green, 0.72), lw: 2 });
        drawIcon(ctx, 'check', x + w - 180, y + 53, 28, COLORS.green, 3.2);
        drawText(ctx, '可领取奖励', x + w - 100, y + 55, { size: 24, weight: 800, color: COLORS.green, align: 'center' });
      } else if (expired) {
        drawRoundRect(ctx, x + w - 184, y + 26, 158, 52, { radius: 18, fill: '#122338', stroke: '#27415C', lw: 1.8 });
        drawText(ctx, '已过期', x + w - 105, y + 54, { size: 23, weight: 700, color: '#7A9AB8', align: 'center' });
      } else if (urgentNow) {
        const remain = (c.expiresAt ?? 0) - state.gameTimeSec;
        drawRoundRect(ctx, x + w - 224, y + 24, 198, 56, { radius: 18, fill: 'rgba(255,107,107,0.16)', stroke: hexA(COLORS.red, 0.8), lw: 2 });
        drawIcon(ctx, 'clock', x + w - 190, y + 52, 28, '#FFB8B8', 2.8);
        drawText(ctx, `紧急 ${fmtClock(remain)}`, x + w - 100, y + 54, { size: 23, weight: 800, color: '#FFD0D0', align: 'center', mono: false });
      }
      // 标签 chips
      const chips: Array<{ text: string; color: string; fill: string; stroke: string }> = [
        { text: MISSION_TAG_LABEL[c.tag], color: COLORS.cyan, fill: 'rgba(71,209,255,0.1)', stroke: hexA(COLORS.cyan, 0.4) },
        { text: `需 T${c.minTier}+ 火箭`, color: '#C6DCF0', fill: 'rgba(18,43,68,0.85)', stroke: '#27415C' },
      ];
      if (c.minPayloadTons > 0) chips.push({ text: `载荷 ≥${c.minPayloadTons}t`, color: '#C6DCF0', fill: 'rgba(18,43,68,0.85)', stroke: '#27415C' });
      if (c.urgent) chips.push({ text: '紧急窗口 ×2.2 溢价', color: COLORS.amberBright, fill: 'rgba(242,184,75,0.12)', stroke: hexA(COLORS.amber, 0.5) });
      let chipX = x + 24;
      for (const chip of chips) {
        const tw = fitText(ctx, chip.text, 260, 19, 700).width + 24;
        if (chipX + tw > x + w - 24) break;
        drawRoundRect(ctx, chipX, y + 106, tw, 36, { radius: 11, fill: chip.fill, stroke: chip.stroke, lw: 1.4 });
        drawText(ctx, chip.text, chipX + tw / 2, y + 125, { size: 19, weight: 700, color: chip.color, align: 'center' });
        chipX += tw + 8;
      }
      // 描述
      drawWrappedText(ctx, c.desc, x + 24, y + 168, w - 48, { size: 21, weight: 500, color: '#B7CDE4', maxLines: 1, lineHeight: 26 });
      // 进度
      const pct = Math.max(0, Math.min(1, c.progress / Math.max(1, c.count)));
      drawText(ctx, '任务进度', x + 24, y + 212, { size: 20, weight: 700, color: COLORS.textSoft });
      drawText(ctx, `${c.progress} / ${c.count}`, x + 716, y + 212, { size: 22, weight: 800, color: done ? COLORS.green : COLORS.cyan, align: 'right', mono: true });
      drawRoundRect(ctx, x + 24, y + 224, 692, 14, { radius: 7, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
      if (pct > 0) drawRoundRect(ctx, x + 24, y + 224, Math.max(14, 692 * pct), 14, { radius: 7, fill: done ? COLORS.green : urgentNow ? '#FF8C7A' : COLORS.cyan });
      // 奖励 chips
      const rewardY = y + 258;
      const rewards: Array<{ icon: 'cash' | 'science' | 'rep'; label: string; value: string; color: string }> = [
        { icon: 'cash', label: '资金', value: `+¥${compact(c.rewardCash)}`, color: COLORS.amber },
        { icon: 'science', label: '科研', value: `+${compact(c.rewardScience)}`, color: COLORS.cyan },
        { icon: 'rep', label: '声誉', value: `+${compact(c.rewardRep)}`, color: COLORS.green },
      ];
      let rx = x + 24;
      for (const rw of rewards) {
        const rwW = 198;
        drawRoundRect(ctx, rx, rewardY, rwW, 60, { radius: 16, fill: 'rgba(8,20,36,0.72)', stroke: hexA(rw.color, 0.26), lw: 1.5 });
        drawIcon(ctx, rw.icon, rx + 30, rewardY + 30, 28, rw.color, 2.6);
        drawText(ctx, rw.label, rx + 54, rewardY + 24, { size: 16, weight: 600, color: COLORS.textSoft });
        drawText(ctx, rw.value, rx + 54, rewardY + 47, { size: 23, weight: 800, color: rw.color, maxWidth: rwW - 64, minSize: 17 });
        rx += rwW + 10;
      }
      // 领取按钮
      const bw = 272;
      const bx = x + w - bw - 24;
      const by = y + h - 90;
      if (done) {
        ui.button({
          id: `contract:claim:${c.id}`,
          x: bx, y: by, w: bw, h: 68,
          label: '领取奖励', icon: 'check', variant: 'primary', pulse: 0.8,
          labelSize: 31,
          onClick: () => {
            const r = sim.claimContract(c.id);
            if (r.ok) {
              host.sfx('contract');
              host.haptic('medium');
              host.toast(r.message ?? '合同奖励已入账，新合同已轮转', COLORS.green);
              host.saveSoon();
            } else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
        });
      } else {
        const label = expired ? '窗口已关闭' : '等待对应发射';
        drawRoundRect(ctx, bx, by, bw, 68, { radius: 20, fill: '#122338', stroke: '#27415C', lw: 2 });
        drawIcon(ctx, expired ? 'lock' : 'rocket', bx + 42, by + 34, 30, '#7A9AB8', 2.8);
        drawText(ctx, label, bx + bw / 2 + 16, by + 36, { size: 25, weight: 800, color: '#7A9AB8', align: 'center', maxWidth: bw - 86, minSize: 20 });
      }
      y += h + 14;
    });
    drawText(ctx, '提示：使用满足「轨道标签 / 最低级别 / 有效载荷」的现役火箭发射，即可推进合同；紧急订单倒计时结束后自动轮转。', x + 10, y + 22, { size: 19, weight: 500, color: COLORS.textMuted, maxWidth: w - 20, minSize: 16 });
    y += 56;
  } else if (sub === 'crew') {
    const recruited = CREW_ORDER.filter((id) => state.crew[id]?.recruited).length;
    const onDuty = CREW_ORDER.filter((id) => state.crew[id]?.recruited && state.crew[id]?.assignedSlot).length;
    drawPanel(ctx, x, y, w, 150, { radius: 26, accent: COLORS.cyan, stroke: hexA(COLORS.cyan, 0.32) });
    drawIconBadge(ctx, x + 66, y + 54, 34, 'crew', COLORS.cyan);
    drawText(ctx, '星港乘员中心', x + 114, y + 48, { size: 33, weight: 800, color: COLORS.white });
    drawText(ctx, `已招募 ${recruited} / ${CREW_ORDER.length} 位专家 · 在岗 ${onDuty} 位 · 派驻至擅长岗位后加成即时生效`, x + 114, y + 88, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 17 });
    drawRoundRect(ctx, x + 24, y + 110, w - 48, 24, { radius: 12, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
    if (recruited > 0) drawRoundRect(ctx, x + 24, y + 110, Math.max(24, (w - 48) * (recruited / CREW_ORDER.length)), 24, { radius: 12, fill: COLORS.cyan });
    y += 162;

    for (const id of CREW_ORDER) {
      const def = CREW[id];
      const cs = state.crew[id];
      const recruitedNow = Boolean(cs?.recruited);
      const cls = CREW_CLASS_META[def.crewClass as CrewClass];
      const rec = sim.crewRecruitStatus(id);
      const up = sim.crewUpgradeStatus(id);
      const assigned = cs?.assignedSlot ?? null;
      const preferred = def.preferredSlot;
      const slotOk = isSlotUnlocked(state, preferred);
      const activeBonus = recruitedNow ? crewBonusForSafe(state, id) : 0;
      const fullBonus = def.baseBonus * Math.max(1, cs?.level ?? 1);
      const h = 344;
      drawPanel(ctx, x, y, w, h, {
        radius: 26,
        accent: assigned ? COLORS.green : cls.color,
        stroke: hexA(assigned ? COLORS.green : cls.color, assigned ? 0.5 : recruitedNow ? 0.32 : 0.2),
      });
      // 头像徽章
      const avX = x + 76;
      const avY = y + 76;
      drawRoundRect(ctx, avX - 50, avY - 50, 100, 100, { radius: 30, fill: hexA(cls.color, 0.12), stroke: hexA(cls.color, recruitedNow ? 0.8 : 0.4), lw: 2.4 });
      drawIcon(ctx, crewIconForClass(def.crewClass), avX, avY, 52, recruitedNow ? cls.color : '#7A9AB8', 2.8);
      // 姓名、头衔
      drawText(ctx, def.name, x + 144, y + 52, { size: 34, weight: 800, color: recruitedNow ? COLORS.white : '#C3D6E9', maxWidth: 300 });
      // 星级
      const stars = '★'.repeat(Math.max(0, cs?.level ?? 0)) + '☆'.repeat(Math.max(0, def.maxLevel - (cs?.level ?? 0)));
      drawText(ctx, stars, x + 302, y + 48, { size: 23, weight: 700, color: COLORS.amber, mono: false, maxWidth: 360, minSize: 14 });
      drawText(ctx, def.title, x + 144, y + 88, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: 620, minSize: 18 });
      // 职业 chip
      drawRoundRect(ctx, x + w - 202, y + 26, 180, 46, { radius: 15, fill: hexA(cls.color, 0.12), stroke: hexA(cls.color, 0.5), lw: 1.6 });
      drawText(ctx, cls.name, x + w - 112, y + 50, { size: 23, weight: 800, color: cls.color, align: 'center' });
      drawText(ctx, `稀有度 ${'✦'.repeat(def.rarity)}`, x + w - 28, y + 92, { size: 17, weight: 700, color: COLORS.textMuted, align: 'right', mono: false });
      // 简介
      drawWrappedText(ctx, def.desc, x + 26, y + 148, w - 52, { size: 20, weight: 500, color: '#B7CDE4', maxLines: 2, lineHeight: 25 });
      // 加成行
      drawRoundRect(ctx, x + 24, y + 196, w - 48, 52, { radius: 16, fill: assigned ? 'rgba(60,227,154,0.1)' : 'rgba(9,23,42,0.66)', stroke: assigned ? hexA(COLORS.green, 0.42) : '#223D59', lw: 1.5 });
      const effText = `派驻 ${slotLabel(preferred)}：${crewBonusLabel(id, Math.max(1, cs?.level ?? 1))}`;
      drawIcon(ctx, assigned ? 'check' : 'shield', x + 52, y + 222, 26, assigned ? COLORS.green : slotOk ? COLORS.cyan : COLORS.amber, 2.6);
      drawText(ctx, effText, x + 74, y + 224, { size: 22, weight: 700, color: assigned ? COLORS.green : '#CFE4F7', maxWidth: 560, minSize: 18 });
      if (!slotOk) {
        drawText(ctx, `需先解锁「${slotLabel(preferred)}」`, x + w - 26, y + 224, { size: 19, weight: 600, color: COLORS.amber, align: 'right' });
      } else if (assigned === preferred) {
        drawText(ctx, `已生效 +${Math.round(activeBonus * 100)}%`, x + w - 26, y + 224, { size: 21, weight: 800, color: COLORS.green, align: 'right' });
      } else if (recruitedNow) {
        drawText(ctx, `待命 · 可派驻`, x + w - 26, y + 224, { size: 20, weight: 600, color: COLORS.textMuted, align: 'right' });
      }
      // 底部操作行
      const btnY = y + 264;
      if (!recruitedNow) {
        ui.button({
          id: `crew:recruit:${id}`,
          x: x + w - 370, y: btnY, w: 346, h: 64,
          label: `招募 ${def.name}`,
          sub: rec.canRecruit ? priceText(rec.cost) + ' · 点击签约' : priceText(rec.cost) + (rec.reason ? ` · ${rec.reason}` : ''),
          variant: 'primary',
          disabled: !rec.canRecruit,
          icon: 'crew',
          labelSize: 25, subSize: 17,
          onClick: () => {
            const r = sim.recruitCrew(id);
            if (r.ok) {
              host.sfx('upgrade');
              host.haptic('medium');
              host.toast(`${def.name} 已加入星港乘员中心`, COLORS.green);
              host.saveSoon();
            } else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
        });
        drawText(ctx, `招募成本 ${priceText(rec.cost)} · 最高 ${def.maxLevel}★`, x + 30, btnY + 38, { size: 21, weight: 600, color: COLORS.textMuted, maxWidth: 560, minSize: 17 });
      } else {
        const assignLabel = assigned ? '撤下待命' : `派驻 ${slotLabel(preferred)}`;
        ui.button({
          id: `crew:assign:${id}`,
          x: x + 24, y: btnY, w: 286, h: 64,
          label: assignLabel, icon: assigned ? 'close' : 'check',
          variant: assigned ? 'ghost' : 'secondary',
          disabled: !assigned && !slotOk,
          onClick: () => {
            const r = sim.assignCrew(id);
            if (r.ok) {
              host.sfx('click');
              host.haptic('light');
              host.toast(r.message ?? `${def.name} 岗位已更新`, COLORS.green);
              host.saveSoon();
            } else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
          labelSize: 26,
        });
        ui.button({
          id: `crew:upgrade:${id}`,
          x: x + 322, y: btnY, w: 286, h: 64,
          label: up.level >= up.maxLevel ? '已满星' : '升星特训',
          sub: up.level >= up.maxLevel ? undefined : `${priceText({ cash: up.cost })} · Lv.${up.level}→${up.level + 1}`,
          variant: 'secondary',
          disabled: !up.canUpgrade,
          onClick: () => {
            const r = sim.upgradeCrew(id);
            if (r.ok) {
              host.sfx('upgrade');
              host.haptic('medium');
              host.toast(`${def.name} 升至 ${state.crew[id].level}★，派驻加成提升`, COLORS.green);
              host.saveSoon();
            } else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
          labelSize: up.level >= up.maxLevel ? 25 : 24, subSize: 18,
        });
        drawRoundRect(ctx, x + 620, btnY, w - 620 - 24, 64, { radius: 18, fill: assigned ? 'rgba(60,227,154,0.12)' : 'rgba(9,23,42,0.64)', stroke: assigned ? hexA(COLORS.green, 0.48) : '#223D59', lw: 1.6 });
        drawIcon(ctx, assigned ? 'shield' : 'clock', x + 660, btnY + 32, 28, assigned ? COLORS.green : COLORS.textMuted, 2.6);
        drawText(ctx, assigned ? `派驻中 · 实际加成 +${Math.round(activeBonus * 100)}%` : `待命中 · 满星可达 +${Math.round(fullBonus * 100)}%`, x + 686, btnY + 34, { size: 21, weight: 700, color: assigned ? COLORS.green : COLORS.textSoft, maxWidth: w - 686 - 36, minSize: 16 });
      }
      y += h + 12;
    }
    y += 10;
  } else {
    // ================= 航天局资质 =================
    const lv = state.qualificationLevel;
    const idx = Math.max(0, Math.min(9, lv - 1));
    const curThreshold = QUALIFICATION_THRESHOLDS[idx];
    const nextThreshold = idx < 9 ? QUALIFICATION_THRESHOLDS[idx + 1] : curThreshold;
    const rep = state.totalReputation;
    const pct = idx >= 9 ? 1 : Math.max(0, Math.min(1, (rep - curThreshold) / Math.max(1, nextThreshold - curThreshold)));
    drawPanel(ctx, x, y, w, 356, { radius: 28, accent: COLORS.amber, glow: true, stroke: hexA(COLORS.amber, 0.48) });
    drawRoundRect(ctx, x + 30, y + 34, 136, 136, { radius: 38, fill: 'rgba(242,184,75,0.12)', stroke: hexA(COLORS.amber, 0.78), lw: 3 });
    drawIcon(ctx, 'medal', x + 98, y + 100, 76, COLORS.amber, 2.8);
    drawText(ctx, `Lv.${lv}`, x + 98, y + 206, { size: 36, weight: 800, color: COLORS.amberBright, align: 'center', mono: true });
    drawText(ctx, '航天局资质等级', x + 194, y + 54, { size: 23, weight: 700, color: COLORS.cyan, letterSpacing: 1 });
    drawText(ctx, QUALIFICATION_TITLES[idx], x + 194, y + 106, { size: 42, weight: 800, color: COLORS.white, maxWidth: 590, minSize: 30 });
    drawText(ctx, `累计声誉 ${formatCompact(rep)}${idx < 9 ? ` / ${formatCompact(nextThreshold)}（距 Lv.${lv + 1} 还差 ${formatCompact(Math.max(0, nextThreshold - rep))}）` : ' · 已达最高资质'}`, x + 194, y + 148, { size: 23, weight: 600, color: COLORS.textSoft, maxWidth: w - 224, minSize: 18 });
    // 资质进度条
    drawRoundRect(ctx, x + 194, y + 174, w - 224, 22, { radius: 11, fill: '#0A192B', stroke: '#223D59', lw: 1.4 });
    if (pct > 0) drawRoundRect(ctx, x + 194, y + 174, Math.max(22, (w - 224) * pct), 22, { radius: 11, fill: COLORS.amber });
    drawText(ctx, `当前资质加成：合同奖励 ×${(1 + 0.06 * (lv - 1)).toFixed(2)} · 解锁更高溢价商业客户与特殊合同池`, x + 194, y + 232, { size: 22, weight: 700, color: COLORS.green, maxWidth: w - 224, minSize: 17 });
    drawRoundRect(ctx, x + 30, y + 262, w - 60, 64, { radius: 18, fill: 'rgba(9,23,42,0.66)', stroke: '#223D59', lw: 1.4 });
    drawIcon(ctx, 'rep', x + 66, y + 294, 30, COLORS.green, 2.6);
    drawText(ctx, '资质随累计声誉（非当前可用声誉）自动提升；完成合同、发射与星际远征均可积累声誉。', x + 94, y + 296, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: w - 144, minSize: 17 });
    y += 370;

    drawText(ctx, '十级资质晋升路线', x + 10, y + 26, { size: 29, weight: 800, color: COLORS.white });
    drawText(ctx, 'QUALIFICATION LADDER · Lv.1 → Lv.10', x + w - 10, y + 26, { size: 17, weight: 700, color: COLORS.cyan, align: 'right', mono: true, letterSpacing: 1.2 });
    y += 48;
    for (let i = 0; i < 10; i++) {
      const achieved = lv > i;
      const current = lv === i + 1;
      const rowH = 104;
      drawPanel(ctx, x, y, w, rowH, { radius: 22, accent: current ? COLORS.amber : achieved ? COLORS.green : undefined, stroke: current ? hexA(COLORS.amber, 0.6) : achieved ? hexA(COLORS.green, 0.3) : '#223D59', glow: current });
      drawRoundRect(ctx, x + 20, y + 22, 86, 60, { radius: 18, fill: current ? hexA(COLORS.amber, 0.18) : achieved ? hexA(COLORS.green, 0.12) : '#102338', stroke: current ? COLORS.amber : achieved ? hexA(COLORS.green, 0.6) : '#36536F', lw: 2 });
      drawText(ctx, `Lv.${i + 1}`, x + 63, y + 61, { size: 27, weight: 800, color: current ? COLORS.amberBright : achieved ? COLORS.green : '#8FAAC4', align: 'center', mono: true });
      drawText(ctx, QUALIFICATION_TITLES[i], x + 132, y + 48, { size: 30, weight: 800, color: current || achieved ? COLORS.white : '#9CB6D1', maxWidth: 560, minSize: 24 });
      drawText(ctx, i === 0 ? '初始资质 · 累计声誉门槛 0' : `累计声誉门槛 ${compact(QUALIFICATION_THRESHOLDS[i])} · 合同溢价 +${i * 6}%`, x + 132, y + 82, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: 620, minSize: 17 });
      if (current) {
        drawRoundRect(ctx, x + w - 186, y + 28, 162, 48, { radius: 16, fill: 'rgba(242,184,75,0.16)', stroke: hexA(COLORS.amber, 0.7), lw: 1.8 });
        drawText(ctx, '当前资质', x + w - 105, y + 52, { size: 23, weight: 800, color: COLORS.amberBright, align: 'center' });
      } else if (achieved) {
        drawIcon(ctx, 'check', x + w - 104, y + 52, 34, COLORS.green, 3.2);
        drawText(ctx, '已获得', x + w - 78, y + 53, { size: 21, weight: 700, color: COLORS.green, maxWidth: 68 });
      } else {
        drawIcon(ctx, 'lock', x + w - 104, y + 52, 32, '#7A9AB8', 2.8);
        drawText(ctx, '未解锁', x + w - 78, y + 53, { size: 21, weight: 700, color: '#7A9AB8', maxWidth: 68 });
      }
      y += rowH + 10;
    }
    y += 12;
  }
  ctx.restore();
  // y 已减去 scrollY：可滚动的总溢出量必须与当前滚动位置无关。
  return Math.max(0, y + scrollY + 12 - clipBottom);
}

function crewIconForClass(cls: string): Parameters<typeof drawIcon>[1] {
  switch (cls) {
    case 'designer': return 'tech-structure';
    case 'propulsion': return 'tech-propulsion';
    case 'assembly': return 'tech-automation';
    default: return 'flight';
  }
}

function crewBonusForSafe(state: UiHost['state'], id: string): number {
  return crewBonusFor(state, id);
}
