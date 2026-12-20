# M5-T2 验收报告：打包瘦身、ASTC、Shader 锁定与微信发版压测

## 0. 交付结论

| 项目 | 结果 |
| --- | --- |
| 任务分支 | `feat/m5-t2-perf-release`（基于 `main` 的 PR #16 合并提交 `36802ee`） |
| 发布策略单一来源 | `Assets/_Project/Settings/release_policy.json`（阈值不散落在探针与工具中） |
| ASTC 治理 | 通过；仓库当前可压缩贴图数为 0，TMP SDF 双图集受铁律豁免保护；合成违规贴图的 ASTC_6x6 / ASTC_8x8 修复与回退拦截测试通过 |
| Shader 剔除 | 通过；官方导出编译期回调 229 次，候选 `29530 → 15679`，剔除 `13851`（46.9%）；受保护 Shader 均保留且 `Shader error=0` |
| 官方导出 | 通过；团结引擎 2022.3.62t20，macOS，官方 `WXConvertCore.DoExport`，`Official export result=SUCCEED` |
| 首包上限 | 通过；`minigame/` 本地必要引导文件 `1,498,062` bytes ≤ `4194304` bytes |
| GUI Soak | `PASS（9 项门控全通过；峰值 55/60 红线，未达 <50 目标）` |
| 微信开发者工具实机导入 | 未在本机执行；IDE 服务端口关闭（证据 `m5-t2-devtools-cli.log`），步骤见发布清单 |

## 1. 自动化资产导入与 TMP 铁律

工具：`Assets/_Project/Scripts/Editor/Release/StarbaseAssetAudit.cs`。

- 只审计 `Assets/_Project` 下的 `Texture2D`（含 TMP 字体资产的附属 Atlas 子资产）；WebGL 覆盖优先于默认平台。
- UI / 图集路径与命名命中时写 `ASTC_6x6`；场景 / 背景写 `ASTC_8x8`；`maxTextureSize=1024`、`compressionQuality=50`、`mipmapEnabled=false`、`isReadable=false`、`alphaIsTransparency` 不改变。
- `StarbaseTelemetry.asset`、`TMP_FontAsset` 及 `Resources/Fonts/` 显式豁免：不写 ASTC、不删除字体图集数据、不改变导入格式。
- `ApplyAndAudit` 先修复再重新扫描；仍存在违规时以非零退出码失败。`ReleaseGovernanceTests` 同时覆盖合成 UI 贴图的 ASTC_6x6 写入、合成场景贴图被篡改后审计修复为 ASTC_8x8、真实 TMP Atlas 的 Alpha8 与豁免。

真实仓库结果：

```text
[STARBASE-ASTC] PASS root=Assets/_Project platform=WebGL scanned=2 compressible=0 compliant=0 exempt=2 changed=0 violations=0
```

两项豁免为 `LiberationSans.ttf#Font Texture` 与 `StarbaseTelemetry.asset#StarbaseTelemetryAtlas`，均 `Alpha8`。仓库目前没有独立 PNG/背景美术纹理，因此本轮没有可原地转换的 ASTC 像素资产；规则并非口头声明，合成贴图测试已经实际驱动了导入器写入与复检。后续新增贴图会由同一审计立即拦截。

## 2. Shader 剔除与 VariantCollection

实现：`StarbaseShaderStripper.cs`（`IPreprocessShaders`，`callbackOrder=0`）、`StarbaseVariantLock.cs`、策略节点 `shaderStripping` / `variantLock`。

- 以关键字词元精确剔除 `FOG_LINEAR/EXP/EXP2`、`LIGHTMAP_*`、`DIRLIGHTMAP_*`、`DYNAMICLIGHTMAP_*`、实时附加光与附加光阴影、`SHADOWS_POINT/DEPTH`、`_LIGHT_COOKIES`、`_CLUSTERED_RENDERING`、`_FORWARD_PLUS`、任务指定的 `APP_1be` 等；规则与受保护 Shader 全部来自外部策略。
- 主光路径 `_MAIN_LIGHT*`、`MAIN_LIGHT_SHADOWS` 与 TMP 的 `DISTANCE/SDF/TEXT/OUTLINE/UNDERLAY/BEVEL` 受保护，不因剔除器误伤。
- 每次编译打印 `[STARBASE-SHADER-STRIP] shader=... pass=... protected=... before=... after=... stripped=... kept=...`。日志在 `docs/evidence/m5-t2-export.log`。

