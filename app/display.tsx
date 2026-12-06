import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { DARK_PALETTE, LIGHT_PALETTE, SCHEME, colors, enterItem, radius, shadows, space, type Palette } from '@/theme';
import { Clay, Divider, Header, Icon, PressableScale, ScrollScreen, SectionTitle, Text, useDialog, useToast } from '@/components/ui';
import { readPrefs, writePrefs, type PrintLanguage, type ThemeMode } from '@/state/prefs';
import { LANGUAGES, applyDirection, getLanguage, setPrintPreference, t, type Language } from '@/i18n';
import { restartApp } from '@/lib/restart';
import { tapFeedback } from '@/state/feedback';

const THEMES: { mode: ThemeMode; title: string; hint: string }[] = [
  { mode: 'system', title: t('Same as phone'), hint: t('Follows your phone’s dark mode') },
  { mode: 'light', title: t('Light'), hint: t('Warm paper and clay') },
  { mode: 'dark', title: t('Dark'), hint: t('Easier on the eyes at night') },
];

const PRINT: { value: PrintLanguage; title: string }[] = [
  { value: 'app', title: t('Same as the app') },
  { value: 'en', title: t('Always English') },
  { value: 'ur', title: t('Always Urdu') },
];

/** A tiny clay scene drawn in one palette, so each theme choice shows what you get. */
function Swatch({ palette, half }: { palette: Palette; half?: Palette }) {
  return (
    <View style={[styles.swatch, { backgroundColor: palette.bg }]}>
      {half ? <View style={[styles.half, { backgroundColor: half.bg }]} /> : null}
      <View style={[styles.mini, { backgroundColor: palette.surfaceSolid }]}>
        <View style={[styles.bar, { backgroundColor: palette.ink, width: '70%' }]} />
        <View style={[styles.bar, { backgroundColor: palette.muted, width: '45%' }]} />
      </View>
      <View style={[styles.pill, { backgroundColor: palette.primary }]} />
      {half ? (
        <View style={[styles.mini, styles.miniHalf, { backgroundColor: half.surfaceSolid }]}>
          <View style={[styles.bar, { backgroundColor: half.ink, width: '70%' }]} />
          <View style={[styles.bar, { backgroundColor: half.muted, width: '45%' }]} />
        </View>
      ) : null}
    </View>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <View style={[styles.check, on ? styles.checkOn : null]}>
      {on ? <Icon name="check" size={16} color={colors.white} /> : null}
    </View>
  );
}

/**
 * Theme and language. Both rebuild every screen (and Urdu flips the layout
 * to right-to-left), so saving restarts the app. Nothing else is touched.
 */
