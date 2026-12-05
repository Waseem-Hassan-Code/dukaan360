import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import Storage from 'expo-sqlite/kv-store';
import {
  addToCart,
  computeCart,
  emptyCart,
  removeLine,
  switchLineProduct,
  updateLine,
  type CartLine,
  type CartParty,
  type CartProduct,
  type CartState,
  type CartTotals,
  type Discount,
  type SaleKind,
} from '@/lib/cart';
import { useSettings } from './settings';
import { defaultSaleKind } from '@/lib/business';
import { asPack, baseOf } from '@/lib/packs';
import { t } from '@/i18n';

export type HeldSale = { id: string; savedAt: string; label: string; state: CartState };

const HELD_KEY = 'dukaan360.held.v1';

function loadHeld(): HeldSale[] {
  try {
    const raw = Storage.getItemSync(HELD_KEY);
    return raw ? (JSON.parse(raw) as HeldSale[]) : [];
  } catch {
    return [];
  }
}

function saveHeld(list: HeldSale[]) {
  try {
    Storage.setItemSync(HELD_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

type CartApi = {
  cart: CartState;
  totals: CartTotals;
  add: (p: CartProduct, qty?: number) => void;
  setQty: (key: string, qty: number) => void;
  patchLine: (key: string, patch: Partial<Pick<CartLine, 'qty' | 'priceOverride' | 'discount'>>) => void;
  remove: (key: string) => void;
  /** Sell a line by the pack (carton, box) or back in the base unit (null). */
  switchUnit: (key: string, packId: number | null) => void;
  setKind: (kind: SaleKind) => void;
  setDiscount: (d: Discount | null) => void;
  setCustomer: (name: string) => void;
  /** Charge the sale to a credit account (switches to that account's price tier). */
  setParty: (party: CartParty | null) => void;
  setNote: (note: string) => void;
  clear: () => void;
  /** Replaces the cart (e.g. with an order to deliver), holding the current sale first if it has items. */
  load: (state: CartState) => void;
  held: HeldSale[];
  hold: (label?: string) => void;
  resume: (id: string) => void;
  dropHeld: (id: string) => void;
};

const CartContext = createContext<CartApi | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { pricing, settings } = useSettings();
  const [cart, setCart] = useState<CartState>(() => emptyCart(defaultSaleKind(settings.businessType)));
  const [held, setHeld] = useState<HeldSale[]>(loadHeld);

  const totals = useMemo(() => computeCart(cart, pricing), [cart, pricing]);

  const add = useCallback((p: CartProduct, qty = 1) => setCart((c) => addToCart(c, p, qty)), []);
  const setQty = useCallback((key: string, qty: number) => setCart((c) => updateLine(c, key, { qty })), []);
  const patchLine = useCallback(
    (key: string, patch: Partial<Pick<CartLine, 'qty' | 'priceOverride' | 'discount'>>) =>
      setCart((c) => updateLine(c, key, patch)),
    [],
  );
  const remove = useCallback((key: string) => setCart((c) => removeLine(c, key)), []);
  const switchUnit = useCallback(
    (key: string, packId: number | null) =>
      setCart((c) => {
        const line = c.lines.find((l) => l.key === key);
        if (!line) return c;
        const base = baseOf(line.product);
        const pack = packId == null ? null : (base.packs?.find((k) => k.id === packId) ?? null);
        return switchLineProduct(c, key, asPack(base, pack));
      }),
    [],
  );
  const setKind = useCallback((kind: SaleKind) => setCart((c) => ({ ...c, kind })), []);
  const setDiscount = useCallback((discount: Discount | null) => setCart((c) => ({ ...c, discount })), []);
  const setCustomer = useCallback((customerName: string) => setCart((c) => ({ ...c, customerName })), []);
  const setNote = useCallback((note: string) => setCart((c) => ({ ...c, note })), []);
  const setParty = useCallback(
    (party: CartParty | null) => setCart((c) => ({ ...c, party, kind: party ? party.priceTier : c.kind })),
    [],
  );
  const businessKind = defaultSaleKind(settings.businessType);
  const clear = useCallback(() => setCart(emptyCart(businessKind)), [businessKind]);

  const hold = useCallback(
    (label?: string) => {
      if (cart.lines.length === 0) return;
      const entry: HeldSale = {
        id: `${Date.now()}`,
        savedAt: new Date().toISOString(),
        label: label?.trim() || cart.party?.name || cart.customerName.trim() || t('Sale {n}', { n: held.length + 1 }),
        state: cart,
      };
      const next = [entry, ...held];
      setHeld(next);
      saveHeld(next);
      setCart(emptyCart(businessKind));
    },
    [cart, held, businessKind],
  );

  const resume = useCallback(
    (id: string) => {
      const entry = held.find((h) => h.id === id);
      if (!entry) return;
      const next = held.filter((h) => h.id !== id);
      // Park the current cart instead of losing it.
      if (cart.lines.length > 0) {
        next.unshift({
          id: `${Date.now()}`,
          savedAt: new Date().toISOString(),
          label: cart.party?.name || cart.customerName.trim() || t('Sale {n}', { n: next.length + 1 }),
          state: cart,
        });
      }
      setHeld(next);
      saveHeld(next);
      setCart({ ...entry.state, party: entry.state.party ?? null });
    },
    [cart, held],
  );

  const load = useCallback(
    (state: CartState) => {
      if (cart.lines.length > 0) {
        const next: HeldSale[] = [
          {
            id: `${Date.now()}`,
            savedAt: new Date().toISOString(),
            label: cart.party?.name || cart.customerName.trim() || t('Sale {n}', { n: held.length + 1 }),
            state: cart,
          },
          ...held,
        ];
        setHeld(next);
        saveHeld(next);
      }
      setCart(state);
    },
    [cart, held],
  );

  const dropHeld = useCallback(
    (id: string) => {
      const next = held.filter((h) => h.id !== id);
      setHeld(next);
      saveHeld(next);
    },
    [held],
  );

  const api = useMemo<CartApi>(
    () => ({
      cart,
      totals,
      add,
      setQty,
      patchLine,
      remove,
      switchUnit,
      setKind,
      setDiscount,
      setCustomer,
      setParty,
      setNote,
      clear,
      load,
      held,
      hold,
      resume,
      dropHeld,
    }),
    [cart, totals, add, setQty, patchLine, remove, switchUnit, setKind, setDiscount, setCustomer, setParty, setNote, clear, load, held, hold, resume, dropHeld],
  );

  return <CartContext.Provider value={api}>{children}</CartContext.Provider>;
}

export function useCart(): CartApi {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
