import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import { Backdrop, Clay, ClayButton, Field, Header, Icon, PressableScale, Row, Segmented, Text, useToast } from '@/components/ui';
import { BalanceText, PartyAvatar, PartyPicker } from '@/components/parties/PartyBits';
import { PaymentMethodPicker } from '@/components/PaymentMethodPicker';
import { useDb, useQuery } from '@/db/hooks';
import { getParty, recordPayment, type PaymentDirection } from '@/db/parties';
import type { Party, PaymentMethod } from '@/db/types';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { formatMoney, moneyToInput, parseMoney } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';
import { useStaff } from '@/state/staff';
import { t } from '@/i18n';

function PaymentScreenInner() {
  const staff = useStaff();
  const params = useLocalSearchParams<{ partyId?: string; direction?: PaymentDirection }>();
  const db = useDb();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { money, settings } = useSettings();
  const [partyId, setPartyId] = useState<number | null>(params.partyId ? Number(params.partyId) : null);
  const [direction, setDirection] = useState<PaymentDirection>(params.direction ?? 'in');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: party } = useQuery((d) => (partyId ? getParty(d, partyId) : Promise.resolve(null)), [partyId], ['parties', 'payments']);

  // Suggest the direction that settles the account.
  useEffect(() => {
    if (!party || params.direction) return;
    if (party.balance < 0) setDirection('out');
    else if (party.balance > 0) setDirection('in');
  }, [party, params.direction]);

  const value = parseMoney(amount) ?? 0;
  const after = party ? party.balance + (direction === 'in' ? -value : value) : 0;
  const settleAmount = party ? (direction === 'in' ? Math.max(0, party.balance) : Math.max(0, -party.balance)) : 0;

  const save = async () => {
    if (!party) {
      setPicking(true);
      return;
    }
    if (!(value > 0)) {
      errorFeedback();
      setError(t('Enter the amount'));
      return;
    }
    if (direction === 'out' && !(await staff.allow('payOut', t('Pay {money} to {name}', { money: formatMoney(value, money), name: party.name })))) return;
    setSaving(true);
    try {
      await recordPayment(db, { partyId: party.id, direction, amount: value, method, note });
      successFeedback();
      toast.show(direction === 'in' ? t('Received {money} from {name}', { money: formatMoney(value, money), name: party.name }) : t('Paid {money} to {name}', { money: formatMoney(value, money), name: party.name }));
      router.back();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
      setSaving(false);
    }
  };

  const accent = direction === 'in' ? colors.success : colors.danger;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Header title={direction === 'in' ? t('Payment received') : t('Payment made')} subtitle={t('Money that is not part of a new bill')} back />

        <Animated.View entering={enterItem(0)}>
          <Segmented<PaymentDirection>
            options={[
              { value: 'in', label: t('I received'), icon: 'arrow-bottom-left' },
              { value: 'out', label: t('I paid'), icon: 'arrow-top-right' },
            ]}
            value={direction}
            onChange={setDirection}
            color={accent}
          />
        </Animated.View>

        <Animated.View entering={enterItem(1)}>
          <PressableScale onPress={() => setPicking(true)} pressedScale={0.98} haptic accessibilityLabel={t('Choose account')}>
            <Clay rounded="xl">
              {party ? (
                <Row gap={space.md}>
                  <PartyAvatar name={party.name} id={party.id} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyStrong">{party.name}</Text>
                    <Text variant="caption" tone="muted">
                      {t('Current balance · tap to change')}
                    </Text>
                  </View>
                  <BalanceText balance={party.balance} money={money} />
                </Row>
              ) : (
                <Row gap={space.md}>
                  <Icon name="account-search-outline" size={28} color={colors.muted} />
                  <Text variant="bodyStrong" tone="muted" style={{ flex: 1 }}>
                    {t('Choose who')}{' '}{direction === 'in' ? t('paid you') : t('you paid')}
                  </Text>
                  <Icon name="chevron-right" color={colors.faint} />
                </Row>
              )}
            </Clay>
          </PressableScale>
        </Animated.View>

        <Animated.View entering={enterItem(2)} style={{ gap: space.md }}>
          <Field
            label={t('Amount')}
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              setError(null);
            }}
            keyboardType="decimal-pad"
            prefix={money.currency}
            variant="heading"
            style={{ fontSize: 22 }}
            error={error}
            placeholder="0"
          />
          {settleAmount > 0 ? (
            <Row style={{ flexWrap: 'wrap' }}>
              <ClayButton
                label={t('Full balance {money}', { money: formatMoney(settleAmount, money) })}
                size="sm"
                variant="neutral"
                onPress={() => setAmount(moneyToInput(settleAmount, settings.decimals))}
              />
            </Row>
          ) : null}
          <PaymentMethodPicker value={method} onChange={setMethod} accent={accent} />
          <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. JazzCash ref, cheque no.')} />
          {party && value > 0 ? (
            <Clay rounded="lg" color={colors.surfaceAlt} style={styles.after}>
              <Text variant="label" tone="soft">
                {t('Balance after this')}
              </Text>
              <BalanceText balance={after} money={money} />
            </Clay>
          ) : null}
        </Animated.View>
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton
          label={party ? t('Save payment') : t('Choose account')}
          icon={party ? 'check' : 'account-search-outline'}
          size="lg"
          variant={direction === 'in' ? 'success' : 'danger'}
          onPress={save}
          loading={saving}
          full
        />
      </View>
      <PartyPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p: Party | null) => {
          setPicking(false);
          if (p) setPartyId(p.id);
        }}
        kind={direction === 'in' ? 'customer' : 'supplier'}
        money={money}
        title={direction === 'in' ? t('Who paid you?') : t('Whom did you pay?')}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: space.lg, gap: space.lg, maxWidth: 640, width: '100%', alignSelf: 'center' },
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

export default function PaymentScreen() {
  return (
    <Guard perm="receivePayment" title={t('Payment')}>
      <PaymentScreenInner />
    </Guard>
  );
}
