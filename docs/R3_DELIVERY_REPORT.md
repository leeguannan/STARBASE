# 《星港轨道计划 STARBASE》V5.0 · R3 审图微瑕精修 / 事件驱动引导 / 离线结算 / 激励视频正式化 / 存档 v4 交付报告

> R3 五条需求：⓪ R2 审图 6 处微瑕精修；一 事件驱动无打断渐进式新手引导；二 50% / 4h 离线结算最终口径 + 激励视频双倍；三 存档 v4（完整性校验 + 回读验证 + 损坏降级 + v2/v3 无损迁移 + `deviceId` / `claimedOfflineUntil`）；四 激励视频正式化（7 位 + 频控 + 按位单例 + `shareApp` / `track`）；五 自测与交付。
>
> **本报告所有数字均来自本机实测**：`npm run check`（EXIT=0）、`npx vitest run`（26 文件 / 290 用例全绿）、`node scripts/shot-r3.mjs`（`errs: []`，7 张截图 780×1688）。不含任何估算值或占位数据。

- 分支：`feat/ts-canvas-minigame`（待推送评审）
- 工程根：`starbase-ts/`（纯 TypeScript + 原生 Canvas 2D，逻辑宽 1080，100% 自研）
- 视觉基线：严格延续 R1.5 / R1.6 / R2 极简 2D 工程蓝图（`src/ui/design.ts` 为唯一真源）
- 原创性：物理常数、公式、命名、玩法全部自研；无第三方反编译常量表、无 `orig/` 目录、无竞品逆向痕迹（`npm run audit:origin` PASS）

---

## 1. 验收对照（用户需求逐条）

