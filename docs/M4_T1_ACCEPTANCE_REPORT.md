# M4-T1 载人等级与乘员安全系统 — 验收报告

> 分支 `feat/m4-t1-human-rating`。结论：核心账本、数据迁移、池化外观、HUMAN RATING 界面与两条真实飞行路径均已完成；最终 Tuanjie 真机分辨率 GUI 探针退出码 0，Unity EditMode 与纯 C# 各 202 项通过。

![M4-T1 真实 GUI 五阶段证据](evidence/m4-t1-gui-overview.png)

## 1. 验收结果

| 验收项 | 结果 | 可复核证据 |
| --- | --- | --- |
| 研发现金与科研外部配置、不可逆购买、禁止透支 | 通过 | `CrewedProgramRules.cs`、`CrewedProgramTests.Research_IsAtomic_NoDebt_NoDoubleCharge_AndIrreversible` |
| 载人资格四门槛：支持载人世代、可靠性 ≥ 85%、乘员舱、逃逸塔 | 通过 | 拒绝顺序 `UnsupportedGeneration → ReliabilityBelowThreshold → MissingCrewPod → MissingEscapeTower`；真实 GUI 先拒绝后认证 |
| 新一代载人飞船外观即时装备、池化且不在运行时实例化 | 通过 | `RocketAssembler` 预热舷窗环/乘员舱/LAS 塔，`Apply` 只切换预建部件；截图 02、03 |
| 载人专属线性收益倍率及任务成功科研/声望 | 通过 | 外部定价表；T2 实测倍率 `1.868965517`，货运 `$3,960.00` → 载人 `$7,401.10`，成功一次 `+12 REP / +25 RP` |
| 注入熵源；`draw < 1 - Reliability` 在早期触发 LAS | 通过 | `FixedRandomSource(0.0)` 确定性强制故障；真实 GUI 使用可注入 `RandomSource`，独立捕获第 5 次抽样 |
| LAS 跳过后继爆炸/收入、保险与安全科研、不扣款、零死亡 | 通过 | 现金 `$8,132.80 → $14,131.52`，最低现金未低于基线；保险 `$4,810.72`、科研 `+25 RP`、`4` 人幸存、`CrewedCasualties=0` |
| TMP 无线电、触觉、池化抛物线逃逸舱与安全着陆 | 通过 | `CREW DRAGON NOMINAL` / `LAS ABORT — CREW SAFE` / `CREW SAFE // SOFT LANDING`；载人专属 Medium/Heavy 走 `IPlatformService` |
| Schema v3、v2→v3 不赠礼、恢复校验失败不部分写入 | 通过 | 往返、坏计数、启用却缺塔、伪造旧版节点注入均覆盖；自动存档 `dirty=false` |
| 全量质量门禁 | 通过 | 纯 C# 202/202；Unity EditMode 202/202；架构、Python、平台契约均通过 |

## 2. 实现结构

### 2.1 唯一账本：`PipelineOrchestrator`

- 新配置节点 `pipeline.json.crewedProgram` 解析为强类型 `CrewedProgramRules`；核验研究价格非负/为正、档位唯一升序、门槛倍率与非负奖励，载人倍率始终是阈值与可靠性上限之间的线性函数。
- `TryUnlockCrewedModule(CrewedModuleKind)` 一次检查并同时扣现金与科研；已拥有不重复扣费，任一资源不足不产生部分变更，成功后发购买事件与持久化通知。
- `EvaluateCrewedCertification(RocketConfig)` 只读四门槛。`TrySetCrewedMode(bool)` 关闭无需认证、开启必重验；失败不改变模式。
- `HandleRocketAssembled` 在组装完成时固化 `RocketInstance.Crewed / CrewCount=4 / CrewedReliability / CrewedRevenueMultiplier`，防止待发队列中的资格被后续开关污染。未认证或关闭模式时，载人倍率恰为 1，原货运经济路径不变。
- `HandleRocketLaunched` 为每次真实载人发射记账并抽样。早期异常通过 `LaunchComplex.AbortFlight` 从活动飞行列表移除，归还飞行记录池但保留发射台冷却；因此不会走最终阶段入账或任何后续阶段收益。保险以发射时任务价值为基数，现金与安全遥测科研均为正向入账。
- `HandleLaunchStageRevenue` 仅在最终阶段且未逃逸时一次性发成功科研/声望；`CrewedSuccessRewarded` 防重。`OnCrewEscapeTriggered`、`OnCrewedMissionCompleted`、`OnCrewedModulePurchased` 均为强类型事件。
- `EconomyState.TryDebitScience` 补齐科研原子扣费；`IRandomSource` 由组合根原样注入 `PipelineOrchestrator` 与逃逸系统，测试/探针可重现，无静态随机或场景旁路。

