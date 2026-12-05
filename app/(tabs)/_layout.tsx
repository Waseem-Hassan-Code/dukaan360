import { Redirect, Tabs } from 'expo-router';
import { ClayTabBar, type TabBarProps } from '@/components/ClayTabBar';
import { useSettings } from '@/state/settings';
import { colors } from '@/theme';

export default function TabsLayout() {
  const { settings } = useSettings();
  if (!settings.onboarded) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      tabBar={(props) => <ClayTabBar {...(props as unknown as TabBarProps)} />}
      screenOptions={{
        headerShown: false,
        // Material 3 "fade through" between top-level destinations.
        animation: 'fade',
        sceneStyle: { backgroundColor: colors.bg },
        lazy: true,
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="parties" />
      <Tabs.Screen name="sell" />
      <Tabs.Screen name="products" />
      <Tabs.Screen name="sales" />
      {/* Reached from the gear on Home; not shown in the tab bar. */}
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
