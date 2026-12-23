import { ROCKETS } from '../config/rockets';
import { COLORS } from '../config/theme';
import type { RocketId } from '../core/types';
import type { GameSimulation } from '../core/GameSimulation';
import {
  clamp, drawRoundRect, drawText, drawLine, drawCircle, hexA, formatCompact,
} from '../render/CanvasKit';
import { drawRocketArt } from '../render/RocketArt';
import { drawIcon } from '../ui/Icons';

export type ChallengeMode = 'flight' | 'landing';

export interface FlightState {
  rocketId: RocketId;
  maxAltKm: number;
  stages: number;
  stageIndex: number;
  fairing: boolean;
  phase: 'ready' | 'ascent' | 'ended';
  p: number;
  throttle: number;
  speedKmS: number;
  stress: number;
  time: number;
  sepState: 'pending' | 'ok' | 'early' | 'late' | 'unavailable';
  fairingState: 'pending' | 'ok' | 'early' | 'late' | 'not-needed';
  sepAnim: number;
  fairingAnim: number;
  notes: string[];
  result?: FlightResult;
}

export interface FlightResult {
  altitudeKm: number;
  science: number;
  cash: number;
  rep: number;
  grade: 'S' | 'A' | 'B' | 'C';
  progress: number;
}

export interface LandingState {
  rocketId: RocketId;
  phase: 'ready' | 'descent' | 'landed' | 'crashed';
  alt: number;
  downSpeed: number;
  vx: number;
  x: number;
  throttle: number;
  fuel: number;
  time: number;
  rcsAnim: number;
  grade?: 'S' | 'A' | 'B' | 'C';
  touchdownSpeed: number;
  offsetM: number;
  rewards?: { cash: number; science: number; rep: number };
  crashReason?: string;
}

export function createFlightState(rocketId: RocketId): FlightState {
  const r = ROCKETS[rocketId];
  return {
    rocketId, maxAltKm: r.maxAltitudeKm, stages: Math.max(1, r.stages), stageIndex: 0, fairing: r.fairing,
    phase: 'ready', p: 0, throttle: 0.76, speedKmS: 0, stress: 0, time: 0,
    sepState: r.stages > 1 ? 'pending' : 'unavailable',
    fairingState: r.fairing ? 'pending' : 'not-needed',
    sepAnim: 0, fairingAnim: 0, notes: [],
  };
}

/** 纯函数：手动试飞推进，保证轨迹只沿垂直轴，不改变任何横向/滚转量。 */
export function stepFlight(s: FlightState, dt: number): void {
  if (s.phase !== 'ascent') return;
  s.time += dt;
  s.throttle = clamp(s.throttle, 0.32, 1);
  // 最大动压窗口内猛推节流会积累结构应力；柔和节流收益最高。
  if (s.p >= 0.15 && s.p <= 0.4 && s.throttle > 0.87) {
    s.stress = Math.max(0, s.stress + (s.throttle - 0.87) * 14 * dt);
  } else {
    s.stress = Math.max(0, s.stress - 0.65 * dt);
  }
  const rate = (0.044 + 0.118 * s.throttle) * (1 - Math.min(0.25, s.stress * 0.025));
  s.p = clamp(s.p + rate * dt, 0, 1);
  s.speedKmS = (0.7 + s.p * 6.4) * (0.64 + 0.36 * s.throttle);
  s.sepAnim = Math.max(0, s.sepAnim - dt);
  s.fairingAnim = Math.max(0, s.fairingAnim - dt);
}

export function adjustFlightThrottle(s: FlightState, delta: number): void {
  if (s.phase !== 'ascent') return;
  s.throttle = clamp(Math.round((s.throttle + delta) * 100) / 100, 0.32, 1);
}

export function triggerStageSeparation(s: FlightState): 'ok' | 'early' | 'late' | 'unavailable' | 'already' {
  if (s.sepState === 'unavailable') return 'unavailable';
  if (s.phase !== 'ascent') return 'early';
  if (s.sepState === 'ok') return 'already';
  if (s.p < 0.19) {
    if (s.sepState === 'pending') { s.notes.push('级间分离过早：二级点火时仍受稠密大气拖累'); }
    s.sepState = 'early';
    return 'early';
  }
  if (s.p > 0.56 || s.stageIndex >= s.stages - 1) {
    if (s.stageIndex >= s.stages - 1) { s.sepState = 'late'; return 'late'; }
    s.sepState = 'late';
    return 'late';
  }
  s.sepState = 'ok';
  s.stageIndex += 1;
  s.sepAnim = 1.1;
  s.notes.push('级间分离成功：一二级干净分离，上面级顺利接力');
  return 'ok';
}

export function triggerFairingJettison(s: FlightState): 'ok' | 'early' | 'late' | 'not-needed' | 'already' {
  if (s.fairingState === 'not-needed') return 'not-needed';
  if (s.phase !== 'ascent') return 'early';
  if (s.fairingState === 'ok') return 'already';
  if (s.p < 0.44) {
    if (s.fairingState === 'pending') s.notes.push('整流罩抛离过早：高速气流擦伤了载荷舱外壁');
    s.fairingState = 'early';
    return 'early';
  }
  if (s.p > 0.86) {
    s.fairingState = 'late';
    return 'late';
  }
  s.fairingState = 'ok';
  s.fairingAnim = 1.0;
  s.notes.push('整流罩抛离：轻量化罩体沿两侧安全脱离');
  return 'ok';
}

export function settleFlight(s: FlightState): FlightResult {
  const r = ROCKETS[s.rocketId];
  const sepOk = s.stages <= 1 || s.sepState === 'ok';
  const fairOk = !s.fairing || s.fairingState === 'ok';
  if (s.stages > 1 && s.sepState === 'pending') s.notes.push('未执行级间分离：上面级携带空贮箱入轨，运力受损');
  if (s.fairing && s.fairingState === 'pending') s.notes.push('整流罩未抛离：额外死重降低了最终高度');
  let quality = 0.5 + (sepOk ? 0.24 : -0.2) + (fairOk ? 0.2 : s.fairing ? -0.15 : 0);
  quality += s.throttle >= 0.42 && s.throttle <= 0.92 ? 0.08 : 0.02;
  quality -= Math.min(0.28, s.stress * 0.022);
  quality = clamp(quality, 0.15, 1);
  const progress = clamp(s.p, 0.02, 1);
  const grade: FlightResult['grade'] = quality >= 0.9 && progress >= 0.92 ? 'S' : quality >= 0.74 ? 'A' : quality >= 0.54 ? 'B' : 'C';
  const altitudeKm = Math.max(0.2, r.maxAltitudeKm * progress);
  const base = (r.baseScience * 1.5 + 6 + r.tier * 3) * (0.6 + progress * 1.05) * quality * 1.8;
  const science = Math.max(1, Math.round(base));
  const rep = Math.max(1, Math.round((r.baseRep * 1.4 + 2 + r.tier) * (0.55 + progress) * quality));
  const cash = Math.round(r.baseRevenue * 0.22 * (0.5 + progress) * quality);
  return { altitudeKm, science, cash, rep, grade, progress };
}

export function createLandingState(rocketId: RocketId = 'T3'): LandingState {
  return {
    rocketId, phase: 'ready', alt: 800, downSpeed: 55, vx: 0, x: 540, throttle: 0, fuel: 100,
    time: 0, rcsAnim: 0, touchdownSpeed: 0, offsetM: 0,
  };
}

