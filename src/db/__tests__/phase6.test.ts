import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createProduct, getProduct } from '../products';
import { createParty, recordPayment } from '../parties';
import { completeSale } from '../sales';
import { addExpense } from '../expenses';
import { openShift, closeShift } from '../shifts';
import { buildReport } from '../reports';
import { createBackup, readBackup, restoreBackup } from '../backup';
import {
  audit,
  changePin,
  checkPin,
  createStaff,
  deactivateStaff,
  findByPin,
  getActor,
  listAudit,
  listStaff,
  setActor,
  updateStaff,
} from '../staff';
import { toCartProduct, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart } from '../../lib/cart';
import { toMoney } from '../../lib/money';
import { deleteAllCloudBackups, downloadCloudBackup, listCloudBackups, memoryStore, uploadCloudBackup } from '../../cloud/backupService';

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

async function fresh() {
  const db = openTestDb();
  if (!db) return null;
  await migrate(db);
  return db;
}
type TestDb = NonNullable<Awaited<ReturnType<typeof fresh>>>;

async function sell(db: TestDb, productId: number, qty = 1) {
  const p = (await getProduct(db, productId))!;
  const totals = computeCart(addToCart(emptyCart(), toCartProduct(p), qty), pricing);
  return completeSale(db, totals, { kind: 'retail', currency: 'PKR', taxMode: 'exclusive', paymentMethod: 'cash', paid: totals.total, numberPrefix: 'INV-' });
}

