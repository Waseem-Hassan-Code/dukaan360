import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { coloredShadow, colors, DURATION, EASING, radius, shadows, space, SPRING, sh } from '@/theme';
import { PressableScale } from './PressableScale';
import { Icon, type IconName } from './Clay';
import { Text } from './Text';
import { tapFeedback } from '@/state/feedback';
import { t, DIR } from '@/i18n';

/* ───────────── Chip ───────────── */

export function Chip({
  label,
  selected,
  onPress,
  icon,
  color = colors.primary,
  dot,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  color?: string;
  dot?: string;
}) {
  const fg = selected ? colors.white : colors.inkSoft;
  return (
    <PressableScale
      onPress={onPress}
      haptic
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      pressedScale={0.94}
    >
      <View
        style={[
          styles.chip,
          selected
            ? { backgroundColor: color, boxShadow: coloredShadow(color, 0.45) }
            : { backgroundColor: colors.surface, boxShadow: shadows.soft },
        ]}
      >
        {dot && !selected ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
        {icon ? <Icon name={icon} size={16} color={fg} /> : null}
        <Text variant="label" color={fg} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Horizontally scrolling row of chips that never stretches vertically. */
export function ChipRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ flexGrow: 0 }, style]}
      contentContainerStyle={styles.chipRow}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/* ───────────── Segmented ───────────── */

export type SegmentOption<T extends string> = { value: T; label: string; icon?: IconName };

/** Segmented control with a clay thumb that springs between options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  color = colors.primary,
  style,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const x = useSharedValue(0);
  const segW = width > 0 ? (width - 8) / options.length : 0;

  useEffect(() => {
    x.value = withSpring(index * segW, SPRING.snappy);
  }, [index, segW, x]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * DIR }] }));

  return (
    <View
      style={[styles.seg, style]}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {segW > 0 ? (
        <Animated.View
          style={[styles.segThumb, { width: segW, backgroundColor: color, boxShadow: coloredShadow(color, 0.45) }, thumb]}
        />
      ) : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <PressableScale
            key={o.value}
            style={styles.segItem}
            pressedScale={0.97}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                tapFeedback();
                onChange(o.value);
              }
            }}
          >
            {o.icon ? <Icon name={o.icon} size={17} color={active ? colors.white : colors.inkSoft} /> : null}
            <Text variant="label" color={active ? colors.white : colors.inkSoft} numberOfLines={2} align="center">
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

/* ───────────── Stepper ───────────── */

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  compact,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  compact?: boolean;
}) {
  const size = compact ? 30 : 38;
  const bump = useSharedValue(1);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    bump.value = withSequence(withTiming(1.2, { duration: DURATION.short2 }), withSpring(1, SPRING.pop));
  }, [value, bump]);
  const numStyle = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));
  const btn = (icon: IconName, delta: number, label: string) => (
    <PressableScale
      haptic
      pressedScale={0.88}
      accessibilityLabel={label}
      onPress={() => onChange(Math.max(min, Math.round((value + delta) * 1000) / 1000))}
      hitSlop={4}
    >
      <View style={[styles.stepBtn, { width: size, height: size, borderRadius: size * 0.36 }]}>
        <Icon name={icon} size={size * 0.5} color={colors.ink} />
      </View>
    </PressableScale>
  );
  return (
    <View style={styles.stepper}>
      {btn(value - step <= min ? 'trash-can-outline' : 'minus', -step, t('Decrease'))}
      <Animated.View style={[{ minWidth: compact ? 28 : 36, alignItems: 'center' }, numStyle]}>
        <Text variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>
          {value}
        </Text>
      </Animated.View>
      {btn('plus', step, t('Increase'))}
    </View>
  );
}

/* ───────────── Switch ───────────── */

export function ClaySwitch({
  value,
  onChange,
  color = colors.success,
  accessibilityLabel,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  color?: string;
  accessibilityLabel: string;
}) {
  const k = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    k.value = withTiming(value ? 1 : 0, { duration: DURATION.medium1, easing: EASING.standard });
  }, [value, k]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: k.value * 22 * DIR }] }));
  const fill = useAnimatedStyle(() => ({ opacity: k.value }));
  return (
    <PressableScale
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value }}
      haptic
      pressedScale={0.94}
      onPress={() => onChange(!value)}
      hitSlop={8}
    >
      <View style={styles.track}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: 16 }, fill]} />
        <Animated.View style={[styles.knob, knob]} />
      </View>
    </PressableScale>
  );
}

/* ───────────── Settings-style row ───────────── */

export function ListRow({
  icon,
  iconColor = colors.primary,
  iconBg = colors.primarySoft,
  title,
  subtitle,
  right,
  onPress,
  chevron = !!onPress,
}: {
  icon?: IconName;
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
}) {
  const body = (
    <View style={styles.listRow}>
      {icon ? (
        <View style={[styles.listIcon, { backgroundColor: iconBg }]}>
          <Icon name={icon} size={20} color={iconColor} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="bodyStrong">{title}</Text>
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron-right" size={22} color={colors.faint} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <PressableScale onPress={onPress} pressedScale={0.98} haptic>
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chipRow: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  seg: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
    minHeight: 48,
  },
  segThumb: { position: 'absolute', top: 4, bottom: 4, left: 4, borderRadius: radius.md - 4 },
  segItem: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
  },
  track: {
    width: 52,
    height: 30,
    borderRadius: 16,
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
    padding: 3,
    overflow: 'hidden',
  },
  knob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.white,
    boxShadow: `2px 3px 6px ${sh(0.3)}, inset -2px -2px 4px rgba(120, 92, 70, 0.12)`,
  },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  listIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
