# 05. 多 Agent 开发提示词库（Ready-to-Copy Prompt Playbook）

> **使用说明（零手动版）**：你不需要自己敲任何终端或 Git 命令。第 1 次只需下载 `STARBASE_docs.zip` 到 Mac 的「下载」文件夹，然后把下面的提示词直接发给你的开发 Agent（Cursor / Claude Code / Codex），它会自动完成克隆仓库、解压 docs、推 GitHub、检查 Mac 环境、写代码、跑单测并输出验收汇报。

---

## 00. 零手动全自动开局提示词（包含建库 + 解压文档 + 检查 Mac + M0-T1）

```text
你是一名资深 Unity（团结引擎）与微信小游戏全栈开发工程师，正在开发硬核商业航天模拟经营小游戏《Project STARBASE（星港计划）》。
官方代码库：https://github.com/leeguannan/STARBASE.git
本机宿主开发环境为 macOS（Apple Silicon），推荐工作路径为 ~/Workspace/STARBASE（纯英文、非 iCloud 目录）。

【请直接用终端自动完成以下准备，无需让我手动敲命令】
1. 在 ~/Workspace 克隆 https://github.com/leeguannan/STARBASE.git（若已存在则 git pull 最新代码）。
2. 自动把 ~/Downloads/STARBASE_docs.zip 解压到仓库的 docs/ 目录，并自动 git add docs && git commit -m "docs: add Project STARBASE specs" && git push origin main。
3. 自动巡检当前 macOS 环境并简短汇报结果（缺什么直接给安装链接）：
   - uname -m 与 node -p "process.arch" 是否均为 arm64（不与 Rosetta 混跑）
   - 本机是否已安装团结引擎（Tuanjie）或 Unity 2022.3 LTS、微信开发者工具（Stable 版）

在编写任何代码前，请完整阅读仓库 docs/ 目录下的全部规范文档：
1. docs/00_README_项目总览与协作规范.md
2. docs/01_PRD_产品需求与玩法设计.md
3. docs/02_Tech_Architecture_Unity微信小游戏技术架构.md（重点关注第 1.2 节 macOS 开发规范与第 2 节微信红线）
4. docs/03_Economy_Numerical_数值与经济策划.md
5. docs/04_Roadmap_Agent任务拆解与验收标准.md

你必须严格遵守以下不可违背的工程红线：
- 严格遵循 5 层 Assembly Definition (.asmdef) 物理隔离，Starbase.Simulation 与 Starbase.Data 禁止出现任何 using UnityEngine。
- 零同步文件 IO（禁止 System.IO.File）、零多线程（禁止 System.Threading.Thread）。
- Update/FixedUpdate 内禁止 LINQ、字符串拼接、new 集合与频繁 Instantiate/Destroy；高频对象必须使用 ObjectPool。
- 严禁使用 Compute Shader / VFX Graph；微信平台仅保留 WebGL 2.0，Unity WebGL Compression 保持 Disabled。
- 所有资源路径与文件名必须纯英文且大小写严格一致（防范 macOS APFS 大小写不敏感导致线上 Linux CDN 404）。
- 所有数值参数外置到 JSON 配置表，禁止 Magic Number 硬编码。

完成上述准备后，直接新建分支 feat/m0-t1-project-scaffold 执行 M0-T1，跑完单测后自动 git push 并在末尾输出《给架构师的验收汇报》代码块（含任务号、分支/PR 链接、改动清单、测试日志）。
```

---

## M0. 工程脚手架与微信出包链路验证

### M0-T1：工程初始化与程序集隔离（含 macOS 环境与大小写门禁）
```text
请执行里程碑任务 【M0-T1：工程初始化与程序集隔离】。

参考文档：docs/02_Tech_Architecture_Unity微信小游戏技术架构.md（第 1.2、3、4 节）与 docs/04_Roadmap_Agent任务拆解与验收标准.md。

请完成以下交付物：
1. 按规范创建 Assets/_Project/ 全部目录结构（Configs, Art, Audio, Prefabs, Scenes, Scripts, Tests），所有路径与文件均为纯英文。
2. 创建 6 个 .asmdef 程序集文件并配置严格单向引用：
   - Starbase.Data（勾选 No Engine References）
   - Starbase.Simulation（勾选 No Engine References，仅引用 Starbase.Data）
   - Starbase.Platform（独立接口层）
   - Starbase.Gameplay（引用 Data, Simulation, Platform）
   - Starbase.Presentation（引用 Data, Simulation, Gameplay, Platform）
   - Starbase.Tests.EditMode（引用 Data, Simulation，配置 NUnit）
3. 编写一个 macOS APFS 防护 EditMode 测试（AssetCaseSensitivityTests.cs），自动校验 Assets/_Project/Configs 下引用的资源路径大小写与磁盘实际文件一致，并验证全项目目录无中文路径。
4. 配置 GitHub Actions 工作流（.github/workflows/sim-ci.yml），使用 Ubuntu Runner 自动运行纯 C# 层单元测试与架构红线静态扫描（检查 Simulation 是否误引用 UnityEngine / System.IO.File / System.Threading.Thread）。

完成后请提交到分支 feat/m0-t1-project-scaffold，并输出自查报告（包含 .asmdef 依赖关系图与测试运行日志）。不要提前开发 M1 的玩法代码。
```

