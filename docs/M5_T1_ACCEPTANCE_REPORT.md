# M5-T1 验收报告 — 微信小游戏全量能力与非强迫 IAA 变现接入

分支：`feat/m5-t1-wechat-monetization`（基于 `main` 的 PR #15 合并提交 `8116e53`）

状态：实现、纯 C# / 平台契约 / Python 架构守卫、真实团结引擎 EditMode 与 Play Mode 图形链路验证均已完成。

## 交付范围

### 1. 配置与纯 C# 规则（netstandard2.1，零 UnityEngine）
- `Assets/_Project/Configs/pipeline.json`：外置 `monetization`（4 点位 `adUnitIds`、2x 倍率、合同刷新失败降级 30 秒、邀请归因长度、分享标题、适龄标签）及内嵌 `overclock`（`durationSec=900`、`stackCapSec=1800`、`speedMultiplier=2`）。平衡数值不写死在代码。
- `Assets/_Project/Scripts/Data/Configuration/MonetizationRules.cs`：`MonetizationConfig` / `OverclockConfig` / 奖励点位定义与严格 JSON 解析。
- `Assets/_Project/Scripts/Data/Configuration/PipelineRules.cs`、`ConfigLoader.cs`：装配 monetization / overclock 规则。

### 2. Schema v6 与存档
- `Assets/_Project/Scripts/Data/Persistence/SaveData.cs`：`CurrentSchemaVersion = 6`；`MonetizationSaveData` 保存超频剩余秒数、用户震动开关（默认 true）、邀请来源、累计激励与分享统计。
- `Assets/_Project/Scripts/Data/Persistence/SaveMigrationPipeline.cs`：v5→v6 零赠礼迁移（超频 0 秒、震动开启、空邀请来源），坏档原子拒绝。
- `Assets/_Project/Scripts/Data/Persistence/SaveSerializer.cs`：v6 序列化/反序列化、长度与数值边界校验。

### 3. 超频与结算翻倍（纯 C#）
- `Assets/_Project/Scripts/Simulation/Pipeline/PipelineOrchestrator.cs`：显式 `Tick(dt)` 超频倒计时，2x 实时作用于 VAB / Pad / Recovery 周期；`ActivateOverclockReward()` 叠加 900 秒、1800 秒封顶；手动飞行与精准回收各至多一次自愿 2x 补差，基础奖励先入账；返基地或新开飞行清理挂起 offer；`CreateShareRecord()` 输出结构化战报。
- `Assets/_Project/Scripts/Simulation/Pipeline/MonetizationTypes.cs`：`FlightRewardBonusReceipt`（BonusCash/BonusScience 为本次补差，TotalCash/TotalScience 为领取后钱包总额）、`ShareRecordData`、`ShareRecordFormatter`（`inviterRecordKm` / `tier` / `milestoneId`）。
- `Assets/_Project/Scripts/Gameplay/SaveManager.cs`：统一 `RewardedAdCoordinator` 调度 4 点位；离线翻倍、设施超频、试飞/回收翻倍、商业合同刷新；异步云存档 Local-First 上传下载与时间戳防回滚；震动开关与统计持久化。

### 4. 平台能力
- `Assets/_Project/Scripts/Platform/RewardedAdResult.cs`：`Completed / Cancelled / LoadFailed / Busy / Unavailable`。
- `Assets/_Project/Scripts/Platform/CloudSave.cs`：`ICloudSaveProvider` 异步契约与结果类型。
- `Assets/_Project/Scripts/Platform/IPlatformService.cs`、`WeChatPlatformService.cs`、`EditorMockPlatformService.cs`：4 点位可配置 adUnitId，空配置或编辑器/气隙环境返回 `Unavailable` 不抛异常；全局单在途锁；`WX.ShareAppMessage`、主动/被动转发 `WX.OnShareAppMessage`、冷启动 `WX.GetLaunchOptionsSync -> LaunchAttribution`；`VibrateShort`；云存档钩子。Editor mock 完整记录调用并支持脚本化广告结果。
- `Assets/_Project/Scripts/Gameplay/RewardedAdCoordinator.cs`：统一防连点门禁与结果分发；非 Completed 不发奖、不吞基础收益。

