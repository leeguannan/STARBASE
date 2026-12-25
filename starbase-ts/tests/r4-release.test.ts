import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error —— 纯 JS 门禁模块（无类型声明），运行时由 node 直接加载。
import { readTestingEconomyEnabled, releaseGateError } from '../scripts/release-gate.mjs';

const ROOT = resolve(__dirname, '..');
const economySrc = readFileSync(resolve(ROOT, 'src/config/economy.ts'), 'utf8');

describe('R4 提审门禁：--release 构建必须阻断测试经济', () => {
  it('正式源码的 TESTING_ECONOMY.enabled 必须为 false（封版状态）', () => {
    expect(readTestingEconomyEnabled(economySrc)).toBe(false);
    expect(releaseGateError(economySrc, true)).toBeNull();
  });

  it('同一份源码在 enabled = true 时：--release 被硬拦截并给出明确文案', () => {
    const testingOn = economySrc.replace(/export const TESTING_ECONOMY[\s\S]*?enabled:\s*false/, (m) => m.replace('enabled: false', 'enabled: true'));
    expect(testingOn).not.toBe(economySrc);
    expect(readTestingEconomyEnabled(testingOn)).toBe(true);
    const msg = releaseGateError(testingOn, true);
    expect(typeof msg).toBe('string');
    expect(msg).toContain('发布构建被阻断');
    expect(msg).toContain('TESTING_ECONOMY.enabled = true');
    // 非提审构建不拦截（调试可用）。
    expect(releaseGateError(testingOn, false)).toBeNull();
  });

  it('无法解析开关时 fail-closed：按「测试经济开启」处理并阻断 release', () => {
    expect(readTestingEconomyEnabled('export const X = 1;')).toBe(true);
    expect(readTestingEconomyEnabled('')).toBe(true);
    expect(releaseGateError('', true)).toContain('发布构建被阻断');
  });

  it('build-wechat.mjs 真正调用了门禁模块（不是摆设）', () => {
    const buildSrc = readFileSync(resolve(ROOT, 'scripts/build-wechat.mjs'), 'utf8');
    expect(buildSrc).toContain("from './release-gate.mjs'");
    expect(buildSrc).toContain('releaseGateError(economySrc, release)');
    expect(buildSrc).toContain('process.exit(1)');
    expect(buildSrc).toContain('SB_ECONOMY=');
  });

  it('QA_ECONOMY 是独立常量，门禁只认 TESTING_ECONOMY 开关（不被 QA 快通道绕过）', () => {
    expect(economySrc).toContain('export const QA_ECONOMY');
    // 正则在 TESTING_ECONOMY 声明后第一次出现 enabled 时命中（即 TESTING_ECONOMY 自己）。
    expect(readTestingEconomyEnabled(economySrc)).toBe(false);
  });
});
