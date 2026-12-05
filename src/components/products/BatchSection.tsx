import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { colors } from '@/theme';
import { Badge, ClayButton, Divider, Field, PressableScale, Row, Sheet, Text, useToast, useConfirm } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { listBatches, receiveBatch, unbatchedQty, updateBatch, writeOffBatch } from '@/db/batches';
import type { Batch, Product } from '@/db/types';
import { useSettings } from '@/state/settings';
import { successFeedback, warningFeedback } from '@/state/feedback';
import { expiryStatus, expiryText, formatDay, parseExpiryInput, type ExpiryStatus } from '@/lib/expiry';
import { formatQty, parseQty } from '@/lib/money';
import { useStaff } from '@/state/staff';
import { t } from '@/i18n';

export const EXPIRY_TONE: Record<ExpiryStatus, 'danger' | 'warning' | 'success' | 'neutral'> = {
  expired: 'danger',
  today: 'danger',
  soon: 'warning',
  ok: 'success',
  none: 'neutral',
};

/** One batch line: number, expiry badge and quantity left. */
export function BatchRow({ batch, unit, onPress, showProduct }: { batch: Batch; unit: string; onPress?: () => void; showProduct?: boolean }) {
  const { settings, locale } = useSettings();
  const status = expiryStatus(batch.expiryDate, settings.expiryAlertDays);
  const body = (
    <Row style={{ paddingVertical: 6 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="label" numberOfLines={1}>
          {showProduct && batch.productName ? `${batch.productName} · ` : ''}
          {batch.batchNo ? t('Batch {batchNo}', { batchNo: batch.batchNo }) : t('No batch no.')}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {[batch.expiryDate ? t('Exp {day}', { day: formatDay(batch.expiryDate, locale) }) : t('No expiry date'), batch.purchaseNumber].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {batch.expiryDate ? <Badge label={expiryText(batch.expiryDate)} tone={EXPIRY_TONE[status]} /> : null}
      <Text variant="bodyStrong" style={{ minWidth: 64, textAlign: 'right' }}>
        {formatQty(batch.qtyLeft)} {unit}
      </Text>
    </Row>
  );
  return onPress ? (
    <PressableScale onPress={onPress} pressedScale={0.98} accessibilityLabel={t('Batch {batchNo}, {qty} {unit}', { batchNo: batch.batchNo ?? '', qty: formatQty(batch.qtyLeft), unit })}>
      {body}
    </PressableScale>
  ) : (
    body
  );
}

/** Actions on one batch: change its number/date, or write it off. */
export function BatchSheet({ batch, unit, onClose }: { batch: Batch | null; unit: string; onClose: () => void }) {
  const db = useDb();
  const staff = useStaff();
  const confirm = useConfirm();
  const toast = useToast();
  const [no, setNo] = useState('');
  const [exp, setExp] = useState('');
  const [qty, setQty] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!batch) return;
    setNo(batch.batchNo ?? '');
    setExp(batch.expiryDate ? batch.expiryDate.split('-').reverse().join('/') : '');
    setQty(String(batch.qtyLeft));
    setError(null);
  }, [batch]);

  if (!batch) return <Sheet visible={false} onClose={onClose}>{null}</Sheet>;

  const save = async () => {
    const date = exp.trim() ? parseExpiryInput(exp) : null;
    if (exp.trim() && !date) return setError(t('Enter the date like 31/03/2027 or 03/2027'));
    await updateBatch(db, batch.id, { batchNo: no, expiryDate: date });
    successFeedback();
    onClose();
  };

  const writeOff = async () => {
    const n = parseQty(qty);
    if (n == null || n <= 0 || n > batch.qtyLeft) return setError(t('Enter 1 to {qty}', { qty: formatQty(batch.qtyLeft) }));
    if (!(await staff.allow('stockAdjust', t('Write off stock')))) return;
    confirm({
      title: t('Write off {qty} {unit}?', { qty: formatQty(n), unit }),
      message: t('They come out of stock as damaged or expired. This shows in the stock history.'),
      confirmLabel: t('Write off'),
      tone: 'danger',
      icon: 'delete-clock-outline',
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await writeOffBatch(db, batch.id, n);
        warningFeedback();
        toast.show(t('{qty} {unit} written off', { qty: formatQty(n), unit }), 'info');
        onClose();
      } catch (e) {
        setError(e instanceof Error ? t(e.message) : t('Could not write off'));
      }
    });
  };

  return (
    <Sheet
      visible={!!batch}
      onClose={onClose}
      title={batch.batchNo ? t('Batch {batchNo}', { batchNo: batch.batchNo }) : t('Batch')}
      subtitle={t('{qty} {unit} left of {qty2}', { qty: formatQty(batch.qtyLeft), unit, qty2: formatQty(batch.qtyReceived) })}
      footer={<ClayButton label={t('Save batch')} icon="check" onPress={save} full />}
    >
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label={t('Batch no.')} value={no} onChangeText={setNo} autoCapitalize="characters" />
        <Field
          containerStyle={{ flex: 1.2 }}
          label={t('Expiry')}
          value={exp}
          onChangeText={(text) => {
            setExp(text);
            setError(null);
          }}
          placeholder={t('DD/MM/YYYY')}
          keyboardType="numbers-and-punctuation"
        />
      </Row>
      <Divider />
      <Text variant="bodyStrong">{t('Expired or damaged?')}</Text>
      <Row style={{ alignItems: 'flex-end' }}>
        <Field containerStyle={{ flex: 1 }} label={t('Quantity to remove')} value={qty} onChangeText={setQty} keyboardType="decimal-pad" suffix={unit} />
        <ClayButton label={t('Write off')} icon="delete-clock-outline" variant="danger" onPress={writeOff} />
      </Row>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

/** Stock arriving outside a supplier bill, with its batch and expiry. */
export function ReceiveBatchSheet({ product, visible, onClose }: { product: Product; visible: boolean; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [qty, setQty] = useState('');
  const [no, setNo] = useState('');
  const [exp, setExp] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setQty('');
      setNo('');
      setExp('');
      setError(null);
    }
  }, [visible]);

  const save = async () => {
    const n = parseQty(qty);
    if (n == null || n <= 0) return setError(t('Enter how many came in'));
    const date = exp.trim() ? parseExpiryInput(exp) : null;
    if (exp.trim() && !date) return setError(t('Enter the date like 31/03/2027 or 03/2027'));
    try {
      await receiveBatch(db, { productId: product.id, qty: n, batchNo: no.trim() || null, expiryDate: date });
      successFeedback();
      toast.show(t('{qty} {unit} added', { qty: formatQty(n), unit: product.unit }));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Could not save'));
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Add a batch')}
      subtitle={t('Stock you already have or received without a supplier bill. For supplier deliveries use New purchase.')}
      footer={<ClayButton label={t('Add to stock')} icon="plus" onPress={save} full />}
    >
      <Field label={t('Quantity')} value={qty} onChangeText={setQty} keyboardType="decimal-pad" suffix={product.unit} autoFocus />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label={t('Batch no.')} value={no} onChangeText={setNo} autoCapitalize="characters" placeholder={t('Optional')} />
        <Field containerStyle={{ flex: 1.2 }} label={t('Expiry')} value={exp} onChangeText={setExp} placeholder={t('DD/MM/YYYY')} keyboardType="numbers-and-punctuation" />
      </Row>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

/** A product's batches, for the product screen. */
export function BatchSection({ product }: { product: Product }) {
  const [open, setOpen] = useState<Batch | null>(null);
  const [adding, setAdding] = useState(false);
  const { data } = useQuery(
    async (d) => {
      const [batches, loose] = await Promise.all([listBatches(d, product.id), unbatchedQty(d, product.id)]);
      return { batches, loose };
    },
    [product.id],
    ['stock', 'products', 'purchases', 'sales', 'returns'],
  );
  const batches = data?.batches ?? [];
  return (
    <View style={{ gap: 2 }}>
      <Row>
        <Text variant="bodyStrong" style={{ flex: 1 }}>
          {t('Batches & expiry')}
        </Text>
        {product.trackStock ? <ClayButton label={t('Add batch')} icon="plus" variant="ghost" size="sm" onPress={() => setAdding(true)} /> : null}
      </Row>
      {batches.length === 0 ? (
        <Text variant="caption" tone="muted">
          {t('No batches yet. Enter the batch and expiry date when you record a purchase, or add one here.')}
        </Text>
      ) : (
        batches.map((b) => <BatchRow key={b.id} batch={b} unit={product.unit} onPress={() => setOpen(b)} />)
      )}
      {data && data.loose > 0 && batches.length > 0 ? (
        <Text variant="caption" color={colors.muted}>
          {t('{qty} {unit} not in any batch (from before batches were recorded).', { qty: formatQty(data.loose), unit: product.unit })}
        </Text>
      ) : null}
      <BatchSheet batch={open} unit={product.unit} onClose={() => setOpen(null)} />
      <ReceiveBatchSheet product={product} visible={adding} onClose={() => setAdding(false)} />
    </View>
  );
}