test('schema v6 adds staff, session and audit tables', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  assert.equal(SCHEMA_VERSION, 6);
  const names = (await db.getAllAsync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`, [])).map((x) => x.name);
  for (const n of ['staff', 'app_session', 'audit_log']) assert.ok(names.includes(n), n);
});

test('staff: PINs unique and checked, wrong tries lock, last owner protected', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const owner = await createStaff(db, { name: 'Waseem', role: 'owner', pin: '4826' });
  const cashier = await createStaff(db, { name: 'Bilal', role: 'cashier', pin: '7391' });
  await assert.rejects(createStaff(db, { name: 'Ali', role: 'cashier', pin: '4826' }), /already uses this PIN/);
  await assert.rejects(createStaff(db, { name: 'Ali', role: 'cashier', pin: '1111' }), /same digit/);
  await assert.rejects(createStaff(db, { name: ' ', role: 'cashier', pin: '5820' }), /name/);

  const ok = await checkPin(db, cashier, '7391');
  assert.ok(ok.ok);
  const now = new Date();
  for (let i = 0; i < 4; i++) {
    const r = await checkPin(db, cashier, '0000', now);
    assert.ok(!r.ok && r.reason === 'wrong');
  }
  const locked = await checkPin(db, cashier, '0000', now);
  assert.ok(!locked.ok && locked.reason === 'locked' && locked.waitSeconds === 30);
  const still = await checkPin(db, cashier, '7391', new Date(now.getTime() + 5000));
  assert.ok(!still.ok && still.reason === 'locked');
  const later = await checkPin(db, cashier, '7391', new Date(now.getTime() + 31_000));
  assert.ok(later.ok, 'right PIN works after the wait');

  assert.equal((await findByPin(db, '4826', (s) => s.role !== 'cashier'))?.id, owner);
  assert.equal(await findByPin(db, '7391', (s) => s.role !== 'cashier'), null);

  await changePin(db, cashier, '5820');
  assert.ok((await checkPin(db, cashier, '5820')).ok);
  await assert.rejects(updateStaff(db, owner, { name: 'Waseem', role: 'manager' }), /at least one owner/);
  await assert.rejects(deactivateStaff(db, owner), /at least one owner/);
  await deactivateStaff(db, cashier);
  assert.deepEqual((await listStaff(db)).map((s) => s.name), ['Waseem']);
  assert.ok((await listAudit(db)).some((a) => a.action === 'pin.locked'));
});

test('the signed-in staff member is recorded on sales, payments, expenses and shifts', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const p = await createProduct(db, product(), 50);
  await sell(db, p); // before anyone signs in
  const ali = await createStaff(db, { name: 'Ali', role: 'cashier', pin: '5820' });
  const sara = await createStaff(db, { name: 'Sara', role: 'manager', pin: '6402' });
  await setActor(db, ali);
  assert.equal(await getActor(db), ali);
  await sell(db, p, 2);
  await sell(db, p, 1);
  const party = await createParty(db, { name: 'Shop', phone: null, address: null, kind: 'customer', priceTier: 'retail', creditLimit: null, note: null });
  await recordPayment(db, { partyId: party, direction: 'in', amount: toMoney(100), method: 'cash' });
  const shift = await openShift(db, { openingCash: 0 });
  await setActor(db, sara);
  await addExpense(db, { category: 'Tea', amount: toMoney(20), method: 'cash' });
  await closeShift(db, shift, { countedCash: toMoney(150) });
  await audit(db, 'approval', 'Discount 10%', ali);

  const sales = await db.getAllAsync<{ staff_id: number | null }>('SELECT staff_id FROM sales ORDER BY id', []);
  assert.deepEqual(sales.map((s) => s.staff_id), [null, ali, ali]);
  const pay = await db.getFirstAsync<{ staff_id: number }>(`SELECT staff_id FROM party_ledger WHERE type = 'payment_in'`, []);
  assert.equal(pay?.staff_id, ali);
  const exp = await db.getFirstAsync<{ staff_id: number }>('SELECT staff_id FROM expenses', []);
  assert.equal(exp?.staff_id, sara);
  const sh = await db.getFirstAsync<{ staff_id: number; closed_by: number }>('SELECT staff_id, closed_by FROM shifts', []);
  assert.deepEqual({ ...sh }, { staff_id: ali, closed_by: sara });
  const mv = await db.getAllAsync<{ staff_id: number | null }>(`SELECT staff_id FROM stock_movements WHERE reason = 'sale' ORDER BY id`, []);
  assert.deepEqual(mv.map((m) => m.staff_id), [null, ali, ali]);

  const r = await buildReport(db, '2000', '9999');
  assert.deepEqual(r.staff.map((s) => [s.name, s.bills, s.total]), [
    ['Ali', 2, toMoney(150)],
    ['Before staff sign-in', 1, toMoney(50)],
  ]);
  const log = await listAudit(db);
  assert.equal(log[0].action, 'approval');
  assert.equal(log[0].approvedByName, 'Ali');
  assert.equal(log[0].staffName, 'Sara');
});

test('backups leave out who is signed in; restore keeps each row’s staff', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const p = await createProduct(db, product(), 10);
  const ali = await createStaff(db, { name: 'Ali', role: 'owner', pin: '5820' });
  await setActor(db, ali);
  await sell(db, p);
  const b = await createBackup(db);
  assert.ok(!('app_session' in b.tables));
  assert.ok('staff' in b.tables);
  const restored = await fresh();
  const bob = await createStaff(restored!, { name: 'Bob', role: 'owner', pin: '6402' });
  await setActor(restored!, bob);
  await restoreBackup(restored!, readBackup(JSON.stringify(b)));
  const s = await restored!.getFirstAsync<{ staff_id: number }>('SELECT staff_id FROM sales', []);
  assert.equal(s?.staff_id, ali);
  assert.deepEqual((await listStaff(restored!)).map((x) => x.name), ['Ali']);
  assert.ok((await checkPin(restored!, ali, '5820')).ok, 'PINs come back with the backup');
  assert.equal(await getActor(restored!), null, 'nobody is signed in after a restore');

  // A pre-staff (v5) backup restored on a device with someone signed in isn't credited to them.
  const old = openTestDb()!;
  await migrate(old, 5);
  const op = await createProduct(old, product(), 5);
  await sell(old, op);
  const ob = await createBackup(old);
  const dev = await fresh();
  const cara = await createStaff(dev!, { name: 'Cara', role: 'owner', pin: '6402' });
  await setActor(dev!, cara);
  await restoreBackup(dev!, readBackup(JSON.stringify(ob)));
  const os = await dev!.getFirstAsync<{ staff_id: number | null }>('SELECT staff_id FROM sales', []);
  assert.equal(os?.staff_id, null);
});

test('cloud backups: chunked upload, newest first, keep 5, verified download, delete all', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  await createProduct(db, product({ name: 'چائے کی پتی' }), 10);
  const store = memoryStore();
  const backup = await createBackup(db, { settings: { businessName: 'Ali Store' } });
  const progress: number[] = [];
  const first = await uploadCloudBackup(store, 'u1', backup, {
    chunkBytes: 300,
    now: new Date('2026-12-01T10:00:00Z'),
    deviceName: 'Pixel',
    onProgress: (d) => progress.push(d),
  });
  assert.ok(first.chunks > 3);
  assert.equal(progress.length, first.chunks);
  assert.equal(first.businessName, 'Ali Store');
  assert.equal(first.counts.products, 1);

  const text = await downloadCloudBackup(store, 'u1', first);
  assert.equal(readBackup(text).counts.products, 1);

  for (let i = 2; i <= 7; i++) await uploadCloudBackup(store, 'u1', backup, { chunkBytes: 300, now: new Date(`2026-12-0${i}T10:00:00Z`) });
  const list = await listCloudBackups(store, 'u1');
  assert.equal(list.length, 5);
  assert.equal(list[0].createdAt, '2026-12-07T10:00:00.000Z');
  assert.equal(list[4].createdAt, '2026-12-03T10:00:00.000Z');
  assert.equal(store.chunkCount(), list.reduce((a, m) => a + m.chunks, 0), 'old chunks are removed too');
  assert.deepEqual(await listCloudBackups(store, 'other-user'), []);

  // A damaged piece is caught before anything is restored.
  await store.putChunk('u1', list[0].id, 1, 'tampered');
  await assert.rejects(downloadCloudBackup(store, 'u1', list[0]), /damaged/);
  await store.deleteBackup('u1', list[1].id, 0); // meta gone, chunks left: not listed
  assert.equal((await listCloudBackups(store, 'u1')).length, 4);

  assert.equal(await deleteAllCloudBackups(store, 'u1'), 4);
  assert.deepEqual(await listCloudBackups(store, 'u1'), []);
});
