import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  FadeInLeft,
  FadeInRight,
  FadeOutLeft,
  FadeOutRight,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, coloredShadow, DURATION, EASING, enterUp, popIn, radius, shadows, space, SPRING } from '@/theme';
import { Backdrop, Chip, Clay, ClayButton, ClaySwitch, Field, Icon, ListRow, PressableScale, Row, Segmented, Text, useDialog, type IconName } from '@/components/ui';
import { useSettings, usesNoBarcodesByDefault } from '@/state/settings';
import { BusinessTypePicker } from '@/components/BusinessTypePicker';
import type { BusinessType } from '@/lib/business';
import { useDb } from '@/db/hooks';
import { seedSampleData } from '@/db/seed';
import { currencyInfo } from '@/lib/currencies';
import { parseQty } from '@/lib/money';
import { successFeedback, tapFeedback } from '@/state/feedback';
import { LANGUAGES, LAYOUT_RTL, applyDirection, getLanguage, t, tn, type Language, tk } from '@/i18n';
import { writePrefs } from '@/state/prefs';
import { restartApp } from '@/lib/restart';

/** Stored in English (receipts translate them at print time). */
const TAX_LABELS = [tk('Tax'), tk('VAT'), tk('GST'), tk('Sales tax')];

function FloatingBlob({ icon, color, size, delay, style }: { icon: IconName; color: string; size: number; delay: number; style: object }) {
  const reduced = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    y.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(-10, { duration: 1800, easing: EASING.standard }),
          withTiming(0, { duration: 1800, easing: EASING.standard }),
        ),
        -1,
      ),
    );
  }, [reduced, delay, y]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <Animated.View
      entering={popIn(delay / 3)}
      style={[
        {
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size * 0.34,
          backgroundColor: color,
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: coloredShadow(color, 0.8),
        },
        style,
        anim,
      ]}
    >
      <Icon name={icon} size={size * 0.46} color={colors.white} />
    </Animated.View>
  );
}

function Dots({ step, count }: { step: number; count: number }) {
  return (
    <Row gap={6}>
      {Array.from({ length: count }, (_, i) => (
        <Dot key={i} active={i === step} />
      ))}
    </Row>
  );
}

function Dot({ active }: { active: boolean }) {
  const w = useSharedValue(active ? 26 : 8);
  useEffect(() => {
    w.value = withSpring(active ? 26 : 8, SPRING.snappy);
  }, [active, w]);
  const style = useAnimatedStyle(() => ({ width: w.value }));
  return (
    <Animated.View
      style={[{ height: 8, borderRadius: 4, backgroundColor: active ? colors.primary : colors.line }, style]}
    />
  );
}

/** Steps slide in from the reading direction's end. */
const STEP_IN = LAYOUT_RTL ? FadeInLeft : FadeInRight;
const STEP_OUT = LAYOUT_RTL ? FadeOutRight : FadeOutLeft;

