import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import { Clay, ClayButton, EmptyState, Header, IconBlob, Page, PressableScale, Row, Text } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/reports/PeriodPicker';
import { ExpenseSheet } from '@/components/expenses/ExpenseSheet';
import { PAYMENT_METHODS } from '@/components/PaymentMethodPicker';
import { useQuery } from '@/db/hooks';
import { expensesByCategory, listExpenses, type Expense } from '@/db/expenses';
import { useSettings } from '@/state/settings';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

/** Running costs: rent, bills, salaries, tea. They reduce net profit in Reports. */
function ExpensesInner() {
  const insets = useSafeAreaInsets();
  const { money, locale } = useSettings();
  const state = usePeriod('month');
  const { period } = state;
  const [category, setCategory] = useState<string | null>(null);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [adding, setAdding] = useState(false);

  const { data } = useQuery(
    async (d) => {
      const from = period.from.toISOString();
      const to = period.to.toISOString();
      const [list, byCat] = await Promise.all([listExpenses(d, { from, to, category }), expensesByCategory(d, from, to)]);
      return { list, byCat, total: byCat.reduce((a, c) => a + c.amount, 0) };
    },
    [period.from.getTime(), period.to.getTime(), category],
    ['expenses'],
  );
  const max = data?.byCat[0]?.amount ?? 1;

  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header title={t('Expenses')} subtitle={period.label} back />
      </View>
      <PeriodPicker state={state} />
      <View style={{ paddingHorizontal: space.lg }}>
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <Row>
            <IconBlob name="wallet-outline" color={colors.warning} soft={colors.warningSoft} size={44} />
            <View style={{ flex: 1 }}>
              <Text variant="caption" tone="muted">
                {t('Spent in this period')}
              </Text>
              <Text variant="title">{formatMoney(data?.total ?? 0, money)}</Text>
            </View>
          </Row>
          {data?.byCat.map((c) => {
            const active = category === c.category;
            return (
              <PressableScale
                key={c.category}
                pressedScale={0.98}
                onPress={() => setCategory(active ? null : c.category)}
                accessibilityLabel={`${c.category}, ${formatMoney(c.amount, money)}${active ? t(', filtered') : ''}`}
              >
                <View style={{ gap: 4, opacity: category && !active ? 0.45 : 1 }}>
                  <Row>
                    <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
                      {c.category} · {c.count}
                    </Text>
                    <Text variant="label">{formatMoney(c.amount, money, { compact: true })}</Text>
                  </Row>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(3, (c.amount / max) * 100)}%` }]} />
                  </View>
                </View>
              </PressableScale>
            );
          })}
          {category ? (
            <Text variant="caption" tone="muted">
              {t('Showing {category} only. Tap it again to show all.', { category })}
            </Text>
          ) : null}
        </Clay>
      </View>
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={data?.list ?? []}
        keyExtractor={(e) => String(e.id)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: insets.bottom + 110 }}
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => {
          const m = PAYMENT_METHODS.find((x) => x.value === item.method);
          return (
            <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg }}>
              <PressableScale pressedScale={0.98} onPress={() => setEditing(item)} accessibilityLabel={`${item.category}, ${formatMoney(item.amount, money)}`}>
                <Row style={styles.row}>
                  <IconBlob name={m?.icon ?? 'cash'} color={colors.warning} soft={colors.warningSoft} size={40} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {item.category}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {[formatDate(item.spentAt, locale), m?.label, item.paidTo, item.note].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text variant="amount">{formatMoney(item.amount, money)}</Text>
                </Row>
              </PressableScale>
            </Animated.View>
          );
        }}
        ListEmptyComponent={
          data ? (
            <EmptyState icon="wallet-outline" title={t('No expenses here')} message={t('Add rent, bills, salaries and other costs to see your real profit.')} />
          ) : null
        }
      />
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={t('Add expense')} icon="plus" size="lg" onPress={() => setAdding(true)} full />
      </View>
      <ExpenseSheet
        visible={adding || editing != null}
        expense={editing}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, boxShadow: shadows.soft },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.sunken, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.warning },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});

export default function Expenses() {
  return (
    <Guard perm="expenses" title={t('Expenses')}>
      <ExpensesInner />
    </Guard>
  );
}
