import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Constants from 'expo-constants';
import { colors, enterItem, space } from '@/theme';
import { Clay, ClayButton, Divider, Header, Icon, IconBlob, PressableScale, Row, ScrollScreen, Text, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/reports/PeriodPicker';
import { useDb } from '@/db/hooks';
import { EXPORTS, exportCsv, type ExportKind } from '@/db/exporters';
import { createBackup } from '@/db/backup';
import { useSettings } from '@/state/settings';
import { successFeedback } from '@/state/feedback';
import { useRestore } from '@/state/restore';
import { useStaff } from '@/state/staff';
import { router } from 'expo-router';
import { formatDateTime } from '@/lib/dates';
import { pickTextFile, shareTextFile, stampedName } from '@/lib/files';
import { Guard } from '@/components/staff/Guard';

/** Spreadsheet exports for an accountant, and a full backup file the user keeps. */
function ExportScreenInner() {
  const db = useDb();
  const toast = useToast();
  const restoreFlow = useRestore();
  const staff = useStaff();
  const { settings, update, money, locale } = useSettings();
  const state = usePeriod('month');
  const { period } = state;
  const [busy, setBusy] = useState<string | null>(null);

  const exportOne = async (kind: ExportKind, title: string, dated: boolean) => {
    setBusy(kind);
    try {
      const { csv, rows } = dated
        ? await exportCsv(db, kind, money.decimals, period.from.toISOString(), period.to.toISOString())
        : await exportCsv(db, kind, money.decimals);
      if (rows === 0) {
        toast.show(dated ? `No ${title.toLowerCase()} in this period` : `No ${title.toLowerCase()} yet`, 'info');
        return;
      }
      await shareTextFile(stampedName(kind, 'csv'), csv, 'text/csv', 'public.comma-separated-values-text');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Could not export', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const backup = async () => {
    setBusy('backup');
    try {
      const b = await createBackup(db, { settings: settings as unknown as Record<string, unknown>, appVersion: Constants.expoConfig?.version ?? null });
      await shareTextFile(stampedName('dukaan360-backup', 'json'), JSON.stringify(b), 'application/json', 'public.json');
      update({ lastBackupAt: new Date().toISOString() });
      successFeedback();
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Could not make the backup', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    let picked: { name: string; text: string } | null = null;
    try {
      picked = await pickTextFile();
    } catch {
      toast.show('Could not open that file', 'danger');
      return;
    }
    if (!picked) return;
    setBusy('restore');
    try {
      await restoreFlow(picked.text, `backup file ${picked.name}`);
    } finally {
      setBusy(null);
    }
  };

  const last = settings.lastBackupAt;
  const stale = !last || Date.now() - new Date(last).getTime() > 7 * 86_400_000;

  return (
    <ScrollScreen tabBar={false}>
      <Header title="Export & backup" subtitle="Spreadsheets for your accountant, and a copy of all your data" back />

      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Row>
            <IconBlob name="shield-check-outline" color={stale ? colors.warning : colors.success} soft={stale ? colors.warningSoft : colors.successSoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="subheading">Backup</Text>
              <Text variant="caption" tone={stale ? 'warning' : 'muted'}>
                {last ? `Last backup ${formatDateTime(last, locale)}` : 'No backup yet'}
              </Text>
            </View>
          </Row>
          <Text variant="body" tone="soft">
            Your data lives only on this phone. Save a backup file to Google Drive, email or WhatsApp it to yourself, so a lost or broken
            phone doesn’t lose your accounts.
          </Text>
          <ClayButton label="Make a backup file" icon="file-download-outline" variant="success" onPress={backup} loading={busy === 'backup'} full />
          {staff.can('backup') ? (
            <ClayButton label="Restore from a backup file" icon="backup-restore" variant="neutral" onPress={restore} loading={busy === 'restore'} full />
          ) : null}
          <ClayButton label="Cloud backup with your account" icon="cloud-sync-outline" variant="ghost" onPress={() => router.push('/account')} />
        </Clay>
      </Animated.View>

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        Spreadsheets (CSV)
      </Text>
      <PeriodPicker state={state} bleed />
      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: 2 }}>
          {EXPORTS.map((x, i) => (
            <View key={x.kind}>
              {i > 0 ? <Divider /> : null}
              <PressableScale
                pressedScale={0.98}
                onPress={() => exportOne(x.kind, x.title, x.dated)}
                disabled={busy != null}
                accessibilityLabel={`Export ${x.title}`}
              >
                <Row style={styles.row}>
                  <IconBlob name="file-delimited-outline" color={colors.teal} soft={colors.tealSoft} size={38} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong">{x.title}</Text>
                    <Text variant="caption" tone="muted" numberOfLines={2}>
                      {x.hint}
                      {x.dated ? ` · ${period.label}` : ''}
                    </Text>
                  </View>
                  <Icon name={busy === x.kind ? 'progress-clock' : 'share-variant-outline'} color={colors.muted} />
                </Row>
              </PressableScale>
            </View>
          ))}
        </Clay>
      </Animated.View>
      <Text variant="caption" tone="muted">
        CSV files open in Excel, Google Sheets and most accounting software. Amounts are plain numbers in {money.currency}.
      </Text>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: 6 },
});

export default function ExportScreen() {
  return (
    <Guard perm="export" title="Export & backup">
      <ExportScreenInner />
    </Guard>
  );
}
