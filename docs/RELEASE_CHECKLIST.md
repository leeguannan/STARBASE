# STARBASE 微信小游戏 · 发版清单（V4.2 终极封版）

正式提审前**只需改 2 处配置**，其余代码无需改动。

## 1. 关闭测试经济倍率

文件：`starbase-ts/src/config/economy.ts`

```ts
export const TESTING_ECONOMY: TestingEconomyConfig = {
  enabled: true,      // ← 改为 false
  incomeMultiplier: 10,
  costMultiplier: 0.1,
};
```

改为 `enabled: false` 后，游戏走 `NORMAL_ECONOMY`（收入 ×0.4、成本 ×1）的完整长线平衡曲线，
界面与存档均不出现任何测试倍率提示。

## 2. 填入微信激励视频广告位 ID

文件：`starbase-ts/src/config/ads.ts`

```ts
export const WECHAT_AD_UNIT_IDS: Record<RewardedAdSlot, string> = {
  offline_double: '',   // ← 填入微信公众平台「激励视频广告位」真实 adUnitId
  boost: '',            // ← 同上
};
```

- 留空字符串 = 开发/验收期：不拉起广告，直接判奖放行，不阻塞体验（当前仓库状态）。
- 填入真实 ID 后，`WeChatPlatform.showRewardedAd()` 走标准 `wx.createRewardedVideoAd({ adUnitId })`
  流程：拉取 → 展示（展示前暂停 BGM）→ `onClose(res.isEnded)` 严谨判奖 → 恢复 BGM →
  防连点锁 → 加载失败友好提示；未看完广告不发奖。

## 3. 构建与校验

```bash
cd starbase-ts
npm run typecheck                                  # 0 错
npx vitest run                                    # 100% 全绿
npm run build:wechat                              # 产出 dist-wechat/
node scripts/audit-wechat-build.mjs               # 100% PASS（含「测试经济」零泄露检查）
npm run build:web && node scripts/e2e-v4-evidence.mjs   # 重拍 docs/evidence-ts-v4/ 证据图
```

产物同步目录：`/tmp/starbase-wechat-export/minigame/`（审计脚本校验两者逐字节一致）。

## 4. 真机验收清单（提交前逐条目检）

| 证据图 | 验收点 |
| --- | --- |
| `11-missions-contracts.png` | 合同页无多余 `↓` 箭头；「发射推进」按钮可点击并跳回星港主屏 |
| `14-missions-achievements.png` | 每张成就卡都有 ≤10 字极简条件 + 实时进度 + 4px 进度条 |
| `15-orbit-station.png` | 顶部 2D 蓝图地球/舱段视窗完整；卡片 `+¥700/分` 不压底边；无多余 `↓` |
| `18-supplies-offline.png` / `35-narrow360-supplies.png` | 每小时离线收益与结算 1 小时入账一致；无叠字；胶囊不出框；无多余 `↓` |
| `20-supplies-boost.png` | 无「测试经济」胶囊；无多余 `↓` |
| `22-mg-flight-fuel-ring.png` | 绿区/金区/末端红线位于燃料环末段，末端加速脉动 |
| `23-mg-flight-perfect-separation.png` | 抛级演出干净利落，PERFECT ×2.0! 演出完整 |
| `24a-mg-flight-rud-fireball.png` | 燃料烧穿 RUD 烟花解体 + 保底科研点 |

## 5. 当前版本基线

- 分支：`feat/ts-canvas-minigame`
- 基线提交：`c472886`（V4.1 涂装）
- 本次封版：V4.2 终极封版修复（8 项 P0/P1 全清零）
