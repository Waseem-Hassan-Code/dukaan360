import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutUp, SlideInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, shadows, space, SPRING } from '@/theme';
import { Icon, type IconName } from './Clay';
import { Text } from './Text';

type Tone = 'success' | 'info' | 'warning' | 'danger';
type ToastItem = { id: number; message: string; tone: Tone; icon?: IconName };

const TONE: Record<Tone, { color: string; icon: IconName }> = {
  success: { color: colors.success, icon: 'check-circle' },
  info: { color: colors.sky, icon: 'information' },
  warning: { color: colors.warning, icon: 'alert' },
  danger: { color: colors.danger, icon: 'alert-circle' },
};

type ToastApi = { show: (message: string, tone?: Tone, icon?: IconName) => void };
const ToastContext = createContext<ToastApi>({ show: () => undefined });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const insets = useSafeAreaInsets();

  const show = useCallback((message: string, tone: Tone = 'success', icon?: IconName) => {
    seq.current += 1;
    setItem({ id: seq.current, message, tone, icon });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setItem(null), 2400);
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <View pointerEvents="none" style={[styles.host, { top: insets.top + space.sm }]}>
        {item ? (
          <Animated.View
            key={item.id}
            entering={SlideInUp.springify().damping(SPRING.snappy.damping).stiffness(SPRING.snappy.stiffness)}
            exiting={FadeOutUp.duration(180)}
            style={styles.toast}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            <Icon name={item.icon ?? TONE[item.tone].icon} size={20} color={TONE[item.tone].color} />
            <Text variant="label" style={{ flexShrink: 1 }}>
              {item.message}
            </Text>
          </Animated.View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    maxWidth: 480,
    marginHorizontal: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.glassStrong,
    boxShadow: shadows.float,
  },
});
