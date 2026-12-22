# 微信小游戏测试号直跑：本地包与导出配置修复

本次修改处理导出包中已证实的三类本地启动障碍：

1. `project.config.json` 的 `compileType` 和 `appid` 不再是默认值或占位值。官方导出前由批处理入口设置 Bundle 配置；成功导出后由 finalizer 保留原 JSON 的其他字段，强制写入 `compileType: game` 与正式 AppID `wxd0a7f1598f38eeaf`，重新读取验证。
2. 官方转换器默认只把 `webgl.data` 留在 staging，导致 `data-package` 只有空的 `game.js`。导出入口现在固定 `assetLoadType=1`（本地数据子包）、`compressDataPackage=false`，清空 data/streaming CDN。最终 `wx-game-kit/config.json` 为 `loadFromSubpackage=true`，`data-package/27ef056e8e94c74c.data.bin` 为 10,259,521 字节，与原始 `webgl/Build/webgl.data` 逐字节一致。
3. Web player 不再实例化 YooAsset 的 `WebServerFS`，不再向相对 `StreamingAssets/yoo/Spaceport` 地址发起版本、hash、manifest 或 bundle 获取。启动配置已由构建管线嵌入 Resources（`Yoo/Boot/{location}`），`EmbeddedConfigAssetService` 同步完成初始化，并按原 `IAssetService` 生命周期交付 `TextAsset`。编辑器和 EditMode 仍使用 YooAsset；`RefreshYooAssetsAndExit` 同时将源 JSON 同步到嵌入目录。

## 关于 WXGameKit 插件

本次**没有**关闭 `wxe5a48f1ed5f544b7`，也没有伪造本地加载器。官方团结/Unity 转换 SDK 的运行时（WASM 下载与实例化、FS、XHR、生命周期、profiler、资源钩子）由 `requirePlugin('WXGameKit')` 提供；仓库内 `wx-game-kit` 只是适配层。最终 `game.json` 仍声明 WXGameKit 1.3.21。删除声明、把 `requirePlugin` 改成别的名称或把运行失败归因于 YooAsset，都不构成可运行的无插件构建。测试号若在导入时提示插件未授权，应在微信公众平台为 AppID 添加 WXGameKit 插件授权；这一步不在本地仓库可完成的范围内。本次环境没有可用的微信开发者工具会话，因此没有声称在测试号完成人工启动或真机验收。

## 最终导出验证

- 官方 `StarbaseBuildValidator.ExportWeChatMiniGame`：`EXPORT_EXIT:0`、`Official export result=SUCCEED`、`compileType=game ensured rewritten=False`；最终日志无 `error CS`、`ArgumentException`、`NullReferenceException`。
- 产物：`/tmp/starbase-wechat-export/minigame`。`project.config.json` 为 `compileType=game`、`appid=wxd0a7f1598f38eeaf`。
- data：`loadFromSubpackage=true`，`isCompressed=false`，`fileMD5=27ef056e8e94c74c`，`fileSize=optFileSize=10259521`，`subPrefix=""`；两个 CDN 均为空。
- `webgl.data` SHA-256：`80bfa22329e8d843110fdbc7adc36e7cd514ef809396f2485d448e1cc3eec919`。原始数据中可见嵌入资源路径 `Yoo/Boot`、`rockets.json`、`facilities.json`、`milestones.json`。
- `audit_wechat_bundle.py`：退出 0，main=1,503,390 B（1,433.7 KiB，占首包上限约 35.8%），WASM code=6,614,487 B，data=10,259,521 B，合计 18,377,398 B（17.53 MiB）；上限 4,194,304 / 31,457,280 B，166 个文件，failures=[]。十项 checks 全为 true。
- `webgl.wasm.symbols.unityweb*` 仅供调试且被 packOptions 忽略，不属于上传包；本次未改微信工具链本体。

## 回归门禁

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| Tuanjie batchmode 编译 | EXIT 0 | `/tmp/m6t4-compile3.log` |
| Tuanjie EditMode | 249 / 249 通过，0 失败，0 跳过 | [m6t4-editmode.xml](evidence/m6t4-editmode.xml) |
| dotnet 纯 C# | 236 / 236 通过，0 失败 | [m6t4-dotnet.log](evidence/m6t4-dotnet.log) |
| Python CI | 14 / 14 OK | [m6t4-python.log](evidence/m6t4-python.log) |
| 架构守卫 | 8 asmdef、90 runtime C#、0 redline | [m6t4-architecture.log](evidence/m6t4-architecture.log) |
| 官方导出 | EXIT 0，SUCCEED | [m6t4-wechat-export.log](evidence/m6t4-wechat-export.log) |
| 微信包审计 | EXIT 0，failures=0，新数据/身份/本地加载 checks 全过 | [m6t4-wechat-bundle-audit.log](evidence/m6t4-wechat-bundle-audit.log) |

测试覆盖：嵌入配置与源 JSON 逐字节一致、7 个启动文档可读、重复/未初始化/空地址/错误类型、释放后句柄无效；project config 修正并保留其他字段、替换占位 AppID、插入缺失 AppID；审计正例和缺 payload 负例。尚未做测试号实机启动或插件授权后的性能验证。
