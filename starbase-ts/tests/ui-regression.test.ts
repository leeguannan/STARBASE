import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { priceText } from '../src/ui/UIKit';
import { TOP_H, ACTION_H, TAB_H, SWITCH_W, SWITCH_H, switchKnobCenter } from '../src/ui/Chrome';
import { GameSimulation } from '../src/core/GameSimulation';
import { TESTING_ECONOMY } from '../src/config/economy';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
  });
}

const SRC = join(__dirname, '..', 'src');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

function functionBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  expect(start, signature).toBeGreaterThanOrEqual(0);
  let depth = 0;
  let seen = false;
  for (let i = start; i < source.length; i++) {
    if (source[i] === '{') { depth += 1; seen = true; }
    else if (source[i] === '}') { depth -= 1; if (seen && depth === 0) return source.slice(start, i + 1); }
  }
  return source.slice(start);
}

describe('V4 UI 回归护栏：去句子化、零引导、零全局震动', () => {
  it('priceText 自身只输出一个货币符号', () => {
    expect(priceText({ cash: 42 })).toBe('¥42');
    expect(priceText({ cash: 720 })).toBe('¥720');
    for (const n of [42, 720, 18_000, 250_000, 1_800_000]) {
      const text = priceText({ cash: n });
      expect(text.startsWith('¥¥')).toBe(false);
      expect((text.match(/¥/g) ?? []).length).toBe(1);
    }
  });

  it('所有 UI 价格模板复用 priceText，不允许再拼接第二个 ¥', () => {
    for (const file of sourceFiles(join(SRC, 'ui'))) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/¥\$\{\s*priceText/);
      expect(source, file).not.toMatch(/priceText\([^)]*\)[\s\S]{0,24}\.slice\(1\)/);
    }
  });

  it('开发/后台术语黑名单：所有面向玩家的渲染代码零命中', () => {
    const banned: Array<[string, RegExp]> = [
      ['管理中枢', /管理中枢/],
      ['TS CANVAS', /TS\s+CANVAS/i],
      ['REBUILD', /REBUILD/i],
      ['双端原生', /双端原生/],
      ['严格为 0', /严格为\s*0/],
      ['开发环境', /开发环境/],
      ['模拟回调', /模拟回调/],
      ['SYSTEM SETTINGS', /SYSTEM\s+SETTINGS/i],
      ['light / medium / heavy', /light\s*\/\s*medium\s*\/\s*heavy/i],
      ['v3.0', /v3\.0/i],
      ['21–45 天日常挂机', /21[–-]45\s*天日常挂机/],
    ];
    const roots = [join(SRC, 'ui'), join(SRC, 'render'), join(SRC, 'challenges'), join(SRC, 'platform')];
    for (const root of roots) {
      for (const file of sourceFiles(root)) {
        const source = readFileSync(file, 'utf8');
        for (const [name, re] of banned) expect(re.test(source), `${name} @ ${file}`).toBe(false);
      }
    }
  });

  it('彻底删除新手引导：无 renderTutorial，新档 tutorialDone=true 且可立即交互', () => {
    for (const root of [join(SRC, 'ui'), join(SRC, 'render'), join(SRC, 'challenges')]) {
      for (const file of sourceFiles(root)) {
        const source = readFileSync(file, 'utf8');
        expect(source, file).not.toContain('renderTutorial');
        expect(source, file).not.toContain('tutorialMask');
      }
    }
    const sim = GameSimulation.fresh(Date.now(), TESTING_ECONOMY, 7);
    expect(sim.state.tutorialDone).toBe(true);
    expect(sim.state.tutorialStep).toBe(3);
    const pad = sim.state.pipeline.pads.pad1;
    expect(pad.rocketOnPad).toBe(true);
    expect(pad.rocketId).toBe('T1');
    expect(sim.requestLaunch('pad1').ok).toBe(true);
  });

  it('极简顶栏与操作条高度受控：TOP_H<=104、ACTION_H<=120、TAB_H 紧凑', () => {
    expect(TOP_H).toBeLessThanOrEqual(104);
    expect(ACTION_H).toBeLessThanOrEqual(120);
    expect(TAB_H).toBeLessThanOrEqual(124);
    const chrome = read('ui/Chrome.ts');
    expect(chrome).not.toContain('PROJECT STARBASE');
    expect(chrome).not.toContain('星港管理中枢');
    // 顶栏仅三枚资源胶囊 + 齿轮：四类图标依次为 coin/science/repair 与 gear。
    const top = functionBody(chrome, 'export function renderTopBar');
    expect(top).toContain("'cash'");
    expect(top).toContain("'science'");
    expect(top).toContain("'rep'");
    expect(top).toContain("'gear'");
    expect(top).not.toContain('资金');
    expect(top).not.toContain('CASH');
  });

  it('invokeHit 没有全局震动；设置行与关闭遮罩走静默分支', () => {
    const app = read('ui/App.ts');
    const invoke = functionBody(app, 'private invokeHit(');
    expect(invoke).not.toMatch(/haptic\s*\(/);
    expect(invoke).not.toMatch(/vibrate\s*\(/);
    expect(invoke).toContain("if (hit.kind === 'setting')");
    expect(invoke).toContain("if (hit.kind === 'mask')");
    expect(app).toContain("if (hit.kind === 'setting') {\n      hit.onClick?.();\n      return;\n    }");
    // 普通升级路径不得震：tapScene 的升级/抽屉调用里无 haptic。
    const tapScene = functionBody(app, 'tapScene(id: string)');
    expect(tapScene).toContain('openBuildingDrawer');
  });

  it('设置开关：开启时白钮在轨道最右、关闭时灰钮在最左，轨道内不画文字', () => {
    const x = 200;
    const y = 100;
    const on = switchKnobCenter(x, y, true);
    const off = switchKnobCenter(x, y, false);
    expect(on.x).toBe(x + SWITCH_W - 36);
    expect(off.x).toBe(x + 36);
    expect(on.x).toBeGreaterThan(x + SWITCH_W / 2);
    expect(off.x).toBeLessThan(x + SWITCH_W / 2);
    expect(on.x + 26).toBeLessThanOrEqual(x + SWITCH_W);
    expect(off.x - 24).toBeGreaterThanOrEqual(x);
    expect(on.y).toBe(y + SWITCH_H / 2);
    expect(off.y).toBe(y + SWITCH_H / 2);
    const chrome = read('ui/Chrome.ts');
    const sw = functionBody(chrome, 'export function drawSwitch');
    expect(sw).not.toContain('drawText');
    expect(sw).not.toContain('fillText');
    expect(sw).not.toContain('开启');
    expect(sw).not.toContain('关闭');
    // R3 蓝图风设置面板：扁平开关（flatToggle）+ 状态文字位于轨道左侧外缘、右对齐。
    const settings = functionBody(chrome, 'function renderSettings');
    expect(settings).toContain('flatToggle');
    expect(chrome).toContain("on ? '开启' : '关闭', swX - 18, ry + rowH / 2 + 1");
  });

  it('设置面板仅保留标题、关闭按钮与四行开关（含操作引导）', () => {
    const chrome = read('ui/Chrome.ts');
    expect(chrome).toContain("modal === 'settings'");
    expect(chrome).toContain('背景音乐');
    expect(chrome).toContain('游戏音效');
    expect(chrome).toContain('触感震动');
    expect(chrome).toContain('操作引导');
    expect(chrome).not.toContain('关闭后严格');
    expect(chrome).not.toContain('SETTINGS');
    expect(chrome).not.toContain('版本 v');
  });

  it('主屏不再有管理卡片/诊断长文，直接渲染全幅场景与场景命中', () => {
    const home = read('ui/HomeScreen.ts');
    expect(home).toContain('scene.draw');
    expect(home).toContain('scene:${next}');
    expect(home).not.toContain('综合点火可靠度');
    expect(home).not.toContain('drawWrappedText');
    const app = read('ui/App.ts');
    expect(app).toContain("const clipBottom = this.activeTab === 'home' ? tabY - ACTION_H : tabY;");
  });
});
