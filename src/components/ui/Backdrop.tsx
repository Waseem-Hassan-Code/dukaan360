import { memo, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, isDark } from '@/theme';

/**
 * Soft ambient colour behind every screen. The frosted (translucent) surfaces
 * pick up these tints, which is what makes them read as glass.
 */
/** Night blobs glow less: the same hues at about half strength keep the glass readable. */
const GLOW = isDark ? 0.55 : 1;
const BLOBS = [
  { id: 'b1', color: '#F2885A', x: 1.0, y: -0.02, r: 0.75, o: 0.32 },
  { id: 'b2', color: '#3E9C90', x: -0.12, y: 0.42, r: 0.7, o: 0.2 },
  { id: 'b3', color: '#F0B65A', x: 0.95, y: 0.9, r: 0.7, o: 0.26 },
  { id: 'b4', color: '#7FA8E0', x: 0.05, y: -0.05, r: 0.5, o: 0.16 },
];

export const Backdrop = memo(function Backdrop() {
  const { width, height } = useWindowDimensions();
  const base = Math.max(width, height * 0.6);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        <Defs>
          {BLOBS.map((b) => (
            <RadialGradient key={b.id} id={b.id} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
              <Stop offset="0" stopColor={b.color} stopOpacity={b.o * GLOW} />
              <Stop offset="0.55" stopColor={b.color} stopOpacity={b.o * 0.45 * GLOW} />
              <Stop offset="1" stopColor={b.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill={colors.bg} />
        {BLOBS.map((b) => (
          <Ellipse key={b.id} cx={b.x * width} cy={b.y * height} rx={b.r * base} ry={b.r * base} fill={`url(#${b.id})`} />
        ))}
      </Svg>
    </View>
  );
});

/** Screen root with the ambient backdrop. */
export function Page({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.page, style]}>
      <Backdrop />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.bg } });
