import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { colors, space } from '@/theme';
import { Chip, ClayButton, Field, Row, Segmented, Sheet, Text } from '@/components/ui';
import { adjustStock, setCountedStock } from '@/db/products';
import { useDb } from '@/db/hooks';
import type { Product, StockReason } from '@/db/types';
import { formatQty, parseQty, roundQty } from '@/lib/money';
import { successFeedback } from '@/state/feedback';
import { t } from '@/i18n';

type Mode = 'add' | 'remove' | 'count';
type Reason = Exclude<StockReason, 'sale' | 'opening' | 'count'>;

const REASONS: Record<'add' | 'remove', Array<{ value: Reason; label: string }>> = {
  add: [
    { value: 'received', label: t('New stock received') },
    { value: 'returned', label: t('Customer return') },
    { value: 'adjustment', label: t('Correction') },
  ],
  remove: [
    { value: 'damaged', label: t('Damaged or expired') },
    { value: 'adjustment', label: t('Correction') },
    { value: 'returned', label: t('Returned to supplier') },
  ],
};

export function StockAdjustSheet({ product, visible, onClose }: { product: Product; visible: boolean; onClose: () => void }) {
  const db = useDb();
  const [mode, setMode] = useState<Mode>('add');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<Reason>('received');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setMode('add');
      setQty('');
      setReason('received');
      setNote('');
      setError(null);
    }
  }, [visible]);

  useEffect(() => {
    if (mode !== 'count') setReason(REASONS[mode][0].value);
  }, [mode]);

  const n = parseQty(qty);
  const after =
    n == null ? null : mode === 'add' ? roundQty(product.stockQty + n) : mode === 'remove' ? roundQty(product.stockQty - n) : n;

  const save = async () => {
    if (n == null || n < 0 || (mode !== 'count' && n === 0)) return setError(t('Enter a quantity'));
    setBusy(true);
    try {
      if (mode === 'count') await setCountedStock(db, product.id, n, note);
      else await adjustStock(db, product.id, mode === 'add' ? n : -n, reason, note);
      successFeedback();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not update stock'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Adjust stock')}
      subtitle={t('{name} · now {qty} {unit}', { name: product.name, qty: formatQty(product.stockQty), unit: product.unit })}
      footer={<ClayButton label={t('Save')} icon="check" onPress={save} loading={busy} full />}
    >
      <Segmented<Mode>
        options={[
          { value: 'add', label: t('Add'), icon: 'plus' },
          { value: 'remove', label: t('Remove'), icon: 'minus' },
          { value: 'count', label: t('Set count'), icon: 'counter' },
        ]}
        value={mode}
        onChange={setMode}
        color={mode === 'remove' ? colors.danger : mode === 'add' ? colors.success : colors.sky}
      />
      <Field
        label={mode === 'count' ? t('Counted quantity') : t('Quantity')}
        value={qty}
        onChangeText={(text) => {
          setQty(text);
          setError(null);
        }}
        keyboardType="decimal-pad"
        suffix={product.unit}
        autoFocus
        error={error}
        hint={after != null ? t('Stock after: {qty} {unit}', { qty: formatQty(after), unit: product.unit }) : undefined}
      />
      {mode !== 'count' ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label" tone="soft">
            {t('Reason')}
          </Text>
          <Row style={{ flexWrap: 'wrap' }}>
            {REASONS[mode].map((r) => (
              <Chip key={r.value + r.label} label={r.label} selected={reason === r.value} onPress={() => setReason(r.value)} />
            ))}
          </Row>
        </View>
      ) : null}
      <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. Invoice #123')} />
    </Sheet>
  );
}
