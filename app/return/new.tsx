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
import { t } from '@/i18n';

type Line = ReturnLineInput & { key: string; max: number | null };

const REASONS = [t('Damaged'), t('Expired'), t('Wrong item'), t('Not needed'), t('Quality issue')];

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

  const k = useMemo(() => returnTotals(lines, settings.decimals), [lines, settings.decimals]);
  const walkIn = side === 'sale' && party == null;
  const refundValue = walkIn ? k.total : (parseMoney(refund) ?? 0);
  const onAccount = Math.max(0, k.total - refundValue);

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
    if (k.lines.length === 0) {
      errorFeedback();
      setError(t('Set the quantity being returned'));
      return;
    }
    if (!walkIn && refund.trim() && parseMoney(refund) == null) {
      errorFeedback();
      setError(t('Enter a valid amount'));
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
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
      setSaving(false);
    }
  };

  const title = side === 'sale' ? t('Customer return') : t('Return to supplier');

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title={title} subtitle={bill?.number ? t('Against {number}', { number: bill.number }) : t('Without a bill')} back />

        {/* Who */}
        <Animated.View entering={enterItem(0)}>
          <PressableScale
            onPress={fromBill ? undefined : () => setPicking(true)}
            pressedScale={fromBill ? 1 : 0.98}
            accessibilityLabel={side === 'sale' ? t('Choose {word}', { word: t(word).toLowerCase() }) : t('Choose supplier')}
          >
            <Clay rounded="xl">
              {party ? (
                <Row gap={space.md}>
                  <PartyAvatar name={party.name} id={party.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{party.name}</Text>
                    <Text variant="caption" tone="muted">
                      {side === 'sale' ? t('The return is credited to their account') : t('Reduces what you owe them')}
                    </Text>
                  </View>
                </Row>
              ) : (
                <Row gap={space.md}>
                  <Icon name={side === 'sale' ? 'walk' : 'truck-delivery-outline'} size={26} color={colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{side === 'sale' ? t('Walk-in {word}', { word: t(word).toLowerCase() }) : t('Choose supplier')}</Text>
                    <Text variant="caption" tone="muted">
                      {side === 'sale' ? (fromBill ? t('Refunded in full') : t('Tap to credit an account instead')) : t('Required')}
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
            <Field value={search} onChangeText={setSearch} placeholder={t('Search product to return')} icon="magnify" autoCorrect={false} />
            {results && results.length > 0 ? (
              <Clay rounded="lg" padded={false} style={{ overflow: 'hidden' }}>
                {results.map((p, i) => (
                  <PressableScale key={p.id} onPress={() => add(p)} pressedScale={0.98} accessibilityLabel={t('Add {name}', { name: p.name })}>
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
              title={fromBill ? t('Everything on this bill was already returned') : t('No items yet')}
              message={fromBill ? undefined : t('Search the products being returned.')}
            />
          </Clay>
        ) : (
          <Clay rounded="xl" style={{ gap: space.sm }}>
            <Text variant="subheading">{t('Items')}</Text>
            {lines.map((l, i) => (
              <Animated.View key={l.key} entering={enterItem(i)} exiting={FadeOutLeft.duration(160)} layout={layoutTransition}>
                {i > 0 ? <Divider /> : null}
                <View style={{ gap: 6, opacity: fromBill && l.qty === 0 ? 0.65 : 1 }}>
                  <Row style={{ alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{l.name}</Text>
                      <Text variant="caption" tone="muted">
                        {t('{money} each', { money: formatMoney(l.unitPrice, money) })}{l.max != null ? t(' · up to {qty} {unit}', { qty: formatQty(l.max), unit: l.unit }) : ''}
                      </Text>
                    </View>
                    {!fromBill ? (
                      <IconButton icon="close" size={30} accessibilityLabel={t('Remove {name}', { name: l.name })} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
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
                        {l.restock ? t('Back on the shelf (adds to stock)') : t('Damaged: not added to stock')}
                      </Text>
                      <ClaySwitch value={l.restock !== false} onChange={(v) => patch(l.key, { restock: v })} accessibilityLabel={t('Restock {name}', { name: l.name })} />
                    </Row>
                  ) : null}
                </View>
              </Animated.View>
            ))}
          </Clay>
        )}

        {k.lines.length > 0 ? (
          <Animated.View entering={enterUp()} style={{ gap: space.md }}>
            <View style={{ gap: space.sm }}>
              <Text variant="label" tone="soft">
                {t('Reason')}
              </Text>
              <Row style={{ flexWrap: 'wrap' }}>
                {REASONS.map((r) => (
                  <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(reason === r ? null : r)} color={colors.plum} />
                ))}
              </Row>
            </View>

            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="bodyStrong">{t('Value of goods returned')}</Text>
                <Text variant="amount">{formatMoney(k.total, money)}</Text>
              </Row>
              {walkIn ? (
                <Text variant="caption" tone="muted">
                  {t('Walk-in returns are refunded in full.')}
                </Text>
              ) : (
                <>
                  <Field
                    label={side === 'sale' ? t('Refund now (cash back)') : t('Received back from supplier now')}
                    value={refund}
                    onChangeText={(v) => {
                      setRefund(v);
                      setError(null);
                    }}
                    keyboardType="decimal-pad"
                    prefix={settings.currency}
                    placeholder={t('0 (adjust in account)')}
                  />
                  <Row style={{ flexWrap: 'wrap' }}>
                    <ClayButton label={t('All in account')} size="sm" variant="neutral" onPress={() => setRefund('')} />
                    <ClayButton label={t('Full amount')} size="sm" variant="neutral" onPress={() => setRefund(moneyToInput(k.total, settings.decimals))} />
                  </Row>
                  {onAccount > 0 ? (
                    <Text variant="caption" tone={side === 'sale' ? 'success' : 'teal'}>
                      {formatMoney(onAccount, money)} {side === 'sale' ? t('comes off what they owe you') : t('comes off what you owe them')}
                    </Text>
                  ) : null}
                </>
              )}
              {refundValue > 0 ? <PaymentMethodPicker value={method} onChange={setMethod} accent={colors.plum} /> : null}
            </Clay>
            <Field label={t('Note (optional)')} value={note} onChangeText={setNote} />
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
          label={side === 'purchase' && !party ? t('Choose supplier') : t('Save return · {money}', { money: formatMoney(k.total, money) })}
          icon="keyboard-return"
          size="lg"
          onPress={save}
          loading={saving}
          disabled={k.lines.length === 0 && !(side === 'purchase' && !party)}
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
    <Guard perm="returns" title={t('Return')}>
      <NewReturnInner />
    </Guard>
  );
}
