/**
 * 单指火箭升空物理引擎。
 *
 * 设计约束：
 * - 纯函数 / 纯状态，不依赖 DOM、Canvas、UI 或任何全局单例；本文件零 import。
 * - 全部物理常数自研并集中在模块顶部，附带中文物理含义说明。
 * - 对外 stepAscent 接受任意 dt，内部统一按 120Hz 固定子步推进，剩余时间累积到下一次调用。
 */

// ---------------------------------------------------------------------------
// 物理常数（自研，集中于模块顶部）
// ---------------------------------------------------------------------------

/** 地球平均半径（米）：重力随高度按 (R/(R+h))^2 衰减 */
const EARTH_MEAN_RADIUS_M = 6_371_000;
/** 海平面标准重力加速度（米/秒²） */
const SEA_LEVEL_GRAVITY_MPS2 = 9.80665;
/** 大气标高（米）：空气密度按 exp(-h/H) 指数衰减 */
const ATMOSPHERE_SCALE_HEIGHT_M = 8_500;
/** 海平面标准空气密度（千克/米³）：二次阻力按 ρ·v² 计算 */
const SEA_LEVEL_AIR_DENSITY_KG_M3 = 1.225;
/** 固定物理子步（秒）：对外任意 dt 都在内部拆成 120Hz 定步推进 */
const ASCENT_FIXED_STEP_SEC = 1 / 120;
/** 单次调用最多执行的固定子步数（600 步 = 5 秒）：避免超大 dt 造成长时间阻塞 */
const MAX_FIXED_STEPS_PER_CALL = 600;
/** 未结算时间最多积压（秒）：超出部分丢弃，避免卡顿后出现「时间债务」雪崩 */
const MAX_PENDING_ACC_SEC = 0.5;
/** 燃料耗尽后干重占初始质量的比例下限（35%）：质量因子随燃料消耗线性下降到此值 */
const MASS_RETAIN_FLOOR = 0.35;
/** 高温过载区最大推力加成（+45%）：温度在阈值到硬阈值之间线性逼近该上限 */
const OVERHEAT_THRUST_MAX_BONUS = 0.45;
/** 低空保护起始推力占比（55%） */
const LOW_ALT_THRUST_RAMP_START = 0.55;
/** 低空推力爬升时长（秒）：从 55% 线性爬到 100% */
const LOW_ALT_THRUST_RAMP_SEC = 1.5;
/** 升温基准项：发动机本体持续热积累（与空气密度无关） */
const HEAT_BASE_FACTOR = 0.35;
/** 升温空气密度项：空气越稠密（低空）气动加热越强 */
const HEAT_DENSITY_FACTOR = 0.85;
/** 数值安全下限：用于除法，避免 0/0 产生 NaN */
const NUMERIC_EPS = 1e-9;

/** 4 部件对飞行物理的修正系数（由核心层从部件等级换算后传入）。 */
export interface PartPhysics {
  /** 发动机推力倍率，1 = 基准。 */
  thrust: number;
  /** 空气阻力倍率，越小越滑（整流罩减阻）。 */
  drag: number;
  /** 抗热上限倍率，越大越耐高温（隔热罩）。 */
  heat: number;
  /** 散热速率倍率，越大降温越快（尾翼）。 */
  cooling: number;
}

/** 单次升空任务的配置。 */
export interface AscentConfig {
  /** 目标高度（公里）。 */
  targetKm: number;
  /** 海平面净推力加速度（米/秒²，已扣重力）。 */
  thrustAccel: number;
  /** 质量因子，越大越难加速。 */
  massFactor: number;
  /** 满燃料可燃烧时长（秒）。 */
  fuelSeconds: number;
  /** 二次阻力系数。 */
  dragCoef: number;
  /** 加热速率系数。 */
  heatCoef: number;
  /** 自然冷却速率系数。 */
  coolCoef: number;
  /** 进入高温过载区的温度阈值（0–1）。 */
  overheatThreshold: number;
  /** 强制熄火温度阈值（0–1，须 > overheatThreshold）。 */
  hardOverheat: number;
  /** 触顶后允许的宽限秒数，超过则强制迫停。 */
  graceSeconds: number;
  /** 一二级分离高度（公里）。 */
  separationKm: number;
  /** 二级续燃推力倍率。 */
  secondStageBoost: number;
  /** 低空平滑保护高度（公里），该高度内推力平滑爬升。 */
  lowAltProtectKm: number;
  /** 4 部件物理修正。 */
  parts: PartPhysics;
  /**
   * 重力标度（默认 1）：R2 飞行界面把升空过程放在「归一化走廊」里求解，
   * 该系数用于把走廊内的重力压到适合单指操作的量级（原创游戏化标度）。
   */
  gravityScale?: number;
  /** 大气标高（米，默认 8500）：走廊内可覆盖以匹配走廊尺度。 */
  densityScaleHeightM?: number;
  /** 海平面空气密度（千克/米³，默认 1.225）。 */
  seaLevelDensity?: number;
}

