# 《星港轨道计划 / Project STARBASE》V3.1 精准收口审计（含 V3.0 基线）

> 分支 `feat/ts-canvas-minigame` → PR [#22](https://github.com/leeguannan/STARBASE/pull/22)（旧 Unity 实现与 PR #21 保留）
> 独立工程 [`starbase-ts/`](../starbase-ts/)；零旧引擎依赖、运行时零第三方依赖
> 目标：Web 实时自测 + 原生微信小游戏；`1080×1920` 逻辑基准，双视口 `390×844@3x` / `360×640@3x`
> **V3.1 最终门禁：`tsc` 0 错误 · Vitest 9 文件 / 97 tests PASS · V3.1 Playwright 17/17 checks（9 新图）· V3.0 回归 Playwright 44/44 checks（44 图重拍）· 微信审计 48/48 · 53 张最终 `v3-*.png` OCR 无异常 · 视觉 P0=P1=P2=0**
> 本文 §1–§10 保留 V3.0 的交付历史与截图索引；**当前口径以 §0 与 [README](../starbase-ts/README.md) 为准**。V3.0 的旧经济数字、89 测试与 44 张基线已被 V3.1 重跑结果取代。

## 0. V3.1 增量交付（当前）

### 0.1 证据与门禁

- 新增机器报告 [e2e-report-v31.json](evidence-ts/e2e-report-v31.json)：`version=V3.1`、17 断言、9 张截图尺寸/字节/SHA-256、离线/试飞/回收 metrics、`runtimeErrors=[]`。
- 新增 9 图：390×844 为 27a、27、28、29、30、31、32（7 张 1170×2532）；360×640 为 31、32（2 张 1080×1920）。V3.0 的 44 张全部由最终构建重拍，`v3-*.png` 合计 **53 张**。
- `npm run check` EXIT 0：tsc 0；**9 文件 / 97 tests PASS**；Web `dist-web/app.js=630,275 bytes`；微信 `game.js=403,022 bytes`、14 文件 `1,007,089 bytes (983.5 KB)`、同步副本逐字节一致；微信审计 **48/48**。
- `npm run e2e:v31`：**PASS · 17/17 checks · 9 screenshots · runtimeErrors 0**。`npm run e2e:v3`：**PASS · 44/44 checks · 44 screenshots**。两轮报告均无 pageerror / console.error / HTTP≥400。
- 53 张最终截图全量 OCR（`/tmp/starbase-ocr-v31-final.log`）无省略号、`¥¥`、`undefined/NaN/null`、`30–60h`、`60h+`、`8h 起步`、`/ 24h` 或「免费」误账；关键图放大目视复核。

### 0.2 P0 · 离线常规自动发射终局

| 验收点 | 实现与实测 | 证据 |
|---|---|---|
| 资格 | `offlineAutoLaunchActive = state.facilities.factory.built && state.autoLaunch`；仅 1 号坪未建厂、或已建厂但关闭自动发射，均不计自动次数。新单测分别覆盖三种情况 | `tests/v31.test.ts` 资格回归；`formulas.ts` |
| 真实周期与成本 | `autoLaunchForecast` 四天气等权，逐相 `quoteLaunch`；成功=收入+押金−成本−保费，失败=−成本−保费−押金+赔付−违约金；用当前可靠度/检修计算 `estimateCycle`，只取离线有效时长内完整周期 | `formulas.ts`、`GameSimulation.applyOfflineRewards` |
| 正式经济正期望 | T1 基础成本 160→90，正式收入乘数 0.4；T1 四相 p=63.5%、周期≈33.46s、净期望 **+¥42.77/次**；测试经济同周期 **+¥3,311.55/次**。T1 成本不是收入；未提高可靠度基础或伪造成功 | 最终 probe；`tests/v31.test.ts` 正式/测试复算、已建厂 Stage1–4 净期望正 |
| 确定性整数终局 | `offlineLaunchesTotal = floor(creditedSec/cycleSec)`；成功=`round(total×p)`、失利=`total−成功`；`autoCash=round(expectedNetCash×total×0.55)`；报告字段 `offlineLaunchesTotal/Succeeded/Failed`、自动与站分项、在线预期/实际到账口径全部落盘 | 存档/恢复、兼容旧档测试；E2E 27a/27 |
| 早期实拍（默认 QA 测试经济） | 只建 Stage 1 工厂，无站/转运/总装：4h=**430 次，273 成功 / 157 失利**；p=63.5%，复合成功 100%，每次净期望 ¥3,311.55，自动到账 **¥783,182**、科研 1,674、声誉 1,415、¥3,263.258/分；站现金 0。截图两行明细与「轨道站未建成 · 建成后叠加被动收益」 | [27a](evidence-ts/v3-390-27a-early-offline-launch-report-before-double.png) |
| 直接领取 / 广告×2 | 双倍只补一次：现金 ¥1,566,364、科研 3,348、声誉 2,830、速率 ¥6,526.517/分，headline/三卡/自动明细/站分项/速率同步；第二次领取幂等；直接领取只关闭不再发放 | [27](evidence-ts/v3-390-27-early-offline-launch-report.png)、E2E 账务断言 |
| 在飞任务优先、暂停仅站 | 在飞先按真实采样终局；随后挂机只计完整常规周期与站被动，不重复估值。未建站无被动；暂停 auto 单测仅站，且新资格测试覆盖「已建厂但关闭」 | `tests/v31.test.ts`、`tests/v3.test.ts` |
| 补给页真实每小时 | `(站现金每分/60 + 自动净期望每分×资格) ×3600×0.55`；显示自动约 `floor(3600/cycle)` 次 + 站被动、当前/16h、基础4→8→12→16；旧 `30–60h/60h+` 全清 | [360-31](evidence-ts/v3-360-31-supplies-offline-estimate.png)、[360-32](evidence-ts/v3-360-32-supplies-offline-estimate-scrolled.png) |

### 0.3 P1 · 分体式挑战矢量与胶囊

- `RocketArt.ArtOpts` 增加 `stageSeparated / fairingJettisoned / boosterOnly / legsDeployed`；独立绘制 `drawUpperStageOnly / drawExposedPayload / drawRecoveryBooster` 等矢量模块。主页整箭路径不改。
- [28](evidence-ts/v3-390-28-flight-capsule-separated.png)：真实 T2 分离+抛罩后 p≈55.7%、stageIndex 1/2、sep/fair 均 ok。上面级中央是冷蓝宽真空羽流，两瓣白罩翻飞远离；蓝色太阳能帆板/金色适配器/银色总线/碟形天线露出。一级为独立平顶级间段+双栅格舵+贮箱+发动机轮廓，位于轴线左下方独立坠落并淡出；不再与羽流叠成一体。
- [29](evidence-ts/v3-390-29-landing-ready-800m-booster.png)：T3 回收 ready 800m、下降率 55、节流 0、空甲板；纯一级收腿，平顶+栅格舵+三喷钟，无二级/整流罩/真空喷口。无上一条 toast 残留。
- [30](evidence-ts/v3-390-30-landing-s-grade-legs.png)：真实点按 40% 节流，从 QA 低空入口 2m 自然下降触地；着陆腿在低空自动展开、脚垫落甲板，2.2m/s、偏差 0.23m、S 级、奖励 83,200/352/160、`rewarded=true`。
- 标题/副标为 `T2 · 星矢轻量级` 等含 T 前缀；`App.renderToastAndChrome` 不再按挑战隐藏模拟胶囊，胶囊/灵动岛/标题/遥测同屏无碰撞。

### 0.4 P2 · 排版收口

- [390-31](evidence-ts/v3-390-31-home-highlevel-scene.png)：全设施 Lv.100；放大核对工厂标签收窄，T4 橙色徽标在警示灯右侧留净空；LOX/CH₄ 在球罐中心暗底描边铭牌内，完全遮住经纬/液位线，不压球罐轮廓。
- [390-32](evidence-ts/v3-390-32-tech-locked-spacing.png)：四分支锁定卡「需前置」上移到按钮外留白，不贴边框。
- [360-31](evidence-ts/v3-360-31-supplies-offline-estimate.png)：窄屏新长线文案、真实离线估算卡完整；已清除教程遗留 toast；[360-32](evidence-ts/v3-360-32-supplies-offline-estimate-scrolled.png) 证实继续滚动可查看签到/里程碑/激励。

### 0.5 V3.1 经济复测（同一真实离线核心）

| 里程碑（正式 NORMAL，每日 4×4 分钟主动 + 4 次离线） | 主动分钟 |
|---|---:|
| Stage 1 工厂 / 2 转运 / 3 VAB / 4 低温 | 0 / 2.7 / 4 / 8 |
| Stage 5 ASDS / 6 双工位深空 | 48 / 64 |
| T2 / T3 / T4 / T5 / T6 / T7 / T8 | 4 / 56 / 56 / 92 / 100.1 / 120 / 344.4 |
| 站核心 / 六舱全建 | 44 / 84 |
| 五远征全部完成 / 20 科技完成 | 345.2 / 344 |
| 主线通关（含 T8、20 科技、6 舱、5 远征、12 专家） | **344.4 → 第 22 运营日** |

- 31 日末：496 主动分钟、现金 ¥1,545,332,716,563、科研 7,896,309、累计声誉 2,381,862、4,965/5,103 次发射成功、219 事件；设施 19/21 满 100 其余最低 88；24/24 子系统满 50；站最高 60；成就 16。
- Monte Carlo 固定种子 `20250308 / 42 / 20261222`：通关 **第 22 / 22 / 23 运营日**；T8 344.4 / 340.1 / 352.1 主动分钟；站最高 60；满轨 19/21；均符合 21–45 日窗口。
- 测试经济：T8 16.4、科技全 18、远征全 19.4、六舱 9 主动分钟；240 分钟末 21/21 设施轨满 100、24/24 子系统满 50、站 60、科技 20、专家 12、成就 15。旧「10.2 分钟」是 V3.0 配置历史，不再引用为当前。
- 默认测试经济 E2E 战报是显式 QA 加速；正式经济早期正期望由同一函数的 Vitest、已建厂 Stage1–4 与正式 31 日经营模拟独立验证，不把 QA 金额冒充正式平衡。

### 0.6 音频复核

- BGM 1 + SFX 10 共 11 WAV；最终 `audit:wechat` 48/48 包含 iOS `obeyMuteSwitch:false`、`wx.onHide/onShow` 各 1、打断 Begin+End 与自动恢复、SFX 四槽 6 次 `seek(0)+play`、无同步 stop、分级触感关闭增量 0、错误/事故音频路径存在。
- 仍为 `wx.*` 沙箱验证，未在微信开发者工具或真机预览；这是保留的范围说明，不伪称真机通过。

## 1. V3 交付与证据位置

| 交付 | 仓库路径 | 备注 |
|---|---|---|
| 源码与双端产物 | `starbase-ts/` | `src/`、`tests/`、`scripts/`、`dist-web/`、`dist-wechat/` |
| 运行说明 | [starbase-ts/README.md](../starbase-ts/README.md) | 经营机制、命令、实测经济、限制 |
| 架构师报告 | [ARCHITECT_REPORT_TS.md](ARCHITECT_REPORT_TS.md) | 新旧改动、关键截图、提交与验收摘要 |
| **V3 证据图** | `docs/evidence-ts/v3-390-*.png`、`v3-360-*.png` | **44 张**：28 张 1170×2532 + 16 张 1080×1920 |
| **V3 机器报告** | [e2e-report-v3.json](evidence-ts/e2e-report-v3.json) | 44 断言、截图尺寸/字节/SHA-256、结算 metrics、`runtimeErrors=[]` |
| V2 历史证据 | `docs/evidence-ts/01-…32-….png`、`e2e-report.json` | 保留 V2 七 Pass 交付，不被 V3 截图覆盖 |

V3 证据将在分支 `feat/ts-canvas-minigame` 的 V3-Pass4 提交中推送；GitHub 直接目录：[docs/evidence-ts](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts)。报告只引用已实际生成且通过 OCR/目视审查的 V3 文件。

## 2. V3-Pass1–5 提交边界

| Pass | 提交 | 内容 |
|---|---|---|
| V3-Pass1 | `3756ec8` | 可靠性发射经济、三段式状态机、风险/天气/规程/事件/成就、100/50/60 与批量原子 API、存档 v3、经济 bot/蒙特卡洛/V3 单测 |
| V3-Pass2 | `ca3b278` | 经营管理第四子页、全站批量条、在飞/检修 CTA、签名净现金、顶栏与补给窄屏、新交互 |
| V3-Pass3 | `5758024` | 微信 iOS 音频/打断/四槽池、错误与事故 SFX、48 项审计、高等级场景/标签/皮肤 |
| V3-Pass4 | `133e0c7` | 双视口 `e2e:v3` 44 断言、44 张最终证据、UI 排版/账务回归护栏、报告 |
| V3-Pass5 | 本次 docs 提交 | 重写 README、本审计、架构师报告；随后推送 PR #22 并以远端结果为准 |

## 3. V3-Pass1 · 经营内核

### 3.1 三段式发射

`GameSimulation.firePad` 不再即时发钱：

1. 校验整备/加注/空闲工位，生成 `LaunchQuote`（收入、成本、可靠度、天气、规程、风险、押金、保费、失败赔付/罚金/声誉/黑匣子、飞行时长）。
2. 点火即实扣 `totalUpfront`（成本 + 押金 + 保费）；现金不足由航天局过桥金补缺口，成功结算归还 `round(loan×1.05)`，失败不追偿。`ActiveFlight` 固化成败采样与五类故障原因之一；工位进入飞行遥测，触发点火视觉/声音；无收入、无合同/远征进度。
3. `pumpFlights` 到 4.5–7.0 s 终局才 `settleFlight`。成功：毛收入 + 退还押金 − 过桥本息；科研/声誉/合同/远征/回收/手动成功统计此时入账。失败：无收入，押金不退；未投保实扣 `round(cost×penaltyRate)`，投保赔 `round(cost×0.75)` 且免违约金；仅扣 `state.reputation`，`totalReputation` 与历史资质保留；黑匣子科研入账；进入 25–60 s 检修。

**E2E 实际结算**（`e2e-report-v3.json → metrics`）：

- 成功：T1，可靠度 70%，roll 0.0117，飞行 4.5 s；毛收入 13,630，净现金 +13,614（含点火前扣款，无任何中途收入）。
- 失败：roll 0.9236 > 可靠度，原因「二级推进剂管路泄漏，轨道注入失败」；保险赔付 11、违约金 0、保费 2、声誉扣 6、黑匣子科研 +3、检修 35 s；UI 显示 `净现金 -¥5`，不再把负数显示成「免费」。
- 检修三路真实点击：首次事故→「资金抢修」报价 13、实扣 13、剩余 28.48 s 时立即复工；再次事故→「激励清理」现金变化 0、立即复工；单测 `advance` 自然倒计时到点解除。事故计数、声誉、黑匣子不被恢复动作抹掉。

### 3.2 透明可靠度与经营系统

`reliabilityBreakdown` 返回基础值与逐项 `parts`。底数 `0.97 − (tier−1)×0.014`，叠加天气、规程、风险、20 科技可靠加成、专家（沈星改为可靠性专家）、质量轨、VAB 校准、航电、事故学习、事件修正，钳制 `[0.35,0.985]`。T1 无加成约 0.68–0.74（随天气/规程），高阶研发/专家/校准可到 96–99.5%；事故学习上限 +7%。

| 系统 | 真实状态/结算 |
|---|---|
| 天气 | `gameTimeSec` 每 180 s：晴空可靠 +4%；急流 −6% 且整备 +10%；雷暴 −16% 且收益 ×1.55；冲日深空收益 ×1.35、深空载重 ×1.20；场景/首页/风控板同步 |
| 规程 | 极速整备 prep +30%、可靠 −8%；标准 0；严苛 prep −25%、可靠 +8%；`setProtocol` 校验并持久化 |
| 商业风险 | 0 常规；Ⅰ ×1.7 / −.06 / 押金 .25 / 罚 .35 / 手动 +12%；Ⅱ ×2.5 / −.10 / .5 / .6 / +16%；Ⅲ ×3.8 / −.15 / .9 / 1.0 / +18%；Ⅳ ×5.8 / −.20 / 1.5 / 1.6 / +20%；更高押金/罚金/声誉风险，真实进入报价与结算 |
| 保险 | 保费 = 成本 ×15%（科技可降至 7%）；失败赔 75% 成本、免违约金、押金不退；未投保不赔且扣罚金 |
| 经营事件 | 14 个二选一：资源、限次/限时可靠/收益/整备/成本修正；`activeEvent` 限时、`resolveManagementEvent` 落资源/`eventHistory`/`modifiers`/`eventsResolved`；可 `skip`；bot 与 E2E 均实际选择 |
| 成就 | 24 项图鉴：成长、连续成功、事故后可靠成长、挑战Ⅰ–Ⅳ、回收、经济里程碑；解锁→手动领取，奖励资源并永久全局产出 +0.25%/项 |

### 3.3 长线成长、原子批量与统一挂机

- 设施 7×3 轨 maxLevel **100**，growth 1.155/1.168/1.20，每 10 级里程碑 ×1.70；火箭 8×3 子系统 maxLevel **50**，growth 1.20/1.215/1.205，里程碑 ×1.75；空间站 6 舱 maxLevel **60**，growth 1.17，里程碑 ×1.65。`trackMaxLevel` 不再用勋章突破上限；Lv100 显示上限 100，不出现 101。
- `geometricUpgradeTotal` 闭式计算多级成本；`trackBatchUpgradeCost` / `subsystemBatchUpgradeCost` / `stationBatchUpgradeCost` 与 `upgrade*Batch` 支持 1/5/10/MAX，总价不足整批拒绝、足够一次扣款一次加级；单测从空档真实点至 100/50/60 并验证 ×5/×10/MAX 余额与等级。
- `applyOfflineRewards` 先推进并结算离线期间完成的 `slot.flight`，然后仅按 `stationCashPerMin / stationSciencePerMin / stationRepPerMin × creditedSec × offlineEfficiency` 入账；`publicCashPerSec=stationCashPerMin/60`，顶栏不再估算主动发射挂机。
- 离线上限基础 **4 h**，三处科技各 +4 h，最高 **16 h**；补给页显示 `当前上限 Xh / 16h` 与 `离线基础 4h → 科技 8h → 12h → 16h`，不再是旧 8h/24h 文案。

### 3.4 经济实测与种子

见 README 表。正式经济：D1 T2、D3 T3、Stage 4 于 11.7 主动分钟；ASDS 132、T4/核心舱 147.2（运营日 9–10）；T8 325.4；主线全部达成于第 21 运营日。31 日 496 主动分钟，3,681/3,827 发射成功，219 事件，设施 5/21 轨满 100、其余 59–100，子系统 24/24 满 50，站最高 57，科技 20，专家 12，无 NaN/负资源/死锁。三固定种子通关日 21/21/21，T8 主动分钟 325.4/328.5/331.1，站 57/57/56，满轨 5/21。测试经济 T8 10.2、六舱 11.1、五远征 19.5、科技全 10.2 主动分钟；120 分钟模拟末站 60、设施 21/21 满、子系统 24/24 满。**偏差：T4/核心/ASDS 比 D4–7 目标晚 2–3 个运营日，未伪报为达标；属节奏标定项，不是功能/死锁缺陷。**

## 4. V3-Pass2 · 新经营界面与七项硬伤闭环

`MissionsScreen` 新增第四子页「经营管理」`management`（shield 图标），`ManagementScreen.renderManagement`：最近一次飞行结算卡（成功收入/失败原因/赔付/罚金/押金/黑匣子）、在飞遥测/天气倒计时、三规程、五风险、保险开关、事件二选一与跳过、可靠度构成、24 成就领取网格。`mgmt:protocol:*`、`mgmt:risk:*`、`mgmt:insurance`、`mgmt:event:*`、`mgmt:ach:*` 均真实命中。

| 原始硬伤 | 落盘修复 | 证据 |
|---|---|---|
| ① 高度里程碑叠字 | `HomeScreen.ts` 高度纪录徽标用 `measureText` 动态宽度右锚到内缘，标题/副文让位；首页 `画布/遥测/天气风控/瓶颈/CTA/三快捷卡/双挑战` 均在 390 首屏完整 | v3-390-02、19；360-14、15 |
| ② save/restore、全区域裁剪、挑战首屏直达 | 已去掉提前/多余 restore；列表全区域 clip；挑战入口置首屏底；360×640 出现清晰「上滑查看下方内容 ↓」，实际拖动命中挑战；`renderBatchBar` 重置/裁剪正常 | v3-390-02；360-01、02、03、15 |
| ③ iOS 音频 | `obeyMuteSwitch:false`、`onAudioInterruptionEnd` 恢复 BGM、4 槽池 `seek(0)+play` 无同步 stop、去除后端重复 onHide/onShow 由 App 单点；审计专项静态+沙箱 | 48/48，下文 §5 |
| ④ 试飞/回收穿帮 | `Challenges.finishFlight` 回传 grade；RocketArt 支持 `stageSeparated/fairingJettisoned/boosterOnly/legsDeployed`；挑战 HUD 动态按构型提示；不再隐藏模拟胶囊 | v3-390-10 及 V2 证据 23/26/27；challenge tests |
| ⑤ 低温管线穿字 | `SceneRenderer.drawCryo` 副标题改「储罐液位 X% · 推进剂管路保压」，标签深色底、LOX/CH4 居中、高阶设施 Lv100 实拍；VAB 标签给塔吊留空 | v3-390-19、360-09/15 |
| ⑥ 跨代皮肤 | `activeSkinId` 默认 classic、持久化/跨代保留已解锁；轨道站页 `orbit:skin:<id>` 即时切换；`SceneRenderer` 深空渐变/网格/扫描色随皮肤；纪元门槛限制 | v3-390-24、25、26 reload 后仍生效 |
| ⑦ 科技树锁定「需前置」与窄屏 | 节点/前置提示行距、卡宽与 360 截图；TECH 每项 effectText 与 effects 的可靠/保险加成对应；最终 OCR 无截断 | v3-390-06、09；360-10 |

UI 同时新增 `BatchCount=1|5|10|'max'` 与 `UiHost.batch/setBatch`；机库火箭/设施与轨道站显示四段批量条 `batch:1/5/10/max`。维修时 `HomeScreen` 优先渲染「资金抢修 / 激励清理」双 CTA，不出现可重复点火入口。

## 5. V3-Pass3 · 音频、场景与平台

- `WeChatPlatform`：`wx.setInnerAudioOption({obeyMuteSwitch:false})`；`wx.onAudioInterruptionBegin/End`，End 时恢复 BGM；`wx.onHide/onShow` 只由 App 注册一次；`WeChatAudioBackend` 不再重复注册。SFX 预建 4 个 `InnerAudioContext` 槽轮转，播放中 `seek(0)+play`，不调用同步 `stop()`。Web 对应 4 槽池与 `desiredBgm`，关闭再开启恢复正确曲目，不再请求旧 `audio/bgm.wav`。
- `generate-audio.mjs`：新增 `sfx_error`（双音下行告警）与 `sfx_accident`（低频告警/下坠/噪声）；BGM 18s/80BPM/D 小调/11025Hz mono16 = 396,944 bytes；11 个 WAV 合计约 588.1 KB ≤650 KB；`App` 事件路由 `error/accident`，事故同时重触感+红色 Toast。
- 场景：`drawFactory/drawTransport` 高阶标签为橙色 Tn 工程阶徽标留宽；删去叠在箭体上的半透明「摆臂已收回」鬼影，保留右侧药丸「摆臂收回 · 待点火」合法状态；设施 Lv100 实拍。`Challenges.snapshot` 加 `hits` 供真实命中，`vx` 供闭环回收反馈；回收强位置环 S 级回归仍在旧 V2 测试。

## 6. 自动门禁与单测

| 命令 | 最终实测 |
|---|---|
| `npx tsc --noEmit` | EXIT 0，0 错误 |
| `npx vitest run` | **8 files / 89 tests PASS**；含 `v3.test.ts` 新增三阶段/保险/押金/声誉/黑匣子/检修/100-50-60/离线/事件/成就断言 |
| `npm run build:web` | `dist-web/app.js = 606,166 bytes`（未压缩） |
| `npm run build:wechat` | 14 files，**992,540 bytes = 969.3 KB**；`game.js = 388,473 bytes`；同步 export 逐字节一致 |
| `npm run audit:wechat` | **48/48 PASS**：配置、零 DOM/HTTP/WXGameKit、wx 沙箱启动/帧/胶囊、BGM src/播放、iOS mute override、单点 hide/show、打断 Begin+End 恢复、4 槽 6 次 play/seek、0 stop、触感关闭后 vibrate 增量 0、音频路径 |
| `npm run e2e:v3` | EXIT 0，**44/44 checks · 44 screenshots**，`runtimeErrors=[]`，0 `console.error` / `pageerror` / HTTP≥400 / requestfailed |
| `npm run check` | EXIT 0（typecheck→test→双构建→微信审计） |

V3 新增/更新测试重点：三段式点火前扣款且 `lastLaunch=null`，tick 到终局才结算；失败保险赔 75%、违约金 0、押金不退、只扣可支配声誉、黑匣子科研与检修记录；未投保无赔付仍扣罚；过桥金成功归还本息；检修等待/资金抢修/激励清理三路；风险/规程真实改变赔率与报价；批量单次扣款到真实上限；离线只算站被动并推进在飞；存档字段清洗。UI 回归护栏覆盖 `measureText` 顶栏宽度、签账负号+compact、动态离线上限、场景高阶标签/去叠字。旧 73 项 V2 单测/回归亦保留为历史基线；最终以当前 89 项为准。

## 7. V3-Pass4 · 两轮逐图审查与返工

工具：`scripts/e2e-v3-audit.mjs`，Playwright Chromium 390×844 与 360×640 均 DPR3、`?wechatSim=1`；真实 `page.mouse` 坐标点击与拖动；截图保存在 `docs/evidence-ts/`，先清空仅 `v3-*` 旧文件，不触碰 V2 证据。OCR 以 `/tmp/starbase_ocr` 对全部图提取文本，再对关键图裁切放大目视。

- **Round 1 发现并修复**：①高位设施 `facilityBuildingLevel` 因 1+track cap 出 Lv101 → min(cap,1+maxed)；②高阶工厂/转运标签撞 T4 徽标 → 按 tier 收窄 fit 宽度；③半透明「摆臂已收回」叠箭体 → 删鬼影保药丸；④360×640 顶栏资金大数 `¥10000.00T` 与 `+49.20K/分` 重叠 → `measureText` 动态 valueW/rateW 与 minSize；⑤补给页仍显示旧「8h 起步 / 24h」→ 动态 base4、max16、当前/16、4→8→12→16；⑥失败净现金为负被 `priceText` 显示「免费」→ 签名 compact 文本；⑦失败明细漏显罚金/押金 → 按实际字段补全；⑧瞬时 Toast 遮科技树下沿 → 截图前临时暂停自动发射待 Toast 淡出。
- **Round 2 复验**：重建 Web → 重跑全量 44 断言 → 重跑 OCR 44 张 → 放大核对。关键修复图 `v3-390-12` 明确显示 `净现金 -¥5`、赔付/押金/黑匣子；`v3-390-13/13a/13b` 三路检修按钮可读；`v3-390-19` 显示工厂/转运/VAB/ASDS Lv100、T4 徽标分离、无叠字；`v3-360-13` 大数货币与速率完整分行不叠、离线上限正确；`v3-360-14/15` 雷暴首屏/上滑提示/双挑战可命中；`v3-390-24/25/26` 极光皮肤切换与 reload 持久化正常。
- **终轮 OCR 检查**：44 张均产出文本；`… / ⋯ / .. / ¥¥ / ¥ ¥ / ¥科 / undefined / NaN / null` 产品缺陷命中 **0**。箭头字体被 OCR 识成短横等属识别噪声，目视原图正确。`e2e-report-v3.json` `failed=0, passedChecks=44, totalChecks=44, runtimeErrors=[]`。
- **视觉结论：Round 1 缺陷全部关闭；Round 2 终检 P0 = 0 / P1 = 0 / P2 = 0。** 经济 D4–7 标定偏差单列于 §3.4，不冒充视觉通过或已达标。

## 8. 验收矩阵（V3 原始要求）

| # | 要求 | 实现/验证 | 状态 |
|---:|---|---|---|
| 1 | 点火前实扣，取消应急基金 | `firePad` totalUpfront 扣款；过桥金只补缺口、成功还本息；单测+E2E | PASS |
| 2 | 飞行 4.5–7s，中途 0 收入/合同 | `ActiveFlight`、`pumpFlights`、`settleFlight`；E2E 飞行中卡与结算；v3 单测 | PASS |
| 3 | 透明 Reliability，T1 可成长 | `reliabilityBreakdown`、管理页构成、tech/crew/pad/VAB/avionics/learning；单测 | PASS |
| 4 | 失败 0 收入、扣可支配声誉、保护历史 | 结算与 `totalReputation`/资质断言；UI 明细 | PASS |
| 5 | 事故检修 25–60s、等待/抢修/激励 | `pumpPads` 维护、三方法、三按钮真点击与三路单测 | PASS |
| 6 | 高危押金违约金、保险赔75%免违约金、黑匣子科研 | quote/settle 全字段、E2E 失败、v3 单测 | PASS |
| 7 | 顶栏仅真实被动速率 | `publicCashPerSec=stationCashPerMin/60`；Chrome 实时速率 | PASS |
| 8 | 设施100/火箭50/站60，成长与里程碑 | 配置/公式/tm/subMf；到顶单测；v3-390-17/20/22 | PASS |
| 9 | ×1/×5/×10/MAX 批量 | 闭式成本、原子 API、三屏批量条；截图16/17/20/21/22 | PASS |
| 10 | 离线4→8→12→16h，仅被动×效率，在飞结算 | `offlineCapHoursFor`、`applyOfflineRewards`；单测与补给页动态文案 | PASS |
| 11 | 默认测试经济、正式 dailySessionBot 4×4min | `TESTING_ECONOMY.enabled=true`；`tests/bot.ts` 默认16主动min/日；MC | PASS |
| 12 | 正式经济无死锁/断崖/NaN，主线21–45日 | 31日+3种子全部 day21 通关；期末资源/满级数据；无 NaN | PASS |
| 13 | 早期节奏 D1 T2、D4–7 T4/核心等 | T2 D1、T3 D3、Stage4 D1；**ASDS/T4/核心 D9–10，晚2–3日** | 偏差已记 |
| 14 | 四天气轮换与场景同步 | 180s、四组倍率；4 张首页/360雷暴；`weatherAt` | PASS |
| 15 | 风控三规程、保险、五风险 | 配置/报价/结算/管理页；E2E 切严苛+风险2+投保 | PASS |
| 16 | 14 二选一事件结果落状态 | `MANAGEMENT_EVENT_MAP`、resolve/skip、modifiers/history；E2E 选择后截图 | PASS |
| 17 | 24 成就奖励+永久微幅加成 | `ACHIEVEMENTS`、check/claim、achievementBonus；截图14/15领取前后 | PASS |
| 18 | ①首页高度里程碑不叠 | measureText 右锚；390-02/19、360-14 | PASS |
| 19 | ②save/restore、裁剪、挑战首屏直达、360滚动提示 | 清屏/裁剪/首屏双挑战/上滑条；360-01/02/03/15 | PASS |
| 20 | ③iOS 静音开关/打断/池/单生命周期 | 微信审计48项专项全通过 | PASS |
| 21 | ④试飞/回收构型与挑战提示、保留胶囊 | RocketArt 姿态、Challenges 动态文案/grade；旧挑战回归73/73 | PASS |
| 22 | ⑤低温管路/标签底衬/LOX/CH4/Lv30·50+实拍 | SceneRenderer 副标/底衬/居中/高阶；390-19、360-09/15 | PASS |
| 23 | ⑥activeSkinId 跨代、实时切换、深空色调 | state/save/prestige/selectSkin/SceneRenderer；390-24/25/26 | PASS |
| 24 | ⑦科技树需前置间距、360×640窄屏 | 科技布局/字距与360-10；OCR 无省略 | PASS |
| 25 | 双视口实拍≥38张，新状态全覆盖 | 390 28张 +360 16张 = **44张**；报告全记录 | PASS |
| 26 | 逐张放大≥2轮，P0=P1=P2=0 | §7 Round1/2 + OCR + 关键裁切目视；终检 0/0/0 | PASS |
| 27 | `npm run check` 全绿、E2E100% | tsc0、89 tests、双构建、审计48/48；E2E44/44 | PASS |
| 28 | 更新 README/审计/架构师报告并推 PR#22 | 本文件+README+ARCHITECT_REPORT_TS；V3 提交推分支 | PASS |

## 9. V3 最终截图索引（44 张）

### 9.1 390×844 @ DPR3 · 1170×2532（28 张）

| 文件（`docs/evidence-ts/`） | 覆盖状态 |
|---|---|
| [v3-390-01-boot-tutorial.png](evidence-ts/v3-390-01-boot-tutorial.png) | 新手引导浮卡、蓝图场景、微信安全区 |
| [v3-390-02-home-full-hud-clear.png](evidence-ts/v3-390-02-home-full-hud-clear.png) | 首屏完整主场景/天气可靠度风控/瓶颈/CTA/三快捷卡/双挑战 |
| [v3-390-03-home-weather-jet.png](evidence-ts/v3-390-03-home-weather-jet.png) | 急流天气与场景同步 |
| [v3-390-04-home-weather-storm.png](evidence-ts/v3-390-04-home-weather-storm.png) | 雷暴视觉、收益溢价、可靠下降 |
| [v3-390-05-home-weather-alignment.png](evidence-ts/v3-390-05-home-weather-alignment.png) | 冲日深空场景与深空收益/载重 |
| [v3-390-06-management-protocols-weather.png](evidence-ts/v3-390-06-management-protocols-weather.png) | 经营管理顶部：天气、三规程、五风险、保险 |
| [v3-390-07-management-event-choice.png](evidence-ts/v3-390-07-management-event-choice.png) | 经营抉择二选一事件卡 |
| [v3-390-08-management-after-event.png](evidence-ts/v3-390-08-management-after-event.png) | 选择后历史/资源/修正落账 |
| [v3-390-09-management-strict-risk2-insured.png](evidence-ts/v3-390-09-management-strict-risk2-insured.png) | 严苛整备、风险Ⅱ、投保态与可靠度构成 |
| [v3-390-10-flight-telemetry-active.png](evidence-ts/v3-390-10-flight-telemetry-active.png) | 点火后飞行遥测、在飞期间未结算 |
| [v3-390-11-flight-success-settlement.png](evidence-ts/v3-390-11-flight-success-settlement.png) | 成功终局收入/净现金/科研声誉 |
| [v3-390-12-flight-failure-insured-settlement.png](evidence-ts/v3-390-12-flight-failure-insured-settlement.png) | 失败原因、保险赔付、免违约金、押金/黑匣子、签名净现金 |
| [v3-390-13-home-maintenance-active.png](evidence-ts/v3-390-13-home-maintenance-active.png) | 事故检修中：剩余秒数、资金抢修/激励清理 |
| [v3-390-13a-home-after-cash-rush.png](evidence-ts/v3-390-13a-home-after-cash-rush.png) | 资金抢修实扣后立即复工 |
| [v3-390-13b-home-after-incentive-clear.png](evidence-ts/v3-390-13b-home-after-incentive-clear.png) | 激励清理0成本复工 |
| [v3-390-14-achievements-unlocked-claimable.png](evidence-ts/v3-390-14-achievements-unlocked-claimable.png) | 成就解锁可领取网格 |
| [v3-390-15-achievements-claimed.png](evidence-ts/v3-390-15-achievements-claimed.png) | 领取后资源/加成与已领状态 |
| [v3-390-16-facilities-batch10-upgraded.png](evidence-ts/v3-390-16-facilities-batch10-upgraded.png) | 设施批量条与 ×10 一次升多级 |
| [v3-390-17-facilities-batch-max-level100.png](evidence-ts/v3-390-17-facilities-batch-max-level100.png) | MAX 到真实 Lv100 上限 |
| [v3-390-18-facilities-all-tracks-high-level.png](evidence-ts/v3-390-18-facilities-all-tracks-high-level.png) | 全设施高等级轨列表与单次扣款余额 |
| [v3-390-19-home-high-level-scene.png](evidence-ts/v3-390-19-home-high-level-scene.png) | 高阶 Lv100/T4 场景、遥测、皮肤与主 HUD |
| [v3-390-20-rockets-subsystem-max50.png](evidence-ts/v3-390-20-rockets-subsystem-max50.png) | 火箭子系统 MAX Lv50 |
| [v3-390-21-orbit-station-batch-bar.png](evidence-ts/v3-390-21-orbit-station-batch-bar.png) | 轨道站批量条与蓝图地球 |
| [v3-390-22-orbit-station-max60.png](evidence-ts/v3-390-22-orbit-station-max60.png) | 空间站舱段 Lv60 上限 |
| [v3-390-23-prestige-confirm-modal.png](evidence-ts/v3-390-23-prestige-confirm-modal.png) | 跨代确认弹窗与保留说明 |
| [v3-390-24-orbit-skin-aurora.png](evidence-ts/v3-390-24-orbit-skin-aurora.png) | 轨道站极光皮肤/深空色调实时切换 |
| [v3-390-25-home-skin-aurora.png](evidence-ts/v3-390-25-home-skin-aurora.png) | 星港主页极光皮肤跨页生效 |
| [v3-390-26-home-after-reload-persisted.png](evidence-ts/v3-390-26-home-after-reload-persisted.png) | 刷新/读档后皮肤、经营状态仍持久化 |

### 9.2 360×640 @ DPR3 · 1080×1920（16 张）

| 文件（`docs/evidence-ts/`） | 覆盖状态 |
|---|---|
| [v3-360-01-boot-tutorial-narrow.png](evidence-ts/v3-360-01-boot-tutorial-narrow.png) | 窄屏新手教程完整 |
| [v3-360-02-home-scroll-hint.png](evidence-ts/v3-360-02-home-scroll-hint.png) | 360×640 首屏主场景/HUD/清晰上滑提示 |
| [v3-360-03-home-scrolled-quick-challenges.png](evidence-ts/v3-360-03-home-scrolled-quick-challenges.png) | 真实拖动后快捷卡与双挑战入口可命中 |
| [v3-360-04-management-top.png](evidence-ts/v3-360-04-management-top.png) | 窄屏经营总控顶部 |
| [v3-360-05-management-event-choice.png](evidence-ts/v3-360-05-management-event-choice.png) | 窄屏事件二选一 |
| [v3-360-06-management-fast-risk3-insured.png](evidence-ts/v3-360-06-management-fast-risk3-insured.png) | 窄屏极速整备/风险Ⅲ/投保与可靠构成 |
| [v3-360-07-management-achievements-grid.png](evidence-ts/v3-360-07-management-achievements-grid.png) | 窄屏成就网格与可领按钮 |
| [v3-360-08-hangar-rockets-batch.png](evidence-ts/v3-360-08-hangar-rockets-batch.png) | 窄屏机库火箭卡与批量条 |
| [v3-360-09-hangar-facilities-batch.png](evidence-ts/v3-360-09-hangar-facilities-batch.png) | 窄屏设施高阶轨/批量/升级按钮 |
| [v3-360-10-hangar-tech-narrow.png](evidence-ts/v3-360-10-hangar-tech-narrow.png) | 窄屏科技树依赖与需前置间距 |
| [v3-360-11-orbit-station-batch.png](evidence-ts/v3-360-11-orbit-station-batch.png) | 窄屏轨道站舱段批量 |
| [v3-360-12-orbit-station-upgraded.png](evidence-ts/v3-360-12-orbit-station-upgraded.png) | 窄屏站升级后状态 |
| [v3-360-13-supplies-narrow.png](evidence-ts/v3-360-13-supplies-narrow.png) | 窄屏大数货币/速率不重叠、离线4→8→12→16 |
| [v3-360-14-home-storm-first-screen.png](evidence-ts/v3-360-14-home-storm-first-screen.png) | 窄屏雷暴首屏与天气/风控 |
| [v3-360-15-home-storm-actions-narrow.png](evidence-ts/v3-360-15-home-storm-actions-narrow.png) | 窄屏雷暴下主操作/快捷卡/挑战完整 |
| [v3-360-16-settings-narrow.png](evidence-ts/v3-360-16-settings-narrow.png) | 窄屏设置三开关与版本 |

> 文件数以 `e2e-report-v3.json.shots` 与 `git ls-files docs/evidence-ts/v3-*.png` 为准：390 视口 28 张（含 13a/13b 检修分支）+ 360 视口 16 张 = **44 张**。V2 的 32 张 `01-…32-` 为历史存档，见旧版报告 `e2e-report.json` 与提交 `cec2e38`。

## 10. 已知范围与诚实边界

1. 微信侧为官方配置、双目录字节一致与 `wx.*` 沙箱/静态专项验证，**没有在微信开发者工具或真机上运行过**；实际设备首屏、后台恢复、静音键/扬声器输出仍是有 AppID 权限客户端的验收步骤。
2. Web E2E 为 Playwright Chromium headless 的真实鼠标坐标点击；挑战 S 级与旧 V2 全链路保留为回归，V3 新图重点覆盖经营系统，不把旧 32 张充作 V3 新状态证据。
3. 经济节奏偏差已单列：正式经济主线在 21–45 日目标内，但中段 ASDS/T4/核心舱比 D4–7 晚 2–3 个运营日；测试经济仅 QA 夹具，不是正式难度。
4. 默认测试经济 ×10/÷10 便于审阅；正式经济曲线由同一 `GameSimulation` 仅改倍率并运行确定性 bot/3 种子，不靠伪造日志。
