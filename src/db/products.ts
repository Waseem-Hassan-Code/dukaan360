import { notifyChange } from './changes';
import type { Db, PackInput, Product, ProductInput, ProductPack, SqlValue, StockMovement, StockReason } from './types';
import { moveStock } from './stock';
import { barcodeVariants, INTERNAL_PREFIX, internalEan13, internalSequence } from '../lib/barcode';
import { nowIso } from '../lib/dates';
import { roundQty } from '../lib/money';
import { t } from '../i18n/core';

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
  track_expiry?: number;
};

type PackRow = {
  id: number;
  product_id: number;
  name: string;
  factor: number;
  barcode: string | null;
  retail_price: number | null;
  wholesale_price: number | null;
};

const mapPack = (r: PackRow): ProductPack => ({
  id: r.id,
  productId: r.product_id,
  name: r.name,
  factor: r.factor,
  barcode: r.barcode,
  retailPrice: r.retail_price,
  wholesalePrice: r.wholesale_price,
});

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
    trackExpiry: r.track_expiry === 1,
    packs: [],
  };
}

/** Loads the packs of the given products into them (one query). */
export async function attachPacks(db: Db, products: Product[]): Promise<Product[]> {
  if (products.length === 0) return products;
  const byId = new Map(products.map((p) => [p.id, p]));
  const rows =
    products.length <= 200
      ? await db.getAllAsync<PackRow>(
          `SELECT * FROM product_packs WHERE product_id IN (${products.map(() => '?').join(',')}) ORDER BY factor, id`,
          products.map((p) => p.id),
        )
      : await db.getAllAsync<PackRow>('SELECT * FROM product_packs ORDER BY factor, id', []);
  for (const r of rows) byId.get(r.product_id)?.packs.push(mapPack(r));
  return products;
}

export async function listPacks(db: Db, productId: number): Promise<ProductPack[]> {
  const rows = await db.getAllAsync<PackRow>('SELECT * FROM product_packs WHERE product_id = ? ORDER BY factor, id', [productId]);
  return rows.map(mapPack);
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
    where.push(
      `(p.name LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\' OR p.barcode LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM product_packs k WHERE k.product_id = p.id AND k.barcode = ?))`,
    );
    params.push(like, like, `${escapeLike(search)}%`, search);
  }
  const sql = `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
               ORDER BY ${search ? `CASE WHEN p.barcode = ? OR p.sku = ? THEN 0 WHEN p.name LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END,` : ''}
                        p.name COLLATE NOCASE
               LIMIT ?`;
  if (search) params.push(search, search, `${escapeLike(search)}%`);
  params.push(q.limit ?? 500);
  const rows = await db.getAllAsync<Row>(sql, params);
  return attachPacks(db, rows.map(mapProduct));
}

export async function getProduct(db: Db, id: number): Promise<Product | null> {
  const row = await db.getFirstAsync<Row>(`${SELECT} WHERE p.id = ?`, [id]);
  if (!row) return null;
  const [p] = await attachPacks(db, [mapProduct(row)]);
  return p;
}

/** Looks a scanned code up by barcode (UPC/EAN variants), then by SKU. Product codes only. */
export async function findByCode(db: Db, code: string): Promise<Product | null> {
  const hit = await lookupCode(db, code);
  return hit ? hit.product : null;
}

/**
 * What a scanned code points at: a product (by barcode, UPC/EAN variants, or
 * SKU), or one of its packs (a carton's own barcode).
 */
