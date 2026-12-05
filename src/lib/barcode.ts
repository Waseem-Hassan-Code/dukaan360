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

// Code 128: bar/space widths for symbols 0–106 (106 = stop, followed by a final 2-module bar).
const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

/**
 * Code 128 modules ("1" = bar) for any printable ASCII text. All-digit codes
 * of even length use code set C (two digits per symbol, much shorter);
 * everything else uses set B. Includes quiet zones of 10 modules each side.
 */
export function code128Modules(text: string): string | null {
  if (!text || !/^[\x20-\x7E]+$/.test(text)) return null;
  const symbols: number[] = [];
  if (/^\d+$/.test(text) && text.length % 2 === 0 && text.length >= 4) {
    symbols.push(105); // Start C
    for (let i = 0; i < text.length; i += 2) symbols.push(Number(text.slice(i, i + 2)));
  } else {
    symbols.push(104); // Start B
    for (const ch of text) symbols.push(ch.charCodeAt(0) - 32);
  }
  let check = symbols[0];
  for (let i = 1; i < symbols.length; i++) check += symbols[i] * i;
  symbols.push(check % 103, 106);
  let out = '0'.repeat(10);
  for (const s of symbols) {
    const widths = C128[s];
    for (let i = 0; i < widths.length; i++) out += (i % 2 === 0 ? '1' : '0').repeat(Number(widths[i]));
  }
  return out + '0'.repeat(10);
}
