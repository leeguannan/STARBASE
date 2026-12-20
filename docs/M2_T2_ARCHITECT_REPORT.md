# M2-T2 架构师验收报告

## 1. 结论与边界

M2-T2 的里程碑顺序解锁、永久奖励、五段收入飘字、队列庆祝、真实 Tuanjie EditMode、55 秒 GUI 自动运行、.NET 回归与静态门禁均已完成，可进入独立代码审阅。真实运行在 16.002 s 解锁 STRATOSPHERE，30 RP 与累计 ×3.00 进入同一经济账本，HUD 进度/横幅与 `MACH 1 BREACH +$396.00` 同屏可读。稳态渲染实测峰值 37/37，达到 <50 目标并低于 60 硬上限。

证据是 macOS 编辑器自动运行，不是微信真机性能认证，也不是长时间内存 soak。批次峰值的统计口径与截图工具导致的瞬时高值在第 5 节明确区分。

## 2. 关键设计与理由

1. **进度归纯模拟所有。** 新 `MilestoneTracker` 持有有序进度、历史高度、累计奖励；`PipelineOrchestrator` 只负责从实际组装/发射事件上报，HUD 不推断解锁或自行加钱。一次达到多个门槛仍按表顺序逐个提交、逐个发布，因此累计倍率与科学在任何观察者回调时已经落账。
2. **单调历史与事件不可变。** 较低高度或重复上报不回退；事件携带的 id/feature 是独立数组快照，而非随后仍会变化的活集合。唯一分配点是实际解锁的提交；热路径不复制集合、不拼字符串。
3. **高度取飞行快照。** 新组装的 `RocketInstance` 冻结 `AutomaticHeightKm`，之后升级研发不会改变这枚在制或在飞火箭的自动高度。阶段上报仅复用已有收入事件与配置偏移，不发明第二套轨道物理或另算收益。
4. **同一外置门槛驱动深空。** 原火星项无高度，无法被任何正常路径报告解锁；本轮为它补 55,000,000 km，并在加载时要求严格递增、全项有正门槛。数值属于配置，不在 C# 写死；严格 schema 变更已同步真实 JSON 与夹具，旧 `UnlockExplicit` 仍供显式兼容路径使用。
5. **呈现不拥有经济状态。** 标签只做 id→常量映射；金额取领域事件。固定槽与 FIFO 使连续解锁逐条播放且不覆盖待播内容。若容量不足，仅丢弃额外展示请求，领域奖励已提交；默认 7 个真实里程碑小于容量 8。
6. **预算用共享实例与固定缓冲。** 开启已有共享 URP 材质的 GPU instancing，未增加逐对象材质副本。文本格式器只写调用方缓冲，横幅预建一次，队列数组预分配。首轮真实截图发现的半宽飘字截断在最终截图修正，未把失败布局留作证据。

## 3. 变更地图

| 层 | 主要变更 |
|---|---|
| 配置/规则 | `Configs/milestones.json`、`Configs/presentation.json`；`MilestoneConfig.cs`、`ConfigLoader.cs`、`PresentationRules.cs`：ASCII 展示名、全目标正高度与严格升序、`milestoneHud` 六项可配置数值。 |
| 纯模拟 | 新增 `MilestoneTracker.cs`；`SimulationEvents.cs`、`PipelineTypes.cs`、`PipelineOrchestrator.cs`：事件快照、生产高度冻结、顺序奖励与阶段高度上报。 |
| 表现遥测 | 新增 `LaunchStageTelemetry.cs`、`MilestoneCelebrationFormatter.cs`、`MilestoneCelebrationQueue.cs`；`TelemetryViewModel.cs`、`TelemetryHud.cs`、`PooledViews.cs`、`SpaceportWorldView.cs`：进度条、横幅、五段飘字、固定缓冲与生命周期。 |
| 渲染预算 | `StageMaterials.cs`：共享材质开启 instancing。 |
| 验证工具 | `StarbasePlayProbe.cs` 新增 55 秒里程碑运行、事件采样、PNG 与预热后稳态峰值口径；新增 `MilestoneTrackerTests.cs`、`MilestonePresentationTests.cs`；更新配置/长跑/编排兼容断言与 Unity `.meta`。 |
| 证据文档 | 本文、`M2_T2_IMPLEMENTATION_STATUS.md`、`docs/evidence/m2-t2-{milestone-validation.log,editmode-results.xml,milestones.png,dotnet-tests.log}`。 |

