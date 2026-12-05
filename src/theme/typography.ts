import type { TextStyle } from 'react-native';
import { getLanguage } from '@/i18n/core';
import {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
} from '@expo-google-fonts/nunito';

/** Nunito's rounded terminals suit the soft clay shapes. */
export const FONT_ASSETS = {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
};

export const FAMILY_BY_WEIGHT: Record<string, string> = {
  '100': 'Nunito_400Regular',
  '200': 'Nunito_400Regular',
  '300': 'Nunito_400Regular',
  '400': 'Nunito_400Regular',
  normal: 'Nunito_400Regular',
  '500': 'Nunito_500Medium',
  '600': 'Nunito_600SemiBold',
  '700': 'Nunito_700Bold',
  bold: 'Nunito_700Bold',
  '800': 'Nunito_800ExtraBold',
  '900': 'Nunito_900Black',
};

export type TextVariant =
  | 'display'
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'bodyStrong'
  | 'label'
  | 'caption'
  | 'overline'
  | 'amount'
  | 'amountLarge';

const BASE_TYPE: Record<TextVariant, TextStyle> = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '900', letterSpacing: -0.6 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '900', letterSpacing: -0.4 },
  heading: { fontSize: 19, lineHeight: 25, fontWeight: '800', letterSpacing: -0.2 },
  subheading: { fontSize: 16, lineHeight: 22, fontWeight: '800' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '800' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '800', letterSpacing: 0.4 },
  amount: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  amountLarge: { fontSize: 36, lineHeight: 42, fontWeight: '900', letterSpacing: -1, fontVariant: ['tabular-nums'] },
};

/**
 * Urdu (Naskh/Nastaliq) sits taller than Latin and its letters join, so in
 * Urdu: more line height, no letter spacing (spacing breaks the joins), and
 * the system font (Nunito has no Urdu letters). Numbers keep Nunito.
 */
export const URDU_TEXT = getLanguage() === 'ur';

export const TYPE: Record<TextVariant, TextStyle> = URDU_TEXT
  ? (Object.fromEntries(
      (Object.keys(BASE_TYPE) as TextVariant[]).map((k) => {
        const v = BASE_TYPE[k];
        const numeric = k === 'amount' || k === 'amountLarge';
        return [k, numeric ? v : { ...v, letterSpacing: 0, lineHeight: Math.round((v.lineHeight ?? (v.fontSize ?? 15) * 1.35) * 1.28) }];
      }),
    ) as Record<TextVariant, TextStyle>)
  : BASE_TYPE;
