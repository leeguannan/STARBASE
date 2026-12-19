# M2-T1 火箭装配与多轨升级实施报告

> 基线：`main` 的 M1-T4 合并提交 `23919a2`（PR #6 已合并）；开发分支 `feat/m2-t1-rocket-assembler`。
> 环境：Apple Silicon macOS、Tuanjie 2022.3.62t20、URP、TextMeshPro 3.0.9。只记录实际运行结果；本文不把编辑器采样当作微信真机帧率或玩家零 GC 证明。

## 1. 交付范围

| 工作流 | 状态 | 可核验结果 |
|---|---|---|
| 五模块升级与性能联动 | 完成 | Engine/Tank/Fairing/Aerodynamics/Avionics 独立等级、报价、扣款、事件；高度、可靠性、Fairing 收益进入模拟与遥测。 |
| Socket 挂点装配与世代外观 | 完成 | 预热的 `RocketRig`；六类挂点；五档 Hull 轮廓与材质；尾焰颜色、发动机、助推器、整流罩、栅格舵随模块/世代变化。 |
| 三厂三轨 HUD | 完成 | Factory Upgrades 页包含 VAB、Launch Pad、Recovery 的 Speed、Benefit、Slot；真实 GUI 注册并执行全部 65 次升级点击。 |
| 新火箭装配 HUD | 完成 | 独立 Rocket Assembler 页含五模块、理论高度/可靠性/Fairing 收益、Tier I–IV 切换。真实 GUI 执行 13 次模块购买与四次世代切换。 |
| 性能与生命周期 | 完成本次窗口验收 | 动态 HUD 文本用 `FixedTextBuffer` + TMP `SetCharArray`；升级只改已有 Renderer/Transform 与共享材质；75 秒运行采样 Batches/Draw Calls 为 58/50/58，峰值 58 < 60。 |

## 2. 数据与模拟

- `Configs/pipeline.json` 新增 `rocketModules.upgrades` 五条：Engine 基数 120、增长 1.18；Tank 100、1.17；Fairing 160、1.20；Aerodynamics 180、1.19；Avionics 220、1.21；五轨均从初始 1 级到最大 20 级。报价为 `baseUpgradeCost * costGrowthRate^(floor(currentLevel - initialLevel))`，由 `BigDouble.Pow` 计算。
- `RocketModuleRules` 校验五模块恰好各一条、合法 ID、正成本/增长、整数最大等级及初始等级不超过上限。配置仍并入原有五份 YooAsset 文档，不增第六份资源，不改变异步启动顺序。
- `PipelineOrchestrator.TryUpgradeRocketModule(kind)` 先检查上限、再用 `Economy.TryDebit` 原子扣款、仅增加所购轨道、重新评估活动火箭并发布 `OnRocketModuleUpgraded`。余额不足或满级均不扣款、不增级、不发事件。
- 保留已测公式。`Hmax = BaseAltitude * (1 + 0.25*Engine) * (1 + 0.20*Tank) * (1 + 0.10*Aerodynamics)`；`AutomaticHeight = 0.80 * Hmax`；`Reliability = min(0.995, BaseReliability + 0.015*Avionics + 0.01*Aerodynamics + 0.01*PadSafety)`。Fairing 的收益乘数 `1 + 0.12*(Fairing-1)`，并乘入发射价值；不擅自加入旧文档没有定义的高度系数。Avionics 也继续通过可靠性影响载人资格。
- `ActiveRocketTierChanged` 在世代实际变化时发布；`TrySelectRocket` 只允许存在的 Tier 1–4，Tier 1 默认开放，其余须已解锁对应里程碑。保留旧 `SelectRocket`/`ConfigureRocketLevels` 兼容已有模拟测试及配置驱动入口；出货默认仍是已解锁的 Tier 2。
- 三厂 Speed/Benefit/Slot 状态机沿用 `ProductionFacility`，不复制账本。VAB Benefit 提高品质倍率，Launch Pad Benefit 提高载荷/发射价值，Recovery Benefit 提高回收率；Slot 按既有设施合并等级和阶梯价格扩容。界面只是直接暴露这些已有领域能力。

## 3. Socket 装配与对象生命周期

