import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, space } from '@/theme';
import {
  AnimatedNumber,
  Backdrop,
  Badge,
  Clay,
  ClayButton,
  ClayTint,
  Divider,
  Field,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Text,
  useConfirm,
} from '@/components/ui';
import { TotalsBlock } from '@/components/pos/CartPanel';
import { BalanceText, PartyAvatar, PartyPicker } from '@/components/parties/PartyBits';
import { PaymentMethodPicker } from '@/components/PaymentMethodPicker';
import { useDb, useQuery } from '@/db/hooks';
import { completeSale } from '@/db/sales';
import { partyBalance } from '@/db/parties';
import type { PaymentMethod } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { balanceAfterSale, overCreditLimit, quickPayments } from '@/lib/credit';
import { customerWord } from '@/lib/business';
import { formatMoney, moneyToInput, parseMoney } from '@/lib/money';
import { quickCashOptions } from '@/lib/quickCash';
import { t, tn } from '@/i18n';

export default function Checkout() {
  const db = useDb();
  const confirm = useConfirm();
  const insets = useSafeAreaInsets();
  const { totals, cart, clear, setCustomer, setNote, setParty } = useCart();
  const { settings, money } = useSettings();
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cash, setCash] = useState('');
  const [received, setReceived] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(!!cart.customerName || !!cart.note);
  const [picking, setPicking] = useState(false);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const party = cart.party ?? null;
  const word = customerWord(settings.businessType);
  const { data: previous } = useQuery(
    (d) => (party ? partyBalance(d, party.id) : Promise.resolve(0)),
    [party?.id],
    ['parties', 'payments'],
  );
  const prev = previous ?? 0;

  const total = totals.total;
  const accent = cart.kind === 'wholesale' ? colors.teal : colors.primary;

  // Walk-in
  const paidWalkIn = method === 'cash' ? (parseMoney(cash) ?? 0) : total;
  const change = Math.max(0, paidWalkIn - total);
  const short = !party && method === 'cash' && paidWalkIn < total;
  const quick = useMemo(() => quickCashOptions(total, settings.decimals), [total, settings.decimals]);

  // Credit account
  const receivedValue = parseMoney(received) ?? 0;
  const after = balanceAfterSale(prev, total, receivedValue);
  const overLimit = party ? overCreditLimit(party.creditLimit, after) : false;

  const shakeIt = () => {
    errorFeedback();
    shake.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(-6, { duration: 50 }),
      withTiming(0, { duration: 50 }),
    );
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const id = await completeSale(db, totals, {
        kind: cart.kind,
        currency: settings.currency,
        taxMode: settings.taxMode,
        paymentMethod: method,
        paid: party ? receivedValue : paidWalkIn,
        partyId: party?.id ?? null,
        orderId: cart.orderRef?.id ?? null,
        customerName: party ? undefined : cart.customerName,
        note: cart.note,
        numberPrefix: settings.invoicePrefix,
      });
      successFeedback();
      clear();
      router.replace({ pathname: '/receipt/[id]', params: { id: String(id), fresh: '1' } });
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? t(e.message) : t('Could not save the sale'));
      setBusy(false);
    }
  };

  const complete = () => {
    if (totals.lines.length === 0) return router.back();
    if (short) {
      shakeIt();
      setError(cash ? t('Cash received is less than the total. To leave a balance, choose a customer account.') : t('Enter the cash received'));
      return;
    }
    if (party && received.trim() && parseMoney(received) == null) {
      shakeIt();
      setError(t('Enter a valid amount'));
      return;
    }
    if (overLimit && party?.creditLimit != null) {
      confirm({
        title: t('Over the credit limit'),
        message: t('{name} will owe {money}, above their limit of {money2}.', { name: party.name, money: formatMoney(after, money), money2: formatMoney(party.creditLimit, money) }),
        confirmLabel: t('Sell anyway'),
        cancelLabel: t('Go back'),
        tone: 'warning',
        icon: 'account-alert-outline',
      }).then((ok) => {
        if (ok) finish();
      });
      return;
    }
    finish();
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Row>
          <IconButton icon="chevron-down" accessibilityLabel={t('Back to cart')} onPress={() => router.back()} />
          <Text variant="title" style={{ flex: 1 }}>
            {t('Checkout')}
          </Text>
          {cart.orderRef ? <Badge label={cart.orderRef.number} tone="plum" icon="clipboard-check-outline" /> : null}
          {cart.kind === 'wholesale' ? <Badge label={t('Wholesale')} tone="teal" icon="truck-outline" /> : null}
        </Row>

        <Animated.View entering={enterUp()}>
          <ClayTint color={accent} rounded="xl" style={styles.hero}>
            <Text variant="label" color="rgba(255,255,255,0.85)">
              {party ? t('This bill') : t('Amount due')}
            </Text>
            <AnimatedNumber
              value={total}
              format={(v) => formatMoney(v, money)}
              variant="amountLarge"
              color={colors.white}
              numberOfLines={1}
              adjustsFontSizeToFit
            />
            <Text variant="caption" color="rgba(255,255,255,0.8)">
              {tn('{count} line', '{count} lines', totals.lineCount)}
            </Text>
          </ClayTint>
        </Animated.View>

        {/* Who is buying */}
        <Animated.View entering={enterItem(1)}>
          <PressableScale onPress={() => setPicking(true)} pressedScale={0.98} haptic accessibilityLabel={t('Choose {word}', { word: t(word).toLowerCase() })}>
            <Clay rounded="xl">
              {party ? (
                <Row gap={space.md}>
                  <PartyAvatar name={party.name} id={party.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{party.name}</Text>
                    <Text variant="caption" tone="muted">
                      {t('On account · tap to change')}
                    </Text>
                  </View>
                  <BalanceText balance={prev} money={money} />
                </Row>
              ) : (
                <Row gap={space.md}>
                  <View style={styles.walkIcon}>
                    <Icon name="walk" size={22} color={colors.inkSoft} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{t('Walk-in {word}', { word: t(word).toLowerCase() })}</Text>
                    <Text variant="caption" tone="muted">
                      {t('Choose an account to sell on credit or take part payment')}
                    </Text>
                  </View>
                  <Icon name="chevron-right" color={colors.faint} />
                </Row>
              )}
            </Clay>
          </PressableScale>
        </Animated.View>

        <Animated.View entering={enterItem(2)}>
          <Clay rounded="xl" style={{ gap: 4 }}>
            <TotalsBlock totals={totals} money={money} taxLabel={t(settings.taxLabel)} />
            {party ? (
              <>
                <Divider />
                <SumLine label={t('Bill total')} value={formatMoney(total, money)} />
                <SumLine
                  label={prev >= 0 ? t('Previous balance') : t('Advance with you')}
                  value={`${prev < 0 ? '−' : ''}${formatMoney(Math.abs(prev), money)}`}
                />
                <SumLine label={t('Total due')} value={formatMoney(Math.max(0, prev + total), money)} strong />
              </>
            ) : null}
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(3)} style={{ gap: space.sm }}>
          <Text variant="subheading">{t('Payment method')}</Text>
          <PaymentMethodPicker
            value={method}
            onChange={(m) => {
              setMethod(m);
              setError(null);
            }}
            accent={accent}
          />
        </Animated.View>

        {party ? (
          <Animated.View entering={FadeIn.duration(200)} style={[{ gap: space.md }, shakeStyle]}>
            <Field
              label={t('Received now')}
              value={received}
              onChangeText={(text) => {
                setReceived(text);
                setError(null);
              }}
              keyboardType="decimal-pad"
              placeholder={t('0 (all on credit)')}
              prefix={settings.currency}
              variant="heading"
              style={{ fontSize: 22 }}
              error={error}
            />
            <Row style={{ flexWrap: 'wrap' }}>
              {quickPayments(total, prev, 'sale').map((q) => (
                <ClayButton
                  key={q.label}
                  label={q.amount > 0 ? `${t(q.label)} · ${formatMoney(q.amount, money, { compact: true })}` : t(q.label)}
                  size="sm"
                  variant="neutral"
                  onPress={() => {
                    setReceived(q.amount > 0 ? moneyToInput(q.amount, settings.decimals) : '');
                    setError(null);
                  }}
                />
              ))}
            </Row>
            <Clay rounded="lg" color={after > 0 ? 'rgba(210, 71, 63, 0.10)' : 'rgba(62, 158, 104, 0.12)'} style={styles.change}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyStrong" tone={after > 0 ? 'danger' : 'success'}>
                  {after > 0 ? t('Remaining on account') : after < 0 ? t('Advance (you owe them)') : t('Fully settled')}
                </Text>
                {overLimit && party.creditLimit != null ? (
                  <Text variant="caption" tone="danger">
                    {t('Over the credit limit of {money}', { money: formatMoney(party.creditLimit, money) })}
                  </Text>
                ) : null}
              </View>
              <AnimatedNumber
                value={Math.abs(after)}
                format={(v) => formatMoney(v, money)}
                variant="heading"
                tone={after > 0 ? 'danger' : 'success'}
                duration={300}
              />
            </Clay>
          </Animated.View>
        ) : method === 'cash' ? (
          <Animated.View entering={FadeIn.duration(200)} style={[{ gap: space.md }, shakeStyle]}>
            <Field
              label={t('Cash received')}
              value={cash}
              onChangeText={(text) => {
                setCash(text);
                setError(null);
              }}
              keyboardType="decimal-pad"
              placeholder={moneyToInput(total, settings.decimals)}
              prefix={settings.currency}
              variant="heading"
              style={{ fontSize: 22 }}
              error={error}
            />
            <View style={styles.quick}>
              {quick.map((v, i) => (
                <ClayButton
                  key={v}
                  label={i === 0 ? t('Exact') : formatMoney(v, money)}
                  size="sm"
                  variant="neutral"
                  onPress={() => {
                    setCash(moneyToInput(v, settings.decimals));
                    setError(null);
                  }}
                />
              ))}
            </View>
            <Clay rounded="lg" color={short ? 'rgba(210, 71, 63, 0.10)' : 'rgba(62, 158, 104, 0.12)'} style={styles.change}>
              <Text variant="bodyStrong" tone={short ? 'danger' : 'success'}>
                {short ? t('Still to pay') : t('Change to give')}
              </Text>
              <AnimatedNumber
                value={short ? total - paidWalkIn : change}
                format={(v) => formatMoney(v, money)}
                variant="heading"
                tone={short ? 'danger' : 'success'}
                duration={300}
              />
            </Clay>
          </Animated.View>
        ) : null}

        <PressableScale onPress={() => setMore((m) => !m)} pressedScale={0.98} accessibilityLabel={t('Name and note')}>
          <Row>
            <Icon name={more ? 'chevron-down' : 'chevron-right'} color={colors.muted} />
            <Text variant="label" tone="muted">
              {party ? t('Note (optional)') : t('Customer name and note (optional)')}
            </Text>
          </Row>
        </PressableScale>
        {more ? (
          <Animated.View entering={enterUp()} style={{ gap: space.md }}>
            {!party ? (
              <Field label={t('Customer')} value={cart.customerName} onChangeText={setCustomer} icon="account-outline" placeholder={t('Walk-in customer')} />
            ) : null}
            <Field label={t('Note')} value={cart.note} onChangeText={setNote} placeholder={t('Shown on the receipt')} />
          </Animated.View>
        ) : null}

        {error && !party && method !== 'cash' ? (
          <Text variant="label" tone="danger">
            {error}
          </Text>
        ) : null}

        <ClayButton
          label={busy ? t('Saving…') : party && receivedValue === 0 ? t('Sell on credit') : t('Complete sale')}
          icon="check-circle-outline"
          size="lg"
          variant={cart.kind === 'wholesale' ? 'teal' : 'success'}
          onPress={complete}
          loading={busy}
          full
        />
      </ScrollView>

      <PartyPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setPicking(false);
          setReceived('');
          setError(null);
          setParty(p ? { id: p.id, name: p.name, phone: p.phone, priceTier: p.priceTier, creditLimit: p.creditLimit } : null);
        }}
        kind="customer"
        money={money}
        allowWalkIn
        title={t('Choose {word}', { word: t(word).toLowerCase() })}
      />
    </KeyboardAvoidingView>
  );
}

function SumLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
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
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' },
  hero: { padding: space.xl, gap: 2 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  change: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  walkIcon: {
    width: 44,
    height: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunken,
  },
});