/** 升空过程状态。 */
export interface AscentState {
  /** 当前高度（米）。 */
  altM: number;
  /** 垂直速度（米/秒）。 */
  velMps: number;
  /** 剩余燃料 0–1。 */
  fuel: number;
  /** 机体温度 0–1。 */
  temp: number;
  /** 当前级 1 或 2。 */
  stage: 1 | 2;
  /** 是否已分离。 */
  separated: boolean;
  /** 是否已强制迫停（过热熄火）。 */
  shutdown: boolean;
  /** 是否已进入无动力惯性滑行（燃料耗尽后靠惯性继续爬升）。 */
  coasting: boolean;
  /** 触顶宽限累计秒数。 */
  overheatGrace: number;
  /** 已飞行秒数。 */
  elapsed: number;
  /** 历史最高高度（米）。 */
  peakAltM: number;
  /** 未结算的定步时间累积。 */
  acc: number;
  /** 结果状态。 */
  outcome: 'flying' | 'reached' | 'overheat' | 'fuelout';
  /** 扩展：级间分离发生的飞行时刻（秒），未分离为 null。 */
  separationAtSec?: number | null;
  /** 扩展：本次连续点火的起始时刻（秒），未点火为 null（用于低空推力爬升计时）。 */
  ignitionAtSec?: number | null;
}

/** 输入：单指是否按住点火。 */
export interface AscentInput {
  thrust: boolean;
}

// ---------------------------------------------------------------------------
// 数值工具（保证任意输入不产生 NaN / Infinity）
// ---------------------------------------------------------------------------

/** 取有限数，非法值回落到 fallback。 */
function finite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 夹取到 [0, 1]。 */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** 部件系数净化：非法或负值回落到基准 1（推力/阻力允许为 0）。 */
function sanitizeParts(parts: PartPhysics | undefined): PartPhysics {
  const src = parts ?? ({} as PartPhysics);
  const nonNegative = (v: number | undefined): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 1;
  const positive = (v: number | undefined): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1;
  return {
    thrust: nonNegative(src.thrust),
    drag: nonNegative(src.drag),
    heat: positive(src.heat),
    cooling: nonNegative(src.cooling),
  };
}

/** 高度处的重力加速度（米/秒²）：按 (R/(R+h))^2 随高度衰减。 */
function gravityAt(altM: number, scale: number): number {
  const h = Math.max(0, altM);
  const ratio = EARTH_MEAN_RADIUS_M / (EARTH_MEAN_RADIUS_M + h);
  return SEA_LEVEL_GRAVITY_MPS2 * scale * ratio * ratio;
}

/** 高度处的空气密度（千克/米³）：按 exp(-h/H) 指数衰减。 */
function airDensityAt(altM: number, scaleHeightM: number, seaLevelDensity: number): number {
  const h = Math.max(0, altM);
  const H = Math.max(1, scaleHeightM);
  return seaLevelDensity * Math.exp(-h / H);
}

// ---------------------------------------------------------------------------
// 公开 API
// ---------------------------------------------------------------------------

/** 创建一次升空任务的初始状态。 */
export function createAscent(cfg: AscentConfig): AscentState {
  void cfg;
  return {
    altM: 0,
    velMps: 0,
    fuel: 1,
    temp: 0,
    stage: 1,
    separated: false,
    shutdown: false,
    coasting: false,
    overheatGrace: 0,
    elapsed: 0,
    peakAltM: 0,
    acc: 0,
    outcome: 'flying',
    separationAtSec: null,
    ignitionAtSec: null,
  };
}

/**
 * 推进一次升空过程。dt 为任意时长，内部拆成 120Hz 固定子步；
 * 不足一个子步的余量累积在 acc 中，留给下一次调用。
 * 返回全新对象，不修改入参。
 */
