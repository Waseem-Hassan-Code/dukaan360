/**
 * Backups in the shopkeeper's own Google Drive, in the app's hidden folder
 * (appDataFolder). Only Dukaan360 can see these files; they use the
 * shopkeeper's Drive space, and Google removes them if the shopkeeper
 * disconnects the app from their Google account.
 *
 * Every call takes its network and file access as `deps`, so the logic is
 * tested without a phone (see lib/__tests__/drive.test.ts).
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const APP = 'dukaan360';
/** How many finished backups to keep. Older ones are removed after a new one is safely stored. */
export const KEEP_BACKUPS = 3;
/** A backup that never finished uploading is removed after this long. */
const STALE_MS = 6 * 3_600_000;

export type HttpResponse = { status: number; text(): Promise<string> };
export type DriveDeps = {
  /** A Google access token; `fresh` asks for a new one (after a 401). */
  getToken: (fresh: boolean) => Promise<string>;
  request: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<HttpResponse>;
  /** Sends a local file as the request body. */
  uploadFile: (url: string, fileUri: string, headers: Record<string, string>, onProgress?: (fraction: number) => void) => Promise<{ status: number; body: string }>;
  /** Saves the response body to a local file; returns the HTTP status. */
  downloadFile: (url: string, fileUri: string, headers: Record<string, string>, onProgress?: (fraction: number) => void) => Promise<number>;
  /** MD5 of a local file, as lowercase hex. */
  md5: (fileUri: string) => Promise<string>;
};

export type DriveBackup = {
  id: string;
  name: string;
  createdAt: string;
  /** Size in Drive (compressed). */
  bytes: number;
  /** Size of the database before compression. */
  rawBytes: number;
  complete: boolean;
  schemaVersion: number;
  appVersion: string | null;
  device: string | null;
  businessName: string | null;
  counts: { products: number; sales: number; parties: number };
  md5: string | null;
};

export type NewBackupInfo = {
  createdAt: string;
  schemaVersion: number;
  appVersion: string | null;
  device: string | null;
  businessName: string | null;
  rawBytes: number;
  counts: Record<string, number>;
};

export class DriveError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null,
  ) {
    super(message);
    this.name = 'DriveError';
  }
}

/** Google allows 124 bytes for each property's key and value together. */
export function fitBytes(s: string, max: number): string {
  let out = '';
  let used = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const n = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out;
}

export function backupFileName(createdAt: string): string {
  return `dukaan360-${createdAt.replace(/[:.]/g, '-')}.db.gz`;
}

async function failure(res: { status: number; body: string }): Promise<DriveError> {
  let reason: string | null = null;
  let message = `Google Drive error ${res.status}`;
  try {
    const j = JSON.parse(res.body) as { error?: { message?: string; errors?: { reason?: string }[]; status?: string } };
    reason = j.error?.errors?.[0]?.reason ?? j.error?.status ?? null;
    if (j.error?.message) message = j.error.message;
  } catch {
    // Not JSON.
  }
  return new DriveError(message, res.status, reason);
}

/** Runs a call with a token; on 401 gets a fresh token and tries once more. */
async function authed<T extends { status: number }>(deps: DriveDeps, call: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  const h = (token: string) => ({ Authorization: `Bearer ${token}` });
  let res = await call(h(await deps.getToken(false)));
  if (res.status === 401) res = await call(h(await deps.getToken(true)));
  return res;
}

