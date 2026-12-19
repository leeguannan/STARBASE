# STARBASE M1-T3 架构验收报告

**致：** STARBASE 架构师  
**主题：** M1-T3 基地 2.5D 灰盒表现层、工业遥测 HUD、对象池与真机可构建性  
**验收基线：** Tuanjie 2022.3.62t20，Apple Silicon macOS，真实 GUI Editor Play Mode  
**交付分支：** `feat/m1-t3-base-presentation` → [PR #5](https://github.com/leeguannan/STARBASE/pull/5)  
**提交：** 实现 `c7b1b65`；验收文档 `b647a38`  
**报告日期：** 2026-12-19

## 1. 给架构师的结论

**结论：M1-T3 的 Editor 灰盒纵向切片可以有条件通过，作为后续基地表现层演进的工程基线；不构成微信小游戏发行验收，也不构成“零运行期 GC”或“全链路已迁移 YooAsset”的认证。**

支持通过的事实来自实际执行，而不是静态推断：真实编辑器生成工程资产并编译全部程序集；EditMode 134/134 通过；真实 GUI Play Mode 连续运行 600 秒，三厂完成多轮制造、发射、回收闭环；75 秒运行采样到 Batches 峰值 33；Tuanjie 原生 `BuildTarget.WeixinMiniGame` 产出 8,500,630 字节构建结果；纯 C#、平台桩、Python 与架构守卫均通过，最新 GitHub Actions 为 SUCCESS。

需要架构师明确接受的偏差与残余风险：

1. **实际生成场景走的是嵌入式配置同步装配，不是 YooAsset 异步启动。** `SpaceportSceneEntry` 直接读取安装器序列化的五份 `TextAsset`；`AsynchronousBootstrap` 的句柄回调组合路径存在且通过桩测试，但没有接入当前生成场景。因此 600 秒 Play Mode 证明的是同步装配路径，不能证明远端资源初始化、目录加载、句柄真实释放时序或首包下载体验。
2. **对象池与对象数量稳定已被验证，但“零运行期每帧 GC”没有被证明。** 火箭、尾焰、白雾、爆闪、飘字使用预分配池；Transform/Renderer 数量全程恒定。与此同时，`TelemetryViewModel` 在数值变化时以 0.1 秒节奏创建格式化字符串，事件路径也创建飘字字符串；编辑器宿主托管内存呈有界锯齿。未观察到无界增长，但不能据此宣称零 GC 分配。
3. **官方微信转换链未打通。** 原生 `WeixinMiniGame` 目标构建成功；官方 `WXConvertCore` 因所需 InstantGame 转换器与本机编辑器版本不匹配而未完成转换。未在微信开发者工具导入，未测微信真机触摸、帧率、总内存或体验版上传。
4. **HUD 的瓶颈告警颜色与字面验收存在一处偏差。** VAB/PAD 瓶颈为琥珀黄，`BOTTLENECK_RECOVERY` 使用红色；三个升级按钮只提供各厂的 Speed 升级。需要架构师确认这是可接受的严重度分层，还是要求统一琥珀黄及增加收益升级入口。

如果架构师把 M1-T3 定义为“真实引擎中的灰盒闭环与可持续演进的代码骨架”，本交付达到门槛。如果验收要求同时覆盖“场景已由 YooAsset 驱动”“稳态零 GC”“微信开发者工具可运行”，则应判定为**未全部满足**，由下述风险清单逐项关闭。

## 2. 验收范围与证据等级

### 2.1 需求原文

[Roadmap 的 M1-T3 条款](04_Roadmap_Agent任务拆解与验收标准.md#L41-L43)要求：

- 搭建海滨发射场 2.5D 基础场景：左侧总装厂、中间发射塔、右侧海面回收区。
- 用对象池实现火箭制造进度条、转运、发射升空动画、回收着陆动画。
- 实现深空工业风遥测 HUD：三厂升级按钮、RPM 显示、瓶颈琥珀黄告警。
- 在 Editor 中连续自动运行 10 分钟，三厂流水线闭环流转顺畅，Profiler 中核心循环无持续内存泄漏。

本轮评审对象是该条款及其对既定技术架构的实际遵循程度。M2 的模块化外观、飘字收入全系统、存档、离线收益不属于本轮完成范围。

### 2.2 证据口径

| 等级 | 含义 | 本报告中的例子 |
|---|---|---|
| E1：真实引擎执行 | 本机 Tuanjie 编辑器实际编译、运行或构建，有退出码、日志或产物 | EditMode、GUI Play Mode、600 秒长跑、原生微信号构建 |
| E2：自动测试或桩 | 在 .NET、Python 或契约桩中执行 | 134 项纯逻辑测试、平台桩 27/92/86、Python 6 项、CI |
| E3：源码核对或推断 | 直接阅读实现后得出的结构判断，未由专项实验量化 | 分配热点、生命周期边界、反射耦合、场景接线差异 |

同一数字只在它实际覆盖的环境中有效。例如 GitHub Actions 的 SUCCESS 证明远端纯 C# 门禁通过，不等于远端构建了 Tuanjie 原生包；Editor 宿主内存也不是微信 iOS 总内存。

## 3. 验收矩阵

| Roadmap 要求 | 实际交付与实测 | 判定 | 保留意见 |
|---|---|---|---|
| 海滨 2.5D 场景，左 VAB、中发射塔、右海面回收 | 正交相机、低多边形程序化灰盒；三厂世界坐标由 `presentation.json` 的 `layout` 驱动；真实 Play Mode 已显示场景与 HUD | **通过（灰盒）** | 程序化占位几何，不是最终美术资产；无需据此评价美术完成度 |
| 对象池驱动进度、转运、升空、着陆 | 固定容量池预热火箭 3、助推器 2、白雾 6、爆闪 4、飘字 8；运行时只移动、启停或改色池成员；VAB 进度为共享材质立方体的缩放 | **通过，有边界** | 池耗尽时 `Acquire()` 返回空，表现层跳过生成，经济模拟继续；这是有意的降级，但缺少可见的池耗尽遥测 |
| 遥测 HUD：三厂升级、RPM、瓶颈琥珀告警 | uGUI/TMP 顶栏显示资金、研究点、流量状态；横条显示三厂 RPM；底部三行 Speed 升级；瓶颈切换触发 HUD 与事件提示 | **功能通过；颜色/升级范围待确认** | 仅 Speed 升级；VAB/PAD 琥珀黄，Recovery 红色；升级点击直接调用模拟层 `TryUpgradeSpeed()` |
| Editor 自动运行 10 分钟 | 真实 GUI Play Mode 请求 600 秒，实际模拟 599.67 秒；制造 49、发射 49、回收 48、溢出 0、收入阶段事件 245；模拟对象数保持稳定 | **通过（闭环与稳定性）** | 无量化帧时间、掉帧或卡顿阈值；没有把“运行了 10 分钟”写成“已证明全程 60 FPS” |
| Profiler 无持续内存泄漏 | Transform 121、Renderer 57 在 0–570 秒各采样点恒定；托管采样 523–562 MB 回收锯齿，原生在预热后约 190–201 MB；未见单调增长 | **有条件通过** | 使用 `GC.GetTotalMemory(true)` 与原生分配计数，每 30 秒强制采样；不是 Unity Memory Profiler 深度快照，且存在运行期字符串分配 |
| 技术架构红线：Batches < 60 | 独立 75 秒真实 GUI Play Mode，以 `Unity.Profiling.ProfilerRecorder` 读取 `Batches Count` / `Draw Calls Count`；30/60/75 秒为 33/25/31，峰值为 33 | **通过（已测窗口）** | 600 秒长跑未启用 Batches 采样，记录为 `-1`；预算证据来自较短运行，不冒充 10 分钟全程统计 |

## 4. 架构落地核查

### 4.1 实际程序集依赖

| 程序集 | 实际引用 | 纯净性/职责 | 评价 |
|---|---|---|---|
| `Starbase.Data` | 无 | `noEngineReferences=true`；配置 DTO、JSON、`BigDouble`、事件参数 | 符合纯数据层要求 |
| `Starbase.Simulation` | `Starbase.Data` | `noEngineReferences=true`；设施、经济、管线编排 | 核心数值与 Unity 解耦 |
| `Starbase.Gameplay` | `Data`、`Simulation`、`Platform` | 允许引擎引用；当前是后续试飞/回收微操的占位程序集，本轮没有新增玩法实现 | 依赖方向正确，不代表玩法已交付 |
| `Starbase.Platform` | `YooAsset` | `IPlatformService`、EditorMock、微信服务、`IAssetService`/`IAssetHandle` 与 YooAsset 适配器 | 比原架构图中“Platform 无依赖”更具体：适配器与契约同程序集，因此整个平台程序集编译期依赖 YooAsset |
| `Starbase.Presentation` | `Data`、`Simulation`、`Gameplay`、`Platform`、`Unity.TextMeshPro` | `SpaceportRuntime`、启动、场景视图、对象池、HUD、遥测投影 | 只向上订阅模拟事件；未发现 Simulation 反向引用表现层 |
| `Starbase.Tests.EditMode` | `Data`、`Simulation`、`Presentation` 及测试框架 | 134 项 EditMode 测试 | 允许引用表现层以测试启动/遥测；不因此获得生产层反向依赖 |

Editor 工具 `StarbaseProjectInstaller`、`StarbasePlayProbe`、`StarbaseBuildValidator` 位于默认 Editor 程序集，不进入 Player。架构扫描结果：**6 asmdef、41 个运行期 C# 文件、0 redline**。守卫检查了程序集白名单、纯层禁 Unity、同步 `System.IO.File`、`System.Threading.Thread` 和越权微信引用；它是结构与源码规则检查，不测量 GC 或帧耗时。

### 4.2 运行期组合与所有权

**当前场景的真实路径：**

```text
00_Bootstrap / 01_SpaceportMain（安装器生成）
  └─ STARBASE_Spaceport
       ├─ SpaceportRuntime
       └─ SpaceportSceneEntry
            ├─ 5 个序列化 TextAsset 引用
            └─ Start()
                 ├─ GameConfigDocuments
                 ├─ GameBootFactory.CreateOrchestrator(documents, out presentationRules)
                 ├─ SpaceportRuntime.Prepare(rules)
                 │    ├─ StageMaterials（共享材质）
                 │    ├─ SpaceportWorldView（场景、相机、灯、四类视图池）
                 │    └─ TelemetryHud（Canvas、TMP 文本、按钮、飘字池）
                 └─ SpaceportRuntime.Bind(orchestrator)

每帧 SpaceportRuntime.Update()
  └─ Tick(dt, boundOrchestrator)
       ├─ orchestrator.Tick(dt)      // 唯一经济与设施状态权威
       ├─ world.Tick(dt)             // 只读进度与事件产生的视图状态
       └─ hud.Tick(dt, orchestrator) // 变更检测、刷新文本、推进池化飘字
```

`SpaceportRuntime.Tick` 对 `deltaTime` 做正值/有限性清洗，并先推进模拟再更新表现。HUD 按钮通过 `TryUpgradeSpeed()` 向模拟层提交意图，不在 UI 内直接扣款或改设施等级。`SpaceportWorldView` 订阅组装、发射、阶段收入、助推器着陆开始、回收结果、回收溢出和瓶颈变化；收入事件只触发飘字、爆闪和 HUD 刷新，不在表现层重算奖励。

**生命周期边界：** `SpaceportRuntime.Dispose()` 取消世界视图事件订阅并销毁 HUD Canvas、释放材质引用；`SpaceportWorldView.Dispose()` 解除七个模拟事件。池对象与程序化舞台随宿主场景对象销毁，不支持同一实例销毁后重新 `Prepare`。`TelemetryHud` 仅在场景没有 `EventSystem.current` 时创建全局 `EventSystem`，但 `Dispose` 不销毁它；单场景单生命周期可接受，反复构建/拆除或跨场景驻留时需要重新审视所有权。

### 4.3 异步启动路径的真实状态

`AsynchronousBootstrap.Begin(IAssetService, SpaceportRuntime)` 实现了非阻塞组合：初始化资产服务；异步加载 `rockets.json`、`facilities.json`、`milestones.json`、`pipeline.json`、`presentation.json`；每个 `IAssetHandle.Completed` 到达后保存文本，五份齐全才构建编排器；成功或失败释放全部句柄；销毁时解绑回调并释放。

`IAssetHandle.Completed` 的契约包括正常完成、迟到订阅立即回调、只完成一次和幂等释放，YooAsset 适配层有对应实现与 86 项 shaped-stub 检查。该路径的不足是**接线而非接口存在**：安装器只添加 `SpaceportRuntime` 与 `SpaceportSceneEntry`，没有添加或驱动 `AsynchronousBootstrap`，也没有真实远端包目录。故本轮不把异步路径列为已完成的生产启动链。

### 4.4 资源与配置策略

- `Packages/manifest.json` 最终保留 17 项直接依赖；编辑器重新解析锁文件并生成工程设置、资源 `.meta`、URP 管线/Renderer、TMP 字体及场景，未手写场景 YAML。
- URP 使用 Simple Lit/Unlit 并保活；关闭 HDR、MSAA、额外灯、主/附加阴影、深度与不透明纹理复制；URP 资产真实生成并被 Graphics/Quality 引用。
- TMP 使用官方 OFL `LiberationSans.ttf` 与纯 ASCII 路径的官方 shader/cginc；编辑器创建动态 SDF 字体资产并持久化，运行期由 `Resources.Load` 取得，缺失时才从打包 TTF 重建。
- `SpaceportRuntime.InstallRuntimeSettings` 通过反射写 `TMP_Settings.s_Instance` 与私有字段，以避免依赖含空格的官方 `TMP Essential Resources` 目录。这是为路径红线作出的务实适配，但属于升级敏感点。
- 微信平台服务以 `WEIXINMINIGAME && !UNITY_EDITOR` 编入 Player；Editor 走 `EditorMockPlatformService`。存档接口底层使用微信同步存储 API，与“禁止 `System.IO.File` 同步文件读写”的守卫不冲突，但是否符合目标平台主线程预算仍需真机验证。

## 5. 本轮缺陷闭环

| 问题 | 根因 | 处理 | 回归证据 |
|---|---|---|---|
| 真机首次导入 TMP 类型缺失 | `Presentation` 未引用 TMP 程序集 | asmdef 增加 `Unity.TextMeshPro`，同步架构守卫白名单 | 真机全量编译、Play Mode 显示文字 |
| Play Mode 报 URP shader unavailable | 常量写成 `Universal Render Pipeline/SimpleLit`，实际名为 `Simple Lit` | 修正材质库并加入 Always Included Shaders | 真实 URP 画面与截图；75 秒运行 |
| TMP 默认资源路径含空格触发路径测试 | 官方 Essentials 目录名不符合仓库 ASCII/无空格约束 | 删除该目录；采用 ASCII 路径官方 shader 与 OFL 字体；编辑器生成持久字体资产 | 134 项通过；最终工程无该空格路径 |
| Mono 对超大 JSON 数字抛 `OverflowException`，.NET 返回 Infinity | 运行时浮点转换行为不同 | `JsonNumber.ToDouble` 按符号返回正负 Infinity，DTO 非有限值校验继续拒绝 | `JsonParserTests` 等真机与 dotnet 均通过 |
| 官方微信 SDK asmdef 悬空 GUID 导致编译失败 | 上游引用包内不存在的 GUID | `patch_wechat_sdk.py` 只修补导入缓存，把引用指向实际使用的 `UnityEngine.UI`，幂等 | SDK 兼容测试、真机原生微信目标编译/构建成功 |
| 旧 NUnit 重载与 NUnit 4 写法不一致 | `Assert.Throws<T>(Action)` 在 Unity NUnit 3 中匹配失败 | 六个测试 helper 改为显式 lambda 委托 | 真机与 dotnet 均 134/134 |
| 微信条件编译与目标标识不一致 | 平台实现需匹配真实 Tuanjie 微信 Player 宏 | 使用 `WEIXINMINIGAME && !UNITY_EDITOR`；Editor 保持 Mock | 原生目标构建；契约桩 92 项仍通过 |
| 官方转换器不可用 | `com.qq.weixin.minigame` 转换器依赖 `com.unity.instantgame 0.3.1`，其版本检查不接受当前编辑器 | 实验性嵌入后确认不兼容，清理该实验与陈旧程序集，最终依赖图重装并回归 | 最终真机编译/测试通过；官方转换仍是外部阻断项 |

## 6. 验证证据摘要

| 验证 | 结果 | 证据位置/边界 |
|---|---|---|
| Tuanjie EditMode | 134/134，0 失败，result=Passed，退出码 0 | [XML](evidence/m1-t3-editmode-results.xml)；真实引擎执行 |
| .NET EditMode | 134/134 通过，0 失败 | 本地 Release 复跑；远端 CI 同类纯逻辑门禁 |
| 平台契约 | Editor 27、WeChat-shaped 92、YooAsset-shaped 86，全通过 | SDK 形状桩，不是微信真机或真实远端 CDN |
| Python CI | 6/6 | 架构、费用/利润、管线规则、JSON schema、SDK 兼容脚本 |
| GUI Play Mode 烟雾 | 绑定成功，真实 URP/TMP/UGUI 画面，2160×3840 PNG | [日志](evidence/m1-t3-renderstats-12s.log)、[截图](evidence/m1-t3-play-mode-renderstats.png)、[稳定画面](evidence/m1-t3-play-mode.png) |
| GUI Play Mode 75 秒渲染验证 | 30/60/75 秒 Batches=DrawCalls=33/25/31，峰值 33；制造/发射/回收 6/6/4，溢出 0 | [日志](evidence/m1-t3-renderstats-75s.log)；ProfilerRecorder 主线程采样 |
| GUI Play Mode 600 秒长跑 | 模拟 599.67 秒；制造 49、发射 49、回收 48、溢出 0、阶段收入事件 245；各采样点 Transform 121、Renderer 57 | [日志](evidence/m1-t3-soak-600s.log)；Editor 宿主观测，非真机 |
| 原生微信号构建 | `target=MiniGame result=Succeeded errors=0 warnings=5 bytes=8501630 seconds=378.5` | [摘要与 SHA-256](evidence/m1-t3-wechat-native-build.log)；临时许可证日志显示 `hasPublishingRights=0`，仅作验证产物 |
| GitHub Actions | `b647a38`：Architecture guard + pure C# EditMode tests SUCCESS；PR #5 OPEN / MERGEABLE | [run 50496427546](https://github.com/leeguannan/STARBASE/actions/runs/50496427546)；不替代本地 Tuanjie 验证 |

原生构建的四个 Player 载荷为 `Build.data.br` 3,439,017、`Build.framework.js.br` 70,018、`Build.loader.js` 20,794、`Build.wasm.br` 4,942,962 字节，合计 8,501,630 字节。这是验证构建总大小，不是微信首包大小测量，也不应直接与 M1-T1 首包目标或其他里程碑预算混算。5 条 warning 是 URP `FinalPost`/`Scaling Setup` 的 gradient-in-loop 编译提示及汇总，不是 C# 错误；没有据此声称微信运行期零告警。

## 7. 架构风险登记与退出条件

### R1｜阻断微信发行验收：官方转换工具链不可用

- **证据：** 官方入口报 `InvalidOperationException: WxEditor converter type is unavailable.`；所需 InstantGame 0.3.1 的版本检查与 Tuanjie 2022.3.62t20 不兼容，并自动移除依赖。
- **影响：** 无官方转换目录，不能导入微信开发者工具；无法验证平台输入、TMP/UGUI 在实际微信渲染后端表现、真实总内存、帧率、分包、触摸、广告与生命周期。
- **退出条件：** 采用与该编辑器官方匹配的转换器或内置导出入口；实际生成并导入 devtools；补微信真机截图、内存/帧率、触摸升级与平台服务证据。原生构建成功不能替代此门禁。

### R2｜高：实际启动链与远程资源目标存在架构漂移

- **证据：** 安装器生成 `SpaceportSceneEntry` 并序列化五个本地 `TextAsset`；`AsynchronousBootstrap` 未挂载，真实 YooAsset 远端包/目录未运行。
- **影响：** 当前闭环无法验证异步启动失败恢复、加载期间状态、真实句柄释放、CDN 资源更新与首包剥离；随配置和资产增长，嵌入场景的同步解析会增加首屏负担。
- **退出条件：** 将主场景切到真实 `AsynchronousBootstrap` 或等价组合根；发布真实包并验证清单、远端加载、失败/重试/销毁与资源卸载；重新测首包和启动峰值。切换前，M2 不应把现有嵌入路径当作已完成的远程资源基础设施。

### R3｜中高：没有稳态零 GC 的测量证据，存在已知托管分配源

- **证据：** `TelemetryViewModel.Refresh` 在资金、研究点或 RPM 变化时调用 `ToString`、`Format` 与字符串拼接；`ApplyTelemetry` 再拼接 RPM 标签；事件路径 `"+" + e.Amount.Format()` 等创建飘字文本；`SpaceportRuntime.Tick` 与 `TelemetryHud.Tick` 本身按帧路径未做分配器级别采样。
- **影响：** 编辑器宿主 600 秒托管值 523–562 MB 呈回收锯齿而非直线增长，支持“未发现无界泄漏”；但 WASM 上周期性字符串、TMP 网格重建可能形成 GC 尖峰。现有数据不能量化每帧或每 0.1 秒的 `GC.Alloc`。
- **退出条件：** 在 Unity Profiler 的 CPU/GC.Alloc 与 Memory 模块采集稳态窗口；把显示缓存、数字格式化或文本更新改成有界方案，建立稳态分配预算；同时在目标微信运行环境复测。该工作不应被“Transform 数量恒定”掩盖。

### R4｜中：HUD 规格解释需要裁决

- **证据：** `ApplyTelemetry` 对 BALANCED 用绿色，对 RECOVERY 用红色，其余非平衡状态用琥珀色；`HandleBottleneckChanged` 对非 BALANCED 事件飘字用 `Information` 色。三厂按钮只调用 `TryUpgradeSpeed`。
- **影响：** 如果产品要求所有瓶颈统一琥珀黄或按钮必须覆盖所有升级类别，则当前实现存在可见偏差；如果红色用于区分更严重的回收阻塞、M1 仅开放速度升级，则属于可接受设计决定，但应写入基线，避免后续验收口径漂移。
- **退出条件：** 架构师/产品确认颜色语义与 M1 升级范围，或按确认结果调整 HUD 与测试断言。

### R5｜中：工具链与私有 API 耦合带来维护成本

- **证据：** 微信 SDK 兼容靠导入缓存补丁，缓存重建后需重跑；TMP 默认设置通过反射写私有单例；编辑器/URP 部分配置使用 `SerializedObject` 与内部 `CreateRendererAsset`；许可证为临时 Personal 许可证。
- **影响：** 升级 Tuanjie、URP、TMP 或微信 SDK 时可能失效；补丁不随上游修复自动消失；验证构建并非有发行权的正式包。
- **退出条件：** 固定并记录已验证版本；在升级清单加入真实引擎导入与 EditMode；优先采用上游修复或受控 fork，而不是无限期依赖缓存补丁；正式发行使用有效授权环境。

### R6｜中：真实运行验证自动化程度低于纯逻辑门禁

- **证据：** 远端 CI 执行的是纯 C#/桩/架构门禁；真实编译、Play Mode 探针和原生构建是本地 Editor 驱动；134 项中表现层主要由启动、遥测和池语义单测覆盖，没有持续集成里的真实微信 PlayMode 回归。
- **影响：** 后续改动可能通过全部纯 C# 测试却破坏 URP、TMP、原生构建或微信条件编译。
- **退出条件：** 在具备稳定授权的专用 Runner 上运行真实引擎导入、EditMode 与构建烟雾；为微信运行时建立设备矩阵。短期至少保留本报告证据快照并在合并门禁标注“本地真机已验证”。

### R7｜低：表现池耗尽为静默降级

- **证据：** `ObjectPool.Acquire()` 满容量返回 null；火箭、助推器、白雾、爆闪与飘字调用方直接返回或跳过；经济层不因此停止。高配/快进下视觉实体可能少于模拟实体。
- **影响：** 账本正确性与视觉一致性可分离，当前 M1 容量下 600 秒无溢出且对象稳定；极端升级后可能缺少某些爆闪或飘字，降低可读性。
- **退出条件：** 若后续配置允许更高吞吐，评估按最坏并发计算容量或在 HUD 暴露池耗尽计数；不要把固定容量调大当作唯一策略。

## 8. 架构师裁决清单

| 编号 | 请裁决/确认的事项 | 本报告默认处置 |
|---|---|---|
| D1 | 是否接受嵌入式同步配置作为 M1 灰盒基线，同时把真实 YooAsset 启动列为 M2 前置集成项 | 接受基线，不宣称远程资源链已验收 |
| D2 | 是否把官方转换器/微信开发者工具验收列为 M1-T3 的发行阻断，还是单独作为平台工具链工作项跟踪 | 作为发行阻断，不阻断灰盒代码基线 |
| D3 | 是否要求合并前补齐稳态 GC.Alloc/帧时间证据，或允许作为表现层性能债在 M2 前关闭 | 作为中高优先级性能债跟踪 |
| D4 | Recovery 红色瓶颈及仅 Speed 升级是否符合产品语义 | 记录现状，等待确认 |
| D5 | 是否将 PR #5 作为“有条件通过的灰盒纵向切片”合入主线 | 可合入工程基线；不得表述为微信端到端完成 |

## 9. 附件与复核入口

- [实施与真机验收报告](M1_T3_IMPLEMENTATION_STATUS.md)：交付表、复现命令、许可证与外部阻断上下文。
- [真机 EditMode XML](evidence/m1-t3-editmode-results.xml)、[600 秒采样](evidence/m1-t3-soak-600s.log)、[75 秒渲染采样](evidence/m1-t3-renderstats-75s.log)、[12 秒烟雾日志](evidence/m1-t3-renderstats-12s.log)、[原生构建摘要](evidence/m1-t3-wechat-native-build.log)。
- [真机运行截图](evidence/m1-t3-play-mode-renderstats.png)、[稳定运行截图](evidence/m1-t3-play-mode.png)。
- 关键实现：`Assets/_Project/Scripts/Presentation/SpaceportRuntime.cs`、`Runtime/SpaceportSceneEntry.cs`、`Runtime/AsynchronousBootstrap.cs`、`Views/SpaceportWorldView.cs`、`HUD/TelemetryHud.cs`、`Telemetry/TelemetryViewModel.cs`、`Pooling/ObjectPool.cs`、`Platform/Assets/YooAssetPackageService.cs`、`Editor/StarbaseProjectInstaller.cs`、`Editor/StarbaseBuildValidator.cs`、`tools/ci/patch_wechat_sdk.py`。

**最终判定：** 交付已从“仅纯源码脚手架”推进为真实 Tuanjie 工程、可运行灰盒和可复现验证资产，核心层边界与事件方向成立，表现池与长跑稳定性有实测支撑。剩余问题主要是生产化边界：官方微信转换、真实异步资源链、稳态分配预算与微信真机数据。它们必须在后续里程碑明确跟踪，不能由本次绿色门禁掩盖。
