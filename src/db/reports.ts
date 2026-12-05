import type { Db } from './types';
import { flowsByMethod, methodTotals, type MethodFlow } from './cashflow';
import { expensesByCategory, type ExpenseByCategory } from './expenses';
import { addDays, dayKey } from '../lib/dates';
import { roundQty, type Money } from '../lib/money';

export type ProfitLine = {
  key: string;
  productId: number | null;
  name: string;
  unit: string;
  categoryId: number | null;
  categoryName: string | null;
  /** Base units sold, after returns. */
  qty: number;
  /** Sales before tax, after returns. */
  revenue: Money;
  cost: Money;
  profit: Money;
};

export type CategoryLine = { categoryId: number | null; name: string; revenue: Money; cost: Money; profit: Money; qty: number };
export type CustomerLine = { partyId: number | null; name: string; bills: number; total: Money };
export type TaxLine = { rate: number; taxable: Money; tax: Money };
export type StaffLine = { staffId: number | null; name: string; bills: number; total: Money; returns: Money };
export type SeriesPoint = { key: string; label: string; revenue: Money; profit: Money };

export type Report = {
  from: string;
  to: string;
  bills: number;
  items: number;
  /** Sum of bill totals (incl. tax, after discounts). */
  sales: Money;
  discounts: Money;
  returns: Money;
  returnCount: number;
  /** Sales − returns. */
  netSales: Money;
  /** Tax collected, after returns. */
  tax: Money;
  /** Cost of the goods sold, after returns. */
  cost: Money;
  /** Net sales without tax − cost. */
  grossProfit: Money;
  expenses: Money;
  netProfit: Money;
  /** Gross profit as % of net sales before tax. */
  margin: number;
  avgBill: Money;
  retailSales: Money;
  wholesaleSales: Money;
  soldOnCredit: Money;
  purchases: Money;
  purchaseCount: number;
  methods: MethodFlow[];
  moneyIn: Money;
  moneyOut: Money;
  expenseLines: ExpenseByCategory[];
  products: ProfitLine[];
  categories: CategoryLine[];
  customers: CustomerLine[];
  taxes: TaxLine[];
  /** Sales per staff member (empty when no sale has a staff member). */
  staff: StaffLine[];
  series: SeriesPoint[];
  seriesUnit: 'day' | 'month';
};

/**
 * Everything the Reports screen shows for one period (ISO bounds, end
 * exclusive). Returns are netted off in the period they happen.
 */
