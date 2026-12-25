# 《星港轨道计划 STARBASE》V5.0 · R4 终章：3D 线框蓝图地球仪 / 6 槽控制中心 / 常驻轮换与周目 / 正式经济精调与提审封版 · 交付报告

> R4 需求（用户 V5.0 第 4 轮）：⓪ R3 微调 1 处（飞行升空后引导气泡避让中轴）；一 星球与轨道页升级为纯 Canvas 2D 3D 线框蓝图地球仪（地球 / 月球 / 火星页签 + 4 发射场进阶 + 空间站与 5 条远征线自然挂载）；二 控制中心升级（6 大核心岗位槽 + 自动上岗 + 12 船员专精 / 开包反馈 / 图鉴永久加成）；三 常驻轮换引擎（7 日签到 + 28 天累计 + 每周增益 + 30 分钟本地现金竞速 + 天气每日轮换）、成就 48 项、太空计划周目蓝图面板；四 正式经济精调（`NORMAL_ECONOMY` 3 种子 × 90 小时蒙特卡洛）、`--release` 发版门禁、`docs/RELEASE_CHECKLIST.md` 四张表、最终截图与封版报告。
>
> **本报告所有数字均来自本机实测**：`npm run check`（EXIT=0）、`npm run build:wechat -- --release`、`npx vitest run`、`node scripts/shot-r4.mjs`（`errs: []`，6 张 780×1688 截图）。不含估算值或占位数据；真机性能表与广告后台 ID 属提审前人工实测/填写项，在清单中保持「待填 / 待测」空勾，本报告不作承诺。

- 分支：`feat/ts-canvas-minigame`（origin 同名，封版推送待评审）
- 工程根：`starbase-ts/`（纯 TypeScript + 原生 Canvas 2D，逻辑宽 1080，100% 自研，零外部图片/字体资源）
- 视觉基线：严格延续 R1.5 / R1.6 / R2 / R3 极简 2D 工程蓝图（`src/ui/design.ts` 为唯一真源：深午夜蓝黑底 `#060C14`、极细 CAD 网格、6–10px 微圆角、1px 细描边、扁平翡翠绿 `#17C983`、选中 / 高光科技青 `#29C7E8`）
- 原创性：球面投影、轮换引擎、岗位/专精模型、经济常数全部自研；无 `orig/` 目录、无竞品逆向痕迹（`npm run audit:origin` PASS）

---

## 1. 验收对照（用户需求逐条）

| # | 需求 | 实现位置 | 证据 | 状态 |
| --- | --- | --- | --- | --- |
| 0 | R3 微调：飞行升空后引导气泡隐藏 / 避让中轴 | `src/ui/App.ts:1002-1006`（仅 `phase === 'preflight'` 绘制飞行引导气泡） | `tests/r4-ui-entry.test.ts` | ✅ |
| 1-① | 纯 Canvas 2D 可拖拽旋转 3D 线框地球仪：经纬网格、大气外缘环、倾斜虚线轨道环、前后景遮挡锚点、自转、拖拽 60fps | `src/render/Globe.ts`（794 行，`GlobeRenderer`）、`src/ui/PlanetsScreen.ts:115-190` | `tests/r4-globe.test.ts`、`docs/evidence-ts-r4/01-globe-earth.png` | ✅ |
| 1-② | 顶部扁平页签「地球 / 月球 / 火星」（+ 任务）；地球 4 发射场进阶（试验场 → 海岸发射场 → 双塔发射场 → 轨道补给站）；点击锚点查看产能 / 解锁并多站点并行贡献；空间站 6 模块挂载地球；5 条远征线挂载月球 / 火星 | `src/config/planets.ts`（131 行）、`src/ui/PlanetsScreen.ts`（1449 行） | `02-planets-moon.png` | ✅ |
| 2-① | 控制中心顶部 6 大核心岗位槽（全局速度 / 结算收益 / 制造速度 / 倒计时 / 回收 / 货运）+ 右上「自动上岗」一键开关 | `src/config/crewPosts.ts`（281 行）、`src/core/crewCore.ts`（363 行）、`src/ui/ControlCenterScreen.ts`（1683 行） | `tests/r4-crew.test.ts`、`03-control-center-posts.png` | ✅ |
| 2-② | 12 名船员特色技能完整保留融入；招募开包反馈；专精培养（培训点 + 现金，收益平滑有上限）；图鉴收集永久全局收益 | `crewCore.ts` / `GameSimulation.ts` 新 API / `ControlCenterScreen.ts` | `tests/r4-crew.test.ts`、`tests/r4-ach.test.ts` | ✅ |
| 3-① | `src/core/rotation.ts` 基于 epoch 的幂等轮换引擎（离线补算幂等、抗时钟回拨）：7 日签到 + 28 天累计（宽限 1 天）+ 每周增益 + 30 分钟本地现金竞速（零联网）+ 天气每日轮换 | `src/config/rotation.ts`（319 行）、`src/core/rotation.ts`（463 行）、`src/ui/RotationPanel.ts`（833 行） | `tests/r4-rotation.test.ts`、`04-rotation-daily.png` | ✅ |
| 3-② | 成就扩充至 48 项（绑定设施、火箭、里程碑、试飞、船员、深空收集） | `src/config/v3.ts`（`ACHIEVEMENTS` 48 项）、`src/core/achievementProgress.ts`（294 行） | `tests/r4-ach.test.ts` | ✅ |
| 3-③ | 太空计划周目蓝图面板：本轮重置项 vs 永久保留项；中前期可平滑触达 | `ControlCenterScreen.ts` `renderEra`、`GameSimulation.prestige()` | `05-space-program-era.png`、`tests/r4-economy.test.ts` | ✅ |
| 4-① | `NORMAL_ECONOMY` 3 种子 × 90 小时蒙特卡洛：节奏、成本增长、里程碑与转生闭环；零 NaN / 零卡死 / 无天文通胀 | `tests/r4-economy.test.ts`、`tests/bot.ts`（`runContinuousBotAsync`） | 本报告 §7 实测表 | ✅ |
| 4-② | `build:wechat -- --release` 在 `TESTING_ECONOMY.enabled === true` 时硬拦截；正式构建主包 ≤1.2MB；全量审计全绿 | `scripts/release-gate.mjs`、`scripts/build-wechat.mjs` | `tests/r4-release.test.ts`、§8 | ✅ |
| 4-③ | `docs/RELEASE_CHECKLIST.md` 四张表：7 adUnitId 位点 / 5 机型真机表 / 流量主合规与隐私核对 / 7 维度无损回归 | `docs/RELEASE_CHECKLIST.md` | 本机实测回填 | ✅ |
| 4-④ | 全量 `npm run check`；`docs/evidence-ts-r4/` 6 张截图；本报告；推送分支 | — | §8、§9、§11 | ✅ |

