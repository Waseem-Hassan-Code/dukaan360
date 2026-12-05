import { addDays, dayKey, startOfDay } from './dates';
import { t } from '../i18n/core';

export type PeriodId = 'today' | 'yesterday' | 'week' | 'last7' | 'month' | 'lastMonth' | 'last30' | 'year' | 'custom';

export type Period = {
  id: PeriodId;
  /** Inclusive start (local midnight). */
  from: Date;
  /** Exclusive end (local midnight after the last day). */
  to: Date;
  label: string;
};

export const PERIOD_CHOICES: Array<{ id: Exclude<PeriodId, 'custom'>; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This week' },
  { id: 'last7', label: 'Last 7 days' },
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'last30', label: 'Last 30 days' },
  { id: 'year', label: 'This year' },
];

function fmtRange(from: Date, toExclusive: Date, locale?: string): string {
  const last = addDays(toExclusive, -1);
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
  try {
    const f = new Intl.DateTimeFormat(locale, opts);
    return dayKey(from) === dayKey(last) ? f.format(from) : t('{from} to {to}', { from: f.format(from), to: f.format(last) });
  } catch {
    return t('{from} to {to}', { from: dayKey(from), to: dayKey(last) });
  }
}

/**
 * Date range for a report period, in local time. Weeks start on Monday
 * (ISO 8601), which is the norm in most of the world.
 */
export function periodRange(id: PeriodId, now: Date = new Date(), custom?: { from: Date; to: Date }, locale?: string): Period {
  const today = startOfDay(now);
  let from = today;
  let to = addDays(today, 1);
  switch (id) {
    case 'yesterday':
      from = addDays(today, -1);
      to = today;
      break;
    case 'week': {
      const dow = (today.getDay() + 6) % 7; // Monday = 0
      from = addDays(today, -dow);
      break;
    }
    case 'last7':
      from = addDays(today, -6);
      break;
    case 'month':
      from = new Date(today.getFullYear(), today.getMonth(), 1);
      break;
    case 'lastMonth':
      from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      to = new Date(today.getFullYear(), today.getMonth(), 1);
      break;
    case 'last30':
      from = addDays(today, -29);
      break;
    case 'year':
      from = new Date(today.getFullYear(), 0, 1);
      break;
    case 'custom':
      if (custom) {
        from = startOfDay(custom.from);
        to = addDays(startOfDay(custom.to), 1);
        if (to <= from) to = addDays(from, 1);
      }
      break;
    default:
      break;
  }
  const choice = PERIOD_CHOICES.find((c) => c.id === id);
  return { id, from, to, label: id === 'custom' || !choice ? fmtRange(from, to, locale) : `${t(choice.label)} · ${fmtRange(from, to, locale)}` };
}

/** Number of calendar days in a period. */
export function periodDays(p: { from: Date; to: Date }): number {
  return Math.max(1, Math.round((p.to.getTime() - p.from.getTime()) / 86_400_000));
}

/** Local day key "YYYY-MM-DD" → Date at local midnight. */
export function dateFromKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
