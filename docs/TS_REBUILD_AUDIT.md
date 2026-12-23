# 《星港轨道计划 / Project STARBASE》路线 A · TypeScript + 原生 Canvas 2D 重构审计

> 分支：`feat/ts-canvas-minigame` → Pull Request [#22](https://github.com/leeguannan/STARBASE/pull/22)（自 `main` 切出；旧团结代码与 PR #21 未动）  
> 独立工程：`starbase-ts/`（零旧引擎依赖、运行时零第三方依赖）  
> 目标平台：Web 实时自测 + 零插件原生微信小游戏（竖屏 `1080 × 1920` 逻辑基准）  
> 最终门禁：`tsc` 0 错误 · Vitest **7 文件 / 71 tests PASS** · Playwright **73/73 checks PASS** · 微信包审计 **42/42 PASS**

## 致架构师 · 交付与截图路径

面向架构师的单独交付报告见 [ARCHITECT_REPORT_TS.md](ARCHITECT_REPORT_TS.md)。

- **截图目录已提交并推送**：仓库相对路径 `docs/evidence-ts/`，位于分支 `feat/ts-canvas-minigame`，随 PR #22 交付；GitHub 直接查看：[docs/evidence-ts](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts)。
- **内容**：32 张最终重拍 PNG（1170 × 2532，DPR 3）+ `e2e-report.json`，共 33 个已跟踪文件；首次入库提交 `cec2e38`（Pass 6），远端 GitHub Contents API 已核验 33 个条目与本地一致。
- **逐图说明**：见下方[最终截图索引](#最终截图索引32-张--1170×2532--dpr-3)；推荐架构师先看 08 / 09（Stage 5 全产业链）、12（科技树）、17（轨道站蓝图地球）、23（手动试飞深空）、27（精准回收 S 级）、30（Stage 6 全建）。

## 总览

| Pass | 内容 | 状态 | 提交 |
|---|---|---|---|
| Pass 1 | 工程基建、数值/模拟引擎、存档、长线经济与蒙特卡洛、平台抽象、双端构建 | ✅ 完成 | `407eefe` |
| Pass 2 | 原生 Canvas 2D 蓝图美术、星港场景、工业动画、比例几何单测 | ✅ 完成 | 见 `git log`（Pass 2） |
| Pass 3 | Canvas UI、五页签全量交互、弹窗/离线/引导、指针输入 | ✅ 完成 | 见 `git log`（Pass 3） |
| Pass 4 | 手动点火试飞 + 一级精准回收、奖励回流、挑战单测 | ✅ 完成 | 见 `git log`（Pass 4） |
| Pass 5 | 构建期合成 BGM/8 SFX、双通道播放、分级触感、三开关持久化 | ✅ 完成 | 见 `git log`（Pass 5） |
| Pass 6 | Playwright 真实坐标点击全链路、32 张截图、两轮视觉审查与返工 | ✅ 完成 | 见 `git log`（Pass 6） |
| Pass 7 | 双目录构建同步、微信静态/沙箱审计、文档与 28 条验收、推送分支与新 PR | ✅ 完成 | 见 `git log`（Pass 7） |

---

## Pass 1 · 工程基建、双端平台抽象与完整数值/模拟引擎

- 从 `main` 创建 `feat/ts-canvas-minigame`；`starbase-ts/` 使用 TypeScript strict + esbuild + Vitest + Playwright，无团结包 / 旧引擎引用。`IPlatform` 抽象 Web 与微信平台，入口分离保证微信产物零 DOM。
- `src/core/`：`GameState` 状态模型；`GameSimulation` 纯逻辑（零渲染 / 平台 API）；`formulas.ts` 派生倍率、瓶颈、成本与收益；`state.ts` 可序列化 `mulberry32` PRNG；`save.ts` 版本化迁移、字段清洗、坏档恢复。
- 内容全部数据驱动：7 设施 × 3 升级轨 × 4 视觉阶；8 型火箭 × 3 子系统；20 节点 / 4 分支科技；12 位专家 / 4 职业；6 舱空间站；5 大远征；D–S 合同池 + 紧急窗口；每日签到、6 阶段宝箱、离线、跨代。
- 真实产业链：制造工厂 → 重载转运 → VAB 总装 → 低温推进剂制取 / 加注 → 发射 → ASDS 自动回收 → 翻新队列 → 复用折价 35%–70%；双工位、VAB 并发工位 1→3、翻新泊位 2→4 均由科技升级生效。实时瓶颈诊断覆盖制造、缓冲、转运、总装、推进剂、缺料、冷却等。
- 合同过期原地轮转避免死槽；T2 前置设施 / 阶段门槛防软锁；发射结算带航天局应急基金，资金不足时稳定币结算不会卡死生产。离线按时间戳 × 实际产值结算，基础 8h、科技可至 24h。
- 测试经济默认 `TESTING_ECONOMY = { enabled:true, incomeMultiplier:10, costMultiplier:0.1 }`；`NORMAL_ECONOMY` 显式关闭供长线验证。
- Pass 1 基线 4 个测试文件 / 31 tests 通过；后续新增几何、挑战与 UI 回归测试后合计 **7 文件 / 71 tests**。

### 正式经济曲线（主动经营 bot，`NORMAL_ECONOMY`，`step=5s`，seed=20250308）

| 里程碑 | 耗时 |
|---|---|
| Stage 1 航材制造工厂 / Stage 2 重载转运 | 开局即建（<1 min） |
| Stage 3 垂直总装大楼 VAB | 11.0 min |
| 解锁 T2 星矢轻量级 | 12.2 min |
| Stage 4 低温推进剂农场 & 脐带塔 | **41.1 min** |
| T3 猎鹰复用级 | **248.9 min（4.15 h）** |
| 空间站核心节点舱 | **313.8 min（5.23 h）** |
| Stage 5 ASDS + 翻新船坞 | 316.9 min（5.28 h） |
| T5 星舰超重型 | 449.7 min（7.50 h） |
| Stage 6 双工位 + 深空测控阵 | 798.4 min（13.31 h） |
| T6 月神登月型 | 876.8 min（14.61 h） |
| 20 节点科技全部研发 | 1656.6 min（27.61 h） |
| 空间站 6 舱段全部建成 | 1710.0 min（28.50 h） |
| T7 火神行星际型 | 1760.6 min（29.34 h） |
| T8 方舟深空母舰 | 2392.2 min（39.87 h） |
| 木卫二深空站 / 全内容达成 | **2400.9 min（40.02 h）** |

- 验收区间：Stage 4 = 41.1 min ∈ [25, 45]；T3 / T4 / 核心舱 = 4.15 / 5.37 / 5.23 h ∈ [3, 8] h；全内容 40.02 h ∈ [30, 60+] h，无 10 分钟爆炸、无死锁。
- 蒙特卡洛 3 个确定性种子（`20250308 / 42 / 20261222`）：全内容完成 2400.9 / 2415.7 / 2386.9 min，里程碑单调、20 科技 + 12 乘员全部完成、无 NaN / Infinity。
- 测试经济：Stage 4 建成 <1 min；空间站核心 0.1 min；全站 9.1 min；T8 10.9 min；全内容 **21.8 min**。同一工厂升级在正式 / 测试经济下报价 900 / 90，收入倍率 10× 真实生效。
- 调参结论：初版里程碑包与经济倍率导致 13.9 分钟建完全部设施、终局拖尾 70.8 h；通过重标火箭 / 科技 / 空间站成本、里程碑包、设施门槛、bot 为下一型火箭留存资金，以及发射应急基金反软锁，将曲线收敛到上表。`tests/economy.test.ts` 对区间、倍率、里程碑单调做严格断言。

---

## Pass 2 · 原生 Canvas 2D 星港场景与工业动画

- `src/render/CanvasKit.ts`：统一线宽 / 圆角 / 倒角 / 虚线 / 十字准星 / 渐变 / 文字测量与自动省略等基元，保证文字不溢出。
- `src/render/RocketArt.ts`（约 1,200 行）：T1–T8 各自独立蓝图、轮廓、级数、发动机 / 尾翼 / 助推 / 尾焰；`umbilicalGeometry` 输出塔高与双摆臂端点，`drawRocketArt` 支持点火、整备虚影、升空抬升、回收平台上的姿态；`drawIgnitionSmoke` 程序化烟羽。
- `src/render/sceneModel.ts`：`SCENE_W=1032, SCENE_H=980`，pad1 中心 X=488（逻辑全幅中心）、pad2 X=850、baseY=862；`facilityVisualTier(level)` 阈值 `[1,5,15,30]`；`computeLaunchPose` 全程只改 Y，`x` 恒等于发射坪中心、`rotation` 恒 0。Stage 0 仅 pad1 `built`，其余设施只暴露虚线蓝图与引导。
- `src/render/SceneRenderer.ts`（约 2,050 行）：深蓝黑工程双层网格 / 星野 / 矢量蓝图；已建工厂锯齿屋顶 + 焊接火花 + 舱段；转运磁轨与吊舱；VAB 格构塔吊往复；低温球罐液位 / 冷雾 / 管路脉冲；脐带塔与发射前收回摆臂；ASDS 平台、海面与回收动画；2 号坪与测控碟；4 阶设施外观随等级演进。`update(dt,sim)` 消费发射 / 点火 / 回收 / 落成事件驱动动画，无浮空进度条与提前亮塔。
- `tests/geometry.test.ts` **21 tests**：8 型火箭高度 185–265 px 且 8 套造型标识唯一；塔高比均 1.12 ∈ [1.08,1.18]；双摆臂贴合 `rocketLeftEdgeX`，误差 0 px ≤2 px；4 阶阈值；8 箭 × 双坪全进度 `x=padCenterX / rotation=0`；Stage 0 仅 pad1 有进度条、其余 6 蓝图无进度条且无脐带塔；Proxy ctx 在 Stage 0 与全设施 Lv.31 渲染无异常；注入发射事件后摆臂保持收回并复位。

---

## Pass 3 · Canvas UI 引擎与五页签全量交互

- `src/ui/App.ts`：主循环、DPR 适配、`UiHost` 状态、事件去重、Toast、存档自动写回、读档离线结算、设置、页面切换、音频与触感联动；挑战期间暂停主线模拟，退出恢复。`debugSnapshot()` 仅作 QA 检查点，不参与玩法。
- `src/ui/UIKit.ts` / `Icons.ts`：所有按钮、卡片、进度条、页签、图标均为原生 Canvas 2D 矢量；`priceText` 单入口输出货币；禁用 / 满级按钮高对比（`#7A9AB8` 字 / `#122338` 底 / `#27415C` 描边），禁用按钮不注册命中。
- `Chrome.ts`：顶栏三货币、五页签、设置 / 离线战报 / 跨代确认 / 关于弹窗；胶囊安全区读取布局，设置按钮位于胶囊左侧安全区或次行；`?wechatSim=1` 模拟 iPhone 15 灵动岛与微信胶囊。Toast 在页签之上且不拦截输入。
- 五个页签及所有子页签均实装并可由真实点击到达：
  - **星港首页**：场景、产业链瓶颈诊断与建议、整备火箭、一键建造蓝图、手动 / 自动发射开关、1 号坪整备点击加速、三快捷卡（任务 / 机库 / 补给）、新手指引与后期跃迁入口。
  - **机库**：火箭（8 型独立预览 / 解锁 / 现役切换 / 三子系统升级）；设施（7 座未建卡 / 已建 Lv 与 3 轨升级）；科技树（4 分支 20 节点、依赖连线、可研 / 已研 / 锁定态与真实效果文案）。
  - **任务**：3 合同槽、紧急倒计时与溢价、资质十级阶梯、12 专家招募 / 派驻 / 升星。
  - **轨道站**：6 模块建 / 升；本页独有的精致蓝图地球弧线与环绕空间站动画随建成舱段点亮；5 大远征吨位进度；跨代跃迁与皮肤。
  - **补给**：测试经济标识、离线卡、7 日签到、6 阶段宝箱、激励加速 / 离线翻倍模拟回调。
- `WebPlatform` 与 `WeChatPlatform` 同时实现指针抽象：真实坐标点击 / 纵向拖动滚动 / 惯性；裁剪区域外元素不注册命中。主要控件 id 贯穿单测与 E2E（如 `home:launch`、`facility:build:*`、`rocket:unlock:T2`、`tech:research:*`、`contract:claim:*`、`crew:assign:*`、`station:build:*`、`prestige:open`）。
- `tests/ui-regression.test.ts` 3 tests：`priceText` 单货币输出、UI 源码禁止重复货币模板、长说明使用两行容器护栏。

---

## Pass 4 · 双实操挑战（纯函数动力学 + 原生 Canvas 渲染）

- `src/challenges/Challenges.ts`（869 行）纯函数与 `ChallengeManager`；`createFlightState / stepFlight / adjustFlightThrottle / triggerStageSeparation / triggerFairingJettison / settleFlight`：
  - 全程纯垂直：状态没有横向 / 横滚自由度；渲染固定 x 与零旋转；纯深空多层视差星空、高度标尺与远星粒子，**无地球**；遥测顶栏最上层以 `#07111F` 不透明底覆盖。
  - 节流 32%–100%；15%–40% 高度猛推（>87%）累积最大动压应力并降低推进效率；级间分离 19%–56% 窗口，整流罩 44%–86% 窗口；T3/T4/T5 为多级，T1 单级无分离；提前 / 过晚抛罩影响质量。稳定最佳节流 + 窗口命中可取得 S 级，错误操作降为 A/B/C 并减少收益。
  - 结算按箭体基础科研、最终进度、质量分、质量倍率与 1.8 奖励换算资金 / 科研 / 声望，真实写入 `applyFlightResult` 并刷新最高高度纪录。
- `createLandingState / stepLanding / adjustLandingThrottle / fireLandingRcs / landingWindowHint`：
  - 初始高度 800 m、下降 55 m/s；重力 9.8、满油门推力 24.5、燃料随节流消耗、RCS 每次 ±2.4 m/s 有限幅、甲板半宽 7.2 m；提供自由下降 → 制动 → 着陆 / 悬停窗口实时提示与 40% 悬停参考档位。
  - 评级：S 触地 ≤4 m/s 且 |偏差| ≤2.4 m；A ≤8 且 ≤4.8 m；B ≤13；C ≤20；过快（>20 m/s）结构损毁、偏出甲板坠海。`applyLandingResult` 仅 ASDS 已建时可用，发放 S/A/B/C 奖励、`refurbStock + 1`、写入回收事件回流主线翻新。
- `tests/challenges.test.ts` **16 tests**：无横移 / 横滚、节流限幅、最大动压应力、分离早晚 / 成功、抛罩窗口 / 质量、稳定操作 S 级收益；悬停动力学与燃料、重力、RCS、S/A/B/C 触地评级、偏差降级、过快与偏海坠毁、阶段提示切换。
- 真实 E2E 结果：试飞 T3 S 级，高度 500 km，奖励 资金 27,060 / 科研 580 / 声望 120；回收 Grade S，触地 3.23 m/s、偏移 −0.53 m，奖励 83,200 / 352 / 160，`refurbStock +1`。

---

## Pass 5 · 音频、分级触感、手感与设置

- `scripts/generate-audio.mjs` 纯 Node 构建期合成，无外部采样；环形缓冲保证首尾无缝：
  - `bgm_orbital_dawn.wav`：18.0 s、80 BPM、D 小调、11025 Hz 单声道 16-bit PCM，**396,944 bytes（387.6 KB）** ≤450 KB。
  - 8 个 SFX（16 kHz）：`click / build / upgrade / ignition / separation / cash / contract / landing`，总音频 **555.5 KB** ≤650 KB。成品在 `src/assets/audio/`，构建时进入 Web 与微信目录。
- `IPlatform.createAudio()`：BGM 循环 + SFX 池；Web 使用音频元素 / WebAudio 能力并首次手势解锁；微信 `wx.createInnerAudioContext` 双通道，`wx.onHide` 暂停 / `onShow` 恢复。App 将建造、升级、点火、分离、入账、合同、回收等真实事件映射到对应 SFX。
- 触感分级：light（按钮 / 加速）、medium（升级 / 分离 / 合同）、heavy（建造 / 点火 / 着陆）；设置 BGM / SFX / 触感三开关独立，持久化键 `project_starbase_settings_v1`。关闭触感后平台 `vibrate` 直接短路，震动调用严格为 0。
- 3 步新手指引（高亮 / 下一步 / 跳过）、Toast 队列、离线回流报告、跨代确认等触感与动效完成；`Tech` 节点效果与离线上限（8h + 8h + 8h = 24h）同步真实公式。

---

## Pass 6 · Playwright 真实点击 E2E、32 张证据与两轮视觉返工

### 执行方式

```bash
cd starbase-ts
npm run e2e:visual
# E2E PASS · 73/73 checks · 32 screenshots · 约 127 s
```

- 工具：`scripts/e2e-visual-audit.mjs`，Playwright Chromium headless（本机 Chrome for Testing），视口 **390×844 @ DPR 3 = 1170×2532 PNG**，地址 `http://127.0.0.1:5173/?wechatSim=1`。
- **所有**按钮、页签、子页签、节流阀、油门档位、RCS 都用真实鼠标坐标点击；列表通过真实拖动 / 惯性滚动定位；没有任何 DOM 捷径或直接修改状态的“点击”。仅后期内容（Stage 6 / 月球工程 / 跨代）用 `debugGrant` 注资压缩等待，属测试经济 QA 夹具；离线通过真实存储时间戳回拨触发 3 小时结算。
- 结果：`docs/evidence-ts/e2e-report.json`，`passed: 73, failedCount: 0, ok: true, consoleErrors: 0, runtimeErrors: 0`。
- 全链路覆盖：启动与胶囊安全区 → 3 步新手引导 → 开局 3 合同 / 6 蓝图校验 → 点击 1 号坪整备 → 首枚 T1 真实升空 → 领取合同并立即轮转 → Stage 1–5 逐级一键建造 → 工厂三条轨道逐一升级 → 5 个科技真实研发 → T2/T3/T4/T5 解锁并切换 → 招募林知远 / 派驻发射岗 / 升星 → 核心舱与太阳翼建成 → 签到 / 宝箱 / 激励 → 设置三开关关闭 / 写入 / 刷新 / 持久化 / 重载后零震动 → 复开恢复分级触感 → T3 试飞 / 调油门 / 分离 / 抛罩 / S 结算 → 精准回收实时制导至 S 级并入库 → 刷新回载自动 3h 离线战报 / 双倍 / 关闭 → Stage 6 全建 → 自动 / 手动切换 → 月球工程完成 → Prestige 解锁 / 确认 / 新纪元 / 勋章与保留校验。

### Round 1 · 首轮逐图审查 → 修复清单 → 重拍

| 缺陷 | 修复 |
|---|---|
| 低温农场在 T1 时副标题写「固体推进剂加注」，与低温推进剂语义冲突 | 改为随真实储存状态显示「储罐液位 X% · 推进剂管路保压」 |
| VAB 标题与塔吊格构 / 外部 T 徽标相压 | 标题按可用宽度适配并左移，删除压住格构梁的塔外徽标 |
| 1 号坪底座序列号与 H/塔高数据行紧贴、底部文字挤压 | 重新分配脚板高度、行距与基线，SCALE / ASDS 序列号 / pad 标签 / 塔高行互不覆盖，不越出场景框 |
| 1 号坪绿色「整备 XX%」文字叠在火箭身上 | 将整备进度条与文字移至底座专属区域，不再叠在箭体；仅 pending 火箭带虚影 |
| 机库火箭解锁按钮副文案被截为「¥16.00K · 科9 · 需先…」等 | 副文案改为按实际可用宽度独立换行，价格与「需先…」前置条件不再被截断 |
| 科技卡把科学成本误显示为货币符号（`¥` 而非 `科`） | 统一 `priceText` 输出规范，科学 / 声望与现金各用独立符号 |
| 补给 7 日签到脚注跨出 / 压住卡片底边 | 调整卡片高度与说明基线，脚注完全在卡片内 |
| 补给 Stage 6 宝箱名截成「2 号重型发射工位 & 深…」 | 重新排版宝箱标题与价格行，完整名称不被关键截断 |
| 轨道站蓝图模块在边缘被裁切 / 按钮小图标压左缘 | 调整局部视口缩放中心、环绕半径与按钮图标内边距，模块与主按钮完整可见 |
| 挑战中 Toast 遮挡底部操控；T5 单级仍显示分离 / 抛罩提示 | 挑战内提示移到不遮挡操控的区域；按当前箭体的级数与整流罩能力动态显示操作卡，单级不提示无效操作 |
| 第三轮截图科技树被自动发射 Toast 短暂遮挡 | E2E 截图前暂停自动发射，等待 Toast 消失后拍摄再恢复，不改变真实玩法 |

Round 1 重拍后主流程保持全绿，并进入第二轮逐张放大 + OCR 文字审计。

### Round 2 · 放大复验与 OCR → 修复清单 → 最终重拍

| 缺陷（P0/P1） | 根因 | 修复 |
|---|---|---|
| 多处价格显示 **`¥¥720` / `¥¥42.0K`** 双货币符号 | `priceText` 已自带 `¥`，部分按钮再拼接前缀并 `slice(1)` | `priceText` 作为唯一货币输出入口，移除调用方重复拼接；乘员升星、子系统、设施轨道、火箭解锁全部统一 |
| 首页产业链瓶颈建议末尾省略号，丢失关键建议后半段 | 单行 `drawText` 固定宽度 680，长建议被 `fitText` 截断 | 改用 `drawWrappedText` 两行容器（20px / 行高23），完整保留「总装效率 / 并发工位 / 派驻总装厂长」等原文 |
| 机库火箭卡主描述被省略号截断（T1/T2/T3…） | 长描述单行且解锁状态压住尾部 | 主 desc 两行 `drawWrappedText`（18px / 行高22），状态行独立下移 y+208，两行完整展示 |
| 未建设施卡长描述（如深空测控阵）截断成「…」 | 单行固定宽 646 | 两行 `drawWrappedText`（19px / 行高26），琥珀建设提示独立移到底部 |
| 已建设施三条升级轨的效果 + 说明挤在约 400px 窄列被截断，Lv 列争宽 | 单行拼接，`fitText` 缩到最小仍省略 | Lv 独立右侧列；效果说明独占第二行全宽（17px，可用 744px），拆除透明占位；三条轨道名称 / 等级 / 效果 / 按钮均完整 |
| 首页诊断等长文本残留 `…` / `⋯` | 单行输出 | 同上两行化；对 32 张截图重新 OCR，`…`、`⋯`、`..`、`¥¥`、`¥ ¥` **全部 0 命中** |

- 返工后 `tsc --noEmit`、Web 重建成功；Playwright 最终完整重跑 **73/73 PASS、32 张重拍、127.4 s、0 runtime errors**。
- 增加回归护栏：`tests/challenges.test.ts` 16 项 + `tests/ui-regression.test.ts` 3 项；全套 71 tests 通过。
- **最终结论：Round 2 复验 P0 = 0，P1 = 0。** 证据为当前 `docs/evidence-ts/` 下 32 张最终重拍图与报告；Round 1 的旧图不留在交付目录。

---

## Pass 7 · 微信真包构建、双目录一致性、沙箱合规与交付

- `npm run build:wechat`：esbuild 以 `es2022`、CommonJS、微信入口 `src/main-wechat.ts` 输出 `dist-wechat/game.js` 并同步到 `/tmp/starbase-wechat-export/minigame/`。目录含 3 个根文件 + `audio/` 9 个 WAV = **12 个文件**，`dist-wechat` 与 `/tmp` 导出文件列表一致且逐字节一致。
- 总体积 **893,664 bytes（872.7 KB）** ≪ 3,000,000 bytes；`game.js` 322,965 bytes；单主包直接运行，零分包、零 CDN、零 `http(s)://`、零远程请求 API、零 `WXGameKit` / 游戏插件。
- `scripts/audit-wechat-build.mjs` **42/42 PASS**：
  - `project.config.json`: `appid = wxd0a7f1598f38eeaf`、`compileType = game`；`game.json`: `deviceOrientation = portrait`、`showStatusBar: false`、零 `plugins`、零 `subpackages`。
  - 9 音频文件存在且为合法 RIFF/WAVE PCM，BGM ≤450 KB、总音频 ≤650 KB；运行时 BGM 路径与实际文件一致。
  - 静态扫描 `game.js` 对 `document.`、`HTMLElement`、`window.addEventListener`、`window.`、`navigator.`、`localStorage`、`fetch(`、`XMLHttpRequest`、`WebSocket`、`http://` / `https://`、`WXGameKit`、`wx.request` / `wx.downloadFile` 全部 **0 hits**；保留 `wx.createCanvas / wx.createInnerAudioContext / wx.vibrateShort`。
  - Node `vm` 微信沙箱（Proxy Canvas 2D、wx 存储 / 音频 / 触感 / 生命周期桩）加载 `game.js` 零异常，App 实例化成功，平台为 `wechat`，帧循环持续调度且启动 8 帧零异常；首帧已注册 14 个命中区（顶栏 / 页签 / 首页）。
  - 胶囊安全区 `safeTop = 250.2 ≥ capsule.bottom 238.2 + 10`；设置按钮矩形与胶囊零重叠。
  - BGM 首次启动播放，`onHide` 暂停 / `onShow` 恢复；分级 light / medium / heavy 均经 `wx.vibrateShort`；关闭触感后设置持久化 `haptics:false`，随后 `wx.vibrateShort` 调用计数前后均 4（新增 **0**）；存档 / 设置写入键正确；切到轨道站页渲染零异常。
- 最终验证命令 `npm run check`（typecheck → vitest → build:web → build:wechat → audit:wechat）退出码 0。
- 推送 `feat/ts-canvas-minigame` 并新建 Pull Request [#22](https://github.com/leeguannan/STARBASE/pull/22)；旧 PR #21 未修改。真实微信开发者工具 / 手机预览不在无 GUI 的离线评审环境内；交付以官方项目配置 + 双目录产物 + `wx.*` 沙箱实际执行证据为准。

---

## 28 条硬性验收矩阵

| # | 验收项 | 证据 | 结果 |
|---|---|---|---|
| 1 | 新分支与 `starbase-ts/` 干净独立、零团结依赖 | 分支 `feat/ts-canvas-minigame`；包清单仅 TS/esbuild/Vitest/Playwright devDeps；微信产物无 `WXGameKit` | PASS |
| 2 | 两个微信产物目录同步字节一致 | `audit:wechat` 文件列表 12 项一致 + 逐文件字节比较 | PASS |
| 3 | AppID 与编译类型锁定 | `wxd0a7f1598f38eeaf` / `compileType: game` 审计 | PASS |
| 4 | `game.json` 零插件、竖屏 | `portrait`、`plugins` 不存在、零分包 | PASS |
| 5 | ≤3 MB、零 CDN、零分包 | 872.7 KB；静态扫描 0 外链 / 请求；单 `game.js` | PASS |
| 6 | 微信静态扫描 + `wx` 沙箱 0 错 0 DOM | 42/42 审计；沙箱加载实例化、8 帧、切页零异常 | PASS |
| 7 | 七阶段闭环；开局仅 1 号坪 | 引擎 + E2E 首屏 6 蓝图校验、`facility:build:*` 逐级建至 Stage 6；`geometry.test` Stage 0 | PASS |
| 8 | 真实产业链 + 可见动画 + 瓶颈 | `GameSimulation` 全链路与瓶颈诊断；`SceneRenderer` 焊接 / 吊运 / 吊机 / 液位冷雾 / 管路 / 摆臂 / 海面回收；截图 03/04/06–09/30 | PASS |
| 9 | 设施 3 轨升级 + 4 阶视觉 | 7×3 配置与 `facility:track` 真实 E2E（三条逐一升）+ `facilityVisualTier` 几何单测 + 截图 11 | PASS |
| 10 | 8 火箭独特造型 / 三子系统 / 表现 | `rockets` 与 `RocketArt` 8 型；高度与造型校验；`rocket:sub` 可升级；T1–T8 解锁模拟；截图 10/13 | PASS |
| 11 | 20 节点 4 分支科技树生效、连线 | 配置与公式测试；E2E 真实研发 5 节点 + 截图 12 分支树 / 依赖主干 | PASS |
| 12 | 开局 3 合同槽 + 紧急窗口 + 资质 | 开局填满 3 槽（含紧急）；E2E #9/#13–15；过期轮转单测；截图 05/14/15 | PASS |
| 13 | 12 乘员招募 / 升级 / 派驻真实加成 | 配置 4 类 12 人；E2E #36–38 林知远招募 / 派驻 / 2★ 加成；`simulation.test` 乘员倍率；截图 16 | PASS |
| 14 | 6 空间站模块可建可升；仅轨道站页展示蓝图地球 | 6 模块配置 / 逻辑测试；E2E 建核心 + 太阳翼 / 截图 17/32；`OrbitScreen.drawOrbitViewport` 独有地球弧线 | PASS |
| 15 | 5 大远征 + Prestige | 远征配置 / 模拟；E2E #71–72 月球后解锁、确认、勋章、保留；截图 18/19/31/32 | PASS |
| 16 | 时间戳离线结算 + 战报弹窗 | `save.test` / `simulation.test`；E2E 3h 离线、翻倍、收下；截图 28/29 | PASS |
| 17 | 正常经济 30–60h 验证；默认测试经济显著标注 | bot 40.02h、3 种子区间、`economy.test` 严格断言；E2E #4 标识 | PASS |
| 18 | 手动试飞纯深空无地球；垂直；节流 / 分离；顶栏不透明 | `challenges.test` 6 项；E2E #51–59；`ChallengeManager` 不透明遥测条；截图 22–24 | PASS |
| 19 | 精准回收可玩；评级 S/A/B/C 反哺翻新 | `challenges.test` 10 项；E2E 完整实时制导 S 级、`refurbStock+1`、奖励入账；截图 25–27 | PASS |
| 20 | 塔高 1.08–1.18×；摆臂贴合并在点火前收回 | 几何单测：全部 1.12×，端点误差 0 px，收回状态驱动；实现见 `RocketArt` / `SceneRenderer` | PASS |
| 21 | 100% 矢量图标无缺图方块 | `Icons.ts` / `RocketArt.ts` / CanvasKit 矢量；无位图素材；Proxy 渲染与 32 张截图复验 | PASS |
| 22 | 禁用 / 满级按钮高对比 | `UIKit.button` 统一禁用三色 `#7A9AB8/#122338/#27415C` 且不注册命中；截图 08/09 满级与禁用态目视 | PASS |
| 23 | `wechatSim` 顶部 0 重叠 0 截断 | E2E #2/#3/#49/#50/#73；OCR 32 张 0 省略号 / 0 双币；截图 01/09/21/30 | PASS |
| 24 | BGM + 8 SFX ≤650 KB，前后台暂停恢复 | BGM 387.6 KB，合计 555.5 KB；审计 onHide 暂停 / onShow 恢复；9 WAV 合法性 | PASS |
| 25 | 分级触感、三开关持久化、关闭后 0 震动 | E2E #44–50 真实点击 / 重载后计数 0；沙箱审计 #34–35 计数不增；键 `project_starbase_settings_v1` | PASS |
| 26 | Playwright 全流程 100% PASS | 最终 `e2e-report.json`：73 / 73、0 failed、0 errors | PASS |
| 27 | ≥20 张清晰截图覆盖核心场景页签 | `docs/evidence-ts/` 32 张 1170×2532 PNG 已提交 GitHub，索引见下 | PASS |
| 28 | 审计文档完整 7 Pass + 至少两轮看图返工闭环，最终 P0=0 / P1=0 | 本文档 Pass 1–7、Round 1 / Round 2 缺陷表、最终重拍与 OCR | PASS |

---

## 最终截图索引（32 张 · 1170×2532 · DPR 3）

> 截图目录：`docs/evidence-ts/` · [GitHub 查看](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts) · 下表的相对链接均指向已提交的最终截图。

| # | 文件 | 展示内容 |
|---|---|---|
| 01 | [01-boot-tutorial.png](evidence-ts/01-boot-tutorial.png) | 首次启动：星港首页、3 步新手指引、微信模拟胶囊与测试经济角标 |
| 02 | [02-home-stage0-blueprint.png](evidence-ts/02-home-stage0-blueprint.png) | 完成引导后 Stage 0：仅 1 号坪建成，其余 6 设施蓝色虚线蓝图 |
| 03 | [03-stage0-ready.png](evidence-ts/03-stage0-ready.png) | 手工整备完成的探空一号待点火，脐带塔与摆臂贴合 |
| 04 | [04-stage0-ignition.png](evidence-ts/04-stage0-ignition.png) | 发射点火火焰 / 烟羽与收臂瞬间 |
| 05 | [05-missions-contract-claimed.png](evidence-ts/05-missions-contract-claimed.png) | 任务页：完成领取合同奖励、槽位即时轮转 |
| 06 | [06-home-stage1.png](evidence-ts/06-home-stage1.png) | Stage 1：航材制造工厂落成与产业链开始运转 |
| 07 | [07-home-stage3.png](evidence-ts/07-home-stage3.png) | Stage 3：工厂 / 重载转运 / VAB / 低温农场产业链 |
| 08 | [08-home-stage5.png](evidence-ts/08-home-stage5.png) | Stage 5：ASDS 回收船坞、双轨与总装区（封面图） |
| 09 | [09-home-stage5-overview.png](evidence-ts/09-home-stage5-overview.png) | Stage 5 全景：瓶颈诊断、快捷卡与 2 号重工位蓝图 |
| 10 | [10-hangar-rockets-t1.png](evidence-ts/10-hangar-rockets-t1.png) | 机库 · 火箭：独立蓝图卡、子系统、解锁前置完整展示 |
| 11 | [11-hangar-facilities-tracks.png](evidence-ts/11-hangar-facilities-tracks.png) | 机库 · 设施：三条升级轨、等级、完整效果说明 |
| 12 | [12-hangar-tech-tree.png](evidence-ts/12-hangar-tech-tree.png) | 机库 · 科技树：4 分支 20 节点、依赖连线、已研 / 可研 |
| 13 | [13-hangar-rockets-t5.png](evidence-ts/13-hangar-rockets-t5.png) | 机库 · 现役 T5 星舰超重型造型与子系统 |
| 14 | [14-missions-contracts.png](evidence-ts/14-missions-contracts.png) | 任务 · 商业合同：3 槽、紧急倒计时、进度与奖励 |
| 15 | [15-missions-qualification.png](evidence-ts/15-missions-qualification.png) | 任务 · 航天局资质十级阶梯 |
| 16 | [16-missions-crew.png](evidence-ts/16-missions-crew.png) | 任务 · 乘员：招募 / 派驻 / 升星，林知远已激活加成 |
| 17 | [17-orbit-station-blueprint.png](evidence-ts/17-orbit-station-blueprint.png) | 轨道站：精致蓝图地球弧线、环绕空间站与 6 舱段 |
| 18 | [18-orbit-expedition.png](evidence-ts/18-orbit-expedition.png) | 轨道站 · 远征：5 大工程吨位进度 |
| 19 | [19-orbit-prestige-locked.png](evidence-ts/19-orbit-prestige-locked.png) | 轨道站 · 跨代跃迁：未达关键工程时的锁定说明 |
| 20 | [20-supplies-boost-active.png](evidence-ts/20-supplies-boost-active.png) | 补给：签到、阶段宝箱、激励加速已激活 |
| 21 | [21-settings-enabled.png](evidence-ts/21-settings-enabled.png) | 设置弹窗：BGM / SFX / 触感三开关开启 |
| 22 | [22-flight-ready.png](evidence-ts/22-flight-ready.png) | 手动试飞：纯深空发射准备与遥测操作 |
| 23 | [23-flight-ascent-deep-space.png](evidence-ts/23-flight-ascent-deep-space.png) | 试飞上升：调低节流、分离 / 抛罩、深空视差与标尺（无地球） |
| 24 | [24-flight-result.png](evidence-ts/24-flight-result.png) | 试飞 S 级结算与奖励 |
| 25 | [25-landing-ready.png](evidence-ts/25-landing-ready.png) | 一级精准回收：待命与操作说明 |
| 26 | [26-landing-descent-powered.png](evidence-ts/26-landing-descent-powered.png) | 回收下降：反推羽流、油门 / RCS 操控、甲板对准 |
| 27 | [27-landing-result-S.png](evidence-ts/27-landing-result-S.png) | 回收 S 级：触地速度 / 偏移 / 奖励 / 翻新入库 |
| 28 | [28-offline-report.png](evidence-ts/28-offline-report.png) | 重新载入：3 小时离线收益战报弹窗 |
| 29 | [29-offline-doubled.png](evidence-ts/29-offline-doubled.png) | 激励回调后离线收益翻倍到账 |
| 30 | [30-home-stage6-all-built.png](evidence-ts/30-home-stage6-all-built.png) | Stage 6：2 号重型工位 + 深空测控阵，7 阶段全建、自动发射可用 |
| 31 | [31-prestige-confirm.png](evidence-ts/31-prestige-confirm.png) | 月球关键工程后 Prestige 确认：将保留科技蓝图与专家星级 |
| 32 | [32-prestige-new-era-orbit.png](evidence-ts/32-prestige-new-era-orbit.png) | 跨代完成：新纪元与轨道站视图，勋章 / 纪元皮肤生效 |

> 注：验收项 #24 中 BGM 为 **387.6 KB**；`e2e-report.json` 完整记录 73 项断言的名称、通过与细项数据，32 张 PNG 即最终重拍交付物。
