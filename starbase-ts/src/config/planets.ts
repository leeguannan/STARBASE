/**
 * R4「星球」页纯配置。
 *
 * 这里只放**静态数据**：三个视图（地球 / 月球 / 火星）的球体配色与球面锚点坐标。
 * 解锁状态、产能、进度、费用一律在运行时从 GameState / DerivedStats / GameSimulation 读取，
 * 不写进配置，避免出现第二份真源。
 */

import type { ExpeditionId, FacilityId, StationModuleId } from '../core/types';

export type PlanetViewId = 'earth' | 'moon' | 'mars';

/** 锚点归属类型：发射场设施 / 轨道空间站 / 深空远征。 */
export type PlanetAnchorKind = 'facility' | 'station' | 'expedition';

export interface PlanetAnchorConfig {
  /** 锚点 id，同时作为命中 id 后缀：planets:anchor:<id> */
  id: string;
  /** 球面标签（同时用于锚点索引行）。 */
  label: string;
  lat: number;
  lon: number;
  kind: PlanetAnchorKind;
  /** kind='facility' → FacilityId；kind='station' → StationModuleId；kind='expedition' → ExpeditionId */
  target: FacilityId | StationModuleId | ExpeditionId;
  /** 锚点主色（缺省用视图 anchorColor）。 */
  color?: string;
  /** 详情卡副标题。 */
  note?: string;
}

export interface PlanetViewConfig {
  id: PlanetViewId;
  /** 页签文字。 */
  label: string;
  /** 视图标题（详情区）。 */
  title: string;
  /** 一句话说明。 */
  subtitle: string;
  /** 大气外缘环颜色。 */
  atmosphereColor: string;
  /** 经纬网格颜色。 */
  gridColor: string;
  /** 网格透明度（0~1）。 */
  gridAlpha: number;
  /** 轨道环倾角（弧度）。 */
  orbitTilt: number;
  /** 是否绘制轨道环。 */
  showOrbits: boolean;
  /** 锚点主色。 */
  anchorColor: string;
  /** 选中锚点色。 */
  activeColor: string;
  /** 球面锚点。 */
  anchors: PlanetAnchorConfig[];
  /** 该视图下要展示的深空远征（按顺序）。 */
  expeditions: ExpeditionId[];
}

/** 页签顺序。 */
export const PLANET_VIEW_ORDER: PlanetViewId[] = ['earth', 'moon', 'mars'];

export const PLANET_VIEWS: Record<PlanetViewId, PlanetViewConfig> = {
  earth: {
    id: 'earth',
    label: '地球',
    title: '地球 · 发射场与轨道节点',
    subtitle: '拖拽球体旋转 · 点击锚点查看站点',
    atmosphereColor: '#29C7E8',
    gridColor: '#5FB6D8',
    gridAlpha: 0.22,
    orbitTilt: 0.38,
    showOrbits: true,
    anchorColor: '#17C983',
    activeColor: '#29C7E8',
    anchors: [
      { id: 'pad1', label: '试验场', lat: 39.9, lon: 116.4, kind: 'facility', target: 'pad1', color: '#17C983', note: '1 号基础发射坪' },
      { id: 'asds', label: '海岸发射场', lat: 19.6, lon: 110.0, kind: 'facility', target: 'asds', color: '#29C7E8', note: '海上回收平台与翻新船坞' },
      { id: 'pad2_deep', label: '双塔发射场', lat: 41.6, lon: 123.4, kind: 'facility', target: 'pad2_deep', color: '#E5A93B', note: '2 号重型发射工位 · 深空测控阵列' },
      { id: 'station.core', label: '轨道补给站', lat: 0, lon: 90, kind: 'station', target: 'core', color: '#29C7E8', note: '核心舱 · 六大模块' },
    ],
    expeditions: [],
  },
  moon: {
    id: 'moon',
    label: '月球',
    title: '月球 · 极地基地与中继',
    subtitle: '深空远征节点 · 拖拽旋转',
    atmosphereColor: '#8FB4D4',
    gridColor: '#7FA6C4',
    gridAlpha: 0.18,
    orbitTilt: -0.22,
    showOrbits: true,
    anchorColor: '#C6DCF0',
    activeColor: '#29C7E8',
    anchors: [
      { id: 'lunar_base', label: '月球极地基地', lat: -85, lon: 0, kind: 'expedition', target: 'lunar_base', color: '#C6DCF0', note: '永久 · 全港收益 +8%' },
      { id: 'geo_relay', label: '地月中继', lat: 0, lon: 180, kind: 'expedition', target: 'geo_relay', color: '#29C7E8', note: '永久 · 科研产出 +8%' },
    ],
    expeditions: ['geo_relay', 'lunar_base'],
  },
  mars: {
    id: 'mars',
    label: '火星',
    title: '火星 · 前哨与深空站',
    subtitle: '深空远征节点 · 拖拽旋转',
    atmosphereColor: '#E5A93B',
    gridColor: '#C08A46',
    gridAlpha: 0.18,
    orbitTilt: 0.16,
    showOrbits: true,
    anchorColor: '#E5A93B',
    activeColor: '#29C7E8',
    anchors: [
      { id: 'mars_outpost', label: '火星先遣前哨', lat: -14, lon: 250, kind: 'expedition', target: 'mars_outpost', color: '#E5A93B', note: '永久 · 全港收益 +12%' },
      { id: 'europa_station', label: '木卫二深空站', lat: 60, lon: 120, kind: 'expedition', target: 'europa_station', color: '#C6DCF0', note: '永久 · 全港收益 +15%' },
    ],
    expeditions: ['mars_outpost', 'europa_station'],
  },
};

/** 页签项（与 PLANET_VIEW_ORDER 同步）。 */
export const PLANET_SUBTABS: Array<{ id: PlanetViewId; label: string }> = PLANET_VIEW_ORDER.map((id) => ({
  id,
  label: PLANET_VIEWS[id].label,
}));

/** 视图 id 归一化：非法值一律回落到地球。 */
export function normalizePlanetView(raw: string | undefined | null): PlanetViewId {
  return raw === 'moon' || raw === 'mars' ? raw : 'earth';
}
