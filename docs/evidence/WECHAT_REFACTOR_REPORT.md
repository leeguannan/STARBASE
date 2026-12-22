# STARBASE 微信小游戏体验重构验收报告

日期：2026-12-22  
分支：`fix/wechat-local-data-package`  
PR：[#21](https://github.com/leeguannan/STARBASE/pull/21)

## 交付结果

| 项目 | 最终状态 |
| --- | --- |
| 纯 C# / .NET 测试 | 248 通过，0 失败 |
| Tuanjie EditMode | 266 通过，0 失败，0 跳过，约 6.0 s；缺字告警 0 |
| Python 架构、契约与审计单测 | 18 通过 |
| 架构守卫 | 8 asmdef、94 个运行时代码文件、0 红线 |
| 平台契约冒烟 | EditorMock 27、WeChat 99、YooAsset 86 项通过 |
| 官方微信导出 | `WXConvertCore.DoExport` 返回 `SUCCEED` |
| 包体审计 | 10 项检查全部 PASS，`failures=0` |

完整数据见 [包体审计 JSON](wechat-refactor-bundle-audit.json)。运行时代码与配置已刷新至 YooAsset，随后通过官方转换器重新导出。

## 核心实现

### 渐进式星港主线

- 新档从 1 号发射台开始，其余四座设施显示为独立虚线蓝图。阶段 0–4 依次为：免费基础发射台、核心制造中心、总装中心与自动化输送带、装货与脐带加注塔、海上精准回收塔与船坞。
- 主线成本为 0 / 260 / 900 / 3200 / 12000。制造中心提供 +45% 生产与 +15% 整备速度；总装中心提供 +25% 整备速度与 +15% 发射速度，并解锁 T2+ 火箭；加注塔提供 +65% 发射速度、+30% 收益，并解锁深度模块；海上回收塔提供 +55% 收益并解锁海上回收。
- 首页主控件为“星港建设”——阶段、下一设施、资金/成本、建造进度及一键建造；挑战试飞、点按加速整备与设施快捷升级为次级入口。每次建造、升级均有独立脉冲、音效与触觉反馈。
- 设施可独立升级速度、收益、工位；等级门槛与资源原子扣款保持有效，锁定或未支持轨道不会扣款。蓝图、状态、升级所需等级/成本与真实收益倍率均随进度变化。
- 旧档升级至 Schema v7 时，将旧有设施等级映射为已建/已升级状态；非法绕过建筑门槛的存档会被拒绝，坏档回滚隔离机制保留。
- 新档任务栏立即提供三项可重复的探空入门合同（飞行验证 2 次、气象探测 3 次、亚轨道载荷试验 5 次），随完成与广告刷新轮转；成熟商业合同仍按里程碑与火箭代际解锁。
- 测试经济显式配置为收入 ×10、成本 ×10 折扣取整至整美元；所有常规扣款与奖励仍只经经济账本一次，避免在设施或界面层重复倍乘。

### 真实触控、安全区与反馈

- 修复底部导航与首页快捷卡缺少有效 `raycastTarget` / `targetGraphic` 的根因；可见按钮、透明点击区和设置弹窗统一纳入真实 `GraphicRaycaster → EventSystem → pointerClick` 链路。
- `StarportTouchAndFeedbackTests` 在 1080×1920 相机中从屏幕坐标准确命中，实测五页签往返、挑战试飞、点按加速、一键建造、升级、设置及三个独立开关；设置关闭触觉后平台调用计数为零。
- `TopSafeAreaLayout` 合并 `Screen.safeArea` 与微信胶囊 `GetMenuButtonBoundingClientRect` / `GetWindowInfo`，完成逻辑像素归一并在胶囊下方保留 10 个参考像素；页头、手动试飞与精准回收 HUD 使用同一规则。回归覆盖安全区、胶囊主导、重复布局幂等与飞行顶栏不越界。
- 运行时视图已移除 `GameObject.CreatePrimitive` 与 `MeshCollider`；背景、天空与设施改用显式网格。

### 声音与触觉

- `StarbaseAudioEngine` 增加独立的第二 `AudioSource`：循环立体声程序化 PCM BGM（暖 Pad 和弦与空灵高音动机），与原有短音效分离；支持 WebAudio 首次用户手势解锁、后台暂停、前台恢复。
- 设置页独立切换 BGM、音效、触觉，补给页的触觉入口同步同一状态；三项状态由 `SaveManager` 持久化并在重载后恢复。
- 触觉统一经 `SaveManager.Vibrate`：Light 用于导航/页签/普通按钮/点按加速，Medium 用于建造、模块升级、合同接取领取与招募，Heavy 用于点火、热分离、精准着陆与里程碑。

### 飞行与深海到深空

- 手动/精准回收飞行保持箭体本地 X 恒为 0、滚转 0°，垂直升空；仅纵向声振反馈。
- 飞行背景由多层视差深蓝渐变、薄云月弧与近地网格过渡为三层视差星野、冷暖星色及高速星轨；手动试飞与回收全程不显示地球，仅在轨道站展示中显露。

## Play Mode 实拍

全部为 Tuanjie 1080×1920 实际游戏截图，由 [证据探针](../../Assets/_Project/Scripts/Editor/StarbaseRefactorEvidenceProbe.cs) 在运行中的游戏内生成。页签切换与挑战试飞经真实屏幕坐标射线点击；建设截图在测试经济中通过真实编排 API 融资、建造和升级后拍摄。

| 截图 | 验证内容 |
| --- | --- |
| [01-opening.png](wechat-refactor-01-opening.png) | 新档资金 120；仅 1 号台点亮，其余四座虚线；首页主线 |
| [02-raycast-hangar.png](wechat-refactor-02-raycast-hangar.png) | 真实射线切至机库 |
| [03-raycast-missions.png](wechat-refactor-03-raycast-missions.png) | 真实射线切至任务 |
| [04-raycast-orbit.png](wechat-refactor-04-raycast-orbit.png) | 真实射线切至轨道站 |
| [05-raycast-supply.png](wechat-refactor-05-raycast-supply.png) | 真实射线切至补给 |
| [06-stage1-factory.png](wechat-refactor-06-stage1-factory.png) | 阶段 1：核心制造中心建成 |
| [07-stage2-assembly.png](wechat-refactor-07-stage2-assembly.png) | 阶段 2：总装中心与输送带建成，加注塔/回收塔仍为虚线 |
| [08-stage3-propellant.png](wechat-refactor-08-stage3-propellant.png) | 阶段 3：加注塔、装配、生产与自动发射运行，海上回收塔仍为虚线 |
| [09-stage4-all-built.png](wechat-refactor-09-stage4-all-built.png) | 阶段 4：海上回收塔与船坞建成，五设施全部活跃 |
| [10-full-starport-upgraded.png](wechat-refactor-10-full-starport-upgraded.png) | 各设施独立轨道升级后强化外观与倍率 |
| [11-manual-ascent-clean-space.png](wechat-refactor-11-manual-ascent-clean-space.png) | 真实点击挑战试飞；高空无地球，顶栏完整，热分离操作 |
| [12-manual-deep-space.png](wechat-refactor-12-manual-deep-space.png) | 71.405 km 纯深空星轨；箭体 X=0、roll=0、地球不可见 |

探针最终记录：`COMPLETE errors=0 flightShots=2`；`UPGRADE_SUMMARY accepted=5 prodX=1.4500 speedX=1.4000 revenueX=2.0150`；两帧 `FLIGHT_VERTICAL rocketX=0.0000 rocketRollZ=0.0000 earthVisible=False altKm=70.7086/71.4047`。倍率按已购轨道累乘，升级成本随购买次数递增。

## 微信导出

导入目录：`/tmp/starbase-wechat-export/minigame`

- 导出时间：2026-12-22 20:50:06（Asia/Shanghai）；官方导出返回 `SUCCEED`。
- `compileType=game`，`appid=wxd0a7f1598f38eeaf`。
- 小游戏包内加载：`launch.data.loadFromSubpackage=true`，`isCompressed=false`；`data-package/a12366c4b3831a3c.data.bin` 为 10,425,348 字节，审计确认与 `webgl/Build/webgl.data` 哈希一致。
- 生成配置 `develop.monitor.showSuggestModal=false`、`develop.monitor.enable=false`；开发期最佳实践模态弹窗关闭。
- `webgl.wasm.symbols.unityweb` 含 32 个 `WeChatPlatformService` 符号，包括 `VibrateShort` 与 `GetMenuButtonBoundingClientRect`；微信实现编入 Player 而非空桩。
- YooAsset 资产源与导出目录逐文件哈希一致；新内容 Bundle 为 `1cfa635ef77affe390447951a131a024.bundle`，发布策略白名单已同步。

| 包体 | 字节 | MiB | 限额 |
| --- | ---: | ---: | ---: |
| 主包 | 1,504,108 | 1.43 | 4 MiB |
| WASM 代码分包 | 6,762,138 | 6.45 | 总包 30 MiB |
| 数据资源分包 | 10,425,348 | 9.94 | 总包 30 MiB |
| 审计总包 | 18,691,594 | 17.83 | 30 MiB |

源码侧导出副作用已还原，最终源设置保持 `weixinMiniGameCompressionFormat=0`。本轮运行时证据来自 Tuanjie Play Mode 与官方导出包；实体手机微信客户端未接入本机采样，真机上屏需将该目录导入微信开发者工具并进行预览。
