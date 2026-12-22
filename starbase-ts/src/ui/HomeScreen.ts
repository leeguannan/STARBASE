import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import { COLORS } from '../config/theme';
import { TESTING_ECONOMY, testingEconomyBadge } from '../config/economy';
import {
  drawText, drawWrappedText, drawRoundRect, traceRoundRect, drawLine, hexA, clamp, type Ctx,
} from '../render/CanvasKit';
import { SceneRenderer } from '../render/SceneRenderer';
import { SCENE_GEO } from '../render/sceneModel';
import { drawIcon } from './Icons';
import { drawBar, drawIconBadge, drawPanel, priceText, type Ui, type UiHost } from './UIKit';

function dot(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function renderHome(
  ui: Ui,
  host: UiHost,
  scene: SceneRenderer,
  clipTop: number,
  clipBottom: number,
  scrollY: number,
  safeTop: number,
): number {
  const ctx = ui.ctx;
  const W = 1080;
  const state = host.state;
  const stats = host.stats;
  const sim = host.sim;
  const time = host.time;
  ui.clipTop = clipTop;
  ui.clipBottom = clipBottom;

  let y = clipTop + 12 - scrollY;
  // ============ 主场景卡片 ============
  const sx = 20;
  const sw = 1040;
  const headerH = 66;
  const innerW = sw - 4;
  const sc = innerW / 1032;
  const sceneH = 980 * sc;
  const cardH = headerH + 4 + sceneH;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, clipTop, W, clipBottom - clipTop);
  ctx.clip();

  drawPanel(ctx, sx, y, sw, cardH, { radius: 28, stroke: hexA(COLORS.cyan, 0.34), glow: true, accent: undefined });
  // 场景标题
  drawText(ctx, 'SECTOR A-01', sx + 26, y + 34, { size: 19, weight: 800, color: COLORS.cyan, mono: true, letterSpacing: 1.6 });
  drawText(ctx, '星港总装区', sx + 180, y + 34, { size: 29, weight: 800, color: COLORS.white });
  // 7 段建设进度
  const builtList = FACILITY_ORDER.filter((id) => state.facilities[id].built);
  const builtCount = builtList.length;
  const nextId = FACILITY_ORDER.find((id) => !state.facilities[id].built);
  const segX = sx + 470;
  drawText(ctx, `建设进度  ${builtCount} / 7`, segX, y + 19, { size: 16, weight: 700, color: COLORS.textSoft, letterSpacing: 0.6 });
  for (let i = 0; i < 7; i++) {
    const def = FACILITIES[FACILITY_ORDER[i]];
    const built = state.facilities[FACILITY_ORDER[i]].built;
    const isNext = nextId === FACILITY_ORDER[i];
    const bx = segX + i * 32;
    const fill = built ? COLORS.amber : isNext ? hexA(COLORS.cyan, 0.32 + 0.16 * Math.sin(time * 3)) : '#1A3049';
    drawRoundRect(ctx, bx, y + 32, 25, 12, {
      radius: 4,
      fill,
      stroke: built ? hexA(COLORS.amberBright, 0.9) : isNext ? hexA(COLORS.cyan, 0.85) : '#2A4562',
      lw: 1.4,
    });
  }
  // 测试经济角标
  const badgeText = testingEconomyBadge(TESTING_ECONOMY);
  const badgeColor = TESTING_ECONOMY.enabled ? COLORS.amber : COLORS.green;
  drawRoundRect(ctx, sx + sw - 24 - 246, y + 15, 246, 36, {
    radius: 18,
    fill: hexA(badgeColor, 0.14),
    stroke: hexA(badgeColor, 0.62),
    lw: 1.8,
  });
  dot(ctx, sx + sw - 24 - 246 + 20, y + 33, 5.5, badgeColor);
  drawText(ctx, badgeText, sx + sw - 24 - 246 + 36, y + 34, { size: 19, weight: 800, color: badgeColor, maxWidth: 196, minSize: 15 });

  // 场景本体：严格按圆角裁剪
  const sceneX = sx + 2;
  const sceneY = y + headerH + 2;
  ctx.save();
  traceRoundRect(ctx, sceneX, sceneY, innerW, sceneH, 24);
  ctx.clip();
  ctx.translate(sceneX, sceneY);
  ctx.scale(sc, sc);
  scene.draw(ctx, sim);
  ctx.restore();

  // 场景边框内描边
  drawRoundRect(ctx, sceneX, sceneY, innerW, sceneH, { radius: 24, stroke: hexA(COLORS.cyan, 0.28), lw: 2 });

  // 发射坪可点击热区（与场景几何绑定）
  const padHitX = sceneX + (SCENE_GEO.pad1.centerX - 132) * sc;
  const padHitY = sceneY + 650 * sc;
  const padHitW = 264 * sc;
  const padHitH = 300 * sc;
  ui.hit('scene:pad1', padHitX, padHitY, padHitW, padHitH, () => {
    const res = sim.tapPad('pad1');
    if (!res.ok && res.reason) host.toast(res.reason, COLORS.cyan);
  }, 'scene');

  ctx.restore();

  // ============ 产业链瓶颈诊断 ============
  const bn = stats.bottleneck;
  const bnColor = bn.severity === 'warn' ? COLORS.amber : bn.severity === 'info' ? COLORS.cyan : COLORS.green;
  const bnY = y + cardH + 14;
  if (bnY < clipBottom + 20) {
    drawPanel(ctx, 20, bnY, 1040, 104, { radius: 24, accent: bnColor, stroke: hexA(bnColor, 0.34) });
    drawIconBadge(ctx, 84, bnY + 52, 30, bn.severity === 'ok' ? 'check' : bn.severity === 'info' ? 'radar' : 'warning', bnColor, { iconScale: 1.05 });
    drawText(ctx, `产业链诊断 · ${bn.label}`, 132, bnY + 34, { size: 28, weight: 800, color: COLORS.white, maxWidth: 660, minSize: 22 });
    const sub = [bn.detail, bn.advice].filter(Boolean).join('  ·  ') || '产线运转平稳，继续扩建星港或提升研发效率。';
    // 诊断结论最多两行；右侧留给高度纪录徽章，保留完整建议而非半句省略。
    drawWrappedText(ctx, sub, 132, bnY + 68, 680, { size: 20, weight: 500, color: bn.severity === 'ok' ? '#B6E6D1' : '#C6DCF0', maxLines: 2, lineHeight: 23 });
    // 高度纪录（首页高度里程碑）
    const bestKm = state.flags.bestFlightAltitudeKm;
    drawRoundRect(ctx, 836, bnY + 22, 200, 60, { radius: 18, fill: 'rgba(8,20,36,0.8)', stroke: '#27415C', lw: 1.6 });
    drawText(ctx, '试飞高度纪录', 936, bnY + 41, { size: 16, weight: 600, color: COLORS.textMuted, align: 'center' });
    drawText(ctx, `${bestKm.toFixed(bestKm >= 100 ? 0 : 1)} km`, 936, bnY + 65, { size: 25, weight: 800, color: COLORS.cyan, align: 'center', mono: true });
  }

  // ============ 主操作行 ============
  const actY = bnY + 104 + 14;
  const pad1 = state.pipeline.pads.pad1;
  const padRocket = pad1.rocketId ? ROCKETS[pad1.rocketId] : null;
  const ready = Boolean(pad1.rocketOnPad && pad1.rocketId && pad1.prepProgress >= 1 - 1e-9 && pad1.fuelLoaded >= ROCKETS[pad1.rocketId].fuelNeeded - 1e-6);
  if (nextId) {
    const nd = FACILITIES[nextId];
    const st = sim.facilityStatus(nextId);
    ui.button({
      id: 'home:build',
      x: 20, y: actY, w: 520, h: 116,
      label: `一键建造 · Stage ${nd.stage}`,
      sub: st.canBuild ? `${nd.name} · ${priceText(st.cost)}` : `${nd.name} · ${st.reason ?? '资源不足'}`,
      variant: 'primary',
      disabled: !st.canBuild,
      onClick: () => {
        const r = sim.buildFacility(nextId);
        if (r.ok) host.saveSoon();
        else if (r.reason) host.toast(r.reason, COLORS.amber);
      },
      pulse: st.canBuild ? 0.9 : 0,
    });
  } else {
    const rdef = ROCKETS[state.activeRocket];
    ui.button({
      id: 'home:launch',
      x: 20, y: actY, w: 520, h: 116,
      label: ready ? '点火发射' : '发射坪整备中',
      sub: `${rdef.name} · ${rdef.altitudeLabel} · 全部 7 阶段已建成`,
      icon: 'flame',
      variant: 'primary',
      disabled: !ready,
      onClick: () => {
        const r = sim.requestLaunch('pad1');
        if (!r.ok && r.reason) host.toast(r.reason, COLORS.amber);
      },
      pulse: ready ? 1 : 0,
    });
  }
  ui.button({
    id: 'home:tap',
    x: 552, y: actY, w: 250, h: 116,
    label: '整备加速',
    sub: '手动加速 · 轻触反馈',
    variant: 'secondary',
    onClick: () => {
      const r = sim.tapPad('pad1');
      if (!r.ok && r.reason) host.toast(r.reason, COLORS.cyan);
    },
  });
  if (nextId) {
    ui.button({
      id: 'home:launch',
      x: 814, y: actY, w: 246, h: 116,
      label: ready ? '立即发射' : '立即发射',
      sub: ready ? `${padRocket?.name ?? '现役火箭'} 待命点火` : pad1.rocketOnPad ? '整备 / 加注进行中' : '待整箭出库上坪',
      variant: ready ? 'success' : 'secondary',
      disabled: !ready,
      onClick: () => {
        const r = sim.requestLaunch('pad1');
        if (!r.ok && r.reason) host.toast(r.reason, COLORS.amber);
      },
      pulse: ready ? 1 : 0,
    });
  } else {
    ui.button({
      id: 'home:auto',
      x: 814, y: actY, w: 246, h: 116,
      label: state.autoLaunch ? '自动发射 ON' : '自动发射 OFF',
      sub: state.autoLaunch ? '整备完成后自动点火' : '点击开启循环发射',
      variant: state.autoLaunch ? 'success' : 'ghost',
      onClick: () => sim.setAutoLaunch(!state.autoLaunch),
    });
  }

  // ============ 3 张快捷卡 ============
  const quickY = actY + 116 + 16;
  const qw = (1040 - 24) / 3;
  const claimable = state.contracts.filter((c) => c.status === 'completed').length;
  const stationCount = Object.values(state.station).filter((m) => m.built).length;
  const activeDef = ROCKETS[state.activeRocket];
  const cards: Array<{ id: string; tab: 'hangar' | 'missions' | 'orbit'; icon: 'hangar' | 'contract' | 'station'; color: string; title: string; en: string; line1: string; line2: string; badge: string; onClick: () => void }> = [
    {
      id: 'quick:hangar', tab: 'hangar', icon: 'hangar', color: COLORS.cyan, title: '机库', en: 'HANGAR',
      line1: `现役 T${activeDef.tier} ${activeDef.name}`, line2: '8 级火箭 · 设施 3 轨升级 · 20 项科技',
      badge: `${state.tech.length}/20 科技`, onClick: () => host.switchTab('hangar', 'rockets'),
    },
    {
      id: 'quick:missions', tab: 'missions', icon: 'contract', color: COLORS.amber, title: '任务', en: 'MISSIONS',
      line1: claimable > 0 ? `${claimable} 份合同奖励待领取` : '3 槽商业合同运转中', line2: '紧急窗口 · 12 位专家 · 航天资质',
      badge: claimable > 0 ? '可领取' : `资质 Lv.${state.qualificationLevel}`, onClick: () => host.switchTab('missions', 'contracts'),
    },
    {
      id: 'quick:orbit', tab: 'orbit', icon: 'station', color: COLORS.green, title: '轨道站', en: 'ORBIT',
      line1: stationCount > 0 ? `已入轨 ${stationCount} / 6 大舱段` : '近地轨道蓝图已就绪', line2: '空间站 · 星际远征 · 跨代跃迁',
      badge: state.expeditions.leo_constellation?.completed ? '星座已成' : `纪元 ${state.era}`, onClick: () => host.switchTab('orbit', 'station'),
    },
  ];
  cards.forEach((card, i) => {
    const cx = 20 + i * (qw + 12);
    const pressed = host.pressedId === card.id;
    const cy = quickY + (pressed ? 3 : 0);
    drawPanel(ctx, cx, cy, qw, 204, { radius: 26, glow: pressed, stroke: hexA(card.color, 0.34) });
    drawIconBadge(ctx, cx + 58, cy + 62, 34, card.icon, card.color, { iconScale: 1.08 });
    drawText(ctx, card.title, cx + 112, cy + 56, { size: 31, weight: 800, color: COLORS.white, maxWidth: 130 });
    drawText(ctx, card.en, cx + 113, cy + 82, { size: 16, weight: 700, color: hexA(card.color, 0.9), mono: true, letterSpacing: 0.8, maxWidth: 130 });
    // 右侧徽章：按实测文字宽度定宽，避免压住标题
    ctx.save();
    ctx.font = '700 17px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
    const badgeTextW = ctx.measureText(card.badge).width;
    ctx.restore();
    const bw = Math.min(132, Math.max(64, badgeTextW + 24));
    drawRoundRect(ctx, cx + qw - bw - 14, cy + 18, bw, 32, { radius: 16, fill: hexA(card.color, 0.14), stroke: hexA(card.color, 0.45), lw: 1.5 });
    drawText(ctx, card.badge, cx + qw - bw / 2 - 14, cy + 39, { size: 17, weight: 700, color: card.color, align: 'center', maxWidth: bw - 12, minSize: 14 });
    drawIcon(ctx, 'arrow-right', cx + qw - 36, cy + 98, 26, hexA(card.color, 0.9), 2.8);
    drawText(ctx, card.line1, cx + 24, cy + 130, { size: 23, weight: 700, color: '#E6F2FF', maxWidth: qw - 48, minSize: 18 });
    drawText(ctx, card.line2, cx + 24, cy + 166, { size: 19, weight: 500, color: COLORS.textSoft, maxWidth: qw - 48, minSize: 15 });
    host.hits.push({ id: card.id, x: cx, y: quickY, w: qw, h: 204, onClick: card.onClick, kind: 'card' });
  });

  // ============ 高度里程碑带 ============
  const msY = quickY + 204 + 14;
  drawPanel(ctx, 20, msY, 1040, 80, { radius: 22, stroke: hexA(COLORS.cyan, 0.22) });
  drawIcon(ctx, 'radar', 64, msY + 40, 38, COLORS.cyan, 2.8);
  drawText(ctx, '高度里程碑', 98, msY + 40, { size: 24, weight: 800, color: COLORS.white });
  drawText(ctx, `最佳试飞 ${state.flags.bestFlightAltitudeKm.toFixed(1)} km`, 260, msY + 41, { size: 23, weight: 700, color: COLORS.cyan, mono: false });
  drawText(ctx, `当前运力 ${activeDef.altitudeLabel} · 纪录 ${state.flags.bestLandingGrade === '-' ? '暂无' : state.flags.bestLandingGrade + ' 级'}`, 620, msY + 41, { size: 21, weight: 600, color: COLORS.textSoft, maxWidth: 420, minSize: 17, align: 'right' });

  // ============ 挑战入口 ============
  const chY = msY + 80 + 14;
  ui.button({
    id: 'challenge:flight',
    x: 20, y: chY, w: 514, h: 102,
    label: '手动点火试飞挑战',
    sub: '纯深空 · 节流阀 / 级间分离 / 整流罩抛离',
    icon: 'flight',
    variant: 'secondary',
    onClick: () => host.startChallenge('flight'),
  });
  ui.button({
    id: 'challenge:landing',
    x: 546, y: chY, w: 514, h: 102,
    label: '一级精准回收挑战',
    sub: 'ASDS 海上平台 · 反推悬停 · S/A/B/C 评级',
    icon: 'landing',
    variant: 'secondary',
    onClick: () => host.startChallenge('landing'),
  });

  const contentBottom = chY + 102 + 24;
  ctx.restore();
  return Math.max(0, contentBottom - clipBottom);
}