/** English | اردو right on the welcome step; Urdu restarts the app right-to-left. */
function LanguageToggle() {
  const current = getLanguage();
  const dialog = useDialog();
  async function choose(code: Language) {
    if (code === current) return;
    tapFeedback();
    writePrefs({ language: code });
    applyDirection(code === 'ur');
    if (!(await restartApp('language chosen'))) {
      await dialog.notify({
        title: t('Close and reopen the app'),
        message: t('Your choice is saved. Swipe Dukaan360 away from recent apps and open it again to see it.'),
        icon: 'restart',
      });
    }
  }
  return (
    <View style={styles.langToggle} accessibilityRole="radiogroup" accessibilityLabel="Language">
      {LANGUAGES.map((l) => {
        const on = l.code === current;
        return (
          <PressableScale
            key={l.code}
            onPress={() => void choose(l.code)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={l.code === 'en' ? 'English' : 'Urdu'}
          >
            <View style={[styles.langOpt, on ? styles.langOn : null]}>
              <Text variant="label" color={on ? colors.white : colors.inkSoft}>
                {l.native}
              </Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

export default function Onboarding() {
  const { settings, update } = useSettings();
  const db = useDb();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(settings.businessName);
  const [phone, setPhone] = useState(settings.phone);
  const [taxOn, setTaxOn] = useState(settings.taxEnabled);
  const [taxLabel, setTaxLabel] = useState(settings.taxLabel);
  const [rate, setRate] = useState(settings.taxRate ? String(settings.taxRate / 100) : '');
  const [mode, setMode] = useState(settings.taxMode);
  const [demo, setDemo] = useState(true);
  const [bizType, setBizType] = useState<BusinessType | null>(settings.businessType);
  const [brands, setBrands] = useState(settings.brands);
  // Follows the business type until the owner flips it themselves.
  const [barcodes, setBarcodes] = useState<boolean | null>(null);
  const useBarcodes = barcodes ?? !usesNoBarcodesByDefault(bizType);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cur = currencyInfo(settings.currency);

  // Leave only after the "onboarded" flag has been committed, so the tabs
  // layout never sees the old value and bounces back here.
  useEffect(() => {
    if (settings.onboarded) router.replace('/');
  }, [settings.onboarded]);

  const next = () => {
    setError(null);
    if (step === 1) {
      if (!name.trim()) return setError(t('Enter your shop or business name'));
      update({ businessName: name.trim(), phone: phone.trim() });
    }
    if (step === 2) {
      if (!bizType) return setError(t('Choose what kind of business you run'));
      update({ businessType: bizType, brands: brands.trim(), useBarcodes });
    }
    setStep((s) => s + 1);
  };

  const finish = async () => {
    let taxRate = 0;
    if (taxOn) {
      const r = parseQty(rate);
      if (r == null || r < 0 || r > 100) return setError(t('Enter a tax rate between 0 and 100'));
      taxRate = Math.round(r * 100);
    }
    setBusy(true);
    try {
      if (demo) await seedSampleData(db, settings.currency);
      update({ taxEnabled: taxOn && taxRate > 0, taxLabel, taxRate, taxMode: mode, onboarded: true });
      successFeedback();
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : t('Something went wrong'));
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <Row style={{ justifyContent: 'space-between' }}>
          <Dots step={step} count={4} />
          {step > 0 ? (
            <ClayButton label={t('Back')} variant="ghost" size="sm" icon="chevron-left" onPress={() => setStep((s) => s - 1)} />
          ) : (
            <LanguageToggle />
          )}
        </Row>

        {step === 0 ? (
          <Animated.View key="s0" entering={STEP_IN.duration(DURATION.medium3)} exiting={STEP_OUT.duration(DURATION.short4)} style={styles.step}>
            <View style={styles.hero}>
              <FloatingBlob icon="barcode-scan" color={colors.primary} size={96} delay={0} style={{ top: 30, left: '18%' }} />
              <FloatingBlob icon="truck-outline" color={colors.teal} size={70} delay={400} style={{ top: 10, right: '14%' }} />
              <FloatingBlob icon="receipt-text-outline" color={colors.sky} size={62} delay={800} style={{ bottom: 18, right: '26%' }} />
              <FloatingBlob icon="package-variant" color={colors.warning} size={54} delay={1200} style={{ bottom: 30, left: '10%' }} />
            </View>
            <Animated.View entering={enterUp(150)} style={{ gap: space.sm }}>
              <Text variant="display">{t('Dukaan360')}</Text>
              <Text variant="body" tone="soft">
                {t('Point of sale, stock and wholesale for your shop. Scan, sell and print receipts. Everything stays on this phone and works offline.')}
              </Text>
            </Animated.View>
            <Animated.View entering={enterUp(260)} style={{ gap: space.sm }}>
              {(
                [
                  ['barcode-scan', t('Scan barcodes with the camera or a Bluetooth scanner')],
                  ['truck-outline', t('Retail and wholesale prices with bulk tiers')],
                  ['chart-box-outline', t('Live stock and daily sales at a glance')],
                ] as Array<[IconName, string]>
              ).map(([icon, text]) => (
                <Row key={text}>
                  <Icon name={icon} size={20} color={colors.primaryDeep} />
                  <Text variant="label" tone="soft">
                    {text}
                  </Text>
                </Row>
              ))}
            </Animated.View>
            <ClayButton label={t('Set up my shop')} size="lg" iconRight="arrow-right" onPress={next} full />
          </Animated.View>
        ) : null}

        {step === 1 ? (
          <Animated.View key="s1" entering={STEP_IN.duration(DURATION.medium3)} exiting={STEP_OUT.duration(DURATION.short4)} style={styles.step}>
            <View style={{ gap: 4 }}>
              <Text variant="title">{t('Your shop')}</Text>
              <Text variant="body" tone="muted">
                {t('This appears on receipts. You can change it later.')}
              </Text>
            </View>
            <Field label={t('Shop or business name')} value={name} onChangeText={setName} placeholder={t('e.g. Green Valley Mart')} icon="store-outline" autoFocus error={error} />
            <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" icon="phone-outline" />
            <Clay>
              <ListRow
                icon="cash-multiple"
                title={`${cur.code} · ${cur.name}`}
                subtitle={tn('{count} decimal place. Tap to change.', '{count} decimal places. Tap to change.', settings.decimals)}
                onPress={() => router.push('/currency')}
              />
            </Clay>
            <ClayButton label={t('Continue')} size="lg" iconRight="arrow-right" onPress={next} full />
          </Animated.View>
        ) : null}

        {step === 2 ? (
          <Animated.View key="s2b" entering={STEP_IN.duration(DURATION.medium3)} exiting={STEP_OUT.duration(DURATION.short4)} style={styles.step}>
            <View style={{ gap: 4 }}>
              <Text variant="title">{t('Your business')}</Text>
              <Text variant="body" tone="muted">
                {t('This sets sensible defaults. Every business can still sell retail or wholesale, and buy or sell on credit.')}
              </Text>
            </View>
            <BusinessTypePicker
              value={bizType}
              brands={brands}
              onChange={(text) => {
                setBizType(text);
                setError(null);
              }}
              onBrandsChange={setBrands}
            />
            {bizType ? (
              <Animated.View entering={enterUp()}>
                <Clay style={{ gap: 4 }}>
                  <Row>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text variant="bodyStrong">{t('My items have barcodes')}</Text>
                      <Text variant="caption" tone="muted">
                        {useBarcodes
                          ? t('Scan items with the camera or a scanner')
                          : t('Off: pick items by name or item code. You can turn it on later in Settings.')}
                      </Text>
                    </View>
                    <ClaySwitch value={useBarcodes} onChange={setBarcodes} accessibilityLabel={t('My items have barcodes')} />
                  </Row>
                </Clay>
              </Animated.View>
            ) : null}
            {error ? (
              <Text variant="label" tone="danger">
                {error}
              </Text>
            ) : null}
            <ClayButton label={t('Continue')} size="lg" iconRight="arrow-right" onPress={next} full />
          </Animated.View>
        ) : null}

        {step === 3 ? (
          <Animated.View key="s2" entering={STEP_IN.duration(DURATION.medium3)} exiting={STEP_OUT.duration(DURATION.short4)} style={styles.step}>
            <View style={{ gap: 4 }}>
              <Text variant="title">{t('Tax')}</Text>
              <Text variant="body" tone="muted">
                {t('Set your default sales tax. Individual products can use a different rate.')}
              </Text>
            </View>
            <Clay style={{ gap: space.md }}>
              <Row>
                <Text variant="bodyStrong" style={{ flex: 1 }}>
                  {t('I charge tax on sales')}
                </Text>
                <ClaySwitch value={taxOn} onChange={setTaxOn} accessibilityLabel={t('Charge tax')} />
              </Row>
              {taxOn ? (
                <Animated.View entering={enterUp()} style={{ gap: space.md }}>
                  <Row style={{ flexWrap: 'wrap' }}>
                    {TAX_LABELS.map((l) => (
                      <Chip key={l} label={t(l)} selected={taxLabel === l} onPress={() => setTaxLabel(l)} />
                    ))}
                  </Row>
                  <Field label={t('Rate')} value={rate} onChangeText={setRate} keyboardType="decimal-pad" suffix="%" placeholder={t('e.g. 17')} />
                  <Segmented
                    options={[
                      { value: 'exclusive', label: t('Added at checkout') },
                      { value: 'inclusive', label: t('Included in prices') },
                    ]}
                    value={mode}
                    onChange={setMode}
                  />
                </Animated.View>
              ) : null}
            </Clay>
            <Clay>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{t('Add demo products')}</Text>
                  <Text variant="caption" tone="muted">
                    {t('19 sample items with barcodes so you can try selling right away.')}
                  </Text>
                </View>
                <ClaySwitch value={demo} onChange={setDemo} accessibilityLabel={t('Add demo products')} />
              </Row>
            </Clay>
            {error ? (
              <Text variant="label" tone="danger">
                {error}
              </Text>
            ) : null}
            <ClayButton label={t('Start selling')} size="lg" icon="check" onPress={finish} loading={busy} full />
          </Animated.View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  langToggle: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.pill, backgroundColor: colors.sunken, boxShadow: shadows.inset },
  langOpt: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  langOn: { backgroundColor: colors.primary, boxShadow: shadows.soft },
  scroll: { paddingHorizontal: space.xl, gap: space.xl, maxWidth: 620, width: '100%', alignSelf: 'center' },
  step: { gap: space.xl },
  hero: {
    height: 220,
    borderRadius: radius.xl,
    backgroundColor: colors.surfaceAlt,
    boxShadow: shadows.inset,
    overflow: 'hidden',
  },
});
