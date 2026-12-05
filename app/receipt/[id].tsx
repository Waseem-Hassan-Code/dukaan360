import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, DURATION, EASING, enterItem, enterUp, popIn, radius, shadows, space, SPRING, sh, isDark } from '@/theme';
import { Backdrop, Badge, ClayButton, Divider, Icon, IconButton, PressableScale, Row, Text, useToast } from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { getSale } from '@/db/sales';
import { getParty } from '@/db/parties';
import { listReturns } from '@/db/returns';
import { a4Html, invoiceDocument } from '@/lib/documentHtml';
import { useSettings } from '@/state/settings';
import { formatMoney, formatPercent, formatQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { PAYMENT_LABELS, receiptHtml, receiptPageHeight } from '@/lib/receiptHtml';
import { t } from '@/i18n';

function SuccessBurst() {
  const reduced = useReducedMotion();
  const ring = useSharedValue(0);
  const check = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    check.value = withSpring(1, SPRING.pop);
    ring.value = withDelay(80, withTiming(1, { duration: DURATION.long2, easing: EASING.emphasizedDecelerate }));
  }, [reduced, ring, check]);
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 1 - ring.value,
    transform: [{ scale: 0.6 + ring.value * 1.2 }],
  }));
  const checkStyle = useAnimatedStyle(() => ({ transform: [{ scale: check.value }] }));
  return (
    <View style={styles.burst}>
      <Animated.View style={[styles.ring, ringStyle]} />
      <Animated.View style={[styles.check, checkStyle]}>
        <Icon name="check-bold" size={44} color={colors.white} />
      </Animated.View>
    </View>
  );
}

/** Torn-paper edge for the bottom of the receipt. */
function Zigzag({ width }: { width: number }) {
  const tooth = 14;
  const n = Math.max(1, Math.floor(width / tooth));
  const w = width / n;
  let d = `M0 0 `;
  for (let i = 0; i < n; i++) d += `L${i * w + w / 2} 8 L${(i + 1) * w} 0 `;
  d += `L${width} 0 Z`;
  return (
    <Svg width={width} height={9} style={{ marginTop: -1 }}>
      <Path d={d} fill={PAPER} />
    </Svg>
  );
}

