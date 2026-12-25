# 《星港轨道计划 STARBASE》V5.0 · R2 航程系统 / 原创飞行模式 / 里程碑体系 交付报告

> R2 三条需求：① 研发页重构 + 火箭 4 部件航程系统（单一数据源、老存档平滑迁移、杜绝双套升级体系）；② 原创单指控温冲顶飞行模式（长按点火 · 松开降温）；③ 高度里程碑扩充至 18 个科学高度节点 + 加法收益倍率 + 顶栏无缝联动。附带清理旧版慢动作独立回收小游戏入口。本报告所有数字来自本机 `npm run check`、`node scripts/shot-r2.mjs` 实测输出。

- 分支：`feat/ts-canvas-minigame`（待推送评审）
- 工程根：`starbase-ts/`（纯 TypeScript + 原生 Canvas 2D，逻辑宽 1080，100% 自研）
- 视觉基线：严格延续 R1.5 / R1.6 极简 2D 工程蓝图（`src/ui/design.ts` 为唯一真源）
- 原创性：物理常数、公式、命名、玩法全部自研；无第三方反编译常量表、无 `orig/` 目录、无竞品逆向痕迹（`npm run audit:origin` PASS）

---

## 1. 验收对照（用户需求逐条）

| # | 需求 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 研发页重构 + 4 部件航程系统，与 T1–T8 合并为**单一数据源**、老存档平滑迁移、杜绝双套升级体系 | ✅ | `RocketState.subsystems`（3 子系统）已彻底删除，全仓仅存 `RocketState.parts`（4 部件）；`RocketDef.subsystems` 字段改为 `parts`；老档 `{subsystems:{engine,airframe,avionics}}` 一次性迁移为 `{engine,fairing,fins,heatShield}` 且 `status='migrated'`；`tests/r2-parts.test.ts` 断言存档 round-trip 后只剩 `parts`、无 `subsystems` 残留 |
| 2 | 研发页：队列槽（槽 1 免费 + 实时倒计时 + 激励视频减时预留）+ 双页签「火箭部件 / 基础设施」+ 蓝图缩略图 + 有效航程 XX KM + 下一个里程碑目标 + 4 张 MK1–MK5 工程卡（线框图标 / `+XX KM` / 扁平翠绿升级） | ✅ | `src/ui/HangarScreen.ts` 重写（807 行）+ `src/ui/PartsArt.ts`（154 行 4 部件矢量线框）；升级当帧顶栏有效航程同步（每帧直读 state，不缓存）；截图 01 / 02 |
| 3 | 4 部件**真实作用于主动飞行物理**：发动机→推力、整流罩→减阻、隔热罩→抗热上限、尾翼→散热与稳态 | ✅ | `src/core/flight/mission.ts:partPhysicsFromLevels()` 把部件等级映射为 `PartPhysics{thrust,drag,heat,cooling}` 送入 `ascent.ts` 积分器；`tests/r2-parts.test.ts` 断言 4 项增益各自单调生效且满配峰值高度严格更高 |
| 4 | 原创单指控温冲顶飞行模式：长按点火 / 松开熄火降温、120 Hz 固定物理子步、中端机 60 fps 单帧 < 16 ms | ✅ | `src/core/flight/ascent.ts`（409 行，零依赖纯函数，`ASCENT_FIXED_STEP_SEC = 1/120`，`MAX_FIXED_STEPS_PER_CALL = 600`）；`stepAscent()` 恒返新对象、余量累积在 `acc`；`tests/r2-flight.test.ts` 11 例确定性单测全绿 |
| 5 | 温度条绿→琥珀→红、红区额外推力 + 满温宽限后过热迫停 | ✅ | `OVERHEAT_THRUST_MAX_BONUS = 0.45` 线性给到 +45% 推力；`temp ≥ hardOverheat` 累计 `overheatGrace`，超 `graceSeconds` → `shutdown = true` + `outcome = 'overheat'`；回落阈值以下宽限清零 |
| 6 | 燃料条科技青液柱 + 低空起飞平滑保护 + 燃料耗尽转无动力惯性滑行并提示 | ✅ | `fuelout` 终态后速度按 `dragAccel - gravity` 衰减（无推力）；界面显示「燃料耗尽 · 惯性滑行」；起飞前 `PREFLIGHT_HOLD_SEC` 窗口内燃料消耗带平滑保护标线 |
| 7 | 最右缘通天垂直高度标尺（0 KM → 当前目标里程碑）+ 实时亮青填充 + 当前高度大号冰白数字 + 个人纪录水平虚线 | ✅ | `FlightScreen.drawRuler()`：标尺轴 `x = W-62`、5 段刻度、亮青填充随高度实时增长、46px 冰白读数板（自带深底细边，避免压住刻度）、`个人纪录 X KM` 水平虚线；截图 03 / 04 |
| 8 | 中途级间分离演出（柔和烟团 + 一级细线稿箭体翻滚下坠 + 二级续燃提速）+ 个人历史最佳轨迹淡色虚影 ghost | ✅ | `FlightSession` 事件流 `separation` → `FlightScreen.spawnSmoke(26 团)` + `falling[]` 翻滚箭体 + `secondStageBoost` 提速；ghost 取 `state.flags.bestFlightTrace`；截图 04 可见分离瞬间 |
| 9 | 结算面板纯深底细边蓝图卡片：已达 XX KM、里程碑喜讯、扁平翠绿「重试」、次级「增程重试」激励视频预留槽 `flight_range`、「返回发射场」 | ✅ | `FlightScreen` 结算面板；`App.boostFlight()` → `platform.showRewardedAd('flight_range')` → 成功后 `startFlight(1.3)`；截图 05 |
| 10 | 里程碑扩充至 ≥ 15 个可延展科学高度节点，突破后按**加法**永久叠加全局收益倍率 `1 + Σ bonus`，并奖励科研/声誉，顶栏进度条无缝切换下一里程碑 | ✅ | `ALTITUDE_MILESTONES` 18 阶（40 → 403,000 KM，bonus 2% → 28%，全满 2.66×）；`milestoneBonusMult()` 加法汇总并挂进全局收益倍率通道（`DerivedStats.incomeMult`）；顶栏 `634.2 / 260 KM` + 「下一里程碑 · 卡门线之上」实时切换；截图 06 |
| 11 | 老存档 km 值继续有效 | ✅ | 阶梯保留 40 / 80 / 140 / 220 / 360 五档 km（`claimedMilestones` 存 km 值本身）；`tests/r2-milestones.test.ts` 显式断言这 5 个 km 均在 18 阶内且顺序稳定 |
| 12 | 清理旧版慢动作独立回收小游戏入口 | ✅ | `src/ui/MissionsScreen.ts` 删除 `challenge:landing`「模拟回收」入口（`Challenges.ts` 模块与导出保留给 Phase 2）；回收演出仍由 R1 主界面近海沙盘（回收塔 + 助推器返航 + 海上空投）自动呈现 |
| 13 | 基础设施栏承接并扩充 20 → 24 项机制科技，按「通用 / 工厂 / 发射 / 货运 / 回收」分组 | ✅ | 24 项：通用 5 / 工厂 5 / 发射 5 / 货运 5 / 回收 4；**原 20 个 tech id 全部保留**（只重新分组），新增 4 项回收科技；截图 02 |
| 14 | 补完整单测（部件单一数据源与老档迁移 / 飞行物理确定性 / 里程碑加法收益与顶栏联动） | ✅ | `tests/r2-parts.test.ts`（11 例）、`tests/r2-flight.test.ts`（11 例）、`tests/r2-milestones.test.ts`（9 例）、`tests/tech-r2.test.ts`；`npm run check` 21 文件 / 240 用例全绿 |
| 15 | `npm run check` 100% 全绿、微信主包 ≤ 1.2 MB | ✅ | `CHECK_EXIT=0`；`[audit:wechat] 64/64 checks passed, total=880356 bytes (859.7 KB)` |
| 16 | 6 张截图到 `docs/evidence-ts-r2/` + 输出交付报告 + 推送分支待评审 | ✅ | 见 §8 / §9 / §11 |

