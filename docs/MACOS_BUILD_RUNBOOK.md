# macOS 微信小游戏构建与出包 Runbook

> 适用基线：M0-T2 平台抽象接口与出包链路。
>
> 状态日期：2026-12-19。
>
> 目标引擎：团结引擎 1.x（Apple Silicon 原生版，首选）或 Unity 2022.3 LTS；最终版本由架构师固定。

## 1. 当前交付边界

| 项目 | 仓库内状态 | 本机验证 |
| --- | --- | --- |
| `IPlatformService`、`EditorMockPlatformService`、`WeChatPlatformService` | 已实现 | .NET 契约烟测通过 Editor 27 项、WeChat 92 项 |
| `IAssetService`、`IAssetHandle`、`YooAssetPackageService` | 已实现，适配 YooAsset 3.0.7 API | 79 项契约烟测通过；真实引擎程序集尚未编译 |
| `Assets/link.xml` | 已准备，保留 `Starbase.Platform`、`Wx`、`wx-runtime`、`YooAsset`、`YooAsset.MiniGame`，未整包白名单 UnityEngine 模块 | XML 结构已检查；尚未执行 IL2CPP 裁剪构建 |
| `00_Bootstrap.unity`、`01_SpaceportMain.unity` | 尚未生成，`Assets/_Project/Scenes/` 目前为空 | 待安装引擎后创建 |
| `ProjectSettings/`、`Packages/manifest.json`、`Library/` | 尚未生成 | 待引擎创建；不要手写伪造 Editor 版本产物 |
| YooAsset 官方包及 Mini Game 样例 | 尚未导入工程 | 待 Package Manager 安装 |
| 微信转换、WebGL 编译、微信开发者工具预览、真机验证 | 尚未执行 | 必须在装有引擎的 macOS 上完成 |

仓库已经包含完整的平台边界代码和可执行的离线契约测试。下面的步骤只处理必须在图形化 Editor、微信开发者工具中完成的部分。**源码烟测不能替代真实引擎编译、裁剪或真机验收。**

## 2. 安装工具链

1. 安装 Apple Silicon 原生团结引擎 1.x 或 Unity 2022.3 LTS，并安装对应的 **WebGL Build Support**。首选团结引擎：优先使用它提供的 `WeixinMiniGame` 目标。若只有国际版 Unity，则使用下方转换 SDK 的 WebGL 转换流程。
2. 安装微信官方 **macOS Apple Silicon Stable 版微信开发者工具**。准备有上传权限的小游戏 AppID；本地预览可先用开发者工具支持的测试号。
3. 确认引擎架构：

   ```bash
   uname -m
   file "/Applications/Unity Hub.app/Contents/MacOS/Unity Hub"
   ```

   期望机器为 `arm64`，不要为引擎或转换工具强制开启 Rosetta。团结引擎的 Hub 与安装目录名称可能不同，以官方安装结果为准。

4. 工程放在 `~/Workspace/STARBASE` 这类纯英文、无空格、非 iCloud Drive 同步目录。

## 3. 生成并打开 Unity/团结工程

仓库当前已有 `Assets/_Project`，但没有 `ProjectSettings/` 与 `Packages/`。直接 `Add project from disk` 可能提示不是有效工程，按以下方式补齐壳工程：

1. 在 Hub 点击 **New project**，选择已安装的引擎版本与 **URP / Universal 3D** 模板（若界面为团结引擎的 3D 模板，以带 URP 的模板为准）。
2. 工程名填 `starbase-editor-bootstrap`，位置选 `~/Workspace`，即建到 `~/Workspace/starbase-editor-bootstrap`，不要直接建在 STARBASE 内。
3. 等待首次导入完成，然后退出 Editor。不要复制临时工程的 `Library/`、`Temp/`、`Logs/`。
4. 把新壳工程合并进仓库，保留已有 `Assets/_Project`：

   ```bash
   ROOT="$HOME/Workspace/STARBASE"
   BOOT="$HOME/Workspace/starbase-editor-bootstrap"
   rsync -a "$BOOT/ProjectSettings/" "$ROOT/ProjectSettings/"
   rsync -a "$BOOT/Packages/" "$ROOT/Packages/"
   rsync -a --ignore-existing "$BOOT/Assets/" "$ROOT/Assets/"
   ```

   `ProjectSettings/`、`Packages/` 在目标仓库此前不存在；`--ignore-existing` 避免壳模板覆盖仓库已有资产。若模板带 URP 渲染配置，其 `Assets/Settings`（或同义目录）与 `ProjectSettings` 中的引用会一并保留。
