# M3-T1 架构师验收报告

## 1. 结论

M3-T1 已完成：在零 `LoadScene` 的单场景内实现 Base/Flight 独立制作坐标、0.72 秒平滑相机过渡、0.16 秒快速输入防抖、四档高度驱动的相机/箭体跟随与微震、URP Unlit 纯着色器大气背景，以及复用的当前世代/五模块火箭表现。Flight 可见期间同一个模拟与存档管理器继续 Tick，真实 GUI 现金 `$1.00K→$3.97K`、快照现金 `$3,970`，返回 Base 后 HUD 立即对齐且全程仅一个已加载场景。

最终 **.NET 174/174、真实 Tuanjie EditMode 174/174**；架构、Python、平台契约全部 PASS。官方 Tuanjie 微信 SDK 转换导出返回 `SUCCEED`，日志 C#/Shader error 为 0，实际导出数据包含自定义 Shader。四档真实截图和 Batching 读数已归档。可进入独立架构/产品审阅；微信真机视觉与性能未认证，详见风险。

## 2. 关键设计与理由

1. **状态与引擎分离。** `ZoneCameraDirector` 在 `Starbase.Gameplay` 内只用 BCL，不引用 `UnityEngine`。目标、冷却、原始进度、缓动、归一化、响应、微震与可见性全部是确定性纯状态，因此 .NET NUnit、EditMode 与真实播放共用同一实现；Unity 适配只读取 `CurrentPose` 和 `IsBaseStageVisible`。
2. **专名区分“逻辑切区”与“视觉已到达”。** `TargetZone`/raw progress 决定目标输入与可见性切换，`IsAtBase/IsAtFlight` 只在 raw 到位时成立。`IsBaseStageVisible` 在 Flight 目标一开始即隐藏基地，`IsFlightBackdropVisible` 仅在 target=Flight 或 Base 返程 raw>0.24 显示飞行布景，避免 Base→Flight 长时间半透明重叠和往返突帧。
3. **独立坐标而非挪动基地。** Flight 根节点位于自己的 `(0,1000,0)`，大气在独立 z=18 平面，箭体为其子节点；相机位置、倾角、正交尺寸成为导演输出。基地保留原资源池与世界坐标，隐藏其根节点即可，故无合并火箭池、引用丢失或位置复原成本。
4. **渲染跟进高度，模拟不跟高度。** 高度输入只改变归一化/平滑着色、相机跟随、箭体 Y 偏移与视觉推力；不调用 `ReportAltitude`，也不触碰经济、设施、升级、回收或存档账本。测试因此可断言 Flight 与 Base 对照账本逐位一致，GUI 又将轨道里程碑作为显式测试输入与收入区分。
5. **用配置与固定缓冲守预算。** 新相机/大气/颜色参数全进 `presentation.json` 并由 `PresentationFlightZoneConfig` 校验。按钮文字用 `FixedTextBuffer` + `SetCharArray`，只在状态变化重写；导演 `Tick` 与飞行 View `Tick` 不创建集合、字符串或材质。实测飞行稳态 9 batches，整体取证峰值 45<50。
6. **Shader 单一职责并有防剥离。** 一个 URP Unlit Pass 同时计算四段天空、程序星和地球弧光；无后处理堆栈、相机 Specialty、Compute/VFX、几何着色器或像素循环。`StageMaterials` 运行时持有材质，`GraphicsSettings` 常驻列表和 meta GUID 保证打包引用。官方导出数据内可检出 `StageAtmosphere`。
7. **发现入账滞后后从领域边界修复。** 真 GUI 首次发现飞行时现金涨而存档没涨。没有让探针/UI 手动存盘，也没有在表现层加钱：在 `PipelineOrchestrator` 的发射阶段收入和回收结算成功路径发布既有持久状态变化事件，由 SaveManager 的节流、周期保存和强存统一负责。纯测试加强为直接断言飞行阶段已生成含新收入的快照。

## 3. 变更地图