- `RocketRig` 预分配 `TankSocket`、`EngineSocket`、`FairingSocket`、`AvionicsSocket`、`GridFinsSocket`、`SideBoosterSocket`。零件及助推器的子 Renderer 在预热池时一次构造；升级只做启用切换、局部缩放/位置和引用共享材质，不创建新材质，不产生逐帧对象。
- `RocketAssembler.Apply` 的阈值来自 `presentation.json.assembler`：单发至双发在 Engine L2、三发集群在 L4；Falcon IX 的侧助推器从 Engine L2 挂载，Heavy 世代恒挂双助推；栅格舵由气动 L2 或 Tier4 启用，钛合金从气动 L3 或 Tier4；商业大整流罩 L2、重型整流罩 L4；Tank 每级拉长 3.5%（上限 1.28），Fairing 每已完成级拉长 4%（上限 1.24）。末端宽度、位置和材质还随等级/世代更新。
- Tier 轮廓外置为宽度 `[0.30,0.38,0.43,0.50,0.54]`、高度 `[0.72,1.00,1.16,1.32,1.44]`。Tier1 橙色短探空体；Tier2 灰白中型猎隼体且可挂双助推；Tier3 更大重型芯级并恒挂双助推；Tier4 钛灰宽厚体、栅格舵和蓝紫液氧甲烷焰。Tier5 配置保留，不在本任务四页签范围内。
- 新增材质仅在 `StageMaterials` 构造阶段建立：MethaloxCore、MethaloxOuter、Titanium、AvionicsGlow；全部进入 `Dispose`。火箭和 Popup 仍从既有容量固定的池获取；视图 `Hide` 停用主焰与所有推进 Renderer。世界销毁时退订两事件并走既有运行时清理。
- 为守住 Batches 预算，双 Mach 环保留在 Socket authoring 树但禁用；Tier2 侧助推器的暗色小喷口装饰禁用；Avionics L2 点亮天线、L3+ 改亮传感器环，同一箭体只渲染一个制导装饰。此预算取舍不改变升级扣费、性能数值或主视觉识别元素。

## 4. HUD 与可读性

- 底部抽屉保留三厂行布局，每厂一行摘要 + Speed/Benefit/Slot 三按钮。Speed 显示等级和下一报价；Benefit 按类型显示 Quality/Payload/Reuse；Slot 显示从当前槽数到下一阶梯或 MAX，未达设施等级/余额不足/满阶时不可点击。`BigDouble` 费用缓存和整数状态缓存避免每次刷新重建 TMP 字符串。
- `ROCKET ASSEMBLER` 页显示 `VEHICLE … // ALT … // REL … // FAIRING …`，并列出五模块当前/最大等级、职责与下一报价。世代 I–IV 标签显示名称；未解锁标签禁用。切换立即更新摘要和活动火箭外观，下一次自动装配使用对应定义。
- 六类 HUD 动态内容（资金、科学、速率、设施状态/按钮、模块行、世代及火箭摘要）消费预分配缓冲；模块与统计缓冲刻意不是 `readonly struct`，否则防御性复制会使写入丢失（真机首轮截图暴露后已修复）。
- 警报型 `SpawnPopup` 合并到单个活动 notice：连续同帧瓶颈变化只重置该 notice 的计时和位置，不再堆积八条飘字。货币飘字仍逐事件使用池。该变更只影响呈现。

## 5. 实际验证

| 门禁 | 结果 |
|---|---|
| .NET NUnit | **146 / 146 通过**，含新增八项 M2-T1 回归；命令 `dotnet test tools/ci/dotnet/Starbase.Tests.EditMode/Starbase.Tests.EditMode.csproj -c Release --no-restore`。 |
| Tuanjie EditMode | **146 / 146 通过**，XML `result="Passed"`、约 3.64 秒；证据 [EditMode XML](evidence/m2-t1-editmode-results.xml)。 |
| 架构守卫 | PASS：6 asmdef、依赖方向 OK、46 runtime C# 文件扫描、0 redline；Data/Simulation 仍禁 UnityEngine。 |
| Python CI 工具测试 | 9 / 9 OK。 |
| 平台契约 | YooAsset 86 checks、EditorMock 27、WeChat 92，全部 PASS。 |
| 真实 GUI Play | 退出 0、无启动失败；75 秒脚本实际模拟 **74.93 s**，制造 24、发射 20、回收 16、溢出 0、五段收入事件 94。完整日志 [装配验证日志](evidence/m2-t1-assembler-validation.log)。 |

新增回归覆盖真实 JSON 五模块顺序/初值、五档轮廓与阈值、逐轨精确扣款与单事件、基数增长报价、五项输出各自联动、余额不足/满级原子失败、Tier 门槛/幂等/切换事件、遥测固定缓冲投影。

## 6. 真实 GUI 交互与截图

