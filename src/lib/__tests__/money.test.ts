import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocate,
  formatMoney,
  formatPercent,
  multiply,
  parseMoney,
  parseQty,
  percentOf,
  roundMoney,
  toMoney,
} from '../money';

test('toMoney stores mills', () => {
  assert.equal(toMoney(12.5), 12500);
  assert.equal(toMoney(0.1 + 0.2), 300);
  assert.equal(toMoney(NaN), 0);
});

test('roundMoney rounds to currency decimals, half away from zero', () => {
  assert.equal(roundMoney(12345, 2), 12350);
  assert.equal(roundMoney(12344, 2), 12340);
  assert.equal(roundMoney(12500, 0), 13000);
  assert.equal(roundMoney(-12500, 0), -13000);
  assert.equal(roundMoney(12345, 3), 12345);
});

test('multiply handles fractional quantities', () => {
  // 1.25 kg at 9.99 = 12.4875 → 12.49
  assert.equal(multiply(toMoney(9.99), 1.25, 2), 12490);
  assert.equal(multiply(toMoney(280), 3, 0), 840000);
});

test('percentOf uses basis points', () => {
  assert.equal(percentOf(toMoney(100), 1700, 2), toMoney(17));
  assert.equal(percentOf(toMoney(9.99), 500, 2), toMoney(0.5));
});

test('allocate splits exactly', () => {
  const parts = allocate(toMoney(10), [toMoney(1), toMoney(1), toMoney(1)], 2);
  assert.equal(parts.reduce((a, b) => a + b, 0), toMoney(10));
  assert.deepEqual(parts, [3340, 3330, 3330]);
  assert.deepEqual(allocate(0, [1, 2], 2), [0, 0]);
  assert.deepEqual(allocate(1000, [0, 0], 2), [0, 0]);
});

test('parseMoney and parseQty', () => {
  assert.equal(parseMoney('1,250.50'), 1250500);
  assert.equal(parseMoney('  12 '), 12000);
  assert.equal(parseMoney('١٢٫٥'), 12500);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney('1.2.3'), null);
  assert.equal(parseQty('1.2505'), 1.251);
  assert.equal(parseQty('x'), null);
});

test('formatMoney uses currency and decimals', () => {
  assert.equal(formatMoney(toMoney(1234.5), { currency: 'USD', decimals: 2, locale: 'en-US' }), '$1,234.50');
  const pkr = formatMoney(toMoney(1500), { currency: 'PKR', decimals: 0, locale: 'en-US' });
  assert.match(pkr, /1,500/);
  assert.ok(!pkr.includes('.'));
});

test('formatPercent', () => {
  assert.equal(formatPercent(1700), '17%');
  assert.equal(formatPercent(1250), '12.5%');
  assert.equal(formatPercent(825), '8.25%');
});
