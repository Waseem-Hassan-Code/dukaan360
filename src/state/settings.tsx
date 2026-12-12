import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { getLocales } from 'expo-localization';
import { currencyInfo } from '@/lib/currencies';
import type { PricingSettings, TaxMode } from '@/lib/cart';
import type { MoneyFormat } from '@/lib/money';
import type { ReceiptBusiness } from '@/lib/receiptHtml';
import { brandsLine, type BusinessType } from '@/lib/business';
import type { DocumentExtras } from '@/lib/documentHtml';
import { configureFeedback } from './feedback';
import type { BackupFrequency } from '@/lib/backupSchedule';

export type Settings = {
  onboarded: boolean;
  /** null until the owner has chosen (older installs are asked once on Home). */
  businessType: BusinessType | null;
  /** Companies a distributor supplies for, e.g. "Nestlé, Sufi". */
  brands: string;
  businessName: string;
  address: string;
  phone: string;
  taxIdLabel: string;
  taxId: string;

  currency: string;
  /** Decimals shown and charged (0–3). Defaults to the currency's ISO digits. */
  decimals: number;

  taxEnabled: boolean;
  taxLabel: string;
  /** Basis points: 1700 = 17%. */
  taxRate: number;
  taxMode: TaxMode;

  receiptFooter: string;
  invoicePrefix: string;
  purchasePrefix: string;
  orderPrefix: string;
  quotePrefix: string;
  returnPrefix: string;
  /** Printed at the bottom of A4 invoices, quotations and orders. */
  invoiceTerms: string;
  /** Bank / wallet details for customers to pay into. */
  bankDetails: string;
  quoteValidDays: number;

  /** Warn about batches expiring within this many days. */
  expiryAlertDays: number;
  countPrefix: string;
  /** Label sheet or roll size (see LABEL_LAYOUTS). */
  labelLayout: string;
  labelShowPrice: boolean;
  labelShowName: boolean;
  labelShowBusiness: boolean;

  /** Open and close the cash drawer by shift (expected vs counted cash). */
  shiftsEnabled: boolean;
  shiftPrefix: string;
  /** When the last backup file was made (ISO), for the reminder. */
  lastBackupAt: string | null;

  /** Staff sign in with PINs; the app locks itself. */
  staffEnabled: boolean;
  /** Lock after the app has been in the background this long (minutes). 0 = straight away, -1 = never. */
  lockAfterMinutes: number;
  cashierCanDiscount: boolean;
  cashierCanReturn: boolean;
  /** Owner recovery code (salted hash), for a forgotten owner PIN. */
  staffRecoveryHash: string | null;
  staffRecoverySalt: string | null;

  /** How often to back up to Google Drive by itself (when the app is opened or comes back). */
  backupFrequency: BackupFrequency;
  /** Only back up automatically on Wi-Fi (manual backups always run). */
  backupWifiOnly: boolean;
  /** The shopkeeper has chosen how often to back up (asked once after connecting Google Drive). */
  backupAsked: boolean;
  lastCloudBackupAt: string | null;
  /** Size of the last Drive backup, in bytes. */
  lastCloudBackupBytes: number | null;

  /** The shop labels its items with barcodes. Off: no scan buttons or barcode fields; items are picked by name or item code. */
  useBarcodes: boolean;
  beep: boolean;
  haptics: boolean;
  /** Bluetooth/USB scanners type like a keyboard: keep a focused input without the on-screen keyboard. */
  hardwareScanner: boolean;
  /** Ask before selling more than the stock on hand. */
  warnOutOfStock: boolean;
};

const KEY = 'dukaan360.settings.v1';

/** Wholesalers and distributors usually sell by name or item code, not by scanning. */
export function usesNoBarcodesByDefault(type: BusinessType | null | undefined): boolean {
  return type === 'wholesale' || type === 'distributor';
}

