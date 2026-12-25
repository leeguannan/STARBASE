/**
 * R4 · 常驻轮换引擎（纯逻辑层，零 UI、零联网）。
 *
 * 关键性质
 * - **幂等**：所有发奖都挂在 `lastProcessedDay`（每日奖励）/ `lastSignInDay`（签到）/
 *   `cumulativeClaimed`（累计档位）三个单调量上，重复调用不会二次发奖。
 * - **抗时钟回拨**：`rotationDayIndex(nowMs) <= state.lastProcessedDay` 时一律拒绝补算、
 *   拒绝签到，且状态不回退。
 * - **确定性**：对手曲线完全由 `seed` 的哈希派生（禁止 `Math.random`），
 *   "同 seed + 同经过秒数 → 同对手现金"。
 */
import {
  ROTATION_CUMULATIVE_DAYS,
  ROTATION_CUMULATIVE_REWARDS,
  ROTATION_GRACE_DAYS,
  ROTATION_RACE_DURATION_SEC,
  ROTATION_RACE_REWARD,
  ROTATION_SIGNIN_CYCLE_DAYS,
  ROTATION_SIGNIN_REWARDS,
  ROTATION_TRAINING_POINTS_PER_DAY,
  ROTATION_WEEKLY_BOOST_INCOME_MULT,
  ROTATION_WEEKLY_BOOST_SPEED_MULT,
  dailyWeatherId,
  dailyWeatherLabel,
  normalizeRotationState,
  rotationDayIndex,
  rotationHash32,
  rotationRandom01,
  weeklyBoostActive,
  type RotationReward,
  type RotationState,
} from '../config/rotation';

/** 今日签到状态（纯查询，不改状态）。 */
export interface SignInStatus {
  canClaim: boolean;
  /** 当前签到循环位（0..6）。 */
  cycleDay: number;
  /** 当前连续天数。 */
  streak: number;
  /** 累计签到总天数。 */
  totalDays: number;
  /** 今日可得奖励。 */
  reward: RotationReward;
  /** 28 天累计进度（0..28）。 */
  cumulativeProgress: number;
  /** 下一个累计档位奖励（无则 null）。 */
  nextCumulative: RotationReward | null;
  /** 下一个累计档位需要的累计天数。 */
  nextCumulativeDays: number;
  /** 是否处于宽限补签状态（昨天未签、但前天签过 → 今天可补）。 */
  inGrace: boolean;
  /** 今日天气。 */
  weatherId: string;
  weatherLabel: string;
  /** 本周增益窗口是否生效。 */
  boostActive: boolean;
}

/** 离线补算结果。 */
export interface RotationCatchUp {
  state: RotationState;
  /** 补算的签到天数（仅计入已声明的每日奖励，不含累计档位奖励）。 */
  claimedDays: number;
  /** 补算获得的奖励合计（不含累计档位奖励）。 */
  rewards: RotationReward;
  /** 是否拒绝补算（时钟回拨 / 已处理至当日）。 */
  rejected: boolean;
  reason?: string;
  /** 是否确为系统时钟回拨（严格早于已处理进度）。 */
  clockRollback?: boolean;
  /** 是否只是"已处理至当日、无待补算"。 */
  upToDate?: boolean;
  /** 补算期间触发的累计档位奖励合计。 */
  cumulativeRewards?: RotationReward;
  /** 补算期间触发的累计档位（1..4）。 */
  cumulativeTiers?: number[];
}

/** 竞速状态查询结果。 */
export interface RaceStatus {
  running: boolean;
  /** 剩余秒数。 */
  remainingSec: number;
  /** 结束时间戳。 */
  endAt: number;
  /** 玩家当前现金（由调用方传入）。 */
  playerCash: number;
  /** 对手当前现金。 */
  opponentCash: number;
  /** 玩家相对对手的差额。 */
  delta: number;
  /** 结算结果。 */
  result: 'none' | 'win' | 'lose';
  /** 结束时的奖励（胜利才有）。 */
  reward: RotationReward | null;
}

