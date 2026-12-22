# 微信试玩运行时绑定修复（M6-T5）

## 根因与修复

团结微信 Player 的实际编译宏是 `UNITY_WEIXINMINIGAME`（同时存在 `UNITY_WEBGL` 与 `PLATFORM_WEIXINMINIGAME`），不包含裸 `WEIXINMINIGAME`。旧代码仅用裸宏保护 `WeChatPlatformService`，并用裸宏选择适配器，导致 Player 中服务被裁掉，走到 `throw new PlatformNotSupportedException("No IPlatformService adapter is available for this player target.")`。编辑器只用模拟服务，无法暴露此问题。

| 位置 | 修改 |
| --- | --- |
| `PlatformServiceRuntime.CreateForCurrentPlatform` | 非编辑器微信/WebGL 分支改为 `#elif UNITY_WEIXINMINIGAME || UNITY_WEBGL || WEIXINMINIGAME`。 |
| `WeChatPlatformService.cs` | 文件编译门改为 `#if (UNITY_WEIXINMINIGAME || UNITY_WEBGL || WEIXINMINIGAME) && !UNITY_EDITOR`；实际 Tuanjie/WeChat Player 编入该类型，编辑器仍不启用。 |
| `Starbase.Platform.asmdef` | 显式引用提供 `WeChatWASM` 的 `Wx` 程序集；数据与模拟层仍不引用 `Wx`/`YooAsset`。架构守卫白名单同步允许 `Starbase.Platform → Wx`。 |
| SDK 初始化成功路径 | `HandleSdkInitialized` 设 `_sdkReady = true` 后、分享初始化前调用 `ReportGameStartOnce`。布尔门保证成功回调重入也只报告一次；调用的是官方 `WX.ReportGameStart()`，外层 `try/catch` 记录警告而不影响进游戏。 |
| 回归测试 | `tools/ci/test_wechat_player_defines.py` 锁定三种 Player 宏、编辑器排除、`Wx` 引用、SDK 调用与成功路径顺序。 |

## 实际导出反证

最终导出命令（无插件改动之外，本轮只改了运行时绑定与启动上报）：

```bash
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie \
  -batchmode -nographics -quit -projectPath "$PWD" \
  -executeMethod Starbase.EditorTools.StarbaseBuildValidator.ExportWeChatMiniGame \
  -logFile /tmp/m6t5-export-clean.log
```

最终干净导出日志 `error CS` 数量为 **0**，官方结果 `SUCCEED`，`compileType=game`。中间编译产物：`Starbase.Platform.dll` 与 `ManagedStripped/Starbase.Platform.dll` 均含 public `WeChatPlatformService` 的 35 个方法（`Initialize`、`HandleSdkInitialized`、`ReportGameStartOnce` 等）；`Starbase.Platform.cpp` 生成 `WeChatPlatformService_ReportGameStartOnce` 函数，函数体含一次门、`WXBase_ReportGameStart_...` 调用、C++ try/catch 和警告日志。详见 [玩家绑定证据](evidence/m6t5-player-binding.txt) 与 [完整导出日志](evidence/m6t5-export.log)。

依赖的 13 个 SDK 入口均存在：`WX.InitSDK / OnShow / OnHide / ShareAppMessage / OnShareAppMessage / ShowShareMenu / GetLaunchOptionsSync / StorageGetStringSync / StorageSetStringSync / VibrateShort / TriggerGC / CreateRewardedVideoAd` 来自 public `WeChatWASM.WX` 或其基类 public `WXBase`；`ReportGameStart` 是 `WXBase` 的继承静态 API。最终 Player 的 `Wx.dll` 共 102 个 `WXBase` 方法、310 个 `WX` 方法。

## 最终包与门禁

- 最新产物：`/tmp/starbase-wechat-export/minigame`。
- 主包：`1,503,390` 字节（上限 `4,194,304`）；总包：`18,392,725` 字节（上限 `31,457,280`）；166 文件，`failures=0`。
- 数据子包：`data-package/60d8722287d5eebf.data.bin`，`10,265,140` 字节，SHA-256 `0435b68951f9126f969faa8d15e010f8843093df390ff2ef55dbb6e732698b50`，与 `webgl.data` 完全一致；`loadFromSubpackage=true`；代码子包 `wasmcode/7872876c63a3944d.wasm.br`。
- 实际审计：`main=1503390 total=18392725 limits=4194304/31457280 files=166 failures=0`，[日志](evidence/m6t5-bundle-audit.log) / [结构化报告](evidence/m6t5-bundle-audit.json)。
- Tuanjie EditMode：**249/249**，[XML](evidence/m6t5-editmode.xml)；Python：**18** 项全部通过（含新增 4 项微信绑定回归）；dotnet：**236/236**；架构守卫：8 个 asmdef、90 个运行时文件、0 红线。
- `dotnet test Tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj --no-restore` 退出 0。

验证边界：以上是官方导出器实际编译与生成代码的反证，不是微信开发者工具或真机的运行日志；本轮未在真机采集 `ReportGameStart` 网络上报。
