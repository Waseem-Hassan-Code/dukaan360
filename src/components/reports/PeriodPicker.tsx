import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { colors, space } from '@/theme';
import { Chip, ChipRow, ClayButton, Field, Row, Sheet, Text } from '@/components/ui';
import { useSettings } from '@/state/settings';
import { PERIOD_CHOICES, periodRange, type Period, type PeriodId } from '@/lib/periods';
import { parseExpiryInput } from '@/lib/expiry';
import { dateFromKey } from '@/lib/periods';
import { t } from '@/i18n';

/** Holds the chosen period; `period` is recomputed so "Today" rolls over at midnight. */
export function usePeriod(initial: PeriodId = 'today') {
  const { locale } = useSettings();
  const [id, setId] = useState<PeriodId>(initial);
  const [custom, setCustom] = useState<{ from: Date; to: Date } | undefined>();
  const day = new Date().toDateString();
  const period = useMemo(() => periodRange(id, new Date(), custom, locale), [id, custom, locale, day]);
  return { period, id, setId, setCustom };
}

/** Period chips with a "Pick dates" option, for reports, expenses and exports. */
export function PeriodPicker({
  state,
  choices = PERIOD_CHOICES.map((c) => c.id),
  bleed,
}: {
  state: ReturnType<typeof usePeriod>;
  choices?: PeriodId[];
  /** Inside a padded screen: let the chips scroll edge to edge. */
  bleed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  const apply = () => {
    const a = parseExpiryInput(from);
    const b = to.trim() ? parseExpiryInput(to) : a;
    const fa = a ? dateFromKey(a) : null;
    const fb = b ? dateFromKey(b) : null;
    if (!fa || !fb) return setError(t('Enter dates like 01/11/2026'));
    if (fb < fa) return setError(t('The end date is before the start date'));
    state.setCustom({ from: fa, to: fb });
    state.setId('custom');
    setOpen(false);
  };

  return (
    <View style={{ gap: space.xs }}>
      <ChipRow style={bleed ? { marginHorizontal: -space.lg } : undefined}>
        {PERIOD_CHOICES.filter((c) => choices.includes(c.id)).map((c) => (
          <Chip key={c.id} label={t(c.label)} selected={state.id === c.id} onPress={() => state.setId(c.id)} />
        ))}
        <Chip
          label={state.id === 'custom' ? state.period.label : t('Pick dates')}
          icon="calendar-range"
          selected={state.id === 'custom'}
          color={colors.teal}
          onPress={() => {
            setError(null);
            setOpen(true);
          }}
        />
      </ChipRow>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={t('Choose dates')}
        subtitle={t('Both days are included.')}
        footer={<ClayButton label={t('Show')} icon="check" onPress={apply} full />}
      >
        <Row style={{ alignItems: 'flex-start' }}>
          <Field containerStyle={{ flex: 1 }} label={t('From')} value={from} onChangeText={setFrom} placeholder={t('DD/MM/YYYY')} keyboardType="numbers-and-punctuation" autoFocus />
          <Field containerStyle={{ flex: 1 }} label={t('To')} value={to} onChangeText={setTo} placeholder={t('Same day')} keyboardType="numbers-and-punctuation" />
        </Row>
        {error ? (
          <Text variant="label" tone="danger">
            {error}
          </Text>
        ) : null}
      </Sheet>
    </View>
  );
}
