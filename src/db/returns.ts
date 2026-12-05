import { notifyChange } from './changes';
import { moveStock } from './stock';
import type { Db, PaymentMethod, ReturnDoc, ReturnItem, ReturnSide, ReturnWithItems, SqlValue } from './types';
import { nowIso } from '../lib/dates';
import { multiply, roundQty, type Money } from '../lib/money';
import { t as tr } from '../i18n/core';

/** A line on a bill, with how much of it can still be returned. */
export type ReturnableLine = {
  sourceItemId: number;
  productId: number | null;
  name: string;
  unit: string;
  /** Quantity on the bill. */
  qty: number;
  /** Already returned on earlier returns. */
  returned: number;
  /** What one unit was charged at, after discounts, tax included (sales) or the purchase cost (purchases). */
  unitPrice: Money;
  /** Tax per unit (sales). */
  unitTax: Money;
  costPrice: Money;
  /** Base units per unit of this line (packs). */
  factor: number;
};

export async function returnableSaleLines(db: Db, saleId: number): Promise<ReturnableLine[]> {
  const rows = await db.getAllAsync<{
    id: number;
    product_id: number | null;
    name: string;
    unit: string;
    qty: number;
    total: number;
    tax: number;
    cost_price: number;
    factor: number;
    returned: number;
  }>(
    `SELECT i.id, i.product_id, i.name, i.unit, i.qty, i.total, i.tax, i.cost_price, i.factor,
            COALESCE((SELECT SUM(ri.qty) FROM return_items ri JOIN returns r ON r.id = ri.return_id
                       WHERE r.side = 'sale' AND ri.source_item_id = i.id), 0) AS returned
       FROM sale_items i WHERE i.sale_id = ? ORDER BY i.id`,
    [saleId],
  );
  return rows.map((r) => ({
    sourceItemId: r.id,
    productId: r.product_id,
    name: r.name,
    unit: r.unit,
    qty: r.qty,
    returned: roundQty(r.returned),
    unitPrice: r.qty > 0 ? Math.round(r.total / r.qty) : 0,
    unitTax: r.qty > 0 ? Math.round(r.tax / r.qty) : 0,
    costPrice: r.cost_price,
    factor: r.factor > 0 ? r.factor : 1,
  }));
}

export async function returnablePurchaseLines(db: Db, purchaseId: number): Promise<ReturnableLine[]> {
  const rows = await db.getAllAsync<{
    id: number;
    product_id: number | null;
    name: string;
    unit: string;
    qty: number;
    unit_cost: number;
    total: number;
    factor: number;
    returned: number;
  }>(
    `SELECT i.id, i.product_id, i.name, i.unit, i.qty, i.unit_cost, i.total, i.factor,
            COALESCE((SELECT SUM(ri.qty) FROM return_items ri JOIN returns r ON r.id = ri.return_id
                       WHERE r.side = 'purchase' AND ri.source_item_id = i.id), 0) AS returned
       FROM purchase_items i WHERE i.purchase_id = ? ORDER BY i.id`,
    [purchaseId],
  );
  return rows.map((r) => ({
    sourceItemId: r.id,
    productId: r.product_id,
    name: r.name,
    unit: r.unit,
    qty: r.qty,
    returned: roundQty(r.returned),
    unitPrice: r.qty > 0 ? Math.round(r.total / r.qty) : r.unit_cost,
    unitTax: 0,
    costPrice: r.unit_cost,
    factor: r.factor > 0 ? r.factor : 1,
  }));
}

export type ReturnLineInput = {
  sourceItemId?: number | null;
  productId: number | null;
  name: string;
  unit: string;
  qty: number;
  unitPrice: Money;
  /** Tax per unit included in unitPrice (sales). */
  unitTax?: Money;
  costPrice: Money;
  /** Put the goods back on the shelf (sales). Damaged goods are not restocked. */
  restock?: boolean;
  /** Base units per unit of this line (packs); default 1. */
  factor?: number;
};

export type CompleteReturnInput = {
  side: ReturnSide;
  saleId?: number | null;
  purchaseId?: number | null;
  /** Required for supplier returns and returns without a bill on credit accounts. */
  partyId?: number | null;
  lines: ReturnLineInput[];
  /**
   * Money handed back now (customer return) or received back (supplier return).
   * Walk-in customer returns are always refunded in full. The unrefunded part
   * of an account return reduces that account's balance.
   */
  refunded: Money;
  refundMethod: PaymentMethod;
  reason?: string;
  note?: string;
  decimals: number;
  numberPrefix?: string;
};

