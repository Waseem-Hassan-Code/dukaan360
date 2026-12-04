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
  const n = row?.n ?? 0;
  return {
    salesCount: n,
    revenue: row?.revenue ?? 0,
    profit: row?.profit ?? 0,
    tax: row?.tax ?? 0,
    items: row?.items ?? 0,
    avgTicket: n > 0 ? Math.round((row?.revenue ?? 0) / n) : 0,
    wholesaleRevenue: row?.ws ?? 0,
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
