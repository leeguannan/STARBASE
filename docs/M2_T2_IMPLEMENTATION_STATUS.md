# M2-T2 收入飘字与里程碑庆祝实施报告

> 基线：`main` 的 M2-T1 合并提交 `b7d5273`（PR #7）；开发分支 `feat/m2-t2-revenue-milestones`。
> 环境：Apple Silicon macOS、Tuanjie 2022.3.62t20、URP、TextMeshPro 3.0.9。以下均为本轮真实输出；编辑器测量不等价于微信真机认证。

## 1. 交付范围

| 工作流 | 状态 | 可核验结果 |
|---|---|---|
| 里程碑顺序解锁 | 完成 | 纯 C# `MilestoneTracker` 按外置高度门槛与配置顺序提交，单次上报可连续解锁多个目标；重复/较低高度不回退、不重发奖励。 |
| 永久奖励与事件 | 完成 | 每项奖励先乘入 `Economy.MilestoneMultiplier`、增加科学，再发布带累计快照的强类型事件；旧里程碑兼容入口继续可用。 |
| 五段收入飘字 | 完成 | `ignition`、`mach_1`、`max_q`、`staging`、`orbit_insertion` 映射为 LIFTOFF、MACH 1 BREACH、MAX-Q、STAGE SEPARATION、ORBIT INSERTION，加实际到账金额。 |
| 里程碑庆祝 | 完成 | 顶部显示最高高度、下一目标、累计倍率与进度条；解锁横幅经固定容量 FIFO 逐条播报，不覆盖尚未展示的庆祝。 |
| 表现与预算 | 完成本次窗口验证 | 新格式化写入固定缓冲；预分配庆祝槽与横幅；共享材质开启 GPU instancing。55 秒真实 GUI 的稳态 Batches/Draw Calls 峰值 **37 / 37**。 |

## 2. 数据与模拟

- `Configs/milestones.json` 保留原中文 `name` 与顺序，追加 ASCII `displayName` 供 HUD 使用。目标依次为平流层 50 km（×1.5、30 RP）、卡门线 100 km（×2.0、80 RP）、LEO 400 km（×2.5、200 RP）、轨道空间站 420 km（×3.0、500 RP）、GEO 35,786 km（×3.5、1,000 RP）、地月转移 384,400 km（×4.0、2,800 RP）、火星转移 55,000,000 km（×5.0、10,000 RP）。科学、倍率和解锁 feature 均未重写。
- `MilestoneConfig` 要求所有门槛都有正的高度；`ConfigLoader.LoadMilestones` 同时验证配置严格升序。这样深空项也由同一个有序高度状态机管理，而不留下没有触发入口的目标。旧夹具中缺少该字段的深空项已同步更新。
- `MilestoneTracker(table, economy)` 是唯一新进度账本：保存已解锁 id、feature、历史最高高度；`NextMilestone` 返回首个未解锁项；`ReportAltitude(altitudeKm,eventTimeSec)` 仅接受有限非负输入，更新单调最大值并按配置顺序解锁所有达到门槛的项。`UnlockExplicit(id,eventTimeSec)` 保留给显式管理与旧兼容路径，不伪造飞行高度。
- 每项提交使用既有 `MultiplyMilestoneIncome` 与 `CreditScience`，余额生效后才发布 `OnMilestoneUnlocked`。事件包含配置、序号、触发时间、最高高度、累计倍率、已解锁数量以及 **独立的 id/feature 数组快照**；稍后的解锁不会改写先前事件。数组分配只发生在具有实际状态变化的解锁提交，不在 Tick、渲染或 HUD 刷新中发生。
- `PipelineOrchestrator` 委托 tracker；保留 `UnlockedMilestones`、`UnlockedCount`、`IsMilestoneUnlocked`、`TryUnlockMilestone` 及旧里程碑方法的行为。`RocketInstance.AutomaticHeightKm` 在组装时冻结本次飞行自动高度，避免用后来升级的火箭等级虚构旧飞行高度。最终入轨事件前按该火箭的自动高度上报；中间收入节点按 `launchStages.offsetSec / 最大 offset` 比例上报。最终节点保留既有 `IsFinalStage`，归为 `orbit_insertion`，避免末节点被重复计入。
- 本条解锁链不改既有五段分成比例、延迟、回收率、组装、设施或火箭模块公式，也不新增存档格式；跨会话持久化属于后续任务。

