# M2-T3 架构师验收报告

## 1. 结论

M2-T3 的存档、启动恢复、节流/防抖自动保存、离线报价与一次性领取、EditorMock 激励回调、HUD 双按钮入口和重启验证已完成。最终 .NET 与真实 Tuanjie EditMode 均为 **165/165**，静态门禁与平台契约全部通过。真实 GUI 中直接领取 `$43.21K`、激励领取 2 倍 `$86.41K` 都经射线命中的实际按钮触发，并由 orchestrator 入账；激励完成后另起编辑器进程，资金仍为 `$87.41K`、pending=false、弹窗不重现。

这是可进入独立审阅的功能交付；证据边界是本地 macOS Tuanjie + EditorMock，而不是微信真机广告/存储认证。

## 2. 关键设计与理由

1. **存档格式留在 Data 层，存储留在 Platform。** `SaveData` 是带版本的长久进度快照，`SaveSerializer` 是严格、无 Unity 依赖的 UTF-16 JSON codec；`SaveManager` 属 Gameplay 协调层，通过 `IPlatformService` 访问宿主。这样纯 .NET NUnit 与 Tuanjie 可运行同一逻辑，WeChat 与 EditorMock 无需知道经济公式。
2. **金额保存为规范大数分量。** 现金与报价用 mantissa + 十进制 exponent，并给 `BigDouble` 增加 `FromComponents` 重建入口。相比十进制展示字符串，读写不丢大数精度；相比只用 double，不牺牲既有 BigDouble 范围。
3. **恢复先验证，后提交。** 设施轨道/槽位、经济数值、世代与里程碑列表先整份匹配真实配置，再进入账本。拒绝坏档时保留原存储键内容到 `.rejected` 诊断，运行时从合法初始状态继续；只有配置有效的进度能被注入。已领报价 id 与未领账本一起持久化，防跨重启重放。
4. **离线收益是纯期望计算，一次性入账属于模拟。** `OfflineEarningsCalculator` 只读有效瓶颈 RPM、配置、发射估值、回收概率与收益；不执行假 Tick、不抽随机数。报价固化是防止升级/回拨改账的关键，`TryClaimOfflineEarnings` 以 id + rewarded 模式作唯一提交门，所有 UI 和广告路径都只能到此结算。
5. **广告完成不等于到账。** `SaveManager` 只协调状态与同请求回调：开始时捕获报价 id 并阻止重入；拒绝不发钱，异常允许直接领取，重复/迟到/串 id 回调无效；成功后才调用纯模拟领取。界面无需信任平台回调携带的金额，因为回调根本不传金额。
6. **事件写与周期写分开。** 领域事件是低频关键提交，首次立即写、随后 2 秒节流；dirty 状态在 Tick 的 30 秒周期兜底。写失败不丢 dirty；这比每次按钮或每次 UI 刷新都同步 I/O 更稳，也避免已到账但未落盘的假安全。
7. **生命周期成对。** 启动从上次保存时刻结算到当前；隐藏强制保存并推进记账点，显示只补算隐藏后暴露出的时间差，销毁隐藏落盘后退订。时间源可注入，测试不 sleep 墙钟；真实 GUI 则验证进程退出后持久化。
8. **呈现仍用固定缓冲。** 离线文案由 `OfflineEarningsTelemetry` 写调用方缓冲，再由 HUD `SetCharArray`。两按钮置于真实 Raycaster 路径，最终截图验证条款完整显示且结算后 modal 隐藏。

## 3. 变更地图

| 区域 | 文件与职责 |
|---|---|
| 纯模拟 | 新增 `Simulation/Pipeline/OfflineEarnings.cs`：报价、结算、事件、纯计算器。`EconomyState.cs` 增加校验式 `Restore`；`ProductionFacility.cs` 增加配置范围校验/恢复；`PipelineOrchestrator.cs` 持有 pending/已领账本、应计与唯一领取，导出/恢复完整快照并发布持久状态变化；`MilestoneTracker.cs` 增加带校验的快照恢复。 |
| 数据持久化 | 新增 `Data/Persistence/SaveData.cs`、`SaveSerializer.cs`、`SaveMigrationPipeline.cs`；`Data/BigDouble.cs` 增加 `FromComponents`。 |
| 协调与接线 | 新增 `Gameplay/SaveManager.cs`、`Platform/PlatformServiceRuntime.cs`；`Presentation/Runtime/AsynchronousBootstrap.cs` 初始化平台后创建并注入协调器；`SpaceportRuntime.cs` 持有/推进/暂停/销毁存档；`SpaceportSceneEntry.cs` 相应接线。 |
| 规则 | `Data/Configuration/PipelineRules.cs`、`PresentationRules.cs` 及真实 `Configs/pipeline.json`、`presentation.json` 外置离线与存档参数，包含有限值/范围校验。 |
| HUD | 新增 `Presentation/Telemetry/OfflineEarningsTelemetry.cs`；`Presentation/HUD/TelemetryHud.cs` 增加模态框、遮罩、两领取按钮、状态反馈、绑定与生命周期。 |
| 测试/探针 | 新增 `Tests/EditMode/PersistenceAndOfflineTests.cs`（11 项）；`StarbasePlayProbe.cs` 添加三种离线验证菜单、真实 PlayerPrefs 种子、射线按钮点击、结果/重启日志与截图；更新 Tests asmdef、csproj 与架构守卫的测试程序集引用白名单。 |
| 证据/交接 | 本文、`M2_T3_IMPLEMENTATION_STATUS.md`、`docs/evidence/m2-t3-*` 日志、XML 与截图。 |

