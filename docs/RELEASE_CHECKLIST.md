# STARBASE《星港轨道计划》· 微信小游戏提审封版清单（V5.0 R4）

> **合规声明**：本项目全部代码、参数、命名与美术均为自研，无第三方素材与逆向产物。
> `npm run audit:origin` 对全仓文本扫描，零竞品逆向痕迹；音频由 `starbase-ts/scripts/generate-audio.py`
> 自研合成，图标与部件线框为程序化 Canvas 2D 矢量绘制。

提审前只需改 **2 处配置**（经济开关 + 7 个 adUnitId），其余为验收与打勾，不改业务代码。

---

## 0. 发版概览

### 0.1 基线实测数字（R4 封版实测，2026-12-25 本机）

| 项 | 实测值 | 采集命令 |
| --- | --- | --- |
| 微信主包大小（普通构建） | `991724 bytes (968.5 KB)`，其中 `game.js=545339 bytes`，`economy=NORMAL(0)` | `npm run build:wechat` |
| 微信主包大小（提审构建 `--release`） | `991724 bytes (968.5 KB)`，`economy=NORMAL(0) [release]` | `npm run build:wechat -- --release` |
| 微信主包门禁 | ≤ 1.2 MB（`1258291 bytes`）→ 余量 `266567 bytes`（约 `260.3 KB`） | `node scripts/audit-wechat-build.mjs --release` |
| 逆向痕迹审计 | `[audit:origin] 0 处竞品逆向痕迹，扫描 137 个文本文件 —— 门禁通过` | `node scripts/audit-origin-traces.mjs` |
| 微信构建审计（普通） | `[audit:wechat] 64/64 checks passed, total=991724 bytes (968.5 KB)` | `node scripts/audit-wechat-build.mjs` |
| 微信构建审计（发布模式） | `64/64 checks passed` + `PASS 发布模式：微信总包 ≤ 1.2 MB` + `PASS 发布模式：测试经济开关已关闭（SB_ECONOMY=0）` | `node scripts/audit-wechat-build.mjs --release` |
| 自动化测试 | `vitest 33 文件 / 385 用例全绿`（含 R4 新增 7 文件 94 例；整轮约 8–9 分钟，其中 `r4-economy` 3 种子 × 90 游戏小时蒙特卡洛约 7.5 分钟） | `npx vitest run` |
| 全链校验 | `npm run check`（typecheck → test → build → audit:origin → audit:wechat）`EXIT=0` | `npm run check` |
| 测试经济开关 | `TESTING_ECONOMY.enabled = false`（R4 封版已切回正式口径；运行时倍率 0.4× 收入 / 1× 成本） | `src/config/economy.ts` |

### 0.2 封版工作树复核结论

R4 封版工作树已按上表逐项复核，与基线一致，**无遗留失败用例**。R3 清单快照中记录的三项「在途状态」均已关闭：

| 快照遗留 | 现状（R4 封版实测） |
| --- | --- |
| `tests/v3.test.ts:221` 断言成就 24 项与扩充后的 48 项失配 | 已同步为 48 项断言；`vitest 33 文件 / 385 用例全绿` |
| `TESTING_ECONOMY.enabled = true` 时 `--release` 被阻断 | 开关已置 `false`；`npm run build:wechat -- --release` 实测通过，输出 `[build:wechat] economy=NORMAL(0) [release]`；门禁拦截逻辑由 `tests/r4-release.test.ts`（5 例）与 `scripts/release-gate.mjs` 保证 |
| 主包 910141 bytes 旧值 | 已被上表 991724 bytes（968.5 KB）取代，仍 ≤ 1.2 MB |

### 0.3 提审前必须完成

| # | 事项 | 位置 | 完成 |
| --- | --- | --- | --- |
| 1 | 填入 7 个真实 `adUnitId`（留空 = 不拉起广告直接判奖，**不符合提审要求**） | `starbase-ts/src/config/ads.ts` → `WECHAT_AD_UNIT_IDS` | ☐ |
| 2 | 确认 `TESTING_ECONOMY.enabled = false`（R4 封版已置 `false`，只需复核，勿误改回 `true`） | `starbase-ts/src/config/economy.ts` | ☐ |
| 3 | 跑通发布构建：`npm run build:wechat -- --release`（开关误改回 `true` 时脚本直接 `exit 1` 阻断） | `starbase-ts/src/config/economy.ts` + `starbase-ts/scripts/build-wechat.mjs` + `scripts/release-gate.mjs` | ☐ |

