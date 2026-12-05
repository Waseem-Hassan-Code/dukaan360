import { forwardRef } from 'react';
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps as RNTextInputProps,
  type TextProps as RNTextProps,
  type TextStyle,
} from 'react-native';
import { colors, FAMILY_BY_WEIGHT, TYPE, URDU_TEXT, type TextVariant } from '@/theme';

type Tone = 'ink' | 'soft' | 'muted' | 'faint' | 'primary' | 'teal' | 'success' | 'danger' | 'warning' | 'white';

const TONES: Record<Tone, string> = {
  ink: colors.ink,
  soft: colors.inkSoft,
  muted: colors.muted,
  faint: colors.faint,
  primary: colors.primaryDeep,
  teal: colors.tealDeep,
  success: colors.success,
  danger: colors.danger,
  warning: colors.warning,
  white: colors.white,
};

/**
 * Picks the Nunito file for the weight and drops fontWeight (avoids faux bold
 * on Android). In Urdu, words use the system font (it has the Urdu letters
 * and real bold weights) while figures (tabular-nums) stay in Nunito.
 */
export function resolveFont(style: TextStyle): TextStyle {
  const weight = String(style.fontWeight ?? '400');
  const out: { -readonly [K in keyof TextStyle]: TextStyle[K] } = { ...style };
  if (URDU_TEXT && !style.fontFamily && !(style.fontVariant ?? []).includes('tabular-nums')) {
    out.letterSpacing = 0;
    return out;
  }
  out.fontFamily = style.fontFamily ?? FAMILY_BY_WEIGHT[weight] ?? FAMILY_BY_WEIGHT['400'];
  delete out.fontWeight;
  return out;
}

export type TextProps = RNTextProps & {
  variant?: TextVariant;
  tone?: Tone;
  color?: string;
  align?: TextStyle['textAlign'];
};

export function Text({ variant = 'body', tone = 'ink', color, align, style, ...rest }: TextProps) {
  const flat = StyleSheet.flatten([
    { color: color ?? TONES[tone], flexShrink: 1 },
    TYPE[variant],
    align ? { textAlign: align } : null,
    style,
  ]) as TextStyle;
  return <RNText maxFontSizeMultiplier={1.6} {...rest} style={resolveFont(flat)} />;
}

export type TextInputProps = RNTextInputProps & { variant?: TextVariant };

export const TextInput = forwardRef<RNTextInput, TextInputProps>(function TextInput(
  { variant = 'body', style, ...rest },
  ref,
) {
  const flat = StyleSheet.flatten([{ color: colors.ink, padding: 0 }, TYPE[variant], style]) as TextStyle;
  const resolved = resolveFont(flat);
  // Line height clips glyphs inside inputs on Android.
  delete (resolved as { lineHeight?: number }).lineHeight;
  return (
    <RNTextInput
      ref={ref}
      placeholderTextColor={colors.faint}
      selectionColor={colors.primary}
      cursorColor={colors.primary}
      maxFontSizeMultiplier={1.5}
      {...rest}
      style={resolved}
    />
  );
});
