/**
 * Hands a scanned code from the scanner screen back to the screen that asked
 * for it (e.g. the product form's "Scan barcode" button).
 */
let pending: { target: string; code: string } | null = null;

export function deliverScan(target: string, code: string) {
  pending = { target, code };
}

/** Returns and clears a code waiting for this target, if any. */
export function takeScan(target: string): string | null {
  if (pending && pending.target === target) {
    const { code } = pending;
    pending = null;
    return code;
  }
  return null;
}

/**
 * Continuous scanning for a screen that stays open behind the scanner
 * (stock count, labels): every code goes to the screen's collector, which
 * says what it matched so the scanner can show it.
 */
export type CollectResult = { title: string; detail?: string } | null;
type Collector = (code: string) => Promise<CollectResult>;
const collectors = new Map<string, Collector>();

export function registerCollector(target: string, fn: Collector): () => void {
  collectors.set(target, fn);
  return () => {
    if (collectors.get(target) === fn) collectors.delete(target);
  };
}

export function getCollector(target: string): Collector | undefined {
  return collectors.get(target);
}
