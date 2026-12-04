import { notifyChange } from './changes';
import type { Category, Db } from './types';
import { nowIso } from '../lib/dates';

export const CATEGORY_COLORS = ['#E8673A', '#2F7D74', '#4C8DD9', '#8A5CC2', '#D9962B', '#3E9E68', '#D2477A', '#6B7A8F'];

type Row = { id: number; name: string; color: string; sort: number; product_count?: number };

const map = (r: Row): Category => ({
  id: r.id,
  name: r.name,
  color: r.color,
  sort: r.sort,
  productCount: r.product_count,
});

export async function listCategories(db: Db): Promise<Category[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT c.id, c.name, c.color, c.sort,
            (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS product_count
       FROM categories c
      ORDER BY c.sort, c.name COLLATE NOCASE`,
    [],
  );
  return rows.map(map);
}

export async function createCategory(db: Db, name: string, color?: string): Promise<number> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name is required');
  const existing = await db.getFirstAsync<{ id: number }>('SELECT id FROM categories WHERE name = ? COLLATE NOCASE', [trimmed]);
  if (existing) return existing.id;
  const count = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM categories', []);
  const n = count?.n ?? 0;
  const res = await db.runAsync('INSERT INTO categories (name, color, sort, created_at) VALUES (?, ?, ?, ?)', [
    trimmed,
    color ?? CATEGORY_COLORS[n % CATEGORY_COLORS.length],
    n,
    nowIso(),
  ]);
  notifyChange('categories');
  return res.lastInsertRowId;
}

export async function updateCategory(db: Db, id: number, patch: { name?: string; color?: string }): Promise<void> {
  if (patch.name != null) {
    const name = patch.name.trim();
    if (!name) throw new Error('Category name is required');
    await db.runAsync('UPDATE categories SET name = ? WHERE id = ?', [name, id]);
  }
  if (patch.color != null) await db.runAsync('UPDATE categories SET color = ? WHERE id = ?', [patch.color, id]);
  notifyChange('categories', 'products');
}

/** Products in the category become uncategorised. */
export async function deleteCategory(db: Db, id: number): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE products SET category_id = NULL WHERE category_id = ?', [id]);
    await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
  });
  notifyChange('categories', 'products');
}
