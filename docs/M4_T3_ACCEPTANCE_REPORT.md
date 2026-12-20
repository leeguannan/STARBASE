# M4-T3 — 轨道空间站、航天员驻留与离线科研产出验收报告

日期：2026-12-20　分支：`feat/m4-t3-orbital-station`　基线：`19f0418`

## 1. 结论

M4-T3 已形成可运行、可存档、可操作、可复现验证的完整交付：外置四舱段规则与原子启动扣费、真实成功入轨驱动的硬件交付、单施工槽与核心舱前置、唯一事件 `OnStationModuleCompleted`、已招募科学家的互斥驻留与容量限制、实时科研/声望产出、科学家与模块加成的单次叠算、O(1) 三资源离线报价及联合原子领取、Schema v4→v5 零赠礼迁移、严格损坏存档拒绝、预热池化 `OrbitalStationView`、STATION HUD 页面、三资源离线弹窗和真实 GraphicRaycaster 点击闭环全部落地。

最终门禁：纯 C# Release **221/221**；团结 EditMode **221/221**；真实 GUI 探针 **exit 0**，稳态 Batches 峰值 **36 < 50**，射线未命中 **0**；架构守卫、Python 守卫、三平台契约桩及 YooAsset 编辑器资源重建通过。

## 2. 外置数值（`Assets/_Project/Configs/pipeline.json` → `orbitalStation`）

解锁里程碑 `ms_leo`；轨道交付最低高度 `100.0 km`；驻留总上限 4，其中核心舱 2 席、对接环 2 席；每名驻留科学家使站科研 `+15%`，科学家总加成封顶 `30%`。建造按实时 `buildTimeSec` 推进，成功入轨硬件交付与施工时间同时满足才完成。

| 舱段 | 现金启动费 | 科研启动费 | 成功入轨交付 | 建造时间 | 基础科研/分 | 基础声望/分 | 科研放大 | 声望放大 | 驻留席 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| CoreModule | $30,000 | 60 | 3 | 30 s | 0.30 | 0.05 | 0% | 0% | 2 |
| SolarArray | $18,000 | 45 | 4 | 40 s | 0 | 0 | 25% | 0% | 0 |
| ScienceLab | $48,000 | 100 | 6 | 60 s | 0.60 | 0.10 | 50% | 20% | 0 |
| DockingPort | $24,000 | 70 | 5 | 45 s | 0 | 0.05 | 0% | 25% | 2 |

四舱全部在线时：基础科研 `0.90/min`、基础声望 `0.20/min`；模块科研放大 `+75%`、声望放大 `+45%`；一名驻留科学家再 `+15%` 科研。最终站速率 `SCI +1.710 RP/MIN`、`REP +0.290 REP/MIN`，与 HUD、实时入账和离线计算同源。现金、科研、交付次数、时间、容量及倍率均在配置中，不在运行时代码散落魔数。

## 3. 需求验收对照

