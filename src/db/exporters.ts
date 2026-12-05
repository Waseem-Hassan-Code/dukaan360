import type { Db } from './types';
import { csvDateTime, csvMoney, toCsv } from '../lib/csv';
import { roundQty } from '../lib/money';

export type ExportKind = 'sales' | 'saleItems' | 'products' | 'accounts' | 'purchases' | 'expenses' | 'payments' | 'stock';

export const EXPORTS: Array<{ kind: ExportKind; title: string; hint: string; dated: boolean }> = [
  { kind: 'sales', title: 'Sales bills', hint: 'One row per bill: totals, tax, cost, profit, payment', dated: true },
  { kind: 'saleItems', title: 'Sold items', hint: 'One row per item sold, with price, cost and profit', dated: true },
  { kind: 'purchases', title: 'Purchases', hint: 'Supplier bills with paid and balance', dated: true },
  { kind: 'expenses', title: 'Expenses', hint: 'Every expense with category and method', dated: true },
  { kind: 'payments', title: 'Account payments', hint: 'Money received from and paid to accounts', dated: true },
  { kind: 'stock', title: 'Stock movements', hint: 'Every stock change with its reason', dated: true },
  { kind: 'products', title: 'Products and stock', hint: 'Prices, cost, stock and stock value today', dated: false },
  { kind: 'accounts', title: 'Customers and suppliers', hint: 'Contact details and balances today', dated: false },
];

