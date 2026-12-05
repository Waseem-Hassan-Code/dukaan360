import { notifyChange } from './changes';
import { partyBalance } from './parties';
import { moveStock } from './stock';
import type { BillMethod, Db, PaymentMethod, Purchase, PurchaseItem, PurchaseWithItems, SqlValue } from './types';
import { averageCost, balanceAfterPurchase, computePurchase, type PurchaseLine } from '../lib/credit';
import { nowIso } from '../lib/dates';
import { roundQty, type Money } from '../lib/money';

type PurchaseRow = {
  id: number;
  number: string;
  party_id: number;
  party_name: string;
  supplier_ref: string | null;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  payment_method: BillMethod;
  previous_balance: number;
  balance_after: number;
  item_count: number;
  note: string | null;
  created_at: string;
};

type ItemRow = {
  id: number;
  purchase_id: number;
  product_id: number | null;
  name: string;
  unit: string;
  qty: number;
  unit_cost: number;
  total: number;
  pack_id?: number | null;
  factor?: number | null;
  batch_no?: string | null;
  expiry_date?: string | null;
};

const SELECT = 'SELECT pu.*, p.name AS party_name FROM purchases pu JOIN parties p ON p.id = pu.party_id';

const mapPurchase = (r: PurchaseRow): Purchase => ({
  id: r.id,
  number: r.number,
  partyId: r.party_id,
  partyName: r.party_name,
  supplierRef: r.supplier_ref,
  subtotal: r.subtotal,
  discount: r.discount,
  total: r.total,
  paid: r.paid,
  paymentMethod: r.payment_method,
  previousBalance: r.previous_balance,
  balanceAfter: r.balance_after,
  itemCount: r.item_count,
  note: r.note,
  createdAt: r.created_at,
});

const mapItem = (r: ItemRow): PurchaseItem => ({
  id: r.id,
  purchaseId: r.purchase_id,
  productId: r.product_id,
  name: r.name,
  unit: r.unit,
  qty: r.qty,
  unitCost: r.unit_cost,
  total: r.total,
  packId: r.pack_id ?? null,
  factor: r.factor && r.factor > 0 ? r.factor : 1,
  batchNo: r.batch_no ?? null,
  expiryDate: r.expiry_date ?? null,
});

export type CompletePurchaseInput = {
  partyId: number;
  lines: PurchaseLine[];
  discount: Money;
  /** Amount paid to the supplier now: 0 (all on credit) or more. */
  paid: Money;
  paymentMethod: PaymentMethod;
  supplierRef?: string;
  note?: string;
  decimals: number;
  numberPrefix?: string;
};

/**
 * Records stock received from a supplier: adds the quantities to stock,
 * updates each product's cost to the weighted average, and puts the unpaid
 * part of the bill on the supplier's account. One transaction.
 */
export async function completePurchase(db: Db, input: CompletePurchaseInput): Promise<number> {
  const totals = computePurchase(input.lines, input.discount, input.decimals);
  if (totals.lines.length === 0) throw new Error('Add at least one item');
  if (input.paid < 0) throw new Error('Amount paid cannot be negative');
  const now = nowIso();
  const method: BillMethod = input.paid === 0 ? 'credit' : input.paymentMethod;
  let id = 0;

  await db.withTransactionAsync(async () => {
    const previous = await partyBalance(db, input.partyId);
    const after = balanceAfterPurchase(previous, totals.total, input.paid);
    const seq = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM purchases', []);
    const number = `${input.numberPrefix ?? 'PUR-'}${String(seq?.n ?? 1).padStart(6, '0')}`;
    const res = await db.runAsync(
      `INSERT INTO purchases (number, party_id, supplier_ref, subtotal, discount, total, paid, payment_method,
                              previous_balance, balance_after, item_count, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        number,
        input.partyId,
        input.supplierRef?.trim() || null,
        totals.subtotal,
        totals.discount,
        totals.total,
        input.paid,
        method,
        previous,
        after,
        totals.itemCount,
        input.note?.trim() || null,
        now,
      ],
    );
    id = res.lastInsertRowId;

    for (const l of totals.lines) {
      const factor = l.factor && l.factor > 0 ? l.factor : 1;
      const baseQty = roundQty(l.qty * factor);
      const baseCost = Math.round(l.unitCost / factor);
      await db.runAsync(
        `INSERT INTO purchase_items (purchase_id, product_id, name, unit, qty, unit_cost, total, pack_id, factor, batch_no, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, l.productId, l.name, l.unit, l.qty, l.unitCost, l.total, l.packId ?? null, factor, l.batchNo?.trim() || null, l.expiryDate || null],
      );
      const p = await db.getFirstAsync<{ stock_qty: number; cost_price: number; track_stock: number }>(
        'SELECT stock_qty, cost_price, track_stock FROM products WHERE id = ?',
        [l.productId],
      );
      if (!p) continue;
      const newCost = averageCost(p.track_stock ? Math.max(0, p.stock_qty) : 0, p.cost_price, baseQty, baseCost);
      await db.runAsync('UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?', [newCost, now, l.productId]);
      await moveStock(db, {
        productId: l.productId,
        qty: baseQty,
        reason: 'received',
        refType: 'purchase',
        refId: id,
        note: number,
        now,
        batch: { batchNo: l.batchNo ?? null, expiryDate: l.expiryDate ?? null, unitCost: baseCost, purchaseId: id },
      });
    }

    await db.runAsync(
      `INSERT INTO party_ledger (party_id, type, amount, ref_type, ref_id, created_at) VALUES (?, 'purchase', ?, 'purchase', ?, ?)`,
      [input.partyId, -totals.total, id, now],
    );
    if (input.paid > 0) {
      await db.runAsync(
        `INSERT INTO party_ledger (party_id, type, amount, method, ref_type, ref_id, created_at)
         VALUES (?, 'payment_out', ?, ?, 'purchase', ?, ?)`,
        [input.partyId, input.paid, input.paymentMethod, id, now],
      );
    }
  });

  notifyChange('purchases', 'products', 'stock', 'parties', 'payments');
  return id;
}

export async function getPurchase(db: Db, id: number): Promise<PurchaseWithItems | null> {
  const row = await db.getFirstAsync<PurchaseRow>(`${SELECT} WHERE pu.id = ?`, [id]);
  if (!row) return null;
  const items = await db.getAllAsync<ItemRow>('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id', [id]);
  return { ...mapPurchase(row), items: items.map(mapItem) };
}

export async function listPurchases(
  db: Db,
  q: { from?: string | null; to?: string | null; partyId?: number; search?: string; limit?: number } = {},
): Promise<Purchase[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.from) {
    where.push('pu.created_at >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('pu.created_at < ?');
    params.push(q.to);
  }
  if (q.partyId != null) {
    where.push('pu.party_id = ?');
    params.push(q.partyId);
  }
  const s = q.search?.trim();
  if (s) {
    where.push('(pu.number LIKE ? OR pu.supplier_ref LIKE ? OR p.name LIKE ?)');
    params.push(`%${s}%`, `%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 300);
  const rows = await db.getAllAsync<PurchaseRow>(
    `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY pu.created_at DESC, pu.id DESC LIMIT ?`,
    params,
  );
  return rows.map(mapPurchase);
}
