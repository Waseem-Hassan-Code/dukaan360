import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { assignInternalBarcode, barcodeTaken, createProduct, getProduct, listProducts, lookupCode, updateProduct } from '../products';
import { createParty } from '../parties';
import { completeSale, getSale } from '../sales';
import { completePurchase, getPurchase } from '../purchases';
import { completeReturn, returnablePurchaseLines, returnableSaleLines } from '../returns';
import { getOrder, saveOrder } from '../orders';
import { expiringBatches, expirySummary, listBatches, receiveBatch, unbatchedQty, writeOffBatch } from '../batches';
import { addCounted, applyCount, discardCount, getCount, listCounts, setCounted, startCount } from '../counts';
import { toCartProduct, type PackInput, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart, switchLineProduct } from '../../lib/cart';
import { asPack } from '../../lib/packs';
import { orderToCart } from '../../lib/orderCart';
import { toMoney } from '../../lib/money';

const pricing = { decimals: 0, taxEnabled: false, taxMode: 'exclusive' as const, defaultTaxRate: 0 };

const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Juice 250ml',
  sku: null,
  barcode: '8964000000014',
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(40),
  retailPrice: toMoney(50),
  wholesalePrice: toMoney(45),
  wholesaleMinQty: 0,
  taxRate: null,
  trackStock: true,
  reorderLevel: 0,
  ...over,
});

const carton: PackInput = { name: 'Carton', factor: 24, barcode: '18964000000011', retailPrice: toMoney(1150), wholesalePrice: null };

async function fresh() {
  const db = openTestDb();
  if (!db) return null;
  await migrate(db);
  return db;
}

async function supplier(db: NonNullable<Awaited<ReturnType<typeof fresh>>>) {
  return createParty(db, { name: 'Nestle Dist', phone: null, address: null, kind: 'supplier', priceTier: 'retail', creditLimit: null, note: null });
}

test('schema v4 is the latest and adds pack, batch and count tables', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  assert.equal(SCHEMA_VERSION, 4);
  const tables = await db.getAllAsync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`, []);
  const names = tables.map((x) => x.name);
  for (const n of ['product_packs', 'product_batches', 'stock_counts', 'stock_count_items']) assert.ok(names.includes(n), n);
});

test('v3 database upgrades to v4 and keeps sales', async (t) => {
  const db = openTestDb();
  if (!db) return t.skip('node:sqlite not available');
  await migrate(db, 3);
  await db.runAsync(
    `INSERT INTO products (name, unit, cost_price, retail_price, wholesale_min_qty, track_stock, stock_qty, reorder_level, active, created_at, updated_at)
     VALUES ('Old', 'pc', 1000, 2000, 0, 1, 5, 0, 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
    [],
  );
  await migrate(db);
  const p = await getProduct(db, 1);
  assert.equal(p?.stockQty, 5);
  assert.deepEqual(p?.packs, []);
  assert.equal(p?.trackExpiry, false);
  assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check', []), []);
});

test('packs: saved with the product, barcodes unique, carton scan finds the pack', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product(), 0, [carton, { name: 'Half', factor: 12, barcode: null, retailPrice: null, wholesalePrice: null }]);
  const p = (await getProduct(db, id))!;
  assert.deepEqual(
    p.packs.map((k) => [k.name, k.factor]),
    [
      ['Half', 12],
      ['Carton', 24],
    ],
  );
  assert.equal(await barcodeTaken(db, carton.barcode!), true);
  await assert.rejects(createProduct(db, product({ name: 'Other', barcode: carton.barcode })), /already uses/);
  await assert.rejects(createProduct(db, product({ name: 'Bad', barcode: null }), 0, [{ ...carton, barcode: null, factor: 1 }]), /more than 1/);

  const hit = await lookupCode(db, carton.barcode!);
  assert.equal(hit?.product.id, id);
  assert.equal(hit?.pack?.name, 'Carton');
  const plain = await lookupCode(db, '8964000000014');
  assert.equal(plain?.pack, null);
  assert.equal((await listProducts(db, { search: carton.barcode! })).length, 1);

  // Editing keeps the existing pack id, drops removed packs.
  const keep = p.packs.find((k) => k.name === 'Carton')!;
  await updateProduct(db, id, product(), [{ ...keep, retailPrice: toMoney(1100) }]);
  const after = (await getProduct(db, id))!;
  assert.equal(after.packs.length, 1);
  assert.equal(after.packs[0].id, keep.id);
  assert.equal(after.packs[0].retailPrice, toMoney(1100));
});

