# M6-T1 简洁海岸星港与五阶火箭 · 验收报告

日期：2026-12-21　分支：`feat/m6-t1-clean-world-rockets`　范围：Presentation / 美术配置 / 发布策略 / 真实 Play Mode 验收探针。未改动 `Starbase.Simulation`、`Starbase.Data` 或玩法数值。

## 1. 交付结果

| 项目 | 实现与实测 |
| --- | --- |
| 海岸基地 | 晴空海面、暖米沙岸、浅灰混凝土、珍珠白 VAB、蓝橙标识、深蓝亮青机库门、红航标；钢灰主塔 + 橙色发射臂 + 两座白色低温储罐。 |
| 回收船 | 右海深灰 ASDS，白边甲板、白黄同心圆、X 靶、红色信标，独立轻浮动画；不再与轨道站重叠。 |
| 轨道站 | 基地只展示地面设施；轨道站只在 Flight 阶段显示，并挂在飞行舞台下。 |
| 火箭 | `CleanMeshes` 程序化旋转体：16 段以上平滑头锥、圆润整流罩、钟形喷口、共享尾焰网格。T1–T5 配色、箭体高度、发动机/助推器、栅格翼、天线与传感器随真实等级/模块装配。T1–T3 暖金橙尾焰，T4–T5 冷蓝紫尾焰。 |
| 材质与灯光 | 新 `Starbase/CleanLit`（暖白主光、天蓝/暖地半球、Fresnel、适度高光）与 `Starbase/CleanGlow`（线性渐变、透明尾焰/雾/云）；旧 URP 材质保留兼容，`Starbase/StageAtmosphere` 航高渐变继续用于飞行背景。 |
| 动态效果 | 低温雾采用 6 团浅白冷雾，扩张后平滑淡出；尾焰持续脉冲。飞行背景从海蓝→平流层→近地深蓝→星海，保留星点、地球临边与高空推进效果。 |
| 飘字 | 货币/阶段飘字五段错峰：出现、错层上浮、放大、尾段淡出；复用池与 `FixedTextBuffer`，无逐帧字符串分配。 |

### 真团结 Play Mode 截图（2160 × 3840，`ScreenCapture` 2× 超采样）

1. [基地自然运行：T2 FALCON IX 从海岸工位点火](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-01-coastal-launch.png>)。真实 HUD 与真实运行事件；可见机库、塔架、双储罐、ASDS、尾焰与六团渐隐冷雾。
2. [单拇指手动上升：396 km / Hot Staging](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-02-manual-ascent.png>)。真实 `ManualFlight` 流程，S 级、396 km；深蓝星海、地球临边与冷色过渡。
3. [T1–T5 舰队陈列](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-03-fleet-t1-t5.png>)。在真实 Play Mode 内暂停实时舞台，以同一量产 `RocketAssembler`、材质、灯光和相机拍摄的对照陈列，用于同时检查五阶轮廓/涂装/尾焰。此张为探针布景，不是五枚同时运行的游戏状态。

截图最终文件由探针的 `m6-t1-natural-12.98.png`、`m6-t1-flight-high.png`、`m6-t1-fleet-t1-t5.png` 原样归档为上述三个交付名；探针日志保留原始采集名。

## 2. 代码与资产

| 文件 | 变更 |
| --- | --- |
| `Assets/_Project/Scripts/Presentation/Views/CleanGeometry.cs` | 新增共享程序化几何：倒角圆柱/储罐、卵形头锥、钟形喷口、暖/冷尾焰，以及提交后按材质合并的批处理网格。 |
| `Assets/_Project/Scripts/Presentation/Views/CleanCoastArt.cs` | 新增海岸基地整体构建：天空、三到四团缓动白云、海面波纹/岸线白边、洁净机库与工位、塔架/储罐、ASDS 同心靶及轻浮。 |
| `Assets/_Project/Art/Shaders/CleanLit.shader`、`CleanGlow.shader` | 新增轻量 URP 兼容着色器；无实时阴影、无后处理依赖，适配 WebGL2/竖屏。 |
| `Assets/_Project/Scripts/Presentation/Views/StageMaterials.cs` | 切换清洁材质；保留旧属性名与 `Atmosphere`；统一线性色与材质生命周期。 |
| `Assets/_Project/Scripts/Presentation/Views/RocketAssembler.cs`、`RocketRig.cs` | 用自定义网格和批处理替代逐零件 Primitive；保留等级、模块、载人、载人逃逸塔等装配语义。 |
| `Assets/_Project/Scripts/Presentation/Views/PooledViews.cs` | 增加尾焰长度/径向节流与固定喷口锚点；飘字池增加缩放、颜色、车道与生命周期字段。 |
| `Assets/_Project/Scripts/Presentation/Views/SpaceportWorldView.cs`、`FlightZoneView.cs` | 新海岸舞台、VAB 进度条、冷雾淡出、尾焰脉冲锚定、飞行姿态；旧事件/对象池/落地与回收流程保留。 |
| `Assets/_Project/Scripts/Presentation/Views/OrbitalStationView.cs`、`SpaceportRuntime.cs` | 轨道站仅飞行显示并跟随飞行舞台；更新呈现绑定。 |
| `Assets/_Project/Scripts/Presentation/HUD/TelemetryHud.cs` | 五段错峰飘字；仍为零新分配的池化文本更新。 |
| `Assets/_Project/Configs/presentation.json` | 新基地相机/工位/回收船坐标与清新色板；保留 HUD 现有深蓝仪表主题及交互布局。 |
| `Assets/_Project/Settings/release_policy.json`、`Assets/_Project/Shaders/StarbaseLockedVariants.shadervariants`、`ProjectSettings/GraphicsSettings.asset` | 锁定 CleanLit/CleanGlow 变体并登记预载；共 7 个运行着色器变体。 |
| `Assets/_Project/Scripts/Editor/M6T1VisualProbe.cs`、`StarbaseCrewedProbe.cs` | 真实 Play Mode 截图/性能探针；同步旧探针到新 `RocketRig` 接口，避免编译回归。 |

