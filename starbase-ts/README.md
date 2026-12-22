# 《星港轨道计划 / Project STARBASE》纯 TypeScript + 原生 Canvas 2D 重构

独立于旧团结工程的完整可玩实现：同一套 TypeScript 核心同时构建为 Web 实时自测版与零插件原生微信小游戏。进度、经济批文、截图证据和验收矩阵见 [TS_REBUILD_AUDIT.md](../docs/TS_REBUILD_AUDIT.md)。

- 分支：`feat/ts-canvas-minigame`；旧实现与 PR #21 保留在历史分支，不受影响。
- 逻辑画布：`1080 × 1920` 竖屏；自动适配 DPR 与 `?wechatSim=1` 的 iPhone 15 灵动岛 / 微信胶囊安全区。
- 运行时零第三方依赖、零位图 / 远程资源、零 CDN、零分包；全部图标、火箭、设施与场景由 Canvas 2D 程序化绘制。

## 快速开始

```bash
cd starbase-ts
npm install
npm run check              # tsc + 71 项单测 + Web/微信构建 + 42 项微信包审计

npm run dev:web            # 构建并启动 http://127.0.0.1:5173/
                           # 压测微信安全区：http://127.0.0.1:5173/?wechatSim=1
npm run e2e:visual         # 390×844@3x 真实坐标点击 73 项断言 + 32 张证据截图
npm run build:web:prod     # 压缩版 Web 产物
npm run build:wechat       # 生成 dist-wechat/ 并同步 /tmp/starbase-wechat-export/minigame/
npm run audit:wechat       # 微信产物合规 / 零 DOM / 零网络 / wx 沙箱实跑
npm run audio              # 重建期合成 BGM 与 8 个 SFX（已随仓库提交成品）
```

`npm run e2e:visual` 需要本机 Chromium：默认查找 Playwright 缓存，也可用 `STARBASE_CHROMIUM` 指定可执行文件。它会自行启动本地静态服务器，不依赖常驻 dev server。

## 工程结构

- `src/config/`：`economy.ts` 唯一测试经济开关与历史曲线参数；7 座设施 × 3 升级轨、8 型火箭 × 3 子系统、20 节点 / 4 分支科技树、12 位专家 × 4 类、6 个空间站舱段、5 大远征、D–S 合同池、主题配色。
- `src/core/`：零 DOM / 零平台 API 的纯逻辑引擎。`GameSimulation.ts` 推进产业链、整备、点火、回收翻新、合同、科技、乘员、空间站、远征、补给与跨代；`formulas.ts` 为纯派生公式；`save.ts` 负责 FNV-1a 校验、字段清洗、旧档迁移与坏档恢复。
- `src/render/`：`CanvasKit.ts` 绘图基元与文字测量；`RocketArt.ts` 8 型独立火箭蓝图；`sceneModel.ts` 主场景布局 / 发射轨道纯函数；`SceneRenderer.ts` 星港场景、4 阶设施进化与实时工业动画。
- `src/ui/`：`App.ts` 主循环、输入、存档、事件到音效 / 触感 / Toast 的分发；`UIKit.ts` 居中 / 图标 / 卡片 / 按钮 / 命中；`Icons.ts` 全矢量图标；`Chrome.ts` 顶栏、五页签、设置 / 离线 / 跃迁 / 关于弹窗、胶囊避让；`HomeScreen.ts`、`HangarScreen.ts`、`MissionsScreen.ts`、`OrbitScreen.ts`、`SuppliesScreen.ts`。
- `src/challenges/Challenges.ts`：纯函数手动试飞与一级精准回收动力学、`ChallengeState` 快照、`ChallengeManager` 渲染和输入。
- `src/platform/`：`IPlatform` 双端契约；`WebPlatform.ts` 负责 DOM / WebAudio；`WeChatPlatform.ts` 负责 `wx.createCanvas` / `wx.createInnerAudioContext` / `wx.vibrateShort` / 存储 / 生命周期。两个入口分别打包，微信产物静态扫描零 DOM 引用。
- `src/assets/audio/`：9 个构建期离线合成的 WAV 成品。
- `scripts/`：Web / 微信构建、静态服务器、音频合成、微信包审计、Playwright E2E。
- `tests/`：逻辑、存档、经济 bot（正常经济与多种子蒙特卡洛）、场景几何、挑战动力学、Canvas UI 排版回归护栏。

## 经济模式

`src/config/economy.ts` 的 `TESTING_ECONOMY.enabled` 是唯一总开关。交付默认 `true`：收入 ×10 / 成本 ÷10，首页与补给页均有测试经济标识，方便 QA 与评审快速走完后期。改成 `false`（或选用 `NORMAL_ECONOMY`）即切换为正式长线经济，首页不再显示测试标记。

正式经济由主动经营 bot（每 2 秒决策、5 秒结算步长）与 3 个确定性种子验证：

| 里程碑 | 正式经济耗时 |
|---|---|
| Stage 4 低温推进剂农场 & 脐带塔 | 41.1 min |
| 解锁 T3 猎鹰复用级 | 4.15 h |
| 解锁 T4 泰坦重型 | 5.37 h |
| 空间站核心节点舱 | 5.23 h |
| Stage 6 双工位 + 深空测控阵 | 13.31 h |
| 空间站 6 舱全部建成 | 28.50 h |
| 20 节点科技全部研发 | 27.61 h |
| T8 方舟深空母舰 / 木卫二深空站（全内容） | 40.02 h |

测试经济下全内容约 22 分钟走完。完整曲线与断言见 [审计文档](../docs/TS_REBUILD_AUDIT.md)。

## 当前验证快照

| 门禁 | 结果 |
|---|---|
| `tsc --noEmit` | 通过，0 错误 |
| `vitest run` | 7 个测试文件 / 71 tests 全通过 |
| Playwright E2E | 73 / 73 checks 通过，32 张 1170×2532 PNG，0 console.error / 0 pageerror / 0 HTTP ≥ 400 |
| 微信包审计 | 42 / 42 checks 通过；总包 893,664 bytes（872.7 KB）；零 DOM / HTTP / 第三方依赖 |
| 视觉返工 | 两轮逐图审查 + 修复 + 重拍；终轮 OCR 32 张截图无 `¥¥`、无省略号截断；P0=0 / P1=0 |

## 说明

- 运行期完全离线：BGM 和音效是本地文件，`IPlatform.createAudio()` 管理 BGM 循环与 SFX 池；Web 首次手势后解锁，微信在 `onHide` / `onShow` 暂停与恢复。
- 设置持久化于 `project_starbase_settings_v1`；存档键为 `project_starbase_save_v2`，存档版本 `SAVE_VERSION = 2`，支持旧结构迁移与损坏回退。
- 本项目已通过 `wx.*` 沙箱与产物体检；微信开发者工具真机预览需在具备 AppID 权限的客户端中导入 `dist-wechat/` 后完成。
