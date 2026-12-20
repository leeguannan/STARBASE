# M3-T1 单场景飞行区域与相机协调实施状态

## 1. 交付范围

分支 `feat/m3-t1-flight-zone-camera` 在 `main@6156b4b` 上实现 M3-T1。全流程保持同一个 `01_SpaceportMain` 场景：`SpaceportRuntime` 始终推进同一个 `PipelineOrchestrator` 与 `SaveManager`，只切换拍摄目标、基地可见性与独立飞行布景。没有运行时 `LoadScene`、场景重载、额外模拟器或第二套经济账本。

```text
Base                                  Flight (own local origin 0,1000,0)
SpaceportWorldView / SpaceportStage   FlightZoneView / FlightZoneStage
        \                                      /
         ZoneCameraDirector: target, raw transition, eased pose
                          |
        one Camera / one orchestrator / one save manager
```

## 2. 配置与数据格式

`Assets/_Project/Configs/presentation.json` 新增根级 `flightZone`；`PresentationRules.FromJson` 在没有默认值时严格读取并验证数值、颜色、四档锚点与其他区间。`PresentationFlightZoneConfig` 不依赖 UnityEngine。外置参数包括：

| 类别 | 实际配置 |
|---|---|
| 独立坐标 | `origin=(0,1000,0)`；飞行相机局部 `(0,0.04,-6.8)`、`tiltDeg=0`、正交尺寸 `3.35` |
| 过渡与输入 | `transitionDurationSec=0.72`、`commandDebounceSec=0.16`、`baseRevealProgress=0.24` |
| 高度 | `altitudeStopsKm=[0,50,100,400]`、`altitudeFollowTravel=1.65`、`altitudeFollowResponseSec=0.14` |
| 微震 | `shakeAmplitude=0.022`、`shakeFrequencyPrimaryHz=7.3`、`shakeFrequencySecondaryHz=11.7`、`shakeSecondaryRatio=0.42` |
| 推进视觉 | `thrustPulseAmplitude=0.08`、`thrustPulseHz=18` |
| 大气 | `atmosphereDistance=18`、`atmosphereMargin=1.08`、`starVisibilityStart=0.36`、`starVisibilityFull=0.82`、`starDensity=30`、`starSeed=4.37`、`starBrightness=0.9`、`limbRevealStart=0.45`、`limbRevealEnd=0.92` |
| 颜色 | 海蓝、平流层钴蓝、近太空深黑、深空纯黑各自 Top/Horizon；`limbCore/limbGlow/limbPlanet/star` 独立配置 |

`NormalizeAltitude` 使用四档等速分段：`0→0`、`50→1/3`、`100→2/3`、`400→1`，输入 clamp 到 `[0,400]`。它先验证全部锚点有限且严格递增，再计算；无效数组、非有限高度有明确拒绝行为。

## 3. 相机、区域与渲染

- **纯 C# 协调器。** `Gameplay/Camera/ZoneCameraDirector.cs` 只负责目标状态、冷却、线性过渡进度、Smoothstep 缓动、跟随响应、四档归一化、确定性微震、可见性判定与 `ZoneCameraPose`。`Tick(dt)` 非正或非有限时不变；`RequestZone` 对同区、在途、冷却中返回 false；返回 Base 后缓动归零并精确恢复基座机位。
- **独立飞行布景。** `Presentation/Views/FlightZoneView.cs` 只创建根节点、一个 URP 大气背景 Quad 与一套复用的 `RocketAssembler` 火箭。它不引用 `SpaceportWorldView` 的池对象。`SpaceportRuntime.UpdateZonePresentation` 将 director 的 pose 写入唯一 URP 相机；`SpaceportWorldView.SetStageVisible` 按导演的可见性控制基地根节点。飞行区节点仅负责渲染，不拥有模拟时钟或持久化。
- **当前火箭与模块复用。** 飞行火箭调用共享 `RocketAssembler.Apply`，读取 ActiveRocket.Tier 与 Engine/Tank/Fairing/Aerodynamics/Avionics 的实时等级，并订阅模块升级和世代切换事件以重新应用外形。推进时可点火，亦按平滑高度上移；模块变化不会重建整套火箭或干扰基地池。
- **URP Unlit 大气。** `Presentation/Art/Shaders/StageAtmosphere.shader` 是一个 `Starbase/StageAtmosphere`、`UniversalPipeline`、`SRPDefaultUnlit`、GLES3/WebGL2 兼容的 HLSL 片元着色器。`_AltitudeNormalized` 将四组 Top/Horizon 经相邻 `smoothstep` 混合，形成海蓝→钴蓝→近太空深黑→深黑的主色。程序星由两个无循环 hash cell 层组成，星点只在 `starVisibilityStart..Full` 渐显；底部 Earth Limb 由解析弧线、指数衰减 glow/core 与暗面组成，按 `limbRevealStart..End` 渐显。没有 Compute、VFX Graph、Geometry Shader 或逐像素循环。
- **稳定引用。** `StageMaterials` 运行时创建并持有大气材质，`Dispose` 成对销毁；自定义 Shader 已加入 `GraphicsSettings` 的 Always Included，并由 `StageAtmosphere.shader.meta` 的 GUID 引用，避免 Player 剥离。所有配置颜色与强度逐项传入材质。

