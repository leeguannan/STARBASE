import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROCKETS, ROCKET_ORDER } from '../src/config/rockets';
import { rocketHalfWidthAt, rocketLeftEdgeX, umbilicalGeometry } from '../src/render/RocketArt';

const art = readFileSync(join(__dirname, '..', 'src', 'render', 'RocketArt.ts'), 'utf8');
const scene = readFileSync(join(__dirname, '..', 'src', 'render', 'SceneRenderer.ts'), 'utf8');
const app = readFileSync(join(__dirname, '..', 'src', 'ui', 'App.ts'), 'utf8');

describe('V4.1 霓虹工程蓝图火箭线稿', () => {
  it('彻底移除实心金属柱渐变与实心黄色头锥涂抹', () => {
    for (const banned of ['bodyGradient', 'accentGradient', '#C8D9E9', '#D1E0EB', 'rgba(255,255,255,0.45)', '#FFFFFF;', 'fillStyle = accent']) {
      expect(art.includes(banned), banned).toBe(false);
    }
    // 头锥/整流罩不再有 2x2 以上的纯白或纯黄渐变色标
    expect(/addColorStop\([^)]*'#FFFFFF'/.test(art)).toBe(false);
  });

  it('箭体使用深空半透明蓝图透底 + 冰白/冰青发光外轮廓', () => {
    expect(art).toContain('rgba(15,42,74,');
    expect(art).toContain('rgba(8,22,40,');
    expect(art).toContain('#EAF8FF');
    expect(art).toContain('#6CE5FF');
    expect(art).toContain('strokeGlow');
    // 每代都有克制的点缀色：T1 琥珀、T3 钛灰、T5 冰青、T6 橙金、T8 紫青
    expect(art).toContain("accent: '#F2B84B'");
    expect(art).toContain("accent: '#B9C9D8'");
    expect(art).toContain("accent: '#9AE8FF'");
    expect(art).toContain("accent: '#FFB14D'");
    expect(art).toContain("accent: '#9D8CFF'");
  });

  it('内部 CAD 结构细节：中轴虚线、贮箱椭圆封头、级间桁架、喷管冷却肋、着陆腿与栅格舵', () => {
    for (const token of ['axisDash(', 'tankSeam(', 'trussBand(', '冷却肋', 'drawGridFin(', '着陆腿', '隔热瓦', '能量核心']) {
      expect(art.includes(token), token).toBe(true);
    }
    expect(art).toMatch(/function nozzle\([\s\S]*?冷却肋/);
  });

  it('8 代火箭全部走线稿路径（hull 透底 + 发光描边），且比例更修长', () => {
    const cases = [...art.matchAll(/case '(T[1-8])': \{/g)].map((m) => m[1]);
    expect(new Set(cases).size).toBe(8);
    expect((art.match(/hull\(ctx, /g) ?? []).length).toBeGreaterThanOrEqual(14);
    const ratios: number[] = [];
    for (const id of ROCKET_ORDER) {
      const hw = rocketHalfWidthAt(id, 0.9);
      const ratio = ROCKETS[id].heightPx / (hw * 2);
      ratios.push(ratio);
      // 高径比：全部细长化（旧版最宽处 2.9–5.4:1，新版全部 > 4.6:1，T1 达 6.8:1）
      expect(ratio).toBeGreaterThan(4.6);
      // 上段/芯级半宽不超过旧版配置（视觉瘦身仅作用于绘制层，config 数值不变）
      expect(hw).toBeLessThanOrEqual(ROCKETS[id].bodyHalfWidth);
    }
    expect(Math.min(...ratios)).toBeGreaterThan(4.6);
    // T1 探空一号彻底告别矮胖：首版 4.6:1 → 6.8:1
    expect(ratios[0]).toBeGreaterThan(6.5);
  });

  it('脐带摆臂仍与箭体左外缘精确对齐（≤2px）', () => {
    for (const id of ROCKET_ORDER) {
      const g = umbilicalGeometry(id, 540, 900);
      expect(g.arms).toHaveLength(2);
      for (const arm of g.arms) {
        expect(Math.abs(arm.toX - rocketLeftEdgeX(id, 540, arm.localHeightFrac))).toBeLessThanOrEqual(2);
        expect(arm.gapPx).toBeLessThanOrEqual(2);
      }
    }
  });

  it('回收一级与分离上面级同样重写为线稿（无实心金属 fill）', () => {
    const rec = art.slice(art.indexOf('function drawRecoveryBooster'), art.indexOf('export function drawRocketArt'));
    const up = art.slice(art.indexOf('function drawUpperStageOnly'), art.indexOf('function drawRecoveryBooster'));
    expect(rec).toContain('hull(ctx, body, pal');
    expect(rec).toContain('drawGridFin(');
    expect(rec).not.toMatch(/bodyGradient|LinearGradient\(-?w2/);
    expect(up).toContain('hull(ctx, tank, pal');
    expect(up).not.toMatch(/tank\.addColorStop|fair\.addColorStop/);
    // 尾焰保持高亮炽热（叠加混合 + 热焰 */
    expect(art).toContain("ctx.globalCompositeOperation = 'lighter'");
    expect(art).toMatch(/FLAMES[\s\S]*outer: '#FF7A2E'/);
  });

  it('V4.1 UI 细节修复：升级胶囊恒含 Lv.N、加注站价签避开塔柱、抽屉态 Toast 不再顶到左上微章', () => {
    expect(scene).toContain('const label = `▲ Lv.${maxLv}`');
    expect(scene).not.toContain("maxLv > 0 ? `▲ Lv.${maxLv}` : '▲'");
    expect(scene).toContain('const maxRight = Math.min(towerLeft - 12');
    expect(app).toContain('drawerOpen ? Math.round(H * 0.54) - 18');
    expect(app).not.toContain('drawerOpen ? this.safeTop + TOP_H + 64');
  });
});
