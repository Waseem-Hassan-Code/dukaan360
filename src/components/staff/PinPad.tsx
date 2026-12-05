import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { colors, radius, shadows, space } from '@/theme';
import { Icon, PressableScale, Text } from '@/components/ui';
import { tapFeedback } from '@/state/feedback';
import { PIN_MAX } from '@/lib/pin';
import { t } from '@/i18n';

export type PinPadHandle = { shake: () => void; clear: () => void };

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;

/**
 * Number pad for PINs: big clay keys, dots that fill in, a shake when the
 * PIN is wrong. Digits are never shown or read out.
 */
export const PinPad = forwardRef<PinPadHandle, { onSubmit: (pin: string) => void; disabled?: boolean; minLength?: number; accent?: string }>(
  function PinPad({ onSubmit, disabled, minLength = 4, accent = colors.primary }, ref) {
    const [pin, setPin] = useState('');
    const x = useSharedValue(0);

    const shake = useCallback(() => {
      x.value = withSequence(
        withTiming(-12, { duration: 50 }),
        withTiming(12, { duration: 50 }),
        withTiming(-8, { duration: 50 }),
        withTiming(8, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      );
      setPin('');
    }, [x]);
    useImperativeHandle(ref, () => ({ shake, clear: () => setPin('') }), [shake]);

    const press = (k: (typeof KEYS)[number]) => {
      if (disabled) return;
      tapFeedback();
      if (k === 'del') return setPin((p) => p.slice(0, -1));
      if (k === 'ok') {
        if (pin.length >= minLength) onSubmit(pin);
        return;
      }
      setPin((p) => (p.length >= PIN_MAX ? p : p + k));
    };

    const dots = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

    return (
      <View style={styles.wrap}>
        <Animated.View style={[styles.dots, dots]} accessibilityLabel={t('{length} digits entered', { length: pin.length })} accessibilityLiveRegion="polite">
          {Array.from({ length: Math.max(minLength, Math.min(PIN_MAX, pin.length + (pin.length < PIN_MAX ? 1 : 0))) }, (_, i) => (
            <View key={i} style={[styles.dot, i < pin.length && { backgroundColor: accent, borderColor: accent }]} />
          ))}
        </Animated.View>
        <View style={styles.grid}>
          {KEYS.map((k) => {
            const ok = k === 'ok';
            const enabled = ok ? pin.length >= minLength : k === 'del' ? pin.length > 0 : true;
            return (
              <PressableScale
                key={k}
                onPress={() => press(k)}
                disabled={disabled || !enabled}
                pressedScale={0.9}
                style={styles.keyWrap}
                accessibilityRole="button"
                accessibilityLabel={k === 'del' ? t('Delete') : ok ? t('Enter') : k}
              >
                <View style={[styles.key, ok && { backgroundColor: accent }, (k === 'del' || ok) && styles.keyAlt]}>
                  {k === 'del' ? (
                    <Icon name="backspace-outline" size={24} color={colors.ink} />
                  ) : ok ? (
                    <Icon name="check" size={26} color="#fff" />
                  ) : (
                    <Text variant="title">{k}</Text>
                  )}
                </View>
              </PressableScale>
            );
          })}
        </View>
      </View>
    );
  },
);

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.xl },
  dots: { flexDirection: 'row', gap: space.md, minHeight: 18 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.faint },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 288, justifyContent: 'space-between', rowGap: space.md },
  keyWrap: { width: 84 },
  key: {
    height: 64,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: shadows.raised,
  },
  keyAlt: { boxShadow: shadows.soft },
});
