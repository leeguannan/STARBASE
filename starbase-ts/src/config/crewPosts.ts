/**
 * R4 控制中心升级 —— 6 大核心岗位槽位 / 船员专精方向 / 图鉴档位 配置。
 *
 * 设计约束：
 * 1. 本文件是纯配置 + 原创常数，不引用 `GameState`，便于纯函数测试；
 * 2. 12 个 `effectKey`（见 `src/config/crew.ts` 的 `CREW`）被 **完整且互斥** 地分配到 6 个岗位，
 *    每个岗位至少承接 1 个 effectKey；
 * 3. 旧 9 槽（`CrewSlot`：factory/transport/vab/cryo/asds/pad1/pad2_deep/station/launch）
 *    在 R4 被收敛为这里的 6 个核心岗位，旧 `CrewSlot` 仍留在 `src/core/types.ts` 供旧逻辑使用，
 *    新旧两套并行，由 `src/core/crewCore.ts` 提供纯函数桥接。
 */

/* ------------------------------------------------------------------ *
 * 一、6 大核心岗位槽位
 * ------------------------------------------------------------------ */

export type CrewPostId = 'speed' | 'settle' | 'manufacture' | 'countdown' | 'recovery' | 'cargo';

export interface CrewPostDef {
  id: CrewPostId;
  /** 中文名 */
  name: string;
  /** 英文代号 */
  en: string;
  /** 岗位说明（≤22 字） */
  desc: string;
  /** 图标语义 key（UI 侧映射到真实图标名） */
  icon: string;
  /** 该岗位承接的 effectKey 集合 */
  effectKeys: string[];
  /** 解锁条件说明（中文短句） */
  unlockHint: string;
}

/**
 * 6 个核心岗位。`effectKeys` 覆盖 crew.ts 中全部 12 个 effectKey，无遗漏、无重复归属：
 *
 *  speed        ← prepRate, loadRate
 *   - prepRate（整体整备速率）：整备是每次发射任务的公共前置节拍，压短它等于缩短全局回合耗时。
 *   - loadRate（加注流速）：推进剂加注占据发射台占用时间，属于典型"时间型"效果。
 *  settle       ← allRevenue, contractReward, scienceGain
 *   - allRevenue（全港发射收益）：结算时刻直接落袋的总收入。
 *   - contractReward（合同报酬）：任务结算的现金项。
 *   - scienceGain（科研产出）：轨道科研在结算周期结算的产出项，与现金同属"结算面"。
 *  manufacture  ← factoryRate, vabRate, cryoRate
 *   - factoryRate（部件产出）：航材工厂的部件/秒产出速率。
 *   - vabRate（总装效率）：VAB 总装环节的部件/秒产出速率。
 *   - cryoRate（制取与加注速率）：低温农场液氧甲烷的制取速率，同属"生产速率"口径。
 *  countdown    ← challengeReward
 *   - challengeReward（挑战模式奖励）：挑战模式是限时任务（卡倒计时窗口完成），
 *     奖励与倒计时管理能力绑定，故归入倒计时岗而非结算岗。
 *  recovery     ← reliability, reuseDiscount
 *   - reliability（综合可靠性）：返场成功率的容错指标。
 *   - reuseDiscount（复用折价）：回收后助推器复用折价，属回收链条的下游收益。
 *  cargo        ← transportRate
 *   - transportRate（转运速率）：重载磁轨把部件与燃料从产地送到工位/发射台，是货运吞吐的唯一口径。
 */
