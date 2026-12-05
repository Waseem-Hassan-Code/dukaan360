import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutLeft } from 'react-native-reanimated';
import { colors, enterItem, layoutTransition, radius, space } from '@/theme';
import { Badge, ClayButton, Divider, EmptyState, Icon, PressableScale, Row, Stepper, Text } from '@/components/ui';
import { formatMoney, formatPercent, formatQty, type MoneyFormat } from '@/lib/money';
import type { CartTotals, ComputedLine, Discount } from '@/lib/cart';
import { useCart } from '@/state/cart';
import { useSettings } from '@/state/settings';
import { customerWord } from '@/lib/business';

export function CartLineRow({
  line,
  money,
  index,
  onEdit,
}: {
  line: ComputedLine;
  money: MoneyFormat;
  index: number;
  onEdit: (key: string) => void;
}) {
  const { setQty } = useCart();
  const step = line.unit === 'kg' || line.unit === 'l' || line.unit === 'm' ? 0.5 : 1;
  return (
    <Animated.View entering={enterItem(index)} exiting={FadeOutLeft.duration(180)} layout={layoutTransition}>
      <PressableScale pressedScale={0.98} onPress={() => onEdit(line.key)} accessibilityLabel={`Edit ${line.name}`}>
        <View style={styles.line}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="bodyStrong" numberOfLines={2}>
              {line.name}
            </Text>
            <Text variant="caption" tone="muted">
              {formatMoney(line.unitPrice, money)} / {line.unit}
            </Text>
            <Row gap={4} style={{ flexWrap: 'wrap' }}>
              {line.tier === 'wholesale' ? <Badge label="Wholesale price" tone="teal" icon="truck-outline" /> : null}
              {line.tier === 'custom' ? <Badge label="Custom price" tone="plum" /> : null}
              {line.lineDiscount > 0 ? <Badge label={`−${formatMoney(line.lineDiscount, money)}`} tone="success" /> : null}
              {line.overStock ? <Badge label="More than in stock" tone="warning" icon="alert" /> : null}
            </Row>
            {line.nextTier ? (
              <Text variant="caption" tone="teal">
                Buy {formatQty(line.nextTier.minQty)}+ for {formatMoney(line.nextTier.price, money)} each
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 8 }}>
            <Text variant="amount">{formatMoney(line.gross - line.lineDiscount, money)}</Text>
            <Stepper compact value={line.qty} step={step} onChange={(q) => setQty(line.key, q)} />
          </View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

function discountLabel(d: Discount | null, money: MoneyFormat): string {
  if (!d) return 'Add discount';
  return d.type === 'percent' ? `${formatPercent(d.value)} off` : `${formatMoney(d.value, money)} off`;
}

export function TotalsBlock({ totals, money, taxLabel }: { totals: CartTotals; money: MoneyFormat; taxLabel: string }) {
  const { settings } = useSettings();
  const line = (label: string, value: string, tone?: 'success' | 'muted') => (
    <View style={styles.totalRow}>
      <Text variant="body" tone={tone === 'success' ? 'success' : 'soft'}>
        {label}
      </Text>
      <Text variant="bodyStrong" tone={tone === 'success' ? 'success' : 'ink'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </View>
  );
  return (
    <View style={{ gap: 4 }}>
      {line('Subtotal', formatMoney(totals.subtotal, money))}
      {totals.discountTotal > 0 ? line('Discount', `−${formatMoney(totals.discountTotal, money)}`, 'success') : null}
      {settings.taxEnabled && totals.taxTotal > 0
        ? line(`${taxLabel}${settings.taxMode === 'inclusive' ? ' (included)' : ''}`, formatMoney(totals.taxTotal, money))
        : null}
    </View>
  );
}

/** The cart: lines, discount, totals and the Charge button. */
export function CartPanel({
  onEditLine,
  onDiscount,
  onCharge,
  onHold,
  onClear,
  onCustomer,
  onSaveOrder,
}: {
  onEditLine: (key: string) => void;
  onDiscount: () => void;
  onCharge: () => void;
  onHold: () => void;
  onClear: () => void;
  onCustomer: () => void;
  onSaveOrder: () => void;
}) {
  const { totals, cart, setParty } = useCart();
  const { money, settings } = useSettings();
  const empty = totals.lines.length === 0;
  const party = cart.party ?? null;
  const word = customerWord(settings.businessType);

  return (
    <View style={styles.panel}>
      <Row style={{ paddingHorizontal: space.lg }}>
        <Text variant="heading" style={{ flex: 1 }}>
          Cart
        </Text>
        {cart.kind === 'wholesale' ? <Badge label="Wholesale" tone="teal" icon="truck-outline" /> : null}
        {!empty ? (
          <>
            <ClayButton label="Hold" icon="pause-circle-outline" size="sm" variant="neutral" onPress={onHold} />
            <ClayButton label="Clear" size="sm" variant="ghost" onPress={onClear} />
          </>
        ) : null}
      </Row>

      {cart.orderRef ? (
        <Row style={[styles.orderBanner, { marginHorizontal: space.lg }]}>
          <Icon name="clipboard-check-outline" size={20} color={colors.plum} />
          <Text variant="label" color={colors.plum} style={{ flex: 1 }}>
            {cart.orderRef.type === 'quote' ? 'Converting quotation' : 'Delivering order'} {cart.orderRef.number}. Adjust quantities, then charge.
          </Text>
        </Row>
      ) : null}
      <PressableScale onPress={onCustomer} pressedScale={0.98} haptic accessibilityLabel={`Choose ${word.toLowerCase()}`} style={{ marginHorizontal: space.lg }}>
        <Row style={[styles.customer, party ? styles.customerOn : null]}>
          <Icon name={party ? 'account-check' : 'account-outline'} size={20} color={party ? colors.tealDeep : colors.muted} />
          <View style={{ flex: 1 }}>
            <Text variant="label" tone={party ? 'teal' : 'muted'} numberOfLines={1}>
              {party ? party.name : `Walk-in ${word.toLowerCase()}`}
            </Text>
            <Text variant="caption" tone="muted">
              {party ? 'Bill goes on their account' : 'Tap to sell on account / credit'}
            </Text>
          </View>
          {party ? (
            <PressableScale onPress={() => setParty(null)} hitSlop={10} accessibilityLabel="Remove customer" pressedScale={0.85}>
              <Icon name="close-circle" size={20} color={colors.muted} />
            </PressableScale>
          ) : (
            <Icon name="chevron-right" size={20} color={colors.faint} />
          )}
        </Row>
      </PressableScale>

      {empty ? (
        <EmptyState icon="cart-outline" title="Cart is empty" message="Tap a product or scan a barcode to start a sale." />
      ) : (
        <View style={{ paddingHorizontal: space.lg }}>
          {totals.lines.map((l, i) => (
            <View key={l.key}>
              {i > 0 ? <Divider /> : null}
              <CartLineRow line={l} money={money} index={i} onEdit={onEditLine} />
            </View>
          ))}
        </View>
      )}

      {!empty ? (
        <View style={styles.footer}>
          <PressableScale onPress={onDiscount} pressedScale={0.98} haptic accessibilityLabel="Cart discount">
            <Row style={styles.discount}>
              <Icon name="percent-outline" size={18} color={colors.success} />
              <Text variant="label" tone="success" style={{ flex: 1 }}>
                {discountLabel(cart.discount, money)}
              </Text>
              <Icon name="chevron-right" size={20} color={colors.faint} />
            </Row>
          </PressableScale>
          <TotalsBlock totals={totals} money={money} taxLabel={settings.taxLabel} />
          {!cart.orderRef ? (
            <ClayButton label="Save as quotation or order" icon="clipboard-text-outline" variant="ghost" size="sm" onPress={onSaveOrder} />
          ) : null}
          <ClayButton
            label={`Charge ${formatMoney(totals.total, money)}`}
            icon="cash-fast"
            size="lg"
            variant={cart.kind === 'wholesale' ? 'teal' : 'primary'}
            onPress={onCharge}
            full
          />
          <Text variant="caption" tone="muted" align="center">
            {formatQty(totals.itemCount)} item{totals.itemCount === 1 ? '' : 's'} · {totals.lineCount} line
            {totals.lineCount === 1 ? '' : 's'}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.md },
  line: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  footer: { gap: space.md, paddingHorizontal: space.lg },
  discount: {
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.successSoft,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  customer: {
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
  },
  customerOn: { backgroundColor: colors.tealSoft },
  orderBanner: {
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.plumSoft,
  },
});
