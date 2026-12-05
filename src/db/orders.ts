import { notifyChange } from './changes';
import type { Db, Order, OrderItem, OrderStatus, OrderType, OrderWithItems, SqlValue } from './types';
import type { CartTotals, SaleKind } from '../lib/cart';
import { nowIso } from '../lib/dates';

export type SaveOrderInput = {
  type: OrderType;
  totals: CartTotals;
  kind: SaleKind;
  partyId?: number | null;
  customerName?: string;
  area?: string | null;
  /** Delivery date (orders) or valid-until date (quotes), YYYY-MM-DD. */
  dueDate?: string | null;
  note?: string;
  numberPrefix: string;
};

/** Saves the current cart as a quotation or a booked order. Nothing leaves stock yet. */
export async function saveOrder(db: Db, input: SaveOrderInput): Promise<number> {
  const t = input.totals;
  if (t.lines.length === 0) throw new Error('The cart is empty');
  if (input.type === 'order' && input.partyId == null) throw new Error('Choose the customer or shop for this order');
  const now = nowIso();
  let id = 0;
  await db.withTransactionAsync(async () => {
    let area = input.area?.trim() || null;
    if (!area && input.partyId != null) {
      const p = await db.getFirstAsync<{ area: string | null }>('SELECT area FROM parties WHERE id = ?', [input.partyId]);
      area = p?.area ?? null;
    }
    const seq = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) + 1 AS n FROM orders WHERE type = ?', [input.type]);
    const number = `${input.numberPrefix}${String(seq?.n ?? 1).padStart(6, '0')}`;
    const res = await db.runAsync(
      `INSERT INTO orders (number, type, status, party_id, customer_name, area, kind, subtotal, discount, tax, total, item_count,
                           note, due_date, created_at, updated_at)
       VALUES (?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        number,
        input.type,
        input.partyId ?? null,
        input.customerName?.trim() || null,
        area,
        input.kind,
        t.subtotal,
        t.discountTotal,
        t.taxTotal,
        t.total,
        t.itemCount,
        input.note?.trim() || null,
        input.dueDate || null,
        now,
        now,
      ],
    );
    id = res.lastInsertRowId;
    for (const l of t.lines) {
      await db.runAsync(
        `INSERT INTO order_items (order_id, product_id, name, unit, qty, unit_price, discount, tax_rate, total, pack_id, factor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, l.productId, l.name, l.unit, l.qty, l.unitPrice, l.lineDiscount + l.cartDiscount, l.taxRate, l.total, l.packId, l.factor],
      );
    }
  });
  notifyChange('orders');
  return id;
}

type OrderRow = {
  id: number;
  number: string;
  type: OrderType;
  status: OrderStatus;
  party_id: number | null;
  party_name: string | null;
  customer_name: string | null;
  area: string | null;
  kind: SaleKind;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  item_count: number;
  note: string | null;
  due_date: string | null;
  sale_id: number | null;
  sale_number: string | null;
  created_at: string;
};

const SELECT = `SELECT o.*, p.name AS party_name, s.number AS sale_number
                  FROM orders o
                  LEFT JOIN parties p ON p.id = o.party_id
                  LEFT JOIN sales s ON s.id = o.sale_id`;

const mapOrder = (r: OrderRow): Order => ({
  id: r.id,
  number: r.number,
  type: r.type,
  status: r.status,
  partyId: r.party_id,
  partyName: r.party_name,
  customerName: r.customer_name,
  area: r.area,
  kind: r.kind,
  subtotal: r.subtotal,
  discount: r.discount,
  tax: r.tax,
  total: r.total,
  itemCount: r.item_count,
  note: r.note,
  dueDate: r.due_date,
  saleId: r.sale_id,
  saleNumber: r.sale_number,
  createdAt: r.created_at,
});

export async function listOrders(
  db: Db,
  q: { type?: OrderType; status?: OrderStatus | 'all'; area?: string | null; search?: string; partyId?: number; limit?: number } = {},
): Promise<Order[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.type) {
    where.push('o.type = ?');
    params.push(q.type);
  }
  if (q.status && q.status !== 'all') {
    where.push('o.status = ?');
    params.push(q.status);
  }
  if (q.area) {
    where.push('o.area = ? COLLATE NOCASE');
    params.push(q.area);
  }
  if (q.partyId != null) {
    where.push('o.party_id = ?');
    params.push(q.partyId);
  }
  const s = q.search?.trim();
  if (s) {
    where.push('(o.number LIKE ? OR p.name LIKE ? OR o.customer_name LIKE ? OR o.area LIKE ?)');
    params.push(`%${s}%`, `%${s}%`, `%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 500);
  const rows = await db.getAllAsync<OrderRow>(
    `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE o.status WHEN 'open' THEN 0 ELSE 1 END, COALESCE(o.due_date, '9999') , o.created_at DESC
     LIMIT ?`,
    params,
  );
  return rows.map(mapOrder);
}

export async function getOrder(db: Db, id: number): Promise<OrderWithItems | null> {
  const row = await db.getFirstAsync<OrderRow>(`${SELECT} WHERE o.id = ?`, [id]);
  if (!row) return null;
  const items = await db.getAllAsync<{
    id: number;
    order_id: number;
    product_id: number | null;
    name: string;
    unit: string;
    qty: number;
    unit_price: number;
    discount: number;
    tax_rate: number;
    total: number;
    pack_id: number | null;
    factor: number;
  }>('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', [id]);
  return {
    ...mapOrder(row),
    items: items.map(
      (i): OrderItem => ({
        id: i.id,
        orderId: i.order_id,
        productId: i.product_id,
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        unitPrice: i.unit_price,
        discount: i.discount,
        taxRate: i.tax_rate,
        total: i.total,
        packId: i.pack_id ?? null,
        factor: i.factor > 0 ? i.factor : 1,
      }),
    ),
  };
}

export async function setOrderStatus(db: Db, id: number, status: 'open' | 'cancelled'): Promise<void> {
  await db.runAsync(`UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status <> 'delivered'`, [status, nowIso(), id]);
  notifyChange('orders');
}

export type OrderCounts = { openOrders: number; openQuotes: number; dueToday: number; openOrderValue: number };

export async function orderCounts(db: Db, todayKey: string): Promise<OrderCounts> {
  const row = await db.getFirstAsync<{ o: number; q: number; d: number; v: number }>(
    `SELECT COALESCE(SUM(CASE WHEN type = 'order' THEN 1 ELSE 0 END), 0) AS o,
            COALESCE(SUM(CASE WHEN type = 'quote' THEN 1 ELSE 0 END), 0) AS q,
            COALESCE(SUM(CASE WHEN type = 'order' AND due_date IS NOT NULL AND due_date <= ? THEN 1 ELSE 0 END), 0) AS d,
            COALESCE(SUM(CASE WHEN type = 'order' THEN total ELSE 0 END), 0) AS v
       FROM orders WHERE status = 'open'`,
    [todayKey],
  );
  return { openOrders: row?.o ?? 0, openQuotes: row?.q ?? 0, dueToday: row?.d ?? 0, openOrderValue: row?.v ?? 0 };
}
