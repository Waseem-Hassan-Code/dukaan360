import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, enterItem, popIn, radius, shadows, space } from '@/theme';
import {
  Badge,
  Chip,
  ChipRow,
  ClayButton,
  ClayTint,
  EmptyState,
  Field,
  Header,
  Icon,
  IconButton,
  Page,
  PressableScale,
  Row,
  TAB_BAR_SPACE,
  Text,
} from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { listProducts, type StockFilter } from '@/db/products';
import { listCategories } from '@/db/categories';
import { expirySummary } from '@/db/batches';
import { formatPackQty } from '@/lib/packs';
import type { Product } from '@/db/types';
import { useSettings } from '@/state/settings';
import { formatMoney, formatQty, type MoneyFormat } from '@/lib/money';
import { t, tn } from '@/i18n';

function StockBadge({ p }: { p: Product }) {
  if (!p.trackStock) return <Badge label={t('Not tracked')} />;
  if (p.stockQty <= 0) return <Badge label={t('Out of stock')} tone="danger" />;
  const qty = formatPackQty(p.stockQty, p.unit, p.packs, formatQty);
  if (p.stockQty <= p.reorderLevel) return <Badge label={t('Low · {qty}', { qty })} tone="warning" />;
  return <Badge label={qty} tone="success" />;
}