export async function lookupCode(db: Db, code: string): Promise<{ product: Product; pack: ProductPack | null } | null> {
  const variants = barcodeVariants(code);
  if (!variants[0]) return null;
  const marks = variants.map(() => '?').join(',');
  const row = await db.getFirstAsync<Row>(
    `${SELECT} WHERE p.active = 1 AND (p.barcode IN (${marks}) OR p.sku = ?) ORDER BY p.barcode IN (${marks}) DESC LIMIT 1`,
    [...variants, variants[0], ...variants],
  );
  if (row) {
    const [product] = await attachPacks(db, [mapProduct(row)]);
    return { product, pack: null };
  }
  const packRow = await db.getFirstAsync<PackRow>(
    `SELECT k.* FROM product_packs k JOIN products p ON p.id = k.product_id
      WHERE p.active = 1 AND k.barcode IN (${marks}) LIMIT 1`,
    variants,
  );
  if (!packRow) return null;
  const product = await getProduct(db, packRow.product_id);
  if (!product) return null;
  return { product, pack: product.packs.find((k) => k.id === packRow.id) ?? mapPack(packRow) };
}

/** True when a product (other than `exceptId`) or a pack (other than `exceptPackId`) already has this code. */
export async function barcodeTaken(db: Db, barcode: string, exceptId?: number, exceptPackId?: number): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: number }>('SELECT id FROM products WHERE barcode = ? AND id != ?', [
    barcode,
    exceptId ?? -1,
  ]);
  if (row) return true;
  const pack = await db.getFirstAsync<{ id: number }>('SELECT id FROM product_packs WHERE barcode = ? AND id != ?', [
    barcode,
    exceptPackId ?? -1,
  ]);
  return pack != null;
}

