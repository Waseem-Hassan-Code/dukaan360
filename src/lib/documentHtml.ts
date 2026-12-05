import { escapeHtml, PAYMENT_LABELS, type ReceiptBusiness } from './receiptHtml';
import { formatDate, formatDateTime } from './dates';
import { formatDay } from './expiry';
import { formatMoney, formatPercent, formatQty, type Money, type MoneyFormat } from './money';
import type { OrderWithItems, ReturnWithItems, SaleWithItems } from '../db/types';

/** Extra business details printed on A4 documents. */
export type DocumentExtras = {
  terms: string;
  bankDetails: string;
};

export type DocLine = {
  name: string;
  qty: number;
  unit: string;
  rate: Money;
  discount: Money;
  taxRate: number;
  amount: Money;
};

export type A4Document = {
  title: string;
  number: string;
  date: string;
  /** "Due by", "Valid until", "Against invoice" … */
  meta: Array<[string, string]>;
  billTo: { name: string; phone?: string | null; address?: string | null; area?: string | null } | null;
  lines: DocLine[];
  totals: Array<[string, Money, 'normal' | 'strong' | 'muted']>;
  /** Account block: previous balance → total due → paid → balance. */
  account?: Array<[string, Money, 'normal' | 'strong']>;
  note?: string | null;
  showTax: boolean;
  showDiscount: boolean;
  signatures: boolean;
};

