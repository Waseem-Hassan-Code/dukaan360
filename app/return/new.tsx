import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeOutLeft } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, layoutTransition, radius, shadows, space } from '@/theme';
import {
  Backdrop,
  Chip,
  Clay,
  ClaySwitch,
  ClayButton,
  Divider,
  EmptyState,
  Field,
  Header,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Stepper,
  Text,
  useToast,
} from '@/components/ui';
import { PartyAvatar, PartyPicker } from '@/components/parties/PartyBits';
import { PaymentMethodPicker } from '@/components/PaymentMethodPicker';
import { useDb, useQuery } from '@/db/hooks';
import { getParty } from '@/db/parties';
import { listProducts } from '@/db/products';
import { getPurchase } from '@/db/purchases';
import { getSale } from '@/db/sales';
import { completeReturn, returnablePurchaseLines, returnableSaleLines, returnTotals, type ReturnLineInput } from '@/db/returns';
import type { PaymentMethod, Product, ReturnSide } from '@/db/types';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { customerWord } from '@/lib/business';
import { newLineKey, priceFor } from '@/lib/cart';
import { formatMoney, formatQty, moneyToInput, parseMoney, roundQty } from '@/lib/money';
import { toCartProduct } from '@/db/types';
import { Guard } from '@/components/staff/Guard';

type Line = ReturnLineInput & { key: string; max: number | null };

const REASONS = ['Damaged', 'Expired', 'Wrong item', 'Not needed', 'Quality issue'];

