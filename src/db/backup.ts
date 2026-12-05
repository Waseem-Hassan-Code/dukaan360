import { notifyChange } from './changes';
import { SCHEMA_VERSION } from './schema';
import type { Db, SqlValue } from './types';

/**
 * A complete copy of the shop's data as one JSON document. The same payload
 * will be uploaded for cloud backup later, so keep the format stable:
 * bump BACKUP_FORMAT only for breaking changes.
 */
export const BACKUP_FORMAT = 1;
export const BACKUP_APP = 'dukaan360';

export type Backup = {
  app: typeof BACKUP_APP;
  format: number;
  schemaVersion: number;
  createdAt: string;
  appVersion: string | null;
  /** App settings (business details, currency, prefixes…). */
  settings: Record<string, unknown> | null;
  counts: Record<string, number>;
  tables: Record<string, Array<Record<string, SqlValue>>>;
};

export type BackupInfo = { createdAt: string; schemaVersion: number; counts: Record<string, number>; businessName: string | null };

/** Device-only tables: never backed up or replaced by a restore. */
const LOCAL_ONLY = new Set(['app_session']);

async function userTables(db: Db): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    [],
  );
  return rows.map((r) => r.name).filter((n) => !LOCAL_ONLY.has(n));
}

async function columns(db: Db, table: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info("${table.replace(/"/g, '')}")`, []);
  return rows.map((r) => r.name);
}

export async function createBackup(db: Db, opts: { settings?: Record<string, unknown> | null; appVersion?: string | null } = {}): Promise<Backup> {
  const tables: Backup['tables'] = {};
  const counts: Record<string, number> = {};
  for (const t of await userTables(db)) {
    const rows = await db.getAllAsync<Record<string, SqlValue>>(`SELECT * FROM "${t}" ORDER BY rowid`, []);
    tables[t] = rows;
    counts[t] = rows.length;
  }
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    appVersion: opts.appVersion ?? null,
    settings: opts.settings ?? null,
    counts,
    tables,
  };
}

/** Checks a backup file before anything is replaced. Throws a message the user can act on. */
export function readBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('This file is not a Dukaan360 backup (it could not be read).');
  }
  const b = data as Partial<Backup>;
  if (!b || b.app !== BACKUP_APP || typeof b.tables !== 'object' || b.tables == null) {
    throw new Error('This file is not a Dukaan360 backup.');
  }
  if ((b.format ?? 0) > BACKUP_FORMAT || (b.schemaVersion ?? 0) > SCHEMA_VERSION) {
    throw new Error('This backup was made by a newer version of Dukaan360. Update the app, then restore it.');
  }
  return b as Backup;
}

export function backupInfo(b: Backup): BackupInfo {
  const biz = (b.settings as { businessName?: string } | null)?.businessName ?? null;
  return { createdAt: b.createdAt, schemaVersion: b.schemaVersion, counts: b.counts ?? {}, businessName: biz || null };
}

/**
 * Replaces all data with the backup's, in one transaction: if anything fails
 * nothing changes. Older backups load into today's tables (columns added
 * since then take their defaults). Returns the backup's settings to apply.
 */
export async function restoreBackup(db: Db, backup: Backup): Promise<Backup['settings']> {
  const current = await userTables(db);
  await db.withTransactionAsync(async () => {
    // Foreign keys are checked at commit, so table order doesn't matter.
    await db.execAsync('PRAGMA defer_foreign_keys = ON');
    // Rows from the backup keep who made them; nobody is signed in while they load.
    await db.runAsync(`DELETE FROM app_session WHERE key = 'staff_id'`, []);
    for (const t of current) await db.runAsync(`DELETE FROM "${t}"`, []);
    for (const t of current) {
      const rows = backup.tables[t];
      if (!rows?.length) continue;
      const cols = await columns(db, t);
      const use = cols.filter((c) => Object.prototype.hasOwnProperty.call(rows[0], c));
      if (!use.length) continue;
      const sql = `INSERT INTO "${t}" (${use.map((c) => `"${c}"`).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`;
      for (const r of rows) await db.runAsync(sql, use.map((c) => (r[c] === undefined ? null : r[c])));
    }
  });
  notifyChange('products', 'categories', 'sales', 'stock', 'parties', 'payments', 'purchases', 'returns', 'orders', 'counts', 'expenses', 'shifts', 'staff');
  return backup.settings ?? null;
}
