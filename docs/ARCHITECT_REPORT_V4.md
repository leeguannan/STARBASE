# STARBASE V4.0 — 星港轨道计划 · 游戏化重塑架构报告

- 分支：`feat/ts-canvas-minigame`（基线 `6f99b9d`）
- 范围：`starbase-ts/`（Web + 微信小游戏双端，纯 Canvas 2D，零 DOM 依赖）
- 证据目录：[docs/evidence-ts-v4/](evidence-ts-v4/)（40 张真实无头浏览器截图，390×844 @2x 为主，360×640 窄屏 7 张）

---

## 1. 七个痛点的解决方式

| # | 痛点 | V4.0 解法 | 主要代码 |
|---|------|-----------|----------|
| 1 | 主屏被标题/双语/说明卡淹没，看不到"星港" | 顶栏压到安全区下 ≤96px：仅 3 个资源胶囊（资金带 `+/分` 速率）+ 齿轮；全幅蓝图星港场景占屏 72–78%，左上角只留 1 个天气/协议/风险配置微章 + 事件 `!` 徽章；底部导航上方操作条 112px：主按钮（建造/发射）+ 两个图标入口（试飞/回收，解锁后出现）。所有大标题、双语副标、规则句全部移除 | [Chrome.ts](../starbase-ts/src/ui/Chrome.ts)、[HomeScreen.ts](../starbase-ts/src/ui/HomeScreen.ts)、[SceneRenderer.ts](../starbase-ts/src/render/SceneRenderer.ts) |
| 2 | 新手引导遮挡首屏、步骤条繁琐 | `renderTutorial` / 遮罩 / 步骤条 / 教程弹窗整体删除；新档构造时 `firstLaunchPending=true`，`GameSimulation.primeFirstRocket()` 把 T1 预置 1 号台并加满燃料/整备到位，点一下主按钮 1.6s 点火升空、结算飘字 +¥ 入账，首飞后自动点亮下一座虚线蓝图；首飞完成即恢复自动发射 | [App.ts](../starbase-ts/src/ui/App.ts)、[GameSimulation.ts](../starbase-ts/src/core/GameSimulation.ts) |
| 3 | 小游戏操作复杂、缺乏手感 | 整体重写 [Challenges.ts](../starbase-ts/src/challenges/Challenges.ts)：**一指抛级**（0.6s 直接点火，燃料能量环收缩，白/青→绿→窄金黄，任意处轻点抛级，PERFECT ×2.0 / GREAT ×1.5，40ms hit-stop + 青金激波 + 脱落级翻滚 + 下一级点火，超时/太早 RUD 烟花解体给保底科研）与**一指反推着陆**（按住=反推减速、蓝白马赫环尾焰、竖条判定红/绿速度、左右滑动栅格舵对准、松开熄火省燃料、近海自动展腿、S 级回收+喷泉金币、撞毁火球+黑匣子）。HUD 仅高度+倍率+退出；首次提示 1.5s 后自动隐去 | [Challenges.ts](../starbase-ts/src/challenges/Challenges.ts)、[tests/challenges-v4.test.ts](../starbase-ts/tests/challenges-v4.test.ts) |
| 4 | 任意点击都震一下 | 删除 `invokeHit` 全局 `haptic('light')`；新增 [feedback.ts](../starbase-ts/src/ui/feedback.ts)：`HAPTIC_CUES` 仅 4 类白名单（点火离架 light、建造/解锁新火箭/重大高度里程碑 medium、精准抛级/安全着陆 medium、发射失利或 RUD heavy），`canFireHaptic` 施加 220ms 冷却；切页签/弹窗/抽屉/设置项/普通升级/切批量/无效点击 0 震动；关闭触感瞬间调用次数为 0 | [feedback.ts](../starbase-ts/src/ui/feedback.ts)、[tests/v4-feedback.test.ts](../starbase-ts/tests/v4-feedback.test.ts) |
| 5 | 8-bit WAV 音质廉价、包体大 | 删除 `generate-audio.mjs` 与全部 WAV，改由 [generate-audio.py](../starbase-ts/scripts/generate-audio.py)（numpy/scipy DSP + ffmpeg libmp3lame）合成 11 条 MP3：64s 立体声 128kbps 无缝循环 BGM + 10 条分层 SFX；双端 `WebPlatform`/`WeChatPlatform` 原生加载 `.mp3`，保留 iOS `obeyMuteSwitch:false` 与音频中断恢复、四槽 SFX 池 | [generate-audio.py](../starbase-ts/scripts/generate-audio.py)、[audit-audio.py](../starbase-ts/scripts/audit-audio.py)、[WebPlatform.ts](../starbase-ts/src/platform/WebPlatform.ts)、[WeChatPlatform.ts](../starbase-ts/src/platform/WeChatPlatform.ts) |
| 6 | 设置面板像说明书、开关不像开关 | 设置弹窗只剩标题「设置」+关闭+3 个开关行（背景音乐/游戏音效/触感震动）；`drawSwitch` 重做现代圆角开关：开=青绿轨道白钮带阴影靠右，关=深蓝灰轨道浅灰钮靠左，状态字 `开启/关闭` 放轨道左侧外缘；设置行点击不触发通用点击音/震，由 `setSetting` 按 `settingFeedback` 策略控制（关→开确认一次，开→关零次） | [Chrome.ts](../starbase-ts/src/ui/Chrome.ts)、[feedback.ts](../starbase-ts/src/ui/feedback.ts) |
| 7 | 子页面句子化、开发术语泄露 | 机库/任务/轨道站/补给全部改为图标+≤6 字短标题+数值胶囊+大按钮；科技树改写为 4 列可视化蓝图节点图（前置连线、已研发/可研究/未解锁三态、点节点看紧凑数值浮条+研究按钮）；开发术语黑名单（`管理中枢 / TS CANVAS / REBUILD / 双端原生 / 严格为 0 / 开发环境 / 模拟回调 / SYSTEM SETTINGS / light / medium / heavy / v3.0 / 21–45 天日常挂机`）写入 [ui-regression.test.ts](../starbase-ts/tests/ui-regression.test.ts) 与微信审计脚本，零命中 | [HangarScreen.ts](../starbase-ts/src/ui/HangarScreen.ts)、[MissionsScreen.ts](../starbase-ts/src/ui/MissionsScreen.ts)、[OrbitScreen.ts](../starbase-ts/src/ui/OrbitScreen.ts)、[SuppliesScreen.ts](../starbase-ts/src/ui/SuppliesScreen.ts)、[Widgets.ts](../starbase-ts/src/ui/Widgets.ts) |

