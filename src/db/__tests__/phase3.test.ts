import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createProduct, getProduct, listMovements } from '../products';
import { createParty, listAreas, listLedger, listParties, partyBalance, recordPayment } from '../parties';
import { completeSale, getSale } from '../sales';
import { completePurchase } from '../purchases';
import { completeReturn, getReturn, listReturns, returnablePurchaseLines, returnableSaleLines } from '../returns';
import { getOrder, listOrders, orderCounts, saveOrder, setOrderStatus } from '../orders';
import { moneyFlow, periodSummary } from '../stats';
import { toCartProduct, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart, type CartProduct } from '../../lib/cart';
import { orderToCart } from '../../lib/orderCart';
import { toMoney } from '../../lib/money';
import { dayKey, startOfDay } from '../../lib/dates';

const pricing = { decimals: 0, taxEnabled: false, taxMode: 'exclusive' as const, defaultTaxRate: 0 };

const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Biscuit Box',
  sku: null,
  barcode: null,
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(80),
  retailPrice: toMoney(100),
  wholesalePrice: toMoney(90),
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

async function sale(db: TestDb, productId: number, qty: number, partyId: number | null, paid: number, kind: 'retail' | 'wholesale' = 'retail') {
  const p = (await getProduct(db, productId))!;
  const totals = computeCart(addToCart(emptyCart(kind), toCartProduct(p), qty), pricing);
  return completeSale(db, totals, { kind, currency: 'PKR', taxMode: 'exclusive', paymentMethod: 'cash', paid, partyId, numberPrefix: 'INV-' });
}

test('schema v3 keeps ledger data through the rebuild', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  assert.ok(SCHEMA_VERSION >= 3);
  const pid = await createParty(db, { name: 'A', phone: null, address: null, area: 'Saddar', kind: 'customer', priceTier: 'retail', creditLimit: null, note: null }, toMoney(250));
  assert.equal(await partyBalance(db, pid), toMoney(250));
  assert.deepEqual(await listAreas(db), ['Saddar']);
  assert.equal((await listParties(db, { area: 'saddar' })).length, 1);
  assert.equal((await listParties(db, { search: 'Sadd' })).length, 1);
});

test('walk-in return: refunded in full, restocks, reduces revenue', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const prod = await createProduct(db, product(), 20);
  const saleId = await sale(db, prod, 5, null, toMoney(500));
  const lines = await returnableSaleLines(db, saleId);
  assert.equal(lines[0].unitPrice, toMoney(100));
  const rid = await completeReturn(db, {
    side: 'sale',
    saleId,
    lines: [{ ...lines[0], qty: 2, restock: true }],
    refunded: 0, // ignored for walk-in: always refunded in full
    refundMethod: 'cash',
    reason: 'Expired',
    decimals: 0,
  });
  const ret = (await getReturn(db, rid))!;
  assert.equal(ret.number, 'RET-000001');
  assert.equal(ret.total, toMoney(200));
  assert.equal(ret.refunded, toMoney(200));
  assert.equal(ret.saleNumber, 'INV-000001');
  assert.equal(ret.cost, toMoney(160));
  assert.equal((await getProduct(db, prod))!.stockQty, 17);
  assert.equal((await listMovements(db, prod))[0].reason, 'returned');

  // Can't return more than is left on the bill
  await assert.rejects(
    completeReturn(db, { side: 'sale', saleId, lines: [{ ...lines[0], qty: 4 }], refunded: 0, refundMethod: 'cash', decimals: 0 }),
    /Only 3 pc/,
  );
  assert.equal((await returnableSaleLines(db, saleId))[0].returned, 2);

  const today = startOfDay().toISOString();
  const sum = await periodSummary(db, today);
  assert.equal(sum.revenue, toMoney(300));
  assert.equal(sum.returns, toMoney(200));
  assert.equal(sum.profit, toMoney(500 - 400 - (200 - 160)));
  const flow = await moneyFlow(db, today);
  assert.equal(flow.received, toMoney(500));
  assert.equal(flow.paidOut, toMoney(200));
});

