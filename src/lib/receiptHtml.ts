import { formatMoney, formatPercent, formatQty, type MoneyFormat } from './money';
import { formatDateTime } from './dates';
import type { SaleWithItems } from '../db/types';

export type ReceiptBusiness = {
  name: string;
  address: string;
  phone: string;
  taxIdLabel: string;
  taxId: string;
  taxLabel: string;
  footer: string;
  /** Extra header line, e.g. "Distributor: Nestlé, Sufi". */
  tagline?: string;
};

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  mobile: 'Mobile wallet',
  bank: 'Bank transfer',
  cheque: 'Cheque',
  other: 'Other',
  credit: 'On credit',
};

/** An 80 mm thermal-style receipt. Pure: same input, same HTML. */
export function receiptHtml(sale: SaleWithItems, biz: ReceiptBusiness, fmt: MoneyFormat): string {
  const money = (v: number) => escapeHtml(formatMoney(v, { ...fmt, currency: sale.currency }));
  const e = escapeHtml;
  const rows = sale.items
    .map((i) => {
      const meta = [
        `${formatQty(i.qty)} ${e(i.unit)} × ${money(i.unitPrice)}`,
        i.priceTier === 'wholesale' ? 'wholesale price' : '',
        i.discount > 0 ? `discount −${money(i.discount)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr><td class="name" colspan="2">${e(i.name)}</td></tr>
              <tr class="meta"><td>${meta}</td><td class="amt">${money(i.total)}</td></tr>`;
    })
    .join('');

  const taxRates = [...new Set(sale.items.filter((i) => i.tax > 0).map((i) => i.taxRate))];
  const taxLine =
    sale.tax > 0
      ? `<tr><td>${e(biz.taxLabel)}${taxRates.length === 1 ? ` ${formatPercent(taxRates[0])}` : ''}${
          sale.taxMode === 'inclusive' ? ' (included)' : ''
        }</td><td class="amt">${money(sale.tax)}</td></tr>`
      : '';

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { margin: 6mm 4mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #111; margin: 0 auto; max-width: 72mm; font-size: 11px; }
  .center { text-align: center; }
  h1 { font-size: 16px; margin: 0 0 2px; letter-spacing: 0.2px; }
  .muted { color: #555; }
  hr { border: none; border-top: 1px dashed #999; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; vertical-align: top; }
  .name { font-weight: 600; padding-top: 5px; }
  .meta td { color: #444; font-size: 10px; }
  .amt { text-align: right; white-space: nowrap; padding-left: 8px; font-variant-numeric: tabular-nums; }
  .total td { font-size: 15px; font-weight: 800; padding-top: 4px; }
  .badge { display: inline-block; border: 1px solid #111; border-radius: 4px; padding: 1px 6px; font-size: 9px; font-weight: 700; letter-spacing: 0.6px; }
</style></head>
<body>
  <div class="center">
    <h1>${e(biz.name || 'Receipt')}</h1>
    ${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}
    ${biz.address ? `<div class="muted">${e(biz.address).replace(/\n/g, '<br/>')}</div>` : ''}
    ${biz.phone ? `<div class="muted">${e(biz.phone)}</div>` : ''}
    ${biz.taxId ? `<div class="muted">${e(biz.taxIdLabel || 'Tax ID')}: ${e(biz.taxId)}</div>` : ''}
  </div>
  <hr/>
  <table>
    <tr><td>${sale.kind === 'wholesale' ? '<span class="badge">WHOLESALE</span> ' : ''}Receipt</td><td class="amt">${e(sale.number)}</td></tr>
    <tr><td class="muted">${e(formatDateTime(sale.createdAt))}</td><td class="amt muted">${e(PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod)}</td></tr>
    ${sale.staffName ? `<tr><td class="muted" colspan="2">Served by ${e(sale.staffName)}</td></tr>` : ''}
    ${sale.partyName || sale.customerName ? `<tr><td>Customer</td><td class="amt">${e(sale.partyName ?? sale.customerName ?? '')}</td></tr>` : ''}
  </table>
  <hr/>
  <table>${rows}</table>
  <hr/>
  <table>
    <tr><td>Subtotal</td><td class="amt">${money(sale.subtotal)}</td></tr>
    ${sale.discount > 0 ? `<tr><td>Discount</td><td class="amt">−${money(sale.discount)}</td></tr>` : ''}
    ${taxLine}
    <tr class="total"><td>${sale.partyId != null ? 'Bill total' : 'Total'}</td><td class="amt">${money(sale.total)}</td></tr>
    ${
      sale.partyId != null && sale.previousBalance != null && sale.balanceAfter != null
        ? `<tr><td>Previous balance</td><td class="amt">${money(sale.previousBalance)}</td></tr>
           <tr><td><b>Total due</b></td><td class="amt"><b>${money(sale.previousBalance + sale.total)}</b></td></tr>
           <tr><td>Paid now${sale.paid > 0 ? ` (${e(PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod)})` : ''}</td><td class="amt">${money(sale.paid)}</td></tr>
           <tr class="total"><td>${sale.balanceAfter >= 0 ? 'Balance due' : 'Advance (credit)'}</td><td class="amt">${money(Math.abs(sale.balanceAfter))}</td></tr>`
        : `<tr><td>Paid (${e(PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod)})</td><td class="amt">${money(sale.paid)}</td></tr>
           ${sale.changeDue > 0 ? `<tr><td>Change</td><td class="amt">${money(sale.changeDue)}</td></tr>` : ''}`
    }
  </table>
  <hr/>
  <div class="center muted">${formatQty(sale.itemCount)} item${sale.itemCount === 1 ? '' : 's'}</div>
  ${biz.footer ? `<div class="center" style="margin-top:6px">${e(biz.footer).replace(/\n/g, '<br/>')}</div>` : ''}
  ${sale.note ? `<div class="center muted" style="margin-top:4px">${e(sale.note)}</div>` : ''}
</body></html>`;
}

/** Page height in points for a receipt PDF, so it prints as one long strip. */
export function receiptPageHeight(sale: SaleWithItems, biz: ReceiptBusiness): number {
  const lines =
    sale.items.length * 2 +
    (biz.address.split('\n').length || 0) +
    (biz.footer ? biz.footer.split('\n').length : 0) +
    (sale.partyId != null ? 5 : 0) +
    (biz.tagline ? 1 : 0);
  return Math.round(300 + lines * 17);
}
