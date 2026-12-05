import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { colors, DURATION, EASING, space, hl } from '@/theme';
import { Row, Text } from '@/components/ui';
import { formatMoney, type MoneyFormat } from '@/lib/money';
import type { SeriesPoint } from '@/db/reports';
import { t } from '@/i18n';

const H = 130;

function Bar({ value, max, index, color, soft }: { value: number; max: number; index: number; color: string; soft: boolean }) {
  const h = useSharedValue(0);
  const target = max > 0 ? Math.max(value > 0 ? 4 : 2, (Math.max(0, value) / max) * H) : 2;
  useEffect(() => {
    h.value = withDelay(Math.min(index, 20) * 18, withTiming(target, { duration: DURATION.long1, easing: EASING.emphasizedDecelerate }));
  }, [target, index, h]);
  const style = useAnimatedStyle(() => ({ height: h.value }));
  return (
    <Animated.View
      style={[
        styles.bar,
        {
          backgroundColor: soft ? colors.primarySoft : color,
          boxShadow: soft
            ? `inset -1px -2px 4px rgba(194, 78, 36, 0.12), inset 1px 2px 3px ${hl(0.8)}`
            : 'inset -1px -3px 5px rgba(120, 40, 10, 0.22), inset 1px 2px 4px rgba(255, 255, 255, 0.35)',
        },
        style,
      ]}
    />
  );
}

/** Sales per day or month, with the profit line drawn as a darker inner bar. */
export function SeriesChart({ series, money, unit }: { series: SeriesPoint[]; money: MoneyFormat; unit: 'day' | 'month' }) {
  const max = Math.max(0, ...series.map((p) => p.revenue));
  const best = series.reduce<SeriesPoint | null>((b, p) => (!b || p.revenue > b.revenue ? p : b), null);
  const every = Math.max(1, Math.ceil(series.length / 7));
  return (
    <View style={{ gap: space.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="bodyStrong">{unit === 'day' ? t('Sales by day') : t('Sales by month')}</Text>
        {best && best.revenue > 0 ? (
          <Text variant="caption" tone="muted">
            {t('Best: {label} · {money}', { label: best.label, money: formatMoney(best.revenue, money, { compact: true }) })}
          </Text>
        ) : null}
      </Row>
      <View style={styles.chart} accessibilityRole="image" accessibilityLabel={unit === 'day' ? t('Daily sales chart') : t('Monthly sales chart')}>
        {series.map((p, i) => (
          <View key={p.key} style={styles.col}>
            <View style={{ height: H, justifyContent: 'flex-end', alignItems: 'center' }}>
              <Bar value={p.revenue} max={max} index={i} color={colors.primary} soft />
              <View style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', alignItems: 'center' }]}>
                <Bar value={p.profit} max={max} index={i} color={colors.primary} soft={false} />
              </View>
            </View>
          </View>
        ))}
      </View>
      <View style={styles.labels}>
        {series.map((p, i) => (
          <Text key={p.key} variant="caption" tone="muted" style={styles.label} numberOfLines={1}>
            {i % every === 0 ? p.label : ''}
          </Text>
        ))}
      </View>
      <Row gap={space.md}>
        <Row gap={6}>
          <View style={[styles.key, { backgroundColor: colors.primarySoft }]} />
          <Text variant="caption" tone="muted">
            {t('Sales')}
          </Text>
        </Row>
        <Row gap={6}>
          <View style={[styles.key, { backgroundColor: colors.primary }]} />
          <Text variant="caption" tone="muted">
            {t('Profit')}
          </Text>
        </Row>
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: H },
  col: { flex: 1, alignItems: 'center' },
  bar: { width: '78%', maxWidth: 26, borderRadius: 6 },
  labels: { flexDirection: 'row', gap: 3 },
  label: { flex: 1, textAlign: 'center', fontSize: 10 },
  key: { width: 10, height: 10, borderRadius: 3 },
});