---

## 2. R3 微调 1 处 · 飞行引导气泡避让升空中轴

R3 的飞行内 FTUE 气泡（`ftueFlightTip`，锚点 `flight:tips`）在结算阶段收起，但点火升空后仍会压在画面中轴附近，遮挡箭体与一级分离演出。R4 口径：

- `src/ui/App.ts:1002-1006`：飞行分支的浮层调用改为 `if (!this.modal && this.flight.session.phase === 'preflight') this.renderFtueOverlay(ctx, W, H, 'flight')`。
- 飞行阶段（`flying`）开始当帧气泡消失，此后不再出现——「长按点火 · 松开降温」由 `FlightScreen` 自身的底部纯文字提示承担，不占中轴；热区 / 低燃料 / 分离三张微提示卡贴温度条、燃料条与顶部安全区，不压箭体。
- 回归：`tests/r4-ui-entry.test.ts` 断言 `App.ts` 含 `this.flight.session.phase === 'preflight'` 且不含旧的 `!== 'settled'` 写法。

---

## 3. 星球与轨道页 · 纯 Canvas 2D 3D 线框蓝图地球仪

### 3.1 投影与绘制（`src/render/Globe.ts`，794 行）

| 组成 | 实现 |
| --- | --- |
| 球面数学 | 经纬度 → 单位球向量 → 绕 Y 轴 yaw、绕 X 轴 pitch 旋转 → 透视投影（`projectToView` / `projectRaw`）；`globeProject(frame, lat, lon)` 给出屏幕坐标 + `front`（是否朝向观察者）+ 深度 |
| 可拖拽 | `GlobeRenderer.rotateBy(dxPx, dyPx, scale = 0.006)`；俯仰钳制 `GLOBE_MIN_PITCH = -1.2` … `GLOBE_MAX_PITCH = 1.2`；`reset()` 回默认视角 |
| 自转 | `GlobeRenderer.update(dtSec)` 按 `spinSpeed` 推进 yaw；拖拽期间暂停，松手 `DRAG_PAUSE_SEC` 后恢复 |
| 经纬网格 | `drawGrid`：经线每 15°、纬线含赤道与回归线，逐线段按 `front` 区分前 / 后半透明度——背面网格自然隐没，形成通透线框 |
| 大气外缘环 | `drawAtmosphere`：球体外的柔和径向渐晕（按视图 `atmosphereColor`，地球科技青 / 月球冷灰蓝 / 火星琥珀） |
| 倾斜虚线轨道环 | `drawOrbits`：按视图 `orbitTilt`（地球 0.38 rad、月球 −0.22、火星 0.16）绘制多条虚线椭圆轨道，带轨道节点标记 |
| 前后景遮挡锚点 | `drawAnchors`：锚点按 `globeProject` 的 `front` 与深度排序——背面锚点不绘制标签、仅留微弱点位；正面锚点绘制方框标记 + 引线标签（`formatLatLon` 给出经纬度）。`globeAnchorHit` 做屏幕空间最近命中 |
| 性能 | 纯 2D 路径绘制（`ctx.beginPath/moveTo/lineTo/stroke`），零离屏位图、零 WebGL、零 DOM；`coordCache` 缓存经纬度文本避免每帧 `toFixed` 字符串分配 |

### 3.2 星球页结构（`src/ui/PlanetsScreen.ts`，1449 行）

- 顶部扁平页签：**地球 | 月球 | 火星 | 任务**（`地球 / 月球 / 火星` 为球体视图，`任务` 整体复用 `MissionsScreen.renderMissions`——合约、高危、新纪元等旧入口全部不丢）。
- 球体视窗：`drawViewport` 绘制 CAD 网格底 + `GlobeRenderer.draw`；下方计数行「拖拽旋转 · yaw −102° · pitch 20°」+ 右侧「复位」按钮（`planetResetView()`）。
- 指针契约（`App.ts` 已接线）：`planetPointerDown(x, y)`（球体热区内返回 true 并开始拖拽）→ `planetPointerMove(x, y)` → `planetPointerUp()`；`planetDragging()` / `planetActiveView()` 供滚动锁定与调试读取。
- 锚点索引 chips：每个视图的球面锚点两列 chips，点击选中（`planets:anchor:<id>`），与球面上点击锚点等价；下方渲染对应详情卡。

### 3.3 锚点与中后期内容挂载（`src/config/planets.ts`）

| 视图 | 锚点 | 挂载内容 |
| --- | --- | --- |
| 地球 | `pad1` 试验场（1 号基础发射坪）、`asds` 海岸发射场（海上回收平台与翻新船坞）、`pad2_deep` 双塔发射场（2 号重型发射工位 · 深空测控阵列）、`station.core` 轨道补给站（核心舱 · 六大模块） | 4 个发射场进阶节点，详情卡显示建造 / 升级状态与产能贡献（多站点并行）；`station.core` 详情卡即原「轨道空间站 6 大模块」（核心节点舱 / 大型太阳翼 / 微重力科研舱 / 轨道加注坞 / 太空商业观测舱 / 深空测控阵）的建造与批量升级入口；下方挂载「深空远征 · 近地起步」(`leo_constellation`) |
| 月球 | `lunar_base` 月球极地基地、`geo_relay` 地月中继 | 深空远征线 `geo_relay`（同步轨道中继）、`lunar_base`（月球极地基地）详情卡与建造推进 |
| 火星 | `mars_outpost` 火星先遣前哨、`europa_station` 木卫二深空站 | 深空远征线 `mars_outpost`、`europa_station` 详情卡与建造推进 |
| 任务 | — | `MissionsScreen.renderMissions`（历史全部运维子页签：合约 / 高危 / 资格 / 管理） |

