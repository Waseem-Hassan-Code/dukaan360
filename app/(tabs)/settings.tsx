import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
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
} from '@/components/ui';
import { useDb } from '@/db/hooks';
import { seedSampleData } from '@/db/seed';
import { useSettings } from '@/state/settings';
import { currencyInfo } from '@/lib/currencies';
import { formatMoney, formatPercent, parseQty } from '@/lib/money';
import { successFeedback } from '@/state/feedback';
import { BusinessTypeSheet } from '@/components/BusinessTypePicker';
import { BUSINESS_TYPES } from '@/lib/business';

const TAX_LABELS = ['Tax', 'VAT', 'GST', 'Sales tax'];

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
      title="Business details"
      subtitle="Printed at the top of every receipt"
      footer={
        <ClayButton
          label="Save"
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
      <Field label="Business name" value={f.businessName} onChangeText={(t) => setF({ ...f, businessName: t })} icon="store-outline" />
      <Field label="Address" value={f.address} onChangeText={(t) => setF({ ...f, address: t })} multiline />
      <Field label="Phone" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} keyboardType="phone-pad" icon="phone-outline" />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label="ID label" value={f.taxIdLabel} onChangeText={(t) => setF({ ...f, taxIdLabel: t })} placeholder="NTN, VAT No…" />
        <Field containerStyle={{ flex: 1.4 }} label="Number" value={f.taxId} onChangeText={(t) => setF({ ...f, taxId: t })} />
      </Row>
    </Sheet>
  );
}