| 验收项 | 实现与证据 | 状态 |
|---|---|---|
| 四类舱段与配置校验 | `OrbitalStationRules` 严格解析 `pipeline.json.orbitalStation`；四模块固定顺序、唯一枚举/ID、非负费用与产出、正交付次数/建造时间、倍率下限、核心前置、总席位不越界。纯 C# 以畸形配置验证拒绝 | PASS |
| 解锁、现金+科研原子启动 | 里程碑 `ms_leo` 未解锁时四按钮禁用且收益 0；`TryStartStationModule` 在唯一事务边界预检状态/前置/单槽/两项余额后双扣；任何一项不足或并发拒绝不扣另一项。纯 C# 与 GUI 均有证据 | PASS |
| 核心舱前置与单施工槽 | Core 初始可建，其余为 Locked；Core 完成后 Solar/Lab 可用；任一施工期间其他 BUILD 被拒绝且状态/余额不变。Dock 在 Lab 完成后开放 | PASS |
| 真实成功入轨交付 | `RegisterOrbitalDelivery` 只统计最终成功入轨：T1 自动 28 km 不计，T2 自动 211.2 km 计入；载人逃逸中止不计；手动成功须 `!overheated && altitude >= 100 km`。每任务仅一次交付；核心/太阳翼/实验舱/对接环最终计数 `[3,4,6,5]` | PASS |
| 强类型完成事件 | 强类型 `StationModuleCompletedEventArgs` 承载 Kind、ModuleId、DisplayName、CompletedAtSec、完成后的科研/声望速率；`OnStationModuleCompleted` 在硬件与时间均满足时恰好触发一次并解锁后续；HUD 的完成反馈亦更新为 `MODULE ONLINE // OUTPUT AND AMPLIFIERS UPDATED` | PASS |
| 驻留来自真实 Roster | 仅已招募 `PayloadScientist` 可派驻；招聘不会自动驻留；未建核心舱拒绝；容量满拒绝；同一科学家不能同时地面上岗与驻留，`AlreadyStationed`/`NotStationed`/`StationSlotsFull`/`StationLocked` 明确反馈 | PASS |
| 实时产出与加成不重复 | `TickStation` 按仿真步长折算分钟入账；站内已含驻留科学家与模块放大，再经 `CreditDirectScience` 绕过全球科学家奖励乘数，避免科学家二次叠乘；地面被动不计驻留者。纯 C# 对比启用 VAB 禁止前后，确认站科研与声望增量仅来自站公式；Recruit/Post/Recall 后实时速率正确恢复 | PASS |
| O(1) 离线三资源 | 使用共享 `min(elapsed, 28800 s)`、`BaseIncomeShare=0.6`、`RewardedMultiplier=2.0`；站基础产出乘有效秒/60，不迭代周期；Quote/Offer 同时携带现金、科研、声望的 base 与 rewarded 数值；旧现金 API/测试保持兼容 | PASS |
| 联合原子单次领取 | `TryClaimOfflineEarnings` 先校验 offer/防重放/三类有限与非负，再一次提交现金、直接科研、声望及站累计产出，清 pending 并通知；直接领取取 base，激励回调成功取 rewarded；重复调用/未知 ID 不增发。GUI 实领 `+$12.57M / +123.12 RP / +20.88 REP` 与结算对象及余额一致 | PASS |
| Schema v4→v5 | `CurrentVersion=5`；新增四模块持久化状态、交付数、剩余施工秒、驻留 ID、累计科研/声望、离线待领三资源及奖励倍率。v4→v5 明示清空站进度与新增资源，零赠礼且保留旧经济/里程碑/名册 | PASS |
| 严格恢复与坏档原子拒绝 | 先完整验证 pending、模块顺序/ID/状态/范围、施工唯一性、交付与累计非负、驻留 ID 已招募/唯一/不兼地面/不越容量，再临时构造并提交；损坏档抛错且原 orchestrator、名册、站和离线资源均未部分变更 | PASS |
| 池化 3D 站体 | `OrbitalStationView` 构造期预建池（容量 12：4 舱×最多 3 个部件），仅切 active/transform/共享材质属性，无运行时 Instantiate；共享 URP 材质开启 GPU Instancing（大气天空材质除外）。中心舱、金色双侧太阳翼、圆柱实验舱、对接环随完成事件逐一亮起；施工为琥珀状态。截图 04/05/06/07 可辨 | PASS |
| STATION HUD | 底部 rail 扩为 8 等分；新增 STATION 页显示实时 SCI/REP 速率、驻留/容量/科学家/职业与模块加成、累计产出、四舱逐行状态/硬件交付/费用/进度/放大。真实 uGUI BUILD、POST SCIENTIST/RECALL，禁用与反馈和模型一致；动态文本使用 `FixedTextBuffer` + TMP `SetCharArray` | PASS |
| 三资源离线弹窗 | base/full 两行与两按钮均显示 cash + RP + REP；直接领取/广告双倍经真实按钮完成。TMP 动态字形资产随新增 HUD 文案更新 | PASS |
| 性能与输入 | 真实 batch GUI 稳态采样 70 次，Batches 峰值 36（<50）；`raycastMisses=0`，全程使用 GraphicRaycaster 命中与 pointerClick | PASS |

## 4. 实现结构

### 4.1 Data / Persistence（零 UnityEngine）

- `Assets/_Project/Scripts/Data/Configuration/OrbitalStationRules.cs`：外置规则、模块配置、持久化状态枚举 `OrbitalStationModuleStatus` 与严格构造校验。
- `PipelineRules.cs` / `pipeline.json`：聚合与解析 `orbitalStation`，配置保持最小格式化 diff。
- `SaveData.cs`：v5 DTO、`SaveOrbitalStationData`、离线 offer 的科研/声望字段与累计产出。
- `SaveMigrationPipeline.cs`：v4→v5 零赠礼迁移；`SaveSerializer.cs`：v5 必填节与旧版兼容读取、有限值/范围校验。

### 4.2 纯 C# 领域引擎

- `Assets/_Project/Scripts/Simulation/Station/OrbitalStation.cs`：模块状态机、单槽施工、交付计数、时间推进、容量、基础速率与加成、验证后恢复；完成时输出强类型事件数据。
- `AstronautRoster.cs`：`IsStationed`、驻留计数、`Station`/`RestoreStation`；驻留科学家退出地面被动与三席上岗计数。
- `EconomyState.cs`：`CreditDirectScience` 与三资源预检边界，保证已包含科学家的站收益不被全局奖励乘数再放大。
- `OfflineEarnings.cs`：共享 O(1) 报价扩展为三资源；Quote/Offer/Settlement 扩展字段同时保持既有现金构造与断言兼容。
- `PipelineOrchestrator.cs`：唯一事务边界；解锁刷新、建造、派驻、成功入轨计数、每步产出、离线报价合并、联合领取、v5 导出/先验后提交恢复及事件接线。

