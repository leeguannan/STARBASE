/**
 * R4 控制中心升级 —— 岗位分配 / 船员专精培养 / 图鉴加成 的纯逻辑层（零 UI）。
 *
 * 设计约束（与父代理约定）：
 * 1. 不 import `GameState`，不读写 `state.crew` 的任何新字段；
 *    所有函数都是「纯函数 + 显式入参」，便于后续在 `types.ts` / `GameSimulation.ts` 里接线；
 * 2. 只 import `src/config/crew.ts`（只读）拿到 `baseBonus` / `effectKey`；
 * 3. 对非法输入（空数组、负等级、未知 id、NaN）一律返回安全默认值，不抛异常。
 */

import { CREW } from '../config/crew';
import {
  CREW_CODEX_TIERS,
  CREW_POST_BASE_BONUS,
  CREW_POST_IDS,
  crewPostDef,
  crewSpecialtyDef,
  type CrewPostId,
  type CrewSpecialtyDef,
  type CrewSpecialtyId,
} from '../config/crewPosts';

/* ------------------------------------------------------------------ *
 * 基础工具
 * ------------------------------------------------------------------ */

function safeInt(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function clampInt(value: unknown, min: number, max: number, fallback = min): number {
  const n = safeInt(value, fallback);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/* ------------------------------------------------------------------ *
 * 一、岗位解锁谓词
 * ------------------------------------------------------------------ */

export interface PostUnlockFlags {
  factoryBuilt: boolean;
  pad1Built: boolean;
  pad2Built: boolean;
  asdsBuilt: boolean;
  vabBuilt: boolean;
  cryoBuilt: boolean;
  transportBuilt: boolean;
  stationCoreBuilt: boolean;
}

const NO_FLAGS: PostUnlockFlags = {
  factoryBuilt: false,
  pad1Built: false,
  pad2Built: false,
  asdsBuilt: false,
  vabBuilt: false,
  cryoBuilt: false,
  transportBuilt: false,
  stationCoreBuilt: false,
};

/**
 * 岗位解锁判定（纯布尔谓词，参数为最小必要的设施建成集合）。
 *
 * 解锁阶梯（每一步都是"该岗位所依赖的产业环节已经在线"）：
 *  - speed       : pad1Built            —— 1 号发射坪是发射节拍的最早载体；
 *  - settle      : stationCoreBuilt     —— 轨道站核心舱是结算（含科研结算）的载体；
 *  - manufacture : factoryBuilt && vabBuilt —— 航材工厂 + 总装厂房同时在线才有"制造速度"；
 *  - countdown   : pad2Built            —— 2 号重型工位承载重型/限时挑战任务；
 *  - recovery    : asdsBuilt            —— 海上回收平台是回收作业的物理前提；
 *  - cargo       : transportBuilt && cryoBuilt —— 转运系统 + 低温农场构成推进剂与部件的货运链路。
 */
export function postUnlocked(post: CrewPostId, flags: PostUnlockFlags): boolean {
  const f = flags ?? NO_FLAGS;
  switch (post) {
    case 'speed':
      return !!f.pad1Built;
    case 'settle':
      return !!f.stationCoreBuilt;
    case 'manufacture':
      return !!f.factoryBuilt && !!f.vabBuilt;
    case 'countdown':
      return !!f.pad2Built;
    case 'recovery':
      return !!f.asdsBuilt;
    case 'cargo':
      return !!f.transportBuilt && !!f.cryoBuilt;
    default:
      return false;
  }
}

/** 该岗位承接的 effectKey 集合（返回副本，调用方不可污染配置）。 */
export function postEffectKeys(post: CrewPostId): string[] {
  return [...crewPostDef(post).effectKeys];
}

/* ------------------------------------------------------------------ *
 * 二、自动上岗
 * ------------------------------------------------------------------ */

export interface CrewCandidate {
  id: string;
  recruited: boolean;
  level: number;
  /** 该船员的 effectKey（来自 src/config/crew.ts 的 CREW） */
  effectKey: string;
}

export interface AutoAssignResult {
  /** post -> crewId（null = 空缺） */
  assignments: Record<CrewPostId, string | null>;
  /** 已招募但未被分配的船员 id（按字典序） */
  pending: string[];
}

function emptyAssignments(): Record<CrewPostId, string | null> {
  return {
    speed: null,
    settle: null,
    manufacture: null,
    countdown: null,
    recovery: null,
    cargo: null,
  };
}

/**
 * 自动上岗：把已招募船员分配到 6 个核心岗位。
 *
 * 规则（确定性、可复现）：
 *  1. 只有 `recruited === true` 的船员参与分配；未招募者绝不会被分配；
 *  2. 只看**已解锁**岗位（`postUnlocked`），锁定岗位一律留空；
 *  3. 上岗必须**专长对口**：船员的 `effectKey` 命中该岗位的 `effectKeys`；
 *     不对口者不占坑，落入 `pending`（待岗）；
 *  4. 同岗多人竞争时：船员 `level` 高者优先；等级相同按船员 `id` 字典序升序（稳定裁决）；
 *  5. 岗位按 `CREW_POST_IDS` 顺序处理，一名船员若命中多个岗位，取顺序靠前者
 *     （本项目 12 个 effectKey 与 6 岗位一一归属，该分支仅为数据扩展留口子）；
 *  6. 一个岗位最多 1 人，一名船员最多 1 个岗位；其余已招募船员进入 `pending`（字典序）。
 */
export function autoAssignPosts(candidates: CrewCandidate[], flags: PostUnlockFlags): AutoAssignResult {
  const assignments = emptyAssignments();
  const list = Array.isArray(candidates) ? candidates.filter((c) => !!c && !!c.recruited) : [];
  const used = new Set<string>();

  for (const post of CREW_POST_IDS) {
    if (!postUnlocked(post, flags)) continue;
    const keys = postEffectKeys(post);
    let best: CrewCandidate | null = null;
    for (const c of list) {
      if (!c || used.has(c.id)) continue;
      if (!keys.includes(c.effectKey)) continue;
      if (!best) {
        best = c;
        continue;
      }
      const lv = safeInt(c.level);
      const blv = safeInt(best.level);
      if (lv > blv) {
        best = c;
      } else if (lv === blv && String(c.id) < String(best.id)) {
        best = c;
      }
    }
    if (best) {
      assignments[post] = best.id;
      used.add(best.id);
    }
  }

  const pending: string[] = [];
  for (const c of list) {
    if (!c) continue;
    if (!used.has(c.id)) pending.push(String(c.id));
  }
  pending.sort();
  return { assignments, pending };
}

/**
 * 船员在某岗位的实际加成：
 * `基础等级加成(def.baseBonus × level) × 岗位匹配(0/1) × 岗位基础加成(1 + CREW_POST_BASE_BONUS)`
 * 岗位不匹配时直接返回 0（不对口的船员在该岗位不产生任何效果）。
 */
export function crewPostBonus(candidate: CrewCandidate, post: CrewPostId): number {
  if (!candidate || !candidate.recruited) return 0;
  const def = CREW[candidate.id];
  if (!def) return 0;
  const level = Math.max(0, safeInt(candidate.level));
  const keys = postEffectKeys(post);
  if (!keys.includes(candidate.effectKey)) return 0;
  const base = def.baseBonus * level;
  return base * (1 + CREW_POST_BASE_BONUS);
}

/* ------------------------------------------------------------------ *
 * 三、船员专精培养
 * ------------------------------------------------------------------ */

export interface SpecialtyProgress {
  specialty: CrewSpecialtyId;
  level: number;
  /** 当前累计加成 */
  gain: number;
  /** 下一级需要：现金 + 培训点 */
  nextCash: number;
  nextPoints: number;
  /** 是否已满级 */
  maxed: boolean;
}

const SPECIALTY_DEFAULT_COST = { baseCash: 0, cashGrowth: 1, basePoints: 0, pointStep: 0 };

function costParams(def: CrewSpecialtyDef): {
  baseCash: number;
  cashGrowth: number;
  basePoints: number;
  pointStep: number;
} {
  return {
    baseCash: typeof def.baseCash === 'number' && Number.isFinite(def.baseCash) ? def.baseCash : SPECIALTY_DEFAULT_COST.baseCash,
    cashGrowth:
      typeof def.cashGrowth === 'number' && Number.isFinite(def.cashGrowth) && def.cashGrowth > 1
        ? def.cashGrowth
        : SPECIALTY_DEFAULT_COST.cashGrowth,
    basePoints:
      typeof def.basePoints === 'number' && Number.isFinite(def.basePoints) ? def.basePoints : SPECIALTY_DEFAULT_COST.basePoints,
    pointStep:
      typeof def.pointStep === 'number' && Number.isFinite(def.pointStep) && def.pointStep >= 1
        ? def.pointStep
        : SPECIALTY_DEFAULT_COST.pointStep,
  };
}

/**
 * 第 n 级专精的**收益增量** = `baseGain / n^decayExp`。
 * n 越大增量越小（`decayExp > 0` ⇒ 单调递减），且 `decayExp > 1` ⇒ 无穷级数收敛。
 */
export function specialtyLevelGain(def: CrewSpecialtyDef, level: number): number {
  const lv = clampInt(level, 0, def.maxLevel, 0);
  if (lv <= 0) return 0;
  const baseGain = Number.isFinite(def.baseGain) ? def.baseGain : 0;
  const exp = Number.isFinite(def.decayExp) && def.decayExp > 0 ? def.decayExp : 1;
  let sum = 0;
  for (let n = 1; n <= lv; n++) sum += baseGain / Math.pow(n, exp);
  return sum;
}

/**
 * 培养成本（不含上限校验）：由 level 升到 level+1 所需的现金与培训点。
 * - 现金：`ceil(baseCash × cashGrowth^level)`，`cashGrowth > 1` ⇒ 严格递增；
 * - 培训点：`basePoints + pointStep × level`，`pointStep ≥ 1` ⇒ 严格递增；
 * - 满级（level ≥ maxLevel）返回 `{ cash: 0, points: 0 }`。
 */
export function specialtyUpgradeCost(specialty: CrewSpecialtyId, level: number): { cash: number; points: number } {
  const def = crewSpecialtyDef(specialty);
  const lv = clampInt(level, 0, def.maxLevel, 0);
  if (lv >= def.maxLevel) return { cash: 0, points: 0 };
  const { baseCash, cashGrowth, basePoints, pointStep } = costParams(def);
  const cash = Math.ceil(baseCash * Math.pow(cashGrowth, lv));
  const points = basePoints + pointStep * lv;
  return { cash: Math.max(0, cash), points: Math.max(0, points) };
}

/** 从 0 级培养到满级的总消耗（用于证明"必须跨日积累培训点"）。 */
export function specialtyTotalCost(specialty: CrewSpecialtyId): { cash: number; points: number } {
  const def = crewSpecialtyDef(specialty);
  let cash = 0;
  let points = 0;
  for (let lv = 0; lv < def.maxLevel; lv++) {
    const c = specialtyUpgradeCost(specialty, lv);
    cash += c.cash;
    points += c.points;
  }
  return { cash, points };
}

/** 专精进度快照：累计加成、下一级成本、是否满级。 */
export function specialtyProgress(specialty: CrewSpecialtyId, level: number): SpecialtyProgress {
  const def = crewSpecialtyDef(specialty);
  const lv = clampInt(level, 0, def.maxLevel, 0);
  const maxed = lv >= def.maxLevel;
  const gain = specialtyLevelGain(def, lv);
  const cost = specialtyUpgradeCost(specialty, lv);
  return {
    specialty: def.id,
    level: lv,
    gain,
    nextCash: maxed ? 0 : cost.cash,
    nextPoints: maxed ? 0 : cost.points,
    maxed,
  };
}

/**
 * 培训点是否足够。
 * 注意：调用方必须自行保证"当日发放量 ≤ CREW_TRAINING_POINTS_DAILY_CAP"，
 * 本函数只判断当前余额是否覆盖本次培养成本。
 */
export function canTrainSpecialty(p: SpecialtyProgress, cash: number, points: number): boolean {
  if (!p || typeof p !== 'object') return false;
  if (p.maxed) return false;
  const c = safeInt(cash, 0);
  const pt = safeInt(points, 0);
  if (c < 0 || pt < 0) return false;
  return c >= p.nextCash && pt >= p.nextPoints;
}

/* ------------------------------------------------------------------ *
 * 四、图鉴收集 → 永久全局加成
 * ------------------------------------------------------------------ */

/**
 * 图鉴档位查询。
 * - `tier`：已达成的档位序号（0 = 无加成）；
 * - `mult`：各档倍率**加法叠加**后的总倍率（未满 3 名为 0）；
 * - `next`：下一档所需收集数（已满 12 名为 null，封顶不再增长）。
 */
export function codexTier(collected: number): { tier: number; next: number | null; mult: number } {
  const maxCount = CREW_CODEX_TIERS.length ? CREW_CODEX_TIERS[CREW_CODEX_TIERS.length - 1].count : 0;
  const n = clampInt(collected, 0, maxCount, 0);
  let tier = 0;
  let mult = 0;
  let next: number | null = null;
  for (const t of CREW_CODEX_TIERS) {
    if (n >= t.count) {
      tier += 1;
      mult += t.mult;
    } else {
      next = t.count;
      break;
    }
  }
  return { tier, next, mult };
}

/** 图鉴当前提供的永久全局收益倍率（与 `codexTier(...).mult` 一致）。 */
export function codexBonus(collected: number): number {
  return codexTier(collected).mult;
}

/**
 * 跨周目保留所需的最小状态字段建议（供 `types.ts` / `GameSimulation.ts` 接线，本文件不修改 types.ts）：
 *
 *  - `flags.crewCodex: number`
 *      语义：已入图鉴的船员数量（0..12）。图鉴进度**不属于本局进度**，
 *      跨周目（重开）保留；`codexBonus(flags.crewCodex)` 即为永久全局加成。
 *  - `flags.crewCodexMult: number`（可选）
 *      语义：已锁定的永久倍率快照（= `codexBonus(crewCodex)`）。
 *      便于版本升级后直接读取、避免重算；不写也能由 `crewCodex` 推导。
 *
 * 语义强调：图鉴加成是**永久**的，跨周目保留，不随单局重置而清零。
 */
export const CREW_CODEX_PERSIST_FIELDS = {
  /** 已收集（入图鉴）船员数，跨周目保留 */
  collected: 'flags.crewCodex',
  /** 已锁定的永久倍率快照（可选），跨周目保留 */
  mult: 'flags.crewCodexMult',
} as const;
