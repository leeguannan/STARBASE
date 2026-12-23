# STARBASE 架构师接入说明

> **路线 A 已交付（2026-12-23）**：纯 TypeScript + 原生 Canvas 2D 重构位于 `starbase-ts/`，分支 `feat/ts-canvas-minigame`，PR [#22](https://github.com/leeguannan/STARBASE/pull/22)。请优先阅读[致架构师交付报告](ARCHITECT_REPORT_TS.md)与[重构审计](TS_REBUILD_AUDIT.md)。32 张最终截图已提交在 [`docs/evidence-ts/`](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts)。**以下内容为旧占位工程的历史接入说明，不代表路线 A 新分支。**

本文档说明初始化完成后仓库里**已经有什么、从哪里接入、边界在哪里**，方便架构方案直接落到现有工程上。当前代码只包含工程壳与占位场景，不包含任何正式玩法实现。

## 1. 现状一句话

`pnpm check` 全绿；仓库根可直接作为微信小游戏工程导入开发者工具；运行时只有「主循环 + DPR 适配 + 生命周期 + 占位启动画面」。技术栈为 TypeScript + esbuild + pnpm，渲染为微信小游戏原生 Canvas 2D，无游戏引擎绑定。

## 2. 启动链路

```text
game.js（小游戏根入口，CommonJS）
  └─ require('./dist/main.js')          由 scripts/build.mjs 从 src/main.ts 打包而来
       └─ src/main.ts
            ├─ new Game(new BootScene())  创建主画布、计算视口、应用缩放
            └─ game.start()               注册 wx 监听并预约第一帧
                 └─ requestAnimationFrame 循环
                      ├─ scene.update({ deltaSeconds, elapsedSeconds })
                      └─ scene.render(ctx, viewport)
```

`src/main.ts` 只做组装与启动；替换或扩展正式内容时从这里改挂载即可。

## 3. 已提供的运行时能力

### `Game`（`src/core/Game.ts`）

- 构造函数：`new Game(scene: Scene)`。首次调用 `wx.createCanvas()` 取得屏幕主画布，取 `2d` 上下文；创建时立即应用一次视口。
- `start(): void`：幂等；注册 `wx.onWindowResize`、`wx.onHide`、`wx.onShow`，预约首帧。
- `stop(): void`：幂等；取消待执行帧并注销监听，可再次 `start()`。
- 帧循环：每帧计算 `deltaMs = clampFrameDelta(rawDelta, GAME_CONFIG.maxFrameDeltaMs)`，累计 `elapsedMs` 后调用 `scene.update` 与 `scene.render`，再预约下一帧。首帧 `deltaMs = 0`。
- 视口变化：重新读取 `wx.getWindowInfo()`，更新 `canvas.width/height` 并 `setTransform(scaleX, 0, 0, scaleY, 0, 0)`；未暂停时立即重绘。
- 前后台：`onHide` 暂停并取消帧回调；`onShow` 重置计时基准、重新适配视口后恢复调度。后台时间不计入 `elapsedSeconds`，恢复首帧 `deltaMs = 0`。
- 渲染保护：每次 `scene.render` 外层成对 `ctx.save()` / `ctx.restore()`，并在绘制前重新应用视口变换。

### `Scene` 与 `Frame`（`src/core/scene.ts`）

```ts
export interface Frame {
  readonly deltaSeconds: number;
  readonly elapsedSeconds: number;
}

export interface Scene {
  update(frame: Frame): void;
  render(context: RenderContext, viewport: Viewport): void;
}
```

新场景实现该接口即可接入。若架构需要多场景管理、ECS、固定时间步、资源加载器、音频或网络层，可在 `src/core/` 或新目录中设计，并把 `Game` 的场景字段泛化为对应的运行时抽象；现有生命周期与视口适配逻辑可以直接保留。

### 纯函数模块

- `resolveViewport(windowWidth, windowHeight, devicePixelRatio, maxPixelRatio = 2): Viewport`（`src/core/viewport.ts`）
  - 逻辑尺寸取整且不小于 1；像素比收敛到 `[1, maxPixelRatio]`，非法值按 `1`；物理尺寸取整后反推 `scaleX/scaleY`。
  - 返回 `{ width, height, pixelRatio, backingWidth, backingHeight, scaleX, scaleY }`。
- `clampFrameDelta(deltaMs, maxDeltaMs = 100): number`（`src/core/time.ts`）
  - 非有限值与负数返回 `0`；超过上限截断到上限；非法上限返回 `0`。

这两个模块与宿主 API 解耦，已有单元测试覆盖，修改时请同步更新 `tests/`。

### `RenderContext`（`src/core/render-context.ts`）

`minigame-api-typings` 中 `Canvas.getContext()` 返回 `any`，因此工程维护了一份**最小结构化类型**，目前声明了渐变、矩形、路径、圆弧、描边/填充、文字绘制与 `measureText` 等占位场景用到的能力。正式渲染需要更多 Canvas 2D 能力（如 `drawImage`、`clip`、`shadow*`、`globalCompositeOperation`、`setLineDash` 等）时在此扩展，`src/` 内即可获得类型检查。

### 占位场景 `BootScene`（`src/scenes/BootScene.ts`）

仅用于验证运行链路：深色渐变背景、径向光晕、确定性随机星空（mulberry32，种子 `0x53544152`）、两条旋转轨道弧与卫星、`STARBASE` 标题与中文副标题、底部版本号。所有布局按逻辑视口相对计算，支持横竖屏与窗口变化重建星点。**正式开发内容到位后可直接移除或替换。**

## 4. 架构内容可选落位

以下只是目录约定参考，最终以架构师方案为准；确定后请同步更新 `README.md` 与本文件。

| 内容                                      | 可选位置                              | 备注                                                                    |
| ----------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------- |
| 玩法场景、UI 场景、过场                   | `src/scenes/`                         | 实现 `Scene`，在 `src/main.ts` 挂载                                     |
| 实体 / 组件 / 系统                        | `src/entities/`、`src/systems/` 等    | 由架构方案决定划分                                                      |
| 数值、关卡、配置表                        | `src/data/` 或 `src/config/`          | 与 `src/config.ts` 的工程级配置区分                                     |
| 平台 API 封装（存储、音频、震动、分享等） | `src/platform/`                       | 统一收敛 `wx.*` 调用，便于降级与测试                                    |
| 资源（图片、图集、音频、字体）            | 可选用 `assets/` 按类型或场景分包     | 如新增目录且不参与上传，请同步 `project.config.json#packOptions.ignore` |
| 工具脚本                                  | `scripts/`                            | 仅 Node 环境使用，不进入运行时包                                        |
| 单元/集成测试                             | `tests/` 或与源码同目录的 `*.test.ts` | `pnpm test` 当前匹配 `tests/**/*.test.ts`，同目录方案需同步脚本         |

## 5. 运行时边界（写代码前请知悉）

1. **只有小游戏运行时全局**：`src/` 的 `tsconfig.json` 仅加载 `minigame-api-typings`，只含小游戏运行时类型，不含 Node 类型与 DOM 类型；`process`、`fs`、`Buffer`、`window`、`document` 等均不可用。`@types/node` 只用于 `tests/` 与 `scripts/`。
2. **打包为 CommonJS 单文件**：esbuild 输出 `dist/main.js`（`format: 'cjs'`、`target: 'es2018'`、`sourcemap: true`），不输出 ESM；源码内部使用 ESM 写法与 `.ts` 显式扩展名，由打包器解析。
3. **不要依赖 npm 运行时包直接存在于小游戏侧**：如引入运行时依赖，由 esbuild 打进 `dist/main.js`，或由架构师明确决定是否启用小游戏 npm 构建；注意主包体积预算。
4. **入口与配置**：`game.js` 只 require 构建产物；`game.json` 当前为竖屏、隐藏状态栏、四类网络超时 `10000ms`。横竖屏、分包、开放数据域、`workers` 等属于架构决策，确定后再改。
5. **AppID**：`project.config.json#appid` 为 `touristappid` 占位。正式小游戏 AppID 由项目负责人在注册后替换；不要复用其他项目的 AppID。
6. **构建产物不入库**：`dist/` 已忽略。新克隆或 CI 环境必须先 `pnpm build`；开发者工具中改了源码后需重新 `pnpm build` 或保持 `pnpm dev` 运行。
7. **上传排除规则**：`project.config.json#packOptions.ignore` 排除了源码、测试、脚本、文档、依赖与工程配置。新增顶层目录时确认它是运行时资源还是工程文件，并相应维护忽略列表。
8. **工程级常量**：`src/config.ts` 中 `GAME_CONFIG` 目前包含 `name`、`version`（`0.1.0`）、`maxPixelRatio`（`2`）、`maxFrameDeltaMs`（`100`）。`version` 与 `package.json` 版本需同步维护；玩法数值不要放进这里。

## 6. 验证与测试接入

- `pnpm typecheck`：`tsconfig.json`（仅 `src/`）与 `tsconfig.test.json`（`src/` + `tests/`）两套严格类型检查。
- `pnpm lint` / `pnpm format:check`：ESLint 9 flat config 与 Prettier 3；`game.js` 作为宿主 CommonJS 入口单独放行 `require`。
- `pnpm test`：Node 24 原生执行 TypeScript（仅 erasable syntax），`node --test "tests/**/*.test.ts"`。测试内导入源码请保留 `.ts` 扩展名。
- `pnpm build`：先清空 `dist/` 再打包，输出 `dist/main.js` 与 `dist/main.js.map`。
- `pnpm smoke`：在 `node:vm` 中提供最小 `wx`、Canvas 2D 录制上下文与手动帧调度，直接执行 `dist/main.js`，验证：
  - 启动创建画布并按 DPR 上限设置物理尺寸（390×844@3x → 780×1688，缩放 `2x`）；
  - 首帧绘制标题、中文副标题、版本号、渐变与轨道；后续帧轨道随累计时间推进；
  - `onWindowResize` 后画布变为 844×390@2x → 1688×780 并立即重绘；
  - `onHide` 清除帧回调且重复调用无副作用；`onShow` 恢复单帧调度、重复调用仍保持单帧循环、恢复首帧不补算时间。
- `pnpm check`：以上全部按顺序执行，是提交前与 CI 的统一门禁。

### 尚未覆盖

- 未在微信开发者工具中做过自动化编译（本机开发者工具 CLI 服务端口处于关闭状态），也未做过真机预览与性能采集。
- 首次导入开发者工具后，可逐项确认：首屏渲染正确、旋转/分屏时无拉伸、切后台再回来动画连续、控制台无报错。

## 7. 分支与提交

- `main` 为可发布主干；功能分支命名为 `feat/<topic>`，修复分支命名为 `fix/<topic>`。
- 提交信息遵循 Conventional Commits，例如 `feat(boot): replace placeholder with star map scene`、`docs(handoff): record render pipeline decision`。
- 涉及架构、接口、配置或包结构的改动，请同步更新 `README.md`、本文件以及受影响的 `project.config.json` 规则。
