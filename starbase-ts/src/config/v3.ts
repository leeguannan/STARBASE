import type {
  ActiveFlight,
  ProtocolDef,
  ProtocolId,
  RiskTier,
  RiskTierDef,
  WeatherDef,
  WeatherId,
} from '../core/types';

/** V3 深度经营：全局成长上限、里程碑与飞行时序。 */
export const MAX_TRACK_LEVEL = 100;
export const MAX_SUBSYSTEM_LEVEL = 50;
export const MAX_STATION_LEVEL = 60;
export const MILESTONE_STEP = 10;
export const TRACK_MILESTONE_MULT = 1.7;
export const SUBSYSTEM_MILESTONE_MULT = 1.75;
export const STATION_MILESTONE_MULT = 1.65;
export const MIN_FLIGHT_SEC = 4.5;
export const MAX_FLIGHT_SEC = 7.0;
export const IGNITION_DELAY_SEC = 1.6;
export const WEATHER_PERIOD_SEC = 180;
export const MAINTENANCE_MIN_SEC = 25;
export const MAINTENANCE_MAX_SEC = 60;
export const INSURANCE_PREMIUM_RATE = 0.15;
export const INSURANCE_PAYOUT_RATE = 0.75;
export const ACHIEVEMENT_GLOBAL_BONUS = 0.0025;
export const ACCIDENT_LEARNING_MAX = 0.07;

export const WEATHER_CYCLE: WeatherId[] = ['clear', 'jet', 'storm', 'alignment'];

export const WEATHERS: Record<WeatherId, WeatherDef> = {
  clear: {
    id: 'clear', name: '晴空窗口', en: 'CLEAR WINDOW', desc: '大气平稳 · 发射可靠性 +4%', color: '#3CE39A', icon: 'sun',
    successMod: 0.04, prepMod: 0, revenueMult: 1, deepRevenueMult: 1, payloadMult: 1,
  },
  jet: {
    id: 'jet', name: '高空急流', en: 'JET STREAM', desc: '风切变增强 · 可靠性 -6% · 整备 +10%', color: '#47D1FF', icon: 'wind',
    successMod: -0.06, prepMod: 0.1, revenueMult: 1, deepRevenueMult: 1, payloadMult: 1,
  },
  storm: {
    id: 'storm', name: '雷暴锋面', en: 'STORM FRONT', desc: '雷电窗口 · 可靠性 -16% · 紧急发射溢价 +55%', color: '#F2B84B', icon: 'storm',
    successMod: -0.16, prepMod: 0, revenueMult: 1.55, deepRevenueMult: 1, payloadMult: 1,
  },
  alignment: {
    id: 'alignment', name: '行星冲日', en: 'PLANETARY ALIGNMENT', desc: '深空测控增益 · 深空收益 +35% · 深空载重 +20%', color: '#C99BFF', icon: 'planet',
    successMod: 0, prepMod: 0, revenueMult: 1, deepRevenueMult: 1.35, payloadMult: 1.2,
  },
};

export function weatherIndexAt(gameTimeSec: number): number {
  return Math.floor(Math.max(0, gameTimeSec) / WEATHER_PERIOD_SEC) % WEATHER_CYCLE.length;
}

export function weatherAt(gameTimeSec: number): WeatherDef & { index: number; remainingSec: number } {
  const t = Math.max(0, gameTimeSec);
  const index = weatherIndexAt(t);
  const remainingSec = WEATHER_PERIOD_SEC - (t % WEATHER_PERIOD_SEC);
  return { ...WEATHERS[WEATHER_CYCLE[index]], index, remainingSec };
}

export const PROTOCOL_ORDER: ProtocolId[] = ['fast', 'standard', 'strict'];

export const PROTOCOLS: Record<ProtocolId, ProtocolDef> = {
  fast: { id: 'fast', name: '极速整备', desc: '整备速率 +30% · 发射可靠性 -8%', prepMod: 0.3, reliabilityMod: -0.08 },
  standard: { id: 'standard', name: '标准规程', desc: '整备与可靠性保持基线', prepMod: 0, reliabilityMod: 0 },
  strict: { id: 'strict', name: '严苛质检', desc: '整备速率 -25% · 发射可靠性 +8%', prepMod: -0.25, reliabilityMod: 0.08 },
};

