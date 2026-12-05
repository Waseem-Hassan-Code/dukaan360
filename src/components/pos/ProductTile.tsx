import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { alpha, colors, radius, shadows, space, SPRING, wellShadow } from '@/theme';
import { Icon, PressableScale, Text } from '@/components/ui';
import { formatMoney, formatQty, type MoneyFormat } from '@/lib/money';
import { priceFor, type SaleKind } from '@/lib/cart';
import { toCartProduct, type Product, type ProductPack } from '@/db/types';
import { formatPackQty } from '@/lib/packs';
import { t } from '@/i18n';

function initials(name: string): string {
  const words = name
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z0-9À-￿]+/, ''))
    .filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '•';
}

export const ProductTile = memo(function ProductTile({
  product,
  kind,
  money,
  inCart,
  onAdd,
  onLongPress,
  onAddPack,
}: {
  product: Product;
  kind: SaleKind;
  money: MoneyFormat;
  inCart: number;
  onAdd: (p: Product) => void;
  onLongPress?: (p: Product) => void;
  /** Adds a whole pack (the biggest one) in one tap. */
  onAddPack?: (p: Product, pack: ProductPack) => void;
}) {
  const bigPack = product.packs.length ? product.packs[product.packs.length - 1] : null;
  const accent = product.categoryColor ?? colors.primary;
  const { price, tier } = priceFor(toCartProduct(product), kind, Math.max(1, inCart));
  const out = product.trackStock && product.stockQty <= 0;
  const low = product.trackStock && !out && product.stockQty <= product.reorderLevel;
  const pop = useSharedValue(1);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  return (
    <PressableScale
      style={styles.wrap}
      pressedScale={0.94}
      accessibilityLabel={`${product.name}, ${formatMoney(price, money)}${out ? t(', out of stock') : ''}`}
      onPress={() => {
        pop.value = withSequence(withTiming(1.25, { duration: 90 }), withSpring(1, SPRING.pop));
        onAdd(product);
      }}
      onLongPress={() => onLongPress?.(product)}
    >
      <View style={[styles.tile, out && { opacity: 0.6 }]}>
        <View style={styles.top}>
          <View style={[styles.avatar, { backgroundColor: alpha(accent, 0.16) }]}>
            <Text variant="bodyStrong" color={accent}>
              {initials(product.name)}
            </Text>
          </View>
          {inCart > 0 ? (
            <Animated.View style={[styles.qty, { backgroundColor: accent }, popStyle]}>
              <Text variant="overline" color={colors.white}>
                {formatQty(inCart)}
              </Text>
            </Animated.View>
          ) : null}
        </View>
        <Text variant="label" numberOfLines={2} style={styles.name}>
          {product.name}
        </Text>
        <View style={styles.bottom}>
          <Text variant="amount" style={{ fontSize: 15 }} numberOfLines={1}>
            {formatMoney(price, money)}
          </Text>
          {tier === 'wholesale' ? <Icon name="truck-outline" size={14} color={colors.teal} /> : null}
        </View>
        {product.trackStock ? (
          <Text variant="caption" tone={out ? 'danger' : low ? 'warning' : 'muted'} numberOfLines={1}>
            {out ? t('Out of stock') : t('{packQty} left', { packQty: formatPackQty(product.stockQty, product.unit, product.packs, formatQty) })}
          </Text>
        ) : null}
        {bigPack && onAddPack ? (
          <PressableScale
            pressedScale={0.9}
            haptic
            accessibilityLabel={t('Add one {name} of {name2}', { name: bigPack.name, name2: product.name })}
            onPress={() => {
              pop.value = withSequence(withTiming(1.25, { duration: 90 }), withSpring(1, SPRING.pop));
              onAddPack(product, bigPack);
            }}
            hitSlop={6}
          >
            <View style={[styles.packBtn, { backgroundColor: alpha(colors.teal, 0.14) }]}>
              <Icon name="package-variant-closed" size={14} color={colors.tealDeep} />
              <Text variant="caption" color={colors.tealDeep} style={{ fontWeight: '800' }} numberOfLines={1}>
                + {bigPack.name} ({formatQty(bigPack.factor)})
              </Text>
            </View>
          </PressableScale>
        ) : null}
      </View>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  tile: {
    flex: 1,
    minHeight: 148,
    padding: space.md,
    gap: 6,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
  },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  packBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: wellShadow(0.08, 0.8),
  },
  qty: { minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  name: { minHeight: 36 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 'auto' },
});
