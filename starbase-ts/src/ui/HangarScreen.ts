import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { TECH_BRANCH_ORDER, TECH_BRANCH_META, TECHS, getTechsByBranch } from '../config/tech';
import { COLORS } from '../config/theme';
import { reliabilityBreakdown } from '../core/formulas';
import { drawText, drawRoundRect, drawLine, hexA, formatCompact, clamp, type Ctx } from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { drawIcon, facilityIcon, branchIcon, type IconName } from './Icons';
import type { BatchCount, Ui, UiHost } from './UIKit';
import { drawChip, drawMiniTabs, drawBatchPills, cardBg, iconTile, sectionTitle, chipFlow, money, textW } from './Widgets';

const FONT = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
const FACILITY_SHORT: Record<string, string> = {
  pad1: '发射坪', factory: '航材工厂', transport: '重载转运', vab: 'VAB 总装', cryo: '低温农场', asds: 'ASDS 回收', pad2_deep: '2 号工位',
};
const SUB_SHORT = ['发动机', '箭体', '飞控'];
const TRACK_SHORT: Record<string, string> = {
  speed: '速度', quality: '收益', capacity: '工位',
  efficiency: '效率', concurrency: '并发', precision: '校准',
  purity: '纯度', tank: '储罐', recovery: '节拍', maintenance: '复用', calibration: '校准',
};
const TRACK_ICON_FALLBACK: IconName = 'boost';
const TRACK_ICON: Record<string, IconName> = {
  speed: 'boost', quality: 'shield', capacity: 'core',
  efficiency: 'vab', concurrency: 'core', precision: 'radar',
  purity: 'cryo', tank: 'cryo', recovery: 'asds', maintenance: 'station', calibration: 'radar',
};
const TRACK_COLOR: Record<string, string> = {
  speed: '#47D1FF', quality: '#F2B84B', capacity: '#3CE39A',
  efficiency: '#47D1FF', concurrency: '#3CE39A', precision: '#F2B84B',
  purity: '#47D1FF', tank: '#3CE39A', recovery: '#47D1FF', maintenance: '#F2B84B', calibration: '#F2B84B',
};

/** 兼容导出：紧凑子页签。 */
export function renderSubtabs(
  ui: Ui,
  x: number,
  y: number,
  w: number,
  items: Array<{ id: string; label: string; icon?: IconName }>,
  activeId: string,
  onSelect: (id: string) => void,
): void {
  drawMiniTabs(ui.ctx, ui, x, y, w, items, activeId, onSelect);
}

export function renderBatchBar(ui: Ui, host: UiHost, x: number, y: number, _w: number, _title: string): number {
  return drawBatchPills(ui.ctx, ui, x, y, host.batch, (b) => host.setBatch(b)) + 14;
}

function screenHead(ctx: Ctx, icon: IconName, title: string, color: string, x: number, y: number): void {
  iconTile(ctx, x + 36, y + 36, 36, icon, color);
  drawText(ctx, title, x + 88, y + 38, { size: 42, weight: 900, color: '#F2FAFF', baseline: 'middle' });
}

function stateColor(ok: boolean): string {
  return ok ? '#8CFFD2' : '#8FA8C0';
}