| # | 需求 | 结果 | 证据 |
| --- | --- | --- | --- |
| ⓪-1 | 飞行起飞前「入轨高度」标题重复绘制叠字 → 只保留 1 组清晰居中标题与当前高度 | ✅ | `FlightScreen.flightHeaderVisible(phase, preflightFade)`：起飞前画面可见期抬头让位，由 preflight 叠层独占标题 + `0 KM`；截图 03 |
| ⓪-2 | 飞行镜头：火箭放大约 1.5–1.7× 并平滑跟随；起飞前「长按点火 · 松开降温」置于箭体与 4 部件卡之间空白区、绝不压箭体 | ✅ | `ROCKET_SCALE_R3=1.6` / `ROCKET_HEIGHT_R3=336`；`camShift += (want-camShift)*(1-exp(-dt*CAMERA_SMOOTH))`（`CAMERA_SMOOTH=5`）平滑跟随；`preflightLayout(H,safeBottom)` 断言 `groundY < hintY < badgeTop`；截图 03 |
| ⓪-3 | `fuel<=0` 进入 `fuelout` 惯性滑行时立即熄尾焰并隐藏「点火中 · 松手降温」，只留「燃料耗尽 · 惯性滑行」 | ✅ | `flightFlame()`（coasting → 0）、`flightBottomHints()`（coasting → 仅 `燃料耗尽 · 惯性滑行`）；`tests/r3-visual.test.ts` 断言二者互斥；截图 04 |
| ⓪-4a | 研发页右上科研图标与数值（如 88.00K）拉开间距 | ✅ | `scienceIconX(textWidth, rightEdge, gap=26)` 按实测文本宽度反推图标 x；`tests/r3-visual.test.ts` 断言间距 ≥12 |
| ⓪-4b | 精简顶栏：不在顶栏第二行重复塞入与主屏里程碑条重样的迷你进度条 | ✅ | `Chrome.renderTopBar` 删除整块进度条与刻度，只保留标题级「下一里程碑 · xxx」；`tests/r3-visual.test.ts` 断言源码不含 `ALTITUDE_MILESTONES` 且含「下一里程碑」 |
| ⓪-4c | 里程碑条游标绝不压住右侧 KM 数字 | ✅ | `milestoneRibbonGeometry(W)`：`barR` 由 726 → 640，`markerMaxRight = barR+11 < kmTextMinLeft`；`tests/r3-visual.test.ts` 断言该不等式 |
| ⓪-5 | 18 阶里程碑 km 值不变（含 40/80/140/220/360 兼容老档），但现金/科研/声誉奖励曲线改为严格单调递增 | ✅ | 奖励三件套重排为严格单调（消除 140<120、260<220、520<360 倒挂）；`tests/r3-visual.test.ts` 断言三件套各自严格单调 + 旧 5 档 km 保留 |
| ⓪-6 | 研发页底部浮条文案截断与压卡问题 | ✅ | `App.formatToastText()` 阈值 15 → 34 字（先按 `：`/`｜` 断句再截断）；`Chrome.renderToast` 改两行折行（`wrapText`）+ 底边锚定向上生长，绝不向下压卡片；`tests/r3-visual.test.ts` 断言不粗暴截断 |
| 一 | 事件驱动无打断渐进式引导：配置驱动引擎 + 事件总线 + 状态谓词渐进推进，覆盖首日链路 | ✅ | 新建 `src/config/ftue.ts`（10 步表）+ `src/core/ftue.ts`（引擎）；`App.advanceFtue(state,[ev])` 每帧消费 banner 事件；截图 03 可见「飞行提示 引导 8/10」气泡贴靠真实命中区 |
| 一-a | 主界面零全屏黑遮罩打断；贴靠目标控件的极简蓝图浮层气泡 + 微光描边；不拦截其他合法控件点击；每步完成后永久不再重复 | ✅ | `src/ui/FtueOverlay.ts`：气泡为 1px 科技青描边深底气泡 + 三角引线，只有「知道了」按钮可点，其余区域穿透；`state.flags.ftue.done` 永久记账 |
| 一-b | 飞行内仅玩家历史首次抵达分离窗口时允许 1 次轻量可点击确认提示，之后全程丝滑无暂停 | ✅ | `FlightScreen.drawFlightTips()`：heat / fuel 自动淡出；separation 为顶部居中卡片 + 一次「知道了」（`ftue:tip-separation`）→ `markFtueFlightTipSeen`，之后永不再现 |
| 一-c | 设置弹窗新增「操作引导」一键开关 | ✅ | `Chrome.renderSettings` 蓝图风 4 行开关（bgm/sfx/haptics/ftue「操作引导」）；截图 07 |
| 一-d | 对已有进度的老存档自动跳过已达成步骤 | ✅ | `syncFtueProgress(state)` + `currentFtueStep()` 扫描时把 `completeWhen` 已为真的步骤自动记 done 并跳过（幂等） |
| 二 | 离线基础效率 50%、基础时长上限 4 小时（科技 / 空间站模块成长至 8–12 小时） | ✅ | `src/core/offline.ts`：`OFFLINE_BASE_EFFICIENCY=0.5`、`OFFLINE_BASE_CAP_HOURS=4`、`OFFLINE_GROWN_MIN_CAP_HOURS=8`、`OFFLINE_MAX_CAP_HOURS=12`；`offlineCapGrowth(state)` = 科技 + 空间站 + 远征加成 |
| 二-a | 激励视频「领取双倍」直接翻倍至 100% | ✅ | `GameSimulation.claimOfflineDouble()`：`r.doubled` 幂等保护，金额与每分钟口径一并 ×2；`Chrome.renderOffline` 主按钮「领取双倍」+ 次级文本「普通领取」 |
| 二-b | 时钟异常保护：系统时钟前跳 > 120 秒时统一按离线公式结算，绝不白送实时产出 | ✅ | `OFFLINE_CLOCK_JUMP_SEC=120`；`GameSimulation.tick()` 比对 `trustedTimeMs()`，`settleClockJump()` 走 `grantOffline()`（50% 效率 + 上限约束）并 emit「检测到系统时钟跳变（+N 秒）…」 |
| 二-c | 离线领取全程幂等，重复触发不重复发奖 | ✅ | `applyLoadOffline()` 窗口 = `[max(lastSavedAt, flags.claimedOfflineUntil), nowMs]`，窗口已领过直接返回 null；`claimOfflineDouble()` 二次调用返回 `{ok:false, reason:'离线双倍已领取'}` |
| 二-d | 「欢迎回来」弹窗升级为极简工程蓝图风：离线发射统计、醒目翠绿主收益数字、离线时长与上限进度条、主绿色「领取双倍」+ 次级文本「普通领取」 | ✅ | `Chrome.renderOffline` 蓝图风（`blueprintModal`）：离线时长 + 上限进度条（满格转翠绿并标「已达上限」）、96px 翠绿 `+¥xxx`、科研/声誉扁平 chip、`离线自动发射 N 次 · 效率 50%` |
| 三 | 存档 v4：写入带完整性校验 + 写入后回读验证；损坏存档自动备份至 `<key>.bad` 并安全降级，永不白屏崩档 | ✅ | `saveStateToStorage()`：写入 → 回读 → `verifySaveEnvelope()` 校验 checksum，失败重试一次，仍失败则 `backupBadSave()` 写 `<key>.bad` 并返回 `status:'failed'`；`loadStateFromStorage()` 读档 `recovered` 时自动备份 |
| 三-a | v2 / v3 历史存档 100% 无损平滑迁移 | ✅ | `parseSave` 仍按 `legacyVersion < SAVE_VERSION` → `status:'migrated'`；`claimedMilestones`/`claimedGoals`/`bestFlightAltitudeKm`/`maxPartLevel`/`challengesWon`/`achievements` 无损，并补回曾丢失的 `maxFacilityLevel`/`maxStationLevel`/`totalProductionCash` |
| 三-b | 首发即持久化 `claimedOfflineUntil` 与 `deviceId`（本地生成唯一设备标识），为 Phase 2 云存档防双设备刷离线铺路 | ✅ | `GameState.deviceId`（顶层）+ `flags.claimedOfflineUntil`；`createDeviceId()` 生成 `sb-<base36>-<base36>`，跨 prestige 稳定 |
| 三-c | `IPlatform.ts` 仅声明不实现 6 个可选方法 | ✅ | `saveToCloud?` / `loadFromCloud?` / `submitScore?` / `fetchLeaderboard?` / `track?` / `shareApp?` 全部为可选声明，无默认实现 |
| 四 | 激励视频扩到 7 个非强制激励位 | ✅ | `offline_double` / `boost` / `sea_drop` / `flight_range` / `research_speedup` / `prep_rescue` / `daily_double`；`AD_SLOT_ORDER` + `AD_SLOT_META` 统一文案 |
| 四-a | 频控：按位每日计次 + 全局单会话上限 8 次 + 同位冷却 ≥ 120 秒，冷却期按钮置灰显示剩余秒数 | ✅ | `AD_DAILY_LIMIT_BY_SLOT`（3/5/3/5/5/5/3）、`AD_SESSION_TOTAL_LIMIT=8`、`AD_SLOT_COOLDOWN_SEC=120`；`src/platform/AdFrequency.ts` + `src/ui/AdUi.ts:adButtonView()` 输出「冷却中 · 还剩 Ns」/「今日剩 N 次」；4 处 UI（离线双倍 / 生产加速 / 研发减时 / 增程重试）已接 |
| 四-b | `RewardedAd.ts` 重构为按广告位单例复用，严格仅 `res.isEnded === true` 发奖 | ✅ | `getRewardedVideoAd()` 单例缓存（不再 create/destroy）；失败/中途退出/超时 90s 一律不计次不发奖；BGM pause → resume 走 finally；同 `adUnitId` 并发返回 `AD_BUSY_REASON` |
| 四-c | `WeChatPlatform.ts` 实现 `shareApp`（炫耀式战绩分享，严禁分享得利 / 诱导）与 `track`（本地事件计数落盘，零网络请求） | ✅ | `shareApp` 只调 `wx.shareAppMessage`，**不发奖不改数值**，API 缺失时静默降级；`track` 只写本地 `project_starbase_analytics_v1`，不调 `wx.request` / `wx.uploadFile` |
| 五 | 补齐单测（R2 6 项修复回归 / 引导状态机与老档跳过 / 离线与双倍幂等 / 时钟跳变 / 存档损坏 `.bad` 与老档迁移 / 激励视频 6 项完整用例） | ✅ | 5 个新文件共 50 例：`tests/r3-visual.test.ts`(8) + `tests/r3-ftue.test.ts`(11) + `tests/r3-offline.test.ts`(5) + `tests/r3-save.test.ts`(9) + `tests/r3-ads.test.ts`(17) |
| 五-a | `npm run check` 100% 全绿且微信主包 ≤ 1.2 MB | ✅ | `CHECK_EXIT=0`；`[audit:wechat] 64/64 checks passed, total=905268 bytes (884.1 KB)` ≤ 1.2 MB，余量 337.9 KB |
| 五-b | 截图到 `docs/evidence-ts-r3/` | ✅ | 7 张 780×1688（见 §8） |
| 五-c | 输出本报告 + 推送分支待评审 | ✅ | 见 §11 |

