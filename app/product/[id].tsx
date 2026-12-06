import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, radius, shadows, space } from '@/theme';
import {
  Backdrop,
  Badge,
  Chip,
  Clay,
  ClayButton,
  ClaySwitch,
  Divider,
  Field,
  Header,
  IconButton,
  Row,
  Sheet,
  Text,
  useToast,
  useConfirm,
} from '@/components/ui';
import { BarcodeView } from '@/components/BarcodeView';
import { StockAdjustSheet } from '@/components/products/StockAdjustSheet';
import { PackEditor, packDrafts, parsePackDrafts, scanTarget, type PackDraft } from '@/components/products/PackEditor';
import { BatchSection } from '@/components/products/BatchSection';
import { useDb, useQuery } from '@/db/hooks';
import { createProduct, getProduct, listMovements, nextInternalBarcode, removeProduct, updateProduct } from '@/db/products';
import { createCategory, listCategories } from '@/db/categories';
import { UNITS, type ProductInput, type StockReason } from '@/db/types';
import { useSettings } from '@/state/settings';
import { takeScan } from '@/state/scanBus';
import { queueLabels } from '@/state/labelQueue';
import { successFeedback, warningFeedback } from '@/state/feedback';
import { barcodeKind, cleanScan, internalEan13, internalSequence } from '@/lib/barcode';
import { formatMoney, formatPercent, formatQty, moneyToInput, parseMoney, parseQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { formatPackQty } from '@/lib/packs';
import { parseExpiryInput } from '@/lib/expiry';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

const REASON_LABEL: Record<StockReason, string> = {
  opening: t('Opening stock'),
  sale: t('Sold'),
  received: t('Received'),
  damaged: t('Damaged / expired'),
  count: t('Stock count'),
  returned: t('Returned'),
  adjustment: t('Correction'),
};

type Form = {
  name: string;
  barcode: string;
  sku: string;
  categoryId: number | null;
  unit: string;
  cost: string;
  retail: string;
  wholesale: string;
  wsMin: string;
  customTax: boolean;
  taxRate: string;
  trackStock: boolean;
  opening: string;
  reorder: string;
  trackExpiry: boolean;
  openingBatch: string;
  openingExpiry: string;
  packs: PackDraft[];
};

const EMPTY: Form = {
  name: '',
  barcode: '',
  sku: '',
  categoryId: null,
  unit: 'pc',
  cost: '',
  retail: '',
  wholesale: '',
  wsMin: '',
  customTax: false,
  taxRate: '',
  trackStock: true,
  opening: '',
  reorder: '',
  trackExpiry: false,
  openingBatch: '',
  openingExpiry: '',
  packs: [],
};

function ProductEditorInner() {
  const params = useLocalSearchParams<{ id: string; barcode?: string }>();
  const isNew = params.id === 'new';
  const productId = isNew ? null : Number(params.id);
  const db = useDb();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { settings, money, locale } = useSettings();
  const [form, setForm] = useState<Form>({ ...EMPTY, barcode: params.barcode ?? '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const packsRef = useRef<PackDraft[]>([]);
  packsRef.current = form.packs;

  const { data: product } = useQuery(
    (d) => (productId ? getProduct(d, productId) : Promise.resolve(null)),
    [productId],
    ['products', 'stock'],
  );
  const { data: movements } = useQuery(
    (d) => (productId ? listMovements(d, productId, 15) : Promise.resolve([])),
    [productId],
    ['stock', 'sales'],
  );
  const { data: categories } = useQuery((d) => listCategories(d), [], ['categories']);

  // Fill the form once when an existing product loads.
  const [loadedId, setLoadedId] = useState<number | null>(null);
  useEffect(() => {
    if (!product || loadedId === product.id) return;
    setLoadedId(product.id);
    setForm({
      name: product.name,
      barcode: product.barcode ?? '',
      sku: product.sku ?? '',
      categoryId: product.categoryId,
      unit: product.unit,
      cost: moneyToInput(product.costPrice, settings.decimals),
      retail: moneyToInput(product.retailPrice, settings.decimals),
      wholesale: moneyToInput(product.wholesalePrice, settings.decimals),
      wsMin: product.wholesaleMinQty ? String(product.wholesaleMinQty) : '',
      customTax: product.taxRate != null,
      taxRate: product.taxRate != null ? String(product.taxRate / 100) : '',
      trackStock: product.trackStock,
      opening: '',
      reorder: product.reorderLevel ? String(product.reorderLevel) : '',
      trackExpiry: product.trackExpiry,
      openingBatch: '',
      openingExpiry: '',
      packs: packDrafts(product.packs, settings.decimals),
    });
  }, [product, loadedId, settings.decimals]);

  // A code coming back from the scanner.
  useFocusEffect(
    useCallback(() => {
      const code = takeScan('product');
      if (code) setForm((f) => ({ ...f, barcode: cleanScan(code) }));
      // A pack's barcode coming back from the scanner (read outside the state updater: takeScan clears it).
      for (const k of packsRef.current) {
        const c = takeScan(scanTarget(k.key));
        if (c) {
          const packCode = cleanScan(c);
          setForm((f) => ({ ...f, packs: f.packs.map((x) => (x.key === k.key ? { ...x, barcode: packCode } : x)) }));
          break;
        }
      }
    }, []),
  );

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const margin = useMemo(() => {
    const c = parseMoney(form.cost);
    const r = parseMoney(form.retail);
    if (c == null || r == null || r <= 0) return null;
    return { amount: r - c, pct: Math.round(((r - c) / r) * 10000) };
  }, [form.cost, form.retail]);

  const generate = async () => {
    set('barcode', await nextInternalBarcode(db));
  };

  /** In-store code for a pack, skipping codes already typed on this form. */
  const generatePack = async (key: string) => {
    let code = await nextInternalBarcode(db);
    const taken = new Set([form.barcode, ...form.packs.map((k) => k.barcode)].filter(Boolean));
    let n = internalSequence(code) ?? 0;
    while (taken.has(code)) {
      n += 1;
      code = internalEan13(n);
    }
    setForm((f) => ({ ...f, packs: f.packs.map((x) => (x.key === key ? { ...x, barcode: code } : x)) }));
  };

  const save = async () => {
    const e: Partial<Record<keyof Form, string>> = {};
    const retail = parseMoney(form.retail);
    const cost = form.cost.trim() ? parseMoney(form.cost) : 0;
    const wholesale = form.wholesale.trim() ? parseMoney(form.wholesale) : null;
    const wsMin = form.wsMin.trim() ? parseQty(form.wsMin) : 0;
    const opening = form.opening.trim() ? parseQty(form.opening) : 0;
    const reorder = form.reorder.trim() ? parseQty(form.reorder) : 0;
    const tax = form.customTax ? parseQty(form.taxRate) : null;
    if (!form.name.trim()) e.name = t('Name is required');
    if (retail == null || retail < 0) e.retail = t('Enter the selling price');
    if (cost == null || cost < 0) e.cost = t('Enter a valid cost');
    if (form.wholesale.trim() && (wholesale == null || wholesale < 0)) e.wholesale = t('Enter a valid price');
    if (wsMin == null || wsMin < 0) e.wsMin = t('Enter a valid quantity');
    if (opening == null) e.opening = t('Enter a valid quantity');
    if (reorder == null || reorder < 0) e.reorder = t('Enter a valid quantity');
    if (form.customTax && (tax == null || tax < 0 || tax > 100)) e.taxRate = t('Enter 0–100');
    const openingExpiry = form.openingExpiry.trim() ? parseExpiryInput(form.openingExpiry) : null;
    if (form.openingExpiry.trim() && !openingExpiry) e.openingExpiry = t('Like 31/03/2027 or 03/2027');
    if (Object.keys(e).length) {
      warningFeedback();
      setErrors(e);
      return;
    }
    const packsParsed = parsePackDrafts(form.packs);
    if ('error' in packsParsed) {
      warningFeedback();
      toast.show(packsParsed.error, 'danger');
      return;
    }
    const input: ProductInput = {
      name: form.name,
      sku: form.sku,
      barcode: form.barcode ? cleanScan(form.barcode) : null,
      categoryId: form.categoryId,
      unit: form.unit,
      costPrice: cost ?? 0,
      retailPrice: retail ?? 0,
      wholesalePrice: wholesale,
      wholesaleMinQty: wsMin ?? 0,
      taxRate: form.customTax ? Math.round((tax ?? 0) * 100) : null,
      trackStock: form.trackStock,
      reorderLevel: reorder ?? 0,
      trackExpiry: form.trackStock && form.trackExpiry,
    };
    setSaving(true);
    try {
      const batch =
        form.trackExpiry && (form.openingBatch.trim() || openingExpiry)
          ? { batchNo: form.openingBatch.trim() || null, expiryDate: openingExpiry }
          : null;
      if (isNew) await createProduct(db, input, opening ?? 0, packsParsed.packs, batch);
      else if (productId) await updateProduct(db, productId, input, packsParsed.packs);
      successFeedback();
      toast.show(isNew ? t('Product added') : t('Product saved'));
      router.back();
    } catch (err) {
      const msg = err instanceof Error ? t(err.message) : t('Could not save');
      if (/barcode/i.test(msg) && !/pack|carton|box|uses barcode \d/i.test(msg)) setErrors({ barcode: msg });
      else toast.show(msg, 'danger');
      warningFeedback();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!productId) return;
    const ok = await confirm({
      title: t('Remove this product?'),
      message: t('Products with past sales are archived so receipts stay complete.'),
      confirmLabel: t('Remove'),
      tone: 'danger',
      icon: 'trash-can-outline',
    });
    if (!ok) return;
    const r = await removeProduct(db, productId);
    toast.show(r === 'archived' ? t('Product archived') : t('Product deleted'), 'info');
    router.back();
  };

  const addCategory = async () => {
    if (!catName.trim()) return;
    const id = await createCategory(db, catName);
    set('categoryId', id);
    setCatName('');
    setCatOpen(false);
  };

  const kind = form.barcode ? barcodeKind(form.barcode) : null;
  // Shops without barcodes don't see the field, unless this product already has one (so it can be seen or removed).
  const showBarcode = settings.useBarcodes || !!form.barcode;
  const defaultTax = settings.taxEnabled ? `${t(settings.taxLabel)} ${formatPercent(settings.taxRate)}` : t('No tax');

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header
          title={isNew ? t('New product') : t('Edit product')}
          back
          right={!isNew ? <IconButton icon="trash-can-outline" color={colors.danger} accessibilityLabel={t('Remove product')} onPress={remove} /> : null}
        />

        {!isNew && product ? (
          <Animated.View entering={enterItem(0)}>
            <Clay rounded="xl" style={{ gap: space.md }}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text variant="label" tone="muted">
                    {t('In stock')}
                  </Text>
                  <Text variant="title">
                    {product.trackStock ? `${formatQty(product.stockQty)} ${product.unit}` : t('Not tracked')}
                  </Text>
                  {product.trackStock && product.packs.length > 0 && product.stockQty > 0 ? (
                    <Text variant="caption" tone="muted">
                      = {formatPackQty(product.stockQty, product.unit, product.packs, formatQty)}
                    </Text>
                  ) : null}
                </View>
                {product.trackStock ? (
                  <ClayButton label={t('Adjust')} icon="swap-vertical" variant="neutral" size="sm" onPress={() => setStockOpen(true)} />
                ) : null}
              </Row>
              <Row style={{ flexWrap: 'wrap' }}>
                <ClayButton
                  label={t('Print labels')}
                  icon="tag-multiple-outline"
                  variant="ghost"
                  size="sm"
                  onPress={() => {
                    queueLabels([{ productId: product.id, packId: null, copies: 1 }]);
                    router.push('/labels');
                  }}
                />
              </Row>
              {product.trackExpiry ? (
                <>
                  <Divider />
                  <BatchSection product={product} />
                </>
              ) : null}
              {product.trackStock && product.stockQty <= product.reorderLevel ? (
                <Badge label={product.stockQty <= 0 ? t('Out of stock') : t('Below reorder level')} tone={product.stockQty <= 0 ? 'danger' : 'warning'} icon="alert" />
              ) : null}
              {movements && movements.length > 0 ? (
                <View style={{ gap: 2 }}>
                  <Divider />
                  {movements.slice(0, 6).map((m) => (
                    <Row key={m.id} style={{ paddingVertical: 3 }}>
                      <Text variant="label" style={{ flex: 1 }}>
                        {REASON_LABEL[m.reason]}
                        {m.note ? ` · ${m.note}` : ''}
                      </Text>
                      <Text variant="caption" tone="muted">
                        {formatDateTime(m.createdAt, locale)}
                      </Text>
                      <Text variant="label" tone={m.qtyChange < 0 ? 'danger' : 'success'} style={{ minWidth: 56, textAlign: 'right' }}>
                        {m.qtyChange > 0 ? '+' : ''}
                        {formatQty(m.qtyChange)}
                      </Text>
                    </Row>
                  ))}
                </View>
              ) : null}
            </Clay>
          </Animated.View>
        ) : null}

        <Animated.View entering={enterItem(1)}>
          <Clay rounded="xl" style={styles.card}>
            <Text variant="subheading">{t('Details')}</Text>
            <Field label={t('Name')} value={form.name} onChangeText={(text) => set('name', text)} placeholder={t('e.g. Mineral Water 1.5 L')} error={errors.name} autoFocus={isNew && !params.barcode} />
            {showBarcode ? (
            <Field
              label={t('Barcode')}
              value={form.barcode}
              onChangeText={(text) => set('barcode', text)}
              placeholder={t('Scan, type or generate')}
              keyboardType="number-pad"
              error={errors.barcode}
              hint={
                kind === 'other' && form.barcode
                  ? t('Not a standard EAN/UPC code. It will still work for scanning.')
                  : kind && kind !== 'other'
                    ? t('{format} · valid', { format: kind.toUpperCase().replace('UPCA', 'UPC-A').replace('EAN', 'EAN-') })
                    : undefined
              }
              right={
                <Row gap={6}>
                  <IconButton
                    icon="barcode-scan"
                    size={36}
                    accessibilityLabel={t('Scan barcode')}
                    onPress={() => router.push({ pathname: '/scanner', params: { mode: 'pick', target: 'product' } })}
                  />
                  <IconButton icon="auto-fix" size={36} accessibilityLabel={t('Generate in-store barcode')} onPress={generate} />
                </Row>
              }
            />
            ) : null}
            {showBarcode && kind === 'ean13' ? (
              <Animated.View entering={enterUp()} style={styles.barcode}>
                <BarcodeView code={form.barcode} />
              </Animated.View>
            ) : null}
            <Field
              label={settings.useBarcodes ? t('SKU / item code (optional)') : t('Item code (optional)')}
              value={form.sku}
              onChangeText={(text) => set('sku', text)}
              autoCapitalize="characters"
              hint={settings.useBarcodes ? undefined : t('A short code to find this item quickly when selling, e.g. RICE-25')}
            />
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                {t('Category')}
              </Text>
              <Row style={{ flexWrap: 'wrap' }}>
                <Chip label={t('None')} selected={form.categoryId == null} onPress={() => set('categoryId', null)} />
                {categories?.map((c) => (
                  <Chip key={c.id} label={c.name} dot={c.color} color={c.color} selected={form.categoryId === c.id} onPress={() => set('categoryId', c.id)} />
                ))}
                <Chip label={t('New')} icon="plus" onPress={() => setCatOpen(true)} />
              </Row>
            </View>
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                {t('Sold by')}
              </Text>
              <Row style={{ flexWrap: 'wrap' }}>
                {UNITS.map((u) => (
                  <Chip key={u} label={u} selected={form.unit === u} onPress={() => set('unit', u)} />
                ))}
              </Row>
            </View>
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(2)}>
          <Clay rounded="xl" style={styles.card}>
            <Text variant="subheading">{t('Pricing')}</Text>
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1 }} label={t('Cost price')} value={form.cost} onChangeText={(text) => set('cost', text)} keyboardType="decimal-pad" error={errors.cost} placeholder="0" />
              <Field containerStyle={{ flex: 1 }} label={t('Retail price')} value={form.retail} onChangeText={(text) => set('retail', text)} keyboardType="decimal-pad" error={errors.retail} placeholder="0" />
            </Row>
            {margin ? (
              <Badge
                label={t('Margin {money} ({percent})', { money: formatMoney(margin.amount, money), percent: formatPercent(margin.pct) })}
                tone={margin.amount < 0 ? 'danger' : 'success'}
                icon="trending-up"
              />
            ) : null}
            <Divider />
            <Row>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                {t('Wholesale')}
              </Text>
              <Badge label={t('Bulk tier')} tone="teal" icon="truck-outline" />
            </Row>
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1 }} label={t('Wholesale price')} value={form.wholesale} onChangeText={(text) => set('wholesale', text)} keyboardType="decimal-pad" error={errors.wholesale} placeholder={t('Optional')} />
              <Field containerStyle={{ flex: 1 }} label={t('From quantity')} value={form.wsMin} onChangeText={(text) => set('wsMin', text)} keyboardType="decimal-pad" error={errors.wsMin} placeholder={t('e.g. 12')} suffix={form.unit} />
            </Row>
            <Text variant="caption" tone="muted">
              {t('Wholesale sales always get the wholesale price. Retail customers get it too when they buy at least the "from quantity" (leave empty to keep it for wholesale only).')}
            </Text>
            <Divider />
            <Row>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">{t('Own tax rate')}</Text>
                <Text variant="caption" tone="muted">
                  {t('Off = default ({defaultTax})', { defaultTax })}
                </Text>
              </View>
              <ClaySwitch value={form.customTax} onChange={(v) => set('customTax', v)} accessibilityLabel={t('Use own tax rate')} />
            </Row>
            {form.customTax ? (
              <Field label={t('Tax rate')} value={form.taxRate} onChangeText={(text) => set('taxRate', text)} keyboardType="decimal-pad" suffix="%" placeholder={t('0 for tax-free')} error={errors.taxRate} />
            ) : null}
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(3)}>
          <Clay rounded="xl" style={styles.card}>
            <View>
              <Text variant="subheading">{t('Cartons & packs')}</Text>
              <Text variant="caption" tone="muted">
                {t('Sell or buy a carton, box or dozen of this {unit} in one go. Stock is still counted in {unit2}.', { unit: form.unit, unit2: form.unit })}
              </Text>
            </View>
            <PackEditor
              drafts={form.packs}
              onChange={(packs) => set('packs', packs)}
              unit={form.unit}
              retail={form.retail}
              wholesale={form.wholesale}
              money={money}
              onGenerate={generatePack}
              barcodes={settings.useBarcodes}
            />
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(4)}>
          <Clay rounded="xl" style={styles.card}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text variant="subheading">{t('Track stock')}</Text>
                <Text variant="caption" tone="muted">
                  {t('Turn off for services or items you never count.')}
                </Text>
              </View>
              <ClaySwitch value={form.trackStock} onChange={(v) => set('trackStock', v)} accessibilityLabel={t('Track stock')} />
            </Row>
            {form.trackStock ? (
              <Row style={{ alignItems: 'flex-start' }}>
                {isNew ? (
                  <Field containerStyle={{ flex: 1 }} label={t('Opening stock')} value={form.opening} onChangeText={(text) => set('opening', text)} keyboardType="decimal-pad" suffix={form.unit} error={errors.opening} placeholder="0" />
                ) : null}
                <Field containerStyle={{ flex: 1 }} label={t('Reorder at')} value={form.reorder} onChangeText={(text) => set('reorder', text)} keyboardType="decimal-pad" suffix={form.unit} error={errors.reorder} placeholder="0" hint={t('Alert when stock falls to this')} />
              </Row>
            ) : null}
            {form.trackStock ? (
              <>
                <Divider />
                <Row>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{t('Batches & expiry dates')}</Text>
                    <Text variant="caption" tone="muted">
                      {t('For food, medicine and cosmetics. Asks for the batch and expiry on purchases and sells the oldest first.')}
                    </Text>
                  </View>
                  <ClaySwitch value={form.trackExpiry} onChange={(v) => set('trackExpiry', v)} accessibilityLabel={t('Track batches and expiry dates')} />
                </Row>
                {isNew && form.trackExpiry && form.opening.trim() ? (
                  <Row style={{ alignItems: 'flex-start' }}>
                    <Field containerStyle={{ flex: 1 }} label={t('Opening batch no.')} value={form.openingBatch} onChangeText={(text) => set('openingBatch', text)} autoCapitalize="characters" placeholder={t('Optional')} />
                    <Field
                      containerStyle={{ flex: 1.2 }}
                      label={t('Expiry')}
                      value={form.openingExpiry}
                      onChangeText={(text) => set('openingExpiry', text)}
                      placeholder={t('DD/MM/YYYY')}
                      keyboardType="numbers-and-punctuation"
                      error={errors.openingExpiry}
                    />
                  </Row>
                ) : null}
              </>
            ) : null}
          </Clay>
        </Animated.View>
      </ScrollView>

      <View style={[styles.saveBar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={isNew ? t('Add product') : t('Save changes')} icon="check" size="lg" onPress={save} loading={saving} full />
      </View>

      {product ? <StockAdjustSheet product={product} visible={stockOpen} onClose={() => setStockOpen(false)} /> : null}

      <Sheet
        visible={catOpen}
        onClose={() => setCatOpen(false)}
        title={t('New category')}
        footer={<ClayButton label={t('Add category')} icon="plus" onPress={addCategory} full />}
      >
        <Field value={catName} onChangeText={setCatName} placeholder={t('e.g. Beverages')} autoFocus onSubmitEditing={addCategory} />
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { gap: space.md },
  barcode: { alignItems: 'center', padding: space.sm, borderRadius: radius.md, backgroundColor: colors.white, boxShadow: shadows.inset },
  saveBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});

export default function ProductEditor() {
  return (
    <Guard perm="productsEdit" title={t('Product')}>
      <ProductEditorInner />
    </Guard>
  );
}
