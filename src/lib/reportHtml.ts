import { escapeHtml, PAYMENT_LABELS, type ReceiptBusiness } from './receiptHtml';
import { formatDateTime } from './dates';
import { formatMoney, formatPercent, formatQty, type MoneyFormat } from './money';
import type { Report } from '../db/reports';
import type { ShiftReport } from '../db/shifts';

const BASE_CSS = `
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, 'Segoe UI', Arial, sans-serif; color: #2B2118; margin: 0; }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #8A7B6C; margin: 22px 0 8px; }
  .muted { color: #8A7B6C; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; font-weight: 700; color: #8A7B6C; border-bottom: 1.5px solid #E5DACE; padding: 6px 4px; }
  td { padding: 6px 4px; border-bottom: 1px solid #F0E8DF; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; }
  .neg { color: #C2412D; }
  .pos { color: #2E8B57; }
  .total td { font-weight: 800; border-top: 1.5px solid #2B2118; border-bottom: none; }
`;

/** A4 business report for a period: summary, profit, money by method, expenses, products, tax. */
export function reportHtml(r: Report, opts: { title: string; period: string; biz: ReceiptBusiness; money: MoneyFormat; taxLabel: string; locale?: string }): string {
  const e = escapeHtml;
  const m = (v: number) => e(formatMoney(v, opts.money));
  const signed = (v: number) => `<span class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${m(v)}</span>`;
  const kpi = (label: string, value: string, sub = '') =>
    `<div class="kpi"><div class="kl">${e(label)}</div><div class="kv">${value}</div>${sub ? `<div class="ks">${e(sub)}</div>` : ''}</div>`;
  const row = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${value}</td></tr>`;

  const products = r.products
    .slice(0, 40)
    .map(
      (p) =>
        `<tr><td>${e(p.name)}</td><td class="r">${formatQty(p.qty)} ${e(p.unit)}</td><td class="r">${m(p.revenue)}</td><td class="r">${m(
          p.cost,
        )}</td><td class="r">${signed(p.profit)}</td><td class="r">${p.revenue > 0 ? `${Math.round((p.profit / p.revenue) * 100)}%` : ''}</td></tr>`,
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  ${BASE_CSS}
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #E8673A; padding-bottom: 10px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 14px; }
  .kpi { background: #F7F1EA; border-radius: 10px; padding: 10px; }
  .kl { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #8A7B6C; }
  .kv { font-size: 16px; font-weight: 800; margin-top: 2px; }
  .ks { font-size: 10px; color: #8A7B6C; margin-top: 2px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
</style></head><body>
  <div class="head">
    <div><h1>${e(opts.title)}</h1><div class="muted">${e(opts.period)}</div></div>
    <div style="text-align:right"><strong>${e(opts.biz.name || 'Dukaan360')}</strong><div class="muted">${e(opts.biz.phone)}</div></div>
  </div>
  <div class="kpis">
    ${kpi('Net sales', m(r.netSales), `${r.bills} bills`)}
    ${kpi('Gross profit', m(r.grossProfit), `${r.margin}% margin`)}
    ${kpi('Expenses', m(r.expenses))}
    ${kpi('Net profit', signed(r.netProfit))}
  </div>
  <div class="cols">
    <div>
      <h2>Profit</h2>
      <table>
        ${row('Sales (bills)', m(r.sales))}
        ${r.returns ? row(`Less returns (${r.returnCount})`, `−${m(r.returns)}`) : ''}
        ${row('Net sales', m(r.netSales), 'total')}
        ${row(`Less ${e(opts.taxLabel)} collected`, `−${m(r.tax)}`)}
        ${row('Less cost of goods sold', `−${m(r.cost)}`)}
        ${row('Gross profit', signed(r.grossProfit), 'total')}
        ${row('Less expenses', `−${m(r.expenses)}`)}
        ${row('Net profit', signed(r.netProfit), 'total')}
      </table>
      <h2>Sales detail</h2>
      <table>
        ${row('Retail sales', m(r.retailSales))}
        ${row('Wholesale sales', m(r.wholesaleSales))}
        ${row('Discounts given', m(r.discounts))}
        ${row('Sold on credit (unpaid)', m(r.soldOnCredit))}
        ${row('Average bill', m(r.avgBill))}
        ${row('Purchases', `${m(r.purchases)} <span class="muted">(${r.purchaseCount})</span>`)}
      </table>
    </div>
    <div>
      <h2>Money in and out</h2>
      <table>
        <tr><th>Method</th><th class="r">In</th><th class="r">Out</th><th class="r">Net</th></tr>
        ${r.methods.map((x) => `<tr><td>${e(PAYMENT_LABELS[x.method] ?? x.method)}</td><td class="r">${m(x.in)}</td><td class="r">${m(x.out)}</td><td class="r">${signed(x.net)}</td></tr>`).join('')}
        <tr class="total"><td>Total</td><td class="r">${m(r.moneyIn)}</td><td class="r">${m(r.moneyOut)}</td><td class="r">${signed(r.moneyIn - r.moneyOut)}</td></tr>
      </table>
      <h2>Expenses</h2>
      <table>
        ${r.expenseLines.length ? r.expenseLines.map((x) => row(`${e(x.category)} <span class="muted">(${x.count})</span>`, m(x.amount))).join('') : row('<span class="muted">None</span>', '')}
      </table>
      ${
        r.taxes.some((t) => t.tax > 0)
          ? `<h2>${e(opts.taxLabel)} by rate</h2><table><tr><th>Rate</th><th class="r">Taxable</th><th class="r">${e(opts.taxLabel)}</th></tr>
             ${r.taxes.map((t) => `<tr><td>${formatPercent(t.rate)}</td><td class="r">${m(t.taxable)}</td><td class="r">${m(t.tax)}</td></tr>`).join('')}</table>`
          : ''
      }
    </div>
  </div>
  <h2>Products by profit</h2>
  <table>
    <tr><th>Product</th><th class="r">Sold</th><th class="r">Sales</th><th class="r">Cost</th><th class="r">Profit</th><th class="r">Margin</th></tr>
    ${products || '<tr><td colspan="6" class="muted">No sales in this period</td></tr>'}
  </table>
  <p class="muted" style="font-size:10px;margin-top:18px">Sales and profit are before ${e(opts.taxLabel)}. Returns are counted on the day they happen. Made with Dukaan360.</p>
</body></html>`;
}

