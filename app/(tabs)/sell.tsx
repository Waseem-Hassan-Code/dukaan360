import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, radius, shadows, space, SPRING } from '@/theme';
import {
  Chip,
  ChipRow,
  ClayButton,
  ClayTint,
  EmptyState,
  Field,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Segmented,
  Sheet,
  Page,
  TAB_BAR_SPACE,
  Text,
  useToast,
  useConfirm,
} from '@/components/ui';
import { ProductTile } from '@/components/pos/ProductTile';
import { CartPanel } from '@/components/pos/CartPanel';
import { CartDiscountEditor, LineEditor } from '@/components/pos/Editors';
import { PartyPicker } from '@/components/parties/PartyBits';
import { SaveOrderSheet } from '@/components/orders/SaveOrderSheet';
import { customerWord } from '@/lib/business';
import { useDb, useQuery } from '@/db/hooks';
import { listProducts, lookupCode } from '@/db/products';
import { listCategories } from '@/db/categories';
import { toCartProduct, type Product, type ProductPack } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { scanFeedback, tapFeedback, warningFeedback } from '@/state/feedback';
import { cleanScan } from '@/lib/barcode';
import { computeCart, type SaleKind } from '@/lib/cart';
import { formatMoney, formatQty } from '@/lib/money';
import { formatDateTime } from '@/lib/dates';
import { useStaff } from '@/state/staff';
import { t } from '@/i18n';

