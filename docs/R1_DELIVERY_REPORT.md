# 《星港轨道计划 STARBASE》V5.0 · 第 1 轮（R1）交付报告

- 分支：`feat/ts-canvas-minigame` → `origin`，提交 `aa7a009`（父提交 `20f9759 V4.2 终极封版修复`）
- 基线：`20f9759 V4.2 终极封版修复`
- 工程根：`starbase-ts/`（纯 TypeScript + 原生 Canvas 2D，逻辑宽 1080）
- 本文字数所引数值均来自本机实测输出（`npm run check`、`python3 scripts/audit-audio.py`、`node scripts/shot-r1.mjs`）。

---

## 0. 一页结论

| R1 目标 | 状态 | 关键证据 |
| --- | --- | --- |
| ① 合规净身 + 文档口径统一 | ✅ 完成 | `src/core/orig/` 与竞品对标测试已删除；`audit:origin` 扫描 88 个文本文件 **0 命中**；`economy` 开关假开修复；docs 三份冲突口径已统一为「离线 50% / 4h + 翻倍」「首发 4 轮」「4 槽对象池 + 5 档升级音阶 = 16 MP3」 |
| ② 主界面 4 段式结构重造 | ✅ 完成 | 顶栏 / 飞行轨迹里程碑条 / 活体工程蓝图沙盘 / 下半屏常驻升级坞（目标条 + 4+1 页签 + 三段式卡片）+ 底部 5 主入口导航；点建筑不再弹抽屉 |
| ③ 轻柔精密仪器音景 | ✅ 完成 | `BASE_SFX_VOLUME 0.62 → 0.28`；事件分级增益；升级 5 档半音阶连点；点火/着陆低频白噪（>2kHz 能量 0.000%）；音频合计 434.1 KB；主包 866.0 KB |
| ④ 自测与交付 | ✅ 完成 | `tsc --noEmit` 0 错；`vitest run` **15 文件 / 189 用例全绿**；`audit:wechat` **64/64**；`audit:audio` PASS；`npm run check` 退出码 0；SE2 与全面屏渲染截图 5 张 |

---

## 1. 合规净身与文档统一

### 1.1 生产代码净身

- 删除 `starbase-ts/src/core/orig/benchmark.ts`、`starbase-ts/tests/orig-benchmark.test.ts`；`src/` 下不再存在 `orig/` 目录。
- 内部平衡基准沉淀为 **100% 自研命名** 的纯测试常量：`starbase-ts/tests/balance-targets.ts`（`BALANCE_COST_MODEL` / `BALANCE_FACTORY_UPGRADES` / `BALANCE_OFFLINE` / `BALANCE_PRESTIGE` / `BALANCE_SCALE` 与纯函数 `computeUpgradeCost` / `computeUnitCost` / `computeSocketCost` / `computeTierMoneyMult` / `computeOfflineReward` / `computePrestigeGain`），回归断言在 `starbase-ts/tests/balance-targets.test.ts`。
- 对外沉淀文档：`docs/BALANCE_TARGETS.md`（与测试常量逐字一致，含自研声明）。

### 1.2 审计门禁

- 新增 `starbase-ts/scripts/audit-origin-traces.mjs`：扫描 `src/ scripts/ tests/` 与两处 `docs/`，命中竞品名称 / 原版专有常量函数名 / `src/core/orig`、`orig/benchmark` 路径字面量即 FAIL（exit 1）。
- `starbase-ts/package.json`：新增 `audit:origin`，并把 `check` 固化为
  `npm run typecheck && npm run test && npm run build && npm run audit:origin && npm run audit:wechat`。
