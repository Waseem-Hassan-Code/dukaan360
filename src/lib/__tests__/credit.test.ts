import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  averageCost,
  balanceAfterPurchase,
  balanceAfterSale,
  balanceSide,
  billStatus,
  computePurchase,
  overCreditLimit,
  quickPayments,
} from '../credit';
import { toMoney } from '../money';

test('balance side', () => {
  assert.equal(balanceSide(5), 'receive');
  assert.equal(balanceSide(-5), 'pay');
  assert.equal(balanceSide(0), 'settled');
});

test('sale carries the unpaid part forward', () => {
  // Old balance 500, bill 1200, pays 1000 → owes 700
  assert.equal(balanceAfterSale(toMoney(500), toMoney(1200), toMoney(1000)), toMoney(700));
  // Pays bill + old balance → settled
  assert.equal(balanceAfterSale(toMoney(500), toMoney(1200), toMoney(1700)), 0);
  // Pays more → advance (we owe them)
  assert.equal(balanceAfterSale(0, toMoney(100), toMoney(150)), toMoney(-50));
});

test('purchase carries the unpaid part forward', () => {
  // We owe 300, new bill 1000, pay 800 → we owe 500
  assert.equal(balanceAfterPurchase(toMoney(-300), toMoney(1000), toMoney(800)), toMoney(-500));
  assert.equal(balanceAfterPurchase(0, toMoney(1000), 0), toMoney(-1000));
});

test('bill status', () => {
  assert.equal(billStatus(100, 100), 'paid');
  assert.equal(billStatus(100, 120), 'paid');
  assert.equal(billStatus(100, 40), 'partial');
  assert.equal(billStatus(100, 0), 'unpaid');
});

test('credit limit', () => {
  assert.equal(overCreditLimit(null, toMoney(1e6)), false);
  assert.equal(overCreditLimit(toMoney(1000), toMoney(1000)), false);
  assert.equal(overCreditLimit(toMoney(1000), toMoney(1001)), true);
});

test('weighted average cost', () => {
  // 10 @ 100 + 10 @ 120 → 110
  assert.equal(averageCost(10, toMoney(100), 10, toMoney(120)), toMoney(110));
  // nothing on hand → new cost
  assert.equal(averageCost(0, toMoney(100), 5, toMoney(90)), toMoney(90));
  assert.equal(averageCost(-3, toMoney(100), 5, toMoney(90)), toMoney(90));
  // zero received keeps the cost
  assert.equal(averageCost(10, toMoney(100), 0, toMoney(1)), toMoney(100));
});

test('purchase totals with discount', () => {
  const t = computePurchase(
    [
      { key: 'a', productId: 1, name: 'A', unit: 'pc', qty: 24, unitCost: toMoney(55.5) },
      { key: 'b', productId: 2, name: 'B', unit: 'kg', qty: 2.5, unitCost: toMoney(200) },
      { key: 'c', productId: 3, name: 'C', unit: 'pc', qty: 0, unitCost: toMoney(10) },
    ],
    toMoney(32),
    2,
  );
  assert.equal(t.lines.length, 2);
  assert.equal(t.subtotal, toMoney(1332 + 500));
  assert.equal(t.total, toMoney(1800));
  assert.equal(t.itemCount, 26.5);
  assert.equal(computePurchase([], toMoney(5), 2).total, 0);
});

test('quick payment options', () => {
  const sale = quickPayments(toMoney(1000), toMoney(300), 'sale');
  assert.deepEqual(
    sale.map((x) => x.amount),
    [toMoney(1000), toMoney(1300), 0],
  );
  const noOld = quickPayments(toMoney(1000), toMoney(-50), 'sale');
  assert.equal(noOld.length, 2);
  const purchase = quickPayments(toMoney(1000), toMoney(-400), 'purchase');
  assert.equal(purchase[1].amount, toMoney(1400));
});

import { receiptHtml } from '../receiptHtml';
import { entryTitle, reminderText, statementHtml } from '../statementHtml';

const biz = { name: 'Ali Traders', address: '', phone: '', taxIdLabel: 'NTN', taxId: '', taxLabel: 'GST', footer: '', tagline: 'Distributor: Nestlé, Sufi' };
const fmt = { currency: 'PKR', decimals: 0, locale: 'en-US' };

test('credit receipt shows previous balance, total due and balance', () => {
  const html = receiptHtml(
    {
      id: 1, number: 'INV-000009', kind: 'wholesale', status: 'completed', currency: 'PKR', taxMode: 'exclusive',
      subtotal: toMoney(2800), discount: 0, tax: 0, total: toMoney(2800), cost: 0, paid: toMoney(2000), changeDue: 0,
      paymentMethod: 'cash', customerName: null, note: null, itemCount: 10, createdAt: '2026-12-05T10:00:00.000Z',
      partyId: 3, partyName: 'Bismillah Store', previousBalance: toMoney(500), balanceAfter: toMoney(1300), items: [],
    },
    biz,
    fmt,
  );
  assert.ok(html.includes('Bismillah Store'));
  assert.ok(html.includes('Previous balance'));
  assert.ok(html.includes('Total due'));
  assert.ok(html.includes('3,300'));
  assert.ok(html.includes('Balance due'));
  assert.ok(html.includes('1,300'));
  assert.ok(html.includes('Distributor: Nestlé, Sufi'));
});

test('statement and reminder text', () => {
  const party = {
    id: 3, name: 'Bismillah Store', phone: '0300', address: null, kind: 'customer' as const, priceTier: 'wholesale' as const,
    creditLimit: null, note: null, active: true, createdAt: '', balance: toMoney(1300), lastActivity: null,
  };
  const entries = [
    { id: 2, partyId: 3, type: 'payment_in' as const, amount: toMoney(-2000), method: 'cash' as const, refType: 'sale' as const, refId: 1, refNumber: 'INV-000009', note: null, createdAt: '2026-12-05T10:00:01.000Z', runningBalance: toMoney(1300) },
    { id: 1, partyId: 3, type: 'sale' as const, amount: toMoney(3300), method: null, refType: 'sale' as const, refId: 1, refNumber: 'INV-000009', note: null, createdAt: '2026-12-05T10:00:00.000Z', runningBalance: toMoney(3300) },
  ];
  const html = statementHtml(party, entries, biz, fmt, new Date('2026-12-05T12:00:00Z'));
  assert.ok(html.indexOf('Sale INV-000009') < html.indexOf('Payment received (Cash)'));
  assert.ok(html.includes('1,300 due to us'));
  assert.equal(entryTitle({ type: 'payment_out', refNumber: null, method: 'bank', note: null }), 'Payment made (Bank transfer)');
  assert.match(reminderText(party, 'Ali Traders', fmt), /Bismillah Store, your balance with Ali Traders is \S+\s?1,300/);
  assert.match(reminderText({ ...party, balance: 0 }, 'Ali Traders', fmt), /settled/);
});
