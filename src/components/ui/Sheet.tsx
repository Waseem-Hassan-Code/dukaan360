import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, DURATION, EASING, radius, shadows, space } from '@/theme';
import { IconButton } from './ClayButton';
import { Sheen } from './Clay';
import { Text } from './Text';
import { t } from '@/i18n';

/**
 * Bottom sheet (centred dialog on tablets). Enters with the Material
 * "emphasized decelerate" curve and leaves faster with "emphasized accelerate",
 * as the spec recommends for elements entering/exiting the screen.
 */
export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  scroll = true,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 720;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withTiming(1, { duration: DURATION.medium4, easing: EASING.emphasizedDecelerate });
      return;
    }
    progress.value = withTiming(0, { duration: DURATION.short4, easing: EASING.emphasizedAccelerate });
    const timer = setTimeout(() => setMounted(false), DURATION.short4 + 30);
    return () => clearTimeout(timer);
  }, [visible, progress]);

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.value }));
  const panel = useAnimatedStyle(() =>
    wide
      ? { opacity: progress.value, transform: [{ scale: 0.94 + progress.value * 0.06 }] }
      : { transform: [{ translateY: (1 - progress.value) * 420 }] },
  );

  if (!mounted) return null;

  const body = (
    <>
      {title ? (
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text variant="heading">{title}</Text>
            {subtitle ? (
              <Text variant="caption" tone="muted">
                {subtitle}
              </Text>
            ) : null}
          </View>
          <IconButton icon="close" size={38} onPress={onClose} accessibilityLabel={t('Close')} />
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          style={{ flexGrow: 0 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={styles.content}>{children}</View>
      )}
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </>
  );

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={[styles.root, wide && styles.rootWide]}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, backdrop]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('Close')} />
        </Animated.View>
        <Animated.View
          style={[
            styles.panel,
            wide ? styles.panelWide : { paddingBottom: Math.max(insets.bottom, space.lg) },
            { maxHeight: height * (wide ? 0.86 : 0.9) },
            panel,
          ]}
        >
          <Sheen rounded="xl" />
          {!wide ? <View style={styles.grabber} /> : null}
          {body}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  rootWide: { justifyContent: 'center', alignItems: 'center' },
  panel: {
    backgroundColor: colors.glassStrong,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: shadows.float,
    paddingTop: space.sm,
  },
  panelWide: { width: 560, borderRadius: radius.xl, paddingBottom: space.lg },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: space.sm },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  content: { paddingHorizontal: space.xl, paddingBottom: space.lg, gap: space.lg },
  footer: { paddingHorizontal: space.xl, paddingTop: space.sm, gap: space.sm },
});
