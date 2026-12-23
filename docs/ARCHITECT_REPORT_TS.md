# 致架构师：STARBASE V3.1 精准收口交付报告

> 日期：2026-12-23 · 分支 `feat/ts-canvas-minigame` · PR [#22](https://github.com/leeguannan/STARBASE/pull/22)（旧 Unity / PR #21 未动）
> 工程：[`starbase-ts/`](../starbase-ts/) · 当前口径：[README](../starbase-ts/README.md) · 完整验收：[TS_REBUILD_AUDIT.md](TS_REBUILD_AUDIT.md) §0
> V3.0 的 44 项基线保留并已在最终构建上全部重跑；V3.1 追加 9 张实证，合计 **53 张 `v3-*.png`**

## 1. 这次只收口三项

| 优先级 | 原始缺口 | V3.1 交付 |
|---|---|---|
| P0 | 离线只有轨道站被动；常规自动发射没有终局统计，早期离线收入失真 | 真实净期望/完整周期/失败成本/押金/保险/赔付/规程/风险进入 `applyOfflineRewards`；报告整数次数与两行明细；补给估算同源；双倍只补一次且派生速率同步 |
| P1 | 挑战火箭仍是整箭/占位矩形，ready 时已贴甲板，胶囊被隐藏 | `RocketArt` 增加分体 opts 与独立矢量模块；试飞分离只让上面级真空点火，一级独立侧下坠；抛罩露蓝帆卫星；回收全程纯一级、ready 800m 高空、低空自动展腿、S 稳落；胶囊恢复 |
| P2 | 旧挂机文案、高等级工厂 T4/警示灯、LOX/CH₄ 压线、科技「需前置」贴边 | 文案改 21–45 天；三处布局修复并以放大裁切确认；语音/触感/离线/排版回归通过 |

## 2. 先看哪些实拍

全部位于 [docs/evidence-ts](https://github.com/leeguannan/STARBASE/tree/feat/ts-canvas-minigame/docs/evidence-ts)，原始机器记录为 [e2e-report-v31.json](evidence-ts/e2e-report-v31.json) 与 [e2e-report-v3.json](evidence-ts/e2e-report-v3.json)。

| 关注点 | 图片 | 关键事实 |
|---|---|---|
| 早期 4h 战报（双倍前） | [v3-390-27a](evidence-ts/v3-390-27a-early-offline-launch-report-before-double.png) | 仅 Stage 1 工厂，无站/转运/总装。默认 QA 测试经济下完成 **430 次 = 273 成功 + 157 失利**；单次可靠 63.5%、净期望 ¥3,311.55、到账 ¥783,182、科研 1,674、声誉 1,415；站分项 0 并显示未建站提示 |
| 广告 ×2 后对账 | [v3-390-27](evidence-ts/v3-390-27-early-offline-launch-report.png) | 现金 ¥1.57M、科研 3,348、声誉 2,830、速率 ¥6,526.517/分，自动分项与总账一致；只加一次，直接领取幂等 |
| T2 分离+抛罩 | [v3-390-28](evidence-ts/v3-390-28-flight-capsule-separated.png) | p≈55.7%，两级进入上面级段；冷蓝宽真空羽流，两瓣白罩翻飞，蓝帆板/金箔/总线/天线清楚；一级纯平顶+栅格舵独立在左下坠落并淡出 |
| 回收 800m 待命 | [v3-390-29](evidence-ts/v3-390-29-landing-ready-800m-booster.png) | 胶囊可见且不遮标题/遥测；800m、55m/s、节流 0、空甲板；纯一级收腿，无二级/罩/真空钟 |
| S 级稳落甲板 | [v3-390-30](evidence-ts/v3-390-30-landing-s-grade-legs.png) | 真实 40% 节流自然触地，2.2m/s、偏差 0.23m、S；腿展开脚垫落甲板，奖励 83,200/352/160 入账 |
| 满级场景微调 | [v3-390-31](evidence-ts/v3-390-31-home-highlevel-scene.png) | 工厂 Lv.100、T4 徽标避开屋顶警示灯；LOX/CH₄ 球心铭牌不压线 |
| 科技锁定间距 | [v3-390-32](evidence-ts/v3-390-32-tech-locked-spacing.png) | 「需前置」上移后与按钮上边留白 |
| 360 窄屏补给 | [v3-360-31](evidence-ts/v3-360-31-supplies-offline-estimate.png)、[32](evidence-ts/v3-360-32-supplies-offline-estimate-scrolled.png) | 21–45 天新文案、真实每小时净估算/次数/效率/上限，无旧 30–60h/60h+、无遗留 toast；继续滚动可看签到/宝箱/激励 |

## 3. P0 离线模型：为何可信

`src/core/formulas.ts` 的 `autoLaunchForecast(state, stats, activeRocket)` 是唯一预测源，离线结算和补给页共用：

1. **资格**：`facilities.factory.built && state.autoLaunch`。未建 Stage 1 工厂不把单次试射当产线；建厂但关闭自动也不偷跑。
2. **每相报价**：四天气等权，调用真实 `quoteLaunch` 得成本、保费、押金、赔付、违约金与可靠度。成功净收益=`revenue+deposit−cost−insurancePremium`；失败净收益=`−cost−insurancePremium−deposit+payout−penalty`。保险已投保免违约，押金仍不退；失败没有收入，黑匣子科研计入期望科研而非现金。
3. **周期**：`estimateCycle` 按实际平均可靠度、整备/加注产能、飞行时长与事故检修加权。有效离线秒内只取完整周期 `floor(creditedSec/cycleSec)`。
4. **整数终局**：`offlineLaunchesTotal=floor(...)`；`offlineLaunchesSucceeded=round(total×p)`；`offlineLaunchesFailed=total−succeeded`。不是抽样日志，也不是把 273.05 当人数。
5. **到账**：现金=`round(单次净期望×total×0.55)`；科研/声誉取对应期望×0.55；站被动独立向下取整。`r.cash=stationCash+autoCash`，`r.cashPerMin=r.cash/creditedSec×60`。在飞任务先按真实终局了结，剩余有效窗口才预测，不重复估值。
6. **广告翻倍**：只补一次基础到账差额，并同步翻倍现金/科研/声誉、`stationCash/autoCash/cashPerMin/sciencePerMin/repPerMin`；不改变单次理论期望或次数。再次领取幂等。
7. **旧档**：`normalizeOffline` 对新字段做数值/布尔/白名单箭型清洗；旧档缺字段时退回站口径，不让坏数据进入余额。

正式经济 T1 的校准：基础成本 160→**90**，正式收入乘数 **0.4**；四相 p=**0.635**、周期 **33.463s**、净期望 **+¥42.77/次**。默认 QA 测试经济同 p/周期、净期望 **+¥3,311.55/次**。不靠抬高可靠度或把失败算成功来转正。

## 4. P1 挑战火箭：代码与状态

- `src/render/RocketArt.ts`：`ArtOpts` 新四开关；`drawRecoveryBooster` 平顶承力框/双栅格舵/三喷钟/可展开主腿与液压杆/脚垫；`drawUpperStageOnly` 真空钟、冷蓝宽羽流、贮箱、闭合罩或已抛罩载荷；`drawExposedPayload` 蓝色四联帆板、金箔、总线、灯、天线。完整堆叠若提前抛罩仍保留一级供推，不会提前点上面级。
- `src/challenges/Challenges.ts`：真实状态决定 `stageSeparated/fairingJettisoned`；分离后手绘橙色海平面羽流停止，上面级真空羽流接管；一级用独立 `boosterOnly` 从轴线侧下方远离并淡出；两瓣罩真实路径翻滚。回收 `ready` 按 800m 映射在高空，`legsDeployed=landed || (descent && alt<120)`；纯一级 `boosterOnly` 全段，不手绘额外尾焰/旧腿。
- `src/ui/App.ts`：挑战页同样调用单次顶层模拟胶囊，保留灵动岛；标题/遥测在胶囊安全区之下。

## 5. P2 视觉与音频

- `SceneRenderer`：工厂标签按阶收窄、T4 徽标避让警示灯；LOX/CH₄ 用球心暗底描边铭牌覆盖经纬/液位线。
- `HangarScreen`：「需前置」y 上移，未解锁按钮边框外留白。
- `SuppliesScreen`：旧长线口径清除，显示真实每小时、约完成次数、站被动与效率、4→8→12→16 当前/上限。
- `WeChatPlatform`/`WebPlatform`/审计：BGM 1 + SFX 10；iOS `obeyMuteSwitch:false`、音频打断恢复、平台单点 hide/show、四槽 `seek(0)+play` 不 stop、错误/事故音与分级触感；48/48 PASS。仍是 `wx.*` 沙箱，**未在微信开发者工具或真机预览**。

## 6. 最终门禁与经营实测

| 门禁 | 最终结果 |
|---|---|
| `npm run check` | EXIT 0：`tsc` 0；Vitest **9 文件 / 97 tests**；双端构建；微信审计 **48/48** |
| Web / 微信构建 | `dist-web/app.js` **630,275 bytes**；`dist-wechat/game.js` **403,022 bytes**；14 文件 **1,007,089 bytes（983.5 KB）** ≤3 MB；同步 `/tmp/starbase-wechat-export/minigame` 逐字节一致 |
| `npm run e2e:v31` | **17/17 checks · 9 screenshots · runtimeErrors 0** |
| `npm run e2e:v3` | **44/44 checks · 44 screenshots · runtimeErrors 0**（最终构建重拍） |
| OCR/目视 | 53 张最终 `v3-*.png` 全量 OCR 无省略/双货币/undefined/NaN/null/旧挂文案；新关键图与放大裁切目视无重叠、穿帮或占位图形 |

**正式经济（V3.1 实际离线结算进入核心）**：31 个运营日共 496 主动分钟（每日 4×4min）；Stage1/2/3/4=0/2.7/4/8；ASDS=48、双工位=64；T2..T8=4/56/56/92/100.1/120/**344.4**；站核心=44、六舱全建=84；科技全=344；五远征=59.9/94.2/102.2/120.6/345.2；主线 **第22运营日**。期末现金 1.545 万亿、科研789.6万、累计声誉238.2万、4965/5103成功、219事件、设施19/21满100其余≥88、子系统24/24满50、站60、16成就。三 seed **22/22/23日**通关，T8 344.4/340.1/352.1，全在21–45日窗口。测试经济 T8 16.4、科技18、远征19.4、六舱9；240分钟后全设施满/子系统满/站60。

## 7. 诚实边界

1. 微信仅沙箱/静态/双目录一致性验证，未真机或开发者工具预览；实际设备首屏、后台恢复、扬声器/静音与触感仍待有 AppID 权限客户端确认。
2. V3.1 离线截图采用默认显式标注的 QA 测试经济，以便覆盖早期只建厂状态；正式经济正期望与 21–45 日由同核心 Vitest/经营 bot/三 seed 独立验证。测试经济倍率只加速，不更改净期望公式。
3. 挑战分离图在动作成功后短暂冻结画面取证，分离/抛罩/回落计时均由真实触控和状态机产生；回收 S 级用低空 QA 入口加真实 40% 节流自然触地，不是直接写 `landed` 或 `S`。
4. V3.0 的历史提交与旧实测保存在 git 历史及本文先前版本；当前结果以 V3.1 的 97 测试、17+44 E2E、53 图和最终构建数字为准。
