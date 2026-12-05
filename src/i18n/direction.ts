import { I18nManager } from 'react-native';
import { isRTL } from './core';

/**
 * The layout direction this run of the app was laid out with. Transforms
 * (translateX) are physical, so sliding indicators multiply by DIR.
 */
export const LAYOUT_RTL: boolean = I18nManager.isRTL;
export const DIR: 1 | -1 = LAYOUT_RTL ? -1 : 1;

/** True when the native layout direction doesn't match the chosen language yet. */
export function directionMismatch(): boolean {
  return I18nManager.isRTL !== isRTL();
}

/**
 * Saves the layout direction for the next start of the JS app. React Native
 * reads it once per start, so the caller restarts right after.
 */
export function applyDirection(rtl: boolean = isRTL()): void {
  try {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    I18nManager.swapLeftAndRightInRTL(true);
  } catch {
    // Older hosts without these calls keep the current direction.
  }
}

const MIRROR: Record<string, string> = {
  'chevron-left': 'chevron-right',
  'chevron-right': 'chevron-left',
  'chevron-double-left': 'chevron-double-right',
  'chevron-double-right': 'chevron-double-left',
  'arrow-left': 'arrow-right',
  'arrow-right': 'arrow-left',
  'arrow-left-circle': 'arrow-right-circle',
  'arrow-right-circle': 'arrow-left-circle',
  'arrow-collapse-left': 'arrow-collapse-right',
  'arrow-collapse-right': 'arrow-collapse-left',
  'menu-left': 'menu-right',
  'menu-right': 'menu-left',
  'page-first': 'page-last',
  'page-last': 'page-first',
  'keyboard-backspace': 'keyboard-backspace',
  'backspace-outline': 'backspace-reverse-outline',
  'backspace': 'backspace-reverse',
  'logout': 'logout-variant',
  'login': 'login-variant',
  'format-align-left': 'format-align-right',
  'format-align-right': 'format-align-left',
};

/** Icons that point "forward" or "back" swap in right-to-left layouts; the rest stay. */
export function flipIcon<T extends string>(name: T): T {
  if (!I18nManager.isRTL) return name;
  return (MIRROR[name] ?? name) as T;
}