test('selling a carton takes 24 pieces out of stock and records the pack on the bill', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product(), 100, [carton]);
  const p = (await getProduct(db, id))!;
  const base = toCartProduct(p);
  const box = toCartProduct(p, p.packs[0].id);
  assert.equal(box.retailPrice, toMoney(1150));
  assert.equal(box.wholesalePrice, toMoney(45 * 24)); // no pack wholesale price: 24 × piece wholesale
  assert.equal(box.costPrice, toMoney(40 * 24));
  assert.equal(box.stockQty, 4.167); // rounded to 3 decimals

  let cart = addToCart(emptyCart(), box, 2);
  cart = addToCart(cart, base, 3);
  cart = addToCart(cart, box, 1); // merges with the carton line, not the pieces
  assert.equal(cart.lines.length, 2);
  const totals = computeCart(cart, pricing);
  assert.equal(totals.total, toMoney(3 * 1150 + 3 * 50));
  const saleId = await completeSale(db, totals, { kind: 'retail', currency: 'PKR', taxMode: 'exclusive', paymentMethod: 'cash', paid: totals.total, numberPrefix: 'INV-' });
  assert.equal((await getProduct(db, id))!.stockQty, 100 - 72 - 3);
  const s = (await getSale(db, saleId))!;
  const line = s.items.find((i) => i.packId != null)!;
  assert.equal(line.unit, 'Carton');
  assert.equal(line.factor, 24);
  assert.equal(line.qty, 3);

  // Returning one carton puts 24 pieces back.
  const lines = await returnableSaleLines(db, saleId);
  const cl = lines.find((l) => l.factor === 24)!;
  await completeReturn(db, {
    side: 'sale',
    saleId,
    lines: [{ sourceItemId: cl.sourceItemId, productId: id, name: cl.name, unit: cl.unit, qty: 1, unitPrice: cl.unitPrice, costPrice: cl.costPrice, factor: cl.factor }],
    refunded: 0,
    refundMethod: 'cash',
    decimals: 0,
  });
  assert.equal((await getProduct(db, id))!.stockQty, 25 + 24);
});

test('switching a cart line between piece and carton keeps the quantity, resets the price', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product(), 0, [carton]);
  const p = (await getProduct(db, id))!;
  let cart = addToCart(emptyCart(), toCartProduct(p), 2);
  cart = { ...cart, lines: [{ ...cart.lines[0], priceOverride: toMoney(10) }] };
  const key = cart.lines[0].key;
  cart = switchLineProduct(cart, key, asPack(cart.lines[0].product, p.packs.map((k) => ({ ...k }))[0]));
  assert.equal(cart.lines[0].qty, 2);
  assert.equal(cart.lines[0].priceOverride, null);
  assert.equal(computeCart(cart, pricing).total, toMoney(2300));
  cart = switchLineProduct(cart, key, asPack(cart.lines[0].product, null));
  assert.equal(computeCart(cart, pricing).total, toMoney(100));
});

