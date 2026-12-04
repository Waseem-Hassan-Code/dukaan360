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
