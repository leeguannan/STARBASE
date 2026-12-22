import { FACILITIES, FACILITY_ORDER } from '../config/facilities';
import { ROCKETS } from '../config/rockets';
import type { GameState, FacilityId, PadId, RocketId } from '../core/types';

export const SCENE_W = 1032;
export const SCENE_H = 980;

/** 星港主场景世界坐标（场景内部 1032×980 逻辑坐标）。 */
export const SCENE_GEO = {
  width: SCENE_W,
  height: SCENE_H,
  pad1: { centerX: 488, baseY: 862 },
  pad2: { centerX: 850, baseY: 862 },
  groundY: 862,
  asds: { x: 44, y: 812, w: 250, h: 116 },
  factory: { x: 46, y: 356, w: 262, h: 148 },
  transport: {
    path: [
      [302, 486],
      [606, 486],
      [656, 362],
      [706, 362],
    ] as Array<[number, number]>,
  },
  vab: { x: 700, y: 132, w: 244, h: 214 },
  cryo: { x: 40, y: 36, w: 292, h: 274 },
  pad2Zone: { x: 734, y: 560, w: 284, h: 374 },
} as const;

export type FacilityVisualMode = 'active' | 'blueprint';

export interface SceneFacilityView {
  id: FacilityId;
  built: boolean;
  mode: FacilityVisualMode;
  tier: number; // 0..3（1 / 5 / 15 / 30 级四阶进化）
  level: number;
  /** 未建区域严禁任何浮空进度条，只有已激活的 1 号坪允许显示整备进度条。 */
  showProgressBar: boolean;
}

export interface LaunchPose {
  rocketId: RocketId;
  pad: PadId;
  progress: number;
  x: number;
  rotation: number;
  lift: number;
  flame: number;
  smoke: number;
}

export interface SceneModel {
  facilities: SceneFacilityView[];
  activePad: PadId;
  rocket: RocketId;
  rocketReady: boolean;
  showUmbilical: boolean;
  pad2Rocket: RocketId | null;
  factoryActive: boolean;
  transportActive: boolean;
  vabActive: boolean;
  cryoActive: boolean;
  asdsActive: boolean;
  anyUnbuiltFloatingProgress: boolean;
}

/** 4 阶建筑外观进化：Lv.1–4 / Lv.5–14 / Lv.15–29 / Lv.30+ 。 */
export function facilityVisualTier(level: number): number {
  const thresholds = [1, 5, 15, 30];
  let tier = 0;
  for (let i = 0; i < thresholds.length; i++) {
    if (level >= thresholds[i]) tier = i;
  }
  return tier;
}

export function buildSceneModel(state: GameState, facilityLevels: Record<FacilityId, number>): SceneModel {
  const facilities: SceneFacilityView[] = FACILITY_ORDER.map((id) => {
    const built = state.facilities[id].built;
    const level = built ? facilityLevels[id] ?? 1 : 0;
    const isPad1 = id === 'pad1';
    return {
      id,
      built,
      mode: built ? 'active' : 'blueprint',
      tier: facilityVisualTier(level),
      level,
      showProgressBar: built && isPad1,
    };
  });
  const activePad: PadId = state.facilities.pad2_deep.built && state.activeRocket !== 'T1' ? 'pad2' : 'pad1';
  // 主视觉焦点始终是 1 号坪；2 号工位建成后额外展示并行重箭。
  const activeRocket = state.activeRocket;
  const pad1Ready = state.pipeline.pads.pad1.rocketOnPad;
  return {
    facilities,
    activePad: state.pipeline.pads.pad2.rocketOnPad && state.facilities.pad2_deep.built ? 'pad2' : 'pad1',
    rocket: activeRocket,
    rocketReady: pad1Ready,
    showUmbilical: state.facilities.cryo.built,
    pad2Rocket: state.facilities.pad2_deep.built ? activeRocket : null,
    factoryActive: state.facilities.factory.built,
    transportActive: state.facilities.transport.built,
    vabActive: state.facilities.vab.built,
    cryoActive: state.facilities.cryo.built,
    asdsActive: state.facilities.asds.built,
    anyUnbuiltFloatingProgress: false,
  };
}

export const LAUNCH_ANIM_SEC = 3.4;

/**
 * 发射姿态严格纯垂直：无论进度如何，x 恒为 padCenterX、rotation 恒为 0。
 */
export function computeLaunchPose(
  rocketId: RocketId,
  pad: PadId,
  progress: number,
  padCenterX: number,
  baseY: number,
): LaunchPose {
  const p = Math.max(0, Math.min(1.15, progress));
  const def = ROCKETS[rocketId];
  let lift = 0;
  let flame = 0;
  let smoke = 0;
  if (p < 0.16) {
    const k = p / 0.16;
    flame = k;
    smoke = k * 0.5;
  } else if (p < 0.95) {
    const k = (p - 0.16) / 0.79;
    const eased = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
    lift = eased * (def.heightPx + 760);
    flame = 1;
    smoke = Math.max(0, 1 - k * 1.35) * 0.9;
  } else {
    lift = def.heightPx + 800;
    flame = Math.max(0, 1 - (p - 0.95) / 0.12);
    smoke = 0;
  }
  return {
    rocketId,
    pad,
    progress: p,
    x: padCenterX,
    rotation: 0,
    lift,
    flame,
    smoke,
  };
}

export function facilityBlueprintItems(state: GameState): FacilityId[] {
  return FACILITY_ORDER.filter((id) => !state.facilities[id].built && id !== 'pad1');
}

export function facilityLabel(id: FacilityId): { name: string; stage: number } {
  const def = FACILITIES[id];
  return { name: def.blueprintLabel, stage: def.stage };
}
