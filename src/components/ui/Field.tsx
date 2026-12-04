import { forwardRef, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type TextInput as RNTextInput, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, DURATION, EASING, radius, shadows, space } from '@/theme';
import { Icon, type IconName } from './Clay';
import { Text, TextInput, type TextInputProps } from './Text';

export type FieldProps = TextInputProps & {
  label?: string;
  hint?: string;
  error?: string | null;
  icon?: IconName;
  prefix?: string;
  suffix?: string;
  right?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
};

/** Inset clay text field with label, hint and an animated focus ring. */
export const Field = forwardRef<RNTextInput, FieldProps>(function Field(
  { label, hint, error, icon, prefix, suffix, right, containerStyle, onFocus, onBlur, ...input },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const ring = useSharedValue(0);
  useEffect(() => {
    ring.value = withTiming(focused ? 1 : 0, { duration: DURATION.short4, easing: EASING.standard });
  }, [focused, ring]);
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ring.value,
    transform: [{ scale: 0.98 + ring.value * 0.02 }],
  }));

  return (
    <View style={[styles.wrap, containerStyle]}>
      {label ? (
        <Text variant="label" tone="soft" style={styles.label}>
          {label}
        </Text>
      ) : null}
      <View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.ring,
            { borderColor: error ? colors.danger : colors.primary },
            ringStyle,
          ]}
        />
        <View style={[styles.box, error ? { backgroundColor: colors.dangerSoft } : null]}>
          {icon ? <Icon name={icon} size={20} color={colors.muted} /> : null}
          {prefix ? (
            <Text variant="bodyStrong" tone="muted">
              {prefix}
            </Text>
          ) : null}
          <TextInput
            ref={ref}
            {...input}
            style={[styles.input, input.multiline ? styles.multiline : null, input.style]}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
          />
          {suffix ? (
            <Text variant="label" tone="muted">
              {suffix}
            </Text>
          ) : null}
          {right}
        </View>
      </View>
      {error ? (
        <Text variant="caption" tone="danger" style={styles.below}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted" style={styles.below}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { marginStart: 4 },
  box: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  ring: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    left: -3,
    right: -3,
    borderRadius: radius.md + 3,
    borderWidth: 2,
  },
  input: { flex: 1, paddingVertical: 12, fontSize: 16 },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  below: { marginStart: 4 },
});
