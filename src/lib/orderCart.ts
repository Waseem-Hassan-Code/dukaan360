import { emptyCart, newLineKey, priceFor, type CartParty, type CartProduct, type CartState } from './cart';
import { asPack } from './packs';
import type { OrderWithItems } from '../db/types';

/**
 * Turns a saved quotation/order back into a cart for delivery and billing.
 * Booked prices are kept: if a product's price changed since booking, the line
 * gets the booked price as a custom price. Products that no longer exist are
 * reported in `missing`.
 */
export function orderToCart(
  order: OrderWithItems,
  products: Map<number, CartProduct>,
  party: CartParty | null,
): { cart: CartState; missing: string[] } {
  const cart = emptyCart(order.kind);
  const missing: string[] = [];
  for (const item of order.items) {
    const base = item.productId != null ? products.get(item.productId) : undefined;
    // Booked by the pack: sell the same pack again if it still exists.
    const pack = item.packId != null ? base?.packs?.find((k) => k.id === item.packId) : null;
    if (!base) {
      missing.push(item.name);
      continue;
    }
    // The pack was removed since booking: deliver the same quantity in base units.
    const unpacked = item.packId != null && !pack && item.factor > 1;
    const p = pack ? asPack(base, pack) : base;
    if (unpacked) {
      const qty = item.qty * item.factor;
      const unitPrice = Math.round(item.unitPrice / item.factor);
      const current = priceFor(p, order.kind, qty).price;
      cart.lines.push({
        key: newLineKey(),
        product: p,
        qty,
        priceOverride: unitPrice !== current ? unitPrice : null,
        discount: item.discount > 0 ? { type: 'amount', value: Math.min(item.discount, Math.round(item.unitPrice * item.qty)) } : null,
      });
      continue;
    }
    const current = priceFor(p, order.kind, item.qty).price;
    const lineGross = Math.round(item.unitPrice * item.qty);
    cart.lines.push({
      key: newLineKey(),
      product: p,
      qty: item.qty,
      priceOverride: item.unitPrice !== current ? item.unitPrice : null,
      discount: item.discount > 0 ? { type: 'amount', value: Math.min(item.discount, lineGross) } : null,
    });
  }
  return {
    cart: {
      ...cart,
      party,
      customerName: party ? '' : order.customerName ?? '',
      note: order.note ?? '',
      orderRef: { id: order.id, number: order.number, type: order.type },
    },
    missing,
  };
}
