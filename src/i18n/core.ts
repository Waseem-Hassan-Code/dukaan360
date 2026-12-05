import { UR } from './ur';

/**
 * Tiny gettext-style translator. The English text is the key, so a string
 * missing from a dictionary still shows (in English) instead of a key name,
 * and data that happens to match a key (a default expense category, a
 * payment method) can be passed through t() too.
 *
 *   t('Sale saved')
 *   t('{count} items in the cart', { count: 3 })
 *
 * The language is fixed for the life of the JS app (switching restarts it,
 * which also flips the layout to right-to-left), so plain module-level
 * calls like `const TABS = [{ label: t('Sales') }]` are safe.
 */
export type Language = 'en' | 'ur';
export type Params = Record<string, string | number | null | undefined>;

export const LANGUAGES: { code: Language; name: string; native: string; rtl: boolean }[] = [
  { code: 'en', name: 'English', native: 'English', rtl: false },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true },
];

const DICTS: Record<Language, Record<string, string> | null> = { en: null, ur: UR };

/** Reads the saved language straight from storage, before any screen loads. Node (tests) stays English. */
type BootPrefs = { language: Language; printLanguage: 'app' | Language };

function bootPrefs(): BootPrefs {
  const nav = (globalThis as { navigator?: { product?: string } }).navigator;
  if (nav?.product !== 'ReactNative') return { language: 'en', printLanguage: 'app' };
  try {
    // Relative require (not an import) so the Node test runner never loads expo modules.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const prefs = require('../state/prefs') as { readPrefs: () => BootPrefs };
    const p = prefs.readPrefs();
    return { language: p.language === 'ur' ? 'ur' : 'en', printLanguage: p.printLanguage ?? 'app' };
  } catch {
    return { language: 'en', printLanguage: 'app' };
  }
}

const boot = bootPrefs();
let current: Language = boot.language;
/** Receipts and documents: 'app' follows the app's language. */
let printPref: 'app' | Language = boot.printLanguage;

export function getLanguage(): Language {
  return current;
}

/** For tests and print jobs; the app itself changes language through prefs + restart. */
export function setLanguage(lang: Language): void {
  current = lang === 'ur' ? 'ur' : 'en';
}

export function isRTL(lang: Language = current): boolean {
  return lang === 'ur';
}

/** BCP 47 tag for HTML lang="" and number/date formatting hints. */
export function langTag(lang: Language = current): string {
  return lang === 'ur' ? 'ur-PK' : 'en';
}

// First-strong isolates keep an English name or a number inside Urdu text in
// its own direction ("بل INV-0042 محفوظ ہو گیا" instead of jumbled order).
const FSI = '⁨';
const PDI = '⁩';

export function t(key: string, params?: Params): string {
  const dict = DICTS[current];
  const raw = (dict && dict[key]) || key;
  if (!params) return raw;
  const rtl = isRTL();
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => {
    if (!(name in params)) return m;
    const v = params[name];
    const s = v == null ? '' : String(v);
    return rtl && s ? FSI + s + PDI : s;
  });
}

/**
 * Marks an English label that is translated later (where it is shown), so
 * the key list picks it up. Returns the text unchanged.
 */
export function tk<T extends string>(key: T): T {
  return key;
}

/** Singular/plural pick by count; both English forms are keys. `{count}` is filled in. */
export function tn(one: string, other: string, count: number, params?: Params): string {
  return t(count === 1 ? one : other, { count, ...params });
}

/** Runs fn with another language active (printing a receipt in English from an Urdu app, say). */
export function withLanguage<T>(lang: Language, fn: () => T): T {
  const prev = current;
  current = lang;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

/** Changes the printout language straight away (no restart needed). */
export function setPrintPreference(pref: 'app' | Language): void {
  printPref = pref === 'en' || pref === 'ur' ? pref : 'app';
}

/** The language receipts, invoices, statements and reports are printed in. */
export function printLanguage(): Language {
  return printPref === 'app' ? current : printPref;
}

/** Runs a printout builder in the printout language. */
export function inPrintLanguage<T>(fn: () => T): T {
  return withLanguage(printLanguage(), fn);
}

/** Every key the dictionaries know, for tests. */
export function dictionary(lang: Language): Record<string, string> {
  return DICTS[lang] ?? {};
}
