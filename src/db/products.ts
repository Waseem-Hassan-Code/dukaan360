import { notifyChange } from './changes';
import type { Db, Product, ProductInput, SqlValue, StockMovement, StockReason } from './types';
import { barcodeVariants, INTERNAL_PREFIX, internalEan13, internalSequence } from '../lib/barcode';
import { nowIso } from '../lib/dates';
import { roundQty } from '../lib/money';

type Row = {
  id: number;
  name: string;
  sku: string | null;
  barcode: string | null;
  category_id: number | null;
  category_name: string | null;
  category_color: string | null;
  unit: string;
  cost_price: number;
  retail_price: number;
  wholesale_price: number | null;
  wholesale_min_qty: number;
  tax_rate: number | null;
  track_stock: number;
  stock_qty: number;
  reorder_level: number;
  active: number;
  created_at: string;
  updated_at: string;
};

const SELECT = `SELECT p.*, c.name AS category_name, c.color AS category_color
                  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

export function mapProduct(r: Row): Product {
  return {
    id: r.id,
    name: r.name,
    sku: r.sku,
    barcode: r.barcode,
    categoryId: r.category_id,
    categoryName: r.category_name,
    categoryColor: r.category_color,
    unit: r.unit,
    costPrice: r.cost_price,
    retailPrice: r.retail_price,
    wholesalePrice: r.wholesale_price,
    wholesaleMinQty: r.wholesale_min_qty,
    taxRate: r.tax_rate,
    trackStock: r.track_stock === 1,
    stockQty: roundQty(r.stock_qty),
    reorderLevel: r.reorder_level,
    active: r.active === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type StockFilter = 'all' | 'low' | 'out';

export type ProductQuery = {
  search?: string;
  categoryId?: number | null;
  stock?: StockFilter;
  includeInactive?: boolean;
  limit?: number;
};

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function listProducts(db: Db, q: ProductQuery = {}): Promise<Product[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (!q.includeInactive) where.push('p.active = 1');
  if (q.categoryId != null) {
    where.push('p.category_id = ?');
    params.push(q.categoryId);
  }
  if (q.stock === 'low') where.push('p.track_stock = 1 AND p.stock_qty > 0 AND p.stock_qty <= p.reorder_level');
  if (q.stock === 'out') where.push('p.track_stock = 1 AND p.stock_qty <= 0');
  const search = q.search?.trim();
  if (search) {
    const like = `%${escapeLike(search)}%`;
    where.push(`(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\' OR p.barcode LIKE ? ESCAPE '\\')`);
    params.push(like, like, `${escapeLike(search)}%`);
  }
  const sql = `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
               ORDER BY ${search ? `CASE WHEN p.barcode = ? OR p.sku = ? THEN 0 WHEN p.name LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END,` : ''}
                        p.name COLLATE NOCASE
               LIMIT ?`;
  if (search) params.push(search, search, `${escapeLike(search)}%`);
  params.push(q.limit ?? 500);
  const rows = await db.getAllAsync<Row>(sql, params);
  return rows.map(mapProduct);
}

export async function getProduct(db: Db, id: number): Promise<Product | null> {
  const row = await db.getFirstAsync<Row>(`${SELECT} WHERE p.id = ?`, [id]);
  return row ? mapProduct(row) : null;
}

/** Looks a scanned code up by barcode (UPC/EAN variants), then by SKU. */
export async function findByCode(db: Db, code: string): Promise<Product | null> {
  const variants = barcodeVariants(code);
  if (!variants[0]) return null;
  const marks = variants.map(() => '?').join(',');
  const row = await db.getFirstAsync<Row>(
    `${SELECT} WHERE p.active = 1 AND (p.barcode IN (${marks}) OR p.sku = ?) ORDER BY p.barcode IN (${marks}) DESC LIMIT 1`,
    [...variants, variants[0], ...variants],
  );
  return row ? mapProduct(row) : null;
}

export async function barcodeTaken(db: Db, barcode: string, exceptId?: number): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: number }>('SELECT id FROM products WHERE barcode = ? AND id != ?', [
    barcode,
    exceptId ?? -1,
  ]);
  return row != null;
}

/** Next free in-store EAN-13 (prefix 200). */
export async function nextInternalBarcode(db: Db): Promise<string> {
  const row = await db.getFirstAsync<{ code: string | null }>(
    `SELECT MAX(barcode) AS code FROM products WHERE barcode LIKE ? AND length(barcode) = 13`,
    [`${INTERNAL_PREFIX}%`],
  );
  let seq = (row?.code ? internalSequence(row.code) ?? 0 : 0) + 1;
  // Guard against a hand-typed code in the way.
  for (let i = 0; i < 50; i++) {
    const code = internalEan13(seq);
    if (!(await barcodeTaken(db, code))) return code;
    seq += 1;
  }
  return internalEan13(seq);
}

