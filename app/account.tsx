import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';
import { colors, enterItem, radius, space } from '@/theme';
import {
  Badge,
  Clay,
  ClayButton,
  ClaySwitch,
  Divider,
  EmptyState,
  Header,
  Icon,
  IconBlob,
  Row,
  ScrollScreen,
  Segmented,
  Sheet,
  Text,
  useConfirm,
  useToast,
} from '@/components/ui';
import { Guard } from '@/components/staff/Guard';
import { useAccount } from '@/state/account';
import { useSettings } from '@/state/settings';
import { useRestoreSnapshot } from '@/state/restore';
import { errorFeedback, successFeedback } from '@/state/feedback';
import type { DriveBackup } from '@/cloud/drive';
import { KEEP_BACKUPS } from '@/cloud/drive';
import { googleWebClientId } from '@/cloud/config';
import { PRIVACY_URL } from '@/cloud/links';
import { friendlyError } from '@/lib/authErrors';
import { formatBytes, nextBackupAt, type BackupFrequency } from '@/lib/backupSchedule';
import { formatDateTime } from '@/lib/dates';
import { t, tn } from '@/i18n';

export default function AccountScreen() {
  return (
    <Guard perm="backup" title={t('Backup')}>
      <Backup />
    </Guard>
  );
}

function Backup() {
  const account = useAccount();
  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Google Drive backup')} subtitle={account.user ? account.user.email : t('Keep a copy of your shop in your own Google Drive')} back />
      {!account.available ? <NotAvailable /> : !account.ready ? null : account.user ? <Connected /> : <NotConnected />}
    </ScrollScreen>
  );
}

function NotAvailable() {
  const noClientId = !googleWebClientId();
  return (
    <Clay rounded="xl" style={{ gap: space.md, alignItems: 'center' }}>
      <IconBlob name="google-drive" color={colors.muted} soft={colors.sunken} size={64} />
      <Text variant="heading" align="center">
        {t('Google Drive backup is not available here')}
      </Text>
      <Text variant="body" tone="soft" align="center">
        {noClientId
          ? t('This build has no Google web client ID. Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to the .env file (see README, “Google Drive backup setup”) and build the app again.')
          : t('Google sign-in needs the installed app (APK). It does not work inside Expo Go.')}
      </Text>
      <Text variant="caption" tone="muted" align="center">
        {t('Until then you can still back up to a file from Export & backup.')}
      </Text>
    </Clay>
  );
}

const POINTS: Array<[string, string]> = [
  ['folder-lock-outline', 'Saved in a private folder of your own Google Drive. Only Dukaan360 can open it.'],
  ['history', 'The last 3 backups are kept, so you can go back if something goes wrong.'],
  ['cellphone-arrow-down', 'New phone? Connect the same Google account and restore.'],
  ['wifi', 'Backs up by itself when the app is open, as often as you choose.'],
];

function NotConnected() {
  const account = useAccount();
  const toast = useToast();

  const connect = async () => {
    try {
      const u = await account.connect();
      successFeedback();
      toast.show(t('Connected to {email}', { email: u.email }), 'success', 'google-drive');
    } catch (e) {
      const msg = friendlyError(e);
      if ((e as { code?: string })?.code === 'cancelled') return;
      errorFeedback();
      toast.show(msg, 'danger');
    }
  };

  return (
    <>
      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Row>
            <IconBlob name="google-drive" color={colors.teal} soft={colors.tealSoft} size={56} />
            <View style={{ flex: 1 }}>
              <Text variant="subheading">{t('Back up to your Google Drive')}</Text>
              <Text variant="caption" tone="muted">
                {t('Free with the space in your Google account')}
              </Text>
            </View>
          </Row>
          {POINTS.map(([icon, text]) => (
            <Row key={icon} style={{ alignItems: 'flex-start' }}>
              <Icon name={icon as never} size={20} color={colors.teal} />
              <Text variant="body" tone="soft" style={{ flex: 1 }}>
                {t(text)}
              </Text>
            </Row>
          ))}
          <ClayButton label={t('Continue with Google')} icon="google" variant="teal" onPress={connect} loading={account.busy === 'connect'} full />
          <Text variant="caption" tone="muted" align="center">
            {t('The app works fully without this. Your data stays on this phone until you connect.')}
          </Text>
        </Clay>
      </Animated.View>
      <ClayButton label={t('Privacy policy')} icon="shield-account-outline" variant="ghost" onPress={() => Linking.openURL(PRIVACY_URL)} />
    </>
  );
}