test('buying by the carton: stock in pieces, cost per piece, batch with expiry', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const sup = await supplier(db);
  const id = await createProduct(db, product({ costPrice: toMoney(0) }), 0, [carton]);
  const p = (await getProduct(db, id))!;
  const purchaseId = await completePurchase(db, {
    partyId: sup,
    lines: [
      { key: 'a', productId: id, name: p.name, unit: 'Carton', qty: 2, unitCost: toMoney(960), packId: p.packs[0].id, factor: 24, batchNo: 'B-17', expiryDate: '2027-03-31' },
    ],
    discount: 0,
    paid: 0,
    paymentMethod: 'cash',
    decimals: 0,
  });
  const after = (await getProduct(db, id))!;
  assert.equal(after.stockQty, 48);
  assert.equal(after.costPrice, toMoney(40));
  const batches = await listBatches(db, id);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].qtyLeft, 48);
  assert.equal(batches[0].expiryDate, '2027-03-31');
  assert.equal(batches[0].purchaseNumber, 'PUR-000001');
  const pu = (await getPurchase(db, purchaseId))!;
  assert.equal(pu.items[0].batchNo, 'B-17');
  assert.equal(pu.items[0].factor, 24);

  // Returning one carton to the supplier takes 24 out of that purchase's batch.
  const rl = (await returnablePurchaseLines(db, purchaseId))[0];
  assert.equal(rl.factor, 24);
  await completeReturn(db, {
    side: 'purchase',
    purchaseId,
    lines: [{ sourceItemId: rl.sourceItemId, productId: id, name: rl.name, unit: rl.unit, qty: 1, unitPrice: rl.unitPrice, costPrice: rl.costPrice, factor: rl.factor }],
    refunded: 0,
    refundMethod: 'cash',
    decimals: 0,
  });
  assert.equal((await getProduct(db, id))!.stockQty, 24);
  assert.equal((await listBatches(db, id))[0].qtyLeft, 24);
});

test('sales take stock from the batch that expires first (FEFO)', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product({ barcode: null, trackExpiry: true }));
  await receiveBatch(db, { productId: id, qty: 10, batchNo: 'LATE', expiryDate: '2027-06-30' });
  await receiveBatch(db, { productId: id, qty: 5, batchNo: 'EARLY', expiryDate: '2027-01-31' });
  await receiveBatch(db, { productId: id, qty: 4, batchNo: 'NODATE', expiryDate: null });
  const p = (await getProduct(db, id))!;
  assert.equal(p.stockQty, 19);
  const totals = computeCart(addToCart(emptyCart(), toCartProduct(p), 7), pricing);
  await completeSale(db, totals, { kind: 'retail', currency: 'PKR', taxMode: 'exclusive', paymentMethod: 'cash', paid: totals.total, numberPrefix: 'INV-' });
  const left = Object.fromEntries((await listBatches(db, id, true)).map((b) => [b.batchNo, b.qtyLeft]));
  assert.deepEqual(left, { EARLY: 0, LATE: 8, NODATE: 4 });
  assert.equal(await unbatchedQty(db, id), 0);
});

test('expiry list, summary and write-off', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product({ barcode: null, trackExpiry: true }));
  await receiveBatch(db, { productId: id, qty: 6, batchNo: 'A', expiryDate: '2026-11-30' });
  await receiveBatch(db, { productId: id, qty: 8, batchNo: 'B', expiryDate: '2026-12-20' });
  await receiveBatch(db, { productId: id, qty: 9, batchNo: 'C', expiryDate: '2027-05-01' });
  const soon = await expiringBatches(db, '2027-01-04');
  assert.deepEqual(soon.map((b) => b.batchNo), ['A', 'B']);
  const sum = await expirySummary(db, 30, '2026-12-05');
  assert.equal(sum.expired, 1);
  assert.equal(sum.soon, 1);
  assert.equal(sum.expiredValue, toMoney(6 * 40));

  const a = soon[0];
  assert.equal(await writeOffBatch(db, a.id), 6);
  assert.equal((await getProduct(db, id))!.stockQty, 17);
  assert.equal((await listBatches(db, id)).map((b) => b.batchNo).join(), 'B,C');
  const mv = await db.getFirstAsync<{ reason: string; qty_change: number }>(
    `SELECT reason, qty_change FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 1`,
    [id],
  );
  assert.deepEqual({ ...mv }, { reason: 'damaged', qty_change: -6 });
  await assert.rejects(writeOffBatch(db, a.id), /Nothing left/);
});