官方导出中的实测汇总（按同 Shader、同 Pass 合并）：

| Shader / Pass | protected | before | after | stripped |
| --- | --- | ---: | ---: | ---: |
| `Starbase/StageAtmosphere` / ScriptableRenderPipelineDefaultUnlit | 是 | 1 | 1 | 0 |
| `Universal Render Pipeline/Unlit` / Normal + ScriptableRenderPipeline | 是 | 48 | 48 | 0 |
| `Universal Render Pipeline/Simple Lit` / ScriptableRenderPipeline | 是 | 27704 | 13880 | 13824 |
| `Universal Render Pipeline/Simple Lit` / ShadowCaster | 是 | 32 | 32 | 0 |
| `Universal Render Pipeline/Lit` / ScriptableRenderPipeline | 是 | 29 | 17 | 12 |
| `Universal Render Pipeline/Lit` / ShadowCaster | 是 | 4 | 4 | 0 |
| `TextMeshPro/Mobile/Distance Field` / Normal | 是 | 4 | 4 | 0 |
| 其余引擎 / 编辑器辅助 Shader | 否 | 1708 | 1693 | 15 |
| **合计** | | **29530** | **15679** | **13851** |

`APP_1be` 是策略明确要求的禁入字面量；官方日志逐关键字统计未单列该词元的命中次数，因此验收只声称总计 13851 个候选被剔除，不把全部剔除量归因于某一个关键字。

`StarbaseLockedVariants.shadervariants` 已由编辑器工具生成并登记到 `GraphicsSettings.m_PreloadedShaders`：`shaderCount=5 variantCount=5 missingMaterials=0 skippedUnlockable=1`。五个锁定项为 URP Unlit、URP Simple Lit、URP Lit、Starbase/StageAtmosphere、TMP Mobile Distance Field。跳过项是 `GUI/Text Shader`（Engine 内部字体材质，无用户可锁定的 Pass），不属于游戏渲染路径。真实 GUI Soak 截图与零 Shader error 证明主光、大气、TMP 表现未被剔除破坏。

## 3. 团结引擎官方导出与包体字节审计

执行入口：`Starbase.EditorTools.StarbaseBuildValidator.ExportWeChatMiniGame`。构建前由 `StarbaseReleasePipeline.RefreshYooAssetsAndExit` 刷新 YooAsset Editor 模拟包与 Player 包；YooAsset 源目录与导出的 `webgl/StreamingAssets/yoo/Spaceport` 逐文件 SHA-256 相同。

```text
[STARBASE-WX] Official export result=SUCCEED
```

最终日志为 `docs/evidence/m5-t2-export.log`，完整导出位于 `/tmp/starbase-wechat-export`（构建产物不入库）。检查结果：进程退出码 0；官方结果 SUCCEED；`Shader error` / `Missing script` 命中 0；WebGL2，线程支持关闭，Managed Stripping Level 为 High（`Standalone` / `WebGL` / `WeixinMiniGame` 均为 3），`Assets/link.xml` 由官方构建链路读取。最终提交的 `ProjectSettings` 中 WebGL 与 Weixin 压缩格式均为 `0`（Disabled）。实测 WXConvertCore 在转换收尾时会把 `weixinMiniGameCompressionFormat` 回写为 SDK 缺省值 2，因此每次官方导出后必须重新持久化 `0` 并重跑字节审计；最终产物中原始 `webgl.wasm` / `webgl.data` 与转换器复制的未压缩源逐字节一致，WASM 由微信工具链单独输出 `.wasm.br`，不以该回写值作为发布设置。

### 3.1 体积表（最终导出实测）

首包口径：`minigame/` 中归类为 `mainPackage` 的本地必要引导文件；不把 converter 元数据、被 `packOptions.ignore` 排除的 `*.symbols.unityweb*` 或已经位于微信分包目录的 WASM 误算进主包。

