import type { Db, StockReason } from './types';
import { roundQty, type Money } from '../lib/money';

export type StockMove = {
  productId: number;
  /** Signed change in the product's base unit. */
  qty: number;
  reason: StockReason;
  refType?: string | null;
  refId?: number | null;
  note?: string | null;
  now: string;
  /** Stock coming in as a new batch (purchases, received stock). */
  batch?: { batchNo: string | null; expiryDate: string | null; unitCost: Money; purchaseId?: number | null } | null;
  /** Take stock out of this batch first (write-offs). */
  batchId?: number | null;
  /** Take stock out of this purchase's batches first (supplier returns). */
  purchaseId?: number | null;
};

/**
 * The one place stock changes. Updates the product's stock, writes the
 * movement, and keeps batches in step: new stock with a batch adds one,
 * stock going out is taken from batches that expire first (FEFO).
 * Must run inside the caller's transaction. Returns false when the product
 * doesn't track stock (nothing changes then).
 */
export async function moveStock(db: Db, m: StockMove): Promise<boolean> {
  const qty = roundQty(m.qty);
  if (qty === 0) return false;
  const upd = await db.runAsync('UPDATE products SET stock_qty = stock_qty + ?, updated_at = ? WHERE id = ? AND track_stock = 1', [
    qty,
    m.now,
    m.productId,
  ]);
  if (upd.changes === 0) return false;
  await db.runAsync(
    `INSERT INTO stock_movements (product_id, qty_change, reason, ref_type, ref_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [m.productId, qty, m.reason, m.refType ?? null, m.refId ?? null, m.note?.trim() || null, m.now],
  );
  if (qty > 0 && m.batch && (m.batch.batchNo || m.batch.expiryDate)) {
    await db.runAsync(
      `INSERT INTO product_batches (product_id, batch_no, expiry_date, qty_received, qty_left, unit_cost, purchase_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [m.productId, m.batch.batchNo?.trim() || null, m.batch.expiryDate || null, qty, qty, m.batch.unitCost, m.batch.purchaseId ?? null, m.now],
    );
  }
  if (qty < 0) await consumeBatches(db, m.productId, -qty, { batchId: m.batchId, purchaseId: m.purchaseId });
  return true;
}

/**
 * Takes `qty` out of a product's batches: a chosen batch first, then a chosen
 * purchase's batches, then the earliest expiry (batches without a date last).
 * Stock not held in any batch is simply not tracked by batch.
 */
export async function consumeBatches(
  db: Db,
  productId: number,
  qty: number,
  prefer: { batchId?: number | null; purchaseId?: number | null } = {},
): Promise<Array<{ batchId: number; qty: number }>> {
  let left = roundQty(qty);
  const taken: Array<{ batchId: number; qty: number }> = [];
  if (left <= 0) return taken;
  const rows = await db.getAllAsync<{ id: number; qty_left: number }>(
    `SELECT id, qty_left FROM product_batches
      WHERE product_id = ? AND qty_left > 0
      ORDER BY (id = ?) DESC, (purchase_id IS NOT NULL AND purchase_id = ?) DESC,
               expiry_date IS NULL, expiry_date, id`,
    [productId, prefer.batchId ?? -1, prefer.purchaseId ?? -1],
  );
  for (const r of rows) {
    if (left <= 0) break;
    const take = roundQty(Math.min(left, r.qty_left));
    await db.runAsync('UPDATE product_batches SET qty_left = ? WHERE id = ?', [roundQty(r.qty_left - take), r.id]);
    taken.push({ batchId: r.id, qty: take });
    left = roundQty(left - take);
  }
  return taken;
}
