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
import { ROCKETS, ROCKET_ORDER } from '../config/rockets';
import { TECH_MAP, TECHS } from '../config/tech';
import { CREW, CREW_ORDER } from '../config/crew';
import { CONTRACT_GRADES, QUALIFICATION_THRESHOLDS, QUALIFICATION_TITLES } from '../config/contracts';
import { STATION_MODULES, STATION_MODULE_ORDER } from '../config/station';
import { EXPEDITIONS, EXPEDITION_ORDER } from '../config/expeditions';
import {
  clamp,
  completedExpeditions,
  crewBonus,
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
  rocketUnlockCost,
  stationBuildCost,
  stationNextUpgradeCost,
  subsystemUpgradeCost,
  techCost,
  techStatus,
  trackUpgradeCost,
  crewRecruitCost,
  crewUpgradeCost,
  expeditionUnlockReason,
  type DerivedStats,
} from './formulas';
import {
  SAVE_VERSION,
  createFreshState,
  fillContractSlots,
  nextRandom,
  rocketStageRequirement,
  rollContract,
} from './state';
import type {
  BannerEvent,
  ContractState,
  CouponResult,
  CrewSlot,
  DailyState,
  ExpeditionId,
  FacilityId,
  GameState,
  LaunchSummary,
  OfflineReport,
  PadId,
  PadSlotState,
  RefurbItem,
  RocketId,
  StationModuleId,
} from './types';

export interface ActionResult extends CouponResult {
  rewards?: RewardBundle;
  message?: string;
  summary?: LaunchSummary;
  recovered?: boolean;
  refurbStock?: number;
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
  return baseMax + Math.min(20, state.medals * 2);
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

  constructor(state: GameState, economy: TestingEconomyConfig = TESTING_ECONOMY) {
    this.state = state;
    this.economy = economy;
    this.fx = createFx(state.gameTimeSec);
  }

  static fresh(now = Date.now(), economy: TestingEconomyConfig = TESTING_ECONOMY, seed?: number): GameSimulation {
    return new GameSimulation(createFreshState(now, seed), economy);
  }

