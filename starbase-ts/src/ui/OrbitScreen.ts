import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import { SKINS } from '../config/expeditions';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { COLORS } from '../config/theme';
import {
  drawText, drawRoundRect, drawLine, hexA, clamp, formatCompact, traceRoundRect, drawCircle,
} from '../render/CanvasKit';
import { prestigeEligible, prestigeGain } from '../core/formulas';
import type { ExpeditionId, StationModuleId } from '../core/types';
import { drawIcon, stationIcon } from './Icons';
import { drawIconBadge, drawPanel, priceText, compact, type Ui, type UiHost } from './UIKit';
import { renderBatchBar, renderSubtabs } from './HangarScreen';

const EXP_COLOR: Record<ExpeditionId, string> = {
  leo_constellation: '#47D1FF',
  geo_relay: '#7A9BFF',
  lunar_base: '#F2B84B',
  mars_outpost: '#FF8B5C',
  europa_station: '#B48CFF',
};

const EXP_ORDER_TEXT = ['01', '02', '03', '04', '05'];

/** 近地轨道蓝图视口：地球弧线只在本页、本视口绘制。 */
function drawOrbitViewport(ctx: CanvasRenderingContext2D, host: UiHost, x: number, y: number, w: number, h: number): void {
  const state = host.state;
  const time = host.time;
  ctx.save();
  traceRoundRect(ctx, x + 2, y + 2, w - 4, h - 4, 28);
  ctx.clip();
  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, '#061224');
  bg.addColorStop(0.55, '#081A30');
  bg.addColorStop(1, '#07162A');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // 细网格
  ctx.strokeStyle = 'rgba(71,209,255,0.05)';
  ctx.lineWidth = 1;
  for (let gx = x + 24; gx < x + w; gx += 52) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + 24; gy < y + h; gy += 52) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  // 深空星点
  for (let i = 0; i < 86; i++) {
    const sx = x + 14 + ((i * 197 + 31) % (w - 28));
    const sy = y + 14 + ((i * 131 + 67) % Math.floor(h * 0.62));
    const twinkle = 0.35 + 0.35 * Math.sin(time * (0.6 + (i % 5) * 0.17) + i * 1.7);
    const r = i % 11 === 0 ? 2.1 : i % 4 === 0 ? 1.5 : 1.0;
    ctx.fillStyle = i % 7 === 0 ? `rgba(242,184,75,${(twinkle * 0.7).toFixed(3)})` : `rgba(180,225,255,${(twinkle * 0.86).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 轨道椭圆（虚线）
  const cx = x + w / 2;
  const cy = y + 314;
  // 轨道半径与站体全宽（含太阳翼）一起校核：站体任何相位都完整停留在视口内。
  const orbitRx = 326;
  const orbitRy = 106;
  const stationScale = 0.86;
  ctx.save();
  ctx.setLineDash([10, 9]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(71,209,255,0.34)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, orbitRx, orbitRy, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 12]);
  ctx.strokeStyle = 'rgba(71,209,255,0.16)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, orbitRx + 34, orbitRy + 22, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // ---------------- 蓝图地球弧线 ----------------
  const ex = cx;
  const ey = y + 900;
  const er = 556;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ex, ey, er, 0, Math.PI * 2);
  ctx.clip();
  const earthFill = ctx.createRadialGradient(ex - 120, y + 400, 30, ex, ey - 120, er);
  earthFill.addColorStop(0, '#1A5685');
  earthFill.addColorStop(0.32, '#0E3A62');
  earthFill.addColorStop(0.72, '#0A2442');
  earthFill.addColorStop(1, '#06172D');
  ctx.fillStyle = earthFill;
  ctx.fillRect(x, y, w, h);
  // 经纬网格
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(71,209,255,0.17)';
  for (let i = 1; i <= 6; i++) {
    const yy = ey - er + i * (er * 0.13);
    const rr = Math.sqrt(Math.max(0, er * er - (yy - ey) * (yy - ey)));
    ctx.beginPath();
    ctx.ellipse(ex, yy, rr, rr * 0.2, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = -3; i <= 3; i++) {
    const rx = (er * Math.abs(i)) / 3.6;
    ctx.beginPath();
    ctx.ellipse(ex, ey, Math.max(1, rx), er, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  // 抽象大陆蓝图轮廓（北半球可见部分）
  const landA = (pts: number[][], color: string, fill: string) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const px = ex + p[0] * er;
      const py = y + 348 + p[1] * (h - 348);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  ctx.save();
  ctx.globalAlpha = 0.85;
  landA(
    [[-0.62, 0.26], [-0.52, 0.07], [-0.38, 0.03], [-0.3, 0.14], [-0.18, 0.1], [-0.1, 0.22], [-0.2, 0.33], [-0.28, 0.5], [-0.36, 0.78], [-0.46, 0.64], [-0.52, 0.42]],
    'rgba(154,232,255,0.62)', 'rgba(71,209,255,0.09)',
  );
  landA(
    [[-0.02, 0.26], [0.06, 0.12], [0.2, 0.15], [0.28, 0.06], [0.36, 0.2], [0.3, 0.36], [0.18, 0.45], [0.1, 0.68], [0.02, 0.7], [-0.03, 0.46]],
    'rgba(154,232,255,0.58)', 'rgba(71,209,255,0.08)',
  );
  landA(
    [[0.46, 0.14], [0.58, 0.08], [0.66, 0.18], [0.62, 0.3], [0.52, 0.33], [0.44, 0.25]],
    'rgba(242,184,75,0.48)', 'rgba(242,184,75,0.06)',
  );
  ctx.restore();
  // 大陆上的坐标点
  const cityPoints = [[-0.43, 0.22], [-0.3, 0.16], [0.02, 0.31], [0.2, 0.24], [0.56, 0.18]];
  cityPoints.forEach((p, i) => {
    const px = ex + p[0] * er;
    const py = y + 348 + p[1] * (h - 348);
    const pulse = 0.5 + 0.5 * Math.sin(time * 2 + i * 1.3);
    ctx.fillStyle = `rgba(242,184,75,${(0.45 + pulse * 0.45).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(242,184,75,${(0.2 + pulse * 0.2).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px, py, 7 + pulse * 7, 0, Math.PI * 2);
    ctx.stroke();
  });
  // 地球大气层光晕（内缘）
  const rimGrad = ctx.createRadialGradient(ex, ey, er - 110, ex, ey, er);
  rimGrad.addColorStop(0, 'rgba(71,209,255,0)');
  rimGrad.addColorStop(0.8, 'rgba(71,209,255,0.12)');
  rimGrad.addColorStop(1, 'rgba(154,232,255,0.4)');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  // 地球边缘高光弧
  ctx.save();
  ctx.shadowColor = 'rgba(71,209,255,0.75)';
  ctx.shadowBlur = 22;
  ctx.strokeStyle = 'rgba(120,223,255,0.88)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(ex, ey, er, Math.PI * 1.255, Math.PI * 1.745);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(71,209,255,0.26)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(ex, ey, er - 16, Math.PI * 1.28, Math.PI * 1.72);
  ctx.stroke();
  ctx.restore();

  // 地球外缘刻度
  ctx.save();
  ctx.strokeStyle = 'rgba(71,209,255,0.42)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 33; i++) {
    const a = Math.PI * 1.22 + (i / 32) * Math.PI * 0.56;
    const r1 = er + 12;
    const r2 = er + (i % 4 === 0 ? 28 : 20);
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(a) * r1, ey + Math.sin(a) * r1);
    ctx.lineTo(ex + Math.cos(a) * r2, ey + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();

  // ---------------- 环绕运行的模块化空间站 ----------------
  const angle = Math.PI + 0.16 + (((time * 0.052) % 1) * (Math.PI - 0.32));
  const sx = cx + Math.cos(angle) * orbitRx;
  const sy = cy + Math.sin(angle) * orbitRy;
  // 尾迹光点
  for (let i = 1; i <= 8; i++) {
    const ta = angle - i * 0.022;
    const tx = cx + Math.cos(ta) * orbitRx;
    const ty = cy + Math.sin(ta) * orbitRy;
    ctx.fillStyle = `rgba(71,209,255,${(0.28 - i * 0.03).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(tx, ty, Math.max(1, 3.2 - i * 0.3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(Math.sin(angle) * 0.16);
  ctx.scale(stationScale, stationScale);
  const coreBuilt = state.station.core.built;
  const mk = (id: StationModuleId) => state.station[id].built;
  // 太阳翼（左右对称）
  for (const dir of [-1, 1]) {
    const wingX = dir * 96;
    if (mk('solar')) {
      ctx.fillStyle = 'rgba(71,209,255,0.22)';
      ctx.strokeStyle = '#7ADFFF';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.rect(wingX, -30, 104, 23);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.rect(wingX, 8, 104, 23);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(154,232,255,0.55)';
      ctx.lineWidth = 1.2;
      for (let gx = wingX + 18; gx < wingX + 102; gx += 17) {
        ctx.beginPath();
        ctx.moveTo(gx, -29);
        ctx.lineTo(gx, -8);
        ctx.moveTo(gx, 9);
        ctx.lineTo(gx, 30);
        ctx.stroke();
      }
    } else {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(122,154,184,0.6)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(wingX, -30, 104, 23);
      ctx.strokeRect(wingX, 8, 104, 23);
      ctx.restore();
    }
  }
  // 主桁架
  ctx.strokeStyle = coreBuilt ? '#9AE8FF' : 'rgba(122,154,184,0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-100, 0);
  ctx.lineTo(100, 0);
  ctx.stroke();
  ctx.lineWidth = 1.6;
  for (let tx = -88; tx < 88; tx += 22) {
    ctx.beginPath();
    ctx.moveTo(tx, -6);
    ctx.lineTo(tx + 11, 6);
    ctx.lineTo(tx + 22, -6);
    ctx.stroke();
  }
  // 核心节点舱
  drawRoundRect(ctx, -48, -22, 96, 44, {
    radius: 14,
    fill: coreBuilt ? '#123B5C' : '#0B2038',
    stroke: coreBuilt ? '#9AE8FF' : 'rgba(122,154,184,0.7)',
    lw: 2.6,
  });
  if (coreBuilt) {
    drawIcon(ctx, 'core', 0, 0, 32, '#E8FAFF', 2.8);
    const blink = 0.45 + 0.45 * Math.sin(time * 4.2);
    ctx.fillStyle = `rgba(60,227,154,${(0.5 + blink * 0.5).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(44, -22, 3.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawIcon(ctx, 'core', 0, 0, 30, '#7A9AB8', 2.4);
  }
  // 科研舱（下方）
  drawRoundRect(ctx, -24, 26, 48, 28, {
    radius: 10,
    fill: mk('lab') ? 'rgba(71,209,255,0.26)' : 'rgba(10,24,42,0.7)',
    stroke: mk('lab') ? '#7ADFFF' : 'rgba(122,154,184,0.55)',
    lw: 2.2,
  });
  if (mk('lab')) {
    ctx.fillStyle = '#9AE8FF';
    ctx.beginPath();
    ctx.arc(-8, 40, 3.5, 0, Math.PI * 2);
    ctx.arc(8, 40, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // 加注坞（左）
  drawRoundRect(ctx, -86, -20, 30, 40, {
    radius: 10,
    fill: mk('refuel') ? 'rgba(60,227,154,0.22)' : 'rgba(10,24,42,0.7)',
    stroke: mk('refuel') ? COLORS.green : 'rgba(122,154,184,0.55)',
    lw: 2.2,
  });
  if (mk('refuel')) drawText(ctx, 'LOX', -71, 4, { size: 13, weight: 800, color: COLORS.green, align: 'center', mono: true });
  // 观测舱（上右）
  if (mk('obs')) {
    ctx.strokeStyle = COLORS.amberBright;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(18, -22);
    ctx.lineTo(32, -42);
    ctx.stroke();
    drawCircle(ctx, 36, -47, 8, 'rgba(242,184,75,0.22)', COLORS.amberBright, 2.2);
  } else {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(122,154,184,0.58)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(18, -22);
    ctx.lineTo(32, -42);
    ctx.stroke();
    ctx.restore();
  }
  // 测控阵（右端）
  ctx.strokeStyle = mk('ttcd') ? COLORS.greenBright : 'rgba(122,154,184,0.58)';
  ctx.lineWidth = 2.4;
  if (mk('ttcd')) {
    ctx.beginPath();
    ctx.arc(96, 0, 17, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(96, 0);
    ctx.lineTo(108, -11);
    ctx.stroke();
    ctx.fillStyle = `rgba(60,227,154,${(0.35 + 0.3 * Math.sin(time * 3)).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(108, -11, 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(96, 0, 16, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 视口内顶部不透明遥测条
  drawRoundRect(ctx, x + 22, y + 20, 486, 46, { radius: 15, fill: 'rgba(6,17,31,0.95)', stroke: 'rgba(71,209,255,0.38)', lw: 1.6 });
  drawIcon(ctx, 'satellite', x + 50, y + 43, 25, COLORS.cyan, 2.6);
  drawText(ctx, 'ORBITAL BLUEPRINT · 近地轨道 420 km', x + 70, y + 44, { size: 19, weight: 700, color: '#BFEFFF', mono: true, maxWidth: 420, minSize: 15 });
  drawRoundRect(ctx, x + w - 258, y + 20, 236, 46, { radius: 15, fill: 'rgba(6,17,31,0.95)', stroke: hexA(COLORS.amber, 0.38), lw: 1.6 });
  drawIcon(ctx, 'station', x + w - 228, y + 43, 26, COLORS.amber, 2.6);  drawText(ctx, `已入轨 ${STATION_MODULE_ORDER.filter((id) => state.station[id].built).length} / 6 舱段`, x + w - 204, y + 44, { size: 19, weight: 800, color: COLORS.amberBright, maxWidth: 176, minSize: 15 });

  // 地球标签
  drawText(ctx, 'EARTH · 蓝图弧线 / LEO 420 km', x + 28, y + h - 24, { size: 17, weight: 700, color: 'rgba(154,232,255,0.82)', mono: true, letterSpacing: 1.2 });
  drawText(ctx, '蓝图为示意图 · 模块随建造状态入轨点亮', x + w - 28, y + h - 24, { size: 16, weight: 600, color: 'rgba(170,204,232,0.7)', align: 'right' });
  ctx.restore();
  drawRoundRect(ctx, x, y, w, h, { radius: 30, stroke: hexA(COLORS.cyan, 0.38), lw: 2.2 });
}

export function renderOrbit(ui: Ui, host: UiHost, clipTop: number, clipBottom: number, scrollY: number): number {
  const ctx = ui.ctx;
  const W = 1080;
  const state = host.state;
  const sim = host.sim;
  const sub = host.subOf('orbit');
  renderSubtabs(
    ui, 20, clipTop + 8, 1040,
    [
      { id: 'station', label: '轨道空间站', icon: 'station' },
      { id: 'expedition', label: '星际远征', icon: 'radar' },
      { id: 'prestige', label: '跨代跃迁', icon: 'prestige' },
    ],
    sub,
    (id) => host.setSubtab('orbit', id),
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
  const x = 20;
  const w = 1040;

  if (sub === 'station') {
    // ============ 近地轨道空间站蓝图主视口 ============
    const vh = 612;
    if (y + vh > listTop - 10 && y < clipBottom + 10) {
      drawOrbitViewport(ctx, host, x, y, w, vh);
    }
    y += vh + 12;
    // 空间站产出总览
    const s = host.stats;
    drawPanel(ctx, x, y, w, 128, { radius: 24, accent: COLORS.green, stroke: hexA(COLORS.green, 0.28) });
    drawIconBadge(ctx, x + 54, y + 44, 28, 'boost', COLORS.green);
    drawText(ctx, '空间站持续被动产出', x + 94, y + 40, { size: 25, weight: 800, color: COLORS.white });
    drawText(ctx, '随舱段等级与时代加成放大', x + 94, y + 72, { size: 19, weight: 600, color: COLORS.textSoft });
    const outs: Array<{ ic: 'cash' | 'science' | 'rep'; color: string; text: string }> = [
      { ic: 'cash', color: COLORS.amber, text: `+¥${compact(s.stationCashPerMin)}/分` },
      { ic: 'science', color: COLORS.cyan, text: `+${s.stationSciencePerMin.toFixed(1)}/分` },
      { ic: 'rep', color: COLORS.green, text: `+${s.stationRepPerMin.toFixed(2)}/分` },
    ];
    outs.forEach((o, i) => {
      const ox = x + 500 + i * 180;
      drawRoundRect(ctx, ox, y + 30, 172, 68, { radius: 18, fill: 'rgba(8,20,36,0.72)', stroke: hexA(o.color, 0.32), lw: 1.5 });
      drawIcon(ctx, o.ic, ox + 30, y + 64, 28, o.color, 2.6);
      drawText(ctx, o.text, ox + 52, y + 70, { size: 24, weight: 800, color: o.color, maxWidth: 112, minSize: 17 });
    });
    y += 142;

    // ============ 6 大模块化舱段 ============
    y = renderBatchBar(ui, host, x, y, w, '舱段批量升级步长');
    STATION_MODULE_ORDER.forEach((id, mi) => {
      const def = STATION_MODULES[id];
      const st = sim.stationStatus(id);
      const ms = state.station[id];
      const built = ms.built;
      const level = ms.level;
      const h = built ? 292 : 238;
      const accent = built ? COLORS.cyan : id === 'core' ? COLORS.amber : '#5B7FA3';
      drawPanel(ctx, x, y, w, h, { radius: 26, accent: built ? COLORS.cyan : undefined, stroke: hexA(built ? COLORS.cyan : '#36536F', built ? 0.34 : 0.3) });
      drawIconBadge(ctx, x + 64, y + 56, 34, stationIcon(id), built ? COLORS.cyan : '#8FAAC4');
      drawText(ctx, `MODULE 0${mi + 1}`, x + 114, y + 34, { size: 16, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 1.6 });
      drawText(ctx, def.name, x + 114, y + 68, { size: 32, weight: 800, color: built ? COLORS.white : '#C3D6E9', maxWidth: 480, minSize: 25 });
      if (built) {
        drawRoundRect(ctx, x + w - 200, y + 26, 176, 48, { radius: 16, fill: hexA(COLORS.green, 0.12), stroke: hexA(COLORS.green, 0.48), lw: 1.6 });
        drawText(ctx, `在轨 · Lv.${level}/${def.maxLevel}`, x + w - 112, y + 51, { size: 21, weight: 800, color: COLORS.green, align: 'center', maxWidth: 160, minSize: 17 });
      } else {
        drawRoundRect(ctx, x + w - 200, y + 26, 176, 48, { radius: 16, fill: '#102338', stroke: '#36536F', lw: 1.6 });
        drawText(ctx, id === 'core' ? '待发射入轨' : '等待对接', x + w - 112, y + 51, { size: 21, weight: 700, color: '#8FAAC4', align: 'center' });
      }
      // 描述
      const descLines = def.desc.length > 34 ? 2 : 1;
      ctx.save();
      ctx.fillStyle = '#B7CDE4';
      ctx.font = '500 20px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
      // 手动画描述（最多两行，宽度 w-80）
      const maxW = w - 72;
      let line1 = def.desc;
      let line2 = '';
      if (ctx.measureText(def.desc).width > maxW) {
        let cut = def.desc.length;
        while (cut > 1 && ctx.measureText(def.desc.slice(0, cut) + '…').width > maxW) cut--;
        line1 = def.desc.slice(0, cut) + '…';
        line2 = '';
      }
      ctx.restore();
      drawText(ctx, line1, x + 28, y + 120, { size: 20, weight: 500, color: built ? '#B7CDE4' : '#95B1CC', maxWidth: maxW, minSize: 17 });
      if (descLines === 2) drawText(ctx, line2, x + 28, y + 146, { size: 20, weight: 500, color: '#95B1CC' });
      if (built) {
        // 产出条
        const lvlScale = 1 + 0.35 * (level - 1);
        const outStr = `基础产出 +¥${compact(def.cashPerMin)}/分 · +${(def.sciencePerMin).toFixed(1)} 科研/分` + (def.repPerMin > 0 ? ` · +${def.repPerMin} 声誉/分` : '');
        drawRoundRect(ctx, x + 24, y + 164, w - 48, 46, { radius: 15, fill: 'rgba(9,23,42,0.72)', stroke: hexA(COLORS.cyan, 0.24), lw: 1.4 });
        drawIcon(ctx, 'boost', x + 52, y + 187, 24, COLORS.green, 2.6);
        drawText(ctx, outStr, x + 72, y + 189, { size: 20, weight: 700, color: COLORS.green, maxWidth: 560, minSize: 16 });
        drawText(ctx, `Lv.${level} 实际倍率 ×${lvlScale.toFixed(2)}`, x + w - 26, y + 189, { size: 19, weight: 700, color: COLORS.cyan, align: 'right', maxWidth: 360, minSize: 16 });
        // 升级按钮
        const sbatch = sim.stationBatchUpgradeStatus(id, host.batch);
        const maxed = sbatch.levels <= 0;
        ui.button({
          id: `station:upgrade:${id}`,
          x: x + w - 360, y: y + h - 82, w: 336, h: 64,
          label: maxed ? '舱段已满级' : `批量升级 +${sbatch.levels} 级`,
          sub: maxed ? undefined : `${priceText({ cash: sbatch.cash, science: sbatch.science })}${sbatch.affordable ? '' : ' · 资源不足'}`,
          variant: 'primary',
          disabled: !sbatch.affordable,
          icon: maxed ? 'check' : 'boost',
          labelSize: maxed ? 27 : 25, subSize: 18,
          onClick: () => {
            const r = sim.upgradeStationModuleBatch(id, host.batch);
            if (r.ok) { host.sfx('upgrade'); host.haptic('medium'); host.saveSoon(); }
            else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
        });
        drawText(ctx, `下一级 Lv.${Math.min(def.maxLevel, level + 1)}：产出系数提升至 ×${(1 + 0.35 * Math.min(def.maxLevel - 1, level)).toFixed(2)}`, x + 28, y + h - 46, { size: 19, weight: 600, color: COLORS.textMuted, maxWidth: 600, minSize: 16 });
      } else {
        const need: string[] = [];
        if (def.unlockTech && def.unlockTech.length > 0) need.push('需科技：轨道低温加注站');
        if (id !== 'core' && !state.station.core.built) need.push('需先建成核心节点舱');
        need.push(`门槛：累计声誉 ${def.buildRep}`);
        drawText(ctx, need.join(' · '), x + 28, y + 164, { size: 19, weight: 600, color: COLORS.amber, maxWidth: w - 56, minSize: 15 });
        ui.button({
          id: `station:build:${id}`,
          x: x + w - 360, y: y + h - 80, w: 336, h: 62,
          label: `建造 ${def.shortName}`,
          sub: st.canBuild ? `${priceText(st.buildCost)} · 入轨即产` : `${priceText(st.buildCost)} · ${st.reason ?? '未满足'}`,
          variant: id === 'core' ? 'primary' : 'secondary',
          disabled: !st.canBuild,
          icon: 'station',
          labelSize: 26, subSize: 17,
          onClick: () => {
            const r = sim.buildStationModule(id);
            if (r.ok) {
              host.sfx('build');
              host.haptic('heavy');
              host.toast(`${def.name} 已入轨对接，开始持续产出`, COLORS.green);
              host.saveSoon();
            } else if (r.reason) host.toast(r.reason, COLORS.amber);
          },
        });
        drawText(ctx, `基础产出 +¥${compact(def.cashPerMin)}/分 · +${def.sciencePerMin} 科研/分`, x + 28, y + h - 44, { size: 19, weight: 600, color: COLORS.textMuted, maxWidth: 600, minSize: 16 });
      }
      y += h + 12;
    });
    y += 10;
  } else if (sub === 'expedition') {
    const completedCount = EXPEDITION_ORDER.filter((id) => state.expeditions[id].completed).length;
    drawPanel(ctx, x, y, w, 170, { radius: 26, accent: COLORS.cyan, stroke: hexA(COLORS.cyan, 0.34) });
    drawIconBadge(ctx, x + 66, y + 58, 34, 'radar', COLORS.cyan, { glow: true });
    drawText(ctx, '星际里程碑远征', x + 114, y + 48, { size: 33, weight: 800, color: COLORS.white });
    drawText(ctx, `已完成 ${completedCount} / 5 大工程 · 通过重型发射累计有效载荷吨位（Tons），逐段点亮星际航路`, x + 114, y + 86, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 17 });
    drawRoundRect(ctx, x + 24, y + 112, w - 48, 34, { radius: 12, fill: 'rgba(9,23,42,0.68)', stroke: '#223D59', lw: 1.3 });
    drawIcon(ctx, 'rocket', x + 50, y + 129, 24, COLORS.amber, 2.6);
    drawText(ctx, '吨位来源：现役满足级别/标签要求的火箭每次发射自动计入当前可推进的远征工程', x + 72, y + 130, { size: 19, weight: 600, color: '#C6DCF0', maxWidth: w - 110, minSize: 15 });
    y += 184;

    for (let ei = 0; ei < EXPEDITION_ORDER.length; ei++) {
      const id = EXPEDITION_ORDER[ei];
      const def = EXPEDITIONS[id];
      const es = state.expeditions[id];
      const info = sim.expeditionInfo(id);
      const color = EXP_COLOR[id];
      const done = es.completed;
      const active = info.active && !done;
      const h = 410;
      drawPanel(ctx, x, y, w, h, { radius: 28, accent: done ? COLORS.green : active ? color : '#4A6885', stroke: hexA(done ? COLORS.green : color, done ? 0.58 : active ? 0.44 : 0.2), glow: active });
      // 序号徽章
      drawRoundRect(ctx, x + 24, y + 24, 84, 76, { radius: 22, fill: hexA(color, active || done ? 0.16 : 0.07), stroke: hexA(color, active || done ? 0.72 : 0.3), lw: 2.2 });
      drawText(ctx, EXP_ORDER_TEXT[ei], x + 66, y + 74, { size: 38, weight: 800, color: active || done ? color : '#7A9AB8', align: 'center', mono: true });
      drawText(ctx, def.name, x + 128, y + 52, { size: 34, weight: 800, color: done || active ? COLORS.white : '#B4C9DF', maxWidth: 560, minSize: 27 });
      drawText(ctx, def.subtitle, x + 128, y + 86, { size: 18, weight: 700, color: hexA(color, active || done ? 0.92 : 0.55), mono: true, letterSpacing: 1.1, maxWidth: 600 });
      // 状态
      drawRoundRect(ctx, x + w - 224, y + 26, 200, 54, { radius: 18, fill: done ? 'rgba(60,227,154,0.14)' : active ? hexA(color, 0.12) : '#102338', stroke: done ? hexA(COLORS.green, 0.72) : active ? hexA(color, 0.6) : '#36536F', lw: 2 });
      drawIcon(ctx, done ? 'check' : active ? 'rocket' : 'lock', x + w - 190, y + 53, 26, done ? COLORS.green : active ? color : '#7A9AB8', 3);
      drawText(ctx, done ? '工程竣工' : active ? '施工进行中' : '未解锁', x + w - 106, y + 54, { size: 23, weight: 800, color: done ? COLORS.green : active ? color : '#8FAAC4', align: 'center' });
      // 描述
      drawText(ctx, def.desc, x + 26, y + 132, { size: 20, weight: 500, color: done || active ? '#B7CDE4' : '#8FAAC4', maxWidth: w - 52, minSize: 16 });
      // 标签 chips
      const tags: Array<{ t: string; c: string }> = [
        { t: `火箭 ≥ T${def.minTier}`, c: COLORS.cyan },
        { t: `航程有效载荷 ${def.requiredTons} t`, c: COLORS.amber },
        { t: `永久加成：${def.passiveBonusText}`, c: COLORS.green },
      ];
      let tgx = x + 26;
      for (const tg of tags) {
        ctx.save();
        ctx.font = '700 18px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
        const tw = Math.min(390, ctx.measureText(tg.t).width + 24);
        ctx.restore();
        if (tgx + tw > x + w - 24) break;
        drawRoundRect(ctx, tgx, y + 154, tw, 34, { radius: 11, fill: 'rgba(10,26,46,0.75)', stroke: hexA(tg.c, 0.28), lw: 1.3 });
        drawText(ctx, tg.t, tgx + tw / 2, y + 172, { size: 18, weight: 700, color: done || active ? tg.c : '#8FAAC4', align: 'center', maxWidth: tw - 8, minSize: 14 });
        tgx += tw + 8;
      }
      // 进度
      const pct = done ? 1 : clamp(es.tons / def.requiredTons, 0, 1);
      drawText(ctx, '工程进度', x + 26, y + 222, { size: 21, weight: 700, color: COLORS.textSoft });
      drawText(ctx, `${compact(es.tons)} / ${def.requiredTons} t · ${Math.floor(pct * 100)}%`, x + w - 26, y + 222, { size: 23, weight: 800, color: done ? COLORS.green : color, align: 'right', mono: false });
      const bx = x + 26;
      const bw = w - 52;
      const barY = y + 238;
      drawRoundRect(ctx, bx, barY, bw, 22, { radius: 11, fill: '#08182B', stroke: '#223D59', lw: 1.5 });
      // 分段阈值
      const segW = def.segmentWeights.reduce((a, b) => a + b, 0);
      let accW = 0;
      for (let si = 0; si < def.segmentWeights.length; si++) {
        accW += def.segmentWeights[si];
        const cutoff = accW / segW;
        const segEnd = Math.min(cutoff, pct);
        const segStart = cutoff - def.segmentWeights[si] / segW;
        if (segEnd > segStart) {
          drawRoundRect(ctx, bx + bw * segStart + 2, barY + 2, Math.max(8, bw * (segEnd - segStart) - 4), 18, { radius: 9, fill: si === 0 ? hexA(color, 0.95) : si === 1 ? hexA(color, 0.78) : hexA(color, 0.6) });
        }
        if (si < def.segmentWeights.length - 1) {
          drawLine(ctx, bx + bw * cutoff, barY - 6, bx + bw * cutoff, barY + 28, hexA(color, 0.55), 2);
        }
      }
      // 三段标注
      const segLabels = ['一期 · 试验段', '二期 · 主体段', '三期 · 竣工段'];
      for (let si = 0; si < 3; si++) {
        const doneSeg = (es.segmentsBuilt ?? 0) > si || pct >= [def.segmentWeights[0], def.segmentWeights[0] + def.segmentWeights[1], 1][si] / segW - 1e-6;
        const lx = bx + (bw * (si * 2 + 1)) / 6;
        drawIcon(ctx, doneSeg ? 'check' : 'clock', lx - 52, y + 286, 22, doneSeg ? COLORS.green : '#7A9AB8', 2.6);
        drawText(ctx, segLabels[si], lx - 34, y + 287, { size: 18, weight: doneSeg ? 700 : 500, color: doneSeg ? COLORS.green : '#8FAAC4' });
      }
      // 解锁条件 / 奖励
      const reqParts: string[] = [];
      if (def.requiredStation) reqParts.push(`空间站·${STATION_MODULES[def.requiredStation].shortName}`);
      if (def.requiredTech) reqParts.push(`科技·${def.requiredTech.map((t) => t).length}项`);
      drawRoundRect(ctx, x + 24, y + 312, w - 48, 74, { radius: 18, fill: 'rgba(8,20,36,0.68)', stroke: done ? hexA(COLORS.green, 0.34) : '#223D59', lw: 1.5 });
      if (done) {
        drawIcon(ctx, 'check', x + 54, y + 349, 28, COLORS.green, 3.2);
        drawText(ctx, `竣工奖励已入账 · ${def.passiveBonusText}`, x + 78, y + 351, { size: 23, weight: 800, color: COLORS.green, maxWidth: 520, minSize: 18 });
        drawText(ctx, `+¥${compact(def.rewardCash)} · +${compact(def.rewardScience)} 科研 · +${compact(def.rewardRep)} 声誉`, x + w - 26, y + 353, { size: 18, weight: 600, color: COLORS.textSoft, align: 'right', maxWidth: 360, minSize: 14 });
      } else if (active) {
        drawIcon(ctx, 'rocket', x + 54, y + 349, 28, color, 2.8);        drawText(ctx, `继续使用 T${def.minTier}+ 合格火箭发射，运送剩余 ${Math.max(0, Math.ceil(def.requiredTons - es.tons))} t 有效载荷`, x + 78, y + 351, { size: 21, weight: 700, color: '#D4E8FA', maxWidth: w - 126, minSize: 16 });
      } else {
        drawIcon(ctx, 'lock', x + 54, y + 349, 28, COLORS.amber, 2.8);        drawText(ctx, `解锁条件：${info.reason ?? reqParts.join(' · ')}`, x + 78, y + 351, { size: 21, weight: 700, color: COLORS.amber, maxWidth: w - 126, minSize: 16 });
      }
      y += h + 12;
    }
    y += 10;
  } else {
    // ================= 跨代跃迁 Prestige =================
    const eligible = prestigeEligible(state);
    const gain = prestigeGain(state);
    const medalBonus = 1 + 0.12 * state.medals;
    // 主视觉卡
    const gh = 520;
    drawPanel(ctx, x, y, w, gh, { radius: 30, accent: COLORS.amber, glow: eligible, stroke: hexA(COLORS.amber, eligible ? 0.68 : 0.3) });
    // 背景装饰星轨
    ctx.save();
    traceRoundRect(ctx, x + 2, y + 2, w - 4, gh - 4, 28);
    ctx.clip();
    for (let i = 0; i < 3; i++) {
      const rr = 180 + i * 85;
      ctx.strokeStyle = `rgba(242,184,75,${(0.13 - i * 0.03).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w - 120, y + 118, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const sx = x + 40 + ((i * 173 + 41) % (w - 80));
      const sy = y + 24 + ((i * 89 + 17) % 250);
      ctx.fillStyle = `rgba(255,211,122,${(0.16 + 0.16 * Math.sin(host.time * 1.3 + i)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    drawIconBadge(ctx, x + 78, y + 74, 42, 'prestige', COLORS.amber, { glow: true, iconScale: 1.1 });
    drawText(ctx, '航天新纪元', x + 144, y + 66, { size: 44, weight: 800, color: COLORS.amberBright });
    drawText(ctx, 'PRESTIGE · 跨代跃迁', x + 146, y + 104, { size: 21, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 1.6 });
    // 三个统计卡
    const statW = (w - 60 - 24) / 3;
    const statsData: Array<{ label: string; value: string; color: string }> = [
      { label: '当前纪元 ERA', value: `${state.era}`, color: COLORS.white },
      { label: '星海勋章 MEDALS', value: `${state.medals}`, color: COLORS.amberBright },
      { label: '永久收益倍率', value: `×${medalBonus.toFixed(2)}`, color: COLORS.green },
    ];
    statsData.forEach((sd, i) => {
      const sx = x + 30 + i * (statW + 12);
      drawRoundRect(ctx, sx, y + 150, statW, 112, { radius: 22, fill: 'rgba(8,20,36,0.8)', stroke: hexA(sd.color, 0.28), lw: 1.6 });
      drawText(ctx, sd.label, sx + 22, y + 184, { size: 18, weight: 700, color: COLORS.textSoft, maxWidth: statW - 40, minSize: 15 });
      drawText(ctx, sd.value, sx + 22, y + 236, { size: 42, weight: 800, color: sd.color, mono: true, maxWidth: statW - 40, minSize: 28 });
    });
    drawText(ctx, '开启新纪元将重置星港设施、资金/科研/可支配声誉与空间站、远征进度，', x + 34, y + 300, { size: 22, weight: 600, color: '#C6DCF0', maxWidth: w - 68, minSize: 17 });
    drawText(ctx, '但永久保留 20 项科技蓝图、已招募专家与星级、已解锁火箭与星海勋章。', x + 34, y + 334, { size: 22, weight: 600, color: '#C6DCF0', maxWidth: w - 68, minSize: 17 });
    drawRoundRect(ctx, x + 28, y + 360, w - 56, 66, { radius: 18, fill: 'rgba(242,184,75,0.08)', stroke: hexA(COLORS.amber, 0.36), lw: 1.5 });
    drawIcon(ctx, 'medal', x + 62, y + 393, 32, COLORS.amber, 2.6);    drawText(ctx, eligible ? `本次跃迁可获得 ${gain} 枚星海勋章 · 全收益永久 +${Math.round(gain * 12)}%` : '跃迁资格：完成「月球极地基地」或「火星先遣前哨」工程', x + 88, y + 395, { size: 24, weight: 800, color: eligible ? COLORS.amberBright : COLORS.textSoft, maxWidth: w - 136, minSize: 19 });
    if (eligible) {
      ui.button({
        id: 'prestige:open', x: x + 30, y: y + gh - 96, w: w - 60, h: 72,
        label: '开启航天新纪元', icon: 'prestige', variant: 'primary', pulse: 0.85, labelSize: 32,
        onClick: () => host.requestPrestige(),
      });
    } else {
      ui.button({
        id: 'prestige:open', x: x + 30, y: y + gh - 96, w: w - 60, h: 72,
        label: '尚未达成跃迁条件', icon: 'lock', variant: 'primary', disabled: true, labelSize: 30,
        onClick: () => undefined,
      });
    }
    y += gh + 14;

    // 跃迁前后对比
    drawPanel(ctx, x, y, w, 250, { radius: 26, accent: COLORS.cyan, stroke: hexA(COLORS.cyan, 0.28) });
    drawText(ctx, '跃迁保留与重置规则', x + 28, y + 46, { size: 29, weight: 800, color: COLORS.white });
    drawLine(ctx, x + 28, y + 68, x + w - 28, y + 68, '#223D59', 1.5);
    drawIcon(ctx, 'check', x + 52, y + 102, 28, COLORS.green, 3.1);    drawText(ctx, '永久保留', x + 80, y + 102, { size: 24, weight: 800, color: COLORS.green });
    drawText(ctx, '20 项科技、专家星级与名单、已解锁火箭、星海勋章、纪元记录', x + 80, y + 134, { size: 20, weight: 500, color: '#C6DCF0', maxWidth: w - 112, minSize: 16 });
    drawIcon(ctx, 'clock', x + 52, y + 180, 28, COLORS.amber, 2.8);    drawText(ctx, '重新建设', x + 80, y + 180, { size: 24, weight: 800, color: COLORS.amber });
    drawText(ctx, '星港 7 阶段设施、现金/科研、空间站舱段与远征进度、合同与乘员派驻', x + 80, y + 212, { size: 20, weight: 500, color: '#C6DCF0', maxWidth: w - 112, minSize: 16 });
    y += 264;

    // 星港皮肤
    drawPanel(ctx, x, y, w, 206, { radius: 26, accent: COLORS.amber, stroke: hexA(COLORS.amber, 0.28) });
    drawText(ctx, '纪元星港蓝图皮肤', x + 28, y + 46, { size: 29, weight: 800, color: COLORS.white });
    drawText(ctx, '每个新纪元解锁更深远的外壳涂装（视觉主题随纪元自动切换）', x + 28, y + 78, { size: 20, weight: 500, color: COLORS.textSoft, maxWidth: w - 56, minSize: 16 });
    SKINS.forEach((sk, i) => {
      const sw = 224;
      const cx2 = x + 28 + i * (sw + 10);
      const unlocked = state.era >= sk.minEra;
      const equipped = unlocked && state.activeSkinId === sk.id;
      drawRoundRect(ctx, cx2, y + 104, sw, 78, { radius: 18, fill: equipped ? hexA(sk.accent, 0.16) : unlocked ? 'rgba(12,36,58,0.86)' : '#0A1B2E', stroke: equipped ? sk.accent : unlocked ? hexA(sk.accent, 0.62) : '#2A465F', lw: equipped ? 2.8 : 1.8 });
      drawCircle(ctx, cx2 + 34, y + 143, 16, hexA(sk.accent, unlocked ? 0.32 : 0.08), unlocked ? sk.accent : '#56728E', 2.2);
      drawText(ctx, sk.name, cx2 + 60, y + 136, { size: 20, weight: 800, color: unlocked ? sk.accent : '#7A9AB8', maxWidth: sw - 70, minSize: 16 });
      drawText(ctx, equipped ? '● 已装备' : unlocked ? '点击切换涂装' : `第 ${sk.minEra} 纪元解锁`, cx2 + 60, y + 164, { size: 17, weight: 600, color: equipped ? COLORS.green : unlocked ? COLORS.amber : '#7A9AB8' });
      if (unlocked) ui.hit(`orbit:skin:${sk.id}`, cx2, y + 104, sw, 78, () => {
        const r = sim.selectSkin(sk.id);
        host.sfx(r.ok ? 'click' : 'error'); host.haptic('light'); host.toast(r.message ?? r.reason ?? '', r.ok ? sk.accent : COLORS.amber); if (r.ok) host.saveSoon();
      }, 'skin');
    });
    y += 220;

    if (state.lastPrestige) {
      drawPanel(ctx, x, y, w, 150, { radius: 24, accent: COLORS.green, stroke: hexA(COLORS.green, 0.3) });
      drawIconBadge(ctx, x + 58, y + 52, 30, 'check', COLORS.green);
      drawText(ctx, `第 ${state.lastPrestige.era} 纪元已开启`, x + 102, y + 48, { size: 29, weight: 800, color: COLORS.green });
      drawText(ctx, `获得 ${state.lastPrestige.medalsGain} 枚勋章 · 当前共 ${state.lastPrestige.medals} 枚 · 永久倍率 ×${state.lastPrestige.bonus.toFixed(2)}`, x + 102, y + 86, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: w - 140, minSize: 17 });
      y += 164;
    }
  }
  ctx.restore();
  // y 已减去 scrollY：可滚动的总溢出量必须与当前滚动位置无关。
  return Math.max(0, y + scrollY + 12 - clipBottom);
}
