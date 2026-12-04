import { allocate, multiply, percentOf, roundMoney, roundQty, type Money } from './money';

export type SaleKind = 'retail' | 'wholesale';
export type TaxMode = 'exclusive' | 'inclusive';
export type PriceTier = 'retail' | 'wholesale' | 'custom';

export type Discount = { type: 'amount'; value: Money } | { type: 'percent'; value: number /* basis points */ };

/** A product as the cart needs it (a snapshot taken when it was added). */
export type CartProduct = {
  id: number;
  name: string;
  barcode: string | null;
  unit: string;
  retailPrice: Money;
  wholesalePrice: Money | null;
  wholesaleMinQty: number;
  costPrice: Money;
  /** Basis points; null means "use the default tax rate". */
  taxRate: number | null;
  trackStock: boolean;
  stockQty: number;
};

export type CartLine = {
  key: string;
  product: CartProduct;
  qty: number;
  priceOverride: Money | null;
  discount: Discount | null;
};

export type CartState = {
  lines: CartLine[];
  kind: SaleKind;
  discount: Discount | null;
  customerName: string;
  note: string;
};

export type PricingSettings = {
  decimals: number;
  taxEnabled: boolean;
  taxMode: TaxMode;
  /** Basis points. */
  defaultTaxRate: number;
};

export type ComputedLine = {
  key: string;
  productId: number;
  name: string;
  barcode: string | null;
  unit: string;
  qty: number;
  tier: PriceTier;
  unitPrice: Money;
  /** qty × unit price */
  gross: Money;
  lineDiscount: Money;
  /** Share of the cart discount given to this line. */
  cartDiscount: Money;
  /** Amount after both discounts (tax included when prices include tax). */
  net: Money;
  taxRate: number;
  tax: Money;
  /** What the customer pays for this line. */
  total: Money;
  cost: Money;
  costPrice: Money;
  /** Tier price this line would get with more quantity, for hints. */
  nextTier: { minQty: number; price: Money } | null;
  overStock: boolean;
};

export type CartTotals = {
  lines: ComputedLine[];
  itemCount: number;
  lineCount: number;
  subtotal: Money;
  lineDiscounts: Money;
  cartDiscount: Money;
  discountTotal: Money;
  taxTotal: Money;
  total: Money;
  cost: Money;
  /** total − tax − cost */
  profit: Money;
};

export function emptyCart(kind: SaleKind = 'retail'): CartState {
  return { lines: [], kind, discount: null, customerName: '', note: '' };
}

/** Which price applies for a product, sale kind and quantity. */
export function priceFor(p: CartProduct, kind: SaleKind, qty: number): { price: Money; tier: PriceTier } {
  const ws = p.wholesalePrice;
  if (ws != null && ws > 0) {
    if (kind === 'wholesale') return { price: ws, tier: 'wholesale' };
    if (p.wholesaleMinQty > 0 && qty >= p.wholesaleMinQty) return { price: ws, tier: 'wholesale' };
  }
  return { price: p.retailPrice, tier: 'retail' };
}

function discountAmount(d: Discount | null, base: Money, decimals: number): Money {
  if (!d || base <= 0) return 0;
  const raw = d.type === 'amount' ? roundMoney(d.value, decimals) : percentOf(base, d.value, decimals);
  return Math.max(0, Math.min(base, raw));
}

