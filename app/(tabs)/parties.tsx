import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, popIn, radius, space } from '@/theme';
import {
  AnimatedNumber,
  Chip,
  ChipRow,
  Clay,
  ClayTint,
  EmptyState,
  Field,
  Header,
  Icon,
  IconButton,
  Page,
  PressableScale,
  Row,
  Segmented,
  TAB_BAR_SPACE,
  Text,
} from '@/components/ui';
import { PartyRow } from '@/components/parties/PartyBits';
import { useQuery } from '@/db/hooks';
import { balanceTotals, listAreas, listParties, type PartyFilter } from '@/db/parties';
import { useSettings } from '@/state/settings';
import { customerWord } from '@/lib/business';
import { formatMoney } from '@/lib/money';
import { t, tn } from '@/i18n';

export default function Ledger() {
  const insets = useSafeAreaInsets();
  const { settings, money } = useSettings();
  const [filter, setFilter] = useState<PartyFilter>('customers');
  const [search, setSearch] = useState('');
  const [area, setArea] = useState<string | null>(null);
  const word = customerWord(settings.businessType, true);

  const { data } = useQuery(
    async (db) => {
      const [parties, totals, areas] = await Promise.all([listParties(db, { filter, search, area }), balanceTotals(db), listAreas(db)]);
      return { parties, totals, areas };
    },
    [filter, search, area],
    ['parties', 'sales', 'purchases', 'payments'],
  );

  const tot = data?.totals;
  const fmt = (v: number) => formatMoney(v, money);
  const newKind = filter === 'suppliers' ? 'supplier' : 'customer';

  const header = (
    <View style={{ gap: space.md, paddingHorizontal: space.lg }}>
      <Header
        title={t('Ledger')}
        subtitle={t('Credit accounts: who owes you, and whom you owe')}
        right={
          <Row>
          <IconButton icon="clipboard-list-outline" accessibilityLabel={t('Orders and quotations')} onPress={() => router.push('/orders')} />
          <IconButton
            icon="cash-sync"
            accessibilityLabel={t('Record a payment')}
            onPress={() => router.push({ pathname: '/payment', params: { direction: filter === 'suppliers' ? 'out' : 'in' } })}
          />
          </Row>
        }
      />
      <Row gap={space.md}>
        <Animated.View entering={enterItem(0)} style={{ flex: 1 }}>
          <PressableScale onPress={() => setFilter('customers')} accessibilityLabel={t('Total to receive')}>
            <ClayTint color={colors.success} rounded="lg" strength={0.8} style={styles.total}>
              <Row gap={6}>
                <Icon name="arrow-bottom-left" size={18} color={colors.white} />
                <Text variant="label" color="rgba(255,255,255,0.9)">
                  {t('To receive')}
                </Text>
              </Row>
              <AnimatedNumber value={tot?.toReceive ?? 0} format={fmt} variant="heading" color={colors.white} numberOfLines={1} adjustsFontSizeToFit />
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                {tn('from {count} account', 'from {count} accounts', tot?.receiveCount ?? 0)}
              </Text>
            </ClayTint>
          </PressableScale>
        </Animated.View>
        <Animated.View entering={enterItem(1)} style={{ flex: 1 }}>
          <PressableScale onPress={() => setFilter('suppliers')} accessibilityLabel={t('Total to pay')}>
            <ClayTint color={colors.danger} rounded="lg" strength={0.8} style={styles.total}>
              <Row gap={6}>
                <Icon name="arrow-top-right" size={18} color={colors.white} />
                <Text variant="label" color="rgba(255,255,255,0.9)">
                  {t('To pay')}
                </Text>
              </Row>
              <AnimatedNumber value={tot?.toPay ?? 0} format={fmt} variant="heading" color={colors.white} numberOfLines={1} adjustsFontSizeToFit />
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                {tn('to {count} account', 'to {count} accounts', tot?.payCount ?? 0)}
              </Text>
            </ClayTint>
          </PressableScale>
        </Animated.View>
      </Row>
      <Segmented<PartyFilter>
        options={[
          { value: 'customers', label: word, icon: 'account-group-outline' },
          { value: 'suppliers', label: t('Suppliers'), icon: 'truck-delivery-outline' },
          { value: 'all', label: t('All') },
        ]}
        value={filter}
        onChange={setFilter}
        color={filter === 'suppliers' ? colors.teal : colors.primary}
      />
      <Field value={search} onChangeText={setSearch} placeholder={t('Search name, phone or area')} icon="magnify" autoCorrect={false} />
      {data && data.areas.length > 0 ? (
        <ChipRow style={{ marginHorizontal: -space.lg }}>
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
        data={data?.parties ?? []}
        keyExtractor={(p) => String(p.id)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: TAB_BAR_SPACE + insets.bottom + 80 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => (
          <View style={{ paddingHorizontal: space.lg }}>
            <PartyRow party={item} money={money} index={index} onPress={() => router.push({ pathname: '/party/[id]', params: { id: String(item.id) } })} />
          </View>
        )}
        ListEmptyComponent={
          data ? (
            <Clay rounded="xl" style={{ marginHorizontal: space.lg }}>
              <EmptyState
                icon="book-account-outline"
                title={search ? t('No match') : filter === 'suppliers' ? t('No suppliers yet') : t('No {word} yet', { word: t(word).toLowerCase() })}
                message={
                  search
                    ? t('Try another name or number.')
                    : filter === 'suppliers'
                      ? t('Add the companies and vendors you buy from. Unpaid purchases are tracked here.')
                      : t('Add people you sell to on credit. Unpaid amounts carry over to their next bill.')
                }
                action={search ? undefined : (newKind === 'supplier' ? t('Add supplier') : t('Add customer'))}
                onAction={() => router.push({ pathname: '/party/edit/[id]', params: { id: 'new', kind: newKind } })}
              />
            </Clay>
          ) : null
        }
      />
      <Animated.View entering={popIn(250)} style={[styles.fab, { bottom: TAB_BAR_SPACE + insets.bottom }]}>
        <PressableScale
          haptic
          pressedScale={0.9}
          accessibilityLabel={(newKind === 'supplier' ? t('Add supplier') : t('Add customer'))}
          onPress={() => router.push({ pathname: '/party/edit/[id]', params: { id: 'new', kind: newKind } })}
        >
          <ClayTint color={filter === 'suppliers' ? colors.teal : colors.primary} rounded="lg" style={styles.fabFace}>
            <Icon name="account-plus" size={28} color={colors.white} />
          </ClayTint>
        </PressableScale>
      </Animated.View>
    </Page>
  );
}

const styles = StyleSheet.create({
  total: { padding: space.md, gap: 2, borderRadius: radius.lg },
  fab: { position: 'absolute', right: space.xl },
  fabFace: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
});