建议审阅顺序：里程碑 JSON/加载校验 → `MilestoneTracker` 提交与快照 → Orchestrator 上报时机 → HUD 队列/固定缓冲 → 探针统计口径与日志/截图。

## 4. 门禁与实测清单

| 项目 | 实际结果 |
|---|---|
| .NET Release NUnit | **154 passed，0 failed**。 |
| Tuanjie EditMode | **154 passed，0 failed**；XML `result="Passed"`，duration `3.2492956 s`，exit 0。 |
| check_architecture.py | PASS；6 asmdef、50 runtime C#、依赖方向 OK、0 redline。 |
| Python 工具测试 | Ran 9 tests，OK。 |
| 平台契约 | YooAsset 86 checks / EditorMock 27 / WeChat 92，PASS。 |
| 真实 GUI Play | exit 0；55 秒请求实际模拟 54.93 s；Assembled 4 / Launched 4 / Recovered 2 / Overflow 0；收入事件 18。 |
| 里程碑真实运行 | `ms_stratosphere` @ sim 16.002 s：`STRATOSPHERE`，+30.0 RP，累计 ×3.00，unlocked=2，features=`RECOVERY_FACILITY,MANUAL_FLIGHT_REWARD_BOOST`。 |
| 稳态渲染 | 预热后非截屏窗口 Batches/Draw Calls 峰 **37 / 37**，终帧 33/33；30.2 s 样本 34/34。 |
| 全观测峰值 | 155/155 @16.219 s，处于探针 16.07 s 截图的 0.75 s 捕获窗口；不计入稳态值，详见下节。 |

`git diff --check` 干净；工作树最终字体资产已还原。真实验证日志和 XML 归档，仅规范化文件行尾空白，未改测量结果；未用纯 .NET 结果替代 Unity 结果。

## 5. 已知风险与后续动作

- **稳态口径需准确引用。** 37 是剔除 7 s 预热与探针 PNG 捕获窗口后的逐帧峰值；未筛帧峰值为 155，时间紧邻 `ScreenCapture.CaptureScreenshot`。这不足以声称游戏每帧（包括截图工具）都 <60，也没有微信真机渲染认证。若验收要求包含所有工具帧，应把截屏移到独立进程或关闭自动截屏另跑长测。Reserved 三个可见样本为 441,892,864 B，但 Managed 从 688,996,352 到 762,437,632 B，未做更长时间的托管/原生泄漏归因。
- **报告时长有限。** 55 秒真实运行足以观察一次里程碑、多轮五段入轨和恢复，不等于 10 分钟 soak。更快升级/更高等级的连续解锁由纯模拟测试覆盖；队列满行为由单元测试覆盖，默认配置不会达到容量上限。
- **高度是游戏模型。** 当前由火箭自动高度和五段进度线性映射，不是连续轨道仿真；它只用于门槛与展示，不改变入轨概率、阶段收益或飞行时长。深空 55,000,000 km 与火星项绑定，是本次外置的可调设计参数。
- **零 GC 与编辑器限制。** 新文本写入固定缓冲，标签为常量映射，庆祝队列预分配；解锁提交时为不可变事件快照分配数组。没有声称整个进程或玩家构建零分配；TMP `UNITY_EDITOR` 分支与宿主开销未在本次重新认证。
- **兼容边界。** 配置 schema 仍是 v1，但深空里程碑现在必须带正 `targetAltitudeKm` 并参与严格升序检查；依赖旧 DEEP_SPACE 省略高度夹具的外部工具需同步。`UnlockExplicit` 是管理/兼容入口，可能跳过较早目标，正常飞行只用 `ReportAltitude`。不包含跨会话存档、M2-T3 或其他新任务范围。
- **输入验收。** 本轮 GUI 为真实播放自动化，没有逐按钮模拟点击；全按钮 UI 路径由 M2-T1 已合并的 75 秒交互证据和本轮真机 EditMode 回归覆盖，不能把本轮写成新增触控测试。

## 6. 复审命令

```bash
cd /Users/gary/Workspace/STARBASE
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
bash tools/ci/test_platform_contracts.sh
git diff --check
```

真实场景证据以归档的 [验证日志](evidence/m2-t2-milestone-validation.log)、[EditMode XML](evidence/m2-t2-editmode-results.xml) 和 [最终运行截图](evidence/m2-t2-milestones.png) 为准。