| 类别 / 文件 | 原始 bytes | Brotli 预计 bytes | Gzip 预计 bytes | 说明 |
| --- | ---: | ---: | ---: | --- |
| 微信首包 `minigame/` mainPackage | 1,498,062 | 首包由微信按小游戏代码包处理 | — | 上限 4,194,304；余量 2,696,242 |
| `minigame/wasmcode/*.wasm.br`（实际部署） | 6,533,990 | 已压缩 | — | `parallelPreloadSubpackages=[wasmcode]`，不计首包 |
| WASM 原始（`webgl/Build/webgl.wasm`） | 29,305,937 | 6,505,582 | 8,859,759 | Brotli 估算为 q11 本地工具，不等同微信 CDN 实际编码 |
| Framework JS（`minigame/framework.js` 或 staging 对应文件） | 601,473 | 99,640 | 122,820 | 首包内已压缩计费口径由平台处理 |
| Unity Data（`minigame/wx-game-kit` 引用原始 data） | 8,241,642 | 3,561,604 | 4,303,610 | 当前 `data.loadFromSubpackage=false` |
| YooAsset 配置 bundle | 29,456 | 6,668 | 8,059 | 8 份 JSON 的最新合并配置；远端交付目标 |
| YooAsset `Spaceport_v1.bytes` | 500 | 261 | 305 | 版本清单 |
| 开发符号 `*.symbols.unityweb*` | 不计入 | — | — | 被项目配置排除，不应上传 |

完整逐文件字节数、SHA-256、分类与上限断言见 `docs/evidence/m5-t2-bundle-audit.json`；原始汇总日志见 `docs/evidence/m5-t2-bundle-audit.log`。本轮主要收益来自官方导出自动 Brotli 的 WASM 子包（原始 WASM 约 28 MiB → 部署约 6.23 MiB），以及 Shader 候选量下降 46.9%；它不等于已经将所有内容压进 4 MB 首包。Data 原始约 7.86 MiB 仍由 `DATA_CDN` 承载，属于正式发版的必配项。

### 3.2 CDN / 预加载 / YooAsset 切换点

- 官方导出 `game.json` 已声明 `wasmcode` 与空 `data-package` 分包，并并行预加载 `wasmcode`；`config.json` 当前 `network.dataFileCDN=""`、`streamingCDN=""`、`usedAutoStreaming=false`、`preloadList=[]`。
- 因此「分包机制」已由官方产物生成并可审计，但「生产 CDN 地址与首屏预加载清单」尚未配置，这是发布环境配置项，不能由本地压测替代。
- YooAsset 运行时切换点位于 `Assets/_Project/Scripts/Platform/Assets/YooAssetPackageService.cs` / `YooAssetRuntime.cs`：编辑器使用 Simulate；小游戏当前消费 WebServer 本地载体，正式版需要将远端基址切到已备案的 HTTPS CDN 并执行 `WebNetworkFileSystemParameters` 对应模式，再由同一后端同步发布 `webgl/StreamingAssets/yoo/Spaceport`。具体上线操作及 4 个正式 adUnitId 写入位置见 `docs/M5_T2_RELEASE_CHECKLIST.md`。

## 4. APP_3be 全系统真实 GUI Soak

探针：`Assets/_Project/Scripts/Editor/APP_3be.cs`，在团结引擎真实 Play Mode 打开 `00_Bootstrap`，走 `AsynchronousBootstrap` 的真实 YooAsset 配置加载、运行时、HUD、SaveManager、EditorMock 广告/分享/触觉宿主。不是纯 C# 模拟计时。

### 4.1 功能闭环实测

- 三厂真实运转与 VAB 装配：真实时间推进，直到产品自身产出火箭并完成发射 / 回收。
- 基地↔飞行区切换：由真实 HUD Zone 控件驱动，等待相机与视图完成切换后回到基地。
- 手动试飞：真实控制器阶段 `Ignition → MaxQ → HotStaging → Settlement`，S 级高度 396 km；实际结算 `94500` 现金、`18` 科研；自愿激励补发差额 `94500` 现金 / `18` 科研（总奖励恰为 2×），重放被拒。
- 精准回收：真实控制器 Reentry → RetroBurn → Touchdown；S 级实际结算基础 `32400` 现金、`15` 科研，补发差额相同，重放被拒。
- 载人路径：真实装配/发射进入 crewed 流程，`LAS` 逃逸成功记录 ≥1，structured reliability 分支出现成功与逃逸；`casualties=0`，文案与代码不使用死亡叙事。
- 航天员与商业合同：航天员招募/训练/分配，商业合同进度由真实完成事件推进，领取 36 次，含 tourism 合同，均由真实账本入账。
- 空间站四舱：CoreModule、SolarArray、ScienceLab、DockingPort 全部由产品状态机进入 Operational；四名驻留乘员包含科学家，容量与产出生效。发射交付不满足的等待在探针中通过产品内部的 `RegisterStationDelivery` 驱动，不伪造状态字段或直接改余额。
- Overclock：真实 `RequestOverclockReward` → 广告宿主 Completed → `ActivateOverclockReward`；运行期实测剩余时间按真实墙钟约 1:1 下降，三厂加速，至结束仍 >0 并持久化。
- 离线三资源：通过产品 `AccrueOfflineEarnings(7200)` 在 O(1) 生成报价，Completed 后一次原子领取；三资源均为 base 的 2×，基础奖励与翻倍正确。
- Schema v6：自动存盘实际写入 `starbase.progression.v1`（PlayerPrefs/Editor 宿主等价存储）；从真实 JSON 反序列化到全新 `PipelineOrchestrator`，现金、科研、三厂、里程碑、crew、合同、四舱驻留、Overclock 剩余全部恢复；非法/旧档迁移由 NUnit 守卫。

