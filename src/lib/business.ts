import type { SaleKind } from './cart';
import { t } from '../i18n/core';

/**
 * What kind of business runs the app. It sets defaults (retail or wholesale
 * prices at the till, what customers are called), not hard limits: every
 * business can still sell both ways and buy and sell on credit.
 */
export type BusinessType = 'retail' | 'wholesale' | 'distributor';

export const BUSINESS_TYPES: Record<BusinessType, { label: string; short: string; description: string }> = {
  retail: {
    label: 'Shop or convenience store',
    short: 'Retail shop',
    description: 'You sell to walk-in customers, and keep credit accounts for regulars.',
  },
  wholesale: {
    label: 'Wholesale shop',
    short: 'Wholesaler',
    description: 'You sell in bulk to shopkeepers from your shop or godown, cash or on credit.',
  },
  distributor: {
    label: 'Distribution agency',
    short: 'Distributor',
    description: 'You supply shops on behalf of brands or companies, and collect payments over time.',
  },
};

export function defaultSaleKind(type: BusinessType | null | undefined): SaleKind {
  return type === 'wholesale' || type === 'distributor' ? 'wholesale' : 'retail';
}

/** What the business calls the people it sells to. */
export function customerWord(type: BusinessType | null | undefined, plural = false): string {
  if (type === 'distributor') return plural ? t('Shops') : t('Shop');
  return plural ? t('Customers') : t('Customer');
}

/** "Distributor · Nestlé, Sufi" */
export function businessTagline(type: BusinessType | null | undefined, brands: string): string {
  if (!type) return '';
  const b = brands.trim();
  return type === 'distributor' && b ? `${t(BUSINESS_TYPES.distributor.short)} · ${b}` : t(BUSINESS_TYPES[type].short);
}

/** Receipt line for distributors. */
export function brandsLine(type: BusinessType | null | undefined, brands: string): string {
  const b = brands.trim();
  return type === 'distributor' && b ? t('Distributor: {brands}', { brands: b }) : '';
}
