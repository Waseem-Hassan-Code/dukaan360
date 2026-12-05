import type { ViewStyle } from 'react-native';
import { alpha, colors, shade } from './colors';
import { isDark } from './scheme';

/**
 * Claymorphism = a soft outer drop shadow + an inner highlight on the top-left
 * + an inner shade on the bottom-right, on large rounded shapes. React Native
 * 0.76+ draws CSS box-shadow (including `inset`) natively on the new
 * architecture, so the clay look needs no images.
 */
const warm = '120, 92, 70';

/**
 * Inner highlight (light catching the top-left) at a light-theme strength.
 * Dark clay keeps the same geometry but the highlight is a faint glow, or
 * everything would look lit from inside.
 */
export function hl(a: number): string {
  return isDark ? `rgba(255, 255, 255, ${+(a * 0.1).toFixed(3)})` : `rgba(255, 255, 255, ${a})`;
}

/** Inner/outer shade at a light-theme strength: warm brown by day, near-black at night. */
export function sh(a: number): string {
  return isDark ? `rgba(0, 0, 0, ${Math.min(0.75, +(a * 3.2).toFixed(3))})` : `rgba(${warm}, ${a})`;
}

export const radius = { xs: 10, sm: 14, md: 20, lg: 26, xl: 34, pill: 999 } as const;
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/** A 1 px frosted rim drawn as an inset shadow (glass edge catching the light). */
const rim = `inset 0px 0px 0px 1px ${isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.7)'}`;

export const shadows = {
  /** Cards and panels: clay depth + frosted rim. */
  raised: `8px 12px 26px ${sh(0.14)}, ${rim}, inset -6px -8px 14px ${sh(0.07)}, inset 6px 6px 12px ${hl(0.85)}`,
  /** Small controls: chips, steppers, tiles. */
  soft: `4px 6px 14px ${sh(0.13)}, ${rim}, inset -3px -4px 8px ${sh(0.07)}, inset 3px 3px 6px ${hl(0.85)}`,
  /** Pressed-in look for fields and wells. */
  inset: `inset 3px 4px 9px ${sh(0.15)}, inset -3px -3px 7px ${hl(0.8)}`,
  /** Floating elements: tab bar, sheets, toasts. */
  float: `0px 16px 36px ${sh(0.22)}, ${rim}, inset -5px -7px 12px ${sh(0.06)}, inset 5px 5px 10px ${hl(0.9)}`,
  none: 'none',
} as const;

/** Small inset well (icon blobs, tiles): shade bottom-right, highlight top-left. */
export function wellShadow(shade = 0.1, light = 0.85): string {
  return `inset -2px -3px 6px ${sh(shade)}, inset 2px 2px 5px ${hl(light)}`;
}

/** Top-down light sheen laid over glass surfaces. */
export const SHEEN_STRENGTH = isDark ? 0.14 : 1;
export function sheenStops(strength = 1, onColor = false): [string, string, string] {
  const k = strength * (onColor ? 1 : SHEEN_STRENGTH);
  return [`rgba(255, 255, 255, ${+(0.55 * k).toFixed(3)})`, `rgba(255, 255, 255, ${+(0.12 * k).toFixed(3)})`, 'rgba(255, 255, 255, 0)'];
}
export const SHEEN: [string, string, string] = sheenStops(1);

/** Outer glow-shadow of a coloured clay element. */
export function coloredOuterShadow(hex: string, strength = 1): string {
  return `${6 * strength}px ${10 * strength}px ${22 * strength}px ${alpha(hex, isDark ? 0.22 : 0.34)}`;
}

/** Inner highlight and shade of a coloured clay element. */
export function coloredInnerShadow(hex: string): string {
  return `inset 0px 1px 0px 0px rgba(255, 255, 255, 0.45), inset -4px -6px 12px ${alpha(shade(hex, -0.45), 0.45)}, inset 4px 5px 9px ${alpha('#FFFFFF', 0.36)}`;
}

/** Full clay shadow for a flat-coloured element (badges, small buttons). */
export function coloredShadow(hex: string, strength = 1): string {
  return `${coloredOuterShadow(hex, strength)}, ${coloredInnerShadow(hex)}`;
}

/** Glassy rim on coloured clay: a light 1 px edge on top. */
export const COLORED_RIM = 'inset 0px 1px 0px 0px rgba(255, 255, 255, 0.45)';

export type ClayVariant = 'raised' | 'soft' | 'inset' | 'float' | 'flat';

export function claySurface(variant: ClayVariant, bg?: string): ViewStyle {
  switch (variant) {
    case 'inset':
      return { backgroundColor: bg ?? colors.sunken, boxShadow: shadows.inset };
    case 'flat':
      return { backgroundColor: bg ?? colors.surfaceAlt };
    case 'soft':
      return { backgroundColor: bg ?? colors.surface, boxShadow: shadows.soft };
    case 'float':
      return { backgroundColor: bg ?? colors.glassStrong, boxShadow: shadows.float };
    default:
      return { backgroundColor: bg ?? colors.surface, boxShadow: shadows.raised };
  }
}

/** Gradient stops for colored clay faces (lighter top-left → deeper bottom-right). */
export function clayGradient(hex: string): [string, string] {
  return [shade(hex, 0.14), shade(hex, -0.08)];
}
