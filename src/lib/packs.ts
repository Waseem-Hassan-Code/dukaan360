import type { CartProduct } from './cart';
import { multiply, roundQty, type Money } from './money';

/**
 * A pack is a bigger selling unit of the same product: a carton of 24, a box
 * of 12, a dozen. Stock is always kept in the product's base unit; a pack only
 * multiplies the quantity by its factor.
 */
export type CartPack = {
  id: number;
  name: string;
  /** Base units in one pack, e.g. 24. */
  factor: number;
  barcode: string | null;
  /** Price for the whole pack; null = factor × the base price. */
  retailPrice: Money | null;
  wholesalePrice: Money | null;
};

/** The pack's own prices, filling gaps from the base unit. */
export function packPrices(base: Pick<CartProduct, 'retailPrice' | 'wholesalePrice'>, pack: CartPack): {
  retailPrice: Money;
  wholesalePrice: Money | null;
} {
  const retailPrice = pack.retailPrice ?? multiply(base.retailPrice, pack.factor, 3);
  const wholesalePrice =
    pack.wholesalePrice ?? (base.wholesalePrice != null && base.wholesalePrice > 0 ? multiply(base.wholesalePrice, pack.factor, 3) : null);
  return { retailPrice, wholesalePrice };
}

/** The base-unit snapshot a cart product was made from. */
export function baseOf(p: CartProduct): CartProduct {
  return p.base ?? p;
}

export function factorOf(p: { factor?: number }): number {
  return p.factor && p.factor > 0 ? p.factor : 1;
}

/**
 * The same product sold by the pack: prices, cost and stock are per pack.
 * `null` gives back the base unit.
 */
export function asPack(product: CartProduct, pack: CartPack | null): CartProduct {
  const base = baseOf(product);
  if (!pack) return base;
  const { retailPrice, wholesalePrice } = packPrices(base, pack);
  return {
    ...base,
    packId: pack.id,
    factor: pack.factor,
    unit: pack.name,
    barcode: pack.barcode ?? base.barcode,
    retailPrice,
    wholesalePrice,
    // A pack is already a bulk quantity: no extra quantity tier on top.
    wholesaleMinQty: 0,
    costPrice: multiply(base.costPrice, pack.factor, 3),
    stockQty: roundQty(base.stockQty / pack.factor),
    base,
  };
}

/** "Carton (24 pc)" */
export function packLabel(pack: { name: string; factor: number }, baseUnit: string): string {
  return `${pack.name} (${roundQty(pack.factor)} ${baseUnit})`;
}

/**
 * Splits a base quantity into the biggest whole packs first, e.g.
 * 53 pc with a carton of 24 → "2 Carton + 5 pc". Fractions stay on the base unit.
 */
export function splitIntoPacks(
  qty: number,
  baseUnit: string,
  packs: Array<{ name: string; factor: number }>,
): Array<{ unit: string; qty: number }> {
  const sign = qty < 0 ? -1 : 1;
  let left = roundQty(Math.abs(qty));
  const out: Array<{ unit: string; qty: number }> = [];
  const sorted = packs.filter((p) => p.factor > 1).sort((a, b) => b.factor - a.factor);
  for (const p of sorted) {
    const n = Math.floor(left / p.factor + 1e-9);
    if (n > 0) {
      out.push({ unit: p.name, qty: sign * n });
      left = roundQty(left - n * p.factor);
    }
  }
  if (left > 0 || out.length === 0) out.push({ unit: baseUnit, qty: sign * left });
  return out;
}

export function formatPackQty(
  qty: number,
  baseUnit: string,
  packs: Array<{ name: string; factor: number }>,
  fmt: (n: number) => string = (n) => String(n),
): string {
  return splitIntoPacks(qty, baseUnit, packs)
    .map((p) => `${fmt(p.qty)} ${p.unit}`)
    .join(' + ');
}
