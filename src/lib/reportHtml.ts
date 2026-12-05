import { escapeHtml, PAYMENT_LABELS, type ReceiptBusiness } from './receiptHtml';
import { formatDateTime } from './dates';
import { formatMoney, formatPercent, formatQty, type MoneyFormat } from './money';
import type { Report } from '../db/reports';
import type { ShiftReport } from '../db/shifts';
import { inPrintLanguage, t, tk, tn } from '../i18n/core';
import { fontStack, htmlAttrs, iso, scriptCss, th } from './printLocale';

const baseCss = () => `
  * { box-sizing: border-box; }
  body { font-family: ${fontStack("-apple-system, Roboto, 'Segoe UI', Arial, sans-serif")}; color: #2B2118; margin: 0; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #8A7B6C; margin: 22px 0 8px; }
  .muted { color: #8A7B6C; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: start; font-weight: 700; color: #8A7B6C; border-bottom: 1.5px solid #E5DACE; padding: 6px 4px; }
  td { padding: 6px 4px; border-bottom: 1px solid #F0E8DF; vertical-align: top; }
  .r { text-align: end; white-space: nowrap; }
  .end { text-align: end; }
  .neg { color: #C2412D; }
  .pos { color: #2E8B57; }
  .total td { font-weight: 800; border-top: 1.5px solid #2B2118; border-bottom: none; }
  ${scriptCss()}
`;

/** A4 business report for a period: summary, profit, money by method, expenses, products, tax. */
export function reportHtml(r: Report, opts: { title: string; period: string; biz: ReceiptBusiness; money: MoneyFormat; taxLabel: string; locale?: string }): string {
  return inPrintLanguage(() => buildReport(r, opts));
}

