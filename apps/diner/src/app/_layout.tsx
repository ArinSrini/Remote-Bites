import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { router, Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Role } from '@remote-bites/contracts';
import { PrefsProvider, RealtimeProvider, resolveApiUrl, SessionProvider, usePrefs, useSession } from '@remote-bites/client';
import { fontAssets, registerBrands, setMediaBase, ThemeProvider, useTheme } from '@remote-bites/ui';

// Dish photos are served by the API at /media.
setMediaBase(resolveApiUrl());
import { OrderWatcher } from '@/components/order-watcher';
import { ToastProvider } from '@/components/toast';

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });
const DINER: Role[] = ['student', 'faculty', 'staff', 'alumni', 'guest'];

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontAssets);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PrefsProvider>
          <Themed>
            <SessionProvider allowRoles={DINER}>
              <RealtimeProvider>
                <QueryClientProvider client={queryClient}>
                  <ToastProvider>
                    <Navigator fontsLoaded={fontsLoaded} />
                  </ToastProvider>
                </QueryClientProvider>
              </RealtimeProvider>
            </SessionProvider>
          </Themed>
        </PrefsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Themed({ children }: { children: React.ReactNode }) {
  const { prefs, set } = usePrefs();
  return (
    <ThemeProvider preference={prefs.theme} onPreferenceChange={(p) => set('theme', p)}>
      {children}
    </ThemeProvider>
  );
}

function Navigator({ fontsLoaded }: { fontsLoaded: boolean }) {
  const { status, api } = useSession();
  // Names and wordmarks for brands an admin added after this build shipped.
  useEffect(() => {
    api.get<{ slug: string; name: string; wordmarkUrl: string | null }[]>('/brands').then(registerBrands, () => undefined);
  }, [api]);
  const { ready } = usePrefs();
  const { c } = useTheme();
  const signedIn = status === 'signedIn';
  const segments = useSegments();

  useEffect(() => {
    if (fontsLoaded && ready && status !== 'loading') void SplashScreen.hideAsync();
  }, [fontsLoaded, ready, status]);

  // Signed-out visitors always start at the welcome screen, not wherever the redirect lands.
  useEffect(() => {
    if (status === 'signedOut' && segments[0] !== 'welcome' && segments[0] !== 'sign-in') router.replace('/welcome');
  }, [status, segments]);

  if (!fontsLoaded || status === 'loading') return null;

  return (
    <>
      {signedIn ? <OrderWatcher /> : null}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'default' }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="outlet/[id]" />
          <Stack.Screen name="item/[id]" />
          <Stack.Screen name="cart" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pay/[orderId]" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom', gestureEnabled: false }} />
          <Stack.Screen name="order/[id]" />
          <Stack.Screen name="pass/[id]" />
          <Stack.Screen name="profile" />
          <Stack.Screen name="place" options={{ presentation: 'modal' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
