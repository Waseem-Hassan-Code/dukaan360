import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { colors, enterItem, enterUp, radius, space, isDark } from '@/theme';
import {
  AnimatedNumber,
  Badge,
  Clay,
  ClayTint,
  Divider,
  EmptyState,
  Icon,
  IconBlob,
  IconButton,
  PressableScale,
  Row,
  ScrollScreen,
  SectionTitle,
  Text,
  type IconName,
} from '@/components/ui';
import { WeekChart } from '@/components/dashboard/WeekChart';
import { useQuery } from '@/db/hooks';
import { dailyTotals, moneyFlow, periodSummary, stockAlerts, topProducts } from '@/db/stats';
import { balanceTotals } from '@/db/parties';
import { orderCounts } from '@/db/orders';
import { dayKey } from '@/lib/dates';
import { BusinessTypeSheet } from '@/components/BusinessTypePicker';
import { businessTagline } from '@/lib/business';
import { useState } from 'react';
import { listSales } from '@/db/sales';
import { expirySummary } from '@/db/batches';
import { currentShift, shiftReport } from '@/db/shifts';
import { useSettings } from '@/state/settings';
import { useAccount } from '@/state/account';
import { formatMoney, formatQty } from '@/lib/money';
import { formatTime, greeting, startOfDay } from '@/lib/dates';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { useStaff } from '@/state/staff';
import type { Permission } from '@/lib/permissions';
import { t, tn } from '@/i18n';

type Action = { icon: IconName; label: string; color: string; soft: string; onPress: () => void; perm?: Permission };

