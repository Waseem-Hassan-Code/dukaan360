import { escapeHtml, PAYMENT_LABELS, type ReceiptBusiness } from './receiptHtml';
import { formatDate, formatDateTime } from './dates';
import { formatMoney, type MoneyFormat } from './money';
import { balanceSide } from './credit';
import type { LedgerEntry, Party } from '../db/types';
import { inPrintLanguage, t } from '../i18n/core';
import { fontStack, htmlAttrs, iso, scriptCss, th } from './printLocale';

/** Plain-language description of a ledger entry (in the current language). */
export function entryTitle(e: Pick<LedgerEntry, 'type' | 'refNumber' | 'method' | 'note'>): string {
  const ref = e.refNumber ?? '';
  const method = e.method ? t(PAYMENT_LABELS[e.method] ?? e.method) : '';
  switch (e.type) {
    case 'opening':
      return t('Opening balance');
    case 'sale':
      return ref ? t('Sale {number}', { number: ref }) : t('Sale');
    case 'purchase':
      return ref ? t('Purchase {number}', { number: ref }) : t('Purchase');
    case 'payment_in':
      return method ? t('Payment received ({method})', { method }) : t('Payment received');
    case 'payment_out':
      return method ? t('Payment made ({method})', { method }) : t('Payment made');
    case 'sale_return':
      return ref ? t('Goods returned {number}', { number: ref }) : t('Goods returned');
    case 'purchase_return':
      return ref ? t('Returned to supplier {number}', { number: ref }) : t('Returned to supplier');
    default:
      return e.note || t('Adjustment');
  }
}

export function balanceWords(balance: number, fmt: MoneyFormat): string {
  const side = balanceSide(balance);
  if (side === 'settled') return t('Settled, nothing due');
  const amount = formatMoney(Math.abs(balance), fmt);
  return side === 'receive' ? t('{amount} due to us', { amount }) : t('{amount} we owe', { amount });
}

/** Message for WhatsApp/SMS asking a customer to clear their balance (printout language). */
export function reminderText(party: Pick<Party, 'name' | 'balance'>, businessName: string, fmt: MoneyFormat, date = new Date()): string {
  return inPrintLanguage(() => {
    const amount = formatMoney(Math.abs(party.balance), fmt);
    const from = businessName.trim() || t('us');
    const day = formatDate(date.toISOString());
    if (party.balance > 0) {
      return t('Dear {name}, your balance with {from} is {amount} as of {date}. Please arrange the payment at your convenience. Thank you.', { name: party.name, from, amount, date: day });
    }
    if (party.balance < 0) {
      return t('Dear {name}, as of {date} {from} owes you {amount}. Thank you.', { name: party.name, from, amount, date: day });
    }
    return t('Dear {name}, your account with {from} is fully settled as of {date}. Thank you.', { name: party.name, from, date: day });
  });
}

/**
 * Account statement (A4): every entry with debit, credit and running balance.
 * `entries` may be in any order; they are printed oldest first.
 */
export function statementHtml(party: Party, entries: LedgerEntry[], biz: ReceiptBusiness, fmt: MoneyFormat, now = new Date()): string {
  return inPrintLanguage(() => {
    const e = escapeHtml;
    const L = (k: string) => e(t(k));
    const m = (v: number) => iso(e(formatMoney(v, fmt)));
    const drcr = (v: number) => (v > 0 ? L('Dr') : v < 0 ? L('Cr') : '');
    const rows = [...entries]
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id - b.id))
      .map(
        (x) => `<tr>
        <td>${iso(e(formatDateTime(x.createdAt)))}</td>
        <td>${e(entryTitle(x))}${x.note && x.type !== 'adjustment' && x.type !== 'opening' ? `<div class="muted">${e(x.note)}</div>` : ''}</td>
        <td class="n">${x.amount > 0 ? m(x.amount) : ''}</td>
        <td class="n">${x.amount < 0 ? m(-x.amount) : ''}</td>
        <td class="n b">${m(Math.abs(x.runningBalance))} ${drcr(x.runningBalance)}</td>
      </tr>`,
      )
      .join('');
    const debit = entries.reduce((a, x) => a + Math.max(0, x.amount), 0);
    const credit = entries.reduce((a, x) => a + Math.max(0, -x.amount), 0);
    const owner = e(biz.name);

    return `<!DOCTYPE html><html ${htmlAttrs()}><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: ${fontStack()}; color: #1d1712; font-size: 11px; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 14px; margin: 0 0 4px; }
  .muted { color: #6b5f55; }
  .top { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
  .box { border: 1px solid #e2d7cb; border-radius: 8px; padding: 10px 12px; }
  .due { font-size: 18px; font-weight: 800; }
  .end { text-align: end; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { text-align: start; font-size: 10px; color: #6b5f55; border-bottom: 1.5px solid #1d1712; padding: 5px 4px; }
  td { padding: 5px 4px; border-bottom: 1px solid #efe7de; vertical-align: top; }
  .n { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .b { font-weight: 700; }
  tfoot td { font-weight: 800; border-top: 1.5px solid #1d1712; border-bottom: none; }
  .note { margin-top: 14px; font-size: 10px; }
  ${scriptCss()}
</style></head><body>
  <div class="top">
    <div>
      <h1>${e(biz.name || t('Account statement'))}</h1>
      ${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}
      ${biz.address ? `<div class="muted">${e(biz.address).replace(/\n/g, '<br/>')}</div>` : ''}
      ${biz.phone ? `<div class="muted">${iso(e(biz.phone))}</div>` : ''}
    </div>
    <div class="end">
      <h2>${L('Account statement')}</h2>
      <div class="muted">${iso(e(formatDate(now.toISOString())))}</div>
    </div>
  </div>
  <div class="top">
    <div class="box" style="flex:1">
      <div class="muted">${L('Account')}</div>
      <div class="b">${e(party.name)}</div>
      ${party.phone ? `<div>${iso(e(party.phone))}</div>` : ''}
      ${party.address ? `<div class="muted">${e(party.address)}</div>` : ''}
    </div>
    <div class="box end" style="flex:1">
      <div class="muted">${L('Balance')}</div>
      <div class="due">${e(balanceWords(party.balance, fmt))}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>${L('Date')}</th><th>${L('Details')}</th><th class="n">${L('Debit (charged)')}</th><th class="n">${L('Credit (paid)')}</th><th class="n">${L('Balance')}</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="5" class="muted">${L('No entries yet.')}</td></tr>`}</tbody>
    <tfoot><tr><td></td><td>${L('Totals')}</td><td class="n">${m(debit)}</td><td class="n">${m(credit)}</td><td class="n">${m(Math.abs(party.balance))} ${drcr(party.balance)}</td></tr></tfoot>
  </table>
  <div class="note muted">${biz.name ? th('Dr = amount due to {owner}. Cr = amount {owner} owes this account.', { owner }) : L('Dr = amount due to us. Cr = amount we owe this account.')}</div>