/** Asked once after connecting; can be changed any time on the Backup screen. */
function FrequencySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, update } = useSettings();
  const [choice, setChoice] = useState<BackupFrequency>(settings.backupFrequency);
  useEffect(() => {
    if (visible) setChoice(settings.backupFrequency);
  }, [visible, settings.backupFrequency]);
  const options: Array<[BackupFrequency, string, string, string]> = [
    ['daily', 'calendar-today', 'Every day', 'Best for a busy shop. You lose at most a day’s work.'],
    ['weekly', 'calendar-week', 'Every week', 'Uses less internet.'],
    ['manual', 'gesture-tap', 'Only when I tap “Back up now”', 'Nothing happens by itself.'],
  ];
  const save = () => {
    update({ backupFrequency: choice, backupAsked: true });
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      onClose={save}
      title={t('How often should we back up?')}
      subtitle={t('You can change this later on this screen.')}
      footer={<ClayButton label={t('Save')} icon="check" onPress={save} full />}
    >
      {options.map(([value, icon, title, sub]) => {
        const on = choice === value;
        return (
          <Pressable key={value} onPress={() => setChoice(value)} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <View style={[styles.option, on && styles.optionOn]}>
              <IconBlob name={icon as never} color={on ? colors.teal : colors.muted} soft={on ? colors.tealSoft : colors.sunken} size={40} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{t(title)}</Text>
                <Text variant="caption" tone="muted">
                  {t(sub)}
                </Text>
              </View>
              <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} size={22} color={on ? colors.teal : colors.muted} />
            </View>
          </Pressable>
        );
      })}
    </Sheet>
  );
}

