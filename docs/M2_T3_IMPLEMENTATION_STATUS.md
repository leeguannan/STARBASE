# M2-T3 自动存档、离线收益与激励领取实施状态

> 基线：`main` 的 M2-T2 合并提交 `e33caba`（PR #8）；开发分支 `feat/m2-t3-save-offline`。
> 环境：Apple Silicon macOS、Tuanjie 2022.3.62t20、TextMeshPro、EditorMockPlatformService。下列结果来自最终工作树；真实 GUI 证据是 macOS 编辑器自动化，不等同于微信真机或真实广告网络验收。

## 1. 交付范围

| 工作流 | 状态 | 可核验结果 |
|---|---|---|
| 版本化存档 | 完成 | `SaveData`、`SaveSerializer`、`SaveMigrationPipeline` 构成独立 Data 层；进度快照覆盖资金、科研、里程碑倍率、三厂各轨等级与槽位、五火箭模块、当前世代、已解锁里程碑、离线待领报价与已领 id。 |
| 启动恢复与生命周期 | 完成 | 运行时组合根向 `SpaceportRuntime.Bind` 注入 orchestrator、平台和 `SaveManager`；启动同步读档、恢复账本，再结算上次保存至当前的离线时段。隐藏时落盘，恢复可见时补算；销毁时退订。 |
| 事件存档与防抖 | 完成 | 领域 `OnPersistentStateChanged` 触发脏标记和受节流保护的事件存档；`Tick` 在脏状态下按 `autoSaveIntervalSec=30` 自动保存。写失败保留脏状态与错误，下一次继续尝试。 |
| 离线收益 | 完成 | 纯模拟计算稳态期望收入；最短 60 秒、最长 28,800 秒、基础支付比例 0.6、激励倍率 2.0 均由配置驱动。报价金额生成后冻结，不因期间升级或改配置重算。 |
| 直接领取与广告领取 | 完成 | 直接领取只支付基础份额；激励领取由 `IPlatformService.ShowRewardedVideoAd("offline_earnings_x2", callback)` 驱动，只有同报价、同请求的完成回调才可双倍结算。拒绝、异常、过期、重复回调与重放均有明确分支。 |
| 离线弹窗 | 完成 | HUD 显示离线时长、基础收益、激励后收益、直接/观看广告按钮及状态；固定缓冲格式化、按钮真实可点击；关闭后不重复展示同一报价。 |
| 验证与交接 | 完成 | 165 项纯 .NET 与真实 Tuanjie EditMode 测试通过；真实 GUI 验证直接领取、激励领取和新进程重启；架构、平台、Python 门禁通过。 |

## 2. 配置与数据格式

`Assets/_Project/Configs/pipeline.json` 根级新增 `offlineEarnings`：

| 键 | 值 | 含义 |
|---|---:|---|
| `minimumOfflineSec` | 60.0 | 低于此累计离线时长不产生报价 |
| `maximumOfflineSec` | 28800.0 | 计酬时长上限 8 小时 |
| `baseIncomeShare` | 0.6 | 直接领取得到基础收益的 60% |
| `rewardedMultiplier` | 2.0 | 完整激励视频后按基础收益的 2 倍结算 |

`Assets/_Project/Configs/presentation.json` 新增 `persistence`：

| 键 | 值 | 含义 |
|---|---|---|
| `saveKey` | `starbase.progression.v1` | 主存档存储键 |
| `autoSaveIntervalSec` | 30.0 | 脏数据自动保存周期 |
| `eventSaveThrottleSec` | 2.0 | 连续领域事件的写入冷却 |
| `rewardedPlacementId` | `offline_earnings_x2` | 平台激励广告位 id |

`SaveData` 当前 `schemaVersion=1`。资金及待领报价基础金额同时保存 mantissa 与十进制 exponent，经 `BigDouble.FromComponents` 重建，避免通过十进制字符串或 double 格式化损失大数精度。存档包含离线账本 `nextOfferSequence`、`lastClaimedOfferId`、可选 `pending`；待领报价字段为 `offerId`、`accruedSeconds`、`baseCashMantissa`、`baseCashExponent`、`rewardMultiplier`。

序列化器只写当前 schema，输出紧凑 UTF-16 JSON；反序列化对空载荷、坏 JSON、缺失必需段、错误类型、非法数值、截断输入和未来版本抛出 `SaveFormatException` 或参数类异常。迁移管道按 `FromVersion→ToVersion` 校验连续性；内置 v0→v1 仅补齐缺失的离线账本，不赠送资源。载入先验证、后一次性应用；被拒绝的原始字符串尝试隔离到 `saveKey + ".rejected"`，当前会话以干净状态启动，后续写入重新生成有效存档。

## 3. 离线计算与一次性结算

`OfflineEarningsCalculator.Calculate(orchestrator, elapsedSeconds)` 是无 I/O、无随机数、无墙钟依赖的静态纯函数：

