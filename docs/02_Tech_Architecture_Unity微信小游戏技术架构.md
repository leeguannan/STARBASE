# 02. 技术架构与预研文档（Unity → 微信小游戏）

> **目标**：为 Unity 开发 Agent 提供可直接落地的工程架构规范、模块边界、代码红线与微信小游戏 WebGL/WASM 性能保障体系。

---

## 1. 引擎选型与工具链决策（面向 macOS 宿主环境优化）

| 维度 | 推荐选型（macOS 优先） | 架构理由与 macOS 适配说明 |
| :--- | :--- | :--- |
| **Unity 引擎** | **团结引擎（Tuanjie 1.x macOS Apple Silicon 原生版）**（首选）或 **Unity 2022.3 LTS Apple Silicon 版** | **强烈推荐团结引擎**：原生内置 `WeixinMiniGame` Build Target、官方持续维护 macOS 转换脚本与微信 ASTC 压缩管线，比国际版 Unity 少踩 50% 以上转换坑。 |
| **微信转换插件** | `minigame-tuanjie-transform-sdk`（团结引擎配套）或 `minigame-unity-webgl-transform` 最新版 | 必须配套引擎版本，提供 macOS 原生 `wx-transformer-macos` 工具链。 |
| **微信开发者工具** | **macOS Apple Silicon 官方 Stable 稳定版** | **严禁使用非稳定版或老旧“小游戏专版”**，否则极易在 macOS 下出现白屏、`app.json` 异常或 WebSocket 断连。 |
| **渲染管线** | **URP（Universal Render Pipeline）** | 轻量、支持 SRP Batcher；注意 macOS Editor 默认用 **Metal** 而微信真机跑 **WebGL 2.0 (GLES3)**，必须严守 WebGL2 兼容子集。 |
| **画面呈现方案** | **2.5D 侧视/微透视 3D 场景** | 兼顾硬核不锈钢火箭/塔架/海面质感与微信内存红线（同屏 `< 30K Tris`）。 |
| **资源管理** | **YooAsset（WebPlayMode + 微信文件系统扩展）** | 首包剥离与 CDN 远程加载最成熟，彻底规避同步 IO。 |
| **动效库** | **PrimeTween**（首选）或 DOTween 精简版 | PrimeTween 零 GC Alloc、体积小，完美适配 WASM 内存限制。 |
| **单元测试** | **Unity Test Framework (NUnit) + .NET SDK (`dotnet test`)** | 核心仿真层不依赖 UnityEngine，在 macOS 终端或 GitHub Actions 可直接 5 秒跑完所有单测！ |

---

### 1.2 macOS（含 Apple Silicon M1–M4）开发环境专项技术路径与避坑手册

> 由于主力开发机为 **macOS**，以下 7 条工程规范必须在 **M0 阶段**一次配齐，避免“Mac 上跑得飞快，一上微信真机全炸”：

1. **全链路统一 Arm64 原生架构（禁 Rosetta 混跑）**：
   * 团结引擎 / Unity Editor、微信开发者工具、Homebrew、Node.js（建议通过 `nvm` 安装 Arm64 原生 Node 18/20 LTS）全部使用 **Apple Silicon (arm64)** 原生版本。混用 x86_64 Rosetta Node 会导致微信转换插件报权限或段错误。
2. **纯英文非 iCloud 工程路径 + 执行权限**：
   * 工程必须放在如 `~/Workspace/ProjectStarbase` 这类纯英文、无空格、**未开启 iCloud Drive 同步**的目录（禁止放在 `Desktop` / `Documents` 下，否则 iCloud 文件锁会随机打断 IL2CPP / YooAsset 构建）。
   * 首次运行微信转换插件若遇 `Permission denied`，需在终端对插件内置 macOS 转换工具执行 `chmod +x`。
3. **APFS 大小写不敏感陷阱防护（强制加自动化测试）**：
   * macOS 默认文件系统 APFS 不区分大小写，但上线后的 CDN/Linux 服务器**严格区分大小写**！
   * **强制要求**：在 `Starbase.Tests.EditMode` 中必须包含一个 `AssetCaseSensitivityTests`，自动校验所有 JSON 配置表引用的路径与磁盘真实文件名的大小写 100% 一致，并在 PR 中作为必过门禁。