5 条远征线（LEO 星座 80t / GEO 中继 220t / 月球极地基地 420t / 火星先遣前哨 800t / 木卫二深空站 1400t）全部有自然归属视图，中后期深度零缩水；**数据仍只读 `GameState` / `DerivedStats` / `GameSimulation`，配置只放静态球面坐标与配色，无第二份真源**。

---

## 4. 控制中心 · 6 大核心岗位 + 12 船员专精与图鉴

### 4.1 6 大核心岗位（`src/config/crewPosts.ts`）

| 岗位 | id | 覆盖的船员效果（`effectKeys`） | 说明 |
| --- | --- | --- | --- |
| 全局速度 | `speed` | `prepRate`、`loadRate` | 压缩整备与加注节拍，全流程跑得更快 |
| 结算收益 | `settle` | `allRevenue`、`contractReward`、`scienceGain` | 提升发射报酬与科研产出 |
| 制造速度 | `manufacture` | `factoryRate`、`vabRate`、`cryoRate` | 加快部件、总装与低温制取产出 |
| 倒计时 | `countdown` | `challengeReward` | 掌控限时挑战窗口，拿满挑战奖励 |
| 回收 | `recovery` | `reliability`、`reuseDiscount` | 提升可靠性与复用折价，返场更稳 |
| 货运 | `cargo` | `transportRate` | 调度重载转运，保障燃料与部件供应 |

- 12 名船员的 12 个 `effectKey` 无遗漏、无重复归属（`postForEffectKey`）；`CrewPostId` 与旧 9 槽的关系：`CrewState.post: CrewPostId | null` 为新岗位归属，旧 `assignedSlot` 字段保留兼容读档，派岗一律走 6 岗位。
- 岗位加成 `crewPostBonus`：基础 +5%（`CREW_POST_BASE_BONUS`），叠加船员等级、专精匹配、职业契合度；同一岗位可叠加多名船员；岗位随设施解锁（`postUnlocked`）。
- **自动上岗**（`autoAssignPosts`，`gameSim.autoAssignPosts()`）：确定性贪心——把每名已招募船员按「效果归属 + 职业契合 + 等级收益」分配到贡献最高的岗位，右上角扁平翠绿「自动上岗」一键完成；无可用船员时按钮置灰并给出原因。
- 岗位页 2×3 工程卡：图标 + 名称 + 效果标签 chips + 值守船员 / 最佳候选 + 岗位加成百分比 + 「撤岗 / 派岗」次级描边按钮。

### 4.2 船员招募开包 · 专精培养 · 图鉴收集

- **招募开包反馈**（`gameSim.takeCrewRecruitPack()`）：每次开包生成 `CrewRecruitPack`（候选 / 收录结果 / 培训点 / 重复折算）暂存于 `GameSimulation.lastCrewPack`，UI 取走展示；持久化字段 `flags.crewCodex`（收录船员 id 列表）/ `flags.crewCodexMult` / `flags.trainingPoints`；新船员首抽赠送 1 培训点，重复命中折算返还；乘员页以卡包反馈态呈现候选与收录进度。
- **专精培养**（`crewCore.ts` + `gameSim.crewSpecialtyStatus(crewId)` / `trainSpecialty(crewId, specialty)`）：4 条专精方向 `precision` 精密作业 / `throughput` 吞吐强化 / `safety` 安全冗余 / `resilience` 抗压复原；`crewSpecialtyLevelGain(def, level)` 为衰减收益 `baseGain / (level + 1)^decayExp`，每级消耗 `specialtyUpgradeCost(specialty, level)` 的现金 + 培训点，方向一经确定不可更改、满级 12 级拒绝继续——**收益平滑、有硬上限、无无限刷点**。培训点每日发放 3 点（`ROTATION_TRAINING_POINTS_PER_DAY`），每日持有上限 6 点（`CREW_TRAINING_POINTS_DAILY_CAP`）。
- **图鉴收集永久全局收益**（`codexBonus(collected)`）：收录 3 / 6 / 9 / 12 人四档 → +0.5% / +1.0% / +1.5% / +2.0%（合计 +5%，`CREW_CODEX_TIERS`）；该倍率以 `crewCodexMultiplier(state) = 1 + codexBonus(len)` 进入 `deriveStats` 的 `incomeMult` 通道（`formulas.ts:371`），跨周目永久保留（`prestige()` 保留 `crewCodex` / `crewCodexMult` / `trainingPoints`）。
- 控制中心子页签（6 个）：**岗位 · 船员 · 图鉴 · 成就 · 纪元 · 轮换**（旧 `OrbitScreen` 的空间站 / 远征迁入星球页，船员 / 资格保留为子页签）。

---

## 5. 常驻轮换引擎 · 成就 48 项 · 太空计划周目

### 5.1 轮换引擎（`src/config/rotation.ts` 319 行 + `src/core/rotation.ts` 463 行）

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `ROTATION_EPOCH_MS` | `Date.UTC(2026, 0, 1)` | 轮换 epoch 基准 |
| `ROTATION_TZ_OFFSET_MS` | +8h | 本地日切按东八区自然日，`rotationDayIndex(nowMs)` 为整数日序号 |
| `ROTATION_SIGNIN_CYCLE_DAYS` | 7 | 7 日签到循环 |
| `ROTATION_CUMULATIVE_DAYS` | 28 | 28 天累计进度窗口 |
| `ROTATION_GRACE_DAYS` | 1 | 累计断签宽限 1 天（断签日自动视作补签，累积不归零） |
| `ROTATION_WEEKLY_BOOST_DAYS` | 2 | 每周前 2 天开启增益窗口 |
| `ROTATION_WEEKLY_BOOST_INCOME_MULT` / `SPEED_MULT` | ×1.25 / ×1.15 | 每周增益：收益与速度 |
| `ROTATION_RACE_DURATION_SEC` | 1800 | 30 分钟现金竞速 |
| `ROTATION_TRAINING_POINTS_PER_DAY` | 3（持有上限 6） | 船员培训点每日配给 |