| 区域 | 变更与职责 |
|---|---|
| 配置/数据 | `Configs/presentation.json`、`Data/Configuration/PresentationRules.cs`：根级 flightZone 的坐标、时长、锚点、跟随、微震、推进脉冲、星/弧参数、四色梯度，加载严格校验。无新 schema 版本，存档结构不变。 |
| 纯协调 | 新增 `Gameplay/Camera/ZoneCameraDirector.cs`（`StageZone`、`ZoneCameraPose`、四档归一化、防抖、平滑过渡、跟随微震、可见性）。 |
| 飞行表现 | 新增 `Presentation/Views/FlightZoneView.cs`：独立节点、大气 Quad、一次 Build 的火箭 rig、共享 assembler 实时 Apply、推进脉冲、事件同步、Dispose。`StageMaterials.cs` 增大气材质与销毁；`SpaceportWorldView.cs` 暴露共享 assembler 并支持隐藏根节点。 |
| GPU | 新增 `Art/Shaders/StageAtmosphere.shader` 与 .meta；`ProjectSettings/GraphicsSettings.asset` Always Included 增加 GUID。 |
| 运行时 | `SpaceportRuntime.cs` 组合导演/飞行 View；每 Tick 先模拟再更新相机/可见性/表现/HUD/存档；`Bind` 接轨火箭升级与世代事件；`Dispose` 对称释放。 |
| HUD/遥测 | 新增 `Presentation/Telemetry/FlightZoneTelemetry.cs`；`TelemetryHud.cs` 的三等分底部页签行加入真实 FLIGHT ZONE/BASE 按钮、状态颜色、缓存刷新、绑定生命周期。 |
| 模拟持久化 | `PipelineOrchestrator.cs` 发射阶段收入、回收成功入账均发布 `OnPersistentStateChanged`；不改变计算公式。`Presentation/Boot/GameBootFactory.cs` 可选注入 `IRandomSource`，供双实例等价测试；旧调用兼容。 |
| 测试/工具 | 新增 `Tests/EditMode/FlightZoneTests.cs` 9 项并纳入 .NET csproj；`StarbasePlayProbe.cs` 增加真实 GUI 四档/过渡/回程/存盘取证菜单；测试用固定随机源与假平台。 |
| 证据/交接 | 本报告、`M3_T1_IMPLEMENTATION_STATUS.md`、`docs/evidence/m3-t1-*` 的 15 份日志/XML/截图。 |

建议审阅顺序：`ZoneCameraDirector.cs` → `FlightZoneView.cs` → `SpaceportRuntime.UpdateZonePresentation` → `StageAtmosphere.shader` / `StageMaterials` → `PipelineOrchestrator` 入账通知 → `TelemetryHud` 按钮 → `FlightZoneTests` 与 GUI 日志。

## 4. 验收证据

| 项目 | 最终实际结果 |
|---|---|
| .NET Release | 174 passed、0 failed、0 skipped、925 ms；[日志](evidence/m3-t1-dotnet-tests.log)。 |
| 真实 Tuanjie EditMode | 174 passed、0 failed、inconclusive=0、skipped=0，3.1831847 s；[XML](evidence/m3-t1-editmode-results.xml)。 |
| Tuanjie 编译 | exit 0，无 C#/Shader error；[日志](evidence/m3-t1-tuanjie-compile.log)。 |
| 架构/Python/契约 | 6 asmdef、60 runtime、0 redline；Python 9 OK；EditorMock 27、WeChat 92、YooAsset 86 checks PASS；[架构](evidence/m3-t1-architecture.log)、[Python](evidence/m3-t1-python-gates.log)、[契约](evidence/m3-t1-platform-contracts.log)。 |
| 防剥离与官方导出 | `WXConvertCore.DoExport` 返回 `SUCCEED`、exit0；clean 日志 `error CS`=0、`Shader error`=0；[日志](evidence/m3-t1-wechat-official-export.log)。导出 `webgl/Build/webgl.data` 与 `49070375ce18d5b7.data.bin` 可检出 `StageAtmosphere`。 |
| GUI 真实按钮 | 点击 FLIGHT ZONE：`accepted=True raycastHit=True hits=FlightZoneToggleButton`；点击 BASE：`accepted=True raycastHit=True`；[完整日志](evidence/m3-t1-gui-flight.log)。 |
| GUI 四档 | 材质实际 `0/.3322/.6656/.9989` 对应平滑高度；跟随偏移 `0/.5482/1.0982/1.6482`；四档 Batches 均 9。截图 [0km](evidence/m3-t1-flight-0km.png)、[50km](evidence/m3-t1-flight-50km.png)、[100km](evidence/m3-t1-flight-100km.png)、[400km](evidence/m3-t1-flight-400km.png) 均为真实 2160×3840 输出。 |
| GUI 入账与回程 | 飞行 entry `cash1000 science80 saves0 launches0 sim4.858` → `cash3970 science810 saves3 storedCash3970 launches1 sim14.212`；回 Base pose `(0,0,-14)`/ortho6/HUD `$3.97K`；`loadedScenes=1`。 [Base](evidence/m3-t1-base.png)、[返程](evidence/m3-t1-return-base.png)。 |
| 性能 | 飞行稳态 Batches 峰9、drawcalls峰9；全程样本峰45/45<50（含截图窗口）。Editor Recorder 在9709个飞行帧上的 GC 均值为6479.6 B/frame，仅诊断窗口，不作真机<1KB认证；详见实施状态。 |

