import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createProduct, getProduct } from '../products';
import { createParty, recordPayment, partyBalance } from '../parties';
import { completeSale } from '../sales';
import { completePurchase } from '../purchases';
import { completeReturn, returnableSaleLines } from '../returns';
import { addExpense, deleteExpense, expenseCategories, expensesByCategory, listExpenses } from '../expenses';
import { addCashMove, closeShift, currentShift, listShifts, openShift, shiftReport } from '../shifts';
import { buildReport } from '../reports';
import { exportCsv, EXPORTS } from '../exporters';
import { backupInfo, createBackup, readBackup, restoreBackup } from '../backup';
import { toCartProduct, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart } from '../../lib/cart';
import { toMoney } from '../../lib/money';

const pricing = { decimals: 0, taxEnabled: true, taxMode: 'exclusive' as const, defaultTaxRate: 0 };

const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Tea 200g',
  sku: null,
  barcode: null,
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(300),
  retailPrice: toMoney(400),
  wholesalePrice: null,
  wholesaleMinQty: 0,
  taxRate: 1000, // 10%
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

async function sell(db: TestDb, productId: number, qty: number, opts: { partyId?: number | null; paid?: number; method?: 'cash' | 'card' } = {}) {
  const p = (await getProduct(db, productId))!;
  const totals = computeCart(addToCart(emptyCart(), toCartProduct(p), qty), pricing);
  const paid = opts.paid ?? totals.total;
  return {
    id: await completeSale(db, totals, {
      kind: 'retail',
      currency: 'PKR',
      taxMode: 'exclusive',
      paymentMethod: opts.method ?? 'cash',
      paid,
      partyId: opts.partyId ?? null,
      numberPrefix: 'INV-',
    }),
    total: totals.total,
  };
}