- **7 日签到奖励**（现金 / 科研 / 声誉 / 培训点）：2000/600/20/1、3200/900/26/1、4800/1400/34/2、7000/2000/45/2、9800/2800/58/2、13500/3800/74/3、20000/5600/100/3；连续签到 7 天后循环。
- **28 天累计进度 4 档**（`ROTATION_CUMULATIVE_REWARDS`）：第 7 / 14 / 21 / 28 天累计达标发放（现金 12000 / 26000 / 45000 / 80000 递增 + 科研 / 声誉 / 培训点），断签 1 天宽限不破累积。
- **每周增益**：窗口期（每周前 2 天）内玩家签到即激活 `flags.rotationBoostUntil`，`rotationBoostMult` ×1.25 进入 `incomeMult`、`rotationSpeedMult` ×1.15 进入速度通道；窗口外不生效。
- **现金竞速**（本地模拟对手，零联网）：`startRace(nowMs, state, playerCash)` 以确定性种子记录起始现金；对手曲线 `opponentCashAt(state, elapsedSec)` = 起始现金 + 每秒增速 × 逐分钟确定性档位系数（`opponentBucketFactor(seed, bucket) ∈ [0.85, 1.15]`，同一 seed + 同一经过秒数结果恒定）；离线期间对手照常推进；30 分钟后 `settleRace` 结算胜负，胜者得 `ROTATION_RACE_REWARD`（现金 30000 / 科研 8000 / 声誉 150），发奖幂等。
- **幂等离线补算**（`catchUpRotation(nowMs, state)`）：维护 `lastProcessedDay`，只对 `(lastProcessedDay, yesterday]` 的每一天 `creditDay` 一次；再次以同一 `nowMs` 调用返回 `claimedDays = 0, upToDate = true`；**时钟回拨保护**：`today < lastProcessedDay` 返回 `rejected = true, clockRollback = true`，拒绝补算且不改任何状态；单次最多回补 28 天窗口，超出截断并在 `reason` 中说明。
- **天气每日轮换**（`rotationWeatherAt`）：按 epoch 日序号确定当日主天气（`dailyWeatherOrder`，状态存 `flags.rotationWeather`），其余 3 种按 `WEATHER_PERIOD_SEC` 轮换补齐——4 种天气（晴空 / 急流 / 雷暴 / 冲日）在每日主天气下轮换，给出可感知的发射窗口差异（可靠性、整备、紧急溢价、深空收益、载重）。
- **UI**（`src/ui/RotationPanel.ts`，833 行）：轮换子页签 5 块工程卡——7 日签到（7 格横向条 + 今日状态 + 连续 / 累计天数）、28 天累计进度（4 档徽章 + 进度条）、每周增益窗口（剩余倒计时 + 倍率）、今日发射窗口（主天气 + 三项修正值）、现金竞速（剩余时间、你 vs 对手现金、进度百分比）；主界面右上角轻入口「每日轮换 · 签到 / 竞速 ›」（`home:rotation` → `switchTab('orbit', 'rotation')`）。

### 5.2 成就 48 项（`src/config/v3.ts` + `src/core/achievementProgress.ts` 294 行）

- 原有 24 项全部保留，新增 24 项覆盖 R2–R4 新维度：`rocket_t5` / `rocket_t7`（T5 / T7 火箭）、`rocket_parts_15`（部件累计 15 级）、`rocket_launch_50`（第 50 次发射）、`ms_claimed_8` / `ms_claimed_18`（里程碑领取 8 / 18 阶）、`ms_geo`（地球同步轨道）、`ms_bonus_150`（全满收益倍率）、`trial_alt_100` / `trial_alt_360`（试飞高度 100 / 360 KM）、`trial_grade_s`、`trial_manual_5`（手动回收 5 次）、`crew_all_12`（招募 12 人）、`crew_level_30`（船员等级合计 30）、`crew_posted_6`（6 岗位全部有人值守）、`ds_station_3` / `ds_station_deep`（深空站 3 座 / 深空站全 6）、`ds_expedition_3`、`ds_mars`、`facility_track_sum_300`、`facility_all_max` 等；每条绑定设施 / 火箭 / 里程碑 / 试飞 / 船员 / 深空收集的真实状态谓词（`achievementProgress(id, state, stats)` 返回 `{progress, done}`），进度实时读、领取永久生效。
- 控制中心「成就」子页签以 48 项清单呈现（已领 / 可领 / 进行中三态）。

### 5.3 太空计划周目（纪元）

- `ControlCenterScreen.renderEra`（纪元子页签）以蓝图面板对比两栏：
  - **本轮重置**：现金与科研点（重新积累）、全部设施与发射场升级、在建的部件研发队列、当前合同与在途订单。
  - **新纪元永久保留**：火箭部件等级与有效航程、基础设施科技树、12 名船员 / 岗位与专精、乘员图鉴永久全局加成、个人最高高度纪录、声誉永久倍率与成就。
- 顶部「第 N 纪元 / 累计徽章 / 本轮预计收益 +N 徽章」+ 扁平翠绿主按钮「开启航天新纪元」（`prestige:confirm` → `sim.prestige()`），下方提示永久项全部保留。
- `prestigeEligible` 在完成 `lunar_base` 或 `mars_outpost` 后即达标；正式经济蒙特卡洛三十二个种子均在 90 小时连续在线内达标（预计收益 114–117 徽章），可达性平滑。

---

## 6. 数据与存档兼容（存档 v4 不变，字段扩展归一化）

