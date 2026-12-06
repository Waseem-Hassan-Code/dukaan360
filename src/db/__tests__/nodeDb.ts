import type { Db, SqlValue } from '../types';

type NodeStatement = {
  run(...params: SqlValue[]): { lastInsertRowid: number | bigint; changes: number | bigint };
  all(...params: SqlValue[]): unknown[];
  get(...params: SqlValue[]): unknown;
};
type NodeDatabase = { exec(sql: string): void; prepare(sql: string): NodeStatement; close(): void };

/**
 * Runs the app's repositories on Node's built-in SQLite (node:sqlite), so the
 * real SQL is tested without a phone. Returns null where node:sqlite is missing.
 */
export function openTestDb(path = ':memory:'): (Db & { close(): void }) | null {
  let mod: { DatabaseSync: new (path: string) => NodeDatabase } | undefined;
  try {
    mod = (process as unknown as { getBuiltinModule(id: string): typeof mod }).getBuiltinModule('node:sqlite');
  } catch {
    mod = undefined;
  }
  if (!mod) return null;
  const db = new mod.DatabaseSync(path);
  const plain = (row: unknown) => (row ? { ...(row as object) } : null);
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params) {
      const r = db.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return db.prepare(sql).all(...params).map((r) => plain(r)) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      return (plain(db.prepare(sql).get(...params)) as T) ?? null;
    },
    async withTransactionAsync(task) {
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    close() {
      db.close();
    },
  };
}
