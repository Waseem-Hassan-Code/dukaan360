/**
 * Lists every English string the app translates, for the dictionaries:
 *   npx tsx scripts/i18n-keys.ts            -> missing Urdu keys
 *   npx tsx scripts/i18n-keys.ts --all      -> every key
 *   npx tsx scripts/i18n-keys.ts --unused   -> Urdu entries no code uses
 * It reads t('…') / tn('…', '…') calls plus the English label maps that
 * screens pass through t() at runtime (payment methods, roles, errors…).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { UR } from '../src/i18n/ur';

const ROOT = join(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** Reads a JS string literal starting at s[i] (a quote). Returns [value, endIndex]. */
function readString(s: string, i: number): [string, number] | null {
  const q = s[i];
  if (q !== "'" && q !== '"') return null;
  let out = '';
  let j = i + 1;
  while (j < s.length && s[j] !== q) {
    if (s[j] === '\\') {
      const n = s[j + 1];
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n;
      j += 2;
      continue;
    }
    if (s[j] === '\n') return null;
    out += s[j];
    j++;
  }
  return j < s.length ? [out, j + 1] : null;
}

/** String-literal arguments of calls named in `fns`, up to `count` leading args. */
function callStrings(src: string, fns: string[], count: number): string[] {
  const keys: string[] = [];
  const re = new RegExp(`(?<![\\w.$])(${fns.join('|')})\\(\\s*`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    for (let a = 0; a < count; a++) {
      const r = readString(src, i);
      if (!r) break;
      keys.push(r[0]);
      i = r[1];
      const comma = /^\s*,\s*/.exec(src.slice(i));
      if (!comma) break;
      i += comma[0].length;
    }
  }
  return keys;
}

/** String values inside `export const NAME … = { … };` or `[ … ];` (only for label maps). */
function mapStrings(src: string, name: string, onlyKeys?: string[]): string[] {
  const start = src.search(new RegExp(`const ${name}\\b[^=]*=`));
  if (start < 0) return [];
  const open = src.slice(start).search(/[{[]/) + start;
  let depth = 0;
  let end = open;
  for (; end < src.length; end++) {
    const c = src[end];
    if (c === "'" || c === '"') {
      const r = readString(src, end);
      if (r) end = r[1] - 1;
      continue;
    }
    if (c === '{' || c === '[') depth++;
    if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) break;
    }
  }
  const body = src.slice(open, end + 1);
  const out: string[] = [];
  // Values only: after "key:" (or after the named keys), never the keys themselves.
  const re = onlyKeys ? new RegExp(`(?:${onlyKeys.join('|')})\\s*:\\s*`, 'g') : /:\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const r = readString(body, m.index + m[0].length);
    if (r && /[A-Za-z]{2,}/.test(r[0])) out.push(r[0]);
  }
  return out;
}

export function collectKeys(): Set<string> {
  const keys = new Set<string>();
  const files = [...walk(join(ROOT, 'app')), ...walk(join(ROOT, 'src'))].filter((f) => !f.includes(join('src', 'i18n')));
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const k of callStrings(src, ['t', 'tr', 'tk', 'L', 'th', 'kpi'], 1)) keys.add(k);
    for (const k of callStrings(src, ['tn'], 2)) keys.add(k);
    // Messages thrown by the data layer reach the screen through t(e.message).
    for (const k of callStrings(src, ['Error'], 1)) if (!/must be used|outside \w+Provider|Chunk size/.test(k)) keys.add(k);
  }
  const lib = (p: string) => readFileSync(join(ROOT, p), 'utf8');
  const maps: Array<[string, string, string[]?]> = [
    ['src/lib/receiptHtml.ts', 'PAYMENT_LABELS'],
    ['src/lib/permissions.ts', 'ROLE_LABELS'],
    ['src/lib/permissions.ts', 'ROLE_HINTS'],
    ['src/lib/permissions.ts', 'PERMISSION_LABELS'],
    ['src/db/staff.ts', 'AUDIT_LABELS'],
    ['src/lib/business.ts', 'BUSINESS_TYPES', ['label', 'short', 'description']],
    ['src/lib/periods.ts', 'PERIOD_CHOICES', ['label']],
    ['src/lib/authErrors.ts', 'MESSAGES'],
  ];
  for (const [file, name, only] of maps) for (const k of mapStrings(lib(file), name, only)) keys.add(k);
  for (const k of ['Something went wrong. Try again.', 'At least 8 characters', 'Use letters and numbers', 'Enter a valid email', 'Tax', 'Tax ID', 'Thank you for shopping with us!']) keys.add(k);
  return keys;
}

if (require.main === module) {
  const keys = collectKeys();
  const mode = process.argv[2];
  if (mode === '--all') {
    for (const k of [...keys].sort()) console.log(JSON.stringify(k));
    console.error(`${keys.size} keys`);
  } else if (mode === '--unused') {
    for (const k of Object.keys(UR)) if (!keys.has(k)) console.log(JSON.stringify(k));
  } else {
    const missing = [...keys].filter((k) => !UR[k]).sort();
    for (const k of missing) console.log(JSON.stringify(k));
    console.error(`${missing.length} of ${keys.size} keys have no Urdu yet`);
  }
}