function Connected() {
  const account = useAccount();
  const toast = useToast();
  const confirm = useConfirm();
  const restore = useRestoreSnapshot();
  const { settings, update, locale } = useSettings();
  const user = account.user!;
  const [backups, setBackups] = useState<DriveBackup[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [asking, setAsking] = useState(!settings.backupAsked);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setBackups(await account.listBackups());
      setEmpty(await account.shopIsEmpty());
    } catch (e) {
      setLoadError(friendlyError(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.email]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => {
    if (!account.busy) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.busy]);

  const backupNow = async () => {
    if (empty && backups && backups.length > 0) {
      const ok = await confirm({
        title: t('Back up an empty shop?'),
        message: t('This phone has no products or sales yet. A new backup pushes out your oldest one. To bring your shop to this phone, restore a backup instead.'),
        confirmLabel: t('Back up anyway'),
        tone: 'warning',
        icon: 'alert-outline',
      });
      if (!ok) return;
    }
    try {
      const b = await account.backupNow();
      successFeedback();
      toast.show(t('Backed up to Google Drive ({size})', { size: formatBytes(b.bytes) }), 'success', 'cloud-check-outline');
    } catch (e) {
      errorFeedback();
      toast.show(friendlyError(e), 'danger');
    }
  };

  const restoreOne = async (b: DriveBackup) => {
    try {
      const path = await account.downloadForRestore(b);
      await restore(path, t('Google Drive backup from {dateTime}', { dateTime: formatDateTime(b.createdAt, locale) }));
      load();
    } catch (e) {
      errorFeedback();
      toast.show(friendlyError(e), 'danger');
    }
  };

  const disconnect = async () => {
    const ok = await confirm({
      title: t('Disconnect Google Drive?'),
      message: t('Your data stays on this phone and your backups stay in Google Drive. Automatic backups stop until you connect again.'),
      confirmLabel: t('Disconnect'),
      tone: 'warning',
      icon: 'link-variant-off',
    });
    if (!ok) return;
    await account.disconnect();
    toast.show(t('Disconnected'), 'info');
  };

  const deleteAll = async () => {
    const ok = await confirm({
      title: t('Delete all backups and disconnect?'),
      message: t('This can’t be undone.'),
      details: [
        t('Every Dukaan360 backup in {email} is deleted', { email: user.email }),
        t('Dukaan360 loses access to your Google account'),
        t('Data on this phone stays as it is'),
      ],
      confirmLabel: t('Delete backups'),
      tone: 'danger',
      icon: 'delete-forever-outline',
      requireText: 'DELETE',
    });
    if (!ok) return;
    try {
      const n = await account.deleteEverything();
      successFeedback();
      toast.show(tn('{count} backup deleted', '{count} backups deleted', n), 'info');
    } catch (e) {
      errorFeedback();
      toast.show(friendlyError(e), 'danger');
    }
  };

  const pct = Math.round(account.progress * 100);
  const working =
    account.stage === 'preparing'
      ? t('Preparing…')
      : account.stage === 'uploading'
        ? t('Uploading… {pct}%', { pct })
        : account.stage === 'downloading'
          ? t('Downloading… {pct}%', { pct })
          : account.stage === 'checking'
            ? t('Checking…')
            : null;
  const next = nextBackupAt(settings.backupFrequency, settings.lastCloudBackupAt, Date.now());
  const frequencyLabel: Record<BackupFrequency, string> = { daily: t('Every day'), weekly: t('Every week'), manual: t('Only when I tap') };

  return (
    <>
      {empty && backups && backups.length > 0 ? (
        <Animated.View entering={enterItem(0)}>
          <Clay rounded="xl" style={[styles.note, { backgroundColor: colors.tealSoft }]}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Icon name="cellphone-arrow-down" size={22} color={colors.teal} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="bodyStrong">{t('Your shop is in Google Drive')}</Text>
                <Text variant="caption" tone="soft">
                  {t('This phone is empty. Restore your latest backup to bring your products, accounts and history here.')}
                </Text>
              </View>
            </Row>
            <ClayButton
              label={t('Restore latest backup')}
              icon="backup-restore"
              variant="teal"
              onPress={() => restoreOne(backups[0])}
              loading={account.busy === 'download'}
              disabled={account.busy != null}
              full
            />
          </Clay>
        </Animated.View>
      ) : null}

      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Row>
            <IconBlob name="google-drive" color={colors.teal} soft={colors.tealSoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {user.name || user.email}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {user.email}
              </Text>
            </View>
            <Badge label={t('Connected')} tone="success" icon="check" />
          </Row>
          <Divider />
          <View style={{ gap: 2 }}>
            <Text variant="subheading">
              {settings.lastCloudBackupAt ? t('Last backup {dateTime}', { dateTime: formatDateTime(settings.lastCloudBackupAt, locale) }) : t('No backup yet')}
            </Text>
            <Text variant="caption" tone="muted">
              {[
                settings.lastCloudBackupBytes ? formatBytes(settings.lastCloudBackupBytes) : null,
                next && settings.backupAsked ? t('Next: {dateTime}', { dateTime: formatDateTime(next, locale) }) : null,
                settings.backupFrequency === 'manual' ? t('Automatic backups are off') : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          {account.autoError ? (
            <View style={[styles.note, { backgroundColor: colors.warningSoft }]}>
              <Text variant="caption" tone="soft">
                {t('The last automatic backup did not finish: {reason}', { reason: account.autoError })}
              </Text>
            </View>
          ) : null}
          <ClayButton
            label={working && account.busy === 'backup' ? working : t('Back up now')}
            icon="cloud-upload-outline"
            variant="success"
            onPress={backupNow}
            loading={account.busy === 'backup'}
            disabled={account.busy != null}
            full
          />
        </Clay>
      </Animated.View>

      <Animated.View entering={enterItem(2)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Text variant="label" tone="soft">
            {t('Back up by itself')}
          </Text>
          <Segmented
            options={(['daily', 'weekly', 'manual'] as BackupFrequency[]).map((v) => ({ value: v, label: frequencyLabel[v] }))}
            value={settings.backupFrequency}
            onChange={(v) => update({ backupFrequency: v, backupAsked: true })}
          />
          <Row>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{t('Only on Wi-Fi')}</Text>
              <Text variant="caption" tone="muted">
                {t('Automatic backups wait for Wi-Fi. “Back up now” always works.')}
              </Text>
            </View>
            <ClaySwitch value={settings.backupWifiOnly} onChange={(v) => update({ backupWifiOnly: v })} accessibilityLabel={t('Only on Wi-Fi')} />
          </Row>
        </Clay>
      </Animated.View>

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        {t('Backups in Google Drive')}
      </Text>
      <Clay rounded="xl" style={{ gap: 2 }}>
        {loadError ? (
          <View style={{ gap: space.sm }}>
            <Text variant="label" tone="danger">
              {loadError}
            </Text>
            <ClayButton label={t('Try again')} icon="refresh" variant="neutral" size="sm" onPress={load} />
          </View>
        ) : backups == null ? (
          <Text variant="caption" tone="muted">
            {t('Loading…')}
          </Text>
        ) : backups.length === 0 ? (
          <EmptyState icon="cloud-outline" title={t('No backups yet')} message={t('Tap “Back up now” to make the first one.')} />
        ) : (
          backups.map((b, i) => (
            <View key={b.id}>
              {i > 0 ? <Divider /> : null}
              <Row style={{ paddingVertical: 6 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Row style={{ gap: space.xs }}>
                    <Text variant="bodyStrong">{formatDateTime(b.createdAt, locale)}</Text>
                    {i === 0 ? <Badge label={t('Latest')} tone="success" /> : null}
                  </Row>
                  <Text variant="caption" tone="muted" numberOfLines={2}>
                    {[
                      b.device,
                      tn('{count} product', '{count} products', b.counts.products),
                      tn('{count} sale', '{count} sales', b.counts.sales),
                      formatBytes(b.bytes),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <ClayButton
                  label={account.busy === 'download' && working ? working : t('Restore')}
                  variant="neutral"
                  size="sm"
                  onPress={() => restoreOne(b)}
                  disabled={account.busy != null}
                />
              </Row>
            </View>
          ))
        )}
      </Clay>
      <Text variant="caption" tone="muted">
        {t('Backups are saved in a hidden folder of {email}’s Google Drive and use its storage. Only Dukaan360 can open them. The newest {count} are kept.', {
          email: user.email,
          count: KEEP_BACKUPS,
        })}
      </Text>

      <ClayButton label={t('Disconnect')} icon="link-variant-off" variant="neutral" onPress={disconnect} disabled={account.busy != null} />

      <Clay rounded="xl" style={styles.danger}>
        <Text variant="subheading" tone="danger">
          {t('Delete backups')}
        </Text>
        <Text variant="caption" tone="soft">
          {t('Deletes every backup from your Google Drive and disconnects. The data on this phone is not touched.')}
        </Text>
        <ClayButton
          label={t('Delete all backups')}
          icon="delete-forever-outline"
          variant="danger"
          onPress={deleteAll}
          loading={account.busy === 'delete'}
          disabled={account.busy != null}
        />
      </Clay>
      <ClayButton label={t('Privacy policy')} icon="shield-account-outline" variant="ghost" onPress={() => Linking.openURL(PRIVACY_URL)} />
      <FrequencySheet visible={asking} onClose={() => setAsking(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  note: { gap: space.sm, padding: space.md, borderRadius: radius.md },
  danger: { gap: space.sm, marginTop: space.lg, borderWidth: 1, borderColor: 'rgba(194, 65, 45, 0.25)' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    marginBottom: space.sm,
  },
  optionOn: { borderColor: colors.teal, backgroundColor: colors.tealSoft },
});