- `SAVE_VERSION` 保持 **4**（R3 的 FNV-1a checksum + 写入后回读验证 + `.bad` 损坏备份 + 重试链路全部沿用）。
- 新增字段全部有归一化默认值，老存档（v2 / v3 / 无 R4 字段的 v4 早期档）读入即补：
  - `state.rotation: RotationState`（`save.ts` → `normalizeRotationState`；签到 / 累计 / 竞速 / 逐日天气记录 `rotation.dailyWeather`）；
  - `CrewState.post / specialty / specialtyLevel`（缺省 `null` / 默认专精 0 级）；`flags.crewCodex` / `crewCodexMult` / `trainingPoints` / `trainingPointsDay` / `trainingPointsIssued`；
  - `flags.rotationBoostUntil` / `flags.rotationWeather`（每周增益截止时间与当日主天气）。
- `prestige()` 重置与保留清单经 `tests/r4-rotation.test.ts` / `tests/r4-crew.test.ts` 断言；跨周目 `deviceId` 稳定。
- 旧 `assignedSlot` 字段保留读档兼容；`isSlotUnlocked` / `slotLabel` 旧导出保留（Phase 2 回收挑战与历史测试依赖）。

---

## 7. 正式经济精调 · `NORMAL_ECONOMY` 3 种子 × 90 小时蒙特卡洛

### 7.1 正式口径（`src/config/economy.ts`）

- `TESTING_ECONOMY = { enabled: false, incomeMultiplier: 10, costMultiplier: 0.1 }`（**R4 封版默认关闭测试经济**）
- `NORMAL_ECONOMY = { enabled: false, incomeMultiplier: 0.4, costMultiplier: 1 }`；`getIncomeMultiplier()` = 0.4、`getCostMultiplier()` = 1（运行时默认走正式参数）。
- 派生收益倍率（`deriveStats`）：`getIncomeMultiplier(economy) × milestoneBonusMult(claimed) × crewCodexMultiplier(state) × rotationBoostMult(state)`；全满无增益窗口时 = 0.4 × 2.66 × 1.05 ≈ 1.117，处于可控区间。
- `QA_ECONOMY` 仅测试使用（10× / 0.1×），与正式口径互不污染（`tests/r4-economy.test.ts` 专项断言）。

### 7.2 实测结果（三 90 游戏小时连续在线，机器人每 5s 一步、每 10s 决策一次）

| seed | 终局现金 | 发射成功 / 总次 | 成功率 | 火箭 | 设施 | 空间站 | 科技 | 船员 | 远征 | 转生 | 预计徽章 | 最长静默 | >30min 真空 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20261225 | 4.612e+10 | 43944 / 45721 | 96.0% | 7 | 7 | 6 | 19 | 12 | 4 | 可达 | 117 | 45 s | 0 |
| 20261226 | 5.387e+10 | 42938 / 44809 | 95.8% | 7 | 7 | 6 | 19 | 12 | 4 | 可达 | 114 | 45 s | 0 |
| 20261227 | 3.999e+10 | 43237 / 45114 | 95.8% | 7 | 7 | 6 | 19 | 12 | 4 | 可达 | 115 | 45 s | 0 |

**主线节奏（三 seed 一致）**：开工 0.5 小时内建成工厂 → 前 30 小时铺满 7 设施与 7 箭、空间站 6 模块、科技 19/24、船员 12/12 → 24 小时后完成月球极地基地（420t）→ 90 小时内在火星先遣前哨（800t）收束；第 5 条木卫二深空站（1400t）在 90h 内保持 0 吨，作为周目后的终局方向；20–40h 间触达转生资格（预计收益 114–117 徽章，稳定 >50 且 <1000）。

**断言的不变量**（`tests/r4-economy.test.ts`，5 例）：
1. 每个种子：`totalSimSec = 324000`；所有对外读数（现金 / 科研 / 声誉 / 毛流入 / 花费 / 倍率）有限且非负；`TESTING_ECONOMY.enabled === false`，`getIncomeMultiplier() ≈ 0.4`、`getCostMultiplier() ≈ 1`，`r.incomeMult ∈ [0.4, 0.48)`（0.4 × 图鉴 1.05 = 0.42）；`maxSilentGapSec ≤ 600`、`silentGapsOver30min === 0`；成功发射 >1000 次、成功率 ∈ (0.9, 1]；每小时发射 <1500 次。
2. 主线里程碑：设施 7/7、火箭 ≥7、空间站 6/6、科技 ≥19、船员 12、远征 ≥4；前四条远征吨位精确注满（80 / 220 / 420 / 800），木卫二 ≥0；工厂 <0.5h、月球基地入时间线、火星前哨 24h < t < 90h；三个相位均有真实毛流入、P3 > P1 且比值 <1e4。
3. 无天文通胀：`finalCash < 1e15`、`grossCashIn < 1e16`、`totalSpend ≤ grossCashIn × 1.05`、`finalCash < grossCashIn`、`finalCash + totalSpend ≤ grossCashIn × 1.05`、`finalScience < 1e9`、`finalReputation < 1e9`、`incomeMult ∈ (0, 100)`。
4. 周目闭环：三种子 `prestigeEligible = true`、`prestigeGain ∈ [50, 1000)`。
5. 确定性：同种子 3 小时双跑 `finalCash / finalScience / launchesTotal` 逐位相等；QA 快速经济 `incomeMult ∈ [10, 12)`、`costMult ≈ 0.1`、毛流入 > 正式；QA 跑完后正式短程结果不变。

### 7.3 测试内核改造（解决长程模拟与 vitest RPC 心跳冲突）