/** 机库：运载火箭 / 星港设施 / 可视化科技树。 */
export function renderHangar(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = ui.w;
  const time = ui.time;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const top = clipTop + 14;
  let sub = host.subOf('hangar');
  const techLocked = state.launchesTotal < 1;
  if (sub === 'tech' && techLocked) sub = 'rockets';

  // 背景：深蓝蓝图细网格
  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.045)';
  ctx.lineWidth = 1;
  for (let gx = 24; gx < W; gx += 54) { ctx.beginPath(); ctx.moveTo(gx, clipTop); ctx.lineTo(gx, clipBottom); ctx.stroke(); }
  for (let gy = clipTop + ((scrollY % 54) + 54) % 54; gy < clipBottom; gy += 54) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
  ctx.restore();

  screenHead(ctx, 'hangar', '机库', COLORS.cyan, 24, top);
  const subY = top + 86;
  drawMiniTabs(ctx, ui, 20, subY, 1040, [
    { id: 'rockets', label: '火箭', icon: 'rocket' },
    { id: 'facilities', label: '设施', icon: 'factory' },
    { id: 'tech', label: '科技', icon: 'science', locked: techLocked },
  ], sub, (id) => host.setSubtab('hangar', id), () => host.toast('发射 1 次解锁', '#8FB4D4'));

  const listTop = subY + 88;
  ui.clipTop = listTop - 4;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop - 4, W, clipBottom - listTop + 4);
  ctx.clip();
  let y = listTop - scrollY;

  if (sub === 'rockets') {
    for (const id of ROCKET_ORDER) {
      const def = ROCKETS[id];
      const rs = state.rockets[id];
      const unlocked = rs.unlocked;
      const isActive = state.activeRocket === id;
      const x = 24;
      const cw = W - 48;
      const h = unlocked ? 232 : 150;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, h, { color: isActive ? COLORS.amber : COLORS.cyan, active: isActive, dim: !unlocked && id !== 'T1' && !sim.rocketStatus(id).canUnlock });
        const accent = unlocked ? (isActive ? COLORS.amberBright : '#7FE3FF') : '#5E7C9B';
        // 左侧箭体蓝图
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 8, y + 6, 156, h - 12);
        ctx.clip();
        drawLine(ctx, x + 20, y + h - 24, x + 156, y + h - 24, hexA(accent, 0.4), 2);
        drawRocketArt(ctx, id, x + 86, y + h - 24, Math.min(h - 40, 124 + def.tier * 6), time, { flame: isActive ? 0.25 : 0, ghost: unlocked ? 0 : 0.5, time });
        ctx.restore();
        // 代际徽章
        const ix = x + 176;
        drawRoundRect(ctx, ix, y + 18, 64, 42, { radius: 13, fill: hexA(accent, 0.16), stroke: hexA(accent, 0.6), lw: 1.8 });
        drawText(ctx, `T${def.tier}`, ix + 32, y + 40, { size: 26, weight: 900, color: accent, align: 'center', baseline: 'middle' });
        drawText(ctx, def.name, ix + 80, y + 41, { size: 35, weight: 900, color: unlocked ? '#F2FAFF' : '#A9C0D9', baseline: 'middle', maxWidth: cw - 176 - 80 - 260, minSize: 27 });

        const infoW = cw - 176 - 262;
        const rel = Math.round(reliabilityBreakdown(state, id, stats).total * 100);
        const chips: Array<{ text: string; color?: string }> = [
          { text: `可靠 ${rel}%`, color: unlocked ? '#8CFFD2' : '#7E9AB6' },
          { text: `收益 ¥${formatCompact(def.baseRevenue)}`, color: unlocked ? '#FFD98A' : '#7E9AB6' },
          { text: `${def.stages}级`, color: unlocked ? '#BFE6FF' : '#7E9AB6' },
        ];
        if (unlocked) {
          const sLv = [rs.subsystems.engine, rs.subsystems.airframe, rs.subsystems.avionics];
          chips.push({ text: `发动机 ${sLv[0]}·箭体 ${sLv[1]}·航电 ${sLv[2]}`, color: '#9FD8FF' });
          chips.push({ text: `已飞 ${rs.launches}`, color: '#9FD8FF' });
        }
        // 锁定世代只保留 3 个紧凑数值胶囊；解锁价格（现金/科研/阶段）集中在右侧大按钮内。
        chipFlow(ctx, chips, ix, y + 72, infoW, { h: 40, size: 23, gapX: 8, gapY: 6 });

        // 右侧操作
        const bx = x + cw - 244;
        const bw = 222;
        if (unlocked) {
          if (isActive) {
            drawRoundRect(ctx, bx, y + 20, bw, 80, { radius: 22, fill: 'rgba(60,227,154,0.14)', stroke: hexA(COLORS.green, 0.8), lw: 2.4 });
            drawIcon(ctx, 'check', bx + 44, y + 60, 30, COLORS.green, 3.2);
            drawText(ctx, '现役', bx + bw / 2 + 18, y + 61, { size: 32, weight: 900, color: COLORS.greenBright, align: 'center', baseline: 'middle' });
          } else {
            ui.button({
              id: `rocket:select:${id}`, x: bx, y: y + 20, w: bw, h: 80, label: '设为现役', icon: 'rocket', variant: 'secondary', labelSize: 31,
              onClick: () => {
                const r = sim.selectRocket(id);
                if (r.ok) { host.saveSoon(); }
                else if (r.reason) { host.sfx('error'); host.toast(r.reason, COLORS.amber); }
              },
            });
          }
          // 三轨子系统研发按钮（紧凑图标+等级+价格）
          const avail = infoW + 8;
          const gap = 8;
          const sw = (avail - gap * 2) / 3;
          for (let si = 0; si < 3 && si < def.subsystems.length; si++) {
            const sst = sim.subsystemStatus(id, si);
            const sb = sim.subsystemBatchUpgradeStatus(id, si, host.batch);
            const sx = ix + si * (sw + gap);
            const sy = y + h - 78;
            const sid = `rocket:sub:${id}:${si}`;
            const pressed = host.pressedId === sid;
            const maxed = sst.level >= sst.maxLevel;
            const can = !maxed && sb.affordable && sb.levels > 0;
            drawRoundRect(ctx, sx, sy + (pressed ? 2 : 0), sw, 62, {
              radius: 18,
              fill: can ? (pressed ? 'rgba(71,209,255,0.28)' : 'rgba(71,209,255,0.13)') : 'rgba(12,28,46,0.9)',
              stroke: can ? hexA(COLORS.cyan, 0.66) : 'rgba(90,125,160,0.32)',
              lw: 1.9,
            });
            const py = sy + (pressed ? 2 : 0);
            drawText(ctx, `${SUB_SHORT[si]} ${sst.level}`, sx + 14, py + 21, { size: 23, weight: 800, color: can ? '#EAF8FF' : '#A6BDD4', baseline: 'middle', maxWidth: sw - 26, minSize: 19 });
            const price = maxed ? 'MAX' : sb.levels <= 0 ? '—' : `▲${sb.levels} ¥${formatCompact(Math.ceil(sb.total))}`;
            drawText(ctx, price, sx + sw - 12, py + 44, { size: 21, weight: 800, color: maxed ? COLORS.amberBright : stateColor(can), align: 'right', baseline: 'middle', maxWidth: sw - 22, minSize: 17 });
            ui.hit(sid, sx, sy, sw, 62, () => {
              if (maxed) { host.sfx('error'); return; }
              const r = sim.upgradeRocketSubsystemBatch(id, si, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '资源不足', COLORS.amber); }
            }, 'button');
          }
        } else {
          const st = sim.rocketStatus(id);
          const can = st.canUnlock;
          const label = `解锁 T${def.tier}`;
          const cost = `¥${formatCompact(st.cost.cash)} 科研 ${formatCompact(st.cost.science)}`;
          const pressed = host.pressedId === `rocket:unlock:${id}`;
          drawRoundRect(ctx, bx, y + 24 + (pressed ? 2 : 0), bw, 100, {
            radius: 24,
            fill: can ? '#F2B84B' : 'rgba(20,40,62,0.9)',
            stroke: can ? '#FFE9B0' : 'rgba(100,135,170,0.4)',
            lw: 2.2,
            shadowColor: can ? 'rgba(242,184,75,0.3)' : undefined,
            shadowBlur: can ? 14 : 0,
            shadowY: can ? 3 : 0,
          });
          drawText(ctx, label, bx + bw / 2, y + 24 + (pressed ? 2 : 0) + 36, { size: 31, weight: 900, color: can ? '#0A1626' : '#93AEC8', align: 'center', baseline: 'middle' });
          drawText(ctx, cost, bx + bw / 2, y + 24 + (pressed ? 2 : 0) + 74, { size: 22, weight: 800, color: can ? '#3A2A08' : '#7E9AB6', align: 'center', baseline: 'middle', maxWidth: bw - 20, minSize: 18 });
          if (can) {
            ui.hit(`rocket:unlock:${id}`, bx, y + 24, bw, 100, () => {
              const r = sim.unlockRocket(id);
              if (r.ok) { host.sfx('build'); host.haptic('medium'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            }, 'button');
          }
        }
      }
      y += h + 14;
    }
  } else if (sub === 'facilities') {
    y = drawBatchPills(ctx, ui, 24, y, host.batch, (b) => host.setBatch(b));
    y += 16;
    for (const id of FACILITY_ORDER) {
      const def = FACILITIES[id];
      const fs = state.facilities[id];
      const built = fs.built;
      const x = 24;
      const cw = W - 48;
      const h = built ? 232 : 146;
      if (y + h > listTop - 30 && y < clipBottom + 30) {
        cardBg(ctx, x, y, cw, h, { color: built ? COLORS.cyan : COLORS.amber, active: built, dim: !built && !sim.facilityStatus(id).canBuild });
        iconTile(ctx, x + 66, y + 62, 40, facilityIcon(id), built ? COLORS.cyan : COLORS.amber, !built);
        drawText(ctx, FACILITY_SHORT[id] ?? def.shortName, x + 122, y + 48, { size: 34, weight: 900, color: built ? '#F2FAFF' : '#B9CFE5', baseline: 'middle' });
        if (built) {
          const lv = stats.facilityLevel[id] ?? 0;
          drawChip(ctx, `Lv.${lv}`, x + 124, y + 74, { h: 38, size: 22, color: COLORS.amberBright, fill: 'rgba(242,184,75,0.1)', stroke: 'rgba(242,184,75,0.4)' });
          const infoX = x + 190;
          const gap = 8;
          const avail = cw - 190 - 28;
          const sw = (avail - gap * 2) / 3;
          for (let ti = 0; ti < 3 && ti < def.tracks.length; ti++) {
            const td = def.tracks[ti];
            const ts = sim.facilityTrackStatus(id, ti);
            const tb = sim.facilityTrackBatchStatus(id, ti, host.batch);
            const col = TRACK_COLOR[td.id] ?? COLORS.cyan;
            const sx = infoX + ti * (sw + gap);
            const sy = y + h - 86;
            const sid = `facility:track:${id}:${ti}`;
            const pressed = host.pressedId === sid;
            const maxed = ts.level >= ts.maxLevel;
            const can = !maxed && tb.affordable && tb.levels > 0;
            drawRoundRect(ctx, sx, sy + (pressed ? 2 : 0), sw, 68, {
              radius: 19,
              fill: can ? hexA(col, pressed ? 0.3 : 0.13) : 'rgba(12,28,46,0.9)',
              stroke: can ? hexA(col, 0.66) : 'rgba(90,125,160,0.32)',
              lw: 1.9,
            });
            const py = sy + (pressed ? 2 : 0);
            drawIcon(ctx, TRACK_ICON[td.id] ?? TRACK_ICON_FALLBACK, sx + 30, py + 34, 30, can ? col : hexA(col, 0.6), 2.5);
            drawText(ctx, `${TRACK_SHORT[td.id]} ${ts.level}`, sx + 52, py + 23, { size: 23, weight: 800, color: can ? '#EAF8FF' : '#A6BDD4', baseline: 'middle', maxWidth: sw - 62, minSize: 19 });
            const price = maxed ? 'MAX' : tb.levels <= 0 ? '—' : `▲${tb.levels} ¥${formatCompact(Math.ceil(tb.total))}`;
            drawText(ctx, price, sx + sw - 14, py + 48, { size: 21, weight: 800, color: maxed ? COLORS.amberBright : stateColor(can), align: 'right', baseline: 'middle', maxWidth: sw - 26, minSize: 17 });
            ui.hit(sid, sx, sy, sw, 68, () => {
              if (maxed) { host.sfx('error'); return; }
              const r = sim.upgradeFacilityTrackBatch(id, ti, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '资源不足', COLORS.amber); }
            }, 'button');
          }
        } else {
          const st = sim.facilityStatus(id);
          const can = st.canBuild;
          const chips: Array<{ text: string; color?: string }> = [
            { text: `阶段${def.stage}`, color: state.qualificationLevel >= def.stage ? '#8CFFD2' : '#FFC56E' },
          ];
          if (st.cost.cash > 0) chips.push({ text: money(st.cost.cash), color: state.cash >= st.cost.cash ? '#8CFFD2' : '#FFC56E' });
          if (st.cost.science > 0) chips.push({ text: `科研 ${formatCompact(st.cost.science)}`, color: state.science >= st.cost.science ? '#8CFFD2' : '#FFC56E' });
          chipFlow(ctx, chips, x + 122, y + 84, cw - 122 - 250, { h: 40, size: 23, gapX: 8, gapY: 6 });
          const bx = x + cw - 244;
          const bw = 222;
          const pressed = host.pressedId === `facility:build:${id}`;
          drawRoundRect(ctx, bx, y + 30 + (pressed ? 2 : 0), bw, 86, {
            radius: 24,
            fill: can ? '#F2B84B' : 'rgba(20,40,62,0.9)',
            stroke: can ? '#FFE9B0' : 'rgba(100,135,170,0.4)',
            lw: 2.2,
          });
          drawText(ctx, '建造', bx + bw / 2, y + 30 + (pressed ? 2 : 0) + 43, { size: 34, weight: 900, color: can ? '#0A1626' : '#93AEC8', align: 'center', baseline: 'middle' });
          if (can) {
            ui.hit(`facility:build:${id}`, bx, y + 30, bw, 86, () => {
              const r = sim.buildFacility(id);
              if (r.ok) { host.sfx('build'); host.haptic('medium'); host.saveSoon(); }
              else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
            }, 'button');
          }
        }
      }
      y += h + 14;
    }
    y += 6;
  } else {
    y = drawTechTree(ctx, ui, host, y);
  }
  ctx.restore();
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;
  // 溢出量 = 内容真实底边（未减 scrollY） - 可视区底边；一屏装下即为 0。
  return Math.max(0, (y + scrollY) - clipBottom);
}

