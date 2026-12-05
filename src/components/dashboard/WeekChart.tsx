import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { colors, DURATION, EASING, STAGGER, space, hl } from '@/theme';
import { Text } from '@/components/ui';
import { formatMoney, type MoneyFormat } from '@/lib/money';
import { weekdayShort } from '@/lib/dates';
import type { DayTotal } from '@/db/stats';
import { t } from '@/i18n';

const CHART_H = 120;

function Bar({ value, max, index, today }: { value: number; max: number; index: number; today: boolean }) {
  const h = useSharedValue(0);
  const target = max > 0 ? Math.max(6, (value / max) * CHART_H) : 6;
  useEffect(() => {
    h.value = withDelay(index * STAGGER * 1.5, withTiming(target, { duration: DURATION.long2, easing: EASING.emphasizedDecelerate }));
  }, [target, index, h]);
  const style = useAnimatedStyle(() => ({ height: h.value }));
  return (
    <Animated.View
      style={[
        styles.bar,
        today
          ? {
              backgroundColor: colors.primary,
              boxShadow:
                '3px 6px 12px rgba(232, 103, 58, 0.3), inset -2px -4px 6px rgba(120, 40, 10, 0.25), inset 2px 3px 5px rgba(255, 255, 255, 0.35)',
            }
          : {
              backgroundColor: colors.primarySoft,
              boxShadow: `inset -2px -3px 6px rgba(194, 78, 36, 0.12), inset 2px 3px 5px ${hl(0.8)}`,
            },
        style,
      ]}
    />
  );
}

/** Seven-day revenue bars; bars grow in with a short stagger. */
export function WeekChart({ days, money, locale }: { days: DayTotal[]; money: MoneyFormat; locale: string }) {
  const max = Math.max(0, ...days.map((d) => d.revenue));
  const total = days.reduce((a, d) => a + d.revenue, 0);
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text variant="subheading">{t('Last 7 days')}</Text>
        <Text variant="amount">{formatMoney(total, money, { compact: true })}</Text>
      </View>
      <View style={styles.chart} accessibilityLabel={t('Sales for the last 7 days: {money}', { money: formatMoney(total, money) })}>
        {days.map((d, i) => (
          <View key={d.key} style={styles.col}>
            <View style={styles.track}>
              <Bar value={d.revenue} max={max} index={i} today={i === days.length - 1} />
            </View>
            <Text variant="caption" tone={i === days.length - 1 ? 'primary' : 'muted'}>
              {weekdayShort(d.date, locale)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' },
  col: { flex: 1, alignItems: 'center', gap: 6 },
  track: { height: CHART_H, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '70%', maxWidth: 34, borderRadius: 10 },
});
