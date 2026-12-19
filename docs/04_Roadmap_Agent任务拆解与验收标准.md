# 04. 研发路线图、Agent 任务拆解与 GitHub 验收规范

> **使用方式**：项目负责人按里程碑顺序（`M0 → M5`）将对应 Ticket 交给 Unity 开发 Agent 实现；每完成一个里程碑提交 PR 到 GitHub，由技术架构师依据本文档第 3 节的《Code Review 验收清单》进行审查与签收，再解锁下一里程碑。

---

## 1. 研发总路线图（Milestones Overview）

| 里程碑 | 阶段目标 | 核心交付物 | 预计复杂度 |
| :--- | :--- | :--- | :--- |
| **M0** | 工程脚手架与微信出包链路打通 | Unity 工程目录、`.asmdef` 分层、YooAsset 配置、微信小游戏转换跑通空壳真机 | 低 |
| **M1** | 纯 C# 核心仿真引擎 + 三厂挂机闭环 | `Starbase.Data` + `Starbase.Simulation` + 90%+ NUnit 单元测试 + 极简灰盒基地可视化 | 中 |
| **M2** | 硬核火箭进化 + 发射实时赚钱 + 里程碑 | 模块化火箭组装器、升空五段式飘字赚钱、大数/存档/离线结算、高度里程碑 | 中 |
| **M3** | 双核心微操（手动试飞冲高 + 精准回收） | 试飞 Max-Q/热分离 QTE、再入侧风/Suicide Burn 回收、单场景无缝相机运镜 | 中高 |
| **M4** | 载人航天 + 商业合同 + 空间站扩展 | 载人安全认证、逃逸塔机制、航天员招募训练、商业合同板、轨道空间站 | 中高 |
| **M5** | 微信平台化接入 + 性能/内存压测 + 提审上线 | 微信存档/广告/震动/分享、ASTC 压缩、Shader 裁剪、iOS 内存压测达标 | 中 |

---

## 2. 原子化 Agent 任务单（Direct Prompt Tickets）

### Milestone M0：工程脚手架与微信小游戏基线验证（最高优先级）
> **为什么要先做 M0？** 很多 Unity 团队开发 2 个月后才首次导出微信小游戏，结果遇到 Shader 报错、同步 IO 崩溃、包体超 20MB 等灾难性返工。必须在第一周打通端到端构建！

* **`M0-T1` 工程初始化与程序集隔离**
  * **要求**：创建 `Assets/_Project/` 标准目录结构（严格遵循 `02_Tech_Architecture` 第 4 节），创建 6 个 `.asmdef` 文件：`Starbase.Data`、`Starbase.Simulation`（**勾选 No Engine References**）、`Starbase.Gameplay`、`Starbase.Platform`、`Starbase.Presentation`、`Starbase.Tests.EditMode`。
  * **验收**：在 `Starbase.Simulation` 中尝试引用 `UnityEngine` 必须触发编译报错。
* **`M0-T2` 平台抽象接口与微信转换链路打通**
  * **要求**：实现 `IPlatformService`、`EditorMockPlatformService`、`WeChatPlatformService` 骨架；接入官方 `minigame-unity-webgl-transform` 与 `YooAsset`（WebPlayMode）；构建 `00_Bootstrap.unity` 导出并在微信开发者工具成功启动运行。
  * **验收**：微信开发者工具无红错进入主画面，首包体积 `< 4MB`（除远端资源外）。

---

### Milestone M1：三厂流水线仿真与挂机闭环
* **`M1-T1` 大数系统与配置表加载层 (`Starbase.Data`)**
  * **要求**：实现零 GC 结构体 `BigDouble`（含加减乘除、比较、格式化 `$1.23K/M/B/T/aa`）；定义 `rockets.json`、`facilities.json`、`milestones.json` 对应的 C# Model。
  * **验收**：NUnit 覆盖 `BigDouble` 边界运算与格式化测试 100% 通过。
