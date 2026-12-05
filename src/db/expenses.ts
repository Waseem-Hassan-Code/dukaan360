import { notifyChange } from './changes';
import type { Db, PaymentMethod, SqlValue } from './types';
import { nowIso } from '../lib/dates';
import type { Money } from '../lib/money';

export type Expense = {
  id: number;
  category: string;
  amount: Money;
  method: PaymentMethod;
  paidTo: string | null;
  note: string | null;
  /** When the money was spent (may be back-dated). */
  spentAt: string;
  createdAt: string;
};

export type ExpenseInput = {
  category: string;
  amount: Money;
  method: PaymentMethod;
  paidTo?: string | null;
  note?: string | null;
  /** ISO time; defaults to now. */
  spentAt?: string;
};

/** Common shop running costs, shown as quick choices. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Salaries',
  'Transport',
  'Tea & food',
  'Internet & phone',
  'Repairs',
  'Packaging',
  'Taxes & fees',
  'Other',
];

type Row = {
  id: number;
  category: string;
  amount: number;
  method: PaymentMethod;
  paid_to: string | null;
  note: string | null;
  spent_at: string;
  created_at: string;
};

const map = (r: Row): Expense => ({
  id: r.id,
  category: r.category,
  amount: r.amount,
  method: r.method,
  paidTo: r.paid_to,
  note: r.note,
  spentAt: r.spent_at,
  createdAt: r.created_at,
});

function check(input: ExpenseInput) {
  if (!input.category.trim()) throw new Error('Choose what the money was spent on');
  if (!(input.amount > 0)) throw new Error('Enter the amount');
}

export async function addExpense(db: Db, input: ExpenseInput): Promise<number> {
  check(input);
  const now = nowIso();
  const res = await db.runAsync(
    `INSERT INTO expenses (category, amount, method, paid_to, note, spent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.category.trim(), input.amount, input.method, input.paidTo?.trim() || null, input.note?.trim() || null, input.spentAt ?? now, now],
  );
  notifyChange('expenses');
  return res.lastInsertRowId;
}

export async function updateExpense(db: Db, id: number, input: ExpenseInput): Promise<void> {
  check(input);
  await db.runAsync(
    `UPDATE expenses SET category = ?, amount = ?, method = ?, paid_to = ?, note = ?, spent_at = COALESCE(?, spent_at) WHERE id = ?`,
    [input.category.trim(), input.amount, input.method, input.paidTo?.trim() || null, input.note?.trim() || null, input.spentAt ?? null, id],
  );
  notifyChange('expenses');
}

export async function deleteExpense(db: Db, id: number): Promise<void> {
  await db.runAsync('DELETE FROM expenses WHERE id = ?', [id]);
  notifyChange('expenses');
}

export async function listExpenses(db: Db, opts: { from?: string; to?: string; category?: string | null; limit?: number } = {}): Promise<Expense[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (opts.from) {
    where.push('spent_at >= ?');
    params.push(opts.from);
  }
  if (opts.to) {
    where.push('spent_at < ?');
    params.push(opts.to);
  }
  if (opts.category) {
    where.push('category = ?');
    params.push(opts.category);
  }
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM expenses${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY spent_at DESC, id DESC LIMIT ?`,
    [...params, opts.limit ?? 500],
  );
  return rows.map(map);
}

export type ExpenseByCategory = { category: string; amount: Money; count: number };

export async function expensesByCategory(db: Db, from: string, to: string): Promise<ExpenseByCategory[]> {
  const rows = await db.getAllAsync<{ category: string; amount: number; n: number }>(
    `SELECT category, SUM(amount) AS amount, COUNT(*) AS n FROM expenses
      WHERE spent_at >= ? AND spent_at < ? GROUP BY category ORDER BY amount DESC`,
    [from, to],
  );
  return rows.map((r) => ({ category: r.category, amount: r.amount, count: r.n }));
}

/** Categories used before (most used first), then the defaults not used yet. */
export async function expenseCategories(db: Db): Promise<string[]> {
  const rows = await db.getAllAsync<{ category: string }>(
    'SELECT category FROM expenses GROUP BY category ORDER BY COUNT(*) DESC, category LIMIT 30',
    [],
  );
  const used = rows.map((r) => r.category);
  const seen = new Set(used.map((c) => c.toLowerCase()));
  return [...used, ...DEFAULT_EXPENSE_CATEGORIES.filter((c) => !seen.has(c.toLowerCase()))];
}