## 3. HUD、飘字与生命周期

- `LaunchStageTelemetry` 是阶段 id 到固定 HUD 标签的单点映射；未知 id 回退 `LAUNCH STAGE`。`PooledPopupView.WriteStagePayout` 通过 `FixedTextBuffer` 写标签、分隔符和 `AppendCurrency`，然后直接 `TMP_Text.SetCharArray`。`SpaceportWorldView` 的旧 `"+", amount` 飘字改为传入 `StageId`，不拼接临时字符串。
- 顶部 `MilestoneProgressPanel` 为 `presentation.json.milestoneHud` 驱动：`panelGap=8`、`panelHeight=116`、`progressBarHeight=12`、`bannerHeight=78`、`celebrateDurationSec=2.4`、`celebrateQueueCapacity=8`。文本为 `ALTITUDE RECORD // NEXT MILESTONE // TOTAL PAYOUT` 与 `PEAK … // NEXT … // TOTAL …`；有里程碑完成时进度条和摘要切换为完成色。未完成显示下一高度，全部完成显示 `ALL MILESTONES COMPLETE`。
- `TelemetryViewModel` 为最高高度、下一目标、总倍率、进度、完成状态增加变化检测与固定缓冲；这些字段只在真实变化时标脏。HUD 继续沿用现有约 0.1 秒刷新节拍，无逐帧反射或格式化。
- 池预热时一次创建 `celebrateQueueCapacity` 个槽，每槽一个 128 字符 `FixedTextBuffer`；`MilestoneCelebrationQueue<T>` 的数组、头尾索引预分配。`MilestoneCelebrationFormatter.Write(ref destination, displayName, scienceReward, totalMultiplier)` 产生类似 `MILESTONE  STRATOSPHERE  //  +30 RP  //  TOTAL 3.00x` 的文本，HUD 再以 `SetCharArray` 上屏。
- `TelemetryHud` 绑定 `OnMilestoneUnlocked`，用环形槽复用文本存储；`MilestoneCelebrationQueue` 保序不覆盖。`Tick` 以 `UnscaledDeltaTime` 推进，空闲时取队首，显示 `celebrateDurationSec` 后隐藏并继续下一条。横幅和槽只预建一次；退订与 Canvas 销毁进入既有 `Dispose` 路径，不新增材质或字体运行时实例。
- 阶段飘字原宽度只有参考屏的一半，首轮真实截图显示 `MACH 1 BREACH +$…` 截断；最终改为 `ReferenceWidth - 2*SideMargin`，复测同一阶段完整显示 `MACH 1 BREACH  +$396.00`。庆祝横幅临时覆盖世界层顶部属于瞬时叠加，不占据或重排世界节点。
- `StageMaterials` 将共享材质 `enableInstancing` 从关闭改为开启；没有逐对象克隆材质、修改共享材质实例或新增每帧集合。火箭装配、三轨设施 HUD 与池均沿用 M2-T1 实现。

## 4. 实际验证

| 门禁 | 结果 |
|---|---|
| .NET Release NUnit | **154 / 154 通过**，0 failed；[测试输出](evidence/m2-t2-dotnet-tests.log)。 |
| Tuanjie EditMode | **154 / 154 通过**，`result="Passed"`，XML duration `3.2492956 s`；[EditMode XML](evidence/m2-t2-editmode-results.xml)。 |
| 架构守卫 | PASS：6 asmdef、依赖方向 OK、50 runtime C# 文件扫描、0 redline；Data/Simulation 仍禁 UnityEngine。 |
| Python CI 工具测试 | 9 tests，OK。 |
| 平台契约 | YooAsset 86 checks、EditorMock 27、WeChat 92，全部 PASS。 |
| 真实 GUI Play | exit 0；请求 55 s，实际模拟 **54.93 s**，Assembled 4 / Launched 4 / Recovered 2 / Overflow 0，收入事件 18；[完整验证日志](evidence/m2-t2-milestone-validation.log)。 |
| 真实 GUI 里程碑 | 模拟 16.002 s 解锁 `ms_stratosphere`；事件 `STRATOSPHERE`，+30.0 科学，累计 ×3.00，解锁数 2（含引导已解锁的卡门线），最高高度最终 211.20 km。 |
| 最终截图 | [里程碑与五段收入运行截图](evidence/m2-t2-milestones.png)，2160×3840；顶部进度 `PEAK 84.5 KM // NEXT 400 KM // TOTAL 3.00x`、庆祝横幅、完整 `MACH 1 BREACH +$396.00` 和 M2-T1 抽屉同屏。 |

