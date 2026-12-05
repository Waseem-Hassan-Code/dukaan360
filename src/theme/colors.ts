/**
 * Warm clay palette. Surfaces are soft paper tones; colour is reserved for
 * actions (terracotta = sell, teal = wholesale) and status.
 */
export const colors = {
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

  white: '#FFFFFF',
  black: '#000000',
  scrim: 'rgba(43, 33, 24, 0.38)',
} as const;

export type ColorName = keyof typeof colors;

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