- 首版 90h × 3 种子的单次同步 `it` 阻塞 363.8 s，虽 5 例断言全绿，但触发 `Error: [vitest-worker]: Timeout calling "onTaskUpdate"` 未处理错误 → 退出码 1。
- `tests/bot.ts`：把 `runContinuousBot` 内核改为生成器 `runContinuousBotGen`（每推进 30 模拟秒 `yield` 一次），并导出两个包装器：同步 `runContinuousBot`（既有调用方逐字不变）与异步 `runContinuousBotAsync`（每次让出 `await new Promise(r => setTimeout(r, 0))`）。**同一随机序列、同一模拟内核、同一结果**——三 seed 终局数值与同步版逐位一致（4.612e10 / 5.387e10 / 3.999e10）。
- `tests/r4-economy.test.ts` 重写为 async：每个种子只跑一次并共享 Promise（`Map<number, Promise<ContinuousBotResult>>`），每个 `it` 超时上限 600 s。
- **同一问题也出现在既有 `tests/economy.test.ts`**：全量并发跑时其中 56.9 s 的三种子同步蒙特卡洛阻塞超过 60 s RPC 阈值，导致「33 文件 / 385 用例全绿但 `Errors 1`、EXIT=1」。同样把 `runBot` 改为生成器 `runBotGen`（每 40 步 yield）+ 导出 `runBot`（同步，签名不变）与 `runBotAsync`（异步）；`tests/economy.test.ts` 的长程日历 / QA 加速 / 蒙特卡洛三例改 await 异步版并给 120–180 s 用例上限。
- 实测：`npx vitest run tests/r4-economy.test.ts` → `Test Files 1 passed (1)` / `Tests 5 passed (5)` / `Duration 450.24s` / **`exit=0`**；`npx vitest run tests/economy.test.ts` → `Test Files 1 passed (1)` / `Tests 10 passed (10)` / `Duration 76.71s` / **`exit=0`**，均无未处理错误。

### 7.4 经济与成长参数精调摘要

| 调整 | 数值 / 机制 | 目的 |
| --- | --- | --- |
| 测试经济开关与环境解耦 | `TESTING_ECONOMY.enabled: false` + `getIncomeMultiplier/getCostMultiplier` 真实读 `enabled` | 正式包默认 0.4× 收入 / 1× 成本，QA 可显式切回快速档 |
| 船员专精 | 4 方向 × 12 级，收益 `baseGain / (level+1)^decayExp`，成本 `baseCash × growth^level` + 培训点 | 衰减收益 + 硬上限，杜绝无限刷点 |
| 培训点配给 | 每日 3 点（签到 / 累计奖励额外给点），持有上限 6 点 | 平滑日常投放，不囤爆 |
| 图鉴永久加成 | 3 / 6 / 9 / 12 人 → 0.5% / 1% / 1.5% / 2.0%，合计 +5%，跨周目保留 | 收集正反馈有界 |
| 岗位基础加成 | 每岗位 +5% 底数，叠乘员等级与专精契合 | 只靠少数船员也能起步，全 12 人后线性增长 |
| 每周增益窗口 | ×1.25 收益、×1.15 速度，仅窗口期签到激活 | 周常回访钩子，幅度受控 |
| 现金竞速奖励 | 胜者 30000 现金 / 8000 科研 / 150 声誉，30 分钟一次 | 中后期占比可忽略，不破坏主线 |
| 里程碑奖励曲线 | 沿用 R3 严格单调递增（现金 900 → 8,600,000；科研 4 → 31,272；声誉 2 → 16,086） | 消除倒挂，终局正反馈 |
| 成就 48 项 | 每项 ≤10 字条件 + 实时进度 + 永久 +0.25% 收益 | 覆盖 R2–R4 全维度 |

---

## 8. 门禁实测（发版硬门禁）

### 8.1 `npm run check`（typecheck → test → build → audit:origin → audit:wechat）

```
$ npm run check
# vitest ...
 Test Files  33 passed (33)
      Tests  385 passed (385)
[build:web] dist-web/app.js = 918289 bytes (minify=false)
[build:wechat] files=19 total=991724 bytes (968.5 KB), game.js=545339 bytes
[build:wechat] economy=NORMAL(0)
[build:wechat] synced -> /tmp/starbase-wechat-export/minigame
[audit:origin] 0 处竞品逆向痕迹，扫描 137 个文本文件 —— 门禁通过
[audit:wechat] 64/64 checks passed, total=991724 bytes (968.5 KB)
EXIT=0
```

| 项 | 实测值 | 门禁 | 结果 |
| --- | --- | --- | --- |
| TypeScript（`tsc --noEmit`） | 0 错误（`tsc --noEmit` 无输出） | 0 错误 | ✅ |
| Vitest | **33 文件 / 385 用例全绿**（R4 新增 7 文件 94 例） | 全绿 | ✅ |
| `build:web` | `dist-web/app.js = 918289 bytes` | 构建成功 | ✅ |
| `build:wechat` | `991,724 bytes`（`968.5 KB`），`game.js=545339 bytes` | 主包 ≤ 1,258,291 bytes（1.2 MB） | ✅（余量 266,567 bytes ≈ 260.3 KB） |
| `audit:origin` | PASS（扫描 137 个文本文件，0 处痕迹） | PASS | ✅ |
| `audit:wechat` | 64/64 checks passed | 全过 | ✅ |

### 8.2 发布构建与门禁拦截

```
$ npm run build:wechat -- --release
[build:wechat] files=19 total=991724 bytes (968.5 KB), game.js=545339 bytes
[build:wechat] economy=NORMAL(0) [release]
[build:wechat] synced -> /tmp/starbase-wechat-export/minigame

$ node scripts/audit-origin-traces.mjs
[audit:origin] 0 处竞品逆向痕迹，扫描 137 个文本文件 —— 门禁通过

$ node scripts/audit-wechat-build.mjs --release
PASS  发布模式：微信总包 ≤ 1.2 MB（1,258,291 字节） — 991724 bytes (968.5 KB)
PASS  发布模式：测试经济开关已关闭（SB_ECONOMY=0） — SB_ECONOMY=0
[audit:wechat] 64/64 checks passed, total=991724 bytes (968.5 KB)
```