// ---------------- 可视化科技树 ----------------
let selectedTechId: string | null = null;

function drawTechTree(ctx: Ctx, ui: Ui, host: UiHost, topY: number): number {
  const sim = host.sim;
  const state = host.state;
  const time = ui.time;
  const W = ui.w;
  const x0 = 18;
  const gap = 10;
  const colW = (W - x0 * 2 - gap * 3) / 4;
  const headH = 74;
  const rowH = 178;
  const nodeR = 38;
  const SHORT: Record<string, string> = { propulsion: '推进', structure: '结构', automation: '自动化', deepspace: '深空' };
  const treeTop = topY + 8;
  const maxRows = Math.max(...TECH_BRANCH_ORDER.map((b) => getTechsByBranch(b).length), 1);

  // 选中节点：默认第一个可研究或首个未拥有
  const flat = TECHS;
  let sel = flat.find((t) => t.id === selectedTechId) ?? null;
  if (!sel) sel = flat.find((t) => sim.techResearchStatus(t.id).canResearch) ?? flat[0];

  const posOf = (id: string): { cx: number; cy: number; col: number; row: number } | null => {
    for (let bi = 0; bi < TECH_BRANCH_ORDER.length; bi++) {
      const arr = getTechsByBranch(TECH_BRANCH_ORDER[bi]);
      const idx = arr.findIndex((n) => n.id === id);
      if (idx >= 0) return { cx: x0 + bi * (colW + gap) + colW / 2, cy: treeTop + headH + 58 + idx * rowH, col: bi, row: idx };
    }
    return null;
  };

  // 1) 分支底板
  for (let bi = 0; bi < TECH_BRANCH_ORDER.length; bi++) {
    const branch = TECH_BRANCH_ORDER[bi];
    const meta = TECH_BRANCH_META[branch];
    const nodes = getTechsByBranch(branch);
    const bx = x0 + bi * (colW + gap);
    const bh = headH + 58 + (maxRows - 1) * rowH + 126;
    const g = ctx.createLinearGradient(0, treeTop, 0, treeTop + bh);
    g.addColorStop(0, hexA(meta.color, 0.1));
    g.addColorStop(0.45, 'rgba(9,24,42,0.86)');
    g.addColorStop(1, 'rgba(6,17,32,0.94)');
    drawRoundRect(ctx, bx, treeTop, colW, bh, { radius: 28, fill: g, stroke: hexA(meta.color, 0.32), lw: 2 });
    // 头部色带
    drawRoundRect(ctx, bx + 1.5, treeTop + 1.5, colW - 3, headH - 1, { radius: 26, fill: hexA(meta.color, 0.1) });
    drawRoundRect(ctx, bx + 1.5, treeTop + headH - 26, colW - 3, 26, { radius: 0, fill: hexA(meta.color, 0.1) });
    drawIcon(ctx, branchIcon(branch), bx + 40, treeTop + 37, 40, meta.color, 2.8);
    drawText(ctx, SHORT[branch] ?? meta.name, bx + 68, treeTop + 38, { size: 31, weight: 900, color: meta.color, baseline: 'middle', maxWidth: colW - 128, minSize: 24 });
    const ownedCount = nodes.filter((n) => state.tech.includes(n.id)).length;
    drawText(ctx, `${ownedCount}/${nodes.length}`, bx + colW - 22, treeTop + 39, { size: 27, weight: 800, color: hexA(meta.color, 0.95), align: 'right', baseline: 'middle' });
    drawLine(ctx, bx + 18, treeTop + headH, bx + colW - 18, treeTop + headH, hexA(meta.color, 0.24), 1.6);
  }

  // 2) 前置连线（先画，位于节点下方）
  for (const node of TECHS) {
    const child = posOf(node.id);
    if (!child) continue;
    const meta = TECH_BRANCH_META[node.branch];
    for (const reqId of node.requires) {
      const parent = posOf(reqId);
      if (!parent) continue;
      const owned = state.tech.includes(reqId);
      const col = owned ? hexA(meta.color, 0.9) : '#33506C';
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = owned ? 4.5 : 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (owned) { ctx.shadowColor = hexA(meta.color, 0.55); ctx.shadowBlur = 10; }
      ctx.beginPath();
      if (parent.col === child.col) {
        ctx.moveTo(parent.cx, parent.cy + nodeR + 2);
        ctx.lineTo(child.cx, child.cy - nodeR - 4);
      } else {
        const midY = child.cy - nodeR - 30;
        ctx.moveTo(parent.cx, parent.cy + nodeR + 2);
        ctx.lineTo(parent.cx, midY);
        ctx.lineTo(child.cx, midY);
        ctx.lineTo(child.cx, child.cy - nodeR - 4);
      }
      ctx.stroke();
      ctx.restore();
      if (parent.col === child.col) {
        ctx.save();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(child.cx - 9, child.cy - nodeR - 16);
        ctx.lineTo(child.cx + 9, child.cy - nodeR - 16);
        ctx.lineTo(child.cx, child.cy - nodeR - 3);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // 3) 节点
  for (const node of TECHS) {
    const p = posOf(node.id);
    if (!p) continue;
    const meta = TECH_BRANCH_META[node.branch];
    const st = sim.techResearchStatus(node.id);
    const owned = st.owned;
    const can = st.canResearch;
    const selected = sel.id === node.id;
    const r = nodeR;
    const cy = p.cy;
    const branchArr = getTechsByBranch(node.branch);
    const tierIdx = branchArr.findIndex((n) => n.id === node.id) + 1;

    if (can) {
      const pulse = 0.45 + 0.35 * Math.sin(time * 4 + p.col * 1.3 + p.row);
      ctx.save();
      ctx.strokeStyle = hexA(meta.color, pulse * 0.8);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.cx, cy, r + 12 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (selected) {
      ctx.save();
      ctx.strokeStyle = '#FFF3D0';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(p.cx, cy, r + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (owned) {
      const fg = ctx.createLinearGradient(0, cy - r, 0, cy + r);
      fg.addColorStop(0, hexA(meta.color, 0.32));
      fg.addColorStop(1, 'rgba(8,22,38,0.95)');
      drawRoundRect(ctx, p.cx - r, cy - r, r * 2, r * 2, { radius: r, fill: fg, stroke: meta.color, lw: 2.8, shadowColor: hexA(meta.color, 0.4), shadowBlur: 12, shadowY: 0 });
      drawIcon(ctx, 'check', p.cx, cy, 46, meta.color, 4);
    } else {
      drawRoundRect(ctx, p.cx - r, cy - r, r * 2, r * 2, {
        radius: r,
        fill: can ? '#123257' : '#0A1A2D',
        stroke: can ? meta.color : '#36526E',
        lw: can ? 3.2 : 2.2,
        shadowColor: can ? hexA(meta.color, 0.38) : undefined,
        shadowBlur: can ? 14 : 0,
        shadowY: 0,
      });
      if (can) drawIcon(ctx, branchIcon(node.branch), p.cx, cy, 44, meta.color, 2.8);
      else drawIcon(ctx, 'lock', p.cx, cy, 34, '#587593', 2.6);
    }
    // 小阶位角标
    drawRoundRect(ctx, p.cx + 26, cy - r - 6, 36, 30, { radius: 11, fill: '#0A1A2B', stroke: hexA(meta.color, owned ? 0.9 : 0.35), lw: 1.6 });
    drawText(ctx, String(tierIdx), p.cx + 44, cy - r + 10, { size: 21, weight: 800, color: owned ? meta.color : can ? '#CFE6FA' : '#6F8CA8', align: 'center', baseline: 'middle' });

    // 名称
    const nameCol = owned ? '#F2FAFF' : can ? '#E6F4FF' : '#7E9AB5';
    const label = node.name.length > 7 ? node.name.slice(0, 7) : node.name;
    drawText(ctx, label, p.cx, cy + r + 27, { size: 29, weight: owned || can ? 900 : 700, color: nameCol, align: 'center', baseline: 'middle', maxWidth: colW - 14, minSize: 21 });

    // 状态：固定宽度胶囊（过长自动缩字，永不越界）
    const pillW = Math.min(colW - 26, 214);
    const pillH = 40;
    const py = cy + r + 50;
    if (owned) {
      const tw = Math.min(pillW, Math.ceil(textW('已研发', 23) + 22));
      drawRoundRect(ctx, p.cx - tw / 2, py, tw, pillH, { radius: pillH / 2, fill: hexA(meta.color, 0.14), stroke: hexA(meta.color, 0.45), lw: 1.8 });
      drawText(ctx, '已研发', p.cx, py + pillH / 2 + 1, { size: 23, weight: 800, color: meta.color, align: 'center', baseline: 'middle' });
    } else if (can) {
      drawRoundRect(ctx, p.cx - pillW / 2, py, pillW, pillH, { radius: pillH / 2, fill: 'rgba(60,227,154,0.12)', stroke: 'rgba(60,227,154,0.48)', lw: 1.8 });
      const costTxt = `¥${formatCompact(st.cost.cash)}·科研 ${formatCompact(st.cost.science)}`;
      drawText(ctx, costTxt, p.cx, py + pillH / 2 + 1, { size: 24, weight: 800, color: '#8CFFD2', align: 'center', baseline: 'middle', maxWidth: pillW - 22, minSize: 18 });
    } else {
      const showCost = state.tech.includes(node.requires[0] ?? '') || node.requires.length === 0;
      const txt = showCost ? `需 ¥${formatCompact(st.cost.cash)}·科研 ${formatCompact(st.cost.science)}` : '未解锁';
      drawText(ctx, txt, p.cx, py + pillH / 2 + 1, { size: 23, weight: 700, color: showCost ? '#FFC56E' : '#5E7C9B', align: 'center', baseline: 'middle', maxWidth: pillW, minSize: 18 });
    }
    ui.hit(`tech:${node.id}`, p.cx - colW / 2 + 4, cy - 56, colW - 8, rowH - 2, () => { selectedTechId = node.id; }, 'button');
  }

  // 4) 选中节点紧凑详情浮条
  const treeBottom = treeTop + headH + 58 + (maxRows - 1) * rowH + 126;
  const dy = treeBottom + 16;
  const dh = 176;
  const meta = TECH_BRANCH_META[sel.branch];
  const st = sim.techResearchStatus(sel.id);
  const dg = ctx.createLinearGradient(0, dy, 0, dy + dh);
  dg.addColorStop(0, hexA(meta.color, 0.2));
  dg.addColorStop(1, 'rgba(9,24,42,0.98)');
  drawRoundRect(ctx, 24, dy, W - 48, dh, {
    radius: 28, fill: dg, stroke: hexA(meta.color, 0.7), lw: 2.4,
    shadowColor: 'rgba(0,0,0,0.4)', shadowBlur: 18, shadowY: 6,
  });
  // 右侧操作按钮
  const bw = 208;
  const bh = 72;
  const bx = W - 24 - 24 - bw;
  const by = dy + 22;
  drawIcon(ctx, branchIcon(sel.branch), 76, dy + 58, 44, meta.color, 2.8);
  drawText(ctx, sel.name, 112, dy + 58, { size: 38, weight: 900, color: '#F2FAFF', baseline: 'middle', maxWidth: bx - 112 - 20, minSize: 26 });
  const pressed = host.pressedId === `tech:research:${sel.id}`;
  if (st.owned) {
    drawRoundRect(ctx, bx, by, bw, bh, { radius: 22, fill: 'rgba(60,227,154,0.14)', stroke: hexA(COLORS.green, 0.8), lw: 2.4 });
    drawIcon(ctx, 'check', bx + 40, by + bh / 2, 30, COLORS.green, 3.2);
    drawText(ctx, '已研发', bx + bw / 2 + 18, by + bh / 2 + 1, { size: 30, weight: 900, color: COLORS.greenBright, align: 'center', baseline: 'middle' });
  } else {
    const can = st.canResearch;
    drawRoundRect(ctx, bx, by + (pressed ? 2 : 0), bw, bh, {
      radius: 22,
      fill: can ? '#F2B84B' : 'rgba(20,40,62,0.9)',
      stroke: can ? '#FFE9B0' : 'rgba(100,135,170,0.4)', lw: 2.2,
      shadowColor: can ? 'rgba(242,184,75,0.3)' : undefined, shadowBlur: can ? 14 : 0, shadowY: can ? 3 : 0,
    });
    drawText(ctx, '研究', bx + bw / 2, by + (pressed ? 2 : 0) + bh / 2 + 1, { size: 34, weight: 900, color: can ? '#0A1626' : '#93AEC8', align: 'center', baseline: 'middle' });
    if (can) {
      ui.hit(`tech:research:${sel.id}`, bx, by, bw, bh, () => {
        const r = sim.researchTech(sel.id);
        if (r.ok) { host.sfx('contract'); host.saveSoon(); }
        else { host.sfx('error'); host.toast(r.reason || '', COLORS.amber); }
      }, 'button');
    }
  }
  // 数值胶囊：成本（如未研发）+ 效果
  const chips: Array<{ text: string; color?: string; fill?: string; stroke?: string }> = [];
  if (!st.owned) {
    chips.push({ text: `¥${formatCompact(st.cost.cash)}`, color: st.canResearch ? '#8CFFD2' : '#FFC56E', fill: 'rgba(8,22,38,0.9)', stroke: st.canResearch ? 'rgba(60,227,154,0.45)' : 'rgba(255,197,110,0.4)' });
    chips.push({ text: `科研 ${formatCompact(st.cost.science)}`, color: st.canResearch ? '#8CFFD2' : '#FFC56E', fill: 'rgba(8,22,38,0.9)', stroke: st.canResearch ? 'rgba(60,227,154,0.45)' : 'rgba(255,197,110,0.4)' });
  }
  const effs = sel.effectText.split('·').map((s) => s.trim()).filter(Boolean);
  for (const e of effs) chips.push({ text: e, color: '#FFE2A6', fill: 'rgba(242,184,75,0.08)', stroke: 'rgba(242,184,75,0.32)' });
  chipFlow(ctx, chips, 48, dy + dh - 66, W - 96, { h: 42, size: 24, gapX: 10, gapY: 6 });
  return dy + dh + 24;
}
