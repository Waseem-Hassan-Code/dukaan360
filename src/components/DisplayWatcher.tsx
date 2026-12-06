import { useEffect, useRef } from 'react';
import { Appearance } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { SCHEME } from '@/theme';
import { useDialog } from '@/components/ui';
import { applyDirection, directionMismatch, t } from '@/i18n';
import { readPrefs } from '@/state/prefs';
import { restartApp } from '@/lib/restart';

const RELOAD_KEY = 'dukaan360.directionReloadAt';

/**
 * Keeps the display in step with the saved choices:
 * - If the layout direction doesn't match the language (first start after
 *   switching, or a phone set to an RTL language), it fixes it and restarts
 *   once. A timestamp stops a restart loop on hosts that ignore the change.
 * - In "Same as phone" mode, when the phone switches dark mode while the app
 *   is open, it offers a quick restart instead of half-switching.
 */
export function DisplayWatcher() {
  const dialog = useDialog();
  const asked = useRef<string | null>(null);

  useEffect(() => {
    if (!directionMismatch()) return;
    applyDirection();
    let last = 0;
    try {
      last = Number(Storage.getItemSync(RELOAD_KEY) ?? 0);
    } catch {
      last = 0;
    }
    if (Date.now() - last < 60_000) return;
    try {
      Storage.setItemSync(RELOAD_KEY, String(Date.now()));
    } catch {
      // Without the guard we still try once.
    }
    void restartApp('layout direction');
  }, []);

  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (readPrefs().theme !== 'system') return;
      const next = colorScheme === 'dark' ? 'dark' : 'light';
      if (next === SCHEME || asked.current === next) return;
      asked.current = next;
      void (async () => {
        const ok = await dialog.confirm({
          title: next === 'dark' ? t('Switch to dark mode?') : t('Switch to light mode?'),
          message: t('Your phone changed its theme. Dukaan360 restarts in a second to match. Your data and cart stay as they are.'),
          confirmLabel: t('Restart now'),
          cancelLabel: t('Later'),
          tone: 'info',
          icon: 'theme-light-dark',
        });
        if (ok && !(await restartApp('system theme changed'))) {
          await dialog.notify({
            title: t('Close and reopen the app'),
            message: t('Your choice is saved. Swipe Dukaan360 away from recent apps and open it again to see it.'),
            icon: 'restart',
          });
        }
      })();
    });
    return () => sub.remove();
  }, [dialog]);

  return null;
}
