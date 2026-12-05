import Storage from 'expo-sqlite/kv-store';
import type { Language } from '@/i18n/core';

/**
 * Device-level display preferences: theme and language. They are read
 * synchronously when the app starts, before any screen or style is built, so
 * changing either one restarts the app (see restartApp). They stay on this
 * phone and are not part of backups.
 */
export type ThemeMode = 'system' | 'light' | 'dark';
export type { Language };
/** Language for receipts, invoices and reports: the app's own, or always one. */
export type PrintLanguage = 'app' | Language;

export type Prefs = {
  theme: ThemeMode;
  language: Language;
  printLanguage: PrintLanguage;
};

const KEY = 'dukaan360.prefs';

export const DEFAULT_PREFS: Prefs = { theme: 'system', language: 'en', printLanguage: 'app' };

let cache: Prefs | null = null;

export function readPrefs(): Prefs {
  if (cache) return cache;
  let out = DEFAULT_PREFS;
  try {
    const raw = Storage.getItemSync(KEY);
    if (raw) out = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    // Unreadable prefs fall back to the defaults.
  }
  if (out.theme !== 'light' && out.theme !== 'dark') out = { ...out, theme: 'system' };
  if (out.language !== 'ur') out = { ...out, language: 'en' };
  cache = out;
  return out;
}

/** Saves now; the running app keeps what it started with until it restarts. */
export function writePrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...readPrefs(), ...patch };
  try {
    Storage.setItemSync(KEY, JSON.stringify(next));
  } catch {
    // Keep the in-memory value; it applies after a restart if storage recovers.
  }
  cache = next;
  return next;
}
