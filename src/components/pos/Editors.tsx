import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { colors, space } from '@/theme';
import { Chip, ClayButton, Field, Row, Segmented, Sheet, Text } from '@/components/ui';
import { formatMoney, moneyToInput, parseMoney, parseQty, type MoneyFormat } from '@/lib/money';
import { priceFor, type CartProduct, type ComputedLine, type Discount, type SaleKind } from '@/lib/cart';
import { asPack, baseOf, packLabel } from '@/lib/packs';
import { t } from '@/i18n';

type DiscountType = 'percent' | 'amount';

function discountInput(d: Discount | null, decimals: number): { type: DiscountType; text: string } {
  if (!d) return { type: 'percent', text: '' };
  return d.type === 'percent'
    ? { type: 'percent', text: String(d.value / 100) }
    : { type: 'amount', text: moneyToInput(d.value, decimals) };
}

function parseDiscount(type: DiscountType, text: string): Discount | null | 'invalid' {
  if (!text.trim()) return null;
  if (type === 'percent') {
    const n = parseQty(text);
    if (n == null || n < 0 || n > 100) return 'invalid';
    return n === 0 ? null : { type: 'percent', value: Math.round(n * 100) };
  }
  const m = parseMoney(text);
  if (m == null || m < 0) return 'invalid';
  return m === 0 ? null : { type: 'amount', value: m };
}

/** Edit one cart line: quantity, price override, discount. */
export function LineEditor({
  line,
  discount,
  money,
  onClose,
  onSave,
  onRemove,
  product,
  kind = 'retail',
  onSwitchUnit,
}: {
  line: ComputedLine | null;
  /** The line's product snapshot, for its pack options. */
  product?: CartProduct | null;
  kind?: SaleKind;
  /** Sell this line by the pack (or back in the base unit with null). */
  onSwitchUnit?: (packId: number | null) => void;
  /** The line's discount as entered (percent or amount). */
  discount: Discount | null;
  money: MoneyFormat;
  onClose: () => void;
  onSave: (patch: { qty: number; priceOverride: number | null; discount: Discount | null }) => void;
  onRemove: () => void;
}) {
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [dType, setDType] = useState<DiscountType>('percent');
  const [dText, setDText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!line) return;
    setQty(String(line.qty));
    setPrice(line.tier === 'custom' ? moneyToInput(line.unitPrice, money.decimals) : '');
    const d = discountInput(discount, money.decimals);
    setDType(d.type);
    setDText(d.text);
    setError(null);
  }, [line, discount, money.decimals]);

  const save = () => {
    const q = parseQty(qty);
    if (q == null || q < 0) return setError(t('Enter a valid quantity'));
    let override: number | null = null;
    if (price.trim()) {
      const p = parseMoney(price);
      if (p == null || p < 0) return setError(t('Enter a valid price'));
      override = p;
    }
    const d = parseDiscount(dType, dText);
    if (d === 'invalid') return setError(dType === 'percent' ? t('Discount must be 0–100%') : t('Enter a valid discount'));
    onSave({ qty: q, priceOverride: override, discount: d });
  };

  return (
    <Sheet
      visible={!!line}
      onClose={onClose}
      title={line?.name}
      subtitle={line ? t('Price list: {money} / {unit}', { money: formatMoney(line.unitPrice, money), unit: line.unit }) : undefined}
      footer={
        <Row>
          <ClayButton label={t('Remove')} variant="neutral" icon="trash-can-outline" onPress={onRemove} />
          <ClayButton label={t('Save')} icon="check" onPress={save} style={{ flex: 1 }} full />
        </Row>
      }
    >
      {product && onSwitchUnit && (baseOf(product).packs?.length ?? 0) > 0 ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label" tone="soft">
            {t('Sell by')}
          </Text>
          <Row style={{ flexWrap: 'wrap' }}>
            {[null, ...(baseOf(product).packs ?? [])].map((k) => {
              const base = baseOf(product);
              const snap = asPack(base, k);
              const selected = (product.packId ?? null) === (k?.id ?? null);
              return (
                <Chip
                  key={k?.id ?? 'base'}
                  label={`${k ? packLabel(k, base.unit) : base.unit} · ${formatMoney(priceFor(snap, kind, 1).price, money)}`}
                  icon={k ? 'package-variant-closed' : 'cube-outline'}
                  selected={selected}
                  onPress={() => {
                    if (!selected) onSwitchUnit(k?.id ?? null);
                  }}
                />
              );
            })}
          </Row>
        </View>
      ) : null}
      <Field label={t('Quantity ({unit})', { unit: line?.unit ?? 'pc' })} value={qty} onChangeText={setQty} keyboardType="decimal-pad" selectTextOnFocus />
      <Field
        label={t('Custom unit price')}
        hint={t('Leave empty to use the retail or wholesale price.')}
        value={price}
        onChangeText={setPrice}
        keyboardType="decimal-pad"
        prefix={money.currency}
      />
      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="soft">
          {t('Line discount')}
        </Text>
        <Segmented
          options={[
            { value: 'percent', label: t('Percent') },
            { value: 'amount', label: t('Amount') },
          ]}
          value={dType}
          onChange={setDType}
          color={colors.success}
        />
        <Field
          value={dText}
          onChangeText={setDText}
          keyboardType="decimal-pad"
          placeholder="0"
          suffix={dType === 'percent' ? '%' : money.currency}
        />
      </View>
      {error ? (
        <Text variant="label" tone="danger">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

/** Discount on the whole cart (spread across lines so tax stays correct). */
export function CartDiscountEditor({
  visible,
  current,
  money,
  onClose,
  onSave,
}: {
  visible: boolean;
  current: Discount | null;
  money: MoneyFormat;
  onClose: () => void;
  onSave: (d: Discount | null) => void;
}) {
  const [type, setType] = useState<DiscountType>('percent');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const d = discountInput(current, money.decimals);
    setType(d.type);
    setText(d.text);
    setError(null);
  }, [visible, current, money.decimals]);

  const presets = [5, 10, 15, 20];

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('Cart discount')}
      footer={
        <Row>
          {current ? <ClayButton label={t('Remove')} variant="neutral" onPress={() => onSave(null)} /> : null}
          <ClayButton
            label={t('Apply')}
            icon="check"
            style={{ flex: 1 }}
            full
            onPress={() => {
              const d = parseDiscount(type, text);
              if (d === 'invalid') return setError(type === 'percent' ? t('Discount must be 0–100%') : t('Enter a valid amount'));
              onSave(d);
            }}
          />
        </Row>
      }
    >
      <Segmented
        options={[
          { value: 'percent', label: t('Percent'), icon: 'percent-outline' },
          { value: 'amount', label: t('Amount'), icon: 'cash' },
        ]}
        value={type}
        onChange={setType}
        color={colors.success}
      />
      <Field
        value={text}
        onChangeText={setText}
        keyboardType="decimal-pad"
        placeholder="0"
        autoFocus
        suffix={type === 'percent' ? '%' : money.currency}
        error={error}
      />
      {type === 'percent' ? (
        <Row style={{ flexWrap: 'wrap' }}>
          {presets.map((p) => (
            <ClayButton key={p} label={`${p}%`} size="sm" variant="neutral" onPress={() => setText(String(p))} />
          ))}
        </Row>
      ) : null}
    </Sheet>
  );
}
