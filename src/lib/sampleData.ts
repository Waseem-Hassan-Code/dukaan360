import { internalEan13 } from './barcode';
import { toMoney, type Money } from './money';

/**
 * Demo catalogue for trying the app. Prices are written in US-dollar terms
 * and scaled to the shop's currency by a rough magnitude, then rounded to
 * friendly numbers. Barcodes use the in-store range (200…), never real ones.
 */
const MAGNITUDE: Record<string, number> = {
  PKR: 280, INR: 85, BDT: 120, NPR: 135, LKR: 300, AFN: 70, IRR: 42000, IQD: 1300,
  NGN: 1500, KES: 130, UGX: 3700, TZS: 2600, GHS: 15, ETB: 120, ZAR: 18, EGP: 50, MAD: 10, DZD: 135, TND: 3,
  IDR: 16000, VND: 25000, PHP: 58, THB: 35, MYR: 4.5, KHR: 4000, MMK: 2100, LAK: 21000,
  JPY: 150, KRW: 1350, CNY: 7, HKD: 8, TWD: 32,
  TRY: 35, RUB: 90, UAH: 41, KZT: 480, UZS: 12500, AZN: 1.7,
  AED: 3.7, SAR: 3.75, QAR: 3.6, OMR: 0.4, KWD: 0.3, BHD: 0.4, JOD: 0.7,
  EUR: 0.95, GBP: 0.8, CHF: 0.9, SEK: 10.5, NOK: 11, DKK: 7, PLN: 4, CZK: 23, HUF: 380, RON: 4.7,
  CAD: 1.4, AUD: 1.5, NZD: 1.7, MXN: 18, BRL: 5.5, ARS: 1000, CLP: 950, COP: 4100, PEN: 3.8,
};

function friendly(value: number): number {
  if (value >= 1000) return Math.round(value / 50) * 50;
  if (value >= 100) return Math.round(value / 5) * 5;
  if (value >= 10) return Math.round(value);
  return Math.max(0.05, Math.round(value * 20) / 20);
}

export type SampleProduct = {
  name: string;
  category: string;
  unit: string;
  cost: Money;
  retail: Money;
  wholesale: Money;
  wholesaleMinQty: number;
  stock: number;
  reorder: number;
  barcode: string;
};

const BASE: Array<[name: string, category: string, unit: string, usd: number, stock: number, reorder: number, wsMin: number]> = [
  ['Mineral Water 1.5 L', 'Beverages', 'pc', 0.6, 96, 24, 12],
  ['Cola 330 ml Can', 'Beverages', 'pc', 0.8, 72, 24, 24],
  ['Orange Juice 1 L', 'Beverages', 'pc', 2.2, 18, 6, 12],
  ['Green Tea 25 bags', 'Beverages', 'pack', 2.5, 30, 8, 10],
  ['Salted Chips 150 g', 'Snacks', 'pack', 1.5, 40, 10, 20],
  ['Chocolate Bar 50 g', 'Snacks', 'pc', 1.0, 4, 12, 24],
  ['Butter Cookies 200 g', 'Snacks', 'pack', 2.0, 25, 8, 12],
  ['Fresh Milk 1 L', 'Dairy', 'pc', 1.3, 20, 10, 12],
  ['Plain Yogurt 500 g', 'Dairy', 'pc', 1.4, 0, 6, 12],
  ['Cheddar Cheese', 'Dairy', 'kg', 9.5, 6.5, 2, 5],
  ['Basmati Rice', 'Groceries', 'kg', 2.4, 120, 25, 25],
  ['White Sugar', 'Groceries', 'kg', 1.1, 80, 20, 50],
  ['Sunflower Oil 1 L', 'Groceries', 'pc', 2.6, 35, 10, 12],
  ['Dish Soap 750 ml', 'Household', 'pc', 2.1, 22, 6, 12],
  ['Laundry Powder 1 kg', 'Household', 'pack', 3.8, 14, 5, 10],
  ['Toothpaste 100 ml', 'Personal care', 'pc', 1.9, 28, 8, 12],
  ['Shampoo 400 ml', 'Personal care', 'pc', 4.5, 9, 4, 6],
  ['A4 Notebook', 'Stationery', 'pc', 1.6, 50, 10, 20],
  ['Ballpoint Pens (10)', 'Stationery', 'pack', 2.3, 3, 5, 10],
];

export const SAMPLE_CATEGORIES = ['Beverages', 'Snacks', 'Dairy', 'Groceries', 'Household', 'Personal care', 'Stationery'];

export function sampleProducts(currency: string, startSequence = 1): SampleProduct[] {
  const k = MAGNITUDE[currency] ?? 1;
  return BASE.map(([name, category, unit, usd, stock, reorder, wsMin], i) => {
    const retail = friendly(usd * k);
    const wholesale = friendly(usd * k * 0.88);
    const cost = friendly(usd * k * 0.72);
    return {
      name,
      category,
      unit,
      cost: toMoney(cost),
      retail: toMoney(retail),
      wholesale: toMoney(Math.min(wholesale, retail)),
      wholesaleMinQty: wsMin,
      stock,
      reorder,
      barcode: internalEan13(startSequence + i),
    };
  });
}
