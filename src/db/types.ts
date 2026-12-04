import type { CartProduct, PriceTier, SaleKind, TaxMode } from '../lib/cart';
import type { Money } from '../lib/money';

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

export type PaymentMethod = 'cash' | 'card' | 'mobile' | 'bank' | 'other';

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
  paymentMethod: PaymentMethod;
  customerName: string | null;
  note: string | null;
  itemCount: number;
  createdAt: string;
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
};

export type SaleWithItems = Sale & { items: SaleItem[] };

export function toCartProduct(p: Product): CartProduct {
  return {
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
  };
}