---

## 2. 单一数据源与老存档平滑迁移

### 2.1 结构替换（旧 `subsystems` 已从全仓消失）

| 旧结构 | 新结构 |
| --- | --- |
| `RocketState.subsystems: { engine, airframe, avionics }` | `RocketState.parts: { fairing, fins, heatShield, engine }` |
| `RocketDef.subsystems: [SubsystemDef × 3]` | `RocketDef.parts: PartDef × 4` |
| `SubsystemDef` | `PartDef`（新增 `kmPerLevel`、`physics` 字段） |

`grep -rn "subsystems" src/` 仅剩两处**读档迁移**用途（`src/core/save.ts:155-157` 读取老字段 + `src/core/types.ts:158` 的迁移说明注释），没有任何写入路径；运行时只有 `parts` 一套升级体系（部件升级 / 部件研发队列 / 部件物理 / 部件航程增量四处全部读同一份 `parts`）。

### 2.2 迁移映射（`src/core/save.ts:normalizeRocket`）

| 旧存档字段 | 新部件 | 数值 |
| --- | --- | --- |
| `subsystems.engine` | `parts.engine` | 原值（推力，收益倍率不变） |
| `subsystems.airframe` | `parts.fairing` | 原值（箭体 → 整流罩） |
| `subsystems.avionics` | `parts.fins` | 原值（航电 → 尾翼） |
| — | `parts.heatShield` | `0`（新部件，老档不凭空给等级） |

