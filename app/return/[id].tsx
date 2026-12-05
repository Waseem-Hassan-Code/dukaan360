import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, enterItem, enterUp, popIn, radius, space } from '@/theme';
import { Badge, Clay, ClayButton, Divider, Header, IconBlob, Row, ScrollScreen, Text, useToast } from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { getParty } from '@/db/parties';
import { getReturn } from '@/db/returns';
import { useSettings } from '@/state/settings';
import { a4Html, returnDocument } from '@/lib/documentHtml';
import { formatDateTime } from '@/lib/dates';
import { formatMoney, formatQty } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { t } from '@/i18n';

export default function ReturnDetail() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const toast = useToast();
  const { money, business, docExtras, locale } = useSettings();
  const [sharing, setSharing] = useState(false);
  const { data } = useQuery(
    async (d) => {
      const r = await getReturn(d, Number(id));
      const party = r?.partyId != null ? await getParty(d, r.partyId) : null;
      return { r, party };
    },
    [id],
    ['returns', 'parties'],
  );
  const r = data?.r;
  const party = data?.party;
  const sale = r?.side === 'sale';
  const onAccount = r ? r.total - r.refunded : 0;

  const share = async () => {
    if (!r) return;
    setSharing(true);
    try {
      const billTo = party ? { name: party.name, phone: party.phone, address: party.address, area: party.area } : null;
      const { uri } = await Print.printToFileAsync({ html: a4Html(returnDocument(r, billTo), business, docExtras, money) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: sale ? t('Credit note {number}', { number: r.number }) : t('Debit note {number}', { number: r.number }) });
      }
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setSharing(false);
    }
  };

  const line = (label: string, value: string, strong?: boolean) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? 'ink' : 'soft'}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'bodyStrong'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Row>
  );

  return (
    <ScrollScreen tabBar={false}>
      <Header title={r?.number ?? t('Return')} subtitle={r ? `${sale ? t('Customer return') : t('Return to supplier')} · ${formatDateTime(r.createdAt, locale)}` : ' '} back />
      {fresh === '1' && r ? (
        <Animated.View entering={popIn()} style={styles.done}>
          <IconBlob name="check-bold" color={colors.white} soft={colors.plum} size={52} />
          <View style={{ flex: 1 }}>
            <Text variant="subheading">{t('Return saved')}</Text>
            <Text variant="caption" tone="muted">
              {r.refunded > 0
                ? `${sale ? t('Give back') : t('Collect')} ${formatMoney(r.refunded, money)}${r.refundMethod ? ` (${t(PAYMENT_LABELS[r.refundMethod])})` : ''}.`
                : t('Adjusted in the account.')}
            </Text>
          </View>
        </Animated.View>
      ) : null}
      {r ? (
        <>
          <Animated.View entering={enterItem(0)}>
            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Row>
                <Text variant="heading" style={{ flex: 1 }}>
                  {r.partyName ?? t('Walk-in customer')}
                </Text>
                {r.reason ? <Badge label={r.reason} tone="plum" /> : null}
              </Row>
              {r.saleNumber || r.purchaseNumber ? (
                <Text variant="caption" tone="muted">
                  {t('Against {saleNumber}', { saleNumber: r.saleNumber ?? r.purchaseNumber })}
                </Text>
              ) : null}
              <Divider />
              {r.items.map((i) => (
                <Row key={i.id} style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Text variant="label">{i.name}</Text>
                    <Text variant="caption" tone="muted">
                      {formatQty(i.qty)} {i.unit} × {formatMoney(i.unitPrice, money)}
                      {sale ? (i.restock ? t(' · restocked') : t(' · damaged, not restocked')) : ''}
                    </Text>
                  </View>
                  <Text variant="label">{formatMoney(i.total, money)}</Text>
                </Row>
              ))}
            </Clay>
          </Animated.View>
          <Animated.View entering={enterItem(1)}>
            <Clay rounded="xl" style={{ gap: 6 }}>
              {line(t('Value returned'), formatMoney(r.total, money), true)}
              {r.refunded > 0 ? line(`${sale ? t('Refunded') : t('Received back')}${r.refundMethod ? ` (${t(PAYMENT_LABELS[r.refundMethod])})` : ''}`, formatMoney(r.refunded, money)) : null}
              {r.partyId != null && onAccount > 0 ? line(t('Adjusted in account'), formatMoney(onAccount, money)) : null}
            </Clay>
          </Animated.View>
          <Animated.View entering={enterUp(120)} style={styles.actions}>
            <ClayButton label={sale ? t('Credit note PDF') : t('Debit note PDF')} icon="share-variant-outline" variant="neutral" onPress={share} loading={sharing} style={{ flex: 1 }} full />
            {r.partyId != null ? (
              <ClayButton
                label={t('Account')}
                icon="book-account-outline"
                variant="neutral"
                onPress={() => router.push({ pathname: '/party/[id]', params: { id: String(r.partyId) } })}
                style={{ flex: 1 }}
                full
              />
            ) : null}
          </Animated.View>
        </>
      ) : null}
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.plumSoft },
  actions: { flexDirection: 'row', gap: space.md },
});
