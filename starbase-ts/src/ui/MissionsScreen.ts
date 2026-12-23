import { ACHIEVEMENTS, RISK_TIERS, RISK_TIER_ORDER } from '../config/v3';
import { CONTRACT_GRADE_META, MISSION_TAG_LABEL, QUALIFICATION_THRESHOLDS, QUALIFICATION_TITLES } from '../config/contracts';
import { CREW, CREW_CLASS_META, CREW_ORDER } from '../config/crew';
import { COLORS } from '../config/theme';
import { crewBonusFor, crewBonusLabel, isSlotUnlocked, slotLabel } from '../core/formulas';
import type { CrewClass } from '../core/types';
import { drawText, drawRoundRect, hexA, formatCompact, type Ctx } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import type { Ui, UiHost } from './UIKit';
import { drawChip, drawMiniTabs, cardBg, iconTile, sectionTitle, chipFlow, money, textW } from './Widgets';

const GRADE_ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'];

function crewIcon(cls: string): IconName {
  switch (cls) {
    case 'designer': return 'tech-structure';
    case 'propulsion': return 'tech-propulsion';
    case 'assembly': return 'tech-automation';
    default: return 'flight';
  }
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

interface ActOpts {
  id: string; x: number; y: number; w: number; h: number; label: string; sub?: string;
  color?: string; enabled?: boolean; solid?: boolean; icon?: IconName; onTap: () => void;
}

/** 统一大操作按钮：实心主色（可点）/ 描边（次操作）/ 暗态（不可用不注册命中）。 */
function actionBtn(ctx: Ctx, ui: Ui, o: ActOpts): void {
  const pressed = ui.host.pressedId === o.id;
  const oy = pressed ? 2 : 0;
  const col = o.color ?? COLORS.amberBright;
  const solid = o.solid ?? true;
  const enabled = o.enabled ?? true;
  if (!enabled) {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, { radius: 22, fill: 'rgba(16,34,54,0.9)', stroke: 'rgba(90,125,160,0.35)', lw: 2 });
    drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h / 2 + 1, { size: 30, weight: 800, color: '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: o.w - 24, minSize: 22 });
    return;
  }
  if (solid) {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, {
      radius: 22, fill: col, stroke: hexA('#FFFFFF', 0.55), lw: 2.2,
      shadowColor: hexA(col, 0.32), shadowBlur: 16, shadowY: 4,
    });
  } else {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, {
      radius: 22, fill: pressed ? hexA(col, 0.26) : hexA(col, 0.1), stroke: hexA(col, 0.66), lw: 2.2,
    });
  }
  const ink = solid ? '#0A1626' : '#EAF7FF';
  const hasSub = Boolean(o.sub);
  if (hasSub) {
    drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h * 0.34, { size: 30, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 22, minSize: 23 });
    drawText(ctx, o.sub as string, o.x + o.w / 2, o.y + oy + o.h * 0.72, { size: 22, weight: 800, color: solid ? '#3A2A08' : '#BFE6FF', align: 'center', baseline: 'middle', maxWidth: o.w - 22, minSize: 17 });
  } else {
    if (o.icon) {
      const tw = textW(o.label, 30);
      const total = 34 + 8 + tw;
      const sx = o.x + (o.w - total) / 2;
      drawIcon(ctx, o.icon, sx + 15, o.y + oy + o.h / 2, 32, solid ? '#0A1626' : col, 2.8);
      drawText(ctx, o.label, sx + 42, o.y + oy + o.h / 2 + 1, { size: 30, weight: 900, color: ink, baseline: 'middle', maxWidth: o.w - 52, minSize: 22 });
    } else {
      drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h / 2 + 1, { size: 31, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 22, minSize: 23 });
    }
  }
  ui.hit(o.id, o.x, o.y, o.w, o.h, o.onTap, 'button');
}

