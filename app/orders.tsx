import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import {
  Badge,
  Chip,
  ChipRow,
  Clay,
  ClayButton,
  EmptyState,
  Field,
  Header,
  IconBlob,
  Page,
  PressableScale,
  Row,
  Segmented,
  Text,
} from '@/components/ui';
import { useQuery } from '@/db/hooks';
import { listOrders, orderCounts } from '@/db/orders';
import { getParty, listAreas } from '@/db/parties';
import type { Order, OrderStatus, OrderType } from '@/db/types';
import { useSettings } from '@/state/settings';
import { dayKey, formatDate } from '@/lib/dates';
import { formatDay } from '@/lib/expiry';
import { formatMoney, formatQty } from '@/lib/money';
import { t, tn } from '@/i18n';

type StatusFilter = OrderStatus | 'all';

function dueBadge(o: Order, today: string): { label: string; tone: 'danger' | 'warning' | 'teal' } | null {
  if (o.status !== 'open' || !o.dueDate) return null;
  if (o.type === 'quote') return o.dueDate < today ? { label: t('Expired'), tone: 'danger' } : null;
  if (o.dueDate < today) return { label: t('Overdue'), tone: 'danger' };
  if (o.dueDate === today) return { label: t('Due today'), tone: 'warning' };
  return { label: formatDay(o.dueDate), tone: 'teal' };
}

export default function Orders() {
  const params = useLocalSearchParams<{ partyId?: string; type?: OrderType }>();
  const partyId = params.partyId ? Number(params.partyId) : undefined;
  const insets = useSafeAreaInsets();
  const { money, locale } = useSettings();
  const [type, setType] = useState<OrderType>(params.type ?? 'order');
  const [status, setStatus] = useState<StatusFilter>('open');
  const [area, setArea] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const today = dayKey(new Date());

  const { data } = useQuery(
    async (db) => {
      const [orders, areas, counts, party] = await Promise.all([
        listOrders(db, { type, status, area, search, partyId }),
        listAreas(db),
        orderCounts(db, today),
        partyId != null ? getParty(db, partyId) : Promise.resolve(null),
      ]);
      return { orders, areas, counts, party };
    },
    [type, status, area, search, partyId, today],
    ['orders', 'parties'],
  );

  const c = data?.counts;
  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header
          title={t('Orders & quotes')}
          subtitle={data?.party ? data.party.name : t('Book now, deliver and bill later')}
          back
        />
        <Segmented<OrderType>
          options={[
            { value: 'order', label: `${t('Orders')}${c?.openOrders ? ` (${c.openOrders})` : ''}`, icon: 'truck-delivery-outline' },
            { value: 'quote', label: `${t('Quotations')}${c?.openQuotes ? ` (${c.openQuotes})` : ''}`, icon: 'file-document-edit-outline' },
          ]}
          value={type}
          onChange={setType}
          color={type === 'quote' ? colors.teal : colors.primary}
        />
        {type === 'order' && c && c.openOrders > 0 && !partyId ? (
          <Clay rounded="lg" style={styles.summary}>
            <View style={{ flex: 1 }}>
              <Text variant="label" tone="muted">
                {t('Open orders value')}
              </Text>
              <Text variant="heading">{formatMoney(c.openOrderValue, money)}</Text>
            </View>
            {c.dueToday > 0 ? <Badge label={t('{dueToday} due today or late', { dueToday: c.dueToday })} tone="warning" icon="clock-alert-outline" /> : null}
          </Clay>
        ) : null}
        <Field value={search} onChangeText={setSearch} placeholder={t('Number, customer or area')} icon="magnify" autoCorrect={false} />
      </View>
      <ChipRow>
        {(['open', 'delivered', 'cancelled', 'all'] as StatusFilter[]).map((s) => (
          <Chip
            key={s}
            label={s === 'open' ? t('Open') : s === 'delivered' ? (type === 'quote' ? t('Accepted') : t('Delivered')) : s === 'cancelled' ? t('Cancelled') : t('All')}
            selected={status === s}
            onPress={() => setStatus(s)}
          />
        ))}
      </ChipRow>
      {data && data.areas.length > 0 && !partyId ? (
        <ChipRow>
          <Chip label={t('All areas')} icon="map-marker-multiple-outline" selected={area == null} onPress={() => setArea(null)} color={colors.plum} />
          {data.areas.map((a) => (
            <Chip key={a} label={a} selected={area === a} onPress={() => setArea(area === a ? null : a)} color={colors.plum} />
          ))}
        </ChipRow>
      ) : null}
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={data?.orders ?? []}
        keyExtractor={(o) => String(o.id)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: insets.bottom + 110 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => {
          const due = dueBadge(item, today);
          return (
            <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg }}>
              <PressableScale
                pressedScale={0.98}
                onPress={() => router.push({ pathname: '/order/[id]', params: { id: String(item.id) } })}
                accessibilityLabel={`${item.number}, ${formatMoney(item.total, money)}`}
              >
                <Row style={styles.row}>
                  <IconBlob
                    name={item.type === 'quote' ? 'file-document-edit-outline' : 'truck-delivery-outline'}
                    color={item.status === 'cancelled' ? colors.muted : item.type === 'quote' ? colors.teal : colors.primary}
                    soft={item.status === 'cancelled' ? colors.sunken : item.type === 'quote' ? colors.tealSoft : colors.primarySoft}
                    size={42}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row gap={6}>
                      <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {item.partyName ?? item.customerName ?? item.number}
                      </Text>
                      {item.status === 'delivered' ? <Badge label={item.type === 'quote' ? t('Accepted') : t('Delivered')} tone="success" /> : null}
                      {item.status === 'cancelled' ? <Badge label={t('Cancelled')} /> : null}
                      {due ? <Badge label={due.label} tone={due.tone} /> : null}
                    </Row>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {[item.number, item.area, tn('{count} item', '{count} items', item.itemCount, { count: formatQty(item.itemCount) }), formatDate(item.createdAt, locale)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text variant="amount">{formatMoney(item.total, money)}</Text>
                </Row>
              </PressableScale>
            </Animated.View>
          );
        }}
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon={type === 'quote' ? 'file-document-edit-outline' : 'clipboard-list-outline'}
              title={type === 'quote' ? t('No quotations here') : t('No orders here')}
              message={t('Add items in Sell, then tap “Save as quotation or order” in the cart.')}
            />
          ) : null
        }
      />
      <View style={[styles.bar, { paddingBottom: insets.bottom + space.md }]}>
        <ClayButton
          label={type === 'quote' ? t('New quotation') : t('Book a new order')}
          icon="plus"
          size="lg"
          variant={type === 'quote' ? 'teal' : 'primary'}
          onPress={() => router.navigate('/sell')}
          full
        />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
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