---

## 2. R2 六处审图微瑕 · 逐条修复细节

### 2.1 飞行界面三处（FlightScreen）

| 微瑕 | 修复 | 关键代码 |
| --- | --- | --- |
| 起飞前标题叠字 | 抬头在起飞前画面可见期**完全让位**，由 preflight 叠层独占「目标名 + 0 KM」 | `flightHeaderVisible(phase, preflightFade)`；`preflightVisible` 判定 `!flightHeaderVisible(...)` |
| 镜头太远 / 提示压箭体 | 火箭放大 1.6×（`ROCKET_HEIGHT_R3 = 336`）；镜头按 `CAMERA_KEEP_RATIO = 0.42` 保留可视走廊并以 `CAMERA_SMOOTH = 5` 指数平滑跟随；提示带落在「箭体底部 ↔ 部件徽章排」之间的空白带 | `preflightLayout(H, safeBottom)`：`groundY = H-safeBottom-190`、`badgeTop = H-safeBottom-140`、`hintY = badgeTop-26`；`camShift` 同量应用于航迹 / ghost / 坠落一级 / 烟团 |
| fuelout 熄火与提示矛盾 | 尾焰 `flightFlame()` → 0；底部提示 `flightBottomHints()` 在 coasting 时**只**返回「燃料耗尽 · 惯性滑行」，并跳过过热倒计时 | `private get coasting()` = `ascent.coasting === true \|\| fuel <= 1e-4` |

> 提示文本互斥由 `tests/r3-visual.test.ts` 直接断言：`coasting` 时 `flightBottomHints()` 长度 = 1 且文本 = `燃料耗尽 · 惯性滑行`；`flightFlame()` = 0。

### 2.2 顶栏与里程碑条

- **顶栏精简**：`Chrome.renderTopBar` 第二行原有的「有效航程 → 下一里程碑」迷你进度条整块删除（含里程碑刻度），只保留标题级「下一里程碑 · {title}」；`ALTITUDE_MILESTONES` import 同步移除（`tests/r3-visual.test.ts` 以源码断言锁定，防回归）。
- **游标不压数字**：`HomeScreen.milestoneRibbonGeometry(W)` 返回 `{barX:322, barR:640, markerMaxRight:barR+11, kmTextRight:W-170, kmTextMinLeft:kmTextRight-220}`；`barR` 由 R2 的 726 收到 640，留出 86px 缓冲；单测断言 `markerMaxRight < kmTextMinLeft`。
- **研发页科研图标间距**：`HangarScreen.scienceIconX(sciW, sciRight, gap=26)`，`sciW` 由 `measureText(ctx, sciText, 30, 800, true)` 实测得到，图标 x = `sciRight - sciW - 26`，不再硬编码位置。

### 2.3 底部浮条文案截断

两级修复：

1. `App.formatToastText(text)`：先按 `：` / `｜` 断句（保留语义完整的前半句），仅当仍 > 34 字时才 `slice(0,33) + '…'`。原实现硬性 15 字截断，会把「检测到系统时钟跳变（+120 秒），已按离线公式结算离线收益」砍成半句。
2. `Chrome.renderToast`：改用 `wrapText(ctx, text, W-128, 26, 600, 2)` 两行折行，盒宽按实测行宽自适应（`min(W-40, max(280, lineW+60))`），盒高 `max(52, lines*36+16)`；多行时整体**向上生长**（`y = baseY - 62 - (boxH - 52)`），绝不向下压住底部卡片。