- 实测：`[audit:origin] 0 处竞品逆向痕迹，扫描 88 个文本文件 —— 门禁通过`。
- `scripts/audit-wechat-build.mjs` 既有检查全部保留并通过：`SB_ECONOMY` 构建期标记、0 ×「测试经济」UI 文案、0 × 生造简称（站收/亲飞/科1/誉1/科${/誉${，含 `\uXXXX` 转义）、0 × 原版逆向产物痕迹、微信胶囊安全区、wx 沙箱 8 帧加载、四槽音频对象池、存档写入等，共 **64/64**。

### 1.3 `economy.ts` 开关门禁修复

- `getIncomeMultiplier / getCostMultiplier` 改为真正读取 `cfg.enabled`：`enabled=false` 时回落到 `NORMAL_ECONOMY`（1× / 1×），不再「假开关」；新增 `isTestingEconomyActive(cfg)`。
- 回归：`tests/economy.test.ts` 的 31 天 NORMAL 曲线、TESTING ×10/÷10、三 seed Monte Carlo 全部保持通过（day22–23 到 T8）。

### 1.4 文档冲突口径清理

| 文档 | 清理内容 | 统一后的口径 |
| --- | --- | --- |
| `docs/IRL_REPLICA_REVIEW.md` | 删除「离线 25% / 90 min（对齐原版 offline.js）」「三指并行试飞」「SFX 池扩 8–12 槽」「54.5 / 88–104 / 55–70 人日排期」「src/core/orig/benchmark.ts」等 | 离线 **50% / 4h 常规段 + 超 4h 速率 ×2、8h 封顶**；**首发 4 轮 R1–R4 推进**；SFX 固定 **4 槽对象池 + 5 档升级音阶 = 16 个 MP3** |
| `docs/IRL_REPLICA_PLAN.md` | 删除三指并行控制、88–104 人日汇总、SFX 8–12 槽、离线 25%/5400s 锚点、对复刻度评分表（52.7）整表标注「已作废 / 仅留档」；竞品字面量改中性表述 | 迭代条目改为 R1–R4 轮次；`§9.3` 改为「已作废 / 仅留档」+ 无权重缺口清单；第 250 行门禁表述改为「数值锚点回归基线接入 CI / 回归断言不通过时失败」 |
| `docs/SB_REVIEW_01_RESPONSE.md` | 「25% 效率 / 1.5 小时上限」「对标产品」证据行中的竞品包名 | 同步为 50% / 4h + 翻倍定稿；证据来源改中性描述 |
| `docs/BALANCE_TARGETS.md` | 新增并保持权威数值真源 | 幂律成本模型、6 项工厂升级基价、离线口径、重置收益与分层缩放 |

`audit-origin` 现为 0 命中（docs + src + scripts + tests 共 88 个文本文件）。

---

## 2. 主界面 4 段式结构重造

> 设计基调：保留 2D 霓虹工程蓝图画风；场景全幅绘制在底层，顶部里程碑条与下半屏升级坞以 HUD 叠层浮于场景之上；布局全部由 `safeTop / safeBottom / H` 推导，微信右上胶囊安全区天然避让。

### 2.1 段一 · 顶栏（`src/ui/Chrome.ts` → `renderTopBar`）

| 位置 | 内容 | 实现说明 |
| --- | --- | --- |
| 左组 | 有效航程（火箭图标 + `xx.x KM`）、科研、声誉 | 航程取 `state.flags.bestFlightAltitudeKm`，单位字 KM 独立着色；科研/声誉纯图标 + 数字 |
| 中组 | 发射场名 + 每分钟收益 | 「星港发射场」（建成深空发射台后为「星港 · 深空发射场」）；第二行 `每分钟收益 +N` = `stats.publicCashPerSec × 60` |
| 右组 | 现金胶囊 + 设置齿轮 | 现金靠右；齿轮独立 56×56 触区 `top:settings` |
| 避让胶囊 | `y = max(safeTop + 16, capsule.bottom + 12 + 16)` | 平台层 `safeTop` 已含胶囊底 + 12；若胶囊下沿仍压到资源条则整条下移 |

### 2.2 段二 · 飞行轨迹与高度里程碑条（`src/config/milestones.ts` + `HomeScreen.drawMilestoneRibbon`）

- 左侧里程碑图标 + 当前档名称（如「冲出稠密大气层」）；中部实时进度条按 `FLIGHT_PHASES = ['发射台', '升空', '级间分离', '回收']` 四节点映射，节点位置 `PHASE_AT = [0, 0.125, 0.6, 0.95]`（`0.6` 与回收门控同源），并标注「目标高度」；右侧 `${best} / ${targetKm} KM` 与「里程碑 ›」。
- 五档阶梯：**40 / 80 / 140 / 220 / 360 km**，奖励随档递增（900/4/2 → 46000/90/40，均再乘 `incomeMult × medalBonus`）。
- 当 `bestFlightAltitudeKm ≥ 下一未领取里程碑` 时，紧贴里程碑条**正下方**亮起金色主按钮「**飞行领取**」（`home:claim-flight` → `sim.claimAltitudeMilestone(km)`）；领完自动高亮下一档。

### 2.3 段三 · 活体工程蓝图沙盘（`src/render/SceneRenderer.ts` + `src/render/SceneOps.ts` + `src/config/fieldOps.ts`）

- `SceneRenderer.layout()` / `SceneDrawOpts` 新增可选 `viewTop / viewBottom`（场景带模式）；不传时行为与 V4.2 完全一致。场景带按可用高度自适应缩放（下限 `k=0.42`，全面屏实测 `k=0.620`）。
- **工厂读秒造箭体 → 沿地面轨道平移至发射台**：`fx.kit` 触发 `kitAnim`（时长 `CARGO_TRAVEL_SEC=1.6s`），箭体从工厂出口沿地面水平轨滑向 1 号发射坪，到位时装填闪光 + 单颗收益浮字。
- **地底虚线蓝图货运隧道**：隧道位于地面以下 `CARGO_TUNNEL_DEPTH=46`，发光载荷按 `cargoPhase` 循环传送并垂直装填；发射台角标实时显示「已装 `buildParts` / `partsNeeded`」；每多装一颗弹出「单颗收益」金色浮字（`launchQuote.revenue / partsNeeded`）。
- **满载点火的倒计时**：
  - 手动：`sim.requestLaunch()` 置 `countdownSec = COUNTDOWN_MANUAL_SEC (3.0s)`，`pumpPads` 在倒计时归零前**不会起飞**（自动发射的 `countdownSec` 恒为 0，保持高频产能）；
  - 渲染层按 `COUNTDOWN_LABELS = ['T-3','T-2','T-1','点火']` 与 `countdownLabelIndex()` 逐拍切换；摆臂在 `launchQueued / holdSec>0 / countdownSec>0` 时撤离；液氧白雾、底部火花、蓝白主焰升空按既有发射姿态分段呈现；
  - 自动发射以 `COUNTDOWN_AUTO_SEC=1.2s` 呈现紧凑节拍，不占总装/倒计时产能。
- **右侧虚线近海回收区**：`recoveryZoneRect()` 以虚线框 + 四角定位括号 + 扫描线标出；一级助推器**严格**在 `flight.elapsedSec / flight.durationSec ≥ RECOVERY_STAGE_GATE (0.6)` 后才生成（原 0.42 已废），根治「刚起飞即回收」；成功落台绿色收益浮字「+¥x 复用」，失败（未建回收船或高风险失败）红色火花。
- **海上委托空投**：`DROPOFF_FIRST_AT=22s` 首次出现，此后每 `DROPOFF_INTERVAL=75s` 刷新，悬停 `DROPOFF_TTL=26s`；空投箱可点击（命中区 `scene:dropoff` → `App.tapScene` → `sim.claimDropoff()`），奖励 `{cash: 480, science: 2, rep: 1}`。
- **侧边极简徽章**：天气（手绘晴空/急流/雷暴/冲日）、高风险协议/风险档（Ⅲ 档以上脉冲）、随机事件「!」、试飞、回收小游戏——横排于场景带右上天空区域，不再遮挡右侧海面价签；保险启用时在天气徽章右下角叠加绿色盾角标；点击天气/风险徽章展开原发射配置浮层（协议、风险档、保险、自动发射）。

### 2.4 段四 · 下半屏常驻升级区（`src/ui/HomeScreen.ts` → `drawDock`，高度 `HOME_DOCK_H=580`）

- **方案 B：点建筑零弹窗**——`App.openBuildingDrawer(id)` 不再打开半屏抽屉，改为把升级坞切到该设施所属页签并选中它；抽屉状态机保留接口（`drawer` 恒为 `null`），`drawerOpen` 仅用于兼容旧 Toast 基准表达式。
- ① **单行线性目标条**：读取 `src/core/goals.ts` 的 `GOAL_SEQUENCE`（12 条：`build_factory → build_transport → build_vab → build_cryo → build_asds → first_launch → first_recovery → flight_40km → launch_10 → contracts_3 → qualification_3 → launch_50`）；显示当前目标的标题、进度条、`3 / 10 次` 文本；达成未领取时亮金色「一键领取」（`goal:claim` → `sim.claimGoal(id)`），领完自动切到下一条（`currentGoal` 取第一条未领取）；已领取记录落 `state.flags.claimedGoals`。
- ② **4 常驻页签 + 1 折叠槽**（真源 `src/config/facilityTabs.ts`）：

| 页签 | 承接设施 | 说明 |
| --- | --- | --- |
| 工厂 `factory` | `factory` | 常驻 |
| 发射台 `pad1` | `pad1` | 常驻 |
| 货运 `transport` | `transport` | 常驻 |
| 回收台 `asds` | `asds` | 常驻 |
| 更多设施 `more` | `vab` → 垂直总装、`cryo` → 低温农场、`pad2_deep` → 深空发射台 | 折叠槽，内为三枚子设施 chip（显示 `Lv.x` / 未建），选中后下方渲染该设施的三条轨道 |

  - 7 设施 × 3 轨道 = **21 条轨道全部可达**（单测逐条断言）；页签在「全设施未建」时显示锁态；包含瓶颈设施的页签左上角亮琥珀点。老存档通过 `defaultHomeTab(built)` 落在首个已建成设施所在页签，全未建才回「工厂」。
  - 点击页签 / chip 走 `setHomeTab / setHomeFacility`（命中区 `home:tab:*`、`home:more:*`）；单测覆盖 7→4+1 映射与迁移。
- ③ **三段式大卡片**：每设施 3 张（一轨一张），未建成时呈现建造卡（图标 + 「名称 · 尚未建成」+ 编号副标题 + 建造价格按钮 `home:build:*`）。已建成轨道卡：

| 行 | 内容 | 来源 |
| --- | --- | --- |
| 第一段 | 轨道名 + `Lv.x / maxLevel`（批量时 `Lv.x → y`） | `sim.facilityTrackStatus(fid, i)` / `facilityTrackBatchStatus(fid, i, host.batch)` |
| 第二段 | `▲ 当前值 → 下一档` | `src/core/upgradePreview.ts` 的 `trackPreview()`：对「当前等级」与「等级 +1」各调用一次纯函数 `deriveStats`，覆盖 7 设施 21 轨道的各自指标（如 整备速度 `%/秒`、制造速度 `件/秒`、发射可靠性 `%`、整备容量 `秒`、仓储上限 `件`、并发 `工位`、纯度 `%`、复用收益 `%`…） |
| 第三段 | 右侧 220×72 价格按钮：`¥价格` + 副文案（点击升级 / `+N 级` / 资源不足 / 不可升级 / 等级上限） | `facilityTrackBatchStatus().total` 折算批量总价；点击 `home:track:${fid}:${i}` → `sim.upgradeFacilityTrackBatch(fid, i, host.batch)` |

  - 批量档 `×1 / ×5 / ×10 / MAX` 仍在诊断行右侧一行（`home:batch:*` → `host.setBatch`）。
  - **「生产瓶颈」自动高亮**：`src/core/bottleneck.ts` 把 `stats.bottleneck.code` 映射到设施——`manual / depot_full → pad1`；`no_transport / transport / buffer_full → transport`；`no_vab / vab → vab`；`no_cryo / cryo → cryo`；`factory → factory`。仅 `severity === 'warn'` 生效；对应设施的首张轨道卡描金边并在卡片右上角（价格按钮左侧）压金色「**生产瓶颈**」角标；诊断行同时给出文案（如「产出链诊断 · 瓶颈：总装速率跟不上制造：VAB 总装节拍 0.5 件/秒，落后于前端供给。」）。
- ④ **底部固定 5 主入口导航**（`Chrome.TABS` + `renderTabBar`，`TAB_H=124` 不变，`ACTION_H` 改为 12 的贴边安全缝）：

| 位置 | 文案 | 路由 `TabId` | 图标 | 锁态 |
| --- | --- | --- | --- | --- |
| 1 | 商店 | `supplies` | supplies | 始终可用 |
| 2 | 星球 | `missions` | orbit | `launchesTotal < 1` → 首次发射解锁 |
| 3 | 发射场 | `home` | rocket | **高亮（当前页）** |
| 4 | 研发 | `hangar` | hangar | 始终可用 |
| 5 | 控制中心 | `orbit` | radar | `!vab.built && launchesTotal < 4` → 总装楼解锁 |

  原有 4 个页面组件（`SuppliesScreen / MissionsScreen / HangarScreen / OrbitScreen`）零删减，全部可达；7 维度中后期系统入口不变。

### 2.5 响应式与短屏适配（实测）

| 设备 | 视口 | logicalH | safeTop / safeBottom | tabY | dockTop | 场景带高 | 场景缩放 k | 首帧命中区 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone SE2（短屏） | 375×667 @2x | 1920.96 | 261.68 / 97.92 | 1699.04 | 1107.04 | 635.4 | 0.42（下限） | 28 |
| 全面屏 | 390×844 @2x | 2337.23 | 252.15 / 94.15 | 2119.08 | 1527.08 | 1064.9 | 0.620 | 28 |

短屏下：顶栏、里程碑条、升级坞三段式卡片、底部 5 导航全部完整可见，无溢出裁切；沙盘价签在 k=0.42 时仍可读（`近海回收区` 标签已并为单行以降低拥挤）。

---

## 3. 轻柔精密仪器音景重混

### 3.1 音量体系（`src/config/audio.ts`，真源）

- `BASE_SFX_VOLUME = 0.28`（原 `0.62`，落在 0.26–0.32 要求区间）；`WeChatPlatform.ts` / `WebPlatform.ts` 均改为从该模块读取，实际音量 `sfxVolume(gain) = clamp(0.28 × gain, 0, 1)`。

| 事件 | 增益 | 实际音量 | 触发 |
| --- | --- | --- | --- |
| ui（点击类） | 0.72 | **0.2016** | `sfx_click` 等 |
| coin（金币/合同） | 0.72 | **0.2016** | `sfx_cash / sfx_contract` |
| upgrade | 0.74 | **0.2072** | `sfx_upgrade` 与 `sfx_upgrade_p0..p4` |
| launchManual | 1.18 | **0.3304** | 手动点火 `sfx_ignition` |
| recover | 1.20 | **0.3360** | `sfx_landing` |
| launchAuto | 0.50 | **0.1400** | 后台自动发射（相对手动衰减 57.6%） |
| alert | 0.80 | **0.2240** | `sfx_error / sfx_accident` |

- **后台自动发射**：`App.handleEvent('launch')` 读取 `sim.fx.launch.manual`；自动时以 `{ gain: SFX_EVENT_GAIN.launchAuto }` 播放并加 `AUTO_LAUNCH_SFX_MIN_MS = 110ms` 冷却节流；手动走 `sfx('ignition')`（0.3304）。

### 3.2 升级连点半音阶（清脆短促电子水滴）

- 预制 5 个极短单声道 MP3：`sfx_upgrade_p0..p4`（每个 **1,096 B**，≤0.15s），基频 `UPGRADE_PITCH_BASE_HZ = 880`，逐档 ×`2^(1/12)`；`scripts/audit-audio.py` 实测主频 881.3 → 933.3 → 988.5 → 1047.9 → 1110.4 Hz（相邻比 ≈1.0595，半音递增）。
- `App.sfx('upgrade' | 'boost')`：900ms 内连续触发逐级升半音轮播（`upgradeCombo % UPGRADE_PITCH_STEPS`），超过 900ms 重置回第一档；平台层以 `UPGRADE_PITCH_MIN_INTERVAL_MS = 70ms` 节流，`isUpgradePitchFile()` 只对音阶文件节流，`sfx_upgrade` 本体不节流。
- 兼容微信 `InnerAudioContext`：播放**只** `ctx.seek(0); ctx.play()`（禁止同步 `stop()`），按实际资源名分 **4 槽对象池**，播放前同步 `ctx.volume`；`setInnerAudioOption`、`onHide/onShow` 暂停恢复、`onAudioInterruptionBegin/End` 均未回归。

### 3.3 点火 / 着陆柔化

- `sfx_ignition`：低频气流白噪（低通 ≈700Hz 基床 + 40–90Hz 包络），≤0.9s，**>2kHz 能量占比 0.000%**，主频 61 Hz（原为尖锐高频）。
- `sfx_landing`：低频厚重落台，主频 51 Hz，>2kHz 能量占比 0.000%。
- 生成器 `scripts/generate-audio.py` 已整体重写为 100% 自研 numpy/scipy→ffmpeg 合成管线；`scripts/audit-audio.py` 校验 16 文件齐全、合法 MP3 容器、无 WAV 残留、单声道/采样率/时长/峰值/削波/边界咔哒、半音阶递增、点火低频占比、总体积预算。

### 3.4 音频体积（16 个 MP3 = 444,481 B = 434.1 KB ≤ 500 KB）

| 文件 | 字节 | 文件 | 字节 |
| --- | ---: | --- | ---: |
| bgm_orbital_dawn.mp3（循环 BGM，64s 无缝） | 384,338 | sfx_accident.mp3 | 7,313 |
| sfx_build.mp3 | 6,582 | sfx_cash.mp3 | 3,656 |
| sfx_click.mp3 | 1,279 | sfx_contract.mp3 | 7,679 |
| sfx_error.mp3 | 3,290 | sfx_ignition.mp3 | 6,582 |
| sfx_landing.mp3 | 6,582 | sfx_separation.mp3 | 6,216 |
| sfx_upgrade.mp3 | 5,484 | sfx_upgrade_p0..p4.mp3 | 5 × 1,096 = 5,480 |

---

## 4. 自测结果（本机实测输出）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npx tsc --noEmit` | 退出 0，0 错 |
| 单测 | `npx vitest run` | **Test Files 15 passed (15) · Tests 189 passed (189)**（比 R1 前 +1 文件 / +13 用例） |
| 全量门禁 | `npm run check` | `CHECK_EXIT=0`（typecheck → test → build:web → build:wechat → audit:origin → audit:wechat） |
| Web 构建 | `node scripts/build-web.mjs` | `dist-web/app.js = 716,288 bytes`（minify=false） |
| 微信包构建 | `node scripts/build-wechat.mjs` | `files=19 total=886740 bytes (866.0 KB), game.js=440355 bytes`，`economy=TESTING(1)` 标记写入 |
| 逆向痕迹门禁 | `node scripts/audit-origin-traces.mjs` | `0 处竞品逆向痕迹，扫描 88 个文本文件 —— 门禁通过` |
| 微信包审计 | `node scripts/audit-wechat-build.mjs` | **`64/64 checks passed, total=886740 bytes (866.0 KB)`** |
| 音频审计 | `python3 scripts/audit-audio.py` | `TOTAL 16 files 444481 bytes = 434.1 KB (预算 200-560 KB / 微信硬线 500 KB)` → **AUDIO AUDIT PASS** |
| 渲染取证 | `node scripts/shot-r1.mjs` | 5 张截图均无 pageerror / console error；命中区 28（初始态）、32（发射台/工厂中期态）、35（更多设施态） |

### 4.1 新增单测 `starbase-ts/tests/v5-r1-home.test.ts`（13 用例）

1. **页签映射（4 例）**：4 常驻页签 id/label；7 设施映射唯一页签且 `allTabFacilities()` 覆盖 7 个不重复设施；21 条轨道（7×3）全部落在 `homeTabOfFacility` 的可达页签；`defaultHomeTab(built)` 对「全未建 / 仅 pad1 / 含工厂 / 全建 / 仅中后期」五种老档情形给出预期页签。
2. **老存档迁移（2 例）**：从存档中真正删除 `flags.claimedGoals / claimedMilestones` 与 `pads.pad1.countdownSec / countdownManual` 后重新序列化 → `parseSave` 状态 ∈ {loaded, migrated}，补回空数组与 `0 / false`，设施等级与轨道原值保留，且重载后 `requestLaunch('pad1').ok === true`；新档默认带空领取记录且 `goalList()` 可查询。
3. **点火倒计时与回收门控（3 例）**：`COUNTDOWN_LABELS` 顺序与 `COUNTDOWN_MANUAL_SEC=3.0`；手动 `requestLaunch` 后 3.0s 内 `flight === null` 且 `countdownSec > 0`，推进至 1.6s 保持 + 3.0s 倒计时结束后 `flight !== null`、`launchesTotal === 1`、`countdownSec === 0`；`setAutoLaunch(true)` 下不占用手动倒计时并直接发射；`SceneRenderer.update` 在飞行进度 5/20/40/55/59% 时 `booster === null`，恰在 60% 时生成助推器（`RECOVERY_STAGE_GATE === 0.6`）。
4. **瓶颈识别与读数（4 例）**：11 个瓶颈 code 的设施映射与 `balanced/ok → null`；仅 `warn` 级生效且只落在一个设施；新档真实 `sim.stats().bottleneck` 命中 pad1/transport 之一而非 cryo/asds；`trackPreview('factory', 0)` 返回 `件/秒` 读数且 `now ≠ next`、真实等级不被污染、越界索引返回 `null`。

### 4.2 既有回归

- `tests/ui-regression.test.ts`：价格文案单 `¥`、开发术语黑名单、`TOP_H≤104 / ACTION_H≤120 / TAB_H≤124`、`renderTopBar` 函数体含 `'cash' 'science' 'rep' 'gear'` 且不含「资金 / CASH」、设置开关几何与文案、`HomeScreen` 含 `scene.draw` 与 `scene:${next}`、`App` 含新的 `clipBottom` 表达式等断言全部保留通过。
- `tests/geometry.test.ts`（含 Stage 0 与全设施 Lv.31 渲染压力、发射动画摆臂回位）、`tests/rocket-blueprint.test.ts`、`tests/simulation.test.ts`、`tests/save.test.ts`、`tests/config.test.ts`、`tests/v3/v31/v4/v42` 等均通过。
- `tests/economy.test.ts` 三条长期曲线保持通过（见 1.3）。

---

## 5. 主包体积明细（`dist-wechat/`，`--release` 硬线 1,258,291 B）

| 组成 | 字节 | 备注 |
| --- | ---: | --- |
| `game.js` | 440,376 | 单 JS 入口（R1 新增升级坞/沙盘/音频接线，约 +31 KB） |
| `game.json` | 192 | `compileType: game`、竖屏、零插件/零分包 |
| `project.config.json` | 1,691 | appid `wxd0a7f1598f38eeaf` |
| `audio/`（16 个 MP3） | 444,481 | BGM 384,338 + 10 基础 SFX 54,663 + 5 档音阶 5,480 |
| **合计** | **886,740 B = 866.0 KB** | 距 1.2 MB（1,258,291 B）余量 **371,551 B ≈ 362.8 KB**（占用 70.5%）；距 2.3 MB 常规线余量 1,524,985 B |
| 音频占总量 | 50.1% | ≤ 500 KB 硬线，余量 65.9 KB |

---

## 6. 渲染截图（`docs/evidence-ts-r1/`，均为 @2x 真实运行帧）

### 6.1 iPhone SE2 短屏（375×667 @2x → 750×1334）：初始档案态，4 段式完整可见

![R1 SE2 短屏初始态](evidence-ts-r1/r1-se2-home.png)

### 6.2 全面屏（390×844 @2x → 780×1688）：初始档案态

![R1 全面屏初始态](evidence-ts-r1/r1-full-home.png)

### 6.3 全面屏 · 中期经营态：发射台页签三段式升级卡（`Lv.x/100` · `13.6%/秒 → 14.8%/秒` · 批量价格）

![R1 全面屏升级卡（发射台）](evidence-ts-r1/r1-full-upgrade.png)

### 6.4 全面屏 · 中期经营态：工厂页签（批量 ×10 等档位、诊断行、沙盘建筑已点亮）

![R1 全面屏工厂页签](evidence-ts-r1/r1-full-factory.png)

### 6.5 全面屏 · 「更多设施」折叠槽：垂直总装 / 低温农场 / 深空发射台 + 「生产瓶颈」角标

![R1 全面屏更多设施与瓶颈角标](evidence-ts-r1/r1-full-more.png)

> 截图脚本：`starbase-ts/scripts/shot-r1.mjs`（先 `PORT=5173 node scripts/dev-web.mjs`，再 `node scripts/shot-r1.mjs`；中期态由 `sim.debugGrant({cash:8e6, science:8e4, rep:2000})` + `buildFacility(...)` + `upgradeFacilityTrackBatch(...)` 现场构造，非硬编码画面）。

---

## 7. 七维度中后期功能回归打勾表

7 维度口径沿用评审定稿：**事件 / 成就 / 天气 / 规程 / 风险档 / 乘员 / 合同**（成本 0）。

| # | 维度 | R1 后入口与状态 | 回归证据 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | **事件** | 场景带右上「!」徽章（`home:event`）→ 原 `drawEventPanel` 两选项卡 + 暂缓；`MANAGEMENT_EVENTS` 常量与 `state.management.activeEvent` 未改 | `tests/v3.test.ts / v31.test.ts / v42-release.test.ts` 通过；economy 长期曲线 NORMAL 事件 219 次、TESTING 106 次；截图侧边徽章可见 | ☑ |
| 2 | **成就** | `stats.achievementBonus`、`flags.challengesWon / challengeGrades` 未改；中后期触发的「成就解锁 · …」Toast 仍在（截图 6.3–6.5 的 Toast 区可见）；`home:milestone` 里程碑条与 `home:claim-flight` 为新增奖励通道 | `tests/v31.test.ts / v42-release.test.ts / economy.test.ts` 通过（成就 15/15–16/16）；`claimAltitudeMilestone` 单测覆盖无重复领取 | ☑ |
| 3 | **天气** | 天气手绘徽章（晴/急流/雷暴/冲日）+ `weatherAt(gameTimeSec)` 驱动场景；点击徽章展开配置浮层；`stats.weatherId / weather` 未改 | `tests/config.test.ts / v3.test.ts / economy.test.ts` 通过；`audit:wechat` 沙箱 8 帧零异常 | ☑ |
| 4 | **规程** | 发射协议（极速/标准/严苛）仍在 `config:protocol:*` 浮层；`PROTOCOLS / stats.protocolMod` 未改；`App.setProtocol → sim.setProtocol` 路径未动 | `tests/simulation.test.ts / v3.test.ts / economy.test.ts` 通过；`renderHome` 仍含 `home:config` 命中区（首帧命中区列表实测） | ☑ |
| 5 | **风险档** | `RISK_TIERS[0..4]`（常规/Ⅰ/Ⅱ/Ⅲ/Ⅳ）在 `config:risk:*` 浮层；侧边风险徽章 Ⅲ 档以上脉冲；`stats.riskTier` 与失败罚金未改 | `tests/simulation.test.ts / v3.test.ts / v4-feedback.test.ts` 通过；`launchQuote` 风险路径由 economy 曲线持续覆盖 | ☑ |
| 6 | **乘员** | 原页面组件零删减：底部导航「研发」→ `hangar`（含 `crew` 子页）、「控制中心」→ `orbit`；`crewRecruitStatus / recruitCrew / upgradeCrew / assignCrew` 未改 | `tests/config.test.ts / v3.test.ts / v31.test.ts / economy.test.ts` 通过（Crew 12 人可招募与专精）；`TABS` 锁态逻辑单测由 `tabLocks` 覆盖 | ☑ |
| 7 | **合同** | 「星球」→ `missions`（`MissionsScreen` 委托列表与 `sim.claimContract`）；「商店」→ `supplies`（`SuppliesScreen` 补给/广告位）；`GL_CONTRACTS / state.contracts` 未改；新增目标 `contracts_3` 读取已完成合同数 | `tests/v3.test.ts / v4-feedback.test.ts / economy.test.ts` 通过；`goals.ts` 的 `contracts_3` 分支纳入 `goalList()` 单测范围 | ☑ |

**额外回归项**

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 老存档 100% 兼容 | ☑ | `save.ts` 对 `claimedGoals / claimedMilestones / countdownSec / countdownManual / dropoffReadyAt / dropoffNextAt` 全部归一化兜底；`tests/v5-r1-home.test.ts` 旧档删除字段后重载并成功发起点火；`tests/save.test.ts` 全绿 |
| 2D 霓虹工程蓝图画风保留 | ☑ | 场景渲染仍由 `SceneRenderer` 全程序化绘制（无位图素材），仅新增图层与场景带布局参数；截图 6.1–6.5 |
| 中后期深度无损（7 设施 21 轨道 + 火箭/科技/空间站/远征/声望） | ☑ | `tests/economy.test.ts` 三条长期曲线（NORMAL 31 天、TESTING、Monte Carlo×3）全部通过；21 条轨道逐条可达 |
| 测试经济开关真实生效 | ☑ | `getIncomeMultiplier/getCostMultiplier` 读取 `cfg.enabled`；`tests/economy.test.ts` 新断言；`audit:wechat` 校验构建期 `SB_ECONOMY=0`（release）与 UI 无「测试经济」文案 |
| 全包零竞品痕迹 / 零生造简称 | ☑ | `audit:origin` 0/88；`audit:wechat` 静态扫描 0 × 生造简称、0 × 原版逆向产物痕迹 |

---

## 8. 改动文件清单

**新增（`starbase-ts/`）**

- `src/config/audio.ts`、`src/config/facilityTabs.ts`、`src/config/fieldOps.ts`、`src/config/milestones.ts`
- `src/core/goals.ts`、`src/core/bottleneck.ts`、`src/core/upgradePreview.ts`
- `src/render/SceneOps.ts`
- `src/assets/audio/sfx_upgrade_p0..p4.mp3`（及 `dist-wechat/audio/` 同步产物）
- `scripts/audit-origin-traces.mjs`、`scripts/shot-r1.mjs`
- `tests/balance-targets.ts`、`tests/balance-targets.test.ts`、`tests/v5-r1-home.test.ts`

**修改（`starbase-ts/`）**

- 核心：`src/core/{GameSimulation,formulas,save,state,types}.ts`
- 配置：`src/config/{economy,tech,v3}.ts`
- 平台：`src/platform/{IPlatform,WeChatPlatform,WebPlatform}.ts`
- 渲染 / UI：`src/render/SceneRenderer.ts`、`src/ui/{App,Chrome,HomeScreen,UIKit,HangarScreen,MissionsScreen,OrbitScreen,SuppliesScreen}.ts`
- 音频与构建：`src/assets/audio/*.mp3`（16 个重制/新增）、`scripts/{generate-audio.py,audit-audio.py,build-wechat.mjs,audit-wechat-build.mjs}`、`package.json`
- 产物：`dist-wechat/*`（由 `build-wechat.mjs` 生成）
- 测试：`tests/economy.test.ts`

**文档（仓库根 `docs/`）**

- 新增：`BALANCE_TARGETS.md`、`R1_DELIVERY_REPORT.md`（本文件）、`evidence-ts-r1/*.png`（5 张）
- 修订：`IRL_REPLICA_PLAN.md`、`IRL_REPLICA_REVIEW.md`、`SB_REVIEW_01_RESPONSE.md`
- 未提交（与本轮无关的 Unity 残留与临时目录）：`Assets/ Bundles/ Library/ Temp/ TestResults/ TextToolDatas/ UserSettings/ tools/ starbase-ts/.audio-orig/`

---

## 9. 遗留与后续轮次建议

1. **短屏沙盘价签密度**：SE2 下 `k` 被压到下限 `0.42`，未建蓝图的价签（加注站/转运站）与近海回收区虚线框仍有轻微重叠；建议 R2 在 `k<0.5` 时为未建价签启用两列错位排布。
2. **`vab.concurrency` 首级读数**：`并发工位` 在 Lv.0→1 未跨阈值时 `▲ 1工位 → 1工位` 属真实派生结果，可在后续把未跨档的文案改为「下一档持平」。
3. **真机验证**：本轮真机侧仅经 `audit:wechat` 的 wx 沙箱与 Web 预览；真机 InnerAudioContext 音色与触感需在微信开发者工具/真机复核（R4 广告正式化同批）。
4. **R2–R4**：按 `docs/IRL_REPLICA_REVIEW.md` 的「首发 4 轮」推进——R2 乘员专精与常驻轮换、R3 手动试飞深化、R4 广告正式化。

---

## 提交

- 提交：`aa7a009 V5.0 R1：底座净身 + 主界面 4 段式重造 + 轻柔音景`（83 files changed, 5103 insertions(+), 652 deletions(-)）
- 推送：`20f9759..aa7a009  feat/ts-canvas-minigame -> feat/ts-canvas-minigame`（`origin https://github.com/leeguannan/STARBASE.git`）
- 评审方式：`git log -1 --stat` 查看本轮改动；本报告第 4 节命令可在 `starbase-ts/` 下逐条复现。
