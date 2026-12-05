import { barcodeKind, code128Modules, ean13Modules } from './barcode';
import { escapeHtml } from './receiptHtml';
import { formatMoney, type Money, type MoneyFormat } from './money';

/**
 * Label sheets. A4 sheets match common sticker paper sizes; roll labels are
 * for thermal label printers (one label per page, page = label size).
 * All sizes in millimetres.
 */
export type LabelLayout = {
  id: string;
  title: string;
  hint: string;
  kind: 'sheet' | 'roll';
  pageW: number;
  pageH: number;
  cols: number;
  rows: number;
  w: number;
  h: number;
  marginLeft: number;
  marginTop: number;
  gapX: number;
  gapY: number;
};

export const LABEL_LAYOUTS: LabelLayout[] = [
  { id: 'a4-3x8', title: 'A4 · 24 labels', hint: '70 × 37 mm', kind: 'sheet', pageW: 210, pageH: 297, cols: 3, rows: 8, w: 70, h: 37, marginLeft: 0, marginTop: 0.5, gapX: 0, gapY: 0 },
  { id: 'a4-3x7', title: 'A4 · 21 labels', hint: '63.5 × 38.1 mm', kind: 'sheet', pageW: 210, pageH: 297, cols: 3, rows: 7, w: 63.5, h: 38.1, marginLeft: 7.2, marginTop: 15.15, gapX: 2.5, gapY: 0 },
  { id: 'a4-4x10', title: 'A4 · 40 labels', hint: '52.5 × 29.7 mm', kind: 'sheet', pageW: 210, pageH: 297, cols: 4, rows: 10, w: 52.5, h: 29.7, marginLeft: 0, marginTop: 0, gapX: 0, gapY: 0 },
  { id: 'a4-5x13', title: 'A4 · 65 labels', hint: '38.1 × 21.2 mm', kind: 'sheet', pageW: 210, pageH: 297, cols: 5, rows: 13, w: 38.1, h: 21.2, marginLeft: 4.65, marginTop: 10.7, gapX: 2.5, gapY: 0 },
  { id: 'roll-50x30', title: 'Roll · 50 × 30 mm', hint: 'Label printer', kind: 'roll', pageW: 50, pageH: 30, cols: 1, rows: 1, w: 50, h: 30, marginLeft: 0, marginTop: 0, gapX: 0, gapY: 0 },
  { id: 'roll-40x25', title: 'Roll · 40 × 25 mm', hint: 'Label printer', kind: 'roll', pageW: 40, pageH: 25, cols: 1, rows: 1, w: 40, h: 25, marginLeft: 0, marginTop: 0, gapX: 0, gapY: 0 },
];

export function labelLayout(id: string): LabelLayout {
  return LABEL_LAYOUTS.find((l) => l.id === id) ?? LABEL_LAYOUTS[0];
}

export const perPage = (l: LabelLayout) => l.cols * l.rows;

export type LabelItem = {
  key: string;
  productId: number;
  packId: number | null;
  name: string;
  /** Pack / unit shown under the name, e.g. "Carton of 24". */
  unitText: string | null;
  code: string | null;
  price: Money | null;
  /** Small extra line, e.g. an expiry date. */
  extra: string | null;
  copies: number;
};

export type LabelOptions = {
  layoutId: string;
  /** Labels already used on the first sheet (start further down). */
  skip: number;
  showName: boolean;
  showPrice: boolean;
  businessName: string;
  money: MoneyFormat;
};

/** Modules for whichever symbology fits: EAN-13 when valid, Code 128 otherwise. */
export function barcodeModules(code: string): { modules: string; kind: 'ean13' | 'code128' } | null {
  if (barcodeKind(code) === 'ean13') {
    const m = ean13Modules(code);
    if (m) return { modules: '0'.repeat(11) + m + '0'.repeat(7), kind: 'ean13' };
  }
  const c = code128Modules(code);
  return c ? { modules: c, kind: 'code128' } : null;
}

/** An SVG drawing of the barcode that stretches to the box it is placed in. */
export function barcodeSvg(code: string): string {
  const b = barcodeModules(code);
  if (!b) return '';
  const rects: string[] = [];
  let i = 0;
  while (i < b.modules.length) {
    if (b.modules[i] === '1') {
      let j = i;
      while (j < b.modules.length && b.modules[j] === '1') j++;
      rects.push(`<rect x="${i}" y="0" width="${j - i}" height="10"/>`);
      i = j;
    } else i++;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b.modules.length} 10" preserveAspectRatio="none">${rects.join('')}</svg>`;
}

