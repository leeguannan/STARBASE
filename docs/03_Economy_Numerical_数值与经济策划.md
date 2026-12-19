# 03. 数值与经济策划文档（Economy & Numerical Design）

> **目标**：为 `Starbase.Simulation` 纯 C# 逻辑层提供可直接编码与单元测试的数学公式、平衡基线和 JSON 配置表 Schema。

---

## 1. 货币与资源体系

| 资源 ID | 名称 | 核心产出途径 | 核心消耗途径 | 数值类型 |
| :--- | :--- | :--- | :--- | :--- |
| `funds` | **现金（Funds / $）** | 火箭发射全程分阶段收益、回收返现、商业合同、离线收益 | 升级三厂设施、升级火箭常规部件、训练航天员 | `BigDouble` |
| `science` | **科研点（Science / RP）** | 首次突破高度里程碑、手动试飞/回收奖励（含 RUD 故障数据）、空间站驻留产出 | 解锁新火箭世代（Tier）、解锁载人认证科技、解锁筷子回收 | `double` |
| `reputation` | **航天声望（Reputation）** | 成功完成商业合同、载人发射成功、精准 S 级回收连胜 | 提升高端商业合同刷出概率、解锁新发射基地/声望转生倍率 | `double` |
| `credits` | **星际币（Hard Currency）** | 里程碑成就、每日任务、激励视频/后期内购 | 购买传奇航天员、永久研发加速、基地涂装（**严禁破坏核心免费体验**） | `long` |

---

## 2. 三厂流水线节拍与瓶颈数学模型

三厂的吞吐率统一以 **“枚/分钟（Rockets Per Minute, RPM）”** 衡量，便于 UI 直观展示当前瓶颈：

### 2.1 各厂核心公式
设某项升级当前等级为 $L$（从 1 开始）：

1. **建造厂（VAB）**：
   * 单槽建造时间：
     $$T_{build}(L) = \max\left(T_{build,min},\; \frac{T_{build,0}}{1 + 0.18 \cdot (L - 1)}\right)$$
   * 建造厂总产能（枚/分钟）：
     $$RPM_{VAB} = \frac{60 \cdot N_{bays}}{T_{build}(L)}$$
   * 精益品质倍率（提高所造火箭价值）：
     $$M_{quality}(L_q) = 1 + 0.15 \cdot (L_q - 1)$$

2. **发射厂（Launch Complex）**：
   * 单工位整备+发射周期：
     $$T_{launch}(L) = \max\left(T_{launch,min},\; \frac{T_{launch,0}}{1 + 0.16 \cdot (L - 1)}\right)$$
   * 发射厂总发射能力（枚/分钟）：
     $$RPM_{Pad} = \frac{60 \cdot N_{pads}}{T_{launch}(L)}$$
   * 发射载荷收益倍率：
     $$M_{payload}(L_p) = 1.22^{(L_p - 1)}$$

3. **回收厂（Recovery Facility，Tier ≥ 2 解锁）**：
   * 单着陆位回收+整备周期：
     $$T_{rec}(L) = \max\left(T_{rec,min},\; \frac{T_{rec,0}}{1 + 0.17 \cdot (L - 1)}\right)$$
   * 回收厂吞吐能力（枚/分钟）：
     $$RPM_{Rec} = \frac{60 \cdot N_{landingPads}}{T_{rec}(L)}$$
   * 回收复用返现比例（上限 0.90）：
     $$R_{reuse}(L_r) = \min\left(0.90,\; 0.30 + 0.03 \cdot (L_r - 1)\right)$$

### 2.2 瓶颈自动诊断算法（驱动 HUD 警告）
令实时有效发射率 $RPM_{eff} = \min(RPM_{VAB}, RPM_{Pad})$：
* 若 $RPM_{VAB} < 0.85 \cdot RPM_{Pad}$ → 标记 **`BOTTLENECK_VAB`**（建造厂产能不足，发射台等箭）。
* 若 $RPM_{Pad} < 0.85 \cdot RPM_{VAB}$ → 标记 **`BOTTLENECK_PAD`**（发射太慢，箭体排队积压）。
* 若已解锁回收且 $RPM_{Rec} < 0.85 \cdot RPM_{eff}$ → 标记 **`BOTTLENECK_RECOVERY`**（着陆坪过载，助推器复用损失）。
* 否则 → **`BALANCED`**（触发 **1.10x 协同运转效率奖励**，鼓励玩家均衡升级三厂！）。

