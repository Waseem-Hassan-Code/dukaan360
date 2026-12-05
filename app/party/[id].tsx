import { useState } from 'react';
import { Linking, Share, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, enterItem, enterUp, radius, shadows, space } from '@/theme';
import {
  AnimatedNumber,
  Badge,
  Clay,
  ClayButton,
  ClayTint,
  EmptyState,
  Header,
  Icon,
  IconButton,
  PressableScale,
  Row,
  ScrollScreen,
  Text,
  useToast,
  type IconName,
  useConfirm,
} from '@/components/ui';
import { PartyAvatar } from '@/components/parties/PartyBits';
import { useDb, useQuery } from '@/db/hooks';
import { deleteLedgerEntry, getParty, listLedger } from '@/db/parties';
import type { LedgerEntry } from '@/db/types';
import { useSettings } from '@/state/settings';
import { useCart } from '@/state/cart';
import { balanceSide } from '@/lib/credit';
import { formatDateTime } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { entryTitle, reminderText, statementHtml } from '@/lib/statementHtml';
import { customerWord } from '@/lib/business';
import { useStaff } from '@/state/staff';
import { t } from '@/i18n';

const ENTRY_ICON: Record<LedgerEntry['type'], { icon: IconName; color: string }> = {
  sale: { icon: 'receipt-text-outline', color: colors.primary },
  purchase: { icon: 'truck-delivery-outline', color: colors.teal },
  payment_in: { icon: 'arrow-bottom-left', color: colors.success },
  payment_out: { icon: 'arrow-top-right', color: colors.danger },
  opening: { icon: 'book-open-variant', color: colors.plum },
  adjustment: { icon: 'scale-balance', color: colors.warning },
  sale_return: { icon: 'keyboard-return', color: colors.plum },
  purchase_return: { icon: 'truck-fast-outline', color: colors.plum },
};