* **`M1-T2` 三厂状态机与瓶颈诊断引擎 (`Starbase.Simulation`)**
  * **要求**：严格按 `03_Economy_Numerical` 实现 `VabFacility`、`LaunchComplex`、`RecoveryFacility`、`PipelineOrchestrator`；实现 `Tick(double dt)` 与强类型事件分发；实现瓶颈检测与协同 1.1x 奖励。
  * **验收**：编写 NUnit 集成测试：模拟连续挂机 1 小时与 24 小时，验证现金正增长无 `NaN/Infinity`、瓶颈状态切换正确。
* **`M1-T3` 基地 2.5D 灰盒表现层与工业 HUD (`Starbase.Presentation`)**
  * **要求**：搭建海滨发射场 2.5D 基础场景（左侧总装厂、中间发射塔、右侧海面回收区）；用对象池实现火箭制造进度条、转运、发射升空动画、回收着陆动画；实现深空工业风遥测 HUD（三厂升级按钮、RPM 显示、瓶颈琥珀黄告警）。
  * **验收**：在 Editor 中连续自动运行 10 分钟，三厂流水线闭环流转顺畅，Profiler 中核心循环无持续内存泄漏。

---

### Milestone M2：火箭模块化进化、实时产钱与存档体系
* **`M2-T1` 火箭五大模块升级与外观动态拼接 (`RocketAssembler`)**
  * **要求**：实现基于 Socket 挂点的模块化火箭组装器，升级 Engine/Tank/Fairing/Aero/Avionics 时主场景火箭实时改变外观（如单发 → 多发、加侧助推、加栅格舵）并同步更新最大高度与可靠性。
  * **验收**：切换 Tier 1 ~ Tier 4 构型无穿模、无内存句柄泄漏。
* **`M2-T2` 发射五段式实时飘字赚钱 + 高度里程碑系统**
  * **要求**：火箭升空按 5 个飞行阶段抛出事件并在画面飘出对应金额与遥测节点（离架/音障/Max-Q/分离/入轨）；实现高度里程碑追踪、永久倍率生效与弹窗庆祝。
  * **验收**：飘字完全由 ObjectPool 驱动，单次发射 0 额外 Instantiate。
* **`M2-T3` 版本化存档与 O(1) 离线收益结算**
  * **要求**：实现 `SaveManager`（含 `schemaVersion`、30s 自动存盘、`OnAppHide` 强存）；实现 O(1) 离线收益计算与上线欢迎弹窗（预留 2x 广告领取回调）。
  * **验收**：关闭重开后进度 100% 还原；单元测试覆盖 1 分钟、8 小时、72 小时（封顶 8 小时）及负数时间防作弊边界。

---

### Milestone M3：两大主动微操系统（差异化核心）
* **`M3-T1` 单场景分层相机与大气渐变通道**
  * **要求**：实现 `BaseZone <-> FlightZone` 无缝运镜切换；编写轻量化 Unlit 大气层高度渐变材质（0km 海蓝 → 50km 深蓝 → 100km+ 星空与地球弧线）。
  * **验收**：切换微操模式耗时 0ms（无 `LoadScene`），切回基地后挂机收益未中断。
* **`M3-T2` 手动试飞冲高微操 (`ManualFlightController`)**
  * **要求**：实现单手操作三段试飞（点火蓄力绿区 → Max-Q 节流控速 → 级间热分离 QTE），按 `03_Economy_Numerical` 公式计算突破高度与评级，结算后触发里程碑判定。
  * **验收**：全完美操作可稳定达到理论高度的 1.4x–1.5x；操作失误不扣钱且正常结算保底。
* **`M3-T3` 精准回收微操 (`PrecisionRecoveryController`)**
  * **要求**：实现能量充能入口；单指左右滑控栅格舵抗侧风 + 长按点火反推（Suicide Burn）控制触地速度；实现 S/A 级着陆特写（及 Tier 4 筷子夹持）与 RUD 爆炸科研点补偿。
  * **验收**：不同航电等级下绿区容错正确缩放；震动反馈通过 `IPlatformService.VibrateShort` 触发。

---

### Milestone M4：载人航天与商业航天生态
* **`M4-T1` 载人安全认证与逃逸塔系统**
  * **要求**：实现 `Reliability >= 0.85` + 载人舱 + 逃逸塔认证逻辑；执行载人任务时触发专属播报与高额倍率；小概率故障强制触发逃逸塔安全撤离动画。