### 2.2 外置数值（`Assets/_Project/Configs/pipeline.json`）

| 配置 | 值 |
| --- | --- |
| CrewPod 研发 | `$4,500.00` + `45 RP` |
| EscapeTower 研发 | `$7,500.00` + `65 RP` |
| 载人倍率，T2 | `1.8× @85% → 2.8× @99.5%` |
| 载人倍率，T3 | `2.0× → 3.1×` |
| 载人倍率，T4 | `2.3× → 3.5×` |
| 载人倍率，T5 | `2.5× → 3.5×` |
| 成功奖励 | `+12.0` 声望、`+25.0` 科研 |
| LAS 保险 | 发射时任务价值 × `0.65`，另 `+25.0` 安全遥测科研 |

所有规则只存在配置与数据层；HUD 显示 `ACTIVE PREMIUM`、累计记录与费用均从同一规则/账本读取，没有第二份可漂移的余额或倍率。

### 2.3 持久化 v3

- `SaveData.SchemaVersion=3`，新增 `SaveCrewedProgramData`：两件研发解锁、模式、载人发射/成功/逃逸成功计数、声望。
- `SaveMigrationPipeline` 链为 `v0→v1→v2→v3`。`V2ToV3CrewedProgramMigration` 始终创建空白记录，不接管旧文档里可能伪造的同名字段；序列化器仅在 version≥3 时解析该节，v3 缺失则抛 `save.crewedProgram is required.`。
- `RestoreSaveSnapshot` 先验证非负、有限值、`success + escape ≤ launches`、开启模式必须两件齐备，全部成功后一次性赋值。恢复后由既有 `SaveManager` 自动落盘，最终真实运行 `schema=3, launches=2, successes=1, escapes=1, rep=12.0, dirty=false`。

### 2.4 表现层

- `RocketRig/RocketAssembler`：预热乘员舱、青色舷窗环、琥珀 LAS 尖塔等真实 3D 几何；缓存加入 crewed 状态，`Apply` 仅开关/调整预建 `Transform` 与材质，舱内乘员状态随火箭实例固化。池化外观可在获得认证后即时切换。
- `SpaceportWorldView`：新增预热的 `PooledCrewEscapeView` 与 `ObjectPool`（`pools.crewEscapeCount=2`）。异常发射时释放已销毁风险的上升火箭，逃逸舱沿二次插值轨迹上升、抛转、喷焰并在约 58% 行程熄火，随后落向回收台；仅生命周期结束回池计数。推进/绘制的对象均在初始化时创建。
- `TelemetryHud`：底部新增第五个 `HUMAN RATING` 抽屉，保留原手动/工厂/基地/装配功能。四项状态卡逐项显示世代、可靠性、舱、塔；研发按钮显示真实双资源价格与已安装状态，模式按钮显示拒绝原因/认证/待发状态及累计安全记录。全部数值用 `FixedTextBuffer` 更新，TMP 无线电独立横幅不依赖弹字。
- `SpaceportRuntime/AsynchronousBootstrap`：运行时订阅强类型事件，分配专属 Medium/Heavy 轻触反馈；`RandomSource` 是可选注入点，默认仍为系统随机。首次认证与装配预览切换后由真实 Tick 驱动，无测试专用生产后门。

## 3. 真实 GUI 验收轨迹

探针 `Assets/_Project/Scripts/Editor/StarbaseCrewedProbe.cs` 在 Tuanjie 编辑器中异步启动现有引导，经 `GraphicRaycaster` 对真实 UGUI 控件派发点击；截图为整机 2160×3840，原生窗口 642×1146，参考画布 1080×1920。