---

## 2. 主屏：全幅蓝图星港与场景直点

- **布局**：`TOP_H=96`、`TAB_H=124`、`ACTION_H=112`；`SceneRenderer.layout()` 依据 `groundY = actionTop - 14` 动态求 `k`（0.66–1.12），地面基线随屏高伸缩，所有建筑/价签/徽章相对基线排布，390×844 与 360×640 均无溢出遮挡。
- **场景直接操作**：`SceneRenderer` 暴露 `scene:pad1 / cryo / transport / factory / vab / asds / pad2_deep` 命中区。点已建建筑 → 底部半屏升级抽屉（图样/等级/3 条轨道按钮 + ×1/×5/×10/MAX 批量）；点虚线蓝图 → 极简建造确认并播放蓝图点亮扫描；点发射台/火箭 → 整备加速 + 能量波纹。
- **动态演出**：四套天气（晴空星轨 / 侧风流线 / 雷暴暗云+闪电 / 黄金窗口金色光束）按 `weatherAt(gameTimeSec)` 180s 周期轮转；工业流水线动画包含机械臂、转运车、液氧白雾、摆臂、长尾焰升空冲出天际、一级分离回落回收船+海面波纹。过程本身不结算；收益在飞行结束时以飘字（+¥ 绿 / 科研 琥珀）体现。
- **建筑头顶徽标**：可升级绿色 `▲ Lv.n`、瓶颈琥珀微光、未建虚线蓝图价签（如 `制造厂 ¥900`、`加注站 ¥18.00K`），够钱脉冲；价签与火箭高度做分层避让（`Math.min(building.y-82, rocketTop-188)`）。
- **场景内极简配置浮层**：`home:config` 打开协议（极速/标准/严苛）· 风险档（0–IV）· 投保三项切换；事件 `!` 徽章打开事件选项面板。

## 3. 新档首飞与渐进显露

