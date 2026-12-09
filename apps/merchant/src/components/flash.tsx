import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { ApiError } from '@remote-bites/client';
import { haptic, Icon, T, Tap, useTheme } from '@remote-bites/ui';

type Tone = 'info' | 'success' | 'error';
interface Flash {
  text: string;
  tone: Tone;
  id: number;
}

const Ctx = createContext<{ show: (text: string, tone?: Tone) => void; error: (e: unknown, fallback?: string) => void }>({
  show: () => undefined,
  error: () => undefined,
});

/** One message at a time, top of the screen. Errors use the API's own sentence. */
export function FlashProvider({ children }: { children: ReactNode }) {
  const [flash, setFlash] = useState<Flash | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, tone: Tone = 'info') => {
    if (timer.current) clearTimeout(timer.current);
    if (tone === 'error') haptic.warn();
    else if (tone === 'success') haptic.success();
    setFlash({ text, tone, id: Date.now() });
    timer.current = setTimeout(() => setFlash(null), tone === 'error' ? 5000 : 3200);
  }, []);
  const error = useCallback((e: unknown, fallback = 'That didn’t work. Try again.') => show(e instanceof ApiError ? e.message : fallback, 'error'), [show]);
  return (
    <Ctx.Provider value={{ show, error }}>
      {children}
      {flash ? <FlashBanner key={flash.id} flash={flash} onClose={() => setFlash(null)} /> : null}
    </Ctx.Provider>
  );
}

function FlashBanner({ flash, onClose }: { flash: Flash; onClose: () => void }) {
  const { c } = useTheme();
  const bg = flash.tone === 'error' ? c.danger : flash.tone === 'success' ? c.accent : c.powder;
  const fg = flash.tone === 'error' ? '#1A0A08' : c.onAccent;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 18, left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 }}>
      <Animated.View entering={FadeInUp.springify().damping(18)} exiting={FadeOutUp.duration(160)} style={{ maxWidth: 560, width: '100%' }}>
        <Tap
          onPress={onClose}
          accessibilityRole="alert"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, backgroundColor: bg, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } }}
        >
          <Icon name={flash.tone === 'error' ? 'info' : flash.tone === 'success' ? 'check' : 'bell'} size={20} color={fg} strokeWidth={2.2} />
          <T variant="bodyStrong" color={fg} style={{ flex: 1 }}>
            {flash.text}
          </T>
        </Tap>
      </Animated.View>
    </View>
  );
}

export const useFlash = () => useContext(Ctx);
