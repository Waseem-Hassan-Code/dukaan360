import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors, DURATION, EASING, FAMILY_BY_WEIGHT, radius, shadows, space, TYPE } from '@/theme';
import { warningFeedback } from '@/state/feedback';
import { ClayButton } from './ClayButton';
import { IconBlob, Sheen, type IconName } from './Clay';
import { Text } from './Text';
import { t } from '@/i18n';

export type DialogTone = 'danger' | 'warning' | 'primary' | 'success' | 'info';

export type ConfirmOptions = {
  title: string;
  message?: string;
  /** Short facts shown as a list under the message, e.g. what will change. */
  details?: string[];
  confirmLabel?: string;
  /** null hides the cancel button (a one-button notice). */
  cancelLabel?: string | null;
  tone?: DialogTone;
  icon?: IconName;
  /** For actions that can't be undone: the user has to type this word first. */
  requireText?: string;
};

type Pending = ConfirmOptions & { id: number; resolve: (ok: boolean) => void };

const TONES: Record<DialogTone, { color: string; soft: string; icon: IconName; button: 'danger' | 'primary' | 'success' | 'teal' }> = {
  danger: { color: colors.danger, soft: colors.dangerSoft, icon: 'alert-circle-outline', button: 'danger' },
  warning: { color: colors.warning, soft: colors.warningSoft, icon: 'alert-outline', button: 'primary' },
  primary: { color: colors.primary, soft: colors.primarySoft, icon: 'help-circle-outline', button: 'primary' },
  success: { color: colors.success, soft: colors.successSoft, icon: 'check-circle-outline', button: 'success' },
  info: { color: colors.sky, soft: colors.skySoft, icon: 'information-outline', button: 'teal' },
};

type DialogApi = {
  /** Resolves true when the user confirms, false on cancel, back button or tapping outside. */
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  /** A one-button notice. */
  notify: (o: Omit<ConfirmOptions, 'cancelLabel' | 'requireText'>) => Promise<void>;
};

const DialogContext = createContext<DialogApi>({
  confirm: async () => false,
  notify: async () => undefined,
});

export function useDialog(): DialogApi {
  return useContext(DialogContext);
}

/** Shortcut: `const confirm = useConfirm(); if (await confirm({...})) …` */
export function useConfirm() {
  return useContext(DialogContext).confirm;
}

/**
 * Themed replacement for the system alert: a glass clay card that scales in
 * with Material's emphasized curve, announces itself to screen readers, and
 * closes on the Android back button. Requests queue, one dialog at a time.
 */
export function DialogProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Pending[]>([]);
  const seq = useRef(0);

  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        seq.current += 1;
        setQueue((q) => [...q, { ...o, id: seq.current, resolve }]);
      }),
    [],
  );
  const notify = useCallback(
    async (o: Omit<ConfirmOptions, 'cancelLabel' | 'requireText'>) => {
      await confirm({ confirmLabel: t('OK'), tone: 'info', ...o, cancelLabel: null });
    },
    [confirm],
  );

  const current = queue[0] ?? null;
  const settle = useCallback((ok: boolean) => {
    setQueue((q) => {
      q[0]?.resolve(ok);
      return q.slice(1);
    });
  }, []);

  const api = useMemo(() => ({ confirm, notify }), [confirm, notify]);
  return (
    <DialogContext.Provider value={api}>
      {children}
      <DialogView key={current?.id ?? 0} dialog={current} onSettle={settle} />
    </DialogContext.Provider>
  );
}