---

## 1. 提审前命令清单

逐条执行，**期望输出必须逐字核对**；任一条不符即不得提审。以下期望值均为 R4 封版工作树本机实测输出。

| # | 命令 | 期望输出 | 通过 |
| --- | --- | --- | --- |
| 1 | `cd starbase-ts && npm run typecheck` | 无输出、退出码 0（`tsc --noEmit` 零错） | ☐ |
| 2 | `cd starbase-ts && npx vitest run` | `Test Files 33 passed (33)` / `Tests 385 passed (385)`，`Errors` 为空、退出码 0（含 `r4-economy` 90h×3 蒙特卡洛，整轮约 8–9 分钟；单跑该文件 `Tests 5 passed (5)` 约 450 s，退出码 0） | ☐ |
| 3 | `cd starbase-ts && npm run build:wechat` | `[build:wechat] files=19 total=991724 bytes (968.5 KB), game.js=545339 bytes` + `[build:wechat] economy=NORMAL(0)` + `[build:wechat] synced -> /tmp/starbase-wechat-export/minigame` | ☐ |
| 4 | 门禁自检（可选，不改文件）：`cd starbase-ts && npx vitest run tests/r4-release.test.ts` | `Tests 5 passed (5)`：覆盖「`--release` + `enabled=true` → 阻断」「`--release` + `enabled=false` → 放行」「非 release 放行」「解析失败 fail-closed」 | ☐ |
| 5 | `cd starbase-ts && npm run build:wechat -- --release` | 构建成功：`[build:wechat] files=19 total=991724 bytes (968.5 KB), game.js=545339 bytes` + `[build:wechat] economy=NORMAL(0) [release]`，主包 ≤ `1258291 bytes`，且 `dist-wechat/game.js` 尾部标记为 `/*# SB_ECONOMY=0 */`（若有人把开关改回 `true`，此处会输出 `发布构建被阻断` 并 `exit 1`） | ☐ |
| 6 | `cd starbase-ts && node scripts/audit-origin-traces.mjs` | `[audit:origin] 0 处竞品逆向痕迹，扫描 137 个文本文件 —— 门禁通过` | ☐ |
| 7 | `cd starbase-ts && node scripts/audit-wechat-build.mjs` | `[audit:wechat] 64/64 checks passed, total=991724 bytes (968.5 KB)` | ☐ |
| 8 | `cd starbase-ts && node scripts/audit-wechat-build.mjs --release` | 同样 `64/64 checks passed, total=991724 bytes (968.5 KB)`，且含 `PASS  发布模式：微信总包 ≤ 1.2 MB（1,258,291 字节）` 与 `PASS  发布模式：测试经济开关已关闭（SB_ECONOMY=0）` | ☐ |
| 9 | `cd starbase-ts && npm run check` | typecheck → test → build → audit:origin → audit:wechat 串行全绿，`[audit:wechat] 64/64 checks passed, total=991724 bytes (968.5 KB)`，退出码 `0` | ☐ |
| 10 | `cd starbase-ts && node scripts/shot-r4.mjs`（需先起 `http://127.0.0.1:5173` 服务 `dist-web`） | 重拍 `docs/evidence-ts-r4/` 6 张 780×1688 证据图，输出 `errs: []` | ☐ |

产物同步目录：`/tmp/starbase-wechat-export/minigame/`（审计脚本逐字节比对 `dist-wechat/` 与导出目录）。

## 2. 表 1 · 7 个真实 adUnitId 填写位点

