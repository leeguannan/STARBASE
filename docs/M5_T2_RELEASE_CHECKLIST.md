# STARBASE M5-T2 微信小游戏发版验收清单

> 适用基线：团结引擎 2022.3.62t20 / 微信小游戏 WX-WASM-SDK-V3 / YooAsset 3.x。  
> 本机已完成离线构建与模拟平台全链路验收；下列带 ☐ 的项目依赖正式 AppID、广告位、CDN、真机或微信账号，必须在发版环境逐项签字。实测数据见 [M5_T2_ACCEPTANCE_REPORT.md](M5_T2_ACCEPTANCE_REPORT.md)。

## 1. 官方导出与产物

- [ ] 使用干净工作树，确认 `ProjectSettings/ProjectSettings.asset` 的 WebGL 图形 API 仅保留 WebGL 2.0；在团结引擎运行 `STARBASE/YooAsset/Prepare Editor Package`、`STARBASE/YooAsset/Build Player Package` 或批处理入口 `Starbase.EditorTools.StarbaseReleasePipeline.RefreshYooAssetsAndExit`。
- [ ] 确认 `Assets/_Project/Configs/pipeline.json` 的最新 `monetization` 节点已进入玩家包（配置改动必须重打 YooAsset，不能只重导 WebGL）。
- [ ] 通过菜单或 `Starbase.EditorTools.StarbaseBuildValidator.ExportWeChatMiniGame` 调官方 `WXConvertCore.DoExport(true)`。本机归档在 `docs/evidence/m5-t2-export.log`：`Official export result=SUCCEED`，退出码 0，无 `Shader error`、`Missing script`、编译异常。
- [ ] 只将 `/tmp/starbase-wechat-export/minigame/` 导入微信开发者工具；`webgl/` 是构建中间产物，供 CDN/分析使用，不能把整个 `webgl/` 塞入微信代码包。
- [ ] 检查 `minigame/game.json` 为竖屏、包含官方 `WXGameKit` 插件及 `wasmcode` 分包；`minigame/project.config.json` 换成正式 AppID（不要把测试号提交到仓库）。

## 2. 微信开发者工具 CLI 与导入

本机安装位置：`/Applications/wechatwebdevtools.app/Contents/MacOS/cli`。采集时没有运行中的开发者工具进程，`127.0.0.1:9420` 与 `127.0.0.1:246` 的 TCP 探测均未开放；证据见 `docs/evidence/m5-t2-devtools-cli.log`。因此模拟器内的正式导入、预览码与真机调试尚未由本机自动完成，不能把离线导出通过等同于微信后台验收通过。

1. 手动打开微信开发者工具，用有该小游戏权限的微信号登录，选择「小游戏 → 导入项目」，目录指向 `/tmp/starbase-wechat-export/minigame`，AppID 使用正式小游戏 AppID；首次导入可先用测试号检查能否启动，再切换正式号。
2. 打开「设置 → 安全设置 → 服务端口」，开启后重启开发者工具。若 CLI 返回 `IDE service port disabled`（错误码 246），说明该开关未开或 IDE 未以服务模式启动；开启后重新执行，不要把错误码当成本地网络端口。
3. 验证 CLI：`/Applications/wechatwebdevtools.app/Contents/MacOS/cli open --project /tmp/starbase-wechat-export/minigame --port 9420`。成功标志是 IDE 打开项目且 Console 出现 `[STARBASE-YOO]`/引导日志、无 `wasm` 下载失败或 YooAsset manifest 错误。
4. 在「详情 → 本地设置」确认不强制勾选不兼容选项；调试基础库选团队已验证版本。开发者工具只用于功能联调，包体、帧率与内存以真机为准。
5. 上传体验版前填写版本号与备注，记录后台构建号；正式提审前关闭不必要的调试日志，保留异常日志。

## 3. 四个自愿激励点位与正式 adUnitId

位置：`Assets/_Project/Configs/pipeline.json → monetization.adUnitIds`。四个键名必须保持不变，值改为微信流量主后台对应的小游戏激励视频广告位 ID；空字符串是有意的安全缺省，运行时返回 `Unavailable` 并由 HUD 降级提示，不会发奖、不会崩溃。