4. **Metal（Mac Editor）vs WebGL 2.0（微信真机）渲染差异隔离**：
   * macOS 编辑器默认运行在 Apple Metal 之上，对某些 Shader 语法和 Compute Shader 宽容度远高于微信真机的 WebGL 2.0 (GLES3)。
   * **强制规范**：
     * `Project Settings -> Player -> WeChatMiniGame/WebGL -> Other Settings` 中**取消勾选 `Auto Graphics API`**，仅保留 **WebGL 2.0**。
     * **禁用 Compute Shader 与 VFX Graph**（微信 WebGL 不支持）；所有粒子特效使用经典 CPU `ParticleSystem` + 对象池。
     * 所有自定义 Shader 必须在真机/微信开发者工具内第一时间验证，杜绝紫屏。
5. **PlayerSettings 压缩选项与 ASTC 纹理工作流（macOS 专项）**：
   * Unity 侧 `WebGL Publishing Settings -> Compression Format` **必须保持 `Disabled`**（交由微信转换插件与 CDN 统一 Brotli 压缩，切勿手动开启，否则微信开发者工具会直接报错卡死）。
   * 纹理压缩优先走引擎内置 **ASTC 6x6 / 8x8**（严禁 ASTC HDR，避免依赖兼容性较差的旧版第三方独立 GUI 纹理压缩器）。
   * **TextMeshPro 字体图集（Font Atlas）强制排除 ASTC 压缩**（保持 RGBA32/Alpha8），防止微信真机触发 `GL_INVALID_OPERATION` 导致文字丢失或闪退。
6. **macOS 本地联调 + 轻量 CDN 闭环**：
   * M0–M4 开发期：在 Mac 本机用微信开发者工具内置本地服务或轻量本地静态服务（或微信云托管/对象存储测试桶，配好 HTTPS + CORS）即可完成真机扫码预览；真机排查日志在启动时开启 `wx.setEnableDebug({ enableDebug: true })` 查看 vConsole。
7. **GitHub Actions CI 分层策略（不强塞 Unity 到 Docker）**：
   * 微信官方转换与纹理压缩工具强依赖桌面环境，**不建议在 Docker/Linux CI 中强行跑完整 Unity 微信打包**。
   * **推荐务实分工**：
     * **GitHub Actions（Ubuntu 免费 Runner，30 秒跑完）**：每次 PR 自动跑 `Starbase.Data` + `Starbase.Simulation` 的纯 C# NUnit 单元测试 + 架构依赖静态检查 + 资源大小写检查。
     * **macOS 本机（或独立 Mac 打包机）**：负责 Unity 场景联调、ASTC 纹理打包、微信转换插件导出与微信开发者工具真机上传预览。

---

## 2. 微信小游戏平台硬性红线（所有 Agent 必须遵守）

> 微信小游戏底层运行在 WebAssembly 沙盒中，iOS 高性能模式对内存极度敏感。以下红线在 Code Review 时**一票否决**：

1. **包体红线**：
   * 首包（进入 Loading 前需下载的代码+必要资源）目标 **≤ 4MB**（微信主包硬上限 20MB）。
   * 除引导场景与核心代码外，所有火箭模型、贴图、音效、配置必须通过 **YooAsset + CDN** 远程加载。
   * 打包必开：`Strip Engine Code = true`、`Managed Stripping Level = High`（配合 `link.xml` 保活反射类型）、Brotli 压缩。
2. **内存红线**：
   * 目标进程总内存（含基础库+WASM）在 iOS 上 **< 650MB**，Unity Heap（托管+本机）严控在 **≤ 250MB**。
   * 纹理格式：WebGL 端强制开启 **ASTC 6x6 / ETC2** 压缩，严禁超过 1024x1024 的未压缩 RGBA32 贴图。
   * 资源释放：场景切换/微操退出后必须 `handle.Release()` + 定时 `YooAssets.UnloadUnusedAssets()` + 低频调用 `WX.TriggerGC()`。
