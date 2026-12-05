import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { colors, enterItem, radius, space } from '@/theme';
import {
  Badge,
  Clay,
  ClayButton,
  ClayTint,
  Divider,
  EmptyState,
  Field,
  Header,
  IconBlob,
  PressableScale,
  Row,
  ScrollScreen,
  Segmented,
  Sheet,
  Text,
  useConfirm,
  useToast,
} from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { addCashMove, closeShift, currentShift, listShifts, openShift, shiftReport } from '@/db/shifts';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { formatDateTime, formatTime } from '@/lib/dates';
import { formatMoney, moneyToInput, parseMoney } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

/** Cash drawer: open with a float, see what should be in it, close with a count. */
function DrawerInner() {
  const db = useDb();
  const toast = useToast();
  const confirm = useConfirm();
  const { money, settings, locale } = useSettings();
  const [opening, setOpening] = useState(false);
  const [moving, setMoving] = useState(false);
  const [closing, setClosing] = useState(false);

  const { data } = useQuery(
    async (d) => {
      const open = await currentShift(d);
      const report = open ? await shiftReport(d, open) : null;
      const history = (await listShifts(d, 30)).filter((s) => s.status === 'closed');
      return { open, report, history };
    },
    [],
    ['shifts', 'sales', 'payments', 'returns', 'expenses', 'purchases', 'parties'],
  );
  const fmt = (v: number) => formatMoney(v, money);
  const r = data?.report;
  const lastCounted = data?.history[0]?.countedCash ?? null;

  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Cash drawer')} subtitle={data?.open ? t('{number} · open since {time}', { number: data.open.number, time: formatTime(data.open.openedAt, locale) }) : t('No shift open')} back />

      {data && !data.open ? (
        <Animated.View entering={enterItem(0)}>
          <Clay rounded="xl" style={{ gap: space.md, alignItems: 'center' }}>
            <IconBlob name="cash-lock-open" color={colors.success} soft={colors.successSoft} size={64} />
            <Text variant="heading" align="center">
              {t('Start a shift')}
            </Text>
            <Text variant="body" tone="soft" align="center">
              {t('Count the cash in the drawer and enter it. At the end of the day the app tells you how much should be there.')}
            </Text>
            <ClayButton label={t('Open cash drawer')} icon="lock-open-outline" variant="success" size="lg" onPress={() => setOpening(true)} full />
            {!settings.shiftsEnabled ? (
              <Text variant="caption" tone="muted" align="center">
                {t('Tip: turn on “Cash drawer shifts” in Settings to see the drawer on Home.')}
              </Text>
            ) : null}
          </Clay>
        </Animated.View>
      ) : null}

      {r ? (
        <>
          <Animated.View entering={enterItem(0)}>
            <ClayTint color={colors.success} rounded="xl" style={styles.hero}>
              <Text variant="label" color="rgba(255,255,255,0.9)">
                {t('Should be in the drawer now')}
              </Text>
              <Text variant="display" color="#fff">
                {fmt(r.expectedCash)}
              </Text>
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                {t('{count} bills · {fmt} sales this shift', { count: r.sales.count, fmt: fmt(r.sales.total) })}
              </Text>
            </ClayTint>
          </Animated.View>
          <Animated.View entering={enterItem(1)}>
            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Text variant="subheading">{t('Cash')}</Text>
              <Line label={t('Opening cash')} value={fmt(r.shift.openingCash)} />
              <Line label={t('+ Cash sales')} value={fmt(r.cash.walkInSales)} />
              <Line label={t('+ Received on accounts')} value={fmt(r.cash.receivedOnAccounts)} />
              {r.cash.supplierRefunds ? <Line label={t('+ Supplier refunds')} value={fmt(r.cash.supplierRefunds)} /> : null}
              {r.cash.cashIn ? <Line label={t('+ Cash put in')} value={fmt(r.cash.cashIn)} /> : null}
              <Line label={t('− Paid to suppliers & accounts')} value={fmt(r.cash.paidToAccounts)} />
              {r.cash.walkInRefunds ? <Line label={t('− Refunds')} value={fmt(r.cash.walkInRefunds)} /> : null}
              {r.cash.expenses ? <Line label={t('− Expenses')} value={fmt(r.cash.expenses)} /> : null}
              {r.cash.cashOut ? <Line label={t('− Cash taken out')} value={fmt(r.cash.cashOut)} /> : null}
              <Divider />
              <Line label={t('Expected')} value={fmt(r.expectedCash)} strong />
            </Clay>
          </Animated.View>
          {r.methods.some((m) => m.method !== 'cash') ? (
            <Clay rounded="xl" style={{ gap: space.sm }}>
              <Text variant="subheading">{t('Other methods this shift')}</Text>
              {r.methods
                .filter((m) => m.method !== 'cash')
                .map((m) => (
                  <Line key={m.method} label={m.method[0].toUpperCase() + m.method.slice(1)} value={t('{fmt} in · {fmt2} out', { fmt: fmt(m.in), fmt2: fmt(m.out) })} />
                ))}
            </Clay>
          ) : null}
          <Row>
            <ClayButton label={t('Cash in / out')} icon="swap-vertical" variant="neutral" onPress={() => setMoving(true)} style={{ flex: 1 }} full />
            <ClayButton label={t('X report')} icon="file-eye-outline" variant="neutral" onPress={() => r && router.push({ pathname: '/shift/[id]', params: { id: String(r.shift.id) } })} style={{ flex: 1 }} full />
          </Row>
          <ClayButton label={t('Close shift and count cash')} icon="lock-outline" variant="success" size="lg" onPress={() => setClosing(true)} full />
        </>
      ) : null}

      {data && data.history.length > 0 ? (
        <>
          <Text variant="subheading" style={{ marginTop: space.sm }}>
            {t('Past shifts')}
          </Text>
          <Clay rounded="xl" style={{ gap: 2 }}>
            {data.history.map((s, i) => (
              <View key={s.id}>
                {i > 0 ? <Divider /> : null}
                <PressableScale pressedScale={0.98} onPress={() => router.push({ pathname: '/shift/[id]', params: { id: String(s.id) } })} accessibilityLabel={`${s.number}`}>
                  <Row style={{ paddingVertical: 6 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="bodyStrong">{s.number}</Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {t('{dateTime} · counted {fmt}', { dateTime: formatDateTime(s.openedAt, locale), fmt: fmt(s.countedCash ?? 0) })}
                      </Text>
                    </View>
                    {s.difference == null || s.difference === 0 ? (
                      <Badge label={t('Balanced')} tone="success" icon="check" />
                    ) : (
                      <Badge label={`${s.difference < 0 ? t('Short') : t('Over')} ${formatMoney(Math.abs(s.difference), money, { compact: true })}`} tone={s.difference < 0 ? 'danger' : 'warning'} />
                    )}
                  </Row>
                </PressableScale>
              </View>
            ))}
          </Clay>
        </>
      ) : data && !data.open ? (
        <EmptyState icon="history" title={t('No past shifts')} message={t('Closed shifts and their reports show here.')} />
      ) : null}

      <OpenSheet
        visible={opening}
        suggestion={lastCounted}
        onClose={() => setOpening(false)}
        onOpen={async (amount) => {
          await openShift(db, { openingCash: amount, prefix: settings.shiftPrefix });
          successFeedback();
          toast.show(t('Cash drawer open'));
          setOpening(false);
        }}
      />
      <MoveSheet
        visible={moving}
        onClose={() => setMoving(false)}
        onSave={async (direction, amount, reason) => {
          await addCashMove(db, { direction, amount, reason });
          successFeedback();
          toast.show(direction === 'in' ? t('Cash added to drawer') : t('Cash taken out'));
          setMoving(false);
        }}
      />
      {r ? (
        <CloseSheet
          visible={closing}
          expected={r.expectedCash}
          onClose={() => setClosing(false)}
          onCloseShift={async (counted, note) => {
            const diff = counted - r.expectedCash;
            if (diff !== 0) {
              const ok = await confirm({
                title: diff < 0 ? t('Cash is short by {fmt}', { fmt: fmt(-diff) }) : t('Cash is over by {fmt}', { fmt: fmt(diff) }),
                message: t('Check the count once more. The difference is saved with the shift report.'),
                details: [t('Expected {fmt}', { fmt: fmt(r.expectedCash) }), t('Counted {fmt}', { fmt: fmt(counted) })],
                confirmLabel: t('Close shift'),
                cancelLabel: t('Count again'),
                tone: 'warning',
                icon: 'cash-remove',
              });
              if (!ok) return;
            }
            const done = await closeShift(db, r.shift.id, { countedCash: counted, note });
            successFeedback();
            setClosing(false);
            router.push({ pathname: '/shift/[id]', params: { id: String(done.shift.id) } });
          }}
        />
      ) : null}
    </ScrollScreen>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text variant={strong ? 'bodyStrong' : 'body'} tone={strong ? undefined : 'soft'} style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant={strong ? 'amount' : 'label'}>{value}</Text>
    </Row>
  );
}

function OpenSheet({ visible, suggestion, onClose, onOpen }: { visible: boolean; suggestion: number | null; onClose: () => void; onOpen: (amount: number) => Promise<void> }) {
  const { money } = useSettings();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setAmount(suggestion != null ? moneyToInput(suggestion, money.decimals) : '');
      setError(null);
    }
  }, [visible, suggestion, money.decimals]);
  const save = async () => {
    const v = amount.trim() ? parseMoney(amount) : 0;
    if (v == null || v < 0) return setError(t('Enter the cash in the drawer, or 0'));
    try {
      await onOpen(v);
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? t(e.message) : t('Could not open'));
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('Open cash drawer')} subtitle={t('Cash already in the drawer (change float).')} footer={<ClayButton label={t('Open shift')} icon="lock-open-outline" variant="success" onPress={save} full />}>
      <Field label={t('Opening cash')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix={money.currency} autoFocus selectTextOnFocus />
      {suggestion != null ? (
        <Text variant="caption" tone="muted">
          {t('Filled in with what was counted when the last shift closed.')}
        </Text>
      ) : null}
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

function MoveSheet({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (d: 'in' | 'out', amount: number, reason: string) => Promise<void> }) {
  const { money } = useSettings();
  const [direction, setDirection] = useState<'in' | 'out'>('out');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setAmount('');
      setReason('');
      setError(null);
    }
  }, [visible]);
  const save = async () => {
    const v = parseMoney(amount);
    if (v == null || v <= 0) return setError(t('Enter the amount'));
    try {
      await onSave(direction, v, reason);
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
    }
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Cash in / out')}
      subtitle={t('Money moved without a sale, e.g. more change, or cash taken to the bank. Not counted as income or expense.')}
      footer={<ClayButton label={direction === 'in' ? t('Put cash in') : t('Take cash out')} icon="check" onPress={save} full />}
    >
      <Segmented<'in' | 'out'>
        options={[
          { value: 'out', label: t('Take out') },
          { value: 'in', label: t('Put in') },
        ]}
        value={direction}
        onChange={setDirection}
      />
      <Field label={t('Amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" prefix={money.currency} autoFocus />
      <Field label={t('Reason')} value={reason} onChangeText={setReason} placeholder={direction === 'out' ? t('e.g. Deposited at bank') : t('e.g. Change from home')} />
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

function CloseSheet({
  visible,
  expected,
  onClose,
  onCloseShift,
}: {
  visible: boolean;
  expected: number;
  onClose: () => void;
  onCloseShift: (counted: number, note: string) => Promise<void>;
}) {
  const { money } = useSettings();
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setCounted('');
      setNote('');
      setError(null);
    }
  }, [visible]);
  const v = counted.trim() ? parseMoney(counted) : null;
  const diff = v != null ? v - expected : null;
  const save = async () => {
    if (v == null || v < 0) return setError(t('Count the cash and enter the total'));
    setBusy(true);
    try {
      await onCloseShift(v, note);
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not close'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Close shift')}
      subtitle={t('Count all the cash in the drawer and enter the total.')}
      footer={<ClayButton label={t('Close shift')} icon="lock-outline" variant="success" onPress={save} loading={busy} full />}
    >
      <Field label={t('Counted cash')} value={counted} onChangeText={setCounted} keyboardType="decimal-pad" prefix={money.currency} autoFocus />
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="body" tone="soft">
          {t('Expected')}
        </Text>
        <Text variant="amount">{formatMoney(expected, money)}</Text>
      </Row>
      {diff != null ? (
        <Row style={[styles.diff, { backgroundColor: diff === 0 ? colors.successSoft : diff < 0 ? colors.dangerSoft : colors.warningSoft }]}>
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            {diff === 0 ? t('Balanced') : diff < 0 ? t('Short') : t('Over')}
          </Text>
          <Text variant="amount" color={diff === 0 ? colors.success : diff < 0 ? colors.danger : colors.warning}>
            {formatMoney(diff, money)}
          </Text>
        </Row>
      ) : null}
      <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. Gave 100 extra change by mistake')} />
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { padding: space.xl, gap: 4 },
  diff: { padding: space.md, borderRadius: radius.md },
});

export default function Drawer() {
  return (
    <Guard perm="drawer" title={t('Cash drawer')}>
      <DrawerInner />
    </Guard>
  );
}