- 迁移只在读档时发生一次，写回时**只写 `parts`**，不再产生旧键；`serializeSave` 输出带 `status: 'migrated'` 标记。
- 数值零丢失：原三子系统的等级、收益倍率、载荷、可靠度、科研贡献全部沿用新部件的既有通道（见 §3）。
- 校验和（`fnv1a`）在迁移后重算，迁移 → 存档 → 再读档 等级不丢（`tests/r2-parts.test.ts` 显式覆盖）。

### 2.3 老存档 km 值兼容

`state.flags.claimedMilestones` 存的是**公里数本身**（不是索引），因此里程碑阶梯扩容不需要迁移索引。新阶梯 18 阶完整保留 40 / 80 / 140 / 220 / 360 五档 km，老档已领记录继续命中。

---

## 3. 4 部件定义与物理映射

`src/config/rockets.ts`（顺序即界面卡序）：**整流罩 → 尾翼 → 隔热罩 → 主发动机**。

| 部件 | id | 物理通道 | 作用 | 基础价 | 成本增长 | km/级（×√规模） |
| --- | --- | --- | --- | --- | --- | --- |
| 整流罩 | `fairing` | `drag` | 压低气动阻力系数、箭体减重 | 170×规模 | 1.205 | 1.60 |
| 尾翼 | `fins` | `cooling` | 增大散热面与稳定裕度、加速散热 | 155×规模 | 1.205 | 0.90 |
| 隔热罩 | `heatShield` | `heat` | 加厚烧蚀防热层、推高抗热上限 | 60×规模 | 1.210 | 1.10 |
| 主发动机 | `engine` | `thrust` | 提升燃烧室压力与喷管效率、直接提高推力 | 140×规模 | 1.200 | 1.40 |