### M0-T2：平台抽象接口与 macOS 微信小游戏出包链路打通
```text
请执行里程碑任务 【M0-T2：平台抽象接口与微信转换链路打通】。

参考文档：docs/02_Tech_Architecture_Unity微信小游戏技术架构.md（第 1.2、2、5.5 节）。

请完成以下交付物：
1. 在 Starbase.Platform 实现 IPlatformService 接口，以及：
   - EditorMockPlatformService（Unity Editor 下使用 PlayerPrefs + 模拟广告回调）
   - WeChatPlatformService（包裹 #if UNITY_WEBGL && !UNITY_EDITOR，封装 WX.StorageSetStringSync、激励视频、震动、OnHide/OnShow、WX.TriggerGC）
2. 创建极简首包启动场景 00_Bootstrap.unity 与空主场景 01_SpaceportMain.unity，接入 YooAsset（WebPlayMode + 微信文件系统扩展）骨架，确保首包无大资源。
3. 核对并固化 ProjectSettings 微信平台配置：
   - 取消 Auto Graphics API，仅保留 WebGL 2.0
   - WebGL Compression Format 保持 Disabled（交给微信转换工具处理）
   - 开启 Strip Engine Code 与 link.xml 模板
4. 编写 docs/MACOS_BUILD_RUNBOOK.md（简洁操作清单），明确 macOS Apple Silicon 下 Node Arm64 校验、chmod +x 权限步骤、团结引擎/Unity 导出步骤与微信开发者工具 Stable 版预览验证步骤。

完成后提交分支 feat/m0-t2-wechat-pipeline，并附带微信开发者工具成功启动的验证清单与首包体积数据。
```

---

## M1. 纯 C# 核心仿真引擎与三厂挂机闭环

### M1-T1：零 GC 大数结构与配置表层（Starbase.Data）
```text
请执行里程碑任务 【M1-T1：大数系统与配置表加载层】。

参考文档：docs/03_Economy_Numerical_数值与经济策划.md（第 1、7 节）。

请完成以下交付物：
1. 在 Starbase.Data 实现 readonly struct BigDouble（mantissa + exponent），支持加减乘除、幂运算、比较运算符，防护 NaN/Infinity/除零，并提供工业级格式化方法 Format()（如 $1.25K, $4.80M, $3.40T, $1.50aa），尽量减少字符串分配。
2. 定义 rockets.json、facilities.json、milestones.json、contracts.json、astronauts.json 对应的纯 C# DTO 模型与初始配置 JSON 文件（放置在 Assets/_Project/Configs/）。
3. 在 Starbase.Tests.EditMode 编写完整的 BigDoubleTests（覆盖 0、负数防护、超大数 1e308+、格式化精度、跨数量级加减）。

完成后提交分支 feat/m1-t1-bigdouble-data，并贴出 NUnit 100% 通过日志。
```

### M1-T2：三厂流水线状态机与瓶颈诊断引擎（Starbase.Simulation）
```text
请执行里程碑任务 【M1-T2：三厂流水线状态机与瓶颈诊断引擎】。

参考文档：docs/01_PRD_产品需求与玩法设计.md（第 2 节）与 docs/03_Economy_Numerical_数值与经济策划.md（第 2、3、4 节）。

严格要求：Starbase.Simulation 禁止出现任何 using UnityEngine！

请完成以下交付物：
1. 实现 VabFacility（总装厂）、LaunchComplex（发射综合体）、RecoveryFacility（回收整备厂）与 PipelineOrchestrator 调度器，通过显式 Tick(double deltaTime) 驱动状态流转。
2. 严格按数值文档实现 RPM_VAB / RPM_Pad / RPM_Rec 计算与四态瓶颈诊断（BOTTLENECK_VAB / BOTTLENECK_PAD / BOTTLENECK_RECOVERY / BALANCED 触发 1.10x 协同奖励）。
3. 实现强类型事件总线（OnRocketAssembled, OnRocketLaunched, OnLaunchStageRevenue, OnBoosterLandingStarted, OnBoosterRecovered, OnBottleneckChanged），发射过程严格按 5 个阶段（10%/15%/20%/25%/30%）触发分阶段收益事件。
4. 编写 NUnit 仿真压测测试：
   - 模拟连续挂机 1 小时与 24 小时，断言现金单调递增且无 NaN/Infinity；
   - 验证三厂失衡时瓶颈告警精准触发，均衡时 1.1x 协同奖励生效。

完成后提交分支 feat/m1-t2-pipeline-sim，贴出 NUnit 测试结果。
```