* **`M4-T2` 航天员系统与商业合同板**
  * **要求**：实现航天员招募/属性加成/训练升级；实现商业合同生成器（星座组网、空间站补给、太空旅游、发射窗口限时单），完成发钱+声望。
* **`M4-T3` 轨道空间站拼装与被动科研产出**
  * **要求**：支持按舱段（核心舱/太阳翼/实验舱/对接口）发射拼装空间站并派驻航天员，持续产出科研点。

---

### Milestone M5：微信小游戏商业化与上线极限优化
* **`M5-T1` 微信真机能力全量接入**
  * **要求**：完善 `WeChatPlatformService` 的激励视频广告位（离线翻倍、15 分钟 2x 超频、微操双倍）、分享海报、云存档接口预留与防沉迷/合规文案检查。
* **`M5-T2` 微信真机性能与内存压测调优**
  * **要求**：全量贴图转 ASTC 6x6；合并 UI 图集（SpriteAtlas）；采集并锁定 `ShaderVariantCollection`；在微信开发者工具与 iOS/Android 真机验证内存与帧率达标。

---

## 3. 架构师 GitHub Code Review 验收清单（PR Gatekeeper）

当你把开发 Agent 提交的 GitHub 代码或 PR 发给我验收时，我将严格按以下 **6 大维度（共 18 项）** 逐条审查并给出 `APPROVE` / `REQUEST CHANGES` 结论：

### A. 架构与边界合规（否决项）
- [ ] `Starbase.Simulation` 与 `Starbase.Data` 是否 **100% 无 `UnityEngine` 引用**？
- [ ] 是否严格遵守单向依赖（Simulation 不得引用 Presentation / Gameplay / Platform）？
- [ ] 所有微信 API 调用是否全部收口在 `Starbase.Platform` 内，业务层零 `WeChatWASM` 直接调用？

### B. 微信小游戏平台红线（否决项）
- [ ] 全局代码是否**零同步文件 IO**（无 `System.IO.File`）且**零多线程**（无 `System.Threading.Thread`）？
- [ ] 资产加载是否 100% 异步并配有配对的 `Release()` 释放逻辑？
- [ ] 新增贴图/模型/音频是否遵循英文命名、无大尺寸未压缩原图、无中文路径？

### C. 性能与 GC 纪律
- [ ] `Update()` / `FixedUpdate()` / `LateUpdate()` 内是否存在 LINQ、字符串拼接、`GetComponent` 或 `new` 容器？
- [ ] 高频生成对象（火箭实例、尾焰粒子、飘字文本）是否全部纳入对象池复用？
- [ ] UI 频繁刷新（如金钱、高度）是否做了脏标记/降频更新（避免每帧重绘 Canvas）？

### D. 数值与数据驱动
- [ ] 数值参数（费用、倍率、高度、时间）是否全部外置到 JSON/SO 配置表，无 Magic Number 硬编码？
- [ ] `BigDouble` 运算及离线结算是否防护了 `NaN`、`Infinity`、负时间与除零异常？

### E. 可测试性与代码质量
- [ ] 新增 Simulation/Economy 逻辑是否附带对应的 EditMode NUnit 单元测试且全部通过？
- [ ] 存档 Schema 变更是否递增 `schemaVersion` 并提供旧存档迁移逻辑？

### F. 产品体验还原度
- [ ] 三厂瓶颈反馈、五段式发射飘字、微操保底/RUD 幽默补偿、载人零死亡合规机制是否与 `01_PRD` 一致？

---

## 4. 下一步工作流（给项目负责人的执行建议）

1. 将本仓库中的 `/docs/` 全部 5 份文档直接放入你的新 Unity GitHub 仓库根目录下的 `docs/` 文件夹。
2. 给你的 Unity 开发 Agent 下达第一条指令：
   > “请先完整阅读 `docs/00` 至 `docs/04` 的全部文档，然后严格按照 `docs/04` 中的 **Milestone M0（M0-T1 与 M0-T2）** 开始搭建工程脚手架，不要跳步开发后续玩法。完成后提交 PR 并列出你的自查报告。”
3. 开发 Agent 提交代码到 GitHub 后，把仓库变更/关键代码发给我，我来帮你做 **M0 架构验收** 并微调下一阶段的任务单。
