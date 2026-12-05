import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { colors, enterItem, enterUp, space } from '@/theme';
import { Badge, Clay, ClayButton, ClayTint, Divider, Header, Icon, Row, ScrollScreen, Text, useToast, useConfirm } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { getOrder, setOrderStatus } from '@/db/orders';
import { getParty } from '@/db/parties';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { cartFromOrder } from '@/state/orderActions';
import { successFeedback } from '@/state/feedback';
import { a4Html, orderDocument } from '@/lib/documentHtml';
import { dayKey, formatDateTime } from '@/lib/dates';
import { formatDay } from '@/lib/expiry';
import { formatMoney, formatQty } from '@/lib/money';
import { t } from '@/i18n';

export default function OrderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDb();
  const confirm = useConfirm();
  const toast = useToast();
  const cart = useCart();
  const { money, business, docExtras, settings, locale } = useSettings();
  const [busy, setBusy] = useState<'pdf' | 'load' | null>(null);
  const { data } = useQuery(
    async (d) => {
      const order = await getOrder(d, Number(id));
      const party = order?.partyId != null ? await getParty(d, order.partyId) : null;
      return { order, party };
    },
    [id],
    ['orders', 'parties', 'sales'],
  );
  const o = data?.order;
  const party = data?.party;
  const isQuote = o?.type === 'quote';
  const accent = isQuote ? colors.teal : colors.primary;
  const today = dayKey(new Date());

  const share = async () => {
    if (!o) return;
    setBusy('pdf');
    try {
      const billTo = party
        ? { name: party.name, phone: party.phone, address: party.address, area: party.area }
        : o.customerName
          ? { name: o.customerName }
          : null;
      const { uri } = await Print.printToFileAsync({ html: a4Html(orderDocument(o, billTo, settings.quoteValidDays), business, docExtras, money) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `${isQuote ? t('Quotation') : t('Order')} ${o.number}` });
      }
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setBusy(null);
    }
  };

  const deliver = async () => {
    if (!o) return;
    setBusy('load');
    try {
      const { cart: next, missing } = await cartFromOrder(db, o);
      if (next.lines.length === 0) {
        toast.show(t('None of these products exist any more'), 'warning');
        return;
      }
      cart.load(next);
      successFeedback();
      if (missing.length) toast.show(t('Skipped (no longer in stock list): {names}', { names: missing.join(', ') }), 'warning');
      else if (cart.cart.lines.length > 0) toast.show(t('Your previous sale was put on hold'), 'info', 'pause-circle-outline');
      router.navigate('/sell');
    } finally {
      setBusy(null);
    }
  };

  const cancel = () => {
    if (!o) return;
    confirm({
      title: t('Cancel {number}?', { number: o.number }),
      message: t('Nothing changes in stock or accounts. You can reopen it later.'),
      confirmLabel: t('Cancel it'),
      cancelLabel: t('Keep'),
      tone: 'danger',
      icon: 'close-circle-outline',
    }).then((ok) => {
      if (ok) setOrderStatus(db, o.id, 'cancelled');
    });
  };

  return (
    <ScrollScreen tabBar={false}>
      <Header title={o?.number ?? (isQuote ? t('Quotation') : t('Order'))} subtitle={o ? formatDateTime(o.createdAt, locale) : ' '} back />
      {o ? (
        <>
          <Animated.View entering={enterItem(0)}>
            <ClayTint color={o.status === 'cancelled' ? colors.muted : o.status === 'delivered' ? colors.success : accent} rounded="xl" style={styles.hero}>
              <Row>
                <Text variant="label" color="rgba(255,255,255,0.9)" style={{ flex: 1 }}>
                  {isQuote ? t('Quotation') : t('Order to deliver')}
                  {o.status === 'delivered' ? (isQuote ? t(' · accepted') : t(' · delivered')) : o.status === 'cancelled' ? t(' · cancelled') : ''}
                </Text>
                {o.kind === 'wholesale' ? (
                  <Row gap={4}>
                    <Icon name="truck-outline" size={14} color={colors.white} />
                    <Text variant="caption" color={colors.white}>
                      {t('Wholesale')}
                    </Text>
                  </Row>
                ) : null}
              </Row>
              <Text variant="amountLarge" color={colors.white}>
                {formatMoney(o.total, money)}
              </Text>
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                {[
                  party?.name ?? o.customerName,
                  o.area,
                  o.dueDate ? `${isQuote ? t('Valid until') : t('Deliver')} ${formatDay(o.dueDate, locale)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </ClayTint>
          </Animated.View>

          {o.status === 'open' && o.dueDate && o.dueDate < today ? (
            <Badge label={isQuote ? t('This quotation has expired') : t('Delivery date has passed')} tone="danger" icon="clock-alert-outline" />
          ) : null}

          <Animated.View entering={enterItem(1)}>
            <Clay rounded="xl" style={{ gap: space.sm }}>
              {o.items.map((i, n) => (
                <View key={i.id}>
                  {n > 0 ? <Divider /> : null}
                  <Row style={{ alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="label">{i.name}</Text>
                      <Text variant="caption" tone="muted">
                        {formatQty(i.qty)} {i.unit} × {formatMoney(i.unitPrice, money)}
                        {i.discount > 0 ? ` · −${formatMoney(i.discount, money)}` : ''}
                      </Text>
                    </View>
                    <Text variant="label">{formatMoney(i.total, money)}</Text>
                  </Row>
                </View>
              ))}
              <Divider />
              {o.discount > 0 ? <Line label={t('Discount')} value={`−${formatMoney(o.discount, money)}`} /> : null}
              {o.tax > 0 ? <Line label={settings.taxLabel} value={formatMoney(o.tax, money)} /> : null}
              <Line label={t('Total')} value={formatMoney(o.total, money)} strong />
            </Clay>
          </Animated.View>

          {o.note ? (
            <Clay rounded="lg" color={colors.surfaceAlt}>
              <Text variant="body" tone="soft">
                {o.note}
              </Text>
            </Clay>
          ) : null}

          <Animated.View entering={enterUp(120)} style={{ gap: space.sm }}>
            {o.status === 'open' ? (
              <ClayButton
                label={isQuote ? t('Turn into a sale') : t('Deliver and bill')}
                icon={isQuote ? 'cash-register' : 'truck-check-outline'}
                size="lg"
                variant={isQuote ? 'teal' : 'primary'}
                onPress={deliver}
                loading={busy === 'load'}
                full
              />
            ) : null}
            {o.status === 'delivered' && o.saleId ? (
              <ClayButton
                label={t('Open invoice {saleNumber}', { saleNumber: o.saleNumber ?? '' })}
                icon="receipt-text-outline"
                variant="success"
                onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: String(o.saleId) } })}
                full
              />
            ) : null}
            <Row>
              <ClayButton label={t('Share PDF')} icon="share-variant-outline" variant="neutral" onPress={share} loading={busy === 'pdf'} style={{ flex: 1 }} full />
              {o.status === 'open' ? (
                <ClayButton label={t('Cancel')} icon="close-circle-outline" variant="neutral" onPress={cancel} style={{ flex: 1 }} full />
              ) : o.status === 'cancelled' ? (
                <ClayButton label={t('Reopen')} icon="restore" variant="neutral" onPress={() => setOrderStatus(db, o.id, 'open')} style={{ flex: 1 }} full />
              ) : null}
            </Row>
            {o.status === 'open' ? (
              <Text variant="caption" tone="muted" align="center">
                {isQuote ? t('Turning it into a sale') : t('Delivering')}{' '}{t('loads the items into Sell. Change quantities if needed, then charge as usual: cash, part payment or on account.')}
              </Text>
            ) : null}
          </Animated.View>
        </>
      ) : null}
    </ScrollScreen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? 'ink' : 'soft'}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'bodyStrong'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Row>
  );
}

const styles = StyleSheet.create({
  hero: { padding: space.xl, gap: space.sm },
});