const LAND_G = 9.8;
const LAND_THRUST = 24.5;
const LAND_M_TO_PX = 22;
const PLATFORM_TOLERANCE_M = 7.2;

/** 纯函数：一级箭体反推着陆动力学（时间单位 s，高度 m，速度 m/s）。 */
export function stepLanding(s: LandingState, dt: number): void {
  if (s.phase !== 'descent') return;
  s.time += dt;
  s.rcsAnim = Math.max(0, s.rcsAnim - dt);
  s.throttle = clamp(s.throttle, 0, 1);
  let thrust = s.throttle * LAND_THRUST;
  if (s.fuel <= 0) { thrust = 0; s.throttle = 0; }
  s.fuel = Math.max(0, s.fuel - s.throttle * 2.15 * dt);
  s.downSpeed += (LAND_G - thrust) * dt;
  // 轻微海风横扰，需要点按左右冷气姿控修正落点。
  s.vx += Math.sin(s.time * 0.85 + 0.4) * 0.9 * dt;
  s.x = clamp(s.x + s.vx * LAND_M_TO_PX * dt, 540 - 330, 540 + 330);
  s.alt -= s.downSpeed * dt;
  if (s.alt <= 0) {
    s.alt = 0;
    s.touchdownSpeed = Math.max(0, s.downSpeed);
    s.offsetM = (s.x - 540) / LAND_M_TO_PX;
    if (s.downSpeed < -3.5) {
      // 仍然向上飞，不算触地
      s.alt = 0.2;
      return;
    }
    if (Math.abs(s.offsetM) > PLATFORM_TOLERANCE_M) {
      s.phase = 'crashed';
      s.crashReason = `偏离甲板 ${Math.abs(s.offsetM).toFixed(1)} m，助推器坠海`;
      return;
    }
    if (s.touchdownSpeed > 20) {
      s.phase = 'crashed';
      s.crashReason = `触地速度 ${s.touchdownSpeed.toFixed(1)} m/s，超出结构极限`;
      return;
    }
    s.phase = 'landed';
    const absOff = Math.abs(s.offsetM);
    s.grade = s.touchdownSpeed <= 4 && absOff <= 2.4 ? 'S' : s.touchdownSpeed <= 8 && absOff <= 4.8 ? 'A' : s.touchdownSpeed <= 13 ? 'B' : 'C';
  }
}

export function adjustLandingThrottle(s: LandingState, value: number): void {
  if (s.phase !== 'descent') return;
  s.throttle = clamp(value, 0, 1);
}

export function fireLandingRcs(s: LandingState, dir: -1 | 1): void {
  if (s.phase !== 'descent') return;
  s.vx = clamp(s.vx + dir * 2.4, -10, 10);
  s.rcsAnim = 0.32;
}

export function landingWindowHint(s: LandingState): string {
  const stopDist = (s.downSpeed * s.downSpeed) / (2 * (LAND_THRUST - LAND_G));
  if (s.phase !== 'descent') return s.phase === 'landed' ? '已精准着陆' : s.phase === 'crashed' ? '箭体损毁' : '等待开始下降';
  if (s.downSpeed <= 1.5 && s.alt < 40) return '悬停窗口 · 轻收油门触地';
  if (s.alt < 20) return s.downSpeed > 10 ? '着陆窗口 · 立即反推' : '着陆窗口 · 保持垂直姿态';
  if (s.alt <= stopDist + 35) return '制动窗口 · 提高节流阀';
  if (s.downSpeed > 95) return '下降过快 · 减速';
  return '自由下降 · 寻找制动点';
}

export interface ChallengeHost {
  sim: GameSimulation;
  sfx(name: string): void;
  haptic(level: 'light' | 'medium' | 'heavy'): void;
  toast(text: string, color?: string): void;
  saveSoon(): void;
  exitChallenge(): void;
}

interface Hit { id: string; x: number; y: number; w: number; h: number; }

function drawBtn(ctx: CanvasRenderingContext2D, id: string, label: string, x: number, y: number, w: number, h: number, style: 'primary' | 'secondary' | 'danger' | 'success', hits: Hit[], pressed: string | null, disabled = false, sub?: string): void {
  hits.push({ id, x, y, w, h });
  const palette: { fill: string; stroke: string; text: string } = disabled
    ? { fill: '#122338', stroke: '#27415C', text: '#7A9AB8' }
    : style === 'primary' ? { fill: '#F2B84B', stroke: '#FFE3A6', text: '#102033' }
    : style === 'success' ? { fill: '#1FA86E', stroke: '#61F0B6', text: '#F2FFF9' }
    : style === 'danger' ? { fill: '#8A2F3A', stroke: '#FF9CA8', text: '#FFF1F2' }
    : { fill: '#10283F', stroke: '#3B86B8', text: '#DDF4FF' };
  const isDown = pressed === id;
  drawRoundRect(ctx, x, y + (isDown ? 3 : 0), w, h, { radius: Math.min(22, h / 2), fill: palette.fill, stroke: palette.stroke, lw: 2.4, shadowColor: isDown || disabled ? undefined : 'rgba(0,0,0,0.35)', shadowBlur: 12, shadowY: 5 });
  drawText(ctx, label, x + w / 2, y + h / 2 + (sub ? -11 : 2) + (isDown ? 3 : 0), { size: sub ? 29 : 32, weight: 800, color: palette.text, align: 'center', maxWidth: w - 24, minSize: 22 });
  if (sub) drawText(ctx, sub, x + w / 2, y + h / 2 + 23 + (isDown ? 3 : 0), { size: 19, weight: 600, color: palette.text, align: 'center', alpha: 0.82, maxWidth: w - 24, minSize: 15 });
}

function drawStars(ctx: CanvasRenderingContext2D, W: number, H: number, top: number, time: number, streak: number, starSeed: number): void {
  ctx.save();
  for (let i = 0; i < 90; i++) {
    const baseX = ((i * 397 + starSeed * 131) % 1000) / 1000 * W;
    const depth = 0.35 + ((i * 53) % 100) / 100 * 0.65;
    const span = H - top + 260;
    const yy = top + (((i * 157 + Math.floor(time * (90 + depth * 260) * (1 + streak * 1.4))) % Math.floor(span)));
    const len = 3 + depth * (8 + streak * 95);
    const alpha = 0.28 + depth * 0.62;
    const col = i % 5 === 0 ? `rgba(255,211,138,${alpha.toFixed(2)})` : i % 3 === 0 ? `rgba(124,219,255,${alpha.toFixed(2)})` : `rgba(226,242,255,${alpha.toFixed(2)})`;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.4 + depth * 1.8;
    ctx.beginPath();
    ctx.moveTo(baseX, yy);
    ctx.lineTo(baseX, Math.min(H, yy + len));
    ctx.stroke();
    if (i % 11 === 0) drawCircle(ctx, baseX, yy, 2.4 + depth * 1.4, col);
  }
  ctx.restore();
}

export class ChallengeManager {
  mode: ChallengeMode | null = null;
  flight: FlightState | null = null;
  landing: LandingState | null = null;
  private hits: Hit[] = [];
  private pressed: string | null = null;
  private host: ChallengeHost | null = null;
  private rewarded = false;

