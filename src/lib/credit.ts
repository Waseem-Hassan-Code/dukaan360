import { multiply, roundMoney, roundQty, type Money } from './money';

/**
 * Credit (running account) rules, shared by sales and purchases.
 *
 * Every customer and supplier ("party") has ONE signed balance:
 *   > 0  the party owes us     → "to receive"
 *   < 0  we owe the party      → "to pay"
 * A sale adds its total, money received subtracts it.
 * A purchase subtracts its total, money paid adds it.
 * Whatever is not paid on a bill simply stays in the balance and shows up as
 * "previous balance" on the next bill, the way shop credit books (khata,
 * running accounts, accounts receivable/payable) work everywhere.
 */

export type BalanceSide = 'receive' | 'pay' | 'settled';

export function balanceSide(balance: Money): BalanceSide {
  if (balance > 0) return 'receive';
  if (balance < 0) return 'pay';
  return 'settled';
}

/** Balance after a sale: previous + bill total − amount received now. */
export function balanceAfterSale(previous: Money, total: Money, received: Money): Money {
  return previous + total - received;
}

/** Balance after a purchase: previous − bill total + amount paid now. */
export function balanceAfterPurchase(previous: Money, total: Money, paid: Money): Money {
  return previous - total + paid;
}

export type BillStatus = 'paid' | 'partial' | 'unpaid';

export function billStatus(total: Money, paid: Money): BillStatus {
  if (paid >= total) return 'paid';
  if (paid <= 0) return 'unpaid';
  return 'partial';
}

/** Is a customer over their credit limit after this sale? */
export function overCreditLimit(limit: Money | null, balanceAfter: Money): boolean {
  return limit != null && limit >= 0 && balanceAfter > limit;
}

/**
 * Weighted average cost after receiving stock. If stock on hand is zero or
 * negative, the new cost is simply the purchase cost.
 */
export function averageCost(onHand: number, currentCost: Money, received: number, receivedCost: Money): Money {
  const q = roundQty(received);
  if (q <= 0) return currentCost;
  if (onHand <= 0) return Math.round(receivedCost);
  const total = onHand * currentCost + q * receivedCost;
  return Math.round(total / (onHand + q));
}

export type PurchaseLine = {
  key: string;
  productId: number;
  name: string;
  unit: string;
  /** In this line's unit (pieces, or packs when packId is set). */
  qty: number;
  /** Cost of one unit of this line (one pack when bought by the pack). */
  unitCost: Money;
  packId?: number | null;
  /** Base units per unit of this line. */
  factor?: number;
  batchNo?: string | null;
  /** "YYYY-MM-DD" */
  expiryDate?: string | null;
};

export type PurchaseTotals = {
  lines: Array<PurchaseLine & { total: Money }>;
  subtotal: Money;
  discount: Money;
  total: Money;
  itemCount: number;
};

export function computePurchase(lines: PurchaseLine[], discount: Money, decimals: number): PurchaseTotals {
  const computed = lines
    .filter((l) => l.qty > 0)
    .map((l) => ({ ...l, qty: roundQty(l.qty), total: multiply(Math.max(0, l.unitCost), l.qty, decimals) }));
  const subtotal = computed.reduce((a, l) => a + l.total, 0);
  const d = Math.max(0, Math.min(subtotal, roundMoney(discount, decimals)));
  return {
    lines: computed,
    subtotal,
    discount: d,
    total: subtotal - d,
    itemCount: roundQty(computed.reduce((a, l) => a + l.qty, 0)),
  };
}

/** Quick amounts for "paid now" on a credit bill. */
export function quickPayments(total: Money, previous: Money, side: 'sale' | 'purchase'): Array<{ label: string; amount: Money }> {
  // Outstanding before this bill, from our point of view of who pays whom.
  const old = side === 'sale' ? Math.max(0, previous) : Math.max(0, -previous);
  const out: Array<{ label: string; amount: Money }> = [{ label: 'Full bill', amount: total }];
  if (old > 0) out.push({ label: 'Bill + old balance', amount: total + old });
  out.push({ label: 'Nothing now', amount: 0 });
  return out;
}
