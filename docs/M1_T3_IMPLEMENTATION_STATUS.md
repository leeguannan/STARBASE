# M1-T3 实施与真机验收报告

> 验收主机：Apple Silicon macOS；团结引擎 Tuanjie 2022.3.62t20；Unity Personal 临时许可证有效。
> 本轮把 PR #5 的纯源码增量推进为**由真实编辑器生成、编译、测试、运行并原生构建**的工程。以下数字均取自本机实跑记录。
> 真机交付提交：`c7b1b65`；GitHub Actions `Simulation CI`（run `50496306089`）在该提交上为 **SUCCESS**。PR #5 为 OPEN / MERGEABLE。

## 1. 已交付

| 范围 | 交付物与行为 |
|---|---|
| 编辑器工程 | `Packages/manifest.json`、`packages-lock.json`、`ProjectSettings/`、全部资源 `.meta` 均由真实编辑器解析或生成，没有手写场景 YAML 或伪造 GUID。直接依赖 17 项：官方微信转换 SDK、YooAsset 3.0.7、URP 14.2.0-t1、TMP 3.0.9、uGUI、Test Framework 及所需内置模块。 |
| URP 与资产 | `Assets/_Project/Settings/STARBASE_URP.asset` 与 Renderer 资产生成并设为 Graphics/Quality 管线；URP/HDR/MSAA/阴影和附加灯按竖屏移动端预算收敛，Simple Lit 与 Unlit 进入 Always Included Shaders。 |
| TMP 字体 | 官方 Liberation Sans OFL 字体和 TMP shader 以纯 ASCII 路径纳入工程；编辑器用 `TMP_FontAsset.CreateFontAsset` 生成并持久化 `Resources/Fonts/StarbaseTelemetry.asset`；运行时从资源加载，无运行期磁盘 IO。 |
| 场景与装配 | 编辑器生成 `00_Bootstrap.unity`、`01_SpaceportMain.unity` 并写入 Build Settings；`SpaceportSceneEntry` 持有运行时与五份 TextAsset 配置引用，真实 Play Mode 成功绑定。 |
| 表现与遥测 | 配置驱动配色、相机、方向灯及动画；池化箭体/尾焰/白雾/回收/收入爆闪；9:16 工业 HUD、三厂 RPM 与升级、瓶颈、池化飘字；所有模拟订阅只读，不直接改经济账本。 |
| 异步资产契约 | `IAssetHandle.Completed` 正常完成、迟到订阅立即回调、只完成一次、幂等释放；YooAsset 适配层与平台桩覆盖；启动只在回调中组合，不在 Update 轮询加载。 |
| 工程设置 | Linear；Strip Engine Code；Standalone + WebGL Managed Stripping High；macOS Metal；WebGL 2.0-only / OpenGL ES 3；Compression Disabled；dataCaching/ThreadsSupport 关闭；Exception Support None；WebGL 初始与最大堆均 250 MB、固定增长。 |
| 可复现工具 | `StarbaseProjectInstaller` 一键安装项目/生成场景；`StarbasePlayProbe` GUI Play Mode 烟雾、600 秒长跑与 75 秒渲染计数验证；`StarbaseBuildValidator` 原生微信构建及官方转换入口；`tools/ci/patch_wechat_sdk.py` 幂等修复上游 SDK asmdef 的悬空 GUID。 |

### 上游 SDK 兼容修复

官方 `com.qq.weixin.minigame` 0.1.1（commit `71c054b`）的 `Runtime/WxWasmSDKRuntime.asmdef` 引用了包内不存在的 `GUID:39e0a8d734341a748a11d45f50641371`。项目没有把 145 MB 的整包 vendor 进来，也没有修改第三方源码副本；`tools/ci/patch_wechat_sdk.py` 只修补导入到 `Library/PackageCache` 的 asmdef，把失效 GUID 改为它实际使用的 `UnityEngine.UI`，重复执行返回 `ALREADY_COMPATIBLE`。首次导入后执行一次即可，包缓存重新生成后需重跑。

## 2. 真实引擎实测结果

| 检查 | 结果 | 证据 |
|---|---|---|
| 真实编辑器打开、导入、C# 编译、原生构建后回归 | **通过**；6 个定制 asmdef（含 Presentation/Tests/Editor）无残留编译错误 | 最终 EditMode 退出码 0 |
| 团结引擎 EditMode NUnit | **134 / 134 通过，0 失败，result=Passed** | [编辑模式 XML](evidence/m1-t3-editmode-results.xml) |
| GUI Editor Play Mode，12 秒烟雾 | **通过**；真实 URP/TMP/UGUI 画面，绑定成功，截图为 2160×3840 RGBA PNG | [运行日志](evidence/m1-t3-renderstats-12s.log)、[新截图](evidence/m1-t3-play-mode-renderstats.png)、[稳定运行截图](evidence/m1-t3-play-mode.png) |
| GUI Editor 600 秒长跑 | **通过**；请求 600 秒，模拟 599.67 秒；制造 49、发射 49、回收 48、溢出 0、五跳收入事件 245；Transform 121、Renderer 57 全程恒定 | [采样记录](evidence/m1-t3-soak-600s.log) |
| 渲染统计（同一 GUI Play Mode） | 12 秒烟雾退出前 **Batches 25 / Draw Calls 25**；独立 75 秒运行在 30/60/75 秒采样为 **33/33、25/25、31/31**，峰值 33，均低于 60。使用真实 `Unity.Profiling.ProfilerRecorder` 的 `Batches Count` / `Draw Calls Count` | [12 秒日志](evidence/m1-t3-renderstats-12s.log)、[75 秒日志](evidence/m1-t3-renderstats-75s.log) |
| 原生微信目标 `BuildTarget.WeixinMiniGame` | **构建成功**；`target=MiniGame result=Succeeded errors=0 warnings=5 bytes=8501630 seconds=378.5` | [构建摘要与 SHA-256](evidence/m1-t3-wechat-native-build.log) |
| 纯 C# / 桩 / 架构门禁 | 见 §3，全部通过 | 命令与结果见下 |