  start(mode: ChallengeMode, host: ChallengeHost): void {
    this.host = host;
    this.mode = mode;
    this.rewarded = false;
    this.hits = [];
    this.pressed = null;
    if (mode === 'flight') {
      const id = host.sim.state.activeRocket;
      this.flight = createFlightState(id);
      this.landing = null;
    } else {
      this.flight = null;
      this.landing = createLandingState('T3');
    }
  }

  stop(): void {
    this.mode = null;
    this.flight = null;
    this.landing = null;
    this.hits = [];
  }

  /** 给自动化验收与调试读取的只读快照。 */
  snapshot(): Record<string, unknown> {
    return {
      mode: this.mode,
      // 挑战全屏渲染时由本管理器独占命中区域，随快照一并暴露给自动化验收。
      hits: this.hits.map((h) => ({ ...h, kind: 'button' as const })),
      flight: this.flight ? {
        phase: this.flight.phase, p: +this.flight.p.toFixed(4), throttle: +this.flight.throttle.toFixed(3),
        stageIndex: this.flight.stageIndex, stages: this.flight.stages, sepState: this.flight.sepState,
        fairingState: this.flight.fairingState, altitudeKm: +(this.flight.maxAltKm * this.flight.p).toFixed(1), x: 540, roll: 0,
        result: this.flight.result,
      } : null,
      landing: this.landing ? {
        phase: this.landing.phase, alt: +this.landing.alt.toFixed(2), downSpeed: +this.landing.downSpeed.toFixed(2),
        throttle: this.landing.throttle, fuel: +this.landing.fuel.toFixed(2), x: +this.landing.x.toFixed(2), vx: +this.landing.vx.toFixed(2),
        offsetM: +(this.landing.offsetM || (this.landing.x - 540) / LAND_M_TO_PX).toFixed(2), grade: this.landing.grade,
        touchdownSpeed: +this.landing.touchdownSpeed.toFixed(2), rewarded: this.rewarded, rewards: this.landing.rewards,
      } : null,
    };
  }

  private finishFlight(): void {
    const s = this.flight;
    const host = this.host;
    if (!s || !host || s.result) return;
    const raw = settleFlight(s);
    s.phase = 'ended';
    s.result = { ...raw, altitudeKm: +raw.altitudeKm.toFixed(raw.altitudeKm < 10 ? 2 : 1) };
    const r = host.sim.applyFlightResult({ altitudeKm: raw.altitudeKm, science: raw.science, cash: raw.cash, rep: raw.rep, grade: raw.grade });
    const rewards = r.rewards ?? { cash: raw.cash, science: raw.science, rep: raw.rep };
    s.result = { ...raw, altitudeKm: +raw.altitudeKm.toFixed(raw.altitudeKm < 10 ? 2 : 1), cash: rewards.cash, science: rewards.science, rep: rewards.rep };
    host.sfx(raw.grade === 'S' || raw.grade === 'A' ? 'contract' : 'cash');
    host.haptic('medium');
    host.saveSoon();
  }

  update(dt: number): void {
    if (!this.host) return;
    if (this.mode === 'flight' && this.flight) {
      const wasAscent = this.flight.phase === 'ascent';
      stepFlight(this.flight, dt);
      if (wasAscent && this.flight.p >= 1) this.finishFlight();
    } else if (this.mode === 'landing' && this.landing) {
      const s = this.landing;
      stepLanding(s, dt);
      if (s.phase === 'landed' && !this.rewarded) {
        const r = this.host.sim.applyLandingResult({ grade: s.grade ?? 'C', touchdownSpeed: s.touchdownSpeed });
        if (r.ok) {
          this.rewarded = true;
          s.rewards = r.rewards;
          this.host.sfx('landing');
          this.host.haptic('heavy');
          this.host.toast(`精准回收成功：${s.grade} 级 · 助推器已入库并反哺翻新库存`, COLORS.green);
          this.host.saveSoon();
        } else {
          s.phase = 'crashed';
          s.crashReason = r.reason ?? '回收结算失败';
        }
      } else if (s.phase === 'crashed' && !this.rewarded && s.time === 0) {
        // unreachable guard
      }
    }
  }

  pointerDown(x: number, y: number): void {
    const hit = [...this.hits].reverse().find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
    if (!hit || !this.host) return;
    this.pressed = hit.id;
    this.host.sfx('click');
    this.host.haptic('light');
    this.activate(hit.id);
  }

  pointerUp(): void {
    this.pressed = null;
  }

  private activate(id: string): void {
    const host = this.host;
    if (!host) return;
    if (id === 'challenge:exit') { host.exitChallenge(); return; }
    if (this.mode === 'flight' && this.flight) {
      const s = this.flight;
      if (id === 'flight:launch') {
        if (s.phase === 'ready') {
          s.phase = 'ascent';
          host.sfx('ignition');
          host.haptic('heavy');
          host.toast('点火升空 · 保持垂直弹道，适时分离', COLORS.cyan);
        }
      } else if (id === 'flight:thr:-') { adjustFlightThrottle(s, -0.07); }
      else if (id === 'flight:thr:+') { adjustFlightThrottle(s, 0.07); }
      else if (id === 'flight:sep') {
        if (s.phase !== 'ascent') return;
        const res = triggerStageSeparation(s);
        if (res === 'ok') { host.sfx('separation'); host.haptic('medium'); host.toast('级间分离成功 · 上面级接力', COLORS.green); }
        else if (res === 'already' || res === 'unavailable' || res === 'late') host.toast(res === 'unavailable' ? '该火箭为单级构型，无需级间分离' : res === 'already' ? '已完成级间分离' : '已错过最佳分离窗口', COLORS.amber);
        else if (res === 'early') host.toast('分离过早！等待高度 / 速度窗口再分离', COLORS.amber);
      } else if (id === 'flight:fair') {
        if (s.phase !== 'ascent') return;
        const res = triggerFairingJettison(s);
        if (res === 'ok') { host.sfx('separation'); host.haptic('light'); host.toast('整流罩抛离成功 · 轻装上阵', COLORS.green); }
        else if (res === 'early' || res === 'late') host.toast('抛罩窗口不理想，整流罩已提前/滞后脱离', COLORS.amber);
        else host.toast(res === 'not-needed' ? '该构型无需整流罩抛离' : '整流罩已抛离', COLORS.amber);
      } else if (id === 'flight:end' && s.phase === 'ascent') { this.finishFlight(); }
      else if (id === 'flight:again') { this.flight = createFlightState(host.sim.state.activeRocket); }
    } else if (this.mode === 'landing' && this.landing) {
      const s = this.landing;
      if (id === 'landing:launch') {
        if (s.phase === 'ready') {
          s.phase = 'descent';
          host.sfx('ignition');
          host.haptic('heavy');
          host.toast('进入下降走廊 · 管理节流阀与横向落点', COLORS.cyan);
        }
      } else if (id === 'land:thr:0') adjustLandingThrottle(s, 0);
      else if (id === 'land:thr:40') adjustLandingThrottle(s, 0.4);
      else if (id === 'land:thr:75') adjustLandingThrottle(s, 0.75);
      else if (id === 'land:thr:100') adjustLandingThrottle(s, 1);
      else if (id === 'land:thr:-') adjustLandingThrottle(s, Math.round((s.throttle - 0.05) * 100) / 100);
      else if (id === 'land:thr:+') adjustLandingThrottle(s, Math.round((s.throttle + 0.05) * 100) / 100);
      else if (id === 'land:left') { fireLandingRcs(s, -1); host.sfx('click'); }
      else if (id === 'land:right') { fireLandingRcs(s, 1); host.sfx('click'); }
      else if (id === 'landing:again') { this.landing = createLandingState('T3'); this.rewarded = false; }
    }
  }