## 4. 输入、遥测与持续入账

- **真实按钮。** `TelemetryHud` 的底部页签行在原有 FACTORY UPGRADES、ROCKET ASSEMBLER 之间加入同宽 `FlightZoneToggleButton`。Base 时文字 `FLIGHT ZONE`；Flight 或过渡时文字 `BASE` 并显示琥珀状态。它沿用 uGUI Button、GraphicRaycaster、真实 Image 命中与 ColorBlock；`BindZoneDirector` 只绑定一次并在 Dispose 成对移除。
- **固定缓冲。** 新 `Presentation/Telemetry/FlightZoneTelemetry.cs` 用调用方拥有的 `FixedTextBuffer` 写按钮/路线文案，再交 TMP `SetCharArray`。切换后仅当目标或过渡状态变化才重写按钮；Tick 不拼接字符串、不创建新集合。
- **同一模拟始终 Tick。** `SpaceportRuntime.Tick` 先推进 orchestrator，再推进导演、表现、HUD 与 SaveManager。无论飞行布景可见与否，模拟都不暂停。`UpdateZonePresentation` 不改变 RPM、发射收益、设施进度或随机源；纯测试用两个固定随机源实例对照，切区期间现金、科学、发射次数完全一致。
- **飞行入账修复。** GUI 验证发现发射阶段收入与回收阶段入账没有标记存档 dirty，导致仅仅观看飞行时磁盘快照滞后。`PipelineOrchestrator.HandleLaunchStageRevenue` 与回收入 handler 现在调用 `NotifyPersistentStateChanged()`，沿用 SaveManager 既有 2 秒事件节流/30 秒自动保存/OnAppHide 强存，不引入同步 I/O 到 Tick。

## 5. 最终验证

| 门禁 | 结果 |
|---|---|
| 纯 .NET Release build | exit 0，0 errors；[测试日志](evidence/m3-t1-dotnet-tests.log) |
| 纯 .NET NUnit | **174 passed / 0 failed / 0 skipped**，925 ms；新增 9 项 FlightZone 测试 |
| 真实 Tuanjie 编译 | exit 0，无 C#/Shader error；[日志](evidence/m3-t1-tuanjie-compile.log) |
| 真实 Tuanjie EditMode | **174 passed / 0 failed**，`result="Passed"`，3.1831847 s；[XML](evidence/m3-t1-editmode-results.xml) |
| 静态架构守卫 | PASS，6 asmdef、依赖方向 OK、60 runtime C#、0 redline；[日志](evidence/m3-t1-architecture.log) |
| Python guards | 9 tests OK；[日志](evidence/m3-t1-python-gates.log) |
| 平台契约 | EditorMock 27、WeChat 92、YooAsset 86 checks PASS；[日志](evidence/m3-t1-platform-contracts.log) |
| 官方微信转换导出 | Tuanjie `WXConvertCore.DoExport` 返回 `SUCCEED`、exit 0、0 个 `error CS`、0 个 `Shader error`；[日志](evidence/m3-t1-wechat-official-export.log) |
| 真实 GUI 飞行取证 | exit 0，真实指针 Raycaster 命中；[完整日志](evidence/m3-t1-gui-flight.log) |