/** 签到结果。 */
export interface SignInResult {
  ok: boolean;
  reason?: string;
  state: RotationState;
  reward?: RotationReward;
  cumulativeReward?: RotationReward;
}

/** 开始竞速结果。 */
export interface RaceStartResult {
  ok: boolean;
  reason?: string;
  state: RotationState;
}

/** 竞速结算结果。 */
export interface RaceSettleResult {
  ok: boolean;
  reason?: string;
  state: RotationState;
  result?: 'win' | 'lose';
  reward?: RotationReward;
}

/** R4：轮换总览（控制中心 / 星球页入口用）。 */
export interface RotationStatusView {
  signIn: SignInStatus;
  race: RaceStatus;
  dayIndex: number;
  weatherId: string;
  weatherLabel: string;
  boostWindowActive: boolean;
  boostActive: boolean;
  boostUntil: number;
  incomeMult: number;
  speedMult: number;
  trainingPoints: number;
}

/** 竞速时长（毫秒）。 */
const RACE_DURATION_MS = ROTATION_RACE_DURATION_SEC * 1000;
/** 累计档位总数（28 / 7）。 */
const CUMULATIVE_TIER_COUNT = ROTATION_CUMULATIVE_DAYS / ROTATION_SIGNIN_CYCLE_DAYS;

function emptyReward(): RotationReward {
  return { cash: 0, science: 0, rep: 0, trainingPoints: 0 };
}

function addReward(a: RotationReward, b: RotationReward): RotationReward {
  return {
    cash: a.cash + b.cash,
    science: a.science + b.science,
    rep: a.rep + b.rep,
    trainingPoints: a.trainingPoints + b.trainingPoints,
  };
}

function copyReward(r: RotationReward): RotationReward {
  return { cash: r.cash, science: r.science, rep: r.rep, trainingPoints: r.trainingPoints };
}

/** 把任意输入规整为合法轮换状态。 */
export function rotationState(raw: unknown): RotationState {
  return normalizeRotationState(raw);
}

/**
 * 记账一天（内部核心）：更新连续记录、累计天数、每日奖励与累计档位。
 * 连续判定：
 * - 漏签 0 天 → 连续记录 +1；
 * - 漏签 ≤ `ROTATION_GRACE_DAYS`（1 天）→ 宽限，连续记录保留并 +1（漏掉的那天不计入连续天数）；
 * - 漏签 ≥ 2 天 → 连续记录归零重新累计（`brokenStreakCount` +1，累计档位清零）。
 */
function creditDay(state: RotationState, day: number): { reward: RotationReward; cumulative: RotationReward | null } {
  const prev = state.lastSignInDay;
  if (prev < 0) {
    state.streak = 1;
    state.cumulativeClaimed = 0;
  } else {
    const missed = day - prev - 1;
    if (missed <= 0) {
      state.streak += 1;
    } else if (missed <= ROTATION_GRACE_DAYS) {
      // 宽限：断签 1 天可补回连续记录（漏掉的那天不计入连续天数）。
      state.streak += 1;
    } else {
      state.brokenStreakCount += 1;
      state.streak = 1;
      state.cumulativeClaimed = 0;
    }
  }

  const cycleDay =
    ((state.streak - 1) % ROTATION_SIGNIN_CYCLE_DAYS + ROTATION_SIGNIN_CYCLE_DAYS) %
    ROTATION_SIGNIN_CYCLE_DAYS;
  const daily = ROTATION_SIGNIN_REWARDS[cycleDay];
  const reward: RotationReward = {
    cash: daily.cash,
    science: daily.science,
    rep: daily.rep,
    trainingPoints: Math.min(daily.trainingPoints, ROTATION_TRAINING_POINTS_PER_DAY),
  };

  state.totalSignInDays += 1;
  state.lastSignInDay = day;

  let cumulative: RotationReward | null = null;
  if (state.streak > 0 && state.streak % ROTATION_SIGNIN_CYCLE_DAYS === 0 && state.streak <= ROTATION_CUMULATIVE_DAYS) {
    const tier = state.streak / ROTATION_SIGNIN_CYCLE_DAYS; // 1..4
    state.cumulativeClaimed = tier;
    cumulative = copyReward(ROTATION_CUMULATIVE_REWARDS[tier - 1]);
  }

  return { reward, cumulative };
}

