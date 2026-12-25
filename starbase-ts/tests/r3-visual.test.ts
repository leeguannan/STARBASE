import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ALTITUDE_MILESTONES } from '../src/config/milestones';
import { flightBottomHints, flightFlame, flightHeaderVisible, preflightLayout } from '../src/ui/FlightScreen';
import { milestoneRibbonGeometry } from '../src/ui/HomeScreen';
import { scienceIconX } from '../src/ui/HangarScreen';
import { formatToastText } from '../src/ui/App';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('R3 六处审图微瑕 · 回归锁定', () => {
  it('微瑕① 里程碑奖励沿阶梯严格单调递增（旧档 km 值不变）', () => {
    expect(ALTITUDE_MILESTONES.length).toBeGreaterThanOrEqual(15);
    // V5 老存档记录的公里数必须继续有效。
    for (const km of [40, 80, 140, 220, 360]) {
      expect(ALTITUDE_MILESTONES.some((m) => m.km === km)).toBe(true);
    }
    for (let i = 1; i < ALTITUDE_MILESTONES.length; i++) {
      const prev = ALTITUDE_MILESTONES[i - 1];
      const cur = ALTITUDE_MILESTONES[i];
      expect(cur.km).toBeGreaterThan(prev.km);
      expect(cur.reward.cash).toBeGreaterThan(prev.reward.cash);
      expect(cur.reward.science).toBeGreaterThan(prev.reward.science);
      expect(cur.reward.rep).toBeGreaterThan(prev.reward.rep);
      expect(cur.bonus).toBeGreaterThanOrEqual(prev.bonus);
    }
  });

  it('微瑕① 起飞前画面可见时抬头标题让位，不叠字', () => {
    // 起飞前：抬头隐藏。
    expect(flightHeaderVisible('preflight', 0)).toBe(false);
    // 点火后淡出窗口内：抬头仍隐藏。
    expect(flightHeaderVisible('flying', 2.2)).toBe(false);
    // 淡出结束：抬头恢复。
    expect(flightHeaderVisible('flying', 3.2)).toBe(true);
  });

  it('微瑕② 起飞前提示落在箭体与部件徽章之间的空白带，不压箭体', () => {
    const H = 1920;
    const safeBottom = 40;
    const l = preflightLayout(H, safeBottom);
    // 提示文字整体位于箭体底座线之下。
    expect(l.hintY - l.hintHalfHeight).toBeGreaterThan(l.groundY);
    // 提示文字整体位于部件徽章顶边之上。
    expect(l.hintY + l.hintHalfHeight).toBeLessThan(l.badgeTop);
    // 箭体高度足够，火箭底座仍在地面线上。
    expect(l.rocketHeight).toBeGreaterThan(200);
    expect(l.badgeTop + 104).toBeLessThanOrEqual(H - safeBottom);
  });

  it('微瑕③ 燃料耗尽即熄火，且底部提示互斥（不再同时出现点火提示）', () => {
    // 尾焰：燃料耗尽必须归零。
    expect(flightFlame({ phase: 'flying', thrusting: true, coasting: true })).toBe(0);
    expect(flightFlame({ phase: 'flying', thrusting: true, coasting: false })).toBe(1);
    expect(flightFlame({ phase: 'preflight', thrusting: false, coasting: false })).toBe(0.12);
    // 提示：燃料耗尽时只保留一条，且不与过热倒计时并存。
    const out = flightBottomHints({ phase: 'flying', thrusting: true, coasting: true, overheatGrace: 3 });
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe('燃料耗尽 · 惯性滑行');
    expect(out.some((h) => h.text.includes('点火'))).toBe(false);
    expect(out.some((h) => h.text.includes('过热'))).toBe(false);
    // 正常飞行：点火提示 +（过热时）倒计时。
    const normal = flightBottomHints({ phase: 'flying', thrusting: false, coasting: false, overheatGrace: 0 });
    expect(normal.map((h) => h.text)).toEqual(['长按点火 · 松开降温']);
    const hot = flightBottomHints({ phase: 'flying', thrusting: true, coasting: false, overheatGrace: 2 });
    expect(hot.map((h) => h.text)).toEqual(['点火中 · 松手降温', '过热迫停倒计时']);
    // 非飞行阶段无底部提示。
    expect(flightBottomHints({ phase: 'settled', thrusting: false, coasting: false, overheatGrace: 0 })).toEqual([]);
  });

  it('微瑕④ 里程碑条游标永远不会压住右侧 KM 读数', () => {
    const W = 1080;
    const geo = milestoneRibbonGeometry(W);
    expect(geo.markerMaxRight).toBeLessThan(geo.kmTextMinLeft);
    expect(geo.barR - geo.barX).toBeGreaterThan(200);
  });

  it('微瑕⑤ 研发页科研图标与数值之间留出可见间距', () => {
    const textWidth = 108;
    const rightEdge = 1060;
    const iconX = scienceIconX(textWidth, rightEdge);
    // 文本左边缘 = rightEdge - textWidth；图标半径 12 → 可见间距 = 26 - 12 = 14px。
    const gap = rightEdge - textWidth - (iconX + 12);
    expect(gap).toBeGreaterThanOrEqual(12);
  });

  it('微瑕⑥ 底部浮条文案不再粗暴截断（两行完整显示）', () => {
    const long = '航天局资质晋升 Lv.10 进阶许可已下发请在控制中心确认后续排产计划';
    const out = formatToastText(long);
    expect(out.length).toBeGreaterThan(16);
    expect(out).not.toMatch(/^.{15}…$/);
    // 冒号后的说明仍会被去掉（去句子化保留）。
    expect(formatToastText('研发完成：主发动机推力提升')).toBe('研发完成');
  });

  it('顶栏已精简：不再重复绘制迷你进度条（里程碑进度只留在主屏里程碑条）', () => {
    const chrome = read('src/ui/Chrome.ts');
    const top = chrome.slice(chrome.indexOf('export function renderTopBar'), chrome.indexOf('export function tabLocks'));
    expect(top).not.toContain('ALTITUDE_MILESTONES');
    expect(top).not.toContain('下一里程碑进度条');
    // 顶栏仍然保留下一里程碑标题级信息。
    expect(top).toContain('下一里程碑');
  });
});
