/**
 * A tiny change signal: repositories call `notifyChange()` after writes and
 * hooks re-run their queries when the version moves.
 */
export type ChangeTopic = 'products' | 'categories' | 'sales' | 'stock' | 'parties' | 'payments' | 'purchases' | 'returns' | 'orders' | 'counts' | 'expenses' | 'shifts' | 'staff';

const versions: Record<ChangeTopic, number> = {
  products: 0,
  categories: 0,
  sales: 0,
  stock: 0,
  parties: 0,
  payments: 0,
  purchases: 0,
  returns: 0,
  orders: 0,
  counts: 0,
  expenses: 0,
  shifts: 0,
  staff: 0,
};
const listeners = new Set<() => void>();

export function notifyChange(...topics: ChangeTopic[]): void {
  for (const t of topics) versions[t] += 1;
  for (const l of listeners) l();
}

export function subscribeChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function changeVersion(topics: readonly ChangeTopic[]): string {
  return topics.map((t) => versions[t]).join('.');
}
