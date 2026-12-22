# 《星港轨道计划 / Project STARBASE》纯 TypeScript + 原生 Canvas 2D 重构

本目录是独立于旧引擎工程的全新实现：同一套 TypeScript 核心同时构建为 Web 实时自测版与零插件原生微信小游戏。

## 快速开始

```bash
cd starbase-ts
npm install
npm test                 # Vitest：引擎、存档、几何、长线经济与蒙特卡洛
npm run dev:web          # 构建 Web 并启动本地预览 http://127.0.0.1:5173/?wechatSim=1
npm run build:web        # 输出 dist-web/
npm run build:wechat     # 输出 dist-wechat/ 并同步 /tmp/starbase-wechat-export/minigame/
npm run audit:wechat     # 微信包静态合规 + 沙箱启动审计
npm run e2e:visual       # Playwright 真实坐标点击全流程 + 截图 + 像素/布局审计
```

## 目录

- `src/config/`：数值与内容配置（主题、经济开关、7 设施、8 火箭、20 科技、12 乘员、6 空间站舱段、5 远征、合同池）。
- `src/core/`：零 DOM / 零平台 API 的纯逻辑引擎（`GameSimulation`、公式、存档迁移与坏档保护）。
- `src/platform/`：`IPlatform` 双端抽象；`WebPlatform` 使用 DOM/WebAudio，`WeChatPlatform` 使用 `wx.*`，分别由独立入口引用以保证 Tree-Shaking 隔离。
- `src/render/`：原生 Canvas 2D 工程蓝图渲染器、矢量蓝图图标库、星港主场景、轨道站场景。
- `src/ui/`：自研 Canvas UI 框架与 5 大页签、弹窗、引导。
- `src/challenge/`：手动点火试飞与一级箭体精准回收。
- `src/audio/`：运行期音频管理；`scripts/generate-audio.mjs` 在构建前合成 BGM 与 8 种 SFX。
- `scripts/`：Web/微信构建、音频合成、微信合规审计、Playwright 视觉验收。

## 经济模式

`src/config/economy.ts` 的 `TESTING_ECONOMY.enabled` 是唯一总开关。QA 交付默认 `true`（收入 ×10 / 成本 ÷10），首页角落会明确标注 `测试经济 ×10 / ÷10`；正式提审前仅需改为 `false` 即切换为经过 60 小时蒙特卡洛验证的正式长线曲线。