/** Ⅰ–Ⅳ 级高危挑战任务：收益倍率 1.7 / 2.5 / 3.8 / 5.8，成功率逐级下降。 */
export const RISK_TIERS: Record<RiskTier, RiskTierDef> = {
  0: {
    tier: 0, name: '常规商业', codename: 'STANDARD', desc: '标准客户任务，无额外押金与违约金。',
    revenueMult: 1, successMod: 0, depositRate: 0, penaltyRate: 0, repLoss: 1, manualBonus: 0, color: '#7A9AB8',
  },
  1: {
    tier: 1, name: '高危 Ⅰ · 极限轨道', codename: 'RISK I', desc: '收益 +70% · 成功率 -6% · 押金 25% 成本',
    revenueMult: 1.7, successMod: -0.06, depositRate: 0.25, penaltyRate: 0.35, repLoss: 3, manualBonus: 0.12, color: '#47D1FF',
  },
  2: {
    tier: 2, name: '高危 Ⅱ · 深空窗口', codename: 'RISK II', desc: '收益 +150% · 成功率 -10% · 押金 50% 成本',
    revenueMult: 2.5, successMod: -0.1, depositRate: 0.5, penaltyRate: 0.6, repLoss: 6, manualBonus: 0.16, color: '#F2B84B',
  },
  3: {
    tier: 3, name: '高危 Ⅲ · 极限试验', codename: 'RISK III', desc: '收益 +280% · 成功率 -15% · 押金 90% 成本',
    revenueMult: 3.8, successMod: -0.15, depositRate: 0.9, penaltyRate: 1.0, repLoss: 10, manualBonus: 0.18, color: '#FF8B5C',
  },
  4: {
    tier: 4, name: '高危 Ⅳ · 星海豪赌', codename: 'RISK IV', desc: '收益 +480% · 成功率 -20% · 押金 150% 成本',
    revenueMult: 5.8, successMod: -0.2, depositRate: 1.5, penaltyRate: 1.6, repLoss: 16, manualBonus: 0.2, color: '#FF5E7A',
  },
};

export const RISK_TIER_ORDER: RiskTier[] = [0, 1, 2, 3, 4];

export interface EventOptionDef {
  id: string;
  label: string;
  desc: string;
  cashPct?: number;
  cashFlat?: number;
  science?: number;
  rep?: number;
  successBonus?: number;
  revenueMult?: number;
  prepMult?: number;
  costMult?: number;
  durationSec?: number;
  launches?: number;
  result: string;
}

export interface ManagementEventDef {
  id: string;
  title: string;
  source: string;
  desc: string;
  minStage: number;
  color: string;
  options: [EventOptionDef, EventOptionDef];
}

