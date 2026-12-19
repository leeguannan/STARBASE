# STARBASE

> 项目仓库：[github.com/leeguannan/STARBASE](https://github.com/leeguannan/STARBASE)

STARBASE 是一个正在启动中的**微信小游戏**项目。本仓库当前处于**工程初始化阶段**：版本控制、可运行的小游戏工程壳、TypeScript 构建链、测试与代码规范均已就绪，等待架构师给出正式开发内容后进入玩法与系统实现。

## 项目状态

| 阶段                             | 状态         |
| -------------------------------- | ------------ |
| 仓库与远程关联                   | 已完成       |
| 小游戏工程壳（开发者工具可导入） | 已完成       |
| 构建 / 类型检查 / Lint / 测试    | 已完成       |
| 架构方案与开发内容               | 待架构师提供 |
| 玩法与系统实现                   | 未开始       |
| 真机预览与发布                   | 未开始       |

当前运行时只包含一个可运行的**占位启动画面**（星空、轨道装饰、项目标题），用于验证「入口 → 主循环 → 画布适配 → 渲染」整条链路。它不代表任何玩法、美术或数值决策。

## 技术栈

| 层面     | 选型                                               | 说明                                                                      |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| 运行环境 | 微信小游戏原生运行时                               | 直接使用 `wx.*`、`requestAnimationFrame` 与 Canvas 2D，未绑定任何游戏引擎 |
| 语言     | TypeScript 5.9（`strict`）                         | 源码位于 `src/`，类型声明使用 `minigame-api-typings`                      |
| 打包     | esbuild                                            | 输出 CommonJS 单文件 `dist/main.js` 及 source map，目标 ES2018            |
| 包管理   | pnpm 10                                            | 版本记录在 `package.json#packageManager`                                  |
| 测试     | Node 内置 `node:test`                              | 单元测试直接运行 `.ts`，另有针对构建产物的宿主模拟冒烟测试                |
| 规范     | ESLint 9（flat config）+ Prettier 3 + EditorConfig | `pnpm lint`、`pnpm format:check`                                          |

运行时目前**没有第三方依赖**；后续是否引入引擎、渲染库或工具库由架构方案决定。

## 快速开始

环境要求：Node.js `>= 22.18.0`（本机开发使用 24.x）、pnpm 10。

```bash
# 安装依赖
pnpm install

# 构建运行时分包 → dist/main.js
pnpm build

# 开发时监听源码变更并自动重新打包
pnpm dev

# 一次跑完全部质量门禁：类型检查 → Lint → 格式 → 单测 → 构建 → 冒烟
pnpm check
```

### 用微信开发者工具打开

1. 首次拉取仓库后先执行 `pnpm install && pnpm build`，确保 `dist/main.js` 存在（`dist/` 是构建产物，不纳入版本控制）。
2. 打开**微信开发者工具** →「导入项目」→ 项目类型选择**小游戏**。
3. 目录选择**仓库根目录**（本仓库根目录即小游戏工程根，`miniprogramRoot` 为 `./`）。
4. AppID 保持 `touristappid`（游客/测试占位）即可在本地打开；正式真机预览与发布前，将 `project.config.json` 中的 `appid` 替换为 STARBASE 自己的小游戏 AppID。
5. 点击「编译」。首屏应显示深色星空、轨道装饰与 `STARBASE` 标题，底部显示版本号 `V0.1.0 · AWAITING MISSION BRIEF`。

> 导入后微信开发者工具会生成个人本地配置 `project.private.config.json`，该文件已被 `.gitignore` 忽略，不要提交。
> 调试基础库默认版本为 `3.5.5`（见 `project.config.json#libVersion`），可随架构方案需要调整。

## 目录结构

```text
STARBASE/
├── game.js                    # 小游戏启动入口：require('./dist/main.js')
├── game.json                  # 小游戏运行时配置（竖屏、隐藏状态栏、网络超时）
├── project.config.json        # 微信开发者工具工程配置与打包忽略规则
├── package.json               # 脚本与开发依赖
├── tsconfig.json              # 运行时源码类型检查（仅小游戏类型，不暴露 Node 类型）
├── tsconfig.test.json         # 测试类型检查（额外引入 Node 类型）
├── eslint.config.js           # ESLint flat config
├── .editorconfig / .prettierrc.json / .prettierignore / .gitignore / .gitattributes
├── src/
│   ├── main.ts                # 组装并启动游戏
│   ├── config.ts              # 工程级静态配置（名称、版本、DPR 上限、帧间隔上限）
│   ├── core/
│   │   ├── Game.ts            # 主画布、主循环、DPR 适配、前后台生命周期
│   │   ├── scene.ts           # Scene / Frame 接口
│   │   ├── viewport.ts        # 逻辑像素 → 物理像素换算（纯函数）
│   │   ├── time.ts            # 帧间隔收敛（纯函数）
│   │   └── render-context.ts  # Canvas 2D 最小结构化类型
│   └── scenes/
│       └── BootScene.ts       # 初始化占位场景，可由正式场景替换
├── tests/
│   ├── viewport.test.ts       # 画布适配单元测试
│   └── time.test.ts           # 帧间隔单元测试
├── scripts/
│   ├── build.mjs              # esbuild 构建 / 监听 / 压缩
│   └── smoke.mjs              # 在 Node 中模拟小游戏宿主执行构建产物
├── docs/
│   ├── README.md              # 文档索引
│   └── handoff.md             # 架构师接入说明：入口、扩展点、边界与验证
├── .github/workflows/ci.yml   # GitHub Actions：push / PR 自动运行 pnpm check
└── dist/                      # 构建产物（git 忽略，由 pnpm build 生成）
```

## 常用脚本

| 命令                                | 作用                                                       |
| ----------------------------------- | ---------------------------------------------------------- |
| `pnpm dev`                          | esbuild watch 模式，增量重建 `dist/main.js`                |
| `pnpm build`                        | 清空 `dist/` 并生成未压缩产物与 source map                 |
| `pnpm build:prod`                   | 生成压缩后的发布候选产物                                   |
| `pnpm typecheck`                    | 分别检查运行时源码与测试代码                               |
| `pnpm lint`                         | ESLint 全仓库检查                                          |
| `pnpm format` / `pnpm format:check` | Prettier 写入 / 校验格式                                   |
| `pnpm test`                         | 运行 `tests/**/*.test.ts` 单元测试                         |
| `pnpm smoke`                        | 用模拟宿主执行 `dist/main.js`（需先 `pnpm build`）         |
| `pnpm check`                        | 依次执行 typecheck、lint、format:check、test、build、smoke |

## 当前运行时说明

- **入口链路**：`game.js` → `require('./dist/main.js')` → `src/main.ts` 创建 `Game` 并挂载 `BootScene`。
- **主循环**：`Game` 通过 `requestAnimationFrame` 驱动 `Scene.update(frame)` 与 `Scene.render(ctx, viewport)`；`deltaSeconds` 与 `elapsedSeconds` 均为秒。
- **帧间隔保护**：单帧最大推进 `100ms`，首帧、切回前台或卡顿后的异常间隔均按上限收敛，避免时间瞬移；负数与非有限值按 `0` 处理。
- **画布适配**：绘制统一使用逻辑像素坐标；`Game` 按 `wx.getWindowInfo()` 的窗口尺寸与 `pixelRatio`（上限 `2`）设置主画布物理尺寸，并用 `setTransform` 缩放到逻辑坐标系。窗口尺寸变化时自动重算并重绘。
- **前后台**：`wx.onHide` 时暂停循环并取消待执行帧；`wx.onShow` 时重置计时基准、重新适配视口并恢复单帧调度，不补算后台时间。
- **打包边界**：`project.config.json#packOptions.ignore` 已排除 `node_modules`、`src`、`tests`、`scripts`、`docs`、`.github` 以及工程配置文件；上传包仅包含入口、运行时配置与 `dist/` 构建产物。新增非运行时目录时请同步维护该列表。

更详细的扩展点与接入约定见 [docs/handoff.md](docs/handoff.md)。

## 开发约定

- **分支模型**：`main` 为主干，保持可构建、可运行；新功能与修复通过短生命周期分支开发（如 `feat/<topic>`、`fix/<topic>`），验证后合入。
- **提交信息**：遵循 [Conventional Commits](https://www.conventionalcommits.org/)：`<type>(<scope>): <subject>`，常用类型 `feat`、`fix`、`docs`、`refactor`、`test`、`chore`、`build`、`ci`。
- **文本格式**：UTF-8、LF 换行；缩进与行宽由 `.editorconfig` 与 Prettier 约束。
- **敏感信息**：密钥、令牌、个人本地配置一律不入库；需要配置模板时以 `.env.example` 提供。
- **运行时纯度**：`src/` 只使用 ES2020 标准库与微信小游戏运行时 API，不引入 Node.js 内置模块或浏览器 DOM 依赖；工具与脚本放在 `scripts/` 与 `tests/`。
- **文档同步**：涉及架构、接口、配置或使用方式的改动，须在同一提交中更新对应文档。
- **验证门禁**：提交前运行 `pnpm check`；CI 会在每次 push 与 PR 时执行同一命令。

## 验证状态与边界

| 检查项                            | 结果   | 说明                                                                                                       |
| --------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                  | 通过   | 运行时与测试两套 tsconfig                                                                                  |
| `pnpm lint` / `pnpm format:check` | 通过   | ESLint 9 + Prettier 3                                                                                      |
| `pnpm test`                       | 通过   | 9 条单元测试，覆盖视口换算与帧间隔收敛                                                                     |
| `pnpm build`                      | 通过   | 生成 `dist/main.js` 与 source map                                                                          |
| `pnpm smoke`                      | 通过   | 在 Node 模拟宿主中验证启动、首帧/多帧渲染、DPR 收敛、横竖屏切换、前后台切换                                |
| 微信开发者工具真机编译、真机预览  | 未执行 | 需在开发者工具中导入并由真机扫码验证                                                                       |
| GitHub Actions                    | 通过   | `main` 每次 push 与 PR 自动运行 `pnpm check`，见 [Actions](https://github.com/leeguannan/STARBASE/actions) |

`pnpm smoke` 用于验证构建产物在约定的宿主 API 契约下行为正确；微信开发者工具与真机上的实际渲染验证仍需在导入后单独完成。

## 许可证

尚未指定，待项目负责人确认后补充。