/** Narrow end-of-shift (Z) report, fits 80 mm receipt printers and phones. */
export function shiftHtml(rep: ShiftReport, opts: { biz: ReceiptBusiness; money: MoneyFormat; locale?: string }): string {
  const e = escapeHtml;
  const m = (v: number) => e(formatMoney(v, opts.money));
  const s = rep.shift;
  const row = (label: string, value: string, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${value}</td></tr>`;
  const c = rep.cash;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  ${BASE_CSS}
  body { max-width: 340px; margin: 0 auto; padding: 12px; }
  h1 { text-align: center; }
  .c { text-align: center; }
</style></head><body>
  <h1>${e(opts.biz.name || 'Dukaan360')}</h1>
  <div class="c muted">${s.status === 'closed' ? 'Shift report (Z)' : 'Shift so far (X)'} · ${e(s.number)}</div>
  <div class="c muted">${e(formatDateTime(s.openedAt, opts.locale))}${s.closedAt ? ` to ${e(formatDateTime(s.closedAt, opts.locale))}` : ''}</div>
  <h2>Cash drawer</h2>
  <table>
    ${row('Opening cash', m(s.openingCash))}
    ${row('+ Cash sales', m(c.walkInSales))}
    ${row('+ Received on accounts', m(c.receivedOnAccounts))}
    ${c.supplierRefunds ? row('+ Supplier refunds', m(c.supplierRefunds)) : ''}
    ${c.cashIn ? row('+ Cash put in', m(c.cashIn)) : ''}
    ${row('− Paid to accounts', m(c.paidToAccounts))}
    ${c.walkInRefunds ? row('− Refunds', m(c.walkInRefunds)) : ''}
    ${c.expenses ? row('− Expenses', m(c.expenses)) : ''}
    ${c.cashOut ? row('− Cash taken out', m(c.cashOut)) : ''}
    ${row('Expected in drawer', m(rep.expectedCash), 'total')}
    ${s.countedCash != null ? row('Counted', m(s.countedCash)) : ''}
    ${s.difference != null ? row(s.difference < 0 ? 'Short' : s.difference > 0 ? 'Over' : 'Difference', `<span class="${s.difference < 0 ? 'neg' : s.difference > 0 ? 'pos' : ''}">${m(s.difference)}</span>`, 'total') : ''}
  </table>
  <h2>Sales</h2>
  <table>
    ${row('Bills', String(rep.sales.count))}
    ${row('Total sales', m(rep.sales.total))}
    ${row('Sold on credit', m(rep.sales.onCredit))}
  </table>
  <h2>All payment methods</h2>
  <table>
    <tr><th>Method</th><th class="r">In</th><th class="r">Out</th></tr>
    ${rep.methods.map((x) => `<tr><td>${e(PAYMENT_LABELS[x.method] ?? x.method)}</td><td class="r">${m(x.in)}</td><td class="r">${m(x.out)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No payments</td></tr>'}
  </table>
  ${
    rep.moves.length
      ? `<h2>Cash in / out</h2><table>${rep.moves
          .map((x) => row(`${x.direction === 'in' ? 'In' : 'Out'}${x.reason ? `: ${e(x.reason)}` : ''}`, m(x.amount)))
          .join('')}</table>`
      : ''
  }
  ${s.note ? `<p class="muted">Note: ${e(s.note)}</p>` : ''}
  <p class="c muted" style="margin-top:24px">Signature ______________________</p>
</body></html>`;
}
