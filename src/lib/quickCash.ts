import { MONEY_SCALE, roundMoney, type Money } from './money';

/**
 * Suggested cash amounts for a total: the exact amount, then the next
 * round amounts a customer is likely to hand over (based on note sizes
 * 1-2-5 × 10ⁿ, which is how most currencies' notes are denominated).
 */
export function quickCashOptions(total: Money, decimals: number, max = 4): Money[] {
  const exact = roundMoney(total, decimals);
  if (exact <= 0) return [];
  const value = exact / MONEY_SCALE;
  const out: number[] = [];
  const magnitude = Math.floor(Math.log10(value));
  const steps: number[] = [5 * 10 ** (magnitude - 1)];
  for (let m = magnitude; m <= magnitude + 2; m++) {
    for (const n of [1, 2, 5]) steps.push(n * 10 ** m);
  }
  for (const step of steps) {
    if (step <= 0) continue;
    const next = Number((Math.ceil(value / step - 1e-9) * step).toFixed(3));
    if (next > value + 1e-9 && !out.some((o) => Math.abs(o - next) < 1e-9)) out.push(next);
  }
  out.sort((a, b) => a - b);
  // Drop amounts more than 10× the bill; keep it short.
  const picks = out.filter((v) => v <= value * 10).slice(0, max - 1);
  return [exact, ...picks.map((v) => Math.round(v * MONEY_SCALE))];
}