| 广告位 slot | 用途说明 | 后台 adUnitId（待填） | 日限 | 同位冷却 | 填入人 | 复核人 | 完成 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `offline_double` | 离线双倍：离线收益翻倍（离线弹窗「领取双倍」） | ☐ 待填 | 3 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `daily_double` | 签到双倍：每日签到奖励翻倍 | ☐ 待填 | 3 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `boost` | 生产加速：生产与空间站收益 2×，持续 120 秒 | ☐ 待填 | 5 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `research_speedup` | 研发减时：研发队列倒计时减时 | ☐ 待填 | 5 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `flight_range` | 增程重试：试飞增程重试 | ☐ 待填 | 5 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `sea_drop` | 海上空投：随机委托空投 | ☐ 待填 | 3 次/天 | 120 秒 | ☐ | ☐ | ☐ |
| `prep_rescue` | 整备救援：整备加速 / 免费修复事故损伤 | ☐ 待填 | 5 次/天 | 120 秒 | ☐ | ☐ | ☐ |

**频控三条口径来源**：`starbase-ts/src/config/ads.ts`
- `AD_DAILY_LIMIT_BY_SLOT`（`ads.ts:88-96`）：daily / 产出型 = 3 次/天（`offline_double`、`daily_double`、`sea_drop`），成长操作型 = 5 次/天（`boost`、`research_speedup`、`flight_range`、`prep_rescue`）。
- `AD_SESSION_TOTAL_LIMIT = 8`（`ads.ts:102`）：全局单会话上限 8 次。
- `AD_SLOT_COOLDOWN_SEC = 120`（`ads.ts:105`）：同位冷却 120 秒，冷却期间按钮置灰并提示「冷却中 · 还剩 Ns」。

**填入位置**：`starbase-ts/src/config/ads.ts` → `WECHAT_AD_UNIT_IDS`（`ads.ts:69-77`），当前 7 项**全部为空串**。

### 提审前操作步骤

1. 登录微信公众平台 → 小游戏 → 广告 → 激励视频 → 新建 **7 个**广告位，记录各自 `adUnitId`。
2. 打开 `starbase-ts/src/config/ads.ts`，把 7 个 `''` 依次替换为真实 `adUnitId`（注意 slot 名与后台顺序一一对应，勿错行）。
3. 在微信开发者工具中逐个触发 4 个已接线入口，确认激励视频可拉起、完整播完才判奖、中途退出不发奖。
4. 跑 `npm run build:wechat -- --release` → `node scripts/audit-wechat-build.mjs --release`，确认 `64/64 checks passed`。
5. 归档本表「填入人 / 复核人 / 完成」三列，随提审单一并提交。

> 留空字符串 = 开发/验收期「不拉起广告、直接放行判奖」，**正式提审必须 7 项全部填实**。
> 另注：目前只有 `offline_double`、`boost`、`research_speedup`、`flight_range` 4 个槽位在 `src/` 内有业务触发点，`daily_double` / `sea_drop` / `prep_rescue` 3 个尚未接线（见第 6 节风险 R1）。

---

## 3. 表 2 · iOS / Android 5 机型真机 60fps & <180MB 内存验收

| 机型 | 系统版本 | 分辨率 | 冷启动(ms) | 连续 5 分钟平均 fps | 最低瞬时 fps | 峰值内存(MB) | 包体(MB) | 音频/触感正常 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iPhone 12 | iOS 15 | 1170×2532 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ |
| iPhone 14 Pro | iOS 17 | 1179×2556 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ |
| 小米 12 | Android 12 | 1080×2400 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ |
| 华为 Mate 50 | Android 12 / HarmonyOS 4 | 1216×2656 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ |
| OPPO Find X6 | Android 13 | 1240×2772 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ 待测 | ☐ |

**测试口径（提审前统一按此执行，机型分辨率填硬件标称值，其余数值一律实测后回填，不得预填）**

- **测量工具**：微信开发者工具 Performance 面板（帧率与内存快照）／ Xcode Instruments Memory（iOS RSS）／ Android Studio Profiler（Android PSS）／ Perfetto（Android 全链路 trace）。
- **fps 统计方式**：连续 5 分钟逐帧采样（连续完成「星港主页 → 发射 → 飞行冲顶 → 结算 → 研发 → 空间站」循环），掉帧定义为单帧耗时 > 16.7ms；连续 5 分钟平均 fps 与全程最低瞬时 fps 分别记录。
- **内存口径**：峰值 RSS（iOS）/ PSS（Android），包含小游戏运行时、Canvas 2D 帧缓冲与音频缓冲。
- **包体口径**：`/tmp/starbase-wechat-export/minigame/` 整包大小（主包 ≤ 1.2 MB，另需核对分包总量 ≤ 20 MB 上限）。
- **合格线**：连续 5 分钟平均 fps ≥ 60；全程最低瞬时 fps ≥ 45；峰值内存 < 180 MB。任一不达标 → 记录机型 + 场景 + trace 编号后定位优化。
- **音频/触感列**：BGM 播放正常、SFX 正常、触感轻/中/重三档可感知（设置中关闭触感后 `wx.vibrateShort` 调用数必须为 0）。