test('damaged goods are not restocked', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const prod = await createProduct(db, product(), 10);
  const saleId = await sale(db, prod, 3, null, toMoney(300));
  const [line] = await returnableSaleLines(db, saleId);
  await completeReturn(db, { side: 'sale', saleId, lines: [{ ...line, qty: 1, restock: false }], refunded: 0, refundMethod: 'cash', decimals: 0 });
  assert.equal((await getProduct(db, prod))!.stockQty, 7);
});

test('account return reduces the balance, part refunded in cash', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const pid = await createParty(db, { name: 'Shop B', phone: null, address: null, kind: 'customer', priceTier: 'wholesale', creditLimit: null, note: null });
  const prod = await createProduct(db, product(), 50);
  const saleId = await sale(db, prod, 10, pid, 0, 'wholesale'); // owes 900
  assert.equal(await partyBalance(db, pid), toMoney(900));
  const [line] = await returnableSaleLines(db, saleId);
  assert.equal(line.unitPrice, toMoney(90));
  await assert.rejects(
    completeReturn(db, { side: 'sale', saleId, lines: [{ ...line, qty: 2 }], refunded: toMoney(500), refundMethod: 'cash', decimals: 0 }),
    /more than/,
  );
  await completeReturn(db, { side: 'sale', saleId, lines: [{ ...line, qty: 4 }], refunded: toMoney(60), refundMethod: 'cash', decimals: 0 });
  // 900 − 360 returned + 60 cash given back = 600
  assert.equal(await partyBalance(db, pid), toMoney(600));
  const ledger = await listLedger(db, pid);
  assert.ok(ledger.some((e) => e.type === 'sale_return' && e.refNumber === 'RET-000001'));
  assert.ok(ledger.some((e) => e.type === 'payment_out' && e.refType === 'return'));
  assert.equal((await listReturns(db, { saleId })).length, 1);
  assert.equal((await listReturns(db, { search: 'Shop B' })).length, 1);
});

test('return to supplier reduces what we owe and removes stock', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const sup = await createParty(db, { name: 'Peek Freans Agency', phone: null, address: null, kind: 'supplier', priceTier: 'retail', creditLimit: null, note: null });
  const prod = await createProduct(db, product(), 0);
  const purId = await completePurchase(db, {
    partyId: sup,
    lines: [{ key: 'x', productId: prod, name: 'Biscuit Box', unit: 'pc', qty: 24, unitCost: toMoney(75) }],
    discount: 0,
    paid: 0,
    paymentMethod: 'cash',
    decimals: 0,
  });
  assert.equal(await partyBalance(db, sup), toMoney(-1800));
  const [line] = await returnablePurchaseLines(db, purId);
  assert.equal(line.unitPrice, toMoney(75));
  await completeReturn(db, { side: 'purchase', purchaseId: purId, lines: [{ ...line, qty: 4 }], refunded: 0, refundMethod: 'cash', reason: 'Damaged', decimals: 0 });
  assert.equal(await partyBalance(db, sup), toMoney(-1500));
  assert.equal((await getProduct(db, prod))!.stockQty, 20);
  // Supplier return without a bill needs the supplier
  await assert.rejects(
    completeReturn(db, { side: 'purchase', lines: [{ productId: prod, name: 'Biscuit Box', unit: 'pc', qty: 1, unitPrice: toMoney(75), costPrice: toMoney(75) }], refunded: 0, refundMethod: 'cash', decimals: 0 }),
    /supplier/,
  );
});

