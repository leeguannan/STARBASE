# M1-T4 架构师验收报告

> 对象：`feat/m1-t4-wechat-yooasset-gc`，基于已合入的 M1-T3 灰盒基线 `1559736`。
> 证据口径：本报告的数字来自本机 Tuanjie、YooAsset、TMP、NUnit、ProfilerRecorder 和官方转换器的实际运行；不把编辑器宿主等同于微信真机。完整命令和原始摘录见 [实施与验收报告](M1_T4_IMPLEMENTATION_STATUS.md)。

## 1. 验收判定

**工程交付：通过。微信发行性能与 DevTools 运行：未验收。**

M1-T4 的三条工程工作流已经落地：最终源码由官方 `WXConvertCore` 真实转换为小游戏工程；运行场景从序列化 TextAsset 直挂改为真实 YooAsset 异步加载后组装；遥测和货币飘字的自有字符串格式化迁移到可复用字符缓冲，并用真实引擎计数器量化了宿主基线和十分钟行为。四道静态/托管门禁与真实 EditMode 全绿，最终官方导出退出 0。

这不是微信上架或真机零 GC 的签收。没有在微信开发者工具内导入、登录、预览、上传，也没有微信真机 Profiler。R1 的“真实 DevTools 运行”仍是外部阻断；R3 的固定缓冲也不能消除引擎自身在 Editor 的分配。

## 2. R1 官方导出：有成功证据，不等于真机通过

**根因链**：上游 SDK asmdef 悬空 GUID 与无条件 InstantGame 引用使 `WxEditor` 不进入 AppDomain；仅修 DLL 名还不够，转换器在 Assets 模式按 `Assets/WX-WASM-SDK-V3` 查找 Runtime/Editor/template 资源。最终采用完整本地 vendor，清理路径并修补 asmdef，官方转换器和模板真实参与构建。

最终执行 `StarbaseBuildValidator.ExportWeChatMiniGame` 返回 0；[官方导出证据](evidence/m1-t4-wechat-official-export.log)记录 `Build succeeded`、`[STARBASE-WX] Official export result=SUCCEED`、产物散列。最终工作输出 `/tmp/starbase-wechat-export`：`minigame` 约 17 MB、`webgl` 约 58 MB，`webgl/StreamingAssets/yoo/Spaceport` 包含真实 YooAsset 首包。日志中的 `preprocessSymbols failed ... DirectoryNotFoundException` 是非致命符号预处理提示；最终结果字符串及进程退出码均为成功，不能把它写成“全日志零警告”。

**架构代价与风险**：

- 本地 vendor 约 145 MB，显著大于业务源码；升级 SDK 时必须重新审计补丁、ASCII 路径和上游 diff。`patch_wechat_sdk.py` 已覆盖 PackageCache、Packages 和 Assets vendor 三种位置，但当前 SDK 版本是上游 0.1.1 的修改副本，不是可直接发布的官方二进制。
- 临时 InstantGame 0.3.1 嵌入已清理；最终 lock 不声明该实验依赖。若未来 SDK 不再提供 Assets 模式或更改资源根，本修补不能假设自动兼容。
- 开发者工具 CLI 实测返回 `IDE service port disabled`（246）。这比笼统写“没登录”更准确：先被服务端口关闭阻断，没有获得可用的真机验证通道。没有伪造运行截图、上传结果或性能数据。

## 3. R2 异步资产启动：运行路径与失败语义

**数据流**：`SpaceportSceneEntry.Start` → `AsynchronousBootstrap.Begin(YooAssetRuntime.CreateForCurrentPlatform(), runtime)` → 初始化 package → 载入 manifest → 五份配置异步加载 → `GameConfigDocuments` → `GameBootFactory` → `runtime.Prepare/Bind`。只有全部文档成功才发布 `IsReady` 与 `OnBootCompleted`；任一失败或销毁走统一释放。

**保留的边界**：场景仍序列化 TextAsset 供编辑器安装/授权参考，但启动不再读这五个字段；异步链不靠 Update 轮询 I/O，回调由 YooAsset 主线程调度器驱动。适配层把初始化并发回调排队合并，失败后不永久锁死；包已初始化但清单失败时只重试 manifest，避免重复初始化。完成后的订阅立即回调，Release 幂等且之后不再交付资产。

**真实与桩的分工**：编辑器 `EditorSimulateBuildInvoker` 产生真 YooAsset 虚拟包，最终 GUI 长跑实际走此分支。`BuildPlayerPackage` 用真实 `LegacyBuildPipeline` 对 `WeixinMiniGame` 构建 Bundle/清单/版本并复制到 StreamingAssets；最终官方导出目录确认含资源。桩契约继续负责故障注入和 YooAsset v3 API 形状校验，86 项通过，不能把桩测试说成真机故障注入。

