/**
 * Items another screen wants labels for (a purchase, a product). The labels
 * screen takes them when it opens.
 */
export type QueuedLabel = { productId: number; packId: number | null; copies: number; extra?: string | null };

let pending: QueuedLabel[] = [];

export function queueLabels(items: QueuedLabel[]): void {
  pending = [...pending, ...items.filter((i) => i.copies > 0)];
}

export function takeQueuedLabels(): QueuedLabel[] {
  const out = pending;
  pending = [];
  return out;
}