3. **零同步 IO 与线程限制**：
   * **严禁使用 `System.IO.File` 同步读写**、**严禁使用 `System.Threading.Thread` 多线程**（WebGL 单线程模型会直接崩溃）。
   * 所有存档读写、资源加载、网络请求必须走异步接口或封装后的微信 API。
4. **零运行时每帧 GC 分配**：
   * `Update()` / `FixedUpdate()` 中严禁使用 LINQ、字符串拼接（`+`）、`new` 临时集合或频繁 `Instantiate/Destroy`。
   * 飘字（伤害/金币）、粒子尾焰、火箭实体必须全部走 **ObjectPool 对象池**。
5. **Shader 变体严控**：
   * 禁用 Standard Shader，统一使用精简的 `URP/SimpleLit`、`URP/Unlit` 及自定义轻量化尾焰/大气渐变 Shader。
   * 必须维护 `ShaderVariantCollection` 并在打包时剥离无用变体（阴影、雾效、多光源等）。

---

## 3. 分层软件架构设计（Clean Architecture for Unity）

为了确保多个 Coding Agent 并行开发不打架、数值可 100% 单元测试、且架构师可以高效审查 GitHub 代码，强制采用 **5 层严格单向依赖架构**（通过 Unity `.asmdef` 物理隔离，编译期防止违规引用！）：

```text
┌─────────────────────────────────────────────────────────────┐
│  5. Starbase.Presentation  (UI / 场景表现 / 相机 / VFX / 音效) │
│     依赖: Gameplay, Simulation, Data, Platform               │
├──────────────────────────────┬──────────────────────────────┤
│  4. Starbase.Gameplay        │  4. Starbase.Platform        │
│  (试飞/回收微操控制器、输入)  │  (IPlatformService / 微信SDK) │
│  依赖: Simulation, Data      │  依赖: 无 (独立接口层)         │
├──────────────────────────────┴──────────────────────────────┤
│  3. Starbase.Simulation  [★ 纯 C# 核心层，禁止引用 UnityEngine!] │
│  (三厂状态机、经济公式、火箭性能、载人系统、合同、离线结算)       │
│  依赖: Data                                                  │
├─────────────────────────────────────────────────────────────┤
│  2. Starbase.Data        [纯 C# 数据结构与配置 Schema]        │
│  (SaveData, ConfigModels, BigDouble 数值类型, 事件定义)       │
├─────────────────────────────────────────────────────────────┤
│  1. Starbase.Tests       (NUnit EditMode / PlayMode 测试)    │
└─────────────────────────────────────────────────────────────┘
```

### 架构关键约束说明
* **`Starbase.Simulation` 零 Unity 依赖原则**：
  * 该程序集内**不允许出现 `using UnityEngine;`**。
  * 所有时间推进通过外部显式传入 `Tick(double deltaTime)` 驱动！
  * **好处**：① 可以在 10 毫秒内用单元测试模拟挂机 24 小时验证经济是否崩溃；② 离线收益可直接复用同一套逻辑做快进近似；③ UI 与表现层重构完全不影响核心数值。
* **事件驱动（Event Bus / C# Events）解耦表现层**：
  * Simulation 状态变化时抛出强类型事件（如 `OnRocketAssembled`、`OnRocketLaunched`、`OnLaunchStageRevenue`、`OnBoosterLandingStarted`、`OnBottleneckChanged`），Presentation 层订阅事件并播放对应动画/粒子/飘字，**严禁 Simulation 反向调用 UI 或 MonoBehaviour**。
* **平台抽象层（`IPlatformService`）**：
  * 所有微信能力（存档、激励视频广告、震动、分享、登录、生命周期 `OnHide/OnShow`、GC）必须隐藏在 `IPlatformService` 接口后。
  * 在 Unity Editor 调试时自动注入 `EditorMockPlatformService`；打包微信小游戏时通过宏 `#if UNITY_WEBGL && !UNITY_EDITOR` 注入 `WeChatPlatformService`。

---

