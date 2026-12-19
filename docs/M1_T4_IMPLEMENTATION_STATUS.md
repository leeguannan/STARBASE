# M1-T4 实施与验收报告

> 基线：`main` 的 M1-T3 灰盒基线 `1559736`；开发分支 `feat/m1-t4-wechat-yooasset-gc`。
> 环境：Apple Silicon macOS，Tuanjie 2022.3.62t20，微信转换 SDK 0.1.1（`71c054b`），YooAsset 3.0.7，TMP 3.0.9。
> 本报告只记录实际落盘的实现和命令结果；编辑器持久化百分比、微信真机帧率及内存没有实测，不作推断。

## 1. 交付结论

| 工作流 | 状态 | 可核验结果 |
|---|---|---|
| R1 官方微信转换 | **转换成功；DevTools 运行未验收** | 最终源码经官方 `WXConvertCore.DoExport`，日志 `[STARBASE-WX] Official export result=SUCCEED`，退出码 0；输出包含 135 个文件，首包资源进入 WebGL 导出目录。微信开发者工具 CLI 返回 `IDE service port disabled`（退出码 246），未打开/登录/上传，也未测量真机性能。 |
| R2 真 YooAsset 异步启动 | **完成并真机运行验证** | 场景改为 `SpaceportSceneEntry → AsynchronousBootstrap → YooAssetPackageService`；编辑器 Play 从真实模拟包清单异步读取五份 TextAsset，全部完成后才构造模拟与表现层。最终官方导出包含真实 `LegacyBuildPipeline` 产物；真机长跑证明编辑器分支闭环，不能替代微信运行态验证。 |
| R3 热路径与分配治理 | **完成代码与实测；不宣称玩家零分配** | 遥测数值、RPM 行、升级费用、收益/RUD 飘字改固定 `char[]` 缓冲，HUD 用 TMP `SetCharArray`。真实 `ProfilerRecorder` 给出宿主总分配约 6.45 KB/帧、空闲宿主基线约 6.36 KB/帧；未测得玩家构建的 GC 数值。 |
| D4 配色/范围 | **保持批准基线** | BALANCED 绿色、VAB/PAD 琥珀色、RECOVERY 红色；M1 HUD 只保留 Speed 升级，不提前做 M2-T1 多轨升级。 |
| D5 灰盒范围 | **保持 PR #5 基线** | 不改用正式美术；新增的是运行路径、资源管线、文字输出机制与测量能力。 |

## 2. R1：官方转换与可复现修复

- 上游 `Runtime/WxWasmSDKRuntime.asmdef` 有悬空 GUID，`Editor/WxWasmSDKEditor.asmdef` 无条件引用可选 `Unity.InstantGame.Editor`。修补后真实编译出 `Wx.dll`、`WxEditor.dll`；临时 InstantGame 0.3.1 实验已清除，不留在最终 manifest/lock。
- 最终把经审计的 SDK 放在 `Assets/WX-WASM-SDK-V3`（Assets 模式正是转换器读取资源的位置），官方模板放在 `Assets/WebGLTemplates/WXTemplate2022TJ`。冲突文件名按 ASCII 规范修正；保留 LICENSE 与 CHANGELOG。它是完整上游副本，约 145 MB，不应把本地 vendor 误报为轻量运行时依赖。
- `tools/ci/patch_wechat_sdk.py` 查询顺序为派生 PackageCache、可选 Packages 嵌入、交付的 Assets vendor；两个 asmdef 的修补幂等。第一次实际运行 PATCHED，再次运行 ALREADY_COMPATIBLE。`tools/ci/test_wechat_sdk_compat.py` 覆盖 Runtime/Editor/意外上游变更/vendor fallback。
- `StarbaseBuildValidator.ExportWeChatMiniGame()` 真实调用反射取得的 `WeChatWASM.WXConvertCore.DoExport(true)`，不是原生目标构建冒充官方导出。证据：[官方导出摘要与产物散列](evidence/m1-t4-wechat-official-export.log)。
- 最终导出命令退出 0，`Build succeeded`，`[STARBASE-WX] Official export result=SUCCEED`；约 17 MB `minigame` 与 58 MB `webgl` 工作输出。`preprocessSymbols failed ... debug_WebGL_wasm/build.js.symbols ... DirectoryNotFoundException` 是成功导出中的非致命调试符号提示，不能隐去。
- **边界**：`/Applications/wechatwebdevtools.app/Contents/MacOS/cli islogin` 返回 `[error] IDE service port disabled` / 退出 246；管道确认没有改变结果。因此没有 DevTools 编译/预览/上传、真机内存、首包下载或微信真实帧率证据。

