/**
 * Backups are gzip-compressed before upload (fflate): a shop database shrinks
 * to about a quarter, which matters on mobile data. If fflate isn't installed
 * the backup is uploaded as it is and still restores fine.
 */
type Fflate = { gzipSync(d: Uint8Array, o?: { level?: number }): Uint8Array; gunzipSync(d: Uint8Array): Uint8Array };

let lib: Fflate | null | undefined;
function fflate(): Fflate | null {
  if (lib !== undefined) return lib;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = require('fflate') as Fflate;
  } catch {
    lib = null;
  }
  return lib;
}

export function canCompress(): boolean {
  return !!fflate();
}

export function gzip(data: Uint8Array): Uint8Array {
  const f = fflate();
  return f ? f.gzipSync(data, { level: 6 }) : data;
}

export function gunzip(data: Uint8Array): Uint8Array {
  if (!isGzip(data)) return data;
  const f = fflate();
  if (!f) throw new Error('This backup is compressed and this version of the app can’t open it. Update the app.');
  return f.gunzipSync(data);
}

export function isGzip(data: Uint8Array): boolean {
  return data.length > 2 && data[0] === 0x1f && data[1] === 0x8b;
}

/** SQLite files start with this 16-byte header. */
export function isSqlite(data: Uint8Array): boolean {
  const head = 'SQLite format 3\u0000';
  if (data.length < head.length) return false;
  for (let i = 0; i < head.length; i++) if (data[i] !== head.charCodeAt(i)) return false;
  return true;
}