1. 非法或非正时长返回零报价；有效时长截到 8 小时，低于 60 秒不报价。
2. 有效 RPM 取 `min(VAB.Rpm, Launch.Rpm)`；期望周期数 `effectiveRpm × effectiveSeconds / 60`。
3. 用当前外置规则与已解锁内容估算单枚发射价值；若回收设施解锁且当前型号支持回收，则加入期望回收因子 `1 + p×reuseBenefit + (1−p)×salvageShare`。
4. `BaseCash = 每枚期望回报 × 期望周期数 × baseIncomeShare`；非有限或负值显式失败。

`OfflineEarningsOffer` 固化 `OfferId`、计酬秒数、`BaseCash` 与激励倍率；`RewardedCash = BaseCash × rewardedMultiplier`。`PipelineOrchestrator` 持有待领账本并唯一负责入账：新报价分配顺序 id；`AccrueOfflineEarnings` 对未领时段合并、对已领后的新时段生成新 id；`TryClaimOfflineEarnings(offerId, rewarded, out settlement)` 校验待领 id 与领取模式，成功后清除 pending、记录已领 id、由 `EconomyState` 入账并发布持久状态变化。相同 id 的直接领取和激励领取竞争同一 pending，先提交者成功，另一条路径及重放得到 `false`，不重复发钱。

`AutomaticHeightKm`、里程碑、火箭模块升级等既有账本保持原语义；本次只增加快照和恢复入口。`ProductionFacility.Restore` 校验速度/收益等级范围、合计等级及槽位确属配置阶梯；`EconomyState.Restore` 校验余额非负有限、科研有限非负、里程碑倍率有限为正。编排器在修改任何状态前验证整份快照，包括世代解锁与配置匹配的里程碑列表。

## 4. 存档协调器与平台边界

- `SaveManager` 只依赖 `PipelineOrchestrator`、`IPlatformService`、`PresentationRules` 和可注入 UTC 时钟。平台读写均经 `LoadString`/`SaveString`，不直接使用 PlayerPrefs 或文件 API；真实编辑器运行由 `EditorMockPlatformService` 落到 PlayerPrefs。
- `Start` 先读档并恢复进度，令最近记账时刻等于存档时刻，再以当前时间结算离线时段；首次启动没有报价时不创建空存档，之后经济或待领状态变化才写盘。重复 `Start` 幂等。
- `HandlePersistentStateChanged` 是唯一事件写盘入口：先判脏，再冷却为零且非启动阶段时立即保存并设置冷却。`Tick` 用正值帧间隔累计自动存档时钟；脏且已过冷却可立即写，否则达到 30 秒周期写。`SaveNow` 仅在平台接受完整快照后清脏、更新保存时间、计数与修订号；异常记录 `LastSaveError`，保留脏状态。
- `OnAppHide` 更新最近记账点并强制保存；`OnAppShow` 对账自上次记账后的秒数并应计报价。`SpaceportRuntime.Tick` 驱动 `SaveManager.Tick`，`OnApplicationPause` 和销毁路径处理隐藏与释放；退订领域、隐藏、显示三类监听。结构体/平台回调都在主线程同步派发。
- `SaveManager.RequestRewardedOffline` 在无报价、已释放或已有请求时拒绝重入；请求时捕获 `offerId`，进入 `Loading`。平台同步抛异常只清除该请求并进入 `PlatformError`，pending 保留，可直接领取。完成回调必须匹配活动请求与 id；`granted=false` 进入 `Declined` 且不发钱；完成时若报价已被其他路径领取则进入 `Expired`；唯一成功入账路径仍是编排器 `TryClaimOfflineEarnings(id, true, ...)`。
- `AsynchronousBootstrap` 通过 `PlatformServiceRuntime.CreateForCurrentPlatform()` 在组合根选择 EditorMock 或微信适配器，初始化平台成功回调后建立 `SaveManager`、注入运行时并 `Start`。`PlatformServiceRuntime` 是运行时接线，不把宿主实现带入 Data/Simulation；既有 EditorMock/WeChat 契约实现保持其公开接口。

## 5. HUD 与固定缓冲

- `OfflineEarningsTelemetry` 集中负责时长、基础金额、全额激励金额、两种按钮标签及状态枚举映射；数值与按钮文案写调用方 `FixedTextBuffer`，复用 HUD 的 TMP `SetCharArray` 路径，状态使用固定标签常量。刷新按报价 id、状态和修订号缓存，不逐帧重建文案。
- `TelemetryHud` 在 Canvas 下创建默认隐藏的 `OfflineEarningsModal` 与全屏半透明遮罩。绑定 `SaveManager` 后读取 `PendingOffer`；报价出现时刷新并显示，直接按钮调 `ClaimOfflineDirect`，激励按钮调 `RequestRewardedOffline`。结算或清除后隐藏；请求中禁用重复点击并按状态显示 WAITING / DECLINED / PLATFORM ERROR 等可理解反馈。
- 两个领取按钮的 `Image.raycastTarget=true`，标签不拦截射线。面板显示 `TIME AWAY  HH:MM:SS // OFFLINE PRODUCTION`、`BASE EARNINGS`、`FULL PRODUCTION // x2.00`、实际金额、选择提示、两按钮和底部一次性/时长上限说明。首轮真实截图发现条款尾行被截断，最终缩短为 `DIRECT PAYS BASE NOW // FULL RATE REQUIRES A COMPLETED AD` 并重新截屏确认完整；基础/激励金额与按钮文案均来自正式模拟结果。
- `SpaceportRuntime.Dispose` 先对协调器执行隐藏落盘再退订释放；HUD 退订并销毁 Canvas。正常隐藏/关闭后同一待领报价不会重新弹窗；广告完成奖励只经纯模拟账本一次入账。