/** 14 个真实经营抉择：每个选项均改变资源或留下可查询的临时修正。 */
export const MANAGEMENT_EVENTS: ManagementEventDef[] = [
  {
    id: 'audit_offer', title: '加急适航审计', source: '航天局审查处', minStage: 0, color: '#47D1FF',
    desc: '审查处愿意增派一组签核工程师，但加急服务需要星港承担一部分费用。',
    options: [
      { id: 'accept', label: '支付加急费', desc: '支付 5% 流动资金 · 未来 4 次发射可靠性 +3%', cashPct: -0.05, successBonus: 0.03, launches: 4, result: '加急审计通过：4 次发射可靠性 +3%' },
      { id: 'decline', label: '按原计划排队', desc: '获得 2 科研 · 声誉 +1', science: 2, rep: 1, result: '按原计划送审：工程团队整理了 2 点科研数据' },
    ],
  },
  {
    id: 'supplier_batch', title: '供应商批次折扣', source: '特种合金联合体', minStage: 1, color: '#F2B84B',
    desc: '合金供应商愿以整批买断价交付，但需要一次性支付采购款。',
    options: [
      { id: 'buy', label: '买断整批', desc: '支付 8% 流动资金 · 未来 5 次发射成本 -10%', cashPct: -0.08, costMult: 0.9, launches: 5, result: '整批合金入库：5 次发射成本 -10%' },
      { id: 'inspect', label: '只做抽检', desc: '声誉 +2 · 科研 +2', rep: 2, science: 2, result: '抽检发现一处工艺改进点：科研 +2、声誉 +2' },
    ],
  },
  {
    id: 'engineer_overtime', title: '总装线连班申请', source: '总装厂长办公室', minStage: 1, color: '#FF8B5C',
    desc: '总装团队申请连续加班以清理积压工单，工会要求同步安排强制轮休。',
    options: [
      { id: 'overtime', label: '批准连班', desc: '未来 300 秒整备 +20% · 声誉 -2', prepMult: 1.2, durationSec: 300, rep: -2, result: '总装线连班：300 秒内整备 +20%，工会记录声誉 -2' },
      { id: 'rest', label: '安排轮休', desc: '未来 300 秒可靠性 +2% · 科研 +1', successBonus: 0.02, durationSec: 300, science: 1, result: '轮休后精神饱满：300 秒内可靠性 +2%' },
    ],
  },
  {
    id: 'lunar_data', title: '月面测绘图授权', source: '行星科学研究院', minStage: 2, color: '#C99BFF',
    desc: '研究院希望获得星港轨道遥测的独家授权，商业客户则愿意为公开版税付费。',
    options: [
      { id: 'exclusive', label: '签署独家授权', desc: '流动资金 +5% · 声誉 -1', cashPct: 0.05, rep: -1, result: '独家授权到账：流动资金 +5%，学术圈声誉 -1' },
      { id: 'open', label: '开放数据', desc: '声誉 +4 · 科研 +1', rep: 4, science: 1, result: '开放数据获得同行认可：声誉 +4、科研 +1' },
    ],
  },
  {
    id: 'storm_warning', title: '气象局联合演练', source: '星港气象中心', minStage: 0, color: '#F2B84B',
    desc: '雷暴季临近，气象中心邀请星港联合演练，或自行根据自由航线积累数据。',
    options: [
      { id: 'joint', label: '联合演练', desc: '支付 3% 流动资金 · 未来 3 次发射可靠性 +4%', cashPct: -0.03, successBonus: 0.04, launches: 3, result: '联合演练完成：3 次发射可靠性 +4%' },
      { id: 'free', label: '自由航线观测', desc: '科研 +3', science: 3, result: '自由航线记录了三组风切变数据：科研 +3' },
    ],
  },
  {
    id: 'cryo_inspection', title: '低温罐微裂纹', source: '推进剂农场质检组', minStage: 4, color: '#47D1FF',
    desc: '例行超声检查发现储罐夹层存在一条微小裂纹，可以停机复检或带压维持。',
    options: [
      { id: 'inspect', label: '立即停机复检', desc: '支付 4% 流动资金 · 未来 4 次发射可靠性 +2%', cashPct: -0.04, successBonus: 0.02, launches: 4, result: '复检排除隐患：4 次发射可靠性 +2%' },
      { id: 'defer', label: '带压维持并监控', desc: '未来 3 次发射成本 -8% · 可靠性 -1%', costMult: 0.92, successBonus: -0.01, launches: 3, result: '带压维持：3 次发射成本 -8%，可靠性 -1%' },
    ],
  },
  {
    id: 'media_launch', title: '发射直播独家', source: '星港品牌中心', minStage: 2, color: '#3CE39A',
    desc: '流媒体平台希望买断下一次发射的直播画面，但独家画面会限制商业客户转播。',
    options: [
      { id: 'sell', label: '出售直播权', desc: '流动资金 +4% · 未来 5 次发射收益 -6%', cashPct: 0.04, revenueMult: 0.94, launches: 5, result: '直播权到账：流动资金 +4%，5 次发射收益 -6%' },
      { id: 'documentary', label: '拍摄科研纪录片', desc: '科研 +4 · 声誉 +2', science: 4, rep: 2, result: '纪录片播出：科研 +4、声誉 +2' },
    ],
  },
  {
    id: 'reuse_hardware', title: '翻新件复用评估', source: '海上回收船坞', minStage: 5, color: '#F2B84B',
    desc: '船坞里有一批拆检后的二手阀门，成本更低，但需要决定是否装上新箭。',
    options: [
      { id: 'reuse', label: '装用翻新件', desc: '未来 4 次发射成本 -12% · 可靠性 -1.5%', costMult: 0.88, successBonus: -0.015, launches: 4, result: '翻新件上箭：4 次发射成本 -12%，可靠性 -1.5%' },
      { id: 'new', label: '采购全新件', desc: '支付 3% 流动资金 · 未来 4 次发射可靠性 +1.5%', cashPct: -0.03, successBonus: 0.015, launches: 4, result: '全新阀门验收：4 次发射可靠性 +1.5%' },
    ],
  },
  {
    id: 'talent_grant', title: '航天院校联合培养', source: '深空人才基金', minStage: 1, color: '#C99BFF',
    desc: '航天院校提出联合培养计划，星港可以出资共建实验室或安排内部导师制。',
    options: [
      { id: 'fund', label: '出资共建实验室', desc: '支付 5% 流动资金 · 科研 +8 · 声誉 +3', cashPct: -0.05, science: 8, rep: 3, result: '联合实验室挂牌：科研 +8、声誉 +3' },
      { id: 'mentor', label: '内部导师制', desc: '未来 5 次发射可靠性 +2%', successBonus: 0.02, launches: 5, result: '导师制结业：5 次发射可靠性 +2%' },
    ],
  },
  {
    id: 'rideshare_partner', title: '商业拼车伙伴', source: '轨道物流联盟', minStage: 3, color: '#47D1FF',
    desc: '一家物流联盟希望共享整流罩剩余空间，并愿意为优先配载支付溢价。',
    options: [
      { id: 'partner', label: '接受优先配载', desc: '未来 4 次发射收益 +8% · 声誉 -1', revenueMult: 1.08, rep: -1, launches: 4, result: '优先配载协议生效：4 次发射收益 +8%' },
      { id: 'solo', label: '保留独立任务', desc: '声誉 +3 · 科研 +1', rep: 3, science: 1, result: '独立任务排期：声誉 +3、科研 +1' },
    ],
  },
  {
    id: 'array_calibration', title: '深空阵列交叉校准', source: '深空测控阵', minStage: 6, color: '#47D1FF',
    desc: '测控阵可以消耗部分机时做全阵交叉校准，也可以对外公开观测窗口换取合作资源。',
    options: [
      { id: 'calibrate', label: '全阵校准', desc: '科研 -3 · 未来 6 次发射可靠性 +2.5%', science: -3, successBonus: 0.025, launches: 6, result: '全阵相位校准完成：6 次发射可靠性 +2.5%' },
      { id: 'open', label: '开放观测窗口', desc: '流动资金 +3% · 声誉 +2', cashPct: 0.03, rep: 2, result: '开放观测窗口：流动资金 +3%、声誉 +2' },
    ],
  },
  {
    id: 'insurance_rebate', title: '保险联合共保池', source: '航天保险联合体', minStage: 2, color: '#3CE39A',
    desc: '保险联合体希望星港加入共保池，以安全记录换取费率返还或公益基金。',
    options: [
      { id: 'join', label: '加入共保池', desc: '未来 8 次发射可靠性 +1.5%', successBonus: 0.015, launches: 8, result: '共保池风控互助：8 次发射可靠性 +1.5%' },
      { id: 'fund', label: '投入公益基金', desc: '声誉 +4 · 科研 +2', rep: 4, science: 2, result: '公益基金设立：声誉 +4、科研 +2' },
    ],
  },
  {
    id: 'fuel_hedge', title: '推进剂套期保值', source: '星港财务部', minStage: 4, color: '#F2B84B',
    desc: '甲烷与液氧现货价格波动，财务部提出套期保值或提高现货库存。',
    options: [
      { id: 'hedge', label: '锁定远期价格', desc: '未来 5 次发射成本 -10%', costMult: 0.9, launches: 5, result: '套期保值生效：5 次发射成本 -10%' },
      { id: 'spot', label: '现货快进快出', desc: '流动资金 +2% · 科研 +1', cashPct: 0.02, science: 1, result: '现货波段获利：流动资金 +2%、科研 +1' },
    ],
  },
  {
    id: 'night_launch', title: '夜间发射窗口', source: '靶场调度中心', minStage: 0, color: '#C99BFF',
    desc: '夜间窗口可以避开白天的空中交通管制，但团队需要适应低能见度作业。',
    options: [
      { id: 'night', label: '抢占夜间窗口', desc: '未来 300 秒整备 +15% · 可靠性 -2%', prepMult: 1.15, successBonus: -0.02, durationSec: 300, result: '夜间窗口启用：300 秒整备 +15%、可靠性 -2%' },
      { id: 'day', label: '等待白昼窗口', desc: '未来 300 秒可靠性 +2% · 科研 +1', successBonus: 0.02, durationSec: 300, science: 1, result: '白昼视距良好：300 秒可靠性 +2%' },
    ],
  },
];