function ProductRow({ p, money, index, barcodes }: { p: Product; money: MoneyFormat; index: number; barcodes: boolean }) {
  const accent = p.categoryColor ?? colors.muted;
  return (
    <Animated.View entering={enterItem(index)}>
      <PressableScale
        pressedScale={0.98}
        onPress={() => router.push({ pathname: '/product/[id]', params: { id: String(p.id) } })}
        accessibilityLabel={`${p.name}, ${formatMoney(p.retailPrice, money)}`}
      >
        <View style={styles.row}>
          <View style={[styles.swatch, { backgroundColor: alpha(accent, 0.16) }]}>
            <Icon name="tag-outline" size={20} color={accent} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {p.name}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {(barcodes
                ? [p.categoryName, p.barcode ?? p.sku].filter(Boolean).join(' · ') || t('No barcode')
                : [p.categoryName, p.sku].filter(Boolean).join(' · ')) || t('No category')}
            </Text>
            <StockBadge p={p} />
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <Text variant="amount">{formatMoney(p.retailPrice, money)}</Text>
            {p.wholesalePrice != null ? (
              <Row gap={3}>
                <Icon name="truck-outline" size={13} color={colors.teal} />
                <Text variant="caption" tone="teal">
                  {formatMoney(p.wholesalePrice, money)}
                </Text>
              </Row>
            ) : null}
          </View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

export default function Products() {
  const params = useLocalSearchParams<{ stock?: StockFilter }>();
  const insets = useSafeAreaInsets();
  const { money, settings } = useSettings();
  const [search, setSearch] = useState('');
  const [stock, setStock] = useState<StockFilter>(params.stock ?? 'all');
  const [categoryId, setCategoryId] = useState<number | null>(null);

  useEffect(() => {
    if (params.stock) {
      setStock(params.stock);
      setCategoryId(null);
    }
  }, [params.stock]);

  // The chips work like tabs: one filter at a time (All, Low, Out, or one category).
  const pickStock = (s: StockFilter) => {
    setStock(s);
    setCategoryId(null);
  };
  const pickCategory = (id: number) => {
    setStock('all');
    setCategoryId(categoryId === id ? null : id);
  };

  const { data: products } = useQuery(
    (db) => listProducts(db, { search, stock, categoryId, limit: 1000 }),
    [search, stock, categoryId],
    ['products', 'categories', 'stock'],
  );
  const { data: categories } = useQuery((db) => listCategories(db), [], ['categories', 'products']);
  const { data: expiry } = useQuery((db) => expirySummary(db, settings.expiryAlertDays), [settings.expiryAlertDays], ['stock', 'products']);
  const expiring = (expiry?.expired ?? 0) + (expiry?.soon ?? 0);

  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg }}>
        <Header
          title={t('Products')}
          subtitle={products ? tn('{count} item', '{count} items', products.length) : ' '}
          right={
            <Row>
              <IconButton
                icon="truck-delivery-outline"
                tint={colors.teal}
                accessibilityLabel={t('Receive stock from a supplier')}
                onPress={() => router.push('/purchase/new')}
              />
              <IconButton icon="shape-outline" accessibilityLabel={t('Categories')} onPress={() => router.push('/categories')} />
              {settings.useBarcodes ? (
                <IconButton
                  icon="barcode-scan"
                  accessibilityLabel={t('Find product by barcode')}
                  onPress={() => router.push({ pathname: '/scanner', params: { mode: 'find' } })}
                />
              ) : null}
            </Row>
          }
        />
        <Row style={{ marginBottom: space.md }}>
          <ClayButton label={t('Count')} icon="clipboard-check-outline" variant="neutral" size="sm" onPress={() => router.push('/counts')} style={{ flex: 1 }} full />
          <ClayButton label={t('Labels')} icon="tag-multiple-outline" variant="neutral" size="sm" onPress={() => router.push('/labels')} style={{ flex: 1 }} full />
          <ClayButton
            label={expiring ? t('Expiry ({expiring})', { expiring }) : t('Expiry')}
            icon="calendar-clock"
            variant={expiry?.expired ? 'danger' : 'neutral'}
            size="sm"
            onPress={() => router.push('/expiry')}
            style={{ flex: 1 }}
            full
          />
        </Row>
        <Field value={search} onChangeText={setSearch} placeholder={settings.useBarcodes ? t('Search name, SKU or barcode') : t('Search name or item code')} icon="magnify" autoCorrect={false} />
      </View>
      <ChipRow>
        <Chip label={t('All')} selected={stock === 'all' && categoryId == null} onPress={() => pickStock('all')} />
        <Chip label={t('Low stock')} icon="alert-outline" selected={stock === 'low'} onPress={() => pickStock('low')} color={colors.warning} />
        <Chip label={t('Out of stock')} icon="close-circle-outline" selected={stock === 'out'} onPress={() => pickStock('out')} color={colors.danger} />
        {categories?.map((c) => (
          <Chip
            key={c.id}
            label={c.name}
            dot={c.color}
            color={c.color}
            selected={categoryId === c.id}
            onPress={() => pickCategory(c.id)}
          />
        ))}
      </ChipRow>
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={products ?? []}
        keyExtractor={(p) => String(p.id)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: TAB_BAR_SPACE + insets.bottom + 80 }}
        renderItem={({ item, index }) => (
          <View style={{ paddingHorizontal: space.lg }}>
            <ProductRow p={item} money={money} index={index} barcodes={settings.useBarcodes} />
          </View>
        )}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          products ? (
            <EmptyState
              icon="package-variant"
              title={search || stock !== 'all' || categoryId ? t('Nothing here') : t('No products yet')}
              message={search || stock !== 'all' || categoryId ? t('Try a different search or filter.') : (settings.useBarcodes ? t('Add your first product, or scan its barcode.') : t('Add your first product.'))}
              action={search || stock !== 'all' || categoryId ? undefined : t('Add product')}
              onAction={() => router.push({ pathname: '/product/[id]', params: { id: 'new' } })}
            />
          ) : null
        }
      />
      <Animated.View entering={popIn(250)} style={[styles.fab, { bottom: TAB_BAR_SPACE + insets.bottom }]}>
        <PressableScale
          haptic
          pressedScale={0.9}
          accessibilityLabel={t('Add product')}
          onPress={() => router.push({ pathname: '/product/[id]', params: { id: 'new' } })}
        >
          <ClayTint color={colors.primary} rounded="lg" style={styles.fabFace}>
            <Icon name="plus" size={30} color={colors.white} />
          </ClayTint>
        </PressableScale>
      </Animated.View>
    </Page>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
  swatch: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: space.xl },
  fabFace: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
});
