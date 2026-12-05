import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asPack, baseOf, formatPackQty, packPrices, splitIntoPacks, type CartPack } from '../packs';
import { daysUntil, expiryStatus, expiryText, parseExpiryInput, dayPlus } from '../expiry';
import { code128Modules } from '../barcode';
import { barcodeModules, labelCount, labelsHtml, labelSlots, sheetCount, type LabelItem } from '../labels';
import { countSummary } from '../stockCount';
import { toMoney } from '../money';
import type { CartProduct } from '../cart';

const base: CartProduct = {
  id: 1,
  name: 'Juice',
  barcode: '111',
  unit: 'pc',
  retailPrice: toMoney(50),
  wholesalePrice: toMoney(45),
  wholesaleMinQty: 12,
  costPrice: toMoney(40),
  taxRate: null,
  trackStock: true,
  stockQty: 60,
};
const carton: CartPack = { id: 9, name: 'Carton', factor: 24, barcode: '999', retailPrice: null, wholesalePrice: toMoney(1000) };

test('pack prices fill from the base unit', () => {
  assert.deepEqual(packPrices(base, carton), { retailPrice: toMoney(1200), wholesalePrice: toMoney(1000) });
  assert.deepEqual(packPrices({ retailPrice: toMoney(10), wholesalePrice: null }, { ...carton, wholesalePrice: null }), {
    retailPrice: toMoney(240),
    wholesalePrice: null,
  });
});

test('asPack makes a per-pack snapshot and can go back', () => {
  const p = asPack(base, carton);
  assert.equal(p.unit, 'Carton');
  assert.equal(p.barcode, '999');
  assert.equal(p.factor, 24);
  assert.equal(p.stockQty, 2.5);
  assert.equal(p.costPrice, toMoney(960));
  assert.equal(p.wholesaleMinQty, 0);
  assert.equal(baseOf(p), base);
  assert.equal(asPack(p, null), base);
  // Packing a pack starts from the base again, never 24 × 24.
  assert.equal(asPack(p, carton).retailPrice, toMoney(1200));
});

test('splitting stock into packs', () => {
  const packs = [
    { name: 'Carton', factor: 24 },
    { name: 'Dozen', factor: 12 },
  ];
  assert.deepEqual(splitIntoPacks(53, 'pc', packs), [
    { unit: 'Carton', qty: 2 },
    { unit: 'pc', qty: 5 },
  ]);
  assert.equal(formatPackQty(36, 'pc', packs), '1 Carton + 1 Dozen');
  assert.equal(formatPackQty(0, 'pc', packs), '0 pc');
  assert.equal(formatPackQty(-30, 'pc', packs), '-1 Carton + -6 pc');
  assert.equal(formatPackQty(7.5, 'kg', []), '7.5 kg');
});

test('expiry dates', () => {
  assert.equal(daysUntil('2026-12-10', '2026-12-05'), 5);
  assert.equal(daysUntil('2027-03-01', '2027-02-28'), 1);
  assert.equal(expiryStatus('2026-12-01', 30, '2026-12-05'), 'expired');
  assert.equal(expiryStatus('2026-12-05', 30, '2026-12-05'), 'today');
  assert.equal(expiryStatus('2026-12-20', 30, '2026-12-05'), 'soon');
  assert.equal(expiryStatus('2027-06-20', 30, '2026-12-05'), 'ok');
  assert.equal(expiryStatus(null, 30, '2026-12-05'), 'none');
  assert.equal(expiryText('2026-12-02', '2026-12-05'), 'Expired 3 days ago');
  assert.equal(expiryText('2026-12-06', '2026-12-05'), '1 day left');
  assert.equal(dayPlus('2026-12-25', 10), '2027-01-04');
});

