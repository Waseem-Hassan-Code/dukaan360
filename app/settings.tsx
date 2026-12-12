import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { colors, enterItem, space } from '@/theme';
import {
  Chip,
  Clay,
  ClayButton,
  ClaySwitch,
  Divider,
  Field,
  Header,
  ListRow,
  Row,
  ScrollScreen,
  Segmented,
  SectionTitle,
  Sheet,
  Text,
  useToast,
  useConfirm,
} from '@/components/ui';
import { useDb } from '@/db/hooks';
import { seedSampleData } from '@/db/seed';
import { useSettings } from '@/state/settings';
import { currencyInfo } from '@/lib/currencies';
import { formatMoney, formatPercent, parseQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { successFeedback } from '@/state/feedback';
import { BusinessTypeSheet } from '@/components/BusinessTypePicker';
import { BUSINESS_TYPES } from '@/lib/business';
import { Guard } from '@/components/staff/Guard';
import { useAccount } from '@/state/account';
import { useStaff } from '@/state/staff';
import { LANGUAGES, getLanguage, t, tk } from '@/i18n';
import { readPrefs } from '@/state/prefs';

/** Stored in English (receipts translate them at print time). */
const TAX_LABELS = [tk('Tax'), tk('VAT'), tk('GST'), tk('Sales tax')];

function BusinessSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, update } = useSettings();
  const [f, setF] = useState({
    businessName: settings.businessName,
    address: settings.address,
    phone: settings.phone,
    taxIdLabel: settings.taxIdLabel,
    taxId: settings.taxId,
  });
  useEffect(() => {
    if (visible)
      setF({
        businessName: settings.businessName,
        address: settings.address,
        phone: settings.phone,
        taxIdLabel: settings.taxIdLabel,
        taxId: settings.taxId,
      });
  }, [visible, settings]);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Business details')}
      subtitle={t('Printed at the top of every receipt')}
      footer={
        <ClayButton
          label={t('Save')}
          icon="check"
          full
          onPress={() => {
            update({ ...f, businessName: f.businessName.trim() || settings.businessName });
            successFeedback();
            onClose();
          }}
        />
      }
    >
      <Field label={t('Business name')} value={f.businessName} onChangeText={(text) => setF({ ...f, businessName: text })} icon="store-outline" />
      <Field label={t('Address')} value={f.address} onChangeText={(text) => setF({ ...f, address: text })} multiline />
      <Field label={t('Phone')} value={f.phone} onChangeText={(text) => setF({ ...f, phone: text })} keyboardType="phone-pad" icon="phone-outline" />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label={t('ID label')} value={f.taxIdLabel} onChangeText={(text) => setF({ ...f, taxIdLabel: text })} placeholder={t('NTN, VAT No…')} />
        <Field containerStyle={{ flex: 1.4 }} label={t('Number')} value={f.taxId} onChangeText={(text) => setF({ ...f, taxId: text })} />
      </Row>
    </Sheet>
  );
}

