import { escapeHtml, PAYMENT_LABELS, type ReceiptBusiness } from './receiptHtml';
import { formatDate, formatDateTime } from './dates';
import { formatMoney, type MoneyFormat } from './money';
import { balanceSide } from './credit';
import type { LedgerEntry, Party } from '../db/types';

/** Plain-language description of a ledger entry. */
export function entryTitle(e: Pick<LedgerEntry, 'type' | 'refNumber' | 'method' | 'note'>): string {
  switch (e.type) {
    case 'opening':
      return 'Opening balance';
    case 'sale':
      return `Sale ${e.refNumber ?? ''}`.trim();
    case 'purchase':
      return `Purchase ${e.refNumber ?? ''}`.trim();
    case 'payment_in':
      return `Payment received${e.method ? ` (${PAYMENT_LABELS[e.method] ?? e.method})` : ''}`;
    case 'payment_out':
      return `Payment made${e.method ? ` (${PAYMENT_LABELS[e.method] ?? e.method})` : ''}`;
    case 'sale_return':
      return `Goods returned ${e.refNumber ?? ''}`.trim();
    case 'purchase_return':
      return `Returned to supplier ${e.refNumber ?? ''}`.trim();
    default:
      return e.note || 'Adjustment';
  }
}

export function balanceWords(balance: number, fmt: MoneyFormat): string {
  const side = balanceSide(balance);
  if (side === 'settled') return 'Settled, nothing due';
  const amount = formatMoney(Math.abs(balance), fmt);
  return side === 'receive' ? `${amount} due to us` : `${amount} we owe`;
}

/** Message for WhatsApp/SMS asking a customer to clear their balance. */
export function reminderText(party: Pick<Party, 'name' | 'balance'>, businessName: string, fmt: MoneyFormat, date = new Date()): string {
  const amount = formatMoney(Math.abs(party.balance), fmt);
  const from = businessName.trim() || 'us';
  if (party.balance > 0) {
    return `Dear ${party.name}, your balance with ${from} is ${amount} as of ${formatDate(date.toISOString())}. Please arrange the payment at your convenience. Thank you.`;
  }
  if (party.balance < 0) {
    return `Dear ${party.name}, as of ${formatDate(date.toISOString())} ${from} owes you ${amount}. Thank you.`;
  }
  return `Dear ${party.name}, your account with ${from} is fully settled as of ${formatDate(date.toISOString())}. Thank you.`;
}

/**
 * Account statement (A4): every entry with debit, credit and running balance.
 * `entries` may be in any order; they are printed oldest first.
 */
