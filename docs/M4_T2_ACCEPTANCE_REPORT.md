# M4-T2 — 航天员名册与商业合同板验收报告

日期：2026-12-20　分支：`feat/m4-t2-crew-contracts`　基线：`53d8a72`（PR #13 合并提交）

## 1. 结论

M4-T2 已形成可运行、可存档、可操作、可复现验证的完整交付：四职业航天员名册、现金与科研双账本训练、三席上岗限制、四类真实被动、四类商业合同、单次原子结算、限时过期、激励广告刷新、Schema v4 零赠礼迁移、CREW / CONTRACTS 两个 HUD 页面以及真实输入链路的团结 Batch 实机探针全部完成。

最终门禁：纯 C# Release **212/212**；团结 EditMode **212/212**；真实 GUI 探针 **exit 0**，稳态 Batches 峰值 **36 < 50**；架构守卫、Python 守卫、三平台契约桩全部通过。

## 2. 需求验收对照

| 验收项 | 实现与证据 | 状态 |
|---|---|---|
| 四职业、外置数值 | `astronauts.json` 四席：COMMANDER / FLIGHT SPECIALIST / PAYLOAD SCIENTIST / SPACE ENGINEER；`CrewProgramRules` 严格解析新增 `crewProgram`、`contractBoard` 配置，无散落被动魔数 | PASS |
| 招募与锁定 | `TryRecruitAstronaut` 现场校验里程碑、载人认证与现金；一次只扣现金。真实 GUI 连点四职招募，资金正确减少 $850,000 | PASS |
| 训练双资源原子扣费 | `TryTrainAstronaut` 先校验等级、现金、科研，再用 `TryDebit` + `TryDebitScience`；任一项不足不扣另一项。GUI 四职各升 L2，现金减 $85,000、科研减 85 RP；纯 C# 验证资金够而科研不足时现金不变 | PASS |
| 三席限制与再编组 | `AstronautRoster` 按角色唯一实例；`MaxAssignedSlots=3`。GUI 第四职被 `AssignmentSlotsFull` 拒绝，随后 RECALL 科学家→ASSIGN 工程师成功 | PASS |
| 指挥官真实被动 | 仅提高正常载人可靠性评估及载人收益，不影响普通无人自动发射/回收。L2：可靠度 +0.008、收益 ×1.05，并受配置上限约束 | PASS |
| 飞行专家真实被动 | 手动点火/最大动压/热分离绿区围绕区间中点向外扩展，评分与 `ProjectedAltitude` 使用同一带；回收 S/A 偏移和速度阈值实际放宽，结算现金/科研提高。L2：手动容错 ×1.04、手动与回收收益 ×1.04、回收容错 ×1.05 | PASS |
| 载荷科学家真实被动 | 仅上岗的 PAYLOAD SCIENTIST 提供全局科研产出倍率；L2 的 28% → 全局 ×1.28，在 `EconomyState.CreditScience` 边界统一生效，手动、回收、里程碑、载人任务及合同奖励不重复叠乘 | PASS |
| 太空工程师真实被动 | L1 ×1.03、L2 ×1.06。VAB 发布周期、RPM 与实际 Bay `RemainingSeconds` 真的缩短；Launch Dispatch 与 Recovery Bay 使用同一 Workforce 倍率；卸任立即还原 | PASS |
| 四类商业合同 | `ContractBoard` 由 `contracts.json` 驱动：星座组网、空间站补给、太空旅游、深空探测；资格校验里程碑、世代、认证及外置吨位表 `[0,2,8,16,120,1000]` | PASS |
| 自动推进 | 正常无人自动发射推进星座；普通非载人手动结算也按外置条件推进；正常完成的载人任务只推进太空旅游；LAS/失败任务不计成功。载荷/吨位、世代、是否要求载员分别校验 | PASS |
| 单次原子领奖与防重放 | `TakeClaimable` 仅领取已完成 offer；资金、科研、统一 Reputation 同事务入账；重复/未知/未完成 offer 不发放；完成后移除并补位 | PASS |
| 限时与免费补位 | `Tick` 使用仿真步长扣未完成合同倒计时；到期自动失效并补位，已完成待领取项不被过期或广告丢弃。T2 实时截图显示 180s/600s 倒计时 | PASS |
| 激励广告刷新 | HUD AD REFRESH → Runtime → `SaveManager.RequestContractAdRefresh` → `IPlatformService.ShowRewardedVideoAd("contract_board_refresh")` → 成功后才轮换未完成合同并进入 30s 冷却；离线/合同广告共用平台时互斥。真实 EditorMock 回调 granted=true，GUI 观察到 CT-0001/2 → CT-0003/4、冷却 29.4s、按钮禁用且第二次点击无效 | PASS |
| Schema v4 迁移 | `SchemaVersion=4` 新增 `crewRoster` 与 `contractBoard`；v3→v4 显式给空花名册和空白合同板，不采纳旧档注入的 v4 字段；坏 v4 缺节点/重复/越级/越槽/坏 offer 拒绝且恢复验证先于变更 | PASS |
| HUD CREW / CONTRACTS | 七标签导航，新增两页沿用海军蓝/琥珀工业 HUD；所有动态值 `FixedTextBuffer`/TMP 字符缓冲；按钮由池化文本驱动，无 Tick 新集合/字符串拼接；真实按钮招募、TRAIN、ASSIGN/RECALL、CLAIM、AD REFRESH | PASS |
| 持久化闭环 | 真实自动存档 84 次；落盘 schema=4，四名 L2、assigned 0/1/2、工程师预备役、claimed=2、adRefreshes=1、nextSerial=6、Reputation=362；EditMode 覆盖序列化往返、旧档零赠礼及损坏输入拒绝 | PASS |