export function stepAscent(
  s: AscentState,
  cfg: AscentConfig,
  input: AscentInput,
  dtSec: number,
): AscentState {
  const dt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
  let acc = Math.max(0, finite(s.acc, 0)) + dt;
  let cur: AscentState = s;
  let steps = 0;
  while (acc >= ASCENT_FIXED_STEP_SEC && steps < MAX_FIXED_STEPS_PER_CALL) {
    cur = advanceFixedStep(cur, cfg, input, ASCENT_FIXED_STEP_SEC);
    acc -= ASCENT_FIXED_STEP_SEC;
    steps += 1;
    if (cur.outcome !== 'flying') break;
  }
  if (acc > MAX_PENDING_ACC_SEC) acc = MAX_PENDING_ACC_SEC;
  return { ...cur, acc };
}

/** 一路推进到结束（用于测试与离线演算），thrust 策略由回调决定。 */
export function runAscent(
  cfg: AscentConfig,
  strategy: (s: AscentState) => boolean,
  maxSeconds = 600,
): AscentState {
  let state = createAscent(cfg);
  const maxSteps = Math.max(0, Math.floor(Math.max(0, finite(maxSeconds, 0)) / ASCENT_FIXED_STEP_SEC));
  for (let i = 0; i < maxSteps; i += 1) {
    if (state.outcome !== 'flying') break;
    const on = strategy(state) === true;
    state = stepAscent(state, cfg, { thrust: on }, ASCENT_FIXED_STEP_SEC);
  }
  return state;
}

// ---------------------------------------------------------------------------
// 内部：单步物理积分（固定步长）
// ---------------------------------------------------------------------------

