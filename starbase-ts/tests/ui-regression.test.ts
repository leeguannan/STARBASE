import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { priceText } from '../src/ui/UIKit';

describe('Canvas UI 排版回归护栏（Round 2 截图审查）', () => {
  it('priceText 自身只输出一个货币符号，不再需要调用方 slice 裁剪', () => {
    expect(priceText({ cash: 42 })).toBe('¥42');
    expect(priceText({ cash: 720 })).toBe('¥720');
    for (const n of [42, 720, 18_000, 250_000, 1_800_000]) {
      const text = priceText({ cash: n });
      expect(text.startsWith('¥¥')).toBe(false);
      expect((text.match(/¥/g) ?? []).length).toBe(1);
    }
  });

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
    });
  }

  it('所有 UI 价格模板复用 priceText，不允许再拼接第二个 ¥', () => {
    for (const file of sourceFiles(join(__dirname, '..', 'src', 'ui'))) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/¥\$\{\s*priceText/);
      expect(source, file).not.toMatch(/priceText\([^)]*\)[\s\S]{0,24}\.slice\(1\)/);
    }
  });

  it('首页诊断、火箭卡与未建设施卡使用两行文字容器', () => {
    const home = readFileSync(join(__dirname, '..', 'src', 'ui', 'HomeScreen.ts'), 'utf8');
    expect(home).toContain('drawWrappedText(ctx, sub, 122, bnY + 56, 900');
    expect(home).toContain('quick:risk');
    expect(home).toContain('综合点火可靠度');
    const hangar = readFileSync(join(__dirname, '..', 'src', 'ui', 'HangarScreen.ts'), 'utf8');
    expect(hangar).toContain('drawWrappedText(ctx, def.desc, infoX, y + 158, infoMax');
    expect(hangar).toContain('drawWrappedText(ctx, def.desc, x + 118, y + 76, 646');
    // 设施轨说明独占第二行，不再与 Lv 列争抢 400px 窄列
    expect(hangar).toContain('drawText(ctx, `${td.effectText} · ${td.desc}`, x + 50, ry + 56');
  });

  it('V3 顶栏先用实测速率宽度再给主数值分配空间，防止大额资金与 /分 叠字', () => {
    const chrome = readFileSync(join(__dirname, '..', 'src', 'ui', 'Chrome.ts'), 'utf8');
    expect(chrome).toContain('const rateW = measureText(ctx, chip.rate, 16, 700, true);');
    expect(chrome).toContain('const valueW = Math.max(64, cw - 78 - 16 - rateW - 10);');
    expect(chrome).toContain('maxWidth: valueW, minSize: 18');
    expect(chrome).not.toContain('v2.0 · 双端原生 Canvas 2D');
    expect(chrome).toContain('v3.0 · 双端原生 Canvas 2D');
  });

  it('V3 离线结算文案与配置 4→8→12→16h 一致，不再写死 8h/24h', () => {
    const supplies = readFileSync(join(__dirname, '..', 'src', 'ui', 'SuppliesScreen.ts'), 'utf8');
    expect(supplies).toContain('stats.offlineCapHours}h / ${INDUSTRY.maxOfflineHours}h');
    expect(supplies).toContain('离线基础 ${ECONOMY_NOTES.baseOfflineCapHours}h → 科技');
    expect(supplies).not.toContain('8h 起步');
    expect(supplies).not.toContain('/ 24h');
    const v3 = readFileSync(join(__dirname, '..', 'src', 'ui', 'ManagementScreen.ts'), 'utf8');
    expect(v3).toContain('const netText = `${last.netCash >= 0 ? \'+\' : \'-\'}¥${compact(Math.abs(Math.round(last.netCash)))}`;');
    expect(v3).not.toContain('${priceText({ cash: last.netCash })}');
    expect(v3).toContain('· 违约金 ${priceText({ cash: last.penalty })}');
    expect(v3).toContain('· 没收押金 ${priceText({ cash: last.depositForfeited })}');
  });

  it('主场景高等级标签为工程阶徽标预留宽度，并移除叠在箭体上的半透明收回说明', () => {
    const scene = readFileSync(join(__dirname, '..', 'src', 'render', 'SceneRenderer.ts'), 'utf8');
    expect(scene).toContain('tier >= 1 ? 230 : 270');
    expect(scene).toContain('tier >= 1 ? 190 : 280');
    expect(scene).not.toContain('摆臂已收回');
    // 药丸中的「摆臂收回 · 待点火」仍是合法状态提示，只移除箭体上的额外叠字。
    expect(scene).toContain('摆臂收回 · 待点火');
  });
});
