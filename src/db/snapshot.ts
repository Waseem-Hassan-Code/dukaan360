import { notifyChange } from './changes';
import { SCHEMA_VERSION } from './schema';
import type { Db } from './types';

/**
 * Whole-database backups: a compact copy of the shop's SQLite file (made with
 * VACUUM INTO while the app keeps running), with the shop settings and a short
 * summary stored inside it. Google Drive backups use these files.
 *
 * Restoring never swaps the open database file: the backup is attached and
 * every table is copied across in one transaction, column by column, so a
 * backup from an older app version loads into today's tables (new columns
 * take their defaults) and a failed restore changes nothing.
 */
export const SNAPSHOT_APP = 'dukaan360';
export const SNAPSHOT_FORMAT = 1;
const META_TABLE = 'dukaan_backup_meta';
/** Device-only tables: never backed up or replaced by a restore. */
const LOCAL_ONLY = new Set(['app_session', META_TABLE]);
/** Tables counted in the summary shown before a restore. */
const SUMMARY = ['products', 'parties', 'sales', 'purchases', 'expenses', 'staff'];

export type SnapshotInfo = {
  app: string;
  format: number;
  schemaVersion: number;
  createdAt: string;
  appVersion: string | null;
  businessName: string | null;
  counts: Record<string, number>;
  settings: Record<string, unknown> | null;
};

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ident = (s: string) => `"${s.replace(/"/g, '')}"`;

async function tablesOf(db: Db, schema: 'main' | 'src'): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    `SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    [],
  );
  return rows.map((r) => r.name).filter((n) => !LOCAL_ONLY.has(n));
}

async function columnsOf(db: Db, schema: 'main' | 'src', table: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA ${schema}.table_info(${ident(table)})`, []);
  return rows.map((r) => r.name);
}

async function attach(db: Db, path: string): Promise<void> {
  await db.execAsync(`ATTACH DATABASE ${q(path)} AS src`);
}

async function detach(db: Db): Promise<void> {
  try {
    await db.execAsync('DETACH DATABASE src');
  } catch {
    // Not attached (the ATTACH itself failed).
  }
}

/**
 * Writes a backup copy of the open database to `path` (a plain file path, not
 * a file:// URI; the file must not exist yet). Returns its summary.
 */