export function returnTotals(lines: ReturnLineInput[], decimals: number) {
  const computed = lines
    .filter((l) => l.qty > 0)
    .map((l) => ({
      ...l,
      qty: roundQty(l.qty),
      total: multiply(Math.max(0, l.unitPrice), l.qty, decimals),
      tax: multiply(Math.max(0, l.unitTax ?? 0), l.qty, 3),
      cost: multiply(Math.max(0, l.costPrice), l.qty, 3),
    }));
  return {
    lines: computed,
    total: computed.reduce((a, l) => a + l.total, 0),
    tax: computed.reduce((a, l) => a + l.tax, 0),
    cost: computed.reduce((a, l) => a + l.cost, 0),
    itemCount: roundQty(computed.reduce((a, l) => a + l.qty, 0)),
  };
}

/**
 * Records goods coming back from a customer (side 'sale') or going back to
 * a supplier (side 'purchase'): stock, the account balance and any cash
 * refund, in one transaction. Returns the new return id.
 */
export async function completeReturn(db: Db, input: CompleteReturnInput): Promise<number> {
  const t = returnTotals(input.lines, input.decimals);
  if (t.lines.length === 0) throw new Error('Choose at least one item to return');
  if (input.refunded < 0) throw new Error('Refund cannot be negative');
  if (input.refunded > t.total) throw new Error('Refund is more than the value of the returned goods');
  const now = nowIso();
  let id = 0;

  await db.withTransactionAsync(async () => {
    // The account always follows the original bill when there is one.
    let partyId = input.partyId ?? null;
    if (input.side === 'sale' && input.saleId) {
      const s = await db.getFirstAsync<{ party_id: number | null }>('SELECT party_id FROM sales WHERE id = ?', [input.saleId]);
      if (!s) throw new Error('Sale not found');
      partyId = s.party_id;
    }
    if (input.side === 'purchase' && input.purchaseId) {
      const p = await db.getFirstAsync<{ party_id: number }>('SELECT party_id FROM purchases WHERE id = ?', [input.purchaseId]);
      if (!p) throw new Error('Purchase not found');
      partyId = p.party_id;
    }
    if (input.side === 'purchase' && partyId == null) throw new Error('Choose the supplier');

    // Never return more than was on the bill.
    const source = input.saleId
      ? await returnableSaleLines(db, input.saleId)
      : input.purchaseId
        ? await returnablePurchaseLines(db, input.purchaseId)
        : null;
    if (source) {
      for (const l of t.lines) {
        const src = source.find((s) => s.sourceItemId === l.sourceItemId);
        if (!src) throw new Error(tr('{name} is not on this bill', { name: l.name }));
        if (l.qty > roundQty(src.qty - src.returned) + 1e-9) {
          throw new Error(tr('Only {qty} {unit} of {name} can be returned', { qty: roundQty(src.qty - src.returned), unit: src.unit, name: src.name }));
        }
      }
    }

    // Walk-in customers get their money back in full.
    const refunded = input.side === 'sale' && partyId == null ? t.total : input.refunded;

    const seq = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) + 1 AS n FROM returns', []);
    const number = `${input.numberPrefix ?? 'RET-'}${String(seq?.n ?? 1).padStart(6, '0')}`;
    const res = await db.runAsync(
      `INSERT INTO returns (number, side, sale_id, purchase_id, party_id, total, tax, cost, refunded, refund_method,
                            item_count, reason, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        number,
        input.side,
        input.saleId ?? null,
        input.purchaseId ?? null,
        partyId,
        t.total,
        t.tax,
        t.cost,
        refunded,
        refunded > 0 ? input.refundMethod : null,
        t.itemCount,
        input.reason?.trim() || null,
        input.note?.trim() || null,
        now,
      ],
    );
    id = res.lastInsertRowId;

    for (const l of t.lines) {
      const restock = input.side === 'sale' ? l.restock !== false : true;
      const factor = l.factor && l.factor > 0 ? l.factor : 1;
      await db.runAsync(
        `INSERT INTO return_items (return_id, source_item_id, product_id, name, unit, qty, unit_price, total, tax, cost_price, restock, factor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, l.sourceItemId ?? null, l.productId, l.name, l.unit, l.qty, l.unitPrice, l.total, l.tax, l.costPrice, restock ? 1 : 0, factor],
      );
      if (l.productId == null || !restock) continue;
      const base = roundQty(l.qty * factor);
      await moveStock(db, {
        productId: l.productId,
        qty: input.side === 'sale' ? base : -base,
        reason: 'returned',
        refType: 'return',
        refId: id,
        note: number,
        now,
        purchaseId: input.side === 'purchase' ? input.purchaseId ?? null : null,
      });
    }

    if (partyId != null) {
      const sale = input.side === 'sale';
      await db.runAsync(
        `INSERT INTO party_ledger (party_id, type, amount, ref_type, ref_id, created_at) VALUES (?, ?, ?, 'return', ?, ?)`,
        [partyId, sale ? 'sale_return' : 'purchase_return', sale ? -t.total : t.total, id, now],
      );
      if (refunded > 0) {
        await db.runAsync(
          `INSERT INTO party_ledger (party_id, type, amount, method, ref_type, ref_id, created_at)
           VALUES (?, ?, ?, ?, 'return', ?, ?)`,
          [partyId, sale ? 'payment_out' : 'payment_in', sale ? refunded : -refunded, input.refundMethod, id, now],
        );
      }
    }
  });

  notifyChange('returns', 'sales', 'purchases', 'products', 'stock', 'parties', 'payments');
  return id;
}