export function computeCart(state: CartState, s: PricingSettings): CartTotals {
  const { decimals } = s;
  const stage = state.lines.map((line) => {
    const qty = roundQty(line.qty);
    const tiered = priceFor(line.product, state.kind, qty);
    const unitPrice = line.priceOverride ?? tiered.price;
    const tier: PriceTier = line.priceOverride != null ? 'custom' : tiered.tier;
    const gross = multiply(unitPrice, qty, decimals);
    const lineDiscount = discountAmount(line.discount, gross, decimals);
    return { line, qty, unitPrice, tier, gross, lineDiscount, afterLine: gross - lineDiscount };
  });

  const afterLineSum = stage.reduce((a, x) => a + x.afterLine, 0);
  const cartDiscount = discountAmount(state.discount, afterLineSum, decimals);
  const shares = allocate(
    cartDiscount,
    stage.map((x) => x.afterLine),
    decimals,
  );

  const lines: ComputedLine[] = stage.map((x, i) => {
    const p = x.line.product;
    const net = x.afterLine - shares[i];
    const taxRate = s.taxEnabled ? (p.taxRate ?? s.defaultTaxRate) : 0;
    let tax = 0;
    let total = net;
    if (taxRate > 0) {
      if (s.taxMode === 'exclusive') {
        tax = percentOf(net, taxRate, decimals);
        total = net + tax;
      } else {
        tax = roundMoney(Math.round((net * taxRate) / (10000 + taxRate)), decimals);
        total = net;
      }
    }
    const nextTier =
      state.kind === 'retail' &&
      x.tier === 'retail' &&
      p.wholesalePrice != null &&
      p.wholesalePrice > 0 &&
      p.wholesalePrice < p.retailPrice &&
      p.wholesaleMinQty > x.qty
        ? { minQty: p.wholesaleMinQty, price: p.wholesalePrice }
        : null;
    return {
      key: x.line.key,
      productId: p.id,
      name: p.name,
      barcode: p.barcode,
      unit: p.unit,
      qty: x.qty,
      tier: x.tier,
      unitPrice: x.unitPrice,
      gross: x.gross,
      lineDiscount: x.lineDiscount,
      cartDiscount: shares[i],
      net,
      taxRate,
      tax,
      total,
      cost: multiply(p.costPrice, x.qty, 3),
      costPrice: p.costPrice,
      nextTier,
      overStock: p.trackStock && x.qty > p.stockQty,
    };
  });

  const sum = (f: (l: ComputedLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  const subtotal = sum((l) => l.gross);
  const lineDiscounts = sum((l) => l.lineDiscount);
  const taxTotal = sum((l) => l.tax);
  const total = sum((l) => l.total);
  const cost = sum((l) => l.cost);
  return {
    lines,
    itemCount: roundQty(sum((l) => l.qty)),
    lineCount: lines.length,
    subtotal,
    lineDiscounts,
    cartDiscount,
    discountTotal: lineDiscounts + cartDiscount,
    taxTotal,
    total,
    cost,
    profit: total - taxTotal - cost,
  };
}

let keySeq = 0;
export function newLineKey(): string {
  keySeq += 1;
  return `l${Date.now().toString(36)}${keySeq.toString(36)}`;
}

/** Adds a product, merging into an existing plain line for the same product. */
export function addToCart(state: CartState, product: CartProduct, qty = 1): CartState {
  const idx = state.lines.findIndex((l) => l.product.id === product.id && l.priceOverride == null && l.discount == null);
  if (idx >= 0) {
    const lines = state.lines.slice();
    const line = lines[idx];
    lines[idx] = { ...line, product, qty: roundQty(line.qty + qty) };
    return { ...state, lines };
  }
  return {
    ...state,
    lines: [...state.lines, { key: newLineKey(), product, qty: roundQty(qty), priceOverride: null, discount: null }],
  };
}

export function updateLine(state: CartState, key: string, patch: Partial<Omit<CartLine, 'key' | 'product'>>): CartState {
  return {
    ...state,
    lines: state.lines
      .map((l) => (l.key === key ? { ...l, ...patch, qty: roundQty(patch.qty ?? l.qty) } : l))
      .filter((l) => l.qty > 0),
  };
}

export function removeLine(state: CartState, key: string): CartState {
  return { ...state, lines: state.lines.filter((l) => l.key !== key) };
}

export function changeAmount(total: Money, paid: Money): Money {
  return Math.max(0, paid - total);
}
