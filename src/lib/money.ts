/**
 * Money is stored as integers in "mills": 1/1000 of the currency's main unit.
 * One fixed scale covers 0, 2 and 3 decimal currencies, so changing the
 * currency or the rounding setting never corrupts stored amounts.
 */
export const MONEY_SCALE = 1000;

/** Integer amount in mills. */
export type Money = number;

export function toMoney(value: number): Money {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * MONEY_SCALE);
}

export function fromMoney(units: Money): number {
  return units / MONEY_SCALE;
}

/** Rounds mills to the given number of decimals (0 to 3), half away from zero. */
export function roundMoney(units: Money, decimals: number): Money {
  const d = Math.max(0, Math.min(3, Math.trunc(decimals)));
  const step = 10 ** (3 - d);
  if (step === 1) return Math.round(units);
  const sign = units < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(units) / step) * step;
}

/** Multiplies a unit price by a quantity (quantities can be fractional, e.g. 1.25 kg). */
export function multiply(units: Money, qty: number, decimals: number): Money {
  return roundMoney(Math.round(units * qty), decimals);
}

/** Percentage of an amount; rate in basis points (1700 = 17%). */
export function percentOf(units: Money, basisPoints: number, decimals: number): Money {
  return roundMoney(Math.round((units * basisPoints) / 10000), decimals);
}

/**
 * Splits `total` across `weights` in proportion, so that the parts add up
 * exactly to `total` (largest remainder method, in steps of the currency unit).
 */
export function allocate(total: Money, weights: Money[], decimals: number): Money[] {
  const step = 10 ** (3 - Math.max(0, Math.min(3, decimals)));
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (weights.length === 0) return [];
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const steps = Math.round(total / step);
  const raw = weights.map((w) => (Math.max(0, w) / sum) * steps);
  const floors = raw.map((r) => Math.floor(r));
  let left = steps - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return floors.map((f) => f * step);
}

/** Parses user input such as "1,250.50" or "12.5" into mills. Returns null if invalid. */
export function parseMoney(input: string): Money | null {
  const cleaned = toWesternDigits(input).replace(/[\s,'’]/g, '').replace(/[^\d.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  if ((cleaned.match(/\./g) ?? []).length > 1) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return toMoney(n);
}

/** Parses a quantity (up to 3 decimals). */
export function parseQty(input: string): number | null {
  const cleaned = toWesternDigits(input).replace(/[\s,]/g, '');
  if (cleaned === '' || !/^-?\d*\.?\d*$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return roundQty(n);
}

export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Converts Arabic-Indic and Persian digits to 0-9. */
export function toWesternDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}

type CachedFormatter = { f: Intl.NumberFormat; symbol: boolean };
const formatterCache = new Map<string, CachedFormatter>();

function getFormatter(locale: string, currency: string, decimals: number, compact: boolean): CachedFormatter {
  const key = `${locale}|${currency}|${decimals}|${compact}`;
  const hit = formatterCache.get(key);
  if (hit) return hit;
  const digits = {
    minimumFractionDigits: compact ? 0 : decimals,
    maximumFractionDigits: compact ? 1 : decimals,
  };
  const attempts: Array<() => CachedFormatter> = [
    () => ({
      f: new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
        ...digits,
        ...(compact ? { notation: 'compact' as const } : {}),
      }),
      symbol: true,
    }),
    () => ({ f: new Intl.NumberFormat(locale, { style: 'currency', currency, ...digits }), symbol: true }),
    () => ({ f: new Intl.NumberFormat('en-US', digits), symbol: false }),
  ];
  for (const attempt of attempts) {
    try {
      const made = attempt();
      made.f.format(1); // some engines only throw on first use
      formatterCache.set(key, made);
      return made;
    } catch {
      // try the next, simpler formatter
    }
  }
  const plain = { f: new Intl.NumberFormat(), symbol: false };
  formatterCache.set(key, plain);
  return plain;
}

export type MoneyFormat = { currency: string; decimals: number; locale?: string };

export function formatMoney(units: Money, fmt: MoneyFormat, opts: { compact?: boolean } = {}): string {
  const locale = fmt.locale ?? 'en-US';
  const value = fromMoney(roundMoney(units, fmt.decimals));
  const { f, symbol } = getFormatter(locale, fmt.currency, fmt.decimals, !!opts.compact && Math.abs(value) >= 10000);
  const out = f.format(value);
  return symbol ? out : `${fmt.currency} ${out}`;
}

/** Plain number for input fields, e.g. 1250.5 → "1250.5". */
export function moneyToInput(units: Money | null | undefined, decimals: number): string {
  if (units == null) return '';
  const v = fromMoney(roundMoney(units, decimals));
  return String(Number(v.toFixed(decimals)));
}

export function formatQty(qty: number): string {
  return String(roundQty(qty));
}

export function formatPercent(basisPoints: number): string {
  const v = basisPoints / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}