export default function Sell() {
  const staff = useStaff();
  const db = useDb();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  const { settings, money, pricing, locale } = useSettings();
  const cart = useCart();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const scannerInput = useRef<RNTextInput>(null);
  const [wedge, setWedge] = useState('');

  const { data: products } = useQuery(
    (d) => listProducts(d, { search, categoryId, limit: 300 }),
    [search, categoryId],
    ['products', 'categories'],
  );
  const { data: categories } = useQuery((d) => listCategories(d), [], ['categories', 'products']);

  // Keep the hardware-scanner input focused while this tab is visible.
  useFocusEffect(
    useCallback(() => {
      if (!settings.hardwareScanner || !settings.useBarcodes) return;
      const timer = setTimeout(() => scannerInput.current?.focus(), 300);
      return () => clearTimeout(timer);
    }, [settings.hardwareScanner, settings.useBarcodes]),
  );

  const inCart = useMemo(() => {
    const m = new Map<number, number>();
    // In base units, so a carton counts as its 24 pieces.
    for (const l of cart.cart.lines) m.set(l.product.id, (m.get(l.product.id) ?? 0) + l.qty * (l.product.factor ?? 1));
    return m;
  }, [cart.cart.lines]);

  const addProduct = useCallback(
    (p: Product, viaScan = false, pack: ProductPack | null = null) => {
      if (viaScan) scanFeedback();
      else tapFeedback();
      const already = inCart.get(p.id) ?? 0;
      const adding = pack ? pack.factor : 1;
      if (settings.warnOutOfStock && p.trackStock && already + adding > p.stockQty) {
        warningFeedback();
        toast.show(
          p.stockQty <= 0 ? t('{name} is out of stock', { name: p.name }) : t('Only {qty} {unit} of {name} in stock', { qty: formatQty(p.stockQty), unit: p.unit, name: p.name }),
          'warning',
        );
      } else if (viaScan) {
        toast.show(pack ? t('Added {name} of {name2}', { name: pack.name, name2: p.name }) : t('Added {name}', { name: p.name }), 'success', 'barcode-scan');
      }
      cart.add(toCartProduct(p, pack?.id ?? null));
    },
    [cart, inCart, settings.warnOutOfStock, toast],
  );

  /** Typed or scanned code: add the exact match, otherwise keep it as a search. */
  const submitCode = useCallback(
    async (raw: string, fromWedge = false) => {
      const code = cleanScan(raw);
      if (!code) return;
      const hit = await lookupCode(db, code);
      if (hit) {
        addProduct(hit.product, true, hit.pack);
        if (!fromWedge) setSearch('');
      } else if (fromWedge) {
        warningFeedback();
        toast.show(t('No product with code {code}', { code }), 'warning');
      }
    },
    [db, addProduct, toast],
  );

  const charge = () => {
    if (cart.totals.lines.length === 0) return;
    setCartOpen(false);
    router.push('/checkout');
  };

  const confirmClear = () =>
    confirm({
      title: t('Clear the cart?'),
      message: t('All items in this sale will be removed.'),
      confirmLabel: t('Clear'),
      tone: 'danger',
      icon: 'cart-remove',
    }).then((ok) => {
      if (!ok) return;
      cart.clear();
      setCartOpen(false);
    });

  const hold = () => {
    cart.hold();
    setCartOpen(false);
    toast.show(t('Sale put on hold'), 'info', 'pause-circle-outline');
  };

  const editingLine = cart.totals.lines.find((l) => l.key === editKey) ?? null;
  const editingCartLine = cart.cart.lines.find((l) => l.key === editKey) ?? null;
  const gridWidth = wide ? width - 400 : width;
  const columns = Math.max(2, Math.min(6, Math.floor((gridWidth - space.lg * 2) / 170)));
  const kindColor = cart.cart.kind === 'wholesale' ? colors.teal : colors.primary;

  const header = (
    <View style={{ gap: space.md }}>
      <Animated.View entering={enterUp()} style={[styles.headerRow, { paddingTop: insets.top + space.sm }]}>
        <View style={{ flex: 1 }}>
          <Text variant="title">{t('Sell')}</Text>
          <Text variant="label" tone="muted" numberOfLines={1}>
            {cart.cart.party ? `${cart.cart.party.name} · ` : ''}
            {cart.cart.kind === 'wholesale' ? t('Wholesale prices') : t('Retail prices, bulk tiers apply')}
          </Text>
        </View>
        <IconButton
          icon={cart.cart.party ? 'account-check' : 'account-plus-outline'}
          tint={cart.cart.party ? colors.teal : undefined}
          accessibilityLabel={t('Choose customer account')}
          onPress={() => setCustomerOpen(true)}
        />
        <IconButton
          icon="pause-circle-outline"
          accessibilityLabel={t('Held sales: {length}', { length: cart.held.length })}
          onPress={() => setHeldOpen(true)}
          badge={cart.held.length}
        />
      </Animated.View>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Segmented<SaleKind>
          options={[
            { value: 'retail', label: t('Retail'), icon: 'storefront-outline' },
            { value: 'wholesale', label: t('Wholesale'), icon: 'truck-outline' },
          ]}
          value={cart.cart.kind}
          onChange={cart.setKind}
          color={kindColor}
        />
        <Field
          value={search}
          onChangeText={setSearch}
          placeholder={settings.useBarcodes ? t('Search name, SKU or barcode') : t('Search name or item code')}
          icon="magnify"
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={(e) => submitCode(e.nativeEvent.text)}
          right={
            settings.useBarcodes ? (
            <PressableScale
              onPress={() => router.push({ pathname: '/scanner', params: { mode: 'sell' } })}
              accessibilityLabel={t('Scan barcode with camera')}
              haptic
              hitSlop={8}
            >
              <View style={[styles.scanBtn, { backgroundColor: kindColor }]}>
                <Icon name="barcode-scan" size={20} color={colors.white} />
              </View>
            </PressableScale>
            ) : undefined
          }
        />
        {settings.hardwareScanner && settings.useBarcodes ? (
          <PressableScale onPress={() => scannerInput.current?.focus()} accessibilityLabel={t('Focus the hardware scanner input')}>
            <Row style={styles.wedge}>
              <Icon name="barcode" size={18} color={colors.teal} />
              <Text variant="caption" tone="teal" style={{ flex: 1 }}>
                {t('Bluetooth / USB scanner ready. Scan any product.')}
              </Text>
              <RNTextInput
                ref={scannerInput}
                value={wedge}
                onChangeText={setWedge}
                showSoftInputOnFocus={false}
                autoFocus
                blurOnSubmit={false}
                autoCorrect={false}
                autoCapitalize="none"
                onSubmitEditing={(e) => {
                  const v = e.nativeEvent.text;
                  setWedge('');
                  submitCode(v, true);
                }}
                style={styles.wedgeInput}
                accessibilityLabel={t('Hardware scanner input')}
              />
            </Row>
          </PressableScale>
        ) : null}
      </View>
      <ChipRow>
        <Chip label={t('All')} selected={categoryId == null} onPress={() => setCategoryId(null)} color={kindColor} />
        {categories?.map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            dot={c.color}
            selected={categoryId === c.id}
            onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
            color={c.color}
          />
        ))}
      </ChipRow>
    </View>
  );

  const grid = (
    <FlatList
      key={columns}
      data={products ?? []}
      numColumns={columns}
      keyExtractor={(p) => String(p.id)}
      ListHeaderComponent={header}
      ListHeaderComponentStyle={{ marginBottom: space.sm }}
      columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.lg }}
      contentContainerStyle={{ gap: space.md, paddingBottom: TAB_BAR_SPACE + insets.bottom + (wide ? 0 : 90) }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      initialNumToRender={18}
      renderItem={({ item, index }) => (
        <Animated.View entering={enterItem(index)} style={{ flex: 1 / columns }}>
          <ProductTile
            product={item}
            kind={cart.cart.kind}
            money={money}
            inCart={inCart.get(item.id) ?? 0}
            onAdd={addProduct}
            onAddPack={(p, pack) => addProduct(p, false, pack)}
            onLongPress={(p) => router.push({ pathname: '/product/[id]', params: { id: String(p.id) } })}
          />
        </Animated.View>
      )}
      ListEmptyComponent={
        products ? (
          <EmptyState
            icon={search ? 'magnify-close' : 'package-variant'}
            title={search ? t('No matches') : t('No products yet')}
            message={search ? (settings.useBarcodes ? t('Try another name or scan the barcode.') : t('Try another name or item code.')) : t('Add products to start selling.')}
            action={search ? undefined : t('Add product')}
            onAction={() => router.push({ pathname: '/product/[id]', params: { id: 'new' } })}
          />
        ) : null
      }
    />
  );

  const panel = (
    <CartPanel
      onEditLine={setEditKey}
      onDiscount={() => setDiscountOpen(true)}
      onCharge={charge}
      onHold={hold}
      onClear={confirmClear}
      onCustomer={() => setCustomerOpen(true)}
      onSaveOrder={() => {
        setCartOpen(false);
        setSaveOpen(true);
      }}
    />
  );

  return (
    <Page>
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>{grid}</View>
          <View style={[styles.side, { paddingTop: insets.top + space.lg, paddingBottom: TAB_BAR_SPACE + insets.bottom }]}>
            <ScrollView contentContainerStyle={{ paddingBottom: space.lg }} showsVerticalScrollIndicator={false}>
              {panel}
            </ScrollView>
          </View>
        </View>
      ) : (
        <>
          {grid}
          {cart.totals.lineCount > 0 ? (
            <Animated.View
              entering={SlideInDown.springify().damping(SPRING.snappy.damping).stiffness(SPRING.snappy.stiffness)}
              exiting={SlideOutDown.duration(200)}
              style={[styles.cartBarHost, { bottom: TAB_BAR_SPACE + insets.bottom - space.md }]}
            >
              <PressableScale onPress={() => setCartOpen(true)} haptic pressedScale={0.97} accessibilityLabel={t('Open cart')}>
                <ClayTint color={colors.ink} rounded="lg" strength={0.7}>
                  <Row style={styles.cartBar}>
                    <View style={styles.cartCount}>
                      <Text variant="bodyStrong" color={colors.ink}>
                        {formatQty(cart.totals.itemCount)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="label" color="rgba(255,255,255,0.75)">
                        {cart.cart.kind === 'wholesale' ? t('Wholesale cart') : t('Cart')}
                      </Text>
                      <Text variant="subheading" color={colors.white}>
                        {formatMoney(cart.totals.total, money)}
                      </Text>
                    </View>
                    <Text variant="bodyStrong" color={colors.white}>
                      {t('View')}
                    </Text>
                    <Icon name="chevron-up" color={colors.white} />
                  </Row>
                </ClayTint>
              </PressableScale>
            </Animated.View>
          ) : null}
          <Sheet visible={cartOpen} onClose={() => setCartOpen(false)}>
            {panel}
          </Sheet>
        </>
      )}

      <LineEditor
        line={editingLine}
        discount={editingCartLine?.discount ?? null}
        money={money}
        product={editingCartLine?.product ?? null}
        kind={cart.cart.kind}
        onSwitchUnit={(packId) => {
          if (editKey) cart.switchUnit(editKey, packId);
        }}
        onClose={() => setEditKey(null)}
        onRemove={() => {
          if (editKey) cart.remove(editKey);
          setEditKey(null);
        }}
        onSave={async (patch) => {
          if (!editKey) return;
          const before = editingCartLine;
          const sameDiscount = JSON.stringify(patch.discount ?? null) === JSON.stringify(before?.discount ?? null);
          if (patch.discount && !sameDiscount && !(await staff.allow('discount', t('Discount on {name}', { name: before?.product.name ?? t('an item') })))) return;
          if (patch.priceOverride != null && patch.priceOverride !== (before?.priceOverride ?? null)) {
            if (!(await staff.allow('priceOverride', t('New price for {name}', { name: before?.product.name ?? t('an item') })))) return;
          }
          cart.patchLine(editKey, patch);
          setEditKey(null);
        }}
      />
      <CartDiscountEditor
        visible={discountOpen}
        current={cart.cart.discount}
        money={money}
        onClose={() => setDiscountOpen(false)}
        onSave={async (d) => {
          if (d && !(await staff.allow('discount', t('Discount on the whole bill')))) return;
          cart.setDiscount(d);
          setDiscountOpen(false);
        }}
      />
      <SaveOrderSheet visible={saveOpen} onClose={() => setSaveOpen(false)} />
      <PartyPicker
        visible={customerOpen}
        onClose={() => setCustomerOpen(false)}
        onPick={(p) => {
          setCustomerOpen(false);
          cart.setParty(p ? { id: p.id, name: p.name, phone: p.phone, priceTier: p.priceTier, creditLimit: p.creditLimit } : null);
          if (p) toast.show(p.priceTier === 'wholesale' ? t('{name}: wholesale prices', { name: p.name }) : t('{name}: retail prices', { name: p.name }), 'info', 'account-check');
        }}
        kind="customer"
        money={money}
        allowWalkIn
        title={t('Choose {word}', { word: t(customerWord(settings.businessType)).toLowerCase() })}
      />
      <Sheet visible={heldOpen} onClose={() => setHeldOpen(false)} title={t('Held sales')} subtitle={t('Sales put aside to finish later')}>
        {cart.held.length === 0 ? (
          <EmptyState icon="pause-circle-outline" title={t('Nothing on hold')} message={t('Use Hold in the cart to serve another customer first.')} />
        ) : (
          cart.held.map((h, i) => {
            const k = computeCart(h.state, pricing);
            return (
              <Animated.View key={h.id} entering={enterItem(i)} style={styles.heldRow}>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{h.label}</Text>
                  <Text variant="caption" tone="muted">
                    {t('{dateTime} · {qty} items · {money}', { dateTime: formatDateTime(h.savedAt, locale), qty: formatQty(k.itemCount), money: formatMoney(k.total, money) })}
                  </Text>
                </View>
                <IconButton
                  icon="trash-can-outline"
                  size={38}
                  color={colors.danger}
                  accessibilityLabel={t('Delete held sale {label}', { label: h.label })}
                  onPress={() => cart.dropHeld(h.id)}
                />
                <ClayButton
                  label={t('Resume')}
                  size="sm"
                  onPress={() => {
                    cart.resume(h.id);
                    setHeldOpen(false);
                  }}
                />
              </Animated.View>
            );
          })
        )}
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  scanBtn: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  wedge: {
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.tealSoft,
  },
  wedgeInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  side: {
    width: 400,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderBottomLeftRadius: radius.xl,
    boxShadow: shadows.raised,
  },
  cartBarHost: { position: 'absolute', left: space.lg, right: space.lg },
  cartBar: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  cartCount: {
    minWidth: 40,
    height: 40,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
});