## 3. 真实验收与回归修复

- **首轮截图发现真实视觉缺陷**：尾焰以中心缩放，节流/脉冲时亮根脱离钟形喷口，手动飞行低油门时最明显。修复为 `PooledVehicleView.SetFlameThrottle`：以喷口为固定端，仅让尾焰末端伸缩；基地上升、回收下降、手动飞行与装配后重新应用全部走同一机制。重拍后 334 km、396 km 与基地点火三处尾焰均与喷口相接。
- **截图不是合成或离线渲染**：探针经 `EditorApplication.EnterPlaymode` 进入真实 `00_Bootstrap`，绑定 `SpaceportRuntime` 与 `SaveManager`；基地画面来自真实 VAB 完工、发射事件与真实 HUD；手动阶段由 `ManualFlightController` 的按压/释放/轻点驱动并真实结算，实测 `grade=S altitudeKm=396 mIgn=1 mMaxQ=1 mStg=1`。探针只读取状态/发输入/截图，不修改业务结果。
- **运行日志**：`errors=0`（Error/Exception/Assert 均为 0）；8 张采集图完成，`elapsed=38.392s`。日志见 [m6-t1-visual-probe.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-visual-probe.log>)。

### 稳态 Batches（真实编辑器 Play Mode，GameView Portrait）

| 指标 | 实测 | 目标 |
| --- | --- | --- |
| 统计窗口 | 1.0 s 至 38.392 s，仅实时基地/手动飞行，不包含舰队布景 | — |
| 稳态样本 | 43,744 | — |
| 稳态均值 | **12.11** | — |
| 稳态峰值 | **25**（t=11.452 s） | **< 50，通过** |
| 包含截图合成帧的全部样本 | 均值 12.32，峰值 130 | 仅作披露 |

`ScreenCapture.CaptureScreenshot(..., 2)` 的 2× 超采样会由编辑器截图合成器排队额外渲染，峰值 125–130 出现在截图调用后的冷却窗口内；证据 JSON 对每个 ≥30 的样本标注 `screenCapturePass`。稳态指标排除截图冷却 0.9 s，不排除任何正常游戏帧；没有将截图尖峰冒充游戏稳态。原始指标见 [m6-t1-visual-metrics.json](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-visual-metrics.json>)。

## 4. 最终门禁

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| Tuanjie EditMode（真实 Unity 编译/执行） | **242 / 242 通过，0 失败** | [m6-t1-editmode-results.xml](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-editmode-results.xml>)、[日志](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-editmode.log>) |
| 纯 C# 业务测试 | **236 / 236 通过** | [m6-t1-dotnet.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-dotnet.log>) |
| 架构守卫 | **PASS**：8 asmdef、86 runtime C#、0 redline | [m6-t1-architecture.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-architecture.log>) |
| Python 工具/包审计单测 | **12 tests OK** | [m6-t1-python.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-python.log>) |
| 平台契约 | EditorMock **27**、WeChat **99**、YooAsset **86** checks 全 PASS | [m6-t1-platform-contracts.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-platform-contracts.log>) |
| 着色器变体锁 | **7 shader / 7 variants，missing 0**；legacy `GUI/Text Shader` 无锁定 pass 类型，沿用既有 skipped=1 | [m6-t1-variants.log](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-variants.log>) |
| 真实 Play Mode 视觉与性能探针 | **exit 0**，S 级结算、8 张采集、errors 0、稳态均值 12.11 / 峰值 25 | [探针日志](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-visual-probe.log>)、[指标](</Users/gary/Workspace/STARBASE/docs/evidence/m6-t1-visual-metrics.json>) |

## 5. 范围说明

本轮完成的是基地/海空/火箭/尾焰与飘字的 M6-T1 视觉与呈现升级。现有深蓝 HUD 布局与文案保持原样；未进行 M6 后续的音效、全面 UI 重排或新的微信真机性能/包体验收。稳态 Batches 数据来自本机真实编辑器渲染；真机指标仍按发布清单单独采集。
