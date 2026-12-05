import { roundQty, type Money } from './money';

export type CountLineLike = { counted: number | null; expected: number; costPrice: Money };

export type CountSummary = {
  /** Lines with a counted figure. */
  counted: number;
  /** Counted lines that match the record. */
  matched: number;
  short: number;
  over: number;
  /** Sum of (counted − expected), in base units. */
  varianceQty: number;
  /** Value of the difference at cost (negative = stock missing). */
  varianceValue: Money;
  shortValue: Money;
  overValue: Money;
};

export function lineVariance(l: CountLineLike): number | null {
  return l.counted == null ? null : roundQty(l.counted - l.expected);
}

export function countSummary(lines: CountLineLike[]): CountSummary {
  const s: CountSummary = { counted: 0, matched: 0, short: 0, over: 0, varianceQty: 0, varianceValue: 0, shortValue: 0, overValue: 0 };
  for (const l of lines) {
    const v = lineVariance(l);
    if (v == null) continue;
    s.counted += 1;
    const value = Math.round(v * l.costPrice);
    s.varianceQty = roundQty(s.varianceQty + v);
    s.varianceValue += value;
    if (v === 0) s.matched += 1;
    else if (v < 0) {
      s.short += 1;
      s.shortValue += value;
    } else {
      s.over += 1;
      s.overValue += value;
    }
  }
  return s;
}
