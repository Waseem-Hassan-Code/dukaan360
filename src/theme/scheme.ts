import { Appearance } from 'react-native';
import { readPrefs } from '@/state/prefs';

/**
 * The colour scheme is fixed for the life of the JS app: styles across the
 * app are built once with StyleSheet.create, so switching rebuilds them by
 * restarting (fast, keeps all data). "System" follows the phone's setting at
 * launch; a change while the app is open is offered as a restart.
 */
export type Scheme = 'light' | 'dark';

export function systemScheme(): Scheme {
  try {
    return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function pick(): Scheme {
  const mode = readPrefs().theme;
  if (mode === 'light' || mode === 'dark') return mode;
  return systemScheme();
}

export const SCHEME: Scheme = pick();
export const isDark = SCHEME === 'dark';