/** Next free in-store EAN-13 (prefix 200). */
export async function nextInternalBarcode(db: Db): Promise<string> {
  const row = await db.getFirstAsync<{ code: string | null }>(
    `SELECT MAX(code) AS code FROM (
       SELECT barcode AS code FROM products WHERE barcode LIKE ? AND length(barcode) = 13
       UNION ALL SELECT barcode FROM product_packs WHERE barcode LIKE ? AND length(barcode) = 13)`,
    [`${INTERNAL_PREFIX}%`, `${INTERNAL_PREFIX}%`],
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

/** Checks pack rows before anything is written. */
export function cleanPacks(packs: PackInput[], productBarcode: string | null): PackInput[] {
  const out = packs
    .map((k) => ({
      ...k,
      name: k.name.trim(),
      factor: roundQty(k.factor),
      barcode: k.barcode?.trim() || null,
      retailPrice: k.retailPrice != null && k.retailPrice > 0 ? k.retailPrice : null,
      wholesalePrice: k.wholesalePrice != null && k.wholesalePrice > 0 ? k.wholesalePrice : null,
    }))
    .filter((k) => k.name || k.factor);
  const names = new Set<string>();
  const codes = new Set<string>(productBarcode ? [productBarcode] : []);
  for (const k of out) {
    if (!k.name) throw new Error('Give each pack a name, e.g. Carton');
    if (!(k.factor > 1)) throw new Error(t('{name}: how many units are in it? (more than 1)', { name: k.name }));
    const key = k.name.toLowerCase();
    if (names.has(key)) throw new Error(t('Two packs are called {name}', { name: k.name }));
    names.add(key);
    if (k.barcode) {
      if (codes.has(k.barcode)) throw new Error(t('Barcode {code} is used twice on this product', { code: k.barcode }));
      codes.add(k.barcode);
    }
  }
  return out;
}

/** Replaces a product's packs with the given list (existing ids are updated in place). */
async function writePacks(db: Db, productId: number, packs: PackInput[], now: string): Promise<void> {
  const existing = await db.getAllAsync<{ id: number }>('SELECT id FROM product_packs WHERE product_id = ?', [productId]);
  const keep = new Set(packs.filter((k) => k.id != null).map((k) => k.id as number));
  for (const e of existing) if (!keep.has(e.id)) await db.runAsync('DELETE FROM product_packs WHERE id = ?', [e.id]);
  let sort = 0;
  for (const k of packs) {
    if (k.barcode && (await barcodeTaken(db, k.barcode, productId, k.id))) {
      throw new Error(t('Another product already uses barcode {code}', { code: k.barcode }));
    }
    if (k.id != null && existing.some((e) => e.id === k.id)) {
      await db.runAsync(
        'UPDATE product_packs SET name = ?, factor = ?, barcode = ?, retail_price = ?, wholesale_price = ?, sort = ? WHERE id = ?',
        [k.name, k.factor, k.barcode, k.retailPrice, k.wholesalePrice, sort, k.id],
      );
    } else {
      await db.runAsync(
        `INSERT INTO product_packs (product_id, name, factor, barcode, retail_price, wholesale_price, sort, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [productId, k.name, k.factor, k.barcode, k.retailPrice, k.wholesalePrice, sort, now],
      );
    }
    sort += 1;
  }
}

export async function createProduct(
  db: Db,
  input: ProductInput,
  openingStock = 0,
  packs: PackInput[] = [],
  openingBatch?: { batchNo: string | null; expiryDate: string | null } | null,
): Promise<number> {
  const p = clean(input);
  const packList = cleanPacks(packs, p.barcode);
  if (p.barcode && (await barcodeTaken(db, p.barcode))) throw new Error('Another product already uses this barcode');
  const now = nowIso();
  let id = 0;
  await db.withTransactionAsync(async () => {
    const res = await db.runAsync(
      `INSERT INTO products (name, sku, barcode, category_id, unit, cost_price, retail_price, wholesale_price,
                             wholesale_min_qty, tax_rate, track_stock, stock_qty, reorder_level, active, created_at, updated_at,
                             track_expiry)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?, ?)`,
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
        now,
        now,
        p.trackExpiry ? 1 : 0,
      ],
    );
    id = res.lastInsertRowId;
    await writePacks(db, id, packList, now);
    if (p.trackStock && openingStock !== 0) {
      await moveStock(db, {
        productId: id,
        qty: openingStock,
        reason: 'opening',
        now,
        batch: openingBatch ? { ...openingBatch, unitCost: p.costPrice } : null,
      });
    }
  });
  notifyChange('products', 'stock');
  return id;
}

export async function updateProduct(db: Db, id: number, input: ProductInput, packs?: PackInput[]): Promise<void> {
  const p = clean(input);
  const packList = packs ? cleanPacks(packs, p.barcode) : null;
  if (p.barcode && (await barcodeTaken(db, p.barcode, id))) throw new Error('Another product already uses this barcode');
  const now = nowIso();
  await db.withTransactionAsync(async () => {
  await db.runAsync(
    `UPDATE products SET name = ?, sku = ?, barcode = ?, category_id = ?, unit = ?, cost_price = ?, retail_price = ?,
            wholesale_price = ?, wholesale_min_qty = ?, tax_rate = ?, track_stock = ?, reorder_level = ?, updated_at = ?,
            track_expiry = COALESCE(?, track_expiry)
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
      now,
      p.trackExpiry == null ? null : p.trackExpiry ? 1 : 0,
      id,
    ],
  );
  if (packList) await writePacks(db, id, packList, now);
  });
  notifyChange('products');
}

/** Gives a product or one of its packs an in-store barcode, for labels. Returns the code. */
export async function assignInternalBarcode(db: Db, productId: number, packId?: number | null): Promise<string> {
  const code = await nextInternalBarcode(db);
  if (packId != null) await db.runAsync('UPDATE product_packs SET barcode = ? WHERE id = ? AND barcode IS NULL', [code, packId]);
  else await db.runAsync('UPDATE products SET barcode = ?, updated_at = ? WHERE id = ? AND barcode IS NULL', [code, nowIso(), productId]);
  notifyChange('products');
  return code;
}

/**
 * Products that appear on past sales are archived (kept for receipts and
 * reports); others are deleted. Returns what happened.
 */
export async function removeProduct(db: Db, id: number): Promise<'archived' | 'deleted'> {
  const used = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sale_items WHERE product_id = ?', [id]);
  if ((used?.n ?? 0) > 0) {
    await db.runAsync('UPDATE products SET active = 0, barcode = NULL, updated_at = ? WHERE id = ?', [nowIso(), id]);
    await db.runAsync('UPDATE product_packs SET barcode = NULL WHERE product_id = ?', [id]);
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
    await moveStock(db, { productId, qty, reason, note, now: nowIso() });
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
