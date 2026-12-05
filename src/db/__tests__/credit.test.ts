import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openTestDb } from './nodeDb';
import { migrate, SCHEMA_VERSION } from '../schema';
import { createProduct, getProduct, listMovements } from '../products';
import {
  balanceTotals,
  createParty,
  deleteLedgerEntry,
  getParty,
  listLedger,
  listParties,
  listPayments,
  partyBalance,
  recordAdjustment,
  recordPayment,
  removeParty,
  updateParty,
} from '../parties';
import { completeSale, getSale, listSales } from '../sales';
import { completePurchase, getPurchase, listPurchases } from '../purchases';
import { moneyFlow } from '../stats';
import { toCartProduct, type PartyInput, type ProductInput } from '../types';
import { addToCart, computeCart, emptyCart } from '../../lib/cart';
import { toMoney } from '../../lib/money';
import { startOfDay } from '../../lib/dates';

const party = (over: Partial<PartyInput> = {}): PartyInput => ({
  name: 'Bismillah Store',
  phone: '0300 1234567',
  address: null,
  kind: 'customer',
  priceTier: 'wholesale',
  creditLimit: null,
  note: null,
  ...over,
});

const product = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: 'Milk Pack 1 L',
  sku: null,
  barcode: null,
  categoryId: null,
  unit: 'pc',
  costPrice: toMoney(250),
  retailPrice: toMoney(300),
  wholesalePrice: toMoney(280),
  wholesaleMinQty: 0,
  taxRate: null,
  trackStock: true,
  reorderLevel: 0,
  ...over,
});

const pricing = { decimals: 0, taxEnabled: false, taxMode: 'exclusive' as const, defaultTaxRate: 0 };

async function fresh() {
  const db = openTestDb();
  if (!db) return null;
  await migrate(db);
  return db;
}

async function sell(db: NonNullable<Awaited<ReturnType<typeof fresh>>>, productId: number, qty: number, partyId: number | null, paid: number) {
  const p = (await getProduct(db, productId))!;
  const totals = computeCart(addToCart(emptyCart('wholesale'), toCartProduct(p), qty), pricing);
  const id = await completeSale(db, totals, {
    kind: 'wholesale',
    currency: 'PKR',
    taxMode: 'exclusive',
    paymentMethod: 'cash',
    paid,
    partyId,
    numberPrefix: 'INV-',
  });
  return { id, total: totals.total };
}

test('schema v2 adds credit columns to sales', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  assert.equal(v?.user_version, SCHEMA_VERSION);
  const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(sales)', []);
  assert.ok(cols.some((c) => c.name === 'balance_after'));
});

test('credit sales carry the previous balance into the next bill', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const pid = await createParty(db, party(), toMoney(500)); // opening: owes 500
  const prod = await createProduct(db, product(), 100);

  // Bill 1: 10 × 280 = 2800, pays 2000 → 500 + 2800 − 2000 = 1300
  const s1 = await sell(db, prod, 10, pid, toMoney(2000));
  const sale1 = (await getSale(db, s1.id))!;
  assert.equal(sale1.previousBalance, toMoney(500));
  assert.equal(sale1.balanceAfter, toMoney(1300));
  assert.equal(sale1.partyName, 'Bismillah Store');
  assert.equal(sale1.changeDue, 0);
  assert.equal(sale1.paymentMethod, 'cash');

  // Bill 2: all on credit → 1300 + 560 = 1860
  const s2 = await sell(db, prod, 2, pid, 0);
  const sale2 = (await getSale(db, s2.id))!;
  assert.equal(sale2.previousBalance, toMoney(1300));
  assert.equal(sale2.balanceAfter, toMoney(1860));
  assert.equal(sale2.paymentMethod, 'credit');

  // Separate payment of 1000
  await recordPayment(db, { partyId: pid, direction: 'in', amount: toMoney(1000), method: 'mobile', note: 'JazzCash' });
  assert.equal(await partyBalance(db, pid), toMoney(860));

  // Bill 3: pays bill + whole old balance → settled
  const s3 = await sell(db, prod, 1, pid, toMoney(860 + 280));
  assert.equal((await getSale(db, s3.id))!.balanceAfter, 0);
  assert.equal(await partyBalance(db, pid), 0);

  const ledger = await listLedger(db, pid);
  assert.equal(ledger[0].runningBalance, 0); // newest first
  assert.equal(ledger[ledger.length - 1].type, 'opening');
  assert.equal(ledger.filter((e) => e.type === 'sale').length, 3);
  assert.ok(ledger.some((e) => e.refNumber === sale1.number));
  assert.equal((await listSales(db, { partyId: pid })).length, 3);
  assert.equal((await listSales(db, { search: 'Bismillah' })).length, 3);

  // Stock still moves the same way
  assert.equal((await getProduct(db, prod))!.stockQty, 87);
});

test('walk-in sales still need full payment; credit customers can pay nothing', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const prod = await createProduct(db, product(), 10);
  await assert.rejects(sell(db, prod, 1, null, toMoney(10)), /less than/);
  const pid = await createParty(db, party());
  await assert.rejects(sell(db, prod, 1, pid, -1), /negative/);
  const s = await sell(db, prod, 1, pid, 0);
  assert.ok(s.id > 0);
});

