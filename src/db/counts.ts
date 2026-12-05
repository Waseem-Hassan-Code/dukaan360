import { notifyChange } from './changes';
import { moveStock } from './stock';
import type { Db, SqlValue, StockCount, StockCountLine, StockCountStatus, StockCountWithLines } from './types';
import { nowIso } from '../lib/dates';
import { roundQty } from '../lib/money';
import { countSummary } from '../lib/stockCount';

type CountRow = {
  id: number;
  number: string;
  status: StockCountStatus;
  category_id: number | null;
  category_name: string | null;
  note: string | null;
  items_counted: number;
  variance_qty: number;
  variance_value: number;
  created_at: string;
  applied_at: string | null;
};

const mapCount = (r: CountRow): StockCount => ({
  id: r.id,
  number: r.number,
  status: r.status,
  categoryId: r.category_id,
  categoryName: r.category_name,
  note: r.note,
  itemsCounted: r.items_counted,
  varianceQty: roundQty(r.variance_qty),
  varianceValue: r.variance_value,
  createdAt: r.created_at,
  appliedAt: r.applied_at,
});

const SELECT = `SELECT s.*, c.name AS category_name FROM stock_counts s LEFT JOIN categories c ON c.id = s.category_id`;

/** Starts a count session, for everything or one category. Returns its id. */
export async function startCount(db: Db, input: { categoryId?: number | null; note?: string; prefix?: string } = {}): Promise<number> {
  const seq = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM stock_counts', []);
  const number = `${input.prefix ?? 'CNT-'}${String(seq?.n ?? 1).padStart(5, '0')}`;
  const res = await db.runAsync(
    `INSERT INTO stock_counts (number, status, category_id, note, created_at) VALUES (?, 'open', ?, ?, ?)`,
    [number, input.categoryId ?? null, input.note?.trim() || null, nowIso()],
  );
  notifyChange('counts');
  return res.lastInsertRowId;
}

export async function listCounts(db: Db, status?: StockCountStatus): Promise<StockCount[]> {
  const params: SqlValue[] = [];
  let where = '';
  if (status) {
    where = ' WHERE s.status = ?';
    params.push(status);
  }
  const rows = await db.getAllAsync<CountRow>(`${SELECT}${where} ORDER BY s.status = 'open' DESC, s.created_at DESC LIMIT 100`, params);
  return rows.map(mapCount);
}

/**
 * A count with its lines. While open, "expected" is today's stock (sales
 * keep moving it); once applied it is the figure that was replaced.
 * Counting a category also lists the category's products not counted yet.
 */
export async function getCount(db: Db, id: number): Promise<StockCountWithLines | null> {
  const row = await db.getFirstAsync<CountRow>(`${SELECT} WHERE s.id = ?`, [id]);
  if (!row) return null;
  const count = mapCount(row);
  const open = count.status === 'open';
  const rows = await db.getAllAsync<{
    product_id: number;
    name: string;
    unit: string;
    barcode: string | null;
    counted: number | null;
    expected: number;
    cost_price: number;
    updated_at: string | null;
  }>(
    `SELECT p.id AS product_id, p.name, p.unit, p.barcode, i.counted,
            ${open ? 'p.stock_qty' : 'COALESCE(i.expected, p.stock_qty)'} AS expected,
            ${open ? 'p.cost_price' : 'COALESCE(i.cost_price, p.cost_price)'} AS cost_price, i.updated_at
       FROM stock_count_items i JOIN products p ON p.id = i.product_id
      WHERE i.count_id = ?
     ${
       open && count.categoryId != null
         ? `UNION ALL
            SELECT p.id, p.name, p.unit, p.barcode, NULL, p.stock_qty, p.cost_price, NULL
              FROM products p
             WHERE p.category_id = ? AND p.active = 1 AND p.track_stock = 1
               AND p.id NOT IN (SELECT product_id FROM stock_count_items WHERE count_id = ?)`
         : ''
     }
      ORDER BY 8 DESC, 2 COLLATE NOCASE`,
    open && count.categoryId != null ? [id, count.categoryId, id] : [id],
  );
  const packs = await db.getAllAsync<{ product_id: number; name: string; factor: number }>(
    `SELECT k.product_id, k.name, k.factor FROM product_packs k
      WHERE k.product_id IN (SELECT product_id FROM stock_count_items WHERE count_id = ?)
         OR k.product_id IN (SELECT id FROM products WHERE category_id = ?)
      ORDER BY k.factor`,
    [id, count.categoryId ?? -1],
  );
  const lines: StockCountLine[] = rows.map((r) => ({
    productId: r.product_id,
    name: r.name,
    unit: r.unit,
    barcode: r.barcode,
    counted: r.counted == null ? null : roundQty(r.counted),
    expected: roundQty(r.expected),
    costPrice: r.cost_price,
    packs: packs.filter((k) => k.product_id === r.product_id).map((k) => ({ name: k.name, factor: k.factor })),
  }));
  // Counted lines first (most recent first is kept by the query), then the rest by name.
  lines.sort((a, b) => Number(a.counted == null) - Number(b.counted == null));
  return { ...count, lines };
}