---

## 4. 表 3 · 微信流量主合规与隐私指引核对表

| 合规项 | 本项目实现 | 证据位置 | 结论(☐通过) |
| --- | --- | --- | --- |
| ① 激励视频**非强制** | 7 个广告位全部由玩家主动点击按钮拉起（离线「领取双倍」/ 生产「加速」/ 研发「减时」/ 试飞「增程重试」），任何流程都不因拒绝广告而阻断：离线可走「普通领取」、研发可排队等待、增程失败可正常结算 | `starbase-ts/src/ui/Chrome.ts:537`、`starbase-ts/src/ui/SuppliesScreen.ts:233,242`、`starbase-ts/src/ui/HangarScreen.ts:201,217`、`starbase-ts/src/ui/FlightScreen.ts:945`、`starbase-ts/src/ui/App.ts:608,1032`、`starbase-ts/src/config/ads.ts:10-13` | ☐ |
| ② 无诱导分享 | `shareApp` 只调 `wx.shareAppMessage({ title, imageUrl?, query? })`，**分享不发奖、不改任何数值**；全仓无「分享得奖励 / 邀请好友得」类文案；`wx.shareAppMessage` 缺失时安全降级为 no-op | `starbase-ts/src/platform/WeChatPlatform.ts:464-480`、`starbase-ts/src/platform/WebPlatform.ts:439-455` | ☐ |
| ③ 无网络请求 | `track()` 只累加事件名与次数并写入本地存储（不落参数值）；全仓 `wx.request` / `wx.uploadFile` / `wx.downloadFile` / `wx.connectSocket` **零调用**，仅在注释中作为禁令出现 | `starbase-ts/src/platform/WeChatPlatform.ts:483-500`、`starbase-ts/src/platform/WeChatPlatform.ts:484`（禁令注释） | ☐ |
| ④ 未成年人时段限制 | 代码侧不做年龄判定、不调任何个人信息接口；按微信平台要求**由提审后台（小程序后台 → 服务内容 / 用户隐私保护指引）配置未成年人时段**，不阻塞提审流程 | 代码侧无实现（`starbase-ts/src/` 全量检索无年龄 / `getUserInfo` / `login` 调用）；后台配置项由平台侧完成 | ☐ |
| ⑤ 隐私指引覆盖 | 不收集手机号、位置、通讯录、相册、摄像头、麦克风；本地仅存一枚随机设备标识 `deviceId`（`sb-<ts36>-<rand>`），首发即持久化，仅用于离线收益幂等；存档不上传、不出端 | `starbase-ts/src/core/state.ts:25-30,163`、`starbase-ts/src/core/save.ts:316-317`、`starbase-ts/src/core/save.ts:45-49` | ☐ |
| ⑥ 首发即明示离线折算口径 | 离线结算弹窗标题固定明示「离线结算 · 收益已按 50% 效率折算」；`OFFLINE_BASE_EFFICIENCY = 0.5`；激励视频「领取双倍」对现金/科研/声誉/每分钟值全量 ×2，等效 100% 效率 | `starbase-ts/src/ui/Chrome.ts:468`、`starbase-ts/src/core/offline.ts:29`、`starbase-ts/src/core/GameSimulation.ts:1836-1859` | ☐ |
| ⑦ 音频与触感可独立关闭 | 设置面板 4 行（背景音乐 / 游戏音效 / 触感震动 / 操作引导）逐项独立开关；触感白名单仅 `light` / `medium` / `heavy` 三档且全局 220ms 冷却，关闭后 `wx.vibrateShort` 调用次数严格为 0；BGM 用 `InnerAudioContext`，SFX 四槽对象池轮转，`wx.setInnerAudioOption({ obeyMuteSwitch: false })`，前后台 `wx.onHide` / `wx.onShow` 各单点注册 | `starbase-ts/src/ui/Chrome.ts:406-409`、`starbase-ts/src/ui/App.ts:67,301-305`、`starbase-ts/src/platform/WeChatPlatform.ts:405-413`、`starbase-ts/src/platform/WeChatPlatform.ts:31,49-51,169-190,280-290`、`starbase-ts/src/platform/IPlatform.ts:4` | ☐ |
| ⑧ 无广告位强制插播 | 无任何插播/开局强推；广告只出现在玩家主动点击的按钮上，且受「日限 + 同位冷却 120 秒 + 全局单会话 8 次」三重频控，触顶即置灰并给出原因文案 | `starbase-ts/src/config/ads.ts:88-105`、`starbase-ts/src/platform/AdFrequency.ts:87-148`、`starbase-ts/src/ui/AdUi.ts:27-43` | ☐ |
| ⑨ 存档本地化且损坏可恢复 | `SAVE_VERSION = 4`，写入带 FNV-1a checksum 校验 + 写入后回读验证；校验和不匹配 / 结构异常 / 内容不可识别均返回 `status: 'recovered'` 并回落全新存档，不白屏；损坏原文备份到 `project_starbase_save_v2.bad`（默认不覆盖已有 `.bad`） | `starbase-ts/src/core/state.ts:22`、`starbase-ts/src/core/save.ts:45-49,84,105,621,647-671,693-724` | ☐ |
| ⑩ 无 `orig/`、无第三方素材 | 全仓文本扫描零竞品逆向痕迹；音频为自研 DSP 合成，图标 / 部件线框 / 空间站 / 地球仪全部程序化 Canvas 2D 矢量绘制，零外部图片与字体资源 | `starbase-ts/scripts/audit-origin-traces.mjs`、`starbase-ts/scripts/generate-audio.py`、`starbase-ts/src/ui/Icons.ts`、`starbase-ts/src/render/Globe.ts`、`starbase-ts/src/assets/audio/bgm_orbital_dawn.mp3` | ☐ |

