/**
 * A tiny change signal: repositories call `notifyChange()` after writes and
 * hooks re-run their queries when the version moves.
 */
export type ChangeTopic = 'products' | 'categories' | 'sales' | 'stock';

const versions: Record<ChangeTopic, number> = { products: 0, categories: 0, sales: 0, stock: 0 };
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
