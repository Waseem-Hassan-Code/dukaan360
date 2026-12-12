import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { useFonts } from 'expo-font';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors, FONT_ASSETS, isDark } from '@/theme';
import { migrate } from '@/db/schema';
import type { Db } from '@/db/types';
import { SettingsProvider } from '@/state/settings';
import { CartProvider } from '@/state/cart';
import { DialogProvider, ToastProvider } from '@/components/ui';
import { AccountProvider } from '@/state/account';
import { StaffProvider } from '@/state/staff';
import { StaffOverlays } from '@/components/staff/StaffOverlays';
import { DisplayWatcher } from '@/components/DisplayWatcher';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

async function initDb(db: SQLiteDatabase) {
  await migrate(db as unknown as Db);
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const ready = fontsLoaded || !!fontError;

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <SQLiteProvider databaseName="dukaan360.db" onInit={initDb}>
          <SettingsProvider>
            <CartProvider>
              <ToastProvider>
                <DialogProvider>
                <AccountProvider>
                <StaffProvider>
                <StatusBar style={isDark ? 'light' : 'dark'} />
                {/* Platform-native transitions: iOS slide, Android Material. */}
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.bg },
                    animation: Platform.OS === 'android' ? 'fade_from_bottom' : 'default',
                  }}
                >
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
                  <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                  <Stack.Screen name="checkout" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                  <Stack.Screen name="receipt/[id]" options={{ animation: 'fade', gestureEnabled: false }} />
                  <Stack.Screen name="product/[id]" />
                  <Stack.Screen name="categories" />
                  <Stack.Screen name="currency" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
                  <Stack.Screen name="display" />
                  <Stack.Screen name="settings" />
                  <Stack.Screen name="delete-account" />
                </Stack>
                <StaffOverlays />
                <DisplayWatcher />
                </StaffProvider>
                </AccountProvider>
                </DialogProvider>
              </ToastProvider>
            </CartProvider>
          </SettingsProvider>
        </SQLiteProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