export function a4Html(doc: A4Document, biz: ReceiptBusiness, extras: DocumentExtras, fmt: MoneyFormat): string {
  const e = escapeHtml;
  const m = (v: Money) => e(formatMoney(v, fmt));
  const head = `<th class="n">#</th><th>Item</th><th class="n">Qty</th><th class="n">Rate</th>${doc.showDiscount ? '<th class="n">Discount</th>' : ''}${
    doc.showTax ? '<th class="n">Tax</th>' : ''
  }<th class="n">Amount</th>`;
  const rows = doc.lines
    .map(
      (l, i) => `<tr><td class="n muted">${i + 1}</td><td>${e(l.name)}</td><td class="n">${e(formatQty(l.qty))} ${e(l.unit)}</td><td class="n">${m(
        l.rate,
      )}</td>${doc.showDiscount ? `<td class="n">${l.discount > 0 ? m(l.discount) : '–'}</td>` : ''}${
        doc.showTax ? `<td class="n">${l.taxRate > 0 ? formatPercent(l.taxRate) : '–'}</td>` : ''
      }<td class="n">${m(l.amount)}</td></tr>`,
    )
    .join('');
  const totals = doc.totals
    .map(([k, v, w]) => `<tr class="${w}"><td>${e(k)}</td><td class="n">${m(v)}</td></tr>`)
    .join('');
  const account = doc.account?.length
    ? `<table class="sum acct"><tr><td colspan="2" class="cap">Account</td></tr>${doc.account
        .map(([k, v, w]) => `<tr class="${w}"><td>${e(k)}</td><td class="n">${v < 0 ? '−' : ''}${m(Math.abs(v))}</td></tr>`)
        .join('')}</table>`
    : '';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #1d1712; font-size: 11px; margin: 0; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; padding-bottom: 12px; border-bottom: 3px solid #E8673A; }
  h1 { font-size: 22px; margin: 0 0 2px; }
  .doc { text-align: right; }
  .doc h2 { font-size: 20px; margin: 0; letter-spacing: 0.5px; color: #C24E24; }
  .muted { color: #6b5f55; }
  .grid { display: flex; gap: 16px; margin: 14px 0; }
  .box { flex: 1; border: 1px solid #e2d7cb; border-radius: 8px; padding: 10px 12px; }
  .cap { font-size: 9px; letter-spacing: 0.8px; color: #6b5f55; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  .items th { text-align: left; font-size: 10px; color: #6b5f55; border-bottom: 1.5px solid #1d1712; padding: 6px 5px; }
  .items td { padding: 6px 5px; border-bottom: 1px solid #efe7de; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .after { display: flex; gap: 16px; justify-content: flex-end; margin-top: 12px; }
  .sum { width: 48%; }
  .sum td { padding: 4px 6px; }
  .sum .strong td { font-weight: 800; font-size: 13px; border-top: 1.5px solid #1d1712; }
  .sum .muted td { color: #6b5f55; }
  .acct { background: #faf5ef; border-radius: 8px; }
  .foot { margin-top: 18px; display: flex; gap: 16px; }
  .sign { display: flex; justify-content: space-between; margin-top: 42px; }
  .sign div { width: 40%; border-top: 1px solid #1d1712; padding-top: 4px; text-align: center; color: #6b5f55; }
  pre { font-family: inherit; white-space: pre-wrap; margin: 4px 0 0; }
</style></head><body>
  <div class="top">
    <div>
      <h1>${e(biz.name || '')}</h1>
      ${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}
      ${biz.address ? `<div class="muted">${e(biz.address).replace(/\n/g, '<br/>')}</div>` : ''}
      ${biz.phone ? `<div class="muted">${e(biz.phone)}</div>` : ''}
      ${biz.taxId ? `<div class="muted">${e(biz.taxIdLabel || 'Tax ID')}: ${e(biz.taxId)}</div>` : ''}
    </div>
    <div class="doc">
      <h2>${e(doc.title.toUpperCase())}</h2>
      <div><b>${e(doc.number)}</b></div>
      <div class="muted">${e(doc.date)}</div>
      ${doc.meta.map(([k, v]) => `<div class="muted">${e(k)}: ${e(v)}</div>`).join('')}
    </div>
  </div>
  ${
    doc.billTo
      ? `<div class="grid"><div class="box"><div class="cap">BILL TO</div><div style="font-size:13px;font-weight:700;margin-top:2px">${e(doc.billTo.name)}</div>${
          doc.billTo.phone ? `<div>${e(doc.billTo.phone)}</div>` : ''
        }${doc.billTo.address ? `<div class="muted">${e(doc.billTo.address)}</div>` : ''}${
          doc.billTo.area ? `<div class="muted">Area: ${e(doc.billTo.area)}</div>` : ''
        }</div></div>`
      : '<div style="height:14px"></div>'
  }
  <table class="items"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
  <div class="after">${account}<table class="sum">${totals}</table></div>
  ${doc.note ? `<p class="muted" style="margin-top:12px">${e(doc.note)}</p>` : ''}
  <div class="foot">
    ${extras.bankDetails.trim() ? `<div class="box"><div class="cap">PAYMENT DETAILS</div><pre>${e(extras.bankDetails.trim())}</pre></div>` : ''}
    ${extras.terms.trim() ? `<div class="box"><div class="cap">TERMS</div><pre>${e(extras.terms.trim())}</pre></div>` : ''}
  </div>
  ${doc.signatures ? '<div class="sign"><div>Received by</div><div>Authorised signature</div></div>' : ''}
</body></html>`;
}

function saleLines(items: SaleWithItems['items']): DocLine[] {
  return items.map((i) => ({
    name: i.name,
    qty: i.qty,
    unit: i.unit,
    rate: i.unitPrice,
    discount: i.discount,
    taxRate: i.taxRate,
    amount: i.total,
  }));
}

export function invoiceDocument(sale: SaleWithItems, billTo: A4Document['billTo']): A4Document {
  const lines = saleLines(sale.items);
  const account =
    sale.partyId != null && sale.previousBalance != null && sale.balanceAfter != null
      ? ([
          ['Previous balance', sale.previousBalance, 'normal'],
          ['This invoice', sale.total, 'normal'],
          ['Total due', sale.previousBalance + sale.total, 'strong'],
          [`Paid${sale.paid > 0 ? ` (${PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod})` : ''}`, sale.paid, 'normal'],
          [sale.balanceAfter >= 0 ? 'Balance due' : 'Advance', sale.balanceAfter, 'strong'],
        ] as A4Document['account'])
      : undefined;
  return {
    title: 'Invoice',
    number: sale.number,
    date: formatDateTime(sale.createdAt),
    meta: [['Payment', PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod]],
    billTo,
    lines,
    totals: [
      ['Subtotal', sale.subtotal, 'normal'],
      ...(sale.discount > 0 ? ([['Discount', -sale.discount, 'muted']] as A4Document['totals']) : []),
      ...(sale.tax > 0 ? ([[sale.taxMode === 'inclusive' ? 'Tax (included)' : 'Tax', sale.tax, 'muted']] as A4Document['totals']) : []),
      ['Total', sale.total, 'strong'],
      ...(sale.partyId == null ? ([['Paid', sale.paid - sale.changeDue, 'normal']] as A4Document['totals']) : []),
    ],
    account,
    note: sale.note,
    showTax: sale.items.some((i) => i.tax > 0),
    showDiscount: sale.items.some((i) => i.discount > 0),
    signatures: sale.kind === 'wholesale',
  };
}

export function orderDocument(o: OrderWithItems, billTo: A4Document['billTo'], quoteValidDays: number): A4Document {
  const meta: Array<[string, string]> = [];
  if (o.type === 'quote') {
    meta.push([
      'Valid until',
      o.dueDate ? formatDay(o.dueDate) : formatDate(new Date(new Date(o.createdAt).getTime() + quoteValidDays * 86400000).toISOString()),
    ]);
  } else if (o.dueDate) meta.push(['Delivery', formatDay(o.dueDate)]);
  if (o.status === 'delivered' && o.saleNumber) meta.push(['Invoiced as', o.saleNumber]);
  if (o.status === 'cancelled') meta.push(['Status', 'Cancelled']);
  return {
    title: o.type === 'quote' ? 'Quotation' : 'Sales order',
    number: o.number,
    date: formatDateTime(o.createdAt),
    meta,
    billTo,
    lines: o.items.map((i) => ({
      name: i.name,
      qty: i.qty,
      unit: i.unit,
      rate: i.unitPrice,
      discount: i.discount,
      taxRate: i.taxRate,
      amount: i.total,
    })),
    totals: [
      ['Subtotal', o.subtotal, 'normal'],
      ...(o.discount > 0 ? ([['Discount', -o.discount, 'muted']] as A4Document['totals']) : []),
      ...(o.tax > 0 ? ([['Tax', o.tax, 'muted']] as A4Document['totals']) : []),
      ['Total', o.total, 'strong'],
    ],
    note: o.note,
    showTax: o.items.some((i) => i.taxRate > 0),
    showDiscount: o.items.some((i) => i.discount > 0),
    signatures: o.type === 'order',
  };
}

/** Credit note (customer return) or debit note (return to supplier). */
export function returnDocument(r: ReturnWithItems, billTo: A4Document['billTo']): A4Document {
  const meta: Array<[string, string]> = [];
  if (r.saleNumber) meta.push(['Against invoice', r.saleNumber]);
  if (r.purchaseNumber) meta.push(['Against purchase', r.purchaseNumber]);
  if (r.reason) meta.push(['Reason', r.reason]);
  const onAccount = r.total - r.refunded;
  return {
    title: r.side === 'sale' ? 'Credit note' : 'Debit note',
    number: r.number,
    date: formatDateTime(r.createdAt),
    meta,
    billTo,
    lines: r.items.map((i) => ({ name: i.name, qty: i.qty, unit: i.unit, rate: i.unitPrice, discount: 0, taxRate: 0, amount: i.total })),
    totals: [
      ['Value returned', r.total, 'strong'],
      ...(r.refunded > 0
        ? ([[`${r.side === 'sale' ? 'Refunded' : 'Received back'}${r.refundMethod ? ` (${PAYMENT_LABELS[r.refundMethod]})` : ''}`, r.refunded, 'normal']] as A4Document['totals'])
        : []),
      ...(r.partyId != null && onAccount > 0 ? ([['Adjusted in account', onAccount, 'normal']] as A4Document['totals']) : []),
    ],
    note: r.note,
    showTax: false,
    showDiscount: false,
    signatures: true,
  };
}
