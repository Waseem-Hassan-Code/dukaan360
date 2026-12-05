import { getParty } from '@/db/parties';
import { getProduct } from '@/db/products';
import { toCartProduct, type Db, type OrderWithItems } from '@/db/types';
import type { CartProduct, CartState } from '@/lib/cart';
import { orderToCart } from '@/lib/orderCart';

/**
 * Builds a cart from a saved order with current product data and the
 * customer's account. The caller loads it into the cart and opens Sell.
 */
export async function cartFromOrder(db: Db, order: OrderWithItems): Promise<{ cart: CartState; missing: string[] }> {
  const products = new Map<number, CartProduct>();
  for (const item of order.items) {
    if (item.productId == null || products.has(item.productId)) continue;
    const p = await getProduct(db, item.productId);
    if (p && p.active) products.set(p.id, toCartProduct(p));
  }
  const party = order.partyId != null ? await getParty(db, order.partyId) : null;
  return orderToCart(
    order,
    products,
    party ? { id: party.id, name: party.name, phone: party.phone, priceTier: party.priceTier, creditLimit: party.creditLimit } : null,
  );
}
