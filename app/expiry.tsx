import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, enterItem, radius, shadows, space } from '@/theme';
import { Chip, ChipRow, Clay, ClayButton, EmptyState, Header, IconBlob, Page, Row, Text } from '@/components/ui';
import { BatchRow, BatchSheet } from '@/components/products/BatchSection';
import { useQuery } from '@/db/hooks';
import { expiringBatches, expirySummary } from '@/db/batches';
import type { Batch } from '@/db/types';
import { useSettings } from '@/state/settings';
import { dayKey } from '@/lib/dates';
import { dayPlus } from '@/lib/expiry';
import { formatMoney } from '@/lib/money';
import { t } from '@/i18n';

type Window = 'expired' | 7 | 30 | 90 | 'alert';

/** Batches that have expired or will soon, with their value at cost. */
export default function ExpiryScreen() {
  const insets = useSafeAreaInsets();
  const { settings, money } = useSettings();
  const alert = settings.expiryAlertDays;
  const [win, setWin] = useState<Window>('alert');
  const [open, setOpen] = useState<Batch | null>(null);
  const today = dayKey(new Date());
  const days = win === 'expired' ? -1 : win === 'alert' ? alert : win;

  const { data } = useQuery(
    async (d) => {
      const [batches, summary] = await Promise.all([expiringBatches(d, dayPlus(today, days)), expirySummary(d, alert, today)]);
      return { batches: win === 'expired' ? batches.filter((b) => (b.expiryDate ?? '') < today) : batches, summary };
    },
    [today, days, alert, win],
    ['stock', 'products', 'sales', 'purchases'],
  );
  const s = data?.summary;

  const header = (
    <View style={{ gap: space.md }}>
      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        <Header title={t('Expiry alerts')} subtitle={t('Sell these first, return them to the supplier, or write them off')} back />
        {s ? (
          <Row style={{ alignItems: 'stretch' }}>
            <Clay rounded="lg" style={styles.tile}>
              <IconBlob name="calendar-remove" color={colors.danger} soft={colors.dangerSoft} size={38} />
              <Text variant="title">{s.expired}</Text>
              <Text variant="caption" tone="muted">
                {t('Expired · {money} at cost', { money: formatMoney(s.expiredValue, money, { compact: true }) })}
              </Text>
            </Clay>
            <Clay rounded="lg" style={styles.tile}>
              <IconBlob name="calendar-clock" color={colors.warning} soft={colors.warningSoft} size={38} />
              <Text variant="title">{s.soon}</Text>
              <Text variant="caption" tone="muted">
                {t('In {alert} days · {money}', { alert, money: formatMoney(s.soonValue, money, { compact: true }) })}
              </Text>
            </Clay>
          </Row>
        ) : null}
      </View>
      <ChipRow>
        <Chip label={t('Expired')} selected={win === 'expired'} onPress={() => setWin('expired')} color={colors.danger} />
        <Chip label={t('7 days')} selected={win === 7} onPress={() => setWin(7)} />
        <Chip label={t('{alert} days', { alert })} selected={win === 'alert'} onPress={() => setWin('alert')} />
        {alert !== 90 ? <Chip label={t('90 days')} selected={win === 90} onPress={() => setWin(90)} /> : null}
      </ChipRow>
    </View>
  );

  return (
    <Page style={{ paddingTop: insets.top }}>
      <FlatList
        data={data?.batches ?? []}
        keyExtractor={(b) => String(b.id)}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginBottom: space.sm }}
        contentContainerStyle={{ gap: space.sm, paddingBottom: insets.bottom + space.xxl }}
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) => (
          <Animated.View entering={enterItem(index)} style={{ paddingHorizontal: space.lg }}>
            <View style={styles.row}>
              <BatchRow batch={item} unit={item.unit ?? ''} showProduct onPress={() => setOpen(item)} />
              <Row gap={6}>
                <ClayButton
                  label={t('Product')}
                  icon="package-variant"
                  variant="ghost"
                  size="sm"
                  onPress={() => router.push({ pathname: '/product/[id]', params: { id: String(item.productId) } })}
                />
                {item.purchaseId ? (
                  <ClayButton
                    label={t('Return to supplier')}
                    icon="keyboard-return"
                    variant="ghost"
                    size="sm"
                    onPress={() => router.push({ pathname: '/return/new', params: { purchaseId: String(item.purchaseId) } })}
                  />
                ) : null}
              </Row>
            </View>
          </Animated.View>
        )}
        ListEmptyComponent={
          data ? (
            <EmptyState
              icon="calendar-check-outline"
              title={win === 'expired' ? t('Nothing has expired') : t('Nothing expiring in this window')}
              message={t('Turn on “Batches & expiry dates” for a product, then enter the expiry when you record a purchase.')}
            />
          ) : null
        }
      />
      <BatchSheet batch={open} unit={open?.unit ?? ''} onClose={() => setOpen(null)} />
    </Page>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, gap: 4, padding: space.md },
  row: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.surface, boxShadow: shadows.soft },
});
