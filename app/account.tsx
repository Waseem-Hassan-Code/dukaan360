import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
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
  Field,
  Header,
  IconBlob,
  IconButton,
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
import { useRestore } from '@/state/restore';
import { errorFeedback, successFeedback } from '@/state/feedback';
import type { CloudBackupMeta } from '@/cloud/backupService';
import { PRIVACY_URL } from '@/cloud/links';
import { emailProblem, friendlyError, passwordProblem } from '@/lib/authErrors';
import { formatDateTime } from '@/lib/dates';
import { t, tn } from '@/i18n';

export default function AccountScreen() {
  return (
    <Guard perm="backup" title={t('Account')}>
      <Account />
    </Guard>
  );
}

function Account() {
  const account = useAccount();
  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Account & cloud backup')} subtitle={account.user ? account.user.email : t('Optional: the app works without an account')} back />
      {!account.configured ? <NotConfigured /> : !account.ready ? null : account.user ? <SignedIn /> : <SignedOut />}
    </ScrollScreen>
  );
}

function NotConfigured() {
  return (
    <Clay rounded="xl" style={{ gap: space.md, alignItems: 'center' }}>
      <IconBlob name="cloud-off-outline" color={colors.muted} soft={colors.sunken} size={64} />
      <Text variant="heading" align="center">
        {t('Cloud account not set up yet')}
      </Text>
      <Text variant="body" tone="soft" align="center">
        {t('This build has no Firebase project. Add the project’s settings to the .env file (see README, “Firebase setup”) and restart Expo.')}
      </Text>
      <Text variant="caption" tone="muted" align="center">
        {t('Until then you can still back up to a file from Export & backup.')}
      </Text>
    </Clay>
  );
}

