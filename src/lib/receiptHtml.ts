import { formatMoney, formatPercent, formatQty, type MoneyFormat } from './money';
import { formatDateTime } from './dates';
import type { SaleWithItems } from '../db/types';
import { inPrintLanguage, t, tn } from '../i18n/core';
import { fontStack, htmlAttrs, iso, pair, scriptCss, th } from './printLocale';
import { escapeHtml } from './html';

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

export { escapeHtml } from './html';

export const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  mobile: 'Mobile wallet',
  bank: 'Bank transfer',
  cheque: 'Cheque',
  other: 'Other',
  credit: 'On credit',
};

/** An 80 mm thermal-style receipt, in the printout language. Pure: same input, same HTML. */
export function receiptHtml(sale: SaleWithItems, biz: ReceiptBusiness, fmt: MoneyFormat): string {
  return inPrintLanguage(() => buildReceipt(sale, biz, fmt));
}

function buildReceipt(sale: SaleWithItems, biz: ReceiptBusiness, fmt: MoneyFormat): string {
  const money = (v: number) => iso(escapeHtml(formatMoney(v, { ...fmt, currency: sale.currency })));
  const e = escapeHtml;
  const method = (m: string) => e(t(PAYMENT_LABELS[m] ?? m));
  const rows = sale.items
    .map((i) => {
      const meta = [
        `${iso(`${formatQty(i.qty)} ${e(i.unit)}`)} × ${money(i.unitPrice)}`,
        i.priceTier === 'wholesale' ? e(t('wholesale price')) : '',
        i.discount > 0 ? th('discount −{amount}', { amount: money(i.discount) }) : '',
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
      ? `<tr><td>${e(t(biz.taxLabel || 'Tax'))}${taxRates.length === 1 ? ` ${iso(formatPercent(taxRates[0]))}` : ''}${
          sale.taxMode === 'inclusive' ? ` ${e(t('(included)'))}` : ''
        }</td><td class="amt">${money(sale.tax)}</td></tr>`
      : '';

  return `<!DOCTYPE html>
<html ${htmlAttrs()}><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { margin: 6mm 4mm; }
  * { box-sizing: border-box; }
  body { font-family: ${fontStack()}; color: #111; margin: 0 auto; max-width: 72mm; font-size: 11px; }
  .center { text-align: center; }
  h1 { font-size: 16px; margin: 0 0 2px; letter-spacing: 0.2px; }
  .muted { color: #555; }
  hr { border: none; border-top: 1px dashed #999; margin: 8px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 1px 0; vertical-align: top; }
  .name { font-weight: 600; padding-top: 5px; }
  .meta td { color: #444; font-size: 10px; }
  .amt { text-align: end; white-space: nowrap; padding-inline-start: 8px; font-variant-numeric: tabular-nums; }
  .total td { font-size: 15px; font-weight: 800; padding-top: 4px; }
  .badge { display: inline-block; border: 1px solid #111; border-radius: 4px; padding: 1px 6px; font-size: 9px; font-weight: 700; letter-spacing: 0.6px; }
  ${scriptCss()}
</style></head>
<body>
  <div class="center">
    <h1>${e(biz.name || t('Receipt'))}</h1>
    ${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}
    ${biz.address ? `<div class="muted">${e(biz.address).replace(/\n/g, '<br/>')}</div>` : ''}
    ${biz.phone ? `<div class="muted">${iso(e(biz.phone))}</div>` : ''}
    ${biz.taxId ? `<div class="muted">${pair(e(t(biz.taxIdLabel || 'Tax ID')), e(biz.taxId))}</div>` : ''}
  </div>
  <hr/>
  <table>
    <tr><td>${sale.kind === 'wholesale' ? `<span class="badge">${e(t('WHOLESALE'))}</span> ` : ''}${e(t('Receipt'))}</td><td class="amt">${iso(e(sale.number))}</td></tr>
    <tr><td class="muted">${iso(e(formatDateTime(sale.createdAt)))}</td><td class="amt muted">${method(sale.paymentMethod)}</td></tr>
    ${sale.staffName ? `<tr><td class="muted" colspan="2">${th('Served by {name}', { name: e(sale.staffName) })}</td></tr>` : ''}
    ${sale.partyName || sale.customerName ? `<tr><td>${e(t('Customer'))}</td><td class="amt">${e(sale.partyName ?? sale.customerName ?? '')}</td></tr>` : ''}
  </table>
  <hr/>
  <table>${rows}</table>
  <hr/>
  <table>
    <tr><td>${e(t('Subtotal'))}</td><td class="amt">${money(sale.subtotal)}</td></tr>
    ${sale.discount > 0 ? `<tr><td>${e(t('Discount'))}</td><td class="amt">−${money(sale.discount)}</td></tr>` : ''}
    ${taxLine}
    <tr class="total"><td>${e(sale.partyId != null ? t('Bill total') : t('Total'))}</td><td class="amt">${money(sale.total)}</td></tr>
    ${
      sale.partyId != null && sale.previousBalance != null && sale.balanceAfter != null
        ? `<tr><td>${e(t('Previous balance'))}</td><td class="amt">${money(sale.previousBalance)}</td></tr>
           <tr><td><b>${e(t('Total due'))}</b></td><td class="amt"><b>${money(sale.previousBalance + sale.total)}</b></td></tr>
           <tr><td>${e(t('Paid now'))}${sale.paid > 0 ? ` (${method(sale.paymentMethod)})` : ''}</td><td class="amt">${money(sale.paid)}</td></tr>
           <tr class="total"><td>${e(sale.balanceAfter >= 0 ? t('Balance due') : t('Advance (credit)'))}</td><td class="amt">${money(Math.abs(sale.balanceAfter))}</td></tr>`
        : `<tr><td>${e(t('Paid'))} (${method(sale.paymentMethod)})</td><td class="amt">${money(sale.paid)}</td></tr>
           ${sale.changeDue > 0 ? `<tr><td>${e(t('Change'))}</td><td class="amt">${money(sale.changeDue)}</td></tr>` : ''}`
    }
  </table>
  <hr/>
  <div class="center muted">${e(tn('{count} item', '{count} items', sale.itemCount, { count: formatQty(sale.itemCount) }))}</div>
  ${biz.footer ? `<div class="center" style="margin-top:6px">${e(t(biz.footer)).replace(/\n/g, '<br/>')}</div>` : ''}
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
