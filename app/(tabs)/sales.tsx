import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import {
  AnimatedNumber,
  Badge,
  Chip,
  ChipRow,
  Clay,
  EmptyState,
  Field,
  Header,
  IconBlob,
  IconButton,
  Page,
  PressableScale,
  Row,
  Segmented,
  TAB_BAR_SPACE,
  Text,
  type IconName,
} from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { listSales } from '@/db/sales';
import { listPurchases } from '@/db/purchases';
import { listPayments } from '@/db/parties';
import { listReturns } from '@/db/returns';
import { moneyFlow, periodSummary } from '@/db/stats';
import { useSettings } from '@/state/settings';
import { billStatus } from '@/lib/credit';
import { dayKey, formatTime, rangeBounds, relativeDayLabel, type RangeKey } from '@/lib/dates';
import { formatMoney, formatQty } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { t, tn } from '@/i18n';

type Tab = 'sales' | 'purchases' | 'payments' | 'returns';

const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: 'today', label: t('Today') },
  { value: 'yesterday', label: t('Yesterday') },
  { value: '7d', label: t('7 days') },
  { value: '30d', label: t('30 days') },
  { value: 'all', label: t('All') },
];

/** One row in any of the three lists. */
type Item = {
  key: string;
  createdAt: string;
  icon: IconName;
  color: string;
  soft: string;
  title: string;
  badge?: { label: string; tone: 'teal' | 'warning' | 'danger' | 'success' };
  subtitle: string;
  amount: number;
  amountColor?: string;
  onPress: () => void;
};

const EMPTY_TEXT: Record<Tab, string> = {
  sales: t('No sales in this period'),
  purchases: t('No purchases in this period'),
  payments: t('No payments in this period'),
  returns: t('No returns in this period'),
};