async function json<T>(deps: DriveDeps, method: string, url: string, body?: unknown): Promise<T> {
  const res = await authed(deps, async (headers) => {
    const r = await deps.request(url, {
      method,
      headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json; charset=UTF-8' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.text() };
  });
  if (res.status < 200 || res.status >= 300) throw await failure(res);
  return (res.body ? JSON.parse(res.body) : {}) as T;
}

type RawFile = { id: string; name: string; size?: string; createdTime?: string; md5Checksum?: string; appProperties?: Record<string, string> };

function toBackup(f: RawFile): DriveBackup {
  const p = f.appProperties ?? {};
  const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    id: f.id,
    name: f.name,
    // Google's own clock, so a phone with the wrong date can't confuse the order.
    createdAt: f.createdTime || p.created || '',
    bytes: num(f.size),
    rawBytes: num(p.raw),
    complete: p.complete === '1',
    schemaVersion: num(p.schema),
    appVersion: p.version || null,
    device: p.device || null,
    businessName: p.business || null,
    counts: { products: num(p.n_products), sales: num(p.n_sales), parties: num(p.n_parties) },
    md5: f.md5Checksum ?? null,
  };
}

/** All Dukaan360 backups in this Drive, newest first (unfinished ones included). */
export async function listAll(deps: DriveDeps): Promise<DriveBackup[]> {
  const out: DriveBackup[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      spaces: 'appDataFolder',
      q: `appProperties has { key='app' and value='${APP}' } and trashed = false`,
      fields: 'nextPageToken, files(id, name, size, createdTime, md5Checksum, appProperties)',
      orderBy: 'createdTime desc',
      pageSize: '100',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await json<{ files?: RawFile[]; nextPageToken?: string }>(deps, 'GET', `${API}/files?${params.toString()}`);
    out.push(...(page.files ?? []).map(toBackup));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

/** Finished backups, newest first. These are the ones that can be restored. */
export async function listBackups(deps: DriveDeps): Promise<DriveBackup[]> {
  return (await listAll(deps)).filter((b) => b.complete);
}

export async function removeBackup(deps: DriveDeps, id: string): Promise<void> {
  try {
    await json(deps, 'DELETE', `${API}/files/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof DriveError && e.status === 404) return; // Already gone.
    throw e;
  }
}

/**
 * Removes finished backups beyond the newest `keep`, and unfinished uploads
 * older than a few hours. Returns how many were removed.
 */
export async function prune(deps: DriveDeps, keep = KEEP_BACKUPS, now = Date.now(), except?: string): Promise<number> {
  const all = await listAll(deps);
  const done = all.filter((b) => b.complete);
  const extra = done.slice(keep).filter((b) => b.id !== except);
  const stale = all.filter((b) => !b.complete && b.id !== except && now - (Date.parse(b.createdAt) || 0) > STALE_MS);
  let removed = 0;
  for (const b of [...extra, ...stale]) {
    await removeBackup(deps, b.id);
    removed++;
  }
  return removed;
}

/**
 * Uploads a compressed backup file and marks it finished once Google
 * confirms it arrived intact. Older backups are pruned only after that.
 */
export async function uploadBackup(
  deps: DriveDeps,
  fileUri: string,
  info: NewBackupInfo,
  opts: { keep?: number; onProgress?: (fraction: number) => void } = {},
): Promise<DriveBackup> {
  const keep = opts.keep ?? KEEP_BACKUPS;
  const props: Record<string, string> = {
    app: APP,
    complete: '0',
    created: info.createdAt,
    schema: String(info.schemaVersion),
    raw: String(info.rawBytes),
    n_products: String(info.counts.products ?? 0),
    n_sales: String(info.counts.sales ?? 0),
    n_parties: String(info.counts.parties ?? 0),
  };
  if (info.appVersion) props.version = fitBytes(info.appVersion, 100);
  if (info.device) props.device = fitBytes(info.device, 100);
  if (info.businessName) props.business = fitBytes(info.businessName, 110);

  const created = await json<RawFile>(deps, 'POST', `${API}/files?fields=id,name,createdTime`, {
    name: backupFileName(info.createdAt),
    parents: ['appDataFolder'],
    mimeType: 'application/gzip',
    appProperties: props,
  });
  try {
    const up = await authed(deps, (headers) =>
      deps.uploadFile(
        `${UPLOAD}/files/${encodeURIComponent(created.id)}?uploadType=media&fields=id,size,md5Checksum`,
        fileUri,
        { ...headers, 'Content-Type': 'application/gzip' },
        opts.onProgress,
      ),
    );
    if (up.status < 200 || up.status >= 300) throw await failure(up);
    const sent = JSON.parse(up.body || '{}') as RawFile;
    const local = (await deps.md5(fileUri)).toLowerCase();
    if (sent.md5Checksum && sent.md5Checksum.toLowerCase() !== local) {
      throw new DriveError('The backup was damaged on the way to Google Drive. Try again.', 0, 'checksum');
    }
    const done = await json<RawFile>(
      deps,
      'PATCH',
      `${API}/files/${encodeURIComponent(created.id)}?fields=id,name,size,createdTime,md5Checksum,appProperties`,
      { appProperties: { complete: '1' } },
    );
    try {
      await prune(deps, keep, Date.now(), created.id);
    } catch {
      // The new backup is safe; old ones are tidied up next time.
    }
    return toBackup(done);
  } catch (e) {
    await removeBackup(deps, created.id).catch(() => undefined);
    throw e;
  }
}

/** Downloads a backup to a local file and checks it arrived intact. */
export async function downloadBackup(deps: DriveDeps, backup: DriveBackup, fileUri: string, onProgress?: (fraction: number) => void): Promise<void> {
  const url = `${API}/files/${encodeURIComponent(backup.id)}?alt=media`;
  const res = await authed(deps, async (headers) => ({ status: await deps.downloadFile(url, fileUri, headers, onProgress) }));
  if (res.status === 404) throw new DriveError('This backup is no longer in Google Drive.', 404, 'notFound');
  if (res.status < 200 || res.status >= 300) throw new DriveError(`Google Drive error ${res.status}`, res.status, null);
  if (backup.md5) {
    const got = (await deps.md5(fileUri)).toLowerCase();
    if (got !== backup.md5.toLowerCase()) throw new DriveError('The backup was damaged while downloading. Try again.', 0, 'checksum');
  }
}

/** Removes every Dukaan360 backup from this Drive. Returns how many. */
export async function removeAll(deps: DriveDeps): Promise<number> {
  const all = await listAll(deps);
  for (const b of all) await removeBackup(deps, b.id);
  return all.length;
}

/** Free space in the shopkeeper's Drive, in bytes (null when unlimited or unknown). */
export async function driveSpace(deps: DriveDeps): Promise<{ used: number; limit: number | null }> {
  const r = await json<{ storageQuota?: { limit?: string; usage?: string } }>(deps, 'GET', `${API}/about?fields=storageQuota`);
  const limit = r.storageQuota?.limit ? Number(r.storageQuota.limit) : null;
  return { used: Number(r.storageQuota?.usage ?? 0), limit };
}
