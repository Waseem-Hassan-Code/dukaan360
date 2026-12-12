import { Linking, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { Directory, File, Paths } from 'expo-file-system';
import { colors, enterItem, radius, space } from '@/theme';
import { Clay, ClayButton, Header, Icon, IconBlob, Row, ScrollScreen, Text, useConfirm, useDialog, useToast } from '@/components/ui';
import { Guard } from '@/components/staff/Guard';
import { useDb } from '@/db/hooks';
import { eraseAllData } from '@/db/erase';
import { useAccount } from '@/state/account';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { useStaff } from '@/state/staff';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { DELETE_ACCOUNT_URL } from '@/cloud/links';
import { friendlyError } from '@/lib/authErrors';
import { restartApp } from '@/lib/restart';
import { t, tn } from '@/i18n';

export default function DeleteAccountScreen() {
  return (
    <Guard perm="backup" title={t('Delete account and data')}>
      <DeleteAccount />
    </Guard>
  );
}

/** Copies of shop data the app saved on the phone (for example the copy kept before a restore). */
function deleteLocalCopies(): void {
  try {
    for (const item of new Directory(Paths.document).list()) {
      if (item instanceof File && /\.json$/i.test(item.uri)) item.delete();
    }
  } catch {
    // Nothing to remove, or the folder can't be listed.
  }
}

function Point({ icon, text }: { icon: string; text: string }) {
  return (
    <Row style={{ alignItems: 'flex-start' }}>
      <Icon name={icon as never} size={18} color={colors.inkSoft} />
      <Text variant="body" tone="soft" style={{ flex: 1 }}>
        {text}
      </Text>
    </Row>
  );
}

function DeleteAccount() {
  const db = useDb();
  const account = useAccount();
  const cart = useCart();
  const staff = useStaff();
  const { reset } = useSettings();
  const confirm = useConfirm();
  const { notify } = useDialog();
  const toast = useToast();

  const deleteCloud = async () => {
    const ok = await confirm({
      title: t('Delete your account and backups?'),
      message: t('This can’t be undone.'),
      details: [
        t('Every Dukaan360 backup in {email} is deleted', { email: account.user?.email ?? '' }),
        t('The backup note in Firebase is deleted'),
        t('Dukaan360 loses access to your Google account'),
        t('Data on this phone stays as it is'),
      ],
      confirmLabel: t('Delete account'),
      tone: 'danger',
      icon: 'account-remove-outline',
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

  const erasePhone = async () => {
    const ok = await confirm({
      title: t('Erase all data on this phone?'),
      message: t('Dukaan360 starts again like a new install. This can’t be undone.'),
      details: [
        t('Products, stock, sales, purchases and expenses'),
        t('Customers, suppliers and their balances'),
        t('Staff, PINs, settings and copies saved on this phone'),
        account.user ? t('Your Google Drive backups are not touched') : t('Nothing is stored online'),
      ],
      confirmLabel: t('Erase everything'),
      tone: 'danger',
      icon: 'cellphone-remove',
      requireText: 'ERASE',
    });
    if (!ok) return;
    try {
      await eraseAllData(db);
      deleteLocalCopies();
      cart.clear();
      reset();
      staff.afterRestore();
      successFeedback();
      // A clean restart drops everything still held in memory; setup then starts.
      if (!(await restartApp('data erased'))) router.replace('/onboarding');
    } catch (e) {
      errorFeedback();
      await notify({
        title: t('Erase failed'),
        message: t('{error}. Nothing was changed.', { error: e instanceof Error ? t(e.message) : t('Unknown error') }),
        tone: 'danger',
      });
    }
  };

  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Delete account and data')} subtitle={t('Choose what to delete. Each part is separate.')} back />

      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl" style={styles.card}>
          <Row>
            <IconBlob name="google-drive" color={colors.sky} soft={colors.skySoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="subheading">{t('Account and online backups')}</Text>
              <Text variant="caption" tone="muted">
                {account.user ? account.user.email : t('No Google account connected')}
              </Text>
            </View>
          </Row>
          {account.user ? (
            <>
              <Point icon="cloud-remove-outline" text={t('Deletes every Dukaan360 backup from your Google Drive and the short backup note in Firebase.')} />
              <Point icon="link-variant-off" text={t('Removes Dukaan360’s access to your Google account.')} />
              <Point icon="cellphone-check" text={t('The data on this phone is not touched.')} />
              <ClayButton
                label={t('Delete account and backups')}
                icon="account-remove-outline"
                variant="danger"
                onPress={deleteCloud}
                loading={account.busy === 'delete'}
                disabled={account.busy != null}
                full
              />
            </>
          ) : (
            <>
              <Text variant="body" tone="soft">
                {account.available
                  ? t('Dukaan360 keeps nothing online for this shop, so there is no account to delete. If you connected Google Drive on another phone, connect it here to delete those backups.')
                  : t('Dukaan360 keeps nothing online unless Google Drive backup is connected, which needs the installed app. To delete backups made on another phone, use the web page below.')}
              </Text>
              <ClayButton label={t('Delete online data without the app')} icon="open-in-new" variant="neutral" onPress={() => Linking.openURL(DELETE_ACCOUNT_URL)} />
            </>
          )}
        </Clay>
      </Animated.View>

      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={[styles.card, styles.danger]}>
          <Row>
            <IconBlob name="cellphone-remove" color={colors.danger} soft={colors.dangerSoft} size={48} />
            <View style={{ flex: 1 }}>
              <Text variant="subheading">{t('Data on this phone')}</Text>
              <Text variant="caption" tone="muted">
                {t('Start again like a new install')}
              </Text>
            </View>
          </Row>
          <Point icon="package-variant-remove" text={t('Erases products, stock, sales, purchases, expenses, customers, suppliers, staff and settings.')} />
          <Point icon="backup-restore" text={t('Want to keep a copy? Save a backup file first.')} />
          <Row>
            <ClayButton label={t('Back up first')} icon="content-save-outline" variant="neutral" onPress={() => router.push('/export')} style={{ flex: 1 }} full />
            <ClayButton label={t('Erase everything')} icon="delete-forever-outline" variant="danger" onPress={erasePhone} style={{ flex: 1 }} full />
          </Row>
        </Clay>
      </Animated.View>

      <Text variant="caption" tone="muted" style={{ textAlign: 'center' }}>
        {t('You can also delete your Google Drive data from the web, without the app.')}
      </Text>
      <ClayButton label={t('How to delete from the web')} icon="web" variant="ghost" onPress={() => Linking.openURL(DELETE_ACCOUNT_URL)} />
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  danger: { borderWidth: 1, borderColor: 'rgba(194, 65, 45, 0.25)', borderRadius: radius.xl },
});