test('quotations and orders: save, list by area, convert to a sale', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const shop = await createParty(db, { name: 'Al-Madina Store', phone: null, address: null, area: 'Route 3', kind: 'customer', priceTier: 'wholesale', creditLimit: null, note: null });
  const prod = await createProduct(db, product(), 100);
  const p = (await getProduct(db, prod))!;
  const totals = computeCart(addToCart(emptyCart('wholesale'), toCartProduct(p), 12), pricing);

  await assert.rejects(saveOrder(db, { type: 'order', totals, kind: 'wholesale', numberPrefix: 'SO-' }), /Choose/);
  const quoteId = await saveOrder(db, { type: 'quote', totals, kind: 'wholesale', customerName: 'Walk-in buyer', numberPrefix: 'QT-' });
  const orderId = await saveOrder(db, { type: 'order', totals, kind: 'wholesale', partyId: shop, dueDate: dayKey(new Date()), numberPrefix: 'SO-' });

  const order = (await getOrder(db, orderId))!;
  assert.equal(order.number, 'SO-000001');
  assert.equal(order.area, 'Route 3'); // taken from the shop
  assert.equal(order.total, toMoney(1080));
  assert.equal(order.items[0].unitPrice, toMoney(90));
  assert.equal((await getOrder(db, quoteId))!.number, 'QT-000001');
  assert.equal((await listOrders(db, { type: 'order', area: 'route 3' })).length, 1);
  assert.equal((await listOrders(db, { search: 'Al-Madina' })).length, 1);
  const counts = await orderCounts(db, dayKey(new Date()));
  assert.deepEqual([counts.openOrders, counts.openQuotes, counts.dueToday], [1, 1, 1]);
  assert.equal((await getProduct(db, prod))!.stockQty, 100); // booking doesn't touch stock

  // Price changed since booking: the booked price is kept as a custom price
  const changed: CartProduct = { ...toCartProduct(p), wholesalePrice: toMoney(95) };
  const { cart, missing } = orderToCart(order, new Map([[prod, changed]]), { id: shop, name: 'Al-Madina Store', phone: null, priceTier: 'wholesale', creditLimit: null });
  assert.deepEqual(missing, []);
  assert.equal(cart.lines[0].priceOverride, toMoney(90));
  assert.equal(cart.orderRef?.number, 'SO-000001');
  const recomputed = computeCart(cart, pricing);
  assert.equal(recomputed.total, toMoney(1080));

  const saleId = await completeSale(db, recomputed, {
    kind: 'wholesale',
    currency: 'PKR',
    taxMode: 'exclusive',
    paymentMethod: 'cash',
    paid: toMoney(500),
    partyId: shop,
    orderId,
    numberPrefix: 'INV-',
  });
  const delivered = (await getOrder(db, orderId))!;
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.saleId, saleId);
  assert.equal(delivered.saleNumber, (await getSale(db, saleId))!.number);
  assert.equal(await partyBalance(db, shop), toMoney(580));
  assert.equal((await getProduct(db, prod))!.stockQty, 88);

  // Deleted products are reported, not silently dropped
  assert.deepEqual(orderToCart(order, new Map(), null).missing, ['Biscuit Box']);

  await setOrderStatus(db, quoteId, 'cancelled');
  assert.equal((await getOrder(db, quoteId))!.status, 'cancelled');
  await setOrderStatus(db, orderId, 'cancelled'); // delivered orders stay delivered
  assert.equal((await getOrder(db, orderId))!.status, 'delivered');
  assert.equal((await listOrders(db, { status: 'open' })).length, 0);

  await recordPayment(db, { partyId: shop, direction: 'in', amount: toMoney(580), method: 'cash' });
  assert.equal(await partyBalance(db, shop), 0);
});

test('upgrading a v2 database keeps balances, bills and links', async (t) => {
  const db = openTestDb();
  if (!db) return t.skip('node:sqlite not available');
  await migrate(db, 2);
  const shop = await db.runAsync(
    `INSERT INTO parties (name, kind, price_tier, active, created_at, updated_at) VALUES ('Old Shop', 'customer', 'retail', 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')`,
    [],
  );
  await db.runAsync(
    `INSERT INTO party_ledger (party_id, type, amount, created_at) VALUES (?, 'opening', 70000, '2026-12-01T00:00:00Z'), (?, 'payment_in', -20000, '2026-12-02T00:00:00Z')`,
    [shop.lastInsertRowId, shop.lastInsertRowId],
  );
  await migrate(db);
  const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  assert.equal(v?.user_version, SCHEMA_VERSION);
  assert.equal(await partyBalance(db, shop.lastInsertRowId), 50000);
  const fk = await db.getAllAsync('PRAGMA foreign_key_check', []);
  assert.deepEqual(fk, []);
  // New entry types are accepted after the rebuild
  await db.runAsync(`INSERT INTO party_ledger (party_id, type, amount, created_at) VALUES (?, 'sale_return', -1000, '2026-12-03T00:00:00Z')`, [
    shop.lastInsertRowId,
  ]);
  assert.equal(await partyBalance(db, shop.lastInsertRowId), 49000);
});
