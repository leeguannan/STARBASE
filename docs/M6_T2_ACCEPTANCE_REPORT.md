# M6-T2 验收报告：星港蓝图中文指挥舱 · 全链路交互与合成音频

- **分支**：`feat/m6-t2-blueprint-chinese-ui`
- **Pull Request**：[leeguannan/STARBASE#20](https://github.com/leeguannan/STARBASE/pull/20)
- **基线**：`ceacd42`（M6-T1 PR #19 合并后的 `main`）
- **范围**：只在 Presentation、Editor、配置、美术资源与发布策略内改造；未触碰 `Starbase.Simulation` 与 `Starbase.Data` 的业务逻辑。
- **目标**：把 M6-T1 的深空蓝图世界包装成可运营、可读、可试听反馈的完整产品界面：全中文主控台、组件化卡片与矢量图标、四页 HUD 证据、手飞/回收中文覆盖层、程序合成音频、启动场与轨道层视觉修正。

---

## 1. 交付总览

| 模块 | 交付物 | 结果 |
| --- | --- | --- |
| 中文主控台 | `TelemetryHud.Blueprint.cs`（1010 行） | 独立 `BlueprintChineseCanvas`，五页（星港 / 机库 / 任务 / 轨道站 / 补给）全中文；保留旧 HUD 层级与按钮接线，仅停止绘制旧英文 chrome |
| 美术资源 | `StarbaseM6T2ArtBuilder.cs`、`Resources/UI/*` | 38 个切片 UI 图标/卡片/纹理进入 `StarbaseUiAtlas`；`OrbitHero.jpg` 主视觉；全部走本地生成与 URP/内置 Sprite，无网络加载 |
| 中文字形 | `Resources/Fonts/StarbaseChinese.asset`、`Art/Fonts/SourceHanSansCN-Medium.otf` | 思源黑体 Source Han Sans CN Medium，72pt / SDFAA / 2048² Alpha8，共烘入 **635** 个字形，覆盖全部界面中文与 ASCII 符号 |
| 押字反馈 | `TelemetryHud.cs`、`PooledViews.cs`、`blueprint_art.json` | 金额飘字绑定动态 ASCII 字体、逐车道错峰上浮、屏幕预留带避让顶部 chrome；五条 +$ 飘字同帧完整零重叠 |
| 按压反馈 | `BlueprintPressFeedback.cs` | 新按钮 PointerDown/Up 的缩放与描边反馈，不改业务按钮职责 |
| 音频 | `Presentation/Audio/StarbaseAudioEngine.cs`（230 行） | 纯 C# 运行时 PCM 合成、单 `AudioSource` 播放；点击、升级、五段收益、点火、里程碑六类提示音；静音门控与资源释放齐全 |
| 手飞覆盖层 | `ManualFlightOverlay.cs` | 驾驶舱中文重绘：阶段标签、推力/压力/高度仪表、操作按钮与告警语义中文，保留既有手动试飞控制器与探针接线 |
| 回收覆盖层 | `PrecisionRecoveryOverlay.cs` | 回收舱中文重绘：下降率/横向偏差/剩余燃料/节流阀/回收等级，保留既有精确回收控制逻辑 |
| 轨道层修正 | `OrbitalStationView.cs` | 地球大气与陆地描边固定渲染队列 `-120`，始终在上升前景线框火箭与尾焰之后 |
| 启动场氛围 | `blueprint_art.json` `effects.mist` | 烟雾 alpha/扩张/横向速度调优，火箭脚下柔和多层白灰云，不过曝、不吞没 VEE 线框 |
| 发布治理 | `release_policy.json`、`StarbaseM6T2ArtBuilder.cs` | 原始 OTF 为构建期字体源、列入字体豁免；贴图审计 ASTC_6x6 通过；Shader 变体锁 8/8 不变 |

运行时 C# 文件数 `86 → 89`，新增内容全部属于 Presentation；`check_architecture.py` 仍为 0 redline。

---

## 2. 界面设计：读得到、按得动、看得清

### 2.1 顶部遥测条

- 品牌区保留 `STARBASE` 拉丁标识，主标题改为「星港轨道计划」，上方金色眉题「航天发射 · 轨道建造 · 深空探索」。
- 右上角常驻金色胶囊「适龄提示 12+」与设置齿轮入口。
- 三张切角资源卡：资金（金）、科研（青）、声誉（金）。
- 深色底为 `#071019/#0B1526` 家族，细青描边与金色高亮建立层级；数字用大字号与粗字重，中文标签降低对比度，形成「数据优先」的遥测扫描动线。

### 2.2 底部五页指挥舱

统一结构：切角深色卡片 + 左侧标题/副标题 + 右侧终端 code + 页面内容 + 五等分图标导航。所有按钮使用真实 TMP 文本、`Button` 点击区与 PressFeedback，文本无截断、无重叠。

| 页面 | 中文内容 | 关键验收点 |
| --- | --- | --- |
| 星港首页 | 现役火箭摘要卡（猎隼 T2）、点火试飞 CTA、轨道站/精准回收/任务合同三入口、深空里程碑进度 | 首次启动主视区仅占约 30% 高度，CTA 完整显示「点火试飞」；无英文旧按钮残留、无空金色 pill、无豆腐字 |
| 机库 | 子标签「火箭 / 工厂」；T1–T5 型号列表与五模块升级条目 | 右侧终端 code 与子标签不重叠；卡片名称/数值/按钮完整 |
| 任务 | 子标签「合同 / 乘员」；合同收益、进度、刷新入口；乘员角色卡与调配按钮 | 中文角色与状态可读，按钮不压卡片，无缺字 |
| 轨道站 | 在轨资产总览、四舱段状态/建造入口 | 中文 + 实时状态；与 M6-T1 轨道视图和站模块事件保持绑定 |
| 补给 | 自愿补给包、超频/振动开关说明 | 商业/奖励入口文案完整；不是强制付费，保留原有 Monetization 事件接线 |

工艺细节：

- `BpTextTop/BpText` 统一设置烘焙字体、行距、省略策略与对齐；英文子标题全部替换为中文。
- 修复首版 `AgeBadge` 富文本裁切：改为独立 `AgeValue` 文本并按胶囊内宽居中，实拍完整显示「适龄提示 12+」。
- `_bpDeckCode` 仅在首页/轨道/补给显示，机库与任务页交给子标签行，根除重叠。
- 首页 CTA 文案短化为动词短语，避免图标 + 长文本横向溢出。

### 2.3 字体与图标管线

1. `tools/art/generate_m6t2_ui_assets.py` 确定性生成 UI 源图与清单。
2. `Starbase.M6T2ArtBuilder.BuildAllFromCommandLine`：
   - 生成/配置 38 个 Sprite 切片，写入 `StarbaseUi.spriteatlas`；
   - 扫描 Presentation / Editor / Configs / Blueprint 中的中文字符 + 固定符号 + 可打印 ASCII，使用 `TMP_FontAsset.CreateFontAsset(osFont, 72, 6, SDFAA, 2048×2048, Dynamic)` 动态加入字形；
   - 烘完置 `AtlasPopulationMode.Static` 后持久化；日志 `requested=635 complete=True missing= atlases=1`，回读 `glyphs=635 format=Alpha8 mode=Static`。
3. 运行时 `SpaceportRuntime.ResolveTelemetryFont()` 优先加载 `Fonts/StarbaseChinese`，保留旧 `StarbaseTelemetry` 与 LiberationSans 动态兜底。
4. **踩坑记录**：把中文静态字体用于运行时拼接的金额押字时，TMP `characterCount=0 / bounds=0`，飘字存在但不可见。修复为「静态中文面给控制室固定标签，动态 `StarbaseTelemetry` 面给 `+$3.22K` 这类运行时 ASCII 串」，并在池激活时 `ForceMeshUpdate`。字体职责分离写在 `CreatePopup` 注释中。

### 2.4 金额飘字：五车道零重叠

- 结算顺序：`SpawnStageCurrencyPopup` 取 lane `maxLanes-1-slot`，Delay `slot × delayPerLaneSec`，alpha 从 0 淡入。
- 早到事件占上车道，后到事件稍晚出现在下车道；车道步进 64 单位，节奏沿用 `blueprint_art.json popup`。
- 旧英文阶段标签与金额分开后，押字只显示 `+$X.XXK`，48pt Bold、深色描边。
- 新 HUD 下飘字绘制在 `BlueprintChineseCanvas` 最上层；`startOffsetY=-130` 预留顶部 chrome，首条顶端低于青色分隔线，末条仍高于火箭尖端。
- 实拍主图同一帧可见五条完整押字：`+$3.22K / +$5.12K / +$6.48K / +$7.45K / +$8.33K`，无文字互压、无按钮/标题遮挡。

---

## 3. 音频引擎：零外部音频包的星港声景

`StarbaseAudioEngine` 为普通 C# `IDisposable`，不引入额外包、不依赖 Addressables 或网络。它把确定性 PCM 样本写入运行时创建的 `AudioClip`（44.1 kHz、单声道、`SetData`），由一个 `AudioSource`（2D、不自动播放）触发。

| Cue | 实测时长 | 设计 |
| --- | --- | --- |
| Click / Tab / Button | 0.084 s | 短促高频轻点，不掩盖连续操作 |
| Upgrade | 0.560 s | 双音上行确认 |
| Payout(stage 0..4) | 0.300 s | 五段不同基频的收益到账；第 N 段音高递进，与五段金额飘字同步语义 |
| Ignition | 2.850 s | 低频隆隆 + 上行啸音，覆盖点火蓄力段 |
| Milestone | 1.800 s | 和弦式成就提示，用于高度里程碑解锁 |

接线：

- `SpaceportRuntime.Prepare` 创建引擎 → `Hud.BindAudio(_audio)`。
- HUD 交互：页签、开始手飞/回收、机库型号与模块、设施、站舱、科学家、合同领取/刷新、超频、离线领取、设置、静音开关统一触发 Click。
- 运行时事件：`OnRocketLaunched`/进入手飞 → Ignition；`OnRocketModuleUpgraded`、`OnActiveRocketTierChanged`、`OnCrewedModulePurchased` → Upgrade；`OnLaunchStageRevenue` → 按 `StageIndex` 播对应 Payout；`OnMilestoneUnlocked` → Milestone。
- 静音开关同时写引擎 `SetMuted` 与 `AudioListener.volume`，并持久化到原设置存储。
- `Dispose` 退订全部事件并销毁运行时 Clip，防止场景重载泄漏。

真实 Play Mode 证据（`docs/evidence/m6-t2-runtime-audio.log`）：

```text
[STARBASE-M6T2] AUDIO ready=True clickSec=0.084 upgradeSec=0.560 payoutSec=0.300 ignitionSec=2.850 milestoneSec=1.800 payoutStages=5 muteGate=True sampleRate=44100
[STARBASE-M6T2] COMPLETE errors=0 detail= steps=12
```

说明：该证据验证了运行时合成、Clip 时长、五段音高映射、静音门控与 UI 真点击链路；自动夹具不包含对扬声器输出的人工主观听感评分。

---

## 4. 视觉修正与真实游戏链路

### 4.1 轨道排序

上升中曾出现线框地球的蓝色大气光晕盖到白色火箭与尾焰之上，破坏「航天器在前、行星在后」的空间读序。`OrbitalStationView` 的全部地球/轨道环/站模块渲染器统一设置 `sortingOrder = OrbitalSortingOrder = -120`；URP Transparent 队列内按 sortingOrder 排序，随后场景前景以默认 0 绘制，无需改 Simulation 或飞行姿态公式。

重拍确认：手动上升中，线框白火箭、蓝白焰芯、暖色 halo 清晰压在深蓝地球经纬网与金虚线轨道之前；发射场仍保留 M6-T1 的线框世界。

### 4.2 烟雾调优

`effects.mist`：`alpha 0.078 → 0.112`，`endScaleX 0.94 → 1.08`，`endScaleY 0.70 → 0.76`，`velocityXBase 0.42 → 0.50`，`velocityXStep 0.14 → 0.16`。启动瞬间在发射台底形成柔和的半透明白雾团，随上升横向扩散，alpha 不叠加成死白。

### 4.3 手飞 / 回收实机证据

`M6T2FlightProbe` 在真实团结编辑器 Play Mode 内用与玩家相同的 `PressPrimary/ReleasePrimary/TapPrimary` 控制器输入驱动：

```text
[STARBASE-M6T2-FLIGHT] MANUAL phase=Settlement charge=0.810 pressure=0.648 staging=0.805 altKm=396.000 focused=True
[STARBASE-M6T2-FLIGHT] MANUAL_SETTLEMENT t=25.719 grade=S
[STARBASE-M6T2-FLIGHT] RECOVERY_SETTLEMENT t=63.469 grade=S speed=1.400 lateral=0.000
[STARBASE-M6T2-FLIGHT] COMPLETE errors=0 detail= stage=15 ignition=True maxq=False staging=True settlement=True reentry=True burn=True recoverySettlement=True
```

- 点火、热分离、上升结算、再入、反推、回收结算 6 个阶段均产生真实覆盖层与截图。
- `maxq=False` 表示自动抓帧器在该次运行没有命中 Max Q 截图窗口，不表示 Max Q 阶段未执行；控制器完成了到 396 km 结算的整个手飞状态机。该限制如实保留，不将缺失的 Max Q 截图计入证据。

---

## 5. 实拍证据（团结编辑器真实 Play Mode，2160×3840）

全部为 `ScreenCapture.CaptureScreenshot(path, 2)` 从 1080×1920 竖屏 GameView 超采样输出。

### 5.1 主视觉

![星港主发射场：新中文 HUD、蓝图发射场、五条零重叠押字](evidence/m6-t2-main-launch-field.png)

- **主发射场** `m6-t2-main-launch-field.png`：顶部中文遥测 + 五车道翠绿押字 + 琥珀 VAB/塔吊 + 青色工厂/输送/脐带塔 + 白线框火箭暖 halo + 紫色回收塔 + 月/海面；新 UI 与蓝图世界同屏成立。

### 5.2 中文控制室八联证据

| 页面 | 文件 |
| --- | --- |
| 星港首页 | [m6-t2-home-console.png](evidence/m6-t2-home-console.png) |
| 机库 · 火箭 | [m6-t2-hangar-rockets.png](evidence/m6-t2-hangar-rockets.png) |
| 机库 · 工厂 | [m6-t2-hangar-factories.png](evidence/m6-t2-hangar-factories.png) |
| 任务 · 合同 | [m6-t2-missions-contracts.png](evidence/m6-t2-missions-contracts.png) |
| 任务 · 乘员 | [m6-t2-missions-crew.png](evidence/m6-t2-missions-crew.png) |
| 轨道站 | [m6-t2-orbital-station.png](evidence/m6-t2-orbital-station.png) |
| 补给站 | [m6-t2-supply-shop.png](evidence/m6-t2-supply-shop.png) |
| 设置 / 适龄徽章 | [m6-t2-settings-rating.png](evidence/m6-t2-settings-rating.png) |

### 5.3 飞行与回收

| 阶段 | 文件 |
| --- | --- |
| 手动点火蓄力 | [m6-t2-manual-ignition.png](evidence/m6-t2-manual-ignition.png) |
| 热分离上升（地球已退至火箭之后） | [m6-t2-manual-staging.png](evidence/m6-t2-manual-staging.png) |
| 上升结算 S | [m6-t2-manual-settlement.png](evidence/m6-t2-manual-settlement.png) |
| 再入反推橙色焰 | [m6-t2-recovery-retro-burn.png](evidence/m6-t2-recovery-retro-burn.png) |
| 回收结算 S | [m6-t2-recovery-settlement.png](evidence/m6-t2-recovery-settlement.png) |

---

## 6. 门禁与可复现验证

所有命令在项目根 `~/Workspace/STARBASE` 执行；`TJ=/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie`。

| 门禁 | 命令摘要 | 最终结果 | 证据 |
| --- | --- | --- | --- |
| C# 导入编译 | `$TJ -batchmode -nographics -quit -projectPath "$PWD" -logFile …` | exit 0，无 `error CS`、无 Shader error | `/tmp/m6t2-compile10.log` |
| 分层架构守卫 | `python3 tools/ci/check_architecture.py` | **PASS**：8 asmdef、依赖方向 OK、89 runtime C#、0 redline | `/tmp/m6t2-arch.log` |
| 纯 C# dotnet 测试 | `/opt/homebrew/bin/dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore` | **236 / 236 通过**，失败 0，跳过 0 | `/tmp/m6t2-dotnet.log` |
| 团结 EditMode 测试 | `$TJ -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults /tmp/m6t2-editmode.xml -logFile /tmp/m6t2-tests.log` | **242 / 242 通过**，失败 0，跳过 0，exit 0 | [m6-t2-editmode.xml](evidence/m6-t2-editmode.xml) |
| CI Python 单测 | `python3 -m unittest discover -s tools/ci -p 'test_*.py'` | **12 tests OK**，exit 0（含包审计/配置/回归守卫） | `/tmp/m6t2-python.log` |
| 平台契约 | `bash tools/ci/test_platform_contracts.sh` | EditorMock **27**、WeChatPlatformService **99**、YooAssetPackageService **86** 全 PASS | `/tmp/m6t2-contracts.log` |
| WebGL ASTC 审计 | `$TJ … -executeMethod Starbase.EditorTools.StarbaseAssetAudit.ApplyFromCommandLine -logFile docs/evidence/m6-t2-astc.log` | **PASS**：scanned=6 compressible=2 compliant=2 exempt=4 changed=0 violations=0 | [m6-t2-astc.log](evidence/m6-t2-astc.log) |
| Shader 变体锁 | `$TJ … -executeMethod Starbase.EditorTools.StarbaseVariantLock.BuildFromCommandLine` | **LOCKED**：shaderCount=8、variantCount=8、missingMaterials=0、skippedUnlockable=1（GUI/Text 无锁定 pass） | [m6-t2-variants.log](evidence/m6-t2-variants.log) |
| 真实 Play Mode UI/音频 | `$TJ -projectPath "$PWD" -executeMethod Starbase.EditorTools.M6T2UiProbe.Begin` | 8 页实拍 + 12 步真交互 click；音频 ready/muteGate 通过；COMPLETE errors=0 | [m6-t2-runtime-audio.log](evidence/m6-t2-runtime-audio.log) |
| 真实手飞/回收 | `$TJ -projectPath "$PWD" -executeMethod Starbase.EditorTools.M6T2FlightProbe.Begin` | stage=15，6 阶段 flags 真，手飞 S / 回收 S，errors=0 | [m6-t2-runtime-flight.log](evidence/m6-t2-runtime-flight.log) |
| 稳态渲染批次 | M6T1BlueprintProbe 真实 Play Mode `ProfilerRecorder(Batches Count)` | mean **20.424** / peak **34** / steady samples **20877**，目标 <50 达成；全 tick peak 285（含首帧/截图帧） | [m6-t2-batches.json](evidence/m6-t2-batches.json) |
| 空白/冲突守卫 | `git diff --cached --check -- '*.cs' '*.json' '*.md' '*.py' '*.shader'` | exit 0；手写源码、配置、文档、生成脚本无空白错误。Unity 原生 YAML（.meta/字体资源）的序列化尾随空格与编辑器原始日志不在此范围。 | `/tmp/m6t2-diffcheck.log` |

### 6.1 测试失败的定位与修复（保留过程）

首轮 EditMode 为 239/242，三项 `ReleaseGovernanceTests` 失败，唯一根因是新增的构建期源字体 `SourceHanSansCN-Medium.otf` 在 `Assets/_Project/Art/Fonts/` 下被 Unity 导入为内嵌 Font Texture，被 ASTC 审计识别为 `MissingTextureImporter`。该 OTF 是构建期输入，不进入 `Resources`、不进安装包纹理；将它的精确路径加入 `release_policy.json` 的 `exemptFontAssets` 后，审计 `violations=0`，三项测试恢复，EditMode **242/242**。这不是放宽 UI 图集要求：两张真实 UI 位图 `StarbaseUiAtlas.png` 与 `OrbitHero.jpg` 仍必须是 ASTC_6x6、maxSize1024、不可读、无 mipmap，全部通过；TMP Alpha8 SDF 字形图集继续按既有字体豁免规则处理。

`StarbaseVariantLock.BuildFromCommandLine` 会在 `ProjectSettings/GraphicsSettings.asset` 多写一行空 `{fileID: 0}`（工具既有行为），本轮已还原该单行噪声；`StarbaseLockedVariants.shadervariants` 仍是 8 个受保护 Shader，无额外 diff。

---

## 7. 资源与性能说明

- **二进制资源**：`StarbaseChinese.asset` 约 8.3 MB（2048² Alpha8 单图集 + 字符/字形表，静态烘焙，运行时无动态中文字形生成开销）；`StarbaseUiAtlas.png` 108 KB；`OrbitHero.jpg` 49 KB；39 个切片 UI 资源全部本地生成可复现。
- **运行时内存/GC**：新 HUD Build 只在 `Prepare` 执行一次；Tick 中使用缓存的文本缓冲区/视觉元素，图标从 SpriteAtlas 同步取用；未引入每帧字符串拼装或 LINQ。实时批次均值约 20.4，较 M6-T1 更丰富但仍有 59% 余量到 50 上限。
- **声音**：Clip 在启动时一次合成，播放零 GC；未新增 AudioMixer/第三方音频插件依赖。
- **字体回退**：若未来包体裁剪删除烘焙中文面，`ResolveTelemetryFont` 会退回原 LiberationSans 动态路径，但这会失去中文字形；发布构建应保留 `Resources/Fonts/StarbaseChinese.asset`（本次变体锁/审计均识别其存在）。

---

## 8. 已知边界与后续建议

1. `M6T2FlightProbe` 的自动抓帧没有保存 Max Q 单帧；Max Q 状态机由自动手飞流程实际穿越，但视觉人工复核仅覆盖点火、热分离、结算、再入/反推、回收。
2. 音频验收为可重复的程序化时长/门控/事件接线与运行时生成成功证据，未做人工听感评分；若需商业级声学设计，可在此无依赖骨架上继续替换采样层或加 AudioMixer。
3. 旧 `M6T1BlueprintProbe` 现在会反映新中文 HUD 并写出新的 metrics；归档的 M6-T1 指标文件保持其历史值，M6-T2 性能使用独立 `m6-t2-batches.json`，避免跨里程碑证据串线。
4. 原始截图工作目录已清理，仅保留上表列出的归档证据；运行探针会重新生成 `m6-t1-raw/`、`m6-t2-raw/`，提交前需再次按本表精选归档。

---

## 9. 结论

M6-T2 在真实团结编辑器竖屏渲染中完成从「能玩的蓝图原型」到「可读可操作的中文星港商业界面」的升级：五页中文控制台与八个全屏实拍无缺字、无溢出、无按钮遮挡；手飞与回收覆盖层贯通至 S 级结算；王冠主视觉同时容纳新 HUD、蓝图发射场、五条零重叠收益飘字与调优烟雾；音频引擎在不增加任何第三方包的前提下提供六类真实可播放提示音；轨道深度排序修复了上升阶段的前后景遮挡。Simulation/Data 未改，242 个团结 EditMode 测试、236 个纯 C# 测试、12 个 Python 守卫、212 项平台契约检查、ASTC 审计与 8/8 Shader 变体锁全部通过，真实 Play Mode 错误数为 0。