export default function DisplayScreen() {
  const dialog = useDialog();
  const toast = useToast();
  const start = readPrefs();
  const [theme, setTheme] = useState<ThemeMode>(start.theme);
  const [language, setLanguage] = useState<Language>(getLanguage());
  const [print, setPrint] = useState<PrintLanguage>(start.printLanguage);

  async function apply(patch: { theme?: ThemeMode; language?: Language }) {
    const ok = await dialog.confirm({
      title: t('Restart to apply?'),
      message: t('Dukaan360 restarts in a second to redraw every screen. Your data, cart and sign-in stay as they are.'),
      confirmLabel: t('Restart now'),
      cancelLabel: t('Not now'),
      tone: 'primary',
      icon: patch.language ? 'translate' : 'theme-light-dark',
    });
    if (!ok) {
      // Keep the screen showing what is actually in use.
      setTheme(readPrefs().theme);
      setLanguage(getLanguage());
      return;
    }
    writePrefs(patch);
    // Flip the layout direction for the next start of the app.
    if (patch.language) applyDirection(patch.language === 'ur');
    toast.show(t('Restarting…'), 'info', 'restart');
    const restarted = await restartApp(patch.language ? 'language changed' : 'theme changed');
    if (!restarted) {
      await dialog.notify({
        title: t('Close and reopen the app'),
        message: t('Your choice is saved. Swipe Dukaan360 away from recent apps and open it again to see it.'),
        icon: 'restart',
      });
    }
  }

  function pickTheme(mode: ThemeMode) {
    if (mode === theme) return;
    tapFeedback();
    setTheme(mode);
    void apply({ theme: mode });
  }

  function pickLanguage(code: Language) {
    if (code === language) return;
    tapFeedback();
    setLanguage(code);
    void apply({ language: code });
  }

  function pickPrint(value: PrintLanguage) {
    tapFeedback();
    setPrint(value);
    writePrefs({ printLanguage: value });
    setPrintPreference(value);
  }

  return (
    <ScrollScreen tabBar={false}>
      <Header title={t('Appearance & language')} subtitle={t('Theme, language and printouts')} back />

      <SectionTitle title={t('Theme')} />
      <Animated.View entering={enterItem(0)} style={styles.themes}>
        {THEMES.map((th) => {
          const on = theme === th.mode;
          return (
            <PressableScale
              key={th.mode}
              style={{ flex: 1 }}
              onPress={() => pickTheme(th.mode)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${th.title}. ${th.hint}`}
            >
              <View style={[styles.themeCard, on ? styles.themeOn : null]}>
                <Swatch
                  palette={th.mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE}
                  half={th.mode === 'system' ? DARK_PALETTE : undefined}
                />
                <View style={styles.themeText}>
                  <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                    {th.title}
                  </Text>
                  <Check on={on} />
                </View>
              </View>
            </PressableScale>
          );
        })}
      </Animated.View>
      <Text variant="caption" tone="muted" style={styles.note}>
        {theme === 'system'
          ? SCHEME === 'dark'
            ? t('Your phone is in dark mode, so Dukaan360 is dark too.')
            : t('Your phone is in light mode, so Dukaan360 is light too.')
          : THEMES.find((x) => x.mode === theme)?.hint}
      </Text>

      <SectionTitle title={t('Language')} />
      <Animated.View entering={enterItem(1)}>
        <Clay rounded="xl" style={{ gap: 0 }}>
          {LANGUAGES.map((l, i) => {
            const on = language === l.code;
            return (
              <View key={l.code}>
                {i > 0 ? <Divider /> : null}
                <PressableScale
                  pressedScale={0.98}
                  onPress={() => pickLanguage(l.code)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={l.code === 'en' ? 'English' : `${l.native}, Urdu`}
                >
                  <View style={styles.langRow}>
                    <View style={[styles.langBadge, { backgroundColor: on ? colors.primarySoft : colors.sunken }]}>
                      <Text variant="bodyStrong" tone={on ? 'primary' : 'soft'}>
                        {l.code === 'en' ? 'Aa' : 'اب'}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong">{l.native}</Text>
                      <Text variant="caption" tone="muted">
                        {l.rtl ? t('{name} · right to left', { name: t(l.name) }) : t(l.name)}
                      </Text>
                    </View>
                    <Check on={on} />
                  </View>
                </PressableScale>
              </View>
            );
          })}
        </Clay>
      </Animated.View>
      <Text variant="caption" tone="muted" style={styles.note}>
        {t('Product names, customer names and anything you type stay exactly as you wrote them.')}
      </Text>

      <SectionTitle title={t('Receipts and printouts')} />
      <Animated.View entering={enterItem(2)}>
        <Clay rounded="xl" style={{ gap: space.sm }}>
          <Text variant="caption" tone="muted">
            {t('Language of receipts, invoices, quotations, statements and reports.')}
          </Text>
          <View style={styles.printRow}>
            {PRINT.map((p) => {
              const on = print === p.value;
              return (
                <PressableScale
                  key={p.value}
                  style={{ flex: 1 }}
                  onPress={() => pickPrint(p.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={p.title}
                >
                  <View style={[styles.printChip, on ? styles.printOn : null]}>
                    <Text variant="label" align="center" color={on ? colors.white : colors.inkSoft} numberOfLines={2}>
                      {p.title}
                    </Text>
                  </View>
                </PressableScale>
              );
            })}
          </View>
        </Clay>
      </Animated.View>
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  themes: { flexDirection: 'row', gap: space.sm },
  themeCard: {
    padding: space.sm,
    gap: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: shadows.soft,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  themeOn: { borderColor: colors.primary },
  themeText: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: 2 },
  swatch: { height: 74, borderRadius: radius.md, overflow: 'hidden', padding: 8, gap: 6 },
  half: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '50%' },
  mini: { height: 30, borderRadius: 9, padding: 6, gap: 4, width: '62%' },
  miniHalf: { position: 'absolute', right: 8, top: 8, width: '34%' },
  bar: { height: 5, borderRadius: 3 },
  pill: { height: 14, width: '40%', borderRadius: 7 },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
  },
  checkOn: { backgroundColor: colors.primary, boxShadow: 'none' },
  note: { paddingHorizontal: space.xs, marginTop: space.xs },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  langBadge: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  printRow: { flexDirection: 'row', gap: space.sm },
  printChip: {
    minHeight: 48,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.sunken,
    boxShadow: shadows.inset,
  },
  printOn: { backgroundColor: colors.primary, boxShadow: shadows.soft },
});
