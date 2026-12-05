import { createCategory } from './categories';
import { createProduct, nextInternalBarcode } from './products';
import type { Db } from './types';
import { internalSequence } from '../lib/barcode';
import { SAMPLE_CATEGORIES, sampleProducts } from '../lib/sampleData';

/** Adds the demo catalogue. Safe to run on a shop that already has products. */
export async function seedSampleData(db: Db, currency: string): Promise<number> {
  const ids = new Map<string, number>();
  for (const name of SAMPLE_CATEGORIES) ids.set(name, await createCategory(db, name));
  const first = internalSequence(await nextInternalBarcode(db)) ?? 1;
  let added = 0;
  for (const p of sampleProducts(currency, first)) {
    const exists = await db.getFirstAsync<{ id: number }>('SELECT id FROM products WHERE name = ? AND active = 1', [p.name]);
    if (exists) continue;
    await createProduct(
      db,
      {
        name: p.name,
        sku: null,
        barcode: p.barcode,
        categoryId: ids.get(p.category) ?? null,
        unit: p.unit,
        costPrice: p.cost,
        retailPrice: p.retail,
        wholesalePrice: p.wholesale,
        wholesaleMinQty: p.wholesaleMinQty,
        taxRate: null,
        trackStock: true,
        reorderLevel: p.reorder,
      },
      p.stock,
      // Bulk items also come by the carton, to try pack selling.
      p.unit === 'pc' && p.wholesaleMinQty >= 6
        ? [{ name: 'Carton', factor: p.wholesaleMinQty * 2, barcode: null, retailPrice: null, wholesalePrice: null }]
        : [],
    );
    added += 1;
  }
  return added;
}
