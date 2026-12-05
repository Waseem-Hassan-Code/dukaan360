import { notifyChange } from './changes';
import type { BillMethod, Db, PaymentMethod, Sale, SaleItem, SaleWithItems, SqlValue } from './types';
import { partyBalance } from './parties';
import { moveStock } from './stock';
import { balanceAfterSale } from '../lib/credit';
import type { CartTotals, SaleKind, TaxMode } from '../lib/cart';
import { nowIso } from '../lib/dates';
import type { Money } from '../lib/money';

type SaleRow = {
  id: number;
  number: string;
  kind: SaleKind;
  status: 'completed' | 'voided';
  currency: string;
  tax_mode: TaxMode;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  cost: number;
  paid: number;
  change_due: number;
  payment_method: BillMethod;
  customer_name: string | null;
  note: string | null;
  item_count: number;
  created_at: string;
  party_id: number | null;
  party_name?: string | null;
  staff_name?: string | null;
  previous_balance: number | null;
  balance_after: number | null;
};

type ItemRow = {
  id: number;
  sale_id: number;
  product_id: number | null;
  name: string;
  barcode: string | null;
  unit: string;
  qty: number;
  unit_price: number;
  price_tier: SaleItem['priceTier'];
  discount: number;
  tax_rate: number;
  tax: number;
  total: number;
  cost_price: number;
  pack_id?: number | null;
  factor?: number | null;
};

const mapSale = (r: SaleRow): Sale => ({
  id: r.id,
  number: r.number,
  kind: r.kind,
  status: r.status,
  currency: r.currency,
  taxMode: r.tax_mode,
  subtotal: r.subtotal,
  discount: r.discount,
  tax: r.tax,
  total: r.total,
  cost: r.cost,
  paid: r.paid,
  changeDue: r.change_due,
  paymentMethod: r.payment_method,
  customerName: r.customer_name,
  note: r.note,
  itemCount: r.item_count,
  createdAt: r.created_at,
  partyId: r.party_id ?? null,
  partyName: r.party_name ?? null,
  staffName: r.staff_name ?? null,
  previousBalance: r.previous_balance ?? null,
  balanceAfter: r.balance_after ?? null,
});

const SALE_SELECT =
  'SELECT s.*, p.name AS party_name, st.name AS staff_name FROM sales s LEFT JOIN parties p ON p.id = s.party_id LEFT JOIN staff st ON st.id = s.staff_id';

const mapItem = (r: ItemRow): SaleItem => ({
  id: r.id,
  saleId: r.sale_id,
  productId: r.product_id,
  name: r.name,
  barcode: r.barcode,
  unit: r.unit,
  qty: r.qty,
  unitPrice: r.unit_price,
  priceTier: r.price_tier,
  discount: r.discount,
  taxRate: r.tax_rate,
  tax: r.tax,
  total: r.total,
  costPrice: r.cost_price,
  packId: r.pack_id ?? null,
  factor: r.factor && r.factor > 0 ? r.factor : 1,
});

export type CompleteSaleInput = {
  kind: SaleKind;
  currency: string;
  taxMode: TaxMode;
  paymentMethod: PaymentMethod;
  /**
   * Walk-in: cash handed over (change is given back) or, for other methods, ignored (the total is paid).
   * Credit account: the amount actually received now, from 0 (all on credit) upwards.
   */
  paid: Money;
  /** Charge the sale to this customer's running account. */
  partyId?: number | null;
  /** The quotation/order being delivered; it is marked delivered. */
  orderId?: number | null;
  customerName?: string;
  note?: string;
  numberPrefix: string;
};

export function formatSaleNumber(prefix: string, n: number): string {
  return `${prefix}${String(n).padStart(6, '0')}`;
}

/**
 * Saves a sale with its lines and takes the sold quantities out of stock,
 * all in one transaction. Returns the new sale id.
 */
