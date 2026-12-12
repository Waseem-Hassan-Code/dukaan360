import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createProduct, getProduct } from '../products';
import { completeSale } from '../sales';
import { createStaff, getActor, listStaff, setActor } from '../staff';
import { makeSnapshot, readSnapshot, restoreSnapshot } from '../snapshot';
import { eraseAllData } from '../erase';
import { toCartProduct, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart } from '../../lib/cart';
import { toMoney } from '../../lib/money';

const pricing = { decimals: 0, taxEnabled: false, taxMode: 'exclusive' as const, defaultTaxRate: 0 };
const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Biscuit',
  sku: null,
  barcode: null,
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(30),
  retailPrice: toMoney(50),
  wholesalePrice: null,
  wholesaleMinQty: 0,
  taxRate: null,
  trackStock: true,
  reorderLevel: 0,
  ...over,
});

async function fresh(target?: number) {
  const db = openTestDb();
  if (!db) return null;
  await migrate(db, target);
  return db;
}
type TestDb = NonNullable<Awaited<ReturnType<typeof fresh>>>;

async function sell(db: TestDb, productId: number, qty = 1) {
  const p = (await getProduct(db, productId))!;
  const totals = computeCart(addToCart(emptyCart(), toCartProduct(p), qty), pricing);
  return completeSale(db, totals, { kind: 'retail', currency: 'PKR', taxMode: 'exclusive', paymentMethod: 'cash', paid: totals.total, numberPrefix: 'INV-' });
}

function tempDir(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'dukaan-snap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('snapshot: whole database copied with its summary, without who is signed in', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const dir = tempDir(t);
  const p = await createProduct(db, product({ name: 'چائے کی پتی' }), 10);
  const ali = await createStaff(db, { name: 'Ali', role: 'owner', pin: '5820' });
  await setActor(db, ali);
  await sell(db, p, 2);

  const path = join(dir, 'a.db');
  const info = await makeSnapshot(db, path, { settings: { businessName: 'Ali Store', currency: 'PKR' }, appVersion: '1.2.0', now: new Date('2026-12-05T10:00:00Z') });
  assert.ok(existsSync(path));
  assert.equal(info.businessName, 'Ali Store');
  assert.equal(info.counts.products, 1);
  assert.equal(info.counts.sales, 1);
  assert.equal(info.schemaVersion, SCHEMA_VERSION);
  assert.equal(await getActor(db), ali, 'making a backup does not sign anyone out on this phone');

  const read = await readSnapshot(db, path);
  assert.equal(read.createdAt, '2026-12-05T10:00:00.000Z');
  assert.equal(read.appVersion, '1.2.0');
  assert.deepEqual(read.settings, { businessName: 'Ali Store', currency: 'PKR' });
  assert.deepEqual(read.counts, info.counts);

  // A second phone with its own data and someone signed in.
  const other = await fresh();
  const bob = await createStaff(other!, { name: 'Bob', role: 'owner', pin: '6402' });
  await setActor(other!, bob);
  await createProduct(other!, product({ name: 'Old item' }), 1);
  const settings = await restoreSnapshot(other!, path);
  assert.deepEqual(settings, { businessName: 'Ali Store', currency: 'PKR' });
  const names = await other!.getAllAsync<{ name: string; stock: number }>('SELECT name, stock_qty AS stock FROM products', []);
  assert.deepEqual(names.map((r) => r.name), ['چائے کی پتی']);
  assert.equal(names[0].stock, 8);
  const s = await other!.getFirstAsync<{ staff_id: number }>('SELECT staff_id FROM sales', []);
  assert.equal(s?.staff_id, ali, 'each sale keeps who made it');
  assert.deepEqual((await listStaff(other!)).map((x) => x.name), ['Ali']);
  assert.equal(await getActor(other!), null, 'nobody is signed in after a restore');
  const meta = await other!.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'dukaan_backup_meta'`, []);
  assert.equal(meta?.n, 0, 'the backup summary table stays in the file');
  const fk = await other!.getAllAsync('PRAGMA foreign_key_check', []);
  assert.deepEqual(fk, []);
});

test('snapshot: an older backup loads into today’s tables; bad files are refused', async (t) => {
  const old = await fresh(5);
  if (!old) return t.skip('node:sqlite not available');
  const dir = tempDir(t);
  const op = await createProduct(old, product(), 5);
  await sell(old, op);
  const path = join(dir, 'old.db');
  await makeSnapshot(old, path);
  // makeSnapshot stamps today's schema version; an old file keeps its own.
  const raw = openTestDb(path)!;
  await raw.execAsync('PRAGMA user_version = 5');
  await raw.runAsync(`UPDATE dukaan_backup_meta SET value = '5' WHERE key = 'schemaVersion'`, []);
  raw.close();

  const dev = await fresh();
  const cara = await createStaff(dev!, { name: 'Cara', role: 'owner', pin: '6402' });
  await setActor(dev!, cara);
  await restoreSnapshot(dev!, path);
  const s = await dev!.getFirstAsync<{ staff_id: number | null }>('SELECT staff_id FROM sales', []);
  assert.equal(s?.staff_id, null, 'old sales are not credited to whoever is signed in');
  assert.deepEqual(await listStaff(dev!), [], 'a backup from before staff PINs has no staff');

  // Not a database at all.
  const junk = join(dir, 'junk.db');
  writeFileSync(junk, 'hello, this is not sqlite '.repeat(200));
  await assert.rejects(readSnapshot(dev!, junk), /not a Dukaan360 backup|damaged/);
  // Another app's database.
  const foreignPath = join(dir, 'foreign.db');
  const foreign = openTestDb(foreignPath)!;
  await foreign.execAsync('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)');
  foreign.close();
  await assert.rejects(readSnapshot(dev!, foreignPath), /not a Dukaan360 backup/);
  // From a newer app version.
  const newer = join(dir, 'newer.db');
  await makeSnapshot(dev!, newer);
  const n = openTestDb(newer)!;
  await n.runAsync(`UPDATE dukaan_backup_meta SET value = ? WHERE key = 'schemaVersion'`, [String(SCHEMA_VERSION + 1)]);
  n.close();
  await assert.rejects(restoreSnapshot(dev!, newer), /newer version/);
  // Nothing changed after the refusals, and the database is usable.
  assert.equal((await dev!.getAllAsync('SELECT id FROM sales', [])).length, 1);
  await createProduct(dev!, product({ name: 'After' }), 1);
});

test('erase: every row goes, the tables stay and the app works again', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const p = await createProduct(db, product(), 10);
  const ali = await createStaff(db, { name: 'Ali', role: 'owner', pin: '5820' });
  await setActor(db, ali);
  await sell(db, p, 2);
  const removed = await eraseAllData(db);
  assert.ok(removed > 0);
  for (const table of ['products', 'sales', 'sale_items', 'stock_movements', 'staff', 'audit_log', 'app_session']) {
    const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`, []);
    assert.equal(r?.n, 0, `${table} is empty`);
  }
  assert.equal(await getActor(db), null);
  const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  assert.equal(v?.user_version, SCHEMA_VERSION, 'schema untouched');
  const again = await createProduct(db, product({ name: 'Fresh start' }), 3);
  await sell(db, again, 1);
  assert.equal((await db.getAllAsync('SELECT id FROM sales', [])).length, 1);
});