test('schema v5 adds expenses, shifts and cash moves', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  assert.ok(SCHEMA_VERSION >= 5);
  const names = (await db.getAllAsync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`, [])).map((x) => x.name);
  for (const n of ['expenses', 'shifts', 'cash_moves']) assert.ok(names.includes(n), n);
});

test('expenses: add, list, totals by category, categories learnt from use', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  await addExpense(db, { category: 'Electricity', amount: toMoney(5000), method: 'cash', spentAt: '2026-12-02T10:00:00.000Z' });
  await addExpense(db, { category: 'Tea & food', amount: toMoney(300), method: 'cash', spentAt: '2026-12-03T10:00:00.000Z' });
  const id = await addExpense(db, { category: 'Tea & food', amount: toMoney(200), method: 'mobile', paidTo: 'Dhaba', spentAt: '2026-12-04T10:00:00.000Z' });
  await assert.rejects(addExpense(db, { category: ' ', amount: 5, method: 'cash' }), /spent on/);
  await assert.rejects(addExpense(db, { category: 'Rent', amount: 0, method: 'cash' }), /amount/);
  const by = await expensesByCategory(db, '2026-12-01', '2026-12-31');
  assert.deepEqual(by.map((b) => [b.category, b.amount]), [
    ['Electricity', toMoney(5000)],
    ['Tea & food', toMoney(500)],
  ]);
  const cats = await expenseCategories(db);
  assert.equal(cats[0], 'Tea & food');
  assert.ok(cats.includes('Rent'));
  assert.equal(cats.filter((c) => c === 'Electricity').length, 1);
  await deleteExpense(db, id);
  assert.equal((await listExpenses(db)).length, 2);
});

test('cash drawer: expected cash follows cash sales, refunds, account payments, expenses and cash in/out', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const tea = await createProduct(db, product(), 100);
  const cust = await createParty(db, { name: 'Akram', phone: null, address: null, kind: 'customer', priceTier: 'retail', creditLimit: null, note: null });
  const sup = await createParty(db, { name: 'Tapal', phone: null, address: null, kind: 'supplier', priceTier: 'retail', creditLimit: null, note: null });

  await assert.rejects(addCashMove(db, { direction: 'in', amount: 100 }), /Open the cash drawer/);
  const shiftId = await openShift(db, { openingCash: toMoney(2000) });
  await assert.rejects(openShift(db, { openingCash: 0 }), /already open/);

  const a = await sell(db, tea, 2, { paid: toMoney(1000) }); // 880 bill, 1000 handed, 120 change
  await sell(db, tea, 1, { method: 'card' }); // card: not in the drawer
  await sell(db, tea, 3, { partyId: cust, paid: toMoney(500), method: 'cash' }); // account sale, 500 paid now
  await recordPayment(db, { partyId: cust, direction: 'in', amount: toMoney(300), method: 'cash' });
  await completePurchase(db, {
    partyId: sup,
    lines: [{ key: 'x', productId: tea, name: 'Tea', unit: 'pc', qty: 10, unitCost: toMoney(300) }],
    discount: 0,
    paid: toMoney(1000),
    paymentMethod: 'cash',
    decimals: 0,
  });
  const line = (await returnableSaleLines(db, a.id))[0];
  await completeReturn(db, {
    side: 'sale',
    saleId: a.id,
    lines: [{ sourceItemId: line.sourceItemId, productId: tea, name: line.name, unit: line.unit, qty: 1, unitPrice: line.unitPrice, unitTax: line.unitTax, costPrice: line.costPrice }],
    refunded: 0,
    refundMethod: 'cash',
    decimals: 0,
  }); // walk-in: refunded in full, 440
  await addExpense(db, { category: 'Tea & food', amount: toMoney(150), method: 'cash' });
  await addCashMove(db, { direction: 'out', amount: toMoney(1000), reason: 'To bank' });
  await addCashMove(db, { direction: 'in', amount: toMoney(500), reason: 'Change' });

  const shift = (await currentShift(db))!;
  const rep = await shiftReport(db, shift);
  assert.equal(rep.cash.walkInSales, toMoney(880));
  assert.equal(rep.cash.receivedOnAccounts, toMoney(800));
  assert.equal(rep.cash.paidToAccounts, toMoney(1000));
  assert.equal(rep.cash.walkInRefunds, toMoney(440));
  assert.equal(rep.cash.expenses, toMoney(150));
  assert.equal(rep.expectedCash, toMoney(2000 + 880 + 800 - 1000 - 440 - 150 - 1000 + 500), JSON.stringify(rep.cash));
  assert.equal(rep.sales.count, 3);
  assert.equal(rep.sales.onCredit, toMoney(1320 - 500));
  assert.deepEqual(
    rep.methods.map((m) => [m.method, m.in, m.out]),
    [
      ['cash', toMoney(1680), toMoney(1590)],
      ['card', toMoney(440), 0],
    ],
  );

  const closed = await closeShift(db, shiftId, { countedCash: rep.expectedCash - toMoney(50), note: 'Short 50' });
  assert.equal(closed.shift.status, 'closed');
  assert.equal(closed.shift.difference, -toMoney(50));
  assert.equal(closed.shift.expectedCash, rep.expectedCash);
  assert.equal(await currentShift(db), null);
  await assert.rejects(closeShift(db, shiftId, { countedCash: 0 }), /already closed/);
  // A sale after closing doesn't change the closed shift.
  await sell(db, tea, 1);
  assert.equal((await shiftReport(db, closed.shift)).expectedCash, rep.expectedCash);
  assert.equal((await listShifts(db)).length, 1);
});

test('report: net sales, profit after returns and expenses, by product, tax and methods', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const tea = await createProduct(db, product(), 100);
  const soap = await createProduct(db, product({ name: 'Soap', costPrice: toMoney(80), retailPrice: toMoney(100), taxRate: 0 }), 100);
  const a = await sell(db, tea, 2); // 800 + 80 tax, cost 600
  await sell(db, soap, 5, { method: 'card' }); // 500, cost 400
  const line = (await returnableSaleLines(db, a.id))[0];
  await completeReturn(db, {
    side: 'sale',
    saleId: a.id,
    lines: [{ sourceItemId: line.sourceItemId, productId: tea, name: line.name, unit: line.unit, qty: 1, unitPrice: line.unitPrice, unitTax: line.unitTax, costPrice: line.costPrice }],
    refunded: 0,
    refundMethod: 'cash',
    decimals: 0,
  });
  await addExpense(db, { category: 'Rent', amount: toMoney(100), method: 'bank' });

  const r = await buildReport(db, '2000-01-01', '9999');
  assert.equal(r.bills, 2);
  assert.equal(r.sales, toMoney(880 + 500));
  assert.equal(r.returns, toMoney(440));
  assert.equal(r.netSales, toMoney(940));
  assert.equal(r.tax, toMoney(40));
  assert.equal(r.cost, toMoney(300 + 400));
  assert.equal(r.grossProfit, toMoney(900 - 700));
  assert.equal(r.expenses, toMoney(100));
  assert.equal(r.netProfit, toMoney(100));
  assert.equal(r.margin, 22.2);
  const teaLine = r.products.find((p) => p.productId === tea)!;
  assert.deepEqual([teaLine.qty, teaLine.revenue, teaLine.cost, teaLine.profit], [1, toMoney(400), toMoney(300), toMoney(100)]);
  assert.deepEqual(r.taxes.map((x) => [x.rate, x.tax]), [
    [0, 0],
    [1000, toMoney(80)],
  ]);
  assert.equal(r.categories[0].name, 'No category');
  assert.equal(r.customers[0].name, 'Walk-in customers');
  assert.deepEqual(r.methods.map((m) => [m.method, m.in, m.out]), [
    ['cash', toMoney(880), toMoney(440)],
    ['card', toMoney(500), 0],
    ['bank', 0, toMoney(100)],
  ]);
  assert.ok(r.series.length >= 1);
});

test('CSV exports: every data set produces a header and its rows', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const tea = await createProduct(db, product({ name: '=HYPERLINK("x")' }), 10);
  await sell(db, tea, 1);
  await addExpense(db, { category: 'Rent', amount: toMoney(100), method: 'cash' });
  for (const e of EXPORTS) {
    const { csv, rows } = await exportCsv(db, e.kind, 2);
    assert.ok(csv.startsWith('﻿'), e.kind);
    assert.ok(csv.split('\r\n').length >= 2, e.kind);
    assert.ok(rows >= 0);
  }
  const sales = await exportCsv(db, 'sales', 2);
  assert.equal(sales.rows, 1);
  assert.ok(sales.csv.includes(',440.00,'));
  const items = await exportCsv(db, 'saleItems', 2);
  assert.ok(items.csv.includes(`"'=HYPERLINK(""x"")"`), 'formula text is neutralised');
});

test('backup round trip restores everything and refuses foreign or newer files', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const tea = await createProduct(db, product(), 10);
  const cust = await createParty(db, { name: 'Akram', phone: '0300', address: null, kind: 'customer', priceTier: 'retail', creditLimit: null, note: null });
  await sell(db, tea, 2, { partyId: cust, paid: 0 });
  await addExpense(db, { category: 'Rent', amount: toMoney(100), method: 'cash' });
  const backup = await createBackup(db, { settings: { businessName: 'Ali Store' } });
  const text = JSON.stringify(backup);

  // Change things after the backup…
  await sell(db, tea, 3);
  await addExpense(db, { category: 'Other', amount: toMoney(5), method: 'cash' });
  // …then restore it into a fresh install too.
  const parsed = readBackup(text);
  assert.equal(backupInfo(parsed).businessName, 'Ali Store');
  assert.equal(backupInfo(parsed).counts.sales, 1);
  const settings = await restoreBackup(db, parsed);
  assert.deepEqual(settings, { businessName: 'Ali Store' });
  assert.equal((await getProduct(db, tea))!.stockQty, 8);
  assert.equal(await partyBalance(db, cust), toMoney(880));
  assert.equal((await listExpenses(db)).length, 1);
  assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check', []), []);

  const other = await fresh();
  await restoreBackup(other!, readBackup(text));
  assert.equal((await getProduct(other!, tea))!.name, 'Tea 200g');

  assert.throws(() => readBackup('not json'), /not a Dukaan360 backup/);
  assert.throws(() => readBackup(JSON.stringify({ app: 'other', tables: {} })), /not a Dukaan360 backup/);
  assert.throws(() => readBackup(JSON.stringify({ ...backup, schemaVersion: SCHEMA_VERSION + 1 })), /newer version/);
});

test('an older (v4) backup restores into v5 tables', async (t) => {
  const old = openTestDb();
  if (!old) return t.skip('node:sqlite not available');
  await migrate(old, 4);
  await createProduct(old, product(), 3);
  const b = await createBackup(old);
  b.schemaVersion = 4;
  const db = await fresh();
  await restoreBackup(db!, readBackup(JSON.stringify(b)));
  assert.equal((await getProduct(db!, 1))!.stockQty, 3);
});
