import { fromMoney, roundMoney, type Money } from './money';

export type CsvValue = string | number | boolean | null | undefined;

/** One CSV field: quoted when it holds a comma, quote or line break; formulas neutralised for spreadsheets. */
export function csvField(v: CsvValue): string {
  if (v == null) return '';
  let s = typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  // Text starting with = + - @ can run as a formula in Excel/Sheets (CSV injection); numbers are left alone.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * A CSV file as text. Starts with a byte-order mark so Excel opens Urdu,
 * Arabic and other non-Latin text correctly, and uses CRLF line endings.
 */
export function toCsv(headers: string[], rows: CsvValue[][]): string {
  const lines = [headers.map(csvField).join(','), ...rows.map((r) => r.map(csvField).join(','))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Money as a plain number for spreadsheets ("1250.5"), never formatted with symbols or separators. */
export function csvMoney(units: Money | null | undefined, decimals: number): string {
  if (units == null) return '';
  return fromMoney(roundMoney(units, decimals)).toFixed(decimals);
}

/** "2026-12-05 14:30" in local time, sortable in spreadsheets. */
export function csvDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** File-name-safe: letters, digits, spaces, dot, dash and underscore only. */
export function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim() || 'export';
}
