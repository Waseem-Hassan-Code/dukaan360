import { useCallback, useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeOutLeft } from 'react-native-reanimated';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, layoutTransition, radius, shadows, space } from '@/theme';
import {
  Backdrop,
  Chip,
  Clay,
  ClayButton,
  Divider,
  EmptyState,
  Field,
  Header,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Text,
  TextInput,
  useToast,
} from '@/components/ui';
import { BalanceText, PartyAvatar, PartyPicker } from '@/components/parties/PartyBits';
import { PaymentMethodPicker } from '@/components/PaymentMethodPicker';
import { useDb, useQuery } from '@/db/hooks';
import { getParty } from '@/db/parties';
import { listProducts, lookupCode } from '@/db/products';
import { completePurchase } from '@/db/purchases';
import type { PaymentMethod, Product, ProductPack } from '@/db/types';
import { useSettings } from '@/state/settings';
import { takeScan } from '@/state/scanBus';
import { errorFeedback, scanFeedback, successFeedback, warningFeedback } from '@/state/feedback';
import { balanceAfterPurchase, computePurchase, quickPayments, type PurchaseLine } from '@/lib/credit';
import { formatMoney, formatQty, moneyToInput, multiply, parseMoney, parseQty } from '@/lib/money';
import { newLineKey } from '@/lib/cart';
import { parseExpiryInput } from '@/lib/expiry';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

type Draft = {
  key: string;
  productId: number;
  name: string;
  /** Unit of this line: the base unit or the pack's name. */
  unit: string;
  baseUnit: string;
  packs: ProductPack[];
  packId: number | null;
  factor: number;
  qtyText: string;
  costText: string;
  trackExpiry: boolean;
  batchText: string;
  expiryText: string;
};

