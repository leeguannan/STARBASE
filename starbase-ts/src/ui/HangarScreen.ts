import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { TECH_BRANCH_ORDER, TECH_BRANCH_META, TECHS, getTechsByBranch } from '../config/tech';
import { COLORS } from '../config/theme';
import {
  drawText, drawRoundRect, drawLine, hexA, fitText, drawWrappedText, type Ctx,
} from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { facilityVisualTier } from '../render/sceneModel';
import { drawIcon, facilityIcon, branchIcon, type IconName } from './Icons';
import { drawIconBadge, drawPanel, priceText, type Ui, type UiHost } from './UIKit';

export function renderSubtabs(
  ui: Ui,
  x: number,
  y: number,
  w: number,
  items: Array<{ id: string; label: string; icon?: IconName }>,
  activeId: string,
  onSelect: (id: string) => void,
): void {
  const ctx = ui.ctx;
  drawRoundRect(ctx, x, y, w, 78, { radius: 24, fill: 'rgba(8,20,36,0.9)', stroke: '#223D59', lw: 2 });
  const gap = 6;
  const cw = (w - 10 - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const bx = x + 5 + i * (cw + gap);
    const by = y + 5;
    const active = it.id === activeId;
    if (active) {
      const g = ctx.createLinearGradient(bx, by, bx, by + 68);
      g.addColorStop(0, '#FFD36E');
      g.addColorStop(1, '#E7A437');
      drawRoundRect(ctx, bx, by, cw, 68, { radius: 19, fill: g, shadowColor: 'rgba(242,184,75,0.28)', shadowBlur: 14, shadowY: 4 });
    }
    const color = active ? '#0A1626' : '#A9C0D9';
    if (it.icon) {
      const tw = fitText(ctx, it.label, 168, 28, 700).width;
      const total = 38 + 10 + tw;
      const start = bx + (cw - total) / 2;
      drawIcon(ctx, it.icon, start + 16, by + 35, 34, active ? '#0A1626' : COLORS.cyan, 2.8);
      drawText(ctx, it.label, start + 44, by + 36, { size: 28, weight: active ? 800 : 600, color });
    } else {
      drawText(ctx, it.label, bx + cw / 2, by + 36, { size: 28, weight: active ? 800 : 600, color, align: 'center', maxWidth: cw - 16, minSize: 21 });
    }
    ui.hit(`sub:${it.id}`, bx, by, cw, 68, () => onSelect(it.id), 'subtab');
  });
}

/** 1 / 5 / 10 / MAX 批量步长选择器：所有升级仍由模拟层原子校验与一次扣款。 */
export function renderBatchBar(ui: Ui, host: UiHost, x: number, y: number, w: number, title: string): number {
  const ctx = ui.ctx;
  drawRoundRect(ctx, x, y, w, 62, { radius: 18, fill: 'rgba(8,20,36,0.9)', stroke: '#223D59', lw: 1.8 });
  drawText(ctx, title, x + 20, y + 38, { size: 22, weight: 700, color: '#A9C0D9', maxWidth: 360, minSize: 17 });
  const opts: Array<{ v: import('./UIKit').BatchCount; label: string }> = [{ v: 1, label: '×1' }, { v: 5, label: '×5' }, { v: 10, label: '×10' }, { v: 'max', label: 'MAX' }];
  const bw = 128;
  const gap = 8;
  const startX = x + w - 16 - (bw * 4 + gap * 3);
  opts.forEach((o, i) => {
    const bx = startX + i * (bw + gap);
    const on = host.batch === o.v;
    drawRoundRect(ctx, bx, y + 8, bw, 46, { radius: 14, fill: on ? COLORS.amber : '#12263D', stroke: on ? '#FFE3A1' : '#2A4A6A', lw: 1.8 });
    drawText(ctx, o.label, bx + bw / 2, y + 38, { size: 22, weight: 800, color: on ? '#0A1626' : '#A9C0D9', align: 'center', mono: true });
    ui.hit(`batch:${o.v}`, bx, y + 8, bw, 46, () => host.setBatch(o.v), 'segment');
  });
  return y + 74;
}

