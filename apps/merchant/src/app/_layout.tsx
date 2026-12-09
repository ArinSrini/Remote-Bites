import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Role } from '@remote-bites/contracts';
import { PrefsProvider, RealtimeProvider, resolveApiUrl, SessionProvider, usePrefs, useSession } from '@remote-bites/client';
import { fontAssets, registerBrands, setMediaBase, ThemeProvider, useTheme } from '@remote-bites/ui';
import { FlashProvider } from '@/components/flash';

setMediaBase(resolveApiUrl());

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1 } } });
// Staff run one counter; admins run the campus. Diners use the other app.
const KITCHEN: Role[] = ['merchant', 'admin'];

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontAssets);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PrefsProvider>
          <Themed>
            <SessionProvider allowRoles={KITCHEN}>
              <RealtimeProvider>
                <QueryClientProvider client={queryClient}>
                  <FlashProvider>
                    <Navigator fontsLoaded={fontsLoaded} />
                  </FlashProvider>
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
  const { status } = useSession();
  const { ready } = usePrefs();
  const { c } = useTheme();
  const { api } = useSession();
  useEffect(() => {
    if (fontsLoaded && ready && status !== 'loading') void SplashScreen.hideAsync();
  }, [fontsLoaded, ready, status]);
  // Brands added by an admin after this build shipped still get their names.
  useEffect(() => {
    api.get<{ slug: string; name: string; wordmarkUrl: string | null }[]>('/brands').then(registerBrands, () => undefined);
  }, [api]);
  if (!fontsLoaded || status === 'loading') return null;
  const signedIn = status === 'signedIn';
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
        <Stack.Screen name="menu/index" options={{ animation: 'fade' }} />
        <Stack.Screen name="menu/item" options={{ presentation: 'modal' }} />
        <Stack.Screen name="menu/review" options={{ presentation: 'modal' }} />
        <Stack.Screen name="menu/history" options={{ presentation: 'modal' }} />
        <Stack.Screen name="menu/options" options={{ presentation: 'modal' }} />
        <Stack.Screen name="outlet" options={{ animation: 'fade' }} />
        <Stack.Screen name="insights" options={{ animation: 'fade' }} />
        <Stack.Screen name="admin/index" options={{ animation: 'fade' }} />
        <Stack.Screen name="admin/restaurant" options={{ animation: 'fade' }} />
        <Stack.Screen name="admin/map" options={{ animation: 'fade' }} />
        <Stack.Screen name="admin/settings" options={{ animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
