import { utf8Bytes } from './sha256';

/** Firestore allows 1 MiB per document; keep each chunk well under it, field overhead included. */
export const CHUNK_BYTES = 700_000;

export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * Splits text into pieces of at most `maxBytes` UTF-8 bytes each, never
 * cutting a character (or a surrogate pair) in half. Joining them gives the
 * original text back.
 */
export function splitByBytes(text: string, maxBytes: number = CHUNK_BYTES): string[] {
  if (maxBytes < 4) throw new Error('Chunk size too small');
  const out: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < text.length;
    const size = c < 0x80 ? 1 : c < 0x800 ? 2 : pair ? 4 : 3;
    if (bytes + size > maxBytes) {
      out.push(text.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += size;
    if (pair) i++;
  }
  if (start < text.length || out.length === 0) out.push(text.slice(start));
  return out;
}

/** Short checksum so a downloaded backup can be checked before anything is replaced. */
export function checksum(text: string): string {
  // FNV-1a over UTF-8 bytes, 32-bit: fast and enough to catch a missing or damaged chunk.
  let h = 0x811c9dc5;
  for (const b of utf8Bytes(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
