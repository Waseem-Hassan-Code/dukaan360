import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, radius, shadows, space } from '@/theme';
import {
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
} from '@/components/ui';
import { BarcodeView } from '@/components/BarcodeView';
import { StockAdjustSheet } from '@/components/products/StockAdjustSheet';
import { useDb, useQuery } from '@/db/hooks';
import { createProduct, getProduct, listMovements, nextInternalBarcode, removeProduct, updateProduct } from '@/db/products';
import { createCategory, listCategories } from '@/db/categories';
import { UNITS, type ProductInput, type StockReason } from '@/db/types';
import { useSettings } from '@/state/settings';
import { takeScan } from '@/state/scanBus';
import { successFeedback, warningFeedback } from '@/state/feedback';
import { barcodeKind, cleanScan } from '@/lib/barcode';
import { formatMoney, formatPercent, formatQty, moneyToInput, parseMoney, parseQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';

const REASON_LABEL: Record<StockReason, string> = {
  opening: 'Opening stock',
  sale: 'Sold',
  received: 'Received',
  damaged: 'Damaged',
  count: 'Stock count',
  returned: 'Returned',
  adjustment: 'Correction',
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
};

export default function ProductEditor() {
  const params = useLocalSearchParams<{ id: string; barcode?: string }>();
  const isNew = params.id === 'new';
  const productId = isNew ? null : Number(params.id);
  const db = useDb();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { settings, money, locale } = useSettings();
  const [form, setForm] = useState<Form>({ ...EMPTY, barcode: params.barcode ?? '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');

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
    });
  }, [product, loadedId, settings.decimals]);

  // A code coming back from the scanner.
  useFocusEffect(
    useCallback(() => {
      const code = takeScan('product');
      if (code) setForm((f) => ({ ...f, barcode: cleanScan(code) }));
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

  const save = async () => {
    const e: Partial<Record<keyof Form, string>> = {};
    const retail = parseMoney(form.retail);
    const cost = form.cost.trim() ? parseMoney(form.cost) : 0;
    const wholesale = form.wholesale.trim() ? parseMoney(form.wholesale) : null;
    const wsMin = form.wsMin.trim() ? parseQty(form.wsMin) : 0;
    const opening = form.opening.trim() ? parseQty(form.opening) : 0;
    const reorder = form.reorder.trim() ? parseQty(form.reorder) : 0;
    const tax = form.customTax ? parseQty(form.taxRate) : null;
    if (!form.name.trim()) e.name = 'Name is required';
    if (retail == null || retail < 0) e.retail = 'Enter the selling price';
    if (cost == null || cost < 0) e.cost = 'Enter a valid cost';
    if (form.wholesale.trim() && (wholesale == null || wholesale < 0)) e.wholesale = 'Enter a valid price';
    if (wsMin == null || wsMin < 0) e.wsMin = 'Enter a valid quantity';
    if (opening == null) e.opening = 'Enter a valid quantity';
    if (reorder == null || reorder < 0) e.reorder = 'Enter a valid quantity';
    if (form.customTax && (tax == null || tax < 0 || tax > 100)) e.taxRate = 'Enter 0–100';
    if (Object.keys(e).length) {
      warningFeedback();
      setErrors(e);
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
    };
    setSaving(true);
    try {
      if (isNew) await createProduct(db, input, opening ?? 0);
      else if (productId) await updateProduct(db, productId, input);
      successFeedback();
      toast.show(isNew ? 'Product added' : 'Product saved');
      router.back();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save';
      if (/barcode/i.test(msg)) setErrors({ barcode: msg });
      else toast.show(msg, 'danger');
      warningFeedback();
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!productId) return;
    Alert.alert('Remove this product?', 'Products with past sales are archived so receipts stay complete.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const r = await removeProduct(db, productId);
          toast.show(r === 'archived' ? 'Product archived' : 'Product deleted', 'info');
          router.back();
        },
      },
    ]);
  };

  const addCategory = async () => {
    if (!catName.trim()) return;
    const id = await createCategory(db, catName);
    set('categoryId', id);
    setCatName('');
    setCatOpen(false);
  };

  const kind = form.barcode ? barcodeKind(form.barcode) : null;
  const defaultTax = settings.taxEnabled ? `${settings.taxLabel} ${formatPercent(settings.taxRate)}` : 'No tax';

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header
          title={isNew ? 'New product' : 'Edit product'}
          back
          right={!isNew ? <IconButton icon="trash-can-outline" color={colors.danger} accessibilityLabel="Remove product" onPress={remove} /> : null}
        />

        {!isNew && product ? (
          <Animated.View entering={enterItem(0)}>
            <Clay rounded="xl" style={{ gap: space.md }}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text variant="label" tone="muted">
                    In stock
                  </Text>
                  <Text variant="title">
                    {product.trackStock ? `${formatQty(product.stockQty)} ${product.unit}` : 'Not tracked'}
                  </Text>
                </View>
                {product.trackStock ? (
                  <ClayButton label="Adjust" icon="swap-vertical" variant="neutral" size="sm" onPress={() => setStockOpen(true)} />
                ) : null}
              </Row>
              {product.trackStock && product.stockQty <= product.reorderLevel ? (
                <Badge label={product.stockQty <= 0 ? 'Out of stock' : 'Below reorder level'} tone={product.stockQty <= 0 ? 'danger' : 'warning'} icon="alert" />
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
            <Text variant="subheading">Details</Text>
            <Field label="Name" value={form.name} onChangeText={(t) => set('name', t)} placeholder="e.g. Mineral Water 1.5 L" error={errors.name} autoFocus={isNew && !params.barcode} />
            <Field
              label="Barcode"
              value={form.barcode}
              onChangeText={(t) => set('barcode', t)}
              placeholder="Scan, type or generate"
              keyboardType="number-pad"
              error={errors.barcode}
              hint={
                kind === 'other' && form.barcode
                  ? 'Not a standard EAN/UPC code. It will still work for scanning.'
                  : kind && kind !== 'other'
                    ? `${kind.toUpperCase().replace('UPCA', 'UPC-A').replace('EAN', 'EAN-')} · valid`
                    : undefined
              }
              right={
                <Row gap={6}>
                  <IconButton
                    icon="barcode-scan"
                    size={36}
                    accessibilityLabel="Scan barcode"
                    onPress={() => router.push({ pathname: '/scanner', params: { mode: 'pick', target: 'product' } })}
                  />
                  <IconButton icon="auto-fix" size={36} accessibilityLabel="Generate in-store barcode" onPress={generate} />
                </Row>
              }
            />
            {kind === 'ean13' ? (
              <Animated.View entering={enterUp()} style={styles.barcode}>
                <BarcodeView code={form.barcode} />
              </Animated.View>
            ) : null}
            <Field label="SKU / item code (optional)" value={form.sku} onChangeText={(t) => set('sku', t)} autoCapitalize="characters" />
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                Category
              </Text>
              <Row style={{ flexWrap: 'wrap' }}>
                <Chip label="None" selected={form.categoryId == null} onPress={() => set('categoryId', null)} />
                {categories?.map((c) => (
                  <Chip key={c.id} label={c.name} dot={c.color} color={c.color} selected={form.categoryId === c.id} onPress={() => set('categoryId', c.id)} />
                ))}
                <Chip label="New" icon="plus" onPress={() => setCatOpen(true)} />
              </Row>
            </View>
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                Sold by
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
            <Text variant="subheading">Pricing</Text>
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1 }} label="Cost price" value={form.cost} onChangeText={(t) => set('cost', t)} keyboardType="decimal-pad" error={errors.cost} placeholder="0" />
              <Field containerStyle={{ flex: 1 }} label="Retail price" value={form.retail} onChangeText={(t) => set('retail', t)} keyboardType="decimal-pad" error={errors.retail} placeholder="0" />
            </Row>
            {margin ? (
              <Badge
                label={`Margin ${formatMoney(margin.amount, money)} (${formatPercent(margin.pct)})`}
                tone={margin.amount < 0 ? 'danger' : 'success'}
                icon="trending-up"
              />
            ) : null}
            <Divider />
            <Row>
              <Text variant="bodyStrong" style={{ flex: 1 }}>
                Wholesale
              </Text>
              <Badge label="Bulk tier" tone="teal" icon="truck-outline" />
            </Row>
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1 }} label="Wholesale price" value={form.wholesale} onChangeText={(t) => set('wholesale', t)} keyboardType="decimal-pad" error={errors.wholesale} placeholder="Optional" />
              <Field containerStyle={{ flex: 1 }} label="From quantity" value={form.wsMin} onChangeText={(t) => set('wsMin', t)} keyboardType="decimal-pad" error={errors.wsMin} placeholder="e.g. 12" suffix={form.unit} />
            </Row>
            <Text variant="caption" tone="muted">
              Wholesale sales always get the wholesale price. Retail customers get it too when they buy at least the
              "from quantity" (leave empty to keep it for wholesale only).
            </Text>
            <Divider />
            <Row>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong">Own tax rate</Text>
                <Text variant="caption" tone="muted">
                  Off = default ({defaultTax})
                </Text>
              </View>
              <ClaySwitch value={form.customTax} onChange={(v) => set('customTax', v)} accessibilityLabel="Use own tax rate" />
            </Row>
            {form.customTax ? (
              <Field label="Tax rate" value={form.taxRate} onChangeText={(t) => set('taxRate', t)} keyboardType="decimal-pad" suffix="%" placeholder="0 for tax-free" error={errors.taxRate} />
            ) : null}
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(3)}>
          <Clay rounded="xl" style={styles.card}>
            <Row>
              <View style={{ flex: 1 }}>
                <Text variant="subheading">Track stock</Text>
                <Text variant="caption" tone="muted">
                  Turn off for services or items you never count.
                </Text>
              </View>
              <ClaySwitch value={form.trackStock} onChange={(v) => set('trackStock', v)} accessibilityLabel="Track stock" />
            </Row>
            {form.trackStock ? (
              <Row style={{ alignItems: 'flex-start' }}>
                {isNew ? (
                  <Field containerStyle={{ flex: 1 }} label="Opening stock" value={form.opening} onChangeText={(t) => set('opening', t)} keyboardType="decimal-pad" suffix={form.unit} error={errors.opening} placeholder="0" />
                ) : null}
                <Field containerStyle={{ flex: 1 }} label="Reorder at" value={form.reorder} onChangeText={(t) => set('reorder', t)} keyboardType="decimal-pad" suffix={form.unit} error={errors.reorder} placeholder="0" hint="Alert when stock falls to this" />
              </Row>
            ) : null}
          </Clay>
        </Animated.View>
      </ScrollView>

      <View style={[styles.saveBar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={isNew ? 'Add product' : 'Save changes'} icon="check" size="lg" onPress={save} loading={saving} full />
      </View>

      {product ? <StockAdjustSheet product={product} visible={stockOpen} onClose={() => setStockOpen(false)} /> : null}

      <Sheet
        visible={catOpen}
        onClose={() => setCatOpen(false)}
        title="New category"
        footer={<ClayButton label="Add category" icon="plus" onPress={addCategory} full />}
      >
        <Field value={catName} onChangeText={setCatName} placeholder="e.g. Beverages" autoFocus onSubmitEditing={addCategory} />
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
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});