export async function buildReport(db: Db, from: string, to: string, locale?: string): Promise<Report> {
  const s = await db.getFirstAsync<{
    n: number;
    items: number;
    total: number;
    discount: number;
    tax: number;
    cost: number;
    retail: number;
    ws: number;
    credit: number;
  }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(item_count), 0) AS items, COALESCE(SUM(total), 0) AS total,
            COALESCE(SUM(discount), 0) AS discount, COALESCE(SUM(tax), 0) AS tax, COALESCE(SUM(cost), 0) AS cost,
            COALESCE(SUM(CASE WHEN kind = 'retail' THEN total ELSE 0 END), 0) AS retail,
            COALESCE(SUM(CASE WHEN kind = 'wholesale' THEN total ELSE 0 END), 0) AS ws,
            COALESCE(SUM(CASE WHEN party_id IS NOT NULL THEN MAX(total - paid, 0) ELSE 0 END), 0) AS credit
       FROM sales WHERE status = 'completed' AND created_at >= ? AND created_at < ?`,
    [from, to],
  );
  const r = await db.getFirstAsync<{ n: number; total: number; tax: number; cost: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(tax), 0) AS tax, COALESCE(SUM(cost), 0) AS cost
       FROM returns WHERE side = 'sale' AND created_at >= ? AND created_at < ?`,
    [from, to],
  );
  const p = await db.getFirstAsync<{ n: number; total: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM purchases WHERE created_at >= ? AND created_at < ?`,
    [from, to],
  );
  const expenseLines = await expensesByCategory(db, from, to);
  const expenses = expenseLines.reduce((a, e) => a + e.amount, 0);

  const bills = s?.n ?? 0;
  const sales = s?.total ?? 0;
  const returns = r?.total ?? 0;
  const netSales = sales - returns;
  const tax = (s?.tax ?? 0) - (r?.tax ?? 0);
  const cost = (s?.cost ?? 0) - (r?.cost ?? 0);
  const netExTax = netSales - tax;
  const grossProfit = netExTax - cost;

  const flows = await flowsByMethod(db, from, to);
  const methods = methodTotals(flows);

  const products = await profitByProduct(db, from, to);
  const categories = byCategory(products);

  const custRows = await db.getAllAsync<{ party_id: number | null; name: string | null; bills: number; total: number }>(
    `SELECT s.party_id, COALESCE(p.name, s.customer_name) AS name, COUNT(*) AS bills, SUM(s.total) AS total
       FROM sales s LEFT JOIN parties p ON p.id = s.party_id
      WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at < ?
      GROUP BY s.party_id ORDER BY total DESC LIMIT 50`,
    [from, to],
  );
  const customers = custRows.map((c) => ({
    partyId: c.party_id,
    name: c.party_id == null ? 'Walk-in customers' : (c.name ?? 'Account'),
    bills: c.bills,
    total: c.total,
  }));

  const taxRows = await db.getAllAsync<{ rate: number; taxable: number; tax: number }>(
    `SELECT i.tax_rate AS rate, SUM(i.total - i.tax) AS taxable, SUM(i.tax) AS tax
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at < ?
      GROUP BY i.tax_rate ORDER BY i.tax_rate`,
    [from, to],
  );

  const { series, unit } = await salesSeries(db, from, to, locale);

  const staffRows = await db.getAllAsync<{ staff_id: number | null; name: string | null; bills: number; total: number }>(
    `SELECT s.staff_id, st.name, COUNT(*) AS bills, SUM(s.total) AS total
       FROM sales s LEFT JOIN staff st ON st.id = s.staff_id
      WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at < ?
      GROUP BY s.staff_id ORDER BY total DESC`,
    [from, to],
  );
  const staffReturns = await db.getAllAsync<{ staff_id: number | null; total: number }>(
    `SELECT staff_id, SUM(total) AS total FROM returns WHERE side = 'sale' AND created_at >= ? AND created_at < ? GROUP BY staff_id`,
    [from, to],
  );
  const staff: StaffLine[] = staffRows.some((r) => r.staff_id != null)
    ? staffRows.map((r) => ({
        staffId: r.staff_id,
        name: r.name ?? 'Before staff sign-in',
        bills: r.bills,
        total: r.total,
        returns: staffReturns.find((x) => x.staff_id === r.staff_id)?.total ?? 0,
      }))
    : [];

  return {
    from,
    to,
    bills,
    items: roundQty(s?.items ?? 0),
    sales,
    discounts: s?.discount ?? 0,
    returns,
    returnCount: r?.n ?? 0,
    netSales,
    tax,
    cost,
    grossProfit,
    expenses,
    netProfit: grossProfit - expenses,
    margin: netExTax > 0 ? Math.round((grossProfit / netExTax) * 1000) / 10 : 0,
    avgBill: bills > 0 ? Math.round(sales / bills) : 0,
    retailSales: s?.retail ?? 0,
    wholesaleSales: s?.ws ?? 0,
    soldOnCredit: s?.credit ?? 0,
    purchases: p?.total ?? 0,
    purchaseCount: p?.n ?? 0,
    methods,
    moneyIn: methods.reduce((a, m) => a + m.in, 0),
    moneyOut: methods.reduce((a, m) => a + m.out, 0),
    expenseLines,
    products,
    categories,
    customers,
    taxes: taxRows.map((t) => ({ rate: t.rate, taxable: t.taxable, tax: t.tax })),
    staff,
    series,
    seriesUnit: unit,
  };
}

/** Profit per product: sales minus customer returns in the same period, before tax. */
export async function profitByProduct(db: Db, from: string, to: string): Promise<ProfitLine[]> {
  type R = { product_id: number | null; name: string; qty: number; revenue: number; cost: number };
  const sold = await db.getAllAsync<R>(
    `SELECT i.product_id, i.name, SUM(i.qty * i.factor) AS qty, SUM(i.total - i.tax) AS revenue, SUM(i.cost_price * i.qty) AS cost
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at < ?
      GROUP BY COALESCE(i.product_id, -1), CASE WHEN i.product_id IS NULL THEN i.name END`,
    [from, to],
  );
  const back = await db.getAllAsync<R>(
    `SELECT i.product_id, i.name, SUM(i.qty * i.factor) AS qty, SUM(i.total - i.tax) AS revenue, SUM(i.cost_price * i.qty) AS cost
       FROM return_items i JOIN returns r ON r.id = i.return_id
      WHERE r.side = 'sale' AND r.created_at >= ? AND r.created_at < ?
      GROUP BY COALESCE(i.product_id, -1), CASE WHEN i.product_id IS NULL THEN i.name END`,
    [from, to],
  );
  const info = await db.getAllAsync<{ id: number; unit: string; category_id: number | null; category_name: string | null; name: string }>(
    `SELECT p.id, p.unit, p.category_id, c.name AS category_name, p.name FROM products p LEFT JOIN categories c ON c.id = p.category_id`,
    [],
  );
  const meta = new Map(info.map((i) => [i.id, i]));
  const lines = new Map<string, ProfitLine>();
  const keyOf = (x: R) => (x.product_id != null ? `p${x.product_id}` : `n${x.name}`);
  const get = (x: R): ProfitLine => {
    const k = keyOf(x);
    let l = lines.get(k);
    if (!l) {
      const m = x.product_id != null ? meta.get(x.product_id) : undefined;
      l = {
        key: k,
        productId: x.product_id,
        name: m?.name ?? x.name,
        unit: m?.unit ?? '',
        categoryId: m?.category_id ?? null,
        categoryName: m?.category_name ?? null,
        qty: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      lines.set(k, l);
    }
    return l;
  };
  for (const x of sold) {
    const l = get(x);
    l.qty += x.qty;
    l.revenue += Math.round(x.revenue);
    l.cost += Math.round(x.cost);
  }
  for (const x of back) {
    const l = get(x);
    l.qty -= x.qty;
    l.revenue -= Math.round(x.revenue);
    l.cost -= Math.round(x.cost);
  }
  return [...lines.values()]
    .map((l) => ({ ...l, qty: roundQty(l.qty), profit: l.revenue - l.cost }))
    .sort((a, b) => b.profit - a.profit || b.revenue - a.revenue);
}

export function byCategory(products: ProfitLine[]): CategoryLine[] {
  const m = new Map<string, CategoryLine>();
  for (const p of products) {
    const k = String(p.categoryId ?? 'none');
    const c = m.get(k) ?? { categoryId: p.categoryId, name: p.categoryName ?? 'No category', revenue: 0, cost: 0, profit: 0, qty: 0 };
    c.revenue += p.revenue;
    c.cost += p.cost;
    c.profit += p.profit;
    c.qty = roundQty(c.qty + p.qty);
    m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.revenue - a.revenue);
}

/** Sales and profit per day (up to ~2 months) or per month, in local time. */
export async function salesSeries(db: Db, from: string, to: string, locale?: string): Promise<{ series: SeriesPoint[]; unit: 'day' | 'month' }> {
  const start = new Date(from);
  const end = new Date(to);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  const unit: 'day' | 'month' = days > 62 ? 'month' : 'day';
  const keyOf = (d: Date) => (unit === 'day' ? dayKey(d) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  const buckets = new Map<string, SeriesPoint>();
  const fmt = (d: Date) => {
    try {
      return new Intl.DateTimeFormat(locale, unit === 'day' ? { day: 'numeric', month: 'short' } : { month: 'short', year: '2-digit' }).format(d);
    } catch {
      return keyOf(d);
    }
  };
  if (unit === 'day') {
    for (let d = new Date(start); d < end; d = addDays(d, 1)) buckets.set(keyOf(d), { key: keyOf(d), label: fmt(d), revenue: 0, profit: 0 });
  } else {
    for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      buckets.set(keyOf(d), { key: keyOf(d), label: fmt(d), revenue: 0, profit: 0 });
    }
  }
  const rows = await db.getAllAsync<{ created_at: string; total: number; tax: number; cost: number }>(
    `SELECT created_at, total, tax, cost FROM sales WHERE status = 'completed' AND created_at >= ? AND created_at < ?`,
    [from, to],
  );
  for (const x of rows) {
    const b = buckets.get(keyOf(new Date(x.created_at)));
    if (b) {
      b.revenue += x.total;
      b.profit += x.total - x.tax - x.cost;
    }
  }
  const rets = await db.getAllAsync<{ created_at: string; total: number; tax: number; cost: number }>(
    `SELECT created_at, total, tax, cost FROM returns WHERE side = 'sale' AND created_at >= ? AND created_at < ?`,
    [from, to],
  );
  for (const x of rets) {
    const b = buckets.get(keyOf(new Date(x.created_at)));
    if (b) {
      b.revenue -= x.total;
      b.profit -= x.total - x.tax - x.cost;
    }
  }
  return { series: [...buckets.values()], unit };
}