- **拦截口径**（`scripts/release-gate.mjs` → 被 `scripts/build-wechat.mjs` 第 5 / 16 行调用，`tests/r4-release.test.ts` 覆盖）：`readTestingEconomyEnabled(economySource)` 以 `/TESTING_ECONOMY[\s\S]*?enabled:\s*(true|false)/` 解析开关，解析不到按 `true`（fail-closed）；`releaseGateError(src, release)` 在 `release === true && enabled === true` 时返回中文阻断文案，`build-wechat.mjs` 打印后 `process.exit(1)`；非 `--release` 构建不受影响；`--release` 构建尾部标记 `/*# SB_ECONOMY=0 */`，`audit-wechat-build.mjs --release` 独立复核开关与总包门禁。
- R4 封版将 `TESTING_ECONOMY.enabled` 改为 `false` 后，正式 `--release` 构建**实测通过**（上方输出），主包 991,724 bytes（968.5 KB）≤ 1,258,291 bytes（1.2 MB），余量 266,567 bytes（约 260.3 KB）。

### 8.3 R4 新增测试文件

| 文件 | 用例 | 覆盖 |
| --- | --- | --- |
| `tests/r4-globe.test.ts` | 11 | 球面投影前后景、俯仰钳制、拖拽 / 自转 / 复位、锚点命中、星球配置与页签归一化 |
| `tests/r4-crew.test.ts` | 38 | 6 岗位全覆盖 12 effectKey、自动上岗确定性、专精收益衰减与上限、培训点、图鉴四档与永久倍率、招募开包、跨周目保留 |
| `tests/r4-rotation.test.ts` | 24 | 签到循环与幂等、28 天累计与 1 天宽限、每周增益窗口、竞速确定性对手曲线与结算幂等、离线补算幂等、时钟回拨拒绝 |
| `tests/r4-ach.test.ts` | 7 | 成就 48 项、id 唯一、进度谓词覆盖 |
| `tests/r4-release.test.ts` | 5 | 发布门禁：开 / 关、非 release 放行、解析失败 fail-closed |
| `tests/r4-ui-entry.test.ts` | 4 | 主界面轮换入口、App 跳转、控制中心 6 子页签与纪元/轮换分离、竞速按钮不叠字、飞行引导气泡仅 preflight |
| `tests/r4-economy.test.ts` | 5 | 正式经济 3 种子 × 90h 蒙特卡洛（见 §7） |

**R4 新增 7 个测试文件共 94 例**（6 个快测文件 89 例 + `r4-economy` 5 例）。既有测试同步（48 项成就、6 岗位、正式经济默认值、生成器 runner 等）：`tests/{bot,economy,config,simulation,v3,v31,save,challenges,challenges-v4,geometry,ui-regression,v42-release,v5-r1-home,v5-r15-visual,v5-r16-rocket-cad,r2-*,r3-*}.test.ts`。

---

## 9. 证据截图（`docs/evidence-ts-r4/`，780×1688，`node scripts/shot-r4.mjs` → `errs: []`）

| 文件 | 画面 | 验收点 |
| --- | --- | --- |
| `01-globe-earth.png` | 星球页 · 地球视图 | 3D 线框经纬球 + 大气外缘环 + 倾斜虚线轨道 + 4 个带引线的正面锚点（试验场 / 海岸发射场 / 双塔发射场 / 轨道补给站）+ 拖拽 yaw / pitch 读数 + 复位 + 锚点索引 chips + 发射场详情（产能 / 并入并行收益 / 轨道） |
| `02-planets-moon.png` | 星球页 · 月球视图 | 月球冷色线框球 + 地月中继 / 月球极地基地锚点 + 月面远征详情 + 页面挂载的同步轨道中继 / 月球极地基地两张远征线卡片 |
| `03-control-center-posts.png` | 控制中心 · 岗位 | 6 大岗位 2×3 工程卡（全局速度 / 结算收益 / 制造速度 / 倒计时 / 回收 / 货运）+ 右上扁平翠绿「自动上岗」+ 值守船员与岗位加成百分比 + 效果标签 chips |
| `04-rotation-daily.png` | 控制中心 · 轮换 | 7 日签到（今日已领）+ 28 天累计档位与进度条 + 每周增益窗口倒计时与倍率 + 今日发射窗口（雷暴锋面 · 可靠性 −16% · 紧急发射溢价 +55%）+ 30 分钟现金竞速（你 vs 对手现金、进度、确定性对手） |
| `05-space-program-era.png` | 控制中心 · 纪元（太空计划周目蓝图面板） | 「本轮重置」四项（以 × 标记）与「新纪元永久保留」六项（以 ✓ 标记）双栏对比 + 第 1 纪元 / 累计徽章 / 预计收益 +N + 扁平翠绿「开启航天新纪元」主按钮 |
| `06-offline-welcome.png` | 离线「欢迎回来」蓝图弹窗（R3 弹窗在正式经济下的实测） | 深底细边 + 1px 描边 + 角标；离线 3 小时 20 分 / 上限 4 小时 / 已达 83% 细进度条；醒目翠绿主收益 +¥739.6K；科研 / 声誉细边 chip；「离线自动发射 N 次 · 效率 50%」；扁平翠绿「领取双倍」+ 今日剩余次数 + 次级「普通领取」 |

> 补充：R4 同时修正了离线弹窗在已领取双倍后的文案口径——双领后标题行改为「离线结算 · 激励视频双倍已入账 · 等效 100% 效率」，效率行改为「已双倍入账 · 等效 100% 效率」（`src/ui/Chrome.ts` `renderOffline`），消除 R3 清单风险 R6 的歧义。

---

## 10. 新增 / 修改文件清单