5. 在 Hub 点 **Add → Add project from disk**，选择 `~/Workspace/STARBASE`，用刚才相同的引擎版本打开。
6. 首次打开时，`Starbase.Platform.asmdef` 引用的 `YooAsset` 尚未安装，Console 可能先报缺少程序集。完成下一节的包安装后等待重编译，Console 应无编译错误。

首次导入会为已有资产生成 `.meta`。这些 `.meta`、`Packages/manifest.json`、`Packages/packages-lock.json` 与 `ProjectSettings/` 是工程源码的一部分，验收后应提交；`Library/`、`Temp/`、`Logs/`、`obj/`、`bin/` 不入库。现有 `.gitignore` 已忽略这些本地目录。

## 4. 安装 YooAsset 与微信转换 SDK

### 4.1 YooAsset 3.0.7

1. 打开 **Window → Package Manager**。
2. 点击左上角 **+ → Add package from git URL…**，输入：

   ```text
   https://github.com/tuyoogame/YooAsset.git?path=Assets/YooAsset#3.0.7
   ```

   适配器按 `3.0.7` 的公开 API 编写并在桩中验证；不要拉取不兼容的 2.x 分支。
3. 安装完成后，在 Package Manager 选中 **YooAsset**，打开 **Samples**，导入 **Mini Game** 下的 **Runtime** 样例。重点保留 `WechatFileSystem`，它提供 `WechatFileSystemCreater`，由适配器外部注入，不进入 `Starbase.Platform` 的编译引用。
4. 导入后确认 `YooAsset.MiniGame` 示例程序集在 Editor 下不参与不兼容的平台编译；它面向 Minigame/WebGL 目标。若 Samples 窗口只提供整包导入，导入整包即可，样例里的文件系统以条件编译隔离。

### 4.2 微信转换插件

1. 在 Package Manager 点击 **+ → Add package from git URL…**，按与已装引擎匹配的官方分支输入：

   ```text
   https://github.com/wechat-miniprogram/minigame-tuanjie-transform-sdk.git
   ```

   本任务核对的参考版本为 SDK 包 `0.1.1`（程序集名 `Wx`，参考提交 `71c054b`）；实际以引擎和目标兼容的官方版本为准，并在团队内记录解析到的 commit。
2. 等待包解析与编译。只从官方仓库安装，不使用来历不明的旧版转换包。
3. 首次转换若转换工具报 `Permission denied`，对插件安装的 macOS 转换工具补执行权限后重试：

   ```bash
   # 路径以 PackageCache 中实际转换工具为准
   chmod +x <转换插件安装目录>/wx-transformer-macos
   ```

4. `link.xml` 已使用真实程序集名 `Wx`、`wx-runtime`，同时保留通过名称反射创建的 `YooAsset.MiniGame` 文件系统；不要改回包名 `com.qq.weixin.minigame` 或臆造的 `WeChatWASM.dll`。白名单没有整包保留 UnityEngine 模块，以免抵消 High 级别裁剪。

## 5. Editor 中必须完成的设置

打开 **Edit → Project Settings → Player**，选择 **WebGL**；团结引擎使用 WeixinMiniGame 目标时选择对应的 **WeChatMiniGame / WeixinMiniGame** 页签。不同引擎小版本的控件位置略有区别，设置值如下：

1. **Other Settings → Auto Graphics API**：取消勾选，只保留 **WebGL 2.0 / WebGL2 / GLES3**，移除其他 Graphics API。Editor 的 Metal 运行结果不等价于微信真机 WebGL2。
2. **Publishing Settings → Compression Format**：选 **Disabled**。由微信转换/发布链路负责后续压缩，不在 Unity Player 设置中提前启用 Brotli、Gzip 或 LZ4。
3. **Other Settings → Optimization**：启用 **Strip Engine Code**，将 **Managed Stripping Level** 设为 **High**。仓库根部的 `Assets/link.xml` 已提供保活，不需要在 Editor 重新生成。
4. **Other Settings → Scripting Backend**：使用 WebGL 目标可用的 IL2CPP；不要为 M0 改用 MonoBehaviour 热更或绕过 IL2CPP。
5. URP 为架构既定管线。不要引入 VFX Graph、Compute Shader 或依赖桌面 Metal 的特性；本任务不新增 Shader。
6. 若要在提交前自动检查 PlayerSettings，可在引擎生成 `ProjectSettings/ProjectSettings.asset` 后把关键键值加入评审；当前仓库没有该文件，因此本次只能验收 `link.xml` 与运行时节流/接口代码，不能声称 PlayerSettings 已落盘。