- `App` 构造：`loaded.status === 'empty'` 时 `firstLaunchPending = true`，随后调用 `sim.primeFirstRocket()`（`pad1`：T1 / `fuelLoaded = fuelNeeded` / `prepProgress = 1` / `holdSec = IGNITION_HOLD_SEC(1.6)`）。
- 点 `home:primary` → `sim.requestLaunch('pad1')` → 1.6s 后 `firePad` → `launch` 事件（light 震动 + `sfx_ignition`）→ `firstLaunchPending` 消费并恢复 `autoLaunch = true`；飞行结算后现金入账并 `toast` 极短短语。
- `tabLocks()` 渐进显露：任务页首次发射后解锁；轨道站需总装楼或 ≥4 次发射；回收小游戏入口仅在 ASDS 建成后出现；机库/科技按前置自动点亮。
- 存档：`App.saveNow()` 写入 `lastSavedAt`；离线结算 `applyLoadOffline(nowMs)` 在构造/`onShow` 触发，`pendingOfflineReport` 存在时自动弹离线战报（自动发射次数、现金/科研/声誉、双倍领取）。

## 4. 小游戏物理与判定

**模拟发射（一指抛级）**
- 火箭按 tier 决定世代数：T1–T2 两级、T3–T5 三级、T6–T8 四级；每级窗口时长 `lerp(1.9s, 1.45s, i/(n-1))`。
- 燃料环归零前判定：`ring ∈ [0.42, 0.54]` → PERFECT ×2.0；`ring ∈ [0.34, 0.62]` → GREAT ×1.5；`>0.62` 太早 RUD，`<0.34` 偏晚 RUD；超时（`stageTime ≥ stageDuration`）同样 RUD。
- 表现：点火倒计时 0.6s → 上穿大气（大气色带随高度衰减）→ 燃料环收缩/命中 40ms hit-stop+闪白 → 激波环扩散 → 脱落级翻滚飞出 → 结算卡（S 全 PERFECT / A 过半 / B 其余）。RUD 有 0.7–0.85s `resultDelay` 爆炸特写停留（持续火球核心 + 浓烟团 + 火舌 + 64 火花带拖尾），随后揭晓结果卡，并按 `applyFlightResult` 发放保底科研。
- 奖励：乘 `(1 + crewBonus('challengeReward')) * incomeMult * medalBonus`，记录最高高度与评级；S/A 进入 `management.challengeClears`。

**模拟回收（一指反推着陆）**
- 起始 2400m / −95m/s；重力 −14；按住反推净加速度 +48m/s²、推进剂 0.10/s；侧风 0.18/s，栅格舵横移；松开熄火；`offset ≤ 160m` 有效；着陆分级：S（速度 ≤6 且 |偏移| ≤22）、A（≤10 / ≤40）、B（≤14 / ≤60），否则 F。
- 表现：海面起伏驳船 + 绿色激光靶心 + 紧贴箭体的红/黄/绿垂直速度条 + 推进剂弧条；反推时蓝白马赫环尾焰与微震；近海自动放腿；成功时慢动作定格 + 「S 级回收！」+ 金币喷泉 + `applyLandingResult` 发放奖励并使 `pipeline.refurbStock += 1`；失败火球 + 黑匣子科研。

## 5. 音频与包体数据

**规格**：44.1kHz MP3；BGM 立体声 128kbps 周期折叠无缝循环（首尾 RMS 差 0.77dB、样本跳变 ≤0.02），SFX 单声道 96–128kbps，峰值全部 ≤ −0.5 dBFS。

| 文件 | 时长 | 大小 | 峰值 dBFS | 用途 |
|------|------|------|-----------|------|
| bgm_orbital_dawn.mp3 | 64.00s | 1000.8 KB | −7.10 | 失谐低通 Pad 慢呼吸 Dmaj9→Bm9→Gmaj7→A6 + 电钢/玻璃竖琴 + 次低音 + 大厅混响 + 软削波 |
| sfx_click.mp3 | 0.16s | 2.8 KB | −11.99 | 阻尼玻璃轻木微触 |
| sfx_build.mp3 | 1.15s | 16.8 KB | −2.73 | 低频机械落位 + 上升三和弦 |
| sfx_upgrade.mp3 | 0.95s | 13.9 KB | −4.57 | 清透上升双泛音 |
| sfx_cash.mp3 | 0.85s | 12.5 KB | −4.68 | 柔和双频入账 + 尾韵 |
| sfx_ignition.mp3 | 2.40s | 38.4 KB | −3.68 | 多层粉红/棕噪 + 50–100Hz 次低频 + 0.2s 爆燃 |
| sfx_separation.mp3 | 1.25s | 20.4 KB | −3.72 | 气压闷响 + 金属脱扣 + 推力啸声 |
| sfx_landing.mp3 | 2.60s | 41.6 KB | −2.28 | 反推渐弱 + 液压闷响 + 三和弦 |
| sfx_contract.mp3 | 2.40s | 38.4 KB | −4.23 | 成就和弦 |
| sfx_accident.mp3 | 2.60s | 41.6 KB | −1.56 | 低频爆炸 + 碎片衰减（不破音） |
| sfx_error.mp3 | 0.42s | 5.8 KB | −7.44 | 极柔和低频双短顿 |
| **合计** | | **1233.0 KB** | | 预算 500–1300 KB |

