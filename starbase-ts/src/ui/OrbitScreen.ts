import { EXPEDITIONS, EXPEDITION_ORDER, SKINS } from '../config/expeditions';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { COLORS } from '../config/theme';
import { prestigeEligible, prestigeGain } from '../core/formulas';
import type { ExpeditionId, StationModuleId } from '../core/types';
import { drawText, drawRoundRect, hexA, formatCompact, type Ctx } from '../render/CanvasKit';
import { drawIcon, type IconName } from './Icons';
import type { Ui, UiHost } from './UIKit';
import { drawChip, drawMiniTabs, cardBg, iconTile, sectionTitle, chipFlow, money, textW, drawBatchPills } from './Widgets';

const MODULE_ICON: Record<StationModuleId, IconName> = {
  core: 'core', solar: 'solar', lab: 'lab', refuel: 'refuel', obs: 'obs', ttcd: 'ttcd',
};

const PASSIVE_SHORT: Record<string, string> = {
  allRevenue: '全港收益', scienceGain: '科研产出', repGain: '声誉获取', stationIncome: '站收', offlineCapHours: '离线上限',
};

function passiveLabel(bonus: { key: string; value: number }): string {
  if (bonus.key === 'offlineCapHours') return `${PASSIVE_SHORT[bonus.key]} +${bonus.value}h`;
  return `${PASSIVE_SHORT[bonus.key]} +${Math.round(bonus.value * 100)}%`;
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

/** 轨道站：空间站 / 远征 / 新纪元。 */
export function renderOrbit(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const top = clipTop + 14;

  let sub = host.subOf('orbit');
  if (!['station', 'expeditions', 'prestige'].includes(sub)) sub = 'station';
  const expLocked = !state.facilities.vab.built && state.launchesTotal < 4;

  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) { ctx.beginPath(); ctx.moveTo(gx, clipTop); ctx.lineTo(gx, clipBottom); ctx.stroke(); }
  for (let gy = clipTop + ((scrollY % 54) + 54) % 54; gy < clipBottom; gy += 54) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.restore();

  iconTile(ctx, 60, top + 36, 36, 'orbit', COLORS.cyan);
  drawText(ctx, '轨道站', 112, top + 38, { size: 42, weight: 900, color: '#F2FAFF', baseline: 'middle' });
  drawChip(ctx, `纪元 ${state.era}`, W - 28 - 118, top + 16, { h: 42, size: 23, color: '#FFE2A6', icon: 'prestige', fill: 'rgba(242,184,75,0.1)', stroke: 'rgba(242,184,75,0.38)' });

  const subY = top + 86;
  drawMiniTabs(ctx, ui, 20, subY, 1040, [
    { id: 'station', label: '空间站', icon: 'station' },
    { id: 'expeditions', label: '远征', icon: 'satellite', locked: expLocked },
    { id: 'prestige', label: '新纪元', icon: 'prestige' },
  ], sub, (id) => host.setSubtab('orbit', id), () => {
    host.sfx('error');
    host.toast('机库解锁后开启', '#8FB4D4');
  });

  const listTop = subY + 86;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop + 6 - scrollY;
  const x = 24;
  const cw = W - 48;

  if (sub === 'station') {
    // 站收总览胶囊
    drawChip(ctx, `站收 +¥${formatCompact(stats.stationCashPerMin)}/分`, x + 2, y, { h: 46, size: 24, icon: 'cash', color: '#8CFFD2' });
    drawChip(ctx, `+科${formatCompact(stats.stationSciencePerMin)}/分`, x + 286, y, { h: 46, size: 24, icon: 'science', color: '#9FE0FF' });
    y += 62;
    for (const id of STATION_MODULE_ORDER) {
      const def = STATION_MODULES[id];
      const st = sim.stationStatus(id);
      const built = st.built;
      const h = built ? 186 : 150;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        const color = '#6FD8FF';
        cardBg(ctx, x, y, cw, h, { color, active: built && st.canUpgrade, dim: !built && !st.canBuild });
        iconTile(ctx, x + 58, y + 56, 34, MODULE_ICON[id], color, !built);
        const bx = x + cw - 24 - 176;
        drawText(ctx, def.shortName, x + 106, y + 42, { size: 33, weight: 900, color: built ? '#F2FAFF' : '#C3D6E9', baseline: 'middle', maxWidth: bx - x - 116, minSize: 26 });
        if (built) {
          const up = sim.stationBatchUpgradeStatus(id, host.batch);
          const maxed = st.level >= def.maxLevel || up.levels <= 0 && up.cash <= 0 && up.science <= 0;
          const chips: Array<{ text: string; color?: string }> = [{ text: `Lv.${st.level}/${def.maxLevel}`, color: '#9FE0FF' }];
          if (maxed) chips.push({ text: '已满级', color: '#8CFFD2' });
          else if (host.batch === 1) chips.push({ text: money(st.upgradeCost.cash), color: up.affordable ? '#FFD98A' : '#8FA8C0' });
          else chips.push({ text: `+${up.levels}级 ¥${formatCompact(up.cash)}`, color: up.affordable ? '#FFD98A' : '#8FA8C0' });
          if (!maxed && up.science > 0) chips.push({ text: `科${formatCompact(Math.ceil(up.science))}`, color: st.upgradeCost.science <= state.science ? '#9FE0FF' : '#8FA8C0' });
          chipFlow(ctx, chips, x + 106, y + 66, bx - x - 106 - 12, { h: 40, size: 23, gapX: 8, gapY: 6 });
          const income: Array<{ text: string; color?: string }> = [
            { text: `+¥${formatCompact(def.cashPerMin * st.level)}/分`, color: '#FFD98A' },
            { text: `+科${(def.sciencePerMin * st.level).toFixed(1)}/分`, color: '#9FE0FF' },
            { text: `+誉${(def.repPerMin * st.level).toFixed(2)}/分`, color: '#FFB3C4' },
          ];
          chipFlow(ctx, income, x + 24, y + 126, cw - 48, { h: 42, size: 24, gapX: 8, gapY: 6 });
          const can = up.affordable && up.levels > 0;
          drawBigBtn(ctx, ui, {
            id: `station:upgrade:${id}`, x: bx, y: y + 24, w: 176, h: 70, label: '升级', sub: maxed ? 'MAX' : money(up.cash), color: can ? '#FFD36E' : '#6E8CA8', solid: can, enabled: can,
            onTap: () => {
              const r = sim.upgradeStationModuleBatch(id, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        } else {
          const chips: Array<{ text: string; color?: string }> = [
            { text: `¥${formatCompact(def.buildCash)}`, color: st.canBuild ? '#FFD98A' : '#8FA8C0' },
            { text: `科${formatCompact(def.buildScience)}`, color: state.science >= def.buildScience ? '#9FE0FF' : '#8FA8C0' },
            { text: `誉${formatCompact(def.buildRep)}`, color: state.reputation >= def.buildRep ? '#FFB3C4' : '#8FA8C0' },
          ];
          chipFlow(ctx, chips, x + 106, y + 66, bx - x - 106 - 12, { h: 40, size: 23, gapX: 8, gapY: 6 });
          drawChip(ctx, `+¥${formatCompact(def.cashPerMin)}/分`, x + 24, y + 102, { h: 34, size: 21, color: '#8CFFD2' });
          drawBigBtn(ctx, ui, {
            id: `station:build:${id}`, x: bx, y: y + 24, w: 176, h: 70, label: '建造', sub: money(def.buildCash), color: st.canBuild ? '#FFD36E' : '#6E8CA8', solid: st.canBuild, enabled: st.canBuild,
            onTap: () => {
              const r = sim.buildStationModule(id);
              if (r.ok) { host.sfx('build'); host.haptic('medium'); host.toast(`${def.shortName} 已入轨`, COLORS.green); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += h + 14;
    }
    if (state.station.core.built) {
      y += 2;
      drawBatchPills(ctx, ui, x + 2, y, host.batch, (b) => host.setBatch(b), cw - 4);
      y += 66;
    }
    y += 10;
  } else if (sub === 'expeditions') {
    if (expLocked) {
      drawChip(ctx, '机库解锁后开启', x + 4, y, { h: 46, size: 24, icon: 'lock', color: '#8FB4D4' });
      y += 70;
    } else {
      for (const id of EXPEDITION_ORDER) {
        const def = EXPEDITIONS[id];
        const st = sim.expeditionInfo(id);
        const es = state.expeditions[id];
        const tons = es?.tons ?? 0;
        const segs = es?.segmentsBuilt ?? 0;
        const h = 196;
        if (y + h > listTop - 30 && y < clipBottom + 30) {
          const color = st.completed ? COLORS.green : st.active ? COLORS.cyan : st.unlocked ? COLORS.amber : '#6E8CA8';
          cardBg(ctx, x, y, cw, h, { color, active: st.active || st.completed, dim: !st.unlocked });
          iconTile(ctx, x + 58, y + 54, 34, expIcon(id), color, !st.unlocked);
          const bx = x + cw - 24 - 164;
          drawText(ctx, def.name, x + 106, y + 42, { size: 32, weight: 900, color: st.unlocked ? '#F2FAFF' : '#8FA8C0', baseline: 'middle', maxWidth: bx - x - 116, minSize: 25 });
          const chips: Array<{ text: string; color?: string }> = [{ text: `T${def.minTier}+`, color: '#C6DCF0' }];
          if (st.unlocked) {
            chips.push({ text: `段 ${segs}/3`, color: st.completed ? '#8CFFD2' : '#9FE0FF' });
            chips.push({ text: `¥${formatCompact(def.rewardCash)}`, color: '#FFD98A' });
            chips.push({ text: `科${formatCompact(def.rewardScience)}`, color: '#9FE0FF' });
            chips.push({ text: passiveLabel(def.permanentBonus), color: '#8CFFD2' });
          } else {
            chips.push({ text: st.reason || '未解锁', color: '#8FA8C0' });
          }
          chipFlow(ctx, chips, x + 106, y + 66, bx - x - 106 - 12, { h: 38, size: 22, gapX: 7, gapY: 5 });
          // 吨位进度
          const pct = Math.max(0, Math.min(1, tons / Math.max(1, def.requiredTons)));
          const barW = cw - 48;
          drawRoundRect(ctx, x + 24, y + 146, barW, 14, { radius: 7, fill: '#0A192B', stroke: '#223D59', lw: 1.2 });
          if (pct > 0) drawRoundRect(ctx, x + 24, y + 146, Math.max(14, barW * pct), 14, { radius: 7, fill: st.completed ? COLORS.green : color });
          for (let i = 1; i < 3; i++) {
            const sx = x + 24 + barW * (i / 3);
            drawRoundRect(ctx, sx - 1.5, y + 143, 3, 20, { radius: 1.5, fill: '#0A1626' });
          }
          drawText(ctx, `${tons.toFixed(1)} / ${def.requiredTons} 吨`, x + cw - 24, y + 128, { size: 23, weight: 800, color: st.unlocked ? '#BFE6FF' : '#6E8CA8', align: 'right', baseline: 'middle' });
          if (st.active) drawText(ctx, '补给中', x + 24, y + 128, { size: 23, weight: 800, color: COLORS.cyan, baseline: 'middle' });
          else if (st.completed) drawText(ctx, '已达成', x + 24, y + 128, { size: 23, weight: 800, color: COLORS.green, baseline: 'middle' });
          drawBigBtn(ctx, ui, {
            id: `expedition:${id}`, x: bx, y: y + 24, w: 164, h: 68,
            label: st.completed ? '达成' : st.active ? '补给' : st.unlocked ? '发射' : '未解锁',
            icon: st.completed ? 'check' : st.unlocked ? 'rocket' : 'lock',
            color: st.completed ? COLORS.green : st.active ? COLORS.cyan : st.unlocked ? COLORS.amberBright : '#6E8CA8',
            solid: st.active, enabled: st.unlocked && !st.completed,
            onTap: () => { host.switchTab('home'); host.toast(`${def.name} · 等待发射补给`, color); },
          });
        }
        y += h + 14;
      }
      y += 10;
    }
  } else {
    // 新纪元
    const eligible = prestigeEligible(state);
    const gain = prestigeGain(state);
    cardBg(ctx, x, y, cw, 356, { color: COLORS.amber, active: eligible });
    drawIcon(ctx, 'prestige', x + 62, y + 62, 60, COLORS.amberBright, 2.8);
    drawText(ctx, `第 ${state.era} 纪元`, x + 116, y + 46, { size: 36, weight: 900, color: '#FFE9B0', baseline: 'middle' });
    drawText(ctx, `勋章 ${state.medals} · 收益 ×${(stats.medalBonus).toFixed(2)}`, x + 116, y + 88, { size: 26, weight: 800, color: '#C6E8FF', baseline: 'middle', maxWidth: cw - 140, minSize: 20 });
    const rows: Array<{ icon: IconName; text: string; color: string }> = [
      { icon: 'prestige', text: eligible ? `可得勋章 +${gain}` : '需完成 月球基地 / 火星前哨', color: eligible ? '#FFD36E' : '#8FB4D4' },
      { icon: 'star', text: `勋章 ${state.medals} → ${state.medals + gain}`, color: '#FFE2A6' },
      { icon: 'boost', text: `永久收益 ×${(1 + 0.12 * state.medals).toFixed(2)} → ×${(1 + 0.12 * (state.medals + gain)).toFixed(2)}`, color: '#8CFFD2' },
    ];
    rows.forEach((r, i) => {
      const ry = y + 128 + i * 40;
      drawIcon(ctx, r.icon, x + 46, ry, 30, r.color, 2.8);
      drawText(ctx, r.text, x + 76, ry + 1, { size: 27, weight: 800, color: r.color, baseline: 'middle', maxWidth: cw - 100, minSize: 21 });
    });
    drawBigBtn(ctx, ui, {
      id: 'prestige:open', x: x + 24, y: y + 258, w: cw - 48, h: 78, label: eligible ? '开启新纪元' : '未解锁', icon: eligible ? 'prestige' : 'lock', color: eligible ? '#FFD36E' : '#6E8CA8', solid: eligible, enabled: eligible,
      onTap: () => host.requestPrestige(),
    });
    y += 372;

    y = sectionTitle(ctx, '星港涂装', x + 4, y, '#8FB4D4') + 4;
    for (const sk of SKINS) {
      const unlocked = state.era >= sk.minEra;
      const active = state.activeSkinId === sk.id;
      const rh = 92;
      if (y + rh > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, rh, { color: sk.glow, active, dim: !unlocked });
        drawRoundRect(ctx, x + 22, y + 22, 72, 48, { radius: 16, fill: hexA(sk.glow, unlocked ? 0.22 : 0.06), stroke: hexA(sk.glow, unlocked ? 0.8 : 0.3), lw: 2.4 });
        drawRoundRect(ctx, x + 36, y + 32, 44, 28, { radius: 10, fill: hexA(sk.accent, unlocked ? 0.85 : 0.3) });
        drawText(ctx, sk.name, x + 112, y + 47, { size: 30, weight: 800, color: unlocked ? '#F2FAFF' : '#7E9AB6', baseline: 'middle', maxWidth: 300, minSize: 24 });
        const bx = x + cw - 24 - 152;
        if (!unlocked) {
          drawChip(ctx, `纪元 ${sk.minEra}`, bx + 36, y + 24, { h: 44, size: 23, icon: 'lock', color: '#7E9AB6', fill: 'rgba(16,34,54,0.8)', stroke: 'rgba(90,125,160,0.3)' });
        } else if (active) {
          drawChip(ctx, '使用中', bx + 30, y + 24, { h: 44, size: 23, icon: 'check', color: '#8CFFD2', fill: 'rgba(60,227,154,0.12)', stroke: 'rgba(60,227,154,0.5)' });
        } else {
          drawBigBtn(ctx, ui, {
            id: `orbit:skin:${sk.id}`, x: bx, y: y + 14, w: 152, h: 64, label: '启用', color: sk.glow, solid: true,
            onTap: () => {
              const r = sim.selectSkin(sk.id);
              if (r.ok) { host.sfx('click'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            },
          });
        }
      }
      y += rh + 10;
    }
    y += 12;
  }

  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;
  return Math.max(0, y + scrollY - listTop + 22);
}

interface BigBtnOpts {
  id: string; x: number; y: number; w: number; h: number; label: string; sub?: string;
  color?: string; enabled?: boolean; solid?: boolean; icon?: IconName; onTap: () => void;
}

function drawBigBtn(ctx: Ctx, ui: Ui, o: BigBtnOpts): void {
  const pressed = ui.host.pressedId === o.id;
  const oy = pressed ? 2 : 0;
  const col = o.color ?? '#FFD36E';
  const solid = o.solid ?? true;
  const enabled = o.enabled ?? true;
  if (!enabled) {
    drawRoundRect(ctx, o.x, o.y, o.w, o.h, { radius: 20, fill: 'rgba(16,34,54,0.9)', stroke: 'rgba(90,125,160,0.32)', lw: 2 });
    drawText(ctx, o.label, o.x + o.w / 2, o.y + o.h / 2 + 1, { size: 27, weight: 800, color: '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: o.w - 20, minSize: 20 });
    return;
  }
  if (solid) {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 20, fill: col, stroke: hexA('#FFFFFF', 0.5), lw: 2, shadowColor: hexA(col, 0.3), shadowBlur: 12, shadowY: 3 });
  } else {
    drawRoundRect(ctx, o.x, o.y + oy, o.w, o.h, { radius: 20, fill: hexA(col, 0.1), stroke: hexA(col, 0.62), lw: 2 });
  }
  const ink = solid ? '#0A1626' : '#EAF7FF';
  if (o.sub) {
    drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h * 0.34, { size: 28, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 22 });
    drawText(ctx, o.sub, o.x + o.w / 2, o.y + oy + o.h * 0.72, { size: 21, weight: 800, color: solid ? '#3A2A08' : '#BFE6FF', align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 16 });
  } else if (o.icon) {
    const tw = textW(o.label, 27);
    const total = 32 + 8 + tw;
    const sx = o.x + (o.w - total) / 2;
    drawIcon(ctx, o.icon, sx + 15, o.y + oy + o.h / 2, 30, solid ? '#0A1626' : col, 2.8);
    drawText(ctx, o.label, sx + 40, o.y + oy + o.h / 2 + 1, { size: 27, weight: 900, color: ink, baseline: 'middle', maxWidth: o.w - 46, minSize: 20 });
  } else {
    drawText(ctx, o.label, o.x + o.w / 2, o.y + oy + o.h / 2 + 1, { size: 28, weight: 900, color: ink, align: 'center', baseline: 'middle', maxWidth: o.w - 16, minSize: 22 });
  }
  ui.hit(o.id, o.x, o.y, o.w, o.h, o.onTap, 'button');
}
