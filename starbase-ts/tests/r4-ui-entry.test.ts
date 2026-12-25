import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * R4 界面接线回归（源码 + 小纯函数断言）：
 * - 主界面「每日轮换 · 签到 / 竞速」轻入口（HomeScreen → App.openRotation）
 * - 控制中心 6 个岗位子页签（岗位 / 乘员 / 图鉴 / 成就 / 纪元 / 轮换）
 * - 现金竞速按钮与最后一行正文留出不重叠的行距
 * - 飞行升空后 FTUE 气泡自动隐藏（仅 preflight 阶段绘制）
 */
const SRC = path.resolve(__dirname, '../src');

function read(rel: string): string {
  return readFileSync(path.join(SRC, rel), 'utf8');
}

describe('R4 界面接线', () => {
  it('主界面有「每日轮换」轻入口，点击 → App.openRotation → 控制中心轮换子页', () => {
    const home = read('ui/HomeScreen.ts');
    const app = read('ui/App.ts');
    expect(home).toContain("ui.hit('home:rotation'");
    expect(home).toContain('openRotation(): void');
    expect(home).toContain('每日轮换 · 签到 / 竞速');
    expect(home).toContain('drawRotationEntry(ctx, ui, host, W, bandTop + 34)');
    expect(app).toContain("openRotation(): void {\n    this.switchTab('orbit', 'rotation');");
  });

  it('控制中心 6 个子页签：岗位 / 乘员 / 图鉴 / 成就 / 纪元 / 轮换（周目与轮换分区展示）', () => {
    const cc = read('ui/ControlCenterScreen.ts');
    expect(cc).toContain("const SUB_IDS: SubTabId[] = ['posts', 'crew', 'codex', 'achievements', 'era', 'rotation'];");
    expect(cc).toContain("{ id: 'rotation', label: '轮换', icon: 'flame' }");
    expect(cc).toContain('function renderRotation(');
    // 纪元页只画周目蓝图，不再把轮换面板拼在下方。
    const eraFn = cc.slice(cc.indexOf('function renderEra('), cc.indexOf('function renderRotation('));
    expect(eraFn).not.toContain('drawRotationPanel');
    // 分发表把 era 与 rotation 分流
    expect(cc).toContain('else if (sub === \'era\') y = renderEra(ctx, ui, host, y, listTop, clipBottom);');
    expect(cc).toContain('else y = renderRotation(ctx, ui, host, y, listTop, clipBottom);');
  });

  it('现金竞速按钮行与正文留出整行行距（rowY + 36），不贴叠最后一行文字', () => {
    const rp = read('ui/RotationPanel.ts');
    expect(rp).toContain('const by = rowY + 36;');
    expect(rp).not.toContain('const by = rowY + 10;');
  });

  it('飞行内 FTUE 气泡只在起飞前（preflight）绘制：点火升空后自动隐藏不挡箭体', () => {
    const app = read('ui/App.ts');
    expect(app).toContain("this.flight.session.phase === 'preflight'");
    expect(app).not.toContain("this.flight.session.phase !== 'settled'");
  });
});