### 2.4 里程碑奖励曲线严格单调

km / title / bonus / band **全部不变**（老档 `claimedMilestones` 存的 km 值继续有效），仅重排 reward 三件套：

| km | 40 | 80 | 120 | 140 | 160 | 220 | 260 | 360 | 520 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cash | 900 | 2,600 | 7,200 | 11,000 | 15,500 | 24,000 | 33,000 | 52,000 | 78,000 |
| science | 4 | 10 | 26 | 40 | 56 | 88 | 120 | 190 | 284 |
| rep | 2 | 5 | 14 | 21 | 29 | 45 | 62 | 98 | 146 |

| km | 720 | 1000 | 1600 | 2600 | 4800 | 9600 | 35786 | 384400 | 403000 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cash | 115,000 | 165,000 | 265,000 | 390,000 | 560,000 | 900,000 | 2,000,000 | 5,200,000 | 8,600,000 |
| science | 420 | 602 | 962 | 1,416 | 2,036 | 3,272 | 7,272 | 18,909 | 31,272 |
| rep | 216 | 310 | 495 | 728 | 1,048 | 1,684 | 3,742 | 9,730 | 16,086 |

消除的三处倒挂：`140 < 120`、`260 < 220`、`520 < 360`。`tests/r3-visual.test.ts` 对 cash / science / rep 三条序列分别断言严格单调递增，并单独断言 40 / 80 / 140 / 220 / 360 五个老 km 值仍在 18 阶内。

---

## 3. 事件驱动无打断新手引导（FTUE）

### 3.1 架构

| 文件 | 行数量级 | 职责 |
| --- | --- | --- |
| `src/config/ftue.ts` | 237 行 | **纯配置**：10 步步骤表 + 状态谓词工具 + 飞行内三条微提示文案（零 UI 依赖、零 import 副作用） |
| `src/core/ftue.ts` | 248 行 | **引擎**：事件消费、状态谓词求值、进度持久化、飞行提示开关（全部状态落 `state.flags.ftue`，无模块级可变状态） |
| `src/ui/FtueOverlay.ts` | ~250 行 | **蓝图气泡渲染**：锚点解析、贴靠布局、引线绘制、「知道了」按钮 |

引擎对外 API：`ftueProgress` / `ftueEnabled` / `setFtueEnabled` / `ftueStepDone` / `ftueCompletedStepIds` / `syncFtueProgress` / `currentFtueStep` / `completeFtueStep` / `advanceFtue` / `ftueFlightTipNeeded` / `markFtueFlightTipSeen`。

### 3.2 步骤表（10 步，requires 链式推进）

| # | id | 页签 | 锚点 | 标题 | 正文 | 完成判定 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `build_factory` | home | `home:build-factory` | 建造工厂 | 先建航材工厂，箭体产线才有货源 | `facilities.factory.built` |
| 2 | `upgrade_factory` | home | `home:upgrade-factory` | 升级工厂 | 把工厂任意产线升一级，产量立刻见效 | 工厂产线等级合计 ≥ 1 |
| 3 | `load_cargo` | home | `home:load-cargo` | 装填货物 | 在发射台完成整备与推进剂加注 | 发射台存在已加注火箭（可手动「知道了」） |
| 4 | `first_launch` | home | `home:launch` | 首次发射 | 点击发射坪点火，遥测持续回传 | `launchesTotal >= 1` |
| 5 | `open_hangar` | hangar | `hangar:open` | 研发页 | 研发页升级火箭部件，提升有效航程 | 有部件升级或研发队列非空（可手动） |
| 6 | `upgrade_part` | hangar | `hangar:upgrade-part` | 升级部件 | 优先升级发动机与整流罩，航程翻倍 | 任一部件等级 ≥ 1（可手动） |
| 7 | `claim_flight` | home | `home:claim-flight` | 飞行领取 | 飞行结束后领取里程碑奖励 | `claimedMilestones.length > 0`（可手动） |
| 8 | `flight_tips` | flight | `flight:tips` | 飞行提示 | 注意高温区、低燃料与级间分离 | 已看分离提示（可手动） |
| 9 | `unlock_facility` | home | `home:unlock-facility` | 解锁设施 | 声望与科研达标后解锁进阶设施 | 除发射坪外已建 ≥ 2 设施（可手动） |
| 10 | `orbit_hint` | orbit | `orbit:open` | 控制中心 | 控制中心汇总产能、订单与里程碑 | 手动「知道了」 |

### 3.3 事件驱动推进

`App.handleEvent()` 末尾调用 `advanceFtue(this.sim.state, [ev])`，引擎按 `EVENT_STEP_RULES` 把 banner 事件映射到步骤：

| 事件 | 命中步骤 | 附加条件 |
| --- | --- | --- |
| `build` | `build_factory` | — |
| `build` | `unlock_facility` | 已建设施 ≥ 2 |
| `upgrade` | `upgrade_factory` | 工厂产线等级合计 ≥ 1 |
| `upgrade` | `upgrade_part` | 任一部件已升级 |
| `tech` | `open_hangar` | — |
| `launch` | `first_launch` | — |
| `flight` | `flight_tips` | — |
| `chest` | `claim_flight` | 已领 ≥ 1 里程碑 |

