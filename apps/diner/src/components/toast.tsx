import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName, T, Tap, useTheme } from '@remote-bites/ui';

interface Toast {
  id: number;
  title: string;
  body?: string;
  icon?: IconName;
  tone?: 'default' | 'accent' | 'danger';
  onPress?: () => void;
}

const ToastContext = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);

/** In-app banners for things the diner should notice without leaving the screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const { c } = useTheme();
  const insets = useSafeAreaInsets();

  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++seq.current;
    setToasts((all) => [...all.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 4200);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, gap: 8 }}>
        {toasts.map((t) => (
          <Animated.View
            key={t.id}
            entering={FadeInUp.springify().dampingRatio(1).reduceMotion(ReduceMotion.System)}
            exiting={FadeOutUp.duration(200)}
          >
            <Tap
              onPress={() => {
                t.onPress?.();
                setToasts((all) => all.filter((x) => x.id !== t.id));
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                padding: 14,
                borderRadius: 20,
                backgroundColor: t.tone === 'accent' ? c.accent : c.surface,
                borderWidth: 1,
                borderColor: t.tone === 'danger' ? c.danger : t.tone === 'accent' ? c.accent : c.lineStrong,
              }}
              accessibilityRole="alert"
            >
              <Icon name={t.icon ?? 'bell'} size={20} color={t.tone === 'accent' ? c.onAccent : t.tone === 'danger' ? c.danger : c.accentText} />
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="bodyStrong" color={t.tone === 'accent' ? c.onAccent : undefined}>
                  {t.title}
                </T>
                {t.body ? (
                  <T variant="small" color={t.tone === 'accent' ? c.onAccent : c.textMuted}>
                    {t.body}
                  </T>
                ) : null}
              </View>
            </Tap>
          </Animated.View>
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