### M1-T3：2.5D 海滨基地表现层与硬核遥测 HUD（Starbase.Presentation）
```text
请执行里程碑任务 【M1-T3：2.5D 海滨基地表现层与工业遥测 HUD】。

参考文档：docs/01_PRD_产品需求与玩法设计.md（第 2、8 节）与 docs/02_Tech_Architecture_Unity微信小游戏技术架构.md（第 2、5 节）。

请完成以下交付物：
1. 在 01_SpaceportMain.unity 搭建 2.5D 硬核商业航天海滨基地灰盒（左侧总装厂 VAB、中间发射塔、右侧海面/陆地回收区），仅使用 URP SimpleLit / Unlit，关闭实时阴影与 Compute Shader。
2. 实现通用对象池（ObjectPool），订阅 Simulation 事件驱动：火箭制造进度、转运、液氧白雾、点火升空尾焰、回收垂直降落。
3. 实现竖屏 9:16 工业遥测风格 HUD（深空海军蓝面板 + 等宽数字显示现金/科研/三厂 RPM + 三厂升级抽屉 + 瓶颈琥珀黄精准提示），UI 数值刷新采用事件/脏标记降频（避免每帧重绘）。
4. 注意：TextMeshPro 字体图集排除 ASTC 压缩，粒子/飘字全部对象池化。

完成后提交分支 feat/m1-t3-base-presentation，并报告主场景 DrawCall 数、面数与 Profiler GC 情况。
```

---

## M2. 火箭模块化进化、实时赚钱与存档体系

### M2-T1 ~ M2-T3：模块化火箭、里程碑与版本化存档
```text
请执行里程碑 【M2：火箭模块化进化、五段式实时赚钱与离线存档】。

参考文档：docs/01_PRD（第 3、6 节）、docs/02_Tech_Architecture（第 5.2、5.4 节）、docs/03_Economy_Numerical（第 3、4、6 节）。

请按以下三个子模块依次提交或拆分子 PR：
1. [M2-T1] 实现基于 Socket 挂点的 RocketAssembler，升级五大模块（Engine/Tank/Fairing/Aero/Avionics）及切换 Tier 1–4 世代时，主场景火箭外观实时拼接更新（含双侧捆绑助推与尾焰马赫环颜色切换）。
2. [M2-T2] 接入五段式发射飘字对象池（离架/音障/Max-Q/分离/入轨）；实现高度里程碑系统（平流层 50km → 卡门线 100km → LEO 400km → GEO → 月球），突破时生效永久倍率并弹出工业风庆祝面板。
3. [M2-T3] 实现版本化 SaveManager（含 schemaVersion、30s 自动存盘、IPlatformService.OnAppHide 强存）及 O(1) 解析离线收益算法（封顶 8 小时，防负数时间作弊，预留 2x 激励视频回调）。

验收要求：补充 SaveSystem 与 OfflineEarnings 单元测试（覆盖 1 分钟、8 小时、72 小时封顶、负数时间倒拨），全部 NUnit 通过。
```

---

## M3. 两大核心主动微操（手动试飞冲高 + 精准回收）