## 6. 最终验证

| 门禁 | 最终输出 |
|---|---|
| .NET Release NUnit | **165 passed / 0 failed / 0 skipped**，duration 901 ms；[输出](evidence/m2-t3-dotnet-tests.log)。 |
| Tuanjie EditMode | **165 passed / 0 failed**，`result="Passed"`，XML duration `3.3484963 s`，exit 0；[XML](evidence/m2-t3-editmode-results.xml)。 |
| 架构守卫 | PASS：6 asmdef、依赖方向 OK、57 runtime C# 文件扫描、0 redline；[输出](evidence/m2-t3-architecture.log)。 |
| Python CI 测试 | `Ran 9 tests`，OK。 |
| 平台契约 | YooAsset 86 checks、EditorMock 27 checks、WeChat 92 checks，全部 PASS。 |
| Unity 项目编译 | `Exiting batchmode successfully now!`，最终产品与探针无编译错误。 |
| 真实 GUI 直接领取 | 原生 `EventSystem.RaycastAll` 命中 `OfflineDirectClaimButton`；无广告回调，`wasRewarded=False`；基础 `$43.21K`，资金 `$1.00K→$44.21K`，`saves=2`，pending 清除并已持久化；[日志](evidence/m2-t3-offline-direct.log)。 |
| 真实 GUI 激励领取 | `OfflineRewardedClaimButton` 射线命中；EditorMock 先报告 placement 完成，随后 `wasRewarded=True`；基础 `$43.21K`、双倍 `$86.41K`，资金 `$1.00K→$87.41K`，pending 清除并已持久化；[日志](evidence/m2-t3-offline-rewarded.log)。 |
| 新进程重启 | 全新 Tuanjie 进程读取同一存储键：`loadError=''`、无 pending、无弹窗、`cash=$87.41K`、`storedLastClaimed='offline-1'`、`saveCount=0`；[日志](evidence/m2-t3-offline-restart.log)。 |

截图均为实际运行的 2160×3840 PNG：[离线报价弹窗](evidence/m2-t3-offline-offer.png)、[直接领取结算后](evidence/m2-t3-offline-direct-settled.png)、[激励领取结算后](evidence/m2-t3-offline-rewarded-settled.png)、[重启后已恢复且不重弹](evidence/m2-t3-offline-restart.png)。真实运行使用编辑器本地时间与 EditorMock 激励回调；报价 7,201 秒、双倍 `$86.41K` 是日志中该次运行的实际输出，不是固定奖励常量。

`PersistenceAndOfflineTests` 新增 11 项，覆盖：真实规则加载/上下限/未领不入账；报价固化、错领与重放幂等；全进度加载与恢复且不重复计酬；pending 账本跨保存合并保持同一 id；事件立即写、节流、30 秒自动保存与隐藏落盘；写失败留脏重试与错误上报；激励完成一次入账、拒绝保留、重复/串报价回调忽略；广告异常保留直接领取；坏档隔离后能重新写入；v0 迁移与未来版本/截断拒绝；遥测固定缓冲和显式状态。以上由最终 165 项真实 Unity EditMode 与纯 .NET 两套运行验证。

## 7. 范围与注意事项

- 持久化对象是长期进度与未结离线报价；在制队列、在飞火箭、已飞批次、特效、庆祝队列与浮动文字是运行期瞬态，不写入存档，也不伪称可跨启动恢复。
- 离线收益是设计用的稳态期望估算，不执行 8 小时逐帧追赶，不掷回收随机数，也不承诺等于下一次在线长跑的逐笔收入。设备 UTC 时钟决定离线时长；已处理负向回拨为零增益，正向改钟受 8 小时上限约束，但没有服务器时间作证。
- 真实 GUI 验证是编辑器内 EditorMock API；完整奖励只由 `granted=true` 且匹配回调触发。真实微信小游戏运行时的存储、广告网络、SDK 真实激励票据没有在本次 macOS 编辑器运行中认证。
- 架构守卫只把 Tests 程序集的允许引用扩展至 `Starbase.Gameplay` 与 `Starbase.Platform` 以测试真实接线；生产 asmdef 仍 6 个、依赖方向未放宽，Data/Simulation 不引用 UnityEngine。测试数量和探针不是发行包体积或真机性能测量。
- 存档当前没有独立校验和或加密，依赖平台存储接口的可靠性和严格解析；被隔离的 `.rejected` 原始载荷用于诊断，不自动恢复部分有效字段。迁移仅 v0→v1，新增后续 schema 必须注册连续迁移。