新增的 `MilestoneTrackerTests` 与 `MilestonePresentationTests` 覆盖：顺序/一次跨多档/重复与倒退幂等/未知或非法输入；累计倍率与科学、奖励事件在账本生效后发出、不可变快照；ASCII 展示名、固定缓冲格式化及复用；队列满不覆盖、FIFO、环回；真实配置下遥测从引导态到完成态、进度和倍率。旧配置/长跑测试同步适应深空门槛与额外事件，全部回归通过。

## 5. GUI 实测时间线

| 模拟时刻 | 实际观察 |
|---|---|
| 14.000 s | 首枚 `tier_2_falcon_ix` 的 `ignition` 到账 `$264.00`；由已引导解锁的卡门线 ×2 计。 |
| 16.000 s | `mach_1` 到账 `$396.00`；自动化高度比例越过 50 km，`ms_stratosphere` 在同一模拟时刻按顺序提交 ×1.5、+30 RP，累计倍率 ×3.00、科学 110.0。HUD 立即显示新永久倍率。 |
| 18/20/22 s | `max_q` `$528.00`、`staging` `$660.00`、`orbit_insertion` `$792.00`；金额随 ×3.00 更新。 |
| 26–34/38–46/50–54 s | 后续三枚重复完整五段流程；每次现金、倍率与阶段飘字来自同一领域事件。 |
| 16.07 s | 探针等待首条庆祝横幅入画后保存真实 PNG；截图读到完整标签/金额及里程碑进度。 |

本次 GUI 是真实 Play Mode 的自动播放验证，没有模拟鼠标逐按钮点击；三轨按钮与模块/世代人工交互证据属于已合并的 M2-T1，本次回归由真实 EditMode 与运行启动共同覆盖，不冒充新增触摸验收。

## 6. 批次与内存口径

- **稳态结果**：`RenderStats` 逐帧累计，预热 7 s 后且不处于探针图片捕获窗口时，Batches/Draw Calls 峰值 **37 / 37**（24.920 s），终帧 **33 / 33**，<50 目标且 <60 硬上限。30.2 s 样本 Batches/Draw 34/34、Managed 688,996,352 B、Native 175,654,033 B、Reserved 441,892,864 B；终帧 Managed 762,437,632 B、Native 178,253,485 B、Reserved 441,892,864 B。Reserved 持平而 Managed 有上升，不能仅凭这一窗口认证无长期托管堆积。
- **全观测峰值必须单列**：同一轮包含探针截屏时，5 s 后未筛帧的观测峰值为 **155 / 155**，时间 16.219 s；探针在 16.07 s 调用了 `ScreenCapture.CaptureScreenshot`，并排除其后 0.75 s 的捕获窗口。因而 37 只代表稳态游戏帧口径，不能写成“本进程所有帧包括编辑器截图都不超过 60”。此前未开启 instancing 的 M2-T1 曾以周期采样测试并优化到 58；本轮新逐帧统计捕获了工具阶段的额外批次面，已如实披露。
- 字体资产由编辑器运行时动态扩充后变脏，最终已还原且不纳入提交。TMP 的 `UNITY_EDITOR` 路径与编辑器宿主分配限制与 M1-T4/M2-T1 相同；本轮没有新增玩家构建零 GC、微信真机 FPS 或 10 分钟 soak 结论。

## 7. 复审入口

```bash
cd /Users/gary/Workspace/STARBASE
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
bash tools/ci/test_platform_contracts.sh
git diff --check
```
