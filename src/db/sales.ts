import { notifyChange } from './changes';
import type { Db, PaymentMethod, Sale, SaleItem, SaleWithItems, SqlValue } from './types';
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
  payment_method: PaymentMethod;
  customer_name: string | null;
  note: string | null;
  item_count: number;
  created_at: string;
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
});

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
});

export type CompleteSaleInput = {
  kind: SaleKind;
  currency: string;
  taxMode: TaxMode;
  paymentMethod: PaymentMethod;
  paid: Money;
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
  if (input.paymentMethod === 'cash' && input.paid < totals.total) throw new Error('Cash received is less than the total');
  const now = nowIso();
  const paid = input.paymentMethod === 'cash' ? input.paid : totals.total;
  const change = Math.max(0, paid - totals.total);
  let saleId = 0;

  await db.withTransactionAsync(async () => {
    const seq = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM sales', []);
    const number = formatSaleNumber(input.numberPrefix, seq?.n ?? 1);
    const res = await db.runAsync(
      `INSERT INTO sales (number, kind, status, currency, tax_mode, subtotal, discount, tax, total, cost, paid, change_due,
                          payment_method, customer_name, note, item_count, created_at)
       VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        input.paymentMethod,
        input.customerName?.trim() || null,
        input.note?.trim() || null,
        totals.itemCount,
        now,
      ],
    );
    saleId = res.lastInsertRowId;

    for (const l of totals.lines) {
      await db.runAsync(
        `INSERT INTO sale_items (sale_id, product_id, name, barcode, unit, qty, unit_price, price_tier, discount, tax_rate,
                                 tax, total, cost_price)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        ],
      );
      const upd = await db.runAsync(
        'UPDATE products SET stock_qty = stock_qty - ?, updated_at = ? WHERE id = ? AND track_stock = 1',
        [l.qty, now, l.productId],
      );
      if (upd.changes > 0) {
        await db.runAsync(
          `INSERT INTO stock_movements (product_id, qty_change, reason, ref_type, ref_id, created_at)
           VALUES (?, ?, 'sale', 'sale', ?, ?)`,
          [l.productId, -l.qty, saleId, now],
        );
      }
    }
  });

  notifyChange('sales', 'products', 'stock');
  return saleId;
}

export async function getSale(db: Db, id: number): Promise<SaleWithItems | null> {
  const row = await db.getFirstAsync<SaleRow>('SELECT * FROM sales WHERE id = ?', [id]);
  if (!row) return null;
  const items = await db.getAllAsync<ItemRow>('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id', [id]);
  return { ...mapSale(row), items: items.map(mapItem) };
}

export type SalesQuery = { from?: string | null; to?: string | null; search?: string; limit?: number };

export async function listSales(db: Db, q: SalesQuery = {}): Promise<Sale[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.from) {
    where.push('created_at >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('created_at < ?');
    params.push(q.to);
  }
  const s = q.search?.trim();
  if (s) {
    where.push('(number LIKE ? OR customer_name LIKE ?)');
    params.push(`%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 300);
  const rows = await db.getAllAsync<SaleRow>(
    `SELECT * FROM sales${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
    params,
  );
  return rows.map(mapSale);
}