export const CREW_POSTS: CrewPostDef[] = [
  {
    id: 'speed',
    name: '全局速度',
    en: 'GLOBAL SPEED',
    desc: '压缩整备与加注节拍，全流程跑得更快',
    icon: 'speed',
    effectKeys: ['prepRate', 'loadRate'],
    unlockHint: '需 1 号发射坪建成',
  },
  {
    id: 'settle',
    name: '结算收益',
    en: 'SETTLEMENT',
    desc: '提升发射报酬与科研产出，结算更丰厚',
    icon: 'coin',
    effectKeys: ['allRevenue', 'contractReward', 'scienceGain'],
    unlockHint: '需轨道空间站核心舱建成',
  },
  {
    id: 'manufacture',
    name: '制造速度',
    en: 'MANUFACTURING',
    desc: '加快部件、总装与低温制取产出',
    icon: 'factory',
    effectKeys: ['factoryRate', 'vabRate', 'cryoRate'],
    unlockHint: '需航材工厂与总装厂房建成',
  },
  {
    id: 'countdown',
    name: '倒计时',
    en: 'COUNTDOWN',
    desc: '掌控限时挑战窗口，拿满挑战奖励',
    icon: 'timer',
    effectKeys: ['challengeReward'],
    unlockHint: '需 2 号重型工位建成',
  },
  {
    id: 'recovery',
    name: '回收',
    en: 'RECOVERY',
    desc: '提升可靠性与复用折价，返场更稳',
    icon: 'recovery',
    effectKeys: ['reliability', 'reuseDiscount'],
    unlockHint: '需海上回收平台建成',
  },
  {
    id: 'cargo',
    name: '货运',
    en: 'LOGISTICS',
    desc: '调度重载转运，保障燃料与部件供应',
    icon: 'cargo',
    effectKeys: ['transportRate'],
    unlockHint: '需重载转运与低温农场建成',
  },
];

/** 岗位 id 顺序即 UI 展示顺序，也是自动上岗的同岗竞争裁决顺序（先到先得）。 */
export const CREW_POST_IDS: CrewPostId[] = CREW_POSTS.map((p) => p.id);

const UNKNOWN_POST_DEF: CrewPostDef = {
  id: 'speed',
  name: '未知岗位',
  en: 'UNKNOWN',
  desc: '未定义岗位',
  icon: 'unknown',
  effectKeys: [],
  unlockHint: '无解锁条件',
};

/** 安全取岗位定义：未知 id 返回空效果的兜底定义，不抛异常。 */
export function crewPostDef(id: CrewPostId): CrewPostDef {
  const found = CREW_POSTS.find((p) => p.id === id);
  return found ?? UNKNOWN_POST_DEF;
}

/**
 * effectKey → 岗位 的唯一映射（12 个 effectKey 与 6 个岗位一一归属，无重叠）。
 * 老存档迁移（`assignedSlot` → `post`）与自动上岗都依赖它。
 */
export function postForEffectKey(effectKey: string): CrewPostId | null {
  for (const p of CREW_POSTS) if (p.effectKeys.includes(effectKey)) return p.id;
  return null;
}

/* ------------------------------------------------------------------ *
 * 二、船员专精方向
 * ------------------------------------------------------------------ */

export type CrewSpecialtyId = 'precision' | 'throughput' | 'safety' | 'resilience';

export interface CrewSpecialtyDef {
  id: CrewSpecialtyId;
  name: string;
  desc: string;
  /** 基础每级收益加成 */
  baseGain: number;
  /** 收益递减指数（越大越快收敛） */
  decayExp: number;
  /** 等级上限 */
  maxLevel: number;
  /* --- 以下为可选扩展字段：培养成本曲线参数（UI 侧不必引用） --- */
  /** 培养现金成本基数（第 1 级） */
  baseCash?: number;
  /** 培养现金成本每级增长率（>1 保证成本严格递增） */
  cashGrowth?: number;
  /** 培养培训点基础消耗（第 1 级） */
  basePoints?: number;
  /** 培养培训点每级增量（≥1 保证培训点严格递增） */
  pointStep?: number;
}

/**
 * 专精收益模型：第 n 级增量 = baseGain / n^decayExp，收益递减且增量序列单调不增。
 * `decayExp > 1` 保证无穷级数收敛（增量总和 = baseGain * ζ(decayExp) 为有限值），
 * 再叠加 `maxLevel` 硬上限，形成"无无限刷点"的双重保险。
 */
