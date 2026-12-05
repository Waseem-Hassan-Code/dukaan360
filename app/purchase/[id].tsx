import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, enterItem, enterUp, popIn, radius, space } from '@/theme';
import { Badge, Clay, ClayButton, Divider, Header, IconBlob, Row, ScrollScreen, Text, useToast } from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { getPurchase } from '@/db/purchases';
import { useSettings } from '@/state/settings';
import { billStatus } from '@/lib/credit';
import { formatDateTime } from '@/lib/dates';
import { formatDay, monthYear } from '@/lib/expiry';
import { formatMoney, formatQty } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { queueLabels } from '@/state/labelQueue';
import { purchaseHtml } from '@/lib/statementHtml';
import { t } from '@/i18n';

export default function PurchaseDetail() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const { money, business, locale } = useSettings();
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  const { data: p } = useQuery((d) => getPurchase(d, Number(id)), [id], ['purchases', 'parties']);
  const status = p ? billStatus(p.total, p.paid) : 'paid';

  const share = async () => {
    if (!p) return;
    setSharing(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: purchaseHtml(p, business, money) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Purchase ${p.number}` });
      }
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setSharing(false);
    }
  };

  const line = (label: string, value: string, strong?: boolean, color?: string) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? 'ink' : 'soft'}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'bodyStrong'} color={color} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Row>
  );

  return (
    <ScrollScreen tabBar={false}>
      <Header title={p ? p.number : t('Purchase')} subtitle={p ? formatDateTime(p.createdAt, locale) : ' '} back />
      {fresh === '1' && p ? (
        <Animated.View entering={popIn()} style={styles.done}>
          <IconBlob name="check-bold" color={colors.white} soft={colors.teal} size={52} />
          <View style={{ flex: 1 }}>
            <Text variant="subheading">{t('Stock received')}</Text>
            <Text variant="caption" tone="muted">
              {t('{qty} items added to stock. Costs updated.', { qty: formatQty(p.itemCount) })}
            </Text>
          </View>
        </Animated.View>
      ) : null}
      {p ? (
        <>
          <Animated.View entering={enterItem(0)}>
            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Row>
                <Text variant="heading" style={{ flex: 1 }}>
                  {p.partyName}
                </Text>
                <Badge
                  label={status === 'paid' ? t('Paid') : status === 'partial' ? t('Part paid') : t('On credit')}
                  tone={status === 'paid' ? 'success' : status === 'partial' ? 'warning' : 'danger'}
                />
              </Row>
              {p.supplierRef ? (
                <Text variant="caption" tone="muted">
                  {t('Supplier bill {supplierRef}', { supplierRef: p.supplierRef })}
                </Text>
              ) : null}
              <Divider />
              {p.items.map((i) => (
                <Row key={i.id} style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Text variant="label">{i.name}</Text>
                    <Text variant="caption" tone="muted">
                      {formatQty(i.qty)} {i.unit} × {formatMoney(i.unitCost, money)}
                      {i.factor > 1 ? t(' · {qty} pcs', { qty: formatQty(i.qty * i.factor) }) : ''}
                    </Text>
                    {i.batchNo || i.expiryDate ? (
                      <Text variant="caption" tone="soft">
                        {[i.batchNo ? t('Batch {batchNo}', { batchNo: i.batchNo }) : null, i.expiryDate ? t('Expiry {day}', { day: formatDay(i.expiryDate, locale) }) : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    ) : null}
                  </View>
                  <Text variant="label">{formatMoney(i.total, money)}</Text>
                </Row>
              ))}
            </Clay>
          </Animated.View>
          <Animated.View entering={enterItem(1)}>
            <Clay rounded="xl" style={{ gap: 6 }}>
              {line(t('Subtotal'), formatMoney(p.subtotal, money))}
              {p.discount > 0 ? line(t('Discount'), `−${formatMoney(p.discount, money)}`) : null}
              {line(t('Bill total'), formatMoney(p.total, money), true)}
              {line(
                p.previousBalance < 0 ? t('Previous balance (you owed)') : t('Previous balance'),
                formatMoney(Math.abs(p.previousBalance), money),
              )}
              {line(p.paid > 0 ? t('Paid now ({method})', { method: t(PAYMENT_LABELS[p.paymentMethod]) }) : t('Paid now'), formatMoney(p.paid, money))}
              <Divider />
              {line(
                p.balanceAfter < 0 ? t('You owe after this') : p.balanceAfter > 0 ? t('They owe you after this') : t('Settled'),
                formatMoney(Math.abs(p.balanceAfter), money),
                true,
                p.balanceAfter < 0 ? colors.danger : colors.success,
              )}
            </Clay>
          </Animated.View>
          <Row style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
            <ClayButton
              label={t('Print labels')}
              icon="tag-multiple-outline"
              variant="ghost"
              onPress={() => {
                queueLabels(
                  p.items
                    .filter((i) => i.productId != null)
                    .map((i) => ({
                      productId: i.productId as number,
                      packId: i.packId,
                      copies: Math.ceil(i.qty),
                      extra: i.expiryDate ? t('EXP {monthYear}', { monthYear: monthYear(i.expiryDate) }) : null,
                    })),
                );
                router.push('/labels');
              }}
            />
            <ClayButton
              label={t('Return goods to supplier')}
              icon="keyboard-return"
              variant="ghost"
              onPress={() => router.push({ pathname: '/return/new', params: { purchaseId: String(p.id) } })}
            />
          </Row>
          <Animated.View entering={enterUp(150)} style={styles.actions}>
            <ClayButton label={t('Share PDF')} icon="share-variant-outline" variant="neutral" onPress={share} loading={sharing} style={{ flex: 1 }} full />
            <ClayButton
              label={t('Supplier account')}
              icon="book-account-outline"
              variant="teal"
              onPress={() => router.push({ pathname: '/party/[id]', params: { id: String(p.partyId) } })}
              style={{ flex: 1 }}
              full
            />
          </Animated.View>
        </>
      ) : null}
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  done: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.tealSoft,
  },
  actions: { flexDirection: 'row', gap: space.md },
});
