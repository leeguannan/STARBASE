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
    expect(home).toContain('drawWrappedText(ctx, sub, 132, bnY + 68, 680');
    const hangar = readFileSync(join(__dirname, '..', 'src', 'ui', 'HangarScreen.ts'), 'utf8');
    expect(hangar).toContain('drawWrappedText(ctx, def.desc, infoX, y + 158, infoMax');
    expect(hangar).toContain('drawWrappedText(ctx, def.desc, x + 118, y + 76, 646');
    // 设施轨说明独占第二行，不再与 Lv 列争抢 400px 窄列
    expect(hangar).toContain('drawText(ctx, `${td.effectText} · ${td.desc}`, x + 50, ry + 56');
  });
});
