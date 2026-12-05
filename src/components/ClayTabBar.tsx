import { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { coloredShadow, colors, radius, shadows, space, SPRING, hl, shade } from '@/theme';
import { Icon, PressableScale, Sheen, Text, type IconName } from '@/components/ui';
import { useCart } from '@/state/cart';
import { tapFeedback } from '@/state/feedback';
import { t, DIR } from '@/i18n';

type Route = { key: string; name: string };
type TabPressEvent = { type: 'tabPress'; target: string; canPreventDefault: true };
type Emitter = { emit: (e: TabPressEvent) => { defaultPrevented?: boolean } | undefined };

/**
 * Props from the Tabs navigator. Expo Router 58 passes `emitter` and
 * `navigateToTab(routeKey)`; older React Navigation passed `navigation`.
 * Both shapes are accepted so the bar works on either.
 */
export type TabBarProps = {
  state: { index: number; routes: Route[] };
  emitter?: Emitter;
  navigateToTab?: (routeKey: string) => void;
  navigation?: Emitter & { navigate: (name: string) => void };
};

/** Tabs shown in the bar, in order. Other tab routes (settings) are reachable but not shown. */
const TABS: Record<string, { label: string; icon: IconName; active: IconName }> = {
  index: { label: t('Home'), icon: 'view-dashboard-outline', active: 'view-dashboard' },
  parties: { label: t('Ledger'), icon: 'book-account-outline', active: 'book-account' },
  sell: { label: t('Sell'), icon: 'cash-register', active: 'cash-register' },
  products: { label: t('Stock'), icon: 'package-variant-closed', active: 'package-variant' },
  sales: { label: t('Activity'), icon: 'receipt-text-outline', active: 'receipt-text' },
};

/**
 * Floating clay tab bar. A soft "puck" springs to the active tab; the Sell
 * tab is a raised terracotta button because selling is the main job.
 */
export function ClayTabBar({ state, emitter, navigateToTab, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [barW, setBarW] = useState(0);
  const { totals } = useCart();
  const count = totals.lineCount;
  const routes = state.routes.filter((r) => TABS[r.name]);
  const activeName = state.routes[state.index]?.name;
  const activeIndex = routes.findIndex((r) => r.name === activeName);
  const n = routes.length;
  const itemW = barW > 0 ? (barW - space.sm * 2) / n : 0;
  const x = useSharedValue(0);
  const badgeScale = useSharedValue(1);

  useEffect(() => {
    if (activeIndex >= 0) x.value = withSpring(activeIndex * itemW, SPRING.snappy);
  }, [activeIndex, itemW, x]);

  useEffect(() => {
    if (count > 0) badgeScale.value = withSequence(withTiming(1.35, { duration: 120 }), withSpring(1, SPRING.pop));
  }, [count, badgeScale]);

  const puck = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * DIR }] }));
  const badge = useAnimatedStyle(() => ({ transform: [{ scale: badgeScale.value }] }));
  const sellActive = activeName === 'sell';

  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { paddingBottom: Math.max(insets.bottom, space.md) }]}
    >
      <View
        style={[styles.bar, { width: Math.min(width - space.lg * 2, 560) }]}
        onLayout={(e: LayoutChangeEvent) => setBarW(e.nativeEvent.layout.width)}
      >
        <Sheen rounded="xl" />
        {itemW > 0 && !sellActive && activeIndex >= 0 ? (
          <Animated.View style={[styles.puck, { width: itemW - 8 }, puck]} />
        ) : null}
        {routes.map((route) => {
          const meta = TABS[route.name];
          const focused = route.name === activeName;
          const onPress = () => {
            const event = (emitter ?? navigation)?.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event?.defaultPrevented) {
              tapFeedback();
              if (navigateToTab) navigateToTab(route.key);
              else navigation?.navigate(route.name);
            }
          };
          if (route.name === 'sell') {
            return (
              <PressableScale
                key={route.key}
                onPress={onPress}
                style={styles.item}
                pressedScale={0.9}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={count > 0 ? t('Sell, {count} items in cart', { count }) : t('Sell')}
              >
                <View style={[styles.sell, focused && styles.sellFocused]}>
                  <Icon name={meta.icon} size={26} color={colors.white} />
                  {count > 0 ? (
                    <Animated.View style={[styles.badge, badge]}>
                      <Text variant="overline" color={colors.primaryDeep}>
                        {count > 99 ? '99+' : count}
                      </Text>
                    </Animated.View>
                  ) : null}
                </View>
              </PressableScale>
            );
          }
          return (
            <PressableScale
              key={route.key}
              onPress={onPress}
              style={styles.item}
              pressedScale={0.92}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={meta.label}
            >
              <Icon name={focused ? meta.active : meta.icon} size={24} color={focused ? colors.primaryDeep : colors.muted} />
              <Text variant="overline" color={focused ? colors.primaryDeep : colors.muted}>
                {meta.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

/** A deeper terracotta for the pressed-in Sell button (primaryDeep is a text tone in dark mode). */
const SELL_FOCUSED = shade(colors.primary, -0.16);

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 72,
    paddingHorizontal: space.sm,
    borderRadius: radius.xl,
    backgroundColor: colors.glassStrong,
    boxShadow: shadows.float,
  },
  puck: {
    position: 'absolute',
    left: space.sm + 4,
    top: 8,
    bottom: 8,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    boxShadow: `inset 2px 3px 6px rgba(194, 78, 36, 0.14), inset -2px -2px 5px ${hl(0.9)}`,
  },
  item: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 2 },
  sell: {
    width: 62,
    height: 62,
    marginTop: -28,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    boxShadow: coloredShadow(colors.primary, 0.9),
  },
  sellFocused: { backgroundColor: SELL_FOCUSED, boxShadow: coloredShadow(SELL_FOCUSED, 0.7) },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSolid,
    boxShadow: shadows.soft,
  },
});