export default function Receipt() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const insets = useSafeAreaInsets();
  const { money, business, locale, settings, docExtras } = useSettings();
  const toast = useToast();
  const [paperW, setPaperW] = useState(0);
  const [working, setWorking] = useState<'print' | 'share' | 'a4' | null>(null);
  const { data: sale } = useQuery((db) => getSale(db, Number(id)), [id], ['sales']);
  const isFresh = fresh === '1';
  const fmt = { ...money, currency: sale?.currency ?? money.currency };

  const print = async () => {
    if (!sale) return;
    setWorking('print');
    try {
      await Print.printAsync({ html: receiptHtml(sale, business, fmt) });
    } catch {
      toast.show(t('Printing was cancelled or failed'), 'warning');
    } finally {
      setWorking(null);
    }
  };

  const share = async () => {
    if (!sale) return;
    setWorking('share');
    try {
      const { uri } = await Print.printToFileAsync({
        html: receiptHtml(sale, business, fmt),
        width: 227, // 80 mm in points
        height: receiptPageHeight(sale, business),
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Receipt ${sale.number}` });
      } else {
        toast.show(t('Sharing is not available on this device'), 'warning');
      }
    } catch {
      toast.show(t('Could not create the PDF'), 'danger');
    } finally {
      setWorking(null);
    }
  };

  const { data: extra } = useQuery(
    async (db) => {
      const sid = Number(id);
      const s = await getSale(db, sid);
      const [returns, party] = await Promise.all([
        listReturns(db, { saleId: sid }),
        s?.partyId != null ? getParty(db, s.partyId) : Promise.resolve(null),
      ]);
      return { returns, party };
    },
    [id],
    ['returns', 'parties'],
  );

  const shareA4 = async () => {
    if (!sale) return;
    setWorking('a4');
    try {
      const p = extra?.party;
      const billTo = p
        ? { name: p.name, phone: p.phone, address: p.address, area: p.area }
        : sale.customerName
          ? { name: sale.customerName }
          : null;
      const { uri } = await Print.printToFileAsync({ html: a4Html(invoiceDocument(sale, billTo), business, docExtras, fmt) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Invoice ${sale.number}` });
      }
    } catch {
      toast.show(t('Could not create the invoice'), 'danger');
    } finally {
      setWorking(null);
    }
  };

  const done = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/sell');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + 140 }]}
        showsVerticalScrollIndicator={false}
      >
        {isFresh ? (
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <SuccessBurst />
            <Animated.View entering={enterUp(150)} style={{ alignItems: 'center' }}>
              <Text variant="title">{t('Sale complete')}</Text>
              {sale && sale.partyId != null && sale.balanceAfter != null ? (
                <Animated.View entering={popIn(300)} style={[styles.changePill, sale.balanceAfter > 0 && { backgroundColor: colors.dangerSoft }]}>
                  <Text variant="subheading" tone={sale.balanceAfter > 0 ? 'danger' : 'success'}>
                    {sale.balanceAfter > 0
                      ? t('{partyName} now owes {money}', { partyName: sale.partyName, money: formatMoney(sale.balanceAfter, fmt) })
                      : sale.balanceAfter < 0
                        ? t('Advance of {money}', { money: formatMoney(-sale.balanceAfter, fmt) })
                        : t('Account fully settled')}
                  </Text>
                </Animated.View>
              ) : null}
              {sale && sale.changeDue > 0 ? (
                <Animated.View entering={popIn(300)} style={styles.changePill}>
                  <Text variant="subheading" tone="success">
                    {t('Give change: {money}', { money: formatMoney(sale.changeDue, fmt) })}
                  </Text>
                </Animated.View>
              ) : null}
            </Animated.View>
          </View>
        ) : (
          <Row>
            <IconButton icon="arrow-left" accessibilityLabel={t('Back')} onPress={() => router.back()} />
            <Text variant="title" style={{ flex: 1 }}>
              {t('Receipt')}
            </Text>
          </Row>
        )}

        {sale ? (
          <Animated.View entering={enterItem(isFresh ? 4 : 0)} style={styles.paperWrap}>
            <View style={styles.paper} onLayout={(e) => setPaperW(e.nativeEvent.layout.width)}>
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Text variant="heading" align="center">
                  {settings.businessName || t('Receipt')}
                </Text>
                {settings.address ? (
                  <Text variant="caption" tone="muted" align="center">
                    {settings.address}
                  </Text>
                ) : null}
                {settings.phone ? (
                  <Text variant="caption" tone="muted">
                    {settings.phone}
                  </Text>
                ) : null}
                {business.tagline ? (
                  <Text variant="caption" tone="muted">
                    {business.tagline}
                  </Text>
                ) : null}
                {settings.taxId ? (
                  <Text variant="caption" tone="muted">
                    {t(settings.taxIdLabel || 'Tax ID')}: {settings.taxId}
                  </Text>
                ) : null}
              </View>
              <Divider style={styles.dashed} />
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="bodyStrong">{sale.number}</Text>
                {sale.kind === 'wholesale' ? <Badge label={t('Wholesale')} tone="teal" icon="truck-outline" /> : null}
              </Row>
              <Text variant="caption" tone="muted">
                {formatDateTime(sale.createdAt, locale)} · {t(PAYMENT_LABELS[sale.paymentMethod])}
                {sale.staffName ? ` · ${sale.staffName}` : ''}
                {sale.partyName || sale.customerName ? ` · ${sale.partyName ?? sale.customerName}` : ''}
              </Text>
              <Divider style={styles.dashed} />
              {sale.items.map((i) => (
                <View key={i.id} style={{ paddingVertical: 3 }}>
                  <Row style={{ alignItems: 'flex-start' }}>
                    <Text variant="label" style={{ flex: 1 }}>
                      {i.name}
                    </Text>
                    <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatMoney(i.total, fmt)}
                    </Text>
                  </Row>
                  <Text variant="caption" tone="muted">
                    {formatQty(i.qty)} {i.unit} × {formatMoney(i.unitPrice, fmt)}
                    {i.priceTier === 'wholesale' ? t(' · wholesale') : ''}
                    {i.discount > 0 ? ` · −${formatMoney(i.discount, fmt)}` : ''}
                  </Text>
                </View>
              ))}
              <Divider style={styles.dashed} />
              <Line label={t('Subtotal')} value={formatMoney(sale.subtotal, fmt)} />
              {sale.discount > 0 ? <Line label={t('Discount')} value={`−${formatMoney(sale.discount, fmt)}`} /> : null}
              {sale.tax > 0 ? (
                <Line
                  label={`${t(settings.taxLabel)}${
                    new Set(sale.items.filter((x) => x.tax > 0).map((x) => x.taxRate)).size === 1
                      ? ` ${formatPercent(sale.items.find((x) => x.tax > 0)!.taxRate)}`
                      : ''
                  }${sale.taxMode === 'inclusive' ? t(' (included)') : ''}`}
                  value={formatMoney(sale.tax, fmt)}
                />
              ) : null}
              <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <Text variant="heading">{t('Total')}</Text>
                <Text variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatMoney(sale.total, fmt)}
                </Text>
              </Row>
              {sale.partyId != null && sale.previousBalance != null && sale.balanceAfter != null ? (
                <>
                  <Line label={t('Previous balance')} value={formatMoney(sale.previousBalance, fmt)} />
                  <Line label={t('Total due')} value={formatMoney(sale.previousBalance + sale.total, fmt)} />
                  <Line label={sale.paid > 0 ? t('Paid now ({method})', { method: t(PAYMENT_LABELS[sale.paymentMethod]) }) : t('Paid now')} value={formatMoney(sale.paid, fmt)} />
                  <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                    <Text variant="bodyStrong" tone={sale.balanceAfter > 0 ? 'danger' : 'success'}>
                      {sale.balanceAfter >= 0 ? t('Balance due') : t('Advance')}
                    </Text>
                    <Text variant="bodyStrong" tone={sale.balanceAfter > 0 ? 'danger' : 'success'} style={{ fontVariant: ['tabular-nums'] }}>
                      {formatMoney(Math.abs(sale.balanceAfter), fmt)}
                    </Text>
                  </Row>
                </>
              ) : (
                <>
                  <Line label={t('Paid ({method})', { method: t(PAYMENT_LABELS[sale.paymentMethod]) })} value={formatMoney(sale.paid, fmt)} />
                  {sale.changeDue > 0 ? <Line label={t('Change')} value={formatMoney(sale.changeDue, fmt)} /> : null}
                </>
              )}
              {settings.receiptFooter ? (
                <>
                  <Divider style={styles.dashed} />
                  <Text variant="caption" tone="soft" align="center">
                    {t(settings.receiptFooter)}
                  </Text>
                </>
              ) : null}
            </View>
            {paperW > 0 ? <Zigzag width={paperW} /> : null}
          </Animated.View>
        ) : null}
        {extra && extra.returns.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Text variant="subheading">{t('Returns on this bill')}</Text>
            {extra.returns.map((r) => (
              <PressableScale key={r.id} onPress={() => router.push({ pathname: '/return/[id]', params: { id: String(r.id) } })} pressedScale={0.98}>
                <Row style={styles.returnRow}>
                  <Icon name="keyboard-return" color={colors.plum} />
                  <Text variant="label" style={{ flex: 1 }}>
                    {r.number} · {formatDateTime(r.createdAt, locale)}
                  </Text>
                  <Text variant="label" tone="danger">
                    −{formatMoney(r.total, fmt)}
                  </Text>
                </Row>
              </PressableScale>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + space.md }]}>
        <Row>
          <ClayButton label={t('Print')} icon="printer-outline" variant="neutral" size="sm" onPress={print} loading={working === 'print'} style={{ flex: 1 }} full />
          <ClayButton label={t('Receipt')} icon="share-variant-outline" variant="neutral" size="sm" onPress={share} loading={working === 'share'} style={{ flex: 1 }} full />
          <ClayButton label={t('A4 invoice')} icon="file-document-outline" variant="neutral" size="sm" onPress={shareA4} loading={working === 'a4'} style={{ flex: 1 }} full />
          {!isFresh ? (
            <ClayButton
              label={t('Return')}
              icon="keyboard-return"
              variant="neutral"
              size="sm"
              onPress={() => router.push({ pathname: '/return/new', params: { saleId: String(id) } })}
              style={{ flex: 1 }}
              full
            />
          ) : null}
        </Row>
        {sale?.partyId != null ? (
          <Row>
            <ClayButton
              label={t('Account')}
              icon="book-account-outline"
              variant="neutral"
              onPress={() => router.push({ pathname: '/party/[id]', params: { id: String(sale?.partyId) } })}
            />
            <ClayButton label={isFresh ? t('New sale') : t('Done')} icon={isFresh ? 'plus' : 'check'} size="lg" onPress={done} style={{ flex: 1 }} full />
          </Row>
        ) : (
          <ClayButton label={isFresh ? t('New sale') : t('Done')} icon={isFresh ? 'plus' : 'check'} size="lg" onPress={done} full />
        )}
      </View>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant="label" tone="soft">
        {label}
      </Text>
      <Text variant="label" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Row>
  );
}

/** The on-screen receipt is white paper by day and a dark slip at night (its text follows the theme). */
const PAPER = isDark ? colors.surfaceSolid : colors.white;

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 560, width: '100%', alignSelf: 'center' },
  burst: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginTop: space.md },
  ring: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: colors.success },
  check: {
    width: 88,
    height: 88,
    borderRadius: 32,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow:
      '6px 12px 24px rgba(62, 158, 104, 0.4), inset -5px -7px 12px rgba(20, 70, 40, 0.35), inset 5px 5px 10px rgba(255, 255, 255, 0.35)',
  },
  changePill: {
    marginTop: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.successSoft,
  },
  paperWrap: { boxShadow: `6px 12px 22px ${sh(0.16)}`, borderRadius: radius.md },
  paper: {
    backgroundColor: PAPER,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    padding: space.xl,
    gap: 6,
  },
  dashed: { marginVertical: 6 },
  returnRow: { padding: space.md, borderRadius: radius.md, backgroundColor: colors.plumSoft, gap: space.sm },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.sm,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});