export const CREW_SPECIALTIES: CrewSpecialtyDef[] = [
  {
    id: 'precision',
    name: '精密作业',
    desc: '在关键工序上压低误差，专精加成更精细',
    baseGain: 0.02,
    decayExp: 1.2,
    maxLevel: 12,
    baseCash: 600,
    cashGrowth: 1.28,
    basePoints: 2,
    pointStep: 1,
  },
  {
    id: 'throughput',
    name: '产能吞吐',
    desc: '追求单位时间产出，前期收益最高',
    baseGain: 0.03,
    decayExp: 1.5,
    maxLevel: 10,
    baseCash: 800,
    cashGrowth: 1.32,
    basePoints: 3,
    pointStep: 1,
  },
  {
    id: 'safety',
    name: '安全冗余',
    desc: '冗余检查与容错冗余，等级上限最高',
    baseGain: 0.012,
    decayExp: 1.1,
    maxLevel: 14,
    baseCash: 500,
    cashGrowth: 1.26,
    basePoints: 2,
    pointStep: 1,
  },
  {
    id: 'resilience',
    name: '抗扰韧性',
    desc: '抗扰动与抗中断能力，收益收敛较快',
    baseGain: 0.016,
    decayExp: 1.4,
    maxLevel: 12,
    baseCash: 700,
    cashGrowth: 1.3,
    basePoints: 2,
    pointStep: 1,
  },
];

const UNKNOWN_SPECIALTY_DEF: CrewSpecialtyDef = {
  id: 'precision',
  name: '未知专精',
  desc: '未定义专精方向',
  baseGain: 0,
  decayExp: 1,
  maxLevel: 0,
  baseCash: 0,
  cashGrowth: 1,
  basePoints: 0,
  pointStep: 0,
};

/** 安全取专精定义：未知 id 返回零收益、零等级的兜底定义，不抛异常。 */
export function crewSpecialtyDef(id: CrewSpecialtyId): CrewSpecialtyDef {
  const found = CREW_SPECIALTIES.find((s) => s.id === id);
  return found ?? UNKNOWN_SPECIALTY_DEF;
}

/* ------------------------------------------------------------------ *
 * 三、无无限刷点硬约束 & 图鉴档位 & 岗位基础加成
 * ------------------------------------------------------------------ */

/**
 * 单日培训点发放上限（"无无限刷点"的第一重硬约束）。
 *
 * 对接接口：轮换系统 `src/config/rotation.ts` 导出的 `ROTATION_TRAINING_POINTS_PER_DAY`
 * —— 每日轮换签到发放的培训点不得超过本上限。上层发放逻辑应取
 * `Math.min(ROTATION_TRAINING_POINTS_PER_DAY, CREW_TRAINING_POINTS_DAILY_CAP)`，
 * 本常量是该链路的**硬性天花板**（rotation.ts 若不存在则退化为"仅本上限"）。
 *
 * 第二重硬约束是专精等级上限（CREW_SPECIALTIES[].maxLevel），
 * 第三重是收益递减（decayExp > 1 ⇒ 增量总和收敛），三者共同保证无法无限刷点。
 */
export const CREW_TRAINING_POINTS_DAILY_CAP = 6;

/** 专精 id 顺序（UI 展示与校验用）。 */
export const CREW_SPECIALTY_IDS: CrewSpecialtyId[] = CREW_SPECIALTIES.map((s) => s.id);

/**
 * 图鉴收集档位：集齐 N 名船员给一档**永久**全局收益加成，倍率按档**加法叠加**。
 *
 * 永久语义（跨周目保留）：图鉴进度不属于本局进度，重开周目后加成依然生效，
 * 因此需要持久化到跨局存储（见 `src/core/crewCore.ts` 中的 `CREW_CODEX_PERSIST_FIELDS`）。
 */
export const CREW_CODEX_TIERS: Array<{ count: number; mult: number; label: string }> = [
  // R4 正式经济校准：图鉴是「永久小额全局加成」，四档加法叠加合计 +10%（12 名全员），
  // 不替代主线营收来源 —— 否则招募完成后 1.5× 的乘数会把主线节奏压到日历一半以内。
  { count: 3, mult: 0.005, label: '初识星港' },
  { count: 6, mult: 0.01, label: '默契班组' },
  { count: 9, mult: 0.015, label: '编制齐整' },
  { count: 12, mult: 0.02, label: '全员星图' },
];

/** 岗位专属基础加成（自动上岗后额外小幅加成，原创数值）。 */
export const CREW_POST_BASE_BONUS = 0.05;