## 4. 工程目录与 Assembly Definition 规范

```text
Assets/
└── _Project/
    ├── Configs/                    # JSON/ScriptableObject 策划配置表（由 YooAsset 管理）
    │   ├── facilities.json
    │   ├── rockets.json
    │   ├── milestones.json
    │   ├── contracts.json
    │   └── astronauts.json
    ├── Art/                        # 模型、材质、贴图、SpriteAtlas、Shader（严禁中文命名）
    │   ├── Models/Rockets/         # 模块化部件：Engines/, Tanks/, Fairings/, Fins/
    │   ├── Models/Base/            # VAB、发射塔、驳船、着陆坪、筷子机械臂
    │   ├── Shaders/                # 轻量大气渐变、马赫环尾焰、不锈钢反射
    │   ├── UI/Atlases/             # 必须打包为 SpriteAtlas
    │   └── VFX/                    # 尾焰、液氧白雾、爆炸、音爆云
    ├── Audio/                      # 压缩音频（MP3/Vorbis，单声道优先）
    ├── Prefabs/
    ├── Scenes/
    │   ├── 00_Bootstrap.unity      # 极简首包场景：初始化 YooAsset + 存档 + 微信 SDK
    │   └── 01_SpaceportMain.unity  # 主基地场景（挂机 + 相机切换至试飞/回收区域，单场景零切换卡顿）
    └── Scripts/
        ├── Data/                   # Starbase.Data.asmdef (No Engine References)
        ├── Simulation/             # Starbase.Simulation.asmdef (No Engine References)
        │   ├── Pipeline/           # 三厂流水线状态机与瓶颈分析器
        │   ├── Economy/            # 货币、升级、离线收益计算
        │   ├── Rockets/            # 火箭模块性能合成与可靠性计算
        │   ├── Crew/               # 航天员、载人认证、空间站
        │   └── Contracts/          # 商业合同生成与进度追踪
        ├── Gameplay/               # Starbase.Gameplay.asmdef
        │   ├── ManualFlight/       # 手动试飞冲高（Max-Q、热分离 QTE 控制器）
        │   ├── PrecisionRecovery/  # 精准回收（再入侧风、Suicide Burn 判定）
        │   └── Camera/             # 基地视角 <-> 升空追踪 <-> 回收特写 运镜机
        ├── Platform/               # Starbase.Platform.asmdef
        │   ├── IPlatformService.cs
        │   ├── EditorMockPlatformService.cs
        │   └── WeChatPlatformService.cs
        ├── Presentation/           # Starbase.Presentation.asmdef
        │   ├── BaseView/           # 三厂动画、火箭模块化组装器（RocketAssembler）
        │   ├── HUD/                # 工业遥测风格 UI、升级面板、瓶颈告警
        │   ├── Pooling/            # 通用泛型对象池（飘字、粒子、箭体）
        │   └── Audio/              # 音频管理器
        └── Tests/
            └── EditMode/           # Starbase.Tests.EditMode.asmdef
```

---

## 5. 核心子系统技术方案详述

### 5.1 三厂流水线状态机（Simulation.Pipeline）
采用 **有限队列 + 令牌槽位模型**，完全确定性、无物理刚体抖动风险：
* **建造厂（VAB）**：拥有 `bayCount` 个装配槽，每个槽独立计时 `progress / buildTime`；完成后将一枚 `RocketInstance` 推入 `readyQueue`（有容量上限 `maxBuffer`，满仓则触发 `VAB_BLOCKED` 瓶颈提示）。
* **发射厂（LaunchComplex）**：拥有 `padCount` 个发射工位。工位空闲且 `readyQueue > 0` 时拉取箭体，依次流转状态：
  `Idle -> Rollout(转运) -> Fueling(加注) -> Countdown(点火) -> Ascending(升空分阶段产钱) -> Cooldown(塔架清理)`。
  * 若 `readyQueue == 0`，触发 `PAD_STARVED`（提示升级建造厂）。
