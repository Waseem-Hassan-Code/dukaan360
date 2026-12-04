/** GS1 check digit for the given digits (without the check digit). */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  // Weights 3,1,3,1… from the rightmost digit of the body.
  for (let i = 0; i < body.length; i++) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

export type BarcodeKind = 'ean13' | 'ean8' | 'upca' | 'other';

export function isGs1Valid(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (![8, 12, 13, 14].includes(code.length)) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

export function barcodeKind(code: string): BarcodeKind {
  if (/^\d{13}$/.test(code) && isGs1Valid(code)) return 'ean13';
  if (/^\d{12}$/.test(code) && isGs1Valid(code)) return 'upca';
  if (/^\d{8}$/.test(code) && isGs1Valid(code)) return 'ean8';
  return 'other';
}

/** Trims scanner noise (whitespace, control characters, AIM prefixes like "]E0"). */
export function cleanScan(raw: string): string {
  let s = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (/^\][A-Za-z]\d/.test(s)) s = s.slice(3);
  return s;
}

/**
 * Codes that may refer to the same product: a UPC-A is also an EAN-13 with a
 * leading zero, and some scanners report it either way.
 */
export function barcodeVariants(code: string): string[] {
  const c = cleanScan(code);
  const out = new Set([c]);
  if (/^\d{12}$/.test(c)) out.add(`0${c}`);
  if (/^0\d{12}$/.test(c)) out.add(c.slice(1));
  return [...out];
}

/**
 * In-store EAN-13 codes. The GS1 prefix range 200–299 is reserved for
 * restricted (in-store) use, so these never collide with manufacturer codes.
 */
export const INTERNAL_PREFIX = '200';

export function internalEan13(sequence: number): string {
  const body = INTERNAL_PREFIX + String(Math.max(0, Math.trunc(sequence)) % 1e9).padStart(9, '0');
  return body + gs1CheckDigit(body);
}

export function internalSequence(code: string): number | null {
  if (!/^\d{13}$/.test(code) || !code.startsWith(INTERNAL_PREFIX)) return null;
  return Number(code.slice(3, 12));
}

// EAN-13 encoding tables.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** 95 modules ("1" = bar) for a valid EAN-13, or null. */
export function ean13Modules(code: string): string | null {
  if (barcodeKind(code) !== 'ean13') return null;
  const d = code.split('').map(Number);
  const parity = PARITY[d[0]];
  let out = '101';
  for (let i = 1; i <= 6; i++) out += (parity[i - 1] === 'L' ? L : G)[d[i]];
  out += '01010';
  for (let i = 7; i <= 12; i++) out += R[d[i]];
  out += '101';
  return out;
}

/** Runs of bars: [startModule, width] pairs, for drawing. */
export function barRuns(modules: string): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let i = 0;
  while (i < modules.length) {
    if (modules[i] === '1') {
      let j = i;
      while (j < modules.length && modules[j] === '1') j++;
      runs.push([i, j - i]);
      i = j;
    } else i++;
  }
  return runs;
}