- 等级上限 50；**MK1–MK5 阶位按等级阈值 0 / 10 / 20 / 30 / 40 映射**。
- 每级给 `+XX KM` 有效航程增量，**有效航程 = 火箭基准航程 + Σ 部件累计增量**，升级当帧顶栏同步。
- 物理映射（`mission.ts:partPhysicsFromLevels`）：`engine → thrust`（0.8 → 1.0）、`fairing → drag`（1.35 → 0.85）、`heatShield → heat`（0.8 → 1.6，升速率 ÷ heat）、`fins → cooling`（0.7 → 1.7）。
- 老三子系统的经济通道顺位：收益倍率接 `engine`、载荷接 `fairing`、可靠度接 `fins`、科研收益接 `fins`——中后期 7 维度深度零丢失（`tests/economy.test.ts` 全部数值断言未放宽）。

---

## 4. 原创单指飞行模式

### 4.1 物理内核（`src/core/flight/ascent.ts`，409 行，零 import）

自研常数与公式（全部原创）：

| 常数 | 值 | 含义 |
| --- | --- | --- |
| `EARTH_MEAN_RADIUS_M` | 6,371,000 | 地球平均半径 |
| `SEA_LEVEL_GRAVITY_MPS2` | 9.80665 | 海平面重力加速度 |
| `ATMOSPHERE_SCALE_HEIGHT_M` | 8,500 | 大气标高（密度指数衰减） |
| `SEA_LEVEL_AIR_DENSITY_KG_M3` | 1.225 | 海平面空气密度 |
| `ASCENT_FIXED_STEP_SEC` | 1/120 | 固定物理子步 |
| `MASS_RETAIN_FLOOR` | 0.35 | 质量因子下限 |
| `OVERHEAT_THRUST_MAX_BONUS` | 0.45 | 红区额外推力上限（+45%） |
| `LOW_ALT_THRUST_RAMP_START` / `_SEC` | 0.55 / 1.5 | 低空推力 55% → 100% 平滑保护 |

积分链路：重力 `(R/(R+h))²` 递减 → 密度 `ρ₀·exp(-h/8500)` → 阻力 `k·ρ·v²·parts.drag`（与速度反向）→ 净加速度 `推力 − 重力 + 阻力`；推力 `rawThrust = (thrustAccel + g₀)/massFactor`，再乘 `parts.thrust`、红区过载加成、低空保护因子，二级另乘 `secondStageBoost`；升温 `heatCoef·(0.35 + 0.85·密度比)/parts.heat`，降温 `coolCoef·parts.cooling`。

### 4.2 会话层（`src/core/flight/session.ts`）

`FlightSession` 把物理包成可玩一局：`phase: preflight → flying → settled`、唯一输入 `thrust: boolean`（长按 = 推进 / 松开 = 熄火降温）、事件队列 `ignition / separation / reached / overheat / fuelout / end`、轨迹按 0.5 s 采样（走廊比例，与真实公里解耦，40 KM → 403,000 KM 共用同一存档格式）、个人最佳 ghost 轨迹。

### 4.3 飞行计划（`src/core/flight/mission.ts`）

走廊 `FLIGHT_CORRIDOR_UNITS = 14,000`（米）映射到「下一个未领里程碑」的公里数：早期 40 KM 与末期 403,000 KM 用同一套走廊物理与存档格式；`nextUnclaimedMilestone(claimed)` 决定本次目标。

### 4.4 界面（`src/ui/FlightScreen.ts`，834 行）

- **起飞前**：居中线稿火箭 + 细钢架塔、顶部目标里程碑名 + `0 KM`、底部 4 个部件 MK 蓝图徽章 + 微字「长按点火 · 松开降温」；点火 2 s 后画面自然淡出，**0 步弹窗教学**。
- **飞行中**：左侧垂直温度条（绿 → 琥珀 → 红分区刻度 + 实时读数）、右侧科技青燃料液柱（低空起飞段带平滑保护窗口）、最右缘通天高度标尺（实时亮青填充 + 大号冰白读数板 + 个人纪录水平虚线）、级间分离演出（柔和烟团 + 一级细线稿箭体翻滚下坠 + 二级续燃提速）、ghost 虚影。
- **结算**：纯深底细边蓝图卡片 ——「已达到 XX KM」/ 突破里程碑喜讯 / 本次领取数与全局收益倍率 / `¥ + 科研 + 声誉` / 扁平翠绿「重试」（免费）/ 次级「增程重试 ▶ 激励视频」/「返回发射场」。