事件只是**加速**信号；真正的完成判定始终是 `completeWhen` 状态谓词，因此事件丢失（老存档 / 补发）不会卡死引导。

### 3.4 锚点解析（语义锚点 → 真实 hit id）

配置里的 `anchorId` 是语义名，UI 层的 hit id 是真实 id，`FtueOverlay.ANCHOR_ALIASES` / `ANCHOR_PREFIXES` 负责映射：

| 语义锚点 | 真实命中区 |
| --- | --- |
| `home:build-factory` | `home:build:factory`、`scene:factory` |
| `home:upgrade-factory` | `home:track:factory:0..2` |
| `home:load-cargo` | `scene:pad1` |
| `home:launch` | `top:flight`、`scene:pad1` |
| `hangar:open` | `tab:hangar` |
| `hangar:upgrade-part` | `hangar:part-up:T1:0`（前缀兜底 `hangar:part-up:`） |
| `home:claim-flight` | `home:claim-flight` |
| `home:unlock-facility` | `scene:asds` |
| `orbit:open` | `tab:orbit` |
| `flight:tips` | 飞行界面温度条左侧 HUD 带（R3 新增锚点 hit） |

解析顺序：精确 id → 别名列表 → 前缀匹配。

### 3.5 气泡几何（贴靠但零遮挡）

`layoutFtueBubble(ctx, W, H, anchor, step, opts)`：气泡宽 520，内边距 22，标题 27px，正文 21px / 行高 30 / 最多 3 行，「知道了」按钮 172×54。贴靠顺序 **右 → 左 → 下 → 上**；四向都放不下时退化为「内容区顶部居中卡片」（`y = min(minY, maxY)`），保证任何视口都不会把气泡画出屏。

不拦截其它控件点击：气泡本体**不注册 hit**，只有「知道了」按钮注册 `ftue:ack`；`hitAt()` 从后往前查找，因此气泡不会吃掉背景控件的点击。

### 3.6 老存档自动跳过

`syncFtueProgress(state)` 与 `currentFtueStep(state)` 在扫描时把 `completeWhen(state)` 已为真的步骤直接记入 `done` 并跳过（幂等，不重复写脏）。已有进度的老档（例如已建工厂、已升过部件、已领过里程碑）打开后不会看到任何已经完成的步骤。

### 3.7 设置开关

`settings.ftue` 落 `project_starbase_settings_v1`；`setSetting('ftue', v)` → `setFtueEnabled(state, v)`（关闭时清空当前 step 指针，重开恢复）。`src/ui/feedback.ts` 的 `SettingKey` 联合加入 `'ftue'`，`settingFeedback` 对 ftue 返回 `{playSfx: next, vibrate: false}`（切换开关不额外震动）。

---

## 4. 离线结算最终口径

### 4.1 常量（`src/core/offline.ts`，唯一口径）

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `OFFLINE_BASE_EFFICIENCY` | `0.5` | 基础效率 50% |
| `OFFLINE_BASE_CAP_HOURS` | `4` | 基础上限 4 小时 |
| `OFFLINE_MIN_CAP_HOURS` | `4` | 上限硬下限 |
| `OFFLINE_GROWN_MIN_CAP_HOURS` | `8` | 有成长时的下限 8 小时 |
| `OFFLINE_MAX_CAP_HOURS` | `12` | 成长封顶 12 小时 |
| `OFFLINE_STATION_LEVEL_PER_BLOCK` | `10` | 空间站每 10 级 +1 成长块 |
| `OFFLINE_STATION_BLOCK_HOURS` | `4` | 每成长块 +4 小时 |
| `OFFLINE_CLOCK_JUMP_SEC` | `120` | 时钟前跳判定阈值（秒） |

`offlineCapGrowth(state)` 汇总 **科技 + 空间站模块 + 远征** 三条成长来源；`offlineCapHours(state)` = `min(12, max(4, max(4 + 成长, 8)))` —— 无成长 4h，一有成长直接抬到 8h 起步区间，上限 12h。

### 4.2 结算与幂等

- `offlineWindowStart(state)` = `max(lastSavedAt, flags.claimedOfflineUntil)`；
- `applyLoadOffline(nowMs)`：窗口为空（`nowMs <= 起点`）→ 直接返回 `null`，**不重复发奖**；
- `applyOfflineRewards(elapsedSec)`：显式时长结算，结算后推进 `claimedOfflineUntil`；
- `offlineWindow(state, elapsedSec)`：`creditedSec = min(elapsed, capHours × 3600)`，超出部分白送也不给。

### 4.3 时钟跳变保护

`GameSimulation.tick()` 每帧与 `trustedTimeMs()`（= `max(lastTickAt, lastSavedAt, claimedOfflineUntil)`）比对；跳变 > 120 秒时 `settleClockJump()` 把整段按**离线公式**（50% 效率 + 上限约束）结算，随后校准 `lastSavedAt` / `lastTickAt` 并 emit 说明事件：

```
检测到系统时钟跳变（+120 秒），已按离线公式结算离线收益
```

绝不会把跳变出来的秒数当实时产出白送。

### 4.4 双倍（激励视频）

