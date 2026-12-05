import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { colors, space } from '@/theme';
import { Chip, ClayButton, Field, Row, Sheet, Text, useConfirm, useToast } from '@/components/ui';
import { PaymentMethodPicker } from '@/components/PaymentMethodPicker';
import { useDb, useQuery } from '@/db/hooks';
import { addExpense, deleteExpense, expenseCategories, updateExpense, type Expense } from '@/db/expenses';
import type { PaymentMethod } from '@/db/types';
import { useSettings } from '@/state/settings';
import { errorFeedback, successFeedback } from '@/state/feedback';
import { addDays, dayKey, startOfDay } from '@/lib/dates';
import { parseExpiryInput } from '@/lib/expiry';
import { dateFromKey } from '@/lib/periods';
import { moneyToInput, parseMoney } from '@/lib/money';

type When = 'today' | 'yesterday' | 'other';

/** The spending moment for a chosen day: now for today, midday for other days (so time zones never move it). */
function spentAtFor(when: When, other: string): string | null {
  if (when === 'today') return new Date().toISOString();
  const day = when === 'yesterday' ? addDays(startOfDay(), -1) : (() => {
    const k = parseExpiryInput(other);
    return k ? dateFromKey(k) : null;
  })();
  if (!day) return null;
  day.setHours(12, 0, 0, 0);
  return day.toISOString();
}

/** Add or edit an expense: category chips, amount, payment method, day. */
export function ExpenseSheet({ visible, expense, onClose }: { visible: boolean; expense: Expense | null; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings, money } = useSettings();
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [paidTo, setPaidTo] = useState('');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState<When>('today');
  const [other, setOther] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: categories } = useQuery((d) => expenseCategories(d), [], ['expenses']);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (expense) {
      setCategory(expense.category);
      setAmount(moneyToInput(expense.amount, settings.decimals));
      setMethod(expense.method);
      setPaidTo(expense.paidTo ?? '');
      setNote(expense.note ?? '');
      const k = dayKey(new Date(expense.spentAt));
      setWhen(k === dayKey(new Date()) ? 'today' : 'other');
      setOther(k.split('-').reverse().join('/'));
    } else {
      setCategory('');
      setAmount('');
      setMethod('cash');
      setPaidTo('');
      setNote('');
      setWhen('today');
      setOther('');
    }
  }, [visible, expense, settings.decimals]);

  const save = async () => {
    const value = parseMoney(amount);
    if (!category.trim()) return setError('Choose or type what it was for');
    if (value == null || value <= 0) return setError('Enter the amount');
    // Editing keeps the original time unless the day was changed.
    const keepTime = expense && when === 'other' && other === dayKey(new Date(expense.spentAt)).split('-').reverse().join('/');
    const spentAt = keepTime ? expense.spentAt : spentAtFor(when, other);
    if (!spentAt) return setError('Enter the date like 03/12/2026');
    setSaving(true);
    try {
      const input = { category, amount: value, method, paidTo, note, spentAt };
      if (expense) await updateExpense(db, expense.id, input);
      else await addExpense(db, input);
      successFeedback();
      toast.show(expense ? 'Expense updated' : 'Expense added');
      onClose();
    } catch (e) {
      errorFeedback();
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!expense) return;
    const ok = await confirm({
      title: 'Delete this expense?',
      message: `${expense.category}: it will no longer count in reports or the cash drawer.`,
      confirmLabel: 'Delete',
      tone: 'danger',
      icon: 'trash-can-outline',
    });
    if (!ok) return;
    await deleteExpense(db, expense.id);
    toast.show('Expense deleted', 'info');
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={expense ? 'Edit expense' : 'New expense'}
      subtitle="Running costs reduce your net profit in Reports."
      footer={
        <Row>
          {expense ? <ClayButton label="Delete" icon="trash-can-outline" variant="neutral" onPress={remove} /> : null}
          <ClayButton label={expense ? 'Save' : 'Add expense'} icon="check" onPress={save} loading={saving} style={{ flex: 1 }} full />
        </Row>
      }
    >
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          What for
        </Text>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          {(categories ?? []).slice(0, 14).map((c) => (
            <Chip key={c} label={c} selected={category.trim().toLowerCase() === c.toLowerCase()} onPress={() => setCategory(c)} color={colors.warning} />
          ))}
        </Row>
        <Field value={category} onChangeText={setCategory} placeholder="Or type a new one" />
      </View>
      <Field
        label="Amount"
        value={amount}
        onChangeText={(t) => {
          setAmount(t);
          setError(null);
        }}
        keyboardType="decimal-pad"
        prefix={money.currency}
        autoFocus={!expense}
      />
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          Paid by
        </Text>
        <PaymentMethodPicker value={method} onChange={setMethod} accent={colors.warning} />
        {method === 'cash' && settings.shiftsEnabled ? (
          <Text variant="caption" tone="muted">
            Cash expenses come out of the open cash drawer.
          </Text>
        ) : null}
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          When
        </Text>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          <Chip label="Today" selected={when === 'today'} onPress={() => setWhen('today')} />
          <Chip label="Yesterday" selected={when === 'yesterday'} onPress={() => setWhen('yesterday')} />
          <Chip label="Another day" icon="calendar" selected={when === 'other'} onPress={() => setWhen('other')} />
        </Row>
        {when === 'other' ? <Field value={other} onChangeText={setOther} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" /> : null}
      </View>
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label="Paid to (optional)" value={paidTo} onChangeText={setPaidTo} placeholder="e.g. K-Electric" />
        <Field containerStyle={{ flex: 1 }} label="Note (optional)" value={note} onChangeText={setNote} />
      </Row>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}
