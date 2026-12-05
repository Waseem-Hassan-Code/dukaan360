import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { colors, enterItem, radius, space } from '@/theme';
import { Chip, ChipRow, Clay, ClayButton, Divider, EmptyState, Header, IconBlob, IconButton, PressableScale, Row, ScrollScreen, Text, useToast } from '@/components/ui';
import { PeriodPicker, usePeriod } from '@/components/reports/PeriodPicker';
import { SeriesChart } from '@/components/reports/SeriesChart';
import { useQuery } from '@/db/hooks';
import { buildReport, type ProfitLine } from '@/db/reports';
import { useSettings } from '@/state/settings';
import { formatMoney, formatPercent, formatQty } from '@/lib/money';
import { PAYMENT_LABELS } from '@/lib/receiptHtml';
import { reportHtml } from '@/lib/reportHtml';
import { csvMoney, toCsv } from '@/lib/csv';
import { shareTextFile, stampedName } from '@/lib/files';
import { Guard } from '@/components/staff/Guard';

type Tab = 'summary' | 'products' | 'categories' | 'customers' | 'staff' | 'tax';
type Sort = 'profit' | 'revenue' | 'qty';

/** Sales, profit, expenses and money by method for any period. */
function ReportsInner() {
  const { money, business, settings, locale } = useSettings();
  const toast = useToast();
  const state = usePeriod('month');
  const { period } = state;
  const [tab, setTab] = useState<Tab>('summary');
  const [sort, setSort] = useState<Sort>('profit');
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null);

  const { data: r } = useQuery(
    (db) => buildReport(db, period.from.toISOString(), period.to.toISOString(), locale),
    [period.from.getTime(), period.to.getTime(), locale],
    ['sales', 'returns', 'expenses', 'purchases', 'payments', 'parties', 'shifts'],
  );
  const fmt = (v: number) => formatMoney(v, money);
  const compact = (v: number) => formatMoney(v, money, { compact: true });

  const products = useMemo(() => {
    const list = [...(r?.products ?? [])];
    if (sort === 'revenue') list.sort((a, b) => b.revenue - a.revenue);
    if (sort === 'qty') list.sort((a, b) => b.qty - a.qty);
    return list;
  }, [r, sort]);

  const sharePdf = async () => {
    if (!r) return;
    setBusy('pdf');
    try {
      const html = reportHtml(r, { title: 'Business report', period: period.label, biz: business, money, taxLabel: settings.taxLabel || 'Tax', locale });
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Business report' });
    } catch {
      toast.show('Could not create the PDF', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const shareProductsCsv = async () => {
    if (!r) return;
    setBusy('csv');
    try {
      const csv = toCsv(
        ['Product', 'Category', 'Qty sold', 'Unit', 'Sales (before tax)', 'Cost', 'Profit', 'Margin %'],
        r.products.map((p) => [
          p.name,
          p.categoryName,
          p.qty,
          p.unit,
          csvMoney(p.revenue, money.decimals),
          csvMoney(p.cost, money.decimals),
          csvMoney(p.profit, money.decimals),
          p.revenue > 0 ? Math.round((p.profit / p.revenue) * 1000) / 10 : '',
        ]),
      );
      await shareTextFile(stampedName('profit-by-product', 'csv'), csv, 'text/csv', 'public.comma-separated-values-text');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Could not export', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const empty = r && r.bills === 0 && r.expenses === 0 && r.returns === 0 && r.purchases === 0;

  return (
    <ScrollScreen tabBar={false}>
      <Header
        title="Reports"
        subtitle={period.label}
        back
        right={<IconButton icon="file-pdf-box" accessibilityLabel="Share report as PDF" onPress={sharePdf} disabled={!r || busy != null} />}
      />
      <PeriodPicker state={state} bleed />

      {r ? (
        <Animated.View entering={enterItem(0)} style={styles.kpis}>
          <Kpi label="Net sales" value={compact(r.netSales)} sub={`${r.bills} bills · avg ${compact(r.avgBill)}`} icon="cash-register" color={colors.primary} soft={colors.primarySoft} />
          <Kpi label="Gross profit" value={compact(r.grossProfit)} sub={`${r.margin}% margin`} icon="trending-up" color={colors.success} soft={colors.successSoft} />
          <Kpi label="Expenses" value={compact(r.expenses)} sub={`${r.expenseLines.reduce((a, e) => a + e.count, 0)} entries`} icon="wallet-outline" color={colors.warning} soft={colors.warningSoft} onPress={() => router.push('/expenses')} />
          <Kpi
            label="Net profit"
            value={compact(r.netProfit)}
            sub={r.netProfit < 0 ? 'Loss' : 'After expenses'}
            icon={r.netProfit < 0 ? 'trending-down' : 'scale-balance'}
            color={r.netProfit < 0 ? colors.danger : colors.teal}
            soft={r.netProfit < 0 ? colors.dangerSoft : colors.tealSoft}
          />
        </Animated.View>
      ) : null}

      {empty ? (
        <Clay rounded="xl">
          <EmptyState icon="chart-box-outline" title="Nothing in this period" message="Pick another period, or make a sale to see it here." />
        </Clay>
      ) : null}

      {r && !empty && r.series.length > 1 ? (
        <Animated.View entering={enterItem(1)}>
          <Clay rounded="xl">
            <SeriesChart series={r.series} money={money} unit={r.seriesUnit} />
          </Clay>
        </Animated.View>
      ) : null}

      {r && !empty ? (
        <>
          <ChipRow style={{ marginHorizontal: -space.lg }}>
            <Chip label="Summary" selected={tab === 'summary'} onPress={() => setTab('summary')} />
            <Chip label="Products" selected={tab === 'products'} onPress={() => setTab('products')} />
            <Chip label="Categories" selected={tab === 'categories'} onPress={() => setTab('categories')} />
            <Chip label="Customers" selected={tab === 'customers'} onPress={() => setTab('customers')} />
            {r.staff.length ? <Chip label="Staff" selected={tab === 'staff'} onPress={() => setTab('staff')} /> : null}
            <Chip label={settings.taxLabel || 'Tax'} selected={tab === 'tax'} onPress={() => setTab('tax')} />
          </ChipRow>

          {tab === 'summary' ? (
            <>
              <Clay rounded="xl" style={styles.card}>
                <Text variant="subheading">Profit</Text>
                <Line label="Sales (bills)" value={fmt(r.sales)} />
                {r.returns ? <Line label={`Returns (${r.returnCount})`} value={`−${fmt(r.returns)}`} /> : null}
                <Line label="Net sales" value={fmt(r.netSales)} strong />
                <Line label={`${settings.taxLabel || 'Tax'} collected`} value={`−${fmt(r.tax)}`} />
                <Line label="Cost of goods sold" value={`−${fmt(r.cost)}`} />
                <Line label="Gross profit" value={fmt(r.grossProfit)} strong tone={r.grossProfit < 0 ? 'danger' : 'success'} />
                <Line label="Expenses" value={`−${fmt(r.expenses)}`} />
                <Divider />
                <Line label="Net profit" value={fmt(r.netProfit)} strong big tone={r.netProfit < 0 ? 'danger' : 'success'} />
              </Clay>

              <Clay rounded="xl" style={styles.card}>
                <Text variant="subheading">Money in and out</Text>
                {r.methods.length === 0 ? (
                  <Text variant="caption" tone="muted">
                    No payments in this period.
                  </Text>
                ) : (
                  <>
                    <Row>
                      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                        Method
                      </Text>
                      <Text variant="caption" tone="muted" style={styles.num}>
                        In
                      </Text>
                      <Text variant="caption" tone="muted" style={styles.num}>
                        Out
                      </Text>
                    </Row>
                    {r.methods.map((m) => (
                      <Row key={m.method}>
                        <Text variant="body" style={{ flex: 1 }}>
                          {PAYMENT_LABELS[m.method]}
                        </Text>
                        <Text variant="label" color={colors.success} style={styles.num}>
                          {compact(m.in)}
                        </Text>
                        <Text variant="label" color={m.out ? colors.danger : colors.muted} style={styles.num}>
                          {compact(m.out)}
                        </Text>
                      </Row>
                    ))}
                    <Divider />
                    <Line label="Net money in" value={fmt(r.moneyIn - r.moneyOut)} strong tone={r.moneyIn - r.moneyOut < 0 ? 'danger' : undefined} />
                  </>
                )}
                <Text variant="caption" tone="muted">
                  Includes payments on accounts and to suppliers. Cash put into or taken from the drawer is not counted.
                </Text>
              </Clay>

              <Clay rounded="xl" style={styles.card}>
                <Text variant="subheading">More</Text>
                <Line label="Retail sales" value={fmt(r.retailSales)} />
                <Line label="Wholesale sales" value={fmt(r.wholesaleSales)} />
                <Line label="Discounts given" value={fmt(r.discounts)} />
                <Line label="Sold on credit (unpaid)" value={fmt(r.soldOnCredit)} />
                <Line label={`Purchases (${r.purchaseCount})`} value={fmt(r.purchases)} />
                <Line label="Items sold" value={formatQty(r.items)} />
              </Clay>

              {r.expenseLines.length ? (
                <Clay rounded="xl" style={styles.card}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text variant="subheading">Expenses</Text>
                    <ClayButton label="Open" variant="ghost" size="sm" onPress={() => router.push('/expenses')} />
                  </Row>
                  {r.expenseLines.map((e) => (
                    <Meter key={e.category} label={e.category} value={e.amount} max={r.expenseLines[0].amount} money={fmt(e.amount)} color={colors.warning} />
                  ))}
                </Clay>
              ) : null}
            </>
          ) : null}

          {tab === 'products' ? (
            <Clay rounded="xl" style={styles.card}>
              <Row style={{ flexWrap: 'wrap' }} gap={6}>
                <Chip label="By profit" selected={sort === 'profit'} onPress={() => setSort('profit')} />
                <Chip label="By sales" selected={sort === 'revenue'} onPress={() => setSort('revenue')} />
                <Chip label="By quantity" selected={sort === 'qty'} onPress={() => setSort('qty')} />
              </Row>
              {products.length === 0 ? (
                <Text variant="caption" tone="muted">
                  No products sold in this period.
                </Text>
              ) : (
                products.slice(0, 100).map((p, i) => <ProductRow key={p.key} p={p} first={i === 0} fmt={compact} />)
              )}
              <Text variant="caption" tone="muted">
                Sales and profit are before {settings.taxLabel || 'tax'}, after returns. Profit uses the cost at the time of each sale.
              </Text>
            </Clay>
          ) : null}

          {tab === 'categories' ? (
            <Clay rounded="xl" style={styles.card}>
              {r.categories.map((c) => (
                <View key={String(c.categoryId)} style={{ gap: 2 }}>
                  <Meter label={c.name} value={c.revenue} max={r.categories[0]?.revenue ?? 1} money={compact(c.revenue)} color={colors.primary} />
                  <Text variant="caption" tone="muted">
                    Profit {compact(c.profit)}
                    {c.revenue > 0 ? ` · ${Math.round((c.profit / c.revenue) * 100)}% margin` : ''}
                  </Text>
                </View>
              ))}
              {r.categories.length === 0 ? (
                <Text variant="caption" tone="muted">
                  No sales in this period.
                </Text>
              ) : null}
            </Clay>
          ) : null}

          {tab === 'customers' ? (
            <Clay rounded="xl" style={styles.card}>
              {r.customers.map((c) => (
                <Meter
                  key={String(c.partyId)}
                  label={`${c.name} · ${c.bills} bill${c.bills === 1 ? '' : 's'}`}
                  value={c.total}
                  max={r.customers[0]?.total ?? 1}
                  money={compact(c.total)}
                  color={colors.teal}
                  onPress={c.partyId != null ? () => router.push({ pathname: '/party/[id]', params: { id: String(c.partyId) } }) : undefined}
                />
              ))}
              <Text variant="caption" tone="muted">
                Bill totals before returns.
              </Text>
            </Clay>
          ) : null}

          {tab === 'staff' ? (
            <Clay rounded="xl" style={styles.card}>
              {r.staff.map((x) => (
                <View key={String(x.staffId)} style={{ gap: 2 }}>
                  <Meter label={`${x.name} · ${x.bills} bill${x.bills === 1 ? '' : 's'}`} value={x.total} max={r.staff[0]?.total ?? 1} money={compact(x.total)} color={colors.plum} />
                  {x.returns ? (
                    <Text variant="caption" tone="muted">
                      Returns taken: {compact(x.returns)}
                    </Text>
                  ) : null}
                </View>
              ))}
              <Text variant="caption" tone="muted">
                Bill totals by who was signed in when the sale was made.
              </Text>
            </Clay>
          ) : null}

          {tab === 'tax' ? (
            <Clay rounded="xl" style={styles.card}>
              <Row>
                <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                  Rate
                </Text>
                <Text variant="caption" tone="muted" style={styles.num}>
                  Taxable
                </Text>
                <Text variant="caption" tone="muted" style={styles.num}>
                  {settings.taxLabel || 'Tax'}
                </Text>
              </Row>
              {r.taxes.map((t) => (
                <Row key={t.rate}>
                  <Text variant="body" style={{ flex: 1 }}>
                    {formatPercent(t.rate)}
                  </Text>
                  <Text variant="label" style={styles.num}>
                    {compact(t.taxable)}
                  </Text>
                  <Text variant="label" style={styles.num}>
                    {compact(t.tax)}
                  </Text>
                </Row>
              ))}
              <Divider />
              <Line label={`${settings.taxLabel || 'Tax'} after returns`} value={fmt(r.tax)} strong />
            </Clay>
          ) : null}

          <Row>
            <ClayButton label="Share PDF" icon="file-pdf-box" variant="neutral" onPress={sharePdf} loading={busy === 'pdf'} style={{ flex: 1 }} full />
            <ClayButton label="Products CSV" icon="file-delimited-outline" variant="neutral" onPress={shareProductsCsv} loading={busy === 'csv'} style={{ flex: 1 }} full />
          </Row>
          <ClayButton label="All exports and backup" icon="database-export-outline" variant="ghost" onPress={() => router.push('/export')} />
        </>
      ) : null}
    </ScrollScreen>
  );
}

function Kpi({
  label,
  value,
  sub,
  icon,
  color,
  soft,
  onPress,
}: {
  label: string;
  value: string;
  sub: string;
  icon: 'cash-register' | 'trending-up' | 'trending-down' | 'wallet-outline' | 'scale-balance';
  color: string;
  soft: string;
  onPress?: () => void;
}) {
  const card = (
    <Clay rounded="lg" style={styles.kpi}>
      <IconBlob name={icon} color={color} soft={soft} size={34} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="heading" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {sub}
      </Text>
    </Clay>
  );
  return onPress ? (
    <PressableScale onPress={onPress} pressedScale={0.97} style={styles.kpiWrap} accessibilityLabel={`${label} ${value}, ${sub}`}>
      {card}
    </PressableScale>
  ) : (
    <View style={styles.kpiWrap}>{card}</View>
  );
}

function Line({ label, value, strong, big, tone }: { label: string; value: string; strong?: boolean; big?: boolean; tone?: 'danger' | 'success' }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? undefined : 'soft'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant={big ? 'heading' : strong ? 'amount' : 'label'} tone={tone}>
        {value}
      </Text>
    </Row>
  );
}

function Meter({ label, value, max, money, color, onPress }: { label: string; value: number; max: number; money: string; color: string; onPress?: () => void }) {
  const body = (
    <View style={{ gap: 4 }}>
      <Row>
        <Text variant="label" style={{ flex: 1 }} numberOfLines={1}>
          {label}
        </Text>
        <Text variant="label">{money}</Text>
      </Row>
      <View style={styles.track}>
        <View style={[styles.fill, { backgroundColor: color, width: `${Math.max(3, max > 0 ? (Math.max(0, value) / max) * 100 : 0)}%` }]} />
      </View>
    </View>
  );
  return onPress ? (
    <PressableScale onPress={onPress} pressedScale={0.98} accessibilityLabel={label}>
      {body}
    </PressableScale>
  ) : (
    body
  );
}

function ProductRow({ p, first, fmt }: { p: ProfitLine; first: boolean; fmt: (v: number) => string }) {
  const margin = p.revenue > 0 ? Math.round((p.profit / p.revenue) * 100) : null;
  return (
    <View>
      {!first ? <Divider /> : null}
      <PressableScale
        pressedScale={0.98}
        style={{ paddingVertical: 4 }}
        disabled={p.productId == null}
        onPress={() => router.push({ pathname: '/product/[id]', params: { id: String(p.productId) } })}
        accessibilityLabel={`${p.name}, profit ${fmt(p.profit)}`}
      >
        <Row>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {p.name}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {formatQty(p.qty)} {p.unit} · sales {fmt(p.revenue)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text variant="bodyStrong" color={p.profit < 0 ? colors.danger : colors.success}>
              {fmt(p.profit)}
            </Text>
            {margin != null ? (
              <Text variant="caption" tone={margin < 5 ? 'warning' : 'muted'}>
                {margin}% margin
              </Text>
            ) : null}
          </View>
        </Row>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kpiWrap: { flexGrow: 1, flexBasis: '46%' },
  kpi: { gap: 2, padding: space.md },
  card: { gap: space.sm },
  num: { width: 92, textAlign: 'right' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.sunken, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
});

export default function Reports() {
  return (
    <Guard perm="reports" title="Reports">
      <ReportsInner />
    </Guard>
  );
}