async function assertOpen(db: Db, countId: number): Promise<void> {
  const s = await db.getFirstAsync<{ status: StockCountStatus }>('SELECT status FROM stock_counts WHERE id = ?', [countId]);
  if (!s) throw new Error('Count not found');
  if (s.status !== 'open') throw new Error('This count is already closed');
}

/** Sets the counted quantity (base units) for a product. */
export async function setCounted(db: Db, countId: number, productId: number, counted: number): Promise<void> {
  await assertOpen(db, countId);
  const qty = Math.max(0, roundQty(counted));
  await db.runAsync(
    `INSERT INTO stock_count_items (count_id, product_id, counted, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (count_id, product_id) DO UPDATE SET counted = excluded.counted, updated_at = excluded.updated_at`,
    [countId, productId, qty, nowIso()],
  );
  notifyChange('counts');
}

/** Adds to the counted quantity (a scan adds one piece, or a whole carton). Returns the new count. */
export async function addCounted(db: Db, countId: number, productId: number, qty: number): Promise<number> {
  await assertOpen(db, countId);
  const now = nowIso();
  await db.runAsync(
    `INSERT INTO stock_count_items (count_id, product_id, counted, updated_at) VALUES (?, ?, MAX(0, ?), ?)
     ON CONFLICT (count_id, product_id) DO UPDATE SET counted = MAX(0, counted + excluded.counted), updated_at = excluded.updated_at`,
    [countId, productId, roundQty(qty), now],
  );
  const row = await db.getFirstAsync<{ counted: number }>('SELECT counted FROM stock_count_items WHERE count_id = ? AND product_id = ?', [
    countId,
    productId,
  ]);
  notifyChange('counts');
  return roundQty(row?.counted ?? 0);
}

export async function removeCounted(db: Db, countId: number, productId: number): Promise<void> {
  await assertOpen(db, countId);
  await db.runAsync('DELETE FROM stock_count_items WHERE count_id = ? AND product_id = ?', [countId, productId]);
  notifyChange('counts');
}

/**
 * Sets stock to the counted figures. Only counted products change; each
 * difference is recorded as a 'count' movement (shortages come out of the
 * earliest-expiring batches). Totals are kept on the count.
 */
export async function applyCount(db: Db, countId: number): Promise<{ changed: number; varianceQty: number; varianceValue: number }> {
  let result = { changed: 0, varianceQty: 0, varianceValue: 0 };
  await db.withTransactionAsync(async () => {
    const s = await db.getFirstAsync<{ status: StockCountStatus; number: string }>('SELECT status, number FROM stock_counts WHERE id = ?', [
      countId,
    ]);
    if (!s) throw new Error('Count not found');
    if (s.status !== 'open') throw new Error('This count is already closed');
    const items = await db.getAllAsync<{ product_id: number; counted: number; stock_qty: number; cost_price: number; track_stock: number }>(
      `SELECT i.product_id, i.counted, p.stock_qty, p.cost_price, p.track_stock
         FROM stock_count_items i JOIN products p ON p.id = i.product_id WHERE i.count_id = ?`,
      [countId],
    );
    const now = nowIso();
    const summary = countSummary(items.map((i) => ({ counted: i.counted, expected: i.stock_qty, costPrice: i.cost_price })));
    for (const i of items) {
      await db.runAsync('UPDATE stock_count_items SET expected = ?, cost_price = ? WHERE count_id = ? AND product_id = ?', [
        i.stock_qty,
        i.cost_price,
        countId,
        i.product_id,
      ]);
      if (!i.track_stock) continue;
      const diff = roundQty(i.counted - i.stock_qty);
      if (diff === 0) continue;
      await moveStock(db, { productId: i.product_id, qty: diff, reason: 'count', refType: 'count', refId: countId, note: s.number, now });
      result.changed += 1;
    }
    result = { ...result, varianceQty: summary.varianceQty, varianceValue: summary.varianceValue };
    await db.runAsync(
      `UPDATE stock_counts SET status = 'applied', applied_at = ?, items_counted = ?, variance_qty = ?, variance_value = ? WHERE id = ?`,
      [now, items.length, summary.varianceQty, summary.varianceValue, countId],
    );
  });
  notifyChange('counts', 'products', 'stock');
  return result;
}

export async function discardCount(db: Db, countId: number): Promise<void> {
  await db.runAsync(`UPDATE stock_counts SET status = 'discarded', applied_at = ? WHERE id = ? AND status = 'open'`, [nowIso(), countId]);
  notifyChange('counts');
}