**包体**
- 音频：1,262,590 bytes = 1233.0 KB（1.20 MiB），在 500KB–1.3MB 预算内。
- Web：`dist-web/app.js` = 624,048 bytes（未压缩构建，可再 `--minify`）。
- 微信：`npm run build:wechat` → 14 个文件、总计 **1,652,596 bytes（1613.9 KB）**、`game.js` 388,123 bytes；≤2.3MB 上限；同步到 `/tmp/starbase-wechat-export/minigame` 并逐字节校验一致。

## 6. 验证结果

| 检查 | 命令 | 结果 |
|------|------|------|
| TypeScript | `npx tsc --noEmit` | 0 错误 |
| 单元/集成测试 | `npx vitest run` | **11 文件 / 132 用例全绿**，含 21–45 天蒙特卡洛（三 seed 均 day 22–23 打通 T8）、开局离线自动发射结算、震动白名单与 220ms 冷却、关闭触感 0 调用、设置开关反馈策略、两款小游戏物理与判定、开发术语黑名单 |
| 音频质检 | `python3 scripts/audit-audio.py` | **AUDIO AUDIT PASS**（解码、时长、采样率、声道、峰值、首尾无缝、单文件与总包预算） |
| 微信构建 | `npm run build:wechat` | 14 文件 1,652,596 bytes，同步 export 逐字节一致 |
| 微信包体审计 | `node scripts/audit-wechat-build.mjs` | **53/53 PASS**：无 WAV、11 MP3、JS 静态扫描 0 × `document./window./navigator./localStorage/fetch/XHR/WebSocket/http(s)://`、无插件/分包、首帧命中区含 `tab:home/scene:pad1/top:settings/home:primary` 且无 tutorial/guide/coach、BGM/SFX 池 `.mp3`、`wx.vibrateShort` 分级白名单 + 220ms 冷却 + 关闭后 0 次调用、设置行切换无通用点击音、存储写入 `project_starbase_save_v2` 与 `project_starbase_settings_v1` |
| 无头 E2E 证据 | `node scripts/e2e-v4-evidence.mjs`（前置 `npm run build:web`） | **15/15 断言通过，40 张截图**；真实鼠标点击/按住/滑动，覆盖新档首飞、场景直点建造、升级抽屉、设置全开/全关、满建雷暴、五页签、两款小游戏（PERFECT 抛级 → 超时 RUD 保底科研 → 自动飞行员 S 级回收）、360×640 七图、12h 时钟偏移重载后的离线自动发射弹窗与双倍领取 |

## 7. 证据截图索引（docs/evidence-ts-v4/，40 张）

