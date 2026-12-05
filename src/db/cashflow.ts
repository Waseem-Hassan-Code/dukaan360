import type { Db, PaymentMethod } from './types';
import type { Money } from '../lib/money';

export const METHODS: PaymentMethod[] = ['cash', 'card', 'mobile', 'bank', 'cheque', 'other'];

/** Money in and out over a time range, split by source, for one payment method or all. */
export type FlowBreakdown = {
  /** Walk-in sales (cash handed over minus change). */
  walkInSales: Money;
  /** Payments received on accounts: credit customers paying, plus account sales paid at the counter. */
  receivedOnAccounts: Money;
  /** Refunds from suppliers for goods returned without an account. */
  supplierRefunds: Money;
  /** Payments to accounts: suppliers, plus refunds to account customers. */
  paidToAccounts: Money;
  /** Refunds to walk-in customers. */
  walkInRefunds: Money;
  expenses: Money;
  /** Cash put into / taken out of the drawer (float, owner drawings). */
  cashIn: Money;
  cashOut: Money;
};

export type MethodFlow = { method: PaymentMethod; in: Money; out: Money; net: Money };

const zero = (): FlowBreakdown => ({
  walkInSales: 0,
  receivedOnAccounts: 0,
  supplierRefunds: 0,
  paidToAccounts: 0,
  walkInRefunds: 0,
  expenses: 0,
  cashIn: 0,
  cashOut: 0,
});

export const flowIn = (f: FlowBreakdown) => f.walkInSales + f.receivedOnAccounts + f.supplierRefunds + f.cashIn;
export const flowOut = (f: FlowBreakdown) => f.paidToAccounts + f.walkInRefunds + f.expenses + f.cashOut;

/**
 * Every payment between `from` and `to` (ISO, end exclusive), grouped by
 * method. Expenses count by when they were recorded, so a drawer shift sees
 * the cash that actually left it.
 */
export async function flowsByMethod(db: Db, fromIso: string, toIso = '9999'): Promise<Record<PaymentMethod, FlowBreakdown>> {
  const out = Object.fromEntries(METHODS.map((m) => [m, zero()])) as Record<PaymentMethod, FlowBreakdown>;
  const add = (method: string | null, key: keyof FlowBreakdown, amount: number) => {
    const m = (METHODS as string[]).includes(method ?? '') ? (method as PaymentMethod) : 'other';
    out[m][key] += Math.round(amount);
  };
  const q = async (sql: string, key: keyof FlowBreakdown) => {
    const rows = await db.getAllAsync<{ method: string | null; amount: number }>(sql, [fromIso, toIso]);
    for (const r of rows) if (r.amount) add(r.method, key, r.amount);
  };
  await q(
    `SELECT payment_method AS method, SUM(paid - change_due) AS amount FROM sales
      WHERE status = 'completed' AND party_id IS NULL AND created_at >= ? AND created_at < ? GROUP BY payment_method`,
    'walkInSales',
  );
  await q(
    `SELECT method, SUM(-amount) AS amount FROM party_ledger
      WHERE type = 'payment_in' AND created_at >= ? AND created_at < ? GROUP BY method`,
    'receivedOnAccounts',
  );
  await q(
    `SELECT refund_method AS method, SUM(refunded) AS amount FROM returns
      WHERE side = 'purchase' AND party_id IS NULL AND refunded > 0 AND created_at >= ? AND created_at < ? GROUP BY refund_method`,
    'supplierRefunds',
  );
  await q(
    `SELECT method, SUM(amount) AS amount FROM party_ledger
      WHERE type = 'payment_out' AND created_at >= ? AND created_at < ? GROUP BY method`,
    'paidToAccounts',
  );
  await q(
    `SELECT refund_method AS method, SUM(refunded) AS amount FROM returns
      WHERE side = 'sale' AND party_id IS NULL AND refunded > 0 AND created_at >= ? AND created_at < ? GROUP BY refund_method`,
    'walkInRefunds',
  );
  await q(`SELECT method, SUM(amount) AS amount FROM expenses WHERE created_at >= ? AND created_at < ? GROUP BY method`, 'expenses');
  await q(`SELECT 'cash' AS method, SUM(amount) AS amount FROM cash_moves WHERE direction = 'in' AND created_at >= ? AND created_at < ?`, 'cashIn');
  await q(`SELECT 'cash' AS method, SUM(amount) AS amount FROM cash_moves WHERE direction = 'out' AND created_at >= ? AND created_at < ?`, 'cashOut');
  return out;
}

/** In/out per method, leaving out cash moved in or out of the drawer (not income or spending). */
export function methodTotals(flows: Record<PaymentMethod, FlowBreakdown>): MethodFlow[] {
  return METHODS.map((method) => {
    const f = flows[method];
    const inn = flowIn(f) - f.cashIn;
    const o = flowOut(f) - f.cashOut;
    return { method, in: inn, out: o, net: inn - o };
  }).filter((m) => m.in !== 0 || m.out !== 0);
}