function clean(input: ProductInput): ProductInput {
  const name = input.name.trim();
  if (!name) throw new Error('Product name is required');
  if (input.retailPrice < 0 || input.costPrice < 0) throw new Error('Prices cannot be negative');
  return {
    ...input,
    name,
    sku: input.sku?.trim() || null,
    barcode: input.barcode?.trim() || null,
    wholesalePrice: input.wholesalePrice != null && input.wholesalePrice > 0 ? input.wholesalePrice : null,
    wholesaleMinQty: Math.max(0, roundQty(input.wholesaleMinQty || 0)),
    reorderLevel: Math.max(0, roundQty(input.reorderLevel || 0)),
  };
}

export async function createProduct(db: Db, input: ProductInput, openingStock = 0): Promise<number> {
  const p = clean(input);
  if (p.barcode && (await barcodeTaken(db, p.barcode))) throw new Error('Another product already uses this barcode');
  const now = nowIso();
  let id = 0;
  await db.withTransactionAsync(async () => {
    const res = await db.runAsync(
      `INSERT INTO products (name, sku, barcode, category_id, unit, cost_price, retail_price, wholesale_price,
                             wholesale_min_qty, tax_rate, track_stock, stock_qty, reorder_level, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        p.name,
        p.sku,
        p.barcode,
        p.categoryId,
        p.unit,
        p.costPrice,
        p.retailPrice,
        p.wholesalePrice,
        p.wholesaleMinQty,
        p.taxRate,
        p.trackStock ? 1 : 0,
        p.trackStock ? roundQty(openingStock) : 0,
        p.reorderLevel,
        now,
        now,
      ],
    );
    id = res.lastInsertRowId;
    if (p.trackStock && openingStock !== 0) {
      await db.runAsync(
        `INSERT INTO stock_movements (product_id, qty_change, reason, note, created_at) VALUES (?, ?, 'opening', NULL, ?)`,
        [id, roundQty(openingStock), now],
      );
    }
  });
  notifyChange('products', 'stock');
  return id;
}

export async function updateProduct(db: Db, id: number, input: ProductInput): Promise<void> {
  const p = clean(input);
  if (p.barcode && (await barcodeTaken(db, p.barcode, id))) throw new Error('Another product already uses this barcode');
  await db.runAsync(
    `UPDATE products SET name = ?, sku = ?, barcode = ?, category_id = ?, unit = ?, cost_price = ?, retail_price = ?,
            wholesale_price = ?, wholesale_min_qty = ?, tax_rate = ?, track_stock = ?, reorder_level = ?, updated_at = ?
      WHERE id = ?`,
    [
      p.name,
      p.sku,
      p.barcode,
      p.categoryId,
      p.unit,
      p.costPrice,
      p.retailPrice,
      p.wholesalePrice,
      p.wholesaleMinQty,
      p.taxRate,
      p.trackStock ? 1 : 0,
      p.reorderLevel,
      nowIso(),
      id,
    ],
  );
  notifyChange('products');
}

/**
 * Products that appear on past sales are archived (kept for receipts and
 * reports); others are deleted. Returns what happened.
 */
export async function removeProduct(db: Db, id: number): Promise<'archived' | 'deleted'> {
  const used = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sale_items WHERE product_id = ?', [id]);
  if ((used?.n ?? 0) > 0) {
    await db.runAsync('UPDATE products SET active = 0, barcode = NULL, updated_at = ? WHERE id = ?', [nowIso(), id]);
    notifyChange('products');
    return 'archived';
  }
  await db.runAsync('DELETE FROM products WHERE id = ?', [id]);
  notifyChange('products', 'stock');
  return 'deleted';
}

/** Adds (positive) or removes (negative) stock and records why. */
export async function adjustStock(
  db: Db,
  productId: number,
  change: number,
  reason: Exclude<StockReason, 'sale' | 'opening'>,
  note?: string,
): Promise<void> {
  const qty = roundQty(change);
  if (qty === 0) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE products SET stock_qty = stock_qty + ?, updated_at = ? WHERE id = ?', [qty, nowIso(), productId]);
    await db.runAsync(
      'INSERT INTO stock_movements (product_id, qty_change, reason, note, created_at) VALUES (?, ?, ?, ?, ?)',
      [productId, qty, reason, note?.trim() || null, nowIso()],
    );
  });
  notifyChange('products', 'stock');
}

/** Sets stock to a counted figure, recording the difference. */
export async function setCountedStock(db: Db, productId: number, counted: number, note?: string): Promise<void> {
  const p = await getProduct(db, productId);
  if (!p) return;
  const diff = roundQty(counted - p.stockQty);
  if (diff === 0) return;
  await adjustStock(db, productId, diff, 'count', note);
}

type MovementRow = {
  id: number;
  product_id: number;
  qty_change: number;
  reason: StockReason;
  ref_type: string | null;
  ref_id: number | null;
  note: string | null;
  created_at: string;
};

export async function listMovements(db: Db, productId: number, limit = 30): Promise<StockMovement[]> {
  const rows = await db.getAllAsync<MovementRow>(
    'SELECT * FROM stock_movements WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [productId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    qtyChange: r.qty_change,
    reason: r.reason,
    refType: r.ref_type,
    refId: r.ref_id,
    note: r.note,
    createdAt: r.created_at,
  }));
}

export async function countProducts(db: Db): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM products WHERE active = 1', []);
  return row?.n ?? 0;
}