建议独立审阅顺序：`OfflineEarnings.cs` → `TryClaimOfflineEarnings`/`AccrueOfflineEarnings` → `ExportSaveSnapshot`/`RestoreSaveSnapshot` → `SaveSerializer`/迁移 → `SaveManager` 回调与脏状态 → HUD → 探针与真实日志。新增 `Gameplay`、`Platform` 接入只用于运行组合与测试；纯数据/模拟仍可单独编译执行。

## 4. 验收证据

| 项目 | 最终实际结果 |
|---|---|
| .NET Release NUnit | 165 passed、0 failed、0 skipped，901 ms；[日志](evidence/m2-t3-dotnet-tests.log)。 |
| Tuanjie EditMode | 165 passed、0 failed、`result="Passed"`，3.3484963 s；[XML](evidence/m2-t3-editmode-results.xml)。 |
| 静态架构 | PASS，6 asmdef、依赖方向 OK、57 runtime C#、0 redline；[日志](evidence/m2-t3-architecture.log)。 |
| Python / 平台契约 | Python 9 tests OK；YooAsset 86、EditorMock 27、WeChat 92 checks PASS。 |
| GUI 直接路径 | EditorMock 未调用广告；`dispatched=True raycastHit=True wasRewarded=False payout=$43.21K`，余额 `$1.00K→$44.21K`，`saves=2 persisted=True pendingAfter=False`；[日志](evidence/m2-t3-offline-direct.log)。 |
| GUI 激励路径 | 点击后平台回调 `Rewarded video completed for placement 'offline_earnings_x2'`；`wasRewarded=True payout=$86.41K`，余额 `$1.00K→$87.41K`，`saves=2 persisted=True pendingAfter=False`；[日志](evidence/m2-t3-offline-rewarded.log)。 |
| 真实重启 | 独立新进程：`started=True loadError='' pendingId=none cash=$87.41K storedLastClaimed='offline-1'`，无弹窗、无额外保存；[日志](evidence/m2-t3-offline-restart.log)与[截图](evidence/m2-t3-offline-restart.png)。 |
| 视觉证据 | [报价弹窗](evidence/m2-t3-offline-offer.png)、[直接结算页](evidence/m2-t3-offline-direct-settled.png)、[激励结算页](evidence/m2-t3-offline-rewarded-settled.png)均 2160×3840；条款与金额完整，结算后弹窗消失且资金更新。 |

“真实”指真实 Tuanjie 播放/渲染、真实 uGUI 按钮 Raycaster 和真实新进程存储读取；激励信号来自工程内 EditorMockPlatformService，不是外部广告服务器。GUI 种子使用真实 SaveSerializer 写入 EditorMock 存储；7,200 秒前保存的 T1 配置产生 7,201–7,202 秒计酬与 `$43.21K` 基础报价，具体金额随实际启动秒数取整显示。

## 5. 风险、取舍与未认证边界

- **微信真机未认证。** 现有 WeChat 适配器只通过 SDK-shaped stubs 契约检查；本轮真实 GUI 是 EditorMock。上线微信前仍需真机验证用户隔离存储、暂停/恢复生命周期、广告位配置、未完成奖励与 SDK 真实票据行为。
- **离线是对稳态的估算。** 它使用瓶颈 RPM 与期望回收因子给出设计价值，不逐枚模拟随机回收、多槽调度尾延迟或设施不平衡；报价又按 60% 基础/2 倍激励营销规则缩放。数值调整应走配置与产品验收，不能把估算当作会计级预测。
- **时钟信任与时长边界。** 离线由设备 UTC 与最后保存时刻差计算；回拨忽略负差，前调时间最多认 8 小时。没有防篡改服务器时钟，最低 60 秒和最高 8 小时只在计酬时长层生效，不阻止真实在线生产。
- **持久化覆盖长期进度，不复制瞬时世界。** 队列、飞行实例、VFX、弹字不恢复；v0 迁移只补离线账本，无补偿性资源。坏档走隔离并从干净档案重新开始，没有部分恢复 UI 或跨版本图修复；当前无校验和/加密，依赖平台存储完整性。
- **同步存储成本。** `SaveString/LoadString` 是主线程同步接口；本轮以事件节流 2 秒、周期 30 秒和隐藏落盘控制频率，未做真机长时高频写压力或微信存储上限测量。平台写失败路径有单元测试，不代表同步写永不卡顿。
- **依赖方向仅测试放宽。** Tests 新增引用 Gameplay/Platform 以直接在 Unity 中验证整条接线，架构脚本白名单相应扩展；生产层新增 Gameplay→Data/Simulation/Platform 仍是合理单向依赖，架构守卫最终扫描 57 runtime C# 通过。后续不应借此白名单让 Data/Simulation 依赖引擎。
- **不夸大验证范围。** 本次新增 11 项测试集中于离线、存档和协调器；165 总数包含既有模拟/表现回归。未进行新的长时间内存 soak、玩家包体或微信真机性能基准。

## 6. 复审命令

```bash
cd /Users/gary/Workspace/STARBASE
dotnet build tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore -t:Rebuild
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-build
bash tools/ci/test_platform_contracts.sh
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
git diff --check
```

真实运行证据归档在 [直接领取](evidence/m2-t3-offline-direct.log)、[激励领取](evidence/m2-t3-offline-rewarded.log)、[新进程恢复](evidence/m2-t3-offline-restart.log)及对应截图；测试结果以 [.NET](evidence/m2-t3-dotnet-tests.log) 和 [EditMode XML](evidence/m2-t3-editmode-results.xml) 为准。动态生成的 TMP 字体 atlas 在取证后还原，未纳入功能提交。