## 3. 实现结构

### 3.1 数据与配置（零 UnityEngine）

- `Assets/_Project/Scripts/Data/Configuration/CrewProgramRules.cs`：强类型、严格范围解析 `crewProgram`、`contractBoard` 与逐级上限。
- `AstronautConfig.cs`：增加 `baseTrainingScienceCost`、`trainingScienceCostGrowthRate`；四职 JSON 外置首费 25/22/18/20 RP 与 1.28 增长。
- `PipelineRules.cs`：规则聚合接入两个新外置节。
- `SaveData.cs` / `SaveMigrationPipeline.cs` / `SaveSerializer.cs`：v4 DTO、迁移、手写紧凑序列化与严格反序列化。

### 3.2 纯 C# 领域引擎

- `Assets/_Project/Scripts/Simulation/Crew/AstronautRoster.cs`：四职业记录、等级与属性成长、训练下一级成本、三席上岗、按角色计算被动与上限；仅已招募且上岗者生效。
- `Assets/_Project/Scripts/Simulation/Contracts/ContractBoard.cs`：外置三槽位、资格过滤、模板轮转、倒计时与到期、完成冻结、广告刷新冷却、领奖与补位、验证后 Restore。
- `PipelineOrchestrator.cs`：作为唯一事务边界，提供招募/训练/编组/领取/广告刷新 API，连接设施周期、任务收入、载人可靠性/倍率、科研净值、v4 存档；不暴露可外部绕过的账本操作给 UI。
- `EconomyState.cs`：科学入账集中折算科学家全局倍率；各事件报告实际入账净值。
- `ProductionFacility` / `VabFacility` / `LaunchComplex` / `RecoveryFacility`：Workforce 周期接入实际生产、调度及回收计时。
- `ManualFlightController` / `PrecisionRecoveryController`：飞行专家容错接入真实评分带与物理判定阈值，ProjectedAltitude 与结算同源。

### 3.3 Gameplay / Presentation