/** 查询今日签到状态（纯函数，不改状态）。 */
export function signInStatus(nowMs: number, state: RotationState): SignInStatus {
  const s = normalizeRotationState(state);
  const today = rotationDayIndex(nowMs);
  const cycleDay = ((s.streak % ROTATION_SIGNIN_CYCLE_DAYS) + ROTATION_SIGNIN_CYCLE_DAYS) % ROTATION_SIGNIN_CYCLE_DAYS;
  const alreadyHandled = s.lastSignInDay === today || s.lastProcessedDay >= today;
  const inGrace = s.lastSignInDay >= 0 && today - s.lastSignInDay === ROTATION_GRACE_DAYS + 1;
  const nextTier =
    s.cumulativeClaimed < CUMULATIVE_TIER_COUNT ? ROTATION_CUMULATIVE_REWARDS[s.cumulativeClaimed] : null;

  return {
    canClaim: !alreadyHandled && today > s.lastProcessedDay,
    cycleDay,
    streak: s.streak,
    totalDays: s.totalSignInDays,
    reward: copyReward(ROTATION_SIGNIN_REWARDS[cycleDay]),
    cumulativeProgress: Math.min(s.streak, ROTATION_CUMULATIVE_DAYS),
    nextCumulative: nextTier ? copyReward(nextTier) : null,
    nextCumulativeDays: nextTier ? (s.cumulativeClaimed + 1) * ROTATION_SIGNIN_CYCLE_DAYS : 0,
    inGrace,
    weatherId: dailyWeatherId(today),
    weatherLabel: dailyWeatherLabel(today),
    boostActive: weeklyBoostActive(today),
  };
}

/** 执行签到（返回新状态；幂等：同一天第二次调用 ok=false）。 */
export function claimSignIn(nowMs: number, state: RotationState): SignInResult {
  const s = normalizeRotationState(state);
  const today = rotationDayIndex(nowMs);

  if (s.lastSignInDay === today) {
    return { ok: false, reason: '今日已签到，奖励已发放', state: s };
  }
  if (today < s.lastProcessedDay) {
    return { ok: false, reason: '检测到系统时钟回拨，拒绝签到', state: s };
  }
  if (today === s.lastProcessedDay) {
    return { ok: false, reason: '今日签到奖励已发放', state: s };
  }

  const { reward, cumulative } = creditDay(s, today);
  s.lastProcessedDay = today;
  s.dailyWeather[String(today)] = dailyWeatherId(today);

  return {
    ok: true,
    state: s,
    reward: copyReward(reward),
    cumulativeReward: cumulative ? copyReward(cumulative) : undefined,
  };
}

/**
 * 离线补算：把 `lastProcessedDay` 之后、直到今天的签到一次性补齐（宽限 1 天）。
 *
 * - 幂等：`lastProcessedDay` 单调推进，重复调用 `claimedDays === 0`。
 * - 抗时钟回拨：`rotationDayIndex(nowMs) <= lastProcessedDay` → 直接 rejected，状态不变。
 * - 补算上限：每日奖励最多只补最近 `ROTATION_CUMULATIVE_DAYS` 天窗口内的量，
 *   更早的按"截断"处理（不无限通胀，截断天数写入 reason）。
 * - 今日的每日奖励由 `claimSignIn` 发放，补算只覆盖今日之前的日期。
 */
