import type { Db, Product } from './types';
import { listProducts } from './products';
import { addDays, dayKey, startOfDay } from '../lib/dates';
import type { Money } from '../lib/money';

export type PeriodSummary = {
  salesCount: number;
  revenue: Money;
  profit: Money;
  tax: Money;
  items: number;
  avgTicket: Money;
  wholesaleRevenue: Money;
  /** Value of customer returns in the period (already taken off revenue). */
  returns: Money;
  returnCount: number;
};

export async function periodSummary(db: Db, fromIso: string, toIso?: string): Promise<PeriodSummary> {
  const row = await db.getFirstAsync<{
    n: number;
    revenue: number;
    profit: number;
    tax: number;
    items: number;
    ws: number;
  }>(
    `SELECT COUNT(*) AS n,
            COALESCE(SUM(total), 0) AS revenue,
            COALESCE(SUM(total - tax - cost), 0) AS profit,
            COALESCE(SUM(tax), 0) AS tax,
            COALESCE(SUM(item_count), 0) AS items,
            COALESCE(SUM(CASE WHEN kind = 'wholesale' THEN total ELSE 0 END), 0) AS ws
       FROM sales
      WHERE status = 'completed' AND created_at >= ? AND created_at < ?`,
    [fromIso, toIso ?? '9999'],
  );
  // Customer returns in the same period reduce revenue, tax and profit.
  const ret = await db.getFirstAsync<{ total: number; tax: number; cost: number; n: number }>(
    `SELECT COALESCE(SUM(total), 0) AS total, COALESCE(SUM(tax), 0) AS tax, COALESCE(SUM(cost), 0) AS cost, COUNT(*) AS n
       FROM returns WHERE side = 'sale' AND created_at >= ? AND created_at < ?`,
    [fromIso, toIso ?? '9999'],
  );
  const n = row?.n ?? 0;
  const rTotal = ret?.total ?? 0;
  const rTax = ret?.tax ?? 0;
  const rCost = ret?.cost ?? 0;
  return {
    salesCount: n,
    revenue: (row?.revenue ?? 0) - rTotal,
    profit: (row?.profit ?? 0) - (rTotal - rTax - rCost),
    tax: (row?.tax ?? 0) - rTax,
    items: row?.items ?? 0,
    avgTicket: n > 0 ? Math.round((row?.revenue ?? 0) / n) : 0,
    wholesaleRevenue: row?.ws ?? 0,
    returns: rTotal,
    returnCount: ret?.n ?? 0,
  };
}

export type DayTotal = { key: string; date: Date; revenue: Money; count: number };

/** Revenue per local day for the last `days` days (oldest first). */
export async function dailyTotals(db: Db, days = 7, now: Date = new Date()): Promise<DayTotal[]> {
  const start = addDays(startOfDay(now), -(days - 1));
  const rows = await db.getAllAsync<{ created_at: string; total: number }>(
    `SELECT created_at, total FROM sales WHERE status = 'completed' AND created_at >= ?`,
    [start.toISOString()],
  );
  const buckets = new Map<string, DayTotal>();
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    buckets.set(dayKey(d), { key: dayKey(d), date: d, revenue: 0, count: 0 });
  }
  for (const r of rows) {
    const b = buckets.get(dayKey(new Date(r.created_at)));
    if (b) {
      b.revenue += r.total;
      b.count += 1;
    }
  }
  const returns = await db.getAllAsync<{ created_at: string; total: number }>(
    `SELECT created_at, total FROM returns WHERE side = 'sale' AND created_at >= ?`,
    [start.toISOString()],
  );
  for (const r of returns) {
    const b = buckets.get(dayKey(new Date(r.created_at)));
    if (b) b.revenue -= r.total;
  }
  return [...buckets.values()];
}

export type TopProduct = { productId: number | null; name: string; qty: number; revenue: Money };

export async function topProducts(db: Db, fromIso: string, limit = 5): Promise<TopProduct[]> {
  const rows = await db.getAllAsync<{ product_id: number | null; name: string; qty: number; revenue: number }>(
    `SELECT i.product_id, i.name, SUM(i.qty) AS qty, SUM(i.total) AS revenue
       FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.status = 'completed' AND s.created_at >= ?
      GROUP BY COALESCE(i.product_id, i.name)
      ORDER BY revenue DESC
      LIMIT ?`,
    [fromIso, limit],
  );
  return rows.map((r) => ({ productId: r.product_id, name: r.name, qty: r.qty, revenue: r.revenue }));
}

export type StockAlerts = { low: Product[]; lowCount: number; outCount: number };

export async function stockAlerts(db: Db, limit = 5): Promise<StockAlerts> {
  const counts = await db.getFirstAsync<{ low: number; out: number }>(
    `SELECT COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= reorder_level THEN 1 ELSE 0 END), 0) AS low,
            COALESCE(SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END), 0) AS out
       FROM products WHERE active = 1 AND track_stock = 1`,
    [],
  );
  const out = await listProducts(db, { stock: 'out', limit });
  const low = await listProducts(db, { stock: 'low', limit });
  return { low: [...out, ...low].slice(0, limit), lowCount: counts?.low ?? 0, outCount: counts?.out ?? 0 };
}

export type MoneyFlow = {
  /** Money that came in: walk-in sales plus payments received on credit accounts. */
  received: Money;
  /** Money paid out to suppliers and other accounts. */
  paidOut: Money;
  /** Sales put on customers' accounts and not paid yet. */
  soldOnCredit: Money;
};

export async function moneyFlow(db: Db, fromIso: string, toIso = '9999'): Promise<MoneyFlow> {
  const row = await db.getFirstAsync<{ walkin: number; inn: number; out: number; credit: number; refunds: number }>(
    `SELECT
       (SELECT COALESCE(SUM(paid - change_due), 0) FROM sales
         WHERE status = 'completed' AND party_id IS NULL AND created_at >= ? AND created_at < ?) AS walkin,
       (SELECT COALESCE(SUM(-amount), 0) FROM party_ledger
         WHERE type = 'payment_in' AND created_at >= ? AND created_at < ?) AS inn,
       (SELECT COALESCE(SUM(amount), 0) FROM party_ledger
         WHERE type = 'payment_out' AND created_at >= ? AND created_at < ?) AS out,
       (SELECT COALESCE(SUM(MAX(total - paid, 0)), 0) FROM sales
         WHERE status = 'completed' AND party_id IS NOT NULL AND created_at >= ? AND created_at < ?) AS credit,
       (SELECT COALESCE(SUM(refunded), 0) FROM returns
         WHERE side = 'sale' AND party_id IS NULL AND created_at >= ? AND created_at < ?) AS refunds`,
    [fromIso, toIso, fromIso, toIso, fromIso, toIso, fromIso, toIso, fromIso, toIso],
  );
  return {
    received: (row?.walkin ?? 0) + (row?.inn ?? 0),
    paidOut: (row?.out ?? 0) + (row?.refunds ?? 0),
    soldOnCredit: row?.credit ?? 0,
  };
}