export default function Dashboard() {
  const staff = useStaff();
  const { settings, money, locale } = useSettings();
  const account = useAccount();
  const [typeOpen, setTypeOpen] = useState(false);
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  const today = startOfDay().toISOString();

  const { data } = useQuery(
    async (db) => {
      const [summary, days, alerts, top, recent, balances, flow, orders, expiry] = await Promise.all([
        periodSummary(db, today),
        dailyTotals(db, 7),
        stockAlerts(db, 5),
        topProducts(db, today, 5),
        listSales(db, { limit: 5 }),
        balanceTotals(db),
        moneyFlow(db, today),
        orderCounts(db, dayKey(new Date())),
        expirySummary(db, settings.expiryAlertDays),
      ]);
      const open = settings.shiftsEnabled ? await currentShift(db) : null;
      const drawer = open ? await shiftReport(db, open) : null;
      return { summary, days, alerts, top, recent, balances, flow, orders, expiry, drawer };
    },
    [today, settings.expiryAlertDays, settings.shiftsEnabled],
    ['sales', 'products', 'stock', 'parties', 'payments', 'purchases', 'returns', 'orders', 'shifts', 'expenses'],
  );

  const fmt = (v: number) => formatMoney(v, money);
  const actions: Action[] = [
    {
      icon: 'cash-register',
      label: t('New sale'),
      color: colors.primary,
      soft: colors.primarySoft,
      onPress: () => router.navigate('/sell'),
    },
    settings.useBarcodes
      ? {
          icon: 'barcode-scan',
          label: t('Scan & sell'),
          color: colors.sky,
          soft: colors.skySoft,
          onPress: () => router.push({ pathname: '/scanner', params: { mode: 'sell' } }),
        }
      : {
          icon: 'package-variant-closed-plus',
          label: t('Add product'),
          perm: 'productsEdit',
          color: colors.sky,
          soft: colors.skySoft,
          onPress: () => router.push({ pathname: '/product/[id]', params: { id: 'new' } }),
        },
    {
      icon: 'truck-delivery-outline',
      label: t('New purchase'),
      perm: 'purchases',
      color: colors.teal,
      soft: colors.tealSoft,
      onPress: () => router.push('/purchase/new'),
    },
    {
      icon: 'cash-sync',
      label: t('Payment'),
      color: colors.success,
      soft: colors.successSoft,
      onPress: () => router.push('/payment'),
    },
    {
      icon: 'clipboard-list-outline',
      label: t('Orders & quotes'),
      color: colors.warning,
      soft: colors.warningSoft,
      onPress: () => router.push('/orders'),
    },
    {
      icon: 'keyboard-return',
      label: t('Return'),
      color: colors.plum,
      soft: colors.plumSoft,
      onPress: () => router.push({ pathname: '/return/new', params: { side: 'sale' } }),
    },
    {
      icon: 'chart-box-outline',
      label: t('Reports'),
      perm: 'reports',
      color: colors.teal,
      soft: colors.tealSoft,
      onPress: () => router.push('/reports'),
    },
    {
      icon: 'wallet-outline',
      label: t('Expenses'),
      perm: 'expenses',
      color: colors.warning,
      soft: colors.warningSoft,
      onPress: () => router.push('/expenses'),
    },
  ];
  // The newest copy anywhere: a backup file or Google Drive.
  const lastAnyBackup = [settings.lastBackupAt, settings.lastCloudBackupAt].filter(Boolean).sort().pop() ?? null;
  const backupStale = (data?.recent.length ?? 0) > 0 && (!lastAnyBackup || Date.now() - new Date(lastAnyBackup).getTime() > 7 * 86_400_000);

  const s = data?.summary;

  return (
    <ScrollScreen>
      <Animated.View entering={enterUp()} style={styles.top}>
        <View style={{ flex: 1 }}>
          <Text variant="label" tone="muted">
            {greeting()}
            {staff.current ? `, ${staff.current.name.split(' ')[0]}` : ''}
            {settings.businessType ? ` · ${businessTagline(settings.businessType, settings.brands)}` : ''}
          </Text>
          <Text variant="title" numberOfLines={1}>
            {settings.businessName || t('Dukaan360')}
          </Text>
        </View>
        {settings.useBarcodes ? (
          <IconButton
            icon="barcode-scan"
            accessibilityLabel={t('Look up a product by barcode')}
            onPress={() => router.push({ pathname: '/scanner', params: { mode: 'find' } })}
          />
        ) : null}
        {staff.enabled ? (
          <IconButton icon="account-lock-outline" accessibilityLabel={staff.current ? t('Lock the app, signed in as {name}', { name: staff.current.name }) : t('Lock the app')} onPress={staff.lock} />
        ) : null}
        {staff.can('settings') ? <IconButton icon="cog-outline" accessibilityLabel={t('Settings')} onPress={() => router.push('/settings')} /> : null}
      </Animated.View>

      <View style={[wide && { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }]}>
        <View style={[{ gap: space.lg }, wide && { flex: 1.2 }]}>
          <Animated.View entering={enterItem(0)}>
            <ClayTint color={colors.primary} rounded="xl" style={styles.hero}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="label" color="rgba(255,255,255,0.85)">
                  {t('Today\'s sales')}
                </Text>
                {s && s.wholesaleRevenue > 0 ? (
                  <View style={styles.heroPill}>
                    <Icon name="truck-outline" size={13} color={colors.white} />
                    <Text variant="caption" color={colors.white}>
                      {t('{money} wholesale', { money: formatMoney(s.wholesaleRevenue, money, { compact: true }) })}
                    </Text>
                  </View>
                ) : null}
              </Row>
              <AnimatedNumber value={s?.revenue ?? 0} format={fmt} variant="amountLarge" color={colors.white} numberOfLines={1} adjustsFontSizeToFit />
              <View style={styles.heroStats}>
                {[
                  { label: t('Sales'), value: s?.salesCount ?? 0, f: (v: number) => String(v) },
                  { label: t('Avg. sale'), value: s?.avgTicket ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
                  { label: t('Profit'), value: s?.profit ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
                ]
                  .filter((x) => x.label !== 'Profit' || staff.can('viewCost'))
                  .map((x) => (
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

          {!settings.businessType ? (
            <Animated.View entering={enterItem(1)}>
              <PressableScale onPress={() => setTypeOpen(true)} haptic accessibilityLabel={t('Tell us your type of business')}>
                <Clay rounded="xl" color="rgba(47, 125, 116, 0.12)">
                  <Row gap={space.md}>
                    <IconBlob name="store-cog-outline" color={colors.teal} soft={colors.tealSoft} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{t('Shop, wholesaler or distributor?')}</Text>
                      <Text variant="caption" tone="muted">
                        {t('Tell us once so prices and wording fit your business.')}
                      </Text>
                    </View>
                    <Icon name="chevron-right" color={colors.faint} />
                  </Row>
                </Clay>
              </PressableScale>
            </Animated.View>
          ) : null}

          <Animated.View entering={enterItem(1)}>
            <Row gap={space.md}>
              <PressableScale style={{ flex: 1 }} onPress={() => router.navigate('/parties')} accessibilityLabel={t('Money to receive')}>
                <Clay rounded="lg" style={styles.balance}>
                  <Row gap={6}>
                    <Icon name="arrow-bottom-left" size={18} color={colors.success} />
                    <Text variant="label" tone="muted">
                      {t('To receive')}
                    </Text>
                  </Row>
                  <AnimatedNumber
                    value={data?.balances.toReceive ?? 0}
                    format={(v) => formatMoney(v, money, { compact: true })}
                    variant="heading"
                    tone="success"
                    numberOfLines={1}
                  />
                  <Text variant="caption" tone="faint">
                    {t('In today {money}', { money: formatMoney(data?.flow.received ?? 0, money, { compact: true }) })}
                  </Text>
                </Clay>
              </PressableScale>
              <PressableScale style={{ flex: 1 }} onPress={() => router.navigate('/parties')} accessibilityLabel={t('Money to pay')}>
                <Clay rounded="lg" style={styles.balance}>
                  <Row gap={6}>
                    <Icon name="arrow-top-right" size={18} color={colors.danger} />
                    <Text variant="label" tone="muted">
                      {t('To pay')}
                    </Text>
                  </Row>
                  <AnimatedNumber
                    value={data?.balances.toPay ?? 0}
                    format={(v) => formatMoney(v, money, { compact: true })}
                    variant="heading"
                    tone="danger"
                    numberOfLines={1}
                  />
                  <Text variant="caption" tone="faint">
                    {t('Out today {money}', { money: formatMoney(data?.flow.paidOut ?? 0, money, { compact: true }) })}
                  </Text>
                </Clay>
              </PressableScale>
            </Row>
          </Animated.View>

          {data && data.orders.openOrders > 0 ? (
            <Animated.View entering={enterItem(2)}>
              <PressableScale onPress={() => router.push('/orders')} accessibilityLabel={t('Open orders')} haptic>
                <Clay rounded="xl" color="rgba(201, 134, 28, 0.12)">
                  <Row gap={space.md}>
                    <IconBlob name="truck-delivery-outline" color={colors.warning} soft={colors.warningSoft} size={44} />
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">
                        {tn('{count} order to deliver', '{count} orders to deliver', data.orders.openOrders)}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {formatMoney(data.orders.openOrderValue, money)}
                        {data.orders.dueToday > 0 ? t(' · {dueToday} due today or late', { dueToday: data.orders.dueToday }) : ''}
                      </Text>
                    </View>
                    <Icon name="chevron-right" color={colors.faint} />
                  </Row>
                </Clay>
              </PressableScale>
            </Animated.View>
          ) : null}

          {settings.shiftsEnabled && data ? (
            <Animated.View entering={enterItem(1)}>
              <PressableScale onPress={() => router.push('/drawer')} accessibilityLabel={t('Cash drawer')}>
                <Clay rounded="xl" style={styles.drawer}>
                  <IconBlob
                    name={data.drawer ? 'cash-register' : 'cash-lock'}
                    color={data.drawer ? colors.success : colors.muted}
                    soft={data.drawer ? colors.successSoft : colors.sunken}
                    size={44}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="caption" tone="muted">
                      {data.drawer ? t('Cash drawer · {number}', { number: data.drawer.shift.number }) : t('Cash drawer closed')}
                    </Text>
                    <Text variant="bodyStrong">{data.drawer ? t('{fmt} expected', { fmt: fmt(data.drawer.expectedCash) }) : t('Open a shift to start counting')}</Text>
                  </View>
                  <Icon name="chevron-right" color={colors.faint} />
                </Clay>
              </PressableScale>
            </Animated.View>
          ) : null}

          {backupStale ? (
            <Animated.View entering={enterItem(1)}>
              <PressableScale onPress={() => router.push(account.available ? '/account' : '/export')} accessibilityLabel={t('Back up your data')}>
                <Clay rounded="xl" color={colors.warningSoft} style={styles.drawer}>
                  <IconBlob name="cloud-alert" color={colors.warning} soft={isDark ? colors.surface : 'rgba(255,255,255,0.6)'} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{t('Back up your data')}</Text>
                    <Text variant="caption" tone="muted">
                      {lastAnyBackup ? t('Last backup was more than a week ago.') : t('Your data is only on this phone. Save a copy.')}
                    </Text>
                  </View>
                  <Icon name="chevron-right" color={colors.faint} />
                </Clay>
              </PressableScale>
            </Animated.View>
          ) : null}

          <View style={styles.actions}>
            {actions.filter((a) => !a.perm || staff.can(a.perm)).map((a, i) => (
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
            title={t('Stock alerts')}
            action={data && data.alerts.lowCount + data.alerts.outCount > 0 ? t('View all') : undefined}
            onAction={() => router.navigate({ pathname: '/products', params: { stock: 'low' } })}
          />
          <Animated.View entering={enterItem(6)}>
            <Clay rounded="xl" style={{ gap: 2 }}>
              {data && data.expiry.expired + data.expiry.soon > 0 ? (
                <>
                  <PressableScale onPress={() => router.push('/expiry')} pressedScale={0.98} accessibilityLabel={t('Open expiry alerts')}>
                    <Row style={{ paddingVertical: 4 }}>
                      <IconBlob
                        name="calendar-clock"
                        color={data.expiry.expired ? colors.danger : colors.warning}
                        soft={data.expiry.expired ? colors.dangerSoft : colors.warningSoft}
                        size={40}
                      />
                      <View style={{ flex: 1 }}>
                        <Text variant="bodyStrong">
                          {data.expiry.expired
                            ? tn('{count} batch expired', '{count} batches expired', data.expiry.expired)
                            : tn('{count} batch expiring soon', '{count} batches expiring soon', data.expiry.soon)}
                        </Text>
                        <Text variant="caption" tone="muted">
                          {data.expiry.expired && data.expiry.soon
                            ? t('{soon} more within {expiryAlertDays} days', { soon: data.expiry.soon, expiryAlertDays: settings.expiryAlertDays })
                            : t('Worth {money} at cost', { money: formatMoney(data.expiry.expiredValue + data.expiry.soonValue, money, { compact: true }) })}
                        </Text>
                      </View>
                      <Icon name="chevron-right" color={colors.faint} />
                    </Row>
                  </PressableScale>
                  {data.alerts.low.length > 0 ? <Divider /> : null}
                </>
              ) : null}
              {data && data.alerts.low.length === 0 && data.expiry.expired + data.expiry.soon === 0 ? (
                <Row>
                  <IconBlob name="check-decagram" color={colors.success} soft={colors.successSoft} size={40} />
                  <Text variant="body" tone="soft" style={{ flex: 1 }}>
                    {t('All products are well stocked.')}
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
                          {t('Reorder at {qty} {unit}', { qty: formatQty(p.reorderLevel), unit: p.unit })}
                        </Text>
                      </View>
                      <Badge
                        label={p.stockQty <= 0 ? t('Out') : t('{qty} left', { qty: formatQty(p.stockQty) })}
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
              <SectionTitle title={t('Top sellers today')} />
              <Clay rounded="xl" style={{ gap: space.sm }}>
                {data.top.map((item, i) => {
                  const max = data.top[0].revenue || 1;
                  return (
                    <View key={`${item.productId}-${item.name}`} style={{ gap: 4 }}>
                      <Row>
                        <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
                          {i + 1}. {item.name}
                        </Text>
                        <Text variant="label" tone="muted">
                          {t('{qty} sold', { qty: formatQty(item.qty) })}
                        </Text>
                        <Text variant="label">{formatMoney(item.revenue, money, { compact: true })}</Text>
                      </Row>
                      <View style={styles.meterTrack}>
                        <View style={[styles.meterFill, { width: `${Math.max(4, (item.revenue / max) * 100)}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </Clay>
            </>
          ) : null}

          <SectionTitle title={t('Recent sales')} action={data?.recent.length ? t('All sales') : undefined} onAction={() => router.navigate('/sales')} />
          {data && data.recent.length === 0 ? (
            <Clay rounded="xl">
              <EmptyState icon="receipt-text-outline" title={t('No sales yet')} message={t('Your first sale will show up here.')} />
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
                          {[formatTime(sale.createdAt, locale), sale.partyName, t(PAYMENT_LABELS[sale.paymentMethod]), tn('{count} item', '{count} items', sale.itemCount, { count: formatQty(sale.itemCount) })]
                            .filter(Boolean)
                            .join(' · ')}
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
      <BusinessTypeSheet visible={typeOpen} onClose={() => setTypeOpen(false)} />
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
  drawer: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  balance: { padding: space.md, gap: 2 },
  meterTrack: { height: 8, borderRadius: 4, backgroundColor: colors.sunken, overflow: 'hidden' },
  meterFill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