function buildReport(r: Report, opts: { title: string; period: string; biz: ReceiptBusiness; money: MoneyFormat; taxLabel: string; locale?: string }): string {
  const e = escapeHtml;
  const L = (k: string) => e(t(k));
  const tax = e(t(opts.taxLabel || 'Tax'));
  const m = (v: number) => iso(e(formatMoney(v, opts.money)));
  const signed = (v: number) => `<span class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${m(v)}</span>`;
  const kpi = (label: string, value: string, sub = '') =>
    `<div class="kpi"><div class="kl">${L(label)}</div><div class="kv">${value}</div>${sub ? `<div class="ks">${sub}</div>` : ''}</div>`;
  const row = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${value}</td></tr>`;

  const products = r.products
    .slice(0, 40)
    .map(
      (p) =>
        `<tr><td>${e(p.name)}</td><td class="r">${iso(`${formatQty(p.qty)} ${e(p.unit)}`)}</td><td class="r">${m(p.revenue)}</td><td class="r">${m(
          p.cost,
        )}</td><td class="r">${signed(p.profit)}</td><td class="r">${p.revenue > 0 ? iso(`${Math.round((p.profit / p.revenue) * 100)}%`) : ''}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html><html ${htmlAttrs()}><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  ${baseCss()}
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #E8673A; padding-bottom: 10px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 14px; }
  .kpi { background: #F7F1EA; border-radius: 10px; padding: 10px; }
  .kl { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #8A7B6C; }
  .kv { font-size: 16px; font-weight: 800; margin-top: 2px; }
  .ks { font-size: 10px; color: #8A7B6C; margin-top: 2px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
</style></head><body>
  <div class="head">
    <div><h1>${L(opts.title)}</h1><div class="muted">${iso(e(opts.period))}</div></div>
    <div class="end"><strong>${e(opts.biz.name || 'Dukaan360')}</strong><div class="muted">${iso(e(opts.biz.phone))}</div></div>
  </div>
  <div class="kpis">
    ${kpi('Net sales', m(r.netSales), e(tn('{count} bill', '{count} bills', r.bills)))}
    ${kpi('Gross profit', m(r.grossProfit), e(t('{margin}% margin', { margin: r.margin })))}
    ${kpi('Expenses', m(r.expenses))}
    ${kpi('Net profit', signed(r.netProfit))}
  </div>
  <div class="cols">
    <div>
      <h2>${L('Profit')}</h2>
      <table>
        ${row(L('Sales (bills)'), m(r.sales))}
        ${r.returns ? row(e(t('Less returns ({count})', { count: r.returnCount })), `−${m(r.returns)}`) : ''}
        ${row(L('Net sales'), m(r.netSales), 'total')}
        ${row(th('Less {tax} collected', { tax }), `−${m(r.tax)}`)}
        ${row(L('Less cost of goods sold'), `−${m(r.cost)}`)}
        ${row(L('Gross profit'), signed(r.grossProfit), 'total')}
        ${row(L('Less expenses'), `−${m(r.expenses)}`)}
        ${row(L('Net profit'), signed(r.netProfit), 'total')}
      </table>
      <h2>${L('Sales detail')}</h2>
      <table>
        ${row(L('Retail sales'), m(r.retailSales))}
        ${row(L('Wholesale sales'), m(r.wholesaleSales))}
        ${row(L('Discounts given'), m(r.discounts))}
        ${row(L('Sold on credit (unpaid)'), m(r.soldOnCredit))}
        ${row(L('Average bill'), m(r.avgBill))}
        ${row(L('Purchases'), `${m(r.purchases)} <span class="muted">(${r.purchaseCount})</span>`)}
      </table>
    </div>
    <div>
      <h2>${L('Money in and out')}</h2>
      <table>
        <tr><th>${L('Method')}</th><th class="r">${L('In')}</th><th class="r">${L('Out')}</th><th class="r">${L('Net')}</th></tr>
        ${r.methods.map((x) => `<tr><td>${L(PAYMENT_LABELS[x.method] ?? x.method)}</td><td class="r">${m(x.in)}</td><td class="r">${m(x.out)}</td><td class="r">${signed(x.net)}</td></tr>`).join('')}
        <tr class="total"><td>${L('Total')}</td><td class="r">${m(r.moneyIn)}</td><td class="r">${m(r.moneyOut)}</td><td class="r">${signed(r.moneyIn - r.moneyOut)}</td></tr>
      </table>
      <h2>${L('Expenses')}</h2>
      <table>
        ${r.expenseLines.length ? r.expenseLines.map((x) => row(`${L(x.category)} <span class="muted">(${x.count})</span>`, m(x.amount))).join('') : row(`<span class="muted">${L('None')}</span>`, '')}
      </table>
      ${
        r.taxes.some((x) => x.tax > 0)
          ? `<h2>${th('{tax} by rate', { tax })}</h2><table><tr><th>${L('Rate')}</th><th class="r">${L('Taxable')}</th><th class="r">${tax}</th></tr>
             ${r.taxes.map((x) => `<tr><td>${iso(formatPercent(x.rate))}</td><td class="r">${m(x.taxable)}</td><td class="r">${m(x.tax)}</td></tr>`).join('')}</table>`
          : ''
      }
    </div>
  </div>
  <h2>${L('Products by profit')}</h2>
  <table>
    <tr><th>${L('Product')}</th><th class="r">${L('Sold')}</th><th class="r">${L('Sales')}</th><th class="r">${L('Cost')}</th><th class="r">${L('Profit')}</th><th class="r">${L('Margin')}</th></tr>
    ${products || `<tr><td colspan="6" class="muted">${L('No sales in this period')}</td></tr>`}
  </table>
  <p class="muted" style="font-size:10px;margin-top:18px">${th('Sales and profit are before {tax}. Returns are counted on the day they happen. Made with Dukaan360.', { tax })}</p>
</body></html>`;
}

/** Narrow end-of-shift (Z) report, fits 80 mm receipt printers and phones. */
export function shiftHtml(rep: ShiftReport, opts: { biz: ReceiptBusiness; money: MoneyFormat; locale?: string }): string {
  return inPrintLanguage(() => buildShift(rep, opts));
}

function buildShift(rep: ShiftReport, opts: { biz: ReceiptBusiness; money: MoneyFormat; locale?: string }): string {
  const e = escapeHtml;
  const L = (k: string) => e(t(k));
  const m = (v: number) => iso(e(formatMoney(v, opts.money)));
  const s = rep.shift;
  const row = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${value}</td></tr>`;
  const c = rep.cash;
  return `<!DOCTYPE html><html ${htmlAttrs()}><head><meta charset="utf-8"/>
<style>
  ${baseCss()}
  body { max-width: 340px; margin: 0 auto; padding: 12px; }
  h1 { text-align: center; }
  .c { text-align: center; }
</style></head><body>
  <h1>${e(opts.biz.name || 'Dukaan360')}</h1>
  <div class="c muted">${s.status === 'closed' ? L('Shift report (Z)') : L('Shift so far (X)')} · ${iso(e(s.number))}</div>
  <div class="c muted">${s.closedAt ? th('{from} to {to}', { from: iso(e(formatDateTime(s.openedAt, opts.locale))), to: iso(e(formatDateTime(s.closedAt, opts.locale))) }) : iso(e(formatDateTime(s.openedAt, opts.locale)))}</div>
  <h2>${L('Cash drawer')}</h2>
  <table>
    ${row(L('Opening cash'), m(s.openingCash))}
    ${row(L('+ Cash sales'), m(c.walkInSales))}
    ${row(L('+ Received on accounts'), m(c.receivedOnAccounts))}
    ${c.supplierRefunds ? row(L('+ Supplier refunds'), m(c.supplierRefunds)) : ''}
    ${c.cashIn ? row(L('+ Cash put in'), m(c.cashIn)) : ''}
    ${row(L('− Paid to accounts'), m(c.paidToAccounts))}
    ${c.walkInRefunds ? row(L('− Refunds'), m(c.walkInRefunds)) : ''}
    ${c.expenses ? row(L('− Expenses'), m(c.expenses)) : ''}
    ${c.cashOut ? row(L('− Cash taken out'), m(c.cashOut)) : ''}
    ${row(L('Expected in drawer'), m(rep.expectedCash), 'total')}
    ${s.countedCash != null ? row(L('Counted'), m(s.countedCash)) : ''}
    ${s.difference != null ? row(L(s.difference < 0 ? tk('Short') : s.difference > 0 ? tk('Over') : tk('Difference')), `<span class="${s.difference < 0 ? 'neg' : s.difference > 0 ? 'pos' : ''}">${m(s.difference)}</span>`, 'total') : ''}
  </table>
  <h2>${L('Sales')}</h2>
  <table>
    ${row(L('Bills'), String(rep.sales.count))}
    ${row(L('Total sales'), m(rep.sales.total))}
    ${row(L('Sold on credit'), m(rep.sales.onCredit))}
  </table>
  <h2>${L('All payment methods')}</h2>
  <table>
    <tr><th>${L('Method')}</th><th class="r">${L('In')}</th><th class="r">${L('Out')}</th></tr>
    ${rep.methods.map((x) => `<tr><td>${L(PAYMENT_LABELS[x.method] ?? x.method)}</td><td class="r">${m(x.in)}</td><td class="r">${m(x.out)}</td></tr>`).join('') || `<tr><td colspan="3" class="muted">${L('No payments')}</td></tr>`}
  </table>
  ${
    rep.moves.length
      ? `<h2>${L('Cash in / out')}</h2><table>${rep.moves
          .map((x) => row(`${L(x.direction === 'in' ? tk('In') : tk('Out'))}${x.reason ? `: ${e(x.reason)}` : ''}`, m(x.amount)))
          .join('')}</table>`
      : ''
  }
  ${s.note ? `<p class="muted">${L('Note')}: ${e(s.note)}</p>` : ''}
  <p class="c muted" style="margin-top:24px">${L('Signature')} ______________________</p>
</body></html>`;
}