test('stock count: scans add up, cartons count 24, apply sets stock and keeps the variance', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const cat = await db.runAsync(`INSERT INTO categories (name, color, sort, created_at) VALUES ('Drinks', '#000', 0, '2026-12-01')`, []);
  const juice = await createProduct(db, product({ categoryId: cat.lastInsertRowId }), 50, [carton]);
  const water = await createProduct(db, product({ name: 'Water', barcode: null, categoryId: cat.lastInsertRowId, costPrice: toMoney(20) }), 10);
  const cola = await createProduct(db, product({ name: 'Cola', barcode: null, categoryId: cat.lastInsertRowId }), 7);

  const countId = await startCount(db, { categoryId: cat.lastInsertRowId });
  assert.equal(await addCounted(db, countId, juice, 24), 24); // one carton scanned
  assert.equal(await addCounted(db, countId, juice, 1), 25);
  await setCounted(db, countId, water, 12);
  let c = (await getCount(db, countId))!;
  assert.equal(c.lines.length, 3); // cola listed as not counted yet
  assert.equal(c.lines.find((l) => l.productId === cola)?.counted, null);
  assert.equal(c.lines.find((l) => l.productId === juice)?.expected, 50);
  assert.equal(c.lines.find((l) => l.productId === juice)?.packs[0].factor, 24);

  const r = await applyCount(db, countId);
  assert.equal(r.changed, 2);
  assert.equal(r.varianceQty, -25 + 2);
  assert.equal(r.varianceValue, toMoney(-25 * 40 + 2 * 20));
  assert.equal((await getProduct(db, juice))!.stockQty, 25);
  assert.equal((await getProduct(db, water))!.stockQty, 12);
  assert.equal((await getProduct(db, cola))!.stockQty, 7); // not counted: unchanged

  c = (await getCount(db, countId))!;
  assert.equal(c.status, 'applied');
  assert.equal(c.lines.length, 2);
  assert.equal(c.lines.find((l) => l.productId === juice)?.expected, 50); // frozen
  await assert.rejects(setCounted(db, countId, juice, 1), /closed/);

  const other = await startCount(db);
  await discardCount(db, other);
  assert.deepEqual((await listCounts(db)).map((x) => x.status).sort(), ['applied', 'discarded']);
});

test('orders keep the pack; delivering rebuilds the carton line', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product(), 100, [carton]);
  const p = (await getProduct(db, id))!;
  const totals = computeCart(addToCart(emptyCart('wholesale'), toCartProduct(p, p.packs[0].id), 2), pricing);
  const shop = await createParty(db, { name: 'Shop', phone: null, address: null, kind: 'customer', priceTier: 'wholesale', creditLimit: null, note: null });
  const orderId = await saveOrder(db, { type: 'order', totals, kind: 'wholesale', partyId: shop, numberPrefix: 'SO-' });
  const o = (await getOrder(db, orderId))!;
  assert.equal(o.items[0].packId, p.packs[0].id);
  assert.equal(o.items[0].factor, 24);
  const { cart, missing } = orderToCart(o, new Map([[id, toCartProduct(p)]]), null);
  assert.deepEqual(missing, []);
  assert.equal(cart.lines[0].product.packId, p.packs[0].id);
  assert.equal(cart.lines[0].priceOverride, null);

  // Pack removed since booking: deliver 48 pieces at the booked price per piece.
  const noPack = { ...toCartProduct(p), packs: [] };
  const again = orderToCart(o, new Map([[id, noPack]]), null);
  assert.equal(again.cart.lines[0].qty, 48);
  assert.equal(computeCart(again.cart, pricing).total, o.total);
});

test('in-store barcode for a product or pack without one', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const id = await createProduct(db, product({ barcode: null }), 0, [{ ...carton, barcode: null }]);
  const a = await assignInternalBarcode(db, id);
  const p = (await getProduct(db, id))!;
  const b = await assignInternalBarcode(db, id, p.packs[0].id);
  assert.match(a, /^200\d{10}$/);
  assert.notEqual(a, b);
  const q = (await getProduct(db, id))!;
  assert.equal(q.barcode, a);
  assert.equal(q.packs[0].barcode, b);
});
