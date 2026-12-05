import { DevSettings } from 'react-native';

/**
 * Restarts the JS app (data, sign-in and settings are untouched). Used for
 * theme and language changes, which rebuild every style and flip the layout.
 * Returns false when the host can't restart itself; the caller then asks the
 * user to close and reopen the app.
 */
export async function restartApp(reason = 'display settings changed'): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expo = require('expo') as { reloadAppAsync?: (reason?: string) => Promise<void> };
    if (typeof expo.reloadAppAsync === 'function') {
      await expo.reloadAppAsync(reason);
      return true;
    }
  } catch {
    // fall through
  }
  try {
    if (__DEV__ && typeof DevSettings?.reload === 'function') {
      DevSettings.reload(reason);
      return true;
    }
  } catch {
    // fall through
  }
  return false;
}
