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
          {batch.batchNo ? `Batch ${batch.batchNo}` : 'No batch no.'}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {[batch.expiryDate ? `Exp ${formatDay(batch.expiryDate, locale)}` : 'No expiry date', batch.purchaseNumber].filter(Boolean).join(' · ')}
        </Text>
      </View>
      {batch.expiryDate ? <Badge label={expiryText(batch.expiryDate)} tone={EXPIRY_TONE[status]} /> : null}
      <Text variant="bodyStrong" style={{ minWidth: 64, textAlign: 'right' }}>
        {formatQty(batch.qtyLeft)} {unit}
      </Text>
    </Row>
  );
  return onPress ? (
    <PressableScale onPress={onPress} pressedScale={0.98} accessibilityLabel={`Batch ${batch.batchNo ?? ''}, ${formatQty(batch.qtyLeft)} ${unit}`}>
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
    if (exp.trim() && !date) return setError('Enter the date like 31/03/2027 or 03/2027');
    await updateBatch(db, batch.id, { batchNo: no, expiryDate: date });
    successFeedback();
    onClose();
  };

  const writeOff = async () => {
    const n = parseQty(qty);
    if (n == null || n <= 0 || n > batch.qtyLeft) return setError(`Enter 1 to ${formatQty(batch.qtyLeft)}`);
    if (!(await staff.allow('stockAdjust', 'Write off stock'))) return;
    confirm({
      title: `Write off ${formatQty(n)} ${unit}?`,
      message: 'They come out of stock as damaged or expired. This shows in the stock history.',
      confirmLabel: 'Write off',
      tone: 'danger',
      icon: 'delete-clock-outline',
    }).then(async (ok) => {
      if (!ok) return;
      try {
        await writeOffBatch(db, batch.id, n);
        warningFeedback();
        toast.show(`${formatQty(n)} ${unit} written off`, 'info');
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not write off');
      }
    });
  };

  return (
    <Sheet
      visible={!!batch}
      onClose={onClose}
      title={batch.batchNo ? `Batch ${batch.batchNo}` : 'Batch'}
      subtitle={`${formatQty(batch.qtyLeft)} ${unit} left of ${formatQty(batch.qtyReceived)}`}
      footer={<ClayButton label="Save batch" icon="check" onPress={save} full />}
    >
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label="Batch no." value={no} onChangeText={setNo} autoCapitalize="characters" />
        <Field
          containerStyle={{ flex: 1.2 }}
          label="Expiry"
          value={exp}
          onChangeText={(t) => {
            setExp(t);
            setError(null);
          }}
          placeholder="DD/MM/YYYY"
          keyboardType="numbers-and-punctuation"
        />
      </Row>
      <Divider />
      <Text variant="bodyStrong">Expired or damaged?</Text>
      <Row style={{ alignItems: 'flex-end' }}>
        <Field containerStyle={{ flex: 1 }} label="Quantity to remove" value={qty} onChangeText={setQty} keyboardType="decimal-pad" suffix={unit} />
        <ClayButton label="Write off" icon="delete-clock-outline" variant="danger" onPress={writeOff} />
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
    if (n == null || n <= 0) return setError('Enter how many came in');
    const date = exp.trim() ? parseExpiryInput(exp) : null;
    if (exp.trim() && !date) return setError('Enter the date like 31/03/2027 or 03/2027');
    try {
      await receiveBatch(db, { productId: product.id, qty: n, batchNo: no.trim() || null, expiryDate: date });
      successFeedback();
      toast.show(`${formatQty(n)} ${product.unit} added`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add a batch"
      subtitle="Stock you already have or received without a supplier bill. For supplier deliveries use New purchase."
      footer={<ClayButton label="Add to stock" icon="plus" onPress={save} full />}
    >
      <Field label="Quantity" value={qty} onChangeText={setQty} keyboardType="decimal-pad" suffix={product.unit} autoFocus />
      <Row style={{ alignItems: 'flex-start' }}>
        <Field containerStyle={{ flex: 1 }} label="Batch no." value={no} onChangeText={setNo} autoCapitalize="characters" placeholder="Optional" />
        <Field containerStyle={{ flex: 1.2 }} label="Expiry" value={exp} onChangeText={setExp} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" />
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
          Batches & expiry
        </Text>
        {product.trackStock ? <ClayButton label="Add batch" icon="plus" variant="ghost" size="sm" onPress={() => setAdding(true)} /> : null}
      </Row>
      {batches.length === 0 ? (
        <Text variant="caption" tone="muted">
          No batches yet. Enter the batch and expiry date when you record a purchase, or add one here.
        </Text>
      ) : (
        batches.map((b) => <BatchRow key={b.id} batch={b} unit={product.unit} onPress={() => setOpen(b)} />)
      )}
      {data && data.loose > 0 && batches.length > 0 ? (
        <Text variant="caption" color={colors.muted}>
          {formatQty(data.loose)} {product.unit} not in any batch (from before batches were recorded).
        </Text>
      ) : null}
      <BatchSheet batch={open} unit={product.unit} onClose={() => setOpen(null)} />
      <ReceiveBatchSheet product={product} visible={adding} onClose={() => setAdding(false)} />
    </View>
  );
}

