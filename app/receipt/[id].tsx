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
import { colors, DURATION, EASING, enterItem, enterUp, popIn, radius, shadows, space, SPRING } from '@/theme';
import { Badge, ClayButton, Divider, Icon, IconButton, Row, Text, useToast } from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { getSale } from '@/db/sales';
import { useSettings } from '@/state/settings';
import { formatMoney, formatPercent, formatQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { PAYMENT_LABELS, receiptHtml, receiptPageHeight } from '@/lib/receiptHtml';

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
      <Path d={d} fill={colors.white} />
    </Svg>
  );
}

export default function Receipt() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const insets = useSafeAreaInsets();
  const { money, business, locale, settings } = useSettings();
  const toast = useToast();
  const [paperW, setPaperW] = useState(0);
  const [working, setWorking] = useState<'print' | 'share' | null>(null);
  const { data: sale } = useQuery((db) => getSale(db, Number(id)), [id], ['sales']);
  const isFresh = fresh === '1';
  const fmt = { ...money, currency: sale?.currency ?? money.currency };

  const print = async () => {
    if (!sale) return;
    setWorking('print');
    try {
      await Print.printAsync({ html: receiptHtml(sale, business, fmt) });
    } catch {
      toast.show('Printing was cancelled or failed', 'warning');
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
        toast.show('Sharing is not available on this device', 'warning');
      }
    } catch {
      toast.show('Could not create the PDF', 'danger');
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
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + 140 }]}
        showsVerticalScrollIndicator={false}
      >
        {isFresh ? (
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <SuccessBurst />
            <Animated.View entering={enterUp(150)} style={{ alignItems: 'center' }}>
              <Text variant="title">Sale complete</Text>
              {sale && sale.changeDue > 0 ? (
                <Animated.View entering={popIn(300)} style={styles.changePill}>
                  <Text variant="subheading" tone="success">
                    Give change: {formatMoney(sale.changeDue, fmt)}
                  </Text>
                </Animated.View>
              ) : null}
            </Animated.View>
          </View>
        ) : (
          <Row>
            <IconButton icon="arrow-left" accessibilityLabel="Back" onPress={() => router.back()} />
            <Text variant="title" style={{ flex: 1 }}>
              Receipt
            </Text>
          </Row>
        )}

        {sale ? (
          <Animated.View entering={enterItem(isFresh ? 4 : 0)} style={styles.paperWrap}>
            <View style={styles.paper} onLayout={(e) => setPaperW(e.nativeEvent.layout.width)}>
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Text variant="heading" align="center">
                  {settings.businessName || 'Receipt'}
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
                {settings.taxId ? (
                  <Text variant="caption" tone="muted">
                    {settings.taxIdLabel}: {settings.taxId}
                  </Text>
                ) : null}
              </View>
              <Divider style={styles.dashed} />
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="bodyStrong">{sale.number}</Text>
                {sale.kind === 'wholesale' ? <Badge label="Wholesale" tone="teal" icon="truck-outline" /> : null}
              </Row>
              <Text variant="caption" tone="muted">
                {formatDateTime(sale.createdAt, locale)} · {PAYMENT_LABELS[sale.paymentMethod]}
                {sale.customerName ? ` · ${sale.customerName}` : ''}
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
                    {i.priceTier === 'wholesale' ? ' · wholesale' : ''}
                    {i.discount > 0 ? ` · −${formatMoney(i.discount, fmt)}` : ''}
                  </Text>
                </View>
              ))}
              <Divider style={styles.dashed} />
              <Line label="Subtotal" value={formatMoney(sale.subtotal, fmt)} />
              {sale.discount > 0 ? <Line label="Discount" value={`−${formatMoney(sale.discount, fmt)}`} /> : null}
              {sale.tax > 0 ? (
                <Line
                  label={`${settings.taxLabel}${
                    new Set(sale.items.filter((x) => x.tax > 0).map((x) => x.taxRate)).size === 1
                      ? ` ${formatPercent(sale.items.find((x) => x.tax > 0)!.taxRate)}`
                      : ''
                  }${sale.taxMode === 'inclusive' ? ' (included)' : ''}`}
                  value={formatMoney(sale.tax, fmt)}
                />
              ) : null}
              <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <Text variant="heading">Total</Text>
                <Text variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                  {formatMoney(sale.total, fmt)}
                </Text>
              </Row>
              <Line label={`Paid (${PAYMENT_LABELS[sale.paymentMethod]})`} value={formatMoney(sale.paid, fmt)} />
              {sale.changeDue > 0 ? <Line label="Change" value={formatMoney(sale.changeDue, fmt)} /> : null}
              {settings.receiptFooter ? (
                <>
                  <Divider style={styles.dashed} />
                  <Text variant="caption" tone="soft" align="center">
                    {settings.receiptFooter}
                  </Text>
                </>
              ) : null}
            </View>
            {paperW > 0 ? <Zigzag width={paperW} /> : null}
          </Animated.View>
        ) : null}
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + space.md }]}>
        <Row>
          <ClayButton label="Print" icon="printer-outline" variant="neutral" onPress={print} loading={working === 'print'} style={{ flex: 1 }} full />
          <ClayButton label="Share PDF" icon="share-variant-outline" variant="neutral" onPress={share} loading={working === 'share'} style={{ flex: 1 }} full />
        </Row>
        <ClayButton label={isFresh ? 'New sale' : 'Done'} icon={isFresh ? 'plus' : 'check'} size="lg" onPress={done} full />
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
  paperWrap: { boxShadow: '6px 12px 22px rgba(120, 92, 70, 0.16)', borderRadius: radius.md },
  paper: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    padding: space.xl,
    gap: 6,
  },
  dashed: { marginVertical: 6 },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.sm,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});
