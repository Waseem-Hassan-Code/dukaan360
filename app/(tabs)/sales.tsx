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
  PressableScale,
  Row,
  TAB_BAR_SPACE,
  Text,
} from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { listSales } from '@/db/sales';
import { periodSummary } from '@/db/stats';
import type { Sale } from '@/db/types';
import { useSettings } from '@/state/settings';
import { dayKey, formatTime, rangeBounds, relativeDayLabel, type RangeKey } from '@/lib/dates';
import { formatMoney, formatQty } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';

const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'all', label: 'All' },
];

export default function Sales() {
  const insets = useSafeAreaInsets();
  const { money, locale } = useSettings();
  const [range, setRange] = useState<RangeKey>('today');
  const [search, setSearch] = useState('');
  const bounds = rangeBounds(range);

  const { data } = useQuery(
    async (db) => {
      const [sales, summary] = await Promise.all([
        listSales(db, { from: bounds.from, to: bounds.to, search, limit: 500 }),
        periodSummary(db, bounds.from ?? '0000', bounds.to ?? undefined),
      ]);
      return { sales, summary };
    },
    [bounds.from, bounds.to, search],
    ['sales'],
  );

  const sections = useMemo(() => {
    const map = new Map<string, Sale[]>();
    for (const s of data?.sales ?? []) {
      const k = dayKey(new Date(s.createdAt));
      const list = map.get(k) ?? [];
      list.push(s);
      map.set(k, list);
    }
    return [...map.entries()].map(([key, items]) => ({
      key,
      title: relativeDayLabel(key, locale),
      total: items.reduce((a, s) => a + s.total, 0),
      data: items,
    }));
  }, [data?.sales, locale]);

  const s = data?.summary;
  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header title="Sales" subtitle="Receipts and daily totals" />
        <Field value={search} onChangeText={setSearch} placeholder="Receipt number or customer" icon="magnify" autoCorrect={false} />
      </View>
      <ChipRow>
        {RANGES.map((r) => (
          <Chip key={r.value} label={r.label} selected={range === r.value} onPress={() => setRange(r.value)} />
        ))}
      </ChipRow>
      <View style={{ paddingHorizontal: space.lg }}>
        <Clay rounded="xl" style={styles.summary}>
          {[
            { label: 'Revenue', value: s?.revenue ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
            { label: 'Sales', value: s?.salesCount ?? 0, f: (v: number) => String(v) },
            { label: 'Profit', value: s?.profit ?? 0, f: (v: number) => formatMoney(v, money, { compact: true }) },
          ].map((x) => (
            <View key={x.label} style={styles.stat}>
              <AnimatedNumber value={x.value} format={x.f} variant="heading" numberOfLines={1} adjustsFontSizeToFit />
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
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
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
              {formatMoney(section.total, money)}
            </Text>
          </Row>
        )}
        renderItem={({ item, index }) => (
          <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
            <PressableScale
              pressedScale={0.98}
              onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: String(item.id) } })}
              accessibilityLabel={`Receipt ${item.number}, ${formatMoney(item.total, money)}`}
            >
              <Row style={styles.row}>
                <IconBlob
                  name={item.kind === 'wholesale' ? 'truck-outline' : 'receipt-text-outline'}
                  color={item.kind === 'wholesale' ? colors.teal : colors.primary}
                  soft={item.kind === 'wholesale' ? colors.tealSoft : colors.primarySoft}
                  size={42}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row gap={6}>
                    <Text variant="bodyStrong">{item.number}</Text>
                    {item.kind === 'wholesale' ? <Badge label="Wholesale" tone="teal" /> : null}
                  </Row>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {formatTime(item.createdAt, locale)} · {PAYMENT_LABELS[item.paymentMethod]} · {formatQty(item.itemCount)} items
                    {item.customerName ? ` · ${item.customerName}` : ''}
                  </Text>
                </View>
                <Text variant="amount">{formatMoney(item.total, { ...money, currency: item.currency })}</Text>
              </Row>
            </PressableScale>
          </Animated.View>
        )}
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon="receipt-text-outline"
              title={search ? 'No matching receipts' : 'No sales in this period'}
              message={search ? 'Check the receipt number.' : 'Completed sales appear here with their receipts.'}
            />
          ) : null
        }
      />
    </View>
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