---

## 5. 里程碑体系（18 阶 + 加法收益）

| # | KM | 名称 | bonus | # | KM | 名称 | bonus |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 40 | 冲出稠密大气层 | +2% | 10 | 720 | 空间站轨道 | +7% |
| 2 | 80 | 平流层巡航高度 | +3% | 11 | 1,000 | 极地轨道 | +8% |
| 3 | 120 | 平流层顶界 | +3% | 12 | 1,600 | 范艾伦辐射带下缘 | +9% |
| 4 | 140 | 临近空间高度 | +4% | 13 | 2,600 | 辐射带核心 | +10% |
| 5 | 160 | 中间层巡航 | +4% | 14 | 4,800 | 辐射带上缘 | +12% |
| 6 | 220 | 入轨高度 | +5% | 15 | 9,600 | 深空转移轨道 | +14% |
| 7 | 260 | 卡门线之上 | +5% | 16 | 35,786 | 地球同步轨道 | +18% |
| 8 | 360 | 近地轨道巡航 | +6% | 17 | 384,400 | 地月转移轨道 | +22% |
| 9 | 520 | 低地轨道部署 | +6% | 18 | 403,000 | 月球轨道 | +28% |

- 加法叠加：`milestoneBonusMult(claimed) = 1 + Σ bonus`，全满 **2.66×**；只统计**已领取**的里程碑。
- 收益倍率统一挂在全局收益通道（`DerivedStats.incomeMult`），因此站点收益、飞行结算、里程碑奖励等所有奖励同步生效（`tests/r2-milestones.test.ts` 断言领取 40 KM 后 `stats().incomeMult` 与 `stationCashPerMin` 同时上升）。
- 顶栏：有效航程大号数字 + `已飞 / 目标 KM` 进度条 + 目标里程碑名 + 里程碑进度节点，达标后自动无缝切到下一里程碑；主页里程碑条点击可展开**全 18 阶清单浮层**（状态点 / km / 名称 / bonus / 奖励 / 领取按钮 / 全局收益倍率）。

---

## 6. 基础设施科技（20 → 24，5 分组）

| 分组 | 项数 | 科技链 |
| --- | --- | --- |
| 通用 | 5 | `solid_boost → rp1_lox_cycle → methalox_regen → full_flow_staged → nuclear_thermal` |
| 工厂 | 5 | `heavy_transport → robot_assembly → smart_dispatch → dual_pad_ops → autonomous_lighthouse` |
| 发射 | 5 | `alloy_airframe → grid_fins → vertical_recovery → fast_refurb_48h → carbon_composite` |
| 货运 | 5 | `rideshare → orbital_cryo_depot → lunar_isru → mars_supply_line → deep_energy_array` |
| 回收 | 4 | `recovery_parachute_rack → recovery_drag_chute → recovery_heat_reuse → recovery_catch_ring` |

- **原 20 个 tech id 全部保留**（仅重新分组），新增 4 项回收科技；`TECH_BRANCH_META` 为唯一真源，`theme.ts` 的 `BRANCH_COLORS / BRANCH_NAMES / BRANCH_NAMES_EN` 改为从它派生，`Icons.branchIcon()` 同步为 5 分支映射。
- 分组切换 chips（通用/工厂/发射/货运/回收）+ 扁平蓝图风节点卡（科技名 / tier 徽章 / 效果说明 / 成本 / 前置提示 / 翠绿「研发」）。

---

## 7. 研发页重构（`src/ui/HangarScreen.ts` 重写 + `src/ui/PartsArt.ts` 新建）