| 编号 | 文件 | 内容 |
|------|------|------|
| 01–02 | `01-fresh-home-tutorial-free.png` / `02-fresh-ignition-liftoff.png` | 新档开局无引导满屏星港；点一下点火升空 |
| 03–04 | `03-scene-tap-build-factory.png` / `04-building-upgrade-drawer.png` | 点虚线蓝图建造航材厂；点已建建筑弹出底部升级抽屉 |
| 05–06 | `05-settings-all-on.png` / `06-settings-all-off.png` | 设置三项全开 / 全关（现代开关+外置状态字） |
| 07 | `07-rich-storm-home.png` | 满建雷暴实景：升级徽章、双小游戏入口、事件微章 |
| 08–10 | `08-hangar-rockets.png` / `09-hangar-facilities.png` / `10-hangar-tech-tree.png` | 精简机库：火箭 / 设施 / 18 节点可视化科技树 |
| 11–14 | `11-missions-contracts.png` / `12-missions-crew.png` / `13-missions-risk-qualification.png` / `14-missions-achievements.png` | 任务：合同 / 乘员 / 风险档与试飞挑战入口 / 成就 |
| 15–17 | `15-orbit-station.png` / `16-orbit-expeditions.png` / `17-orbit-prestige.png` | 轨道站：空间站 / 远征 / 新纪元与涂装 |
| 18–20 | `18-supplies-offline.png` / `19-supplies-daily.png` / `19b-supplies-chests.png` / `20-supplies-boost.png` | 补给：离线 / 签到 / 宝箱 / 加速 |
| 21–24a | `21-mg-flight-ignition.png` / `22-mg-flight-fuel-ring.png` / `23-mg-flight-perfect-separation.png` / `24-mg-flight-rud-or-result.png` / `24a-mg-flight-rud-fireball.png` | 发射小游戏：点火、燃料能量环、PERFECT 抛级、RUD 烟花特写与过载解体结算 |
| 25–29 | `25-mg-landing-hint.png` / `26-mg-landing-retro-burn.png` / `27-mg-landing-final-flare.png` / `28-mg-landing-touchdown.png` / `29-mg-landing-result.png` | 回收小游戏：极简手势提示、高空反推、近海展腿、S 级着陆定格、结算卡 |
| 30–36 | `30-narrow360-fresh-home.png` … `36-narrow360-settings.png` | 360×640 窄屏：新档首屏、满建首页、机库、任务、轨道站、补给、设置 |
| 37–38 | `37-offline-auto-launch-modal.png` / `38-offline-doubled.png` | 下线 12h 重载后的离线收益弹窗（自动发射 430 次）与双倍领取结果 |

> 全部截图由 `scripts/e2e-v4-evidence.mjs` 真实驱动 `window.__STARBASE_DEBUG__.app` 产生，已逐张目检；期间修复的排版缺陷包括：科技树节点与价格胶囊重叠、乘员职业标签压按钮、抽屉打开时 toast 遮挡、轨道站新纪元按钮与涂装标题重叠、签到格金额/科研溢出、回收开局提示与 toast 叠加、发射小游戏中央大字压住燃料环、RUD 火花一帧后过暗。

## 8. 修改文件清单（相对 `6f99b9d`）

- 核心/平台：`src/core/GameSimulation.ts`（`primeFirstRocket`、震动白名单事件、冷却）、`src/core/state.ts`、`src/platform/WebPlatform.ts`、`src/platform/WeChatPlatform.ts`（`.mp3` + 验收探针）、`src/ui/feedback.ts`（新增）、`src/ui/Widgets.ts`（新增）。
- 界面：`src/ui/App.ts`、`Chrome.ts`、`HomeScreen.ts`、`HangarScreen.ts`、`MissionsScreen.ts`、`OrbitScreen.ts`、`SuppliesScreen.ts`、`Icons.ts`、`src/render/SceneRenderer.ts`；删除 `src/ui/ManagementScreen.ts`。
- 小游戏：`src/challenges/Challenges.ts`（整体重写）。
- 音频：删除 `scripts/generate-audio.mjs` 与全部 `.wav`（含 `dist-wechat/audio`）；新增 `scripts/generate-audio.py`、`scripts/audit-audio.py`、11 个 `.mp3`（源与 `dist-wechat/audio`）。
- 脚本/测试：`scripts/audit-wechat-build.mjs`、`scripts/build-wechat.mjs`、`scripts/e2e-v4-evidence.mjs`（新）、`scripts/shot-v4.mjs`、`scripts/shot-rich.mjs`、`package.json`（`audio`/`audit:audio`/`e2e:v4`）；`tests/ui-regression.test.ts`（重写为 V4 回归护栏）、`tests/challenges.test.ts`、`tests/challenges-v4.test.ts`（新，25 用例）、`tests/v4-feedback.test.ts`（新）、`tests/economy.test.ts`（蒙特卡洛不变）、`tests/simulation.test.ts`、`tests/geometry.test.ts`。

---

# V4.1 — 霓虹工程蓝图火箭重绘与视觉统一

> 目标：消除「蓝图场景 × 实心白黄卡通火箭」的视觉割裂，不改任何核心玩法逻辑（config 数值、仿真、经济、小游戏物理与判定均未改动）。