/** 任务：合同 / 乘员 / 挑战 / 成就。 */
export function renderMissions(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const top = clipTop + 14;

  const crewLocked = !state.facilities.vab.built && state.launchesTotal < 2;
  const qualLocked = state.launchesTotal < 1;
  let sub = host.subOf('missions');
  if (sub === 'crew' && crewLocked) sub = 'contracts';
  if (sub === 'qualification' && qualLocked) sub = 'contracts';
  if (!['contracts', 'crew', 'qualification', 'management'].includes(sub)) sub = 'contracts';

  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) { ctx.beginPath(); ctx.moveTo(gx, clipTop); ctx.lineTo(gx, clipBottom); ctx.stroke(); }
  for (let gy = clipTop + ((scrollY % 54) + 54) % 54; gy < clipBottom; gy += 54) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.restore();

  iconTile(ctx, 60, top + 36, 36, 'missions', COLORS.amberBright);
  drawText(ctx, '任务', 112, top + 38, { size: 42, weight: 900, color: '#F2FAFF', baseline: 'middle' });
  const claimable = state.contracts.filter((c) => c.status === 'completed').length;
  if (claimable > 0) {
    const pulse = 0.6 + 0.4 * Math.sin(ui.time * 5);
    drawRoundRect(ctx, 230, top + 18, 54, 40, { radius: 20, fill: COLORS.amberBright, shadowColor: hexA(COLORS.amberBright, pulse * 0.6), shadowBlur: 14, shadowY: 0 });
    drawText(ctx, String(claimable), 257, top + 39, { size: 26, weight: 900, color: '#0A1626', align: 'center', baseline: 'middle' });
  }
  const subY = top + 86;
  drawMiniTabs(ctx, ui, 20, subY, 1040, [
    { id: 'contracts', label: '合同', icon: 'contract' },
    { id: 'crew', label: '乘员', icon: 'crew', locked: crewLocked },
    { id: 'qualification', label: '挑战', icon: 'medal', locked: qualLocked },
    { id: 'management', label: '成就', icon: 'star' },
  ], sub, (id) => host.setSubtab('missions', id), (id) => {
    host.sfx('error');
    host.toast(id === 'crew' ? '总装楼解锁' : '首次发射解锁', '#8FB4D4');
  });

  const listTop = subY + 86;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop + 6 - scrollY;

  if (sub === 'contracts') {
    const x = 24;
    const cw = W - 48;
    if (state.contracts.length === 0) {
      drawText(ctx, '暂无合同', W / 2, listTop + 120, { size: 30, weight: 700, color: '#7E9AB6', align: 'center', baseline: 'middle' });
      y += 200;
    }
    for (const c of state.contracts) {
      const meta = CONTRACT_GRADE_META[c.grade];
      const h = 174;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        const done = c.status === 'completed';
        const expired = c.status === 'expired';
        const urgentNow = c.urgent && c.status === 'active';
        const accent = done ? COLORS.green : urgentNow ? '#FF7A6B' : meta.color;
        cardBg(ctx, x, y, cw, h, { color: accent, active: done || urgentNow, dim: expired });
        // 等级徽章
        drawRoundRect(ctx, x + 22, y + 26, 84, 84, { radius: 24, fill: hexA(accent, 0.14), stroke: hexA(accent, done || urgentNow ? 0.9 : 0.55), lw: 2.6 });
        drawText(ctx, c.grade, x + 64, y + 70, { size: 48, weight: 900, color: accent, align: 'center', baseline: 'middle' });
        const ix = x + 126;
        const bx = x + cw - 248;
        const infoW = bx - ix - 16;
        drawText(ctx, c.title, ix, y + 48, { size: 34, weight: 900, color: done ? '#F2FAFF' : expired ? '#8FA8C0' : '#EAF7FF', baseline: 'middle', maxWidth: infoW, minSize: 26 });
        const chips: Array<{ text: string; color?: string }> = [
          { text: MISSION_TAG_LABEL[c.tag] ?? '任意', color: '#9FE0FF' },
          { text: `T${c.minTier}+`, color: '#C6DCF0' },
        ];
        if (c.minPayloadTons > 0) chips.push({ text: `≥${c.minPayloadTons}t`, color: '#C6DCF0' });
        if (urgentNow) chips.push({ text: `紧急 ×2.2`, color: '#FFB0A6' });
        chips.push({ text: `¥${formatCompact(c.rewardCash)}`, color: '#FFD98A' });
        chips.push({ text: `科${formatCompact(c.rewardScience)}`, color: '#9FE0FF' });
        chips.push({ text: `誉${formatCompact(c.rewardRep)}`, color: '#FFB3C4' });
        chipFlow(ctx, chips, ix, y + 74, infoW, { h: 38, size: 22, gapX: 7, gapY: 5 });
        // 进度条
        const pct = Math.max(0, Math.min(1, c.progress / Math.max(1, c.count)));
        const barW = infoW;
        drawRoundRect(ctx, ix, y + 140, barW, 12, { radius: 6, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
        if (pct > 0) drawRoundRect(ctx, ix, y + 140, Math.max(12, barW * pct), 12, { radius: 6, fill: done ? COLORS.green : urgentNow ? '#FF8A7A' : COLORS.cyan });
        drawText(ctx, `${c.progress}/${c.count}`, ix + barW, y + 126, { size: 21, weight: 800, color: done ? '#8CFFD2' : '#9FD8FF', align: 'right', baseline: 'middle' });
        if (urgentNow) drawText(ctx, fmtClock((c.expiresAt ?? 0) - state.gameTimeSec), ix + barW - 76, y + 126, { size: 21, weight: 800, color: '#FFB0A6', align: 'right', baseline: 'middle' });
        if (done) {
          actionBtn(ctx, ui, {
            id: `contract:claim:${c.id}`, x: bx, y: y + (h - 82) / 2, w: 224, h: 82, label: '领取', icon: 'gift', color: '#FFD36E',
            onTap: () => {
              const r = sim.claimContract(c.id);
              if (r.ok) { host.sfx('contract'); host.toast('奖励已入账', COLORS.green); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        } else {
          drawRoundRect(ctx, bx, y + (h - 70) / 2, 224, 70, { radius: 22, fill: 'rgba(12,28,46,0.85)', stroke: hexA(accent, 0.3), lw: 2 });
          drawIcon(ctx, expired ? 'lock' : 'rocket', bx + 52, y + h / 2, 32, expired ? '#6D89A6' : hexA(accent, 0.9), 2.7);
          drawText(ctx, expired ? '已过期' : '发射推进', bx + 128, y + h / 2 + 1, { size: 27, weight: 800, color: expired ? '#6D89A6' : hexA(accent, 0.95), align: 'center', baseline: 'middle', maxWidth: 156, minSize: 22 });
        }
      }
      y += h + 14;
    }
    y += 10;
  } else if (sub === 'crew') {
    const x = 24;
    const cw = W - 48;
    const recruited = CREW_ORDER.filter((id) => state.crew[id]?.recruited).length;
    drawChip(ctx, `已招募 ${recruited}/${CREW_ORDER.length}`, 28, y, { h: 46, size: 24, icon: 'crew', color: '#9FE0FF' });
    y += 60;
    for (const id of CREW_ORDER) {
      const def = CREW[id];
      const cs = state.crew[id];
      const isRec = Boolean(cs?.recruited);
      const cls = CREW_CLASS_META[def.crewClass as CrewClass];
      const rec = sim.crewRecruitStatus(id);
      const up = sim.crewUpgradeStatus(id);
      const assigned = cs?.assignedSlot ?? null;
      const preferred = def.preferredSlot;
      const slotOk = isSlotUnlocked(state, preferred);
      const level = Math.max(1, cs?.level ?? 1);
      const h = 188;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, h, { color: assigned ? COLORS.green : cls.color, active: Boolean(assigned), dim: !isRec && !rec.canRecruit });
        iconTile(ctx, x + 64, y + 66, 40, crewIcon(def.crewClass), cls.color, !isRec);
        const ix = x + 124;
        drawText(ctx, def.name, ix, y + 46, { size: 35, weight: 900, color: isRec ? '#F2FAFF' : '#C3D6E9', baseline: 'middle' });
        // 星级点
        const starX = ix + textW(def.name, 35) + 22;
        for (let s = 0; s < def.rarity; s++) {
          ctx.save();
          ctx.fillStyle = isRec ? COLORS.amberBright : '#8B6A32';
          ctx.beginPath();
          ctx.arc(starX + s * 20, y + 47, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // 职业标签紧随姓名星级之后，避免与右侧操作按钮重叠。
        const tagX = starX + def.rarity * 20 + 10;
        drawChip(ctx, cls.name, tagX, y + 24, { h: 38, size: 22, color: cls.color, fill: hexA(cls.color, 0.12), stroke: hexA(cls.color, 0.45) });

        let infoW: number;
        if (!isRec) {
          const bx = x + cw - 28 - 270;
          infoW = bx - ix - 14;
          const chips: Array<{ text: string; color?: string }> = [
            { text: `Lv.1/${def.maxLevel}`, color: '#9FD8FF' },
            { text: crewBonusLabel(id, 1), color: '#8CFFD2' },
            { text: `派驻 ${slotLabel(preferred)}`, color: '#C6DCF0' },
          ];
          chipFlow(ctx, chips, ix, y + 76, infoW, { h: 40, size: 23, gapX: 8, gapY: 6 });
          actionBtn(ctx, ui, {
            id: `crew:recruit:${id}`, x: bx, y: y + (h - 90) / 2, w: 270, h: 90, label: '招募', sub: priceTextShort(rec.cost), color: rec.canRecruit ? '#FFD36E' : '#6E8CA8', solid: rec.canRecruit, enabled: rec.canRecruit,
            onTap: () => {
              const r = sim.recruitCrew(id);
              if (r.ok) { host.sfx('build'); host.toast('已招募', COLORS.green); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        } else {
          const bw = 212;
          const gap = 10;
          const bx1 = x + cw - 24 - bw * 2 - gap;
          infoW = bx1 - ix - 14;
          const chips: Array<{ text: string; color?: string }> = [
            { text: `Lv.${level}/${def.maxLevel}`, color: '#9FD8FF' },
            { text: `加成 +${Math.round(crewBonusFor(state, id) * 100)}%`, color: assigned ? '#8CFFD2' : '#FFD98A' },
            { text: `派驻 ${slotLabel(preferred)}`, color: assigned ? '#8CFFD2' : '#C6DCF0' },
          ];
          if (assigned) chips.push({ text: '在岗', color: '#8CFFD2' });
          chipFlow(ctx, chips, ix, y + 76, infoW, { h: 40, size: 23, gapX: 8, gapY: 6 });
          const maxed = up.level >= up.maxLevel;
          actionBtn(ctx, ui, {
            id: `crew:assign:${id}`, x: bx1, y: y + (h - 82) / 2, w: bw, h: 82, label: assigned ? '待命' : '派驻', icon: assigned ? 'close' : 'check', color: assigned ? '#8FB4D4' : COLORS.cyan,
            solid: false, enabled: Boolean(assigned) || slotOk,
            onTap: () => {
              const r = sim.assignCrew(id);
              if (r.ok) { host.sfx('click'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
          actionBtn(ctx, ui, {
            id: `crew:upgrade:${id}`, x: bx1 + bw + gap, y: y + (h - 82) / 2, w: bw, h: 82,
            label: maxed ? '已满级' : '升级', sub: maxed ? undefined : money(up.cost), color: maxed ? '#8FA8C0' : up.canUpgrade ? '#FFD36E' : '#6E8CA8',
            solid: !maxed && up.canUpgrade, enabled: !maxed && up.canUpgrade,
            onTap: () => {
              const r = sim.upgradeCrew(id);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += h + 14;
    }
    y += 10;
  } else if (sub === 'qualification') {
    const x = 24;
    const cw = W - 48;
    // 资质概览
    const lv = Math.max(1, state.qualificationLevel);
    const idx = Math.min(9, lv - 1);
    const curThreshold = QUALIFICATION_THRESHOLDS[idx];
    const nextThreshold = idx < 9 ? QUALIFICATION_THRESHOLDS[idx + 1] : curThreshold;
    const rep = state.totalReputation;
    const pct = idx >= 9 ? 1 : Math.max(0, Math.min(1, (rep - curThreshold) / Math.max(1, nextThreshold - curThreshold)));
    cardBg(ctx, x, y, cw, 112, { color: COLORS.amber, active: true });
    iconTile(ctx, x + 64, y + 56, 38, 'medal', COLORS.amberBright);
    drawText(ctx, `Lv.${lv} ${QUALIFICATION_TITLES[idx]}`, x + 122, y + 38, { size: 34, weight: 900, color: '#FFE9B0', baseline: 'middle', maxWidth: 420, minSize: 26 });
    drawRoundRect(ctx, x + 122, y + 70, 420, 14, { radius: 7, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
    if (pct > 0) drawRoundRect(ctx, x + 122, y + 70, Math.max(14, 420 * pct), 14, { radius: 7, fill: COLORS.amberBright });
    drawChip(ctx, idx >= 9 ? `声誉 ${formatCompact(rep)}` : `声誉 ${formatCompact(rep)}/${formatCompact(nextThreshold)}`, x + cw - 28 - Math.ceil(textW(idx >= 9 ? `声誉 ${formatCompact(rep)}` : `声誉 ${formatCompact(rep)}/${formatCompact(nextThreshold)}`, 23) + 24), y + 34, { h: 42, size: 23, color: '#FFE2A6', icon: 'rep', stroke: 'rgba(242,184,75,0.42)' });
    y += 128;

    // 高风险挑战
    y = sectionTitle(ctx, '高风险任务', x + 4, y, '#FFB36B') + 2;
    for (const tier of RISK_TIER_ORDER) {
      if (tier === 0) continue;
      const def = RISK_TIERS[tier];
      const on = state.riskTier === tier;
      const h = 128;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, h, { color: def.color, active: on });
        const bx = x + cw - 24 - 210;
        const ix = x + 26;
        drawRoundRect(ctx, ix, y + 28, 72, 72, { radius: 22, fill: hexA(def.color, 0.16), stroke: hexA(def.color, on ? 0.95 : 0.5), lw: 2.4 });
        drawText(ctx, GRADE_ROMAN[tier - 1], ix + 36, y + 65, { size: 36, weight: 900, color: def.color, align: 'center', baseline: 'middle' });
        drawText(ctx, `高危 ${GRADE_ROMAN[tier - 1]}`, ix + 88, y + 46, { size: 33, weight: 900, color: '#F2FAFF', baseline: 'middle' });
        const chips: Array<{ text: string; color?: string }> = [
          { text: `收益 ×${def.revenueMult}`, color: '#FFD98A' },
          { text: `成功 ${Math.round(def.successMod * 100)}%`, color: '#FFB0A6' },
          { text: `押金 ${Math.round(def.depositRate * 100)}%`, color: '#C6DCF0' },
          { text: `失败 -${def.repLoss}誉`, color: '#C6DCF0' },
        ];
        chipFlow(ctx, chips, ix + 88, y + 70, bx - ix - 88 - 14, { h: 38, size: 22, gapX: 8, gapY: 5 });
        actionBtn(ctx, ui, {
          id: `risk:set:${tier}`, x: bx, y: y + (h - 76) / 2, w: 210, h: 76, label: on ? '已启用' : '启用', icon: on ? 'check' : undefined, color: on ? '#3CE39A' : def.color, solid: !on,
          onTap: () => {
            const r = sim.setRiskTier(tier);
            if (r.ok) { host.toast(`高危 ${GRADE_ROMAN[tier - 1]} 已启用`, def.color); host.saveSoon(); }
            else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
          },
        });
      }
      y += h + 12;
    }
    y += 10;

    // 一指小游戏入口
    y = sectionTitle(ctx, '试飞挑战', x + 4, y, '#7FE3FF') + 2;
    const minis: Array<{ id: string; label: string; icon: IconName; color: string; chips: string[]; locked: boolean; action: () => void }> = [
      { id: 'challenge:flight', label: '模拟发射', icon: 'flight', color: COLORS.cyan, chips: ['轻点抛级', '保底科研'], locked: false, action: () => host.startChallenge('flight') },
      { id: 'challenge:landing', label: '模拟回收', icon: 'landing', color: COLORS.green, chips: ['按住反推', '左右对准'], locked: !state.facilities.asds.built, action: () => host.startChallenge('landing') },
    ];
    for (const m of minis) {
      const h = 124;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, h, { color: m.color, active: !m.locked, dim: m.locked });
        iconTile(ctx, x + 66, y + 62, 40, m.icon, m.color, m.locked);
        const ix = x + 126;
        drawText(ctx, m.label, ix, y + 44, { size: 33, weight: 900, color: m.locked ? '#8FA8C0' : '#F2FAFF', baseline: 'middle' });
        chipFlow(ctx, m.chips.map((t) => ({ text: t, color: m.locked ? '#6F8CA8' : '#C6E8FF' })), ix, y + 68, 520, { h: 38, size: 22, gapX: 8 });
        if (m.locked) {
          actionBtn(ctx, ui, { id: m.id, x: x + cw - 24 - 210, y: y + 24, w: 210, h: 76, label: '未解锁', icon: 'lock', enabled: false, onTap: () => {} });
        } else {
          actionBtn(ctx, ui, {
            id: m.id, x: x + cw - 24 - 210, y: y + 24, w: 210, h: 76, label: '开始', icon: 'rocket', color: m.color, solid: true,
            onTap: m.action,
          });
        }
      }
      y += h + 12;
    }
    y += 10;

    // 资质晋升（紧凑阶梯）
    y = sectionTitle(ctx, '资质阶梯', x + 4, y, '#8FB4D4') + 2;
    for (let i = 0; i < 10; i++) {
      const achieved = lv > i;
      const current = lv === i + 1;
      const rh = 72;
      if (y + rh > listTop - 30 && y < clipBottom + 30) {
        drawRoundRect(ctx, x, y, cw, rh, {
          radius: 20, fill: current ? 'rgba(242,184,75,0.14)' : achieved ? 'rgba(60,227,154,0.07)' : 'rgba(10,24,42,0.8)',
          stroke: current ? hexA(COLORS.amberBright, 0.7) : achieved ? hexA(COLORS.green, 0.3) : 'rgba(80,110,140,0.3)', lw: current ? 2.4 : 1.8,
        });
        drawRoundRect(ctx, x + 16, y + 14, 86, 44, { radius: 14, fill: current ? hexA(COLORS.amberBright, 0.2) : achieved ? hexA(COLORS.green, 0.12) : '#102338' });
        drawText(ctx, `Lv.${i + 1}`, x + 59, y + 37, { size: 25, weight: 800, color: current ? COLORS.amberBright : achieved ? COLORS.green : '#8FAAC4', align: 'center', baseline: 'middle' });
        drawText(ctx, QUALIFICATION_TITLES[i], x + 122, y + 37, { size: 28, weight: 800, color: current || achieved ? '#F2FAFF' : '#9CB6D1', baseline: 'middle', maxWidth: 520, minSize: 22 });
        const rightTxt = i === 0 ? '誉 0' : `誉 ${formatCompact(QUALIFICATION_THRESHOLDS[i])}`;
        drawText(ctx, rightTxt, x + cw - 100, y + 37, { size: 24, weight: 800, color: current ? COLORS.amberBright : achieved ? '#8CFFD2' : '#8FAAC4', align: 'right', baseline: 'middle' });
        if (achieved) drawIcon(ctx, 'check', x + cw - 52, y + 36, 30, COLORS.green, 3.2);
        else if (!current) drawIcon(ctx, 'lock', x + cw - 52, y + 36, 28, '#6D89A6', 2.6);
      }
      y += rh + 8;
    }
    y += 10;
  } else {
    // 成就图鉴（2 列）
    const x = 24;
    const gap = 12;
    const aw = (W - 48 - gap) / 2;
    const ah = 158;
    const unlocked = Object.values(state.achievements).filter((a) => a.unlocked).length;
    const claimed = Object.values(state.achievements).filter((a) => a.claimed).length;
    drawChip(ctx, `已领 ${claimed}/${ACHIEVEMENTS.length}`, x + 4, y, { h: 46, size: 24, icon: 'star', color: '#FFE2A6' });
    drawChip(ctx, `全局 +${((stats.achievementBonus - 1) * 100).toFixed(1)}%`, x + 224, y, { h: 46, size: 24, icon: 'boost', color: '#8CFFD2' });
    y += 60;
    const rows = Math.ceil(ACHIEVEMENTS.length / 2);
    for (let i = 0; i < ACHIEVEMENTS.length; i++) {
      const a = ACHIEVEMENTS[i];
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = x + col * (aw + gap);
      const by = y + row * (ah + 12);
      if (by + ah < listTop - 30 || by > clipBottom + 30) continue;
      const cur = state.achievements[a.id];
      const on = Boolean(cur?.unlocked);
      const done = Boolean(cur?.claimed);
      drawRoundRect(ctx, bx, by, aw, ah, {
        radius: 24, fill: on ? hexA(a.color, done ? 0.07 : 0.13) : 'rgba(10,23,42,0.8)',
        stroke: on ? hexA(a.color, done ? 0.3 : 0.72) : 'rgba(70,100,130,0.3)', lw: on && !done ? 2.4 : 1.8,
      });
      iconTile(ctx, bx + 48, by + 48, 30, on ? 'star' : 'lock', a.color, !on);
      drawText(ctx, a.title, bx + 92, by + 47, { size: 30, weight: 900, color: on ? '#F2FAFF' : '#6E8CA8', baseline: 'middle', maxWidth: aw - 110, minSize: 23 });
      // 奖励胶囊
      const chips: Array<{ text: string; color?: string }> = [];
      if (a.reward.cash) chips.push({ text: `¥${formatCompact(a.reward.cash)}`, color: on ? '#FFD98A' : '#6E8CA8' });
      if (a.reward.science) chips.push({ text: `科${formatCompact(a.reward.science)}`, color: on ? '#9FE0FF' : '#6E8CA8' });
      if (a.reward.rep) chips.push({ text: `誉${formatCompact(a.reward.rep)}`, color: on ? '#FFB3C4' : '#6E8CA8' });
      chipFlow(ctx, chips, bx + 24, by + 94, aw - 48, { h: 36, size: 21, gapX: 6, gapY: 4 });
      if (done) {
        drawIcon(ctx, 'check', bx + aw - 46, by + 46, 30, COLORS.green, 3.2);
      } else if (on) {
        actionBtn(ctx, ui, {
          id: `achievement:claim:${a.id}`, x: bx + aw - 144, y: by + ah - 58, w: 124, h: 44, label: '领取', color: '#FFD36E',
          onTap: () => {
            const r = sim.claimAchievement(a.id);
            if (r.ok) { host.sfx('contract'); host.toast('奖励已入账', COLORS.green); host.saveSoon(); }
            else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
          },
        });
      }
    }
    y += rows * (ah + 12) + 16;
  }

  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;
  return Math.max(0, y + scrollY - listTop + 22);
}

function priceTextShort(cost: { cash?: number; science?: number; rep?: number }): string {
  const parts: string[] = [];
  if (cost.cash && cost.cash > 0) parts.push(money(cost.cash));
  if (cost.science && cost.science > 0) parts.push(`科${formatCompact(Math.ceil(cost.science))}`);
  if (cost.rep && cost.rep > 0) parts.push(`誉${formatCompact(Math.ceil(cost.rep))}`);
  return parts.join(' ') || '免费';
}