* **回收厂（RecoveryFacility）**：当火箭达到 `Tier >= 2` 且完成级间分离时，生成一个 `ReturningBooster` 事件进入回收队列：
  * 若 `activeRecoveries < landingPadSlots`：进入 `Descending(着陆动画) -> Refurbishing(整备翻新) -> Completed(返还复用资金与赏金)`。
  * 若回收工位已满：助推器无法安全降落，折损为低比例残骸收益，并触发 `RECOVERY_OVERFLOW`（提示升级回收厂）。

### 5.2 模块化火箭外观拼装（RocketAssembler）
* 不为每种升级组合做几十个整箭模型！
* 采用 **Socket 挂点拼装架构**：
  * 每个火箭由 `EnginePrefab` + `CoreTankPrefab` + `SideBoosterPrefab(可选)` + `FairingOrCrewPodPrefab` + `GridFinsPrefab` 组成。
  * 各部件预设 `TopSocket` / `BottomSocket` / `SideSocket` Transform，升级任意部件时动态替换对应模块并自动对齐高度，极大节省美术量与内存。

### 5.3 单场景无缝切换架构（基地 ↔ 试飞 ↔ 回收）
* 微信小游戏频繁 `SceneManager.LoadScene` 容易卡顿和内存波动。
* **采用单主场景分层相机方案**：
  * `BaseZone (Y: 0 ~ 100)`：海滨总装厂、发射塔、海上驳船。
  * `FlightZone (Y: 500 ~ 5000)`：试飞冲高专用垂直大气渐变通道（程序化天空盒/材质参数随高度 `altitudeKm` 平滑过渡：海蓝 → 平流层深蓝 → 太空黑 + 地球曲率弧线）。
  * 进入微操时仅切换 Cinemachine/自定义相机目标与暂停基地背景动画渲染（后台 Simulation 挂机仍持续计费！），实现 **0ms 加载切换**。

### 5.4 大数体系与存档安全
* **大数结构**：自定义轻量结构体 `BigDouble`（`double mantissa` + `long exponent`），支持格式化显示（`$1.25K`, `$4.80M`, `$9.12B`, `$3.40T`, `$1.50aa`），**结构体值类型零 GC 分配**。
* **存档系统（SaveSystem）**：
  * 格式：JSON 序列化（使用 `Newtonsoft.Json` 或轻量手写 DTO + `JsonUtility`），必须包含 `int schemaVersion` 字段以支持版本向前迁移。
  * 存储介质：微信端优先 `WX.StorageSetStringSync`（单 key 限制 1MB，游戏存档 < 20KB 极安全），预留微信云开发（CloudBase）云存档异步同步接口。
  * 防丢档时机：每 30 秒自动存盘 + 关键操作（解锁里程碑/大额升级/看完广告）立即存盘 + 监听微信 `WX.OnHide` 回调强制存盘。
  * 离线时间防作弊：记录上次存档时间戳，本地计算上限封顶（默认最大 8 小时），若接入云端则以服务端时间戳为准。

### 5.5 微信小游戏关键接口封装（`IPlatformService`）
```csharp
public interface IPlatformService
{
    void Initialize(Action onReady);
    void SaveString(string key, string value);
    string LoadString(string key, string defaultValue = "");
    void ShowRewardedVideoAd(string placementId, Action<bool> onComplete);
    void ShareGame(string title, string imageUrl, string query = "");
    void VibrateShort(HapticStyle style); // 点火、热分离、着陆瞬间震动反馈
    void TriggerGC();
    event Action OnAppHide;
    event Action OnAppShow;
}
```

---

## 6. 性能监控与验收基线

在开发构建（Development Build）中内置一个可开关的轻量化 **PerfHUD**（仅开发态可见，发布态通过宏剔除）：
* **目标帧率**：中低端机稳 **30 FPS**，主流机稳 **60 FPS**（可通过设置切换）。
* **DrawCall / Batches**：基地主场景 **< 60 Batches**，试飞/回收场景 **< 40 Batches**。
* **每帧 GC Alloc**：稳定态 **< 1 KB/Frame**（核心循环目标 0 B）。
* **首屏进游耗时（冷启动）**：微信真机 **< 6 秒**。