</body></html>`;
  });
}

/** Purchase (goods received) note, A4. */
export function purchaseHtml(
  p: import('../db/types').PurchaseWithItems,
  biz: ReceiptBusiness,
  fmt: MoneyFormat,
): string {
  return inPrintLanguage(() => {
    const e = escapeHtml;
    const L = (k: string) => e(t(k));
    const m = (v: number) => iso(e(formatMoney(v, fmt)));
    const side = (v: number, zero = '') => (v < 0 ? L('payable') : v > 0 ? L('receivable') : zero);
    const rows = p.items
      .map(
        (i) => `<tr><td>${e(i.name)}</td><td class="n">${iso(`${e(String(i.qty))} ${e(i.unit)}`)}</td><td class="n">${m(i.unitCost)}</td><td class="n">${m(i.total)}</td></tr>`,
      )
      .join('');
    const method = e(t(PAYMENT_LABELS[p.paymentMethod] ?? p.paymentMethod));
    return `<!DOCTYPE html><html ${htmlAttrs()}><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: ${fontStack()}; color: #1d1712; font-size: 11px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 14px; margin: 0; }
  .muted { color: #6b5f55; } .top { display: flex; justify-content: space-between; margin-bottom: 14px; }
  .end { text-align: end; }
  table { width: 100%; border-collapse: collapse; } th { text-align: start; font-size: 10px; color: #6b5f55; border-bottom: 1.5px solid #1d1712; padding: 5px 4px; }
  td { padding: 5px 4px; border-bottom: 1px solid #efe7de; } .n { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sum { width: 50%; margin-inline-start: auto; margin-top: 10px; } .sum td { border: none; } .b { font-weight: 800; }
  ${scriptCss()}
</style></head><body>
  <div class="top">
    <div><h1>${e(biz.name || t('Purchase'))}</h1>${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}${biz.phone ? `<div class="muted">${iso(e(biz.phone))}</div>` : ''}</div>
    <div class="end"><h2>${th('Purchase {number}', { number: iso(e(p.number)) })}</h2><div class="muted">${iso(e(formatDateTime(p.createdAt)))}</div>${p.supplierRef ? `<div class="muted">${L('Supplier bill')}: ${iso(e(p.supplierRef))}</div>` : ''}</div>
  </div>
  <div style="margin-bottom:10px"><span class="muted">${L('Supplier')}:</span> <b>${e(p.partyName)}</b></div>
  <table><thead><tr><th>${L('Item')}</th><th class="n">${L('Qty')}</th><th class="n">${L('Cost each')}</th><th class="n">${L('Amount')}</th></tr></thead><tbody>${rows}</tbody></table>
  <table class="sum">
    <tr><td>${L('Subtotal')}</td><td class="n">${m(p.subtotal)}</td></tr>
    ${p.discount > 0 ? `<tr><td>${L('Discount')}</td><td class="n">−${m(p.discount)}</td></tr>` : ''}
    <tr class="b"><td>${L('Bill total')}</td><td class="n">${m(p.total)}</td></tr>
    <tr><td>${L('Previous balance')}</td><td class="n">${m(Math.abs(p.previousBalance))} ${side(p.previousBalance)}</td></tr>
    <tr><td>${p.paid > 0 ? th('Paid now ({method})', { method }) : L('Paid now')}</td><td class="n">${m(p.paid)}</td></tr>
    <tr class="b"><td>${L('Balance')}</td><td class="n">${m(Math.abs(p.balanceAfter))} ${side(p.balanceAfter, L('settled'))}</td></tr>
  </table>
  ${p.note ? `<p class="muted">${e(p.note)}</p>` : ''}
</body></html>`;
  });
}