test('reading typed expiry dates', () => {
  assert.equal(parseExpiryInput('2027-03-31'), '2027-03-31');
  assert.equal(parseExpiryInput('31/03/2027'), '2027-03-31');
  assert.equal(parseExpiryInput('5.4.27'), '2027-04-05');
  assert.equal(parseExpiryInput('02/2028'), '2028-02-29');
  assert.equal(parseExpiryInput('3/27'), '2027-03-31');
  assert.equal(parseExpiryInput('31/02/2027'), null);
  assert.equal(parseExpiryInput('13/2027'), null);
  assert.equal(parseExpiryInput('soon'), null);
  assert.equal(parseExpiryInput(''), null);
});

test('code 128: set C for even digit strings, set B otherwise', () => {
  const b = code128Modules('ABC')!;
  // quiet 10 + (start + 3 chars + check) × 11 + stop 13 + quiet 10
  assert.equal(b.length, 10 + 5 * 11 + 13 + 10);
  assert.ok(b.startsWith('0'.repeat(10) + '11010010000')); // Start B
  assert.ok(b.endsWith('1100011101011' + '0'.repeat(10))); // Stop
  const c = code128Modules('123456')!;
  assert.equal(c.length, 10 + 5 * 11 + 13 + 10); // start + 3 pairs + check
  assert.ok(c.startsWith('0'.repeat(10) + '11010011100')); // Start C
  assert.equal(code128Modules(''), null);
  assert.equal(code128Modules('é'), null);
});

test('labels pick EAN-13 when valid, Code 128 otherwise', () => {
  assert.equal(barcodeModules('2000000000015')?.kind, 'ean13');
  assert.equal(barcodeModules('2000000000016')?.kind, 'code128');
  assert.equal(barcodeModules('SKU-42')?.kind, 'code128');
});

const item = (over: Partial<LabelItem> = {}): LabelItem => ({
  key: 'k',
  productId: 1,
  packId: null,
  name: 'Juice <250ml>',
  unitText: null,
  code: '2000000000015',
  price: toMoney(50),
  extra: null,
  copies: 2,
  ...over,
});

test('label slots, counts and sheets', () => {
  const items = [item(), item({ key: 'b', copies: 3 })];
  assert.equal(labelCount(items), 5);
  const slots = labelSlots(items, 2);
  assert.equal(slots.length, 7);
  assert.equal(slots[0], null);
  assert.equal(sheetCount(items, 'a4-3x8', 0), 1);
  assert.equal(sheetCount(items, 'a4-3x8', 22), 2);
  assert.equal(sheetCount(items, 'roll-50x30', 22), 5); // rolls ignore skipped labels
  assert.equal(sheetCount([], 'a4-3x8', 0), 0);
});

test('labels html escapes names and draws barcodes', () => {
  const html = labelsHtml([item({ copies: 25 })], {
    layoutId: 'a4-3x8',
    skip: 0,
    showName: true,
    showPrice: true,
    businessName: 'Ali & Sons',
    money: { currency: 'PKR', decimals: 0, locale: 'en-PK' },
  });
  assert.ok(html.includes('Juice &lt;250ml&gt;'));
  assert.ok(html.includes('Ali &amp; Sons'));
  assert.equal((html.match(/class="pg"/g) ?? []).length, 2);
  assert.equal((html.match(/class="lb"/g) ?? []).length, 25);
  assert.ok(html.includes('<svg'));
  assert.ok(html.includes('size: 210mm 297mm'));
});

test('count summary', () => {
  const s = countSummary([
    { counted: 10, expected: 12, costPrice: toMoney(5) },
    { counted: 4, expected: 4, costPrice: toMoney(1) },
    { counted: 7, expected: 5, costPrice: toMoney(2) },
    { counted: null, expected: 9, costPrice: toMoney(3) },
  ]);
  assert.deepEqual(s, {
    counted: 3,
    matched: 1,
    short: 1,
    over: 1,
    varianceQty: 0,
    varianceValue: toMoney(-10 + 4),
    shortValue: toMoney(-10),
    overValue: toMoney(4),
  });
});