**未验范围**：没有微信运行态日志证明最终导出的清单/AssetBundle 已成功下载并完成 `OnBootCompleted`；没有 CDN、远端版本更新、下载失败重试、微信缓存驱逐或平台存储生命周期实测。`WebServerFileSystem` 的播放器分支只在真实 WebGL/小游戏运行才可完成最终验收。建议下一检查点在 DevTools 打开最终导出目录，先确认异步 bound，再测分包与 CDN。

## 4. R3 分配与性能：结论与反证

**实现选择**：不缓存不断增长的展示字符串，而是在 `TelemetryViewModel` 用 `FixedTextBuffer` 原地格式化，HUD 直接传字符区间给 TMP；Popup 池的每项有固定文本缓冲，回收/RUD/收益事件不创建临时拼接 string。固定缓冲的货币舍入与 `BigDouble.Format` 用边界测试对齐，并显式归一化 IEEE 负零以消除 Mono/CoreCLR 差异。保留的测试用 string getter 不在游戏热路径。

**实测分解**：

| 观测 | 数值 | 解释 |
|---|---|---|
| 空闲 Editor/probe，runtime Dispose | 16,413 帧，104,407,608 B，6,361 B/帧，峰 7,915 B | 宿主、Editor 循环、探针和 TMP 等背景成本，不能算到游戏模拟循环 |
| 75 秒真实游戏 | 模拟 74.95 s，制造/发射/回收 6/6/4，收入事件 26，溢出 0；Batches 34/36/31 | 真实异步启动后的闭环与渲染预算 |
| 600 秒真实游戏 | 模拟 599.84 s，制造/发射/回收 49/49/48，收入事件 245，溢出 0；Batches 峰值 36，终帧 25 | 长时对象池与状态闭环 |
| 600 秒真实 Profiler | 19 个完整窗口、665,852 帧、4,296,800,753 B、6,452.63 B/帧，峰 20,229 B | 原始宿主总分配；与空闲均值差约 91.6 B/帧 |
| 600 秒主线程 | 窗口均值约 0.65–1.17 ms；最大单帧 240.678 ms | 有宿主尖峰，不能签收稳定 60 FPS |
| 内存/对象 | Transforms 118、Renderers 57 恒定；托管有回收锯齿，原生/保留无持续上升 | 支持无持续对象泄漏；不证明托管堆逐帧零增长 |

**不能越过的证据线**：TMP 3.0.9 的 Editor 分支 `InternalTextBackingArrayToString()` 会分配；游戏实际采样包含这个成本。`GC.GetAllocatedBytesForCurrentThread` 在本机 Tuanjie 返回 0，故弃用并撤回临时诊断。`ProfilerRecorder` 的原始总分配不能改写成“游戏每帧 0 B”；均值相减只能定位编辑器净增量，不能证明每个采样点为零。玩家构建的精确 GC.Alloc 需要 WebGL/微信 Profiler，本轮没有数据。D4 的绿/琥珀/红语义和 M1 仅 Speed 的范围保持不变，没有偷跑 M2-T1。

## 5. 门禁与可维护性

| 门禁 | 最终结果 |
|---|---|
| Tuanjie EditMode | **138/138，0 失败**；[XML](evidence/m1-t4-editmode-results.xml) |
| dotnet Release NUnit | **138/138，0 失败** |
| 平台契约 | EditorMock 27 / WeChat-shaped 92 / YooAsset-shaped 86，全 PASS |
| Python 单测 | **9/9 PASS** |
| 架构守卫 | **PASS**，6 个自有 asmdef、43 个运行期 C#、0 红线 |
| 真实长跑 | 600 s 请求、599.84 s 模拟、退出 0，[采样](evidence/m1-t4-soak-600s.log) |
| 官方导出 | `SUCCEED`、退出 0，[产物证据](evidence/m1-t4-wechat-official-export.log) |

第三方 SDK 不纳入六层所有权计数，但扫描器显式只排除其资产根，业务代码仍受完整红线约束。Editor 工具与 runtime 分层；运行时无 `System.IO` 同步读写，资源包由异步回调交付。新增证据、vendor、模板、collector、meta、测试和可重建本地输出忽略规则应随代码一起提交；本机生成 Bundle、StreamingAssets、TextToolDatas、导出配置不提交。

## 6. 架构师下一检查点

1. 在具备有效服务端口/登录态的微信开发者工具导入最终导出目录，确认 `AsynchronousBootstrap` 在真实微信运行时完成绑定，保存控制台与首帧竖屏截图；本轮只验到官方转换成功。
2. 在微信真机 Profiler 对同一场景测 GC.Alloc、帧时间、内存和 Batches，分别记录空闲菜单与制造/发射/回收峰值，不用 Editor 数值替代；若要求严格零分配，再评估 TMP 正式 Player 路径与宿主输入事件。
3. 为发行增加可审计的 SDK 版本升级流程；vendor 体积与补丁维护成本应由发行任务显式接受。CDN/版本更新、缓存淘汰与弱网重试属于后续集成验证。

**签收建议**：接受本次作为 M1-T4 工程基线与编辑器灰盒验收；发行/真机性能单独挂起，不将“官方转换成功”写成“微信真机验收通过”。
