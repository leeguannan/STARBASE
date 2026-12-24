/**
 * R1.5 极简工程蓝图视觉令牌（唯一真源）。
 * 全界面只允许：午夜蓝黑底 + 翡翠绿主操作 + 科技青 + 琥珀微标；禁止亮黄大面积渐变与药丸圆角。
 */
export const DS = {
  bgDeep: '#060C14',
  bgTop: '#07101B',
  grid: 'rgba(120, 185, 230, 0.055)',
  gridStrong: 'rgba(120, 185, 230, 0.10)',

  green: '#17C983',
  greenPressed: '#12B475',
  greenInk: '#03140C',
  greenDim: '#162330',
  greenDimText: '#52697E',

  cyan: '#29C7E8',
  cyanSoft: '#7FE4F7',
  amber: '#E5A93B',
  red: '#E5604D',

  card: '#0B1420',
  cardPressed: '#0F1B2A',
  goalBg: '#0A131E',
  stroke: 'rgba(130, 185, 225, 0.16)',
  strokeStrong: 'rgba(130, 185, 225, 0.30)',
  hair: 'rgba(130, 185, 225, 0.10)',

  tabOn: '#1BA6D6',
  tabOff: '#0C1624',
  navBg: '#070E18',

  ice: '#E8F2FA',
  iceSoft: '#9FB8CC',
  muted: '#6C879E',
  dim: '#4A6076',
  white: '#FFFFFF',
} as const;

/** 工程微圆角（6–10px）。 */
export const R = { xs: 4, sm: 6, md: 8, lg: 10 } as const;
