import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addToCart,
  computeCart,
  emptyCart,
  priceFor,
  removeLine,
  updateLine,
  type CartProduct,
  type PricingSettings,
} from '../cart';
import { toMoney } from '../money';

const product = (over: Partial<CartProduct> = {}): CartProduct => ({
  id: 1,
  name: 'Cola',
  barcode: '2000000000015',
  unit: 'pc',
  retailPrice: toMoney(100),
  wholesalePrice: toMoney(90),
  wholesaleMinQty: 12,
  costPrice: toMoney(70),
  taxRate: null,
  trackStock: true,
  stockQty: 50,
  ...over,
});

const noTax: PricingSettings = { decimals: 2, taxEnabled: false, taxMode: 'exclusive', defaultTaxRate: 0 };

test('priceFor: retail, bulk tier break, wholesale mode', () => {
  const p = product();
  assert.deepEqual(priceFor(p, 'retail', 1), { price: toMoney(100), tier: 'retail' });
  assert.deepEqual(priceFor(p, 'retail', 12), { price: toMoney(90), tier: 'wholesale' });
  assert.deepEqual(priceFor(p, 'wholesale', 1), { price: toMoney(90), tier: 'wholesale' });
  assert.deepEqual(priceFor(product({ wholesalePrice: null }), 'wholesale', 5), { price: toMoney(100), tier: 'retail' });
  assert.deepEqual(priceFor(product({ wholesaleMinQty: 0 }), 'retail', 500), { price: toMoney(100), tier: 'retail' });
});

test('adding the same product merges quantities', () => {
  let s = emptyCart();
  s = addToCart(s, product());
  s = addToCart(s, product());
  assert.equal(s.lines.length, 1);
  assert.equal(s.lines[0].qty, 2);
  s = addToCart(s, product({ id: 2, name: 'Chips' }), 3);
  assert.equal(s.lines.length, 2);
});

test('totals without tax, with hint for next tier', () => {
  const s = addToCart(emptyCart(), product(), 3);
  const t = computeCart(s, noTax);
  assert.equal(t.subtotal, toMoney(300));
  assert.equal(t.total, toMoney(300));
  assert.equal(t.cost, toMoney(210));
  assert.equal(t.profit, toMoney(90));
  assert.deepEqual(t.lines[0].nextTier, { minQty: 12, price: toMoney(90) });
});

test('exclusive tax is added on top', () => {
  const s = addToCart(emptyCart(), product(), 2);
  const t = computeCart(s, { decimals: 2, taxEnabled: true, taxMode: 'exclusive', defaultTaxRate: 1700 });
  assert.equal(t.taxTotal, toMoney(34));
  assert.equal(t.total, toMoney(234));
  assert.equal(t.profit, toMoney(200 - 140));
});

test('inclusive tax is extracted from the price', () => {
  const s = addToCart(emptyCart(), product({ retailPrice: toMoney(115) }), 1);
  const t = computeCart(s, { decimals: 2, taxEnabled: true, taxMode: 'inclusive', defaultTaxRate: 1500 });
  assert.equal(t.total, toMoney(115));
  assert.equal(t.taxTotal, toMoney(15));
});

test('product tax rate overrides the default', () => {
  const s = addToCart(emptyCart(), product({ taxRate: 0 }), 1);
  const t = computeCart(s, { decimals: 2, taxEnabled: true, taxMode: 'exclusive', defaultTaxRate: 1700 });
  assert.equal(t.taxTotal, 0);
});

test('line and cart discounts; cart discount is spread exactly', () => {
  let s = addToCart(emptyCart(), product(), 1);
  s = addToCart(s, product({ id: 2, name: 'B', retailPrice: toMoney(50) }), 1);
  s = updateLine(s, s.lines[0].key, { discount: { type: 'percent', value: 1000 } }); // 10% off 100
  s = { ...s, discount: { type: 'amount', value: toMoney(10) } };
  const t = computeCart(s, noTax);
  assert.equal(t.lineDiscounts, toMoney(10));
  assert.equal(t.cartDiscount, toMoney(10));
  assert.equal(t.total, toMoney(130));
  assert.equal(t.lines[0].cartDiscount + t.lines[1].cartDiscount, toMoney(10));
});

test('discount never exceeds the amount', () => {
  let s = addToCart(emptyCart(), product(), 1);
  s = { ...s, discount: { type: 'amount', value: toMoney(500) } };
  assert.equal(computeCart(s, noTax).total, 0);
});

test('price override marks the line custom', () => {
  let s = addToCart(emptyCart(), product(), 2);
  s = updateLine(s, s.lines[0].key, { priceOverride: toMoney(80) });
  const t = computeCart(s, noTax);
  assert.equal(t.lines[0].tier, 'custom');
  assert.equal(t.total, toMoney(160));
});

test('zero quantity removes the line; removeLine works', () => {
  let s = addToCart(emptyCart(), product(), 2);
  s = updateLine(s, s.lines[0].key, { qty: 0 });
  assert.equal(s.lines.length, 0);
  s = addToCart(s, product(), 1);
  s = removeLine(s, s.lines[0].key);
  assert.equal(s.lines.length, 0);
});

test('weighed items and zero-decimal currencies', () => {
  const s = addToCart(emptyCart(), product({ unit: 'kg', retailPrice: toMoney(333), wholesaleMinQty: 0 }), 1.5);
  const t = computeCart(s, { decimals: 0, taxEnabled: false, taxMode: 'exclusive', defaultTaxRate: 0 });
  assert.equal(t.total, toMoney(500)); // 499.5 → 500
});

test('over-stock flag', () => {
  const s = addToCart(emptyCart(), product({ stockQty: 1 }), 2);
  assert.equal(computeCart(s, noTax).lines[0].overStock, true);
});
