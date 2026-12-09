import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Role } from '@remote-bites/contracts';
import { PrefsProvider, RealtimeProvider, SessionProvider, usePrefs, useSession } from '@remote-bites/client';
import { fontAssets, ThemeProvider, useTheme } from '@remote-bites/ui';

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1 } } });
const KITCHEN: Role[] = ['merchant'];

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
                  <Navigator fontsLoaded={fontsLoaded} />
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
  useEffect(() => {
    if (fontsLoaded && ready && status !== 'loading') void SplashScreen.hideAsync();
  }, [fontsLoaded, ready, status]);
  if (!fontsLoaded || status === 'loading') return null;
  const signedIn = status === 'signedIn';
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
