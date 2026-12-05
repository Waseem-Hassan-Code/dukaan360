import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useLocalSearchParams } from 'expo-router';
import { colors, enterItem, space } from '@/theme';
import { Badge, Clay, ClayButton, ClayTint, Divider, Header, Row, ScrollScreen, Text, useToast } from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { getShift, shiftReport } from '@/db/shifts';
import { useSettings } from '@/state/settings';
import { formatDateTime } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { shiftHtml } from '@/lib/reportHtml';
import { t } from '@/i18n';

/** One shift's report: Z report once closed, X report (so far) while open. */
export default function ShiftScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const { money, business, locale } = useSettings();
  const [busy, setBusy] = useState<'print' | 'share' | null>(null);
  const { data: rep } = useQuery(
    async (d) => {
      const s = await getShift(d, Number(id));
      return s ? shiftReport(d, s) : null;
    },
    [id],
    ['shifts', 'sales', 'payments', 'returns', 'expenses'],
  );
  const fmt = (v: number) => formatMoney(v, money);
  const s = rep?.shift;
  const closed = s?.status === 'closed';

  const html = () => (rep ? shiftHtml(rep, { biz: business, money, locale }) : '');
  const print = async () => {
    setBusy('print');
    try {
      await Print.printAsync({ html: html() });
    } catch {
      // Dismissing the print dialog lands here on some devices.
    } finally {
      setBusy(null);
    }
  };
  const share = async () => {
    setBusy('share');
    try {
      const { uri } = await Print.printToFileAsync({ html: html(), width: 300 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: s?.number });
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollScreen tabBar={false}>
      <Header title={s ? `${closed ? t('Z report') : t('X report')} · ${s.number}` : t('Shift')} subtitle={s ? formatDateTime(s.openedAt, locale) : ' '} back />
      {rep && s ? (
        <>
          <Animated.View entering={enterItem(0)}>
            <ClayTint color={!closed ? colors.sky : s.difference == null || s.difference === 0 ? colors.success : s.difference < 0 ? colors.danger : colors.warning} rounded="xl" style={styles.hero}>
              <Text variant="label" color="rgba(255,255,255,0.9)">
                {closed ? t('Counted at closing') : t('Should be in the drawer')}
              </Text>
              <Text variant="display" color="#fff">
                {fmt(closed ? (s.countedCash ?? 0) : rep.expectedCash)}
              </Text>
              {closed ? (
                <Text variant="bodyStrong" color="#fff">
                  {s.difference == null || s.difference === 0 ? t('Balanced') : s.difference < 0 ? t('Short by {fmt}', { fmt: fmt(-s.difference) }) : t('Over by {fmt}', { fmt: fmt(s.difference) })}{' '}{t('· expected {fmt}', { fmt: fmt(rep.expectedCash) })}
                </Text>
              ) : (
                <Text variant="caption" color="rgba(255,255,255,0.85)">
                  {t('Shift still open: figures so far')}
                </Text>
              )}
            </ClayTint>
          </Animated.View>

          <Clay rounded="xl" style={{ gap: space.sm }}>
            <Text variant="subheading">{t('Cash drawer')}</Text>
            <Line label={t('Opening cash')} value={fmt(s.openingCash)} />
            <Line label={t('+ Cash sales')} value={fmt(rep.cash.walkInSales)} />
            <Line label={t('+ Received on accounts')} value={fmt(rep.cash.receivedOnAccounts)} />
            {rep.cash.supplierRefunds ? <Line label={t('+ Supplier refunds')} value={fmt(rep.cash.supplierRefunds)} /> : null}
            {rep.cash.cashIn ? <Line label={t('+ Cash put in')} value={fmt(rep.cash.cashIn)} /> : null}
            <Line label={t('− Paid to accounts')} value={fmt(rep.cash.paidToAccounts)} />
            {rep.cash.walkInRefunds ? <Line label={t('− Refunds')} value={fmt(rep.cash.walkInRefunds)} /> : null}
            {rep.cash.expenses ? <Line label={t('− Expenses')} value={fmt(rep.cash.expenses)} /> : null}
            {rep.cash.cashOut ? <Line label={t('− Cash taken out')} value={fmt(rep.cash.cashOut)} /> : null}
            <Divider />
            <Line label={t('Expected')} value={fmt(rep.expectedCash)} strong />
          </Clay>

          <Clay rounded="xl" style={{ gap: space.sm }}>
            <Text variant="subheading">{t('Sales and payments')}</Text>
            <Line label={t('Bills')} value={String(rep.sales.count)} />
            <Line label={t('Total sales')} value={fmt(rep.sales.total)} />
            <Line label={t('Sold on credit')} value={fmt(rep.sales.onCredit)} />
            <Divider />
            {rep.methods.map((m) => (
              <Line key={m.method} label={t(PAYMENT_LABELS[m.method]) ?? m.method} value={t('{fmt} in · {fmt2} out', { fmt: fmt(m.in), fmt2: fmt(m.out) })} />
            ))}
          </Clay>

          {rep.moves.length ? (
            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Text variant="subheading">{t('Cash in / out')}</Text>
              {rep.moves.map((m) => (
                <Row key={m.id}>
                  <Badge label={m.direction === 'in' ? t('In') : t('Out')} tone={m.direction === 'in' ? 'success' : 'warning'} />
                  <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                    {m.reason ?? t('No reason')}
                  </Text>
                  <Text variant="label">{fmt(m.amount)}</Text>
                </Row>
              ))}
            </Clay>
          ) : null}

          {s.note ? (
            <Text variant="caption" tone="muted">
              {t('Note: {note}', { note: s.note })}
            </Text>
          ) : null}
          {closed && s.closedAt ? (
            <Text variant="caption" tone="muted">
              {t('Closed {dateTime}', { dateTime: formatDateTime(s.closedAt, locale) })}
            </Text>
          ) : null}

          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <ClayButton label={t('Print')} icon="printer-outline" variant="neutral" onPress={print} loading={busy === 'print'} style={{ flex: 1 }} full />
            <ClayButton label={t('Share PDF')} icon="share-variant-outline" variant="neutral" onPress={share} loading={busy === 'share'} style={{ flex: 1 }} full />
          </View>
        </>
      ) : null}
    </ScrollScreen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? undefined : 'soft'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'label'}>{value}</Text>
    </Row>
  );
}

const styles = StyleSheet.create({
  hero: { padding: space.xl, gap: 4 },
});
