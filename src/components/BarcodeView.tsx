import { View } from 'react-native';
import Svg, { Rect, Text as SvgText } from 'react-native-svg';
import { barRuns, ean13Modules } from '@/lib/barcode';
import { colors } from '@/theme';
import { Text } from '@/components/ui';

/** Draws an EAN-13 barcode (with human-readable digits); other codes show as text. */
export function BarcodeView({ code, width = 240, height = 96 }: { code: string; width?: number; height?: number }) {
  const modules = ean13Modules(code);
  if (!modules) {
    return (
      <View style={{ paddingVertical: 8 }}>
        <Text variant="bodyStrong" style={{ letterSpacing: 2 }} align="center">
          {code}
        </Text>
      </View>
    );
  }
  const quiet = 11; // left quiet zone holds the first digit
  const total = modules.length + quiet + 7;
  const m = width / total;
  const barH = height - 18;
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  return (
    <Svg width={width} height={height} accessibilityLabel={`Barcode ${code}`}>
      <Rect x={0} y={0} width={width} height={height} fill={colors.white} rx={8} />
      {barRuns(modules).map(([start, w]) => {
        const isGuard = guard.has(start);
        return (
          <Rect
            key={start}
            x={(quiet + start) * m}
            y={4}
            width={w * m}
            height={isGuard ? barH + 8 : barH}
            fill={colors.ink}
          />
        );
      })}
      <SvgText x={4 * m} y={height - 4} fontSize={13} fill={colors.ink} textAnchor="middle">
        {code[0]}
      </SvgText>
      <SvgText x={(quiet + 3 + 21) * m} y={height - 4} fontSize={13} fill={colors.ink} textAnchor="middle" letterSpacing={m * 2.6}>
        {code.slice(1, 7)}
      </SvgText>
      <SvgText x={(quiet + 50 + 21) * m} y={height - 4} fontSize={13} fill={colors.ink} textAnchor="middle" letterSpacing={m * 2.6}>
        {code.slice(7)}
      </SvgText>
    </Svg>
  );
}