export default function Activity() {
  const insets = useSafeAreaInsets();
  const { money, locale } = useSettings();
  const [tab, setTab] = useState<Tab>('sales');
  const [range, setRange] = useState<RangeKey>('today');
  const [search, setSearch] = useState('');
  const bounds = rangeBounds(range);

  const { data } = useQuery(
    async (db) => {
      const from = bounds.from;
      const to = bounds.to;
      const [summary, flow] = await Promise.all([periodSummary(db, from ?? '0000', to ?? undefined), moneyFlow(db, from ?? '0000', to ?? undefined)]);
      let items: Item[] = [];
      if (tab === 'sales') {
        const sales = await listSales(db, { from, to, search, limit: 500 });
        items = sales.map((s) => {
          const status = s.partyId != null ? billStatus(s.total, s.paid) : 'paid';
          return {
            key: `s${s.id}`,
            createdAt: s.createdAt,
            icon: s.kind === 'wholesale' ? 'truck-outline' : 'receipt-text-outline',
            color: s.kind === 'wholesale' ? colors.teal : colors.primary,
            soft: s.kind === 'wholesale' ? colors.tealSoft : colors.primarySoft,
            title: s.number,
            badge:
              status === 'unpaid'
                ? { label: t('On credit'), tone: 'danger' }
                : status === 'partial'
                  ? { label: t('Part paid'), tone: 'warning' }
                  : s.kind === 'wholesale'
                    ? { label: t('Wholesale'), tone: 'teal' }
                    : undefined,
            subtitle: [formatTime(s.createdAt, locale), s.partyName ?? s.customerName, t(PAYMENT_LABELS[s.paymentMethod]), tn('{count} item', '{count} items', s.itemCount, { count: formatQty(s.itemCount) })]
              .filter(Boolean)
              .join(' · '),
            amount: s.total,
            onPress: () => router.push({ pathname: '/receipt/[id]', params: { id: String(s.id) } }),
          };
        });
      } else if (tab === 'purchases') {
        const list = await listPurchases(db, { from, to, search, limit: 500 });
        items = list.map((p) => {
          const status = billStatus(p.total, p.paid);
          return {
            key: `p${p.id}`,
            createdAt: p.createdAt,
            icon: 'truck-delivery-outline',
            color: colors.teal,
            soft: colors.tealSoft,
            title: p.partyName,
            badge: status === 'unpaid' ? { label: t('On credit'), tone: 'danger' } : status === 'partial' ? { label: t('Part paid'), tone: 'warning' } : undefined,
            subtitle: [formatTime(p.createdAt, locale), p.number, p.supplierRef ? t('bill {ref}', { ref: p.supplierRef }) : null, tn('{count} item', '{count} items', p.itemCount, { count: formatQty(p.itemCount) })]
              .filter(Boolean)
              .join(' · '),
            amount: p.total,
            onPress: () => router.push({ pathname: '/purchase/[id]', params: { id: String(p.id) } }),
          };
        });
      } else if (tab === 'returns') {
        const list = await listReturns(db, { from, to, search, limit: 500 });
        items = list.map((r) => ({
          key: `r${r.id}`,
          createdAt: r.createdAt,
          icon: r.side === 'sale' ? 'keyboard-return' : 'truck-fast-outline',
          color: colors.plum,
          soft: colors.plumSoft,
          title: r.partyName ?? (r.side === 'sale' ? t('Walk-in customer') : t('Supplier')),
          badge: r.side === 'purchase' ? { label: t('To supplier'), tone: 'teal' } : undefined,
          subtitle: [formatTime(r.createdAt, locale), r.number, r.saleNumber ?? r.purchaseNumber, r.reason].filter(Boolean).join(' · '),
          amount: r.total,
          amountColor: colors.plum,
          onPress: () => router.push({ pathname: '/return/[id]', params: { id: String(r.id) } }),
        }));
      } else {
        const list = await listPayments(db, { from, to, limit: 500 });
        const q = search.trim().toLowerCase();
        items = list
          .filter((p) => !q || p.partyName.toLowerCase().includes(q) || (p.refNumber ?? '').toLowerCase().includes(q))
          .map((p) => ({
            key: `m${p.id}`,
            createdAt: p.createdAt,
            icon: p.direction === 'in' ? 'arrow-bottom-left' : 'arrow-top-right',
            color: p.direction === 'in' ? colors.success : colors.danger,
            soft: p.direction === 'in' ? colors.successSoft : colors.dangerSoft,
            title: p.partyName,
            subtitle: [
              formatTime(p.createdAt, locale),
              p.direction === 'in' ? t('Received') : t('Paid'),
              p.method ? t(PAYMENT_LABELS[p.method]) : null,
              p.refNumber ? `with ${p.refNumber}` : null,
              p.note,
            ]
              .filter(Boolean)
              .join(' · '),
            amount: p.amount,
            amountColor: p.direction === 'in' ? colors.success : colors.danger,
            onPress: () => router.push({ pathname: '/party/[id]', params: { id: String(p.partyId) } }),
          }));
      }
      return { summary, flow, items };
    },
    [tab, bounds.from, bounds.to, search],
    ['sales', 'purchases', 'payments', 'parties', 'returns'],
  );

  const sections = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of data?.items ?? []) {
      const k = dayKey(new Date(it.createdAt));
      const list = map.get(k) ?? [];
      list.push(it);
      map.set(k, list);
    }
    return [...map.entries()].map(([key, items]) => ({
      key,
      title: relativeDayLabel(key, locale),
      total: items.reduce((a, s) => a + s.amount, 0),
      data: items,
    }));
  }, [data?.items, locale]);

  const s = data?.summary;
  const f = data?.flow;
  const compact = (v: number) => formatMoney(v, money, { compact: true });
  const stats =
    tab === 'returns'
      ? [
          { label: t('From customers'), value: (data?.items ?? []).filter((x) => x.icon === 'keyboard-return').reduce((a, x) => a + x.amount, 0), f: compact, color: colors.plum },
          { label: t('To suppliers'), value: (data?.items ?? []).filter((x) => x.icon !== 'keyboard-return').reduce((a, x) => a + x.amount, 0), f: compact, color: colors.teal },
          { label: t('Returns'), value: data?.items.length ?? 0, f: (v: number) => String(v), color: undefined },
        ]
      : tab === 'payments'
      ? [
          { label: t('Money in'), value: f?.received ?? 0, f: compact, color: colors.success },
          { label: t('Money out'), value: f?.paidOut ?? 0, f: compact, color: colors.danger },
          { label: t('Net'), value: (f?.received ?? 0) - (f?.paidOut ?? 0), f: compact, color: undefined },
        ]
      : tab === 'purchases'
        ? [
            { label: t('Purchases'), value: (data?.items ?? []).reduce((a, x) => a + x.amount, 0), f: compact, color: undefined },
            { label: t('Bills'), value: data?.items.length ?? 0, f: (v: number) => String(v), color: undefined },
            { label: t('Paid out'), value: f?.paidOut ?? 0, f: compact, color: colors.danger },
          ]
        : [
            { label: t('Revenue'), value: s?.revenue ?? 0, f: compact, color: undefined },
            { label: t('On credit'), value: f?.soldOnCredit ?? 0, f: compact, color: colors.danger },
            { label: t('Profit'), value: s?.profit ?? 0, f: compact, color: colors.success },
          ];

  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header
          title={t('Activity')}
          subtitle={t('Sales, purchases and payments')}
          right={
            <IconButton
              icon="truck-delivery-outline"
              tint={colors.teal}
              accessibilityLabel={t('New purchase')}
              onPress={() => router.push('/purchase/new')}
            />
          }
        />
        <Segmented<Tab>
          options={[
            { value: 'sales', label: t('Sales'), icon: 'receipt-text-outline' },
            { value: 'purchases', label: t('Purchases'), icon: 'truck-delivery-outline' },
            { value: 'payments', label: t('Payments'), icon: 'swap-horizontal' },
            { value: 'returns', label: t('Returns'), icon: 'keyboard-return' },
          ]}
          value={tab}
          onChange={setTab}
          color={tab === 'sales' ? colors.primary : tab === 'purchases' ? colors.teal : tab === 'returns' ? colors.plum : colors.success}
        />
        <Field
          value={search}
          onChangeText={setSearch}
          placeholder={
            tab === 'sales'
              ? t('Receipt number or customer')
              : tab === 'purchases'
                ? t('Supplier, number or bill no.')
                : tab === 'returns'
                  ? t('Return or bill number, account')
                  : t('Account name')
          }
          icon="magnify"
          autoCorrect={false}
        />
      </View>
      <ChipRow>
        {RANGES.map((r) => (
          <Chip key={r.value} label={r.label} selected={range === r.value} onPress={() => setRange(r.value)} />
        ))}
      </ChipRow>
      <View style={{ paddingHorizontal: space.lg }}>
        <Clay rounded="xl" style={styles.summary}>
          {stats.map((x) => (
            <View key={x.label} style={styles.stat}>
              <AnimatedNumber value={x.value} format={x.f} variant="heading" color={x.color} numberOfLines={1} adjustsFontSizeToFit />
              <Text variant="caption" tone="muted">
                {x.label}
              </Text>
            </View>
          ))}
        </Clay>
      </View>
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={header}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE + insets.bottom }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        renderSectionHeader={({ section }) => (
          <Row style={styles.sectionHeader}>
            <Text variant="subheading" style={{ flex: 1 }}>
              {section.title}
            </Text>
            <Text variant="label" tone="muted">
              {tab === 'payments'
                ? tn('{count} payment', '{count} payments', section.data.length)
                : formatMoney(section.total, money)}
            </Text>
          </Row>
        )}
        renderItem={({ item, index }) => (
          <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
            <PressableScale pressedScale={0.98} onPress={item.onPress} accessibilityLabel={`${item.title}, ${formatMoney(item.amount, money)}`}>
              <Row style={styles.row}>
                <IconBlob name={item.icon} color={item.color} soft={item.soft} size={42} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row gap={6}>
                    <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {item.title}
                    </Text>
                    {item.badge ? <Badge label={item.badge.label} tone={item.badge.tone} /> : null}
                  </Row>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                </View>
                <Text variant="amount" color={item.amountColor}>
                  {formatMoney(item.amount, money)}
                </Text>
              </Row>
            </PressableScale>
          </Animated.View>
        )}
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon={
                tab === 'sales' ? 'receipt-text-outline' : tab === 'purchases' ? 'truck-delivery-outline' : tab === 'returns' ? 'keyboard-return' : 'swap-horizontal'
              }
              title={search ? t('Nothing matches') : EMPTY_TEXT[tab]}
              message={
                tab === 'purchases'
                  ? t('Record stock you receive from suppliers, paid or on credit.')
                  : tab === 'returns'
                    ? t('Open a receipt or purchase and tap Return, or start one from Home.')
                    : tab === 'payments'
                    ? t('Money received from customers and paid to suppliers shows here.')
                    : t('Completed sales appear here with their receipts.')
              }
              action={tab === 'purchases' && !search ? t('New purchase') : undefined}
              onAction={() => router.push('/purchase/new')}
            />
          ) : null
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', gap: space.sm, padding: space.md },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  sectionHeader: { paddingHorizontal: space.lg + 4, paddingTop: space.lg, paddingBottom: space.sm },
  row: {
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
});
