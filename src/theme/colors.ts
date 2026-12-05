import { isDark } from './scheme';

/**
 * Warm clay palette. Surfaces are soft paper tones; colour is reserved for
 * actions (terracotta = sell, teal = wholesale) and status.
 */
const light = {
  bg: '#F3EEE8',
  bgDeep: '#EAE1D7',
  /** Frosted surface: translucent so the ambient colour behind shows through. */
  surface: 'rgba(253, 250, 246, 0.72)',
  surfaceSolid: '#FBF8F4',
  surfaceAlt: 'rgba(248, 242, 235, 0.7)',
  sunken: 'rgba(234, 225, 215, 0.78)',
  /** Stronger frost for floating chrome (tab bar, sheets, bars) that sits over content. */
  glassStrong: 'rgba(251, 247, 242, 0.9)',
  glassEdge: 'rgba(255, 255, 255, 0.75)',

  ink: '#2B2118',
  inkSoft: '#5C4E42',
  muted: '#8C7D70',
  faint: '#B7AA9C',
  line: '#E2D7CB',

  primary: '#E8673A',
  /** Primary as text or icon on light/soft grounds. */
  primaryDeep: '#C24E24',
  primarySoft: '#FBE3D7',
  onPrimary: '#FFFFFF',

  teal: '#2F7D74',
  tealDeep: '#1F5C55',
  tealSoft: '#D6ECE8',

  success: '#3E9E68',
  successSoft: '#DAF0E2',
  danger: '#D2473F',
  dangerSoft: '#F9DFDB',
  warning: '#C9861C',
  warningSoft: '#F8EACB',
  sky: '#4C8DD9',
  skySoft: '#DDE9F8',
  plum: '#8A5CC2',
  plumSoft: '#EBE0F6',

  /** Knobs, paper and on-colour text: white in both schemes. */
  white: '#FFFFFF',
  black: '#000000',
  /** Barcodes and receipts are always dark-on-white paper. */
  paper: '#FFFFFF',
  scrim: 'rgba(43, 33, 24, 0.38)',
};

export type Palette = { [K in keyof typeof light]: string };

/**
 * Dark clay: warm charcoal instead of grey, so the terracotta and teal keep
 * their warmth. Soft tints become deep tinted wells; "deep" accents become
 * the lighter readable tone (they are used as text on soft grounds).
 */
const dark: Palette = {
  bg: '#1B1613',
  bgDeep: '#141010',
  surface: 'rgba(48, 40, 35, 0.74)',
  surfaceSolid: '#2A231F',
  surfaceAlt: 'rgba(42, 35, 30, 0.72)',
  sunken: 'rgba(14, 11, 9, 0.5)',
  glassStrong: 'rgba(38, 32, 28, 0.94)',
  glassEdge: 'rgba(255, 255, 255, 0.09)',

  ink: '#F5EDE5',
  inkSoft: '#D2C4B7',
  muted: '#A29385',
  faint: '#6F6359',
  line: '#3B322B',

  primary: '#EE7446',
  primaryDeep: '#FF9F78',
  primarySoft: '#46281C',
  onPrimary: '#FFFFFF',

  teal: '#36958A',
  tealDeep: '#7AD3C7',
  tealSoft: '#1B3835',

  success: '#4FBA7E',
  successSoft: '#1C3527',
  danger: '#F0675D',
  dangerSoft: '#46221F',
  warning: '#E3A440',
  warningSoft: '#41321A',
  sky: '#6FA9EE',
  skySoft: '#1D2E45',
  plum: '#AC86E0',
  plumSoft: '#322642',

  white: '#FFFFFF',
  black: '#000000',
  paper: '#FFFFFF',
  scrim: 'rgba(0, 0, 0, 0.6)',
};

export const LIGHT_PALETTE: Palette = light;
export const DARK_PALETTE: Palette = dark;
export const colors: Palette = isDark ? dark : light;

export type ColorName = keyof Palette;

/** "#RRGGBB" + alpha → "rgba(…)". */
export function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Mixes a colour toward white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  const target = amount >= 0 ? 255 : 0;
  const k = Math.abs(amount);
  const mix = (c: number) => Math.round(c + (target - c) * k);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase()}`;
}
