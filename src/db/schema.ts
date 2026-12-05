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
  // v2: customers and suppliers with a running credit ledger, credit sales, purchases
  `
  CREATE TABLE IF NOT EXISTS parties (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('customer','supplier','both')),
    price_tier TEXT NOT NULL DEFAULT 'retail' CHECK (price_tier IN ('retail','wholesale')),
    credit_limit INTEGER,
    note TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS parties_name ON parties(name COLLATE NOCASE);

  -- amount > 0 means the party owes us more (receivable), < 0 means we owe them more (payable).
  CREATE TABLE IF NOT EXISTS party_ledger (
    id INTEGER PRIMARY KEY,
    party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('opening','sale','purchase','payment_in','payment_out','adjustment')),
    amount INTEGER NOT NULL,
    method TEXT,
    ref_type TEXT,
    ref_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS party_ledger_party ON party_ledger(party_id, created_at);
  CREATE INDEX IF NOT EXISTS party_ledger_created ON party_ledger(created_at);

  ALTER TABLE sales ADD COLUMN party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL;
  ALTER TABLE sales ADD COLUMN previous_balance INTEGER;
  ALTER TABLE sales ADD COLUMN balance_after INTEGER;
  CREATE INDEX IF NOT EXISTS sales_party ON sales(party_id);

  CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    party_id INTEGER NOT NULL REFERENCES parties(id),
    supplier_ref TEXT,
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL,
    total INTEGER NOT NULL,
    paid INTEGER NOT NULL,
    payment_method TEXT NOT NULL,
    previous_balance INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    item_count REAL NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS purchases_created ON purchases(created_at);
  CREATE INDEX IF NOT EXISTS purchases_party ON purchases(party_id);

  CREATE TABLE IF NOT EXISTS purchase_items (
    id INTEGER PRIMARY KEY,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    qty REAL NOT NULL,
    unit_cost INTEGER NOT NULL,
    total INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS purchase_items_purchase ON purchase_items(purchase_id);
  `,
  // v3: returns (credit/debit notes), quotations and orders, areas/routes for accounts.
  // party_ledger is rebuilt to allow the two return entry types (SQLite can't alter a CHECK).
  `
  CREATE TABLE party_ledger_v3 (
    id INTEGER PRIMARY KEY,
    party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('opening','sale','purchase','payment_in','payment_out','adjustment','sale_return','purchase_return')),
    amount INTEGER NOT NULL,
    method TEXT,
    ref_type TEXT,
    ref_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL
  );
  INSERT INTO party_ledger_v3 (id, party_id, type, amount, method, ref_type, ref_id, note, created_at)
    SELECT id, party_id, type, amount, method, ref_type, ref_id, note, created_at FROM party_ledger;
  DROP TABLE party_ledger;
  ALTER TABLE party_ledger_v3 RENAME TO party_ledger;
  CREATE INDEX IF NOT EXISTS party_ledger_party ON party_ledger(party_id, created_at);
  CREATE INDEX IF NOT EXISTS party_ledger_created ON party_ledger(created_at);

  ALTER TABLE parties ADD COLUMN area TEXT;
  CREATE INDEX IF NOT EXISTS parties_area ON parties(area);

  CREATE TABLE IF NOT EXISTS returns (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    side TEXT NOT NULL CHECK (side IN ('sale','purchase')),
    sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
    party_id INTEGER REFERENCES parties(id),
    total INTEGER NOT NULL,
    tax INTEGER NOT NULL DEFAULT 0,
    cost INTEGER NOT NULL DEFAULT 0,
    refunded INTEGER NOT NULL DEFAULT 0,
    refund_method TEXT,
    item_count REAL NOT NULL,
    reason TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS returns_created ON returns(created_at);
  CREATE INDEX IF NOT EXISTS returns_sale ON returns(sale_id);
  CREATE INDEX IF NOT EXISTS returns_purchase ON returns(purchase_id);

  CREATE TABLE IF NOT EXISTS return_items (
    id INTEGER PRIMARY KEY,
    return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
    source_item_id INTEGER,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    qty REAL NOT NULL,
    unit_price INTEGER NOT NULL,
    total INTEGER NOT NULL,
    tax INTEGER NOT NULL DEFAULT 0,
    cost_price INTEGER NOT NULL DEFAULT 0,
    restock INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS return_items_return ON return_items(return_id);
  CREATE INDEX IF NOT EXISTS return_items_source ON return_items(source_item_id);

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL CHECK (type IN ('quote','order')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','delivered','cancelled')),
    party_id INTEGER REFERENCES parties(id),
    customer_name TEXT,
    area TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('retail','wholesale')),
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    total INTEGER NOT NULL,
    item_count REAL NOT NULL,
    note TEXT,
    due_date TEXT,
    sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS orders_status ON orders(type, status, created_at);
  CREATE INDEX IF NOT EXISTS orders_party ON orders(party_id);

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    qty REAL NOT NULL,
    unit_price INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    tax_rate INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);

  ALTER TABLE sales ADD COLUMN order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL;
  `,
  // v4: pack/carton units, batches with expiry dates, stock count sessions.
  `
  CREATE TABLE IF NOT EXISTS product_packs (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    factor REAL NOT NULL CHECK (factor > 0),
    barcode TEXT,
    retail_price INTEGER,
    wholesale_price INTEGER,
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS product_packs_barcode ON product_packs(barcode) WHERE barcode IS NOT NULL;
  CREATE INDEX IF NOT EXISTS product_packs_product ON product_packs(product_id);

  ALTER TABLE products ADD COLUMN track_expiry INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE IF NOT EXISTS product_batches (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    batch_no TEXT,
    expiry_date TEXT,
    qty_received REAL NOT NULL,
    qty_left REAL NOT NULL,
    unit_cost INTEGER NOT NULL DEFAULT 0,
    purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS product_batches_product ON product_batches(product_id, expiry_date);
  CREATE INDEX IF NOT EXISTS product_batches_expiry ON product_batches(expiry_date);

  ALTER TABLE sale_items ADD COLUMN pack_id INTEGER;
  ALTER TABLE sale_items ADD COLUMN factor REAL NOT NULL DEFAULT 1;
  ALTER TABLE purchase_items ADD COLUMN pack_id INTEGER;
  ALTER TABLE purchase_items ADD COLUMN factor REAL NOT NULL DEFAULT 1;
  ALTER TABLE purchase_items ADD COLUMN batch_no TEXT;
  ALTER TABLE purchase_items ADD COLUMN expiry_date TEXT;
  ALTER TABLE return_items ADD COLUMN factor REAL NOT NULL DEFAULT 1;
  ALTER TABLE order_items ADD COLUMN pack_id INTEGER;
  ALTER TABLE order_items ADD COLUMN factor REAL NOT NULL DEFAULT 1;

  CREATE TABLE IF NOT EXISTS stock_counts (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','applied','discarded')),
    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    note TEXT,
    items_counted INTEGER NOT NULL DEFAULT 0,
    variance_qty REAL NOT NULL DEFAULT 0,
    variance_value INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    applied_at TEXT
  );
  CREATE INDEX IF NOT EXISTS stock_counts_status ON stock_counts(status, created_at);

  CREATE TABLE IF NOT EXISTS stock_count_items (
    id INTEGER PRIMARY KEY,
    count_id INTEGER NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    counted REAL NOT NULL,
    expected REAL,
    cost_price INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (count_id, product_id)
  );
  CREATE INDEX IF NOT EXISTS stock_count_items_count ON stock_count_items(count_id);
  `,
  // v5: expenses, cash drawer shifts and cash in/out.
  `
  CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    opening_cash INTEGER NOT NULL DEFAULT 0,
    expected_cash INTEGER,
    counted_cash INTEGER,
    difference INTEGER,
    note TEXT,
    summary TEXT,
    opened_at TEXT NOT NULL,
    closed_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS shifts_one_open ON shifts(status) WHERE status = 'open';
  CREATE INDEX IF NOT EXISTS shifts_opened ON shifts(opened_at);

  CREATE TABLE IF NOT EXISTS cash_moves (
    id INTEGER PRIMARY KEY,
    shift_id INTEGER REFERENCES shifts(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    reason TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS cash_moves_created ON cash_moves(created_at);

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL,
    paid_to TEXT,
    note TEXT,
    spent_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS expenses_spent ON expenses(spent_at);
  CREATE INDEX IF NOT EXISTS expenses_created ON expenses(created_at);
  `,
  // v6: staff with PINs and roles, who did what (filled in by triggers from the signed-in staff), audit log.
  `
  CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner','manager','cashier')),
    pin_hash TEXT NOT NULL,
    pin_salt TEXT NOT NULL,
    color TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_login_at TEXT,
    created_at TEXT NOT NULL
  );

  -- Device-only state (who is signed in). Not part of backups.
  CREATE TABLE IF NOT EXISTS app_session (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY,
    staff_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT,
    approved_by INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log(created_at);

  ALTER TABLE shifts ADD COLUMN closed_by INTEGER;
  ALTER TABLE sales ADD COLUMN staff_id INTEGER;
  ALTER TABLE returns ADD COLUMN staff_id INTEGER;
  ALTER TABLE purchases ADD COLUMN staff_id INTEGER;
  ALTER TABLE expenses ADD COLUMN staff_id INTEGER;
  ALTER TABLE party_ledger ADD COLUMN staff_id INTEGER;
  ALTER TABLE orders ADD COLUMN staff_id INTEGER;
  ALTER TABLE cash_moves ADD COLUMN staff_id INTEGER;
  ALTER TABLE stock_movements ADD COLUMN staff_id INTEGER;
  ALTER TABLE shifts ADD COLUMN staff_id INTEGER;
  CREATE TRIGGER IF NOT EXISTS sales_staff AFTER INSERT ON sales WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE sales SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS returns_staff AFTER INSERT ON returns WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE returns SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS purchases_staff AFTER INSERT ON purchases WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE purchases SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS expenses_staff AFTER INSERT ON expenses WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE expenses SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS party_ledger_staff AFTER INSERT ON party_ledger WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE party_ledger SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS orders_staff AFTER INSERT ON orders WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE orders SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS cash_moves_staff AFTER INSERT ON cash_moves WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE cash_moves SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS stock_movements_staff AFTER INSERT ON stock_movements WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE stock_movements SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  CREATE TRIGGER IF NOT EXISTS shifts_staff AFTER INSERT ON shifts WHEN NEW.staff_id IS NULL
  BEGIN
    UPDATE shifts SET staff_id = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE rowid = NEW.rowid;
  END;
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Applies pending migrations. `target` is only for tests (stop at an older version). */
export async function migrate(db: Db, target: number = MIGRATIONS.length): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let version = row?.user_version ?? 0;
  while (version < Math.min(target, MIGRATIONS.length)) {
    const sql = MIGRATIONS[version];
    const next = version + 1;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
}
