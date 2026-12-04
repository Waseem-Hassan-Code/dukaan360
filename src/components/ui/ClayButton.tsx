import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, coloredShadow, radius, shadows, space } from '@/theme';
import { PressableScale } from './PressableScale';
import { ClayTint, Icon, type IconName } from './Clay';
import { Text } from './Text';

type Variant = 'primary' | 'teal' | 'success' | 'danger' | 'neutral' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

const FILL: Record<Exclude<Variant, 'neutral' | 'ghost'>, string> = {
  primary: colors.primary,
  teal: colors.teal,
  success: colors.success,
  danger: colors.danger,
};

const HEIGHT: Record<Size, number> = { sm: 40, md: 52, lg: 62 };

export type ClayButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconRight?: IconName;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function ClayButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  disabled,
  loading,
  full,
  style,
  accessibilityLabel,
}: ClayButtonProps) {
  const colored = variant !== 'neutral' && variant !== 'ghost';
  const fg = colored ? colors.white : variant === 'ghost' ? colors.primaryDeep : colors.ink;
  const textVariant = size === 'lg' ? 'subheading' : size === 'sm' ? 'label' : 'bodyStrong';
  const content = (
    <View style={[styles.content, { height: HEIGHT[size], paddingHorizontal: size === 'sm' ? space.md : space.xl }]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === 'sm' ? 18 : 22} color={fg} /> : null}
          <Text variant={textVariant} color={fg} numberOfLines={1}>
            {label}
          </Text>
          {iconRight ? <Icon name={iconRight} size={size === 'sm' ? 18 : 22} color={fg} /> : null}
        </>
      )}
    </View>
  );

  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      haptic
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      style={[full && { alignSelf: 'stretch' }, style]}
    >
      {colored ? (
        <ClayTint color={FILL[variant as keyof typeof FILL]} rounded={size === 'sm' ? 'sm' : 'md'} strength={size === 'sm' ? 0.6 : 1}>
          {content}
        </ClayTint>
      ) : (
        <View
          style={[
            {
              borderRadius: radius[size === 'sm' ? 'sm' : 'md'],
              backgroundColor: variant === 'ghost' ? 'transparent' : colors.surface,
              boxShadow: variant === 'ghost' ? undefined : shadows.soft,
            },
          ]}
        >
          {content}
        </View>
      )}
    </PressableScale>
  );
}

/** Round clay icon button (header actions, steppers, close). */
export function IconButton({
  icon,
  onPress,
  size = 44,
  color = colors.ink,
  bg = colors.surface,
  tint,
  accessibilityLabel,
  disabled,
  badge,
}: {
  icon: IconName;
  onPress?: () => void;
  size?: number;
  color?: string;
  bg?: string;
  tint?: string;
  accessibilityLabel: string;
  disabled?: boolean;
  badge?: number;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      pressedScale={0.9}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.38,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tint ?? bg,
          boxShadow: tint ? coloredShadow(tint, 0.5) : shadows.soft,
        }}
      >
        <Icon name={icon} size={size * 0.48} color={tint ? colors.white : color} />
        {badge ? (
          <View style={styles.badge}>
            <Text variant="overline" color={colors.white}>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: coloredShadow(colors.primary, 0.3),
  },
});
