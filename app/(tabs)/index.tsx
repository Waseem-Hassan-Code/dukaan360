import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { colors, enterItem, enterUp, radius, space } from '@/theme';
import {
  AnimatedNumber,
  Badge,
  Clay,
  ClayTint,
  Divider,
  EmptyState,
  Icon,
  IconBlob,
  PressableScale,
  Row,
  ScrollScreen,
  SectionTitle,
  Text,
  type IconName,
} from '@/components/ui';
import { WeekChart } from '@/components/dashboard/WeekChart';
import { useQuery } from '@/db/hooks';
import { dailyTotals, periodSummary, stockAlerts, topProducts } from '@/db/stats';
import { listSales } from '@/db/sales';
import { useSettings } from '@/state/settings';
import { useCart } from '@/state/cart';
import { formatMoney, formatQty } from '@/lib/money';
import { formatTime, greeting, startOfDay } from '@/lib/dates';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';

type Action = { icon: IconName; label: string; color: string; soft: string; onPress: () => void };

export default function Dashboard() {
  const { settings, money, locale } = useSettings();
  const { setKind } = useCart();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  const today = startOfDay().toISOString();

  const { data } = useQuery(
    async (db) => {
      const [summary, days, alerts, top, recent] = await Promise.all([
        periodSummary(db, today),
        dailyTotals(db, 7),
        stockAlerts(db, 5),
        topProducts(db, today, 5),
        listSales(db, { limit: 5 }),
      ]);
      return { summary, days, alerts, top, recent };
    },
    [today],
    ['sales', 'products', 'stock'],
  );

  const fmt = (v: number) => formatMoney(v, money);
  const actions: Action[] = [
    {
      icon: 'cash-register',
      label: 'New sale',
      color: colors.primary,
      soft: colors.primarySoft,
      onPress: () => {
        setKind('retail');
        router.navigate('/sell');
      },
    },
    {
      icon: 'barcode-scan',
      label: 'Scan & sell',
      color: colors.sky,
      soft: colors.skySoft,
      onPress: () => router.push({ pathname: '/scanner', params: { mode: 'sell' } }),
    },
    {
      icon: 'truck-outline',
      label: 'Wholesale',
      color: colors.teal,
      soft: colors.tealSoft,
      onPress: () => {
        setKind('wholesale');
        router.navigate('/sell');
      },
    },
    {
      icon: 'package-variant-plus',
      label: 'Add product',
      color: colors.plum,
      soft: colors.plumSoft,
      onPress: () => router.push({ pathname: '/product/[id]', params: { id: 'new' } }),
    },
  ];

  const s = data?.summary;

  return (
    <ScrollScreen>
      <Animated.View entering={enterUp()} style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text variant="label" tone="muted">
            {greeting()}
          </Text>
          <Text variant="title" numberOfLines={1}>
            {settings.businessName || 'Dukaan360'}
          </Text>
        </View>
        <PressableScale onPress={() => router.push({ pathname: '/scanner', params: { mode: 'find' } })} accessibilityLabel="Look up a product by barcode" haptic>
          <IconBlob name="barcode-scan" size={48} />
        </PressableScale>
      </Animated.View>

      <View style={[wide && { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }]}>
        <View style={[{ gap: space.lg }, wide && { flex: 1.2 }]}>
          <Animated.View entering={enterItem(0)}>
            <ClayTint color={colors.primary} rounded="xl" style={styles.hero}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="label" color="rgba(255,255,255,0.85)">
                  Today's sales
                </Text>
                {s && s.wholesaleRevenue > 0 ? (
                  <View style={styles.heroPill}>
                    <Icon name="truck-outline" size={13} color={colors.white} />
                    <Text variant="caption" color={colors.white}>
                      {formatMoney(s.wholesaleRevenue, money, { compact: true })} wholesale
                    </Text>
                  </View>
                ) : null}
              </Row>
              <AnimatedNumber value={s?.revenue ?? 0} format={fmt} variant="amountLarge" color={colors.white} numberOfLines={1} adjustsFontSizeToFit />
              <View style={styles.heroStats}>
                {[
                  { label: 'Sales', value: s?.salesCount ?? 0, f: (v: number) => String(v) },
                  { label: 'Avg. sale', value: s?.avgTicket ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
                  { label: 'Profit', value: s?.profit ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
                ].map((x) => (
                  <View key={x.label} style={styles.heroStat}>
                    <AnimatedNumber value={x.value} format={x.f} variant="subheading" color={colors.white} numberOfLines={1} />
                    <Text variant="caption" color="rgba(255,255,255,0.8)">
                      {x.label}
                    </Text>
                  </View>
                ))}
              </View>
            </ClayTint>
          </Animated.View>

          <View style={styles.actions}>
            {actions.map((a, i) => (
              <Animated.View key={a.label} entering={enterItem(i + 1)} style={styles.actionWrap}>
                <PressableScale onPress={a.onPress} haptic accessibilityLabel={a.label}>
                  <Clay rounded="lg" style={styles.action}>
                    <IconBlob name={a.icon} color={a.color} soft={a.soft} size={46} />
                    <Text variant="label" numberOfLines={1}>
                      {a.label}
                    </Text>
                  </Clay>
                </PressableScale>
              </Animated.View>
            ))}
          </View>

          {data ? (
            <Animated.View entering={enterItem(5)}>
              <Clay rounded="xl">
                <WeekChart days={data.days} money={money} locale={locale} />
              </Clay>
            </Animated.View>
          ) : null}
        </View>

        <View style={[{ gap: space.lg }, wide && { flex: 1 }]}>
          <SectionTitle
            title="Stock alerts"
            action={data && data.alerts.lowCount + data.alerts.outCount > 0 ? 'View all' : undefined}
            onAction={() => router.navigate({ pathname: '/products', params: { stock: 'low' } })}
          />
          <Animated.View entering={enterItem(6)}>
            <Clay rounded="xl" style={{ gap: 2 }}>
              {data && data.alerts.low.length === 0 ? (
                <Row>
                  <IconBlob name="check-decagram" color={colors.success} soft={colors.successSoft} size={40} />
                  <Text variant="body" tone="soft" style={{ flex: 1 }}>
                    All products are well stocked.
                  </Text>
                </Row>
              ) : null}
              {data?.alerts.low.map((p, i) => (
                <View key={p.id}>
                  {i > 0 ? <Divider /> : null}
                  <PressableScale onPress={() => router.push({ pathname: '/product/[id]', params: { id: String(p.id) } })} pressedScale={0.98}>
                    <Row style={{ paddingVertical: 4 }}>
                      <View style={{ flex: 1 }}>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {p.name}
                        </Text>
                        <Text variant="caption" tone="muted">
                          Reorder at {formatQty(p.reorderLevel)} {p.unit}
                        </Text>
                      </View>
                      <Badge
                        label={p.stockQty <= 0 ? 'Out' : `${formatQty(p.stockQty)} left`}
                        tone={p.stockQty <= 0 ? 'danger' : 'warning'}
                      />
                    </Row>
                  </PressableScale>
                </View>
              ))}
            </Clay>
          </Animated.View>

          {data && data.top.length > 0 ? (
            <>
              <SectionTitle title="Top sellers today" />
              <Clay rounded="xl" style={{ gap: space.sm }}>
                {data.top.map((t, i) => {
                  const max = data.top[0].revenue || 1;
                  return (
                    <View key={`${t.productId}-${t.name}`} style={{ gap: 4 }}>
                      <Row>
                        <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
                          {i + 1}. {t.name}
                        </Text>
                        <Text variant="label" tone="muted">
                          {formatQty(t.qty)} sold
                        </Text>
                        <Text variant="label">{formatMoney(t.revenue, money, { compact: true })}</Text>
                      </Row>
                      <View style={styles.meterTrack}>
                        <View style={[styles.meterFill, { width: `${Math.max(4, (t.revenue / max) * 100)}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </Clay>
            </>
          ) : null}

          <SectionTitle title="Recent sales" action={data?.recent.length ? 'All sales' : undefined} onAction={() => router.navigate('/sales')} />
          {data && data.recent.length === 0 ? (
            <Clay rounded="xl">
              <EmptyState icon="receipt-text-outline" title="No sales yet" message="Your first sale will show up here." />
            </Clay>
          ) : (
            <Clay rounded="xl" style={{ gap: 2 }}>
              {data?.recent.map((sale, i) => (
                <View key={sale.id}>
                  {i > 0 ? <Divider /> : null}
                  <PressableScale onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: String(sale.id) } })} pressedScale={0.98}>
                    <Row style={{ paddingVertical: 4 }}>
                      <IconBlob
                        name={sale.kind === 'wholesale' ? 'truck-outline' : 'receipt-text-outline'}
                        color={sale.kind === 'wholesale' ? colors.teal : colors.primary}
                        soft={sale.kind === 'wholesale' ? colors.tealSoft : colors.primarySoft}
                        size={38}
                      />
                      <View style={{ flex: 1 }}>
                        <Text variant="bodyStrong">{sale.number}</Text>
                        <Text variant="caption" tone="muted">
                          {formatTime(sale.createdAt, locale)} · {PAYMENT_LABELS[sale.paymentMethod]} · {formatQty(sale.itemCount)} items
                        </Text>
                      </View>
                      <Text variant="amount">{formatMoney(sale.total, money)}</Text>
                    </Row>
                  </PressableScale>
                </View>
              ))}
            </Clay>
          )}
        </View>
      </View>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hero: { padding: space.xl, gap: space.sm },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  heroStats: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  heroStat: {
    flex: 1,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.16)',
    boxShadow: 'inset 2px 2px 5px rgba(255,255,255,0.18), inset -2px -3px 6px rgba(120,40,10,0.15)',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  actionWrap: { flexBasis: '46%', flexGrow: 1 },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  meterTrack: { height: 8, borderRadius: 4, backgroundColor: colors.sunken, overflow: 'hidden' },
  meterFill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
