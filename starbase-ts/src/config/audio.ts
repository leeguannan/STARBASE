/**
 * STARBASE V5.0 R1 —— 轻柔精密仪器音景的音量契约。
 *
 * 设计目标（来自 R1「轻柔精密仪器音景重混」）：
 * - 音效永远不盖过 BGM：基准音量 BASE_SFX_VOLUME = 0.28，落在 0.26–0.32 区间；
 * - 连点清脆不刺耳：UI / 金币 ≈ 0.20，手动发射 ≈ 0.33，回收 ≈ 0.34，
 *   后台自动发射 ≈ 0.14（相对基准衰减 50%）；
 * - 点火柔化为低频气流白噪（素材由 scripts/generate-audio.py 100% 自研合成）。
 *
 * 实际生效音量 = clamp(BASE_SFX_VOLUME × 事件增益, 0, 1)，
 * 由 WeChatPlatform / WebPlatform 两个后端在播放前真正写入 ctx.volume / audio.volume。
 */

/** SFX 基准音量（0.26–0.32 区间内）。 */
export const BASE_SFX_VOLUME = 0.28;

/** 逻辑音效事件。 */
export type SfxEvent = 'ui' | 'coin' | 'upgrade' | 'launchManual' | 'recover' | 'launchAuto' | 'alert';

/**
 * 事件增益倍率。与 BASE_SFX_VOLUME 相乘后得到实际音量：
 *   ui/coin        0.28 × 0.72 = 0.2016
 *   upgrade        0.28 × 0.74 = 0.2072
 *   launchManual   0.28 × 1.18 = 0.3304
 *   recover        0.28 × 1.20 = 0.3360
 *   launchAuto     0.28 × 0.50 = 0.1400
 *   alert          0.28 × 0.80 = 0.2240
 */
export const SFX_EVENT_GAIN: Record<SfxEvent, number> = {
  ui: 0.72,
  coin: 0.72,
  upgrade: 0.74,
  launchManual: 1.18,
  recover: 1.20,
  launchAuto: 0.50,
  alert: 0.80,
};

/** 升级连点音阶的级数（半音递增，共 5 个素材）。 */
export const UPGRADE_PITCH_STEPS = 5;

/** 连点节流窗口（毫秒）：窗口内只播一次升级音。 */
export const UPGRADE_PITCH_MIN_INTERVAL_MS = 70;

/** 升级音阶基频（Hz），第 n 级 = 基频 × 2^(n/12)。 */
export const UPGRADE_PITCH_BASE_HZ = 880;

/** 连点音阶素材名前缀（后端据此识别「连点音」并施加节流）。 */
export const UPGRADE_PITCH_PREFIX = 'sfx_upgrade_p';

/**
 * 取升级音阶素材名（不含扩展名）。
 * @param step 任意整数，按 UPGRADE_PITCH_STEPS 取模（负数安全）。
 */
export function upgradePitchFile(step: number): string {
  const n = UPGRADE_PITCH_STEPS;
  const i = ((Math.trunc(step) % n) + n) % n;
  return `${UPGRADE_PITCH_PREFIX}${i}`;
}

/** 判断素材是否属于升级连点音阶。 */
export function isUpgradePitchFile(file: string): boolean {
  return file.startsWith(UPGRADE_PITCH_PREFIX);
}

/** 把事件增益换算成实际音量（clamp 到 0–1）。 */
export function sfxVolume(gain: number): number {
  const g = Number.isFinite(gain) ? gain : 1;
  return Math.min(1, Math.max(0, BASE_SFX_VOLUME * g));
}

/**
 * 逻辑音效名 → 默认事件增益。
 * 连点音阶的 5 个素材与 sfx_upgrade 共用 upgrade 增益。
 */
export const SFX_FILE_GAIN: Record<string, number> = {
  sfx_click: SFX_EVENT_GAIN.ui,
  sfx_build: SFX_EVENT_GAIN.upgrade,
  sfx_upgrade: SFX_EVENT_GAIN.upgrade,
  sfx_cash: SFX_EVENT_GAIN.coin,
  sfx_contract: SFX_EVENT_GAIN.coin,
  sfx_ignition: SFX_EVENT_GAIN.launchManual,
  sfx_separation: SFX_EVENT_GAIN.launchAuto,
  sfx_landing: SFX_EVENT_GAIN.recover,
  sfx_error: SFX_EVENT_GAIN.alert,
  sfx_accident: SFX_EVENT_GAIN.alert,
};

for (let i = 0; i < UPGRADE_PITCH_STEPS; i++) {
  SFX_FILE_GAIN[upgradePitchFile(i)] = SFX_EVENT_GAIN.upgrade;
}

/** 查默认增益；未知素材返回 undefined（由调用方决定兜底）。 */
export function sfxGainFor(name: string): number | undefined {
  return SFX_FILE_GAIN[name];
}

/** 查默认增益；未知素材兜底为 ui 增益。 */
export function sfxEventGain(name: string): number {
  return SFX_FILE_GAIN[name] ?? SFX_EVENT_GAIN.ui;
}