/** A CSV file's text for one data set (dated sets use the ISO range, end exclusive). */
export async function exportCsv(db: Db, kind: ExportKind, decimals: number, from = '0000', to = '9999'): Promise<{ csv: string; rows: number }> {
  const m = (v: number | null | undefined) => csvMoney(v, decimals);
  switch (kind) {
    case 'sales': {
      const rows = await db.getAllAsync<{
        number: string; created_at: string; kind: string; status: string; customer: string | null; subtotal: number; discount: number;
        tax: number; total: number; cost: number; paid: number; change_due: number; payment_method: string; item_count: number;
      }>(
        `SELECT s.number, s.created_at, s.kind, s.status, COALESCE(p.name, s.customer_name) AS customer, s.subtotal, s.discount,
                s.tax, s.total, s.cost, s.paid, s.change_due, s.payment_method, s.item_count
           FROM sales s LEFT JOIN parties p ON p.id = s.party_id
          WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Bill no.', 'Date', 'Type', 'Status', 'Customer', 'Items', 'Subtotal', 'Discount', 'Tax', 'Total', 'Cost', 'Profit', 'Paid', 'Change', 'Method'],
          rows.map((r) => [
            r.number, csvDateTime(r.created_at), r.kind, r.status, r.customer ?? 'Walk-in', roundQty(r.item_count), m(r.subtotal), m(r.discount),
            m(r.tax), m(r.total), m(r.cost), m(r.total - r.tax - r.cost), m(r.paid), m(r.change_due), r.payment_method,
          ]),
        ),
      };
    }
    case 'saleItems': {
      const rows = await db.getAllAsync<{
        number: string; created_at: string; name: string; barcode: string | null; unit: string; qty: number; factor: number;
        unit_price: number; discount: number; tax: number; total: number; cost_price: number;
      }>(
        `SELECT s.number, s.created_at, i.name, i.barcode, i.unit, i.qty, i.factor, i.unit_price, i.discount, i.tax, i.total, i.cost_price
           FROM sale_items i JOIN sales s ON s.id = i.sale_id
          WHERE s.status = 'completed' AND s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at, i.id`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Bill no.', 'Date', 'Product', 'Barcode', 'Unit', 'Qty', 'Pieces', 'Unit price', 'Discount', 'Tax', 'Total', 'Cost', 'Profit'],
          rows.map((r) => [
            r.number, csvDateTime(r.created_at), r.name, r.barcode, r.unit, roundQty(r.qty), roundQty(r.qty * r.factor), m(r.unit_price),
            m(r.discount), m(r.tax), m(r.total), m(Math.round(r.cost_price * r.qty)), m(r.total - r.tax - Math.round(r.cost_price * r.qty)),
          ]),
        ),
      };
    }
    case 'purchases': {
      const rows = await db.getAllAsync<{
        number: string; created_at: string; supplier: string | null; supplier_ref: string | null; subtotal: number; discount: number;
        total: number; paid: number; payment_method: string;
      }>(
        `SELECT pu.number, pu.created_at, p.name AS supplier, pu.supplier_ref, pu.subtotal, pu.discount, pu.total, pu.paid, pu.payment_method
           FROM purchases pu LEFT JOIN parties p ON p.id = pu.party_id
          WHERE pu.created_at >= ? AND pu.created_at < ? ORDER BY pu.created_at`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Purchase no.', 'Date', 'Supplier', 'Supplier bill no.', 'Subtotal', 'Discount', 'Total', 'Paid', 'Unpaid', 'Method'],
          rows.map((r) => [
            r.number, csvDateTime(r.created_at), r.supplier, r.supplier_ref, m(r.subtotal), m(r.discount), m(r.total), m(r.paid),
            m(Math.max(0, r.total - r.paid)), r.payment_method,
          ]),
        ),
      };
    }
    case 'expenses': {
      const rows = await db.getAllAsync<{ spent_at: string; category: string; amount: number; method: string; paid_to: string | null; note: string | null }>(
        `SELECT spent_at, category, amount, method, paid_to, note FROM expenses WHERE spent_at >= ? AND spent_at < ? ORDER BY spent_at`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Date', 'Category', 'Amount', 'Method', 'Paid to', 'Note'],
          rows.map((r) => [csvDateTime(r.spent_at), r.category, m(r.amount), r.method, r.paid_to, r.note]),
        ),
      };
    }
    case 'payments': {
      const rows = await db.getAllAsync<{ created_at: string; name: string; type: string; amount: number; method: string | null; note: string | null }>(
        `SELECT l.created_at, p.name, l.type, l.amount, l.method, l.note FROM party_ledger l JOIN parties p ON p.id = l.party_id
          WHERE l.type IN ('payment_in','payment_out') AND l.created_at >= ? AND l.created_at < ? ORDER BY l.created_at`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Date', 'Account', 'Direction', 'Amount', 'Method', 'Note'],
          rows.map((r) => [csvDateTime(r.created_at), r.name, r.type === 'payment_in' ? 'Received' : 'Paid', m(Math.abs(r.amount)), r.method, r.note]),
        ),
      };
    }
    case 'stock': {
      const rows = await db.getAllAsync<{ created_at: string; name: string; unit: string; qty_change: number; reason: string; note: string | null }>(
        `SELECT m.created_at, p.name, p.unit, m.qty_change, m.reason, m.note FROM stock_movements m JOIN products p ON p.id = m.product_id
          WHERE m.created_at >= ? AND m.created_at < ? ORDER BY m.created_at, m.id`,
        [from, to],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Date', 'Product', 'Unit', 'Change', 'Reason', 'Note'],
          rows.map((r) => [csvDateTime(r.created_at), r.name, r.unit, roundQty(r.qty_change), r.reason, r.note]),
        ),
      };
    }
    case 'products': {
      const rows = await db.getAllAsync<{
        name: string; sku: string | null; barcode: string | null; category: string | null; unit: string; cost_price: number; retail_price: number;
        wholesale_price: number | null; tax_rate: number | null; track_stock: number; stock_qty: number; reorder_level: number;
      }>(
        `SELECT p.name, p.sku, p.barcode, c.name AS category, p.unit, p.cost_price, p.retail_price, p.wholesale_price, p.tax_rate,
                p.track_stock, p.stock_qty, p.reorder_level
           FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.active = 1 ORDER BY p.name COLLATE NOCASE`,
        [],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Product', 'SKU', 'Barcode', 'Category', 'Unit', 'Cost', 'Retail price', 'Wholesale price', 'Tax %', 'Stock', 'Reorder at', 'Stock value at cost'],
          rows.map((r) => [
            r.name, r.sku, r.barcode, r.category, r.unit, m(r.cost_price), m(r.retail_price), m(r.wholesale_price),
            r.tax_rate == null ? '' : r.tax_rate / 100, r.track_stock ? roundQty(r.stock_qty) : '', r.track_stock ? roundQty(r.reorder_level) : '',
            r.track_stock ? m(Math.round(Math.max(0, r.stock_qty) * r.cost_price)) : '',
          ]),
        ),
      };
    }
    case 'accounts': {
      const rows = await db.getAllAsync<{ name: string; kind: string; phone: string | null; area: string | null; address: string | null; balance: number; credit_limit: number | null }>(
        `SELECT p.name, p.kind, p.phone, p.area, p.address, p.credit_limit,
                COALESCE((SELECT SUM(l.amount) FROM party_ledger l WHERE l.party_id = p.id), 0) AS balance
           FROM parties p WHERE p.active = 1 ORDER BY p.name COLLATE NOCASE`,
        [],
      );
      return {
        rows: rows.length,
        csv: toCsv(
          ['Name', 'Type', 'Phone', 'Area', 'Address', 'To receive', 'To pay', 'Credit limit'],
          rows.map((r) => [
            r.name, r.kind, r.phone, r.area, r.address, r.balance > 0 ? m(r.balance) : '', r.balance < 0 ? m(-r.balance) : '', m(r.credit_limit),
          ]),
        ),
      };
    }
  }
}