function deviceDefaults(): { currency: string; locale: string } {
  try {
    const l = getLocales()[0];
    return { currency: l?.currencyCode ?? 'USD', locale: l?.languageTag ?? 'en-US' };
  } catch {
    return { currency: 'USD', locale: 'en-US' };
  }
}

export function defaultSettings(): Settings {
  const { currency } = deviceDefaults();
  return {
    onboarded: false,
    businessType: null,
    brands: '',
    businessName: '',
    address: '',
    phone: '',
    taxIdLabel: 'Tax ID',
    taxId: '',
    currency,
    decimals: currencyInfo(currency).digits,
    taxEnabled: false,
    taxLabel: 'Tax',
    taxRate: 0,
    taxMode: 'exclusive',
    receiptFooter: 'Thank you for shopping with us!',
    invoicePrefix: 'INV-',
    purchasePrefix: 'PUR-',
    orderPrefix: 'SO-',
    quotePrefix: 'QT-',
    returnPrefix: 'RET-',
    invoiceTerms: '',
    bankDetails: '',
    quoteValidDays: 7,
    expiryAlertDays: 30,
    countPrefix: 'CNT-',
    labelLayout: 'a4-3x8',
    labelShowPrice: true,
    labelShowName: true,
    labelShowBusiness: false,
    shiftsEnabled: false,
    shiftPrefix: 'SH-',
    lastBackupAt: null,
    staffEnabled: false,
    lockAfterMinutes: 5,
    cashierCanDiscount: true,
    cashierCanReturn: false,
    staffRecoveryHash: null,
    staffRecoverySalt: null,
    backupFrequency: 'daily',
    backupWifiOnly: false,
    backupAsked: false,
    lastCloudBackupAt: null,
    lastCloudBackupBytes: null,
    useBarcodes: true,
    beep: true,
    haptics: true,
    hardwareScanner: false,
    warnOutOfStock: true,
  };
}

function load(): Settings {
  const base = defaultSettings();
  try {
    const raw = Storage.getItemSync(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings>;
    // Shops set up before the barcode switch: wholesalers and distributors rarely label their items.
    if (saved.useBarcodes === undefined) saved.useBarcodes = !usesNoBarcodesByDefault(saved.businessType);
    return { ...base, ...saved };
  } catch {
    return base;
  }
}

type SettingsApi = {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  /** Back to a fresh install's settings (used when erasing all data). */
  reset: () => void;
  locale: string;
  money: MoneyFormat;
  pricing: PricingSettings;
  business: ReceiptBusiness;
  docExtras: DocumentExtras;
};

const SettingsContext = createContext<SettingsApi | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load);
  const locale = useMemo(() => deviceDefaults().locale, []);

  useEffect(() => {
    configureFeedback({ haptics: settings.haptics, beep: settings.beep });
  }, [settings.haptics, settings.beep]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        Storage.setItemSync(KEY, JSON.stringify(next));
      } catch {
        // Storage failure keeps the in-memory value for this session.
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    const fresh = defaultSettings();
    try {
      Storage.removeItemSync(KEY);
    } catch {
      // Falls back to writing the defaults below.
    }
    setSettings(fresh);
  }, []);

  const api = useMemo<SettingsApi>(
    () => ({
      settings,
      update,
      reset,
      locale,
      money: { currency: settings.currency, decimals: settings.decimals, locale },
      pricing: {
        decimals: settings.decimals,
        taxEnabled: settings.taxEnabled,
        taxMode: settings.taxMode,
        defaultTaxRate: settings.taxRate,
      },
      business: {
        name: settings.businessName,
        address: settings.address,
        phone: settings.phone,
        taxIdLabel: settings.taxIdLabel,
        taxId: settings.taxId,
        taxLabel: settings.taxLabel,
        footer: settings.receiptFooter,
        tagline: brandsLine(settings.businessType, settings.brands),
      },
      docExtras: { terms: settings.invoiceTerms, bankDetails: settings.bankDetails },
    }),
    [settings, update, reset, locale],
  );

  return <SettingsContext.Provider value={api}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsApi {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