### M3-T1 ~ M3-T3：单场景大气运镜 + 试飞冲高 + Suicide Burn 回收
```text
请执行里程碑 【M3：单场景大气通道与两大主动微操系统】。

参考文档：docs/01_PRD（第 4 节）、docs/02_Tech_Architecture（第 5.3 节）、docs/03_Economy_Numerical（第 4、5 节）。

请完成以下交付物：
1. [M3-T1] 在 01_SpaceportMain.unity 内构建单场景分层区域（BaseZone <-> FlightZone）平滑运镜切换（禁止 LoadScene），编写兼容 WebGL 2.0 (GLES3) 的轻量化大气高度渐变 Shader（海蓝 → 平流层深蓝 → 星空 + 地球曲率弧线），切入微操时后台 Simulation 挂机收益不中断。
2. [M3-T2] 实现 ManualFlightController 单手三段微操：点火蓄力绿区 → Max-Q 动压控速 → 级间热分离 QTE，严格按数值公式 H_manual 计算突破高度并联动里程碑；失误不扣钱并正常结算保底。
3. [M3-T3] 实现 PrecisionRecoveryController 精准回收微操：每 5 次自动发射充能 1 格；单指左右滑控栅格舵抗侧风 + 长按点火 Suicide Burn 控速软着陆（Tier 4 展现筷子机械臂空中夹持）；实现 S/A 级高倍赏金与 RUD 爆炸幽默播报+科研点补偿，接入 IPlatformService.VibrateShort 震动反馈。

完成后提交分支 feat/m3-active-minigames，并附上微操数值公式的 NUnit 单元测试与 WebGL2 Shader 兼容自检结果。
```

---

## M4. 载人航天、商业合同与轨道空间站

### M4-T1 ~ M4-T3：载人认证 + 航天员 + 商业生态
```text
请执行里程碑 【M4：载人航天系统、商业合同与轨道空间站】。

参考文档：docs/01_PRD（第 5 节）与 docs/03_Economy_Numerical（第 4.2 节）。

请完成以下交付物：
1. [M4-T1] 在 Simulation 实现载人安全认证门控（Reliability >= 0.85 + 载人舱 + 逃逸塔 LAS），载人任务触发专属倍率与播报；小概率故障强制触发逃逸塔安全撤离（100% 零死亡合规设计）。
2. [M4-T2] 实现航天员招募/训练/编组系统（指令长/飞行专家/载荷科学家/太空工程师，提供试飞容错、回收绿区扩大与科研加成）及商业合同板（星座组网、空间站补给、太空旅游、限时窗口订单）。
3. [M4-T3] 实现轨道空间站按舱段拼装（核心舱/太阳翼/实验舱/对接口）与航天员轮换驻留，持续产出被动科研点与声望。

完成后提交分支 feat/m4-crewed-spaceflight，附带载人认证门控与合同结算的 NUnit 单元测试。
```

---

## M5. 微信平台全量接入与真机极限压测

### M5-T1 ~ M5-T2：微信商业化与内存/包体达标验收
```text
请执行里程碑 【M5：微信小游戏商业化接入与 macOS 真机极限压测】。

参考文档：docs/01_PRD（第 9 节）与 docs/02_Tech_Architecture（第 1.2、2、6 节）。

请完成以下交付物：
1. [M5-T1] 完善 WeChatPlatformService：接入 4 个非强迫激励视频点位（离线翻倍、15分钟 2x 超频、微操 S 级翻倍、合同免费刷新）、破纪录战报海报分享与云存档异步接口预留。
2. [M5-T2] 执行全量资源瘦身与微信真机压测：
   - 贴图统一 ASTC 6x6 / 8x8（TextMeshPro 字体图集显式排除）；
   - UI 合并 SpriteAtlas；采集并锁定 ShaderVariantCollection；
   - 在 macOS 导出微信小游戏并通过微信开发者工具 + iOS/Android 真机实测：首包 ≤ 4MB、Unity Heap ≤ 250MB、主场景 DrawCall < 60、稳 30–60 FPS、无黑屏/丢字/报错。

完成后提交分支 feat/m5-wechat-release，并附上真机性能与内存采样报告。
```

---

## 99. 架构师 GitHub PR 验收提示词（发给架构师进行 Review）

```text
请以【产品经理 + 技术架构师】身份，依据 docs/04_Roadmap_Agent任务拆解与验收标准.md 第 3 节的《18 项 Code Review 验收清单》和 docs/02_Tech_Architecture 的 macOS/微信小游戏红线，对以下 GitHub 提交进行严格验收：

- 里程碑与任务号：[例如 M1-T2]
- GitHub PR / 分支或代码片段：[粘贴 PR 链接或关键代码 diff]
- 开发 Agent 自报测试结果：[粘贴 NUnit 日志 / 微信构建体积]

请输出：
1. 18 项清单逐项核查结论（通过 / 不通过 / 不适用）
2. 必须阻塞修复的 P0/P1 架构或微信兼容性问题（精确到文件与行）
3. 最终评审结论（APPROVE / REQUEST CHANGES）及给开发 Agent 的下一条返工或推进提示词。
```