export const MANAGEMENT_EVENT_MAP: Record<string, ManagementEventDef> = Object.fromEntries(MANAGEMENT_EVENTS.map((e) => [e.id, e]));

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  category: '成长' | '可靠' | '挑战' | '经济' | '设施' | '火箭' | '航程' | '试飞' | '乘员' | '深空';
  color: string;
  reward: { cash: number; science: number; rep: number };
}

/** 48 项成就图鉴（前 24 项为初版，R4 追加 24 项覆盖设施/火箭/航程/试飞/乘员/深空）。每领取一项：奖励资源 + 全局永久收益 +0.25%。 */
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_success', title: '初啼入轨', desc: '首次发射成功结算', category: '成长', color: '#3CE39A', reward: { cash: 600, science: 6, rep: 3 } },
  { id: 'first_failure', title: '失败是第一课', desc: '首次经历发射失败并完成检修', category: '成长', color: '#FF8B5C', reward: { cash: 300, science: 8, rep: 1 } },
  { id: 'streak_5', title: '五连捷', desc: '连续 5 次发射成功', category: '可靠', color: '#3CE39A', reward: { cash: 5000, science: 30, rep: 12 } },
  { id: 'streak_15', title: '十五连捷', desc: '连续 15 次发射成功', category: '可靠', color: '#F2B84B', reward: { cash: 60000, science: 150, rep: 45 } },
  { id: 'streak_30', title: '三十连捷', desc: '连续 30 次发射成功', category: '可靠', color: '#F2B84B', reward: { cash: 800000, science: 800, rep: 160 } },
  { id: 'accidents_5', title: '事故调查员', desc: '累计经历 5 次发射失败', category: '可靠', color: '#FF8B5C', reward: { cash: 8000, science: 60, rep: 10 } },
  { id: 'accidents_20', title: '百炼成钢', desc: '累计经历 20 次发射失败，事故学习达到上限', category: '可靠', color: '#FF8B5C', reward: { cash: 180000, science: 500, rep: 80 } },
  { id: 'reliability_90', title: '九成可靠', desc: '任意火箭综合发射可靠性达到 90%', category: '可靠', color: '#47D1FF', reward: { cash: 30000, science: 160, rep: 40 } },
  { id: 'phoenix_95', title: '涅槃可靠性', desc: '经历失败后，将综合可靠性提升至 95% 以上', category: '可靠', color: '#F2B84B', reward: { cash: 500000, science: 1200, rep: 180 } },
  { id: 'reliability_96', title: '近百分百', desc: '任意火箭综合发射可靠性达到 96%', category: '可靠', color: '#3CE39A', reward: { cash: 1200000, science: 2400, rep: 320 } },
  { id: 'risk_1', title: '高危入门', desc: '成功完成一次 Ⅰ 级高危发射', category: '挑战', color: '#47D1FF', reward: { cash: 12000, science: 50, rep: 16 } },
  { id: 'risk_2', title: '刀尖舞者', desc: '成功完成一次 Ⅱ 级高危发射', category: '挑战', color: '#F2B84B', reward: { cash: 80000, science: 220, rep: 55 } },
  { id: 'risk_3', title: '深空赌徒', desc: '成功完成一次 Ⅲ 级高危发射', category: '挑战', color: '#FF8B5C', reward: { cash: 420000, science: 760, rep: 130 } },
  { id: 'risk_4', title: '星海豪赌', desc: '成功完成一次 Ⅳ 级高危发射', category: '挑战', color: '#FF5E7A', reward: { cash: 2600000, science: 2800, rep: 420 } },
  { id: 'challenge_first', title: '首次手动试飞', desc: '在手动试飞或精准回收中获得 A 级以上', category: '挑战', color: '#47D1FF', reward: { cash: 9000, science: 45, rep: 15 } },
  { id: 'challenge_all', title: '四项全能', desc: '在试飞与回收挑战中累计达成 S/A/B/C 四级评价', category: '挑战', color: '#C99BFF', reward: { cash: 250000, science: 600, rep: 120 } },
  { id: 'recoveries_10', title: '海上十连收', desc: '累计完成 10 次海上回收或入库翻新', category: '挑战', color: '#3CE39A', reward: { cash: 150000, science: 320, rep: 70 } },
  { id: 'blackbox_20', title: '黑匣子收藏家', desc: '累计取得 20 份成功飞行黑匣子数据', category: '可靠', color: '#47D1FF', reward: { cash: 180000, science: 900, rep: 80 } },
  { id: 'insured_10', title: '风险共担', desc: '累计获得 10 次保险理赔', category: '经济', color: '#3CE39A', reward: { cash: 60000, science: 120, rep: 30 } },
  { id: 'stage4', title: '极寒边陲', desc: '建成低温推进剂农场与脐带塔', category: '成长', color: '#47D1FF', reward: { cash: 35000, science: 120, rep: 30 } },
  { id: 't8', title: '方舟启航', desc: '解锁 T8 方舟深空母舰', category: '成长', color: '#F2B84B', reward: { cash: 400000, science: 1600, rep: 200 } },
  { id: 'station_6', title: '六舱齐备', desc: '建成全部 6 个轨道站模块', category: '经济', color: '#C99BFF', reward: { cash: 900000, science: 1800, rep: 260 } },
  { id: 'europa', title: '木卫二前哨', desc: '完成木卫二深空站远征工程', category: '经济', color: '#3CE39A', reward: { cash: 3000000, science: 3600, rep: 500 } },
  { id: 'tech_20', title: '科技全景', desc: '研发全部 20 项科技节点', category: '成长', color: '#47D1FF', reward: { cash: 1800000, science: 2200, rep: 360 } },
  // ── R4：设施维度（建造数 / 产线等级 / 满级矩阵） ───────────────────────────
  { id: 'facility_built_5', title: '厂区成形', desc: '建成 5 座核心设施', category: '设施', color: '#3CE39A', reward: { cash: 13000, science: 60, rep: 15 } },
  { id: 'facility_all_7', title: '全港落成', desc: '7 座设施全部建成', category: '设施', color: '#47D1FF', reward: { cash: 900000, science: 1500, rep: 260 } },
  { id: 'facility_track_30', title: '产线精进', desc: '任一产线升级至 30 级', category: '设施', color: '#F2B84B', reward: { cash: 60000, science: 260, rep: 55 } },
  { id: 'facility_track_sum_300', title: '工坊百级', desc: '全部产线累计等级达 300', category: '设施', color: '#E5A93B', reward: { cash: 400000, science: 1100, rep: 180 } },
  { id: 'facility_all_max', title: '满级矩阵', desc: '21 条产线全部达到满级', category: '设施', color: '#C99BFF', reward: { cash: 2600000, science: 3200, rep: 480 } },
  // ── R4：火箭维度（解锁层级 / 部件等级 / 发射次数） ─────────────────────────
  { id: 'rocket_t5', title: '洲际箭成', desc: '解锁 T5 重型运载火箭', category: '火箭', color: '#47D1FF', reward: { cash: 149000, science: 500, rep: 91 } },
  { id: 'rocket_t7', title: '深空巨箭', desc: '解锁 T7 深空运载火箭', category: '火箭', color: '#F2B84B', reward: { cash: 1100000, science: 2200, rep: 300 } },
  { id: 'rocket_parts_15', title: '四件齐配', desc: '同一火箭四部件均达 15 级', category: '火箭', color: '#C99BFF', reward: { cash: 260000, science: 700, rep: 120 } },
  { id: 'rocket_launch_50', title: '五十连发', desc: '同一型号累计发射 50 次', category: '火箭', color: '#FF8B5C', reward: { cash: 700000, science: 1500, rep: 240 } },
  // ── R4：航程维度（里程碑领取数 / 轨道门槛 / 加法倍率） ─────────────────────
  { id: 'ms_claimed_8', title: '阶梯初成', desc: '领取 8 个高度里程碑', category: '航程', color: '#47D1FF', reward: { cash: 29000, science: 149, rep: 35 } },
  { id: 'ms_claimed_18', title: '全程阶梯', desc: '领取全部 18 个高度里程碑', category: '航程', color: '#F2B84B', reward: { cash: 2200000, science: 3400, rep: 520 } },
  { id: 'ms_geo', title: '同步轨道', desc: '达成地球同步轨道里程碑', category: '航程', color: '#C99BFF', reward: { cash: 800000, science: 1700, rep: 260 } },
  { id: 'ms_bonus_150', title: '加法红利', desc: '里程碑加法倍率累计达 150%', category: '航程', color: '#E5A93B', reward: { cash: 1400000, science: 2400, rep: 340 } },
  // ── R4：试飞维度（最佳高度 / 手动试飞 / 评价等级） ─────────────────────────
  { id: 'trial_alt_100', title: '破百公里', desc: '单次飞行有效航程突破 100 公里', category: '试飞', color: '#3CE39A', reward: { cash: 20000, science: 91, rep: 25 } },
  { id: 'trial_alt_360', title: '近地巡航', desc: '单次飞行有效航程达到 360 公里', category: '试飞', color: '#47D1FF', reward: { cash: 180000, science: 560, rep: 105 } },
  { id: 'trial_grade_s', title: 'S 级试飞', desc: '试飞与回收评价达成 S 级', category: '试飞', color: '#FF8B5C', reward: { cash: 120000, science: 420, rep: 91 } },
  { id: 'trial_manual_5', title: '手动五连', desc: '累计完成 5 次手动试飞或回收', category: '试飞', color: '#F2B84B', reward: { cash: 95000, science: 320, rep: 75 } },
  // ── R4：乘员维度（招募数 / 等级合计 / 岗位分配） ───────────────────────────
  { id: 'crew_all_12', title: '全员到齐', desc: '招募全部 12 名航天员', category: '乘员', color: '#3CE39A', reward: { cash: 480000, science: 1300, rep: 211 } },
  { id: 'crew_level_30', title: '精英成团', desc: '航天员等级合计达到 30', category: '乘员', color: '#47D1FF', reward: { cash: 240000, science: 700, rep: 131 } },
  { id: 'crew_posted_6', title: '六岗在册', desc: '6 名航天员派驻到岗', category: '乘员', color: '#C99BFF', reward: { cash: 320000, science: 900, rep: 160 } },
  // ── R4：深空维度（轨道舱 / 深空远征） ─────────────────────────────────────
  { id: 'ds_station_3', title: '三舱对接', desc: '建成 3 个轨道站模块', category: '深空', color: '#47D1FF', reward: { cash: 360000, science: 900, rep: 171 } },
  { id: 'ds_station_deep', title: '深空双舱', desc: '建成加注坞与深空测控阵', category: '深空', color: '#C99BFF', reward: { cash: 1900000, science: 2800, rep: 400 } },
  { id: 'ds_expedition_3', title: '三程远征', desc: '完成 3 条深空远征工程', category: '深空', color: '#F2B84B', reward: { cash: 1500000, science: 2600, rep: 380 } },
  { id: 'ds_mars', title: '红色前哨', desc: '完成火星先遣前哨远征', category: '深空', color: '#FF8B5C', reward: { cash: 2400000, science: 3400, rep: 500 } },
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDef> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