---

## 5. 表 4 · 7 维度中后期功能无损回归打勾表

| 维度 | 回归项 | 验证方式 | 预期结果 | 结果(☐) | 备注 |
| --- | --- | --- | --- | --- | --- |
| ① 火箭 4 部件航程系统 | 部件升级当帧顶栏同步 | 造满档存档 → 切研发页 → 4 部件全 12 级（T3，MK2 徽章）→ 研发页大号「有效航程 634.2 KM」与顶栏数值一致 | 研发页与顶栏同为 634.2 KM，同帧一致，无缓存滞后 | ☐ | 有效航程 = 基准航程 + Σ 部件增量；`effectiveRangeKm()` 直读 state |
| ① 火箭 4 部件航程系统 | 单部件增量 | 连点 3 次「升级」→ 顶栏有效航程当帧递增，每次 = 该部件 `level × kmPerLevel`（T3 整流罩 3 级 = +10.74 KM） | 顶栏逐次递增 3 次且无回退 | ☐ | `partRangeKm()` 逐部件计算 |
| ① 火箭 4 部件航程系统 | 满档峰值 | T3 四部件各满 50 级 → 读顶栏 | 有效航程 1059.0 KM（T3 基准 500 + 4 部件满级增量 559.0） | ☐ | 满级参考：T1 330.0 / T2 620.5 / T3 1059.0 / T4 1991.0 KM |
| ① 火箭 4 部件航程系统 | MK 徽章分级 | 依次把部件升到 9 / 10 / 19 / 20 / 39 / 40 / 50 级 | 徽章按 `MK1 → MK2 → MK3 → MK4 → MK5` 切换（阈值 10/20/30/40） | ☐ | `PART_TIER_THRESHOLDS` / `partTierLabel()` |
| ② 原创单指控温冲顶飞行模式 | 单指点火 | 飞行页只用一根手指按住屏幕点火，松开即断火 | 全程无第二操作键；按住升温 / 松开降温，进入冲顶段 | ☐ | 输入只有「是否点火」一个布尔量 |
| ② 原创单指控温冲顶飞行模式 | 控温与过热 | 持续按住不松开，观察温度环与过热提示 | 温度持续攀升，过热判定触发并给出失败结算，热量按控温回落 | ☐ | 温度环末端为加速脉动区 |
| ② 原创单指控温冲顶飞行模式 | 冲顶与抛级 | 燃料烧至环末段后冲顶 → 观察分离演出与结果面板 | 分离演出完整；PERFECT 判定给出 ×2.0 收益；RUD 烧穿进入解体结算并保底科研点 | ☐ | 对应证据图 22 / 23 / 24a |
| ③ 18 阶高度里程碑加法收益 | 里程碑清单完整性 | 主页点击里程碑条 → 展开 18 阶清单浮层 | 恰好 18 阶（40 → 403000 KM），每阶含状态点 / km / 名称 / bonus / 奖励 | ☐ | `ALTITUDE_MILESTONES` 18 项 |
| ③ 18 阶高度里程碑加法收益 | 加法倍率叠加 | 依次领取全部 18 阶里程碑 → 读全局收益倍率 | 倍率 = 1 + Σ bonus = **2.66×**（bonus 合计 1.66），逐阶递增不跳变 | ☐ | `milestoneBonusMult()` 挂在 `incomeMult` 通道 |
| ③ 18 阶高度里程碑加法收益 | 跨阶自动领取 | 连飞 3 次 → 结算面板显示已达 XX KM 且里程碑自动领取 | 突破档位自动入账并切到下一里程碑，顶栏进度条无缝切换到「下一里程碑 · 卡门线之上」 | ☐ | 顶栏示例读数 `634.2 / 260 KM` |
| ④ 24 项机制科技（5 分组） | 分组完整性 | 切研发页 → 基础设施/科技页签 → 5 个分组标签 | 5 组齐备：通用 / 工厂 / 发射 / 货运 / 回收，合计 24 项科技卡 | ☐ | `TECH_BRANCH_ORDER` 5 组 |
| ④ 24 项机制科技（5 分组） | 科技即时生效 | 升级 1 项科技（如 `rideshare`）→ 立刻看受影响数值 | 收益 / 成本 / 成功率当帧变化，无延迟生效 | ☐ | 每项科技对应一条公式通道 |
| ④ 24 项机制科技（5 分组） | 前置与解锁 | 尝试升级前置未满足的科技 | 按钮置灰并给出前置说明；不扣科研 | ☐ | 研发队列满时拒绝入队 |
| ⑤ 轨道空间站 6 模块 | 模块齐备 | 切空间站页 → 6 个模块卡 | 6 模块齐备：核心节点舱 / 大型太阳翼 / 微重力科研舱 / 轨道加注坞 / 太空商业观测舱 / 深空测控阵 | ☐ | `STATION_MODULE_ORDER` 6 项 |
| ⑤ 轨道空间站 6 模块 | 产出与升级 | 升级 1 个模块等级 → 读每分钟产出 | `+¥…/分` 卡片数值随等级上升，卡片不压底边 | ☐ | 站点现金/科研/声誉三通道 |
| ⑤ 轨道空间站 6 模块 | 批量升级 | 点「批量升级」→ 确认 → 读等级与扣费 | 等级一次性到位，扣费 = 各次升级费用之和，钱包余额正确 | ☐ | 对应证据图 15 |
| ⑥ 5 条深空远征线 | 远征列表完整性 | 切远征页 → 5 条远征 | 5 条齐备：近地轨道星座 / 同步轨道中继 / 月球极地基地 / 火星先遣前哨 / 木卫二深空站 | ☐ | `EXPEDITION_ORDER` 5 项 |
| ⑥ 5 条深空远征线 | 前置与解锁 | 对未解锁远征点击出发 | 提示缺失科技 / 声望前置，不扣资源 | ☐ | 如 `lunar_base` 需前置科技 |
| ⑥ 5 条深空远征线 | 结算与收益 | 出发 1 条可达远征并完成 → 读结算 | 收益 / 科研 / 声誉按远征配置入账，失败按保底结算，不白屏 | ☐ | 契约与远征共用结算通道 |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 12 船员招募与职业加成 | 打开乘员页 → 12 名船员 → 招募 1 名并升级 | 12 名齐备（林知远 / 苏星河 / 顾清岚 / 陈擎宇 / 叶蓝 / 方蔚 / 周铸 / 秦岚 / 魏通 / 沈星 / 雷动 / 白宇），4 职业（总设计师 / 推进专家 / 总装厂长 / 金牌试飞员）加成按等级生效 | ☐ | `CREW_ORDER` 12 项 |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 契约 5 档 / 15 模板 | 切合同页 → 逐档筛选 | 5 档（D / C / B / A / S）× 15 模板全部可读；无多余 `↓` 箭头；「发射推进」按钮可点击并跳回星港主屏 | ☐ | `CONTRACT_TEMPLATES` 15 条 |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 高危 5 档风险 | 接 1 档高危（Ⅰ ~ Ⅳ）合同 → 发射 | 押金 / 违约金 / 声誉损失按档位计算并正确结算 | ☐ | `RISK_TIERS` 5 档（0 常规 ~ 4 星海豪赌） |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 成就领取与全局加成 | 成就页 → 逐条领取 → 读全局收益 | 每条成就 ≤10 字条件 + 实时进度 + 4px 进度条；每领 1 条全局永久收益 +0.25% | ☐ | 对应证据图 14 |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 12 项目标链 | 主页目标链 → 逐项推进 | 12 项目标依次解锁（工厂 → … → 第 50 次发射），达标即领奖并推进下一项 | ☐ | `GOAL_SEQUENCE` 12 条 |
| ⑦ 12 船员 + 契约 / 高危 / 成就 / 目标 / 新纪元（周目） | 新纪元（周目）重置 | 达成重置条件 → 航天新纪元弹窗 → 确认重置 | 弹出「航天新纪元」面板，给出 `+N 勋章`，勋章倍率 `1 + 0.12 × 勋章数` 生效，科技/成就/乘员按规则继承 | ☐ | `prestige()` / `prestigeGain()` |