## 3. R2：真实 YooAsset 异步链

1. `StarbaseYooAssetPackageBuilder.PrepareEditorPackage()` 真实生成 collector 和 YooAsset 编辑器模拟包。实际日志根为 `Bundles/MiniGame/Spaceport/Simulate`，生成约 515 B 清单、hash、version。
2. `YooAssetRuntime.CreateForCurrentPlatform()` 编辑器分支调用 `EditorSimulateBuildInvoker.Build("Spaceport", VirtualAssetBundle)`；播放器分支配置 `WebPlayModeOptions` + `WebServerFileSystem`，固定包版本 `v1`。
3. `YooAssetPackageService.Initialize` 合并并发回调，先初始化包再载入清单；清单失败后的重试识别 `InitializeStatus == Succeeded`，只重载清单，不重复初始化包。异常转为失败回调，不外抛到 Update。
4. `AsynchronousBootstrap` 在初始化成功后才请求 `rockets/facilities/milestones/pipeline/presentation`；每个回调仅接受自己的句柄并验证 `IsValid`/对象类型；五个都到达后才 `CreateOrchestrator → Prepare → Bind`。失败/成功都退订并释放；`OnDestroy` 后迟到回调无效；适配句柄释放幂等，完成后订阅立即回调。
5. `SpaceportSceneEntry.Start()` 不再用序列化 TextAsset 直接构造游戏；这些引用只是编辑器 authoring 参照。真实运行由 YooAsset 供应文档。`StarbaseYooAssetPackageBuilder.BuildPlayerPackage()` 真实调用 `LegacyBuildPipeline.Run`，目标 `WeixinMiniGame`，输出约 18,640 B AssetBundle、501 B 清单以及 version/hash；随后复制到 `Assets/StreamingAssets/yoo/Spaceport`。最终官方导出目录含该 Bundle 与清单。首包产物是本机可重建文件，不纳入 Git。

**验证分层**：编辑器中 600 秒 GUI 运行确实通过 YooAsset 异步路径；平台桩测试验证真实包不提供的故障注入（清单失败后重试、并发订阅、迟到回调、释放语义）。最终导出的 Bundle 已在 artifacts 中核验存在，但没有微信 DevTools 运行结果，也没有远端 CDN 下载/重试或分包缓存实测。

## 4. R3：分配优化与真实采样

- 新增 `Starbase.Presentation.Telemetry.FixedTextBuffer`，预分配字符容量，提供整数、定点、货币紧凑格式与直接拼接；`TelemetryViewModel` 对五类动态字符串保留预分配缓冲，数值不变保持 dirty=false。旧 string 属性仅供测试/诊断，不再被 HUD 热路径消费。
- `TelemetryHud` 对 Funds/Science/RPM/费用行以 `SetCharArray` 写入 TMP；`SpaceportWorldView` 的收益、回收 RUD 飘字通过池化 Popup 的 `FixedTextBuffer` 写入，不再每事件拼 `"+" + BigDouble.Format()`。颜色枚举、升级状态机和模拟账本未改。
- **为何仍不能称零 GC**：TMP 3.0.9 的 `UNITY_EDITOR` 分支会在 `SetCharArray` 内执行 `m_text = InternalTextBackingArrayToString()`；编辑器宿主自身每帧也分配。固定缓冲消除了我们控制的格式化字符串，但精确玩家路径需要真实 WebGL/微信 Profiler。没有伪造 `System.GC.GetAllocatedBytesForCurrentThread`（此引擎返回 0），临时诊断改动已撤回。
- 真机 `Unity.Profiling.ProfilerRecorder`：`GC Allocated In Frame` 与 `Main Thread` 的采样有效。
- 空闲对照：`BeginIdleAllocationBaseline` 在异步绑定后立即 `runtime.Dispose()`，保留 Editor/probe；`/tmp/starbase-t4-idle-baseline.log` 的 steady 16,413 帧总分配 104,407,608 B，均值 **6,361 B/帧**，单帧峰 7,915 B。证据：[宿主空闲基线](evidence/m1-t4-editor-idle-baseline.log)。
- 75 秒真实闭环：最终模拟 74.95 s，制造/发射/回收 6/6/4、收入事件 26、溢出 0；30/60/75 s 的 Batches=DrawCalls=34/36/31（终帧日志记录 31；采样终帧与结束瞬时可有差别）。完整采样在 [75 秒性能日志](evidence/m1-t4-profile-75s.log)。

