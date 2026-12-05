import { BACKUP_FORMAT, type Backup } from '../db/backup';
import { checksum, splitByBytes, utf8Length, CHUNK_BYTES } from '../lib/chunks';

/** One backup kept in the cloud. Only complete uploads are ever listed. */
export type CloudBackupMeta = {
  id: string;
  createdAt: string;
  bytes: number;
  chunks: number;
  checksum: string;
  format: number;
  schemaVersion: number;
  appVersion: string | null;
  businessName: string | null;
  deviceName: string | null;
  counts: Record<string, number>;
};

/**
 * Where backups live. The Firestore version is in cloud/firebase.ts; tests use
 * an in-memory one. Paths are per user, so one account never sees another's.
 */
export interface CloudBackupStore {
  putChunk(uid: string, backupId: string, index: number, data: string): Promise<void>;
  /** Written last: a backup only becomes visible once all its chunks are uploaded. */
  putMeta(uid: string, meta: CloudBackupMeta): Promise<void>;
  /** Complete backups, any order. */
  listMeta(uid: string): Promise<CloudBackupMeta[]>;
  getChunk(uid: string, backupId: string, index: number): Promise<string | null>;
  deleteBackup(uid: string, backupId: string, chunks: number): Promise<void>;
}

export const KEEP_BACKUPS = 5;

export function newBackupId(now: Date = new Date()): string {
  return `${now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function listCloudBackups(store: CloudBackupStore, uid: string): Promise<CloudBackupMeta[]> {
  const all = await store.listMeta(uid);
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Uploads a backup in chunks, then its description, then removes the oldest
 * so only `keep` remain. If the upload stops halfway nothing is listed and
 * the older backups are untouched.
 */
export async function uploadCloudBackup(
  store: CloudBackupStore,
  uid: string,
  backup: Backup,
  opts: { deviceName?: string | null; keep?: number; now?: Date; chunkBytes?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<CloudBackupMeta> {
  const text = JSON.stringify(backup);
  const parts = splitByBytes(text, opts.chunkBytes ?? CHUNK_BYTES);
  const id = newBackupId(opts.now);
  for (let i = 0; i < parts.length; i++) {
    await store.putChunk(uid, id, i, parts[i]);
    opts.onProgress?.(i + 1, parts.length);
  }
  const biz = (backup.settings as { businessName?: string } | null)?.businessName ?? null;
  const meta: CloudBackupMeta = {
    id,
    createdAt: (opts.now ?? new Date()).toISOString(),
    bytes: utf8Length(text),
    chunks: parts.length,
    checksum: checksum(text),
    format: backup.format ?? BACKUP_FORMAT,
    schemaVersion: backup.schemaVersion,
    appVersion: backup.appVersion ?? null,
    businessName: biz || null,
    deviceName: opts.deviceName ?? null,
    counts: backup.counts ?? {},
  };
  await store.putMeta(uid, meta);
  const keep = Math.max(1, opts.keep ?? KEEP_BACKUPS);
  const all = await listCloudBackups(store, uid);
  for (const old of all.slice(keep)) await store.deleteBackup(uid, old.id, old.chunks);
  return meta;
}

/** Downloads and checks a backup; throws if a piece is missing or damaged. Returns the backup file's text. */
export async function downloadCloudBackup(
  store: CloudBackupStore,
  uid: string,
  meta: CloudBackupMeta,
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  const parts: string[] = [];
  for (let i = 0; i < meta.chunks; i++) {
    const p = await store.getChunk(uid, meta.id, i);
    if (p == null) throw new Error('Part of this backup is missing in the cloud. Choose another backup.');
    parts.push(p);
    onProgress?.(i + 1, meta.chunks);
  }
  const text = parts.join('');
  if (checksum(text) !== meta.checksum || utf8Length(text) !== meta.bytes) {
    throw new Error('This cloud backup is damaged. Choose another backup.');
  }
  return text;
}

export async function deleteAllCloudBackups(store: CloudBackupStore, uid: string): Promise<number> {
  const all = await store.listMeta(uid);
  for (const b of all) await store.deleteBackup(uid, b.id, b.chunks);
  return all.length;
}

/** An in-memory store, for tests and previews. */
export function memoryStore(): CloudBackupStore & { chunkCount(): number } {
  const chunks = new Map<string, string>();
  const metas = new Map<string, CloudBackupMeta>();
  const key = (...p: Array<string | number>) => p.join('/');
  return {
    async putChunk(uid, id, i, data) {
      chunks.set(key(uid, id, i), data);
    },
    async putMeta(uid, meta) {
      metas.set(key(uid, meta.id), meta);
    },
    async listMeta(uid) {
      return [...metas.entries()].filter(([k]) => k.startsWith(`${uid}/`)).map(([, m]) => m);
    },
    async getChunk(uid, id, i) {
      return chunks.get(key(uid, id, i)) ?? null;
    },
    async deleteBackup(uid, id, n) {
      for (let i = 0; i < n; i++) chunks.delete(key(uid, id, i));
      metas.delete(key(uid, id));
    },
    chunkCount: () => chunks.size,
  };
}