---

## 3. 升级费用曲线与单次发射收益公式

### 3.1 通用升级费用公式
为了保证前期 3 分钟节奏爽快、中后期平滑过渡，采用标准大亨指数曲线：
$$Cost(L) = BaseCost \times GrowthRate^{(L - 1)}$$
* 速度类升级（建造/发射/回收速度）：`GrowthRate = 1.18`（单次涨幅温和，随时有事点）。
* 收益倍率类升级（载荷价值、复用返现、火箭部件）：`GrowthRate = 1.28`（收益跳变明显）。
* 槽位扩张类（新增装配位、第二发射塔、新回收坪）：固定配置表阶梯定价（大目标锚点）。

### 3.2 单次自动发射总收益（分阶段实时跳字）
单枚火箭发射的基准价值：
$$V_{launch} = BaseTierValue \times M_{rocket} \times M_{quality} \times M_{payload} \times M_{milestone} \times M_{crew} \times M_{boost}$$
其中：
* $BaseTierValue$：火箭世代基础价值（Tier1: `100`，Tier2: `1,200`，Tier3: `18,000`，Tier4: `350,000`，Tier5: `8,000,000`）。
* $M_{rocket}$：火箭五大模块综合等级加成。
* $M_{milestone}$：所有已突破高度里程碑的永久乘数累积。
* $M_{crew}$：载人任务加成（未载人 `1.0`，载人成功 `1.8 ~ 3.5`）。
* $M_{boost}$：协同平衡奖励 (`1.1`) × 广告超频 (`2.0`) 等临时乘数。

**发射升空过程中的分阶段发钱拆分（共 5 跳，强化实时赚钱爽感）**：
1. 点火离架（T+2s）：`10%`
2. 突破音障（T+4s）：`15%`
3. 穿过 Max-Q（T+6s）：`20%`
4. 级间分离（T+8s）：`25%`
5. 载荷入轨（T+10s）：`30%`

**自动回收额外返现（着陆整备完成时发放）**：
$$V_{recovery} = V_{launch} \times R_{reuse} \times P_{success}$$
* 成功回收发放全额 $V_{recovery}$；若自动回收偶发故障（受航电可靠性控制），则发放 `25%` 残骸残值 + 少量 `science`。

---

## 4. 火箭性能、高度与可靠性公式

### 4.1 理论最大高度（km）
$$H_{max} = H_{tierBase} \times (1 + 0.25 \cdot L_{engine}) \times (1 + 0.20 \cdot L_{tank}) \times (1 + 0.10 \cdot L_{aero})$$
* **自动发射高度**：$H_{auto} = H_{max} \times 0.80$（自动飞行稳健但保守）。
* **手动试飞冲高高度**：
  $$H_{manual} = H_{max} \times (0.85 + 0.15 \cdot S_{launch} + 0.20 \cdot S_{maxQ} + 0.30 \cdot S_{staging})$$
  * 其中 $S_{launch}, S_{maxQ}, S_{staging} \in [0, 1]$ 为三个微操环节的操作评分。
  * **设计意图**：全完美操作可达理论值的 **1.50 倍**，允许玩家通过技术操作“越级冲破”下一个高度里程碑，带来极强成就感！

### 4.2 火箭综合可靠性与载人安全门控
$$Reliability = \min\left(0.995,\; BaseRel_{tier} + 0.015 \cdot L_{avionics} + 0.01 \cdot L_{aero} + 0.01 \cdot L_{padSafety}\right)$$
* **载人发射硬门槛**：`Reliability >= 0.85` 且 已装配 `CrewPod` + `EscapeTower`。
* 若载人发射触发极小概率故障，强制触发逃逸塔动画（航天员 100% 安全撤离），避免负面舆情与挫败。