function SettingsScreenInner() {
  const { settings, update, money, locale } = useSettings();
  const account = useAccount();
  const staff = useStaff();
  const db = useDb();
  const confirm = useConfirm();
  const toast = useToast();
  const [bizOpen, setBizOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [purchasePrefix, setPurchasePrefix] = useState(settings.purchasePrefix);
  const [terms, setTerms] = useState(settings.invoiceTerms);
  const [bank, setBank] = useState(settings.bankDetails);
  const [orderPrefix, setOrderPrefix] = useState(settings.orderPrefix);
  const [quotePrefix, setQuotePrefix] = useState(settings.quotePrefix);
  const [returnPrefix, setReturnPrefix] = useState(settings.returnPrefix);
  const [countPrefix, setCountPrefix] = useState(settings.countPrefix);
  const [rate, setRate] = useState(settings.taxRate ? String(settings.taxRate / 100) : '');
  const [prefix, setPrefix] = useState(settings.invoicePrefix);
  const [footer, setFooter] = useState(settings.receiptFooter);
  const [seeding, setSeeding] = useState(false);
  const cur = currencyInfo(settings.currency);

  const commitRate = () => {
    const r = parseQty(rate);
    if (r == null || r < 0 || r > 100) {
      setRate(settings.taxRate ? String(settings.taxRate / 100) : '');
      toast.show(t('Tax rate must be between 0 and 100'), 'warning');
      return;
    }
    update({ taxRate: Math.round(r * 100) });
  };

  const loadDemo = () =>
    confirm({
      title: t('Add demo products?'),
      message: t('19 sample products with in-store barcodes will be added. Existing products are kept.'),
      confirmLabel: t('Add'),
      tone: 'primary',
      icon: 'package-variant-plus',
    }).then(async (ok) => {
      if (!ok) return;
      setSeeding(true);
      try {
        const n = await seedSampleData(db, settings.currency);
        toast.show(n > 0 ? t('{n} demo products added', { n }) : t('Demo products are already there'), 'success');
      } finally {
        setSeeding(false);
      }
    });

  const switchRow = (title: string, subtitle: string, value: boolean, onChange: (v: boolean) => void) => (
    <ListRow title={title} subtitle={subtitle} right={<ClaySwitch value={value} onChange={onChange} accessibilityLabel={title} />} />
  );

  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Settings')} subtitle={t('Shop, money, receipts and scanning')} back />

      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl">
          <ListRow
            icon="store-outline"
            title={settings.businessName || t('Your business')}
            subtitle={[settings.phone, settings.taxId ? `${settings.taxIdLabel} ${settings.taxId}` : ''].filter(Boolean).join(' · ') || t('Add address, phone and tax number')}
            onPress={() => setBizOpen(true)}
          />
          <Divider />
          <ListRow
            icon={settings.businessType === 'retail' ? 'storefront-outline' : 'truck-outline'}
            iconColor={colors.teal}
            iconBg={colors.tealSoft}
            title={settings.businessType ? t(BUSINESS_TYPES[settings.businessType].label) : t('Type of business')}
            subtitle={
              settings.businessType === 'distributor' && settings.brands
                ? t('Brands: {brands}', { brands: settings.brands })
                : settings.businessType
                  ? t(BUSINESS_TYPES[settings.businessType].description)
                  : t('Shop, wholesale shop or distribution agency')
            }
            onPress={() => setTypeOpen(true)}
          />
        </Clay>
      </Animated.View>

      <Animated.View entering={enterItem(0)} style={{ marginTop: space.md }}>
        <Clay rounded="xl">
          <ListRow
            icon="palette-outline"
            iconColor={colors.plum}
            iconBg={colors.plumSoft}
            title={t('Appearance & language')}
            subtitle={`${t(THEME_NAMES[readPrefs().theme])} · ${LANGUAGES.find((l) => l.code === getLanguage())?.native ?? 'English'}`}
            onPress={() => router.push('/display')}
          />
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Money and tax')} />
      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <ListRow
            icon="cash-multiple"
            iconColor={colors.success}
            iconBg={colors.successSoft}
            title={`${cur.code} · ${cur.name}`}
            subtitle={t('Example: {money}', { money: formatMoney(1234567, money) })}
            onPress={() => router.push('/currency')}
          />
          <Text variant="label" tone="soft">
            {t('Decimal places')}
          </Text>
          <Segmented
            options={[
              { value: '0', label: '0' },
              { value: '1', label: '1' },
              { value: '2', label: '2' },
              { value: '3', label: '3' },
            ]}
            value={String(settings.decimals) as '0' | '1' | '2' | '3'}
            onChange={(v) => update({ decimals: Number(v) })}
          />
          <Text variant="caption" tone="muted">
            {t('Prices and totals are rounded to this. Use 0 if your shop works in whole amounts.')}
          </Text>
          <Divider />
          {switchRow(t('Charge tax'), settings.taxEnabled ? `${t(settings.taxLabel)} ${formatPercent(settings.taxRate)}` : t('Off'), settings.taxEnabled, (v) =>
            update({ taxEnabled: v }),
          )}
          {settings.taxEnabled ? (
            <View style={{ gap: space.md }}>
              <Row style={{ flexWrap: 'wrap' }}>
                {TAX_LABELS.map((l) => (
                  <Chip key={l} label={t(l)} selected={settings.taxLabel === l} onPress={() => update({ taxLabel: l })} />
                ))}
              </Row>
              <Field label={t('Default rate')} value={rate} onChangeText={setRate} onEndEditing={commitRate} keyboardType="decimal-pad" suffix="%" />
              <Segmented
                options={[
                  { value: 'exclusive', label: t('Added at checkout') },
                  { value: 'inclusive', label: t('Included in prices') },
                ]}
                value={settings.taxMode}
                onChange={(v) => update({ taxMode: v })}
              />
            </View>
          ) : null}
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Receipts')} />
      <Animated.View entering={enterItem(2)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Field
            label={t('Receipt number prefix')}
            value={prefix}
            onChangeText={setPrefix}
            onEndEditing={() => update({ invoicePrefix: prefix.trim() })}
            autoCapitalize="characters"
            hint={t('Next receipts look like {prefix}000123', { prefix: prefix.trim() || '' })}
          />
          <Field
            label={t('Purchase number prefix')}
            value={purchasePrefix}
            onChangeText={setPurchasePrefix}
            onEndEditing={() => update({ purchasePrefix: purchasePrefix.trim() || 'PUR-' })}
            autoCapitalize="characters"
          />
          <Field
            label={t('Footer message')}
            value={footer}
            onChangeText={setFooter}
            onEndEditing={() => update({ receiptFooter: footer.trim() })}
            multiline
          />
        </Clay>
      </Animated.View>

      <SectionTitle title={t('A4 invoices, quotations and orders')} />
      <Animated.View entering={enterItem(3)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Field
            label={t('Payment details on invoices')}
            value={bank}
            onChangeText={setBank}
            onEndEditing={() => update({ bankDetails: bank })}
            multiline
            placeholder={t('e.g. Bank name, account title\nIBAN / account no.\nMobile wallet number')}
          />
          <Field
            label={t('Terms and conditions')}
            value={terms}
            onChangeText={setTerms}
            onEndEditing={() => update({ invoiceTerms: terms })}
            multiline
            placeholder={t('e.g. Goods once sold can be returned within 7 days with the bill.')}
          />
          <Text variant="label" tone="soft">
            {t('Quotations valid for')}
          </Text>
          <Segmented
            options={[
              { value: '3', label: t('3 days') },
              { value: '7', label: t('7 days') },
              { value: '15', label: t('15 days') },
              { value: '30', label: t('30 days') },
            ]}
            value={String(settings.quoteValidDays) as '3' | '7' | '15' | '30'}
            onChange={(v) => update({ quoteValidDays: Number(v) })}
          />
          <Row style={{ alignItems: 'flex-start' }}>
            <Field
              containerStyle={{ flex: 1 }}
              label={t('Order no.')}
              value={orderPrefix}
              onChangeText={setOrderPrefix}
              onEndEditing={() => update({ orderPrefix: orderPrefix.trim() || 'SO-' })}
              autoCapitalize="characters"
            />
            <Field
              containerStyle={{ flex: 1 }}
              label={t('Quote no.')}
              value={quotePrefix}
              onChangeText={setQuotePrefix}
              onEndEditing={() => update({ quotePrefix: quotePrefix.trim() || 'QT-' })}
              autoCapitalize="characters"
            />
            <Field
              containerStyle={{ flex: 1 }}
              label={t('Return no.')}
              value={returnPrefix}
              onChangeText={setReturnPrefix}
              onEndEditing={() => update({ returnPrefix: returnPrefix.trim() || 'RET-' })}
              autoCapitalize="characters"
            />
          </Row>
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Barcodes and feedback')} />
      <Animated.View entering={enterItem(3)}>
        <Clay rounded="xl">
          {switchRow(
            t('Use barcodes'),
            settings.useBarcodes
              ? t('Scan items with the camera or a scanner')
              : t('Off: pick items by name or item code. Scan buttons and barcode fields are hidden.'),
            settings.useBarcodes,
            (v) => update({ useBarcodes: v, ...(v ? {} : { hardwareScanner: false }) }),
          )}
          <Divider />
          {settings.useBarcodes ? (
            <>
              {switchRow(t('Scan beep'), t('Play a beep when a barcode is read'), settings.beep, (v) => update({ beep: v }))}
              <Divider />
              {switchRow(
                t('Bluetooth / USB scanner'),
                t('Keep the Sell screen ready for a keyboard-style scanner'),
                settings.hardwareScanner,
                (v) => update({ hardwareScanner: v }),
              )}
              <Divider />
            </>
          ) : null}
          {switchRow(t('Vibration'), t('Haptic feedback on taps and scans'), settings.haptics, (v) => update({ haptics: v }))}
          <Divider />
          {switchRow(t('Stock warnings'), t('Warn when selling more than in stock'), settings.warnOutOfStock, (v) => update({ warnOutOfStock: v }))}
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Account and staff')} />
      <Animated.View entering={enterItem(4)}>
        <Clay rounded="xl">
          <ListRow
            icon="google-drive"
            iconColor={colors.sky}
            iconBg={colors.skySoft}
            title={t('Google Drive backup')}
            subtitle={
              account.user
                ? settings.lastCloudBackupAt
                  ? t('{email} · last backup {dateTime}', { email: account.user.email, dateTime: formatDateTime(settings.lastCloudBackupAt, locale) })
                  : t('Connected to {email}', { email: account.user.email })
                : t('Optional: back up to your own Google Drive')
            }
            onPress={() => router.push('/account')}
          />
          <Divider />
          <ListRow
            icon="account-group-outline"
            iconColor={colors.teal}
            iconBg={colors.tealSoft}
            title={t('Staff & PINs')}
            subtitle={settings.staffEnabled ? t('On: everyone signs in with a PIN') : t('Off: give each person their own PIN')}
            onPress={() => router.push('/staff')}
          />
          {staff.can('backup') ? (
            <>
              <Divider />
              <ListRow
                icon="account-remove-outline"
                iconColor={colors.danger}
                iconBg={colors.dangerSoft}
                title={t('Delete account and data')}
                subtitle={t('Delete online backups, or erase everything on this phone')}
                onPress={() => router.push('/delete-account')}
              />
            </>
          ) : null}
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Money, reports and backup')} />
      <Animated.View entering={enterItem(4)}>
        <Clay rounded="xl">
          {switchRow(
            t('Cash drawer shifts'),
            t('Open the drawer with a float, close it with a count, see short or over'),
            settings.shiftsEnabled,
            (v) => update({ shiftsEnabled: v }),
          )}
          <Divider />
          <ListRow icon="cash-register" iconColor={colors.success} iconBg={colors.successSoft} title={t('Cash drawer')} subtitle={t('Current shift and past shift reports')} onPress={() => router.push('/drawer')} />
          <Divider />
          <ListRow icon="chart-box-outline" iconColor={colors.teal} iconBg={colors.tealSoft} title={t('Reports')} subtitle={t('Sales, profit, expenses, tax, best sellers')} onPress={() => router.push('/reports')} />
          <Divider />
          <ListRow icon="wallet-outline" iconColor={colors.warning} iconBg={colors.warningSoft} title={t('Expenses')} subtitle={t('Rent, bills, salaries and other costs')} onPress={() => router.push('/expenses')} />
          <Divider />
          <ListRow
            icon="database-export-outline"
            iconColor={colors.sky}
            iconBg={colors.skySoft}
            title={t('Export & backup')}
            subtitle={settings.lastBackupAt ? t('Last backup {dateTime}', { dateTime: formatDateTime(settings.lastBackupAt, locale) }) : t('No backup yet: save a copy of your data')}
            onPress={() => router.push('/export')}
          />
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Stock, expiry and labels')} />
      <Animated.View entering={enterItem(4)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Text variant="label" tone="soft">
            {t('Warn about expiry this many days ahead')}
          </Text>
          <Segmented
            options={[
              { value: '7', label: t('7 days') },
              { value: '15', label: t('15 days') },
              { value: '30', label: t('30 days') },
              { value: '60', label: t('60 days') },
              { value: '90', label: t('90 days') },
            ]}
            value={String(settings.expiryAlertDays) as '7' | '15' | '30' | '60' | '90'}
            onChange={(v) => update({ expiryAlertDays: Number(v) })}
          />
          <Row style={{ alignItems: 'flex-start' }}>
            <Field
              containerStyle={{ flex: 1 }}
              label={t('Stock count no.')}
              value={countPrefix}
              onChangeText={setCountPrefix}
              onEndEditing={() => update({ countPrefix: countPrefix.trim() || 'CNT-' })}
              autoCapitalize="characters"
            />
            <View style={{ flex: 1 }} />
          </Row>
        </Clay>
      </Animated.View>
      <Animated.View entering={enterItem(4)}>
        <Clay rounded="xl">
          <ListRow icon="clipboard-check-outline" iconColor={colors.success} iconBg={colors.successSoft} title={t('Stock counts')} subtitle={t('Count the shelf and correct the stock')} onPress={() => router.push('/counts')} />
          <Divider />
          <ListRow icon="calendar-clock" iconColor={colors.warning} iconBg={colors.warningSoft} title={t('Expiry alerts')} subtitle={t('Expired and soon-to-expire batches')} onPress={() => router.push('/expiry')} />
          <Divider />
          <ListRow icon="tag-multiple-outline" iconColor={colors.primary} iconBg={colors.primarySoft} title={t('Labels')} subtitle={t('Barcode and price stickers, A4 or label printer')} onPress={() => router.push('/labels')} />
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Catalogue')} />
      <Animated.View entering={enterItem(5)}>
        <Clay rounded="xl">
          <ListRow icon="shape-outline" iconColor={colors.plum} iconBg={colors.plumSoft} title={t('Categories')} subtitle={t('Group products and colour-code tiles')} onPress={() => router.push('/categories')} />
          <Divider />
          <ListRow
            icon="package-variant-plus"
            iconColor={colors.sky}
            iconBg={colors.skySoft}
            title={seeding ? t('Adding…') : t('Add demo products')}
            subtitle={t('Sample items with barcodes, for practice')}
            onPress={seeding ? undefined : loadDemo}
          />
        </Clay>
      </Animated.View>

      <SectionTitle title={t('Coming next')} />
      <Clay rounded="xl" color={colors.tealSoft} style={{ gap: 6 }}>
        <Text variant="bodyStrong" tone="teal">
          {t('Bluetooth receipt printers, a cash drawer that opens itself, and Google sign-in.')}
        </Text>
        <Text variant="caption" tone="muted">
          {t('Dukaan360 {version} · data is stored only on this device', { version: Constants.expoConfig?.version ?? '' })}
        </Text>
      </Clay>

      <BusinessSheet visible={bizOpen} onClose={() => setBizOpen(false)} />
      <BusinessTypeSheet visible={typeOpen} onClose={() => setTypeOpen(false)} />
    </ScrollScreen>
  );
}


const THEME_NAMES = { system: 'Same as phone', light: 'Light', dark: 'Dark' } as const;

export default function SettingsScreen() {
  return (
    <Guard perm="settings" title={t('Settings')}>
      <SettingsScreenInner />
    </Guard>
  );
}