function SignedOut() {
  const account = useAccount();
  const toast = useToast();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    const e1 = emailProblem(email);
    if (e1) return setError(e1);
    if (mode === 'up') {
      const p = passwordProblem(password);
      if (p) return setError(t('Password: {problem}', { problem: t(p).toLowerCase() }));
    } else if (!password) return setError(t('Enter your password'));
    setBusy(true);
    try {
      if (mode === 'up') await account.signUp(email, password, name);
      else await account.signIn(email, password);
      successFeedback();
      toast.show(mode === 'up' ? t('Account created. Check your email to verify it.') : t('Signed in'));
    } catch (e) {
      errorFeedback();
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    const e1 = emailProblem(email);
    if (e1) return setError(t('Enter your email above first'));
    try {
      await account.resetPassword(email);
      toast.show(t('Password reset email sent'), 'info', 'email-outline');
    } catch (e) {
      setError(friendlyError(e));
    }
  };

  return (
    <>
      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Row>
            <IconBlob name="cloud-lock-outline" color={colors.sky} soft={colors.skySoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="subheading">{t('Keep a copy safe in the cloud')}</Text>
              <Text variant="caption" tone="muted">
                {t('A daily backup of your shop, so a lost or broken phone doesn’t lose your accounts.')}
              </Text>
            </View>
          </Row>
          <Segmented<'in' | 'up'>
            options={[
              { value: 'in', label: t('Sign in') },
              { value: 'up', label: t('Create account') },
            ]}
            value={mode}
            onChange={(v) => {
              setMode(v);
              setError(null);
            }}
          />
          {mode === 'up' ? <Field label={t('Your name')} value={name} onChangeText={setName} autoComplete="name" placeholder={t('Optional')} /> : null}
          <Field label={t('Email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} />
          <Field
            label={t('Password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!show}
            autoCapitalize="none"
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            hint={mode === 'up' ? t('At least 8 characters with letters and numbers') : undefined}
            right={<IconButton icon={show ? 'eye-off-outline' : 'eye-outline'} size={36} onPress={() => setShow(!show)} accessibilityLabel={show ? t('Hide password') : t('Show password')} />}
          />
          {error ? (
            <Text variant="label" tone="danger">
              {error}
            </Text>
          ) : null}
          <ClayButton label={mode === 'up' ? t('Create account') : t('Sign in')} icon={mode === 'up' ? 'account-plus-outline' : 'login'} onPress={submit} loading={busy} full />
          {mode === 'in' ? <ClayButton label={t('Forgot password?')} variant="ghost" size="sm" onPress={forgot} /> : null}
          <Text variant="caption" tone="muted" align="center">
            {mode === 'up' ? `${t('By creating an account you agree to our privacy policy.')} ` : ''}
            {t('Your shop data stays on this phone unless you back it up.')}{' '}
            <Text variant="caption" color={colors.primary} onPress={() => Linking.openURL(PRIVACY_URL)} accessibilityRole="link">
              {t('Privacy Policy')}
            </Text>
          </Text>
        </Clay>
      </Animated.View>
    </>
  );
}

function SignedIn() {
  const account = useAccount();
  const toast = useToast();
  const confirm = useConfirm();
  const restore = useRestore();
  const { settings, update, locale } = useSettings();
  const user = account.user!;
  const [backups, setBackups] = useState<CloudBackupMeta[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setBackups(await account.listBackups());
    } catch (e) {
      setLoadError(friendlyError(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.user?.uid]);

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
    try {
      const m = await account.backupNow();
      successFeedback();
      toast.show(t('Backed up ({kb} KB)', { kb: Math.max(1, Math.round(m.bytes / 1024)) }), 'success', 'cloud-check-outline');
    } catch (e) {
      errorFeedback();
      toast.show(friendlyError(e), 'danger');
    }
  };

  const restoreOne = async (m: CloudBackupMeta) => {
    try {
      const text = await account.download(m);
      await restore(text, t('cloud backup from {dateTime}', { dateTime: formatDateTime(m.createdAt, locale) }));
    } catch (e) {
      errorFeedback();
      toast.show(friendlyError(e), 'danger');
    }
  };

  const signOut = async () => {
    const ok = await confirm({
      title: t('Sign out?'),
      message: t('Your data stays on this phone. Daily cloud backups stop until you sign in again.'),
      confirmLabel: t('Sign out'),
      tone: 'warning',
      icon: 'logout',
    });
    if (!ok) return;
    await account.signOut();
    toast.show(t('Signed out'), 'info');
  };

  const pct = Math.round(account.progress * 100);

  return (
    <>
      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <Row>
            <IconBlob name="account-circle-outline" color={colors.teal} soft={colors.tealSoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {user.name || user.email}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {user.email}
              </Text>
            </View>
            {user.verified ? <Badge label={t('Verified')} tone="success" icon="check" /> : <Badge label={t('Not verified')} tone="warning" />}
          </Row>
          {!user.verified ? (
            <View style={styles.note}>
              <Text variant="caption" tone="soft">
                {t('We sent a link to {email}. Open it so you can get back into your account if you forget the password.', { email: user.email })}
              </Text>
              <Row>
                <ClayButton
                  label={t('I’ve verified')}
                  variant="neutral"
                  size="sm"
                  onPress={async () => {
                    await account.refresh().catch(() => undefined);
                  }}
                />
                <ClayButton
                  label={t('Send again')}
                  variant="ghost"
                  size="sm"
                  onPress={async () => {
                    try {
                      await account.resendVerification();
                      toast.show(t('Verification email sent'), 'info');
                    } catch (e) {
                      toast.show(friendlyError(e), 'danger');
                    }
                  }}
                />
              </Row>
            </View>
          ) : null}
        </Clay>
      </Animated.View>

      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text variant="subheading">{t('Cloud backup')}</Text>
              <Text variant="caption" tone="muted">
                {settings.lastCloudBackupAt ? t('Last backup {dateTime}', { dateTime: formatDateTime(settings.lastCloudBackupAt, locale) }) : t('No cloud backup yet')}
              </Text>
            </View>
          </Row>
          <ClayButton
            label={account.busy === 'backup' ? t('Backing up… {pct}%', { pct }) : t('Back up now')}
            icon="cloud-upload-outline"
            variant="success"
            onPress={backupNow}
            loading={account.busy === 'backup'}
            disabled={account.busy != null}
            full
          />
          <Row>
            <View style={{ flex: 1 }}>
              <Text variant="bodyStrong">{t('Back up every day')}</Text>
              <Text variant="caption" tone="muted">
                {t('When the app is open and online. The last 5 backups are kept.')}
              </Text>
            </View>
            <ClaySwitch value={settings.autoCloudBackup} onChange={(v) => update({ autoCloudBackup: v })} accessibilityLabel={t('Back up every day')} />
          </Row>
        </Clay>
      </Animated.View>

      <Text variant="subheading" style={{ marginTop: space.sm }}>
        {t('Backups in the cloud')}
      </Text>
      <Clay rounded="xl" style={{ gap: 2 }}>
        {loadError ? (
          <Text variant="label" tone="danger">
            {loadError}
          </Text>
        ) : backups == null ? (
          <Text variant="caption" tone="muted">
            {t('Loading…')}
          </Text>
        ) : backups.length === 0 ? (
          <EmptyState icon="cloud-outline" title={t('No backups yet')} message={t('Tap “Back up now” to make the first one.')} />
        ) : (
          backups.map((m, i) => (
            <View key={m.id}>
              {i > 0 ? <Divider /> : null}
              <Row style={{ paddingVertical: 6 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong">{formatDateTime(m.createdAt, locale)}</Text>
                  <Text variant="caption" tone="muted" numberOfLines={2}>
                    {[m.deviceName, tn('{count} product', '{count} products', m.counts.products ?? 0), tn('{count} sale', '{count} sales', m.counts.sales ?? 0), `${Math.max(1, Math.round(m.bytes / 1024))} KB`]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
                <ClayButton
                  label={account.busy === 'download' ? `${pct}%` : t('Restore')}
                  variant="neutral"
                  size="sm"
                  onPress={() => restoreOne(m)}
                  disabled={account.busy != null}
                />
              </Row>
            </View>
          ))
        )}
      </Clay>
      <Text variant="caption" tone="muted">
        {t('Backups are stored in your private area of the app’s Firebase project. Only you can read them.')}
      </Text>

      <ClayButton label={t('Sign out')} icon="logout" variant="neutral" onPress={signOut} />

      <Clay rounded="xl" style={[styles.danger]}>
        <Text variant="subheading" tone="danger">
          {t('Delete account')}
        </Text>
        <Text variant="caption" tone="soft">
          {t('Deletes your account and every cloud backup for good. The data on this phone is not touched.')}
        </Text>
        <ClayButton label={t('Delete my account')} icon="account-remove-outline" variant="danger" onPress={() => setDeleting(true)} />
      </Clay>
      <DeleteSheet visible={deleting} onClose={() => setDeleting(false)} />
    </>
  );
}

/** Google Play requires deleting the account from inside the app: password, then type DELETE. */
function DeleteSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const account = useAccount();
  const confirm = useConfirm();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setPassword('');
      setError(null);
    }
  }, [visible]);

  const go = async () => {
    if (!password) return setError(t('Enter your password'));
    setError(null);
    setBusy(true);
    try {
      await account.confirmPassword(password);
    } catch (e) {
      setBusy(false);
      return setError(friendlyError(e));
    }
    setBusy(false);
    const ok = await confirm({
      title: t('Delete your account for good?'),
      message: t('This can’t be undone.'),
      details: [t('Your sign-in is removed'), t('All cloud backups are deleted'), t('Data on this phone stays as it is')],
      confirmLabel: t('Delete account'),
      tone: 'danger',
      icon: 'account-remove-outline',
      requireText: 'DELETE',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await account.deleteAccount(password);
      successFeedback();
      onClose();
      toast.show(t('Account deleted'), 'info');
    } catch (e) {
      errorFeedback();
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Delete account')}
      subtitle={t('For your safety, enter your password first.')}
      footer={<ClayButton label={t('Continue')} icon="arrow-right" variant="danger" onPress={go} loading={busy} full />}
    >
      <Field label={t('Password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoFocus />
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  note: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.warningSoft },
  danger: { gap: space.sm, marginTop: space.lg, borderWidth: 1, borderColor: 'rgba(194, 65, 45, 0.25)' },
});
