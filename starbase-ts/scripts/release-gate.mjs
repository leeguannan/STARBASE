/**
 * 微信提审发布门禁（纯函数模块，供 build-wechat.mjs 与单元测试共用）。
 *
 * 判定依据：`src/config/economy.ts` 中 `TESTING_ECONOMY` 的 `enabled` 字面量。
 * 找不到该开关时按「开启」处理（fail-closed），宁可阻断也不让测试经济混上提审包。
 */
const SWITCH_RE = /TESTING_ECONOMY[\s\S]*?enabled:\s*(true|false)/;

/** 读取 `TESTING_ECONOMY.enabled`；无法解析时返回 true（保守判定）。 */
export function readTestingEconomyEnabled(economySource) {
  const m = SWITCH_RE.exec(String(economySource ?? ''));
  return m ? m[1] === 'true' : true;
}

/**
 * 发布门禁：`--release` 且测试经济仍开着 → 返回阻断文案；否则返回 null。
 * @param {string} economySource `src/config/economy.ts` 源码
 * @param {boolean} release 是否提审构建
 * @returns {string | null}
 */
export function releaseGateError(economySource, release) {
  if (!release) return null;
  if (!readTestingEconomyEnabled(economySource)) return null;
  return (
    '[build:wechat] 发布构建被阻断：src/config/economy.ts 中 TESTING_ECONOMY.enabled = true。\n' +
    '                 提审前必须改为 false（正式经济倍率见 NORMAL_ECONOMY），否则线上按 10 倍收入 / 0.1 倍成本运行。\n' +
    '                 确需调试请用不带 --release 的构建。'
  );
}