- `SaveManager.cs`：合同广告独立请求序号与回调校验，拒绝/重放/过期/异常不改合同；与离线广告互斥。
- `SpaceportRuntime.cs`：HUD ↔ SaveManager ↔ Orchestrator 事件接线与 Dispose 对称退订。
- `TelemetryHud.cs`：CREW 四行招聘/训练/上岗 + 当前真实被动汇总；CONTRACTS 广告按钮、冷却、三槽位进度/期限/奖励、真实 CLAIM。科研被动单列 `SCIENTIST ALL SCIENCE x…`，不把其他职业误报为科研加成。
- `GameBootFactory.cs` / `AsynchronousBootstrap.cs`：YooAsset 七份配置（新增 `astronauts`、`contracts`）加载并传入引擎，旧五文档构造重载保留兼容。

## 4. 真实 GUI 验收轨迹

命令：团结 `2022.3.62t20`，`-batchmode -projectPath /Users/gary/Workspace/STARBASE -executeMethod Starbase.EditorTools.StarbaseWorkforceProbe.Begin`。不使用 `-nographics`，真实 `GraphicRaycaster` 命中 + `ExecuteEvents.pointerClickHandler`；全程 `raycastMisses=0`。

完整原始日志：[m4-t2-gui.log](evidence/m4-t2-gui.log)。

| 步骤 | 实机结果 | 截图 |
|---|---|---|
| 01 新档 | v4 新 runtime：$1,000 / 80 RP，ROSTER 0/4、ASSIGNED 0/3、REP 0；真实点击 CREW | [01-crew-roster-empty](evidence/m4-t2-01-crew-roster-empty.png) |
| 02 四职招募 | 四个 RECRUIT 真点击；COMMANDER $250K、FLIGHT $220K、SCIENTIST $180K、ENGINEER $200K，合计 -$850K；剩余资金 $1,138,192（含预置设施的扣款） | [02-four-recruited](evidence/m4-t2-02-four-recruited.png) |
| 03 四职 L2 | 四个 TRAIN 真点击，首费全扣：资金 -$85K、科研 -85 RP；每职下一级费用按 1.28 增长并显示（如 COMMANDER 下一级 $32K + 32 RP） | [03-trained-level2](evidence/m4-t2-03-trained-level2.png) |
| 04 上岗与真实被动 | CMD + FLT + SCI 在岗；第四席 ASSIGN 被三席上限拒绝；召回科学家、上岗工程师。界面显示 CMD REL+0.8% PAY×1.050；FLT manual×1.040/recovery×1.050；SCI×1.280。工程师在岗 VAB cycle=baseline/1.06，召回后恢复 12.000s；科研上岗科学家后 ×1.28 | [04-passives-live](evidence/m4-t2-04-passives-live.png) |
| 05 合同板 | T2、已解锁 ms_leo/ms_station、认证载人模式资格：2/3 槽有资格 offer（单模板不重复），星座 10 发 T-172s，太空旅游 T-592s；第三槽诚实显示等待后续世代/里程碑 | [05-contract-board](evidence/m4-t2-05-contract-board.png) |
| 06 广告刷新 | 真点 AD REFRESH，EditorMock 记录 placement=`contract_board_refresh`；CT-0001/2 → CT-0003/4，AD REFRESHES 1，COOLDOWN 29.4s，按钮禁用；冷却中次点无效果 | [06-ad-cooldown](evidence/m4-t2-06-ad-cooldown.png) |
| 07 自动进度与原子领奖 | 10 发真实自动发射后星座 ACTIVE→完成；真点 CLAIM：资金 +$25,000、REP +50、科研 +32.00（25×1.28）；正常载人旅游成功（CREW DRAGON NOMINAL // 4 ABOARD // CREW SAFE）：真点 CLAIM 资金 +$600,000、REP +300、科研 +64.00（50×1.28）。两笔均只结算一次；补位 CT-0005/0006；最终 REP 362（两合同 350 + 正常载人成功 12），claims=2 | [07-both-contracts-claimed](evidence/m4-t2-07-both-contracts-claimed.png) |