export function milestoneFactor(level: number, step: number, mult: number): number {
  return Math.pow(mult, Math.floor(Math.max(0, level) / step));
}

export function milestoneProgress(level: number, step = MILESTONE_STEP): { next: number; remaining: number; factor: number; index: number } {
  const lv = Math.max(0, Math.floor(level));
  const index = Math.floor(lv / step);
  const next = (index + 1) * step;
  return { next, remaining: next - lv, factor: Math.pow(TRACK_MILESTONE_MULT, index), index };
}

export function flightDurationForTier(tier: number): number {
  return Math.min(MAX_FLIGHT_SEC, MIN_FLIGHT_SEC + Math.max(0, tier - 1) * 0.35);
}

export function flightPhaseLabel(flight: Pick<ActiveFlight, 'elapsedSec' | 'durationSec' | 'success' | 'rocketId'>, rocketName: string): string {
  const p = Math.min(1, flight.elapsedSec / Math.max(0.1, flight.durationSec));
  if (p < 0.2) return '点火升空 · 一级动力飞行';
  if (p < 0.42) return '跨声速 · 最大动压';
  if (p < 0.68) return '级间分离 · 上面级加速';
  if (p < 0.9) return flight.success ? `${rocketName} 入轨滑行 · 数据回传` : '遥测异常 · 地面确认中';
  return flight.success ? '载荷分离 · 等待终局确认' : '任务失联 · 事故调查中';
}
