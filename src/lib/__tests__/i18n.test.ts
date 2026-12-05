import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dictionary, getLanguage, inPrintLanguage, isRTL, printLanguage, setLanguage, setPrintPreference, t, tn, withLanguage } from '../../i18n/core';
import { collectKeys } from '../../../scripts/i18n-keys';
import { receiptHtml, type ReceiptBusiness } from '../receiptHtml';
import { a4Html, invoiceDocument } from '../documentHtml';
import { entryTitle, reminderText } from '../statementHtml';
import { expiryText } from '../expiry';
import { periodRange } from '../periods';
import type { SaleWithItems } from '../../db/types';

const FSI = '⁨';
const PDI = '⁩';

test('English is the default and returns the key itself', () => {
  assert.equal(getLanguage(), 'en');
  assert.equal(t('Sale complete'), 'Sale complete');
  assert.equal(t('Added {name}', { name: 'Tea' }), 'Added Tea');
  assert.equal(t('Not a real key'), 'Not a real key');
  assert.equal(tn('{count} item', '{count} items', 1), '1 item');
  assert.equal(tn('{count} item', '{count} items', 3), '3 items');
  assert.equal(t('{a} and {b}', { a: 1 }), '1 and {b}', 'unknown placeholders stay visible');
});

test('Urdu translates, keeps placeholders and isolates English inside', () => {
  withLanguage('ur', () => {
    assert.ok(isRTL());
    assert.equal(t('Sale complete'), 'فروخت مکمل');
    const s = t('Added {name}', { name: 'Tea 500g' });
    assert.ok(s.includes(`${FSI}Tea 500g${PDI}`));
    assert.ok(s.includes('شامل'));
    assert.equal(t('Something only typed by a user'), 'Something only typed by a user');
    assert.ok(tn('{count} item', '{count} items', 2).includes('اشیاء'));
  });
  assert.equal(getLanguage(), 'en', 'withLanguage restores the language');
});

test('every string the app translates has Urdu, with the same placeholders', () => {
  const ur = dictionary('ur');
  const keys = collectKeys();
  assert.ok(keys.size > 1000);
  const missing = [...keys].filter((k) => !ur[k]);
  assert.deepEqual(missing, [], `missing Urdu: ${missing.slice(0, 10).join(' | ')}`);
  const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join(',');
  const bad = Object.entries(ur).filter(([k, v]) => ph(k) !== ph(v));
  assert.deepEqual(bad, []);
  const dashes = Object.values(ur).filter((v) => v.includes('—'));
  assert.deepEqual(dashes, []);
});

test('lib helpers speak the current language', () => {
  assert.equal(expiryText('2026-01-01', '2026-01-04'), 'Expired 3 days ago');
  assert.equal(entryTitle({ type: 'payment_in', refNumber: null, method: 'cash', note: null }), 'Payment received (Cash)');
  withLanguage('ur', () => {
    assert.ok(expiryText('2026-01-01', '2026-01-04').includes('ایکسپائر'));
    assert.ok(entryTitle({ type: 'payment_in', refNumber: null, method: 'cash', note: null }).includes('نقد'));
    assert.ok(periodRange('today', new Date(2026, 11, 5)).label.startsWith('آج'));
  });
});

const fmt = { currency: 'PKR', decimals: 0, locale: 'en-PK' };
const biz: ReceiptBusiness = {
  name: 'Bismillah Store',
  address: 'Saddar',
  phone: '0300 1234567',
  taxIdLabel: 'NTN',
  taxId: '123',
  taxLabel: 'Tax',
  footer: 'Thank you for shopping with us!',
};
const sale = {
  id: 1,
  number: 'INV-000042',
  createdAt: '2026-12-05T10:00:00.000Z',
  kind: 'retail',
  currency: 'PKR',
  items: [{ name: 'Tea', qty: 2, unit: 'pc', unitPrice: 100000, discount: 0, tax: 0, taxRate: 0, total: 200000, priceTier: 'retail' }],
  subtotal: 200000,
  discount: 0,
  tax: 0,
  taxMode: 'exclusive',
  total: 200000,
  paid: 200000,
  changeDue: 0,
  paymentMethod: 'cash',
  itemCount: 2,
  partyId: null,
  partyName: null,
  customerName: '',
  previousBalance: null,
  balanceAfter: null,
  note: null,
  staffName: null,
} as unknown as SaleWithItems;

test('printouts follow the printout language: English by default, Urdu right-to-left', () => {
  const en = receiptHtml(sale, biz, fmt);
  assert.ok(en.includes('dir="ltr"'));
  assert.ok(en.includes('Subtotal'));
  assert.ok(!en.includes('<bdi>'));

  setPrintPreference('ur');
  try {
    assert.equal(printLanguage(), 'ur');
    const ur = receiptHtml(sale, biz, fmt);
    assert.ok(ur.includes('dir="rtl"') && ur.includes('lang="ur-PK"'));
    assert.ok(ur.includes('ذیلی ٹوٹل'));
    assert.ok(ur.includes('ہم سے خریداری کا شکریہ'), 'the default footer is translated');
    assert.ok(ur.includes('<bdi>INV-000042</bdi>'));
    assert.ok(ur.includes('Noto Naskh Arabic'));
    assert.ok(ur.includes('text-align: end'));

    const doc = a4Html(invoiceDocument(sale, null), biz, { terms: '', bankDetails: '' }, fmt);
    assert.ok(doc.includes('انوائس'));
    assert.ok(doc.includes('dir="rtl"'));
    assert.ok(reminderText({ name: 'Ali', balance: 50000 }, 'Bismillah Store', fmt).includes('محترم'));
    assert.equal(inPrintLanguage(() => getLanguage()), 'ur');
  } finally {
    setPrintPreference('app');
  }
  assert.equal(getLanguage(), 'en');
  assert.ok(receiptHtml(sale, biz, fmt).includes('Subtotal'));
});

test('setLanguage switches the whole app language (used by tests and boot)', () => {
  setLanguage('ur');
  try {
    assert.equal(t('Cancel'), 'منسوخ');
  } finally {
    setLanguage('en');
  }
  assert.equal(t('Cancel'), 'Cancel');
});
