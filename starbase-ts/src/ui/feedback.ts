import type { HapticLevel } from '../platform/IPlatform';

/** 设置项切换的反馈策略：只由 setSetting 调用，保证关→开最多一次确认、开→关严格为零。 */
export type SettingKey = 'bgm' | 'sfx' | 'haptics' | 'ftue';
export interface SettingFeedback {
  /** 是否播放一次确认音效。 */
  playSfx: boolean;
  /** 是否执行一次确认震动（轻）。 */
  vibrate: boolean;
}

export function settingFeedback(key: SettingKey, prev: boolean, next: boolean): SettingFeedback {
  if (prev === next) return { playSfx: false, vibrate: false };
  if (key === 'sfx') return { playSfx: next, vibrate: false };
  if (key === 'haptics') return { playSfx: false, vibrate: next };
  if (key === 'ftue') return { playSfx: next, vibrate: false };
  return { playSfx: false, vibrate: false };
}

/** 物理高光震动白名单：其它一切交互（页签、弹窗、开关、普通升级、无效点击）均不在表内。 */
export const HAPTIC_CUES = {
  ignition: 'light',
  build: 'medium',
  unlockRocket: 'medium',
  flightMilestone: 'medium',
  perfectStage: 'medium',
  landingSafe: 'medium',
  launchFail: 'heavy',
  landingRud: 'heavy',
} as const;
export type HapticCue = keyof typeof HAPTIC_CUES;

export const HAPTIC_COOLDOWN_MS = 220;

/** 白名单 + 全局 220ms 冷却：开着的震动设置也要过冷却窗。 */
export function canFireHaptic(enabled: boolean, lastAt: number, now: number, cooldownMs: number = HAPTIC_COOLDOWN_MS): boolean {
  if (!enabled) return false;
  return now - lastAt >= cooldownMs;
}

/** 把模拟器事件映射到白名单瞬间；返回 null 表示该事件绝不震动。 */
export function eventHapticCue(
  type: string,
  text: string,
  prevAltBucket: number,
  nextAltBucket: number,
): HapticLevel | null {
  if (type === 'launch') return HAPTIC_CUES.ignition;
  if (type === 'build') return HAPTIC_CUES.build;
  if (type === 'upgrade' && text.includes('解锁')) return HAPTIC_CUES.unlockRocket;
  if (type === 'flight') {
    if (!text.includes('成功')) return null;
    return nextAltBucket > prevAltBucket ? HAPTIC_CUES.flightMilestone : null;
  }
  if (type === 'accident') return HAPTIC_CUES.launchFail;
  return null;
}
