import type { GameState, FacilityId } from './types';
import { FACILITIES } from '../config/facilities';
import { deriveStats, type DerivedStats } from './formulas';

/** 升级卡第二行：「当前值 → 下一档」。 */
export interface TrackPreview {
  now: string;
  next: string;
}

interface Metric {
  unit: string;
  digits: number;
  pick: (s: DerivedStats) => number;
}

function metricFor(fid: FacilityId, trackId: string): Metric | null {
  const key = `${fid}.${trackId}`;
  switch (key) {
    case 'pad1.speed': return { unit: '%/秒', digits: 1, pick: (s) => s.padPrepRate.pad1 * 100 };
    case 'pad1.quality': return { unit: '%', digits: 1, pick: (s) => s.pad1QualityRevenue * 100 };
    case 'pad1.capacity': return { unit: '秒', digits: 2, pick: (s) => s.padCooldown.pad1 };
    case 'factory.speed': return { unit: '件/秒', digits: 2, pick: (s) => s.factoryRate };
    case 'factory.quality': return { unit: '%', digits: 1, pick: (s) => s.factoryQualityRevenue * 100 };
    case 'factory.capacity': return { unit: '件', digits: 0, pick: (s) => s.factoryStorage };
    case 'transport.speed': return { unit: '件/秒', digits: 2, pick: (s) => s.transportThroughput };
    case 'transport.capacity': return { unit: '件', digits: 0, pick: (s) => s.transportCapacity };
    case 'transport.maintenance': return { unit: '趟/秒', digits: 2, pick: (s) => s.transportTripsPerSec };
    case 'vab.efficiency': return { unit: '件/秒', digits: 2, pick: (s) => s.vabPartsPerSec };
    case 'vab.concurrency': return { unit: '工位', digits: 0, pick: (s) => s.vabStations };
    case 'vab.calibration': return { unit: '%', digits: 1, pick: (s) => s.vabCalibrationRevenue * 100 };
    case 'cryo.speed': return { unit: '单位/秒', digits: 2, pick: (s) => s.cryoRate };
    case 'cryo.purity': return { unit: '%', digits: 1, pick: (s) => s.cryoPurityRevenue * 100 };
    case 'cryo.tank': return { unit: '单位', digits: 0, pick: (s) => s.cryoFuelCap };
    case 'asds.recovery': return { unit: '×', digits: 2, pick: (s) => s.refurbSpeed };
    case 'asds.quality': return { unit: '%', digits: 1, pick: (s) => s.reuseDiscount * 100 };
    case 'asds.capacity': return { unit: '泊位', digits: 0, pick: (s) => s.refurbDockSlots };
    case 'pad2_deep.speed': return { unit: '%/秒', digits: 1, pick: (s) => s.padPrepRate.pad2 * 100 };
    case 'pad2_deep.precision': return { unit: '%', digits: 1, pick: (s) => s.pad2PrecisionRevenue * 100 };
    case 'pad2_deep.capacity': return { unit: '秒', digits: 2, pick: (s) => s.padCooldown.pad2 };
    default: return null;
  }
}

/**
 * 纯函数：以「当前等级」与「等级 +1」各派生一次属性，给出该轨道当前值与下一档值。
 * deriveStats 无副作用，因此不会污染真实状态。
 */
export function trackPreview(state: GameState, fid: FacilityId, trackIdx: number): TrackPreview | null {
  const def = FACILITIES[fid];
  const track = def?.tracks?.[trackIdx];
  if (!track) return null;
  const m = metricFor(fid, track.id);
  if (!m) return null;
  const f = state.facilities[fid];
  const lv = f.tracks[track.id] ?? 0;
  const now = m.pick(deriveStats(state));
  const bumped: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [fid]: { ...f, tracks: { ...f.tracks, [track.id]: lv + 1 } },
    },
  };
  const next = m.pick(deriveStats(bumped));
  const fmt = (v: number): string => `${v.toFixed(m.digits)}${m.unit}`;
  return { now: fmt(now), next: fmt(next) };
}