type ReturnRow = {
  id: number;
  number: string;
  side: ReturnSide;
  sale_id: number | null;
  sale_number: string | null;
  purchase_id: number | null;
  purchase_number: string | null;
  party_id: number | null;
  party_name: string | null;
  total: number;
  tax: number;
  cost: number;
  refunded: number;
  refund_method: PaymentMethod | null;
  item_count: number;
  reason: string | null;
  note: string | null;
  created_at: string;
};

const SELECT = `SELECT r.*, p.name AS party_name, s.number AS sale_number, pu.number AS purchase_number
                  FROM returns r
                  LEFT JOIN parties p ON p.id = r.party_id
                  LEFT JOIN sales s ON s.id = r.sale_id
                  LEFT JOIN purchases pu ON pu.id = r.purchase_id`;

const mapReturn = (r: ReturnRow): ReturnDoc => ({
  id: r.id,
  number: r.number,
  side: r.side,
  saleId: r.sale_id,
  saleNumber: r.sale_number,
  purchaseId: r.purchase_id,
  purchaseNumber: r.purchase_number,
  partyId: r.party_id,
  partyName: r.party_name,
  total: r.total,
  tax: r.tax,
  cost: r.cost,
  refunded: r.refunded,
  refundMethod: r.refund_method,
  itemCount: r.item_count,
  reason: r.reason,
  note: r.note,
  createdAt: r.created_at,
});

export async function getReturn(db: Db, id: number): Promise<ReturnWithItems | null> {
  const row = await db.getFirstAsync<ReturnRow>(`${SELECT} WHERE r.id = ?`, [id]);
  if (!row) return null;
  const items = await db.getAllAsync<{
    id: number;
    return_id: number;
    source_item_id: number | null;
    product_id: number | null;
    name: string;
    unit: string;
    qty: number;
    unit_price: number;
    total: number;
    tax: number;
    cost_price: number;
    restock: number;
    factor: number;
  }>('SELECT * FROM return_items WHERE return_id = ? ORDER BY id', [id]);
  return {
    ...mapReturn(row),
    items: items.map(
      (i): ReturnItem => ({
        id: i.id,
        returnId: i.return_id,
        sourceItemId: i.source_item_id,
        productId: i.product_id,
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        unitPrice: i.unit_price,
        total: i.total,
        tax: i.tax,
        costPrice: i.cost_price,
        restock: i.restock === 1,
        factor: i.factor > 0 ? i.factor : 1,
      }),
    ),
  };
}

export async function listReturns(
  db: Db,
  q: { from?: string | null; to?: string | null; side?: ReturnSide; saleId?: number; purchaseId?: number; search?: string; limit?: number } = {},
): Promise<ReturnDoc[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.from) {
    where.push('r.created_at >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('r.created_at < ?');
    params.push(q.to);
  }
  if (q.side) {
    where.push('r.side = ?');
    params.push(q.side);
  }
  if (q.saleId != null) {
    where.push('r.sale_id = ?');
    params.push(q.saleId);
  }
  if (q.purchaseId != null) {
    where.push('r.purchase_id = ?');
    params.push(q.purchaseId);
  }
  const s = q.search?.trim();
  if (s) {
    where.push('(r.number LIKE ? OR p.name LIKE ? OR s.number LIKE ? OR pu.number LIKE ?)');
    params.push(`%${s}%`, `%${s}%`, `%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 300);
  const rows = await db.getAllAsync<ReturnRow>(
    `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
    params,
  );
  return rows.map(mapReturn);
}
