import { notifyChange } from './changes';
import { moveStock } from './stock';
import type { Batch, Db } from './types';
import { dayKey, nowIso } from '../lib/dates';
import { dayPlus } from '../lib/expiry';
import { roundQty, type Money } from '../lib/money';

type Row = {
  id: number;
  product_id: number;
  product_name?: string;
  unit?: string;
  batch_no: string | null;
  expiry_date: string | null;
  qty_received: number;
  qty_left: number;
  unit_cost: number;
  purchase_id: number | null;
  purchase_number?: string | null;
  created_at: string;
};

const mapBatch = (r: Row): Batch => ({
  id: r.id,
  productId: r.product_id,
  productName: r.product_name,
  unit: r.unit,
  batchNo: r.batch_no,
  expiryDate: r.expiry_date,
  qtyReceived: roundQty(r.qty_received),
  qtyLeft: roundQty(r.qty_left),
  unitCost: r.unit_cost,
  purchaseId: r.purchase_id,
  purchaseNumber: r.purchase_number ?? null,
  createdAt: r.created_at,
});

const SELECT = `SELECT b.*, p.name AS product_name, p.unit AS unit, pu.number AS purchase_number
                  FROM product_batches b
                  JOIN products p ON p.id = b.product_id
                  LEFT JOIN purchases pu ON pu.id = b.purchase_id`;

/** A product's batches, earliest expiry first. Used-up batches only when asked. */
export async function listBatches(db: Db, productId: number, includeEmpty = false): Promise<Batch[]> {
  const rows = await db.getAllAsync<Row>(
    `${SELECT} WHERE b.product_id = ?${includeEmpty ? '' : ' AND b.qty_left > 0'}
      ORDER BY b.qty_left <= 0, b.expiry_date IS NULL, b.expiry_date, b.id`,
    [productId],
  );
  return rows.map(mapBatch);
}

/** Batches still on the shelf that expire on or before `until` (expired ones included). */
export async function expiringBatches(db: Db, until: string): Promise<Batch[]> {
  const rows = await db.getAllAsync<Row>(
    `${SELECT} WHERE b.qty_left > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= ? AND p.active = 1
      ORDER BY b.expiry_date, p.name COLLATE NOCASE`,
    [until],
  );
  return rows.map(mapBatch);
}

export type ExpirySummary = { expired: number; soon: number; expiredValue: Money; soonValue: Money };

export async function expirySummary(db: Db, alertDays: number, today: string = dayKey(new Date())): Promise<ExpirySummary> {
  const row = await db.getFirstAsync<{ expired: number; soon: number; expired_value: number; soon_value: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN b.expiry_date < ? THEN 1 ELSE 0 END), 0) AS expired,
       COALESCE(SUM(CASE WHEN b.expiry_date >= ? THEN 1 ELSE 0 END), 0) AS soon,
       COALESCE(SUM(CASE WHEN b.expiry_date < ? THEN b.qty_left * b.unit_cost ELSE 0 END), 0) AS expired_value,
       COALESCE(SUM(CASE WHEN b.expiry_date >= ? THEN b.qty_left * b.unit_cost ELSE 0 END), 0) AS soon_value
     FROM product_batches b JOIN products p ON p.id = b.product_id
     WHERE b.qty_left > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= ? AND p.active = 1`,
    [today, today, today, today, dayPlus(today, alertDays)],
  );
  return {
    expired: row?.expired ?? 0,
    soon: row?.soon ?? 0,
    expiredValue: Math.round(row?.expired_value ?? 0),
    soonValue: Math.round(row?.soon_value ?? 0),
  };
}

/**
 * Stock received outside a supplier bill (opening stock, found stock) with
 * its batch number and expiry date.
 */
export async function receiveBatch(
  db: Db,
  input: { productId: number; qty: number; batchNo: string | null; expiryDate: string | null; note?: string },
): Promise<void> {
  const qty = roundQty(input.qty);
  if (!(qty > 0)) throw new Error('Enter how many came in');
  await db.withTransactionAsync(async () => {
    const p = await db.getFirstAsync<{ cost_price: number; track_stock: number }>('SELECT cost_price, track_stock FROM products WHERE id = ?', [
      input.productId,
    ]);
    if (!p) throw new Error('Product not found');
    if (!p.track_stock) throw new Error('Turn on stock tracking for this product first');
    await moveStock(db, {
      productId: input.productId,
      qty,
      reason: 'received',
      note: input.note ?? (input.batchNo ? `Batch ${input.batchNo}` : 'Batch received'),
      now: nowIso(),
      batch: { batchNo: input.batchNo, expiryDate: input.expiryDate, unitCost: p.cost_price },
    });
  });
  notifyChange('products', 'stock');
}

/** Takes a batch (or part of it) off the shelf as damaged/expired stock. */
export async function writeOffBatch(db: Db, batchId: number, qty?: number, note?: string): Promise<number> {
  let removed = 0;
  await db.withTransactionAsync(async () => {
    const b = await db.getFirstAsync<{ product_id: number; qty_left: number; batch_no: string | null; expiry_date: string | null }>(
      'SELECT product_id, qty_left, batch_no, expiry_date FROM product_batches WHERE id = ?',
      [batchId],
    );
    if (!b) throw new Error('Batch not found');
    removed = roundQty(Math.min(b.qty_left, qty ?? b.qty_left));
    if (!(removed > 0)) throw new Error('Nothing left in this batch');
    const label = [b.batch_no ? `batch ${b.batch_no}` : null, b.expiry_date ? `exp ${b.expiry_date}` : null].filter(Boolean).join(', ');
    const moved = await moveStock(db, {
      productId: b.product_id,
      qty: -removed,
      reason: 'damaged',
      refType: 'batch',
      refId: batchId,
      note: note?.trim() || `Written off${label ? ` (${label})` : ''}`,
      now: nowIso(),
      batchId,
    });
    // Products that don't track stock still get the batch emptied.
    if (!moved) await db.runAsync('UPDATE product_batches SET qty_left = MAX(0, qty_left - ?) WHERE id = ?', [removed, batchId]);
  });
  notifyChange('products', 'stock');
  return removed;
}

export async function updateBatch(db: Db, batchId: number, patch: { batchNo: string | null; expiryDate: string | null }): Promise<void> {
  await db.runAsync('UPDATE product_batches SET batch_no = ?, expiry_date = ? WHERE id = ?', [
    patch.batchNo?.trim() || null,
    patch.expiryDate || null,
    batchId,
  ]);
  notifyChange('stock');
}

/** Quantity on the shelf that isn't in any batch (e.g. stock from before batches were used). */
export async function unbatchedQty(db: Db, productId: number): Promise<number> {
  const row = await db.getFirstAsync<{ stock: number; batched: number }>(
    `SELECT p.stock_qty AS stock, COALESCE((SELECT SUM(qty_left) FROM product_batches WHERE product_id = p.id AND qty_left > 0), 0) AS batched
       FROM products p WHERE p.id = ?`,
    [productId],
  );
  if (!row) return 0;
  return Math.max(0, roundQty(row.stock - row.batched));
}