function DialogView({ dialog, onSettle }: { dialog: Pending | null; onSettle: (ok: boolean) => void }) {
  const progress = useSharedValue(0);
  const [typed, setTyped] = useState('');
  const closing = useRef(false);
  const { width } = useWindowDimensions();

  useEffect(() => {
    if (!dialog) return;
    closing.current = false;
    progress.value = withTiming(1, { duration: DURATION.medium2, easing: EASING.emphasizedDecelerate });
    if (dialog.tone === 'danger') warningFeedback();
    AccessibilityInfo.announceForAccessibility?.(`${dialog.title}. ${dialog.message ?? ''}`);
  }, [dialog, progress]);

  const close = useCallback(
    (ok: boolean) => {
      if (closing.current) return;
      closing.current = true;
      progress.value = withTiming(0, { duration: DURATION.short3, easing: EASING.emphasizedAccelerate });
      setTimeout(() => onSettle(ok), DURATION.short3);
    },
    [onSettle, progress],
  );

  const scrim = useAnimatedStyle(() => ({ opacity: progress.value }));
  const card = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ scale: 0.9 + progress.value * 0.1 }] }));

  if (!dialog) return null;
  const tone = TONES[dialog.tone ?? 'primary'];
  const needsText = !!dialog.requireText;
  const canConfirm = !needsText || typed.trim().toUpperCase() === dialog.requireText?.toUpperCase();
  const cancelLabel = dialog.cancelLabel === undefined ? t('Cancel') : dialog.cancelLabel;
  const confirmLabel = dialog.confirmLabel ?? t('OK');
  // Long labels stack; short ones sit side by side.
  const stacked = width < 360 || (cancelLabel ?? '').length + confirmLabel.length > 24;

  return (
    <Modal transparent visible animationType="none" onRequestClose={() => close(false)} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, scrim]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => close(false)}
            accessibilityLabel={cancelLabel ?? t('Close')}
            accessibilityRole="button"
          />
        </Animated.View>
        <Animated.View
          style={[styles.card, card]}
          accessibilityViewIsModal
          accessibilityRole="alert"
          accessibilityLabel={dialog.title}
        >
          <Sheen rounded="xl" />
          <View style={styles.top}>
            <IconBlob name={dialog.icon ?? tone.icon} color={tone.color} soft={tone.soft} size={56} />
            <Text variant="heading" align="center">
              {dialog.title}
            </Text>
            {dialog.message ? (
              <Text variant="body" tone="soft" align="center">
                {dialog.message}
              </Text>
            ) : null}
          </View>
          {dialog.details?.length ? (
            <View style={styles.details}>
              {dialog.details.map((d) => (
                <View key={d} style={styles.detailRow}>
                  <View style={[styles.dot, { backgroundColor: tone.color }]} />
                  <Text variant="label" tone="soft" style={{ flex: 1 }}>
                    {d}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {needsText ? (
            <View style={{ gap: 6 }}>
              <Text variant="caption" tone="muted">
                {t('Type {requireText} to confirm', { requireText: dialog.requireText })}
              </Text>
              <TextInput
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder={dialog.requireText}
                placeholderTextColor={colors.faint}
                style={styles.input}
                accessibilityLabel={t('Type {requireText} to confirm', { requireText: dialog.requireText })}
              />
            </View>
          ) : null}
          <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
            {cancelLabel ? (
              <ClayButton
                label={cancelLabel}
                variant="neutral"
                onPress={() => close(false)}
                style={stacked ? undefined : { flex: 1 }}
                full
              />
            ) : null}
            <ClayButton
              label={confirmLabel}
              variant={tone.button}
              onPress={() => close(true)}
              disabled={!canConfirm}
              style={stacked ? undefined : { flex: 1 }}
              full
            />
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.xl },
  card: {
    width: '100%',
    maxWidth: 400,
    gap: space.lg,
    padding: space.xl,
    borderRadius: radius.xl,
    backgroundColor: colors.glassStrong,
    boxShadow: shadows.float,
  },
  top: { alignItems: 'center', gap: space.sm },
  details: { gap: 6, padding: space.md, borderRadius: radius.md, backgroundColor: colors.sunken },
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  input: {
    ...TYPE.bodyStrong,
    fontFamily: FAMILY_BY_WEIGHT['800'],
    color: colors.ink,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
    letterSpacing: 2,
  },
  buttons: { flexDirection: 'row', gap: space.sm },
  buttonsStacked: { flexDirection: 'column-reverse' },
});