1. **研发队列条**（整行扁平矩形）：左「空/研」槽位徽章（**槽位 1 = 免费槽**）+ 当前项目（部件名 · 目标 Lv.N · 科研点）+ 科技青等宽实时倒计时 + 细进度条 + 次级「看广告减时」按钮。
   - 严格顺序：`await platform.showRewardedAd('research_speed')` → `rewarded === true` 才 `sim.skipResearchTimer()`；否则 toast 失败原因。
2. **双页签**：「火箭部件」/「基础设施」，扁平矩形 + 1px 细描边、无渐变、无药丸；原「设施」页并入基础设施页。
3. **火箭部件页**：顶行 T1–T8 chips（现役青色描边、未解锁置灰并显示解锁条件）；左栏 1/3 宽 = 极细蓝图缩略图（复用 R1.6 `drawRocketArt` + 细钢架塔 + CAD 标尺）+ 大号「有效航程 XX KM」+「下一个里程碑目标 XX KM · 里程碑名」；右栏 2/3 宽 = 4 张工程卡（`PartsArt` 矢量线框图标 + 名称 + MK1–MK5 徽章 + 下一级 `+XX KM` + 累计 + 扁平翠绿「升级 ¥XX」+ 次级「研发」）。
   - 所有数值每帧直读 state（不缓存）→ 升级当帧顶栏有效航程同步。
4. **基础设施页**：5 组 chips + 节点卡 + 极细虚线科技树干线；删除旧 4 列硬编码列宽。

---

## 8. 视觉红线自检

- 底 `#060C14` + 极细 CAD 网格；卡 `#0B1420` + 1px `rgba(130,185,225,0.16)` 细边；圆角仅 `R.xs/sm/md/lg`（4/6/8/10）。
- 主按钮扁平 `#17C983`（按下 `#12B475`，字 `#03140C`）；选中 / 进度 / 高亮 `#29C7E8`；琥珀 `#E5A93B` 仅用于读数与警示微标；**零亮黄渐变大药丸、零粗白边贴纸、零 emoji**。
- 飞行界面火箭与坠落一级复用 R1.6 `invScale` 极细 CAD 线宽管线（`drawRocketArt`），未另起风格。
- `Ui.button` 的 primary 为琥珀渐变（违反红线），故研发页 / 飞行结算面板一律自绘扁平按钮。

---

## 9. 自动化验证（本机实测）

```
$ npm run check                      # typecheck + vitest + build + audit:origin + audit:wechat
EXIT=0
  tsc --noEmit                      0 errors
  vitest run                        Test Files 21 passed (21) | Tests 240 passed (240)
  build:web                         dist-web/app.js = 710809 bytes
  build:wechat                      files=19 total=880356 bytes (859.7 KB), game.js=433992 bytes
  audit:origin                      PASS（静态扫描 0 逆向痕迹 / 0 网络调用 / 0 原版常量）
  audit:wechat                      64/64 checks passed, total=880356 bytes (859.7 KB)
```

新增单测：

| 文件 | 例数 | 覆盖 |
| --- | --- | --- |
| `tests/r2-parts.test.ts` | 11 | 4 部件顺序、单一数据源（存档只留 `parts`）、老档迁移映射与 round-trip、MK1–MK5 阈值、升级后有效航程即时 +km、部件物理单调性与满配峰值更高、研发队列（槽位 1 / 入队扣科研 / 队列满拒绝 / 计时完成后等级 +1） |
| `tests/r2-flight.test.ts` | 11 | 120 Hz 定步确定性、部件增益有效、过热迫停（宽限内不迫停 / 超时迫停）、燃料耗尽惯性滑行、级间分离提速、100 次模拟无 NaN 且落点合理 |
| `tests/r2-milestones.test.ts` | 9 | 18 阶且含老档 km 值、加法倍率叠加、领取后 `incomeMult` 与站点收益上升、未达成不可领 / 已领不可重复领、下一里程碑切换、顶栏渲染文本（有效航程 / 下一里程碑 / 升级后新 KM / 领取后切档） |
| `tests/tech-r2.test.ts` | 7 | 24 项 / 5 分组分布、tier 连续、效果键合法、回收科技前置链 |