export default function PartyDetail() {
  const staff = useStaff();
  const { id } = useLocalSearchParams<{ id: string }>();
  const partyId = Number(id);
  const db = useDb();
  const confirm = useConfirm();
  const toast = useToast();
  const { settings, money, business, locale } = useSettings();
  const cart = useCart();
  const [sharing, setSharing] = useState(false);

  const { data } = useQuery(
    async (d) => {
      const [party, ledger] = await Promise.all([getParty(d, partyId), listLedger(d, partyId)]);
      return { party, ledger };
    },
    [partyId],
    ['parties', 'sales', 'purchases', 'payments'],
  );
  const party = data?.party;
  const side = party ? balanceSide(party.balance) : 'settled';
  const heroColor = side === 'receive' ? colors.success : side === 'pay' ? colors.danger : colors.inkSoft;
  const isCustomer = party?.kind !== 'supplier';
  const isSupplier = party?.kind !== 'customer';

  const shareStatement = async () => {
    if (!party || !data) return;
    setSharing(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: statementHtml(party, data.ledger, business, money) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Statement: ${party.name}` });
      }
    } catch {
      toast.show(t('Could not create the statement'), 'danger');
    } finally {
      setSharing(false);
    }
  };

  const remind = () => {
    if (!party) return;
    Share.share({ message: reminderText(party, settings.businessName, money) }).catch(() => undefined);
  };

  const call = () => {
    if (party?.phone) Linking.openURL(`tel:${party.phone.replace(/[^\d+]/g, '')}`).catch(() => undefined);
  };

  const sell = () => {
    if (!party) return;
    cart.setParty({ id: party.id, name: party.name, phone: party.phone, priceTier: party.priceTier, creditLimit: party.creditLimit });
    router.navigate('/sell');
  };

  const openEntry = (e: LedgerEntry) => {
    if (e.refType === 'sale' && e.refId) router.push({ pathname: '/receipt/[id]', params: { id: String(e.refId) } });
    else if (e.refType === 'purchase' && e.refId) router.push({ pathname: '/purchase/[id]', params: { id: String(e.refId) } });
    else if (e.refType === 'return' && e.refId) router.push({ pathname: '/return/[id]', params: { id: String(e.refId) } });
  };

  const removeEntry = async (e: LedgerEntry) => {
    if (!(await staff.allow('accountsEdit', t('Delete a ledger entry')))) return;
    if (e.refType) return;
    confirm({
      title: t('Delete this entry?'),
      message: t('{entryTitle} of {money} will be removed and the balance recalculated.', { entryTitle: entryTitle(e), money: formatMoney(Math.abs(e.amount), money) }),
      confirmLabel: t('Delete'),
      tone: 'danger',
      icon: 'trash-can-outline',
    }).then((ok) => {
      if (!ok) return;
      deleteLedgerEntry(db, e.id)
        .then(() => toast.show(t('Entry deleted'), 'info'))
        .catch((err: unknown) => toast.show(err instanceof Error ? t(err.message) : t('Could not delete'), 'danger'));
    });
  };

  if (data && !party) {
    return (
      <ScrollScreen tabBar={false}>
        <Header title={t('Account')} back />
        <EmptyState icon="account-question-outline" title={t('Account not found')} />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen tabBar={false}>
      <Header
        title={party?.name ?? ''}
        subtitle={
          party
            ? [
                party.kind === 'supplier' ? t('Supplier') : party.kind === 'both' ? t('{customerWord} and supplier', { customerWord: customerWord(settings.businessType) }) : customerWord(settings.businessType),
                party.area,
                party.phone,
              ]
                .filter(Boolean)
                .join(' · ')
            : ' '
        }
        back
        right={
          <IconButton
            icon="pencil-outline"
            accessibilityLabel={t('Edit account')}
            onPress={() => router.push({ pathname: '/party/edit/[id]', params: { id: String(partyId) } })}
          />
        }
      />

      {party ? (
        <Animated.View entering={enterItem(0)}>
          <ClayTint color={heroColor} rounded="xl" style={styles.hero}>
            <Row>
              <PartyAvatar name={party.name} id={party.id} size={40} />
              <Text variant="label" color="rgba(255,255,255,0.9)" style={{ flex: 1 }}>
                {side === 'receive' ? t('{name} owes you', { name: party.name.split(' ')[0] }) : side === 'pay' ? t('You owe') : t('All settled')}
              </Text>
              {party.priceTier === 'wholesale' && isCustomer ? (
                <View style={styles.pill}>
                  <Icon name="truck-outline" size={13} color={colors.white} />
                  <Text variant="caption" color={colors.white}>
                    {t('Wholesale')}
                  </Text>
                </View>
              ) : null}
            </Row>
            <AnimatedNumber
              value={Math.abs(party.balance)}
              format={(v) => formatMoney(v, money)}
              variant="amountLarge"
              color={colors.white}
              numberOfLines={1}
              adjustsFontSizeToFit
            />
            {party.creditLimit != null ? (
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                {t('Credit limit {money}', { money: formatMoney(party.creditLimit, money) })}
                {party.balance > party.creditLimit ? t(' · over the limit') : ''}
              </Text>
            ) : null}
          </ClayTint>
        </Animated.View>
      ) : null}

      <Animated.View entering={enterItem(1)} style={styles.actions}>
        <ClayButton
          label={t('Received')}
          icon="arrow-bottom-left"
          variant="success"
          onPress={() => router.push({ pathname: '/payment', params: { partyId: String(partyId), direction: 'in' } })}
          style={{ flex: 1 }}
          full
        />
        <ClayButton
          label={t('Paid')}
          icon="arrow-top-right"
          variant="danger"
          onPress={() => router.push({ pathname: '/payment', params: { partyId: String(partyId), direction: 'out' } })}
          style={{ flex: 1 }}
          full
        />
      </Animated.View>

      <Animated.View entering={enterItem(2)} style={styles.quick}>
        {isCustomer ? <ClayButton label={t('New sale')} icon="cash-register" variant="neutral" size="sm" onPress={sell} /> : null}
        {isCustomer ? (
          <ClayButton
            label={t('Orders')}
            icon="clipboard-list-outline"
            variant="neutral"
            size="sm"
            onPress={() => router.push({ pathname: '/orders', params: { partyId: String(partyId) } })}
          />
        ) : null}
        {isSupplier ? (
          <ClayButton
            label={t('New purchase')}
            icon="truck-delivery-outline"
            variant="neutral"
            size="sm"
            onPress={() => router.push({ pathname: '/purchase/new', params: { partyId: String(partyId) } })}
          />
        ) : null}
        <ClayButton label={t('Statement')} icon="file-document-outline" variant="neutral" size="sm" onPress={shareStatement} loading={sharing} />
        <ClayButton label={t('Remind')} icon="message-text-outline" variant="neutral" size="sm" onPress={remind} />
        {party?.phone ? <ClayButton label={t('Call')} icon="phone-outline" variant="neutral" size="sm" onPress={call} /> : null}
      </Animated.View>

      <Text variant="subheading">{t('History')}</Text>
      {data && data.ledger.length === 0 ? (
        <Clay rounded="xl">
          <EmptyState icon="history" title={t('No entries yet')} message={t('Sales, purchases and payments for this account appear here.')} />
        </Clay>
      ) : null}
      {data?.ledger.map((e, i) => {
        const meta = ENTRY_ICON[e.type];
        const tappable = !!e.refType;
        const deletable = !e.refType;
        return (
          <Animated.View key={e.id} entering={enterItem(i + 3)}>
            <PressableScale
              pressedScale={0.98}
              onPress={tappable ? () => openEntry(e) : undefined}
              onLongPress={deletable ? () => removeEntry(e) : undefined}
              accessibilityLabel={`${entryTitle(e)}, ${formatMoney(Math.abs(e.amount), money)}`}
              accessibilityHint={deletable ? t('Long press to delete') : tappable ? t('Opens the bill') : undefined}
            >
              <View style={styles.entry}>
                <View style={[styles.entryIcon, { backgroundColor: `${meta.color}22` }]}>
                  <Icon name={meta.icon} size={20} color={meta.color} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {entryTitle(e)}
                  </Text>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {formatDateTime(e.createdAt, locale)}
                    {e.note && e.type !== 'adjustment' && e.type !== 'opening' ? ` · ${e.note}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  <Text
                    variant="amount"
                    color={e.type === 'payment_in' ? colors.success : e.type === 'payment_out' ? colors.danger : colors.ink}
                  >
                    {formatMoney(Math.abs(e.amount), money)}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {e.runningBalance > 0
                      ? t('{money} to receive', { money: formatMoney(e.runningBalance, money) })
                      : e.runningBalance < 0
                        ? t('{money} to pay', { money: formatMoney(-e.runningBalance, money) })
                        : t('Settled')}
                  </Text>
                </View>
              </View>
            </PressableScale>
          </Animated.View>
        );
      })}
      {data && data.ledger.some((e) => !e.refType) ? (
        <Animated.View entering={enterUp(200)}>
          <Text variant="caption" tone="faint" align="center">
            {t('The line under each amount is the balance after it. Long-press a payment to delete it.')}
          </Text>
        </Animated.View>
      ) : null}
      {party?.note ? (
        <Clay rounded="lg" color={colors.surfaceAlt}>
          <Badge label={t('Note')} icon="note-text-outline" />
          <Text variant="body" tone="soft" style={{ marginTop: 6 }}>
            {party.note}
          </Text>
        </Clay>
      ) : null}
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  hero: { padding: space.xl, gap: space.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  actions: { flexDirection: 'row', gap: space.md },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
  entryIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