export function catchUpRotation(nowMs: number, state: RotationState): RotationCatchUp {
  const s = normalizeRotationState(state);
  const today = rotationDayIndex(nowMs);

  if (today <= s.lastProcessedDay) {
    const clockRollback = today < s.lastProcessedDay;
    return {
      state: s,
      claimedDays: 0,
      rewards: emptyReward(),
      rejected: true,
      reason: clockRollback
        ? '检测到系统时钟回拨：当前时间早于已处理进度，已拒绝补算'
        : '已处理至当日，无待补算日期',
      clockRollback,
      upToDate: !clockRollback,
      cumulativeRewards: emptyReward(),
      cumulativeTiers: [],
    };
  }

  const windowStart = today - (ROTATION_CUMULATIVE_DAYS - 1);
  const start = Math.max(s.lastProcessedDay + 1, windowStart);
  const end = today - 1;
  const truncated = Math.max(0, start - (s.lastProcessedDay + 1));

  let claimedDays = 0;
  let rewards = emptyReward();
  let cumulativeRewards = emptyReward();
  const cumulativeTiers: number[] = [];

  for (let day = start; day <= end; day += 1) {
    const { reward, cumulative } = creditDay(s, day);
    rewards = addReward(rewards, reward);
    if (cumulative) {
      cumulativeRewards = addReward(cumulativeRewards, cumulative);
      cumulativeTiers.push(s.cumulativeClaimed);
    }
    claimedDays += 1;
    s.dailyWeather[String(day)] = dailyWeatherId(day);
  }

  s.lastProcessedDay = Math.max(s.lastProcessedDay, end);

  let reason: string;
  if (truncated > 0) {
    reason = `已补算 ${claimedDays} 天，截断 ${truncated} 天（超出 ${ROTATION_CUMULATIVE_DAYS} 天补算窗口）`;
  } else if (claimedDays > 0) {
    reason = `已补算 ${claimedDays} 天`;
  } else {
    reason = '无待补算日期';
  }

  return {
    state: s,
    claimedDays,
    rewards,
    rejected: false,
    reason,
    clockRollback: false,
    upToDate: claimedDays === 0,
    cumulativeRewards,
    cumulativeTiers,
  };
}

/** 对手每一分钟档位的增速系数（确定性派生，∈[0.85, 1.15]）。 */
function opponentBucketFactor(seed: number, bucket: number): number {
  return 0.85 + 0.3 * rotationRandom01(seed, bucket + 1);
}

/**
 * 对手现金曲线（确定性）：同一 seed + 同一经过秒数 → 同一结果。
 * 曲线 = 起始现金 + 每秒增速 × 累计分钟档位系数，单调不减。
 */
function opponentCashAt(state: RotationState, elapsedSec: number): number {
  const t = Math.max(0, elapsedSec);
  const rate = state.race.opponentRate;
  if (rate <= 0) return Math.round(state.race.opponentStartCash);
  const fullBuckets = Math.floor(t / 60);
  const rest = t - fullBuckets * 60;
  let growth = 0;
  for (let b = 0; b < fullBuckets; b += 1) {
    growth += 60 * opponentBucketFactor(state.race.seed, b);
  }
  growth += rest * opponentBucketFactor(state.race.seed, fullBuckets);
  return Math.round(state.race.opponentStartCash + rate * growth);
}