经济曲线未被放宽（`tests/economy.test.ts` 断言全部原样保留）：同 seed 20250308 下 T8 解锁 ≈ 356 active min（限 120–420）、`reachedAtDay` 23（限 21–45）、`launchesSucceeded` 4956（> 300）、最低设施轨等级 87（≥ 50）。

---

## 10. 截图（`docs/evidence-ts-r2/`，390×844 @2x → 780×1688 真实运行帧）

| 文件 | 字节 | 内容 |
| --- | --- | --- |
| `01-hangar-rocket-parts.png` | 212,797 | 研发页 · 火箭部件：队列条 + 双页签 + T1–T8 chips + 蓝图缩略图 + 有效航程 634.2 KM + 4 张 MK 工程卡 |
| `02-hangar-infrastructure.png` | 190,577 | 研发页 · 基础设施：5 分组 chips + 科技节点卡 + 前置提示 + 成本 |
| `03-flight-preflight.png` | 62,494 | 飞行 · 起飞前：目标里程碑 + `0 KM` + 线稿火箭 / 钢架塔 + 4 个 MK 徽章 + 「长按点火 · 松开降温」 |
| `04-flight-ascent.png` | 85,190 | 飞行 · 中段：**级间分离演出**（烟团 + 一级翻滚下坠 + 二级续燃）+ 温度条 / 燃料柱 / 高度标尺 / ghost 虚影 |
| `05-flight-settlement.png` | 210,863 | 飞行 · 结算：「已达到 220.0 KM」+ 突破里程碑喜讯 + 收益 + 重试 / 增程重试（激励视频）/ 返回发射场 |
| `06-milestone-list.png` | 284,359 | 里程碑清单：18 阶全表 + 全局收益倍率 ×1.21 + 领取状态 |

---

## 11. 主包体积（`dist-wechat/` 实测）

| 项 | 字节 | 说明 |
| --- | --- | --- |
| 主包合计 | 880,356（859.7 KB） | 预算 1,258,291 B（1.2 MB），**余量 377,935 B ≈ 369.1 KB** |
| `game.js` | 433,992 | R2 新增飞行界面 + 部件系统 + 18 阶里程碑后仍远低于预算 |

---

## 12. 遗留与 Phase 2

- **独立回收挑战小游戏**（旧 `challenge:landing` 慢动作玩法）按需求后置 Phase 2：`src/challenges/Challenges.ts` 模块、`landingGrade` / `landingRemainingTime` 等导出与全部单测保持原样，入口已从「星球」页删除，随时可重新挂回。
- 激励视频 4 个槽位（`offline_double` / `boost` / `flight_range` / `research_speed`）在 `WECHAT_AD_UNIT_IDS` 中仍为空串 = 开发期直接放行；提审前填入后台真实 adUnitId 即可，无需改逻辑。
- `tools/` 与 Unity 残留目录（`Assets/ Bundles/ Library/ Temp/ TestResults/ TextToolDatas/ UserSettings/`）未纳入提交。

---

## 13. 提交与推送

- 工作分支：`feat/ts-canvas-minigame`（origin 同名分支）
- 提交号：`18260d8`（父提交 `87555eb` R1.6 收尾）
- 推送记录：`87555eb..18260d8  feat/ts-canvas-minigame -> feat/ts-canvas-minigame`
- 本次提交范围：`starbase-ts/src/**`（config / core / ui）、`starbase-ts/tests/**`、`starbase-ts/scripts/shot-r2.mjs`、`starbase-ts/dist-wechat/game.js`（构建产物）、`docs/evidence-ts-r2/`、`docs/R2_DELIVERY_REPORT.md`
- 不提交：Unity 残留目录、`node_modules/`、本地构建中间件
- 推送后进入评审，评审通过再合并主干。
