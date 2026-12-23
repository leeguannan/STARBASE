# 致架构师：路线 A · STARBASE V3.0 深度经营重构交付报告

> 交付日期：2026-12-23
> 分支：`feat/ts-canvas-minigame` · Pull Request：[STARBASE #22](https://github.com/leeguannan/STARBASE/pull/22)（未动旧 PR #21）
> 工程：[`starbase-ts/`](../starbase-ts/) · 旧 V2 的七 Pass 与 32 张证据保留为历史，本报告描述当前 V3.0

## 1. 截图与报告在哪里

**V3 的 44 张最终截图与机器报告已随 `feat/ts-canvas-minigame` 的 V3-Pass4 提交 `133e0c7` 入库，并推送 PR #22。**

| 项目 | 路径 / 地址 |
|---|---|
| V3 证据目录（仓库相对） | `docs/evidence-ts/` |
| GitHub 目录 | [docs/evidence-ts](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts) |
| 原始 URL 前缀 | `https://raw.githubusercontent.com/leeguannan/STARBASE/feat/ts-canvas-minigame/docs/evidence-ts/` |
| **V3 截图** | `v3-390-01-boot-tutorial.png` … `v3-390-26-home-after-reload-persisted.png`（含 13a/13b），共 **28 张 1170×2532**；`v3-360-01-boot-tutorial-narrow.png` … `v3-360-16-settings-narrow.png`，共 **16 张 1080×1920** |
| **V3 机器报告** | [`docs/evidence-ts/e2e-report-v3.json`](evidence-ts/e2e-report-v3.json)：44 项断言、44 张尺寸/字节/SHA-256、结算 metrics、0 runtime errors |
| V2 历史证据 | `01-boot-tutorial.png` … `32-prestige-new-era-orbit.png` + `e2e-report.json`，首次入库 `cec2e38`；不被 V3 覆盖 |
| 逐图索引与验收矩阵 | [TS_REBUILD_AUDIT.md](TS_REBUILD_AUDIT.md) §8–9 |

## 2. 与 V2 相比改了什么

| 维度 | V2（历史） | V3.0（当前） |
|---|---|---|
| 发射 | 点火即时成功/发钱 | 点火前实扣、4.5–7s 在飞遥测 0 收入/进度、终局按透明 Reliability 成败结算 |
| 失败后果 | 基本无风险 | 0 收入、押金不退、违约金/保险赔75%免违约、可支配声誉、黑匣子科研、25–60s 检修三路恢复 |
| 经营策略 | 无 | 四天气、三规程、五档风险、保险、14 二选一事件、24 成就永久微幅加成 |
| 顶栏挂机 | 估算主动发射 | 只显示真实轨道站被动速率；离线只算站被动×效率，并结算在飞任务 |
| 成长 | 设施/子系统/站较低上限，逐级升级 | 设施 **100**、火箭子系统 **50**、站 **60**；每 10 级里程碑强反馈；三屏 ×1/×5/×10/MAX 原子批量 |
| 离线 | 基础 8h、宣传至 24h | 基础 4h → 科技 8h → 12h → 16h，动态显示当前/上限 |
| 经济验证 | 连续主动 bot 40.02h 全内容 | 正式 dailySessionBot 每日 4 次 ×4 分钟、每次间隔 6h；主线第 21 运营日；3 种子+测试经济+严格断言 |
| 界面 | 机库/任务三子页/轨道/补给 | 新增「经营管理」第四子页；首页在飞/检修 CTA；重做窄屏顶栏、离线、负净现金账务 |
| 音频 | 3 槽，旧式 stop/play，重复生命周期 | iOS 静音键覆写、打断恢复、单点 hide/show、4 槽 seek(0)+play；新增事故/错误 SFX |
| 证据 | 390×844 32 张、73 断言 | 390×844 + 360×640 **44 张、44 断言**；两轮 OCR/目视/修复/重拍 |

完整机制、公式与代码位置见 [审计 §3–§5](TS_REBUILD_AUDIT.md)。V3 五个提交边界：Pass1 `3756ec8` 经济内核；Pass2 `ca3b278` 界面；Pass3 `5758024` 音频/场景；Pass4 `133e0c7` 双视口 E2E/证据；Pass5 本次文档提交并推送 PR。

## 3. 推荐先看的 V3 截图

| 关注点 | 文件（位于 `docs/evidence-ts/`） | 看点 |
|---|---|---|
| 首页完整 HUD | [v3-390-02-home-full-hud-clear.png](evidence-ts/v3-390-02-home-full-hud-clear.png) | 主场景、天气/可靠度/风控、瓶颈、主 CTA、三快捷卡、双挑战均首屏可读 |
| 经营管理 | [v3-390-07-management-event-choice.png](evidence-ts/v3-390-07-management-event-choice.png)、[v3-390-09-management-strict-risk2-insured.png](evidence-ts/v3-390-09-management-strict-risk2-insured.png) | 二选一事件、严苛整备+风险Ⅱ+投保、可靠度构成 |
| 成功三段式结算 | [v3-390-10-flight-telemetry-active.png](evidence-ts/v3-390-10-flight-telemetry-active.png)、[v3-390-11-flight-success-settlement.png](evidence-ts/v3-390-11-flight-success-settlement.png) | 在飞未发钱；终局才收入/声誉/科研 |
| 失败与保险 | [v3-390-12-flight-failure-insured-settlement.png](evidence-ts/v3-390-12-flight-failure-insured-settlement.png) | 失败原因、赔11/免违约金/押金没收/黑匣子、`净现金 -¥5` |
| 检修三路 | [v3-390-13-home-maintenance-active.png](evidence-ts/v3-390-13-home-maintenance-active.png)、[13a](evidence-ts/v3-390-13a-home-after-cash-rush.png)、[13b](evidence-ts/v3-390-13b-home-after-incentive-clear.png) | 剩余秒数、资金抢修实扣13即复工、激励0成本清理 |
| 100/50/60 与批量 | [v3-390-17-facilities-batch-max-level100.png](evidence-ts/v3-390-17-facilities-batch-max-level100.png)、[v3-390-20-rockets-subsystem-max50.png](evidence-ts/v3-390-20-rockets-subsystem-max50.png)、[v3-390-22-orbit-station-max60.png](evidence-ts/v3-390-22-orbit-station-max60.png) | MAX 到真实上限与单次扣款 |
| 高阶场景 | [v3-390-19-home-high-level-scene.png](evidence-ts/v3-390-19-home-high-level-scene.png) | 工厂/转运/VAB/ASDS Lv100、T4 徽标分隔、无叠字 |
| 跨代皮肤持久化 | [v3-390-24-orbit-skin-aurora.png](evidence-ts/v3-390-24-orbit-skin-aurora.png)、[v3-390-25-home-skin-aurora.png](evidence-ts/v3-390-25-home-skin-aurora.png)、[v3-390-26-home-after-reload-persisted.png](evidence-ts/v3-390-26-home-after-reload-persisted.png) | 轨道站切极光、主页生效、reload 后仍在 |
| 360×640 窄屏 | [v3-360-02-home-scroll-hint.png](evidence-ts/v3-360-02-home-scroll-hint.png)、[v3-360-13-supplies-narrow.png](evidence-ts/v3-360-13-supplies-narrow.png)、[v3-360-14-home-storm-first-screen.png](evidence-ts/v3-360-14-home-storm-first-screen.png) | 上滑提示与滚动命中、大数货币速率不叠、离线上限动态、雷暴 |

## 4. 验证结论

- **单测/构建**：`npm run check` EXIT 0。`tsc --noEmit` 0 错误；Vitest **8 文件 / 89 tests PASS**；Web `app.js` 606,166 bytes；微信 `game.js` 388,473 bytes、14 文件总计 **992,540 bytes（969.3 KB）**；微信审计 **48/48 PASS**。
- **E2E**：`npm run e2e:v3` → `PASS · 44/44 checks · 44 screenshots`，0 `pageerror`/`console.error`/HTTP≥400/requestfailed。所有交互真实坐标点击；失败赔率用 seed 夹具只控制采样，不跳过点火/飞行/结算/扣款；批量与皮肤用 QA 资源夹具加速到后期，关键按钮均真实命中。
- **结算实测**：成功 T1 毛收入 13,630、净 +13,614；失败 T1 保险赔 11、违约金 0、押金没收、黑匣子 +3、检修35s；抢修扣13；激励清理现金变化0。报告 `metrics` 可审计。
- **经济**：正式经济主线全部完成于**第21运营日**（21–45日窗口）；31日496主动分钟，T8在325.4主动分钟，3,681/3,827成功，219事件，期末设施5/21轨满100其余59–100、子系统24/24满50、站最高57、科技20、专家12；3固定种子均第21日通关。测试经济 T8 10.2分钟、全科技10.2、五远征19.5；120分钟模拟末设施21/21满、子系统24/24满、站60。
- **视觉**：V3 Round1/2 逐图 OCR + 关键裁切放大；终轮无 `¥¥`、无省略、无 `undefined/NaN/null`；修复 Lv101、T4标签相撞、叠字、360顶栏重叠、旧离线上限文案、负净现金显示「免费」等。最终视觉 **P0=P1=P2=0**。

## 5. 请留意的偏差与边界

1. **节奏标定偏差**：正式经济 D1 T2、D3 T3、Stage4 于 D1 已达成；但 ASDS/T4/核心舱实测在运营日9–10，比原始 D4–7 目标晚2–3日。主线仍在21–45日窗口，无死锁/断崖/NaN；已在 README、审计 §3.4 与验收 #13 如实标注，不伪称精确达标。
2. **微信真机**：验证为官方配置、双目录字节一致、静态扫描、`wx.*` 沙箱（启动/帧/BGM/打断/四槽池/单生命周期/分级触感关闭增量0）。未在微信开发者工具或真机预览；需在有 AppID 权限的客户端导入 `starbase-ts/dist-wechat/` 验证实际设备首屏、后台恢复与音频输出。
3. **默认测试经济**：`TESTING_ECONOMY.enabled=true` ×10/÷10 便于评审后期；正式经济为 `false` 或 `NORMAL_ECONOMY`，同一核心与 bot，仅倍率不同。测试经济末的万亿现金是 QA 夹具，不是正式平衡。
4. **旧证据**：V2 32 张与旧报告仍保留以追溯七 Pass；当前验收以 V3 44 张、`e2e-report-v3.json`、89 单测、48 微信审计为准。

## 6. 交付物路径总表

| 交付物 | 仓库相对路径 | GitHub |
|---|---|---|
| 源码/测试/构建 | `starbase-ts/` | [目录](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/starbase-ts) |
| 运行与经济说明 | [`starbase-ts/README.md`](../starbase-ts/README.md) | [查看](https://github.com/leeguannan/STARBASE/blob/feat/ts-canvas-minigame/starbase-ts/README.md) |
| V3 审计/验收/44图索引 | [`docs/TS_REBUILD_AUDIT.md`](TS_REBUILD_AUDIT.md) | [查看](https://github.com/leeguannan/STARBASE/blob/feat/ts-canvas-minigame/docs/TS_REBUILD_AUDIT.md) |
| 本报告 | [`docs/ARCHITECT_REPORT_TS.md`](ARCHITECT_REPORT_TS.md) | [查看](https://github.com/leeguannan/STARBASE/blob/feat/ts-canvas-minigame/docs/ARCHITECT_REPORT_TS.md) |
| V3 44 张证据 | `docs/evidence-ts/v3-*.png` | [目录](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts) |
| V3 E2E 报告 | [`docs/evidence-ts/e2e-report-v3.json`](evidence-ts/e2e-report-v3.json) | [查看](https://github.com/leeguannan/STARBASE/blob/feat/ts-canvas-minigame/docs/evidence-ts/e2e-report-v3.json) |
| 微信小游戏包 | `starbase-ts/dist-wechat/` | [目录](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/starbase-ts/dist-wechat) |
