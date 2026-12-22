import type { ExpeditionDef, ExpeditionId, SkinDef } from '../core/types';

export const EXPEDITION_ORDER: ExpeditionId[] = [
  'leo_constellation',
  'geo_relay',
  'lunar_base',
  'mars_outpost',
  'europa_station',
];

export const EXPEDITIONS: Record<ExpeditionId, ExpeditionDef> = {
  leo_constellation: {
    id: 'leo_constellation',
    name: '近地轨道星座',
    subtitle: 'LEO CONSTELLATION · 一期工程',
    desc: '由 72 颗低轨通信与遥感卫星组成全球覆盖星座，需持续发射可复用中型火箭运送有效载荷。',
    minTier: 3,
    requiredTons: 80,
    segmentWeights: [0.3, 0.3, 0.4],
    rewardCash: 180000,
    rewardScience: 260,
    rewardRep: 90,
    requiredStation: 'core',
    requiredTech: ['rideshare'],
    passiveBonusText: '全港发射收益永久 +5%',
    permanentBonus: { key: 'allRevenue', value: 0.05 },
  },
  geo_relay: {
    id: 'geo_relay',
    name: '同步轨道中继',
    subtitle: 'GEO RELAY · 二期工程',
    desc: '在地球同步轨道部署大型数据中继与深空通信 gateway，服务后续月球与火星任务。',
    minTier: 5,
    requiredTons: 220,
    segmentWeights: [0.25, 0.35, 0.4],
    rewardCash: 650000,
    rewardScience: 650,
    rewardRep: 220,
    requiredStation: 'core',
    requiredTech: ['orbital_cryo_depot'],
    passiveBonusText: '全港科研产出永久 +8%',
    permanentBonus: { key: 'scienceGain', value: 0.08 },
  },
  lunar_base: {
    id: 'lunar_base',
    name: '月球极地基地',
    subtitle: 'LUNAR POLAR BASE · 三期工程',
    desc: '在月球南极沙克尔顿坑边缘建立永久考察站，部署原位制氧工厂与核电源。',
    minTier: 6,
    requiredTons: 420,
    segmentWeights: [0.3, 0.3, 0.4],
    rewardCash: 1800000,
    rewardScience: 1500,
    rewardRep: 500,
    requiredStation: 'lab',
    requiredTech: ['lunar_isru'],
    passiveBonusText: '全港发射收益永久 +8%',
    permanentBonus: { key: 'allRevenue', value: 0.08 },
  },
  mars_outpost: {
    id: 'mars_outpost',
    name: '火星先遣前哨',
    subtitle: 'MARS OUTPOST · 四期工程',
    desc: '在乌托邦平原建立可容纳 12 名乘员的火星先遣基地，完成居住舱、温室与推进剂工厂建设。',
    minTier: 7,
    requiredTons: 800,
    segmentWeights: [0.3, 0.3, 0.4],
    rewardCash: 5200000,
    rewardScience: 3400,
    rewardRep: 1200,
    requiredStation: 'refuel',
    requiredTech: ['mars_supply_line'],
    passiveBonusText: '全港发射收益永久 +12%',
    permanentBonus: { key: 'allRevenue', value: 0.12 },
  },
  europa_station: {
    id: 'europa_station',
    name: '木卫二深空站',
    subtitle: 'EUROPA DEEP STATION · 终局工程',
    desc: '方舟深空母舰多次远征外太阳系，在木卫二冰下海洋建立人类首个外行星科研前哨。',
    minTier: 8,
    requiredTons: 1400,
    segmentWeights: [0.3, 0.3, 0.4],
    rewardCash: 18000000,
    rewardScience: 9000,
    rewardRep: 3200,
    requiredStation: 'ttcd',
    requiredTech: ['deep_energy_array'],
    passiveBonusText: '全港发射收益永久 +15%',
    permanentBonus: { key: 'allRevenue', value: 0.15 },
  },
};

export const SKINS: SkinDef[] = [
  { id: 'classic', name: '深蓝工程蓝图', minEra: 0, accent: '#F2B84B', glow: '#47D1FF' },
  { id: 'aurora', name: '极光星港', minEra: 1, accent: '#7FFFE0', glow: '#7A8CFF' },
  { id: 'ember', name: '赤焰火星', minEra: 2, accent: '#FF8B5C', glow: '#F2B84B' },
  { id: 'nebula', name: '星云方舟', minEra: 3, accent: '#C9B6FF', glow: '#FF7AD9' },
];

export function getSkin(era: number): SkinDef {
  let active = SKINS[0];
  for (const skin of SKINS) {
    if (era >= skin.minEra) active = skin;
  }
  return active;
}