function NewReturnInner() {
  const params = useLocalSearchParams<{ saleId?: string; purchaseId?: string; side?: ReturnSide }>();
  const saleId = params.saleId ? Number(params.saleId) : null;
  const purchaseId = params.purchaseId ? Number(params.purchaseId) : null;
  const side: ReturnSide = purchaseId ? 'purchase' : saleId ? 'sale' : params.side ?? 'sale';
  const fromBill = saleId != null || purchaseId != null;
  const db = useDb();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { settings, money } = useSettings();
  const word = customerWord(settings.businessType);

  const [lines, setLines] = useState<Line[]>([]);
  const [partyId, setPartyId] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const [refund, setRefund] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The bill being returned against.
  const { data: bill } = useQuery(
    async (d) => {
      if (saleId) {
        const s = await getSale(d, saleId);
        return { number: s?.number ?? '', partyId: s?.partyId ?? null, lines: await returnableSaleLines(d, saleId) };
      }
      if (purchaseId) {
        const p = await getPurchase(d, purchaseId);
        return { number: p?.number ?? '', partyId: p?.partyId ?? null, lines: await returnablePurchaseLines(d, purchaseId) };
      }
      return null;
    },
    [saleId, purchaseId],
    ['returns'],
  );

  useEffect(() => {
    if (!bill) return;
    setPartyId(bill.partyId);
    setLines(
      bill.lines
        .filter((l) => l.qty - l.returned > 0)
        .map((l) => ({
          key: String(l.sourceItemId),
          sourceItemId: l.sourceItemId,
          productId: l.productId,
          name: l.name,
          unit: l.unit,
          qty: 0,
          unitPrice: l.unitPrice,
          unitTax: l.unitTax,
          costPrice: l.costPrice,
          factor: l.factor,
          restock: true,
          max: roundQty(l.qty - l.returned),
        })),
    );
  }, [bill]);

  const { data: party } = useQuery((d) => (partyId ? getParty(d, partyId) : Promise.resolve(null)), [partyId], ['parties']);
  const { data: results } = useQuery(
    (d) => (!fromBill && search.trim() ? listProducts(d, { search, limit: 8 }) : Promise.resolve([] as Product[])),
    [search, fromBill],
    ['products'],
  );

  const t = useMemo(() => returnTotals(lines, settings.decimals), [lines, settings.decimals]);
  const walkIn = side === 'sale' && party == null;
  const refundValue = walkIn ? t.total : (parseMoney(refund) ?? 0);
  const onAccount = Math.max(0, t.total - refundValue);

  const add = (p: Product) => {
    setSearch('');
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i >= 0) return ls.map((l, n) => (n === i ? { ...l, qty: roundQty(l.qty + 1) } : l));
      const price =
        side === 'purchase' ? p.costPrice : priceFor(toCartProduct(p), party?.priceTier ?? 'retail', 1).price;
      return [
        ...ls,
        { key: newLineKey(), productId: p.id, name: p.name, unit: p.unit, qty: 1, unitPrice: price, unitTax: 0, costPrice: p.costPrice, restock: true, max: null },
      ];
    });
  };

  const patch = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const save = async () => {
    if (side === 'purchase' && !party) {
      setPicking(true);
      return;
    }
    if (t.lines.length === 0) {
      errorFeedback();
      setError('Set the quantity being returned');
      return;
    }
    if (!walkIn && refund.trim() && parseMoney(refund) == null) {
      errorFeedback();
      setError('Enter a valid amount');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = await completeReturn(db, {
        side,
        saleId,
        purchaseId,
        partyId: party?.id ?? null,
        lines,
        refunded: refundValue,
        refundMethod: method,
        reason: reason ?? undefined,
        note,
        decimals: settings.decimals,
        numberPrefix: settings.returnPrefix,
      });
      successFeedback();
      router.replace({ pathname: '/return/[id]', params: { id: String(id), fresh: '1' } });
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? e.message : 'Could not save');
      setSaving(false);
    }
  };

  const title = side === 'sale' ? 'Customer return' : 'Return to supplier';

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title={title} subtitle={bill?.number ? `Against ${bill.number}` : 'Without a bill'} back />

        {/* Who */}
        <Animated.View entering={enterItem(0)}>
          <PressableScale
            onPress={fromBill ? undefined : () => setPicking(true)}
            pressedScale={fromBill ? 1 : 0.98}
            accessibilityLabel={side === 'sale' ? `Choose ${word.toLowerCase()}` : 'Choose supplier'}
          >
            <Clay rounded="xl">
              {party ? (
                <Row gap={space.md}>
                  <PartyAvatar name={party.name} id={party.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{party.name}</Text>
                    <Text variant="caption" tone="muted">
                      {side === 'sale' ? 'The return is credited to their account' : 'Reduces what you owe them'}
                    </Text>
                  </View>
                </Row>
              ) : (
                <Row gap={space.md}>
                  <Icon name={side === 'sale' ? 'walk' : 'truck-delivery-outline'} size={26} color={colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{side === 'sale' ? `Walk-in ${word.toLowerCase()}` : 'Choose supplier'}</Text>
                    <Text variant="caption" tone="muted">
                      {side === 'sale' ? (fromBill ? 'Refunded in full' : 'Tap to credit an account instead') : 'Required'}
                    </Text>
                  </View>
                  {!fromBill ? <Icon name="chevron-right" color={colors.faint} /> : null}
                </Row>
              )}
            </Clay>
          </PressableScale>
        </Animated.View>

        {!fromBill ? (
          <Animated.View entering={enterItem(1)} style={{ gap: space.sm }}>
            <Field value={search} onChangeText={setSearch} placeholder="Search product to return" icon="magnify" autoCorrect={false} />
            {results && results.length > 0 ? (
              <Clay rounded="lg" padded={false} style={{ overflow: 'hidden' }}>
                {results.map((p, i) => (
                  <PressableScale key={p.id} onPress={() => add(p)} pressedScale={0.98} accessibilityLabel={`Add ${p.name}`}>
                    {i > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                    <Row style={styles.result}>
                      <Icon name="plus-circle-outline" color={colors.plum} />
                      <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
                        {p.name}
                      </Text>
                    </Row>
                  </PressableScale>
                ))}
              </Clay>
            ) : null}
          </Animated.View>
        ) : null}

        {lines.length === 0 ? (
          <Clay rounded="xl">
            <EmptyState
              icon="keyboard-return"
              title={fromBill ? 'Everything on this bill was already returned' : 'No items yet'}
              message={fromBill ? undefined : 'Search the products being returned.'}
            />
          </Clay>
        ) : (
          <Clay rounded="xl" style={{ gap: space.sm }}>
            <Text variant="subheading">Items</Text>
            {lines.map((l, i) => (
              <Animated.View key={l.key} entering={enterItem(i)} exiting={FadeOutLeft.duration(160)} layout={layoutTransition}>
                {i > 0 ? <Divider /> : null}
                <View style={{ gap: 6, opacity: fromBill && l.qty === 0 ? 0.65 : 1 }}>
                  <Row style={{ alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{l.name}</Text>
                      <Text variant="caption" tone="muted">
                        {formatMoney(l.unitPrice, money)} each{l.max != null ? ` · up to ${formatQty(l.max)} ${l.unit}` : ''}
                      </Text>
                    </View>
                    {!fromBill ? (
                      <IconButton icon="close" size={30} accessibilityLabel={`Remove ${l.name}`} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
                    ) : null}
                  </Row>
                  <Row>
                    <Stepper
                      value={l.qty}
                      min={0}
                      step={['kg', 'l', 'm'].includes(l.unit) ? 0.5 : 1}
                      onChange={(q) => patch(l.key, { qty: l.max != null ? Math.min(q, l.max) : q })}
                    />
                    <Text variant="caption" tone="muted" style={{ flex: 1 }}>
                      {l.unit}
                    </Text>
                    {l.qty > 0 ? <Text variant="amount">{formatMoney(Math.round(l.unitPrice * l.qty), money)}</Text> : null}
                  </Row>
                  {side === 'sale' && l.qty > 0 ? (
                    <Row>
                      <Text variant="caption" tone="soft" style={{ flex: 1 }}>
                        {l.restock ? 'Back on the shelf (adds to stock)' : 'Damaged: not added to stock'}
                      </Text>
                      <ClaySwitch value={l.restock !== false} onChange={(v) => patch(l.key, { restock: v })} accessibilityLabel={`Restock ${l.name}`} />
                    </Row>
                  ) : null}
                </View>
              </Animated.View>
            ))}
          </Clay>
        )}

        {t.lines.length > 0 ? (
          <Animated.View entering={enterUp()} style={{ gap: space.md }}>
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                Reason
              </Text>
              <Row style={{ flexWrap: 'wrap' }}>
                {REASONS.map((r) => (
                  <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(reason === r ? null : r)} color={colors.plum} />
                ))}
              </Row>
            </View>

            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="bodyStrong">Value of goods returned</Text>
                <Text variant="amount">{formatMoney(t.total, money)}</Text>
              </Row>
              {walkIn ? (
                <Text variant="caption" tone="muted">
                  Walk-in returns are refunded in full.
                </Text>
              ) : (
                <>
                  <Field
                    label={side === 'sale' ? 'Refund now (cash back)' : 'Received back from supplier now'}
                    value={refund}
                    onChangeText={(v) => {
                      setRefund(v);
                      setError(null);
                    }}
                    keyboardType="decimal-pad"
                    prefix={settings.currency}
                    placeholder="0 (adjust in account)"
                  />
                  <Row style={{ flexWrap: 'wrap' }}>
                    <ClayButton label="All in account" size="sm" variant="neutral" onPress={() => setRefund('')} />
                    <ClayButton label="Full amount" size="sm" variant="neutral" onPress={() => setRefund(moneyToInput(t.total, settings.decimals))} />
                  </Row>
                  {onAccount > 0 ? (
                    <Text variant="caption" tone={side === 'sale' ? 'success' : 'teal'}>
                      {formatMoney(onAccount, money)} {side === 'sale' ? 'comes off what they owe you' : 'comes off what you owe them'}
                    </Text>
                  ) : null}
                </>
              )}
              {refundValue > 0 ? <PaymentMethodPicker value={method} onChange={setMethod} accent={colors.plum} /> : null}
            </Clay>
            <Field label="Note (optional)" value={note} onChangeText={setNote} />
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
          label={side === 'purchase' && !party ? 'Choose supplier' : `Save return · ${formatMoney(t.total, money)}`}
          icon="keyboard-return"
          size="lg"
          onPress={save}
          loading={saving}
          disabled={t.lines.length === 0 && !(side === 'purchase' && !party)}
          full
        />
      </View>

      <PartyPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setPicking(false);
          setPartyId(p?.id ?? null);
        }}
        kind={side === 'sale' ? 'customer' : 'supplier'}
        money={money}
        allowWalkIn={side === 'sale'}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 720, width: '100%', alignSelf: 'center' },
  result: { paddingHorizontal: space.lg, paddingVertical: space.md },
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

export default function NewReturn() {
  return (
    <Guard perm="returns" title="Return">
      <NewReturnInner />
    </Guard>
  );
}