/** 竞速状态查询（纯函数）。 */
export function raceStatus(nowMs: number, state: RotationState, playerCash: number): RaceStatus {
  const s = normalizeRotationState(state);
  const cash = Math.max(0, Number.isFinite(playerCash) ? playerCash : 0);
  const hasRace = s.race.endAt > 0;
  const startAt = hasRace ? s.race.endAt - RACE_DURATION_MS : nowMs;
  const elapsed = hasRace ? Math.max(0, (nowMs - startAt) / 1000) : 0;
  const opponentCash = hasRace ? opponentCashAt(s, elapsed) : 0;
  const remainingSec = hasRace ? Math.max(0, Math.ceil((s.race.endAt - nowMs) / 1000)) : 0;
  const result: 'none' | 'win' | 'lose' = s.race.settled ? s.race.result : 'none';

  return {
    running: hasRace && !s.race.settled && s.race.endAt > nowMs,
    remainingSec,
    endAt: s.race.endAt,
    playerCash: cash,
    opponentCash,
    delta: cash - opponentCash,
    result,
    reward: result === 'win' ? copyReward(ROTATION_RACE_REWARD) : null,
  };
}

/** 开始一轮竞速；已有进行中的竞速则拒绝。 */
export function startRace(nowMs: number, state: RotationState, playerCash: number): RaceStartResult {
  const s = normalizeRotationState(state);
  if (s.race.endAt > nowMs) {
    const left = Math.max(0, Math.ceil((s.race.endAt - nowMs) / 1000));
    return { ok: false, reason: `已有进行中的现金竞速（剩余 ${left} 秒），无法重复开始`, state: s };
  }

  const cash = Math.max(0, Number.isFinite(playerCash) ? playerCash : 0);
  const seed = rotationHash32(Math.trunc(nowMs), Math.trunc(nowMs / 1000), Math.round(cash));
  // 对手增速系数 ∈ [0.00015, 0.0005]（每秒占起始现金的比例）：
  // 30 分钟累计增长 ≈ 起始现金的 27%~90%，配合"对手从 55% 起点起步"，
  // 形成"守成即可险胜、经营得当必胜"的真实竞速张力。
  const rateFactor = 0.00015 + 0.00035 * rotationRandom01(seed, 101);

  s.race = {
    endAt: nowMs + RACE_DURATION_MS,
    startCash: cash,
    opponentStartCash: Math.round(cash * 0.55),
    opponentRate: cash * rateFactor,
    seed,
    result: 'none',
    settled: false,
  };

  return { ok: true, state: s };
}

/** 结算竞速（到时后调用；未到时返回 ok=false）。 */
export function settleRace(nowMs: number, state: RotationState, playerCash: number): RaceSettleResult {
  const s = normalizeRotationState(state);
  if (s.race.endAt <= 0) {
    return { ok: false, reason: '当前没有现金竞速', state: s };
  }
  if (s.race.settled) {
    const result = s.race.result;
    return {
      ok: false,
      reason: '本轮竞速已结算',
      state: s,
      result: result === 'none' ? undefined : result,
      reward: result === 'win' ? copyReward(ROTATION_RACE_REWARD) : undefined,
    };
  }
  if (nowMs < s.race.endAt) {
    const left = Math.max(0, Math.ceil((s.race.endAt - nowMs) / 1000));
    return { ok: false, reason: `竞速尚未结束（剩余 ${left} 秒）`, state: s };
  }

  const cash = Math.max(0, Number.isFinite(playerCash) ? playerCash : 0);
  const opponentCash = opponentCashAt(s, ROTATION_RACE_DURATION_SEC);
  const win = cash >= opponentCash;
  s.race.settled = true;
  s.race.result = win ? 'win' : 'lose';

  return {
    ok: true,
    state: s,
    result: win ? 'win' : 'lose',
    reward: win ? copyReward(ROTATION_RACE_REWARD) : undefined,
  };
}

/** 当前生效的全局倍率（周增益窗口汇总）。 */
export function rotationMultipliers(
  nowMs: number,
  state: RotationState,
): { incomeMult: number; speedMult: number } {
  const today = rotationDayIndex(nowMs);
  if (weeklyBoostActive(today)) {
    return { incomeMult: ROTATION_WEEKLY_BOOST_INCOME_MULT, speedMult: ROTATION_WEEKLY_BOOST_SPEED_MULT };
  }
  return { incomeMult: 1, speedMult: 1 };
}