### 5. 竖屏 HUD、结算面板与触觉
- `Assets/_Project/Scripts/Presentation/HUD/TelemetryHud.cs` + `TelemetryHud.Monetization.cs`：顶部 `MonetizationStrip` 承载 `CADPA 12+ // AGES 12 AND UP`、实时超频状态/倒计时、`OVERCLOCK 15M 2x · WATCH AD (OPTIONAL)` 与 `VIBRATION: ON/OFF`；广告降级 Toast 位于抽屉上方不拦截输入；动态文本走 `FixedTextBuffer` + TMP `SetCharArray`。
- 抽屉恢复两行四列共 8 个可点页签：`FLIGHT / CREW / CONTRACTS / STATION` 与 `RATING / ASSEMBLY / FACTORIES / FLIGHT ZONE`，30px 短标、无省略号；`FLIGHT ZONE` 为视图切换，其余 6 个页签切页，`STATION` 映射至第 6 页。
- `Assets/_Project/Scripts/Presentation/HUD/ManualFlightOverlay.cs`、`PrecisionRecoveryOverlay.cs`：结算卡提供自愿 `2x REWARD · WATCH AD · OPTIONAL` 与 `SHARE RECORD`，领取后刷新现金/科研为含奖励总额；点火升空 Light、热分离绿区命中 Medium、精准回收 S 级 Heavy 震动受用户开关控制。
- `Assets/_Project/Scripts/Presentation/SpaceportRuntime.cs`：绑定 HUD 与两块结算面板到 `SaveManager`。
- `Assets/_Project/Resources/Fonts/StarbaseTelemetry.asset`：保存运行时补齐的 TMP 字形图集。

### 6. 自动化与证据
- `Assets/_Project/Scripts/Tests/EditMode/MonetizationTests.cs`：4 点位各自成功/取消/加载失败/Unavailable/并发 Busy、离线翻倍、合同刷新成功轮换与失败保留、超频倒计时与 30 分钟封顶、三厂周期真实提速与同口径发射数量提升、试飞/回收 2x 单次防重放、分享 query 透传与冷启动解析、震动开关、云存档本地优先降级、v5→v6 零赠礼迁移与坏档拒绝。
- `Assets/_Project/Scripts/Editor/StarbaseMonetizationProbe.cs`：可重复的团结引擎 Play Mode 实机探针（菜单 `STARBASE/M5-T1 Validation/WeChat IAA, Share, Haptics, Layout (GUI)`），使用运行时真实 `EventSystem` / `GraphicRaycaster` / `Button.onClick`、`ProfilerRecorder` 与 `ScreenCapture.CaptureScreenshot`。
- `docs/evidence/`：真实运行时输出的 5 张 2160×3840 截图（超频加载失败 Toast、超频激活倒计时、双行页签、手动试飞结算、精准回收结算）。
- `tools/ci/platform-contract/WeChatStubs.cs` 与三份 csproj 同步纳入新源码/桩。

## 本地实跑结果

| 门禁 | 结果 |
| --- | --- |
| `python3 tools/ci/check_architecture.py` | PASS：6 个 asmdef、依赖方向 OK、84 个运行时 C# 文件、0 红线 |
| `python3 -m unittest discover -s tools/ci -p 'test_*.py' -v` | PASS：9 项 |
| `bash tools/ci/test_platform_contracts.sh` | PASS：EditorMock 27 checks、WeChat 92 checks、YooAsset 86 checks |
| 纯 C# `dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release` | 235 通过 / 0 失败 / 0 跳过 |
| 真实团结引擎 2022.3.62t20 `-runTests -testPlatform EditMode` | 退出码 0，235 通过 / 0 失败 / 0 跳过 |
| 真实团结引擎 2022.3.62t20 批处理 Play Mode 探针 | 退出码 0，`PASS rayHits=27 previewMappedClicks=15 rayMisses=0 sdkRewardedRequests=5 mockShareCalls=2 platformHaptics=12 claims=2 shares=2` |

