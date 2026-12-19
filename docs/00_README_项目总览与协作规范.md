# Project STARBASE（星港计划）— 项目总览与协作规范

> **项目定位**：面向微信小游戏平台的硬核商业航天模拟经营 + 轻微操混合休闲游戏（Unity 引擎开发）  
> **对标与超越**：在《Idle Rocket Launchpad》/ 微信小游戏《热血冲冲冲》已验证的“建造—发射—回收”挂机流水线基础上，注入**硬核商业航天视觉美学**、**手动试飞冲高**、**精准反推/筷子回收微操**以及**载人航天与商业发射生态**。

---

## 1. 文档导航（交给开发 Agent 的完整输入集）

| 文档 | 核心内容 | 目标读者 |
| :--- | :--- | :--- |
| `docs/00_README_项目总览与协作规范.md` | 项目愿景、文档索引、角色分工与 GitHub 协作流 | 项目负责人 / 所有 Agent |
| `docs/01_PRD_产品需求与玩法设计.md` | 核心闭环、三厂机制、火箭进化、试飞/回收微操、载人系统、视觉与商业化 | 产品 / 策划 / 开发 Agent |
| `docs/02_Tech_Architecture_Unity微信小游戏技术架构.md` | Unity 选型、分层架构、目录与 Assembly 规范、微信 WebGL 红线与性能优化 | 主程 / Unity 开发 Agent |
| `docs/03_Economy_Numerical_数值与经济策划.md` | 货币体系、三厂节拍与瓶颈算法、升级曲线、试飞/回收公式、配置表 Schema | 数值策划 / 开发 Agent |
| `docs/04_Roadmap_Agent任务拆解与验收标准.md` | M0–M5 分阶段里程碑、原子化 Agent 任务单、GitHub Code Review 验收清单 | 项目负责人 / 开发 Agent / 审查架构师 |

---

## 2. 团队角色与多 Agent 协作工作流

本项目采用 **“架构/产品驱动 + 多 Agent 异步研发 + GitHub PR 严格验收”** 模式：

```text
[产品经理 & 技术架构师] ──输出规范 MD──> [项目负责人分配任务]
         ▲                                      │
         │                                      ▼
   Code Review / 验收                   [Unity 开发 Agent]
   与下一阶段规划                        (按里程碑提交 PR)
         │                                      │
         └──────────── GitHub 仓库 ◀────────────┘
```

### 角色职责边界
1. **产品经理 & 技术架构师（本项目指导者）**
   * 负责产品规划、玩法拆解、技术预研、数值公式设计、里程碑拆解。
   * 负责定期审查 GitHub 代码（架构合规性、微信小游戏内存/包体红线、测试覆盖与代码质量），并输出迭代优化方案。
2. **Unity 开发 Agent（执行者）**
   * 严格按照 `docs/04_Roadmap_Agent任务拆解与验收标准.md` 中的当前里程碑 Ticket 进行开发。
   * **禁止擅自修改核心架构分层、禁止引入未批准的第三方重型插件、禁止将业务逻辑硬编码在 MonoBehaviour 中**。
   * 每次交付必须附带自测结果（EditMode 单元测试日志 + 变更清单）。

---

## 3. GitHub 仓库与提交规范（强约束）

* **官方代码库**：`https://github.com/leeguannan/STARBASE.git`
* **网页地址**：`https://github.com/leeguannan/STARBASE`
* **本机 macOS 推荐克隆路径**（纯英文、非 iCloud）：
  ```bash
  mkdir -p ~/Workspace && cd ~/Workspace
  git clone https://github.com/leeguannan/STARBASE.git
  ```

### 分支模型
* `main`：稳定主干，仅允许通过架构师验收的里程碑 PR 合并。
* `feat/m{N}-{task-name}`：开发分支（例：`feat/m0-t1-project-scaffold`、`feat/m1-t2-pipeline-sim`）。
* `fix/{issue-name}`：缺陷修复分支。

### Commit Message 规范（Conventional Commits）
* `feat(sim): implement 3-factory bottleneck pipeline state machine`
* `feat(flight): add manual ascent staging QTE controller`
* `perf(wechat): pool rocket exhaust particles and eliminate per-frame GC`
* `test(economy): add NUnit tests for offline earnings calculator`

### PR 必须包含的信息
1. 对应的里程碑任务编号（如 `M1-T2`）。
2. 修改的文件摘要与架构影响说明。
3. 单元测试通过截图/日志（核心仿真逻辑必须 100% 通过）。
4. 微信小游戏兼容性自查（是否引入同步 IO、新 Shader、大体积资源）。

---

## 4. 项目关键成功原则（North Star Principles）

1. **先通链路，再堆内容**：M0 阶段必须先跑通 `Unity -> 微信小游戏转换插件 -> 微信开发者工具/真机`，把包体和内存监控搭起来，杜绝后期无法出包。
2. **仿真与表现彻底解耦**：所有三厂产出、金钱计算、升级消耗、离线收益必须写在**纯 C# 类库（不引用 `UnityEngine`）**中，确保可测试、可复用、易调参。
3. **挂机保底，微操暴击**：手动试飞与精准回收是“主动爽点与加速杠杆”，不是“强制打卡负担”；纯挂机玩家也能顺畅推进，喜欢微操的玩家能获得 2x–5x 收益爆发与破纪录荣耀。
4. **硬核质感，轻量实现**：用极简低模 PBR + 精准的光影/尾焰/工业遥测 HUD 营造 SpaceX 级别的硬核商业航天氛围，严守微信小游戏移动端性能底线。
