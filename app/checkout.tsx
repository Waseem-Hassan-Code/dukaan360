import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, enterUp, radius, shadows, space } from '@/theme';
import {
  AnimatedNumber,
  Badge,
  Clay,
  ClayButton,
  ClayTint,
  Field,
  Icon,
  IconButton,
  PressableScale,
  Row,
  Text,
  type IconName,
} from '@/components/ui';
import { TotalsBlock } from '@/components/pos/CartPanel';
import { useDb } from '@/db/hooks';
import { completeSale } from '@/db/sales';
import type { PaymentMethod } from '@/db/types';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback, tapFeedback } from '@/state/feedback';
import { formatMoney, moneyToInput, parseMoney } from '@/lib/money';
import { quickCashOptions } from '@/lib/quickCash';

const METHODS: Array<{ value: PaymentMethod; label: string; icon: IconName }> = [
  { value: 'cash', label: 'Cash', icon: 'cash' },
  { value: 'card', label: 'Card', icon: 'credit-card-outline' },
  { value: 'mobile', label: 'Mobile wallet', icon: 'cellphone' },
  { value: 'bank', label: 'Bank transfer', icon: 'bank-outline' },
  { value: 'other', label: 'Other', icon: 'dots-horizontal-circle-outline' },
];

export default function Checkout() {
  const db = useDb();
  const insets = useSafeAreaInsets();
  const { totals, cart, clear, setCustomer, setNote } = useCart();
  const { settings, money } = useSettings();
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cash, setCash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(!!cart.customerName || !!cart.note);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const total = totals.total;
  const paid = method === 'cash' ? (parseMoney(cash) ?? 0) : total;
  const change = Math.max(0, paid - total);
  const short = method === 'cash' && paid < total;
  const quick = useMemo(() => quickCashOptions(total, settings.decimals), [total, settings.decimals]);
  const accent = cart.kind === 'wholesale' ? colors.teal : colors.primary;

  const complete = async () => {
    if (totals.lines.length === 0) return router.back();
    if (short) {
      errorFeedback();
      shake.value = withSequence(
        withTiming(-10, { duration: 50 }),
        withTiming(10, { duration: 50 }),
        withTiming(-6, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      );
      setError(cash ? 'Cash received is less than the total' : 'Enter the cash received');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await completeSale(db, totals, {
        kind: cart.kind,
        currency: settings.currency,
        taxMode: settings.taxMode,
        paymentMethod: method,
        paid,
        customerName: cart.customerName,
        note: cart.note,
        numberPrefix: settings.invoicePrefix,
      });
      successFeedback();
      clear();
      router.replace({ pathname: '/receipt/[id]', params: { id: String(id), fresh: '1' } });
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? e.message : 'Could not save the sale');
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Row>
          <IconButton icon="chevron-down" accessibilityLabel="Back to cart" onPress={() => router.back()} />
          <Text variant="title" style={{ flex: 1 }}>
            Checkout
          </Text>
          {cart.kind === 'wholesale' ? <Badge label="Wholesale" tone="teal" icon="truck-outline" /> : null}
        </Row>

        <Animated.View entering={enterUp()}>
          <ClayTint color={accent} rounded="xl" style={styles.hero}>
            <Text variant="label" color="rgba(255,255,255,0.85)">
              Amount due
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
              {totals.lineCount} line{totals.lineCount === 1 ? '' : 's'}
            </Text>
          </ClayTint>
        </Animated.View>

        <Animated.View entering={enterItem(1)}>
          <Clay rounded="xl">
            <TotalsBlock totals={totals} money={money} taxLabel={settings.taxLabel} />
          </Clay>
        </Animated.View>

        <Animated.View entering={enterItem(2)} style={{ gap: space.sm }}>
          <Text variant="subheading">Payment method</Text>
          <View style={styles.methods}>
            {METHODS.map((m) => {
              const active = m.value === method;
              return (
                <PressableScale
                  key={m.value}
                  style={styles.methodWrap}
                  pressedScale={0.95}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    tapFeedback();
                    setMethod(m.value);
                    setError(null);
                  }}
                >
                  <View
                    style={[
                      styles.method,
                      active
                        ? { backgroundColor: accent, boxShadow: `4px 8px 16px ${accent}55, inset -3px -4px 8px rgba(0,0,0,0.16), inset 3px 3px 6px rgba(255,255,255,0.3)` }
                        : null,
                    ]}
                  >
                    <Icon name={m.icon} size={22} color={active ? colors.white : colors.inkSoft} />
                    <Text variant="label" color={active ? colors.white : colors.inkSoft} numberOfLines={1}>
                      {m.label}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        </Animated.View>

        {method === 'cash' ? (
          <Animated.View entering={FadeIn.duration(200)} style={[{ gap: space.md }, shakeStyle]}>
            <Field
              label="Cash received"
              value={cash}
              onChangeText={(t) => {
                setCash(t);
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
                  label={i === 0 ? 'Exact' : formatMoney(v, money)}
                  size="sm"
                  variant="neutral"
                  onPress={() => {
                    setCash(moneyToInput(v, settings.decimals));
                    setError(null);
                  }}
                />
              ))}
            </View>
            <Clay rounded="lg" color={short ? colors.dangerSoft : colors.successSoft} style={styles.change}>
              <Text variant="bodyStrong" tone={short ? 'danger' : 'success'}>
                {short ? 'Still to pay' : 'Change to give'}
              </Text>
              <AnimatedNumber
                value={short ? total - paid : change}
                format={(v) => formatMoney(v, money)}
                variant="heading"
                tone={short ? 'danger' : 'success'}
                duration={300}
              />
            </Clay>
          </Animated.View>
        ) : null}

        <PressableScale onPress={() => setMore((m) => !m)} pressedScale={0.98} accessibilityLabel="Customer and note">
          <Row>
            <Icon name={more ? 'chevron-down' : 'chevron-right'} color={colors.muted} />
            <Text variant="label" tone="muted">
              Customer name and note (optional)
            </Text>
          </Row>
        </PressableScale>
        {more ? (
          <Animated.View entering={enterUp()} style={{ gap: space.md }}>
            <Field label="Customer" value={cart.customerName} onChangeText={setCustomer} icon="account-outline" placeholder="Walk-in customer" />
            <Field label="Note" value={cart.note} onChangeText={setNote} placeholder="Shown on the receipt" />
          </Animated.View>
        ) : null}

        {error && method !== 'cash' ? (
          <Text variant="label" tone="danger">
            {error}
          </Text>
        ) : null}

        <ClayButton
          label={busy ? 'Saving…' : `Complete sale`}
          icon="check-circle-outline"
          size="lg"
          variant={cart.kind === 'wholesale' ? 'teal' : 'success'}
          onPress={complete}
          loading={busy}
          full
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' },
  hero: { padding: space.xl, gap: 2 },
  methods: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  methodWrap: { flexBasis: '30%', flexGrow: 1 },
  method: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  change: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