- 探针直接查当前场景中真实 uGUI `Button`，检查 `interactable` 后触发指针事件并比较账本/等级；不是直接调用模拟 TryUpgrade。批处理器报告 Screen 为 642×1146，而 Overlay Canvas 固定 1080×1920 参考几何；`GraphicRaycaster` 对右列与下排在视口归一化时裁剪，因此仅在这些批处理坐标下回退 `Button.onClick.Invoke()`。第一、二列 Speed/Benefit 与部分标签由 `GraphicRaycaster` 命中；日志逐次带 `raycastHit=True/False`。这不等价于实体触摸屏驱动验收。
- 该次运行完成：VAB Speed 10 次/ Benefit 9 次/ Slot 2 次，Launch Pad 12/9/1，Recovery 12/9/1，共 **65 次三厂购买**；扣款后现金 133,660.49。截图显示 VAB Quality 2.35× / 3 槽 / L20，Pad Payload 5.99× / 2 槽 / L22，Recovery Reuse 57.0% / 2 槽 / L22，三厂 Slot 均 MAX。[三厂三轨截图](evidence/m2-t1-factory-three-tracks.png)。
- 切换装配页后完成 Engine 4 次、Tank 2 次、Fairing 3 次、Aerodynamics 2 次、Avionics 2 次，共 **13 次模块购买**；终态 `engine=5,tank=3,fairing=4,aero=3,avionics=3`，现金 131,354.84，随后生产收入使资金继续增长。连续提示已合并，截图无叠字。
- 四次真实标签选择均对账 `ActiveRocket.Tier` 与显示名，再等待新一轮渲染后截图：[Tier1 SOUNDER I](evidence/m2-t1-tier1-sounder.png)、[Tier2 FALCON IX](evidence/m2-t1-tier2-falcon.png)、[Tier3 HEAVY FALCON](evidence/m2-t1-tier3-heavy.png)、[Tier4 STARSHIP](evidence/m2-t1-tier4-starship.png)。截图均为 2160×3840；升级后外观：Sounder 橙色短探空箭，Falcon 侧挂双助推，Heavy 三芯橙色焰，Starship 钛灰、多舵、蓝紫色甲烷焰。Tier2 摘要 ALT 748.8 KM / REL 86.5%，Tier4 摘要 ALT 56,160.0 KM / REL 93.5%，与公式一致。

## 7. 性能采样与边界

75 秒真实 Editor Play 的采样如下；`Transforms=242`、`Renderers=105` 是编辑器枚举到的预分配对象总数（含禁用零件），不能单独作为活跃 draw 数或长期内存泄漏证明。

| 时刻 | Batches / Draw Calls | Managed bytes | Native bytes | Reserved bytes |
|---|---:|---:|---:|---:|
| 预热 0.2 s | 0 / 0 | 691,134,464 | 200,783,323 | 471,122,088 |
| 30.2 s | **58 / 58** | 722,714,624 | 178,047,480 | 441,892,864 |
| 60.2 s | **50 / 50** | 700,555,264 | 174,343,178 | 441,892,864 |
| 74.93 s 终点 | **58 / 58** | 745,725,952 | 177,771,074 | 441,892,864 |

预算优化前同一脚本曾实得峰值 65 / 终点 63（30s 样本65、60s样本54已含旧布局），说明新增 Rig 的装饰 Renderer 会抬高批次；因此做了上节所述共享材质/禁用非必要装饰，再实测峰值 58。采样为每 30 s 加终点，不是逐帧最大包络；不宣称所有可能硬件/分辨率或更长负载均不超过 60。

- 动态格式化仍全部由预分配 `FixedTextBuffer` 完成；本 GUI 运行 `ProfilerRecorder` 的 Editor 宿主总分配均值约 6.5 KB/帧（30 s窗口6,503，末段6,478）。与 M1-T4 同样的 TMP `UNITY_EDITOR` 回写/宿主开销限制，**不宣称玩家构建零 GC**；未做微信开发者工具或真机验证。
- 本任务没有改现有 URP/WebGL 平台配置；M1-T4 已保存 WebGL2 与 Compression Disabled。未增加第三方包、插件、Compute Shader、VFX、线程或同步文件访问。
- 视觉为程序化灰盒，不是 PRD 所述完整 9/27/33 喷口、载人舱舷窗/逃逸塔、不锈钢镜面、隔热瓦等最终美术；已实现并实际切换的是文档本次要求的 Socket 装配主链和可辨识的轮廓/喷口/助推/栅格舵/焰色状态。无穿模结论限于四张实际渲染截图与几何位置检查，不是任意窗口比例下的自动碰撞认证。
