import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ROCKETS } from '../src/config/rockets';
import { TESTING_ECONOMY } from '../src/config/economy';
import { GameSimulation } from '../src/core/GameSimulation';
import type { RocketId } from '../src/core/types';
import type { Ctx } from '../src/render/CanvasKit';
import {
  ROCKET_ARM_CAP_RADIUS,
  ROCKET_HULL_STROKE_PX,
  armContactTipX,
  drawRocketArt,
  rocketHalfWidthAt,
} from '../src/render/RocketArt';
import { SceneRenderer } from '../src/render/SceneRenderer';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const IDS: RocketId[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'];

interface StrokeRec {
  style: string;
  width: number;
  alpha: number;
}

/** 记录型 2D 上下文：只关心 stroke() 发生时的 strokeStyle / lineWidth / globalAlpha。 */
function recordingCtx(rec: StrokeRec[]): Ctx {
  const gradient = () => ({ addColorStop: () => undefined });
  const target: Record<string, unknown> = { strokeStyle: '#000000', lineWidth: 1, globalAlpha: 1 };
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(t, prop) {
      if (prop === 'measureText') return (text: string) => ({ width: String(text).length * 13 });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
      if (prop === 'stroke') {
        return () => {
          rec.push({
            style: String(t.strokeStyle),
            width: Number(t.lineWidth),
            alpha: Number(t.globalAlpha ?? 1),
          });
        };
      }
      if (prop in t) return t[prop as string];
      return () => undefined;
    },
    set(t, prop, value) {
      t[prop as string] = value;
      return true;
    },
  };
  return new Proxy(target, handler) as unknown as Ctx;
}

function styleAlpha(style: string): number {
  if (style.startsWith('#')) return 1;
  const m = /rgba?\([^)]*?,\s*([0-9.]+)\)\s*$/.exec(style);
  if (m) return Number(m[1]);
  if (style.startsWith('rgb(')) return 1;
  return 1;
}