export function renderHangar(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = 1080;
  const sub = host.subOf('hangar');
  const barY = clipTop + 8;
  renderSubtabs(
    ui, 20, barY, 1040,
    [
      { id: 'rockets', label: '运载火箭', icon: 'rocket' },
      { id: 'facilities', label: '星港设施', icon: 'factory' },
      { id: 'tech', label: '科技树', icon: 'science' },
    ],
    sub,
    (id) => host.setSubtab('hangar', id),
  );
  const listTop = clipTop + 94;
  const listH = clipBottom - listTop;
  ui.clipTop = listTop;
  ui.clipBottom = clipBottom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, listTop, W, listH);
  ctx.clip();
  let y = listTop + 8 - scrollY;
  const sim = host.sim;
  const state = host.state;

  if (sub === 'rockets') {
    y = renderBatchBar(ui, host, 20, y, 1040, '子系统批量升级步长');
    for (const id of ROCKET_ORDER) {
      const def = ROCKETS[id];
      const rs = state.rockets[id];
      const st = sim.rocketStatus(id);
      const isActive = state.activeRocket === id;
      const unlocked = rs.unlocked;
      const h = unlocked ? 286 : 206;
      const x = 20;
      drawPanel(ctx, x, y, 1040, h, {
        radius: 26,
        accent: isActive ? COLORS.amber : unlocked ? COLORS.cyan : undefined,
        stroke: isActive ? hexA(COLORS.amber, 0.62) : hexA(COLORS.cyan, unlocked ? 0.32 : 0.17),
        glow: isActive,
      });
      // 左侧蓝图预览框
      const artX = x + 22;
      const artY = y + 20;
      const artW = 156;
      const artH = unlocked ? 180 : 164;
      drawRoundRect(ctx, artX, artY, artW, artH, { radius: 20, fill: 'rgba(6,17,31,0.85)', stroke: unlocked ? hexA(COLORS.cyan, 0.34) : '#223D59', lw: 1.8 });
      ctx.save();
      ctx.beginPath();
      ctx.rect(artX, artY, artW, artH);
      ctx.clip();
      // 迷你坐标网格与地平线
      for (let gy = artY + 18; gy < artY + artH; gy += 22) {
        drawLine(ctx, artX + 8, gy, artX + artW - 8, gy, 'rgba(71,209,255,0.07)', 1);
      }
      drawLine(ctx, artX + 16, artY + artH - 16, artX + artW - 16, artY + artH - 16, hexA(COLORS.cyan, 0.35), 2);
      const previewH = Math.min(artH - 34, 118 + def.tier * 4);
      drawRocketArt(ctx, id, artX + artW / 2, artY + artH - 16, previewH, host.time, { flame: isActive ? 0.22 : 0, ghost: unlocked ? 0 : 0.55, time: host.time });
      ctx.restore();
      drawText(ctx, def.codename, artX + artW / 2, artY + artH + 16, { size: 15, weight: 700, color: unlocked ? hexA(def.accent, 0.9) : COLORS.textMuted, align: 'center', mono: true, maxWidth: artW - 8 });

      // 中部信息
      const infoX = artX + artW + 22;
      const infoMax = x + 1040 - 300 - infoX;
      // 等级徽章
      drawRoundRect(ctx, infoX, y + 24, 62, 38, { radius: 12, fill: hexA(isActive ? COLORS.amber : COLORS.cyan, 0.14), stroke: hexA(isActive ? COLORS.amber : COLORS.cyan, 0.56), lw: 1.6 });
      drawText(ctx, `T${def.tier}`, infoX + 31, y + 44, { size: 24, weight: 800, color: isActive ? COLORS.amberBright : COLORS.cyan, align: 'center', mono: true });
      drawText(ctx, def.name, infoX + 76, y + 43, { size: 33, weight: 800, color: unlocked ? COLORS.white : '#B9CFE5', maxWidth: infoMax - 80, minSize: 25 });
      drawText(ctx, def.role, infoX, y + 86, { size: 21, weight: 600, color: unlocked ? hexA(def.accent, 0.95) : COLORS.textMuted, maxWidth: infoMax, minSize: 17 });
      // 规格标签
      const specs = [def.altitudeLabel, `载荷 ${def.payloadTons}t`, `${def.stages} 级`, def.fuelLabel];
      let tx = infoX;
      for (const sp of specs) {
        const tw = fitText(ctx, sp, 180, 18, 700).width + 20;
        if (tx + tw > infoX + infoMax) break;
        drawRoundRect(ctx, tx, y + 104, tw, 34, { radius: 10, fill: 'rgba(18,43,68,0.85)', stroke: '#27415C', lw: 1.4 });
        drawText(ctx, sp, tx + tw / 2, y + 122, { size: 18, weight: 700, color: '#C6DCF0', align: 'center' });
        tx += tw + 8;
      }
      // 两行完整展示任务定位，避免高价值规格在中途被省略号截断。
      drawWrappedText(ctx, def.desc, infoX, y + 158, infoMax, { size: 18, weight: 500, color: unlocked ? '#A9C3DD' : COLORS.textMuted, maxLines: 2, lineHeight: 22 });
      if (unlocked) {
        drawText(ctx, `已执行 ${rs.launches} 次发射 · ${def.reusable ? '支持一级垂直回收复用' : def.fairing ? '支持整流罩抛离' : '基础型'}` + (def.tags.includes('deepspace') ? ' · 深空任务' : ''), infoX, y + 208, { size: 18, weight: 600, color: COLORS.textSoft, maxWidth: infoMax, minSize: 15 });
      }

      // 右侧操作区
      const btnX = x + 1040 - 286;
      const btnW = 264;
      if (!unlocked) {
        ui.button({
          id: `rocket:unlock:${id}`,
          x: btnX, y: y + 28, w: btnW, h: 106,
          label: `解锁 T${def.tier}`,
          // 成本单独占一行保持完整；未满足的条件在按钮下方独立成行，不再挤进按钮省略号。
          sub: priceText(st.cost),
          icon: st.canUnlock ? 'rocket' : 'lock',
          variant: 'primary',
          disabled: !st.canUnlock,
          onClick: () => {
            const r = sim.unlockRocket(id);
            if (r.ok) host.saveSoon();
            else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
          labelSize: 31, subSize: 20,
        });
        if (!st.canUnlock) {
          drawText(ctx, st.reason ?? '暂未满足解锁条件', btnX + btnW / 2, y + 172, { size: 20, weight: 700, color: '#F2C572', align: 'center', maxWidth: 296, minSize: 16 });
        }
        if (isActive) drawText(ctx, '当前现役', btnX + btnW / 2, y + 178, { size: 20, weight: 700, color: COLORS.amber, align: 'center' });
      } else {
        if (isActive) {
          drawRoundRect(ctx, btnX, y + 28, btnW, 86, { radius: 22, fill: 'rgba(60,227,154,0.14)', stroke: hexA(COLORS.green, 0.8), lw: 2.4 });
          drawIcon(ctx, 'check', btnX + 48, y + 71, 32, COLORS.green, 3.2);
          drawText(ctx, '当前现役', btnX + btnW / 2 + 16, y + 72, { size: 31, weight: 800, color: COLORS.greenBright, align: 'center' });
        } else {
          ui.button({
            id: `rocket:select:${id}`,
            x: btnX, y: y + 28, w: btnW, h: 86,
            label: '设为现役',
            icon: 'rocket',
            variant: 'secondary',
            onClick: () => {
              const r = sim.selectRocket(id);
              if (r.ok) host.saveSoon();
              else if (r.reason) host.toast(r.reason, COLORS.amber);
            },
            labelSize: 31,
          });
        }
        // 独立子系统升级 3 轨
        const subNames = ['主发动机', '轻质箭体', '航电飞控'];
        const sgap = 8;
        const sbw = (1040 - 210 - sgap * 2) / 3;
        for (let si = 0; si < 3; si++) {
          const defSub = def.subsystems[si];
          const sst = sim.subsystemStatus(id, si);
          const sbatch = sim.subsystemBatchUpgradeStatus(id, si, host.batch);
          const bxx = infoX + si * (sbw + sgap);
          const byy = y + 222;
          const pressed = host.pressedId === `rocket:sub:${id}:${si}`;
          const enabled = sbatch.affordable;
          const rocketState = host.state.rockets[id];
          const unlocked = rocketState.unlocked;
          const fill = !enabled ? '#122338' : pressed ? '#18405F' : '#153A5A';
          const stroke = !enabled ? '#27415C' : hexA(COLORS.cyan, 0.62);
          drawRoundRect(ctx, bxx, byy + (pressed ? 2 : 0), sbw, 52, { radius: 15, fill, stroke, lw: 1.8 });
          drawText(ctx, `${subNames[si]} Lv.${sst.level}`, bxx + 12, byy + 27 + (pressed ? 2 : 0), { size: 19, weight: 800, color: enabled ? '#E8F6FF' : '#9FBAD4', maxWidth: sbw - 138, minSize: 15 });
          drawText(ctx, sbatch.levels <= 0 ? '已满级' : unlocked ? `+${sbatch.levels} ${priceText({ cash: sbatch.total })}` : '待解锁', bxx + sbw - 10, byy + 27 + (pressed ? 2 : 0), { size: 17, weight: 700, color: enabled ? COLORS.cyan : '#7A9AB8', align: 'right', mono: true, maxWidth: 122, minSize: 13 });
          if (enabled) {
            ui.hit(`rocket:sub:${id}:${si}`, bxx, byy, sbw, 52, () => {
              const r = sim.upgradeRocketSubsystemBatch(id, si, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else if (r.reason) host.toast(r.reason, COLORS.amber);
            }, 'button');
          }
        }
      }
      y += h + 12;
    }
  } else if (sub === 'facilities') {
    y = renderBatchBar(ui, host, 20, y, 1040, '设施三轨批量升级步长');
    for (const id of FACILITY_ORDER) {
      const def = FACILITIES[id];
      const fs = state.facilities[id];
      const built = fs.built;
      const level = host.stats.facilityLevel[id] ?? 0;
      const tier = facilityVisualTier(Math.max(1, level));
      const tierName = ['基础蓝图', '标准产线', '自动化强化', '深空旗舰'][tier];
      const x = 20;
      const h = built ? 350 : 188;
      drawPanel(ctx, x, y, 1040, h, { radius: 26, accent: built ? COLORS.cyan : COLORS.amber, stroke: hexA(built ? COLORS.cyan : COLORS.amber, built ? 0.28 : 0.22) });
      drawIconBadge(ctx, x + 66, y + 56, 34, facilityIcon(id), built ? COLORS.cyan : COLORS.amber);
      drawRoundRect(ctx, x + 118, y + 24, 108, 34, { radius: 12, fill: hexA(COLORS.cyan, 0.12), stroke: hexA(COLORS.cyan, 0.42), lw: 1.4 });
      drawText(ctx, `STAGE ${def.stage}`, x + 172, y + 42, { size: 18, weight: 800, color: COLORS.cyan, align: 'center', mono: true });
      drawText(ctx, def.name, x + 240, y + 42, { size: 31, weight: 800, color: COLORS.white, maxWidth: 440, minSize: 24 });
      if (built) {
        drawText(ctx, `${def.shortName} · 综合 Lv.${level} · 视觉阶位 ${tier + 1}/4（${tierName}）`, x + 118, y + 82, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: 700, minSize: 17 });
        // 右侧总览徽章
        drawRoundRect(ctx, x + 1040 - 202, y + 24, 180, 52, { radius: 16, fill: hexA(COLORS.green, 0.1), stroke: hexA(COLORS.green, 0.4), lw: 1.6 });
        drawText(ctx, `运转中 · Lv.${level}`, x + 1040 - 112, y + 51, { size: 23, weight: 800, color: COLORS.green, align: 'center' });
        for (let ti = 0; ti < 3; ti++) {
          const td = def.tracks[ti];
          const ts = sim.facilityTrackStatus(id, ti);
          const tb = sim.facilityTrackBatchStatus(id, ti, host.batch);
          const ry = y + 104 + ti * 78;
          drawRoundRect(ctx, x + 20, ry, 1000, 68, { radius: 18, fill: 'rgba(8,20,36,0.72)', stroke: ti === 0 ? hexA(COLORS.cyan, 0.24) : '#1D364F', lw: 1.5 });
          const roleColor = ti === 0 ? COLORS.cyan : ti === 1 ? COLORS.amber : COLORS.green;
          drawRoundRect(ctx, x + 32, ry + 16, 5, 36, { radius: 2.5, fill: roleColor });
          drawText(ctx, td.name, x + 50, ry + 32, { size: 25, weight: 800, color: COLORS.white, maxWidth: 190 });
          drawText(ctx, `Lv.${ts.level}/${td.maxLevel}`, x + 246, ry + 33, { size: 20, weight: 700, color: roleColor, mono: true });
          // 第一行是名称与等级，第二行完整展示数值效果和工程说明，不再压缩进窄列。
          drawText(ctx, `${td.effectText} · ${td.desc}`, x + 50, ry + 56, { size: 17, weight: 500, color: COLORS.textSoft, maxWidth: 744, minSize: 15 });
          // 右侧升级按钮
          const bxx = x + 1040 - 228;
          const byy = ry + 7;
          const bw = 210;
          const bh = 54;
          const pressed = host.pressedId === `facility:track:${id}:${ti}`;
          const can = tb.affordable;
          drawRoundRect(ctx, bxx, byy + (pressed ? 2 : 0), bw, bh, {
            radius: 16,
            fill: !can ? '#122338' : pressed ? '#D99E34' : '#F2B84B',
            stroke: !can ? '#27415C' : '#FFE3A1',
            lw: 2,
          });
          drawText(ctx, tb.levels <= 0 ? '已满级' : `+${tb.levels} ${priceText({ cash: tb.total })}`, bxx + bw / 2, byy + 28 + (pressed ? 2 : 0), { size: 23, weight: 800, color: !can ? '#7A9AB8' : '#0A1626', align: 'center', maxWidth: bw - 20, minSize: 16 });
          if (can) {
            ui.hit(`facility:track:${id}:${ti}`, bxx, byy, bw, bh, () => {
              const r = sim.upgradeFacilityTrackBatch(id, ti, host.batch);
              if (r.ok) { host.sfx('upgrade'); host.saveSoon(); }
              else if (r.reason) host.toast(r.reason, COLORS.amber);
            }, 'button');
          }
        }
      } else {
        drawWrappedText(ctx, def.desc, x + 118, y + 76, 646, { size: 19, weight: 500, color: COLORS.textSoft, maxLines: 2, lineHeight: 26 });
        drawText(ctx, `Stage ${def.stage} 建成后解锁 3 条独立升级轨与 4 阶建筑视觉进化`, x + 118, y + 138, { size: 20, weight: 600, color: COLORS.amber, maxWidth: 700, minSize: 16 });
        const fst = sim.facilityStatus(id);
        ui.button({
          id: `facility:build:${id}`,
          x: x + 1040 - 286, y: y + 48, w: 264, h: 96,
          label: `建造 Stage ${def.stage}`,
          sub: fst.canBuild ? priceText(fst.cost) : `${priceText(fst.cost)} · ${fst.reason ?? '未满足'}`,
          variant: 'primary',
          disabled: !fst.canBuild,
          onClick: () => { const r = sim.buildFacility(id); if (r.ok) host.saveSoon(); else if (r.reason) host.toast(r.reason, COLORS.amber); },
          labelSize: 29, subSize: 19,
        });
      }
      y += h + 12;
    }
  } else {
    // ============ 20 节点 4 分支科技树 ============
    const gap = 14;
    const pw = (1040 - gap) / 2;
    const panelH = 880;
    const startY = y;
    for (let bi = 0; bi < TECH_BRANCH_ORDER.length; bi++) {
      const branch = TECH_BRANCH_ORDER[bi];
      const meta = TECH_BRANCH_META[branch];
      const nodes = getTechsByBranch(branch);
      const col = bi % 2;
      const row = Math.floor(bi / 2);
      const px = 20 + col * (pw + gap);
      const py = startY + row * (panelH + gap);
      const ownedCount = nodes.filter((n) => state.tech.includes(n.id)).length;
      drawPanel(ctx, px, py, pw, panelH, { radius: 26, accent: meta.color, stroke: hexA(meta.color, 0.34) });
      drawIconBadge(ctx, px + 52, py + 50, 30, branchIcon(branch), meta.color, { iconScale: 1.05 });
      drawText(ctx, meta.name, px + 94, py + 42, { size: 29, weight: 800, color: meta.color, maxWidth: 250 });
      drawText(ctx, meta.subtitle, px + 94, py + 74, { size: 15, weight: 700, color: hexA(meta.color, 0.8), mono: true, letterSpacing: 1.3 });
      drawRoundRect(ctx, px + pw - 112, py + 28, 92, 40, { radius: 14, fill: hexA(meta.color, 0.12), stroke: hexA(meta.color, 0.45), lw: 1.5 });
      drawText(ctx, `${ownedCount} / ${nodes.length}`, px + pw - 66, py + 49, { size: 21, weight: 800, color: meta.color, align: 'center', mono: true });
      drawLine(ctx, px + 20, py + 96, px + pw - 20, py + 96, hexA(meta.color, 0.22), 1.6);

      const nodeStart = py + 116;
      const nodeH = 132;
      const nodeGap = 14;
      // 前置依赖连线（竖向主干 + 节点接口）
      const spineX = px + 34;
      const firstY = nodeStart + nodeH / 2;
      const lastY = nodeStart + (nodes.length - 1) * (nodeH + nodeGap) + nodeH / 2;
      drawLine(ctx, spineX, firstY, spineX, lastY, 'rgba(122,154,184,0.3)', 3);
      nodes.forEach((node, ni) => {
        const ny = nodeStart + ni * (nodeH + nodeGap);
        const st = sim.techResearchStatus(node.id);
        const owned = st.owned;
        const can = st.canResearch;
        const prevOwned = ni === 0 || state.tech.includes(nodes[ni - 1].id);
        const lineCol = prevOwned ? hexA(meta.color, 0.9) : '#36536F';
        drawLine(ctx, spineX, ni === 0 ? ny + nodeH / 2 : ny - nodeGap + nodeH / 2, spineX, ny + nodeH / 2, lineCol, 3);
        drawLine(ctx, spineX, ny + nodeH / 2, px + 64, ny + nodeH / 2, lineCol, 3);
        // 节点接口圆
        const cxIcon = spineX;
        const cyIcon = ny + nodeH / 2;
        drawRoundRect(ctx, cxIcon - 21, cyIcon - 21, 42, 42, {
          radius: 21,
          fill: owned ? hexA(meta.color, 0.9) : can ? '#143552' : '#0E2238',
          stroke: owned ? meta.color : can ? meta.color : '#36536F',
          lw: 2.4,
        });
        if (owned) drawIcon(ctx, 'check', cxIcon, cyIcon, 24, '#07111F', 3.6);
        else if (can) drawIcon(ctx, branchIcon(branch), cxIcon, cyIcon, 23, meta.color, 3);
        else drawIcon(ctx, 'lock', cxIcon, cyIcon, 21, '#7A9AB8', 3);

        const cardX = px + 64;
        const cardW = pw - 64 - 14;
        drawRoundRect(ctx, cardX, ny, cardW, nodeH, {
          radius: 20,
          fill: owned ? 'rgba(19,49,76,0.92)' : can ? 'rgba(15,38,62,0.92)' : 'rgba(10,24,42,0.78)',
          stroke: owned ? hexA(meta.color, 0.52) : can ? hexA(meta.color, 0.42) : '#223D59',
          lw: owned ? 2.2 : 1.8,
        });
        drawText(ctx, node.name, cardX + 16, ny + 29, { size: 24, weight: 800, color: owned ? COLORS.white : can ? '#EEF8FF' : '#A9C0D9', maxWidth: cardW - 190, minSize: 19 });
        drawWrappedText(ctx, node.effectText, cardX + 16, ny + 52, cardW - 184, { size: 15, weight: 500, color: can || owned ? '#BBD3EA' : '#8FAAC4', maxLines: 3, lineHeight: 19 });
        if (!prevOwned) drawText(ctx, `需先研发前置节点`, cardX + 16, ny + 115, { size: 15, weight: 700, color: COLORS.amber, maxWidth: cardW - 190, minSize: 13 });
        // 右侧按钮
        const bw = 140;
        const bh = 54;
        const bxx = cardX + cardW - bw - 12;
        const byy = ny + nodeH - bh - 14;
        if (owned) {
          drawRoundRect(ctx, bxx, byy, bw, bh, { radius: 16, fill: '#122338', stroke: '#27415C', lw: 1.8 });
          drawText(ctx, '已研发', bxx + bw / 2, byy + 28, { size: 23, weight: 800, color: COLORS.green, align: 'center' });
        } else {
          const pressed = host.pressedId === `tech:research:${node.id}`;
          drawRoundRect(ctx, bxx, byy + (pressed ? 2 : 0), bw, bh, {
            radius: 16,
            fill: can ? pressed ? '#D99E34' : '#F2B84B' : '#122338',
            stroke: can ? '#FFE3A1' : '#27415C',
            lw: 2,
            shadowColor: can ? 'rgba(242,184,75,0.24)' : undefined,
            shadowBlur: 12,
            shadowY: 3,
          });
          drawText(ctx, can ? '研发' : '未解锁', bxx + bw / 2, byy + 28 + (pressed ? 2 : 0), { size: 23, weight: 800, color: can ? '#0A1626' : '#7A9AB8', align: 'center' });
          if (can) {
            ui.hit(`tech:research:${node.id}`, bxx, byy, bw, bh, () => {
              const r = sim.researchTech(node.id);
              if (r.ok) host.saveSoon();
              else if (r.reason) host.toast(r.reason, COLORS.amber);
            }, 'button');
          }
        }
        // 成本
        // priceText 已带货币符号并自动省略零项：¥18.00K · 科70（科研不是货币，不再叠加 ¥）。
        const cleanCost = priceText(st.cost);
        if (!owned) {
          const afford = state.cash >= st.cost.cash && state.science >= st.cost.science;
          drawText(ctx, cleanCost, bxx + bw / 2, ny + 38, { size: 17, weight: 700, color: afford ? COLORS.amber : '#7A9AB8', align: 'center', mono: true, maxWidth: bw + 26, minSize: 13 });
          if (!prevOwned) drawText(ctx, '需前置', bxx + bw / 2, ny + 56, { size: 15, weight: 600, color: '#7A9AB8', align: 'center' });
        } else {
          drawText(ctx, `T${node.tier} · 已生效`, bxx + bw / 2, ny + 38, { size: 17, weight: 700, color: COLORS.green, align: 'center' });
        }
      });
    }
    y = startY + 2 * (panelH + gap) + 8;
  }
  const contentBottom = y + 8;
  ctx.restore();
  return Math.max(0, contentBottom - clipBottom);
}
