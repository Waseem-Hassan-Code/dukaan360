import type { CartProduct, PriceTier, SaleKind, TaxMode } from '../lib/cart';
import type { Money } from '../lib/money';
import { asPack, type CartPack } from '../lib/packs';

export type SqlValue = string | number | null;

/**
 * The subset of expo-sqlite's SQLiteDatabase the repositories use.
 * Keeping it small lets the tests run the same SQL on Node's built-in sqlite.
 */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: SqlValue[]): Promise<{ lastInsertRowId: number; changes: number }>;
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export type Category = {
  id: number;
  name: string;
  color: string;
  sort: number;
  productCount?: number;
};

export const UNITS = ['pc', 'kg', 'g', 'l', 'ml', 'm', 'box', 'pack', 'dozen', 'carton'] as const;
export type Unit = (typeof UNITS)[number] | string;

export type Product = {
  id: number;
  name: string;
  sku: string | null;
  barcode: string | null;
  categoryId: number | null;
  categoryName: string | null;
  categoryColor: string | null;
  unit: Unit;
  costPrice: Money;
  retailPrice: Money;
  wholesalePrice: Money | null;
  wholesaleMinQty: number;
  /** Basis points; null = default tax rate. */
  taxRate: number | null;
  trackStock: boolean;
  stockQty: number;
  reorderLevel: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  /** Ask for batch numbers and expiry dates when stock comes in. */
  trackExpiry: boolean;
  /** Bigger units (carton, box) this product is also sold or bought in. */
  packs: ProductPack[];
};

export type ProductPack = {
  id: number;
  productId: number;
  name: string;
  /** Base units in one pack. */
  factor: number;
  barcode: string | null;
  /** null = factor × the product's price. */
  retailPrice: Money | null;
  wholesalePrice: Money | null;
};

export type PackInput = {
  /** Existing pack id, or undefined for a new one. */
  id?: number;
  name: string;
  factor: number;
  barcode: string | null;
  retailPrice: Money | null;
  wholesalePrice: Money | null;
};

export type ProductInput = {
  name: string;
  sku: string | null;
  barcode: string | null;
  categoryId: number | null;
  unit: Unit;
  costPrice: Money;
  retailPrice: Money;
  wholesalePrice: Money | null;
  wholesaleMinQty: number;
  taxRate: number | null;
  trackStock: boolean;
  reorderLevel: number;
  trackExpiry?: boolean;
};

export type StockReason = 'opening' | 'sale' | 'received' | 'damaged' | 'count' | 'returned' | 'adjustment';

export type StockMovement = {
  id: number;
  productId: number;
  qtyChange: number;
  reason: StockReason;
  refType: string | null;
  refId: number | null;
  note: string | null;
  createdAt: string;
};

export type PaymentMethod = 'cash' | 'card' | 'mobile' | 'bank' | 'cheque' | 'other';
/** What a sale or purchase records as its method: a payment method, or 'credit' when nothing was paid. */
export type BillMethod = PaymentMethod | 'credit';

export type Sale = {
  id: number;
  number: string;
  kind: SaleKind;
  status: 'completed' | 'voided';
  currency: string;
  taxMode: TaxMode;
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  cost: Money;
  paid: Money;
  changeDue: Money;
  paymentMethod: BillMethod;
  customerName: string | null;
  note: string | null;
  itemCount: number;
  createdAt: string;
  /** Credit account the sale was charged to (null = walk-in). */
  partyId: number | null;
  partyName: string | null;
  /** Who made the sale (staff PINs on). */
  staffName?: string | null;
  /** Party balance before this sale, and after it (sale total minus amount paid). */
  previousBalance: Money | null;
  balanceAfter: Money | null;
};

export type SaleItem = {
  id: number;
  saleId: number;
  productId: number | null;
  name: string;
  barcode: string | null;
  unit: string;
  qty: number;
  unitPrice: Money;
  priceTier: PriceTier;
  discount: Money;
  taxRate: number;
  tax: Money;
  total: Money;
  costPrice: Money;
  packId: number | null;
  /** Base units per unit sold (1 unless sold by the pack). */
  factor: number;
};

export type SaleWithItems = Sale & { items: SaleItem[] };

export function toCartPack(pack: ProductPack): CartPack {
  return {
    id: pack.id,
    name: pack.name,
    factor: pack.factor,
    barcode: pack.barcode,
    retailPrice: pack.retailPrice,
    wholesalePrice: pack.wholesalePrice,
  };
}

/** Cart snapshot of a product, in its base unit or (with `packId`) by the pack. */
export function toCartProduct(p: Product, packId?: number | null): CartProduct {
  const base: CartProduct = {
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    unit: p.unit,
    retailPrice: p.retailPrice,
    wholesalePrice: p.wholesalePrice,
    wholesaleMinQty: p.wholesaleMinQty,
    costPrice: p.costPrice,
    taxRate: p.taxRate,
    trackStock: p.trackStock,
    stockQty: p.stockQty,
    packId: null,
    factor: 1,
    packs: (p.packs ?? []).map(toCartPack),
  };
  if (packId == null) return base;
  const pack = base.packs?.find((k) => k.id === packId);
  return pack ? asPack(base, pack) : base;
}

/* ───────────── Parties and credit ledger ───────────── */

export type PartyKind = 'customer' | 'supplier' | 'both';