| 阶段 | 真实操作与观测 |
| --- | --- |
| 01 拒绝 | 初始 `$1,000 / 80 RP`，T2 81.5%。打开 HUMAN RATING，真实点击 CREWED MODE，模式仍关，显示 `RELIABILITY BELOW THRESHOLD` |
| 02 认证 | 真正点击 ASSEMBLER 三次，航空电子 L1→L4，依次扣 `$220 / $266.20 / $322.10`；回 HUMAN RATING 先验证 `CREW POD NOT INSTALLED`；真实点击研发两件，现金 `$4,613.70→$113.70`、科研 `110→65`，再 `$8,231.70→$731.70`、科研 `65→0`；四灯全绿后真实点击模式开关，进入 CREWED MODE |
| 03 载人上升 | 自动装配的下一艘实际带舷窗环/尖塔；首程正常入账 `$7,401.10`（对照货运 `$3,960.00`），`+12 REP / +25 RP`，捕获 `CREW DRAGON NOMINAL` 与 Medium；结算后 `$8,132.80` |
| 04 LAS 逃逸 | 强制故障场景下一次实际发射抽中异常；捕获 `LAS ABORT — CREW SAFE // 4 SURVIVORS // ZERO CASUALTIES`、Heavy、橙色逃逸舱分离及喷焰；现金一次到 `$14,131.52` 并保持，科研 `+25`，无后续任务收入、无扣款 |
| 05 安全着陆 | 回收台上的绿色乘员舱，横幅 `CREW SAFE // SOFT LANDING // ESCAPE CAPSULE RECOVERED`；`capsuleDispatches=1, safeLandings=1, active=0`。最终 `launches=2, successes=1, escapes=1, rep=12.0`，`saves=29, dirty=false` |

性能与输入：773 个稳态样本，峰值 `CanvasRenderer` 批次数 28（门限 <50），活动渲染峰值 40，射线未命中 0。产物在 [证据总览](evidence/m4-t1-gui-overview.png) 与 [完整 GUI 日志](evidence/m4-t1-gui.log)。

## 4. 自动化与质量门禁

| 门禁 | 最终结果 | 日志 |
| --- | --- | --- |
| 纯 C# .NET 10 Release/NUnit | 202 passed / 0 failed / 0 skipped | [dotnet](evidence/m4-t1-dotnet-tests.log) |
| Unity/Tuanjie EditMode | 202 passed / 0 failed / 0 skipped，进程退出 0 | [EditMode 日志](evidence/m4-t1-tuanjie-editmode.log) |
| 架构守卫 | 6 asmdef、72 runtime C# 文件、0 redline；纯层仍无 UnityEngine/IO 违规 | [architecture](evidence/m4-t1-architecture.log) |
| Python 守卫单测 | 9 tests OK | [python](evidence/m4-t1-python-gates.log) |
| 平台契约 | EditorMock 27 / WeChat 92 / YooAsset 86 全通过 | [platform](evidence/m4-t1-platform-contracts.log) |
| 真实 GUI 探针 | exit 0，完整轨迹逐项断言；批次数/触觉/TMP/存档均观测 | [GUI](evidence/m4-t1-gui.log) |

新增核心测试集中在 `Assets/_Project/Scripts/Tests/EditMode/CrewedProgramTests.cs`（8 项），覆盖配置边界与线性、研究原子性、逐门槛拒绝、倍率与仅一次奖励、注入故障与现金不回撤、未认证不载人、v3 往返及坏数据无部分恢复、v2 迁移与 v3 缺节拒绝。旧测试已删除 `ConfigureCrewManifest` 免费旁路，改用真实研发采购；旧存档测试版本断言动态跟随 `CurrentVersion`。

## 5. 复核命令

```bash
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
bash tools/ci/test_platform_contracts.sh
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults "$PWD/docs/evidence/m4-t1-editmode-results.xml" -logFile docs/evidence/m4-t1-tuanjie-editmode.log
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie -batchmode -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseCrewedProbe.Begin -logFile /tmp/starbase-m4t1-gui.log
```

GUI 探针先清除本机旧的 EditorPrefs 测试存档，从固定初始余额启动独立运行，最后留下已通过校验的干净 Schema v3 测试存档；不修改生产配置或源码。
