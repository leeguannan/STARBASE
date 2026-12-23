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
import { WEATHERS, RISK_TIERS } from '../config/v3';
import { reliabilityBreakdown } from '../core/formulas';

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

  // ============ V3 风控总览：天气 / 综合成功率 / 商业风险 / 高度纪录 ============
  const hudY = y + cardH + 8;
  const wx = WEATHERS[stats.weatherId];
  const risk = RISK_TIERS[state.riskTier];
  const rel = reliabilityBreakdown(state, state.activeRocket, stats).total * 100;
  drawPanel(ctx, 20, hudY, 1040, 68, { radius: 20, accent: wx.color, stroke: hexA(wx.color, 0.3) });
  drawRoundRect(ctx, 34, hudY + 14, 330, 40, { radius: 12, fill: hexA(wx.color, 0.1) });
  drawText(ctx, `气象 · ${wx.name}`, 46, hudY + 42, { size: 23, weight: 800, color: wx.color, maxWidth: 300, minSize: 19 });
  const wxDetail = wx.id === 'alignment' ? '深空收益 +35% · 载重 +20%' : wx.id === 'storm' ? `可靠 -16% · 紧急溢价 ×${wx.revenueMult}` : wx.id === 'clear' ? '可靠 +4% · 窗口平稳' : '可靠 -6% · 整备 +10%';
  drawText(ctx, wxDetail, 382, hudY + 27, { size: 17, weight: 600, color: '#A9C3DD', maxWidth: 204, minSize: 15 });
  drawText(ctx, '风控规程与风险查看 →', 382, hudY + 51, { size: 16, weight: 500, color: COLORS.textMuted, maxWidth: 204, minSize: 14 });
  drawLine(ctx, 600, hudY + 12, 600, hudY + 56, '#24405C', 1.4);
  drawText(ctx, '综合点火可靠度', 620, hudY + 24, { size: 16, weight: 600, color: COLORS.textMuted });
  drawText(ctx, `${rel.toFixed(1)}%`, 620, hudY + 53, { size: 29, weight: 800, color: rel >= 90 ? COLORS.green : COLORS.amber, mono: true });
  drawLine(ctx, 790, hudY + 12, 790, hudY + 56, '#24405C', 1.4);
  drawText(ctx, '商业风险', 810, hudY + 24, { size: 16, weight: 600, color: COLORS.textMuted });
  drawText(ctx, risk.tier === 0 ? '常规商业 ×1.0' : `高危 ${['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][risk.tier - 1]} ×${risk.revenueMult}`, 810, hudY + 52, { size: 22, weight: 800, color: risk.tier === 0 ? '#B8CCE0' : risk.color, maxWidth: 224, minSize: 17 });
  // 高度纪录并入风控带，右锚到面板内缘，避免与诊断正文叠字。
  const bestKm = state.flags.bestFlightAltitudeKm;
  drawText(ctx, '试飞高度', 1052, hudY + 24, { size: 16, weight: 600, color: COLORS.textMuted, align: 'right' });
  drawText(ctx, `${bestKm.toFixed(bestKm >= 100 ? 0 : 1)} km`, 1048, hudY + 53, { size: 25, weight: 800, color: COLORS.cyan, align: 'right', mono: true });
  // 整条风控带可进入经营管理；不遮挡任何独立按钮。
  ui.hit('quick:risk', 20, hudY, 1040, 68, () => host.switchTab('missions', 'management'), 'card');

  // ============ 产业链瓶颈诊断 ============
  const bn = stats.bottleneck;
  const bnColor = bn.severity === 'warn' ? COLORS.amber : bn.severity === 'info' ? COLORS.cyan : COLORS.green;
  const bnY = hudY + 68 + 8;
  if (bnY < clipBottom + 20) {
    drawPanel(ctx, 20, bnY, 1040, 92, { radius: 22, accent: bnColor, stroke: hexA(bnColor, 0.34) });
    drawIconBadge(ctx, 78, bnY + 46, 26, bn.severity === 'ok' ? 'check' : bn.severity === 'info' ? 'radar' : 'warning', bnColor, { iconScale: 1.0 });
    drawText(ctx, `产业链诊断 · ${bn.label}`, 122, bnY + 30, { size: 26, weight: 800, color: COLORS.white, maxWidth: 896, minSize: 21 });
    const sub = [bn.detail, bn.advice].filter(Boolean).join('  ·  ') || '产线运转平稳，继续扩建星港或提升研发效率。';
    drawWrappedText(ctx, sub, 122, bnY + 56, 900, { size: 19, weight: 500, color: bn.severity === 'ok' ? '#B6E6D1' : '#C6DCF0', maxLines: 2, lineHeight: 20 });
  }

  // ============ 主操作行 ============
  const actY = bnY + 92 + 8;
  const pad1 = state.pipeline.pads.pad1;
  const padRocket = pad1.rocketId ? ROCKETS[pad1.rocketId] : null;
  const ready = Boolean(pad1.rocketOnPad && pad1.rocketId && pad1.prepProgress >= 1 - 1e-9 && pad1.fuelLoaded >= ROCKETS[pad1.rocketId].fuelNeeded - 1e-6);
  const maintenance = pad1.maintenance;
  if (maintenance) {
    // 事故后的三条恢复路径：自然等待倒计时、支付资金抢修、激励回调立即清理。
    const rushCost = sim.maintenanceRushCost('pad1');
    const remain = Math.ceil(maintenance.remainingSec);
    ui.button({
      id: 'home:maintenance:rush', x: 20, y: actY, w: 520, h: 104,
      label: `资金抢修 · ${priceText({ cash: rushCost })}`,
      sub: `立即复工 · 事故检修剩余 ${remain}s`,
      icon: 'cash', variant: 'primary', pulse: 0.85,
      onClick: () => {
        const r = sim.rushRepairPad('pad1');
        if (r.ok) { host.sfx('build'); host.haptic('medium'); host.toast(r.message ?? '资金抢修完成', COLORS.green); host.saveSoon(); }
        else host.toast(r.reason ?? '无法抢修', COLORS.amber);
      },
    });
  } else if (nextId) {
    const nd = FACILITIES[nextId];
    const st = sim.facilityStatus(nextId);
    ui.button({
      id: 'home:build',
      x: 20, y: actY, w: 520, h: 104,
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
      x: 20, y: actY, w: 520, h: 104,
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
  if (maintenance) {
    ui.button({
      id: 'home:maintenance:ad', x: 552, y: actY, w: 250, h: 104,
      label: '激励清理', sub: '开发模拟激励 · 0 成本',
      icon: 'boost', variant: 'success',
      onClick: () => {
        const r = sim.clearMaintenanceWithIncentive('pad1');
        if (r.ok) { host.sfx('boost'); host.haptic('medium'); host.toast(r.message ?? '激励立即清理完成', COLORS.cyan); host.saveSoon(); }
        else host.toast(r.reason ?? '无法清理', COLORS.amber);
      },
    });
  } else {
    ui.button({
      id: 'home:tap',
      x: 552, y: actY, w: 250, h: 104,
      label: '整备加速',
      sub: '手动加速 · 轻触反馈',
      variant: 'secondary',
      onClick: () => {
        const r = sim.tapPad('pad1');
        if (!r.ok && r.reason) host.toast(r.reason, COLORS.cyan);
      },
    });
  }
  if (nextId) {
    ui.button({
      id: 'home:launch',
      x: 814, y: actY, w: 246, h: 104,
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
      x: 814, y: actY, w: 246, h: 104,
      label: state.autoLaunch ? '自动发射 ON' : '自动发射 OFF',
      sub: state.autoLaunch ? '整备完成后自动点火' : '点击开启循环发射',
      variant: state.autoLaunch ? 'success' : 'ghost',
      onClick: () => sim.setAutoLaunch(!state.autoLaunch),
    });
  }

  // ============ 3 张快捷卡 ============
  const quickY = actY + 104 + 10;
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
    drawPanel(ctx, cx, cy, qw, 176, { radius: 24, glow: pressed, stroke: hexA(card.color, 0.34) });
    drawIconBadge(ctx, cx + 54, cy + 54, 30, card.icon, card.color, { iconScale: 1.0 });
    drawText(ctx, card.title, cx + 104, cy + 48, { size: 30, weight: 800, color: COLORS.white, maxWidth: 130 });
    drawText(ctx, card.en, cx + 105, cy + 72, { size: 16, weight: 700, color: hexA(card.color, 0.9), mono: true, letterSpacing: 0.8, maxWidth: 130 });
    // 右侧徽章：按实测文字宽度定宽，避免压住标题
    ctx.save();
    ctx.font = '700 17px "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
    const badgeTextW = ctx.measureText(card.badge).width;
    ctx.restore();
    const bw = Math.min(132, Math.max(64, badgeTextW + 24));
    drawRoundRect(ctx, cx + qw - bw - 14, cy + 16, bw, 32, { radius: 16, fill: hexA(card.color, 0.14), stroke: hexA(card.color, 0.45), lw: 1.5 });
    drawText(ctx, card.badge, cx + qw - bw / 2 - 14, cy + 37, { size: 17, weight: 700, color: card.color, align: 'center', maxWidth: bw - 12, minSize: 14 });
    drawIcon(ctx, 'arrow-right', cx + qw - 36, cy + 88, 26, hexA(card.color, 0.9), 2.8);
    drawText(ctx, card.line1, cx + 24, cy + 116, { size: 23, weight: 700, color: '#E6F2FF', maxWidth: qw - 48, minSize: 18 });
    drawText(ctx, card.line2, cx + 24, cy + 148, { size: 19, weight: 500, color: COLORS.textSoft, maxWidth: qw - 48, minSize: 15 });
    // 快捷卡命中区与绘制区域共用视口裁剪，360×640 下滚出屏幕的卡片不接收误触。
    ui.hit(card.id, cx, quickY, qw, 176, card.onClick, 'card');
  });

  // ============ 挑战入口 ============
  const chY = quickY + 176 + 10;
  ui.button({
    id: 'challenge:flight',
    x: 20, y: chY, w: 514, h: 92,
    label: '手动点火试飞挑战',
    sub: '纯深空 · 节流阀 / 级间分离 / 整流罩抛离',
    icon: 'flight',
    variant: 'secondary',
    onClick: () => host.startChallenge('flight'),
  });
  ui.button({
    id: 'challenge:landing',
    x: 546, y: chY, w: 514, h: 92,
    label: '一级精准回收挑战',
    sub: 'ASDS 海上平台 · 反推悬停 · S/A/B/C 评级',
    icon: 'landing',
    variant: 'secondary',
    onClick: () => host.startChallenge('landing'),
  });

  const contentBottom = chY + 92 + 8;
  ctx.restore();
  // contentBottom 以滚动后的坐标累计；还原 scrollY 后 maxScroll 才保持恒定，否则越滚越短会自锁。
  return Math.max(0, contentBottom + scrollY - clipBottom);
}