export type Party = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  /** Area / route / beat, for distributors and delivery runs. */
  area: string | null;
  kind: PartyKind;
  priceTier: 'retail' | 'wholesale';
  /** Maximum balance the customer may owe; null = no limit. */
  creditLimit: Money | null;
  note: string | null;
  active: boolean;
  createdAt: string;
  /**
   * Signed running balance. > 0: the party owes us (to receive).
   * < 0: we owe the party (to pay). Works the same for customers and suppliers.
   */
  balance: Money;
  lastActivity: string | null;
};

export type PartyInput = {
  name: string;
  phone: string | null;
  address: string | null;
  area?: string | null;
  kind: PartyKind;
  priceTier: 'retail' | 'wholesale';
  creditLimit: Money | null;
  note: string | null;
};

export type LedgerType =
  | 'opening'
  | 'sale'
  | 'purchase'
  | 'payment_in'
  | 'payment_out'
  | 'adjustment'
  | 'sale_return'
  | 'purchase_return';

export type LedgerEntry = {
  id: number;
  partyId: number;
  type: LedgerType;
  /** Effect on the party balance (see Party.balance). */
  amount: Money;
  method: PaymentMethod | null;
  refType: 'sale' | 'purchase' | 'return' | null;
  refId: number | null;
  /** Sale, purchase or return number when refType is set. */
  refNumber: string | null;
  note: string | null;
  createdAt: string;
  /** Balance after this entry (filled by listLedger). */
  runningBalance: Money;
};

export type Purchase = {
  id: number;
  number: string;
  partyId: number;
  partyName: string;
  supplierRef: string | null;
  subtotal: Money;
  discount: Money;
  total: Money;
  paid: Money;
  paymentMethod: BillMethod;
  previousBalance: Money;
  balanceAfter: Money;
  itemCount: number;
  note: string | null;
  createdAt: string;
};

export type PurchaseItem = {
  id: number;
  purchaseId: number;
  productId: number | null;
  name: string;
  unit: string;
  qty: number;
  unitCost: Money;
  total: Money;
  packId: number | null;
  factor: number;
  batchNo: string | null;
  expiryDate: string | null;
};

export type PurchaseWithItems = Purchase & { items: PurchaseItem[] };

/* ───────────── Returns ───────────── */

/** 'sale' = customer brings goods back (credit note); 'purchase' = we send goods back to a supplier (debit note). */
export type ReturnSide = 'sale' | 'purchase';

export type ReturnDoc = {
  id: number;
  number: string;
  side: ReturnSide;
  saleId: number | null;
  saleNumber: string | null;
  purchaseId: number | null;
  purchaseNumber: string | null;
  partyId: number | null;
  partyName: string | null;
  total: Money;
  tax: Money;
  cost: Money;
  /** Cash (or other method) handed back now; the rest of the total goes on the account. */
  refunded: Money;
  refundMethod: PaymentMethod | null;
  itemCount: number;
  reason: string | null;
  note: string | null;
  createdAt: string;
};

export type ReturnItem = {
  id: number;
  returnId: number;
  sourceItemId: number | null;
  productId: number | null;
  name: string;
  unit: string;
  qty: number;
  unitPrice: Money;
  total: Money;
  tax: Money;
  costPrice: Money;
  restock: boolean;
  factor: number;
};

export type ReturnWithItems = ReturnDoc & { items: ReturnItem[] };

/* ───────────── Quotations and orders ───────────── */

export type OrderType = 'quote' | 'order';
export type OrderStatus = 'open' | 'delivered' | 'cancelled';

export type Order = {
  id: number;
  number: string;
  type: OrderType;
  status: OrderStatus;
  partyId: number | null;
  partyName: string | null;
  customerName: string | null;
  area: string | null;
  kind: 'retail' | 'wholesale';
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
  itemCount: number;
  note: string | null;
  dueDate: string | null;
  saleId: number | null;
  saleNumber: string | null;
  createdAt: string;
};

export type OrderItem = {
  id: number;
  orderId: number;
  productId: number | null;
  name: string;
  unit: string;
  qty: number;
  unitPrice: Money;
  discount: Money;
  taxRate: number;
  total: Money;
  packId: number | null;
  factor: number;
};

export type OrderWithItems = Order & { items: OrderItem[] };

/* ───────────── Batches and expiry ───────────── */

export type Batch = {
  id: number;
  productId: number;
  productName?: string;
  unit?: string;
  batchNo: string | null;
  /** "YYYY-MM-DD" or null. */
  expiryDate: string | null;
  qtyReceived: number;
  qtyLeft: number;
  unitCost: Money;
  purchaseId: number | null;
  purchaseNumber?: string | null;
  createdAt: string;
};

/* ───────────── Stock counts ───────────── */

export type StockCountStatus = 'open' | 'applied' | 'discarded';

export type StockCount = {
  id: number;
  number: string;
  status: StockCountStatus;
  categoryId: number | null;
  categoryName: string | null;
  note: string | null;
  itemsCounted: number;
  varianceQty: number;
  varianceValue: Money;
  createdAt: string;
  appliedAt: string | null;
};

export type StockCountLine = {
  productId: number;
  name: string;
  unit: string;
  barcode: string | null;
  /** null = not counted yet (only listed because it is in the counted category). */
  counted: number | null;
  /** Stock on record: live while the count is open, frozen once applied. */
  expected: number;
  costPrice: Money;
  packs: Array<{ name: string; factor: number }>;
};

export type StockCountWithLines = StockCount & { lines: StockCountLine[] };
