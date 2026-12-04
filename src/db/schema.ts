import type { Db } from './types';

/**
 * Migrations run in order; PRAGMA user_version stores the last one applied.
 * Never edit a released migration: add a new one.
 */
const MIGRATIONS: string[] = [
  // v1: catalogue, stock ledger, sales
  `
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    sku TEXT,
    barcode TEXT,
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    unit TEXT NOT NULL DEFAULT 'pc',
    cost_price INTEGER NOT NULL DEFAULT 0,
    retail_price INTEGER NOT NULL DEFAULT 0,
    wholesale_price INTEGER,
    wholesale_min_qty REAL NOT NULL DEFAULT 0,
    tax_rate INTEGER,
    track_stock INTEGER NOT NULL DEFAULT 1,
    stock_qty REAL NOT NULL DEFAULT 0,
    reorder_level REAL NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS products_barcode ON products(barcode) WHERE barcode IS NOT NULL;
  CREATE INDEX IF NOT EXISTS products_sku ON products(sku);
  CREATE INDEX IF NOT EXISTS products_name ON products(name COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS products_category ON products(category_id);

  CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty_change REAL NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('opening','sale','received','damaged','count','returned','adjustment')),
    ref_type TEXT,
    ref_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stock_movements_product ON stock_movements(product_id, created_at);

  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('retail','wholesale')),
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','voided')),
    currency TEXT NOT NULL,
    tax_mode TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    total INTEGER NOT NULL,
    cost INTEGER NOT NULL,
    paid INTEGER NOT NULL,
    change_due INTEGER NOT NULL,
    payment_method TEXT NOT NULL,
    customer_name TEXT,
    note TEXT,
    item_count REAL NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sales_created ON sales(created_at);

  CREATE TABLE IF NOT EXISTS sale_items (
    id INTEGER PRIMARY KEY,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    barcode TEXT,
    unit TEXT NOT NULL,
    qty REAL NOT NULL,
    unit_price INTEGER NOT NULL,
    price_tier TEXT NOT NULL,
    discount INTEGER NOT NULL,
    tax_rate INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    total INTEGER NOT NULL,
    cost_price INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sale_items_sale ON sale_items(sale_id);
  CREATE INDEX IF NOT EXISTS sale_items_product ON sale_items(product_id);
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export async function migrate(db: Db): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
}