## A. `starbase-ts/src/render/RocketArt.ts` 整体重写（1642 → 1556 行）

| 维度 | V4.0（旧） | V4.1（新） |
|------|-----------|-----------|
| 箭体填充 | `bodyGradient()` 实心银灰→纯白→银灰 3D 金属柱 + `accentGradient()` 实心大黄头锥 | `bpFill()` 深空半透明蓝图透底 `rgba(15,42,74,.62) → rgba(11,30,54,.66) → rgba(8,22,40,.74)`，背景星轨/网格/雷暴云隐约可见 |
| 外轮廓 | 单层 `#E6F4FF` 细线 | `strokeGlow()` 三层叠出霓虹感：宽淡外晕(0.10) + 收紧光晕(0.20) + 锐利冰白主线 `#EAF8FF`(0.94)，辅以 `#6CE5FF` 内侧副线 `rails()` 双线轮廓 |
| 世代点缀色 | 大面积实心涂抹 | 只用于细环/线框：T1 琥珀金 `#F2B84B` 双线环 + 头锥分离环；T2 青 `#47D1FF`；T3 猎鹰钛灰 `#B9C9D8` 栅格舵线框 + 着陆腿连杆；T4 琥珀金助推器环；T5 星舰不锈钢青白 `#9AE8FF` 双线 + 隔热瓦斜线；T6 登月橙金 `#FFB14D` 液氢贮箱线框（斜纹填充，非实心）；T7 火神橙红 `#FF8B5C`；T8 深空紫 `#9D8CFF` 脉动能量核心同心环 |
| 内部 CAD 结构线 | 仅铆钉与少数竖线 | `axisDash()` 中轴虚线、`tankSeam()/cadEllipse()` 液氧/甲烷/液氢贮箱椭圆封头线框、`trussBand()` 级间舱桁架斜撑、`nozzle()` 喷管冷却肋 5 条 + 出口唇缘双线、着陆腿机械连杆（主腿 + 液压作动筒伸缩双段 + 脚垫斜纹）、`drawGridFin()` 4×4 线框栅格舵 + 对角斜撑 |
| 箭体比例 | T1 185px/半宽 20px（高径比 4.6:1），视觉矮胖 | 新增绘制层 `SLIM` 系数（T1 0.68、T2 0.78、T3/T4/T6/T7 0.80、T5 0.82、T8 0.82），T1 高径比 6.8:1，全系 ≥ 4.6:1（config 的 `heightPx/bodyHalfWidth` 未动，config/geometry 测试原样通过） |
| 尾焰 | 已较亮但被实心白箭体压住 | 保留/增强 `drawFlamePlume()`：外层柔晕 + 外焰 + 内焰 + 4 级马赫环 + 炽光核心（`lighter` 叠加），深蓝透明线稿 × 橙金/青蓝炽焰强对比；T1 改为双羽流、T5 为五机簇、T8 为五机簇 |
| 覆盖范围 | — | 全部经 `drawRocketArt()` 自动复用：主场景 T1/T5(及任意现役)、2 号深海工位、分离助推器、机库 8 代卡片、试飞整箭/抛级后上面级(`drawUpperStageOnly`)/脱落子级(`boosterOnly`)、抛罩后太阳能帆板(`drawExposedPayload` 改为蓝图青透底)、海上回收一级(`drawRecoveryBooster` 平顶一级 + 线框栅格舵 + 收拢/展开着陆腿 + 平顶三角线框 `trussBand()`) |

几何守卫：`PROFILES` 与 `SLIM` 统一进入 `rocketHalfWidthAt()`，`umbilicalGeometry()` 摆臂端点继续共用同一函数——`tests/geometry.test.ts`（21 用例，含每代 `|toX - rocketLeftEdgeX| ≤ 2px`）全部通过。

新增回归：`starbase-ts/tests/rocket-blueprint.test.ts`（7 用例）——禁止 `bodyGradient/accentGradient/#C8D9E9/#D1E0EB/#FFFFFF 实心渐变`；断言透底与发光描边、T1/T3/T5/T6/T8 点缀色、CAD 结构 token、8 个 `case` 全部 `hull()`、T1 高径比 > 6.5；上面级与回收一级无线稿填充；尾焰 `lighter`。

## B. 三处 V4 截图细节缺陷

