import { dayKey } from './dates';
import { t } from '../i18n/core';

/** Expiry dates are calendar days, stored as "YYYY-MM-DD". */
export type ExpiryStatus = 'none' | 'expired' | 'today' | 'soon' | 'ok';

const DAY_MS = 86_400_000;

function parseDay(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  // Reject impossible dates such as 2026-02-31.
  if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
  return t;
}

export function isValidDay(key: string): boolean {
  return parseDay(key) != null;
}

/** Whole days from `today` to `expiry` (negative once expired). */
export function daysUntil(expiry: string, today: string = dayKey(new Date())): number | null {
  const a = parseDay(today);
  const b = parseDay(expiry);
  if (a == null || b == null) return null;
  return Math.round((b - a) / DAY_MS);
}

export function expiryStatus(expiry: string | null, alertDays: number, today: string = dayKey(new Date())): ExpiryStatus {
  if (!expiry) return 'none';
  const d = daysUntil(expiry, today);
  if (d == null) return 'none';
  if (d < 0) return 'expired';
  if (d === 0) return 'today';
  if (d <= alertDays) return 'soon';
  return 'ok';
}

/** "Expired 3 days ago", "Expires today", "12 days left". */
export function expiryText(expiry: string, today: string = dayKey(new Date())): string {
  const d = daysUntil(expiry, today);
  if (d == null) return expiry;
  if (d < -1) return t('Expired {count} days ago', { count: -d });
  if (d === -1) return t('Expired yesterday');
  if (d === 0) return t('Expires today');
  if (d === 1) return t('1 day left');
  return t('{count} days left', { count: d });
}

/**
 * Reads what people type or what is printed on packs: 2027-03-31, 31/03/2027,
 * 31-03-27, 03/2027 or 3/27 (month only = last day of that month).
 * Day-first, as on most packaging outside the US. Returns "YYYY-MM-DD" or null.
 */
export function parseExpiryInput(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const make = (y: number, m: number, d: number) => {
    const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isValidDay(key) ? key : null;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return make(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) return make(year(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const y = year(m[2]);
    const mo = Number(m[1]);
    if (mo < 1 || mo > 12) return null;
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return make(y, mo, last);
  }
  return null;
}

/** Day key `days` after `today`. */
export function dayPlus(today: string, days: number): string {
  const t = parseDay(today) ?? Date.now();
  const d = new Date(t + days * DAY_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Shows a "YYYY-MM-DD" day in the user's format (read as a local date, so it never shifts a day). */
export function formatDay(key: string, locale?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return key;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  } catch {
    return key;
  }
}

/** Short form for labels: "03/2027". */
export function monthYear(key: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(key);
  return m ? `${m[2]}/${m[1]}` : key;
}