export default function SettingsScreen() {
  const { settings, update, money } = useSettings();
  const db = useDb();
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
      toast.show('Tax rate must be between 0 and 100', 'warning');
      return;
    }
    update({ taxRate: Math.round(r * 100) });
  };

  const loadDemo = () =>
    Alert.alert('Add demo products?', '19 sample products with in-store barcodes will be added. Existing products are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Add',
        onPress: async () => {
          setSeeding(true);
          try {
            const n = await seedSampleData(db, settings.currency);
            toast.show(n > 0 ? `${n} demo products added` : 'Demo products are already there', 'success');
          } finally {
            setSeeding(false);
          }
        },
      },
    ]);

  const switchRow = (title: string, subtitle: string, value: boolean, onChange: (v: boolean) => void) => (
    <ListRow title={title} subtitle={subtitle} right={<ClaySwitch value={value} onChange={onChange} accessibilityLabel={title} />} />
  );

  return (
    <ScrollScreen>
      <Header title="Settings" subtitle="Shop, money, receipts and scanning" back />

      <Animated.View entering={enterItem(0)}>
        <Clay rounded="xl">
          <ListRow
            icon="store-outline"
            title={settings.businessName || 'Your business'}
            subtitle={[settings.phone, settings.taxId ? `${settings.taxIdLabel} ${settings.taxId}` : ''].filter(Boolean).join(' · ') || 'Add address, phone and tax number'}
            onPress={() => setBizOpen(true)}
          />
          <Divider />
          <ListRow
            icon={settings.businessType === 'retail' ? 'storefront-outline' : 'truck-outline'}
            iconColor={colors.teal}
            iconBg={colors.tealSoft}
            title={settings.businessType ? BUSINESS_TYPES[settings.businessType].label : 'Type of business'}
            subtitle={
              settings.businessType === 'distributor' && settings.brands
                ? `Brands: ${settings.brands}`
                : settings.businessType
                  ? BUSINESS_TYPES[settings.businessType].description
                  : 'Shop, wholesale shop or distribution agency'
            }
            onPress={() => setTypeOpen(true)}
          />
        </Clay>
      </Animated.View>

      <SectionTitle title="Money and tax" />
      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <ListRow
            icon="cash-multiple"
            iconColor={colors.success}
            iconBg={colors.successSoft}
            title={`${cur.code} · ${cur.name}`}
            subtitle={`Example: ${formatMoney(1234567, money)}`}
            onPress={() => router.push('/currency')}
          />
          <Text variant="label" tone="soft">
            Decimal places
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
            Prices and totals are rounded to this. Use 0 if your shop works in whole amounts.
          </Text>
          <Divider />
          {switchRow('Charge tax', settings.taxEnabled ? `${settings.taxLabel} ${formatPercent(settings.taxRate)}` : 'Off', settings.taxEnabled, (v) =>
            update({ taxEnabled: v }),
          )}
          {settings.taxEnabled ? (
            <View style={{ gap: space.md }}>
              <Row style={{ flexWrap: 'wrap' }}>
                {TAX_LABELS.map((l) => (
                  <Chip key={l} label={l} selected={settings.taxLabel === l} onPress={() => update({ taxLabel: l })} />
                ))}
              </Row>
              <Field label="Default rate" value={rate} onChangeText={setRate} onEndEditing={commitRate} keyboardType="decimal-pad" suffix="%" />
              <Segmented
                options={[
                  { value: 'exclusive', label: 'Added at checkout' },
                  { value: 'inclusive', label: 'Included in prices' },
                ]}
                value={settings.taxMode}
                onChange={(v) => update({ taxMode: v })}
              />
            </View>
          ) : null}
        </Clay>
      </Animated.View>

      <SectionTitle title="Receipts" />
      <Animated.View entering={enterItem(2)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Field
            label="Receipt number prefix"
            value={prefix}
            onChangeText={setPrefix}
            onEndEditing={() => update({ invoicePrefix: prefix.trim() })}
            autoCapitalize="characters"
            hint={`Next receipts look like ${prefix.trim() || ''}000123`}
          />
          <Field
            label="Purchase number prefix"
            value={purchasePrefix}
            onChangeText={setPurchasePrefix}
            onEndEditing={() => update({ purchasePrefix: purchasePrefix.trim() || 'PUR-' })}
            autoCapitalize="characters"
          />
          <Field
            label="Footer message"
            value={footer}
            onChangeText={setFooter}
            onEndEditing={() => update({ receiptFooter: footer.trim() })}
            multiline
          />
        </Clay>
      </Animated.View>

      <SectionTitle title="A4 invoices, quotations and orders" />
      <Animated.View entering={enterItem(3)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Field
            label="Payment details on invoices"
            value={bank}
            onChangeText={setBank}
            onEndEditing={() => update({ bankDetails: bank })}
            multiline
            placeholder={'e.g. Bank name, account title\nIBAN / account no.\nMobile wallet number'}
          />
          <Field
            label="Terms and conditions"
            value={terms}
            onChangeText={setTerms}
            onEndEditing={() => update({ invoiceTerms: terms })}
            multiline
            placeholder="e.g. Goods once sold can be returned within 7 days with the bill."
          />
          <Text variant="label" tone="soft">
            Quotations valid for
          </Text>
          <Segmented
            options={[
              { value: '3', label: '3 days' },
              { value: '7', label: '7 days' },
              { value: '15', label: '15 days' },
              { value: '30', label: '30 days' },
            ]}
            value={String(settings.quoteValidDays) as '3' | '7' | '15' | '30'}
            onChange={(v) => update({ quoteValidDays: Number(v) })}
          />
          <Row style={{ alignItems: 'flex-start' }}>
            <Field
              containerStyle={{ flex: 1 }}
              label="Order no."
              value={orderPrefix}
              onChangeText={setOrderPrefix}
              onEndEditing={() => update({ orderPrefix: orderPrefix.trim() || 'SO-' })}
              autoCapitalize="characters"
            />
            <Field
              containerStyle={{ flex: 1 }}
              label="Quote no."
              value={quotePrefix}
              onChangeText={setQuotePrefix}
              onEndEditing={() => update({ quotePrefix: quotePrefix.trim() || 'QT-' })}
              autoCapitalize="characters"
            />
            <Field
              containerStyle={{ flex: 1 }}
              label="Return no."
              value={returnPrefix}
              onChangeText={setReturnPrefix}
              onEndEditing={() => update({ returnPrefix: returnPrefix.trim() || 'RET-' })}
              autoCapitalize="characters"
            />
          </Row>
        </Clay>
      </Animated.View>

      <SectionTitle title="Scanning and feedback" />
      <Animated.View entering={enterItem(3)}>
        <Clay rounded="xl">
          {switchRow('Scan beep', 'Play a beep when a barcode is read', settings.beep, (v) => update({ beep: v }))}
          <Divider />
          {switchRow('Vibration', 'Haptic feedback on taps and scans', settings.haptics, (v) => update({ haptics: v }))}
          <Divider />
          {switchRow(
            'Bluetooth / USB scanner',
            'Keep the Sell screen ready for a keyboard-style scanner',
            settings.hardwareScanner,
            (v) => update({ hardwareScanner: v }),
          )}
          <Divider />
          {switchRow('Stock warnings', 'Warn when selling more than in stock', settings.warnOutOfStock, (v) => update({ warnOutOfStock: v }))}
        </Clay>
      </Animated.View>

      <SectionTitle title="Stock, expiry and labels" />
      <Animated.View entering={enterItem(4)}>
        <Clay rounded="xl" style={{ gap: space.md }}>
          <Text variant="label" tone="soft">
            Warn about expiry this many days ahead
          </Text>
          <Segmented
            options={[
              { value: '7', label: '7 days' },
              { value: '15', label: '15 days' },
              { value: '30', label: '30 days' },
              { value: '60', label: '60 days' },
              { value: '90', label: '90 days' },
            ]}
            value={String(settings.expiryAlertDays) as '7' | '15' | '30' | '60' | '90'}
            onChange={(v) => update({ expiryAlertDays: Number(v) })}
          />
          <Row style={{ alignItems: 'flex-start' }}>
            <Field
              containerStyle={{ flex: 1 }}
              label="Stock count no."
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
          <ListRow icon="clipboard-check-outline" iconColor={colors.success} iconBg={colors.successSoft} title="Stock counts" subtitle="Count the shelf and correct the stock" onPress={() => router.push('/counts')} />
          <Divider />
          <ListRow icon="calendar-clock" iconColor={colors.warning} iconBg={colors.warningSoft} title="Expiry alerts" subtitle="Expired and soon-to-expire batches" onPress={() => router.push('/expiry')} />
          <Divider />
          <ListRow icon="tag-multiple-outline" iconColor={colors.primary} iconBg={colors.primarySoft} title="Labels" subtitle="Barcode and price stickers, A4 or label printer" onPress={() => router.push('/labels')} />
        </Clay>
      </Animated.View>

      <SectionTitle title="Catalogue" />
      <Animated.View entering={enterItem(5)}>
        <Clay rounded="xl">
          <ListRow icon="shape-outline" iconColor={colors.plum} iconBg={colors.plumSoft} title="Categories" subtitle="Group products and colour-code tiles" onPress={() => router.push('/categories')} />
          <Divider />
          <ListRow
            icon="package-variant-plus"
            iconColor={colors.sky}
            iconBg={colors.skySoft}
            title={seeding ? 'Adding…' : 'Add demo products'}
            subtitle="Sample items with barcodes, for practice"
            onPress={seeding ? undefined : loadDemo}
          />
        </Clay>
      </Animated.View>

      <SectionTitle title="Coming next" />
      <Clay rounded="xl" color={colors.tealSoft} style={{ gap: 6 }}>
        <Text variant="bodyStrong" tone="teal">
          Reports and profit by product, shifts and cash drawer, expenses and export; then staff logins, backup and printers.
        </Text>
        <Text variant="caption" tone="muted">
          Dukaan360 {Constants.expoConfig?.version ?? ''} · data is stored only on this device
        </Text>
      </Clay>

      <BusinessSheet visible={bizOpen} onClose={() => setBizOpen(false)} />
      <BusinessTypeSheet visible={typeOpen} onClose={() => setTypeOpen(false)} />
    </ScrollScreen>
  );
}

