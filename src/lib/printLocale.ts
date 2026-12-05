import { isRTL, langTag, t } from '../i18n/core';
import { escapeHtml } from './html';

/**
 * Shared bits for printouts (receipts, A4 documents, statements, reports,
 * labels) so they read right in Urdu: the page direction, an Urdu-capable
 * font first, and numbers kept in their own direction inside Urdu text.
 * Call these inside inPrintLanguage(), so they follow the printout language.
 */
export function htmlAttrs(): string {
  return `lang="${langTag()}" dir="${isRTL() ? 'rtl' : 'ltr'}"`;
}

/** Font stack: Naskh for Urdu (clear at small sizes on Android and iOS), then the Latin stack. */
export function fontStack(latin = '-apple-system, Roboto, "Helvetica Neue", Arial, sans-serif'): string {
  return isRTL() ? `"Noto Naskh Arabic", "Noto Nastaliq Urdu", "Geeza Pro", Tahoma, ${latin}` : latin;
}

/** Keeps an amount or a code ("Rs 1,200", "INV-0042") whole inside right-to-left text. */
export function iso(html: string): string {
  return isRTL() && html ? `<bdi>${html}</bdi>` : html;
}

/** Urdu needs looser lines and no letter spacing (it breaks the joined letters). */
export function scriptCss(): string {
  return isRTL() ? 'body { line-height: 1.6; } * { letter-spacing: 0 !important; }' : '';
}

/** t() for HTML: the sentence is escaped, the params are inserted as ready-made HTML. */
export function th(key: string, params: Record<string, string>): string {
  const names = Object.keys(params);
  const marks: Record<string, string> = {};
  names.forEach((n, i) => (marks[n] = `\u0000${i}\u0000`));
  let out = escapeHtml(t(key, marks));
  names.forEach((n, i) => (out = out.split(`\u0000${i}\u0000`).join(params[n])));
  return out;
}

/** "Label: value" where both may be Latin (NTN: 1234567-8); kept whole so the colon stays put in Urdu. */
export function pair(labelHtml: string, valueHtml: string): string {
  const latin = !/[\u0600-\u06FF]/.test(labelHtml);
  return latin ? iso(`${labelHtml}: ${valueHtml}`) : `${labelHtml}: ${iso(valueHtml)}`;
}
