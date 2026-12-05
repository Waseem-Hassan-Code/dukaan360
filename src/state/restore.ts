import { useCallback } from 'react';
import { useConfirm, useDialog } from '@/components/ui';
import { useDb } from '@/db/hooks';
import { audit } from '@/db/staff';
import { backupInfo, createBackup, readBackup, restoreBackup } from '@/db/backup';
import { formatDateTime } from '@/lib/dates';
import { saveLocalCopy } from '@/lib/files';
import { errorFeedback, successFeedback } from './feedback';
import { useCart } from './cart';
import { useSettings, type Settings } from './settings';
import { useStaff } from './staff';

/** Settings that belong to this phone, not to the shop data: kept as they are when restoring. */
const DEVICE_SETTINGS: Array<keyof Settings> = ['lastCloudBackupAt', 'autoCloudBackup', 'beep', 'haptics', 'hardwareScanner'];

/**
 * The one restore flow for files and cloud backups: check the file, show what
 * is in it, ask to type RESTORE, keep a copy of today's data, replace, tidy up.
 * Resolves true when data was replaced.
 */
export function useRestore() {
  const db = useDb();
  const confirm = useConfirm();
  const { notify } = useDialog();
  const cart = useCart();
  const staff = useStaff();
  const { settings, update, locale } = useSettings();

  return useCallback(
    async (text: string, source: string): Promise<boolean> => {
      let parsed;
      try {
        parsed = readBackup(text);
      } catch (e) {
        errorFeedback();
        await notify({ title: 'Can’t use this backup', message: e instanceof Error ? e.message : 'Not a backup', tone: 'danger', icon: 'file-alert-outline' });
        return false;
      }
      const info = backupInfo(parsed);
      const n = (t: string) => info.counts[t] ?? 0;
      const ok = await confirm({
        title: 'Replace all data with this backup?',
        message: `Everything on this phone is replaced by the ${source}. A copy of your current data is kept on the phone first.`,
        details: [
          `Made ${formatDateTime(info.createdAt, locale)}${info.businessName ? ` for ${info.businessName}` : ''}`,
          `${n('products')} products, ${n('parties')} customers and suppliers`,
          `${n('sales')} sales, ${n('purchases')} purchases, ${n('expenses')} expenses`,
          ...(n('staff') ? [`${n('staff')} staff with their PINs`] : []),
        ],
        confirmLabel: 'Restore',
        tone: 'danger',
        icon: 'backup-restore',
        requireText: 'RESTORE',
      });
      if (!ok) return false;
      try {
        const current = await createBackup(db, { settings: settings as unknown as Record<string, unknown> });
        saveLocalCopy('before-restore.json', JSON.stringify(current));
        const restored = (await restoreBackup(db, parsed)) as Partial<Settings> | null;
        if (restored) {
          const keep = Object.fromEntries(DEVICE_SETTINGS.map((k) => [k, settings[k]])) as Partial<Settings>;
          update({ ...restored, ...keep, onboarded: true, staffEnabled: !!restored.staffEnabled && n('staff') > 0 });
        }
        await audit(db, 'backup.restore', `${source}, made ${info.createdAt}`);
        cart.clear();
        staff.afterRestore();
        successFeedback();
        await notify({ title: 'Backup restored', message: 'Your products, accounts and history are back.', tone: 'success', icon: 'check-circle-outline' });
        return true;
      } catch (e) {
        errorFeedback();
        await notify({ title: 'Restore failed', message: `${e instanceof Error ? e.message : 'Unknown error'}. Nothing was changed.`, tone: 'danger' });
        return false;
      }
    },
    [db, confirm, notify, cart, staff, settings, update, locale],
  );
}