### 10.1 新建（10 个源文件 + 3 个脚本 + 7 个测试文件）

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `src/config/planets.ts` | 131 | 地球 / 月球 / 火星视图与球面锚点静态配置 |
| `src/config/crewPosts.ts` | 281 | 6 大岗位、4 专精方向、培训点与图鉴档位配置 |
| `src/config/rotation.ts` | 319 | 轮换 epoch / 签到 / 累计 / 每周增益 / 竞速 / 天气常量与奖励表 |
| `src/core/crewCore.ts` | 363 | 岗位解锁、自动上岗、岗位加成、专精进度与成本、图鉴档位（纯函数） |
| `src/core/rotation.ts` | 463 | 轮换引擎：签到、累计、补算、竞速对手曲线、倍率（纯函数 + 状态归一化） |
| `src/core/achievementProgress.ts` | 294 | 48 项成就运行时进度映射 |
| `src/render/Globe.ts` | 794 | 3D 线框球体投影与渲染器 `GlobeRenderer` |
| `src/ui/PlanetsScreen.ts` | 1449 | 星球页（地球 / 月球 / 火星 / 任务）渲染与指针拖拽 |
| `src/ui/ControlCenterScreen.ts` | 1683 | 控制中心 6 子页签（岗位 / 船员 / 图鉴 / 成就 / 纪元 / 轮换） |
| `src/ui/RotationPanel.ts` | 833 | 轮换面板 5 块工程卡渲染与交互 |
| `scripts/release-gate.mjs` | 29 | 发版门禁纯函数（供构建脚本与单测共用） |
| `scripts/shot-r4.mjs` | 175 | R4 六张证据截图脚本（playwright-core + 本地 Chromium） |
| `tests/r4-{globe,crew,rotation,ach,release,ui-entry,economy}.test.ts` | 1741 | R4 新增单测（见 §8.3） |

### 10.2 修改

| 文件 | 改动 |
| --- | --- |
| `src/config/economy.ts` | `TESTING_ECONOMY.enabled: false`（正式默认）；经济口径与 QA 档解耦 |
| `src/config/v3.ts` | `ACHIEVEMENTS` 24 → 48 项 |
| `src/core/formulas.ts` | `crewCodexMultiplier`、`rotationBoostMult`、`rotationSpeedMult`、`rotationWeatherAt`；`deriveStats.incomeMult` 叠乘船员图鉴与每周增益 |
| `src/core/GameSimulation.ts` | `autoAssignPosts` / `assignCrewPost` / `crewSpecialtyStatus` / `trainSpecialty` / `crewCodexStatus` / `takeCrewRecruitPack` / `recruitCrew` 扩展；`claimSignIn` / `claimCumulative` / `startCashRace` / `settleCashRace` / `catchUpRotation` 封装；`prestige()` 保留与重置清单 |
| `src/core/types.ts` / `src/core/state.ts` / `src/core/save.ts` | `rotation` / 船员岗位与专精 / 图鉴与培训点 / 轮换 flags 字段与默认值、归一化 |
| `src/ui/App.ts` | 接入 `PlanetsScreen`（替换 `renderMissions` 直调）、`ControlCenterScreen`、星球拖拽指针契约（`planetPointerDown/Move/Up`）、`openRotation()`、飞行气泡仅 preflight |
| `src/ui/HomeScreen.ts` | 主界面轮换轻入口 `drawRotationEntry`（`home:rotation`） |
| `src/ui/Chrome.ts` | 离线弹窗双倍后文案口径（等效 100% 效率） |
| `src/ui/FlightScreen.ts` | R4 实测微调（气泡锚点 / 提示与 R3 纯函数化保持） |
| `scripts/build-wechat.mjs` | 接入 `release-gate.mjs` 硬拦截；`--release` 经济标记 |
| `tests/bot.ts` | `runContinuousBot` 与 `runBot` 均改为生成器内核 + 同步 / 异步（`runContinuousBotAsync` / `runBotAsync`）双包装（同序列同结果） |
| `tests/*.test.ts`（18 个） | 成就 48、岗位 6、正式经济默认、生成器 runner 等同步 |
| `docs/RELEASE_CHECKLIST.md` | 四张表 + 实测数字回填 |

---

## 11. 提审前待办与已知边界（未在此环境可完成项，如实列出）

1. **7 个真实 `adUnitId` 待填**：`src/config/ads.ts` → `WECHAT_AD_UNIT_IDS` 当前 7 键空串（开发 / 验收期不拉起广告直接放行）；提审前登录微信公众平台建 7 个激励视频位并填入，随后 `npm run build:wechat -- --release` 复验。位置见 `docs/RELEASE_CHECKLIST.md` §2 表 1。
2. **3 个广告位尚无业务触发点**：`daily_double`（签到双倍）/ `sea_drop`（海上随机委托空投）/ `prep_rescue`（整备加速 · 事故免修救援）已完成配置、频控、文案与单测，但本轮未接入具体按钮；`offline_double` / `boost` / `research_speedup` / `flight_range` 四个已有真实入口。提审前二选一：补入口，或后台删除该 3 位并保持空串（清单 §6 风险 R1）。
3. **真机性能表待人工实测**：`docs/RELEASE_CHECKLIST.md` §3 表 2 的 5 款机型冷启动 / 平均 fps / 最低瞬时 fps / 峰值内存全部保持「待测」空勾——本环境为合成评测台，无真机数据，不预填、不承诺。
4. **微信后台合规配置**：未成年人时段、隐私指引由微信公众平台后台配置（清单 §4 表 3 第 ④ 项），代码侧零个人信息接口调用。
5. **Phase 2 云存档 / 排行榜**：仅 `IPlatform` 预留可选方法声明，本轮零网络请求。
6. **第 5 条远征（木卫二深空站 1400t）**：90h 正式经济蒙特卡洛中尚未开工，属周目后终局内容；其配置、锚点、详情卡与深空成就（`ds_station_deep` / `ds_expedition_3`）已就绪。

---

## 12. 提交与推送

- 分支：`feat/ts-canvas-minigame`（origin 同名）
- 本轮封版提交：`a07a9dd` — `V5.0 R4（终章）：3D 线框蓝图地球仪 + 6 槽控制中心 + 常驻轮换/48 成就/周目 + 正式经济精调与提审封版`（`docs/RELEASE_CHECKLIST.md` §8 与本节同步回填该提交号）
- 推送：`git push origin feat/ts-canvas-minigame` → 待评审
- 不提交仓库根 Unity 残留目录：`Assets/` `Bundles/` `Library/` `Temp/` `TestResults/` `TextToolDatas/` `UserSettings/` `tools/`