  stats(): DerivedStats {
    if (!this.cachedStats) this.cachedStats = deriveStats(this.state, this.economy);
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
    if (!(dt > 0)) return;
    let remaining = Math.min(dt, 5);
    while (remaining > 1e-9) {
      const step = Math.min(0.25, remaining);
      this.tickSmall(step);
      remaining -= step;
    }
    this.state.lastTickAt = Date.now();
    this.fx.time = this.state.gameTimeSec;
    this.cachedStats = null;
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
    this.pumpRefurb(dt, s);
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
        continue;
      }
      if (slot.holdSec < IGNITION_HOLD_SEC) {
        slot.holdSec = Math.min(IGNITION_HOLD_SEC, slot.holdSec + dt);
      }
      const holdDone = slot.holdSec >= IGNITION_HOLD_SEC - 1e-9;
      const wantLaunch = slot.launchQueued || state.autoLaunch;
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
    this.emit('info', `${def.name} 点火程序启动 · 机械摆臂收回中`, '#F2B84B');
    return { ok: true };
  }

  /** 立即点火（仅在保持窗口完成后执行；供自动循环与测试调用）。 */
  firePad(pad: PadId = 'pad1', manual = false): ActionResult {
    const state = this.state;
    if (!this.isPadOperational(pad)) return { ok: false, reason: '工位尚未启用' };
    const slot = state.pipeline.pads[padKey(pad)];
    const rid = slot.rocketId;
    if (!slot.rocketOnPad || !rid) return { ok: false, reason: '发射坪上尚无待发火箭' };
    const def = ROCKETS[rid];
    if (slot.prepProgress < 1 - 1e-9 || slot.fuelLoaded < def.fuelNeeded - 1e-6) {
      return { ok: false, reason: '整备或加注尚未完成' };
    }
    const s = this.stats();
    const quote = quoteLaunch(state, rid, s);
    // 反软锁：流动资金不足时由航天局应急基金补足本次发射成本，绝不让产线因破产永久停摆。
    const costPaid = Math.min(state.cash, quote.cost);
    const netCash = quote.revenue - costPaid;
    const recovered = this.tryAutoRecover(rid, s);
    if (quote.usedReuse) state.pipeline.refurbStock = Math.max(0, state.pipeline.refurbStock - 1);
    state.cash += netCash;
    state.science += quote.science;
    this.addReputation(quote.rep, false);

    // 重置发射工位
    slot.rocketOnPad = false;
    slot.rocketId = null;
    slot.fuelLoaded = 0;
    slot.prepProgress = 0;
    slot.buildParts = 0;
    slot.holdSec = 0;
    slot.launchQueued = false;
    slot.cooldown = s.padCooldown[pad];

    state.launchesTotal += 1;
    state.launchesByRocket[rid] = (state.launchesByRocket[rid] ?? 0) + 1;
    state.rockets[rid].launches += 1;

    const summary: LaunchSummary = {
      rocketId: rid,
      revenue: quote.revenue,
      cost: costPaid,
      netCash,
      science: quote.science,
      rep: quote.rep,
      reused: quote.usedReuse,
      reuseDiscount: quote.usedReuse ? s.reuseDiscount : 0,
      recovered,
      manual,
      pad,
      at: state.gameTimeSec,
      contractsAdvanced: 0,
      expeditionTons: 0,
    };
    summary.contractsAdvanced = this.advanceContracts(rid, s);
    summary.expeditionTons = this.advanceExpeditions(rid, s);
    state.lastLaunch = summary;

    const seq = ++this.launchSeq;
    this.fx.launch = { pad, rocketId: rid, seq, at: state.gameTimeSec, manual };
    this.fx.launchSeq = seq;
    this.fx.launchCount += 1;
    this.emit(
      'launch',
      `${manual ? '手动点火' : '自动发射'} · ${def.name} 升空｜净收益 +${fmtNum(netCash)} 资金 · +${quote.science} 科研${recovered ? ' · 一级回收成功' : ''}`,
      '#3CE39A',
    );
    this.updateQualification();
    this.invalidate();
    return { ok: true, summary, recovered };
  }

  private tryAutoRecover(rid: RocketId, s: DerivedStats): boolean {
    const state = this.state;
    const def = ROCKETS[rid];
    if (!def.reusable || !state.facilities.asds.built || s.refurbSpeed <= 0) return false;
    if (state.pipeline.refurbQueue.length >= s.refurbDockSlots) return false;
    const avionics = state.rockets[rid].subsystems.avionics ?? 0;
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

  subsystemStatus(id: RocketId, subIdx: number): { canUpgrade: boolean; reason: string | null; cost: number; level: number; maxLevel: number } {
    const state = this.state;
    const def = ROCKETS[id];
    const sub = def.subsystems[subIdx];
    const level = state.rockets[id].subsystems[sub.id];
    const cost = subsystemUpgradeCost(state, id, subIdx, this.economy);
    const maxLevel = trackMaxLevel(state, sub.maxLevel);
    if (!state.rockets[id].unlocked) return { canUpgrade: false, reason: '尚未解锁该火箭', cost, level, maxLevel };
    if (level >= maxLevel) return { canUpgrade: false, reason: '已满级', cost, level, maxLevel };
    if (state.cash < cost) return { canUpgrade: false, reason: `资金不足（需 ${fmtNum(cost)}）`, cost, level, maxLevel };
    return { canUpgrade: true, reason: null, cost, level, maxLevel };
  }

  upgradeRocketSubsystem(id: RocketId, subIdx: number): ActionResult {
    const state = this.state;
    const status = this.subsystemStatus(id, subIdx);
    const sub = ROCKETS[id].subsystems[subIdx];
    if (!status.canUpgrade) return { ok: false, reason: status.reason ?? '暂时无法升级' };
    state.cash -= status.cost;
    state.rockets[id].subsystems[sub.id] = status.level + 1;
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('upgrade', `${ROCKETS[id].name} · ${sub.name} 升至 Lv.${status.level + 1}`, '#47D1FF');
    this.invalidate();
    return { ok: true };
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
    state.crew[id] = { recruited: true, level: 1, assignedSlot: null };
    this.fx.upgradeAt = state.gameTimeSec;
    this.emit('crew', `专家加入星港：${CREW[id].name} · ${CREW[id].title}`, '#F2B84B');
    this.invalidate();
    return { ok: true };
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
      fresh.crew[id] = { recruited: old.crew[id].recruited, level: old.crew[id].level, assignedSlot: null };
    }
    for (const id of ROCKET_ORDER) {
      fresh.rockets[id].unlocked = old.rockets[id].unlocked;
    }
    fresh.tutorialDone = true;
    fresh.tutorialStep = 3;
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

  /** 基于保存时间戳结算离线收益，返回战报并写入 pendingOfflineReport。 */
  applyOfflineRewards(elapsedSec: number): OfflineReport | null {
    if (!(elapsedSec > 0)) return null;
    const state = this.state;
    const s = this.stats();
    const capHours = s.offlineCapHours;
    const creditedSec = Math.min(elapsedSec, capHours * 3600);
    if (creditedSec < 15) return null;
    const est = estimateLaunchOutputsPerMin(state, s, state.activeRocket);
    const cashPerMin = s.stationCashPerMin + est.cash;
    const sciencePerMin = s.stationSciencePerMin + est.science;
    const repPerMin = s.stationRepPerMin + est.rep;
    const cash = Math.floor((cashPerMin / 60) * creditedSec * s.offlineEfficiency);
    const science = Math.floor((sciencePerMin / 60) * creditedSec * s.offlineEfficiency);
    const rep = Math.floor((repPerMin / 60) * creditedSec * s.offlineEfficiency);
    state.cash += cash;
    state.science += science;
    if (rep > 0) this.addReputation(rep, false);
    this.updateQualification();
    const report: OfflineReport = {
      elapsedSec,
      creditedSec,
      capped: elapsedSec > capHours * 3600 + 1,
      capHours,
      cash,
      science,
      rep,
      cashPerMin,
      sciencePerMin,
      repPerMin,
      doubled: false,
      at: Date.now(),
    };
    state.pendingOfflineReport = report;
    this.emit('offline', `离线收益已结算：+${fmtNum(cash)} 资金 · +${fmtNum(science)} 科研`, '#F2B84B');
    this.invalidate();
    return report;
  }

  /** 读取存档后按 lastSavedAt 与当前时间差结算离线收益。 */
  applyLoadOffline(nowMs = Date.now()): OfflineReport | null {
    const state = this.state;
    const elapsedSec = Math.max(0, (nowMs - state.lastSavedAt) / 1000);
    state.lastSavedAt = nowMs;
    state.lastTickAt = nowMs;
    const report = this.applyOfflineRewards(elapsedSec);
    this.invalidate();
    return report;
  }

  claimOfflineDouble(): ActionResult {
    const state = this.state;
    const r = state.pendingOfflineReport;
    if (!r) return { ok: false, reason: '没有待领取的离线战报' };
    if (r.doubled) return { ok: false, reason: '离线双倍已领取' };
    const bonus = { cash: r.cash, science: r.science, rep: r.rep };
    state.cash += bonus.cash;
    state.science += bonus.science;
    if (bonus.rep > 0) this.addReputation(bonus.rep, false);
    r.cash *= 2;
    r.science *= 2;
    r.rep *= 2;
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

  activateBoost(): ActionResult {
    const state = this.state;
    const base = Math.max(state.gameTimeSec, state.daily.boostUntilSec);
    state.daily.boostUntilSec = base + ECONOMY_NOTES.boostDurationSec;
    this.fx.boostAt = state.gameTimeSec;
    this.emit('boost', `激励加速生效：全局发射/空间站收益 ×${ECONOMY_NOTES.boostMultiplier}，持续 ${ECONOMY_NOTES.boostDurationSec} 秒`, '#47D1FF');
    this.invalidate();
    return { ok: true };
  }

  // =========================================================================
  // Challenge results
  // =========================================================================

  applyFlightResult(p: { altitudeKm: number; science: number; cash: number; rep: number }): ActionResult {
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
    this.emit('challenge', `试飞结算：${p.altitudeKm.toFixed(1)} km 高度 · +${fmtNum(rewards.cash)} 资金 · +${fmtNum(rewards.science)} 科研`, '#47D1FF');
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
    state.flags.challengesWon += 1;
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
