import { useCallback } from 'react';
import { useConfirm, useDialog } from '@/components/ui';
import { useDb } from '@/db/hooks';
import { audit } from '@/db/staff';
import { backupInfo, createBackup, readBackup, restoreBackup } from '@/db/backup';
import { readSnapshot, restoreSnapshot } from '@/db/snapshot';
import { formatDateTime } from '@/lib/dates';
import { saveLocalCopy } from '@/lib/files';
import { t } from '@/i18n';
import { errorFeedback, successFeedback } from './feedback';
import { useCart } from './cart';
import { useSettings, type Settings } from './settings';
import { useStaff } from './staff';

/** Settings that belong to this phone, not to the shop data: kept as they are when restoring. */
const DEVICE_SETTINGS: Array<keyof Settings> = [
  'lastCloudBackupAt',
  'lastCloudBackupBytes',
  'backupFrequency',
  'backupWifiOnly',
  'backupAsked',
  'beep',
  'haptics',
  'hardwareScanner',
];

type Loaded = {
  createdAt: string;
  businessName: string | null;
  counts: Record<string, number>;
  apply: () => Promise<Record<string, unknown> | null>;
};

/**
 * The one restore flow for backup files and Google Drive backups: check the
 * backup, show what is in it, ask to type RESTORE, keep a copy of today's
 * data on the phone, replace, tidy up. Resolves true when data was replaced.
 */
function useRestoreFlow() {
  const db = useDb();
  const confirm = useConfirm();
  const { notify } = useDialog();
  const cart = useCart();
  const staff = useStaff();
  const { settings, update, locale } = useSettings();

  return useCallback(
    async (load: () => Promise<Loaded>, source: string): Promise<boolean> => {
      let b: Loaded;
      try {
        b = await load();
      } catch (e) {
        errorFeedback();
        await notify({ title: t('Can’t use this backup'), message: e instanceof Error ? t(e.message) : t('Not a backup'), tone: 'danger', icon: 'file-alert-outline' });
        return false;
      }
      const n = (k: string) => b.counts[k] ?? 0;
      const ok = await confirm({
        title: t('Replace all data with this backup?'),
        message: t('Everything on this phone is replaced by the {source}. A copy of your current data is kept on the phone first.', { source }),
        details: [
          b.businessName
            ? t('Made {dateTime} for {business}', { dateTime: formatDateTime(b.createdAt, locale), business: b.businessName })
            : t('Made {dateTime}', { dateTime: formatDateTime(b.createdAt, locale) }),
          t('{products} products, {parties} customers and suppliers', { products: n('products'), parties: n('parties') }),
          t('{sales} sales, {purchases} purchases, {expenses} expenses', { sales: n('sales'), purchases: n('purchases'), expenses: n('expenses') }),
          ...(n('staff') ? [t('{staff} staff with their PINs', { staff: n('staff') })] : []),
        ],
        confirmLabel: t('Restore'),
        tone: 'danger',
        icon: 'backup-restore',
        requireText: 'RESTORE',
      });
      if (!ok) return false;
      try {
        const current = await createBackup(db, { settings: settings as unknown as Record<string, unknown> });
        await saveLocalCopy('before-restore.json', JSON.stringify(current));
        const restored = (await b.apply()) as Partial<Settings> | null;
        if (restored) {
          const keep = Object.fromEntries(DEVICE_SETTINGS.map((k) => [k, settings[k]])) as Partial<Settings>;
          update({ ...restored, ...keep, onboarded: true, staffEnabled: !!restored.staffEnabled && n('staff') > 0 });
        }
        await audit(db, 'backup.restore', `${source}, made ${b.createdAt}`);
        cart.clear();
        staff.afterRestore();
        successFeedback();
        await notify({ title: t('Backup restored'), message: t('Your products, accounts and history are back.'), tone: 'success', icon: 'check-circle-outline' });
        return true;
      } catch (e) {
        errorFeedback();
        await notify({
          title: t('Restore failed'),
          message: t('{error}. Nothing was changed.', { error: e instanceof Error ? t(e.message) : t('Unknown error') }),
          tone: 'danger',
        });
        return false;
      }
    },
    [db, confirm, notify, cart, staff, settings, update, locale],
  );
}

/** Restores a backup file (.json) the user picked. */
export function useRestore() {
  const db = useDb();
  const flow = useRestoreFlow();
  return useCallback(
    (text: string, source: string) =>
      flow(async () => {
        const parsed = readBackup(text);
        const info = backupInfo(parsed);
        return {
          createdAt: info.createdAt,
          businessName: info.businessName ?? null,
          counts: info.counts,
          apply: () => restoreBackup(db, parsed) as Promise<Record<string, unknown> | null>,
        };
      }, source),
    [db, flow],
  );
}

/** Restores a whole-database backup (from Google Drive) saved at a local path. */
export function useRestoreSnapshot() {
  const db = useDb();
  const flow = useRestoreFlow();
  return useCallback(
    (path: string, source: string) =>
      flow(async () => {
        const info = await readSnapshot(db, path);
        return {
          createdAt: info.createdAt,
          businessName: info.businessName,
          counts: info.counts,
          apply: () => restoreSnapshot(db, path),
        };
      }, source),
    [db, flow],
  );
}