## 6. 创建两个场景并加入构建顺序

引擎首次打开且 YooAsset 引用解析完成后执行：

1. **File → New Scene**，选空场景/基础场景，不需要相机或灯光；保存到 `Assets/_Project/Scenes/00_Bootstrap.unity`。它是索引 0 的引导场景，后续由 Composition Root 在其上挂接平台服务、YooAsset 和存档初始化。
2. 新建第二个场景，保存到 `Assets/_Project/Scenes/01_SpaceportMain.unity`。M0-T2 只创建占位场景，不伪造游戏玩法。
3. 打开 **File → Build Profiles**（旧版为 **Build Settings**），将两个场景按 `00_Bootstrap`、`01_SpaceportMain` 的顺序加入 **Scenes In Build**，确认 `00_Bootstrap` 位于索引 0。
4. 保存工程并 `git status` 检查生成的 `.unity`、对应 `.meta`、`ProjectSettings/` 与 `Packages/`；本任务无引擎，故这些文件当前不在提交中。

## 7. Composition Root 接线

游戏外层只依赖 `Starbase.Platform` 的接口，不直接引用 `WeChatWASM`、`YooAsset` 或 Editor 的 `PlayerPrefs`。运行时按目标选择实现：

```csharp
using Starbase.Platform;

IPlatformService platform;
#if UNITY_EDITOR
platform = new EditorMockPlatformService();
#elif UNITY_WEBGL
platform = new WeChatPlatformService();
#else
#error M0-T2 仅提供 Editor 与微信 WebGL 平台实现。
#endif

platform.Initialize(() =>
{
    // SDK 就绪后再进入需要平台能力的流程。
    // 构造函数会保存选项；Initialize 内部负责 YooAssets.Initialize、
    // TryGetPackage/CreatePackage、初始化包并加载 Manifest。
});
```

- `EditorMockPlatformService` 整个类型只在 `UNITY_EDITOR` 下编译；`WeChatPlatformService` 只在 `UNITY_WEBGL && !UNITY_EDITOR` 下编译。不要为让脚本在 Editor 里“变绿”而删除类型级条件。
- 微信侧 `Initialize` 调用 `WX.InitSDK`，仅在官方成功码 `200` 时触发 `onReady`；失败会释放旧回调并允许再次初始化。存档使用同步 `WX.StorageSync`，模拟广告仅在 `isEnded == true` 时给奖励，分享菜单在初始化成功后启用并支持失败后重试。
- `TriggerGC()` 直接发 GC 提示，不在平台层偷偷定时；资源层的调用方负责按架构要求的低频节流。
- `ShowRewardedVideoAd` 接受请求后对每次请求只回调一次；失败、提前关闭、超时都返回 `false`。调用方仍应先完成 `platform.Initialize`，并在业务层防止用户连点导致重复发奖。

### 7.1 YooAsset 微信侧参数示例

以下代码位于未来的 Bootstrap/Composition Root 所在程序集，必须能引用 `YooAsset`、`YooAsset.MiniGame`。不要把它塞进 Data、Simulation、Gameplay 或 Presentation。

```csharp
using Starbase.Platform;
using YooAsset;

// 仅微信 WebGL 构建进入这里；remoteService 是官方样例/业务配置提供的远程服务。
var initOptions = new WebPlayModeOptions
{
    WebNetworkFileSystemParameters =
        WechatFileSystemCreater.CreateFileSystemParameters(remoteService),
};
var manifestOptions = new LoadPackageManifestOptions(manifestVersion, 60);
var assets = new YooAssetPackageService("DefaultPackage", initOptions, manifestOptions);

assets.Initialize(result =>
{
    if (!result.Succeeded)
    {
        // 展示/上报 result.Error，再由业务决定是否重试。
        return;
    }
    // 通过 IAssetService.LoadAssetAsync<T> 获取 IAssetHandle。
});
```