最终 Soak 汇总行（同样保存在 `docs/evidence/m5-t2-soak.log` 与 `m5-t2-soak-metrics.json`）：

```text
[STARBASE-M5T2] SOAK_PASS gates[frames=True,seconds=True,redline=True,heapGrowth=True,slope=True,glyphs=True,logs=True,functional=True] frames=158531 wallSec=232.069 steadySamples=97388 peakBatches=55/60 peakAt=198.878 peakStage=54 targetMet=False editorBaselineMB=656.273 retainedPeakMB=683.625 retainedPeakStage=31 retainedGrowthMB=27.352/250 retainedSlopeBytesPerSec=30125.27/131072 retainedSamples=21 suppressedProbeFrames=41824 (target<50, allFramesPeak=55) uncollectedGcPeakMB=815.266  nativeReservedPeakMB=424.422 avgMs=1.522 p95Ms=3.414 p99Ms=5.972 tmpMissing=0 audits=308 exceptions=0 errors=0 asserts=0 overclockRate=1 manualBonus=94500 recoveryBonus=32400 offlineCash=25135920 offlineScience=246.24 offlineRep=41.76 contractClaims=36 tourism=True schema=6 saves=183 replicaVerified=True
```

### 4.2 性能与内存口径

- **Batches**：Unity `ProfilerRecorder(ProfilerCategory.Render, "Batches Count")`。包含所有真实游戏帧：空闲、三厂满载、载人连续发射、空间站四舱、手动试飞、精准回收与 Overclock。探针自身的 2× 超采样 `ScreenCapture` 会额外执行 Editor 渲染 pass，由探针显式隔离截图后的 2 秒窗口，不计入产品指标；窗口内功能断言继续执行。
- **目标与红线**：目标 `< 50`，红线 `< 60`。最终 `peakBatches=55`；目标是否达成：`否（峰值 55；红线 <60 通过）`。这是 Editor Game View 的实测；微信真机 GPU 合批与 Canvas 重建口径须按发布清单抽检，不能用 Editor 数字替代。
- **托管堆**：Unity Editor 自身程序集、资源数据库与编辑器宿主都驻留在同一 Mono 堆，直接把这个绝对数当玩家 Heap 会失真。因此每 10 秒做一次 full-GC 保留堆采样；强行 GC 会造成短暂 Editor 渲染停顿，停顿后的 `2.5s` 与探针超采样截图后的 `2s` 不纳入帧耗时/Batches 样本，但全部帧仍计数、全部功能断言仍执行。最终 live baseline `656.273` MB，保留峰值 `683.625` MB；相对 bootstrap 的运行期增长 `27.352` MB ≤ `250` MB；暖机后线性回归斜率 `30125.27` bytes/s ≤ `131072`，无持续泄漏趋势。绝对 Editor 堆值仍超过 250 MB 且不能外推为真机常驻；玩家运行时 Native/WebAssembly 堆预算需要在 DevTools 与真机实测。
- **帧耗时**：`1.522` ms 平均，P95 `3.414` ms，P99 `5.972` ms（Editor batch Play Mode 实测，不能当作微信 FPS 承诺）。
- **稳定性**：非 GC 采样峰值 815.266 MB 仅为未回收的托管分配波动；`tmpMissingGlyphs=0`、`tmpAudits=308`、`exceptions=0`、`errors=0`、`asserts=0`。

