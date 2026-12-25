# 《星港轨道计划 / Project STARBASE》

纯 TypeScript + 原生 Canvas 2D 重构的竖屏放置经营 × 航天工业模拟游戏。集齐渐进 7 阶段星港、8 型火箭、20 节点科技树、12 位专家、6 舱轨道站、5 大远征、跨代星海跃迁，并带手动点火试飞与一级精准回收两种实操挑战。

> 当前开发分支：`feat/ts-canvas-minigame` → [Pull Request #22](https://github.com/leeguannan/STARBASE/pull/22)。新实现完整位于 [starbase-ts/](starbase-ts/)，旧团结工程保留在历史分支与 `main`，本分支不依赖旧引擎、不改动 PR #21。完整重构记录与证据见 [TypeScript 重构审计](docs/TS_REBUILD_AUDIT.md)。

![星港 Stage 5 · 全产业链运转](docs/evidence-ts/08-home-stage5.png)

## 交付亮点

- **双端同源**：一套严格 TypeScript 核心 → Web（`dist-web/`）与零插件原生微信小游戏（`dist-wechat/` 同步至 `/tmp/starbase-wechat-export/minigame/`）。
- **纯矢量蓝图美术**：深空蓝黑 `#07111F–#0B1A2E`、琥珀金主按钮、天青遥测、翡翠绿收益。8 型火箭高度 185–265 px、各自造型与尾焰；脐带塔为箭高 1.12×、双摆臂贴合箭体左缘误差 0 px 并在点火前收回；纯垂直发射 `x = padCenterX, rotation = 0`。100% 程序化矢量图标，无缺图 / 外链素材。
- **真实产业链与数值**：制造 → 转运 → 总装 → 制取加注 → 发射 → 回收翻新 → 复用折价，实时瓶颈诊断；设施 3 轨升级与 Lv.1→5→15→30 四阶外观进化。20 节点 4 分支科技真实改写公式，12 位乘员招募 / 升星 / 派驻生效。
- **完整后期**：3 常驻合同槽（D→S 资质、紧急窗口、完成即轮转）、6 模块轨道站（仅此页有蓝图地球弧线）、5 大吨位远征、跨代跃迁（保留科技与专家星级、永久勋章倍率、皮肤）、8 小时/24 小时离线结算与战报、每日签到、阶段宝箱、激励加速。
- **双挑战**：纯深空多层视差、不透明遥测顶栏的手动点火试飞（节流阀、级间分离、整流罩窗口、最大动压应力、S/A/B/C 结算）；一级反推回收（重力 / 推力 / 燃料 / RCS、甲板容差、S/A/B/C 与坠海 / 结构损毁），奖励与翻新库存回流主线。
- **音频触感**：18 秒无缝循环 D 小调太空 BGM + 8 个 SFX，9 个文件合计 555.5 KB；WeChat 双通道与 `wx.vibrateShort` 三级触感、Web 首次手势解锁；设置三开关独立持久化，触感关闭时震动调用严格为 0。
- **双经济模式**：交付默认测试经济 ×10 / ÷10 并显著标注；一个布尔切回正式长线经济，主动经营 bot 验证全内容约 40.0 小时。

## 立即运行

```bash
cd starbase-ts
npm install
npm run dev:web          # http://127.0.0.1:5173/?wechatSim=1 （模拟 iPhone 15 灵动岛 + 微信胶囊）
npm run check            # typecheck + 71 tests + 双端构建 + 微信包 42 项审计
npm run e2e:visual       # 390×844@3x 真实坐标点击 73 项断言 + 32 张 1170×2532 截图
```

微信产物：`starbase-ts/dist-wechat/`，共 12 个文件（`game.js`、`game.json`、`project.config.json`、9 个 WAV），**893,664 bytes / 872.7 KB**；AppID `wxd0a7f1598f38eeaf` 锁定，`compileType: game`，竖屏零插件零分包。产物经 `wx.*` 沙箱加载并运行帧循环，零 DOM / HTTP / 第三方引用。可用微信开发者工具直接导入 `starbase-ts/dist-wechat/` 预览。

## 已验证结果（2026-12-23）

| 项目 | 结果 |
|---|---|
| TypeScript strict | 0 错误 |
| Vitest | 7 文件 / 71 tests 全部通过（含 3 种子 30–90h 蒙特卡洛、21 项几何单测） |
| Playwright 真点击 E2E | 73 / 73 checks、32 张截图、0 console.error / 0 runtime error |
| 视觉返工 | 2 轮截图审查 → 缺陷清单 → 修复 → 重拍；终轮 OCR 全 32 张无 `¥¥`、无省略号截断；P0=0 / P1=0 |
| 微信包合规审计 | 42 / 42 checks，总包 872.7 KB ≤ 3 MB，BGM 387.6 KB ≤ 450 KB，音频总 555.5 KB ≤ 650 KB |
| 正常经济曲线 | Stage 4 = 41.1 min；T3 = 4.15 h；T4 = 5.37 h；核心舱 = 5.23 h；全内容 = 40.02 h（3 种子 39.8–40.3 h） |

## 文档入口

- [starbase-ts/README.md](starbase-ts/README.md)：新工程目录、脚本、平台契约与经济模式。
- [docs/TS_REBUILD_AUDIT.md](docs/TS_REBUILD_AUDIT.md)：Pass 1–7 实施记录、经济曲线、两轮视觉缺陷闭环、42 项审计与 28 条硬性验收矩阵、截图索引。
- [docs/evidence-ts/](docs/evidence-ts/)：32 张 1170×2532 实机截图与 [`e2e-report.json`](docs/evidence-ts/e2e-report.json)。
- [docs/handoff.md](docs/handoff.md)：旧工程接入说明（历史资料）。

## 许可证

原仓库尚未声明开源许可证；以仓库所有者后续决定为准。