- `DefaultPackage` 必须与 YooAsset Collector 的包名一致；`manifestVersion` 必须与构建出的包版本一致，`60` 为秒级超时示例，按项目网络策略调整。
- Editor 下不创建 `WebPlayModeOptions`。应使用 YooAsset Collector 为 Editor 模拟/离线模式准备对应 `InitializePackageOptions`，再把同一适配器实例化为 `new YooAssetPackageService(packageName, editorOptions, manifestOptions)`。接口烟测覆盖的是回调状态机，不代替 Collector 资源构建。
- 适配器已封装：首次初始化与并发去重、已初始化快速返回、Manifest 失败后的重试、同步异常转为失败结果、`YooAssetHandle` 的引用释放与幂等 `Release()`、未初始化/失败卸载的保护。
- 用 `handle.AssetObject` 或 `GetAssetObject<T>()` 取得资源；业务结束时必须 `handle.Release()`。切场景或退出微操后调用 `assets.UnloadUnusedAssets(...)`，不要长期持有旧 Handle。

## 8. 构建 YooAsset 资源与微信包

1. 打开 YooAsset 的资源收集器（Collector）窗口，为 `DefaultPackage` 创建 Collector，设置资源目录、收集规则、包版本和面向微信的运行模式，执行收集与构建。将构建产物配置为微信侧可访问的 HTTPS 地址；若只在编辑器做首次空壳验证，可先使用 Editor 模拟模式，不要把 Editor 模拟结果当作真机资源验证。
2. 团结引擎：在目标平台中选择微信小游戏/Miniprogram 目标，在官方转换面板填写 AppID、游戏名称、导出目录。

   国际版 Unity：先完成 WebGL 构建，再通过已安装转换 SDK 的面板/命令行转换。不要用旧“小游戏专版”工具替代。
3. 把输出放到仓库之外，例如 `~/Workspace/starbase-builds/wechat/`。不要输出到仓库根目录：根目录当前已有独立的 `game.js`、`src/`、`package.json` 等 Node/TS 壳文件，是否移除尚待确认，构建不得覆盖它们。
4. Build 成功后检查目标目录至少包含转换工具生成的 `project.config.json`、`game.json`、`game.js` 等入口产物。若 Console 出现 C#、linker、Graphics API 或压缩格式错误，先修复再进入开发者工具。
5. 打开微信开发者工具 → Import → 选择上述**构建输出目录**（不是 STARBASE 仓库根目录），填入对应 AppID，编译预览。真机扫码检查启动、存档、广告占位 ID 的失败回退、震动、前后台事件与内存。
6. 首次真机排障可在开发版打开调试；正式发布关闭调试。`TriggerGC` 不应放进每帧 Update。

## 9. 离线验收命令

无引擎环境也能执行以下门禁；它们在本次交付前全部实跑：

```bash
cd ~/Workspace/STARBASE
python3 tools/ci/check_architecture.py
python3 -m unittest discover -s tools/ci -p 'test_*.py' -v
bash tools/ci/test_platform_contracts.sh
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj \
  -c Release --nologo --logger "console;verbosity=normal"
```

预期：架构扫描无红线；Python 探针全过；三类平台/资源契约烟测全 PASS；NUnit 3/3 通过。CI 的纯 C# 与平台契约步骤已纳入 `.github/workflows/sim-ci.yml`。

## 10. 装好引擎后的完成定义

- [ ] Hub 能打开 STARBASE，Console 无编译错误，YooAsset 3.0.7 与匹配的官方转换 SDK 已解析。
- [ ] `ProjectSettings/ProjectSettings.asset` 已保存 WebGL2-only、Compression Disabled、Strip Engine Code 开启、Managed Stripping High。
- [ ] `Assets/_Project/Scenes/00_Bootstrap.unity` 与 `01_SpaceportMain.unity` 已生成并加入构建顺序。
- [ ] 实际编辑器/转换器编译通过，`Starbase.Platform` 在 WebGL 下解析到微信实现，IL2CPP 裁剪后 `Wx`、`wx-runtime`、`YooAsset`、`YooAsset.MiniGame` 与平台边界未丢类型。
- [ ] 微信开发者工具能加载转换产物，至少完成一次启动与 `IPlatformService.Initialize` 成功路径验证。
- [ ] 记录实际引擎版本、转换 SDK 版本、构建日志、包体与真机结果；未跑过的项继续标记为待验证。
