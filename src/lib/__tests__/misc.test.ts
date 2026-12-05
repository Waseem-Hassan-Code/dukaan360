import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  barRuns,
  barcodeKind,
  barcodeVariants,
  cleanScan,
  ean13Modules,
  gs1CheckDigit,
  internalEan13,
  internalSequence,
  isGs1Valid,
} from '../barcode';
import { cubicBezier } from '../bezier';
import { quickCashOptions } from '../quickCash';
import { toMoney } from '../money';
import { escapeHtml, receiptHtml } from '../receiptHtml';
import { sampleProducts } from '../sampleData';
import { dayKey, rangeBounds } from '../dates';

test('GS1 check digits', () => {
  assert.equal(gs1CheckDigit('400638133393'), 1); // 4006381333931
  assert.equal(isGs1Valid('4006381333931'), true);
  assert.equal(isGs1Valid('4006381333932'), false);
  assert.equal(isGs1Valid('036000291452'), true); // UPC-A
  assert.equal(isGs1Valid('96385074'), true); // EAN-8
  assert.equal(barcodeKind('4006381333931'), 'ean13');
  assert.equal(barcodeKind('036000291452'), 'upca');
  assert.equal(barcodeKind('ABC-123'), 'other');
});

test('internal EAN-13 codes', () => {
  const c = internalEan13(1);
  assert.equal(c.length, 13);
  assert.ok(c.startsWith('200'));
  assert.ok(isGs1Valid(c));
  assert.equal(internalSequence(c), 1);
  assert.equal(internalSequence('4006381333931'), null);
});

test('scan cleanup and UPC/EAN variants', () => {
  assert.equal(cleanScan(' 4006381333931\r\n'), '4006381333931');
  assert.equal(cleanScan(']E04006381333931'), '4006381333931');
  assert.deepEqual(barcodeVariants('036000291452').sort(), ['0036000291452', '036000291452']);
  assert.deepEqual(barcodeVariants('0036000291452').sort(), ['0036000291452', '036000291452']);
});

test('EAN-13 modules', () => {
  const m = ean13Modules('4006381333931');
  assert.ok(m);
  assert.equal(m!.length, 95);
  assert.ok(m!.startsWith('101') && m!.endsWith('101'));
  assert.equal(m!.slice(45, 50), '01010');
  assert.equal(ean13Modules('123'), null);
  assert.deepEqual(barRuns('1011100'), [[0, 1], [2, 3]]);
});

test('quick cash options', () => {
  const opts = quickCashOptions(toMoney(1234), 0);
  assert.equal(opts[0], toMoney(1234));
  assert.ok(opts.includes(toMoney(1500)) || opts.includes(toMoney(2000)));
  assert.ok(opts.every((v, i) => i === 0 || v > opts[i - 1]));
  const usd = quickCashOptions(toMoney(7.4), 2);
  assert.equal(usd[0], toMoney(7.4));
  assert.ok(usd.includes(toMoney(10)));
  assert.deepEqual(quickCashOptions(0, 2), []);
});

test('cubic bezier matches endpoints and is monotonic for standard curves', () => {
  const ease = cubicBezier(0.2, 0, 0, 1);
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  let prev = 0;
  for (let t = 0.05; t < 1; t += 0.05) {
    const v = ease(t);
    assert.ok(v >= prev);
    prev = v;
  }
  assert.ok(Math.abs(cubicBezier(0, 0, 1, 1)(0.5) - 0.5) < 1e-4);
});

test('receipt HTML escapes and includes totals', () => {
  assert.equal(escapeHtml('<b>"A&B"</b>'), '&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;');
  const html = receiptHtml(
    {
      id: 1,
      number: 'INV-000001',
      kind: 'wholesale',
      status: 'completed',
      currency: 'USD',
      taxMode: 'exclusive',
      subtotal: toMoney(20),
      discount: 0,
      tax: toMoney(2),
      total: toMoney(22),
      cost: toMoney(10),
      paid: toMoney(25),
      changeDue: toMoney(3),
      paymentMethod: 'cash',
      customerName: 'Ali <script>',
      note: null,
      itemCount: 2,
      createdAt: '2026-12-03T10:00:00.000Z',
      partyId: null,
      partyName: null,
      previousBalance: null,
      balanceAfter: null,
      items: [
        {
          id: 1,
          saleId: 1,
          productId: 1,
          name: 'Tea & Biscuits',
          barcode: null,
          unit: 'pc',
          qty: 2,
          unitPrice: toMoney(10),
          priceTier: 'wholesale',
          discount: 0,
          taxRate: 1000,
          tax: toMoney(2),
          total: toMoney(22),
          costPrice: toMoney(5),
        },
      ],
    },
    { name: 'My Shop', address: '', phone: '', taxIdLabel: 'VAT No', taxId: '', taxLabel: 'VAT', footer: 'Thanks!' },
    { currency: 'USD', decimals: 2, locale: 'en-US' },
  );
  assert.ok(html.includes('Tea &amp; Biscuits'));
  assert.ok(html.includes('Ali &lt;script&gt;'));
  assert.ok(html.includes('$22.00'));
  assert.ok(html.includes('VAT 10%'));
  assert.ok(html.includes('WHOLESALE'));
  assert.ok(html.includes('Change'));
});

test('sample data scales by currency with valid barcodes', () => {
  const usd = sampleProducts('USD');
  const pkr = sampleProducts('PKR');
  assert.equal(usd.length, pkr.length);
  assert.ok(pkr[0].retail > usd[0].retail * 100);
  for (const p of usd) {
    assert.ok(isGs1Valid(p.barcode));
    assert.ok(p.wholesale <= p.retail && p.cost <= p.wholesale);
  }
  assert.equal(new Set(usd.map((p) => p.barcode)).size, usd.length);
});

test('dates', () => {
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
  const r = rangeBounds('7d', new Date(2026, 11, 3, 15));
  assert.equal(new Date(r.from!).getDate(), 27);
  assert.equal(rangeBounds('all').from, null);
});