---

## 6. 已知遗留与风险

| # | 风险 / 遗留 | 现状 | 影响 | 处理动作 | 状态 |
| --- | --- | --- | --- | --- | --- |
| R1 | **3 个广告位尚未接入业务触发点** | `daily_double` / `sea_drop` / `prep_rescue` 在 `src/` 内零调用点（`grep` 仅命中 `src/config/ads.ts` 定义） | 后台已建广告位但游戏内无入口，广告位无曝光；提审后台「广告位使用情况」核对会暴露 | 提审前二选一：① 补 3 个入口（签到双倍 / 随机委托空投 / 整备救援按钮）；② 从后台删除这 3 个广告位并在 `WECHAT_AD_UNIT_IDS` 保持空串 | ☐ 待处理 |
| R2 | **Phase 2 云存档 / 排行榜未实现** | 存档纯本地（`wx.setStorageSync` + checksum），无云端同步、无排行榜 | 换机 / 重装丢档；无社交排行（不影响过审） | 记录为已知能力边界；提审材料中不宣称云存档与排行榜功能 | ☐ 已知边界 |
| R3 | **真机 5 机型数据待填** | 表 2 的冷启动 / fps / 峰值内存 / 包体全部待测 | 无实测数据支撑性能承诺 | 5 款机型各跑 1 轮 5 分钟连续采样，按第 3 节口径回填 | ☐ 待测 |
| R4 | **`--release` 构建需先切经济开关** | `TESTING_ECONOMY.enabled` 已于 R4 封版置 `false`；`npm run build:wechat -- --release` 实测通过（`economy=NORMAL(0) [release]`，991724 bytes）；开关被误改回 `true` 时脚本 `exit 1` 并打印中文阻断说明（`scripts/release-gate.mjs`） | 防止 10× 收入 / 0.1× 成本的测试经济混入提审包 | 保持 `enabled: false`；提审前按 §1 第 5 条复验一次 | ☑ 已处理（封版实测通过） |
| R5 | ~~在途 R4 分支使成就断言失配，`npm run check` EXIT=1~~ | 已解决：`tests/v3.test.ts` 成就断言同步为 48 项；R4 封版 `npm run check` **EXIT=0**，`vitest 33 文件 / 385 用例全绿`、`Errors` 为空（`bot.ts` 长程模拟改为生成器 + 异步包装，避免同步阻塞饿死 vitest RPC 心跳） | 无 | 无需再处理；后续若再扩成就数，记得同步该断言与 `r4-ach` | ☑ 已处理 |
| R6 | ~~离线双领后弹窗仍显示「效率 50%」~~ | 已解决：`src/ui/Chrome.ts` `renderOffline` 在 `doubled === true` 时标题行显示「离线结算 · 激励视频双倍已入账 · 等效 100% 效率」，效率行显示「已双倍入账 · 等效 100% 效率」（绿色），普通领取态保持「收益已按 50% 效率折算」 | 口径一致，无歧义 | 无需再处理 | ☑ 已处理 |