真实取证由最终生产代码运行 Tuanjie 编辑器播放/渲染并操作 uGUI，而非纯模型仿真截图。四档由验证钩子设置高度输入，不宣称完成真实长时间轨道飞行。

## 5. 风险、取舍与未认证边界

- **微信真机未认证。** 官方微信转换导出成功并检出 Shader 名称/产物；未在微信开发者工具/真机肉眼确认 GIF/游戏画面无紫屏，也未测真机帧率、带宽、内存与 WebGL2 特定 GPU 的精度。官方导出日志的 `preprocessSymbols failed` 是非致命 debug symbols 警告，供应商 URP/ParticleBaker warnings 非新增 Shader 错误；上线前仍应真机验证。
- **性能结论范围。** Batches<50 在真实 Editor 取证窗口成立；稳态9远低于峰值45。峰值含 ScreenCapture/Recorder/诊断，并非游戏典型帧。Editor GC 实测均值高于1KB/frame；未做独立稳态 Player 分配或长时间 soak，不将本次任务完成扩大成所有性能红线都已认证。
- **HUD 占据下部区域。** 大气星空/Earth Limb 在现有 HUD 空隙和底部背景可见，并未为飞行新建沉浸式全屏 HUD。截图确认四档差异；若产品期望隐藏升级抽屉以获得更大太空视野，应另立 UI 交互需求，不应误称已实现全屏无 HUD。已有顶部里程碑横幅文字 ellipsis 截断不是本轮引入，未改其逻辑。
- **视觉高度是表现输入。** 归一化仅由四档配置驱动，不代表实际轨道力学、再入、相机碰撞或飞行玩法已完成；任一调用者可在测试/未来玩法中更新高度，跨区不自动入账高度里程碑。
- **PC/Editor 与 WebGL 浮点差异。** 相机/星点采用单精度 Material 传参、双精度导演；GLES 浮点误差可能令星点位置、亮度/弧光有轻微差别，四档比例与语义恒定。没有新增每帧材质实例，但真实设备 shader variant 和填充率仍需验证。
- **变更面。** 为让入账快照不再滞后，额外在 Orchestrator 的两条入账路径发布已有持久变化事件，可能提高保存频度，但受既有节流/周期管束；回归包括 SaveManager 旧测试。测试 csproj 新增纯 Gameplay/Camera wildcard link，生产依赖方向未放宽。

## 6. 复审命令

```bash
cd /Users/gary/Workspace/STARBASE
dotnet build tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore -t:Rebuild
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-build
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py'
bash tools/ci/test_platform_contracts.sh
'/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie' -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults /tmp/starbase-m3t1-editmode.xml -logFile /tmp/starbase-m3t1-editmode.log
'/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie' -batchmode -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbasePlayProbe.BeginFlightZoneValidation -logFile /tmp/starbase-m3t1-gui.log
'/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie' -batchmode -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseBuildValidator.ExportWeChatMiniGame -logFile /tmp/starbase-m3t1-wechat-export-clean.log
git diff --check
```

证据以归档日志/XML 为准；动态 TMP 字体 atlas 在取证后已还原，未纳入功能提交。