### Play Mode 实测证据摘要
- 布局：Canvas 1080×1920；`MonetizationStrip y=1291.8..1479.8` 与里程碑、抽屉 deck `y=42..958` 零重叠；8/8 页签 TMP `isTextTruncated=false`，逐个真实射线点击命中并切到预期页。
- 触觉：真实点击 OFF → 文案 `VIBRATION: OFF`，平台调用 0 且后续震动被门控；点击 ON 后点火/热分离命中/S 着陆调用 `VibrateShort`，最终平台记录 12 次。
- 超频：`LoadFailed` 显示 `OVERCLOCK VIDEO UNAVAILABLE · FACTORIES NORMAL`，未激活、剩余 0、按钮仍可点；`Cancelled` 显示 `OVERCLOCK CANCELLED · NO EFFECT · PLAY ON` 且不扣收益；`Completed` 才激活 900.00 秒、倍率 2、HUD `OVERCLOCK x2 15:00 · STACK +15M`；实时倒计时 1.501 秒实际掉 1.501 秒；SDK 请求 5 次 = 超频 3 + 试飞 Completed 1 + 回收 Completed 1，完播发奖 3 次。
- 手动试飞：真实点击底部 FLIGHT，按配置绿区输入完成点火/MaxQ/热分离，S 级 396 km；基础 `$12,600 + 18 RP`，点击 `2x REWARD` 后补差 `$12,600 + 18 RP`，回执 TotalCash 等于钱包总额；再次领取被拦截且发奖/请求增量为 0；分享 query `inviterRecordKm=396&tier=2&milestoneId=ms_stratosphere`。
- 精准回收：真实点击 `LAUNCH RECOVERY`，S 级触地；基础 `$4,320 + 15 RP`，2x 补差 `$4,320 + 15 RP`，二次点击 `interactable=False` 且平台/发奖零增量；分享 query 同样带纪录、档位与里程碑，`mockShareCalls=2`。
- 自动存档：Play Mode 中 PlayerPrefs 实际序列化为 Schema v6；超频激活期间自动存盘 `remaining=896.46s, haptics=true, rewarded=1, declines=1, shares=0, inviter='', saveError=none`；收尾 `saves=51, remaining=841.03s, haptics=true, rewardedCompleted=3, declined=1, shares=2, inviter='', saveError=none`。
- 渲染批次：Unity Profiler `Batches` 计数器稳态基础面板 2054 次采样峰值 25；超频激活＋倒计时稳态 1753 次采样峰值 25，均 `< 50`。
- 截图已目视复核：双行页签无省略号且可点；适龄标识、超频 READY/激活状态、震动开关可见；手动/回收结算显示 `2x BONUS CLAIMED`、`SHARE RECORD`、翻倍后的 `$25.20K/+36.0 RP` 与 `$8.64K/+30.0 RP`；加载失败、取消 Toast 为非阻塞底部浮条。

### 探针的批处理宿主说明
- 团结引擎批处理 GameView 的宿主裁剪为 `Screen=642×1146`，但 `Handles.GetMainGameViewSize()`、Canvas 与截图均为真实 1080×1920、布局缩放保持 1。探针所有点击均调用真实 `EventSystem.RaycastAll`（GraphicRaycaster）再执行 `PointerEventData` 点击。
- 对中心落在 642×1146 宿主裁剪内的控件直接以真实坐标命中；落在裁剪外的控件仅在派发该次指针的同步帧临时平移 Canvas 根节点 `canvas.transform.position`，使控件自身中心进入宿主视口后由真实 GraphicRaycaster 命中，并在 `finally` 恢复原点与强制刷新 Canvas；缩放与相对布局保持 1:1，不改动按钮回调，也不直接调用 `onClick.Invoke`。15 次映射点击与 12 次原生坐标点击均无 miss。

### YooAsset 配置包
- `PrepareEditorPackage`（`EditorSimulateBuildInvoker`）成功，日志 `[STARBASE-YOO] Editor package ready root=.../Bundles/MiniGame/Spaceport/Simulate`。
- `BuildPlayerPackage` 以 `BuildTarget.WeixinMiniGame`、Uncompressed 重新构建，日志 `[STARBASE-YOO] Player package ready source=.../Bundles/MiniGame/MiniGame/Spaceport/v1 destination=.../Assets/StreamingAssets/yoo/Spaceport`；产物为 `c58e4f4feccb30ac5df48a3248b62824.bundle`（29,456 bytes）及 `Spaceport_v1.bytes/hash/report/version`，均为被 `.gitignore` 忽略的本地生成物。该批处理进程写完产物后未自行退出，确认日志 ready 与文件时间戳后由任务管理器终止，不影响已落盘 bundle。

## 仍需真机环境验证的外部项（非本次代码缺陷）
1. **微信真机能力**：当前 `pipeline.json` 的 4 个 `adUnitId` 为空字符串，按设计微信端返回 `Unavailable` 并提示，不崩溃；正式发布前需填运营分配的真实广告位 ID，并在微信开发者工具/真机验证真实广告拉取、完播回调、分享回调、冷启动 query 与震动。本次以官方 SDK 形状桩（92 checks）和 Editor mock 自动化覆盖。
2. **真实云存档服务**：未配置生产云函数/存储凭据；已验证 Local-First 本地即存、未接入时静默降级、异步异常与旧时间戳不回滚，真实网络上传下载待接入云环境联调。
3. **完整微信小游戏转换包**：本次重打了 YooAsset 配置 bundle，但未执行微信开发者工具转换与真机扫码发布；`WeChatPlatformService` 的真实 SDK 分支需在该步骤联调。
