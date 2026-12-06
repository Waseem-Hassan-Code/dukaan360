import { DevSettings } from 'react-native';

/** How long a restart may take to tear the JS app down before we try the next way. */
const WAIT_MS = 2500;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Restarts the JS app (data, sign-in and settings are untouched). Used for
 * theme and language changes, which rebuild every style and flip the layout.
 *
 * A successful restart ends this JS run, so code after it never runs. Some
 * hosts accept the call and do nothing (Expo Go's screen isn't the kind
 * expo's reloadAppAsync looks for), so after each attempt we wait: if we are
 * still running, that way didn't work and the next one is tried.
 * Returns false when nothing restarted the app; the caller then asks the
 * user to close and reopen it.
 */
export async function restartApp(reason = 'display settings changed'): Promise<boolean> {
  const ways: Array<() => unknown> = [];
  // While developing (Expo Go or a dev build) the dev menu's reload is the reliable one.
  if (__DEV__ && typeof DevSettings?.reload === 'function') ways.push(() => DevSettings.reload(reason));
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expo = require('expo') as { reloadAppAsync?: (reason?: string) => Promise<void> };
    if (typeof expo.reloadAppAsync === 'function') ways.push(() => expo.reloadAppAsync!(reason));
  } catch {
    // Not available in this host.
  }
  for (const way of ways) {
    try {
      await way();
    } catch {
      continue;
    }
    await wait(WAIT_MS);
    // Still here: this way didn't restart the app.
  }
  return false;
}