  render(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    this.hits = [];
    ctx.save();
    ctx.fillStyle = '#030812';
    ctx.fillRect(0, 0, W, H);
    if (this.mode === 'flight' && this.flight) this.renderFlight(ctx, W, H, safeTop, safeBottom, time);
    else if (this.mode === 'landing' && this.landing) this.renderLanding(ctx, W, H, safeTop, safeBottom, time);
    ctx.restore();
  }

  // ======================= 手动点火试飞 =======================
  private renderFlight(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    const s = this.flight!;
    const r = ROCKETS[s.rocketId];
    const teleBottom = safeTop + 214;
    const panelTop = H - safeBottom - 420;
    // 深空渐变（无地球、无地表）
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#02050D');
    bg.addColorStop(0.52, '#071325');
    bg.addColorStop(1, '#0A1D34');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    drawStars(ctx, W, H, 0, time + s.time * 1.3, s.phase === 'ascent' ? s.speedKmS / 5 : 0.05, 7);
    if (s.phase === 'ascent') {
      // 垂直上升：箭体 x 恒为 W/2，rotation=0；用向下滚动的标尺与星轨表现速度。
      const shakeX = s.stress > 3 ? Math.sin(time * 73) * (s.stress - 3) * 0.9 : 0;
      const axisX = W / 2 + shakeX;
      // 高度标尺线
      ctx.save();
      ctx.globalAlpha = 0.65;
      drawLine(ctx, 110, teleBottom + 40, 110, panelTop - 40, hexA(COLORS.cyan, 0.32), 2);
      for (let i = 0; i < 12; i++) {
        const ly = teleBottom + 60 + ((i * 144 + (s.p * 144 * 12)) % (panelTop - teleBottom - 100));
        const major = i % 2 === 0;
        drawLine(ctx, 110, ly, 110 + (major ? 22 : 12), ly, hexA(COLORS.cyan, 0.55), 2);
        if (major) {
          const altMark = s.maxAltKm * (1 - (ly - teleBottom - 60) / (panelTop - teleBottom - 100));
          drawText(ctx, `${altMark >= 1000 ? formatCompact(Math.max(0, altMark)) : Math.max(0, altMark).toFixed(altMark < 10 ? 1 : 0)} km`, 142, ly, { size: 20, weight: 600, color: hexA(COLORS.cyan, 0.82), mono: true });
        }
      }
      drawText(ctx, 'ALTITUDE · 垂直弹道标尺', 42, teleBottom + 24, { size: 18, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 1 });
      ctx.restore();
      // 超音速激波环 / 云迹
      const rocketH = 420;
      const baseY = panelTop - 54;
      const topY = baseY - rocketH;
      if (s.p < 0.34) {
        const alpha = (1 - s.p / 0.34) * 0.35;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.ellipse(axisX, baseY + 26 + k * 26, 150 + k * 58, 30 + k * 10, 0, 0, Math.PI * 2);
          ctx.strokeStyle = hexA('#9FD9FF', alpha * (1 - k * 0.22));
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      }
      // 尾焰与烟流
      const flameLevel = 0.55 + s.throttle * 0.6;
      const plumeLen = 170 + s.throttle * 240;
      const upperOnly = s.stages > 1 && s.sepState === 'ok';
      const fairingGone = s.fairing && s.fairingState === 'ok';
      // 一级工作时才有海平面橙色长尾焰；分离后由上面级自己的真空喷口接管，
      // 完整堆叠先抛罩时也仍由一级发动机供推，上面级真空钟不提前点火。
      if (!upperOnly && !fairingGone) {
        const fg = ctx.createLinearGradient(0, baseY, 0, baseY + plumeLen);
        fg.addColorStop(0, 'rgba(255,246,210,0.95)');
        fg.addColorStop(0.24, hexA('#F2B84B', 0.88));
        fg.addColorStop(0.6, hexA('#FF7A3D', 0.5));
        fg.addColorStop(1, 'rgba(255,110,60,0)');
        ctx.save();
        ctx.fillStyle = fg;
        const flick = 1 + Math.sin(time * 39) * 0.07;
        ctx.beginPath();
        ctx.moveTo(axisX - 24, baseY - 2);
        ctx.quadraticCurveTo(axisX - 46, baseY + plumeLen * 0.52, axisX, baseY + plumeLen * flick);
        ctx.quadraticCurveTo(axisX + 46, baseY + plumeLen * 0.52, axisX + 24, baseY - 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // 分离后一级真正向下坠落并逐渐淡出；这段时间里上面级留在原弹道轴上继续点火。
      if (s.sepAnim > 0) {
        const fall = (1.1 - s.sepAnim);
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.sepAnim * 2.2);
        // 分离后的气动漂移让一级向侧下方脱离尾焰，保持独立轮廓，而不是被蓝色真空羽流盖住。
        drawRocketArt(ctx, s.rocketId, axisX - fall * 250, baseY + fall * fall * 160, rocketH, time, { boosterOnly: true, flame: 0 });
        ctx.restore();
      }
      const separatedArt = upperOnly || fairingGone;
      drawRocketArt(ctx, s.rocketId, axisX, baseY, rocketH, time, separatedArt
        ? { flame: flameLevel, stageSeparated: upperOnly, fairingJettisoned: fairingGone }
        : { flame: 0 });
      // 抛罩：两瓣真实弧形罩体沿两侧翻滚远去；载荷与蓝色帆板已在上面级绘制中露出。
      if (s.fairingAnim > 0) {
        const fly = (1.0 - s.fairingAnim);
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.fairingAnim * 1.4);
        for (const dir of [-1, 1]) {
          ctx.save();
          ctx.translate(axisX + dir * (12 + fly * 185), topY + 30 + fly * 155);
          ctx.rotate(dir * (0.12 + fly * 0.62));
          const shell = ctx.createLinearGradient(-34, -42, 34, 32);
          shell.addColorStop(0, '#F7FCFF');
          shell.addColorStop(0.44, dir < 0 ? '#89B9D8' : '#FFFFFF');
          shell.addColorStop(1, dir < 0 ? '#244D6C' : '#9BBBD3');
          ctx.beginPath();
          ctx.moveTo(dir * 1.5, 22);
          ctx.bezierCurveTo(dir * 15, 7, dir * 24, -16, dir * 31, -51);
          ctx.lineTo(dir * 36, -3);
          ctx.quadraticCurveTo(dir * 32, 22, dir * 7, 33);
          ctx.closePath();
          ctx.fillStyle = shell;
          ctx.fill();
          ctx.strokeStyle = '#D8F4FF';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.strokeStyle = hexA(COLORS.amberBright, 0.8);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(dir * 8, 18);
          ctx.quadraticCurveTo(dir * 20, -7, dir * 27, -36);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
      // 轨迹标记线：纯垂直
      ctx.save();
      ctx.setLineDash([8, 14]);
      drawLine(ctx, axisX, teleBottom + 8, axisX, topY - 32, hexA(COLORS.cyan, 0.2), 2);
      ctx.restore();
      // 遥测提示（底部面板上方）
      if (s.stress > 3) {
        drawRoundRect(ctx, W / 2 - 240, teleBottom + 94, 480, 52, { radius: 26, fill: 'rgba(138,47,58,0.92)', stroke: '#FF9CA8', lw: 2 });
        drawText(ctx, `最大动压告警 · 结构应力 ${s.stress.toFixed(1)}  建议节流 ≤ 87%`, W / 2, teleBottom + 121, { size: 21, weight: 800, color: '#FFF1F2', align: 'center', maxWidth: 450, minSize: 16 });
      }
    } else {
      drawRocketArt(ctx, s.rocketId, W / 2, panelTop - 70, 460, time, { flame: s.phase === 'ended' ? 0.1 : 0.55 });
      if (s.phase === 'ready') {
        drawRoundRect(ctx, 80, teleBottom + 24, W - 160, 178, { radius: 26, fill: 'rgba(8,22,40,0.9)', stroke: hexA(COLORS.cyan, 0.4), lw: 2 });
        drawText(ctx, `T${r.tier} · ${r.name} 手动试飞`, 120, teleBottom + 70, { size: 36, weight: 800, color: COLORS.amberBright, maxWidth: W - 240, minSize: 28 });
        const goalText = s.stages > 1
          ? s.fairing
            ? '深空垂直弹道 · 无地球背景 · 通过节流阀避开最大动压，抓住窗口完成级间分离与抛罩。'
            : '深空垂直弹道 · 无地球背景 · 通过节流阀避开最大动压，抓住窗口完成级间分离。'
          : '深空垂直弹道 · 无地球背景 · 单级构型，通过节流阀避开最大动压并冲上更高弹道。';
        drawText(ctx, goalText, 120, teleBottom + 118, { size: 23, weight: 500, color: '#C6DDF2', maxWidth: W - 240, minSize: 18 });
        drawText(ctx, `目标高度 ${r.altitudeLabel} · 级数 ${s.stages} · ${r.fuelLabel}`, 120, teleBottom + 160, { size: 22, weight: 700, color: COLORS.cyan, maxWidth: W - 240, minSize: 17 });
      }
    }

    // —— 底部操作面板 ——
    drawRoundRect(ctx, 24, panelTop, W - 48, H - safeBottom - panelTop - 18, { radius: 30, fill: 'rgba(7,18,34,0.96)', stroke: hexA(COLORS.cyan, 0.38), lw: 2.2, shadowColor: 'rgba(0,0,0,0.5)', shadowBlur: 22, shadowY: -8 });
    if (s.phase === 'ready') {
      drawBtn(ctx, 'flight:launch', '点火起飞', 70, panelTop + 62, 560, 112, 'primary', this.hits, this.pressed, false, 'IGNITION · 手动节流试飞');
      drawBtn(ctx, 'challenge:exit', '返回星港', 654, panelTop + 62, 356, 112, 'secondary', this.hits, this.pressed, false);
      const opTip = s.stages > 1
        ? s.fairing
          ? '操作提示：升空后点按 [-] / [+] 调节节流；在绿色窗口点按「级间分离」「抛离整流罩」。'
          : '操作提示：升空后点按 [-] / [+] 调节节流；在绿色窗口点按「级间分离」。'
        : '操作提示：升空后点按 [-] / [+] 调节节流；避开最大动压区间，以高节流冲出更高弹道。';
      drawText(ctx, opTip, 70, panelTop + 226, { size: 23, weight: 600, color: '#B7CDE4', maxWidth: W - 140, minSize: 18 });
      const windowText = s.stages > 1
        ? `最佳节流区间 42%–92% · 级间分离窗口 19%–56%${s.fairing ? ' · 抛罩窗口 44%–86%' : ''}`
        : '最佳节流区间 42%–92% · 最大动压窗口 15%–40% · 全程垂直弹道';
      drawText(ctx, windowText, 70, panelTop + 274, { size: 21, weight: 600, color: COLORS.cyan, maxWidth: W - 140, minSize: 17 });
    } else if (s.phase === 'ascent') {
      // 第一行：节流阀
      drawText(ctx, '节流阀 THROTTLE', 66, panelTop + 52, { size: 22, weight: 800, color: COLORS.cyan, mono: true, letterSpacing: 0.6 });
      drawBtn(ctx, 'flight:thr:-', '−', 64, panelTop + 78, 108, 96, 'secondary', this.hits, this.pressed);
      const barX = 196, barW = W - 196 - 196 - 200, barY = panelTop + 102;
      drawRoundRect(ctx, barX, barY, barW, 46, { radius: 23, fill: '#0A1A2D', stroke: '#2C5275', lw: 2 });
      const fillW = Math.max(18, barW * s.throttle);
      const barCol = s.throttle > 0.87 && s.p >= 0.15 && s.p <= 0.4 ? '#FF7A5C' : s.throttle > 0.92 ? '#FF7A5C' : COLORS.green;
      drawRoundRect(ctx, barX + 4, barY + 4, fillW - 8, 38, { radius: 19, fill: barCol });
      drawText(ctx, `${Math.round(s.throttle * 100)}%`, barX + barW / 2, barY + 25, { size: 28, weight: 800, color: '#FFFFFF', align: 'center', mono: true });
      drawBtn(ctx, 'flight:thr:+', '+', barX + barW + 22, panelTop + 78, 108, 96, 'secondary', this.hits, this.pressed);
      drawText(ctx, '最大动压 15–40%', barX + 6, panelTop + 160, { size: 18, weight: 600, color: COLORS.textSoft });
      drawText(ctx, '最佳 42–92%', barX + barW - 6, panelTop + 160, { size: 18, weight: 700, color: COLORS.green, align: 'right' });
      // 第二行：分离动作
      const sepUsable = s.stages > 1;
      const canSep = sepUsable && s.sepState !== 'ok' && s.p >= 0.19 && s.p <= 0.56;
      const fairUsable = s.fairing;
      const canFair = fairUsable && s.fairingState !== 'ok' && s.p >= 0.44 && s.p <= 0.86;
      const row2 = panelTop + 196;
      drawBtn(ctx, 'flight:sep', sepUsable ? (s.sepState === 'ok' ? '分离完成 ✓' : '级间分离') : '单级构型', 64, row2, 290, 92, canSep ? 'success' : 'secondary', this.hits, this.pressed, !sepUsable || s.sepState === 'ok', sepUsable && s.sepState === 'pending' ? (canSep ? '窗口已开启' : s.p < 0.19 ? '等待 19%' : '窗口关闭') : undefined);
      drawBtn(ctx, 'flight:fair', fairUsable ? (s.fairingState === 'ok' ? '抛罩完成 ✓' : '抛离整流罩') : '无需抛罩', 370, row2, 290, 92, canFair ? 'success' : 'secondary', this.hits, this.pressed, !fairUsable || s.fairingState === 'ok', fairUsable && s.fairingState === 'pending' ? (canFair ? '窗口已开启' : s.p < 0.44 ? '等待 44%' : '窗口关闭') : undefined);
      drawBtn(ctx, 'flight:end', '提前结算', 676, row2, 340, 92, 'danger', this.hits, this.pressed);
      drawText(ctx, s.notes.length ? s.notes[s.notes.length - 1] : 'IVES · 保持节流平稳，等待分离窗口点亮', 66, panelTop + 322, { size: 21, weight: 600, color: '#B7CDE4', maxWidth: W - 130, minSize: 16 });
      // 高度进度条
      const phX = 66, phY = panelTop + 352, phW = W - 132;
      drawRoundRect(ctx, phX, phY, phW, 16, { radius: 8, fill: '#0A1A2D', stroke: '#25415E', lw: 1.5 });
      drawRoundRect(ctx, phX + 2, phY + 2, Math.max(8, (phW - 4) * s.p), 12, { radius: 6, fill: COLORS.cyan });
      drawText(ctx, `${(s.p * 100).toFixed(0)}%`, phX + phW, phY - 16, { size: 20, weight: 800, color: COLORS.cyan, align: 'right', mono: true });
    } else if (s.result) {
      const res = s.result;
      drawText(ctx, `试飞评定 ${res.grade}`, 66, panelTop + 58, { size: 42, weight: 900, color: res.grade === 'S' || res.grade === 'A' ? COLORS.green : COLORS.amberBright });
      drawText(ctx, `最大高度 ${res.altitudeKm} km · 计划达成 ${(res.progress * 100).toFixed(0)}%`, 66, panelTop + 106, { size: 26, weight: 700, color: COLORS.white, maxWidth: W - 132, minSize: 20 });
      drawText(ctx, `+¥${formatCompact(res.cash)} 资金   ·   科研 +${formatCompact(res.science)}   ·   声誉 +${formatCompact(res.rep)}`, 66, panelTop + 150, { size: 25, weight: 800, color: COLORS.green, maxWidth: W - 132, minSize: 19 });
      const note = s.notes.length ? s.notes.slice(-2).join(' · ') : '垂直弹道稳定，按计划完成飞行。';
      drawText(ctx, note, 66, panelTop + 194, { size: 20, weight: 600, color: '#B7CDE4', maxWidth: W - 132, minSize: 15 });
      drawBtn(ctx, 'flight:again', '再飞一次', 64, panelTop + 238, 340, 100, 'primary', this.hits, this.pressed);
      drawBtn(ctx, 'challenge:exit', '返回星港', 424, panelTop + 238, 340, 100, 'secondary', this.hits, this.pressed);
    }

    // —— 高不透明度遥测顶栏：严格最后绘制，位于全部星轨/粒子之后 ——
    ctx.save();
    ctx.fillStyle = '#07111F';
    ctx.fillRect(0, 0, W, teleBottom);
    const tg = ctx.createLinearGradient(0, teleBottom - 36, 0, teleBottom);
    tg.addColorStop(0, 'rgba(7,17,31,0)');
    tg.addColorStop(1, 'rgba(7,17,31,1)');
    ctx.fillStyle = tg;
    ctx.fillRect(0, teleBottom - 36, W, 36);
    drawLine(ctx, 0, teleBottom, W, teleBottom, hexA(COLORS.cyan, 0.55), 2);
    drawLine(ctx, 0, safeTop - 4, W, safeTop - 4, 'rgba(71,209,255,0.14)', 1);
    drawText(ctx, '手动点火试飞', 40, safeTop + 38, { size: 38, weight: 900, color: COLORS.amberBright });
    drawText(ctx, `MANUAL IGNITION · T${r.tier} ${r.name}`, 40, safeTop + 78, { size: 20, weight: 700, color: COLORS.cyan, mono: true, letterSpacing: 0.8, maxWidth: W - 80, minSize: 15 });
    const metrics: Array<{ label: string; value: string; unit: string; color: string }> = [
      { label: '高度 ALT', value: s.maxAltKm * s.p >= 1000 ? formatCompact(Math.round(s.maxAltKm * s.p)) : (s.maxAltKm * s.p).toFixed(1), unit: 'km', color: COLORS.amberBright },
      { label: '速度 VEL', value: s.speedKmS.toFixed(2), unit: 'km/s', color: COLORS.cyan },
      { label: '节流阀 THR', value: `${Math.round(s.throttle * 100)}`, unit: '%', color: s.throttle > 0.87 && s.p >= 0.15 && s.p <= 0.4 ? '#FF8A70' : COLORS.green },
      { label: '构型 STAGE', value: `${s.stageIndex + 1}/${s.stages}`, unit: '级', color: COLORS.white },
    ];
    const mw = (W - 80 - 3 * 14) / 4;
    metrics.forEach((m, i) => {
      const mx = 40 + i * (mw + 14);
      const my = safeTop + 98;
      drawRoundRect(ctx, mx, my, mw, 94, { radius: 16, fill: '#0B1B30', stroke: hexA(m.color, 0.34), lw: 1.8 });
      drawText(ctx, m.label, mx + 14, my + 24, { size: 16, weight: 700, color: '#9FBCD7', maxWidth: mw - 20, minSize: 13 });
      drawText(ctx, m.value, mx + 14, my + 61, { size: 34, weight: 900, color: m.color, mono: true, maxWidth: mw - 66, minSize: 22 });
      drawText(ctx, m.unit, mx + mw - 12, my + 68, { size: 17, weight: 700, color: '#9FBCD7', align: 'right' });
    });
    ctx.restore();
  }

  // ======================= 一级精准回收 =======================
  private renderLanding(ctx: CanvasRenderingContext2D, W: number, H: number, safeTop: number, safeBottom: number, time: number): void {
    const s = this.landing!;
    const teleBottom = safeTop + 214;
    const panelTop = H - safeBottom - 470;
    const seaY = panelTop - 62;            // 海平面 / 甲板高度（助推器触地基准）
    const deckY = seaY - 46;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#02050D');
    bg.addColorStop(0.55, '#07152A');
    bg.addColorStop(1, '#061426');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    drawStars(ctx, W, H, 0, time, 0.02, 19);
    // 海面与波浪（无地球）
    const seaG = ctx.createLinearGradient(0, seaY, 0, panelTop);
    seaG.addColorStop(0, '#0E3554');
    seaG.addColorStop(0.35, '#0A223A');
    seaG.addColorStop(1, '#05111F');
    ctx.fillStyle = seaG;
    ctx.fillRect(0, seaY, W, panelTop - seaY + 4);
    ctx.save();
    for (let row = 0; row < 8; row++) {
      const wy = seaY + 8 + row * 13;
      ctx.strokeStyle = `rgba(71,209,255,${(0.26 - row * 0.025).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        const yy = wy + Math.sin(x * 0.018 + time * (1.2 + row * 0.12) + row * 1.7) * (2.4 + row * 0.5);
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
    // ASDS 平台（浮体 + 甲板 + 回收标志）
    const bob = Math.sin(time * 0.9) * 2.2;
    const deckX = 540 - 238, deckW = 476;
    const dy = deckY + bob;
    ctx.save();
    // 浮筒阴影
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(540, seaY + 24, 300 + Math.sin(time * 1.6) * 8, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    drawRoundRect(ctx, deckX, dy, deckW, 46, { radius: 10, fill: '#16324A', stroke: '#58B7E8', lw: 2.6 });
    drawRoundRect(ctx, deckX + 16, dy + 6, deckW - 32, 12, { radius: 6, fill: 'rgba(71,209,255,0.22)' });
    // 甲板标线：着陆同心圆与十字靶标
    const ringY = dy + 3;
    for (const rr of [118, 74, 34]) {
      ctx.beginPath();
      ctx.ellipse(540, ringY, rr, rr * 0.24, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rr === 34 ? hexA(COLORS.amber, 0.92) : hexA(COLORS.cyan, 0.72);
      ctx.lineWidth = rr === 34 ? 3.4 : 2.4;
      ctx.stroke();
    }
    drawLine(ctx, 540 - 170, ringY, 540 + 170, ringY, hexA(COLORS.cyan, 0.6), 2.4);
    drawText(ctx, 'ASDS · 星港海上回收平台', 540, dy + 31, { size: 18, weight: 800, color: '#BDE8FF', align: 'center', mono: true, letterSpacing: 1 });
    // 四角定位灯
    for (const lx of [deckX + 18, deckX + deckW - 18]) {
      drawCircle(ctx, lx, dy - 4, 6, Math.sin(time * 4 + lx) > 0 ? COLORS.amberBright : '#8B6B2D');
      drawCircle(ctx, lx, dy - 4, 14, hexA(COLORS.amber, 0.16));
    }
    ctx.restore();

    const rocketH = 330;
    // ready 的 800m 是真实高空待命位置，不是甲板上的装饰站位；下降时沿同一高度映射落到甲板。
    const visualAlt = s.phase === 'ready' ? 1 : clamp(s.alt / 800, 0, 1);
    const rocketBaseY = s.phase === 'descent' || s.phase === 'ready'
      ? dy - 8 - visualAlt * (panelTop - teleBottom - 430)
      : dy - 8;
    // 着陆腿只在下降末段/触地自动展开；800m 待命与高空下降保持收拢。
    const legsDown = s.phase === 'landed' || (s.phase === 'descent' && s.alt < 120);
    if (s.phase !== 'crashed') {
      const tilt = s.phase === 'descent' ? clamp(s.vx * 0.6, -5, 5) : 0;
      ctx.save();
      ctx.translate(s.x, rocketBaseY);
      ctx.rotate((tilt * Math.PI) / 180);
      // 触地烟尘
      if (s.phase === 'landed') {
        ctx.save();
        ctx.globalAlpha = 0.45;
        for (let k = 0; k < 4; k++) {
          const rr = 90 + k * 34 + ((time * 55) % 24);
          ctx.beginPath();
          ctx.ellipse(0, 4, rr, 16 + k * 5, 0, 0, Math.PI * 2);
          ctx.fillStyle = hexA('#BDE8FF', 0.12 - k * 0.02);
          ctx.fill();
        }
        ctx.restore();
      }
      // 整个回收过程只画纯一级：平顶级间段、栅格舵、海平面发动机簇；
      // 羽流、反推与着陆腿均由同一个一级矢量构型负责，旋转只表现轻微姿态修正。
      ctx.save();
      ctx.translate(-s.x, -rocketBaseY);
      const phaseFlame = s.phase === 'descent' && s.throttle > 0.01 ? 0.55 + s.throttle * 0.6 : 0;
      drawRocketArt(ctx, 'T3', s.x, rocketBaseY, rocketH, time, { flame: phaseFlame, boosterOnly: true, legsDeployed: legsDown });
      ctx.restore();
      // 冷气姿控喷流
      if (s.rcsAnim > 0) {
        const rcsY = -rocketH * 0.54;
        ctx.fillStyle = hexA(COLORS.cyan, Math.min(0.85, s.rcsAnim * 2.4));
        ctx.beginPath();
        ctx.moveTo(0, rcsY);
        ctx.lineTo(-36 - s.rcsAnim * 60, rcsY + 10);
        ctx.lineTo(-12, rcsY + 22);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      // 高度标尺（右侧）
      ctx.save();
      drawLine(ctx, W - 78, teleBottom + 30, W - 78, panelTop - 90, hexA(COLORS.cyan, 0.36), 2);
      for (let i = 0; i < 7; i++) {
        const ly = teleBottom + 48 + i * ((panelTop - teleBottom - 190) / 6);
        drawLine(ctx, W - 78, ly, W - 58, ly, hexA(COLORS.cyan, 0.58), 2);
        drawText(ctx, `${Math.round((1 - i / 6) * 800)}m`, W - 90, ly, { size: 17, weight: 600, color: hexA(COLORS.cyan, 0.8), align: 'right', mono: true });
      }
      ctx.restore();
    } else {
      // 坠毁烟柱
      ctx.save();
      for (let k = 0; k < 8; k++) {
        const pr = (time * 0.55 + k * 0.125) % 1;
        drawCircle(ctx, 540 + Math.sin(k * 11) * 120 * pr, dy - 20 - pr * 200, 24 + pr * 70, `rgba(255,110,80,${(0.36 * (1 - pr)).toFixed(2)})`);
      }
      ctx.restore();
    }

    // 底部控制面板
    drawRoundRect(ctx, 24, panelTop, W - 48, H - safeBottom - panelTop - 18, { radius: 30, fill: 'rgba(7,18,34,0.96)', stroke: hexA(COLORS.green, 0.38), lw: 2.2, shadowColor: 'rgba(0,0,0,0.5)', shadowBlur: 22, shadowY: -8 });
    if (s.phase === 'ready') {
      drawBtn(ctx, 'landing:launch', '开始下降', 70, panelTop + 54, 540, 108, 'primary', this.hits, this.pressed, false, 'ASCENT → ASDS · 精准回收挑战');
      drawBtn(ctx, 'challenge:exit', '返回星港', 634, panelTop + 54, 376, 108, 'secondary', this.hits, this.pressed, false);
      drawText(ctx, '操作：点按 0% / 40% / 75% / 100% 调整反推节流阀，40% 接近悬停；左右 RCS 修正落点。', 70, panelTop + 205, { size: 22, weight: 600, color: '#B7CDE4', maxWidth: W - 140, minSize: 17 });
      drawText(ctx, '评级：S ≤4 m/s 且偏差 ≤2.4m · A ≤8 m/s · B ≤13 m/s · C ≤20 m/s；成功回收的助推器直接入库翻新。', 70, panelTop + 248, { size: 20, weight: 600, color: COLORS.green, maxWidth: W - 140, minSize: 16 });
    } else if (s.phase === 'descent') {
      // 状态行：高度速度 + 窗口提示
      drawText(ctx, landingWindowHint(s), 66, panelTop + 48, { size: 28, weight: 800, color: s.alt <= 30 ? COLORS.amberBright : COLORS.cyan, maxWidth: W - 132, minSize: 22 });
      // 节流预设
      const bw = 172, gap = 12, x0 = 64;
      const presets: Array<{ id: string; v: number; label: string }> = [
        { id: 'land:thr:0', v: 0, label: '0%' }, { id: 'land:thr:40', v: 0.4, label: '40%' }, { id: 'land:thr:75', v: 0.75, label: '75%' }, { id: 'land:thr:100', v: 1, label: '100%' },
      ];
      presets.forEach((pr, i) => {
        const active = Math.abs(s.throttle - pr.v) < 0.03;
        drawBtn(ctx, pr.id, pr.label, x0 + i * (bw + gap), panelTop + 78, bw, 86, active ? 'primary' : 'secondary', this.hits, this.pressed, false, active ? '当前节流' : undefined);
      });
      // 微调与 RCS 行
      drawBtn(ctx, 'land:thr:-', '节流 −5%', 64, panelTop + 186, 220, 84, 'secondary', this.hits, this.pressed);
      drawBtn(ctx, 'land:thr:+', '节流 +5%', 296, panelTop + 186, 220, 84, 'secondary', this.hits, this.pressed);
      drawBtn(ctx, 'land:left', '◀ 左 RCS', 540, panelTop + 186, 232, 84, 'secondary', this.hits, this.pressed);
      drawBtn(ctx, 'land:right', '右 RCS ▶', 784, panelTop + 186, 232, 84, 'secondary', this.hits, this.pressed);
      // 节流条 & 燃料条
      const ty = panelTop + 300;
      drawText(ctx, '节流', 66, ty + 12, { size: 20, weight: 700, color: COLORS.textSoft });
      drawRoundRect(ctx, 134, ty - 4, 360, 32, { radius: 16, fill: '#0A1A2D', stroke: '#2C5275', lw: 2 });
      if (s.throttle > 0.005) drawRoundRect(ctx, 138, ty, Math.max(10, 352 * s.throttle), 24, { radius: 12, fill: s.throttle >= 0.95 ? COLORS.amber : COLORS.green });
      drawText(ctx, `${Math.round(s.throttle * 100)}%`, 512, ty + 12, { size: 24, weight: 800, color: COLORS.white, mono: true });
      drawText(ctx, `燃料 ${Math.ceil(s.fuel)}%`, 650, ty + 12, { size: 22, weight: 700, color: s.fuel < 18 ? '#FF8A70' : COLORS.cyan, mono: true });
      drawText(ctx, `落点偏差 ${((s.x - 540) / LAND_M_TO_PX).toFixed(1)}m`, W - 64, ty + 12, { size: 21, weight: 700, color: Math.abs((s.x - 540) / LAND_M_TO_PX) > 5 ? '#FF8A70' : COLORS.green, align: 'right', mono: true });
      // 建议：目标制动提示条
      const hintY = panelTop + 366;
      drawRoundRect(ctx, 64, hintY, W - 128, 54, { radius: 18, fill: 'rgba(60,227,154,0.08)', stroke: hexA(COLORS.green, 0.28), lw: 1.6 });
      drawText(ctx, `着陆窗口：触地 ≤ 13 m/s、|偏差| ≤ 7.2 m 可回收 · 横向 RCS 每次约 ±2.4 m/s`, 86, hintY + 28, { size: 21, weight: 600, color: '#B7E8D0', maxWidth: W - 172, minSize: 16 });
    } else {
      const landed = s.phase === 'landed';
      drawText(ctx, landed ? `精准回收成功 · 评定 ${s.grade} 级` : '回收失败 · 助推器损毁', 66, panelTop + 58, { size: 42, weight: 900, color: landed ? COLORS.green : '#FF8A70', maxWidth: W - 132, minSize: 30 });
      drawText(ctx, landed ? `触地速度 ${s.touchdownSpeed.toFixed(1)} m/s · 甲板偏差 ${Math.abs(s.offsetM).toFixed(1)} m · 助推器已入库（翻新库存 +1）` : (s.crashReason ?? '偏离着陆走廊'), 66, panelTop + 110, { size: 25, weight: 700, color: COLORS.white, maxWidth: W - 132, minSize: 18 });
      if (landed && s.rewards) {
        drawText(ctx, `回收奖励：+¥${formatCompact(s.rewards.cash)} 资金 · 科研 +${formatCompact(s.rewards.science)} · 声誉 +${formatCompact(s.rewards.rep)}`, 66, panelTop + 158, { size: 25, weight: 800, color: COLORS.green, maxWidth: W - 132, minSize: 19 });
      } else {
        drawText(ctx, '调整反推节奏：40% 节流接近悬停，触地前用 100% 将下降速度压到 8 m/s 以下；落点偏离时点按 RCS。', 66, panelTop + 158, { size: 22, weight: 600, color: '#B7CDE4', maxWidth: W - 132, minSize: 17 });
      }
      drawBtn(ctx, 'landing:again', '再次挑战', 64, panelTop + 262, 380, 108, 'primary', this.hits, this.pressed);
      drawBtn(ctx, 'challenge:exit', '返回星港', 470, panelTop + 262, 380, 108, 'secondary', this.hits, this.pressed);
    }

    // —— 高不透明度遥测顶栏（最后绘制，覆盖星轨/粒子） ——
    ctx.save();
    ctx.fillStyle = '#07111F';
    ctx.fillRect(0, 0, W, teleBottom);
    const tg = ctx.createLinearGradient(0, teleBottom - 36, 0, teleBottom);
    tg.addColorStop(0, 'rgba(7,17,31,0)');
    tg.addColorStop(1, 'rgba(7,17,31,1)');
    ctx.fillStyle = tg;
    ctx.fillRect(0, teleBottom - 36, W, 36);
    drawLine(ctx, 0, teleBottom, W, teleBottom, hexA(COLORS.green, 0.55), 2);
    drawLine(ctx, 0, safeTop - 4, W, safeTop - 4, 'rgba(60,227,154,0.14)', 1);
    drawText(ctx, '一级箭体精准回收', 40, safeTop + 38, { size: 38, weight: 900, color: COLORS.amberBright });
    drawText(ctx, 'BOOSTER RECOVERY · ASDS PRECISION LANDING', 40, safeTop + 78, { size: 20, weight: 700, color: COLORS.green, mono: true, letterSpacing: 0.8, maxWidth: W - 80, minSize: 15 });
    const offNow = (s.x - 540) / LAND_M_TO_PX;
    const metrics: Array<{ label: string; value: string; unit: string; color: string }> = [
      { label: '高度 ALT', value: s.alt.toFixed(1), unit: 'm', color: COLORS.amberBright },
      { label: '下降率 V/S', value: s.downSpeed.toFixed(1), unit: 'm/s', color: s.downSpeed > 18 && s.alt < 80 ? '#FF8A70' : COLORS.cyan },
      { label: '横向偏差 X-ERR', value: `${offNow >= 0 ? '+' : ''}${offNow.toFixed(1)}`, unit: 'm', color: Math.abs(offNow) > 5 ? '#FF8A70' : COLORS.green },
      { label: '节流阀 THR', value: `${Math.round(s.throttle * 100)}`, unit: '%', color: COLORS.white },
    ];
    const mw = (W - 80 - 3 * 14) / 4;
    metrics.forEach((m, i) => {
      const mx = 40 + i * (mw + 14);
      const my = safeTop + 98;
      drawRoundRect(ctx, mx, my, mw, 94, { radius: 16, fill: '#0B1B30', stroke: hexA(m.color, 0.34), lw: 1.8 });
      drawText(ctx, m.label, mx + 14, my + 24, { size: 16, weight: 700, color: '#9FBCD7', maxWidth: mw - 20, minSize: 13 });
      drawText(ctx, m.value, mx + 14, my + 61, { size: 33, weight: 900, color: m.color, mono: true, maxWidth: mw - 68, minSize: 21 });
      drawText(ctx, m.unit, mx + mw - 12, my + 68, { size: 17, weight: 700, color: '#9FBCD7', align: 'right' });
    });
    ctx.restore();
  }
}