`claimOfflineDouble()`：`r.doubled` 为幂等锁；成功后现金 / 科研 / 声誉与 `cashPerMin` / `sciencePerMin` / `repPerMin` / `stationCash` / `autoCash` 口径一并 ×2（即 50% → 100%），并 `state.daily.offlineDoubleArmed = false`。二次调用返回 `{ ok:false, reason:'离线双倍已领取' }`。

---

## 5. 存档 v4

### 5.1 版本与字段

`SAVE_VERSION = 4`（`src/core/state.ts`）。新增持久化字段：

| 字段 | 位置 | 说明 |
| --- | --- | --- |
| `deviceId` | `GameState` 顶层 | 本地生成唯一设备标识（`sb-<base36>-<base36>`），跨 prestige 稳定 |
| `flags.claimedOfflineUntil` | `GameState.flags` | 已领取离线的截止时间戳，幂等基石 |
| `flags.ftue` | `GameState.flags` | `FtueProgress{enabled, step, done[], seenSeparationTip}` |
| `flags.maxPartLevel` | `GameState.flags` | 部件最高等级（R2 起） |

### 5.2 写入链路

`saveStateToStorage(state, storage, now)`：

1. `serializeSave(state)` 生成带 `fnv1a` checksum 的 envelope；
2. `storage.set(SAVE_KEY, raw)`；
3. **回读** `storage.get(SAVE_KEY)` 并 `verifySaveEnvelope(raw)` 校验 checksum；
4. 校验失败 → **重试一次**（最多 2 次尝试）；
5. 仍失败 → `backupBadSave()` 写入 `<key>.bad`（`SAVE_BACKUP_KEY = project_starbase_save_v2.bad`），返回 `{ ok:false, status:'failed', backedUp:true, backupKey, notice }`。

`App.saveNow()` 收到 `!ok` 时 toast 提示并保留 `.bad` 备份，**永不白屏崩档**。

### 5.3 读取链路

`loadStateFromStorage(storage, now)` → `parseSave(raw, now)`；若 `status === 'recovered'`（checksum 不匹配）自动 `backupBadSave()` 备份原始坏档后再降级返回可用状态。

### 5.4 v2 / v3 无损迁移

`parseSave` 对 `legacyVersion < SAVE_VERSION` 返回 `status:'migrated'` 并带 `notice`。实测保留：`claimedMilestones` / `claimedGoals` / `bestFlightAltitudeKm` / `maxPartLevel` / `challengesWon` / `achievements` 全部无损，并补回历史上曾丢失的 `maxFacilityLevel` / `maxStationLevel` / `totalProductionCash`；缺失的 v4 字段自动补齐（`flags.ftue` 默认值、`flags.claimedOfflineUntil = 0`、`deviceId` 合法则沿用）。

### 5.5 IPlatform 可选方法声明

```ts
saveToCloud?(payload: string): Promise<{ ok: boolean; reason?: string }>;
loadFromCloud?(): Promise<{ ok: boolean; payload?: string; reason?: string }>;
submitScore?(payload: { score: number; tag?: string }): Promise<{ ok: boolean; reason?: string }>;
fetchLeaderboard?(opts?: { ... }): Promise<{ ok: boolean; rows?: ...; reason?: string }>;
track?(event: string, params?: Record<string, string | number | boolean>): void;
shareApp?(payload: { title: string; desc?: string; imageUrl?: string; query?: string }): void;
```

全部为可选声明，平台不实现时调用方走可选链降级；为 Phase 2 云存档 / 排行榜 / 炫耀分享预留接口面，**本轮零网络请求**。

---

## 6. 激励视频正式化

### 6.1 七个广告位

| slot | 中文名 | 用途 | 每日上限 |
| --- | --- | --- | --- |
| `offline_double` | 离线双倍 | 离线收益翻倍 | 3 |
| `daily_double` | 签到双倍 | 每日签到奖励翻倍 | 3 |
| `boost` | 生产加速 | 生产与空间站收益 2×，持续 120 秒 | 5 |
| `research_speedup` | 研发减时 | 研发队列倒计时减时 | 5 |
| `flight_range` | 增程重试 | 试飞增程重试，提升可达高度 | 5 |
| `sea_drop` | 海上空投 | 随机委托空投 | 3 |
| `prep_rescue` | 整备救援 | 整备加速 / 免费修复事故损伤 | 5 |

全局：`AD_SESSION_TOTAL_LIMIT = 8`；同位：`AD_SLOT_COOLDOWN_SEC = 120`。

### 6.2 频控判定顺序

`canPlayAd(slot, now)`：**冷却 → 每日 → 会话**（先到先得，命中即返回 `ok:false` + `reason` + `remainSec`）。UI 层 `adButtonView(slot, now)` 复用同一判定顺序，输出：

- 冷却中 → `冷却中 · 还剩 Ns`（琥珀 `#E5A93B`），按钮置灰；
- 可播 → `今日剩 N 次`（科技青 `#7FE4F7`）；
- 其它受限 → 原因短句（`#6C879E`）。

四处入口已接：离线弹窗「领取双倍」（`Chrome.renderOffline`）、生产页 `boost`（`SuppliesScreen`）、研发队列「看广告减时」（`HangarScreen`）、飞行结算「增程重试」（`FlightScreen`）。所有入口统一走 `runGuardedRewardedAd({ slot, play })` —— **闸门只拦不计数**，实际计次由平台层在 `isEnded === true` 成功后完成，避免双计数。

### 6.3 单例复用与判奖口径

`src/platform/RewardedAd.ts`：