### 4.3 Gameplay / Presentation

- `TelemetryHud.cs`：STATION 页面、8 页签、四模块动态行、驻留操作、速率/进度/反馈；离线弹窗三资源展示。
- `OfflineEarningsTelemetry.cs`：四个写入器带可选科研/声望参数并防 NaN/Inf/负值，保留旧调用兼容。
- `FixedTextBuffer.cs`：`AppendFixed` 实际支持 0–3 位定点并沿用不分配缓冲策略；补充 F3 精确性测试。
- `OrbitalStationView.cs`：纯表现、预分配池、共享材质与 Instancing、事件驱动状态签名重建。
- `SpaceportRuntime.cs`：构造/绑定/Tick/Dispose 生命周期接线。
- `StarbaseOrbitalStationProbe.cs`：仅 Editor 的团结真实 GUI 验收探针，不属于运行时程序集。

## 5. 真实 GUI 验收轨迹

命令：团结 `2022.3.62t20`，`-batchmode -projectPath /Users/gary/Workspace/STARBASE -executeMethod Starbase.EditorTools.StarbaseOrbitalStationProbe.Begin`；不使用 `-nographics`。完整原始日志：[m4-t3-gui.log](evidence/m4-t3-gui.log)，九张截图均为真实输出 2160×3840 PNG。

| 步骤 | 实机结果 | 截图 |
|---|---|---|
| 01 新档与解锁门禁 | v5 初始 $1,000 / 80 RP；STATION 页四模块 LOCKED、速率 0、全部按钮禁用；站体无预赠舱段 | [01-station-locked](evidence/m4-t3-01-station-locked.png) |
| 02 名册科学家 | 真点 CREW → RECRUIT 招募科学家；仅扣名册费用，未自动入站 | [02-scientist-recruited](evidence/m4-t3-02-scientist-recruited.png) |
| 03 解锁待建 | 通过公开模拟 API 预置测试资金/科研、里程碑与载人认证；四模块进入 READY/LOCKED 依赖链，尚无免费进度 | [03-station-ready](evidence/m4-t3-03-station-ready.png) |
| 04 核心舱施工 | 真点 POST 无核心被拒绝且不入站；真点 Core BUILD，原子扣 $30,000 + 60 RP；HUD BUILDING、琥珀施工块、其他舱锁定 | [04-core-building](evidence/m4-t3-04-core-building.png) |
| 05 核心上线+驻留科学家 | 加速仿真完成 Core 后真点 POST SCIENTIST；站员 +15%，科研从基础提升到 `+0.345 RP/MIN`；中央舱、双侧太阳翼等池化件可见 | [05-core-online-scientist-posted](evidence/m4-t3-05-core-online-scientist-posted.png) |
| 06 依赖开放与单施工槽 | Solar 真点 BUILD；施工中真点 Lab 被拒且不扣费/不占槽；Solar 完成后真点 Lab、Dock；三模块在线、Dock BUILDING，对接环为施工态 | [06-dock-building](evidence/m4-t3-06-dock-building.png) |
| 07 四舱全在线 | 硬件交付 `[3,4,6,5]`；速率 `SCI +1.710 RP/MIN // REP +0.290 REP/MIN`；`STATIONED 1/4 // SCIENTISTS 1 // CREW SCIENCE +15.0% // MODULE SCIENCE +75.0%`；四行 ONLINE；反馈 `MODULE ONLINE // OUTPUT AND AMPLIFIERS UPDATED` | [07-full-station-online](evidence/m4-t3-07-full-station-online.png) |
| 08 离线三资源预览 | 受控 3600 s 离线报价：BASE `$6.28M // +61.56 RP // +10.44 REP`；FULL x2 `$12.57M // +123.12 RP // +20.88 REP`；真实弹窗显示两类报价及两按钮 | [08-offline-three-resources](evidence/m4-t3-08-offline-three-resources.png) |
| 09 激励领取联合入账 | 真点 WATCH AD，EditorMock 记录 `offline_earnings_x2` 并 granted；结算 cash 12,567,960.00 / science 123.120 / rep 20.880；顶栏资金与科研刷新、绿色三资源入账反馈、pending 清空、按钮消失 | [09-offline-reward-claimed](evidence/m4-t3-09-offline-reward-claimed.png) |