export async function makeSnapshot(
  db: Db,
  path: string,
  opts: { settings?: Record<string, unknown> | null; appVersion?: string | null; now?: Date } = {},
): Promise<SnapshotInfo> {
  // VACUUM INTO can't run inside a transaction; it copies a consistent, compacted file.
  await db.execAsync(`VACUUM INTO ${q(path)}`);
  const counts: Record<string, number> = {};
  const mainTables = new Set(await tablesOf(db, 'main'));
  for (const t of SUMMARY) {
    if (!mainTables.has(t)) continue;
    const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM main.${ident(t)}`, []);
    counts[t] = r?.n ?? 0;
  }
  const settings = opts.settings ?? null;
  const info: SnapshotInfo = {
    app: SNAPSHOT_APP,
    format: SNAPSHOT_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    createdAt: (opts.now ?? new Date()).toISOString(),
    appVersion: opts.appVersion ?? null,
    businessName: (settings?.businessName as string | undefined) || null,
    counts,
    settings,
  };
  await attach(db, path);
  try {
    // Who is signed in on this phone is not part of the shop's data.
    const srcTables = await db.getAllAsync<{ name: string }>(`SELECT name FROM src.sqlite_master WHERE type = 'table'`, []);
    if (srcTables.some((r) => r.name === 'app_session')) await db.execAsync('DELETE FROM src.app_session');
    await db.execAsync(`CREATE TABLE IF NOT EXISTS src.${META_TABLE} (key TEXT PRIMARY KEY, value TEXT)`);
    await db.execAsync(`PRAGMA src.user_version = ${SCHEMA_VERSION}`);
    const put = (k: string, v: unknown) =>
      db.runAsync(`INSERT OR REPLACE INTO src.${META_TABLE} (key, value) VALUES (?, ?)`, [k, JSON.stringify(v)]);
    for (const [k, v] of Object.entries(info)) await put(k, v);
  } finally {
    await detach(db);
  }
  return info;
}

/**
 * Opens a downloaded backup file just far enough to check it and read its
 * summary. Throws a message the user can act on.
 */
export async function readSnapshot(db: Db, path: string): Promise<SnapshotInfo> {
  try {
    await attach(db, path);
  } catch {
    throw new Error('This file is not a Dukaan360 backup (it could not be read).');
  }
  try {
    let ok: string | undefined;
    try {
      const r = await db.getFirstAsync<{ quick_check: string }>('PRAGMA src.quick_check', []);
      ok = r?.quick_check;
    } catch {
      ok = undefined;
    }
    if (ok !== 'ok') throw new Error('This backup is damaged. Choose another backup.');
    const hasMeta = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM src.sqlite_master WHERE type = 'table' AND name = ?`,
      [META_TABLE],
    );
    if (!hasMeta?.n) throw new Error('This file is not a Dukaan360 backup.');
    const rows = await db.getAllAsync<{ key: string; value: string }>(`SELECT key, value FROM src.${META_TABLE}`, []);
    const meta: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        meta[r.key] = JSON.parse(r.value);
      } catch {
        meta[r.key] = null;
      }
    }
    if (meta.app !== SNAPSHOT_APP) throw new Error('This file is not a Dukaan360 backup.');
    const format = Number(meta.format ?? 0);
    const schemaVersion = Number(meta.schemaVersion ?? 0);
    if (format > SNAPSHOT_FORMAT || schemaVersion > SCHEMA_VERSION) {
      throw new Error('This backup was made by a newer version of Dukaan360. Update the app, then restore it.');
    }
    return {
      app: SNAPSHOT_APP,
      format,
      schemaVersion,
      createdAt: String(meta.createdAt ?? ''),
      appVersion: (meta.appVersion as string | null) ?? null,
      businessName: (meta.businessName as string | null) ?? null,
      counts: (meta.counts as Record<string, number>) ?? {},
      settings: (meta.settings as Record<string, unknown> | null) ?? null,
    };
  } finally {
    await detach(db);
  }
}

/**
 * Replaces all shop data with the backup's, in one transaction. Returns the
 * backup's settings to apply. Call readSnapshot first to check the file.
 */
export async function restoreSnapshot(db: Db, path: string): Promise<Record<string, unknown> | null> {
  const info = await readSnapshot(db, path);
  await attach(db, path);
  try {
    const current = await tablesOf(db, 'main');
    const inBackup = new Set(await tablesOf(db, 'src'));
    await db.withTransactionAsync(async () => {
      // Foreign keys are checked at commit, so table order doesn't matter.
      await db.execAsync('PRAGMA defer_foreign_keys = ON');
      // Rows from the backup keep who made them; nobody is signed in while they load.
      await db.runAsync(`DELETE FROM main.app_session WHERE key = 'staff_id'`, []);
      for (const t of current) await db.runAsync(`DELETE FROM main.${ident(t)}`, []);
      for (const t of current) {
        if (!inBackup.has(t)) continue;
        const have = new Set(await columnsOf(db, 'src', t));
        const use = (await columnsOf(db, 'main', t)).filter((c) => have.has(c));
        if (!use.length) continue;
        const cols = use.map(ident).join(', ');
        await db.runAsync(`INSERT INTO main.${ident(t)} (${cols}) SELECT ${cols} FROM src.${ident(t)}`, []);
      }
    });
  } finally {
    await detach(db);
  }
  notifyChange('products', 'categories', 'sales', 'stock', 'parties', 'payments', 'purchases', 'returns', 'orders', 'counts', 'expenses', 'shifts', 'staff');
  return info.settings;
}