function advanceFixedStep(
  s: AscentState,
  cfg: AscentConfig,
  input: AscentInput,
  dt: number,
): AscentState {
  // 终态（reached / overheat / fuelout）冻结：不再推进。
  if (s.outcome !== 'flying') return { ...s, acc: 0 };

  const parts = sanitizeParts(cfg.parts);
  const altM = Math.max(0, finite(s.altM, 0));
  const velMps = finite(s.velMps, 0);
  const fuel = clamp01(finite(s.fuel, 0));
  let temp = clamp01(finite(s.temp, 0));
  const elapsed = Math.max(0, finite(s.elapsed, 0));

  const gravityScale = Math.max(0, finite(cfg.gravityScale, 1));
  const seaLevelGravity = SEA_LEVEL_GRAVITY_MPS2 * gravityScale;
  const seaLevelDensity = Math.max(NUMERIC_EPS, finite(cfg.seaLevelDensity, SEA_LEVEL_AIR_DENSITY_KG_M3));
  const rho = airDensityAt(altM, Math.max(1, finite(cfg.densityScaleHeightM, ATMOSPHERE_SCALE_HEIGHT_M)), seaLevelDensity);
  const gravity = gravityAt(altM, gravityScale);
  const densityRatio = rho / seaLevelDensity;

  const overheatThreshold = clamp01(finite(cfg.overheatThreshold, 1));
  const hardOverheat = Math.max(overheatThreshold + NUMERIC_EPS, finite(cfg.hardOverheat, 1));
  const targetM = Math.max(0, finite(cfg.targetKm, 0)) * 1000;
  const separationM = Math.max(0, finite(cfg.separationKm, 0)) * 1000;
  const protectM = Math.max(0, finite(cfg.lowAltProtectKm, 0)) * 1000;

  // ---- 点火判定与点火计时（低空推力爬升用） ----
  const wantsThrust = input.thrust === true && !s.shutdown;
  // 燃料耗尽后进入惯性滑行：不再有推力，靠初速度与重力继续爬升到顶点。
  const coasting = s.coasting === true || fuel <= 0;
  const burning = wantsThrust && fuel > 0 && !coasting;
  let ignitionAtSec = s.ignitionAtSec ?? null;
  if (wantsThrust) {
    if (ignitionAtSec === null) ignitionAtSec = elapsed;
  } else {
    ignitionAtSec = null;
  }

  // ---- 质量因子：燃料消耗后线性下降，最低保留 MASS_RETAIN_FLOOR ----
  const burnedFraction = 1 - fuel;
  const massFactor = Math.max(
    MASS_RETAIN_FLOOR,
    Math.max(NUMERIC_EPS, finite(cfg.massFactor, 1)) * (1 - burnedFraction * (1 - MASS_RETAIN_FLOOR)),
  );

  // ---- 推力 ----
  let thrustAccel = 0;
  if (burning) {
    // 配置给出的是「海平面净推力（已扣重力）」，此处还原成毛推力再做统一相减。
    const rawThrust = (finite(cfg.thrustAccel, 0) + seaLevelGravity) / massFactor;

    // 高温过载区加成：阈值之上线性增长，硬阈值处达到上限 +45%。
    let overheatBonus = 0;
    if (temp > overheatThreshold) {
      overheatBonus = OVERHEAT_THRUST_MAX_BONUS * clamp01((temp - overheatThreshold) / (hardOverheat - overheatThreshold));
    }

    // 低空平滑保护：保护高度内推力从 55% 线性爬到 100%（1.5 秒）。
    let lowAltFactor = 1;
    if (altM < protectM) {
      const sinceIgnition = ignitionAtSec === null ? 0 : Math.max(0, elapsed - ignitionAtSec);
      const ramp = clamp01(sinceIgnition / LOW_ALT_THRUST_RAMP_SEC);
      lowAltFactor = LOW_ALT_THRUST_RAMP_START + (1 - LOW_ALT_THRUST_RAMP_START) * ramp;
    }

    thrustAccel = rawThrust * parts.thrust * (1 + overheatBonus) * lowAltFactor;
    if (s.stage === 2) thrustAccel *= Math.max(0, finite(cfg.secondStageBoost, 1));
  }

  // ---- 二次阻力：a = k·ρ·v²，方向恒与速度相反 ----
  const dragMagnitude = Math.max(0, finite(cfg.dragCoef, 0)) * rho * velMps * velMps * parts.drag;
  const dragAccel = velMps > 0 ? -dragMagnitude : velMps < 0 ? dragMagnitude : 0;

  // ---- 积分速度与高度 ----
  const netAccel = thrustAccel - gravity + dragAccel;
  let newVel = velMps + netAccel * dt;
  const newAlt = Math.max(0, altM + newVel * dt);

  // ---- 燃料消耗 ----
  let newFuel = fuel;
  let newCoasting = coasting;
  let outcome: AscentState['outcome'] = s.outcome;
  if (burning) {
    const fuelSeconds = Math.max(NUMERIC_EPS, finite(cfg.fuelSeconds, 0));
    newFuel = Math.max(0, fuel - dt / fuelSeconds);
    if (newFuel <= 0) {
      // 燃料耗尽：自动熄火并转入无动力惯性滑行（滑行到顶点才结束任务）。
      newCoasting = true;
    }
  }

  // ---- 惯性滑行结束：速度归零即到达本次飞行的顶点 ----
  if (newCoasting && newVel <= 0) outcome = 'fuelout';

  // ---- 温度：点火升温 / 松手降温 ----
  // parts.heat 是「抗热倍率」：倍率越大等效升温速率越低（升温速率乘以 1/heat），
  // 因此抗热更好的隔热罩更不容易过热迫停。
  const heatRate =
    (Math.max(0, finite(cfg.heatCoef, 0)) * (HEAT_BASE_FACTOR + HEAT_DENSITY_FACTOR * densityRatio)) /
    Math.max(NUMERIC_EPS, parts.heat);
  const coolRate = Math.max(0, finite(cfg.coolCoef, 0)) * parts.cooling;
  if (burning) {
    temp = clamp01(temp + heatRate * dt);
  } else {
    temp = clamp01(temp - coolRate * dt);
  }

  // ---- 高温过载与强制迫停 ----
  let overheatGrace = Math.max(0, finite(s.overheatGrace, 0));
  let shutdown = s.shutdown;
  if (temp >= hardOverheat) {
    overheatGrace += dt;
    if (overheatGrace > Math.max(0, finite(cfg.graceSeconds, 0))) {
      shutdown = true;
      outcome = 'overheat';
    }
  } else if (temp <= overheatThreshold) {
    // 回落到阈值以下，宽限计时清零。
    overheatGrace = 0;
  }

  // ---- 级间分离 ----
  let stage: 1 | 2 = s.stage === 2 ? 2 : 1;
  let separated = s.separated;
  let separationAtSec = s.separationAtSec ?? null;
  if (stage === 1 && separationM > 0 && newAlt >= separationM) {
    stage = 2;
    separated = true;
    separationAtSec = elapsed;
  }

  // ---- 到达目标 ----
  if (targetM > 0 && newAlt >= targetM) outcome = 'reached';

  const newElapsed = elapsed + dt;
  const newPeak = Math.max(Math.max(0, finite(s.peakAltM, 0)), newAlt);

  return {
    altM: newAlt,
    velMps: newVel,
    fuel: newFuel,
    temp,
    stage,
    separated,
    shutdown,
    coasting: newCoasting,
    overheatGrace,
    elapsed: newElapsed,
    peakAltM: newPeak,
    acc: 0,
    outcome,
    separationAtSec,
    ignitionAtSec,
  };
}