探针另外验证：驻留科学家召回后站科研下降且科学家加成归 0，重新派驻恢复；通过公开 API 验证地面科学家岗位与站驻留双向互斥；自动存档最终落盘 `schema=5 modules=4 stationed=astronaut_payload_scientist producedSci=126.635 producedRep=21.334`，无 SaveError；最终运行累计站产出约 `126.78 RP / 21.36 REP`。稳态 `samples=70`、`steadyBatchesPeak=36`、`raycastMisses=0`，探针 exit 0。

**夹具说明**：为隔离经济回放，探针通过公开模拟边界预置启动资金、科研、里程碑与载人认证；实际建造、依赖拒绝、驻留/召回、页签、离线弹窗与领奖均由真实 GUI 指针触发，硬件交付计数/建造进度/资源产出来自真实仿真推进。自动存档与重启读回由真实序列化器和 EditMode 往返/坏档测试共同覆盖，本 GUI 脚本不在同一进程内重启编辑器。

## 6. 全量门禁证据

| 门禁 | 结果 | 证据 |
|---|---|---|
| 纯 C# Release | **221 passed / 0 failed / 0 skipped**，含新增 `OrbitalStationTests` 9 项 | [dotnet 日志](evidence/m4-t3-dotnet-tests.log) |
| 团结 EditMode | **221 passed / 0 failed / 0 skipped**，exit 0 | [结果 XML](evidence/m4-t3-editmode-results.xml)、[团结日志](evidence/m4-t3-editmode.log) |
| 真实 GUI | exit 0，COMPLETE；9 张原始截图、完整日志已归档；Batches 峰值 36 | [GUI 日志](evidence/m4-t3-gui.log) |
| 架构守卫 | PASS：6 asmdef，78 runtime C#，0 redline findings；Data/Simulation 零 UnityEngine/同步 IO/Thread | [架构日志](evidence/m4-t3-architecture.log) |
| Python 守卫 | 9 tests OK | [Python 日志](evidence/m4-t3-python-gates.log) |
| Platform 契约桩 | EditorMock 27、WeChat 92、YooAsset 86 checks PASS | [平台日志](evidence/m4-t3-platform-contracts.log) |
| YooAsset | `PrepareEditorPackage` 重建 exit 0，编辑器资源与更新配置可加载 | [YooAsset 日志](evidence/m4-t3-yoo-prepare.log) |

`OrbitalStationTests` 九项：外置规则及非法值拒绝；未解锁拒绝与双资源原子扣费；仅轨道高度交付且 Core 恰好一次完成；招募/核心前置/地面互斥/容量；实时产出与驻留科学家加成、无全球科学家二次乘；四模块加成与 4 席扩展；离线共享 cap/share 与三资源共同领取/防重放；v5 完整往返与多种损坏输入无部分变更；v4→v5 空站零赠礼。既有离线遥测、持久化、FixedTextBuffer 精度和 schema 版本断言同步更新并全绿。

## 7. macOS / WeChat 红线与剩余风险

- **架构红线**：架构守卫扫描 78 个运行时文件，0 findings；新规则与站状态机处于纯 C# Data/Simulation，不引用 UnityEngine、不做同步文件/网络 IO、不起线程。表现层仅用既有 UGUI/TMP/URP，未引入新插件或平台原生依赖。
- **macOS**：团结 `2022.3.62t20` batch 编译、EditMode 与真实渲染 GUI 均通过。自动化输入是 Unity 进程内 GraphicRaycaster 命中的真实 uGUI 事件路径，不是物理鼠标设备级验收；也未做签名/公证或独立 macOS Player 打包验证。这些不改变本次 Editor 功能验收结论，但独立发行包与实体指针/触控手感仍应在发布流水线补测。
- **WeChat**：离线激励路径沿用 `IPlatformService.ShowRewardedVideoAd("offline_earnings_x2")` 与 `SaveManager` 独立请求序号/回调校验；三平台契约桩（含 WeChat 92 checks）通过。气隙环境未连接真实微信 SDK、广告位或设备，不能替代真机广告授权/拒播/回调丢失/弱网测试；真机若回调不达，模型保持 pending 且不入账，不得在平台适配层提前发资源。
- **界面取舍**：1080×1920 portrait 下 8 个等宽页签均可见可点，但较长英文标签在窄栏使用省略号（如 MANUAL F… / CONTRAC…）；这是信息密度取舍，无按钮不可达或溢出遮挡。若后续增加更多页签，建议改分组导航而非继续压缩宽度。
- **范围**：本次仅实现轨道站模块的建造/驻留/实时与离线产出闭环；舱段后续升级、独立站体旋转动画或真机商店并不在验收范围。