---

## 7. 封版证据图核对（`docs/evidence-ts-r4/`，780×1688，`node scripts/shot-r4.mjs` → `errs: []`）

| 证据图 | 验收点 |
| --- | --- |
| `01-globe-earth.png` | 星球页 · 地球视图：3D 线框经纬球 + 大气外缘环 + 倾斜虚线轨道环 + 4 个正面锚点标签（01 试验场 / 02 海岸发射场 / 03 双塔发射场 / 04 轨道补给站）+ 拖拽 `yaw / pitch` 读数 + 复位 + 锚点索引 chips + 发射场详情（产能 / 并入并行收益 / 轨道） |
| `02-planets-moon.png` | 星球页 · 月球视图：月球冷色线框球 + 地月中继 / 月球极地基地锚点 + 月面远征详情 + 页面挂载的 GEO 中继、月球极地基地两张远征线卡片（中后期深度无损） |
| `03-control-center-posts.png` | 控制中心 · 岗位：6 大岗位 2×3 工程卡（全局速度 / 结算收益 / 制造速度 / 倒计时 / 回收 / 货运）+ 右上扁平翠绿「自动上岗」+ 值守船员与岗位加成百分比 + 效果 chips |
| `04-rotation-daily.png` | 控制中心 · 轮换：7 日签到（今日已领）+ 28 天累计档位 + 每周增益窗口倒计时与倍率 + 今日发射窗口（雷暴锋面：可靠性 −16% / 紧急发射溢价 +55%）+ 30 分钟现金竞速（你 vs 对手、进度、本地模拟对手） |
| `05-space-program-era.png` | 控制中心 · 纪元（太空计划周目蓝图面板）：「本轮重置」4 项（×）与「新纪元永久保留」6 项（✓）双栏对比 + 第 1 纪元 / 累计徽章 / 预计收益 `+26` 徽章 + 扁平翠绿「开启航天新纪元」 |
| `06-offline-welcome.png` | 离线「欢迎回来」蓝图弹窗（正式经济实测）：深底细边 + 角标；离线 3 小时 20 分 / 上限 4 小时 / 已达 83%；醒目翠绿 `+¥739.6K`；科研 / 声誉细边 chip；「离线自动发射 0 次 · 效率 50%」；扁平翠绿「领取双倍」+ 今日剩 3 次 + 次級「普通领取」 |

历史证据库 `docs/evidence-ts-v4/`（38 张）与 `docs/evidence-ts-r2/`、`docs/evidence-ts-r3/` 原样保留，作为各轮回归留档；R4 起新页面视觉以本表为准。

## 8. 当前版本基线

- 分支：`feat/ts-canvas-minigame`
- R4 封版提交：`a07a9dd`（V5.0 R4 终章：3D 线框蓝图地球仪 + 6 槽控制中心 + 常驻轮换 / 48 成就 / 周目 + 正式经济精调与提审封版）
- 上一基线：`5a2a6cf`（R3 交付报告回填；功能基线 `0b052a8` V5.0 R3）
- 历史里程碑提交：`18260d8`（V5.0 R2 火箭 4 部件航程系统 + 原创单指飞行模式 + 18 阶里程碑加法收益）、`0980f06`（R1.5）、`065afcf`（R1.6）、`c472886`（V4.1 涂装）
- 提审材料：本清单（打勾齐全）+ `docs/R4_FINAL_RELEASE_REPORT.md` + `docs/evidence-ts-r4/` 6 张封版证据图 + `docs/evidence-ts-v4/` 38 张历史证据图 + 微信开发者工具后台截图（adUnitId、隐私指引、未成年人时段配置）
