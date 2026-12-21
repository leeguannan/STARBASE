# M6-T1 验收报告：深空工程蓝图主舞台、发光线框星港与线框地球

- **任务**：M6-T1 · Dark Sci-Fi Aerospace Blueprint 视觉重构
- **分支**：`feat/m6-t1-blueprint-scifi-world`（基于干净的 `main` @ `76696e7`，M5-T2 基线）
- **PR**：[#19 — feat(presentation): M6-T1 dark aerospace blueprint spaceport, wireframe rockets and orbital Earth](https://github.com/leeguannan/STARBASE/pull/19)，目标分支 `main`
- **前序处理**：PR #18「蓝天白云 / 圆润塑料」已关闭并注释 `Superseded: pivoting from pastel daylight style to Dark Aerospace Blueprint Sci-Fi aesthetic.`；不合入 main。
- **结论**：**PASS**。真实团结引擎 GUI Play Mode 四张 2160×3840 证据齐全；稳态 Batches 均值 **16.308**、峰值 **25**（目标 < 50）；Shader error = **0**；真实 EditMode **242/242**；纯 C# **236/236**；架构红线 **0**；ASTC 审计 **PASS**；新 Shader 全部锁定。

---

## 1. 交付效果（实拍）

### 1.1 深空蓝图主发射场

![深空蓝图主发射场：琥珀金 VAB、冰青输送带、纯白 T2 点火烟焰光晕、紫色回收塔、五条错峰翠绿飘字](evidence/m6-t1-main-launch-field.png)

实拍文件：`docs/evidence/m6-t1-main-launch-field.png`（2160×3840 PNG，真实 Play Mode `ScreenCapture` ×2）。

- 深空午夜蓝渐变 + 细工程网格 + 稀疏星点 + 右上柔白弯月；约 68% 处竖向虚线分界左发射台 / 右近海。
- 左：琥珀金 `#E8B84B` 高挑 VAB，8 层水平桁架 + 3 列立柱 + 交叉斜撑，右侧塔吊悬臂/吊钩，塔顶红绿状态条，内部暗金总装火箭剪影。
- 左下：冰青 `#5CE1FF` 工厂锯齿屋顶 + 烟囱 + 带轮水平输送带 + 垂直脐带加注塔；发光青色小方格沿带体向发射台移动，两条加注臂伸向箭体。
- 中央：纯白 `#F2F8FF` + 深蓝实底 `#08111E` 的修长 T2 线框火箭，头锥/级间环/焊缝/舱门/后掠尾翼/钟形喷口清晰；喷口紧贴白金-冰蓝焰锥，大范围低 alpha 暖色径向光晕，底部柔白半透明烟团。
- 右：电光紫蓝 `#8C82FF` 独立海上回收塔，交叉 X 桁架 + 平台 + 吊臂 + 绿色 `#5EE69D` 夹持臂 + 6 条暗青海浪线框。
- 上方：五段发射奖励翠绿 `#72D88B` 飘字 **+$3.22K / +$5.12K / +$6.48K / +$7.45K / +$8.33K** 同帧可见、垂直错峰、零重叠；早到者在上车道并先淡出。

### 1.2 T1–T5 锐利线框火箭蓝图陈列

![T1 至 T5 线框火箭陈列](evidence/m6-t1-rocket-lineup.png)

实拍文件：`docs/evidence/m6-t1-rocket-lineup.png`（2160×3840 PNG）。

- 五枚火箭均由真实 `RocketAssembler` + `RocketRig` 生成，摆在深空蓝图坐标纸前，体量逐代递增。
- T1 探空单芯 → T2 可回收单芯（栅格舵）→ T3 三芯并联助推（两侧助推器 + 捆绑件）→ T4 修长星舰（乘员舱 + 细长逃逸塔 + 贴合肩部的前鸭翼 + 尾部大翼）→ T5 重型深空巨舰（最高最粗 + 双助推 + 密集喷口群）。
- 所有轮廓、级间环、焊缝、舱门、喷口均为程序化矢量线框 + 实底遮挡；线条笔直锐利，无位图锯齿。

### 1.3 手动试飞上升深空画面

![手动试飞上升：Manual Flight HUD、轨道线框地球与空间站、火箭焰锥与暖光晕](evidence/m6-t1-manual-ascent.png)

实拍文件：`docs/evidence/m6-t1-manual-ascent.png`（2160×3840 PNG）。

- 真实 `StarbaseManualFlightProbe` 流程驱动手动试飞：IGNITION → MAX-Q → HOT STAGING，约 357.1 KM 时截取；顶部遥测 HUD 与底部油门/分级条完整可读（MANUAL FLIGHT // SINGLE-THUMB ASCENT、PHASE 3/3、FUEL BURN 等原有业务 UI 未改）。
- 画面为深空渐变 + 星点 + 弯月；随着高度上升，轨道层渐入：深蓝线框地球、蓝色大气柔光、浅蓝大洲海岸线、金色虚线轨道环、青/金四舱空间站；底部细长白线框火箭带白金-冰蓝焰锥与暖橙径向光晕。

### 1.4 深空线框地球 + 轨道空间站全景

![深空线框地球、金色虚线轨道环与青金四舱空间站](evidence/m6-t1-orbit-earth-station.png)

实拍文件：`docs/evidence/m6-t1-orbit-earth-station.png`（2160×3840 PNG）。

- 轨道视图渐入完成后的纯净全景（探针在轨道层稳定后隐藏飞行器与飞行 HUD，仅保留真实运行时渲染的 `OrbitalStationView` 内容）。
- 深蓝实底球体 + 偏移受光层形成体积；柔和蓝色大气边缘辉光；经线/纬线细网格 + 简化但可辨识的大洲轮廓（北美、南美、欧洲/非洲、亚洲等）只画前半球；金色虚线椭圆轨道环；发射场坐标标记；右上青/金四舱段空间站：八角对接核心、上下金框太阳翼带青分格、右侧实验舱、左侧居住/后勤舱。
- 基地视图不再出现空间站；空间站只属于高空/轨道层。

---

## 2. 关键实现

### 2.1 新增

| 文件 | 作用 |
| --- | --- |
| `Assets/_Project/Resources/Blueprint/blueprint_art.json` | 唯一蓝图美术参数源：色板、线宽/强度、布局、VAB/工厂/输送带/发射台/火箭/特效/回收塔/海面/背景/轨道/飘字全部外置 |
| `Assets/_Project/Scripts/Presentation/Views/BlueprintArtConfig.cs` | Presentation 层只读加载器；`Shared`/`Load`/`Parse`/`Srgb`/`Lin`；与 `Starbase.Data` 解耦 |
| `Assets/_Project/Scripts/Presentation/Views/BlueprintMeshBuilder.cs` | 纯 C# 矢量网格构建：线段、折线、圆/环、虚线、凸多边形实底、填充矩形、单位圆盘；sRGB→线性转换 |
| `Assets/_Project/Shaders/StarbaseBlueprintBg.shader` | 轻量 URP Unlit 全程序化深空蓝图背景：渐变、主/子网格、弯月、星点、弧线、分界/海面支持 |
| `Assets/_Project/Shaders/StarbaseBlueprintLine.shader` | 轻量 URP Unlit 发光顶点色线框；保持抗锯齿柔边与强度 |
| `Assets/_Project/Shaders/StarbaseBlueprintGlow.shader` | 轻量 URP Unlit 加色径向光晕：颜色、衰减、强度、遮挡参数 |
| `Assets/_Project/Scripts/Editor/M6T1BlueprintProbe.cs` | 真实编辑器 GUI 探针：启动 Play、注入五段奖励、驱动自然发射/手动试飞、采集 2160×3840 实拍与 Profiler Batches、输出 metrics |
| `docs/06_Art_Direction_商业级美术与视觉升级规范.md` | 深空航天工程蓝图美术规范（色板、线条层级、四子系统、轨道、飘字、资产规则） |
| `docs/M6_T1_ACCEPTANCE_REPORT.md` | 本验收报告 |

### 2.2 修改（全部为 Presentation / Editor / 配置 / Shader 治理）

| 文件 | 变更摘要 |
| --- | --- |
| `Assets/_Project/Scripts/Presentation/Views/StageMaterials.cs` | 旧日光天空材质替换为 Blueprint Line / Glow / Background 三材质体系；Disc 加色光晕、`SetGlow`、`SetFlightBlend`；语义色访问器 |
| `Assets/_Project/Scripts/Presentation/Views/SpaceportWorldView.cs` | 全量重写基地舞台：视口拟合背景、VAB/塔吊/状态条/暗金剪影、冰青工厂+带轮输送带+流动小方格、脐带塔+加注臂、发射台、紫蓝 X 桁架回收塔+绿夹臂+助推器回收、海浪线框；对象池烟雾/焰/光晕/迸发；`Tick` 纯浮点更新 |
| `Assets/_Project/Scripts/Presentation/Views/RocketAssembler.cs` | 全量重写 T1–T5 程序化矢量线框：实底 + 轮廓/结构/细节线；头锥、级间环、焊缝、舱门、尾翼、鸭翼、助推器、钟形喷口、载人舱+逃逸塔；分级/脱落状态由真实视图状态驱动 |
| `Assets/_Project/Scripts/Presentation/Views/RocketRig.cs` | 线框火箭运行时：材质替换、焰锥缩放/脉冲、光晕强度、可见性、深蓝实底；修正 `UnityEngine.Object.Destroy` 歧义 |
| `Assets/_Project/Scripts/Presentation/Views/FlightZoneView.cs` | 飞行视图改用蓝图深空背景并按相机视口对齐；保留手动飞行推力和抖动手感；`SetFlightBlend` 渐入轨道层；缓存 renderer 避免每帧查找 |
| `Assets/_Project/Scripts/Presentation/Views/OrbitalStationView.cs` | 全量重写为线框地球 + 大气辉光 + 大洲海岸线 + 经纬网 + 金色虚线轨道环 + 发射场标记 + 四舱段空间站；状态驱动（停靠/建造/幽灵/锁定）；随相机 `CurrentPose` 与高度 reveal 渐入 |
| `Assets/_Project/Scripts/Presentation/SpaceportRuntime.cs` | 轨道视图改由 `IsFlightBackdropVisible` + 归一化高度 reveal 驱动；传入新依赖；基地阶段不显示空间站 |
| `Assets/_Project/Scripts/Presentation/HUD/TelemetryHud.cs` | 五段奖励飘字错峰：倒序车道防收敛重叠；独立金额文本、翠绿/描边/字号/淡入淡出全部取 `PopupSpec`；通知类飘字独立处理 |
| `Assets/_Project/Scripts/Presentation/Views/PooledViews.cs` | `WriteStagePayout` 只显示金额（`+$3.22K`），消除与 STAGE 标签重叠；复用原池化文本缓冲 |
| `Assets/_Project/Configs/presentation.json` | 仅表现层数值：`layout.camera` 取景、VAB/Pad/Recovery 位置、`pools` 烟雾/迸发/飘字容量、`timing.popupRise = 150`、`flightZone.camera.y = -0.92`；保留原紧凑格式与所有业务键 |
| `Assets/_Project/Settings/release_policy.json` | `protectedShaders` 与 `variantLock.runtimeVariants` 登记三个新 Shader；其余策略不变 |
| `Assets/_Project/Shaders/StarbaseLockedVariants.shadervariants` | `StarbaseVariantLock` 重建：8 Shader / 8 Variant，含 BlueprintBg/Line/Glow |

> **未修改** `Assets/_Project/Scripts/Simulation/**`、`Assets/_Project/Scripts/Data/**`、任何玩法规则、经济数值、火箭业务参数或测试文件。`git diff --name-only` 可核验。

### 2.3 约束落实

- 5 层 asmdef 物理隔离保持不变；Simulation/Data 零 `using UnityEngine`。
- 零同步文件 IO、零线程；无 `System.IO.File`、`System.Threading.Thread` 新增。
- 高频对象全部对象池：烟雾 32、迸发 12、飘字 12；Update/Tick 无 LINQ、无字符串拼接、无 `new` 集合、无频繁 Instantiate/Destroy；飘字字符串只在事件发生时写缓冲，网格只在初始化/状态改变时重建。
- 零 Compute Shader / VFX Graph / 后处理噪声；三 Shader 为 URP Unlit 单 Pass，WebGL 2.0 / GLES3 / Metal 兼容；Metal 保留字 `line` 已改名 `stroke`。
- 新路径与文件名全部纯英文 ASCII、大小写严格一致；Unity 生成 `.meta` 一并入库。
- 所有美术数值参数外置到 `blueprint_art.json`；相机/池/时间参数在 `presentation.json`。

---

## 3. 真实团结 GUI Play Mode 实拍记录

- 宿主：macOS Apple Silicon；Tuanjie Editor **2022.3.62t20**（`/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app`）。
- 启动：`-executeMethod Starbase.EditorTools.M6T1BlueprintProbe.Begin`，真实编辑器窗口在前台播放（`cua` 确认 `00_Bootstrap` 窗口 `onScreen=true`）。
- GameView：`STARBASE Portrait 1080×1920`；截图 `ScreenCapture.CaptureScreenshot(path, 2)` → 每张 **2160×3840 PNG**（`sips` 校验）。
- 探针流程日志 `docs/evidence/m6-t1-gui-probe.log`（128 行，均 `[STARBASE-M6T1B]`）：

```text
BOUND screen=1386x788 cameraSize=6 aspect=0.563
HUD_MASK groups=9 popupLayer=True
LAUNCH_SEEN rockets=1 t=11.448
NATURAL_DONE frames=30 t=19.257
FLIGHT_HUD_MASKED canvas=ManualFlightCanvas
MANUAL_SETTLED grade=S altKm=396 t=40.176
GALLERY staged tiers=1..5 slots=-1.04..0.63 scale=0.6 ortho=2.06
PERF mean=16.308 peak=25 samples=25573 allTickPeak=240 targetMet=True
COMPLETE errors=0 errorText= captures=31 flight=7 elapsed=44.629
EXIT 0
```

- 自然流程：真实发射 → 点火/上升 → 五段奖励注入 `POPUP_STAGED index=1..5`（t≈12.00–12.63，每段延迟 0.085 s）→ 自然结算；手动流程：真实 `ManualFlightOverlay` 油门/分级 → grade S altKm=396。
- 正式四图从最终一次完整成功运行中挑选；`nat_10_t13.25.png` 为五条飘字全部同帧可见的零重叠帧；`fl_03` 为带真实 Manual Flight HUD 的上升帧；`orbit_panorama_clean.png` 为轨道层稳定后隐藏飞行器与 HUD 的纯地球/空间站全景；`gallery_fleet.png` 为真实 `RocketAssembler` 五枚陈列。
- 探针仅用于取证，不参与游戏运行时；`M6T1BlueprintProbe.cs` 位于 Editor 脚本目录。

### 3.1 稳态渲染性能

`docs/evidence/m6-t1-blueprint-metrics.json`：

| 指标 | 实测 | 目标 |
| --- | --- | --- |
| 稳态 `Batches Count` 均值 | **16.308** | < 50 ✅ |
| 稳态峰值 | **25**（t=41.471 s） | < 50 ✅ |
| 稳态采样数 | 25573 | — |
| 全流程 Tick 均值 / 峰值 | 16.414 / 240（峰值在点火瞬间 t≈12.85 s，为瞬时尖峰） | 仅记录 |
| 错误数 | 0 | 0 ✅ |
| 截图总数 | 31（基础/飞行帧） | — |

> 稳态统计排除截屏冷却窗口与开场预热；全流程含点火瞬时粒子/烟团/飘字并发。稳态均值与峰值均显著低于 50，满足验收门禁。

### 3.2 Shader 编译

- GUI 日志 `grep -c 'Shader error'` = **0**；`COMPLETE errors=0 errorText=`。
- 批处理编译日志无 `error CS` / `Shader error`。
- 早期 Metal 报错 `syntax error: unexpected token 'line' at line 124 (on metal)` 已通过把背景 Shader 内局部变量 `line` 改为 `stroke` 根治；最终零错误。

---

## 4. 自动化门禁

| 门禁 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| 架构红线守卫 | `python3 tools/ci/check_architecture.py` | **PASS**：8 asmdef、依赖方向 OK、86 runtime C# 扫描、0 redline | `docs/evidence/m6-t1-architecture.log` |
| 纯 C# NUnit（.NET 10 Release） | `dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore` | **PASS 236/236**，0 失败 0 跳过 | `docs/evidence/m6-t1-dotnet-tests.log` |
| 真实团结 EditMode | `Tuanjie -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults ...` | **PASS 242/242**，failed=0 inconclusive=0 skipped=0，exit 0 | `docs/evidence/m6-t1-editmode-results.xml`、`docs/evidence/m6-t1-editmode.log` |
| Python CI 单测 | `python3 -m unittest discover -s tools/ci -p 'test_*.py'` | **OK，12 tests** | `docs/evidence/m6-t1-ci-python.log` |
| 平台契约 | `bash tools/ci/test_platform_contracts.sh` | **PASS**：EditorMock 27、WeChat 99、YooAsset 86 checks | `docs/evidence/m6-t1-platform-contracts.log` |
| ASTC 审计 | `Tuanjie -batchmode -nographics -quit -executeMethod Starbase.EditorTools.StarbaseAssetAudit.ApplyFromCommandLine` | **PASS**，exit 0：scanned=2 compressible=0 compliant=0 exempt=2 changed=0 violations=0 | `docs/evidence/m6-t1-astc.log` |
| Shader 变体锁 | `Tuanjie -batchmode -nographics -quit -executeMethod Starbase.EditorTools.StarbaseVariantLock.BuildFromCommandLine` | **LOCKED**：shaderCount=8 variantCount=8 missingMaterials=0 skippedUnlockable=1 | 变体资产与 `/tmp/m6t1-variants.log` |
| GUI Play Mode 实拍 | `-executeMethod Starbase.EditorTools.M6T1BlueprintProbe.Begin` | **COMPLETE** exit 0，errors=0，Batches 16.308/25 | `docs/evidence/m6-t1-gui-probe.log`、四张 PNG、metrics JSON |

### 4.1 ASTC 说明

- 审计真实结果：`[STARBASE-ASTC] PASS root=Assets/_Project platform=WebGL scanned=2 compressible=0 compliant=0 exempt=2 changed=0 violations=0`。
- 两项豁免均为 TMP / 引擎字体图集：`LiberationSans.ttf#Font Texture`、`StarbaseTelemetry.asset#StarbaseTelemetryAtlas`，均 `Alpha8`，未被改写。
- 本轮采用**高精程序化矢量网格**（架构师给出的两条路线之一），没有新增 PNG/背景位图图集，因此真实仓库新增可压缩纹理数为 0；`ASTC_6x6`（UI/图集）与 `ASTC_8x8`（场景/背景）修复、回退拦截、TMP 豁免仍由 EditMode 中 `ReleaseGovernanceTests` 的合成贴图测试实际驱动并通过（包含在 242 项内）。
- 若后续美术改为位图图集，`StarbaseAssetAudit` 会按策略写入 `ASTC_6x6` 并复检。

### 4.2 变体锁

```text
[STARBASE-VARIANTS] LOCKED asset=Assets/_Project/Shaders/StarbaseLockedVariants.shadervariants shaderCount=8 variantCount=8 missingMaterials=0 skippedUnlockable=1
[STARBASE-VARIANTS][ENTRY] Starbase/BlueprintBg| pass=ScriptableRenderPipelineDefaultUnlit source=runtime
[STARBASE-VARIANTS][ENTRY] Starbase/BlueprintLine| pass=ScriptableRenderPipelineDefaultUnlit source=runtime
[STARBASE-VARIANTS][ENTRY] Starbase/BlueprintGlow| pass=ScriptableRenderPipelineDefaultUnlit source=runtime
```

保留原五项：URP Unlit、URP Simple Lit、URP Lit、Starbase/StageAtmosphere、TMP Mobile Distance Field；新增三项 Blueprint。唯一跳过项为不可锁定 pass 类型的 `GUI/Text Shader`（引擎内置 fallback，沿用 M5-T2 行为）。

---

## 5. macOS / 微信红线风险评估

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 5 层 asmdef 物理隔离 | 无风险 | 未改 asmdef；新脚本位于 Presentation/Editor；架构守卫 0 红线 |
| Simulation/Data 零 UnityEngine | 无风险 | 两目录零改动；纯 C# 236 与 EditMode 242 全过 |
| 零同步文件 IO / 零多线程 | 无风险 | 无新增 `System.IO.File`、无线程；探针 Editor-only 不参与运行时 |
| Update/Tick 热路径 | 已治理 | 无 LINQ/字符串拼接/new 集合/频繁 Instantiate；renderer 缓存；烟/迸发/飘字对象池；稳态 Batches 16.308/25 |
| WebGL 2.0 / URP 兼容 | 低风险 | 三 Shader 为 URP Unlit 单 Pass，无 Compute/VFX/复杂噪声；真实 Editor GUI 渲染与 Shader 编译 error=0；变体已锁 |
| macOS APFS 大小写 | 无风险 | 新文件/目录全 ASCII 英文，大小写与引用一致；`.meta` 全入库 |
| 数值外置 | 无风险 | 美术参数集中 `blueprint_art.json`；相机/池/时间在 `presentation.json`；Tick 只读加载期字段 |
| 微信导出 / 真机 | 需后续发布轮复核 | 本轮门禁为真实团结 GUI Play Mode + ASTC 审计 + 变体锁 + 平台契约；未在本轮重跑完整微信 DevTools/真机包，按既有发布流水线在 M6 发布轮执行即可 |

**结论**：未发现 macOS 或微信平台工程红线风险；唯一后续事项是发布轮按既定流水线复跑完整微信导出与真机抽检（非本任务阻断项）。

---

## 6. 复现

```bash
# 1) 静态红线
python3 tools/ci/check_architecture.py

# 2) 纯 C#
dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore

# 3) 真实团结 EditMode
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie \
  -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode \
  -testResults "$PWD/docs/evidence/m6-t1-editmode-results.xml" -logFile "$PWD/docs/evidence/m6-t1-editmode.log"

# 4) ASTC 审计 / 变体锁
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie \
  -batchmode -nographics -quit -projectPath "$PWD" \
  -executeMethod Starbase.EditorTools.StarbaseAssetAudit.ApplyFromCommandLine -logFile "$PWD/docs/evidence/m6-t1-astc.log"
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie \
  -batchmode -nographics -quit -projectPath "$PWD" \
  -executeMethod Starbase.EditorTools.StarbaseVariantLock.BuildFromCommandLine -logFile /tmp/m6t1-variants.log

# 5) 真实 GUI Play Mode 取证（需前台桌面会话）
/Applications/Tuanjie/Hub/Editor/2022.3.62t20/Tuanjie.app/Contents/MacOS/Tuanjie \
  -projectPath "$PWD" -executeMethod Starbase.EditorTools.M6T1BlueprintProbe.Begin -logFile /tmp/m6t1-gui.log
```

> 探针在 Play Mode 内保存原始帧到 `docs/evidence/m6-t1-raw/`（临时目录，不入库）；四张正式证据已整理为 `docs/evidence/m6-t1-*.png`。GUI 取证依赖编辑器窗口在前台且桌面未锁定，否则 `Time.deltaTime` 不推进。