1. **升级胶囊缺 `Lv.x` / 被遮挡**（`SceneRenderer.ts#drawBadges`）：旧逻辑 `maxLv > 0 ? '▲ Lv.N' : '▲'` 在设施刚建成（各轨 0 级）时只输出裸 `▲`；且瓶颈 `!` 徽章后绘在胶囊右端之上。修复：标签恒为 `▲ Lv.${maxLv}`（0 级显示 `▲ Lv.0`）；瓶颈虚线框与 `!` 徽章提前绘制，瓶颈设施的胶囊整体上移 26px 并改用满不透明 `rgba(8,34,30,0.95)`、脉冲幅度收敛到 0.88–1.0；三角与 `Lv.N` 分色、按实测文字宽度整体水平居中（不再依赖字体回退）。实拍：07 图 VAB 显示 `▲ Lv.0` 完整居中、其 `!` 徽章位于屋顶右角不遮挡；其余建筑 `▲ Lv.12`。
2. **加注站虚线价签压塔柱**（`SceneRenderer.ts#drawBadges`）：`cryo` 价签旧位置 `bx=bb.cx=676`，标签右缘伸到 ~751px，与右侧发射塔立柱（`towerLeft = towerX - towerW/2 = 751px`）贴合重叠。修复：计算标签实测宽度 `cw`，右缘上限 `min(towerLeft - 12, bb.cx + bb.w/2 - 10)`，`bx = min(bb.cx, maxRight - cw/2)`，价签整体左移到塔柱左侧 ≥ 12px，仍贴近加注站虚线轮廓。
3. **主屏 Toast 碰左上天气微章**（`App.ts` 首页 render 尾）：抽取抽屉/浮层打开时旧 `y = safeTop + TOP_H + 64` 与左上微章同行。修复：`drawerOpen ? Math.round(H * 0.54) - 18 : tabY - ACTION_H - 10`——Toast 浮在抽屉顶边正上方的上层天空带（实测 390×844：胶囊中心 ~276px 视口、位于抽屉上缘之上、距天气微章 > 110px），既不碰左上微章也不压抽屉内容；未开抽屉时仍在操作条上方不挡主按钮；小游戏模式仍在底部安全区。

## C. 验证（V4.1 复跑）

- `npm run typecheck`：0 错。
- `npx vitest run`：**12 files / 139 tests 全绿**（原 132 + `rocket-blueprint` 7）；蒙特卡洛 3 seed 仍 day 22–23 打通 T8。
- `npm run build:web`：`dist-web/app.js = 633,478 bytes`。
- `npm run build:wechat` + `node scripts/audit-wechat-build.mjs`：**53/53 PASS**，14 文件 **1,657,721 bytes（1618.9 KB）**，`game.js = 393,248 bytes`；同步 `/tmp/starbase-wechat-export/minigame`。
- `python3 scripts/audit-audio.py`：未改动音频，仍 PASS（11 MP3，1,262,590 bytes）。
- `node scripts/e2e-v4-evidence.mjs`：**15/15，40 张证据图全部重拍**；全程真实鼠标：首飞离架 1 次 light；建厂 toast `航材制造工厂 建成`；点已建工厂弹抽屉；满建雷暴；试飞 PERFECT → 超时 RUD；回收自动飞行员 S 级（落地 3.04 m/s，+¥83.20K/+396/+160）；离线 12h 自动发射 430 次 + 双倍领取。
- 目检清单：`01` 新档 T1 蓝图修长且琥珀金环清晰；`07` T5 星舰青白双线/隔热瓦与星港同语言、VAB `▲ Lv.0` 完整、加注站价签左移；`08` 机库 T1–T8 全部线稿卡片；`22/23` 试飞能量环与抛级瞬间蓝图箭体×炽热尾焰；`26/28` 回收高空反推与 S 级着陆；`03/04` 建厂与抽屉；另以 1500×1000@2x 陈列图核对 8 代整箭/静态/回收一级 + 上面级全部为线稿。

## D. 改动文件

- `starbase-ts/src/render/RocketArt.ts`（整体重写）
- `starbase-ts/src/render/SceneRenderer.ts`（`drawBadges`）
- `starbase-ts/src/ui/App.ts`（首页 Toast 位置）
- `starbase-ts/tests/rocket-blueprint.test.ts`（新增）
- `docs/evidence-ts-v4/*.png`（40 张重拍）、`starbase-ts/dist-web/*`、`starbase-ts/dist-wechat/*`（重建产物）
