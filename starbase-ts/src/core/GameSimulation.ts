import {
  CHALLENGE_CONFIG,
  DAILY_CHECKIN_REWARDS,
  ECONOMY_NOTES,
  INDUSTRY,
  STAGE_MILESTONE_CHESTS,
  TESTING_ECONOMY,
  getCostMultiplier,
  getIncomeMultiplier,
  type RewardBundle,
  type TestingEconomyConfig,
} from '../config/economy';
import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ALTITUDE_MILESTONES } from '../config/milestones';
import { FLIGHT_TRACE_MAX_SAMPLES } from './flight/mission';
import { DROPOFF_REWARD, DROPOFF_FIRST_AT, DROPOFF_INTERVAL, DROPOFF_TTL, DROPOFF_DESCENT_SEC, COUNTDOWN_MANUAL_SEC } from '../config/fieldOps';
import { goalById, goalViews } from './goals';
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { TECH_MAP, TECHS } from '../config/tech';
import { CREW, CREW_ORDER } from '../config/crew';
import {
  CREW_POST_IDS,
  CREW_SPECIALTIES,
  CREW_SPECIALTY_IDS,
  crewPostDef,
  crewSpecialtyDef,
  postForEffectKey,
  type CrewPostId,
  type CrewSpecialtyId,
} from '../config/crewPosts';
import {
  ROTATION_CUMULATIVE_DAYS,
  ROTATION_SIGNIN_CYCLE_DAYS,
  ROTATION_TRAINING_POINTS_PER_DAY,
  dailyWeatherId,
  rotationDayIndex,
  weeklyBoostActive,
} from '../config/rotation';
import {
  autoAssignPosts as autoAssignPostsPure,
  canTrainSpecialty,
  codexBonus,
  codexTier,
  postUnlocked,
  specialtyProgress,
  specialtyUpgradeCost,
} from './crewCore';
import {
  catchUpRotation,
  claimSignIn as claimSignInPure,
  raceStatus as raceStatusPure,
  rotationMultipliers,
  settleRace as settleRacePure,
  signInStatus,
  startRace as startRacePure,
  type RaceStatus,
  type RotationStatusView,
  type SignInStatus,
} from './rotation';
import { NEW_ACHIEVEMENT_IDS, achievementProgress } from './achievementProgress';
import { CONTRACT_GRADES, QUALIFICATION_THRESHOLDS, QUALIFICATION_TITLES } from '../config/contracts';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITIONS, EXPEDITION_ORDER, getSkin, SKINS } from '../config/expeditions';
import {
  ACHIEVEMENTS, ACHIEVEMENT_MAP, INSURANCE_PAYOUT_RATE, MAINTENANCE_MAX_SEC, MAINTENANCE_MIN_SEC, MANAGEMENT_EVENTS, MANAGEMENT_EVENT_MAP, PROTOCOLS, PROTOCOL_ORDER, RISK_TIERS, RISK_TIER_ORDER,
} from '../config/v3';
import {
  clamp,
  autoLaunchForecast,
  offlineAutoLaunchActive,
  completedExpeditions,
  crewBonus,
  crewBonusFor,
  crewCodexMultiplier,
  postUnlockFlags,
  deriveStats,
  estimateLaunchOutputsPerMin,
  expeditionStatus,
  facilityUnlockCost,
  fmtNum,
  isSlotUnlocked,
  prestigeEligible,
  prestigeGain,
  qualificationLevelFor,
  quoteLaunch,
  rocketPayloadTons,
  rocketLaunchCost,
  rocketLaunchReliability,
  rocketUnlockCost,
  stationBuildCost,
  stationNextUpgradeCost,
  partTierIndex,
  partUpgradeCost,
  trackBatchUpgradeCost,
  partBatchUpgradeCost,
  stationBatchUpgradeCost,
  techCost,
  techStatus,
  trackUpgradeCost,
  crewRecruitCost,
  crewUpgradeCost,
  expeditionUnlockReason,
  offlineCashSplit,
  type DerivedStats,
  type LaunchQuote,
  rotationWeatherAt,
} from './formulas';
import {
  SAVE_VERSION,
  createFreshState,
  fillContractSlots,
  nextRandom,
  rocketStageRequirement,
  rollContract,
} from './state';
import {
  OFFLINE_CLOCK_JUMP_SEC,
  offlineCapHours,
  offlineWindow,
  offlineWindowStart,
} from './offline';
import type {
  ActiveFlight,
  BannerEvent,
  ContractState,
  CouponResult,
  CrewRecruitPack,
  CrewSlot,
  CrewCodexView,
  CrewSpecialtyView,
  EraPanelView,
  PostSlotView,
  DailyState,
  ExpeditionId,
  FacilityId,
  GameState,
  LaunchSummary,
  OfflineReport,
  PadId,
  ProtocolId,
  RiskTier,
  WeatherId,
  PadSlotState,
  RefurbItem,
  ResearchJob,
  RocketId,
  StationModuleId,
} from './types';

export interface ActionResult extends CouponResult {
  rewards?: RewardBundle;
  message?: string;
  summary?: LaunchSummary;
  recovered?: boolean;
  refurbStock?: number;
  /** R2：本次结算领取的里程碑数量。 */
  claimed?: number;
}

export interface CanResult {
  ok: boolean;
  reason?: string;
}

export interface SimFx {
  time: number;
  launch: { pad: PadId; rocketId: RocketId; seq: number; at: number; manual: boolean } | null;
  launchSeq: number;
  launchCount: number;
  tap: { pad: PadId; seq: number; at: number } | null;
  tapSeq: number;
  kit: { at: number; rocketId: RocketId } | null;
  transportAt: number;
  transportAmount: number;
  factoryAt: number;
  build: { id: FacilityId; at: number } | null;
  upgradeAt: number;
  contractDoneSeq: number;
  recoverySeq: number;
  recoveryDoneSeq: number;
  boostAt: number;
}

function createFx(time = 0): SimFx {
  return {
    time,
    launch: null,
    launchSeq: 0,
    launchCount: 0,
    tap: null,
    tapSeq: 0,
    kit: null,
    transportAt: -999,
    transportAmount: 0,
    factoryAt: -999,
    build: null,
    upgradeAt: -999,
    contractDoneSeq: 0,
    recoverySeq: 0,
    recoveryDoneSeq: 0,
    boostAt: -999,
  };
}

export const IGNITION_HOLD_SEC = 1.6;
const PAD_IDS: PadId[] = ['pad1', 'pad2'];

function padKey(pad: PadId): 'pad1' | 'pad2' {
  return pad;
}

function localDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateKeyDiffDays(fromKey: string, toKey: string): number {
  const a = Date.parse(`${fromKey}T00:00:00Z`);
  const b = Date.parse(`${toKey}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function trackMaxLevel(state: GameState, baseMax: number): number {
  void state;
  return baseMax;
}

export class GameSimulation {
  state: GameState;
  economy: TestingEconomyConfig;
  events: BannerEvent[] = [];
  fx: SimFx;
  /** 仅用于运行时动画，不进存档。 */
  lastEventId = 0;
  private cachedStats: DerivedStats | null = null;
  private lastFailAt: Record<string, number> = {};
  private launchSeq = 0;
  /** R3：是否已建立墙钟基准（首次 tick 只建基准，不做时钟跳变判定）。 */
  private clockBaselineReady = false;
  /** R4：最近一次招募的开包反馈（UI 读取后由 takeCrewRecruitPack 取走）。 */
  lastCrewPack: CrewRecruitPack | null = null;

  constructor(state: GameState, economy: TestingEconomyConfig = TESTING_ECONOMY) {
    this.state = state;
    this.economy = economy;
    this.fx = createFx(state.gameTimeSec);
  }

  static fresh(now = Date.now(), economy: TestingEconomyConfig = TESTING_ECONOMY, seed?: number): GameSimulation {
    return new GameSimulation(createFreshState(now, seed), economy);
  }

  stats(): DerivedStats {
    if (!this.cachedStats) {
      this.cachedStats = deriveStats(this.state, this.economy);
      // R3：离线上限只有一个口径（core/offline.ts）。UI 展示与离线结算读同一个值，
      // 不会出现「界面显示 8 小时、实际只结算 4 小时」这类两套口径漂移。
      this.cachedStats.offlineCapHours = offlineCapHours(this.state);
    }
    return this.cachedStats;
  }

  invalidate(): void {
    this.cachedStats = null;
  }

  get incomeMult(): number {
    return getIncomeMultiplier(this.economy);
  }

  get costMult(): number {
    return getCostMultiplier(this.economy);
  }

  emit(type: BannerEvent['type'], text: string, color?: string): BannerEvent {
    const ev: BannerEvent = { type, text, color, at: this.state.gameTimeSec };
    this.events.push(ev);
    if (this.events.length > 48) this.events.shift();
    this.lastEventId++;
    return ev;
  }

  private fail(key: string, text: string, throttleSec = 1.5): void {
    const last = this.lastFailAt[key] ?? -999;
    if (this.state.gameTimeSec - last < throttleSec) return;
    this.lastFailAt[key] = this.state.gameTimeSec;
    this.emit('info', text, '#FF8B5C');
  }

  // =========================================================================
  // Main loop
  // =========================================================================

  tick(dt: number): void {
    // R4：每日轮换心跳（发射窗口天气 + 培训点发放）。
    this.pumpRotationDay(Date.now());
    if (!(dt > 0)) return;
    const now = Date.now();
    // R3：系统时钟前跳保护。首次 tick 只建立墙钟基准（跨会话的离线由 applyLoadOffline 负责）；
    // 之后每帧与上次可信时间戳比对，跳变超过阈值时整段按离线公式结算，绝不当实时产出白送。
    if (this.clockBaselineReady) {
      const trusted = this.trustedTimeMs();
      const gapSec = (now - trusted) / 1000;
      if (Number.isFinite(gapSec) && gapSec > OFFLINE_CLOCK_JUMP_SEC) {
        this.settleClockJump(gapSec, now);
        this.fx.time = this.state.gameTimeSec;
        this.cachedStats = null;
        return;
      }
    } else {
      this.clockBaselineReady = true;
    }
    let remaining = Math.min(dt, 5);
    while (remaining > 1e-9) {
      const step = Math.min(0.25, remaining);
      this.tickSmall(step);
      remaining -= step;
    }
    this.state.lastTickAt = now;
    this.fx.time = this.state.gameTimeSec;
    this.cachedStats = null;
  }

  /** 上一次可信时间戳（毫秒）：取 lastTickAt / lastSavedAt / 已领取离线截止时间戳的最大值。 */
  private trustedTimeMs(): number {
    const state = this.state;
    return Math.max(
      Number.isFinite(state.lastTickAt) ? state.lastTickAt : 0,
      Number.isFinite(state.lastSavedAt) ? state.lastSavedAt : 0,
      Number.isFinite(state.flags?.claimedOfflineUntil) ? (state.flags.claimedOfflineUntil as number) : 0,
    );
  }

  /**
   * R3：时钟跳变结算。整段按离线公式（50% 效率、受离线上限约束）结算，
   * 并把 lastSavedAt / lastTickAt 校准到当前时间，随后 emit 一条说明事件。
   */
  private settleClockJump(gapSec: number, nowMs: number): void {
    const state = this.state;
    this.grantOffline(gapSec, nowMs);
    state.lastSavedAt = nowMs;
    state.lastTickAt = nowMs;
    this.emit('info', `检测到系统时钟跳变（+${Math.round(gapSec)} 秒），已按离线公式结算离线收益`, '#F2B84B');
    this.invalidate();
  }

  advance(seconds: number, step = 0.25): void {
    let left = Math.max(0, seconds);
    while (left > 1e-9) {
      const s = Math.min(step, left);
      this.tick(s);
      left -= s;
    }
  }

  private tickSmall(dt: number): void {
    const state = this.state;
    state.gameTimeSec += dt;
    this.expireContracts();
    const s = this.stats();

    // 空间站持续被动产出
    if (s.stationCashPerMin > 0 || s.stationSciencePerMin > 0 || s.stationRepPerMin > 0) {
      state.cash += (s.stationCashPerMin / 60) * dt;
      state.science += (s.stationSciencePerMin / 60) * dt;
      const repGain = (s.stationRepPerMin / 60) * dt;
      if (repGain > 0) this.addReputation(repGain, false);
    }

    // 原料与推进剂
    if (!state.facilities.factory.built) this.pumpManualWorkshop(dt);
    this.pumpFactory(dt, s);
    this.pumpTransport(dt, s);
    this.pumpVab(dt, s);
    this.pumpCryo(dt, s);
    this.pumpPads(dt, s);
    this.pumpFlights(dt);
    this.pumpRefurb(dt, s);
    this.pumpDropoff();
    this.pumpResearch(dt);
    this.updateManagement();
    this.checkAchievements();
    this.updateQualification();
  }

  private expireContracts(): void {
    const state = this.state;
    let changed = false;
    for (const c of state.contracts) {
      if (c.status === 'active' && c.expiresAt !== null && state.gameTimeSec >= c.expiresAt) {
        c.status = 'expired';
        changed = true;
        this.emit('info', `紧急发射窗口已关闭：${c.title}`, '#FF8B5C');
      }
    }
    if (changed) fillContractSlots(state);
  }

  /**
   * 海上委托空投调度：
   * - 空投箱从海面吊装下降，DROPOFF_DESCENT_SEC 后可领取；
   * - 领取或超时后清空，进入 DROPOFF_INTERVAL 的下一次投放窗口。
   */
  private pumpDropoff(): void {
    const state = this.state;
    const flags = state.flags;
    const readyAt = flags.dropoffReadyAt ?? 0;
    if (readyAt > 0) {
      if (state.gameTimeSec > readyAt + DROPOFF_TTL) {
        // 超时消失
        flags.dropoffReadyAt = 0;
        flags.dropoffNextAt = state.gameTimeSec + DROPOFF_INTERVAL;
      }
      return;
    }
    const nextAt = flags.dropoffNextAt ?? DROPOFF_FIRST_AT;
    if (state.gameTimeSec < nextAt) return;
    flags.dropoffReadyAt = state.gameTimeSec + DROPOFF_DESCENT_SEC;
    flags.dropoffNextAt = state.gameTimeSec + DROPOFF_INTERVAL;
    this.emit('info', '海上委托空投正在吊装 · 落位后可领取', '#47D1FF');
  }

  private pumpManualWorkshop(dt: number): void {
    const p = this.state.pipeline;
    const cap = INDUSTRY.manualPartsCap;
    if (p.partsBuffer >= cap) {
      p.manualWorkshopProgress = Math.min(p.manualWorkshopProgress, 0.999);
      return;
    }
    p.manualWorkshopProgress += INDUSTRY.manualWorkshopRate * dt;
    while (p.manualWorkshopProgress >= 1 && p.partsBuffer < cap) {
      p.manualWorkshopProgress -= 1;
      p.partsBuffer += 1;
    }
    if (p.partsBuffer >= cap) p.manualWorkshopProgress = Math.min(p.manualWorkshopProgress, 0.999);
  }

  private pumpFactory(dt: number, s: DerivedStats): void {
    const state = this.state;
    const p = state.pipeline;
    if (!state.facilities.factory.built) return;
    if (p.partsBuffer >= s.factoryStorage) {
      p.factoryProgress = Math.min(p.factoryProgress, 0.999);
      return;
    }
    p.factoryProgress += s.factoryRate * dt;
    let made = 0;
    while (p.factoryProgress >= 1 && p.partsBuffer < s.factoryStorage) {
      p.factoryProgress -= 1;
      p.partsBuffer += 1;
      made++;
    }
    if (made > 0) this.fx.factoryAt = state.gameTimeSec;
    if (p.partsBuffer >= s.factoryStorage) p.factoryProgress = Math.min(p.factoryProgress, 0.999);
  }

  private pumpTransport(dt: number, s: DerivedStats): void {
    const state = this.state;
    const p = state.pipeline;
    if (!state.facilities.transport.built) return;
    const cap = Math.max(16, ROCKETS[state.activeRocket].partsNeeded * (s.vabKitCap + 2));
    if (p.transportBuffer >= cap) {
      p.transportProgress = Math.min(p.transportProgress, 0.999);
      return;
    }
    p.transportProgress += s.transportTripsPerSec * dt;
    let moved = 0;
    let guard = 0;
    while (p.transportProgress >= 1 && guard++ < 16) {
      if (p.transportBuffer >= cap || p.partsBuffer < 1) {
        p.transportProgress = Math.min(p.transportProgress, 0.999);
        break;
      }
      const move = Math.min(s.transportCapacity, p.partsBuffer, cap - p.transportBuffer);
      if (move <= 0) break;
      p.partsBuffer -= move;
      p.transportBuffer += move;
      p.transportProgress -= 1;
      moved += move;
    }
    p.transportInTransit = moved;
    if (moved > 0) {
      this.fx.transportAt = state.gameTimeSec;
      this.fx.transportAmount = moved;
    }
  }

  private pumpVab(dt: number, s: DerivedStats): void {
    const state = this.state;
    const p = state.pipeline;
    if (!state.facilities.vab.built) return;
    const active = state.activeRocket;
    const need = ROCKETS[active].partsNeeded;
    const cap = s.vabKitCap;
    let work = s.vabPartsPerSec * dt;
    let guard = 0;
    while (work > 1e-12 && guard++ < 16) {
      const kits = p.assembledKits[active] ?? 0;
      if (kits >= cap) {
        p.vabProgress = Math.min(p.vabProgress, need - 0.0001);
        break;
      }
      if (p.vabProgress >= need - 1e-9) {
        p.vabProgress = Math.max(0, p.vabProgress - need);
        p.assembledKits[active] = kits + 1;
        this.fx.kit = { at: state.gameTimeSec, rocketId: active };
        continue;
      }
      if (p.transportBuffer < 1e-9) break;
      const deficit = need - p.vabProgress;
      const take = Math.min(work, deficit, p.transportBuffer);
      if (take <= 0) break;
      p.transportBuffer -= take;
      p.vabProgress += take;
      work -= take;
      if (p.vabProgress >= need - 1e-9) {
        if ((p.assembledKits[active] ?? 0) < cap) {
          p.assembledKits[active] = (p.assembledKits[active] ?? 0) + 1;
          p.vabProgress = 0;
          this.fx.kit = { at: state.gameTimeSec, rocketId: active };
        } else {
          p.vabProgress = Math.min(p.vabProgress, need - 0.0001);
          break;
        }
      }
    }
  }

  private pumpCryo(dt: number, s: DerivedStats): void {
    const state = this.state;
    const p = state.pipeline;
    if (state.facilities.cryo.built) {
      if (p.propellant < s.cryoFuelCap) {
        p.propellant = Math.min(s.cryoFuelCap, p.propellant + s.cryoRate * dt);
      }
    } else if (p.propellant < INDUSTRY.basePropellantCap) {
      p.propellant = Math.min(INDUSTRY.basePropellantCap, p.propellant + INDUSTRY.basePropellantRate * dt);
    }
  }

  isPadOperational(pad: PadId): boolean {
    if (pad === 'pad1') return this.state.facilities.pad1.built;
    return this.state.facilities.pad2_deep.built && this.state.tech.includes('dual_pad_ops');
  }

  private pumpPads(dt: number, s: DerivedStats): void {
    const state = this.state;
    for (const pad of PAD_IDS) {
      if (!this.isPadOperational(pad)) continue;
      const slot = state.pipeline.pads[padKey(pad)];
      if (slot.flight || slot.maintenance) continue;
      if (slot.cooldown > 0 && !slot.rocketOnPad) {
        slot.cooldown = Math.max(0, slot.cooldown - dt);
        continue;
      }
      if (!slot.rocketOnPad) {
        slot.holdSec = 0;
        const active = state.activeRocket;
        const kits = state.pipeline.assembledKits[active] ?? 0;
        if (kits > 0) {
          state.pipeline.assembledKits[active] = kits - 1;
          this.loadPad(slot, active);
          this.fx.kit = { at: state.gameTimeSec, rocketId: active };
        } else if (!state.facilities.vab.built && active === 'T1') {
          const need = ROCKETS[active].partsNeeded;
          if (slot.buildParts > need) slot.buildParts = 0;
          const room = need - slot.buildParts;
          if (room > 1e-9 && state.pipeline.partsBuffer > 0) {
            const take = Math.min(INDUSTRY.padManualPartsRate * dt, room, state.pipeline.partsBuffer);
            state.pipeline.partsBuffer -= take;
            slot.buildParts += take;
            if (slot.buildParts >= need - 1e-9) {
              this.loadPad(slot, active);
              this.fx.kit = { at: state.gameTimeSec, rocketId: active };
            }
          }
        }
      }
      if (!slot.rocketOnPad || !slot.rocketId) continue;
      const def = ROCKETS[slot.rocketId];
      if (slot.fuelLoaded < def.fuelNeeded - 1e-6 && state.pipeline.propellant > 0) {
        const load = Math.min(s.padFuelRate * dt, state.pipeline.propellant, def.fuelNeeded - slot.fuelLoaded);
        slot.fuelLoaded += load;
        state.pipeline.propellant -= load;
      }
      if (slot.prepProgress < 1) {
        slot.prepProgress = Math.min(1, slot.prepProgress + s.padPrepRate[pad] * dt);
      }
      const ready = slot.prepProgress >= 1 - 1e-9 && slot.fuelLoaded >= def.fuelNeeded - 1e-6;
      if (!ready) {
        slot.holdSec = 0;
        slot.countdownSec = 0;
        continue;
      }
      if (slot.holdSec < IGNITION_HOLD_SEC) {
        slot.holdSec = Math.min(IGNITION_HOLD_SEC, slot.holdSec + dt);
      }
      const holdDone = slot.holdSec >= IGNITION_HOLD_SEC - 1e-9;
      const wantLaunch = slot.launchQueued || state.autoLaunch;
      // 手动点火倒计时（T-3 → T-2 → T-1 → 点火）：倒计时归零后才真正起飞。
      // 自动发射不占用产能（countdownSec 恒为 0），紧凑节拍只在渲染层呈现。
      if (holdDone && wantLaunch && slot.countdownSec > 0) {
        slot.countdownSec = Math.max(0, slot.countdownSec - dt);
        continue;
      }
      if (holdDone && wantLaunch) {
        const manual = slot.launchQueued || !state.autoLaunch;
        const res = this.firePad(pad, manual);
        if (!res.ok) {
          slot.launchQueued = false;
          // 自动模式等待资金恢复后重试，点火保持窗口保持完成态
        }
      }
    }
  }

  private loadPad(slot: PadSlotState, rocketId: RocketId): void {
    slot.rocketOnPad = true;
    slot.rocketId = rocketId;
    slot.fuelLoaded = 0;
    slot.prepProgress = 0;
    slot.buildParts = 0;
    slot.holdSec = 0;
  }

  private pumpRefurb(dt: number, s: DerivedStats): void {
    const state = this.state;
    const p = state.pipeline;
    if (!state.facilities.asds.built || s.refurbSpeed <= 0) return;
    const done: RefurbItem[] = [];
    for (const item of p.refurbQueue) {
      item.progressSec += dt * s.refurbSpeed;
      if (item.progressSec >= item.neededSec - 1e-9) done.push(item);
    }
    if (done.length === 0) return;
    p.refurbQueue = p.refurbQueue.filter((i) => !done.includes(i));
    for (const item of done) {
      p.refurbStock += 1;
      this.emit('recovery_done', `${ROCKETS[item.rocketId].name} 一级助推器翻新完成，已入库可复用`, '#3CE39A');
    }
    this.fx.recoveryDoneSeq += done.length;
  }

  // =========================================================================
  // Manual interactions
  // =========================================================================

  tapPad(pad: PadId = 'pad1'): ActionResult {
    const state = this.state;
    if (!this.isPadOperational(pad)) return { ok: false, reason: '工位尚未启用' };
    const slot = state.pipeline.pads[padKey(pad)];
    this.fx.tap = { pad, seq: ++this.fx.tapSeq, at: state.gameTimeSec };
    if (slot.rocketOnPad) {
      const before = slot.prepProgress;
      slot.prepProgress = Math.min(1, slot.prepProgress + INDUSTRY.tapPrepBoost);
      this.emit('info', `手动整备加速 +${Math.round((slot.prepProgress - before) * 100)}%`, '#47D1FF');
      this.invalidate();
      return { ok: true };
    }
    // 手工装配阶段：点击发射坪直接推进装配并焊接火花
    if (!state.facilities.vab.built && state.activeRocket === 'T1') {
      const need = ROCKETS.T1.partsNeeded;
      const room = Math.max(0, need - slot.buildParts);
      const take = Math.min(room, INDUSTRY.tapBuildBoost * 2.2, state.pipeline.partsBuffer);
      if (take > 0) {
        state.pipeline.partsBuffer -= take;
        slot.buildParts += take;
        if (slot.buildParts >= need - 1e-9) {
          this.loadPad(slot, 'T1');
          this.fx.kit = { at: state.gameTimeSec, rocketId: 'T1' };
          this.emit('info', '探空一号手工装配完成，开始检查与加注', '#47D1FF');
        } else {
          this.emit('info', `手工装配 +${Math.round((take / need) * 100)}%`, '#47D1FF');
        }
      } else if (state.pipeline.partsBuffer < 1 && room > 1e-9) {
        // 无库存部件时，用点击直接推动手工车间产出
        state.pipeline.manualWorkshopProgress += INDUSTRY.tapWorkshopBoost;
        this.pumpManualWorkshop(0);
        this.emit('info', '手工车间加速运转', '#47D1FF');
      }
      this.invalidate();
      return { ok: true };
    }
    this.emit('info', '发射坪待命中，等待新的整箭出库', '#7A9AB8');
    return { ok: true };
  }

  /** 队列手动点火：先启动摆臂收回保持窗口，结束后自动升空。 */
  requestLaunch(pad: PadId = 'pad1'): ActionResult {
    const state = this.state;
    if (!this.isPadOperational(pad)) return { ok: false, reason: '该工位尚未启用，需研发「双工位并行发射」' };
    const slot = state.pipeline.pads[padKey(pad)];
    if (!slot.rocketOnPad || !slot.rocketId) return { ok: false, reason: '发射坪上尚无待发火箭' };
    const def = ROCKETS[slot.rocketId];
    if (slot.prepProgress < 1 - 1e-9) return { ok: false, reason: '发射前检查尚未完成，请点击发射坪加速整备' };
    if (slot.fuelLoaded < def.fuelNeeded - 1e-6) return { ok: false, reason: '推进剂加注尚未完成' };
   // 当流动资金低于发射成本时，航天局应急基金补足差额，确保产业链不会因现金不足而停摆。
    slot.launchQueued = true;
    slot.countdownSec = COUNTDOWN_MANUAL_SEC;
    slot.countdownManual = true;
    this.emit('info', `${def.name} 点火程序启动 · 机械摆臂收回中`, '#F2B84B');
    return { ok: true };
  }

  /** 统一报价入口：UI、结算与 QA 共用同一份可靠性/保险/押金快照。 */
  launchQuote(rocketId: RocketId = this.state.activeRocket): LaunchQuote {
    return quoteLaunch(this.state, rocketId, this.stats());
  }

  /** 资金抢修报价：按待修时长占本次检修的比例递减，测试/正式经济沿用同一成本倍率。 */
  maintenanceRushCost(pad: PadId = 'pad1'): number {
    const m = this.state.pipeline.pads[pad].maintenance;
    if (!m) return 0;
    const ratio = clamp(m.remainingSec / Math.max(1, m.totalSec), 0, 1);
    const base = rocketLaunchCost(this.state, m.rocketId ?? this.state.activeRocket, false, this.stats());
    return Math.max(1, Math.round(base * (0.45 + 0.55 * ratio)));
  }

  /** 检修支路 A：支付流动资金立即抢修，不改变事故学习、历史声誉或已获得的黑匣子。 */
  rushRepairPad(pad: PadId = 'pad1'): ActionResult {
    const slot = this.state.pipeline.pads[pad];
    if (!slot.maintenance) return { ok: false, reason: '当前没有需要抢修的事故工位' };
    const cost = this.maintenanceRushCost(pad);
    if (this.state.cash + 1e-9 < cost) return { ok: false, reason: `流动资金不足，资金抢修需要 ${fmtNum(cost)}` };
    this.state.cash -= cost;
    slot.maintenance = null;
    this.emit('info', `资金抢修完成 · 支付 ${fmtNum(cost)}，${pad === 'pad1' ? '1 号' : '2 号'}工位立即重新开放整备`, '#3CE39A');
    this.invalidate();
    return { ok: true, message: `已支付 ${fmtNum(cost)} 完成抢修，工位立即复工` };
  }

  /** 检修支路 B：激励回调立即清理事故现场，不扣现金；等待自然倒计时仍由 pumpFlights 处理。 */
  clearMaintenanceWithIncentive(pad: PadId = 'pad1'): ActionResult {
    const slot = this.state.pipeline.pads[pad];
    if (!slot.maintenance) return { ok: false, reason: '当前没有需要清理的事故工位' };
    const sec = Math.ceil(slot.maintenance.remainingSec);
    slot.maintenance = null;
    this.emit('info', `激励回调成功 · 事故现场已清理，节省 ${sec}s 等待，工位立即复工`, '#47D1FF');
    this.invalidate();
    return { ok: true, message: `激励立即清理完成，节省 ${sec}s 等待` };
  }

  /** 立即点火：先扣款、采样并进入飞行时序；收入与损失只在终局结算。 */
  firePad(pad: PadId = 'pad1', manual = false): ActionResult {
    const state = this.state;
    if (!this.isPadOperational(pad)) return { ok: false, reason: '工位尚未启用' };
    const slot = state.pipeline.pads[padKey(pad)];
    const rid = slot.rocketId;
    if (!slot.rocketOnPad || !rid) return { ok: false, reason: '发射坪上尚无待发火箭' };
    if (slot.flight || slot.maintenance) return { ok: false, reason: '工位正在执行发射或事故检修' };
    const def = ROCKETS[rid];
    if (slot.prepProgress < 1 - 1e-9 || slot.fuelLoaded < def.fuelNeeded - 1e-6) {
      return { ok: false, reason: '整备或加注尚未完成' };
    }
    const s = this.stats();
    const quote = quoteLaunch(state, rid, s);
    const risk = RISK_TIERS[quote.riskTier as RiskTier] ?? RISK_TIERS[0];
    const roll = nextRandom(state);
    // 新档前两发静默保底：常规档（riskTier 0）必成，让新玩家 60 秒内跑通
    // 「点火 → 升空赚钱 → 建造航材厂」。掷骰照常推进，随机序列与长线曲线不变，
    // 界面上也不显示任何保底字样。
    const firstLaunchGrace = state.launchesTotal < 2 && quote.riskTier === 0;
    const success = firstLaunchGrace ? true : roll < quote.reliability;
    const reasons = [
      '一级发动机涡轮泵压力异常，推力不足',
      '跨声速段姿控漂移，触发自主终止',
      '级间分离火工品未按时序动作',
      '二级推进剂管路泄漏，轨道注入失败',
      '航电总线掉电，载荷未能入轨',
    ];
    const failureReason = success ? '' : reasons[Math.min(reasons.length - 1, Math.max(0, Math.floor(((roll - quote.reliability) / Math.max(1e-9, 1 - quote.reliability)) * reasons.length)))];
    // 航天局过桥周转金：现金不足时只补足本次点火缺口，成功入轨后从营收中连本带 5% 手续费归还。
    const paidNow = Math.min(state.cash, quote.totalUpfront);
    const emergencyLoan = Math.max(0, quote.totalUpfront - paidNow);
    state.cash -= paidNow;
    if (emergencyLoan > 0) this.emit('info', `航天局过桥周转金垫付 ${fmtNum(emergencyLoan)}，入轨后归还`, '#F2B84B');
    if (quote.usedReuse) state.pipeline.refurbStock = Math.max(0, state.pipeline.refurbStock - 1);
    const flight: ActiveFlight = {
      id: `fl-${state.launchesTotal + 1}-${rid}`,
      pad,
      rocketId: rid,
      startedAt: state.gameTimeSec,
      durationSec: quote.flightSec,
      elapsedSec: 0,
      success,
      failureReason,
      riskTier: quote.riskTier as RiskTier,
      protocol: state.protocol,
      weather: quote.weatherId as WeatherId,
      reliability: quote.reliability,
      manual,
      insured: quote.insured,
      insurancePremium: quote.insurancePremium,
      launchCost: quote.cost,
      deposit: quote.deposit,
      penaltyRate: risk.penaltyRate,
      grossRevenue: Math.round(quote.revenue * (manual ? 1 + risk.manualBonus : 1)),
      science: quote.science,
      rep: quote.rep,
      reused: quote.usedReuse,
      reuseDiscount: quote.usedReuse ? s.reuseDiscount : 0,
      repLossOnFailure: quote.repLossOnFailure,
      blackBoxScience: quote.blackBoxScience,
      emergencyLoan,
    };
    slot.rocketOnPad = false;
    slot.rocketId = null;
    slot.fuelLoaded = 0;
    slot.prepProgress = 0;
    slot.buildParts = 0;
    slot.holdSec = 0;
    slot.launchQueued = false;
    slot.countdownSec = 0;
    slot.countdownManual = false;
    slot.cooldown = 0;
    slot.flight = flight;
    state.launchesTotal += 1;
    state.launchesByRocket[rid] = (state.launchesByRocket[rid] ?? 0) + 1;
    state.rockets[rid].launches += 1;
    const seq = ++this.launchSeq;
    this.fx.launch = { pad, rocketId: rid, seq, at: state.gameTimeSec, manual };
    this.fx.launchSeq = seq;
    this.fx.launchCount += 1;
    this.emit('launch', `${manual ? '手动点火' : '自动发射'} · ${def.name} 升空｜遥测在轨 · 预估可靠度 ${(quote.reliability * 100).toFixed(1)}%`, '#F2B84B');
    this.invalidate();
    return { ok: true, message: '已点火，飞行遥测中' };
  }

  private pumpFlights(dt: number): void {
    const state = this.state;
    for (const pad of PAD_IDS) {
      const slot = state.pipeline.pads[padKey(pad)];
      if (slot.flight) {
        slot.flight.elapsedSec += dt;
        if (slot.flight.elapsedSec >= slot.flight.durationSec - 1e-9) this.settleFlight(pad, slot.flight);
        continue;
      }
      if (slot.maintenance) {
        slot.maintenance.remainingSec = Math.max(0, slot.maintenance.remainingSec - dt);
        if (slot.maintenance.remainingSec <= 1e-9) {
          this.emit('info', `${pad === 'pad1' ? '1 号' : '2 号'}工位事故检修完成，重新开放整备`, '#3CE39A');
          slot.maintenance = null;
          slot.cooldown = 0;
        }
      }
    }
  }

  private settleFlight(pad: PadId, flight: ActiveFlight): void {
    const state = this.state;
    const slot = state.pipeline.pads[padKey(pad)];
    const s = this.stats();
    const def = ROCKETS[flight.rocketId];
    const mgmt = state.management;
    slot.flight = null;
    slot.cooldown = s.padCooldown[pad];
    state.flags.maxReliabilityEver = Math.max(state.flags.maxReliabilityEver ?? 0, flight.reliability);
    let recovered = false;
    let contractsAdvanced = 0;
    let expeditionTons = 0;
    let summary: LaunchSummary;
    if (flight.success) {
      const revenue = flight.grossRevenue;
      const loanRepay = flight.emergencyLoan ? Math.round(flight.emergencyLoan * 1.05) : 0;
      state.cash += revenue + flight.deposit - loanRepay;
      state.science += flight.science;
      this.addReputation(flight.rep, false);
      mgmt.successStreak += 1;
      mgmt.bestSuccessStreak = Math.max(mgmt.bestSuccessStreak, mgmt.successStreak);
      mgmt.totalSuccesses += 1;
      state.launchesSucceeded += 1;
      const manualBonus = revenue - Math.round(revenue / (flight.manual ? 1 + (RISK_TIERS[flight.riskTier]?.manualBonus ?? 0) : 1));
      mgmt.manualSuccessBonus += flight.manual ? manualBonus : 0;
      recovered = this.tryAutoRecover(flight.rocketId, s);
      contractsAdvanced = this.advanceContracts(flight.rocketId, s);
      expeditionTons = this.advanceExpeditions(flight.rocketId, s);
      const netCash = revenue - flight.launchCost - flight.insurancePremium - loanRepay;
      summary = {
        rocketId: flight.rocketId, revenue, cost: flight.launchCost, netCash, science: flight.science, rep: flight.rep,
        reused: flight.reused, reuseDiscount: flight.reuseDiscount, recovered, manual: flight.manual, pad, at: state.gameTimeSec,
        contractsAdvanced, expeditionTons, success: true, outcome: 'success', failureReason: '', grossRevenue: revenue,
        riskTier: flight.riskTier, weather: flight.weather, protocol: flight.protocol, reliability: flight.reliability,
        insurancePayout: 0, penalty: 0, depositForfeited: 0, repLoss: 0, blackBoxScience: 0, maintenanceSec: 0, manualBonus, emergencyLoan: flight.emergencyLoan ?? 0,
      };
      this.emit('flight', `入轨成功 · ${def.name} 载荷分离｜营收 +${fmtNum(revenue)} · 净收益 ${netCash >= 0 ? '+' : ''}${fmtNum(netCash)}${recovered ? ' · 一级回收成功' : ''}`, '#3CE39A');
    } else {
      const payout = flight.insured ? Math.round(flight.launchCost * INSURANCE_PAYOUT_RATE) : 0;
      const penalty = flight.insured ? 0 : Math.min(Math.max(0, state.cash), Math.round(flight.launchCost * flight.penaltyRate));
      state.cash += payout - penalty;
      const repLoss = Math.min(state.reputation, flight.repLossOnFailure);
      state.reputation -= repLoss;
      const blackBox = Math.max(1, Math.round(flight.blackBoxScience));
      state.science += blackBox;
      mgmt.successStreak = 0;
      mgmt.totalFailures += 1;
      mgmt.accidents += 1;
      mgmt.blackBoxes += 1;
      if (flight.insured) { mgmt.insuredLosses += 1; mgmt.insurancePayoutTotal += payout; }
      state.launchesFailed += 1;
      const maintenanceSec = Math.round(Math.min(MAINTENANCE_MAX_SEC, Math.max(MAINTENANCE_MIN_SEC, MAINTENANCE_MIN_SEC + def.tier * 2.2 + flight.riskTier * 4)));
      slot.maintenance = { totalSec: maintenanceSec, remainingSec: maintenanceSec, reason: flight.failureReason, rocketId: flight.rocketId, startedAt: state.gameTimeSec };
      const netCash = -flight.launchCost - flight.insurancePremium - penalty + payout;
      summary = {
        rocketId: flight.rocketId, revenue: 0, cost: flight.launchCost, netCash, science: blackBox, rep: -repLoss,
        reused: flight.reused, reuseDiscount: flight.reuseDiscount, recovered: false, manual: flight.manual, pad, at: state.gameTimeSec,
        contractsAdvanced: 0, expeditionTons: 0, success: false, outcome: 'failed', failureReason: flight.failureReason,
        grossRevenue: 0, riskTier: flight.riskTier, weather: flight.weather, protocol: flight.protocol, reliability: flight.reliability,
        insurancePayout: payout, penalty, depositForfeited: flight.deposit, repLoss, blackBoxScience: blackBox, maintenanceSec, manualBonus: 0, emergencyLoan: flight.emergencyLoan ?? 0,
      };
      this.emit('accident', `发射失利 · ${def.name}｜${flight.failureReason} · 黑匣子回收 +${blackBox} 科研${payout > 0 ? ` · 保险赔付 +${fmtNum(payout)}` : ''}${flight.deposit > 0 ? ' · 风险押金已扣' : ''}`, '#FF8B5C');
    }
    state.lastLaunch = summary;
    this.consumeLaunchModifiers();
    this.checkAchievements();
    this.updateQualification();
    this.invalidate();
  }

  // =========================================================================
  // V3 经营管理：抉择事件、规程、风险、保险、成就
  // =========================================================================

  private updateManagement(): void {
    const state = this.state;
    const m = state.management;
    m.modifiers = m.modifiers.filter((x) => (x.untilSec === null || x.untilSec > state.gameTimeSec) && (x.launchesLeft === null || x.launchesLeft > 0));
    if (m.activeEvent) {
      if (state.gameTimeSec >= m.activeEvent.expiresAtSec) {
        const def = MANAGEMENT_EVENT_MAP[m.activeEvent.id];
        m.activeEvent = null;
        m.nextEventAtSec = state.gameTimeSec + 70;
        this.emit('info', `经营事件「${def?.title ?? ''}」窗口已关闭，团队按常规流程执行`, '#7A9AB8');
      }
      return;
    }
    if (state.gameTimeSec < m.nextEventAtSec) return;
    const stage = FACILITY_ORDER.filter((id) => state.facilities[id].built).length - 1;
    const pool = MANAGEMENT_EVENTS.filter((e) => e.minStage <= stage && !m.eventHistory.some((h) => h.id === e.id && state.gameTimeSec - h.at < 900));
    if (pool.length === 0) return;
    const pick = pool[Math.floor(nextRandom(state) * pool.length) % pool.length];
    m.activeEvent = { id: pick.id, offeredAtSec: state.gameTimeSec, expiresAtSec: state.gameTimeSec + 150 };
    this.emit('event', `经营抉择 · ${pick.title}｜${pick.source} 发来协办方案，150 秒内决定`, pick.color);
  }

  private consumeLaunchModifiers(): void {
    const m = this.state.management;
    for (const mod of m.modifiers) {
      if (mod.launchesLeft !== null) mod.launchesLeft -= 1;
    }
    m.modifiers = m.modifiers.filter((x) => (x.untilSec === null || x.untilSec > this.state.gameTimeSec) && (x.launchesLeft === null || x.launchesLeft > 0));
  }

  resolveManagementEvent(optionId: string): ActionResult {
    const state = this.state;
    const m = state.management;
    const offer = m.activeEvent;
    if (!offer) return { ok: false, reason: '当前没有待决经营事件' };
    const def = MANAGEMENT_EVENT_MAP[offer.id];
    const opt = def?.options.find((o) => o.id === optionId);
    if (!opt) return { ok: false, reason: '该选项不存在或已失效' };
    if (state.gameTimeSec >= offer.expiresAtSec) return { ok: false, reason: '该经营事件已超时' };
    if (opt.cashPct) state.cash = Math.max(0, state.cash + state.cash * opt.cashPct);
    if (opt.cashFlat) state.cash = Math.max(0, state.cash + opt.cashFlat);
    if (opt.science) state.science = Math.max(0, state.science + opt.science);
    if (opt.rep) {
      if (opt.rep > 0) this.addReputation(opt.rep, false);
      else state.reputation = Math.max(0, state.reputation + opt.rep);
    }
    const affectsLaunch = opt.successBonus !== undefined || opt.revenueMult !== undefined || opt.prepMult !== undefined || opt.costMult !== undefined;
    if (affectsLaunch) {
      m.modifiers.push({
        id: `${def.id}:${opt.id}:${state.gameTimeSec}`,
        label: def.title,
        successBonus: opt.successBonus ?? 0,
        revenueMult: opt.revenueMult ?? 1,
        prepMult: opt.prepMult ?? 1,
        costMult: opt.costMult ?? 1,
        untilSec: opt.durationSec ? state.gameTimeSec + opt.durationSec : null,
        launchesLeft: opt.launches ?? null,
      });
    }
    m.eventHistory.push({ id: def.id, optionId: opt.id, at: state.gameTimeSec, result: opt.result });
    if (m.eventHistory.length > 40) m.eventHistory.shift();
    m.activeEvent = null;
    m.eventsResolved += 1;
    m.nextEventAtSec = state.gameTimeSec + 135;
    this.emit('event', `${def.title} · ${opt.label}｜${opt.result}`, def.color);
    this.invalidate();
    return { ok: true, message: opt.result };
  }

  skipManagementEvent(): ActionResult {
    const state = this.state;
    const m = state.management;
    if (!m.activeEvent) return { ok: false, reason: '当前没有待决经营事件' };
    const def = MANAGEMENT_EVENT_MAP[m.activeEvent.id];
    m.activeEvent = null;
    m.nextEventAtSec = state.gameTimeSec + 80;
    this.emit('info', `暂缓处理「${def?.title ?? '经营事件'}」，按常规流程继续`, '#7A9AB8');
    return { ok: true };
  }

  setProtocol(id: ProtocolId): ActionResult {
    if (!PROTOCOL_ORDER.includes(id)) return { ok: false, reason: '未知的发射规程' };
    this.state.protocol = id;
    this.invalidate();
    return { ok: true, message: `发射规程切换为「${PROTOCOLS[id].name}」` };
  }

  setRiskTier(tier: RiskTier): ActionResult {
    if (!RISK_TIER_ORDER.includes(tier)) return { ok: false, reason: '未知的风险档位' };
    this.state.riskTier = tier;
    this.invalidate();
    return { ok: true, message: `客户任务档位切换为「${RISK_TIERS[tier].name}」` };
  }

  setInsuranceEnabled(enabled: boolean): ActionResult {
    this.state.insuranceEnabled = !!enabled;
    this.invalidate();
    return { ok: true, message: `发射保险已${enabled ? '投保' : '退保'}` };
  }

  selectSkin(id: string): ActionResult {
    const skin = SKINS.find((x) => x.id === id);
    if (!skin) return { ok: false, reason: '未知涂装' };
    if (this.state.era < skin.minEra) return { ok: false, reason: `需达到第 ${skin.minEra} 纪元解锁「${skin.name}」` };
    this.state.activeSkinId = id;
    return { ok: true, message: `星港涂装切换为「${skin.name}」` };
  }

  /** 依据真实累计指标解锁 24 项成就；领取后才计入全局 +0.25%/项 永久加成。 */
  checkAchievements(): void {
    const state = this.state;
    const m = state.management;
    const s = this.stats();
    const stageCount = FACILITY_ORDER.filter((id) => state.facilities[id].built).length;
    const anyReliability = (threshold: number): boolean => stageCount >= 4 && ROCKET_ORDER.some((id) => id !== 'T1' && state.rockets[id]?.unlocked && rocketLaunchReliability(state, id, s, { ignoreRisk: true }) >= threshold);
    const grades = new Set(state.flags.challengeGrades ?? []);
    const cond: Record<string, boolean> = {
      first_success: state.launchesSucceeded >= 1,
      first_failure: state.launchesFailed >= 1,
      streak_5: m.bestSuccessStreak >= 5,
      streak_15: m.bestSuccessStreak >= 15,
      streak_30: m.bestSuccessStreak >= 30,
      accidents_5: m.totalFailures >= 5,
      accidents_20: m.totalFailures >= 20,
      reliability_90: anyReliability(0.9) && state.tech.length >= 5,
      phoenix_95: m.totalFailures >= 1 && anyReliability(0.95) && state.tech.length >= 8,
      reliability_96: anyReliability(0.96) && state.tech.length >= 10 && (state.flags.maxPartLevel ?? 0) >= 8,
      risk_1: m.highestRiskCleared >= 1,
      risk_2: m.highestRiskCleared >= 2,
      risk_3: m.highestRiskCleared >= 3,
      risk_4: m.highestRiskCleared >= 4,
      challenge_first: grades.has('S') || grades.has('A'),
      challenge_all: grades.size >= 4,
      recoveries_10: (state.flags.recoveriesTotal ?? 0) >= 10,
      blackbox_20: state.launchesSucceeded >= 20,
      insured_10: m.insuredLosses >= 10,
      stage4: state.facilities.cryo.built,
      t8: state.rockets.T8.unlocked,
      station_6: STATION_MODULE_ORDER.every((id) => state.station[id].built),
      europa: state.expeditions.europa_station.completed,
      tech_20: state.tech.length >= 20,
    };
    for (const def of ACHIEVEMENTS) {
      // R4：48 项成就 —— 旧 24 项沿用原判定，新增 24 项由 achievementProgress 统一判定。
      if (!cond[def.id]) {
        if (!NEW_ACHIEVEMENT_IDS.includes(def.id)) continue;
        const p = achievementProgress(def.id, state, s);
        if (!(p.cur >= p.target && p.target > 0)) continue;
      }
      const cur = state.achievements[def.id];
      if (cur?.unlocked) continue;
      state.achievements[def.id] = { unlocked: true, claimed: false, at: state.gameTimeSec };
      this.emit('achievement', `成就解锁 · ${def.title}｜${def.desc}，可前往任务页领取奖励`, def.color);
    }
  }

  claimAchievement(id: string): ActionResult {
    const state = this.state;
    const def = ACHIEVEMENT_MAP[id];
    const cur = state.achievements[id];
    if (!def) return { ok: false, reason: '未知成就' };
    if (!cur?.unlocked) return { ok: false, reason: '尚未达成该成就' };
    if (cur.claimed) return { ok: false, reason: '该成就奖励已领取' };
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(def.reward.cash * s.incomeMult * s.medalBonus),
      science: Math.round(def.reward.science * s.incomeMult * s.medalBonus),
      rep: Math.round(def.reward.rep * s.incomeMult * s.medalBonus),
    };
    cur.claimed = true;
    cur.claimedAt = state.gameTimeSec;
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    this.emit('achievement', `成就奖励 · ${def.title}｜+${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研 · 永久全局产出 +0.25%`, def.color);
    this.invalidate();
    return { ok: true, rewards, message: def.title };
  }

  private tryAutoRecover(rid: RocketId, s: DerivedStats): boolean {
    const state = this.state;
    const def = ROCKETS[rid];
    if (!def.reusable || !state.facilities.asds.built || s.refurbSpeed <= 0) return false;
    if (state.pipeline.refurbQueue.length >= s.refurbDockSlots) return false;
    const avionics = state.rockets[rid].parts.fins ?? 0;
    const chance = clamp(s.recoveryChance + INDUSTRY.rocketAvionicsRecoveryPerLv * avionics, 0, 0.95);
    if (nextRandom(state) >= chance) return false;
    const item: RefurbItem = {
      id: `rf-${state.launchesTotal}-${rid}`,
      rocketId: rid,
      neededSec: INDUSTRY.refurbBaseSec + def.tier * INDUSTRY.refurbPerTierSec,
      progressSec: 0,
      source: 'auto',
    };
    state.pipeline.refurbQueue.push(item);
    state.flags.recoveriesTotal = (state.flags.recoveriesTotal ?? 0) + 1;
    this.fx.recoverySeq += 1;
    this.emit('recovery_queued', `${def.name} 一级助推器垂直回收成功，进入翻新队列`, '#3CE39A');
    return true;
  }

  private advanceContracts(rid: RocketId, s: DerivedStats): number {
    const state = this.state;
    const def = ROCKETS[rid];
    const tons = rocketPayloadTons(state, rid, s);
    let advanced = 0;
    for (const c of state.contracts) {
      if (c.status !== 'active') continue;
      // 具备更高运力等级的火箭可承接低等级轨道的商业合同；仍校验等级与单次有效载荷。
      const tagOk = c.tag === 'any' || def.tags.includes(c.tag) || def.tier >= c.minTier;
      if (!tagOk || def.tier < c.minTier || tons + 1e-9 < c.minPayloadTons) continue;
      const inc = (1 + 0.5 * Math.max(0, def.tier - c.minTier)) * (1 + s.contractProgressBonus);
      c.progress = Math.min(c.count, c.progress + inc);
      advanced += 1;
      if (c.progress >= c.count - 1e-9 && c.status === 'active') {
        c.progress = c.count;
        c.status = 'completed';
        this.fx.contractDoneSeq += 1;
        this.emit('contract', `合同达成：${c.title} · 可领取奖励`, '#F2B84B');
      }
    }
    return advanced;
  }

  private advanceExpeditions(rid: RocketId, s: DerivedStats): number {
    const state = this.state;
    const rocket = ROCKETS[rid];
    let added = 0;
    for (const id of EXPEDITION_ORDER) {
      const st = state.expeditions[id];
      if (st.completed) continue;
      if (expeditionUnlockReason(state, id) !== null) break;
      const def = EXPEDITIONS[id];
      if (rocket.tier < def.minTier) break;
      const payload = rocketPayloadTons(state, rid, s);
      st.tons = Math.min(def.requiredTons, st.tons + payload);
      added = payload;
      const cum = [def.segmentWeights[0], def.segmentWeights[0] + def.segmentWeights[1], 1];
      let seg = 0;
      for (const th of cum) if (st.tons >= th * def.requiredTons - 1e-9) seg += 1;
      if (seg > st.segmentsBuilt) {
        st.segmentsBuilt = seg;
        this.emit('expedition', `${def.name} · 第 ${seg}/3 段舱体入轨对接（${st.tons.toFixed(1)} / ${def.requiredTons} 吨）`, '#47D1FF');
      }
      if (st.tons >= def.requiredTons - 1e-9 && !st.completed) {
        st.completed = true;
        st.segmentsBuilt = 3;
        const cash = Math.round(def.rewardCash * s.incomeMult * s.medalBonus);
        const science = Math.round(def.rewardScience * s.scienceMult * s.incomeMult);
        const rep = Math.round(def.rewardRep * s.repMult * s.incomeMult);
        state.cash += cash;
        state.science += science;
        this.addReputation(rep, false);
        this.emit('expedition', `星际里程碑达成：${def.name}！获得 ${fmtNum(cash)} 资金 · ${fmtNum(science)} 科研 · ${fmtNum(rep)} 声誉｜${def.passiveBonusText}`, '#3CE39A');
      }
      break;
    }
    return added;
  }

  // =========================================================================
  // Reputation & qualification
  // =========================================================================

  addReputation(delta: number, check = true): void {
    if (!(delta > 0)) return;
    this.state.reputation += delta;
    this.state.totalReputation += delta;
    if (check) this.updateQualification();
  }

  updateQualification(): void {
    const state = this.state;
    const level = qualificationLevelFor(state.totalReputation);
    if (level !== state.qualificationLevel) {
      const prev = state.qualificationLevel;
      state.qualificationLevel = level;
      if (level > prev) {
        this.emit(
          'info',
          `航天局资质晋升 Lv.${level} · ${QUALIFICATION_TITLES[level - 1] ?? ''}：解锁更高溢价商业客户`,
          '#F2B84B',
        );
      }
      this.invalidate();
    }
  }

  // =========================================================================
  // Contracts
  // =========================================================================

  claimContract(id: string): ActionResult {
    const state = this.state;
    const contract = state.contracts.find((c) => c.id === id);
    if (!contract) return { ok: false, reason: '合同不存在' };
    if (contract.status !== 'completed') {
      return { ok: false, reason: contract.status === 'expired' ? '紧急窗口已过期' : '合同目标尚未达成' };
    }
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(contract.rewardCash * s.contractRewardMult * s.medalBonus * s.incomeMult),
      science: Math.round(
        contract.rewardScience *
          (1 + (s.scienceMult / s.medalBonus - 1)) *
          s.medalBonus *
          s.incomeMult,
      ),
      rep: Math.round(contract.rewardRep * s.repMult * s.incomeMult),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    const activeIds = state.contracts.filter((c) => c.id !== id && c.status === 'active').map((c) => c.templateId);
    const slotIdx = state.contracts.findIndex((c) => c.id === id);
    const fresh = rollContract(state, { excludeIds: activeIds });
    state.contracts[slotIdx] = fresh;
    this.emit('contract', `领取合同「${contract.title}」：+${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研 · +${fmtNum(rewards.rep)} 声誉`, '#F2B84B');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards, message: `已领取并轮转新合同：${fresh.title}` };
  }

  // =========================================================================
  // Facilities
  // =========================================================================

  facilityStatus(id: FacilityId): { canBuild: boolean; reason: string | null; built: boolean; cost: { cash: number; science: number } } {
    const state = this.state;
    const def = FACILITIES[id];
    const built = state.facilities[id].built;
    const cost = facilityUnlockCost(state, id, this.economy);
    if (built) return { canBuild: false, reason: '已建成', built, cost };
    const idx = FACILITY_ORDER.indexOf(id);
    if (idx > 0 && !state.facilities[FACILITY_ORDER[idx - 1]].built) {
      return { canBuild: false, reason: `需先建成「${FACILITIES[FACILITY_ORDER[idx - 1]].name}」`, built, cost };
    }
    if (def.unlock.tech) {
      for (const t of def.unlock.tech) {
        if (!state.tech.includes(t)) return { canBuild: false, reason: `需研发「${TECH_MAP[t]?.name ?? t}」`, built, cost };
      }
    }
    if (state.totalReputation < def.unlock.rep) {
      return { canBuild: false, reason: `累计声誉不足（${Math.floor(state.totalReputation)} / ${def.unlock.rep}）`, built, cost };
    }
    if (state.cash < cost.cash) return { canBuild: false, reason: `资金不足（需 ${fmtNum(cost.cash)}）`, built, cost };
    if (state.science < cost.science) return { canBuild: false, reason: `科研点不足（需 ${fmtNum(cost.science)}）`, built, cost };
    return { canBuild: true, reason: null, built, cost };
  }

  buildFacility(id: FacilityId): ActionResult {
    const st = this.state;
    const def = FACILITIES[id];
    const status = this.facilityStatus(id);
    if (!status.canBuild) {
      if (status.built) return { ok: false, reason: `${def.name} 已建成` };
      return { ok: false, reason: status.reason ?? '暂时无法建造' };
    }
    st.cash -= status.cost.cash;
    st.science -= status.cost.science;
    st.facilities[id].built = true;
    if (id === 'factory') st.flags.firstFactoryBuilt = true;
    this.fx.build = { id, at: st.gameTimeSec };
    this.fx.upgradeAt = st.gameTimeSec;
    const milestone = STAGE_MILESTONE_CHESTS[def.stage];
    this.emit('build', `Stage ${def.stage} · ${def.name} 建成投产！${milestone ? '阶段宝箱已可领取' : ''}`, '#F2B84B');
    if (id === 'pad2_deep') this.emit('info', '2 号重型工位已就绪；研发「双工位并行发射」后可双工位并行整备', '#47D1FF');
    this.invalidate();
    return { ok: true, message: `${def.name} 建成` };
  }

  facilityTrackStatus(id: FacilityId, trackIdx: number): { canUpgrade: boolean; reason: string | null; cost: number; level: number; maxLevel: number } {
    const state = this.state;
    const def = FACILITIES[id];
    const track = def.tracks[trackIdx];
    const level = state.facilities[id].tracks[track.id] ?? 0;
    const maxLevel = trackMaxLevel(state, track.maxLevel);
    const cost = trackUpgradeCost(state, id, trackIdx, this.economy);
    if (!state.facilities[id].built) return { canUpgrade: false, reason: '设施尚未建成', cost, level, maxLevel };
    if (level >= maxLevel) return { canUpgrade: false, reason: '已满级', cost, level, maxLevel };
    if (state.cash < cost) return { canUpgrade: false, reason: `资金不足（需 ${fmtNum(cost)}）`, cost, level, maxLevel };
    return { canUpgrade: true, reason: null, cost, level, maxLevel };
  }

  upgradeFacilityTrack(id: FacilityId, trackIdx: number): ActionResult {
    const status = this.facilityTrackStatus(id, trackIdx);
    const def = FACILITIES[id];
    const track = def.tracks[trackIdx];
    if (!status.canUpgrade) return { ok: false, reason: status.reason ?? '暂时无法升级' };
    const st = this.state;
    st.cash -= status.cost;
    const prev = status.level;
    st.facilities[id].tracks[track.id] = prev + 1;
    this.fx.upgradeAt = st.gameTimeSec;
    this.emit('upgrade', `${def.shortName} · ${track.name} 升至 Lv.${prev + 1}`, '#47D1FF');
    if (id === 'vab' && track.id === 'concurrency' && (prev + 1 === INDUSTRY.vabStationThresholds[0] || prev + 1 === INDUSTRY.vabStationThresholds[1])) {
      this.emit('info', `VAB 解锁第 ${(prev + 1 === INDUSTRY.vabStationThresholds[0] ? 2 : 3)} 总装工位！`, '#F2B84B');
    }
    if (id === 'asds' && track.id === 'capacity' && (prev + 1 === INDUSTRY.asdsDockThresholds[0] || prev + 1 === INDUSTRY.asdsDockThresholds[1])) {
      this.emit('info', `翻新船坞扩容至 ${(prev + 1 === INDUSTRY.asdsDockThresholds[0] ? 3 : 4)} 个泊位`, '#F2B84B');
    }
    this.invalidate();
    return { ok: true, message: `${track.name} → Lv.${prev + 1}` };
  }

  facilityTrackBatchStatus(id: FacilityId, trackIdx: number, count: number | 'max'): { total: number; levels: number; affordable: boolean } {
    const st = this.state;
    if (!st.facilities[id].built || !FACILITIES[id].tracks[trackIdx]) return { total: 0, levels: 0, affordable: false };
    const r = trackBatchUpgradeCost(st, id, trackIdx, count, this.economy);
    return { ...r, affordable: r.levels > 0 && st.cash >= r.total };
  }

  /** 1 / 5 / 10 / MAX 批量升级：一次校验总价、一次扣款、一次结算多个等级。 */
  upgradeFacilityTrackBatch(id: FacilityId, trackIdx: number, count: number | 'max'): ActionResult {
    const st = this.state;
    const def = FACILITIES[id];
    const track = def.tracks[trackIdx];
    if (!track || !st.facilities[id].built) return { ok: false, reason: '设施尚未建成' };
    const { total, levels } = trackBatchUpgradeCost(st, id, trackIdx, count, this.economy);
    if (levels <= 0) return { ok: false, reason: '已达最高等级' };
    if (st.cash < total) return { ok: false, reason: `资金不足（批量升级需 ${fmtNum(total)}）` };
    const prev = st.facilities[id].tracks[track.id] ?? 0;
    st.cash -= total;
    st.facilities[id].tracks[track.id] = prev + levels;
    this.fx.upgradeAt = st.gameTimeSec;
    const nextMile = (Math.floor(prev / 10) + 1) * 10;
    const reached = prev < nextMile && prev + levels >= nextMile;
    this.emit('upgrade', `${def.shortName} · ${track.name} Lv.${prev} → Lv.${prev + levels}${reached ? ' · 里程碑达成，产出 ×1.7' : ''}`, '#47D1FF');
    st.flags.maxFacilityLevel = Math.max(st.flags.maxFacilityLevel ?? 0, prev + levels);
    this.invalidate();
    return { ok: true, message: `升级 ${levels} 级，支出 ${fmtNum(total)}` };
  }

  partBatchUpgradeStatus(id: RocketId, partIdx: number, count: number | 'max'): { total: number; levels: number; affordable: boolean } {
    const st = this.state;
    const r = partBatchUpgradeCost(st, id, partIdx, count, this.economy);
    return { ...r, affordable: st.rockets[id].unlocked && r.levels > 0 && st.cash >= r.total };
  }

  upgradeRocketPartBatch(id: RocketId, partIdx: number, count: number | 'max'): ActionResult {
    const st = this.state;
    const part = ROCKETS[id].parts[partIdx];
    if (!part || !st.rockets[id].unlocked) return { ok: false, reason: '尚未解锁该火箭' };
    const { total, levels } = partBatchUpgradeCost(st, id, partIdx, count, this.economy);
    if (levels <= 0) return { ok: false, reason: '已达最高等级' };
    if (st.cash < total) return { ok: false, reason: `资金不足（批量升级需 ${fmtNum(total)}）` };
    const prev = st.rockets[id].parts[part.id];
    st.cash -= total;
    st.rockets[id].parts[part.id] = prev + levels;
    this.fx.upgradeAt = st.gameTimeSec;
    this.emit('upgrade', `${ROCKETS[id].name} · ${part.name} Lv.${prev} → Lv.${prev + levels}`, '#47D1FF');
    st.flags.maxPartLevel = Math.max(st.flags.maxPartLevel ?? 0, prev + levels);
    this.invalidate();
    return { ok: true, message: `升级 ${levels} 级，支出 ${fmtNum(total)}` };
  }

  // =========================================================================
  // Rockets
  // =========================================================================

  rocketStatus(id: RocketId): { canUnlock: boolean; reason: string | null; unlocked: boolean; cost: { cash: number; science: number } } {
    const state = this.state;
    const def = ROCKETS[id];
    const unlocked = state.rockets[id].unlocked;
    const cost = rocketUnlockCost(id, this.economy);
    if (unlocked) return { canUnlock: false, reason: '已解锁', unlocked, cost };
    if (def.unlock.requiresRocket && !state.rockets[def.unlock.requiresRocket].unlocked) {
      return { canUnlock: false, reason: `需先解锁「${ROCKETS[def.unlock.requiresRocket].name}」`, unlocked, cost };
    }
    const stageFacility = rocketStageRequirement(id);
    if (stageFacility && !state.facilities[stageFacility].built) {
      return { canUnlock: false, reason: `需先建成「${FACILITIES[stageFacility].name}」`, unlocked, cost };
    }
    for (const t of def.unlock.tech) {
      if (!state.tech.includes(t)) return { canUnlock: false, reason: `需研发「${TECH_MAP[t]?.name ?? t}」`, unlocked, cost };
    }
    if (state.totalReputation < def.unlock.rep) {
      return { canUnlock: false, reason: `累计声誉不足（${Math.floor(state.totalReputation)} / ${def.unlock.rep}）`, unlocked, cost };
    }
    if (state.cash < cost.cash) return { canUnlock: false, reason: `资金不足（需 ${fmtNum(cost.cash)}）`, unlocked, cost };
    if (state.science < cost.science) return { canUnlock: false, reason: `科研点不足（需 ${fmtNum(cost.science)}）`, unlocked, cost };
    return { canUnlock: true, reason: null, unlocked, cost };
  }

  unlockRocket(id: RocketId): ActionResult {
    const st = this.state;
    const status = this.rocketStatus(id);
    if (!status.canUnlock) {
      return { ok: false, reason: status.unlocked ? '已解锁' : status.reason ?? '暂时无法解锁' };
    }
    st.cash -= status.cost.cash;
    st.science -= status.cost.science;
    st.rockets[id].unlocked = true;
    st.activeRocket = id;
    this.emit('upgrade', `新型运载火箭解锁：T${ROCKETS[id].tier} ${ROCKETS[id].name} · 已设为现役`, '#F2B84B');
    this.invalidate();
    return { ok: true, message: `${ROCKETS[id].name} 解锁` };
  }

  selectRocket(id: RocketId): ActionResult {
    if (!this.state.rockets[id].unlocked) return { ok: false, reason: '尚未解锁该火箭' };
    if (this.state.activeRocket === id) return { ok: true };
    this.state.activeRocket = id;
    this.emit('info', `现役运载火箭切换为 T${ROCKETS[id].tier} ${ROCKETS[id].name}`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  partStatus(id: RocketId, partIdx: number): { canUpgrade: boolean; reason: string | null; cost: number; level: number; maxLevel: number; kmPerLevel: number; tier: number } {
    const state = this.state;
    const def = ROCKETS[id];
    const part = def.parts[partIdx];
    const level = state.rockets[id].parts[part.id];
    const cost = partUpgradeCost(state, id, partIdx, this.economy);
    const maxLevel = trackMaxLevel(state, part.maxLevel);
    const tier = partTierIndex(level);
    if (!state.rockets[id].unlocked) return { canUpgrade: false, reason: '尚未解锁该火箭', cost, level, maxLevel, kmPerLevel: part.kmPerLevel, tier };
    if (level >= maxLevel) return { canUpgrade: false, reason: '已满级', cost, level, maxLevel, kmPerLevel: part.kmPerLevel, tier };
    if (state.cash < cost) return { canUpgrade: false, reason: `资金不足（需 ${fmtNum(cost)}）`, cost, level, maxLevel, kmPerLevel: part.kmPerLevel, tier };
    return { canUpgrade: true, reason: null, cost, level, maxLevel, kmPerLevel: part.kmPerLevel, tier };
  }

  upgradeRocketPart(id: RocketId, partIdx: number): ActionResult {
    const state = this.state;
    const status = this.partStatus(id, partIdx);
    const part = ROCKETS[id].parts[partIdx];
    if (!status.canUpgrade) return { ok: false, reason: status.reason ?? '暂时无法升级' };
    state.cash -= status.cost;
    state.rockets[id].parts[part.id] = status.level + 1;
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('upgrade', `${ROCKETS[id].name} · ${part.name} 升至 Lv.${status.level + 1}`, '#47D1FF');
    state.flags.maxPartLevel = Math.max(state.flags.maxPartLevel ?? 0, status.level + 1);
    this.invalidate();
    return { ok: true };
  }

  // =========================================================================
  // R2 研发队列（槽位制：槽位 1 免费）
  // =========================================================================

  researchQueueStatus(): { slots: number; free: number; jobs: ResearchJob[] } {
    const q = this.state.research;
    return { slots: q.slots, free: Math.max(0, q.slots - q.jobs.length), jobs: q.jobs };
  }

  /** 部件研发：消耗科研点占用一个免费槽位，倒计时结束后部件 +1 级。 */
  enqueuePartResearch(id: RocketId, partIdx: number): ActionResult {
    const st = this.state;
    const part = ROCKETS[id].parts[partIdx];
    if (!part) return { ok: false, reason: '部件不存在' };
    if (!st.rockets[id].unlocked) return { ok: false, reason: '尚未解锁该火箭' };
    const q = st.research;
    if (q.jobs.length >= q.slots) return { ok: false, reason: '研发队列已满（等待当前项目完成）' };
    const level = st.rockets[id].parts[part.id];
    const maxLevel = trackMaxLevel(st, part.maxLevel);
    if (level >= maxLevel) return { ok: false, reason: '已达最高等级' };
    const scienceCost = Math.max(1, Math.ceil(partUpgradeCost(st, id, partIdx, this.economy) * 0.5));
    if (st.science < scienceCost) return { ok: false, reason: `科研点不足（需 ${fmtNum(scienceCost)}）` };
    st.science -= scienceCost;
    const totalSec = 30;
    q.jobs.push({ rocketId: id, partId: part.id, targetLevel: level + 1, totalSec, remainSec: totalSec, scienceCost });
    this.emit('tech', `研发队列 + ${ROCKETS[id].name} · ${part.name} Lv.${level + 1}`, '#29C7E8');
    this.invalidate();
    return { ok: true, message: `研发项目已入队（${totalSec}s）` };
  }

  /** 激励视频减时：把当前项目剩余时间直接清零（由 UI 层先完成广告回调）。 */
  skipResearchTimer(): ActionResult {
    const q = this.state.research;
    const job = q.jobs[0];
    if (!job) return { ok: false, reason: '当前没有研发项目' };
    job.remainSec = 0;
    this.invalidate();
    return { ok: true };
  }

  /** 推进研发队列倒计时；返回本次完成的项目数。 */
  private pumpResearch(dt: number): number {
    const q = this.state.research;
    if (q.jobs.length === 0) return 0;
    let done = 0;
    for (const job of q.jobs) job.remainSec = Math.max(0, job.remainSec - dt);
    for (let i = q.jobs.length - 1; i >= 0; i--) {
      const job = q.jobs[i];
      if (job.remainSec > 0) continue;
      const rocket = this.state.rockets[job.rocketId];
      const part = ROCKETS[job.rocketId].parts.find((p) => p.id === job.partId);
      if (rocket && part) {
        rocket.parts[job.partId] = Math.max(rocket.parts[job.partId], job.targetLevel);
        this.state.flags.maxPartLevel = Math.max(this.state.flags.maxPartLevel ?? 0, job.targetLevel);
        this.emit('upgrade', `${ROCKETS[job.rocketId].name} · ${part.name} 研发完成 Lv.${job.targetLevel}`, '#17C983');
        done++;
      }
      q.jobs.splice(i, 1);
    }
    if (done > 0) this.invalidate();
    return done;
  }

  // =========================================================================
  // Tech tree
  // =========================================================================

  techResearchStatus(id: string): { canResearch: boolean; reason: string | null; owned: boolean; cost: { cash: number; science: number } } {
    const state = this.state;
    const def = TECH_MAP[id];
    const cost = techCost(id, this.economy);
    if (!def) return { canResearch: false, reason: '未知科技', owned: false, cost };
    if (state.tech.includes(id)) return { canResearch: false, reason: '已研发', owned: true, cost };
    for (const req of def.requires) {
      if (!state.tech.includes(req)) {
        return { canResearch: false, reason: `需先研发「${TECH_MAP[req]?.name ?? req}」`, owned: false, cost };
      }
    }
    if (state.cash < cost.cash) return { canResearch: false, reason: `资金不足（需 ${fmtNum(cost.cash)}）`, owned: false, cost };
    if (state.science < cost.science) return { canResearch: false, reason: `科研点不足（需 ${fmtNum(cost.science)}）`, owned: false, cost };
    return { canResearch: true, reason: null, owned: false, cost };
  }

  researchTech(id: string): ActionResult {
    const state = this.state;
    const status = this.techResearchStatus(id);
    const def = TECH_MAP[id];
    if (!status.canResearch) return { ok: false, reason: status.reason ?? '暂时无法研发' };
    state.cash -= status.cost.cash;
    state.science -= status.cost.science;
    state.tech.push(id);
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('tech', `科技研发完成：${def.name} · ${def.effectText}`, '#47D1FF');
    if (id === 'dual_pad_ops' && state.facilities.pad2_deep.built) {
      this.emit('info', '2 号重型工位已激活：双工位并行整备启动！', '#F2B84B');
    }
    this.invalidate();
    return { ok: true, message: `${def.name} 研发完成` };
  }

  // =========================================================================
  // Crew
  // =========================================================================

  crewRecruitStatus(id: string): { canRecruit: boolean; reason: string | null; recruited: boolean; cost: { cash: number; science: number } } {
    const state = this.state;
    const def = CREW[id];
    const cost = crewRecruitCost(id, this.economy);
    if (!def) return { canRecruit: false, reason: '未知乘员', recruited: false, cost };
    if (state.crew[id]?.recruited) return { canRecruit: false, reason: '已招募', recruited: true, cost };
    if (state.cash < cost.cash) return { canRecruit: false, reason: `资金不足（需 ${fmtNum(cost.cash)}）`, recruited: false, cost };
    if (state.science < cost.science) return { canRecruit: false, reason: `科研点不足（需 ${fmtNum(cost.science)}）`, recruited: false, cost };
    return { canRecruit: true, reason: null, recruited: false, cost };
  }

  recruitCrew(id: string): ActionResult {
    const state = this.state;
    const status = this.crewRecruitStatus(id);
    if (!status.canRecruit) return { ok: false, reason: status.reason ?? '暂时无法招募' };
    state.cash -= status.cost.cash;
    state.science -= status.cost.science;
    state.crew[id] = { recruited: true, level: 1, assignedSlot: null, post: null, specialty: null, specialtyLevel: 0 };
    // R4：招募即入册图鉴（永久全局加成），并发放开包资源。
    const codex = state.flags.crewCodex ?? [];
    const tierBefore = codexTier(codex.length).tier;
    if (!codex.includes(id)) codex.push(id);
    state.flags.crewCodex = codex;
    state.flags.crewCodexMult = codexBonus(codex.length);
    const tierAfter = codexTier(codex.length).tier;
    const pack: CrewRecruitPack = {
      crewId: id,
      crewName: CREW[id].name,
      cash: Math.round(status.cost.cash * 0.18),
      science: Math.round(status.cost.science * 0.2) + 4,
      rep: 3,
      trainingPoints: 1,
      codexTierUp: tierAfter > tierBefore,
    };
    state.cash += pack.cash;
    state.science += pack.science;
    this.addReputation(pack.rep, false);
    state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + pack.trainingPoints;
    this.lastCrewPack = pack;
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('crew', `专家加入星港：${CREW[id].name} · ${CREW[id].title}`, '#F2B84B');
    this.invalidate();
    return { ok: true, message: `${CREW[id].name} 加入星港` };
  }

  crewUpgradeStatus(id: string): { canUpgrade: boolean; reason: string | null; cost: number; level: number; maxLevel: number } {
    const state = this.state;
    const def = CREW[id];
    const st = state.crew[id];
    if (!def || !st) return { canUpgrade: false, reason: '未知乘员', cost: 0, level: 0, maxLevel: 0 };
    const cost = crewUpgradeCost(state, id, this.economy);
    if (!st.recruited) return { canUpgrade: false, reason: '尚未招募', cost, level: st.level, maxLevel: def.maxLevel };
    if (st.level >= def.maxLevel) return { canUpgrade: false, reason: '已满星', cost, level: st.level, maxLevel: def.maxLevel };
    if (state.cash < cost) return { canUpgrade: false, reason: `资金不足（需 ${fmtNum(cost)}）`, cost, level: st.level, maxLevel: def.maxLevel };
    return { canUpgrade: true, reason: null, cost, level: st.level, maxLevel: def.maxLevel };
  }

  upgradeCrew(id: string): ActionResult {
    const state = this.state;
    const status = this.crewUpgradeStatus(id);
    if (!status.canUpgrade) return { ok: false, reason: status.reason ?? '暂时无法升级' };
    state.cash -= status.cost;
    state.crew[id].level += 1;
    this.emit('crew', `${CREW[id].name} 星级提升至 ${state.crew[id].level}★`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  /** 派驻到指定岗位；不传 slot 时默认派驻到该专家最擅长的设施/发射任务，再次调用则撤下。 */
  assignCrew(id: string, slot?: CrewSlot): ActionResult {
    const state = this.state;
    const def = CREW[id];
    const st = state.crew[id];
    if (!def || !st || !st.recruited) return { ok: false, reason: '专家尚未招募' };
    if (slot === undefined) {
      if (st.assignedSlot) {
        st.assignedSlot = null;
        this.emit('info', `${def.name} 已撤下待命`, '#7A9AB8');
        this.invalidate();
        return { ok: true };
      }
      if (!isSlotUnlocked(state, def.preferredSlot)) return { ok: false, reason: `需先解锁派驻岗位：${def.preferredSlot}` };
      st.assignedSlot = def.preferredSlot;
    } else {
      if (!isSlotUnlocked(state, slot)) return { ok: false, reason: '目标岗位尚未解锁' };
      st.assignedSlot = slot;
    }
    this.emit('crew', `${def.name} 派驻至理想岗位，加成已生效`, '#3CE39A');
    this.invalidate();
    return { ok: true };
  }

  // =========================================================================
  // Station & expeditions
  // =========================================================================

  stationStatus(id: StationModuleId): { canBuild: boolean; canUpgrade: boolean; reason: string | null; built: boolean; level: number; buildCost: { cash: number; science: number }; upgradeCost: { cash: number; science: number } } {
    const state = this.state;
    const def = STATION_MODULES[id];
    const st = state.station[id];
    const buildCost = stationBuildCost(id, this.economy);
    const upgradeCost = stationNextUpgradeCost(state, id, this.economy);
    if (!st.built) {
      if (id !== 'core' && !state.station.core.built) return { canBuild: false, canUpgrade: false, reason: '需先建成核心节点舱', built: false, level: 0, buildCost, upgradeCost };
      if (def.unlockTech) {
        for (const t of def.unlockTech) if (!state.tech.includes(t)) return { canBuild: false, canUpgrade: false, reason: `需研发「${TECH_MAP[t]?.name ?? t}」`, built: false, level: 0, buildCost, upgradeCost };
      }
      if (state.totalReputation < def.buildRep) return { canBuild: false, canUpgrade: false, reason: `累计声誉不足（${Math.floor(state.totalReputation)} / ${def.buildRep}）`, built: false, level: 0, buildCost, upgradeCost };
      if (state.cash < buildCost.cash) return { canBuild: false, canUpgrade: false, reason: `资金不足（需 ${fmtNum(buildCost.cash)}）`, built: false, level: 0, buildCost, upgradeCost };
      if (state.science < buildCost.science) return { canBuild: false, canUpgrade: false, reason: `科研点不足（需 ${fmtNum(buildCost.science)}）`, built: false, level: 0, buildCost, upgradeCost };
      return { canBuild: true, canUpgrade: false, reason: null, built: false, level: 0, buildCost, upgradeCost };
    }
    const maxLevel = trackMaxLevel(state, def.maxLevel);
    if (st.level >= maxLevel) return { canBuild: false, canUpgrade: false, reason: '已满级', built: true, level: st.level, buildCost, upgradeCost };
    if (state.cash < upgradeCost.cash) return { canBuild: false, canUpgrade: false, reason: `资金不足（需 ${fmtNum(upgradeCost.cash)}）`, built: true, level: st.level, buildCost, upgradeCost };
    if (state.science < upgradeCost.science) return { canBuild: false, canUpgrade: false, reason: `科研点不足（需 ${fmtNum(upgradeCost.science)}）`, built: true, level: st.level, buildCost, upgradeCost };
    return { canBuild: false, canUpgrade: true, reason: null, built: true, level: st.level, buildCost, upgradeCost };
  }

  buildStationModule(id: StationModuleId): ActionResult {
    const state = this.state;
    const def = STATION_MODULES[id];
    const status = this.stationStatus(id);
    if (!status.canBuild) return { ok: false, reason: status.built ? '已建成，可继续升级' : status.reason ?? '暂时无法建造' };
    state.cash -= status.buildCost.cash;
    state.science -= status.buildCost.science;
    state.station[id] = { built: true, level: 1 };
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('station', `轨道空间站舱段入轨对接：${def.name} 建成！`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  upgradeStationModule(id: StationModuleId): ActionResult {
    const state = this.state;
    const def = STATION_MODULES[id];
    const status = this.stationStatus(id);
    if (!status.built) return { ok: false, reason: '尚未建造该舱段' };
    if (!status.canUpgrade) return { ok: false, reason: status.reason ?? '暂时无法升级' };
    state.cash -= status.upgradeCost.cash;
    state.science -= status.upgradeCost.science;
    state.station[id].level += 1;
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('upgrade', `空间站 · ${def.name} 升级至 Lv.${state.station[id].level}`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  stationBatchUpgradeStatus(id: StationModuleId, count: number | 'max'): { cash: number; science: number; levels: number; affordable: boolean } {
    const st = this.state;
    const r = stationBatchUpgradeCost(st, id, count, this.economy);
    return { ...r, affordable: r.levels > 0 && st.cash >= r.cash && st.science >= r.science };
  }

  upgradeStationModuleBatch(id: StationModuleId, count: number | 'max'): ActionResult {
    const st = this.state;
    const def = STATION_MODULES[id];
    const { cash, science, levels } = stationBatchUpgradeCost(st, id, count, this.economy);
    if (!st.station[id].built) return { ok: false, reason: '尚未建造该舱段' };
    if (levels <= 0) return { ok: false, reason: '已达最高等级' };
    if (st.cash < cash || st.science < science) return { ok: false, reason: '资源不足（批量升级需同时满足资金与科研）' };
    const prev = st.station[id].level;
    st.cash -= cash; st.science -= science; st.station[id].level += levels;
    this.fx.upgradeAt = st.gameTimeSec;
    this.emit('upgrade', `空间站 · ${def.name} Lv.${prev} → Lv.${prev + levels}${prev < 60 && prev + levels >= 60 ? ' · 全面强化完成' : ''}`, '#47D1FF');
    st.flags.maxStationLevel = Math.max(st.flags.maxStationLevel ?? 0, prev + levels);
    this.invalidate();
    return { ok: true, message: `舱段升级 ${levels} 级` };
  }

  expeditionInfo(id: ExpeditionId) {
    return expeditionStatus(this.state, id);
  }

  // =========================================================================
  // Prestige
  // =========================================================================

  prestige(): ActionResult {
    const old = this.state;
    if (!prestigeEligible(old)) {
      return { ok: false, reason: '需先完成「月球极地基地」或「火星先遣前哨」方可开启航天新纪元' };
    }
    const gain = prestigeGain(old);
    const fresh = createFreshState(Date.now(), (nextRandom(old) * 0xffffffff) >>> 0);
    fresh.era = old.era + 1;
    fresh.medals = old.medals + gain;
    fresh.prestigeCount = old.prestigeCount + 1;
    fresh.tech = [...old.tech];
    for (const id of CREW_ORDER) {
      // R4：船员、岗位与专精属于永久保留项（跨纪元不清空），只有派驻位需要重新指派。
      fresh.crew[id] = {
        recruited: old.crew[id].recruited,
        level: old.crew[id].level,
        assignedSlot: null,
        post: old.crew[id].post ?? null,
        specialty: old.crew[id].specialty ?? null,
        specialtyLevel: old.crew[id].specialtyLevel ?? 0,
      };
    }
    // R4：乘员图鉴与培训点跨纪元保留（永久全局收益）。
    fresh.flags.crewCodex = [...(old.flags.crewCodex ?? [])];
    fresh.flags.crewCodexMult = old.flags.crewCodexMult ?? 0;
    fresh.flags.trainingPoints = old.flags.trainingPoints ?? 0;
    fresh.flags.trainingPointsIssued = old.flags.trainingPointsIssued ?? 0;
    for (const id of ROCKET_ORDER) {
      fresh.rockets[id].unlocked = old.rockets[id].unlocked;
    }
    fresh.tutorialDone = true;
    fresh.tutorialStep = 3;
    // R3：设备标识跨纪元保持不变（同机同档）。
    fresh.deviceId = old.deviceId;
    // 跨入新纪元时自动应用该纪元解锁的新涂装；玩家可随时在轨道站切换已解锁主题。
    fresh.activeSkinId = getSkin(fresh.era).id;
    fresh.achievements = JSON.parse(JSON.stringify(old.achievements));
    fresh.management.highestRiskCleared = old.management.highestRiskCleared;
    fresh.management.bestSuccessStreak = 0;
    fresh.flags = {
      ...fresh.flags,
      bestFlightAltitudeKm: old.flags.bestFlightAltitudeKm,
      bestLandingGrade: old.flags.bestLandingGrade,
      manualRecoveries: old.flags.manualRecoveries,
      challengesWon: old.flags.challengesWon,
      firstFactoryBuilt: old.flags.firstFactoryBuilt,
    };
    fresh.lastPrestige = {
      era: fresh.era,
      medalsGain: gain,
      medals: fresh.medals,
      bonus: 1 + 0.12 * fresh.medals,
      at: Date.now(),
    };
    fresh.lastTickAt = Date.now();
    fresh.lastSavedAt = Date.now();
    this.state = fresh;
    this.cachedStats = null;
    this.events = [];
    this.fx = createFx(0);
    this.emit(
      'prestige',
      `航天新纪元 · 第 ${fresh.era} 纪元开启！获得 ${gain} 枚星海勋章，永久收益倍率 ×${(1 + 0.12 * fresh.medals).toFixed(2)}`,
      '#F2B84B',
    );
    return { ok: true, message: `第 ${fresh.era} 纪元开启` };
  }

  // =========================================================================
  // Offline, daily, supplies
  // =========================================================================

  /**
   * 离线结算核心（唯一发奖口）。
   * @param elapsedSec 本次计入的离线时长（秒）
   * @param windowEndMs 本次离线窗口的结束时间戳（毫秒）；结算后写入 flags.claimedOfflineUntil / lastSavedAt / lastTickAt
   */
  private grantOffline(elapsedSec: number, windowEndMs: number): OfflineReport | null {
    const state = this.state;
    if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return null;
    // 离线期间正在飞行的任务继续按真实时序推进，抵达终局后结算成败；不会凭空生成发射收入。
    for (const pad of PAD_IDS) {
      const fl = state.pipeline.pads[padKey(pad)].flight;
      if (!fl) continue;
      const add = Math.min(elapsedSec, Math.max(0, fl.durationSec - fl.elapsedSec));
      fl.elapsedSec += add;
      if (fl.elapsedSec >= fl.durationSec - 1e-9) this.settleFlight(pad, fl);
    }
    // R3：离线上限与计入窗口统一走 core/offline.ts（与 UI 展示同一口径）。
    const win = offlineWindow(state, elapsedSec);
    const capHours = win.capHours;
    const creditedSec = win.creditedSec;
    // 幂等：无论本次是否发奖，都把「已领取离线的截止时间戳」推进到窗口末尾，
    // 下次再触发同一段离线时不会重复发奖。
    const end = Number.isFinite(windowEndMs) ? windowEndMs : Date.now();
    state.flags.claimedOfflineUntil = Math.max(state.flags.claimedOfflineUntil ?? 0, end);
    state.lastSavedAt = Math.max(state.lastSavedAt, end);
    state.lastTickAt = Math.max(state.lastTickAt, end);
    if (creditedSec < 15) return null;
    const s = this.stats();
    const efficiency = s.offlineEfficiency;
    const stationScience = Math.floor((s.stationSciencePerMin / 60) * creditedSec * efficiency);
    const stationRep = Math.floor((s.stationRepPerMin / 60) * creditedSec * efficiency);
    // V3.1：下线沿用常规自动发射。采用逐次发射的期望净产值（成功到账与失败保费/赔付/
    // 押金/违约金同时计入），而非把在线毛收入直接乘时长。天气四相等权，结果可复现。
    const autoLaunchEnabled = offlineAutoLaunchActive(state);
    const forecast = autoLaunchForecast(state, s);
    // 现金口径与界面「每小时离线收益」共用 offlineCashSplit，展示与入账严格一致。
    const cashSplit = offlineCashSplit(state, s, creditedSec, forecast);
    const stationCash = cashSplit.stationCash;
    const autoCash = cashSplit.autoCash;
    const autoLaunches = cashSplit.autoLaunches;
    const autoOutcomes = forecast.outcomesFor(autoLaunches);
    const autoScience = autoLaunches > 0 ? Math.max(0, Math.round(forecast.expectedScience * autoLaunches * efficiency)) : 0;
    const autoRepRaw = autoLaunches > 0 ? Math.round(forecast.expectedRep * autoLaunches * efficiency) : 0;
    const cash = stationCash + autoCash;
    const science = stationScience + autoScience;
    const rep = stationRep + autoRepRaw;
    state.cash = Math.max(0, state.cash + cash);
    state.science += science;
    // 声誉期望可能为负：只扣当前可支配声誉，绝不倒退历史 totalReputation。
    if (rep > 0) this.addReputation(rep, false);
    else if (rep < 0) state.reputation = Math.max(0, state.reputation + rep);
    this.updateQualification();
    const report: OfflineReport = {
      elapsedSec,
      creditedSec,
      capped: win.capped,
      capHours,
      cash,
      science,
      rep,
      cashPerMin: cash / creditedSec * 60,
      sciencePerMin: science / creditedSec * 60,
      repPerMin: rep / creditedSec * 60,
      doubled: false,
      at: Date.now(),
      stationCash,
      autoCash,
      autoLaunches,
      offlineLaunchesTotal: autoLaunches,
      offlineLaunchesSucceeded: autoOutcomes.succeeded,
      offlineLaunchesFailed: autoOutcomes.failed,
      autoRocketId: autoLaunchEnabled ? forecast.rocketId : null,
      autoReliability: forecast.reliability,
      autoCompoundSuccessRate: forecast.compoundSuccessRate(autoLaunches),
      autoExpectedNetCash: forecast.expectedNetCash,
      autoLaunchEnabled,
      expectedOnlineCashPerMin: s.stationCashPerMin + forecast.expectedNetCashPerMin,
      expectedOnlineSciencePerMin: s.stationSciencePerMin + forecast.expectedSciencePerMin,
      expectedOnlineRepPerMin: s.stationRepPerMin + forecast.expectedRepPerMin,
    };
    state.pendingOfflineReport = report;
    this.emit('offline', `离线收益已结算：+${fmtNum(cash)} 资金 · +${fmtNum(science)} 科研`, '#F2B84B');
    this.invalidate();
    return report;
  }

  /**
   * 按显式时长结算一次离线收益（调用方决定这段时间有多长，例如 App 的 onShow 隐藏时长）。
   * 结算后会把「已领取离线的截止时间戳」推进到当前时刻，保证同一段离线不会被重复发放。
   */
  applyOfflineRewards(elapsedSec: number): OfflineReport | null {
    if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return null;
    return this.grantOffline(elapsedSec, Date.now());
  }

  /**
   * 读取存档后按离线窗口结算离线收益（幂等）。
   * 计入窗口 = [max(lastSavedAt, flags.claimedOfflineUntil), nowMs]；
   * 若该窗口已被领取过（nowMs <= 窗口起点）则直接返回 null，不重复发奖，也不抛错。
   */
  applyLoadOffline(nowMs = Date.now()): OfflineReport | null {
    const state = this.state;
    const start = offlineWindowStart(state);
    if (!(nowMs > start)) {
      state.lastSavedAt = Math.max(state.lastSavedAt, nowMs);
      state.lastTickAt = Math.max(state.lastTickAt, nowMs);
      this.invalidate();
      return null;
    }
    const report = this.grantOffline((nowMs - start) / 1000, nowMs);
    // R4：离线期间的每日签到按幂等方式补算（宽限期内），时钟回拨时拒绝补发。
    const catchUp = this.applyRotationCatchUp(nowMs);
    if (catchUp.claimedDays > 0) {
      this.emit('daily', `离线补算 · ${catchUp.claimedDays} 天签到奖励已入账`, '#F2B84B');
    }
    this.invalidate();
    return report;
  }

  claimOfflineDouble(): ActionResult {
    const state = this.state;
    const r = state.pendingOfflineReport;
    if (!r) return { ok: false, reason: '没有待领取的离线战报' };
    if (r.doubled) return { ok: false, reason: '离线双倍已领取' };
    const bonus = { cash: Math.max(0, r.cash), science: Math.max(0, r.science), rep: Math.max(0, r.rep) };
    state.cash += bonus.cash;
    state.science += bonus.science;
    if (bonus.rep > 0) this.addReputation(bonus.rep, false);
    r.cash *= 2;
    r.science *= 2;
    r.rep *= 2;
    r.cashPerMin *= 2;
    r.sciencePerMin *= 2;
    r.repPerMin *= 2;
    r.stationCash *= 2;
    r.autoCash *= 2;
    r.doubled = true;
    state.daily.offlineDoubleArmed = false;
    this.emit('boost', `离线战报双倍领取成功：+${fmtNum(bonus.cash)} 资金奖励到账`, '#3CE39A');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards: bonus };
  }

  dismissOfflineReport(): void {
    this.state.pendingOfflineReport = null;
  }

  checkIn(todayKey?: string): ActionResult {
    const state = this.state;
    const key = todayKey ?? localDateKey(Date.now());
    if (state.daily.lastCheckinDate === key) return { ok: false, reason: '今日已签到，明日再来' };
    let streak = 1;
    if (state.daily.lastCheckinDate) {
      const diff = dateKeyDiffDays(state.daily.lastCheckinDate, key);
      if (diff === 1) streak = (state.daily.streak % 7) + 1;
    }
    const reward = DAILY_CHECKIN_REWARDS[streak - 1] ?? DAILY_CHECKIN_REWARDS[0];
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(reward.cash * s.incomeMult * s.medalBonus),
      science: Math.round(reward.science * s.incomeMult * s.medalBonus),
      rep: Math.round(reward.rep * s.incomeMult * s.medalBonus),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.daily.lastCheckinDate = key;
    state.daily.streak = streak;
    state.daily.totalCheckins += 1;
    this.emit('daily', `每日签到成功（连续 ${streak} 天）：+${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#F2B84B');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  claimStageChest(stage: number): ActionResult {
    const state = this.state;
    const reward = STAGE_MILESTONE_CHESTS[stage];
    if (!reward) return { ok: false, reason: '阶段宝箱不存在' };
    const fac = FACILITY_ORDER.find((id) => FACILITIES[id].stage === stage);
    if (!fac || !state.facilities[fac].built) return { ok: false, reason: '对应阶段设施尚未建成' };
    const key = `stage_${stage}`;
    if (state.daily.chestsClaimed.includes(key)) return { ok: false, reason: '该阶段宝箱已领取' };
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(reward.cash * s.incomeMult * s.medalBonus),
      science: Math.round(reward.science * s.incomeMult * s.medalBonus),
      rep: Math.round(reward.rep * s.incomeMult * s.medalBonus),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.daily.chestsClaimed.push(key);
    this.emit('chest', `Stage ${stage} 里程碑宝箱开启：+${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#F2B84B');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  /** V5：领取一条已达成的短期目标；领完自动切到下一条。 */
  claimGoal(id: string): ActionResult {
    const state = this.state;
    const view = goalById(state, id);
    if (!view) return { ok: false, reason: '目标不存在' };
    if (view.claimed) return { ok: false, reason: '该目标已经领取过了' };
    if (!view.done) return { ok: false, reason: '目标尚未达成' };
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(view.def.reward.cash * s.incomeMult * s.medalBonus),
      science: Math.round(view.def.reward.science * s.incomeMult * s.medalBonus),
      rep: Math.round(view.def.reward.rep * s.incomeMult * s.medalBonus),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    if (!state.flags.claimedGoals) state.flags.claimedGoals = [];
    state.flags.claimedGoals.push(view.def.id);
    this.emit('chest', `目标达成：${view.def.title} · +${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#3CE39A');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  /** V5：领取高度里程碑（顶栏「飞行领取」）。 */
  claimAltitudeMilestone(km: number): ActionResult {
    const state = this.state;
    const milestone = ALTITUDE_MILESTONES.find((m) => m.km === km);
    if (!milestone) return { ok: false, reason: '里程碑不存在' };
    if (state.flags.bestFlightAltitudeKm + 1e-6 < milestone.km) return { ok: false, reason: '有效航程尚未达到该里程碑' };
    if (!state.flags.claimedMilestones) state.flags.claimedMilestones = [];
    if (state.flags.claimedMilestones.includes(milestone.km)) return { ok: false, reason: '该里程碑已经领取过了' };
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(milestone.reward.cash * s.incomeMult * s.medalBonus),
      science: Math.round(milestone.reward.science * s.incomeMult * s.medalBonus),
      rep: Math.round(milestone.reward.rep * s.incomeMult * s.medalBonus),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.flags.claimedMilestones.push(milestone.km);
    this.emit('chest', `飞行里程碑达成：${milestone.title} · +${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#FFD36E');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  /** V5：海上委托空投的兑现奖励。 */
  claimDropoff(): ActionResult {
    const state = this.state;
    const readyAt = state.flags.dropoffReadyAt ?? 0;
    if (readyAt <= 0) return { ok: false, reason: '当前没有可领取的海上空投' };
    if (state.gameTimeSec < readyAt) return { ok: false, reason: '空投箱尚未落位' };
    if (state.gameTimeSec > readyAt + DROPOFF_TTL) {
      state.flags.dropoffReadyAt = 0;
      state.flags.dropoffNextAt = state.gameTimeSec + DROPOFF_INTERVAL;
      return { ok: false, reason: '空投箱已被海流带走' };
    }
    const s = this.stats();
    const rewards: RewardBundle = {
      cash: Math.round(DROPOFF_REWARD.cash * s.incomeMult * s.medalBonus),
      science: Math.round(DROPOFF_REWARD.science * s.incomeMult * s.medalBonus),
      rep: Math.round(DROPOFF_REWARD.rep * s.incomeMult * s.medalBonus),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.flags.dropoffReadyAt = 0;
    state.flags.dropoffNextAt = state.gameTimeSec + DROPOFF_INTERVAL;
    this.emit('chest', `海上委托空投已接收：+${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#3CE39A');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  /** V5：短期目标视图（供主界面目标条使用）。 */
  goalList() {
    return goalViews(this.state);
  }

  activateBoost(): ActionResult {
    const state = this.state;    const base = Math.max(state.gameTimeSec, state.daily.boostUntilSec);
    state.daily.boostUntilSec = base + ECONOMY_NOTES.boostDurationSec;
    this.fx.boostAt = state.gameTimeSec;
    this.emit('boost', `激励加速生效：全局发射/空间站收益 ×${ECONOMY_NOTES.boostMultiplier}，持续 ${ECONOMY_NOTES.boostDurationSec} 秒`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  // =========================================================================
  // Challenge results
  // =========================================================================

  /**
   * R2 升空结算：写入最佳航程与幽灵轨迹，并自动领取突破的高度里程碑。
   *
   * 里程碑奖励按 `1 + Σ bonus` 的全局倍率发放（见 formulas.incomeMult），
   * 一次升空若连续突破多个节点会按顺序全部领取。
   */
  applyAscentResult(p: { altitudeKm: number; trace: number[] }): ActionResult {
    const state = this.state;
    const before = state.flags.bestFlightAltitudeKm ?? 0;
    state.flags.bestFlightAltitudeKm = Math.max(before, p.altitudeKm);

    // 幽灵轨迹：只有刷新纪录时才替换，避免旧轨迹被短途飞行覆盖。
    const prevTrace = state.flags.bestFlightTrace ?? [];
    if (p.altitudeKm > before || prevTrace.length === 0) {
      state.flags.bestFlightTrace = p.trace.slice(0, FLIGHT_TRACE_MAX_SAMPLES);
    }

    let cash = 0;
    let science = 0;
    let rep = 0;
    let claimed = 0;
    let lastTitle = '';
    for (const m of ALTITUDE_MILESTONES) {
      if (m.km > p.altitudeKm + 1e-6) break;
      const res = this.claimAltitudeMilestone(m.km);
      if (!res.ok || !res.rewards) continue;
      claimed += 1;
      cash += res.rewards.cash;
      science += res.rewards.science;
      rep += res.rewards.rep;
      lastTitle = m.title;
    }

    if (claimed > 0) {
      this.emit(
        'challenge',
        `升空结算：${p.altitudeKm.toFixed(1)} KM · 突破 ${claimed} 个里程碑（${lastTitle}）· +${fmtNum(cash)} 资金 · +${fmtNum(science)} 科研`,
        '#47D1FF',
      );
    }
    this.checkAchievements();
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards: { cash, science, rep }, claimed };
  }

  applyFlightResult(p: { altitudeKm: number; science: number; cash: number; rep: number; grade?: 'S' | 'A' | 'B' | 'C' }): ActionResult {
    const state = this.state;
    const s = this.stats();
    const mult = (1 + crewBonus(state, 'challengeReward')) * s.incomeMult * s.medalBonus;
    const rewards: RewardBundle = {
      cash: Math.round(p.cash * mult),
      science: Math.round(p.science * mult * (1 + 0.5 * (s.scienceMult / s.medalBonus - 1))),
      rep: Math.round(p.rep * mult),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.flags.challengesWon += 1;
    state.flags.bestFlightAltitudeKm = Math.max(state.flags.bestFlightAltitudeKm, p.altitudeKm);
    if (p.grade) {
      const grades = new Set(state.flags.challengeGrades ?? []);
      grades.add(p.grade);
      state.flags.challengeGrades = Array.from(grades);
      if (p.grade === 'S' || p.grade === 'A') {
        state.management.challengeClears.push(['S', 'A', 'B', 'C'].indexOf(p.grade));
      }
    }
    this.checkAchievements();
    this.emit('challenge', `试飞结算：${p.altitudeKm.toFixed(1)} km 高度${p.grade ? ` · ${p.grade} 级` : ''} · +${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#47D1FF');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards };
  }

  applyLandingResult(p: { grade: 'S' | 'A' | 'B' | 'C'; touchdownSpeed: number }): ActionResult {
    const state = this.state;
    if (!state.facilities.asds.built) return { ok: false, reason: '需先建成海上回收平台与翻新船坞' };
    const cfg = CHALLENGE_CONFIG.landing;
    const factor = p.grade === 'S' ? 1.6 : p.grade === 'A' ? 1.25 : p.grade === 'B' ? 0.85 : 0.45;
    const s = this.stats();
    const mult = (1 + crewBonus(state, 'challengeReward')) * s.incomeMult * s.medalBonus;
    const rewards: RewardBundle = {
      cash: Math.round(cfg.baseCash * factor * mult),
      science: Math.round(cfg.baseScience * factor * mult * (1 + 0.5 * (s.scienceMult / s.medalBonus - 1))),
      rep: Math.round(cfg.baseRep * factor * mult),
    };
    state.cash += rewards.cash;
    state.science += rewards.science;
    this.addReputation(rewards.rep, false);
    state.pipeline.refurbStock += 1;
    state.flags.manualRecoveries += 1;
    state.flags.recoveriesTotal = (state.flags.recoveriesTotal ?? 0) + 1;
    state.flags.challengesWon += 1;
    const gradeSet = new Set(state.flags.challengeGrades ?? []);
    gradeSet.add(p.grade);
    state.flags.challengeGrades = Array.from(gradeSet);
    if (p.grade === 'S' || p.grade === 'A') state.management.challengeClears.push(['S', 'A', 'B', 'C'].indexOf(p.grade));
    this.checkAchievements();
    const order = ['S', 'A', 'B', 'C', 'A', '-'];
    const cur = state.flags.bestLandingGrade;
    const curRank = ['S', 'A', 'B', 'C'].indexOf(cur);
    const newRank = ['S', 'A', 'B', 'C'].indexOf(p.grade);
    if (curRank === -1 || newRank < curRank) state.flags.bestLandingGrade = p.grade;
    void order;
    const gradeMeta = cfg.grades.find((g) => g.grade === p.grade);
    this.fx.recoverySeq += 1;
    this.emit('recovery', `海上精准回收成功：${p.grade} 级 · ${gradeMeta?.label ?? ''}（触地 ${p.touchdownSpeed.toFixed(1)} m/s）· 助推器已入库 +1`, '#3CE39A');
    this.updateQualification();
    this.invalidate();
    return { ok: true, rewards, refurbStock: state.pipeline.refurbStock };
  }

  // =========================================================================
  // Misc UI state helpers
  // =========================================================================

  setAutoLaunch(v: boolean): void {
    this.state.autoLaunch = v;
    this.emit('info', v ? '自动发射已开启：整备完成后自动点火' : '自动发射已暂停：请在发射坪手动点火', '#47D1FF');
  }

  setTutorialStep(step: number): void {
    this.state.tutorialStep = Math.max(this.state.tutorialStep, step);
  }

  completeTutorial(): void {
    this.state.tutorialDone = true;
    this.state.tutorialStep = 3;
  }

  /** 仅用于自动化测试与验收夹具：直接注入资源并同步资质。 */
  debugGrant(resources: { cash?: number; science?: number; rep?: number }): void {
    const state = this.state;
    if (resources.cash) state.cash += resources.cash;
    if (resources.science) state.science += resources.science;
    if (resources.rep) {
      state.reputation += resources.rep;
      state.totalReputation += resources.rep;
    }
    this.updateQualification();
    this.invalidate();
  }


  // =========================================================================
  // R4 · 控制中心：6 大核心岗位 / 船员专精 / 图鉴
  // =========================================================================

  /** 岗位槽位视图（控制中心首屏渲染用）。 */
  postStatus(): PostSlotView[] {
    const state = this.state;
    const flags = postUnlockFlags(state);
    const out: PostSlotView[] = [];
    for (const post of CREW_POST_IDS) {
      const def = crewPostDef(post);
      const crewIds = CREW_ORDER.filter((id) => state.crew[id]?.recruited && state.crew[id].post === post);
      let bonus = 0;
      for (const id of crewIds) bonus += crewBonusFor(state, id);
      const candidates = CREW_ORDER.filter((id) => {
        const c = state.crew[id];
        if (!c?.recruited || c.post) return false;
        if (!def.effectKeys.includes(CREW[id].effectKey)) return false;
        return true;
      });
      candidates.sort((a, b) => state.crew[b].level - state.crew[a].level || a.localeCompare(b));
      out.push({
        post,
        name: def.name,
        en: def.en,
        desc: def.desc,
        icon: def.icon,
        effectKeys: [...def.effectKeys],
        unlockHint: def.unlockHint,
        unlocked: postUnlocked(post, flags),
        crewIds,
        bonus,
        bestCandidate: candidates[0] ?? null,
      });
    }
    return out;
  }

  /** 自动上岗：只填补空岗位，不动已上岗的乘员（增量式，不降低既有配置）。 */
  autoAssignPosts(): ActionResult {
    const state = this.state;
    const flags = postUnlockFlags(state);
    let assigned = 0;
    for (const post of CREW_POST_IDS) {
      if (!postUnlocked(post, flags)) continue;
      const occupied = CREW_ORDER.some((id) => state.crew[id]?.recruited && state.crew[id].post === post);
      if (occupied) continue;
      const def = crewPostDef(post);
      const candidates = CREW_ORDER.filter((id) => {
        const c = state.crew[id];
        if (!c?.recruited || c.post) return false;
        return def.effectKeys.includes(CREW[id].effectKey);
      });
      candidates.sort((a, b) => state.crew[b].level - state.crew[a].level || a.localeCompare(b));
      const pick = candidates[0];
      if (!pick) continue;
      state.crew[pick].post = post;
      assigned += 1;
    }
    if (assigned === 0) {
      const anyFree = CREW_ORDER.some((id) => state.crew[id]?.recruited && !state.crew[id].post);
      if (!anyFree) return { ok: false, reason: '所有岗位均已有人值守' };
      return { ok: false, reason: '暂无适配空缺岗位的乘员' };
    }
    this.emit('crew', `自动上岗完成 · ${assigned} 个岗位已补位`, '#3CE39A');
    this.invalidate();
    return { ok: true, message: `自动上岗：${assigned} 个岗位已补位` };
  }

  /** 手动上岗/撤岗（同一岗位可容纳多名乘员，加成各自叠加）。 */
  assignCrewPost(crewId: string, post: CrewPostId | null): ActionResult {
    const state = this.state;
    const def = CREW[crewId];
    const st = state.crew[crewId];
    if (!def || !st || !st.recruited) return { ok: false, reason: '专家尚未招募' };
    if (post === null) {
      st.post = null;
      this.emit('info', `${def.name} 已撤下岗位`, '#7A9AB8');
      this.invalidate();
      return { ok: true };
    }
    const postDef = crewPostDef(post);
    if (!postDef.effectKeys.includes(def.effectKey)) {
      return { ok: false, reason: `${def.name} 的专长不适用于「${postDef.name}」岗位` };
    }
    if (!postUnlocked(post, postUnlockFlags(state))) {
      return { ok: false, reason: `岗位未解锁：${postDef.unlockHint}` };
    }
    st.post = post;
    this.emit('crew', `${def.name} 上岗「${postDef.name}」· ${postDef.en}`, '#3CE39A');
    this.invalidate();
    return { ok: true };
  }

  /** 船员专精视图。 */
  crewSpecialtyStatus(crewId: string): CrewSpecialtyView {
    const state = this.state;
    const def = CREW[crewId];
    const st = state.crew[crewId];
    const points = state.flags.trainingPoints ?? 0;
    if (!def || !st || !st.recruited) {
      return {
        crewId, crewName: def?.name ?? '未知专家', specialty: null, level: 0, maxLevel: 0,
        gain: 0, nextCash: 0, nextPoints: 0, maxed: false, canUpgrade: false,
        reason: '专家尚未招募', trainingPoints: points,
      };
    }
    const spec = st.specialty ? crewSpecialtyDef(st.specialty) : null;
    const level = st.specialtyLevel ?? 0;
    const prog = spec ? specialtyProgress(st.specialty!, level) : null;
    const cost = spec ? specialtyUpgradeCost(st.specialty!, level) : { cash: 0, points: 0 };
    const maxed = spec ? level >= spec.maxLevel : false;
    let canUpgrade = false;
    let reason: string | null = null;
    if (!spec) reason = '尚未确定专精方向';
    else if (maxed) reason = '专精已满级';
    else if (state.cash < cost.cash) reason = `资金不足（需 ${fmtNum(cost.cash)}）`;
    else if (points < cost.points) reason = `培训点不足（需 ${cost.points}）`;
    else canUpgrade = true;
    return {
      crewId,
      crewName: def.name,
      specialty: st.specialty,
      level,
      maxLevel: spec?.maxLevel ?? 0,
      gain: prog?.gain ?? 0,
      nextCash: cost.cash,
      nextPoints: cost.points,
      maxed,
      canUpgrade,
      reason,
      trainingPoints: points,
    };
  }

  /** 培养船员专精（消耗现金 + 培训点，收益平滑递减、无无限刷点）。 */
  trainSpecialty(crewId: string, specialty: CrewSpecialtyId): ActionResult {
    const state = this.state;
    const def = CREW[crewId];
    const st = state.crew[crewId];
    if (!def || !st || !st.recruited) return { ok: false, reason: '专家尚未招募' };
    if (!CREW_SPECIALTY_IDS.includes(specialty)) return { ok: false, reason: '未知专精方向' };
    const spec = crewSpecialtyDef(specialty);
    const level = st.specialtyLevel ?? 0;
    if (st.specialty && st.specialty !== specialty) return { ok: false, reason: '专精方向一经确定不可更改' };
    if (level >= spec.maxLevel) return { ok: false, reason: '专精已满级' };
    const cost = specialtyUpgradeCost(specialty, level);
    if (state.cash < cost.cash) return { ok: false, reason: `资金不足（需 ${fmtNum(cost.cash)}）` };
    if ((state.flags.trainingPoints ?? 0) < cost.points) return { ok: false, reason: `培训点不足（需 ${cost.points}）` };
    state.cash -= cost.cash;
    state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) - cost.points;
    st.specialty = specialty;
    st.specialtyLevel = level + 1;
    const gain = specialtyProgress(specialty, level + 1).gain;
    this.emit('crew', `${def.name} 专精「${spec.name}」提升至 ${st.specialtyLevel} 级 · 专精加成 ${(gain * 100).toFixed(1)}%`, '#47D1FF');
    this.invalidate();
    return { ok: true, message: `${spec.name} Lv.${st.specialtyLevel}` };
  }

  /** 乘员图鉴（招募即入册，跨纪元永久保留，提供加法全局收益）。 */
  crewCodexStatus(): CrewCodexView {
    const state = this.state;
    const collected = CREW_ORDER.filter((id) => state.crew[id]?.recruited);
    const tier = codexTier(collected.length);
    return {
      collected,
      count: collected.length,
      tier: tier.tier,
      next: tier.next,
      mult: codexBonus(collected.length),
    };
  }

  /** 最近一次招募的开包反馈（UI 播放开包动画时读取）。 */
  takeCrewRecruitPack(): CrewRecruitPack | null {
    const pack = this.lastCrewPack;
    this.lastCrewPack = null;
    return pack;
  }

  // =========================================================================
  // R4 · 常驻轮换：签到 / 累计档位 / 每日天气 / 现金竞速 / 培训点
  // =========================================================================

  rotationStatus(nowMs: number = Date.now()): RotationStatusView {
    const state = this.state;
    const signIn: SignInStatus = signInStatus(nowMs, state.rotation);
    const race: RaceStatus = raceStatusPure(nowMs, state.rotation, state.cash);
    const mult = rotationMultipliers(nowMs, state.rotation);
    const boostUntil = state.flags.rotationBoostUntil ?? 0;
    const activeWeather = rotationWeatherAt(state);
    return {
      signIn,
      race,
      dayIndex: rotationDayIndex(nowMs),
      weatherId: activeWeather.id,
      weatherLabel: activeWeather.name,
      boostWindowActive: signIn.boostActive,
      boostActive: boostUntil > nowMs,
      boostUntil,
      incomeMult: mult.incomeMult,
      speedMult: mult.speedMult,
      trainingPoints: state.flags.trainingPoints ?? 0,
    };
  }

  /** 每日签到（幂等：同一天只能领一次）。 */
  claimDailySignIn(nowMs: number = Date.now()): ActionResult {
    const state = this.state;
    const res = claimSignInPure(nowMs, state.rotation);
    if (!res.ok) return { ok: false, reason: res.reason ?? '今日签到已完成' };
    state.rotation = res.state;
    const reward = res.reward;
    if (reward) {
      state.cash += reward.cash;
      state.science += reward.science;
      if (reward.rep) this.addReputation(reward.rep, false);
      state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + reward.trainingPoints;
    }
    if (res.cumulativeReward) {
      state.cash += res.cumulativeReward.cash;
      state.science += res.cumulativeReward.science;
      if (res.cumulativeReward.rep) this.addReputation(res.cumulativeReward.rep, false);
      state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + res.cumulativeReward.trainingPoints;
    }
    // 签到落在每周增益窗口内 → 主动激活 48 小时增益（经济曲线因此保持可复现）。
    if (weeklyBoostActive(rotationDayIndex(nowMs))) {
      state.flags.rotationBoostUntil = nowMs + 48 * 3600 * 1000;
    }
    this.emit('daily', `每日签到 · 连续 ${state.rotation.streak} 天 · +${fmtNum(reward?.cash ?? 0)} 资金`, '#F2B84B');
    this.invalidate();
    return { ok: true, rewards: reward, message: '签到成功' };
  }

  /** 开始 30 分钟本地模拟现金竞速（零联网）。 */
  startCashRace(nowMs: number = Date.now()): ActionResult {
    const state = this.state;
    const res = startRacePure(nowMs, state.rotation, state.cash);
    if (!res.ok) return { ok: false, reason: res.reason ?? '无法开始竞速' };
    state.rotation = res.state;
    this.emit('challenge', '现金竞速开始 · 30 分钟内把收益跑赢模拟对手', '#47D1FF');
    this.invalidate();
    return { ok: true, message: '现金竞速开始' };
  }

  /** 结算现金竞速（幂等：已结算不再重复发奖）。 */
  settleCashRace(nowMs: number = Date.now()): ActionResult {
    const state = this.state;
    const res = settleRacePure(nowMs, state.rotation, state.cash);
    if (!res.ok) return { ok: false, reason: res.reason ?? '竞速未结束' };
    state.rotation = res.state;
    if (res.reward) {
      state.cash += res.reward.cash;
      state.science += res.reward.science;
      if (res.reward.rep) this.addReputation(res.reward.rep, false);
      state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + res.reward.trainingPoints;
    }
    this.emit('challenge', res.result === 'win' ? '现金竞速胜利 · 奖励已入账' : '现金竞速惜败 · 下次再战', res.result === 'win' ? '#3CE39A' : '#7A9AB8');
    this.invalidate();
    return { ok: true, message: res.result === 'win' ? '竞速胜利' : '竞速结束' };
  }

  /**
   * 离线补算：把离开期间的每日签到按幂等方式补发（最多补到宽限期内），
   * 并同步每日发射窗口天气与培训点。时钟回拨时拒绝补算，绝不白送。
   */
  applyRotationCatchUp(nowMs: number = Date.now()): { claimedDays: number; rewards: RewardBundle | null; rejected: boolean; reason?: string } {
    const state = this.state;
    const res = catchUpRotation(nowMs, state.rotation);
    if (res.rejected) {
      return { claimedDays: 0, rewards: null, rejected: true, reason: res.reason };
    }
    state.rotation = res.state;
    const r = res.rewards;
    if (res.claimedDays > 0) {
      state.cash += r.cash;
      state.science += r.science;
      if (r.rep) this.addReputation(r.rep, false);
      state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + r.trainingPoints;
    }
    if (res.cumulativeRewards) {
      state.cash += res.cumulativeRewards.cash;
      state.science += res.cumulativeRewards.science;
      if (res.cumulativeRewards.rep) this.addReputation(res.cumulativeRewards.rep, false);
      state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + res.cumulativeRewards.trainingPoints;
    }
    return {
      claimedDays: res.claimedDays,
      rewards: res.claimedDays > 0 ? { cash: r.cash, science: r.science, rep: r.rep } : null,
      rejected: false,
    };
  }

  /**
   * 每日轮换心跳：切换发射窗口天气、按日发放培训点（每天固定额度，不可刷）。
   */
  private pumpRotationDay(nowMs: number = Date.now()): void {
    const state = this.state;
    const day = rotationDayIndex(nowMs);
    const last = state.flags.rotationDay ?? -1;
    if (last === day) return;
    if (last >= 0 && day < last) {
      // 系统时钟回拨：只更新天气，不发放任何资源（绝不白送）。
      state.flags.rotationDay = day;
      state.flags.rotationWeather = dailyWeatherId(day);
      return;
    }
    state.flags.rotationDay = day;
    const weather = dailyWeatherId(day);
    state.flags.rotationWeather = weather;
    state.rotation.dailyWeather[String(day)] = weather;
    const grant = ROTATION_TRAINING_POINTS_PER_DAY;
    state.flags.trainingPoints = (state.flags.trainingPoints ?? 0) + grant;
    state.flags.trainingPointsIssued = (state.flags.trainingPointsIssued ?? 0) + grant;
    this.emit('info', `今日发射窗口：${weather === 'clear' ? '晴空' : weather === 'jet' ? '急流' : weather === 'storm' ? '雷暴' : '冲日'} · 培训点 +${grant}`, '#47D1FF');
  }

  /** 太空计划周目（航天新纪元）蓝图面板：明确列出重置项与永久保留项。 */
  eraPanel(): EraPanelView {
    const state = this.state;
    const gain = prestigeGain(state);
    return {
      era: state.era,
      medals: state.medals,
      gain,
      eligible: prestigeEligible(state),
      resetItems: [
        '现金与科研点（重新积累）',
        '全部设施与发射场升级',
        '在建的部件研发队列',
        '当前合同与在途订单',
      ],
      keepItems: [
        '火箭部件等级与有效航程',
        '基础设施科技树',
        '12 名船员、岗位与专精',
        '乘员图鉴永久全局加成',
        '个人最高高度纪录',
        '声誉永久倍率与成就',
      ],
    };
  }

  debugCompleteExpeditions(ids: ExpeditionId[] = EXPEDITION_ORDER): void {
    for (const id of ids) {
      const st = this.state.expeditions[id];
      st.tons = EXPEDITIONS[id].requiredTons;
      st.segmentsBuilt = 3;
      st.completed = true;
    }
  }
}

export function stageOfFacility(id: FacilityId): number {
  return FACILITIES[id].stage;
}

export function facilityForStage(stage: number): FacilityId | undefined {
  return FACILITY_ORDER.find((id) => FACILITIES[id].stage === stage);
}

export { localDateKey, TECH_MAP, TECHS, CREW, CREW_ORDER, ROCKETS, ROCKET_ORDER, FACILITIES, FACILITY_ORDER, STATION_MODULES, STATION_MODULE_ORDER, EXPEDITIONS, EXPEDITION_ORDER, CONTRACT_GRADES, QUALIFICATION_THRESHOLDS, QUALIFICATION_TITLES };