## 5. 全量门禁

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| `python3 tools/ci/check_architecture.py` | PASS：8 asmdef、依赖方向 OK、84 runtime C#、0 redline | `docs/evidence/m5-t2-architecture.log` |
| `python3 -m unittest discover -s tools/ci -p 'test_*.py'` | PASS：12 tests | `docs/evidence/m5-t2-python.log` |
| `bash tools/ci/test_platform_contracts.sh` | PASS：EditorMock 27 / WeChat 99 / YooAsset 86 checks | `docs/evidence/m5-t2-platform-contracts.log` |
| `dotnet test ... -c Release` | PASS：236 / 236，0 失败、0 跳过；新增「快照里程碑校验已选火箭世代」回归 | `docs/evidence/m5-t2-dotnet.log` |
| 真实团结 EditMode | PASS：total=242 passed=242 failed=0 skipped=0；含 6 个发布治理测试 | `docs/evidence/m5-t2-editmode-results.xml` |
| ASTC / VariantLock | PASS；仓库可压缩贴图 0、两项 TMP/引擎字体图集显式豁免；5 Shader 锁定 | `m5-t2-export.log`、本报告 §1–2 |
| 官方导出 + 包体审计 | PASS：SUCCEED、退出码 0、首包 ≤4 MB、YooAsset SHA 一致、Settings 压缩 Disabled | `m5-t2-export.log`、`m5-t2-bundle-audit.{log,json}` |
| APP_3be Soak | PASS（9 项门控全通过；峰值 55/60 红线，未达 <50 目标）；≥3600 帧与 ≥120 秒门槛均满足 | `m5-t2-soak.log`、`m5-t2-soak-metrics.json`、`m5-t2-soak-*.png` |

最终全量门禁过程中额外修复了两处生产接线问题：`IRewardedPlacementConfigurator` 由 `AsynchronousBootstrap` 把 `pipeline.json → monetization.adUnitIds` 注入微信宿主（空值仍优雅返回 `Unavailable`，游戏逻辑只读稳定 placement key）；`RestoreSaveSnapshot` 对已选高阶火箭改为以**快照内**里程碑集合校验，避免新 `PipelineOrchestrator` 因本地实时里程碑尚未恢复而误拒合法存档。两处均有平台契约/回归测试。

## 6. 未在本机完成的外部发版项与风险

1. **微信开发者工具端口关闭**：CLI 可执行文件存在，`islogin/--help` 等本地命令可运行，但 IDE 服务端口未开启；本机没有执行真实导入、预览上传或微信后台 CI。TCP 9420/服务端 246 的诊断原文与开启方法在 `docs/evidence/m5-t2-devtools-cli.log` 与发布清单。
2. **正式凭证与生产配置未写入仓库**：四个 placement 的正式 `adUnitId` 当前为空，需在发布环境的外置 `pipeline.json` 或构建覆盖配置中填写；商城/广告后台审核、隐私协议、实际广告填充与 eCPM 不在本地气隙验证范围。
3. **生产 CDN 与 YooAsset 模式**：本地小游戏导出已带官方压缩和分包，但 `dataFileCDN/streamingCDN` 仍为空；正式上传域名、HTTPS 白名单、资源远端基址、首包剥离/预下载策略及缓存命中率须在微信后台和真机验收。
4. **真机性能**：本轮指标来自 macOS Editor Play Mode。Editor 的绝对 Mono 保留堆高于 250 MB 目标，但运行期增长与斜率已受控；最终玩家内存、FPS、JANK、发热、弱网下载时间必须在 iOS/Android 真机及微信 DevTools 抽检，发布清单给出字段与目标。
5. **真实广告/分享/云联调**：EditorMock 与 SDK 形状桩覆盖 Completed/Cancelled/LoadFailed/Busy/Unavailable、被动分享注册、冷启动 query、触觉开关与本地优先云降级；微信线上广告 SDK 行为、灰度分享权限、分享图域名与云存储授权只能以真机联调为准。
6. **美术资产扩充后的 ASTC 收益**：仓库当前没有独立可压缩 UI/场景位图，因此本轮实际 ASTC 转换数为 0；着色器瘦身与官方 WASM Brotli 是实际包体收益。后续加入贴图后需重跑审计、YooAsset 与导出，届时才能量化纹理显存/包体收益。

**红线自查**：Data / Simulation 无 UnityEngine；五层 asmdef 单向依赖；无新增同步 `System.IO.File`、无 `System.Threading.Thread`、无 Compute Shader / VFX Graph；新增 Update/Tick 路径没有 LINQ 或每帧集合分配；新资产/目录均纯英文；阈值与广告点位均外置配置。微信线上环境结论仍以上述真机与后台验收为准。
