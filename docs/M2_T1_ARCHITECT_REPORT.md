# M2-T1 架构师验收报告

## 1. 结论与边界

M2-T1 的实现、真实 Tuanjie EditMode、真实 GUI 交互/截图、.NET 回归与静态门禁均已完成，可进入独立代码审阅。三厂全三轨与五模块升级均走真实领域扣费路径，HUD 没有私有账本；Tier I–IV 切换及模块升级在原对象池视图上更新 Socket 装配。

本次验收证据为 **75 秒**编辑器运行及四个世代/两页 HUD 的实际截图，不是长时间 soak、微信开发者工具或微信真机性能认证。渲染外观是完整的可运行程序化灰盒主链，不是 PRD 全部最终美术规格；详见第 5 节。

## 2. 关键设计与理由

1. **配置兼容优先。** 新模块规则加入已有 Pipeline 文档、视觉规则加入已有 Presentation 文档，既有五文档加载/YooAsset 包布局不需要新增资源文档或第六种 boot 依赖。旧字段和既有性能默认值保留，新 Fairing 只乘收益、不暗改旧基准高度/可靠性。
2. **领域唯一账本。** `PipelineOrchestrator` 管理模块等级、报价、原子购买及世代门槛；`ProductionFacility` 继续管理每厂 Speed、Benefit、Slot。新 HUD 只是投影与命令入口，因此直接领域测试、真实 GUI 点击与既定设施测试观察同一份状态。
3. **固定生命周期。** Socket/Rig 零件在对象池预热时构建，后续按缓存外观状态切换启用/材质/缩放。共享 URP 材质只有构造期创建并统一 Dispose；不通过按次实例化、改共享材质颜色副本或新运行时集合制造泄漏面。
4. **可读性先于反射式格式化。** `TelemetryViewModel` 用固定缓冲承载新增火箭名称/高度/可靠性/收益；HUD 用分页复用同一底部抽屉，行状态与价格按等级/成本缓存。升级触发的刷新立即入账，不等待下一次生产周期。
5. **为预算缩小批次面。** 初版真实采样超过 `<60`，而不是把预算写成“应该够”。禁用重复装饰/环、点亮同一制导装饰后复测峰值 58；保留决定辨识度的轮廓/喷口/助推/舵/焰色。这个取舍是视觉简化，不回写任务数值。

## 3. 变更地图

| 层 | 主要变更 |
|---|---|
| 配置/规则 | `Configs/{pipeline,presentation,rockets}.json`；`RocketModuleRules.cs`、`PipelineRules.cs`、`PresentationRules.cs`、`RocketConfig.cs`。 |
| 纯模拟 | `PipelineTypes.cs`、`RocketPerformanceCalculator.cs`、`SimulationEvents.cs`、`PipelineOrchestrator.cs`：五轨、Fairing multiplier、两事件、世代门槛/切换。 |
| 表现装配 | `RocketRig.cs`、`RocketAssembler.cs`、`StageMaterials.cs`、`PooledViews.cs`、`SpaceportWorldView.cs`、`SpaceportRuntime.cs`：Socket、五档 hull、颜色/引擎/助推/尾焰/池生命周期。 |
| HUD/遥测 | `TelemetryViewModel.cs`、`TelemetryHud.cs`：固定缓冲、设施三轨、模块五轨、世代页签、notice 合并。 |
| 验证/工具 | `StarbasePlayProbe.cs`、`PipelineTestBed.cs`、新增 `RocketModuleUpgradeTests.cs`；Unity 自动生成 `.meta`。 |
| 证据/文档 | 本文、`M2_T1_IMPLEMENTATION_STATUS.md`、`docs/evidence/m2-t1-*`（真实日志、XML、六张 PNG）。 |

建议审阅顺序：配置与输入校验 → 模拟购买/性能 → Assembler 的位置/挂点 → HUD 的缓存失效/输入门槛 → 证据及长期性能边界。

## 4. 门禁与实测清单

| 项目 | 实际结果 |
|---|---|
| .NET Release NUnit | 146 passed，0 failed。 |
| 真机 EditMode | 146 passed，0 failed；XML duration 3.6438423 s。 |
| check_architecture.py | PASS；6 asmdef、46 runtime C#、0 redline、依赖方向 OK。 |
| Python 工具测试 | Ran 9 tests，OK。 |
| 平台契约 | YooAsset 86 checks / EditorMock 27 / WeChat 92，PASS。 |
| GUI 运行 | exit 0；sim 74.93 s；Assembled 24 / Launched 20 / Recovered 16 / Overflow 0；Revenue events 94。 |
| GUI 输入 | 三厂 65 次成功购买；五模块 13 次成功购买；四世代实际切换/渲染。 |
| 真实采样 | 预热后 Reserved 441,892,864 B 三个样本相同；Batches/Draw Calls 58/58、50/50、58/58；峰 58。 |

单测验证原子失败与事件，GUI 日志验证交互接线/账本与状态的耦合，截图验证实际呈现，静态门禁验证隔离与热路径禁项。字体运行期 atlas 变脏已还原，不纳入提交。

## 5. 已知风险与后续动作

- **性能证据时长/平台。** 75 秒编辑器数据只支持本次窗口预算结论；没有 `ProfilerRecorder` 逐帧最大批次包络，也没有微信真机 FPS/内存认证。若架构师要求与 M1-T4 相同的 10 分钟证据，需追加更长 GUI soak。
- **Editor GC 归因保持诚实。** 固定缓冲消除本项目格式化拼接，但 TMP 编辑器分支与宿主仍产生总分配；不能把该数写成玩家 GC=0。玩家构建需独立验证。
- **像素级美术简化。** 当前五档可区分且四代主色/几何/推力簇切换已实跑；没有制作完整 9/27/33 喷口、载人整流罩舷窗/逃逸塔、Starship 镜面不锈钢/隔热瓦。若 M2-T1 被按最终美术资产而非灰盒功能验收，这是明确缺口。
- **触摸/窗口适配。** 本次批处理 Screen 几何下 uGUI 物理射线对右列/下排的归一化有偏差，探针回退真实 Button 事件；实体触控/多分辨率命中回归未做。建议后续微信真机把该路径作为独立验收项。
- **世代状态与在制品。** 已发射/在制火箭保留定义；发射价值在组装时计算并冻结，其后的升级作用于当前活动配置/后续组装。Fairing 乘数来自活动火箭当前等级，跨世代共享研发等级是本次设计；若产品希望每火箭独立等级或仅在下次组装生效，需要单独规则变更。
- **行为兼容入口。** 旧的 `SelectRocket`/直接 Configure 仍为测试/模拟配置入口；正常 UI 用带门槛的 `TrySelectRocket` 和原子模块购买。不要把旧兼容入口误当新的可购买入口。

## 6. 复审用命令

```bash
cd /Users/gary/Workspace/STARBASE
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
python3 tools/ci/test_check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
git diff --check
```

真实场景证据以归档日志和 [EditMode 报告](evidence/m2-t1-editmode-results.xml) 为准；截图位于同一证据目录。
