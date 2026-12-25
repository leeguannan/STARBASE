import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canFireHaptic, eventHapticCue, settingFeedback, HAPTIC_COOLDOWN_MS, HAPTIC_CUES,
  type SettingKey,
} from '../src/ui/feedback';

describe('V4 触觉白名单 + 冷却节流', () => {
  it('关闭震动时任何时刻都不触发', () => {
    for (const level of ['light', 'medium', 'heavy'] as const) {
      expect(canFireHaptic(false, -1e9, 1e9)).toBe(false);
      void level;
    }
  });

  it('同一瞬间只允许一次，220ms 冷却窗内禁止重复', () => {
    expect(HAPTIC_COOLDOWN_MS).toBe(220);
    let last = -1e9;
    const fired: number[] = [];
    const attempt = (now: number) => {
      if (canFireHaptic(true, last, now, HAPTIC_COOLDOWN_MS)) { last = now; fired.push(now); return true; }
      return false;
    };
    expect(attempt(1000)).toBe(true);
    expect(attempt(1000)).toBe(false);
    expect(attempt(1099)).toBe(false);
    expect(attempt(1219)).toBe(false);
    expect(attempt(1220)).toBe(true);
    expect(attempt(1300)).toBe(false);
    expect(fired).toEqual([1000, 1220]);
  });

  it('仅有四类物理高光事件映射到震动', () => {
    expect(eventHapticCue('launch', '探空一号离架', 0, 0)).toBe('light');
    expect(eventHapticCue('build', '制造厂建成', 0, 0)).toBe('medium');
    expect(eventHapticCue('upgrade', '解锁 T4 泰坦重型', 0, 0)).toBe('medium');
    expect(eventHapticCue('flight', '发射成功 +¥120', 1, 2)).toBe('medium');
    expect(eventHapticCue('accident', '发射失利', 0, 0)).toBe('heavy');
    expect(Object.values(HAPTIC_CUES)).toEqual(expect.arrayContaining(['light', 'medium', 'heavy']));
  });

  it('切页签、弹窗、设置、普通升级、倍率、详情、无效点击与普通事件严格零震动', () => {
    const silent: Array<[string, string, number, number]> = [
      ['upgrade', '制造厂 速度 Lv.3→4', 0, 0],
      ['upgrade', '子系统升级 发动机 Lv.1→2', 0, 0],
      ['tech', '科技研究完成', 0, 0],
      ['crew', '乘员招募', 0, 0],
      ['station', '轨道站模块升级', 0, 0],
      ['expedition', '远征完成', 0, 0],
      ['contract', '合同达成', 0, 0],
      ['achievement', '成就解锁', 0, 0],
      ['recovery', '回收完成', 0, 0],
      ['recovery_done', '翻新完成', 0, 0],
      ['recovery_queued', '回收排队', 0, 0],
      ['weather', '天气变化', 0, 0],
      ['event', '随机抉择', 0, 0],
      ['info', '手动整备加速 +26%', 0, 0],
      ['boost', '加速开启', 0, 0],
      ['chest', '宝箱领取', 0, 0],
      ['daily', '签到', 0, 0],
      ['offline', '离线收益', 0, 0],
      ['flight', '发射失败', 0, 0],
      ['flight', '发射成功 未跨过新里程碑', 2, 2],
    ];
    for (const [type, text, a, b] of silent) expect(eventHapticCue(type, text, a, b), `${type}:${text}`).toBeNull();
  });
});

describe('V4 设置开关反馈策略', () => {
  it('音效：关切→开只播一次确认音；开→关严格零发声', () => {
    expect(settingFeedback('sfx', true, false)).toEqual({ playSfx: false, vibrate: false });
    expect(settingFeedback('sfx', false, true)).toEqual({ playSfx: true, vibrate: false });
    expect(settingFeedback('sfx', true, true)).toEqual({ playSfx: false, vibrate: false });
    expect(settingFeedback('sfx', false, false)).toEqual({ playSfx: false, vibrate: false });
  });

  it('震动：关→开轻确认一次；开→关严格零震动', () => {
    expect(settingFeedback('haptics', true, false)).toEqual({ playSfx: false, vibrate: false });
    expect(settingFeedback('haptics', false, true)).toEqual({ playSfx: false, vibrate: true });
    expect(settingFeedback('haptics', false, false)).toEqual({ playSfx: false, vibrate: false });
  });

  it('背景音乐只切通道，不产生确认音或震动', () => {
    for (const prev of [true, false]) for (const next of [true, false]) {
      expect(settingFeedback('bgm', prev, next)).toEqual({ playSfx: false, vibrate: false });
    }
  });

  it('全组合穷举：所有 key×prev×next 共 12 种切换，反馈只在对应通道由关到开时出现', () => {
    const keys: SettingKey[] = ['bgm', 'sfx', 'haptics'];
    let confirmSfx = 0;
    let confirmVibrate = 0;
    for (const key of keys) for (const prev of [true, false]) for (const next of [true, false]) {
      const fb = settingFeedback(key, prev, next);
      if (fb.playSfx) confirmSfx += 1;
      if (fb.vibrate) confirmVibrate += 1;
      if (!next) expect(fb, `${key}→关`).toEqual({ playSfx: false, vibrate: false });
    }
    expect(confirmSfx).toBe(1);
    expect(confirmVibrate).toBe(1);
  });

  it('App.setSetting 先写状态再依据策略反馈，关闭路径不经过通用 invokeHit', () => {
    const app = readFileSync(join(__dirname, '..', 'src', 'ui', 'App.ts'), 'utf8');
    const setSetting = app.slice(app.indexOf('setSetting(key: keyof SettingsState'), app.indexOf('// ============================ 首页浮层'));
    expect(setSetting.indexOf('this.settings = { ...this.settings, [key]: v };')).toBeLessThan(setSetting.indexOf('const fb = settingFeedback(key, prev, v);'));
    expect(setSetting).toContain('if (fb.playSfx) this.audio.playSfx(SFX_FILES.click);');
    expect(setSetting).toContain('if (fb.vibrate)');
    expect(setSetting).not.toContain("this.sfx('click')");
    const invoke = app.slice(app.indexOf('private invokeHit('), app.indexOf('// ============================ 渲染'));
    expect(invoke).toContain("if (hit.kind === 'setting') {\n      hit.onClick?.();\n      return;\n    }");
    expect(invoke).not.toContain('haptic');
  });
});