| placement key | 用户动作 | 成功效果 | 失败/取消行为 |
| --- | --- | --- | --- |
| `offline_earnings_x2` | 离线收益面板 WATCH AD (OPTIONAL) | 离线现金/科研/声望按配置翻倍，一次领取 | 可继续领取基础收益或稍后再试，不吞待领收益 |
| `facility_overclock_15m` | OVERCLOCK 15M 2x · WATCH AD (OPTIONAL) | 三厂周期真实提速 x2，900 秒；可叠加，封顶 1800 秒 | 工厂保持正常速度，Toast 非阻塞提示，可重试 |
| `flight_reward_x2` | 手动试飞/精准回收结算面板的可选 2x 按钮 | 已到账基础奖励之上补发差额一次 | 基础奖励保留，按钮可重试，返航/新飞行清挂起 offer |
| `contract_refresh` | CONTRACTS 页自愿刷新 | 清空未完成合同并补满，进入冷却 | 原合同保留，按冷却降级，不扣资源 |

- [ ] 在微信公众平台流量主开通激励视频，分别创建/绑定四个广告位；不要把同一广告位误配给不同点位。
- [ ] 用正式 AppID 重打 YooAsset 玩家包并重新官方导出。`AsynchronousBootstrap` 会把配置映射交给 `IRewardedPlacementConfigurator`；没有硬编码测试广告位。
- [ ] 真机逐点验证：完整观看→只发一次奖励；中途关闭→无奖励且基础权益仍在；断网/加载失败→Toast 且可恢复；快速连点→仅一个 SDK 请求；回调后立刻再点→可正常发起下一请求。
- [ ] 检查微信后台广告审核规范与隐私协议；所有入口保留 `OPTIONAL`/`WATCH AD` 语义，不存在插屏、强制观看、倒计时强制或遮挡基础按钮。
- [ ] 当前仓库只有 EditorMock 与契约桩实测；正式广告位必须在体验版/真机点亮，不能以 EditorMock 的 `Completed` 代替真实 SDK 回调。

## 4. CDN、WASM 分包、预加载与 YooAsset 远端切换

官方导出会按 SDK 策略生成 `minigame/wx-game-kit/config.json`、`minigame/game.json` 的 `subpackages`、`minigame/unity-namespace.js` 的 `DATA_CDN`/`streamingUrlPrefixPath` 占位。离线字节审计显示首包远小于 4 MB，而 WASM 与 Data 是数 MB 级下载主体，不能靠塞回首包解决。上线前按以下顺序配置：

1. 在微信公众平台「开发管理 → 开发设置 → 服务器域名」配置已备案 HTTPS 域名到 `downloadFile` 合法域名（YooAsset 若走 `wx.request`/XHR 还需匹配对应 request 域名）；不要依赖关闭域名校验通过审核。
2. 把 CDN 根证书/跨域策略配置正确，资源路径区分大小写，URL 保留查询版本号以避免旧缓存。建议 `https://<cdn-domain>/starbase/m5t2/` 作为独立不可变版本目录。
3. 上传 `webgl/Build/webgl.wasm` 对应的官方 SDK 产物与分包配置到 CDN。具体字段以本次导出 `minigame/wx-game-kit/config.json` 为准：关注 `network.dataFileCDN`、`network.streamingCDN`、`network.preloadList`、`launch.code`/`useWasmCodeSplit` 与 `data.loadFromSubpackage`。CDN 为空表示走本地/分包，不是已启用远端下载。若使用官方 WXGameKit CDN 流程，按其工具重新生成配置，不手改 MD5/大小字段。
4. 对 YooAsset：`Assets/_Project/Scripts/Platform/Assets/YooAssetRuntime.cs` 是唯一模式切换点。当前非 Editor 分支为 `WebPlayModeOptions.WebServerFileSystemParameters = CreateDefaultWebServerFileSystemParameters()`，读取包内 `StreamingAssets/yoo/Spaceport`（首版可用本地小配置包）；当前**没有**硬编码远端 URL，也没有自动把 CDN 域名注入该运行时。正式把大资源迁 CDN 时，在发版环境把该分支切为 `WebNetworkFileSystemParameters = FileSystemParameters.CreateDefaultWebNetworkFileSystemParameters(remoteService)`，提供实现 `YooAsset.IRemoteService.GetRemoteUrls(string fileName)` 的 HTTPS 解析器（同一不可变版本目录，bundle 文件名来自 manifest），并把 `Spaceport.version`、`Spaceport_v1.bytes`、哈希、bundle 等按 `Assets/StreamingAssets/yoo/Spaceport` 的目录结构上传。保留本地模式作为断网/回滚路径，或在发布配置中明确选择。
5. 将 `minigame/` 中生成配置的 `network.dataFileCDN` 与 `streamingCDN` 指向上述 CDN；把 `webgl.data`/SDK 要求的 wasm 产物放入对应远端路径；验证 `preloadList` 与 `parallelPreloadSubpackages` 不重复预载同一大文件，不把 `webgl.data` 同时留在首包和 CDN。
6. 清缓存、切飞行模式/弱网、首次冷启动、二次热启动各跑一次；确认首屏加载不阻塞、WASM 编译成功、`YooAsset` manifest 可读、基地场景可交互。回滚只需把版本目录切回上一个不可变版本并同步 SDK 配置的 MD5。
7. 本机未提供正式 CDN 域名/证书/上传凭证，因此「远端 CDN 真正可下载、后台合法域名通过、首次下载字节与 CDN 日志一致」属于上线前必测项，当前只确认了切换点、产物结构与本地官方导出。