export async function completeSale(db: Db, totals: CartTotals, input: CompleteSaleInput): Promise<number> {
  if (totals.lines.length === 0) throw new Error('The cart is empty');
  const partyId = input.partyId ?? null;
  if (partyId == null && input.paymentMethod === 'cash' && input.paid < totals.total) {
    throw new Error('Cash received is less than the total');
  }
  if (partyId != null && input.paid < 0) throw new Error('Amount received cannot be negative');
  const now = nowIso();
  const paid = partyId != null ? input.paid : input.paymentMethod === 'cash' ? input.paid : totals.total;
  const change = partyId != null ? 0 : Math.max(0, paid - totals.total);
  const method: BillMethod = partyId != null && paid === 0 ? 'credit' : input.paymentMethod;
  let saleId = 0;

  await db.withTransactionAsync(async () => {
    const previous = partyId != null ? await partyBalance(db, partyId) : null;
    const after = previous != null ? balanceAfterSale(previous, totals.total, paid) : null;
    const seq = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM sales', []);
    const number = formatSaleNumber(input.numberPrefix, seq?.n ?? 1);
    const res = await db.runAsync(
      `INSERT INTO sales (number, kind, status, currency, tax_mode, subtotal, discount, tax, total, cost, paid, change_due,
                          payment_method, customer_name, note, item_count, created_at, party_id, previous_balance, balance_after)
       VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        number,
        input.kind,
        input.currency,
        input.taxMode,
        totals.subtotal,
        totals.discountTotal,
        totals.taxTotal,
        totals.total,
        totals.cost,
        paid,
        change,
        method,
        input.customerName?.trim() || null,
        input.note?.trim() || null,
        totals.itemCount,
        now,
        partyId,
        previous,
        after,
      ],
    );
    saleId = res.lastInsertRowId;

    if (input.orderId != null) {
      await db.runAsync('UPDATE sales SET order_id = ? WHERE id = ?', [input.orderId, saleId]);
      await db.runAsync(`UPDATE orders SET status = 'delivered', sale_id = ?, updated_at = ? WHERE id = ? AND status = 'open'`, [
        saleId,
        now,
        input.orderId,
      ]);
    }

    if (partyId != null) {
      await db.runAsync(
        `INSERT INTO party_ledger (party_id, type, amount, ref_type, ref_id, created_at) VALUES (?, 'sale', ?, 'sale', ?, ?)`,
        [partyId, totals.total, saleId, now],
      );
      if (paid > 0) {
        await db.runAsync(
          `INSERT INTO party_ledger (party_id, type, amount, method, ref_type, ref_id, created_at)
           VALUES (?, 'payment_in', ?, ?, 'sale', ?, ?)`,
          [partyId, -paid, input.paymentMethod, saleId, now],
        );
      }
    }

    for (const l of totals.lines) {
      await db.runAsync(
        `INSERT INTO sale_items (sale_id, product_id, name, barcode, unit, qty, unit_price, price_tier, discount, tax_rate,
                                 tax, total, cost_price, pack_id, factor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          saleId,
          l.productId,
          l.name,
          l.barcode,
          l.unit,
          l.qty,
          l.unitPrice,
          l.tier,
          l.lineDiscount + l.cartDiscount,
          l.taxRate,
          l.tax,
          l.total,
          l.costPrice,
          l.packId,
          l.factor,
        ],
      );
      await moveStock(db, { productId: l.productId, qty: -l.qty * l.factor, reason: 'sale', refType: 'sale', refId: saleId, now });
    }
  });

  notifyChange('sales', 'products', 'stock', 'parties', 'payments', 'orders');
  return saleId;
}

export async function getSale(db: Db, id: number): Promise<SaleWithItems | null> {
  const row = await db.getFirstAsync<SaleRow>(`${SALE_SELECT} WHERE s.id = ?`, [id]);
  if (!row) return null;
  const items = await db.getAllAsync<ItemRow>('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id', [id]);
  return { ...mapSale(row), items: items.map(mapItem) };
}

export type SalesQuery = { from?: string | null; to?: string | null; search?: string; partyId?: number; limit?: number };

export async function listSales(db: Db, q: SalesQuery = {}): Promise<Sale[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.from) {
    where.push('s.created_at >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('s.created_at < ?');
    params.push(q.to);
  }
  if (q.partyId != null) {
    where.push('s.party_id = ?');
    params.push(q.partyId);
  }
  const s = q.search?.trim();
  if (s) {
    where.push('(s.number LIKE ? OR s.customer_name LIKE ? OR p.name LIKE ?)');
    params.push(`%${s}%`, `%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 300);
  const rows = await db.getAllAsync<SaleRow>(
    `${SALE_SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
    params,
  );
  return rows.map(mapSale);
}
