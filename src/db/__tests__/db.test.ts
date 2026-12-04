import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createCategory, deleteCategory, listCategories } from '../categories';
import {
  adjustStock,
  createProduct,
  findByCode,
  getProduct,
  listMovements,
  listProducts,
  nextInternalBarcode,
  removeProduct,
  setCountedStock,
  updateProduct,
} from '../products';
import { completeSale, getSale, listSales } from '../sales';
import { dailyTotals, periodSummary, stockAlerts, topProducts } from '../stats';
import { seedSampleData } from '../seed';
import { toCartProduct, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart } from '../../lib/cart';
import { toMoney } from '../../lib/money';
import { startOfDay } from '../../lib/dates';

const input = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Cola 330 ml',
  sku: 'COLA330',
  barcode: '4006381333931',
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(70),
  retailPrice: toMoney(100),
  wholesalePrice: toMoney(90),
  wholesaleMinQty: 12,
  taxRate: null,
  trackStock: true,
  reorderLevel: 5,
  ...over,
});

async function fresh() {
  const db = openTestDb();
  if (!db) return null;
  await migrate(db);
  return db;
}

test('migrations are idempotent', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  await migrate(db);
  const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  assert.equal(v?.user_version, SCHEMA_VERSION);
});

test('products: create, find by barcode/sku/UPC variant, unique barcode, update', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const cat = await createCategory(db, 'Drinks');
  assert.equal(await createCategory(db, 'drinks'), cat); // same name reused
  const id = await createProduct(db, input({ categoryId: cat }), 24);
  const p = await getProduct(db, id);
  assert.equal(p?.stockQty, 24);
  assert.equal(p?.categoryName, 'Drinks');
  assert.equal((await findByCode(db, '4006381333931'))?.id, id);
  assert.equal((await findByCode(db, 'COLA330'))?.id, id);
  assert.equal(await findByCode(db, '000'), null);

  const upc = await createProduct(db, input({ name: 'UPC item', barcode: '036000291452', sku: null }));
  assert.equal((await findByCode(db, '0036000291452'))?.id, upc);

  await assert.rejects(createProduct(db, input({ name: 'Dup' })), /already uses/);
  await updateProduct(db, id, input({ name: 'Cola Can', categoryId: cat }));
  assert.equal((await getProduct(db, id))?.name, 'Cola Can');

  const found = await listProducts(db, { search: 'cola' });
  assert.equal(found.length, 1);
  const byCat = await listProducts(db, { categoryId: cat });
  assert.equal(byCat.length, 1);
  assert.equal((await listCategories(db))[0].productCount, 1);
  await deleteCategory(db, cat);
  assert.equal((await getProduct(db, id))?.categoryId, null);
});

test('internal barcodes are sequential', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const a = await nextInternalBarcode(db);
  await createProduct(db, input({ barcode: a, sku: null }));
  const b = await nextInternalBarcode(db);
  assert.notEqual(a, b);
  assert.ok(a.startsWith('200') && b.startsWith('200'));
});

test('stock adjustments and counts are recorded', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, input(), 10);
  await adjustStock(db, id, 5, 'received', 'Supplier delivery');
  await adjustStock(db, id, -2, 'damaged');
  assert.equal((await getProduct(db, id))?.stockQty, 13);
  await setCountedStock(db, id, 11);
  assert.equal((await getProduct(db, id))?.stockQty, 11);
  const moves = await listMovements(db, id);
  assert.deepEqual(
    moves.map((m) => m.reason).sort(),
    ['count', 'damaged', 'opening', 'received'].sort(),
  );
});

test('completing a sale saves lines, reduces stock and feeds stats', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, input(), 20);
  const untracked = await createProduct(
    db,
    input({ name: 'Service', barcode: null, sku: null, trackStock: false, retailPrice: toMoney(50), wholesalePrice: null }),
  );
  const p1 = (await getProduct(db, id))!;
  const p2 = (await getProduct(db, untracked))!;
  let cart = addToCart(emptyCart('retail'), toCartProduct(p1), 12); // hits wholesale tier
  cart = addToCart(cart, toCartProduct(p2), 1);
  const totals = computeCart(cart, { decimals: 2, taxEnabled: true, taxMode: 'exclusive', defaultTaxRate: 1000 });
  assert.equal(totals.total, toMoney((12 * 90 + 50) * 1.1));

  await assert.rejects(
    completeSale(db, totals, {
      kind: 'retail',
      currency: 'USD',
      taxMode: 'exclusive',
      paymentMethod: 'cash',
      paid: toMoney(1),
      numberPrefix: 'INV-',
    }),
    /less than/,
  );

  const saleId = await completeSale(db, totals, {
    kind: 'retail',
    currency: 'USD',
    taxMode: 'exclusive',
    paymentMethod: 'cash',
    paid: toMoney(1300),
    customerName: ' Walk-in ',
    numberPrefix: 'INV-',
  });
  const sale = await getSale(db, saleId);
  assert.equal(sale?.number, 'INV-000001');
  assert.equal(sale?.items.length, 2);
  assert.equal(sale?.items[0].priceTier, 'wholesale');
  assert.equal(sale?.changeDue, toMoney(1300) - totals.total);
  assert.equal(sale?.customerName, 'Walk-in');
  assert.equal((await getProduct(db, id))?.stockQty, 8);
  assert.equal((await getProduct(db, untracked))?.stockQty, 0);
  const moves = await listMovements(db, id);
  assert.equal(moves[0].reason, 'sale');
  assert.equal(moves[0].qtyChange, -12);

  const today = startOfDay().toISOString();
  const sum = await periodSummary(db, today);
  assert.equal(sum.salesCount, 1);
  assert.equal(sum.revenue, totals.total);
  assert.equal(sum.profit, totals.total - totals.taxTotal - totals.cost);
  const days = await dailyTotals(db, 7);
  assert.equal(days.length, 7);
  assert.equal(days[6].revenue, totals.total);
  assert.equal((await topProducts(db, today))[0].name, 'Cola 330 ml');
  assert.equal((await listSales(db, { from: today })).length, 1);
  assert.equal((await listSales(db, { search: 'INV-0000' })).length, 1);

  // Card payment records the exact total as paid.
  const s2 = await completeSale(db, computeCart(addToCart(emptyCart('wholesale'), toCartProduct(p1), 1), {
    decimals: 2,
    taxEnabled: false,
    taxMode: 'exclusive',
    defaultTaxRate: 0,
  }), { kind: 'wholesale', currency: 'USD', taxMode: 'exclusive', paymentMethod: 'card', paid: 0, numberPrefix: 'INV-' });
  const sale2 = await getSale(db, s2);
  assert.equal(sale2?.paid, toMoney(90));
  assert.equal(sale2?.kind, 'wholesale');

  // Products used on a sale are archived, not deleted.
  assert.equal(await removeProduct(db, id), 'archived');
  const fresh2 = await createProduct(db, input({ name: 'New', sku: null })); // barcode is free again
  assert.ok(fresh2 > 0);
});

test('stock alerts and sample data', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const added = await seedSampleData(db, 'PKR');
  assert.ok(added > 10);
  assert.equal(await seedSampleData(db, 'PKR'), 0); // no duplicates
  const alerts = await stockAlerts(db);
  assert.ok(alerts.outCount >= 1);
  assert.ok(alerts.lowCount >= 1);
  assert.ok(alerts.low.length > 0);
  assert.equal((await listProducts(db, { stock: 'out' })).every((p) => p.stockQty <= 0), true);
});