探针落盘核对：`schema=4 roster=4 allLevel2=True assigned=0,1,2 engineerReserve=true claimed=2 adRefreshes=1 offers=2 nextSerial=6 reputation=362.0 saves=84`；`steadyBatchesPeak=36 samples=555 renderPeak=40 raycastMisses=0`。

**测试夹具说明**：为避免把经济回放冒充功能验证，探针从外部通过引擎公开模拟 API 预置商业启动资金、科研、里程碑与已购载人硬件，随后自动进度由真实模拟 Tick 产生；实际招聘、训练、编组、页签/按钮命中、广告请求、领奖均由真实 GUI 指针完成。手动微操和精准回收的专家增益由确定性 EditMode 数值测试直接驱动真实控制器验证，不在本 GUI 自动化中模拟人工操作杆。

## 5. 全量门禁证据

| 门禁 | 结果 | 证据 |
|---|---|---|
| 纯 C# Release | 212 passed / 0 failed（含新增 `WorkforceContractTests` 10 项） | [dotnet 日志](evidence/m4-t2-dotnet-tests.log) |
| 团结 EditMode | 212 passed / 0 failed / 0 skipped，exit 0 | [EditMode 结果 XML](evidence/m4-t2-editmode-results.xml)、[日志](evidence/m4-t2-tuanjie-editmode.log) |
| 真实 GUI | 探针 exit 0，COMPLETE；7 张原始 2160×3840 截图与完整日志已归档 | [GUI 日志](evidence/m4-t2-gui.log) |
| 架构守卫 | PASS：6 asmdef，75 runtime C#，0 redline findings；Simulation/Data 零 UnityEngine/同步 IO/Thread | [架构日志](evidence/m4-t2-architecture.log) |
| Python 守卫 | 9 tests OK | [Python 日志](evidence/m4-t2-python-gates.log) |
| Platform 契约桩 | EditorMock 27、WeChat 92、YooAsset 86 checks PASS | [平台日志](evidence/m4-t2-platform-contracts.log) |
| YooAsset | `PrepareEditorPackage` 重新构建 exit 0，含更新后的七配置 | `/tmp/starbase-m4t2-yoo-prepare.log` |

新增纯 C# 测试覆盖点：外置配置完整加载；招募/训练/三席上限/双资源原子性/等级上限；工程师 VAB 发布周期、RPM 与实际 Bay 剩余时间；指挥官仅影响载人可靠度与载人收益且封顶；飞行专家真实点火带宽改善与评分提升；同一物理回收落点由 A 提升为 S 且奖励真实提高；科学家真实手动结算 ×1.25；广告轮换、重复点击冷却、倒计时到期；真实载人自动任务单次原子发奖与防重复领取；v4 往返、v3→v4 不赠礼、伪造注入清理与损坏节拒绝。

## 6. 复跑命令

```bash
# 纯 C#
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore

# 团结 EditMode（-quit 不用于 runTests）
'/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie' \
  -batchmode -nographics -projectPath /Users/gary/Workspace/STARBASE \
  -runTests -testPlatform EditMode -testResults /tmp/starbase-m4t2-editmode-results.xml \
  -logFile /tmp/starbase-m4t2-editmode.log

# 真实 GUI（无 -nographics / 无 -quit）
'/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie' \
  -batchmode -projectPath /Users/gary/Workspace/STARBASE \
  -executeMethod Starbase.EditorTools.StarbaseWorkforceProbe.Begin \
  -logFile /tmp/starbase-m4t2-gui.log

# 静态守卫
python3 -m unittest discover -s tools/ci -p 'test_*.py'
python3 tools/ci/check_architecture.py
bash tools/ci/test_platform_contracts.sh
```
