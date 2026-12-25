import { TECH_BRANCH_META, TECH_BRANCH_ORDER } from './tech';

export const COLORS = {
  bg0: '#07111F',
  bg1: '#0B1A2E',
  bg2: '#10243C',
  bg3: '#16314F',
  panel: '#0D2036',
  panelLight: '#132B47',
  panelDeep: '#09172A',
  line: '#1D3A57',
  lineSoft: 'rgba(71, 209, 255, 0.16)',
  grid: 'rgba(71, 209, 255, 0.055)',
  gridStrong: 'rgba(71, 209, 255, 0.11)',
  amber: '#F2B84B',
  amberBright: '#FFD37A',
  amberDeep: '#9A6B1F',
  cyan: '#47D1FF',
  cyanBright: '#9AE8FF',
  cyanDeep: '#1B6D91',
  green: '#3CE39A',
  greenBright: '#8CF5C7',
  greenDeep: '#176A4C',
  red: '#FF6B6B',
  redDeep: '#7A2A32',
  purple: '#9D8CFF',
  white: '#F3F8FF',
  text: '#E8F2FF',
  textSoft: '#A9C0D9',
  textMuted: '#7895B3',
  disabledText: '#7A9AB8',
  disabledBg: '#122338',
  disabledStroke: '#27415C',
  overlay: 'rgba(3, 9, 18, 0.82)',
  overlaySoft: 'rgba(4, 12, 24, 0.68)',
  shadow: 'rgba(0, 0, 0, 0.45)',
} as const;

export const FONT_UI =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
export const FONT_MONO =
  '"SF Mono", "Menlo", "Consolas", "PingFang SC", monospace';

export const DESIGN_WIDTH = 1080;
export const DESIGN_HEIGHT = 1920;

export const RADIUS = {
  sm: 10,
  md: 18,
  lg: 26,
  xl: 34,
  pill: 999,
} as const;

/** R2 分支配色与中文名直接取自科技树元信息，避免两处各写一份而走样。 */
export const BRANCH_COLORS: Record<string, string> = Object.fromEntries(
  TECH_BRANCH_ORDER.map((b) => [b, TECH_BRANCH_META[b].color]),
);

export const BRANCH_NAMES: Record<string, string> = Object.fromEntries(
  TECH_BRANCH_ORDER.map((b) => [b, TECH_BRANCH_META[b].name]),
);

export const BRANCH_NAMES_EN: Record<string, string> = {
  common: 'GENERAL',
  factory: 'FACTORY',
  launch: 'LAUNCH',
  cargo: 'CARGO',
  recovery: 'RECOVERY',
};
