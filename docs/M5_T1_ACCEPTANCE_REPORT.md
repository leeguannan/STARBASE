# M5-T1 验收报告 — 微信小游戏全量能力与非强迫 IAA 变现接入

分支：`feat/m5-t1-wechat-monetization`（基于 `main` 的 PR #15 合并提交 `8116e53`）

## 交付范围

### 1. 配置与纯 C# 规则（netstandard2.1，零 UnityEngine）
- `Assets/_Project/Configs/pipeline.json`：新增 `monetization` 与 `overclock` 外置规则（4 点位 adUnitId、适龄标签、2x 倍率、900 秒时长、1800 秒叠加上限、15 分钟冷却等），无 Magic Number。
- `Assets/_Project/Scripts/Data/Configuration/MonetizationRules.cs`：`MonetizationConfig` / `OverclockConfig` / `RewardPlacements`（`offline_earnings_x2`、`facility_overclock_15m`、`flight_reward_x2`、`contract_refresh`）与严格 JSON 解析。
- `Assets/_Project/Scripts/Data/Configuration/PipelineRules.cs`、`ConfigLoader`：装配 monetization/overclock 规则。

### 2. Schema v6 与存档
- `SaveData.cs`：`CurrentSchemaVersion = 6`；新增 `MonetizationSaveData`（超频剩余秒数、震动开关默认 true、邀请来源、激励/分享累计统计）。
- `SaveMigrationPipeline.cs`：v5→v6 零赠礼迁移（超频剩余 0 秒、震动开启、空邀请来源），坏档仍原子拒绝。
- `SaveSerializer.cs`：v6 序列化/反序列化与边界校验。

### 3. 超频与结算翻倍（纯 C#）
- `Simulation/Pipeline/PipelineOrchestrator.cs`：显式 `Tick(dt)` 超频倒计时，实时乘到 VAB / Pad / Recovery 周期；`ActivateOverclockReward()` 900 秒叠加、1800 秒封顶；试飞与回收各至多一次自愿 2x 补差（基础奖励已安全入账）；`LastFlightBonusReceipt` 只读回执；`CreateShareRecord()` 结构化战报。
- `Simulation/Pipeline/MonetizationTypes.cs`：`FlightRewardBonusReceipt`、`ShareRecordData`、`ShareRecordFormatter`（query 键 `inviterRecordKm` / `tier` / `milestoneId`）。
- `Gameplay/SaveManager.cs`：统一 `RewardedAdCoordinator` 调度 4 点位；返基地/新飞行清理挂起 offer；异步云存档 Local-First 上传下载与时间戳防回滚；触觉开关与统计持久化。

### 4. 平台能力
- `Platform/RewardedAdResult.cs`：`Completed / Cancelled / LoadFailed / Busy / Unavailable`。
- `Platform/CloudSave.cs`：`ICloudSaveProvider` 异步契约与结果类型。
- `Platform/IPlatformService.cs`、`Platform/WeChatPlatformService.cs`、`Platform/EditorMockPlatformService.cs`：4 点位可配置 adUnitId 与 Unavailable 降级、全局在途防连点锁、`WX.ShareAppMessage`、`WX.OnShareAppMessage` 被动转发、`WX.GetLaunchOptionsSync` 冷启动归因、`VibrateShort`、云存档钩子。Editor mock 记录调用并支持脚本化结果，供测试断言。
- `Gameplay/RewardedAdCoordinator.cs`：单在途请求协调器与结构化结果分发。

### 5. 竖屏 HUD 与结算面板
- `Presentation/HUD/TelemetryHud.cs` + `TelemetryHud.Monetization.cs`：OVERCLOCK 状态条/倒计时、`OVERCLOCK 2x · OPTIONAL` 按钮、CADPA 12+ 适龄标识、VIBRATION 开关、广告降级 Toast；动态文本走 `FixedTextBuffer` + `SetCharArray`。
- 页签短标：`FLIGHT / CREW / CONTRACTS / RATING / ASSEMBLY / FACTORIES / ZONE VIEW / STATION`，在 1080 宽、8 等分（每格约 115 px）下避免省略号。
- `Presentation/HUD/ManualFlightOverlay.cs`、`PrecisionRecoveryOverlay.cs`：结算卡新增 `2x REWARD · WATCH AD · OPTIONAL` 与 `SHARE RECORD`，翻倍后刷新现金/科研显示；点火成功 Light、热分离绿区命中 Medium、精准回收 S 级 Heavy 震动（受开关控制）。
- `Presentation/SpaceportRuntime.cs`：绑定 HUD 与两块结算面板到 `SaveManager`。

### 6. 测试
- `Assets/_Project/Scripts/Tests/EditMode/MonetizationTests.cs`：4 点位 Completed/Cancelled/LoadFailed/Unavailable/Busy、并发在途锁、超频 15 分钟与 30 分钟封顶、三厂周期真实提速、试飞/回收 2x 单次防重放、分享 query 透传、冷启动 query 解析、震动开关、云存档本地优先降级、v5→v6 零赠礼迁移与坏档拒绝。
- `tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj` 及平台契约工程同步纳入新源码；`tools/ci/platform-contract/WeChatStubs.cs` 扩展 SDK 桩。

## 本地实跑结果

| 门禁 | 结果 |
| --- | --- |
| `python3 tools/ci/check_architecture.py` | PASS：6 个 asmdef、依赖方向 OK、84 个运行时 C# 文件、0 红线 |
| `bash tools/ci/test_platform_contracts.sh` | PASS：EditorMock 27 checks、WeChat 92 checks、YooAsset 86 checks |
| 纯 C# `dotnet test ... -c Release` | 235 通过 / 0 失败 / 0 跳过 |
| 真实团结引擎 2022.3.62t20 `-runTests -testPlatform EditMode` | 编译通过，235 通过 / 0 失败 / 0 跳过 |

## 未完成 / 待验证项（如实声明）

1. **真实 GUI Play Mode 点击回归未执行**：本次仅跑了团结引擎批处理 EditMode（编译 + 全部 235 项）。没有启动带图形界面的 Play Mode 手动或用真实 `GraphicRaycaster` 自动点击 OVERCLOCK 2x、结算 2x、SHARE RECORD，因此广告失败 Toast 的实际画面、成功倒计时视觉、Schema v6 自动存盘的 Play Mode 实证均待补。
2. **稳态 Batches < 50 未实测**：需要 Play Mode + Frame Debugger / Profiler 采样确认。
3. **1080×1920 实际渲染零截断未做像素级核验**：短标按宽度估算，需截图或 TMP 溢出检测确认；新 HUD 控件叠放位置未目视校验。
4. **YooAsset 配置包未重打**：`pipeline.json` 已更新，但未执行 Collector 重打/远程清单发布。
5. **微信真机未验证**：广告位真实拉取、分享回调、冷启动归因与震动仅在 SDK 形状桩 + Editor mock 中验证。
6. 本次环境未登录真实云存档服务，云存档仅验证 Local-First 降级路径。