export function statementHtml(party: Party, entries: LedgerEntry[], biz: ReceiptBusiness, fmt: MoneyFormat, now = new Date()): string {
  const e = escapeHtml;
  const m = (v: number) => e(formatMoney(v, fmt));
  const rows = [...entries]
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id - b.id))
    .map(
      (x) => `<tr>
        <td>${e(formatDateTime(x.createdAt))}</td>
        <td>${e(entryTitle(x))}${x.note && x.type !== 'adjustment' && x.type !== 'opening' ? `<div class="muted">${e(x.note)}</div>` : ''}</td>
        <td class="n">${x.amount > 0 ? m(x.amount) : ''}</td>
        <td class="n">${x.amount < 0 ? m(-x.amount) : ''}</td>
        <td class="n b">${m(Math.abs(x.runningBalance))} ${x.runningBalance > 0 ? 'Dr' : x.runningBalance < 0 ? 'Cr' : ''}</td>
      </tr>`,
    )
    .join('');
  const debit = entries.reduce((a, x) => a + Math.max(0, x.amount), 0);
  const credit = entries.reduce((a, x) => a + Math.max(0, -x.amount), 0);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #1d1712; font-size: 11px; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 14px; margin: 0 0 4px; }
  .muted { color: #6b5f55; }
  .top { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
  .box { border: 1px solid #e2d7cb; border-radius: 8px; padding: 10px 12px; }
  .due { font-size: 18px; font-weight: 800; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { text-align: left; font-size: 10px; color: #6b5f55; border-bottom: 1.5px solid #1d1712; padding: 5px 4px; }
  td { padding: 5px 4px; border-bottom: 1px solid #efe7de; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .b { font-weight: 700; }
  tfoot td { font-weight: 800; border-top: 1.5px solid #1d1712; border-bottom: none; }
  .note { margin-top: 14px; font-size: 10px; }
</style></head><body>
  <div class="top">
    <div>
      <h1>${e(biz.name || 'Account statement')}</h1>
      ${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}
      ${biz.address ? `<div class="muted">${e(biz.address).replace(/\n/g, '<br/>')}</div>` : ''}
      ${biz.phone ? `<div class="muted">${e(biz.phone)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <h2>Account statement</h2>
      <div class="muted">${e(formatDate(now.toISOString()))}</div>
    </div>
  </div>
  <div class="top">
    <div class="box" style="flex:1">
      <div class="muted">Account</div>
      <div class="b">${e(party.name)}</div>
      ${party.phone ? `<div>${e(party.phone)}</div>` : ''}
      ${party.address ? `<div class="muted">${e(party.address)}</div>` : ''}
    </div>
    <div class="box" style="flex:1; text-align:right">
      <div class="muted">Balance</div>
      <div class="due">${e(balanceWords(party.balance, fmt))}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>Date</th><th>Details</th><th class="n">Debit (charged)</th><th class="n">Credit (paid)</th><th class="n">Balance</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="muted">No entries yet.</td></tr>'}</tbody>
    <tfoot><tr><td></td><td>Totals</td><td class="n">${m(debit)}</td><td class="n">${m(credit)}</td><td class="n">${m(Math.abs(party.balance))} ${party.balance > 0 ? 'Dr' : party.balance < 0 ? 'Cr' : ''}</td></tr></tfoot>
  </table>
  <div class="note muted">Dr = amount due to ${e(biz.name || 'us')}. Cr = amount ${e(biz.name || 'we')} owe${biz.name ? 's' : ''} this account.</div>
</body></html>`;
}

/** Purchase (goods received) note, A4. */
export function purchaseHtml(
  p: import('../db/types').PurchaseWithItems,
  biz: ReceiptBusiness,
  fmt: MoneyFormat,
): string {
  const e = escapeHtml;
  const m = (v: number) => e(formatMoney(v, fmt));
  const rows = p.items
    .map(
      (i) => `<tr><td>${e(i.name)}</td><td class="n">${e(String(i.qty))} ${e(i.unit)}</td><td class="n">${m(i.unitCost)}</td><td class="n">${m(i.total)}</td></tr>`,
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #1d1712; font-size: 11px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 14px; margin: 0; }
  .muted { color: #6b5f55; } .top { display: flex; justify-content: space-between; margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 10px; color: #6b5f55; border-bottom: 1.5px solid #1d1712; padding: 5px 4px; }
  td { padding: 5px 4px; border-bottom: 1px solid #efe7de; } .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sum { width: 50%; margin-left: auto; margin-top: 10px; } .sum td { border: none; } .b { font-weight: 800; }
</style></head><body>
  <div class="top">
    <div><h1>${e(biz.name || 'Purchase')}</h1>${biz.tagline ? `<div class="muted">${e(biz.tagline)}</div>` : ''}${biz.phone ? `<div class="muted">${e(biz.phone)}</div>` : ''}</div>
    <div style="text-align:right"><h2>Purchase ${e(p.number)}</h2><div class="muted">${e(formatDateTime(p.createdAt))}</div>${p.supplierRef ? `<div class="muted">Supplier bill: ${e(p.supplierRef)}</div>` : ''}</div>
  </div>
  <div style="margin-bottom:10px"><span class="muted">Supplier:</span> <b>${e(p.partyName)}</b></div>
  <table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Cost each</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <table class="sum">
    <tr><td>Subtotal</td><td class="n">${m(p.subtotal)}</td></tr>
    ${p.discount > 0 ? `<tr><td>Discount</td><td class="n">−${m(p.discount)}</td></tr>` : ''}
    <tr class="b"><td>Bill total</td><td class="n">${m(p.total)}</td></tr>
    <tr><td>Previous balance</td><td class="n">${m(Math.abs(p.previousBalance))} ${p.previousBalance < 0 ? 'payable' : p.previousBalance > 0 ? 'receivable' : ''}</td></tr>
    <tr><td>Paid now${p.paid > 0 ? ` (${e(PAYMENT_LABELS[p.paymentMethod] ?? p.paymentMethod)})` : ''}</td><td class="n">${m(p.paid)}</td></tr>
    <tr class="b"><td>Balance</td><td class="n">${m(Math.abs(p.balanceAfter))} ${p.balanceAfter < 0 ? 'payable' : p.balanceAfter > 0 ? 'receivable' : 'settled'}</td></tr>
  </table>
  ${p.note ? `<p class="muted">${e(p.note)}</p>` : ''}
</body></html>`;
}