长跑的内存为**编辑器宿主进程**观测：托管 `GC.GetTotalMemory(true)` 在稳定段约 523–562 MB 间回收锯齿，原生分配约 190–201 MB；这些不是微信运行时或真机的内存数值。75 秒验证中 30/60/75 秒的托管值约 521/521/593 MB、原生值约 189/190/197 MB，最终模拟 74.88 秒、制造/发射/回收 6/6/4、收入事件 26、溢出 0，Transform/Renderer 仍为 121/57。渲染计数是 GUI Editor 主线程采样，用于证明场景管线与批处理预算，不替代微信真机 Profiler。

## 3. 可重复的验证命令

```bash
cd /Users/gary/Workspace/STARBASE
TJ='/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie'

# 纯逻辑与治理门禁
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore
bash tools/ci/test_platform_contracts.sh
python3 -m unittest discover -s tools/ci -p 'test_*.py'
python3 tools/ci/check_architecture.py

# 官方 SDK 导入后修补缓存 asmdef（幂等）
python3 tools/ci/patch_wechat_sdk.py

# 真机安装/生成 URP、字体、场景与设置
"$TJ" -batchmode -nographics -quit -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseProjectInstaller.Install -logFile /tmp/starbase-install.log

# 真机 EditMode
"$TJ" -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults /tmp/starbase-editmode.xml -logFile /tmp/starbase-tests.log

# 原生微信号构建（输出 /tmp/starbase-wechat-validation）
"$TJ" -batchmode -nographics -quit -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbaseBuildValidator.BuildWeChatMiniGame -logFile /tmp/starbase-wechat-native.log

# GUI Play Mode：12 秒烟雾 / 75 秒渲染计数 / 600 秒长跑（三选一）
"$TJ" -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbasePlayProbe.Begin -logFile /tmp/starbase-play.log
"$TJ" -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbasePlayProbe.BeginRenderCounterValidation -logFile /tmp/starbase-renderstats.log
"$TJ" -projectPath "$PWD" -executeMethod Starbase.EditorTools.StarbasePlayProbe.BeginSoak -logFile /tmp/starbase-soak.log
```

本轮结果为：dotnet EditMode **134/134 PASS**；平台桩 **Editor 27 / WeChat-shaped 92 / YooAsset-shaped 86 PASS**；Python CI **6/6 PASS**（架构、费用/利润、管线规则、JSON schema 及新增 SDK 兼容脚本测试）；架构扫描 **PASS，6 asmdefs、41 runtime C# files、0 redline**；GitHub Actions 对真机交付提交的检查为 **SUCCESS**。

## 4. 仍受外部工具链阻断的验收项

- **官方 `WXConvertCore.DoExport` 转换没有成功。** 修复 SDK asmdef 后，入口仍退出 2：`InvalidOperationException: WxEditor converter type is unavailable.`。官方 `com.qq.weixin.minigame` 的转换器需要 `com.unity.instantgame` 0.3.1。临时嵌入本机 Tuanjie 全局缓存的该版本后，`Unity.InstantGame.Editor.dll` 能编译，但其 `UnityVersionChecker` 判定包与编辑器版本不兼容（`#if !IG_C111 && !IG_C301 && !IG_C302`），自动弹兼容性对话框并把依赖从 manifest 移除。项目没有绕过第三方版本检查；已清理该实验及陈旧 DLL，最终依赖图重新编译成功。
- 因此，**已证实的是 Tuanjie 原生 `BuildTarget.WeixinMiniGame` 构建**，产物位于本机 `/tmp/starbase-wechat-validation/Build`，报告总大小 8,501,630 字节；摘要列出的四个压缩 Player 文件合计同为 8,501,630 字节：`Build.data.br` 3,439,017、`Build.framework.js.br` 70,018、`Build.loader.js` 20,794、`Build.wasm.br` 4,942,962。它不是 `WXConvertCore` 产出的微信开发者工具导入目录，**没有在微信开发者工具中启动、没有测微信真机内存/帧率/触摸，也没有上传体验版**。
- 这 5 条原生构建 warning 是 URP `FinalPost` / `Scaling Setup` 的 gradient-in-loop shader 编译提示及汇总，不是 C# 错误；没有观察到对应的运行期异常。
- YooAsset 已解析为 3.0.7，资源句柄契约与启动路径通过真机 Play Mode；真实远端资源服务器、小游戏分包下载与微信平台服务适配不在本轮已测范围。

## 5. 后续解除转换阻断时的检查点

1. 安装与当前 Tuanjie 2022.3.62t20 官方匹配的 Instant Game/转换器版本，或由编辑器内置的官方微信导出入口完成转换；不要启用不匹配的 0.3.1。
2. 对 `WXConvertCore` 输出运行 `StarbaseBuildValidator.ExportWeChatMiniGame`，确认生成 devtools 导入目录；把构建报告、转换日志和包体摘要归档到 `docs/evidence/`。
3. 在微信开发者工具导入真实转换目录，验证首屏、触摸升级、长跑内存/帧率与平台服务，再把实测截图和指标补进本报告。当前结论只覆盖此前明确列出的实测证据，不把原生构建等同于微信端到端验收。