/** Expands copies and leading blanks into the sequence of label slots. */
export function labelSlots(items: LabelItem[], skip: number): Array<LabelItem | null> {
  const slots: Array<LabelItem | null> = Array.from({ length: Math.max(0, Math.floor(skip)) }, () => null);
  for (const it of items) for (let i = 0; i < Math.max(0, Math.floor(it.copies)); i++) slots.push(it);
  return slots;
}

export function labelCount(items: LabelItem[]): number {
  return items.reduce((a, it) => a + Math.max(0, Math.floor(it.copies)), 0);
}

export function sheetCount(items: LabelItem[], layoutId: string, skip: number): number {
  const l = labelLayout(layoutId);
  const n = labelCount(items);
  if (n === 0) return 0;
  return Math.ceil((n + (l.kind === 'sheet' ? Math.max(0, skip) : 0)) / perPage(l));
}

export function labelsHtml(items: LabelItem[], opts: LabelOptions): string {
  const l = labelLayout(opts.layoutId);
  const e = escapeHtml;
  const slots = labelSlots(items, l.kind === 'sheet' ? opts.skip : 0);
  const pages: Array<Array<LabelItem | null>> = [];
  for (let i = 0; i < slots.length; i += perPage(l)) pages.push(slots.slice(i, i + perPage(l)));

  // Scale text with the label height so the same design fits 21 mm and 38 mm labels.
  const k = l.h / 37;
  const fs = (pt: number) => `${(pt * k).toFixed(2)}mm`;

  const label = (it: LabelItem, idx: number) => {
    const col = idx % l.cols;
    const row = Math.floor(idx / l.cols);
    const x = l.marginLeft + col * (l.w + l.gapX);
    const y = l.marginTop + row * (l.h + l.gapY);
    const price = opts.showPrice && it.price != null ? formatMoney(it.price, opts.money) : '';
    const code = it.code ?? '';
    const bars = code ? barcodeSvg(code) : '';
    return `<div class="lb" style="left:${x}mm;top:${y}mm;width:${l.w}mm;height:${l.h}mm">
      ${opts.businessName ? `<div class="biz" style="font-size:${fs(2.3)}">${e(opts.businessName)}</div>` : ''}
      ${opts.showName ? `<div class="nm" style="font-size:${fs(3.1)}">${e(it.name)}${it.unitText ? ` <span class="un">${e(it.unitText)}</span>` : ''}</div>` : ''}
      ${bars ? `<div class="bc">${bars}</div><div class="cd" style="font-size:${fs(2.4)}">${e(code)}</div>` : '<div class="bc none"></div>'}
      <div class="ft">
        ${it.extra ? `<span class="ex" style="font-size:${fs(2.3)}">${e(it.extra)}</span>` : '<span></span>'}
        ${price ? `<span class="pr" style="font-size:${fs(4.6)}">${e(price)}</span>` : ''}
      </div>
    </div>`;
  };

  const body = pages
    .map(
      (p) =>
        `<section class="pg">${p
          .map((it, i) => (it ? label(it, i) : ''))
          .join('')}</section>`,
    )
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  @page { size: ${l.pageW}mm ${l.pageH}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, Roboto, 'Segoe UI', Arial, "Noto Naskh Arabic", Tahoma, sans-serif; color: #111; }
  .pg { position: relative; width: ${l.pageW}mm; height: ${l.pageH}mm; overflow: hidden; page-break-after: always; break-after: page; }
  .pg:last-child { page-break-after: auto; break-after: auto; }
  .lb { position: absolute; padding: ${(1.6 * (l.h / 37)).toFixed(2)}mm ${(2.4 * (l.w / 70)).toFixed(2)}mm; display: flex; flex-direction: column; overflow: hidden; }
  .biz { text-transform: uppercase; letter-spacing: .04em; color: #555; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nm { font-weight: 700; line-height: 1.15; max-height: 2.3em; overflow: hidden; unicode-bidi: plaintext; }
  .un { font-weight: 400; color: #444; }
  .bc { flex: 1; min-height: 0; margin-top: .6mm; }
  .bc svg { width: 100%; height: 100%; display: block; }
  .cd { text-align: center; letter-spacing: .08em; line-height: 1.1; }
  .ft { display: flex; justify-content: space-between; align-items: flex-end; gap: 1mm; }
  .ex { color: #333; }
  .pr { font-weight: 800; white-space: nowrap; }
</style></head><body>${body}</body></html>`;
}