test('purchases on credit from several suppliers, average cost and stock', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const nestle = await createParty(db, party({ name: 'Nestlé Distributor', kind: 'supplier', priceTier: 'retail' }));
  const sufi = await createParty(db, party({ name: 'Sufi Oil Agency', kind: 'supplier', priceTier: 'retail' }), toMoney(-2000));
  const milk = await createProduct(db, product(), 10); // 10 @ 250
  const oil = await createProduct(db, product({ name: 'Cooking Oil 5 L', costPrice: toMoney(2400), retailPrice: toMoney(2700) }));

  // Nestlé: 30 milk @ 270 = 8100, pay 5000 → owe 3100
  const p1 = await completePurchase(db, {
    partyId: nestle,
    lines: [{ key: 'a', productId: milk, name: 'Milk Pack 1 L', unit: 'pc', qty: 30, unitCost: toMoney(270) }],
    discount: 0,
    paid: toMoney(5000),
    paymentMethod: 'bank',
    supplierRef: 'N-778',
    decimals: 0,
  });
  const pur1 = (await getPurchase(db, p1))!;
  assert.equal(pur1.number, 'PUR-000001');
  assert.equal(pur1.total, toMoney(8100));
  assert.equal(pur1.previousBalance, 0);
  assert.equal(pur1.balanceAfter, toMoney(-3100));
  assert.equal(pur1.partyName, 'Nestlé Distributor');
  assert.equal(pur1.items.length, 1);
  const milkNow = (await getProduct(db, milk))!;
  assert.equal(milkNow.stockQty, 40);
  assert.equal(milkNow.costPrice, toMoney(265)); // (10×250 + 30×270) / 40
  assert.equal((await listMovements(db, milk))[0].note, 'PUR-000001');

  // Sufi: old payable 2000, 4 oil @ 2450 with 200 discount = 9600, nothing paid → owe 11600
  const p2 = await completePurchase(db, {
    partyId: sufi,
    lines: [{ key: 'b', productId: oil, name: 'Cooking Oil 5 L', unit: 'pc', qty: 4, unitCost: toMoney(2450) }],
    discount: toMoney(200),
    paid: 0,
    paymentMethod: 'cash',
    decimals: 0,
  });
  const pur2 = (await getPurchase(db, p2))!;
  assert.equal(pur2.previousBalance, toMoney(-2000));
  assert.equal(pur2.balanceAfter, toMoney(-11600));
  assert.equal(pur2.paymentMethod, 'credit');
  assert.equal((await getProduct(db, oil))!.costPrice, toMoney(2450)); // nothing on hand before

  // Pay Sufi 6000
  await recordPayment(db, { partyId: sufi, direction: 'out', amount: toMoney(6000), method: 'cash' });
  assert.equal(await partyBalance(db, sufi), toMoney(-5600));

  const totals = await balanceTotals(db);
  assert.equal(totals.toPay, toMoney(3100 + 5600));
  assert.equal(totals.toReceive, 0);
  assert.equal(totals.payCount, 2);

  assert.equal((await listPurchases(db)).length, 2);
  assert.equal((await listPurchases(db, { partyId: sufi })).length, 1);
  assert.equal((await listPurchases(db, { search: 'N-778' })).length, 1);

  const flow = await moneyFlow(db, startOfDay().toISOString());
  assert.equal(flow.paidOut, toMoney(5000 + 6000));

  const suppliers = await listParties(db, { filter: 'suppliers' });
  assert.equal(suppliers.length, 2);
  assert.equal(suppliers[0].name, 'Sufi Oil Agency'); // biggest balance first
  assert.equal((await listParties(db, { filter: 'customers' })).length, 0);
});

test('payments list, money flow, adjustments and removal rules', async (t) => {
  const db = await fresh();
  if (!db) return t.skip('node:sqlite not available');
  const pid = await createParty(db, party({ creditLimit: toMoney(5000) }));
  const prod = await createProduct(db, product(), 50);
  await sell(db, prod, 5, pid, toMoney(400)); // 1400, owes 1000
  await sell(db, prod, 1, null, toMoney(500)); // walk-in 280 cash, change 220
  const payId = await recordPayment(db, { partyId: pid, direction: 'in', amount: toMoney(300), method: 'cash' });

  const flow = await moneyFlow(db, startOfDay().toISOString());
  assert.equal(flow.received, toMoney(280 + 400 + 300));
  assert.equal(flow.soldOnCredit, toMoney(1000));

  const pays = await listPayments(db);
  assert.equal(pays.length, 2);
  assert.ok(pays.every((p) => p.direction === 'in' && p.partyName === 'Bismillah Store'));
  assert.ok(pays.some((p) => p.refType === 'sale' && p.refNumber?.startsWith('INV-')));

  await assert.rejects(removeParty(db, pid), /Settle/);
  // Bill entries cannot be deleted, standalone payments can
  const billEntry = (await listLedger(db, pid)).find((e) => e.type === 'sale')!;
  await assert.rejects(deleteLedgerEntry(db, billEntry.id), /bill/);
  await deleteLedgerEntry(db, payId);
  assert.equal(await partyBalance(db, pid), toMoney(1000));

  await recordAdjustment(db, pid, toMoney(-1000), 'Write-off');
  assert.equal(await partyBalance(db, pid), 0);
  assert.equal(await removeParty(db, pid), 'archived');
  assert.equal((await listParties(db)).length, 0);

  const blank = await createParty(db, party({ name: 'Nobody' }));
  assert.equal(await removeParty(db, blank), 'deleted');

  const other = await createParty(db, party({ name: 'Edit me' }));
  await updateParty(db, other, party({ name: 'Edited', kind: 'both', creditLimit: -5 }));
  const edited = (await getParty(db, other))!;
  assert.equal(edited.name, 'Edited');
  assert.equal(edited.kind, 'both');
  assert.equal(edited.creditLimit, null);
  await assert.rejects(createParty(db, party({ name: '  ' })), /required/);
});