## 5. 十分钟真实 GUI 长跑（最终代码，Editor Play Mode）

命令返回 0；请求 600 s，实际模拟 **599.84 s**。最终 `bound=True`，无启动失败或异常中止。完整采样：[十分钟日志](evidence/m1-t4-soak-600s.log)，画面：[2160×3840 竖屏截图](evidence/m1-t4-play-mode.png)。

| 指标 | 实际观测 |
|---|---|
| 闭环 | assembled **49**、launched **49**、recovered **48**、overflow **0**、五跳收入事件 **245** |
| 活跃对象采样 | Transforms **118** 恒定；Renderers **57** 恒定；30 秒采样共 20 条（包含 0.2 s 启动预热样本） |
| Batches / Draw Calls | 采样峰值 **36 / 36**，终帧 **25 / 25**；全部低于 60 |
| 编辑器宿主托管内存 | `GC.GetTotalMemory(true)` 在预热后回收锯齿；采样值最低 678,346,752 B、最高 709,824,512 B，终值 719,724,544 B；未看到单调增长不回落的对象保留，但这是宿主指标 |
| 宿主原生/保留内存 | native 约 175.7–200.1 MB，预热后 reserved 441.9 MB 基本恒定；不是微信真机 RSS |
| 每帧宿主总分配（真实 Profiler） | 19 个完整 30 s 窗口，共 665,852 帧，4,296,800,753 B，均值 **6,452.63 B/帧**，单帧峰 **20,229 B**；包含 Editor/TMP 宿主开销 |
| 主线程帧耗时（真实 Profiler） | 各完整窗口均值约 **0.65–1.17 ms**；窗口内最大单帧 **240.678 ms**（宿主尖峰，不能说每帧都低于预算或 60 FPS 已认证） |
| 与空闲基线比较 | 均值差约 **91.6 B/帧**归因于编辑器 TMP 文本输出等净增量；不能把这个数当作玩家分配，亦不能用均值相减证明某单帧零分配 |

结论：十分钟真实异步闭环、显示对象数量、Batches 上限与宿主内存行为均有直接证据；没有观察到持续对象增长，但**不能认证微信真机零 GC、零卡顿或生产性能**。`Input`/Editor UI 与 TMP 宿主行为不是游戏实际微信端输入/渲染预算。

## 6. 最终回归

| 门禁 | 结果 |
|---|---|
| Tuanjie 真机 EditMode | 最终源码运行，退出码 0；结果见下文最终汇总及归档 XML |
| dotnet NUnit | **138 / 138 通过，0 失败**；包含新增 FixedTextBuffer 格式/舍入/边界/复用测试 |
| 平台契约 | EditorMock **27**、WeChat-shaped **92**、YooAsset-shaped **86**，全部 PASS |
| Python 治理 | **9 / 9 PASS**；架构、费用/利润、管线规则、JSON schema、SDK 兼容及 vendor fallback |
| 架构守卫 | **PASS**：6 个自有 asmdef、43 个运行期 C#、0 条红线；第三方 vendor asmdef 显式排除，不计入自有六层 |

```bash
cd /Users/gary/Workspace/STARBASE
TJ='/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie'
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
bash tools/ci/test_platform_contracts.sh
python3 -m unittest discover -s tools/ci -p 'test_*.py'
python3 tools/ci/check_architecture.py
"$TJ" -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults /tmp/starbase-t4-editmode.xml -logFile /tmp/starbase-t4-editmode.log
"$TJ" -batchmode -nographics -quit -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseYooAssetPackageBuilder.BuildPlayerPackage -logFile /tmp/starbase-t4-yoo-player.log
"$TJ" -batchmode -nographics -quit -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseBuildValidator.ExportWeChatMiniGame -logFile /tmp/starbase-t4-export-final.log
"$TJ" -batchmode -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbasePlayProbe.BeginSoak -logFile /tmp/starbase-t4-soak.log
```

长跑期间不编辑 Assets；本次只在长跑结束后增添 Editor 打包工具并重新导出、回归。导出配置、`Bundles/`、`Assets/StreamingAssets/`、`TextToolDatas/` 为本机可重建产物，已加入忽略规则。详细架构判断与未验项见 [架构师验收报告](M1_T4_ARCHITECT_REPORT.md)。