GUI 取证由 `StarbasePlayProbe.BeginFlightZoneValidation` 驱动真实 Tuanjie 播放与渲染；`UpdateFlightZoneValidation` 用真实 EventSystem Raycaster 点击按钮，读取运行中材质 `_AltitudeNormalized`、实际 Camera、HUD TMP、账本与 PlayerPrefs 快照，并用 `ScreenCapture.CaptureScreenshot` 留存 2160×3840 截图。数值见下表：

| 真实观测 | Base | 0 km | 50 km | 100 km | 400 km | 返回 Base |
|---|---:|---:|---:|---:|---:|---:|
| 目标归一化 | — | 0.0000 | 0.3333 | 0.6667 | 1.0000 | — |
| 平滑归一化 | — | 0.0000 | 0.3322 | 0.6656 | 0.9989 | — |
| 材质 `_AltitudeNormalized` | — | 0.0000 | 0.3322 | 0.6656 | 0.9989 | — |
| 飞行箭体 Y 偏移 | — | 0.0000 | 0.5482 | 1.0982 | 1.6482 | — |
| 相机正交尺寸 | 6.000 | 3.350 | 3.350 | 3.350 | 3.350 | 6.000 |
| Batches / Recorder 报告 drawCalls | — | 9/9 | 9/9 | 9/9 | 9/9 | — |

Base `(0,0,-14)`、`tilt=8°`、`ortho=6`。点击飞行按钮后过渡中间样本 `raw=0.248` 对应 `eased=0.154`、`cameraZ=-12.889`、`ortho=5.591`，驱动器独立平滑；到达后实际相机约 `(0.004,1000.032,-6.800)`、`ortho=3.35`，与基地根节点分离。四个高度观测中微震只造成约百分之一米位置变化与约 0.03° 内姿态变化，材质严格跟随平滑高度。

真实入账区间（仍处 Flight）：模拟时间 `4.858→14.212 s`，现金 `$1,000→$3,970`，科学 `80→810`，发射 `0→1`，阶段收入事件 `0→1`，保存 `0→3` 次，PlayerPrefs 快照现金 `$3,970`。返回 Base 后同一场景、HUD `$3.97K`、模拟时钟继续至 `14.933 s`。全程 `loadedScenes=1`。完整截图：

[Base](evidence/m3-t1-base.png) · [0 km](evidence/m3-t1-flight-0km.png) · [50 km](evidence/m3-t1-flight-50km.png) · [100 km](evidence/m3-t1-flight-100km.png) · [400 km](evidence/m3-t1-flight-400km.png) · [返回 Base](evidence/m3-t1-return-base.png)

最终性能样本：飞行稳态批次峰值 **9**、全取证窗口峰值 **45**（包含同步截图与 Editor 诊断，低于 50）。Editor Recorder 的 GC 均值 `6479.6 B/frame`（窗口含启动与截图，不是微信真机稳态分配认证）；本任务未将此实测值声称为 `<1 KB/frame` 达标，后续如将 GC 红线扩展到飞行取证需独立稳态 Profiler 复测。

## 6. 边界

- 官方转换导出证明实际 WebGL2 游戏包包含 `Starbase/StageAtmosphere` 并成功完成，不等于已在微信开发者工具或真机目视认证无紫屏；真机 GPU/Shader 变体、内存和帧率仍需发布前验证。
- 官方 SDK 日志记录 `preprocessSymbols failed`（缺少可选 debug wasm symbols）及上游 URP/ParticleBaker 的既有 warning；最终转换 `SUCCEED`、无 C#/Shader error。未修改供应商 SDK 或压制这些非致命日志。
- 飞行高度是本演示的归一化渲染与相机输入，不新增轨道/再入模拟规则，也不改写既有里程碑/经济公式；真机触控、多分辨率布局与长期 soak 不属本轮认证。
