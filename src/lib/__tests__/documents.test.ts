import { test } from 'node:test';
import assert from 'node:assert/strict';
import { a4Html, invoiceDocument, orderDocument, returnDocument } from '../documentHtml';
import { toMoney } from '../money';
import type { OrderWithItems, ReturnWithItems, SaleWithItems } from '../../db/types';

const biz = { name: 'Ali & Sons Traders', address: 'Shop 4, Raja Bazar', phone: '051 555', taxIdLabel: 'NTN', taxId: '123', taxLabel: 'GST', footer: '', tagline: 'Distributor: Nestlé' };
const extras = { terms: 'Goods once sold\ncan be returned within 7 days.', bankDetails: 'Meezan Bank\nIBAN PK00 0000' };
const fmt = { currency: 'PKR', decimals: 0, locale: 'en-US' };

const sale: SaleWithItems = {
  id: 1, number: 'INV-000012', kind: 'wholesale', status: 'completed', currency: 'PKR', taxMode: 'exclusive',
  subtotal: toMoney(2000), discount: toMoney(100), tax: toMoney(323), total: toMoney(2223), cost: 0,
  paid: toMoney(1000), changeDue: 0, paymentMethod: 'bank', customerName: null, note: 'Deliver to back door', itemCount: 20,
  createdAt: '2026-12-05T09:00:00.000Z', partyId: 7, partyName: 'Madina Store', previousBalance: toMoney(500), balanceAfter: toMoney(1723),
  items: [
    { id: 1, saleId: 1, productId: 1, name: 'Tea <1kg>', barcode: null, unit: 'pc', qty: 20, unitPrice: toMoney(100), priceTier: 'wholesale', discount: toMoney(100), taxRate: 1700, tax: toMoney(323), total: toMoney(2223), costPrice: 0 },
  ],
};

test('A4 invoice with account block, terms, bank and escaping', () => {
  const html = a4Html(invoiceDocument(sale, { name: 'Madina Store', phone: '0300', area: 'Route 3' }), biz, extras, fmt);
  assert.ok(html.includes('INVOICE'));
  assert.ok(html.includes('INV-000012'));
  assert.ok(html.includes('Ali &amp; Sons Traders'));
  assert.ok(html.includes('Tea &lt;1kg&gt;'));
  assert.ok(html.includes('Previous balance'));
  assert.ok(html.includes('Balance due'));
  assert.ok(html.includes('2,723')); // total due = 500 + 2223
  assert.ok(html.includes('17%'));
  assert.ok(html.includes('Area: Route 3'));
  assert.ok(html.includes('IBAN PK00 0000'));
  assert.ok(html.includes('Authorised signature'));
  assert.ok(html.includes('Distributor: Nestlé'));
});

test('quotation and order documents', () => {
  const order: OrderWithItems = {
    id: 2, number: 'QT-000003', type: 'quote', status: 'open', partyId: null, partyName: null, customerName: 'Hotel Grand',
    area: null, kind: 'retail', subtotal: toMoney(500), discount: 0, tax: 0, total: toMoney(500), itemCount: 5, note: null,
    dueDate: null, saleId: null, saleNumber: null, createdAt: '2026-12-05T09:00:00.000Z',
    items: [{ id: 1, orderId: 2, productId: 1, name: 'Water', unit: 'pc', qty: 5, unitPrice: toMoney(100), discount: 0, taxRate: 0, total: toMoney(500) }],
  };
  const q = a4Html(orderDocument(order, { name: 'Hotel Grand' }, 7), biz, extras, fmt);
  assert.ok(q.includes('QUOTATION'));
  assert.ok(q.includes('Valid until'));
  assert.ok(!q.includes('Authorised signature'));
  const so = a4Html(orderDocument({ ...order, type: 'order', number: 'SO-000001', dueDate: '2026-12-08', status: 'delivered', saleNumber: 'INV-000020' }, null, 7), biz, extras, fmt);
  assert.ok(so.includes('SALES ORDER'));
  assert.ok(so.includes('Invoiced as: INV-000020'));
});

test('credit note shows refund and account adjustment', () => {
  const r: ReturnWithItems = {
    id: 1, number: 'RET-000001', side: 'sale', saleId: 1, saleNumber: 'INV-000012', purchaseId: null, purchaseNumber: null,
    partyId: 7, partyName: 'Madina Store', total: toMoney(360), tax: 0, cost: 0, refunded: toMoney(60), refundMethod: 'cash',
    itemCount: 4, reason: 'Expired', note: null, createdAt: '2026-12-05T10:00:00.000Z',
    items: [{ id: 1, returnId: 1, sourceItemId: 1, productId: 1, name: 'Tea', unit: 'pc', qty: 4, unitPrice: toMoney(90), total: toMoney(360), tax: 0, costPrice: 0, restock: true }],
  };
  const html = a4Html(returnDocument(r, { name: 'Madina Store' }), biz, extras, fmt);
  assert.ok(html.includes('CREDIT NOTE'));
  assert.ok(html.includes('Against invoice: INV-000012'));
  assert.ok(html.includes('Refunded (Cash)'));
  assert.ok(html.includes('Adjusted in account'));
  assert.ok(a4Html(returnDocument({ ...r, side: 'purchase' }, null), biz, extras, fmt).includes('DEBIT NOTE'));
});
