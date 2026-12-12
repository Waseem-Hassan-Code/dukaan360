import { notifyChange } from './changes';
import type { Db } from './types';

/**
 * Deletes every row of shop data on this phone (products, sales, customers,
 * staff, history, who is signed in), in one transaction. The tables stay, so
 * the app starts again like a fresh install. Settings are reset by the caller.
 */
export async function eraseAllData(db: Db): Promise<number> {
  const tables = (
    await db.getAllAsync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`, [])
  ).map((r) => r.name);
  let rows = 0;
  await db.withTransactionAsync(async () => {
    await db.execAsync('PRAGMA defer_foreign_keys = ON');
    for (const t of tables) {
      const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t.replace(/"/g, '')}"`, []);
      rows += r?.n ?? 0;
      await db.runAsync(`DELETE FROM "${t.replace(/"/g, '')}"`, []);
    }
    // Invoice and product numbers start from 1 again.
    const seq = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'sqlite_sequence'`, []);
    if (seq?.n) await db.runAsync('DELETE FROM sqlite_sequence', []);
  });
  notifyChange('products', 'categories', 'sales', 'stock', 'parties', 'payments', 'purchases', 'returns', 'orders', 'counts', 'expenses', 'shifts', 'staff');
  return rows;
}
