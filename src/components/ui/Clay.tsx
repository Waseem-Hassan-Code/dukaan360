import { type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { claySurface, clayGradient, coloredInnerShadow, coloredOuterShadow, colors, radius, SHEEN, space, type ClayVariant, sheenStops, wellShadow } from '@/theme';
import { Text } from './Text';
import { flipIcon } from '@/i18n';

export type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

export function Icon({ name, size = 22, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={flipIcon(name as string) as IconName} size={size} color={color} />;
}

type ClayProps = ViewProps & {
  variant?: ClayVariant;
  color?: string;
  rounded?: keyof typeof radius;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/** Light falling on glass: a soft white gradient over the top of a surface. */
export function Sheen({ rounded = 'lg', strength = 1, onColor = false }: { rounded?: keyof typeof radius; strength?: number; onColor?: boolean }) {
  // On a coloured face the sheen keeps its daytime strength in dark mode too.
  const stops: [string, string, string] = strength === 1 && !onColor ? SHEEN : sheenStops(strength, onColor);
  return (
    <LinearGradient
      pointerEvents="none"
      colors={stops}
      locations={[0, 0.38, 0.75]}
      start={{ x: 0.2, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={[StyleSheet.absoluteFill, { borderRadius: radius[rounded] }]}
    />
  );
}

/**
 * The basic surface: clay depth (soft outer shadow, inner highlight and shade)
 * on frosted glass (translucent fill, light rim, top sheen).
 */
export function Clay({ variant = 'raised', color, rounded = 'lg', padded = true, style, children, ...rest }: ClayProps) {
  const glossy = (variant === 'raised' || variant === 'float') && !color;
  return (
    <View
      {...rest}
      style={[claySurface(variant, color), { borderRadius: radius[rounded] }, padded && styles.padded, style]}
    >
      {glossy ? <Sheen rounded={rounded} /> : null}
      {children}
    </View>
  );
}

/** A coloured clay face with a soft gradient: hero cards, primary buttons. */
export function ClayTint({
  color,
  rounded = 'lg',
  style,
  children,
  strength = 1,
}: {
  color: string;
  rounded?: keyof typeof radius;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  strength?: number;
}) {
  const [from, to] = clayGradient(color);
  return (
    <View style={[{ borderRadius: radius[rounded], boxShadow: coloredOuterShadow(color, strength), backgroundColor: color }, style]}>
      <LinearGradient
        colors={[from, to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[StyleSheet.absoluteFill, { borderRadius: radius[rounded] }]}
        pointerEvents="none"
      />
      <Sheen rounded={rounded} strength={0.55} onColor />
      {/* Inner highlight/shade sits above the gradient so it stays visible. */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius[rounded], boxShadow: coloredInnerShadow(color) }]}
      />
      {children}
    </View>
  );
}

/** Round clay icon well. */
export function IconBlob({
  name,
  color = colors.primary,
  soft,
  size = 44,
  iconSize,
}: {
  name: IconName;
  color?: string;
  soft?: string;
  size?: number;
  iconSize?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.36,
        backgroundColor: soft ?? colors.primarySoft,
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: wellShadow(0.1, 0.85),
      }}
    >
      <Icon name={name} size={iconSize ?? size * 0.5} color={color} />
    </View>
  );
}

type BadgeTone = 'neutral' | 'primary' | 'teal' | 'success' | 'danger' | 'warning' | 'sky' | 'plum';
const BADGE: Record<BadgeTone, [string, string]> = {
  neutral: [colors.sunken, colors.inkSoft],
  primary: [colors.primarySoft, colors.primaryDeep],
  teal: [colors.tealSoft, colors.tealDeep],
  success: [colors.successSoft, colors.success],
  danger: [colors.dangerSoft, colors.danger],
  warning: [colors.warningSoft, colors.warning],
  sky: [colors.skySoft, colors.sky],
  plum: [colors.plumSoft, colors.plum],
};

export function Badge({ label, tone = 'neutral', icon }: { label: string; tone?: BadgeTone; icon?: IconName }) {
  const [bg, fg] = BADGE[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={13} color={fg} /> : null}
      <Text variant="caption" color={fg} style={{ fontWeight: '800' }}>
        {label}
      </Text>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

export function Row({ children, gap = space.sm, style }: { children?: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  padded: { padding: space.lg },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: space.sm, borderRadius: 1 },
});