---

## 5. 两大微操收益平衡设计

| 微操模式 | 冷却/触发条件 | 评级标准 | 奖励设计 |
| :--- | :--- | :--- | :--- |
| **手动试飞冲高** | 随时可发起挑战（或每 3 分钟免费充能 1 次突破奖） | 按操作评分 + 是否打破历史高度 | 现金 `2.0x ~ 3.5x V_launch` + 科研点；打破里程碑额外给**永久收益倍率** |
| **精准回收微操** | 每累计自动发射 5 次充满 1 格【手动接箭】能量（最多存 3 格） | **S 级**：偏心 `< 1.5m` 且速度 `< 3m/s`<br>**A 级**：偏心 `< 4m` 且速度 `< 7m/s`<br>**RUD 爆炸**：超速或坠海 | **S 级**：`4.0x V_recovery` + 15 RP + 连胜 Combo<br>**A 级**：`2.2x V_recovery` + 6 RP<br>**RUD**：`0.5x V_recovery` 保底 + **20 RP（故障遥测补偿）** |

---

## 6. 离线收益算法（O(1) 解析近似，严禁循环模拟）

为了避免玩家离线 8 小时上线时卡顿，采用 **O(1) 解析公式**直接结算：
1. 有效离线时长：$t_{offline} = \min(\text{Now} - \text{LastSaveTime},\; T_{maxOffline})$（默认 $T_{maxOffline} = 8\text{ 小时} = 28800\text{ 秒}$）。
2. 每秒综合期望收益：
   $$E_{perSec} = \frac{RPM_{eff}}{60} \times \left(V_{launch} + \min\left(1, \frac{RPM_{Rec}}{RPM_{eff}}\right) \times V_{recovery}\right)$$
3. 离线总收益（离线效率系数默认 `0.60`，激励视频可翻倍至 `1.20`）：
   $$OfflineFunds = E_{perSec} \times t_{offline} \times 0.60$$

---

## 7. 核心配置文件 JSON Schema 示例（供开发 Agent 直接建表）

### 7.1 `rockets.json`（火箭世代定义）
```json
{
  "tiers": [
    {
      "id": "tier_1_sounding",
      "name": "探空者 Mk-I",
      "unlockMilestoneId": "ms_start",
      "unlockScienceCost": 0,
      "baseValue": 100,
      "baseAltitudeKm": 35,
      "baseReliability": 0.72,
      "supportsRecovery": false,
      "supportsCrew": false,
      "defaultBuildTimeSec": 8.0,
      "defaultLaunchTimeSec": 10.0
    },
    {
      "id": "tier_2_falcon",
      "name": "猎隼 IX",
      "unlockMilestoneId": "ms_karman",
      "unlockScienceCost": 50,
      "baseValue": 1200,
      "baseAltitudeKm": 160,
      "baseReliability": 0.78,
      "supportsRecovery": true,
      "supportsCrew": true,
      "defaultBuildTimeSec": 12.0,
      "defaultLaunchTimeSec": 12.0
    }
  ]
}
```

### 7.2 `milestones.json`（高度里程碑）
```json
{
  "milestones": [
    {
      "id": "ms_stratosphere",
      "name": "平流层突破",
      "targetAltitudeKm": 50,
      "permanentIncomeMultiplier": 1.5,
      "scienceReward": 30,
      "unlockFeature": "MANUAL_FLIGHT_REWARD_BOOST"
    },
    {
      "id": "ms_karman",
      "name": "卡门线",
      "targetAltitudeKm": 100,
      "permanentIncomeMultiplier": 2.0,
      "scienceReward": 80,
      "unlockFeature": "RECOVERY_FACILITY"
    },
    {
      "id": "ms_leo",
      "name": "近地轨道 LEO",
      "targetAltitudeKm": 400,
      "permanentIncomeMultiplier": 2.5,
      "scienceReward": 200,
      "unlockFeature": "CREWED_PROGRAM_AND_CONTRACTS"
    }
  ]
}
```