- `getRewardedVideoAd(adUnitId, factory)` —— 同一 `adUnitId` 复用同一 `RewardedVideoAd` 实例，不再每次 create/destroy（`resetRewardedAdCache()` 统一释放）；
- **只有 `res.isEnded === true` 才发奖**；加载失败 / 无填充 / 中途退出 / 90 秒超时 一律**不计次、不发奖、不惩罚**；
- BGM `pause` → `resume` 走 `finally`，任何异常路径都不会留下静音状态；
- 同一 `adUnitId` 并发调用返回 `AD_BUSY_REASON`。

`tests/v42-release.test.ts` 两条广告用例已同步为「实例单例复用不销毁」（`expect(destroyed()).toBe(0)`）。

### 6.4 分享与埋点（零网络）

- `WeChatPlatform.shareApp(payload)`：只调 `wx.shareAppMessage({ title, imageUrl?, query? })`，**分享不发放任何奖励、不改变任何游戏数值**，文案严禁出现「分享得奖励」类诱导表述；`wx.shareAppMessage` 缺失时静默降级为 no-op。
- `WeChatPlatform.track(event, params?)`：`recordLocalEvent()` 只把「事件名 + 次数 + 参数名」写入本地 `project_starbase_analytics_v1`（上限 64 条），**不调用 `wx.request` / `wx.uploadFile`**，零网络请求、零敏感参数值落盘。
- `WebPlatform` 同步实现 `shareApp`（`navigator.share`）与 `track`（`localStorage`）。

---

## 7. 新增 / 修改文件清单

### 7.1 新建

| 文件 | 用途 |
| --- | --- |
| `src/config/ftue.ts` | FTUE 10 步配置表 + 状态谓词 + 飞行微提示文案 |
| `src/core/ftue.ts` | FTUE 引擎（事件驱动 / 状态谓词 / 进度持久化） |
| `src/core/offline.ts` | 离线上限与效率的唯一口径（纯函数） |
| `src/platform/AdFrequency.ts` | 广告频控状态机（冷却 / 每日 / 会话） |
| `src/ui/AdUi.ts` | 广告按钮态（可用 / 冷却剩余秒数 / 今日剩余次数） |
| `src/ui/FtueOverlay.ts` | 蓝图气泡渲染 + 锚点解析 + 贴靠布局 |
| `tests/r3-visual.test.ts` | R2 六处微瑕回归（8 例） |
| `tests/r3-ftue.test.ts` | 引导状态机与老档跳过（11 例） |
| `tests/r3-offline.test.ts` | 50% / 4h 离线与双倍幂等（5 例） |
| `tests/r3-save.test.ts` | 存档损坏 `.bad` 与老档迁移（9 例） |
| `tests/r3-ads.test.ts` | 激励视频 6 项完整用例（17 例） |
| `scripts/shot-r3.mjs` | R3 证据截图脚本（7 张） |

### 7.2 修改

| 文件 | 变更要点 |
| --- | --- |
| `src/config/milestones.ts` | 18 阶奖励三件套严格单调递增（km / title / bonus / band 不变） |
| `src/config/ads.ts` | 4 位 → 7 位；`AD_SLOT_ORDER` / `AD_SLOT_META` / 频控常量 / 文案常量 |
| `src/config/economy.ts` | `offlineEfficiency 0.55 → 0.5`、`baseOfflineCapHours 4`、`maxOfflineCapHours 12`、新增 `offlineClockJumpSec` |
| `src/core/types.ts` | `FtueProgress`、`GameState.deviceId`、`flags.claimedOfflineUntil`、`flags.ftue` |
| `src/core/state.ts` | `SAVE_VERSION 3 → 4`、`createDeviceId()` |
| `src/core/save.ts` | `saveStateToStorage` / `loadStateFromStorage` / `verifySaveEnvelope` / `backupBadSave`、`.bad` 备份、v2/v3 无损迁移 |
| `src/core/GameSimulation.ts` | 离线口径切换到 `core/offline.ts`、时钟跳变保护、`claimOfflineDouble` 幂等 |
| `src/platform/RewardedAd.ts` | 按广告位单例复用、严格 `isEnded` 判奖、`runGuardedRewardedAd` 闸门 |
| `src/platform/IPlatform.ts` | 6 个可选方法声明 |
| `src/platform/WeChatPlatform.ts` / `WebPlatform.ts` | `shareApp` + `track`（本地落盘，零网络） |
| `src/ui/App.ts` | FTUE 接线（同步 / 事件推进 / 气泡渲染 / 飞行页气泡）、存档 v4 接线、`formatToastText`、广告闸门 |
| `src/ui/Chrome.ts` | 蓝图风设置弹窗（4 行开关）、蓝图风「欢迎回来」离线弹窗、toast 两行折行、顶栏精简、离线双倍频控 |
| `src/ui/FlightScreen.ts` | 镜头放大与平滑跟随、抬头让位、fuelout 熄火与提示互斥、飞行微提示、`flight:tips` 锚点、增程重试频控 |
| `src/ui/HangarScreen.ts` | 科研图标按实测宽度定位、研发减时频控 |
| `src/ui/HomeScreen.ts` | `milestoneRibbonGeometry`（游标不压数字） |
| `src/ui/OrbitScreen.ts` | 离线上限成长封顶文案（12h 封顶时显示「离线上限 封顶 12h」） |
| `src/ui/SuppliesScreen.ts` | `boost` 频控 + 置灰副文案 |
| `src/ui/UIKit.ts` | `UiHost.settings.ftue` + `setSetting` 联合加入 `'ftue'` |
| `src/ui/feedback.ts` | `SettingKey` 加入 `'ftue'` |
| `tests/ui-regression.test.ts` | 设置面板断言更新为蓝图风 4 行开关 |
| `tests/v3.test.ts` | 离线上限断言 16h → 12h |
| `tests/v42-release.test.ts` | 广告实例单例断言 |