function NewPurchaseInner() {
  const params = useLocalSearchParams<{ partyId?: string }>();
  const db = useDb();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { money, settings } = useSettings();
  const [partyId, setPartyId] = useState<number | null>(params.partyId ? Number(params.partyId) : null);
  const [picking, setPicking] = useState(false);
  const [lines, setLines] = useState<Draft[]>([]);
  const [search, setSearch] = useState('');
  const [discount, setDiscount] = useState('');
  const [paid, setPaid] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [ref, setRef] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: party } = useQuery((d) => (partyId ? getParty(d, partyId) : Promise.resolve(null)), [partyId], ['parties']);
  const { data: results } = useQuery(
    (d) => (search.trim() ? listProducts(d, { search, limit: 8 }) : Promise.resolve([] as Product[])),
    [search],
    ['products'],
  );

  const addProduct = useCallback(
    (p: Product, pack: ProductPack | null = null) => {
      setLines((ls) => {
        const i = ls.findIndex((l) => l.productId === p.id && l.packId === (pack?.id ?? null));
        if (i >= 0) {
          const next = ls.slice();
          const q = parseQty(next[i].qtyText) ?? 0;
          next[i] = { ...next[i], qtyText: String(q + 1) };
          return next;
        }
        const factor = pack?.factor ?? 1;
        return [
          ...ls,
          {
            key: newLineKey(),
            productId: p.id,
            name: p.name,
            unit: pack?.name ?? p.unit,
            baseUnit: p.unit,
            packs: p.packs,
            packId: pack?.id ?? null,
            factor,
            qtyText: '1',
            costText: moneyToInput(multiply(p.costPrice, factor, settings.decimals), settings.decimals),
            trackExpiry: p.trackExpiry,
            batchText: '',
            expiryText: '',
          },
        ];
      });
      setSearch('');
    },
    [settings.decimals],
  );

  /** Bought by the carton instead of by the piece (or back): the cost per unit follows. */
  const switchUnit = (key: string, pack: ProductPack | null) =>
    setLines((ls) =>
      ls.map((l) => {
        if (l.key !== key) return l;
        const factor = pack?.factor ?? 1;
        const cost = parseMoney(l.costText);
        const perBase = cost != null ? cost / l.factor : null;
        return {
          ...l,
          packId: pack?.id ?? null,
          factor,
          unit: pack?.name ?? l.baseUnit,
          costText: perBase != null ? moneyToInput(Math.round(perBase * factor), settings.decimals) : l.costText,
        };
      }),
    );

  const byCode = useCallback(
    async (code: string) => {
      const hit = await lookupCode(db, code);
      if (hit) {
        scanFeedback();
        addProduct(hit.product, hit.pack);
      } else {
        warningFeedback();
        toast.show(t('No product with code {code}. Add it in Stock first.', { code }), 'warning');
      }
    },
    [db, addProduct, toast],
  );

  useFocusEffect(
    useCallback(() => {
      const code = takeScan('purchase');
      if (code) byCode(code);
    }, [byCode]),
  );

  const parsed: PurchaseLine[] = lines.map((l) => ({
    key: l.key,
    productId: l.productId,
    name: l.name,
    unit: l.unit,
    qty: parseQty(l.qtyText) ?? 0,
    unitCost: parseMoney(l.costText) ?? 0,
    packId: l.packId,
    factor: l.factor,
    batchNo: l.batchText.trim() || null,
    expiryDate: parseExpiryInput(l.expiryText),
  }));
  const totals = useMemo(
    () => computePurchase(parsed, parseMoney(discount) ?? 0, settings.decimals),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, discount, settings.decimals],
  );
  const paidValue = parseMoney(paid) ?? 0;
  const previous = party?.balance ?? 0;
  const after = balanceAfterPurchase(previous, totals.total, paidValue);

  const patch = (key: string, p: Partial<Draft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const save = async () => {
    if (!party) {
      setPicking(true);
      return;
    }
    if (totals.lines.length === 0) {
      errorFeedback();
      setError(t('Add at least one item with a quantity'));
      return;
    }
    const badDate = lines.find((l) => l.expiryText.trim() && !parseExpiryInput(l.expiryText));
    if (badDate) {
      errorFeedback();
      setError(t('Check the expiry date of {name} (e.g. 31/03/2027 or 03/2027)', { name: badDate.name }));
      return;
    }
    if (paid.trim() && parseMoney(paid) == null) {
      errorFeedback();
      setError(t('Enter a valid amount paid'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = await completePurchase(db, {
        partyId: party.id,
        lines: parsed,
        discount: parseMoney(discount) ?? 0,
        paid: paidValue,
        paymentMethod: method,
        supplierRef: ref,
        decimals: settings.decimals,
        numberPrefix: settings.purchasePrefix,
      });
      successFeedback();
      router.replace({ pathname: '/purchase/[id]', params: { id: String(id), fresh: '1' } });
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title={t('New purchase')} subtitle={t('Stock received from a supplier')} back />

        <Animated.View entering={enterItem(0)}>
          <PressableScale onPress={() => setPicking(true)} pressedScale={0.98} haptic accessibilityLabel={t('Choose supplier')}>
            <Clay rounded="xl">
              {party ? (
                <Row gap={space.md}>
                  <PartyAvatar name={party.name} id={party.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{party.name}</Text>
                    <Text variant="caption" tone="muted">
                      {t('Supplier · tap to change')}
                    </Text>
                  </View>
                  <BalanceText balance={party.balance} money={money} />
                </Row>
              ) : (
                <Row gap={space.md}>
                  <Icon name="truck-delivery-outline" size={28} color={colors.teal} />
                  <Text variant="bodyStrong" tone="muted" style={{ flex: 1 }}>
                    {t('Choose supplier')}
                  </Text>
                  <Icon name="chevron-right" color={colors.faint} />
                </Row>
              )}
            </Clay>
          </PressableScale>
        </Animated.View>

        <Animated.View entering={enterItem(1)} style={{ gap: space.sm }}>
          <Field
            value={search}
            onChangeText={setSearch}
            placeholder={t('Search product or scan barcode')}
            icon="magnify"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={(e) => {
              const v = e.nativeEvent.text.trim();
              if (v) byCode(v);
            }}
            right={
              settings.useBarcodes ? (
                <IconButton
                  icon="barcode-scan"
                  size={36}
                  tint={colors.teal}
                  accessibilityLabel={t('Scan barcode')}
                  onPress={() => router.push({ pathname: '/scanner', params: { mode: 'pick', target: 'purchase' } })}
                />
              ) : undefined
            }
          />
          {results && results.length > 0 ? (
            <Clay rounded="lg" padded={false} style={{ overflow: 'hidden' }}>
              {results.map((p, i) => (
                <PressableScale key={p.id} onPress={() => addProduct(p)} pressedScale={0.98} accessibilityLabel={t('Add {name}', { name: p.name })}>
                  {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                  <Row style={styles.result}>
                    <Icon name="plus-circle-outline" color={colors.teal} />
                    <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                      {p.name}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t('cost {money}', { money: formatMoney(p.costPrice, money) })}
                    </Text>
                  </Row>
                </PressableScale>
              ))}
            </Clay>
          ) : null}
          {search.trim() && results && results.length === 0 ? (
            <ClayButton
              label={t('Add "{name}" as a new product', { name: search.trim() })}
              icon="package-variant-plus"
              variant="ghost"
              size="sm"
              onPress={() => router.push({ pathname: '/product/[id]', params: { id: 'new' } })}
            />
          ) : null}
        </Animated.View>

        {lines.length === 0 ? (
          <Clay rounded="xl">
            <EmptyState icon="package-variant" title={t('No items yet')} message={t('Search or scan the products on the supplier\'s bill.')} />
          </Clay>
        ) : (
          <Clay rounded="xl" style={{ gap: space.sm }}>
            <Row>
              <Text variant="subheading" style={{ flex: 1 }}>
                {t('Items')}
              </Text>
              <Text variant="caption" tone="muted">
                {t('Qty × cost per unit')}
              </Text>
            </Row>
            {lines.map((l, i) => {
              const line = totals.lines.find((x) => x.key === l.key);
              return (
                <Animated.View key={l.key} entering={enterItem(i)} exiting={FadeOutLeft.duration(160)} layout={layoutTransition}>
                  {i > 0 ? <Divider /> : null}
                  <View style={{ gap: 6 }}>
                    <Row>
                      <Text variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                        {l.name}
                      </Text>
                      <IconButton
                        icon="close"
                        size={30}
                        accessibilityLabel={t('Remove {name}', { name: l.name })}
                        onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                      />
                    </Row>
                    <Row>
                      <View style={styles.cell}>
                        <TextInput
                          value={l.qtyText}
                          onChangeText={(text) => patch(l.key, { qtyText: text })}
                          keyboardType="decimal-pad"
                          selectTextOnFocus
                          style={styles.cellInput}
                          accessibilityLabel={t('Quantity of {name}', { name: l.name })}
                        />
                        <Text variant="caption" tone="muted">
                          {l.unit}
                        </Text>
                      </View>
                      <Text variant="label" tone="muted">
                        ×
                      </Text>
                      <View style={[styles.cell, { flex: 1.4 }]}>
                        <TextInput
                          value={l.costText}
                          onChangeText={(text) => patch(l.key, { costText: text })}
                          keyboardType="decimal-pad"
                          selectTextOnFocus
                          style={styles.cellInput}
                          accessibilityLabel={t('Cost of {name}', { name: l.name })}
                        />
                      </View>
                      <Text variant="amount" style={{ minWidth: 90, textAlign: 'right' }}>
                        {formatMoney(line?.total ?? 0, money)}
                      </Text>
                    </Row>
                    {l.packs.length > 0 ? (
                      <Row style={{ flexWrap: 'wrap' }} gap={6}>
                        {[null, ...l.packs].map((k) => (
                          <Chip
                            key={k?.id ?? 'base'}
                            label={k ? t('{name} of {qty}', { name: k.name, qty: formatQty(k.factor) }) : l.baseUnit}
                            icon={k ? 'package-variant-closed' : 'cube-outline'}
                            selected={l.packId === (k?.id ?? null)}
                            color={colors.teal}
                            onPress={() => switchUnit(l.key, k)}
                          />
                        ))}
                        {l.factor > 1 && line ? (
                          <Text variant="caption" tone="muted" style={{ alignSelf: 'center' }}>
                            = {formatQty(line.qty * l.factor)} {l.baseUnit}
                          </Text>
                        ) : null}
                      </Row>
                    ) : null}
                    {l.trackExpiry ? (
                      <Row>
                        <View style={[styles.cell, { flex: 1 }]}>
                          <Icon name="barcode" size={16} color={colors.muted} />
                          <TextInput
                            value={l.batchText}
                            onChangeText={(text) => patch(l.key, { batchText: text })}
                            placeholder={t('Batch no.')}
                            autoCapitalize="characters"
                            style={styles.cellInput}
                            accessibilityLabel={t('Batch number of {name}', { name: l.name })}
                          />
                        </View>
                        <View style={[styles.cell, { flex: 1.2 }]}>
                          <Icon
                            name="calendar-clock"
                            size={16}
                            color={l.expiryText.trim() && !parseExpiryInput(l.expiryText) ? colors.danger : colors.muted}
                          />
                          <TextInput
                            value={l.expiryText}
                            onChangeText={(text) => patch(l.key, { expiryText: text })}
                            placeholder={t('Expiry DD/MM/YYYY')}
                            keyboardType="numbers-and-punctuation"
                            style={styles.cellInput}
                            accessibilityLabel={t('Expiry date of {name}', { name: l.name })}
                          />
                        </View>
                      </Row>
                    ) : null}
                  </View>
                </Animated.View>
              );
            })}
          </Clay>
        )}

        {lines.length > 0 ? (
          <Animated.View entering={enterUp()} style={{ gap: space.md }}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Field containerStyle={{ flex: 1 }} label={t('Discount')} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" placeholder="0" />
              <Field containerStyle={{ flex: 1 }} label={t('Supplier bill no.')} value={ref} onChangeText={setRef} placeholder={t('Optional')} />
            </Row>

            <Clay rounded="xl" style={{ gap: 6 }}>
              <Line label={t('Bill total')} value={formatMoney(totals.total, money)} strong />
              {party && previous !== 0 ? (
                <Line
                  label={previous < 0 ? t('Previous balance (you owe)') : t('Previous balance (they owe you)')}
                  value={formatMoney(Math.abs(previous), money)}
                />
              ) : null}
              {party && previous < 0 ? <Line label={t('Total payable')} value={formatMoney(totals.total - previous, money)} strong /> : null}
            </Clay>

            <Field
              label={t('Paid now')}
              value={paid}
              onChangeText={(text) => {
                setPaid(text);
                setError(null);
              }}
              keyboardType="decimal-pad"
              prefix={money.currency}
              placeholder={t('0 (all on credit)')}
              variant="heading"
              style={{ fontSize: 20 }}
            />
            <Row style={{ flexWrap: 'wrap' }}>
              {quickPayments(totals.total, previous, 'purchase').map((q) => (
                <ClayButton
                  key={q.label}
                  label={q.amount > 0 ? `${t(q.label)} · ${formatMoney(q.amount, money, { compact: true })}` : t(q.label)}
                  size="sm"
                  variant="neutral"
                  onPress={() => setPaid(q.amount > 0 ? moneyToInput(q.amount, settings.decimals) : '')}
                />
              ))}
            </Row>
            {paidValue > 0 ? <PaymentMethodPicker value={method} onChange={setMethod} accent={colors.teal} /> : null}
            {party ? (
              <Clay rounded="lg" color={after < 0 ? 'rgba(210, 71, 63, 0.10)' : 'rgba(62, 158, 104, 0.12)'} style={styles.after}>
                <Text variant="bodyStrong">{after < 0 ? t('You will owe') : after > 0 ? t('They will owe you') : t('Settled')}</Text>
                <Text variant="heading" color={after < 0 ? colors.danger : colors.success}>
                  {formatMoney(Math.abs(after), money)}
                </Text>
              </Clay>
            ) : null}
            {error ? (
              <Text variant="label" tone="danger">
                {error}
              </Text>
            ) : null}
          </Animated.View>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton
          label={party ? t('Save purchase · {money}', { money: formatMoney(totals.total, money) }) : t('Choose supplier')}
          icon={party ? 'check' : 'truck-delivery-outline'}
          size="lg"
          variant="teal"
          onPress={save}
          loading={saving}
          full
        />
      </View>

      <PartyPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setPicking(false);
          if (p) setPartyId(p.id);
        }}
        kind="supplier"
        money={money}
      />
    </KeyboardAvoidingView>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? 'ink' : 'soft'}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'bodyStrong'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Row>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  result: { paddingHorizontal: space.lg, paddingVertical: space.md },
  cell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
  },
  cellInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
  after: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: {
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

export default function NewPurchase() {
  return (
    <Guard perm="purchases" title={t('New purchase')}>
      <NewPurchaseInner />
    </Guard>
  );
}
