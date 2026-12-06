import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import { Badge, Chip, ClayButton, EmptyState, Field, Header, IconBlob, Page, PressableScale, Row, Sheet, Text, useToast } from '@/components/ui';
import { useDb, useQuery } from '@/db/hooks';
import { listCounts, startCount } from '@/db/counts';
import { listCategories } from '@/db/categories';
import type { StockCount } from '@/db/types';
import { useSettings } from '@/state/settings';
import { formatDateTime } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { Guard } from '@/components/staff/Guard';
import { t } from '@/i18n';

function statusBadge(c: StockCount) {
  if (c.status === 'open') return <Badge label={t('In progress')} tone="warning" icon="progress-clock" />;
  if (c.status === 'discarded') return <Badge label={t('Discarded')} />;
  return <Badge label={t('Applied')} tone="success" icon="check" />;
}

/** Stock count sessions: count the shelf, compare with the record, fix the stock. */
function CountsInner() {
  const db = useDb();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { money, locale, settings } = useSettings();
  const [starting, setStarting] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [note, setNote] = useState('');

  const { data } = useQuery(
    async (d) => {
      const [counts, categories] = await Promise.all([listCounts(d), listCategories(d)]);
      return { counts, categories };
    },
    [],
    ['counts', 'categories'],
  );

  const start = async () => {
    try {
      const id = await startCount(db, { categoryId, note, prefix: settings.countPrefix });
      setStarting(false);
      setNote('');
      router.push({ pathname: '/count/[id]', params: { id: String(id) } });
    } catch (e) {
      toast.show(e instanceof Error ? t(e.message) : t('Could not start'), 'danger');
    }
  };

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={data?.counts ?? []}
        keyExtractor={(c) => String(c.id)}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: space.lg }}>
            <Header title={t('Stock counts')} subtitle={t('Count what is on the shelf and fix the differences')} back />
          </View>
        }
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: insets.bottom + 110 }}
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => (
          <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg }}>
            <PressableScale
              pressedScale={0.98}
              onPress={() => router.push({ pathname: '/count/[id]', params: { id: String(item.id) } })}
              accessibilityLabel={`${item.number}, ${item.status}`}
            >
              <Row style={styles.row}>
                <IconBlob
                  name="clipboard-check-outline"
                  color={item.status === 'open' ? colors.warning : item.status === 'applied' ? colors.success : colors.muted}
                  soft={item.status === 'open' ? colors.warningSoft : item.status === 'applied' ? colors.successSoft : colors.sunken}
                  size={42}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Row gap={6}>
                    <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {item.categoryName ?? t('All products')}
                    </Text>
                    {statusBadge(item)}
                  </Row>
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {[item.number, formatDateTime(item.appliedAt ?? item.createdAt, locale), item.note].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {item.status === 'applied' ? (
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text variant="amount" color={item.varianceValue < 0 ? colors.danger : item.varianceValue > 0 ? colors.success : colors.ink}>
                      {item.varianceValue > 0 ? '+' : ''}
                      {formatMoney(item.varianceValue, money)}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t('{itemsCounted} items', { itemsCounted: item.itemsCounted })}
                    </Text>
                  </View>
                ) : null}
              </Row>
            </PressableScale>
          </Animated.View>
        )}
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon="clipboard-check-outline"
              title={t('No counts yet')}
              message={t('Count one shelf or category at a time. Scan items or type the quantity; the app works out what is missing or extra.')}
            />
          ) : null
        }
      />
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton label={t('Start a count')} icon="plus" size="lg" onPress={() => setStarting(true)} full />
      </View>

      <Sheet
        visible={starting}
        onClose={() => setStarting(false)}
        title={t('What are you counting?')}
        subtitle={t('Only products you count are changed. Selling during the count is fine.')}
        footer={<ClayButton label={t('Start counting')} icon="clipboard-check-outline" onPress={start} full />}
      >
        <Row style={{ flexWrap: 'wrap' }}>
          <Chip
            label={settings.useBarcodes ? t('Anything (scan as you go)') : t('Any product')}
            icon={settings.useBarcodes ? 'barcode-scan' : 'package-variant'}
            selected={categoryId == null}
            onPress={() => setCategoryId(null)}
          />
          {data?.categories.map((c) => (
            <Chip key={c.id} label={c.name} dot={c.color} color={c.color} selected={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
          ))}
        </Row>
        <Text variant="caption" tone="muted">
          {t('Choosing a category lists all its products, so you can see what is still left to count.')}
        </Text>
        <Field label={t('Note (optional)')} value={note} onChangeText={setNote} placeholder={t('e.g. Shelf 3, month-end')} />
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, boxShadow: shadows.soft },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
  },
});

export default function Counts() {
  return (
    <Guard perm="counts" title={t('Stock counts')}>
      <CountsInner />
    </Guard>
  );
}