---

## 8. 证据截图（`docs/evidence-ts-r3/`，780×1688）

| 文件 | 展示内容 | 对应需求 |
| --- | --- | --- |
| `01-hangar-rocket-parts.png` | 研发页 · 火箭部件：T1–T8 chips、蓝图缩略图、有效航程 634.2 KM、下一里程碑 260 KM、4 张工程卡（MK2 徽章 / `+XX KM` / 升级 / 研发）、研发队列条 | ⓪-4a、① |
| `02-hangar-infrastructure.png` | 研发页 · 基础设施：24 项科技 5 分组（通用/工厂/发射/货运/回收） | ① |
| `03-flight-preflight.png` | 飞行起飞前：抬头让位（单组标题 + 0 KM）、放大 1.6× 箭体 + 发射塔、4 部件徽章排、提示带落在箭体与徽章之间、FTUE「飞行提示 引导 8/10」气泡贴靠左侧 HUD 带 | ⓪-1、⓪-2、一 |
| `04-flight-ascent.png` | 飞行中段：温度条绿区 + 琥珀刻度、燃料条（科技青液柱 + 低空保护虚线）、最右缘通天高度标尺（220.0 KM 大号冰白读数 + 个人纪录 220.0 KM 虚线）、一级箭体翻滚下坠、「燃料耗尽 · 惯性滑行」（尾焰已熄） | ⓪-3、一-b |
| `05-flight-settlement.png` | 飞行结算：已达 220.0 KM、突破里程碑 · 入轨高度、全局收益 ×1.21、+¥278.4K / 科研 +1,021 / 声誉 +522、扁平翠绿「重试」、「增程重试 ▶ 激励视频」、「返回发射场」 | 二-a、四 |
| `06-milestone-list.png` | 里程碑清单：18 阶科学高度节点、全局收益倍率、领取状态 | ⓪-5 |
| `07-settings-ftue-toggle.png` | 设置面板：蓝图风 4 行开关（背景音乐 / 游戏音效 / 触感震动 / **操作引导**）+ 底部说明 | 一-c |

> 复现方式：`npm run build:web` → 另开终端 `npm run dev:web` → `node scripts/shot-r3.mjs`（脚本输出 `errs: []`）。

---

## 9. 门禁实测

```
$ npm run check
[build:web]    dist-web/app.js = 760314 bytes (minify=false)
[build:wechat] files=19 total=905268 bytes (884.1 KB), game.js=458883 bytes
[audit:origin] PASS
[audit:wechat] 64/64 checks passed, total=905268 bytes (884.1 KB)
EXIT=0
```

| 项 | 实测值 | 门禁 | 结果 |
| --- | --- | --- | --- |
| TypeScript（`tsc --noEmit`） | 0 错误 | 0 | ✅ |
| Vitest | **26 文件 / 290 用例全绿** | 全绿 | ✅ |
| 微信主包 | **905,268 bytes（884.1 KB）** | ≤ 1,257,291 bytes（1.2 MB） | ✅（余量 337.9 KB） |
| `audit:origin` | PASS | PASS | ✅ |
| `audit:wechat` | 64/64 checks passed | 全过 | ✅ |

R3 新增 5 个测试文件共 **50 例**：`r3-visual` 8 + `r3-ftue` 11 + `r3-offline` 5 + `r3-save` 9 + `r3-ads` 17。

---

## 10. 遗留与 Phase 2 铺路

1. **微信广告位 ID 待填**：`WECHAT_AD_UNIT_IDS` 7 键当前为空串（开发期直放行），提审前需填入后台真实 ID；`audit:origin` 不校验该表。
2. **`sea_drop` / `prep_rescue` / `daily_double` 三个新广告位**本轮完成配置、频控与文案，但**未接入具体业务触发点**（Phase 2 随对应玩法上线）。
3. **云存档 / 排行榜 / 分享得利**：仅在 `IPlatform` 预留可选方法声明，本轮零网络请求、零流量主违规风险。
4. **独立回收挑战**：R2 已移除旧版慢动作回收小游戏入口（`challenge:landing`），`src/challenges/Challenges.ts` 的模块与导出（`flightStageCount` / `flightStageDuration` / `landingGrade` / `landingRemainingTime`）完整保留，供 Phase 2 复用。

---

## 11. 提交与推送

- 分支：`feat/ts-canvas-minigame`
- 提交：`0b052a8` — `V5.0 R3：审图微瑕精修 + 事件驱动无打断引导 + 50%/4h 离线结算 + 激励视频正式化 + 存档 v4`
- 推送：`b1d4871..0b052a8  feat/ts-canvas-minigame -> feat/ts-canvas-minigame`（origin 同名分支）→ 待评审
- 本轮不提交 Unity 残留目录（`Assets/` `Bundles/` `Library/` `Temp/` `TestResults/` `TextToolDatas/` `UserSettings/` `tools/`）
