import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { colors, enterUp, space, hl } from '@/theme';
import { Icon, type IconName } from './Clay';
import { Text } from './Text';
import { Page } from './Backdrop';
import { ClayButton, IconButton } from './ClayButton';
import { t } from '@/i18n';

export const TAB_BAR_SPACE = 104;

/** Page background with safe-area padding. */
export function Screen({
  children,
  style,
  edges = ['top'],
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  edges?: Array<'top' | 'bottom'>;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Page
      style={[
        { paddingTop: edges.includes('top') ? insets.top : 0, paddingBottom: edges.includes('bottom') ? insets.bottom : 0 },
        style,
      ]}
    >
      {children}
    </Page>
  );
}

export function ScrollScreen({
  children,
  contentStyle,
  tabBar = true,
  ...rest
}: ScrollViewProps & { children: ReactNode; contentStyle?: StyleProp<ViewStyle>; tabBar?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <Page>
    <ScrollView
      style={styles.scrollRoot}
      contentContainerStyle={[
        styles.scroll,
        { paddingTop: insets.top + space.sm, paddingBottom: (tabBar ? TAB_BAR_SPACE : space.xxl) + insets.bottom },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...rest}
    >
      {children}
    </ScrollView>
    </Page>
  );
}

/** Screen title row with optional back button and actions. */
export function Header({
  title,
  subtitle,
  back,
  right,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
}) {
  return (
    <Animated.View entering={enterUp()} style={styles.header}>
      {back ? (
        <IconButton icon="arrow-left" size={42} onPress={() => router.back()} accessibilityLabel={t('Back')} />
      ) : null}
      <View style={{ flex: 1 }}>
        <Text variant="title" accessibilityRole="header" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="label" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Animated.View>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.section}>
      <Text variant="subheading" style={{ flex: 1 }}>
        {title}
      </Text>
      {action && onAction ? <ClayButton label={action} variant="ghost" size="sm" onPress={onAction} /> : null}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
  onAction,
}: {
  icon: IconName;
  title: string;
  message?: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <Animated.View entering={enterUp(80)} style={styles.empty}>
      <View style={styles.emptyBlob}>
        <Icon name={icon} size={40} color={colors.primary} />
      </View>
      <Text variant="heading" align="center">
        {title}
      </Text>
      {message ? (
        <Text variant="body" tone="muted" align="center">
          {message}
        </Text>
      ) : null}
      {action && onAction ? <ClayButton label={action} onPress={onAction} icon="plus" style={{ marginTop: space.sm }} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scrollRoot: { flex: 1 },
  scroll: { paddingHorizontal: space.lg, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  section: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm, minHeight: 40 },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  emptyBlob: {
    width: 92,
    height: 92,
    borderRadius: 34,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow:
      `8px 12px 24px rgba(232, 103, 58, 0.18), inset -6px -8px 14px rgba(194, 78, 36, 0.14), inset 6px 6px 12px ${hl(0.9)}`,
    marginBottom: space.sm,
  },
});
