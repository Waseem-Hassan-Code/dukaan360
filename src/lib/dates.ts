import { t } from '../i18n/core';
/** Local midnight of the given date. */
export function startOfDay(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds());
}

/** Local calendar day key, e.g. "2026-12-03". */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export type RangeKey = 'today' | 'yesterday' | '7d' | '30d' | 'all';

/** [from, to) as ISO strings; null bounds are open. */
export function rangeBounds(key: RangeKey, now: Date = new Date()): { from: string | null; to: string | null } {
  const today = startOfDay(now);
  switch (key) {
    case 'today':
      return { from: today.toISOString(), to: null };
    case 'yesterday':
      return { from: addDays(today, -1).toISOString(), to: today.toISOString() };
    case '7d':
      return { from: addDays(today, -6).toISOString(), to: null };
    case '30d':
      return { from: addDays(today, -29).toISOString(), to: null };
    default:
      return { from: null, to: null };
  }
}

function safeFormat(d: Date, locale: string | undefined, opts: Intl.DateTimeFormatOptions, fallback: string): string {
  try {
    return new Intl.DateTimeFormat(locale, opts).format(d);
  } catch {
    return fallback;
  }
}

export function formatTime(iso: string, locale?: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return safeFormat(d, locale, { hour: 'numeric', minute: '2-digit' }, `${hh}:${mm}`);
}

export function formatDate(iso: string, locale?: string): string {
  const d = new Date(iso);
  return safeFormat(d, locale, { day: 'numeric', month: 'short', year: 'numeric' }, dayKey(d));
}

export function formatDateTime(iso: string, locale?: string): string {
  return `${formatDate(iso, locale)}, ${formatTime(iso, locale)}`;
}

/** "Today", "Yesterday" or a date, for list section headers. */
export function relativeDayLabel(key: string, locale?: string, now: Date = new Date()): string {
  if (key === dayKey(now)) return t('Today');
  if (key === dayKey(addDays(startOfDay(now), -1))) return t('Yesterday');
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return safeFormat(date, locale, { weekday: 'short', day: 'numeric', month: 'short' }, key);
}

/** Short weekday for chart labels. */
export function weekdayShort(d: Date, locale?: string): string {
  return safeFormat(d, locale, { weekday: 'short' }, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]);
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 5) return t('Working late');
  if (h < 12) return t('Good morning');
  if (h < 17) return t('Good afternoon');
  return t('Good evening');
}