## 5. iOS / Android 真机性能与稳定性抽检表

每个平台至少各一台中端机与一台低端机；微信版本、机型、系统、屏幕、电量/温度、网络均记录。测试包必须使用正式 AppID 的体验版，打开 vConsole/微信性能面板；连续运行至少 5 分钟并覆盖超频激活、手动试飞、精准回收、空间站满四舱、离线回归。

| 项目 | 采集方法 | 目标 / 红线 | iOS 中端实测 | iOS 低端实测 | Android 中端实测 | Android 低端实测 |
| --- | --- | --- | --- | --- | --- | --- |
| 冷启动到基地可点 | 录屏帧号 / vConsole `performance.now` | 记录 P50/P95，无白屏/卡首屏 | ☐ | ☐ | ☐ | ☐ |
| 稳态帧率 / 帧耗时 | 微信性能面板 + 业务采样 | 竖屏流畅，无持续掉帧；记录 P95/P99 | ☐ | ☐ | ☐ | ☐ |
| 峰值 Batches | 团结 Profiler 或发布诊断采样 | 目标 <50，红线 <60；本机 PC Editor 实测见报告，不能代替真机 | ☐ | ☐ | ☐ | ☐ |
| 总内存 / 峰值 Heap | 微信性能面板 + `Profiler` | 目标 ≤250 MB，长跑无持续增长；记录峰值与末值 | ☐ | ☐ | ☐ | ☐ |
| 热稳定性 | 连续 5 分钟，电池/温度记录 | 无过热降频导致长时间不可玩 | ☐ | ☐ | ☐ | ☐ |
| WASM / Data 下载 | 开发者工具 Network + CDN 日志 | 与字节审计同一版本；无 404/重复下载 | ☐ | ☐ | ☐ | ☐ |
| 四广告点位 | 真机逐点操作 | 成功一次且只发一次；取消/失败不吞原收益 | ☐ | ☐ | ☐ | ☐ |
| 震动开关 | 真机切换 ON/OFF 后触发节点 | OFF 零震动；ON 点火/分离/着陆/里程碑可感知 | ☐ | ☐ | ☐ | ☐ |
| 分享与冷启动归因 | 发战报→退出→从分享卡片进入 | query 被 `LaunchAttribution` 读取，仅作归因无经济赠送 | ☐ | ☐ | ☐ | ☐ |
| 存档/后台切换 | 完成一次超频/奖励后杀进程重进 | Schema v6 恢复三厂/站/挂起状态；坏档隔离不崩 | ☐ | ☐ | ☐ | ☐ |
| 竖屏 HUD | 1080×1920 参考与刘海/安全区真机 | 双行八页签无省略、适龄提示可见、按钮不遮挡 | ☐ | ☐ | ☐ | ☐ |
| TMP/异常 | vConsole 全程 | 零丢字、零空引用、零 Shader 粉屏 | ☐ | ☐ | ☐ | ☐ |

## 6. 发版签字与回滚

- [ ] 保存本次官方导出日志、YooAsset 版本、CDN 目录清单、微信后台构建号、体验版二维码、真机表格与截图至同一发布记录。
- [ ] 确认 `docs/M5_T2_ACCEPTANCE_REPORT.md` 的离线结果与真机结果分开填写，不用 Editor 数据代替手机实测。
- [ ] 出现首屏白屏/粉屏时先回滚 CDN 不可变版本并核对 WASM/data 的 MD5；出现旧存档不兼容时保留 `starbase.progression.v1.rejected` 隔离副本，不覆盖用户原档。