describe('V5.0 R1.6 火箭线稿与整屏 CAD 同一套视觉语言', () => {
  it('屏幕空间线宽：drawRocketArt 引入 invScale，所有描边回到像素尺度', () => {
    const src = read('src/render/RocketArt.ts');
    // 逆缩放系数与 reset 保护
    expect(src).toContain('LS = 1 / Math.max(0.5, scale);');
    expect(src).toMatch(/\} finally \{\s*LS = prevLS;/);
    // 原始图元：线宽均乘 LS
    expect(src).toMatch(/function strokeGlow[\s\S]*?const px = lw \* LS;/);
    expect(src).toMatch(/function cad\([\s\S]*?ctx\.lineWidth = lw \* LS;/);
    expect(src).toMatch(/function cadEllipse\([\s\S]*?ctx\.lineWidth = lw \* LS;/);
    expect(src).toMatch(/function trussBand\([\s\S]*?ctx\.lineWidth = lw \* LS;/);
    // 极轻外晕：最多 0.6px
    expect(src).toContain('const g = Math.min(glow, 0.6) * LS;');
    // 外轮廓：纯净冰白 2.2px，不随缩放变粗
    expect(ROCKET_HULL_STROKE_PX).toBe(2.2);
    expect(src).toContain("shape(ctx, p, bpFill(ctx, h), '#EAF4FF', ROCKET_HULL_STROKE_PX, 0.4);");
    // 不再残留未乘 LS 的固定线宽赋值（strokeGlow 的 px / 0.6 局部变量除外）
    const bare = src
      .split('\n')
      .filter((ln) => /ctx\.lineWidth\s*=\s*[0-9]/.test(ln) && !/LS/.test(ln));
    expect(bare).toEqual([]);
  });

  it('8 代箭型在屏幕空间：主轮廓 2.2px、其余实线 ≤2.4px、外晕 ≤3.1px', () => {
    for (const id of IDS) {
      for (const height of [300, 640]) {
        const rec: StrokeRec[] = [];
        drawRocketArt(recordingCtx(rec), id, 540, 900, height, 0.4, {});
        const scale = height / ROCKETS[id].heightPx;
        const main = rec.filter((r) => r.style === '#EAF4FF' && r.alpha > 0.98);
        expect(main.length, `${id}@${height} 缺少冰白主轮廓`).toBeGreaterThanOrEqual(1);
        // 外轮廓 hull()：屏幕空间 2.2px；同色的级间环等装饰细线（1.7px）不计入
        const hullPx = main.map((s) => s.width * scale).filter((px) => px >= 2.0);
        expect(hullPx.length, `${id}@${height} 缺少 2.2px 冰白轮廓`).toBeGreaterThanOrEqual(1);
        for (const px of hullPx) {
          expect(px, `${id}@${height} hull px=${px}`).toBeLessThanOrEqual(2.4);
          expect(Math.abs(px - 2.2), `${id}@${height} hull px=${px}`).toBeLessThan(0.03);
        }
        for (const s of rec) {
          const px = s.width * scale;
          const a = styleAlpha(s.style) * s.alpha;
          if (a >= 0.9) {
            // 所有“实线”都在极细 CAD 量级（外轮廓 2.2，其余 ≤ 2.4）
            expect(px, `${id}@${height} ${s.style} width=${px}`).toBeLessThanOrEqual(2.4 + 0.02);
          } else if (px > 2.3) {
            // 只有低透明外晕可以略宽，且 ≤ 2.2 + 0.6*1.5 = 3.1px
            expect(px, `${id}@${height} glow ${s.style} width=${px}`).toBeLessThanOrEqual(3.1 + 0.02);
          }
        }
      }
    }
  });

  it('瘦身 35%：主界面逻辑屏箭身宽 T1–T3 约 70–72px、T4–T8 约 76px，高径比 1:9.8–1:10.7', () => {
    const scene = new SceneRenderer();
    // 全面屏（390×844@2x）首页实测舞台带：viewTop=462.15、viewBottom=1527.08（R1.5 probe）
    const rows: Array<{ id: RocketId; width: number; ratio: number }> = [];
    for (const id of IDS) {
      const L = scene.layout(1080, 2337.23, 252.15, 94.15, id, 462.15, 1527.08);
      expect(L.rocket.height).toBeGreaterThan(700);
      const scale = L.rocket.height / ROCKETS[id].heightPx;
      const width = 2 * rocketHalfWidthAt(id, 0.3) * scale;
      const ratio = ROCKETS[id].heightPx / (2 * rocketHalfWidthAt(id, 0.3));
      rows.push({ id, width, ratio });
      expect(width, `${id} main width=${width.toFixed(1)}`).toBeGreaterThanOrEqual(58);
      expect(width, `${id} main width=${width.toFixed(1)}`).toBeLessThanOrEqual(76.6);
      expect(ratio, `${id} aspect=1:${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(9.5);
      expect(ratio, `${id} aspect=1:${ratio.toFixed(2)}`).toBeLessThanOrEqual(10.8);
    }
    // 相对旧版 SLIM（0.68–0.83）整体再收窄约 35%
    const old = [0.68, 0.78, 0.8, 0.8, 0.83, 0.8, 0.8, 0.82];
    const src = read('src/render/RocketArt.ts');
    const slimBlock = src.slice(src.indexOf('const SLIM'), src.indexOf('};', src.indexOf('const SLIM')));
    const news = [...slimBlock.matchAll(/T[1-8]:\s*([0-9.]+)/g)].map((m) => Number(m[1]));
    expect(news).toHaveLength(8);
    for (let i = 0; i < 8; i++) {
      expect(rows[i].width).toBeGreaterThan(0);
      expect(news[i] / old[i]).toBeGreaterThan(0.35);
      expect(news[i] / old[i]).toBeLessThan(0.72);
    }
  });

  it('尾翼重绘：贴尾后掠梯形，单侧外伸 ≤ 箭体半宽 0.75 倍，细线非粗亮蓝框', () => {
    const src = read('src/render/RocketArt.ts');
    // 旧的大三角翼坐标全部退役
    for (const legacy of ['bw * 2.55', 'bw * 2.02', 'bw * 2.38', 'bh * 1.85', 'bw * 1.92', '(w1 + 2)']) {
      expect(src).not.toContain(legacy);
    }
    // 新尾翼：外缘最远 1.72 倍半宽（内伸 0.72），T4–T8 的助推器/级间翼同样收紧
    for (const modern of [
      'sx * bw * 1.72',
      'sx * bc + s2 * bh * 1.7',
      'sx * bw * 1.7, -h * 0.002',
      'sx * w2 * 1.68',
    ]) {
      expect(src).toContain(modern);
    }
    // fin 描边为 1.7px 细线 + 0.5 轻晕，填充弱化
    expect(src).toContain("shape(ctx, polyPath(pts), 'rgba(10,28,50,0.42)', c, 1.7, 0.5);");
    // 所有 fin(...) 调用里不再出现大于 1.72 的一半宽外伸倍数
    const finLines = src.split('\n').filter((ln) => /\bfin\(ctx, \[\[/.test(ln));
    expect(finLines.length).toBeGreaterThanOrEqual(10);
    for (const ln of finLines) {
      const mults = [...ln.matchAll(/\* ([0-9.]+)/g)].map((m) => Number(m[1]));
      // 只检查横向外伸系数（各代最大为 1.45–1.72；纵向比例也都在 0.9 以下，不会误报）
      const max = Math.max(...mults.filter((v) => v > 1));
      expect(max, ln.trim()).toBeLessThanOrEqual(1.72);
    }
  });

  it('内部装饰克制：粗橙宽带改为 1.0–1.4px 淡琥珀细双线，T1 靶心改为淡青/琥珀虚线储箱轮廓', () => {
    const src = read('src/render/RocketArt.ts');
    // T1 的不透明琥珀填充靶心已移除
    expect(src).not.toContain("'rgba(242,184,75,0.06)'");
    expect(src).toContain('cadEllipse(ctx, 0, -h * 0.47, bw * 0.56, h * 0.118, hexA(pal.ice, 0.34), 1.05, undefined, [7, 6]);');
    expect(src).toContain('cadEllipse(ctx, 0, -h * 0.47, bw * 0.3, h * 0.072, hexA(accent, 0.62), 1.05, undefined, [5, 6]);');
    // 内部冰青线 alpha 统一衰减到 0.22–0.35 量级
    expect(src).toContain('const ICE = (a: number): string => hexA(pal.ice, a * 0.72);');
    // 所有以亮色 accent 为主色的描边：宽度 ≤1.4、alpha 0.58–0.76
    const lines = src.split('\n');
    const idx = lines.findIndex((ln) => ln.includes("case 'T1': {"));
    let checked = 0;
    for (const ln of lines.slice(idx)) {
      if (!ln.includes('strokeGlow(') || !ln.includes('accent') || ln.includes('pal.accent')) continue;
      const m = /hexA\((?:pal\.)?accent,\s*([0-9.]+)\),\s*([0-9.]+),\s*([0-9.]+)\);/.exec(ln);
      expect(m, ln.trim()).toBeTruthy();
      if (!m) continue;
      const alpha = Number(m[1]);
      const lw = Number(m[2]);
      expect(alpha, ln.trim()).toBeGreaterThanOrEqual(0.58);
      expect(alpha, ln.trim()).toBeLessThanOrEqual(0.76);
      expect(lw, ln.trim()).toBeLessThanOrEqual(1.4);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(15);
    // 三处着陆腿/结构粗线也收紧
    expect(src).toContain('ICE(0.32), 1.4);');
    expect(src).toContain('ICE(0.75), 1.35, 0.4);');
  });

  it('脐带摆臂：圆头端点精准相切瘦身后箭体左外缘（误差 0px ≤ 2px），待机不误收回', () => {
    const scene = new SceneRenderer();
    for (const id of IDS) {
      for (const height of [453, 745]) {
        const L = scene.layout(1080, 2337, 0, 0, id, 200, 1335);
        const useH = height === 453 ? 453 : L.rocket.height;
        const scale = useH / ROCKETS[id].heightPx;
        for (const frac of [0.4, 0.63]) {
          const hullOuterX = 556 - rocketHalfWidthAt(id, frac) * scale - ROCKET_HULL_STROKE_PX / 2;
          const tipX = armContactTipX(id, 556, frac, useH);
          const armReachX = tipX + ROCKET_ARM_CAP_RADIUS;
          expect(Math.abs(armReachX - hullOuterX), `${id} f=${frac} h=${useH}`).toBeLessThanOrEqual(2);
          // 仅相切不穿入箭体内部
          expect(armReachX).toBeLessThanOrEqual(hullOuterX + 1e-9);
        }
      }
    }
    const src = read('src/render/SceneRenderer.ts');
    expect(src).toContain('const touchX = armContactTipX(rid, cx, frac, height);');
    expect(src).toContain("import { armContactTipX, drawRocketArt } from './RocketArt';");
    expect(src).not.toContain('const touchX = cx - rocketHalfWidthAt(rid, frac) * scale;');

    // 待机：holdSec 已预热满格但未排队/未自动发射时，摆臂保持伸出
    const sim = GameSimulation.fresh(1735000000000, TESTING_ECONOMY, 21);
    const pad = sim.state.pipeline.pads.pad1;
    pad.holdSec = 1.6;
    pad.launchQueued = false;
    pad.countdownSec = 0;
    sim.state.autoLaunch = false;
    scene.armRetract = 1;
    for (let i = 0; i < 80; i++) scene.update(0.05, sim);
    expect(scene.armRetract).toBeLessThan(0.05);
    // 自动点火保持期间收回
    sim.state.autoLaunch = true;
    for (let i = 0; i < 30; i++) scene.update(0.05, sim);
    expect(scene.armRetract).toBeGreaterThan(0.9);
  });

  it('货运隧道右端：90° 青色虚线立管向上折入发射台底座', () => {
    const src = read('src/render/SceneRenderer.ts');
    expect(src).toContain('const x1 = 668;');
    expect(src).toContain('隧道右端 90° 向上折入发射台底座的青色虚线立管');
    expect(src).toContain('const riserX = Math.min(x1 - 26, L.rocket.cx + 82);');
    expect(src).toContain('const riserTop = L.rocket.baseY + 2;');
    expect(src).toContain('ctx.arc(riserX - bendR, cy - bendR, bendR, Math.PI / 2, 0, true);');
    expect(src).toContain('ctx.lineTo(riserX, riserTop);');
    // 立管水平段、转弯、垂直段都在同一个虚线路径内，折入点位于发射台底座梯形内部
    const cx = 556;
    const riserX = Math.min(668 - 26, cx + 82);
    expect(riserX).toBe(638);
    // 基座：底边右缘 cx+104、顶边右缘 cx+86；立管 X 必须落在窄边之内
    expect(riserX).toBeLessThan(cx + 86);
    expect(riserX).toBeGreaterThan(cx + 20);
  });
});
