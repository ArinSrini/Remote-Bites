import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatINR } from '@remote-bites/contracts';
import { Icon, T, Tap, useTheme } from '@remote-bites/ui';
import { useCart } from '@/lib/queries';

export function useCountdown(iso: string | null | undefined): string | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return null;
  const s = Math.max(0, Math.round((new Date(iso).getTime() - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Floating "your cart" pill above the tab bar, with the hold timer ticking. */
export function CartPill({ offset = 92 }: { offset?: number }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const lines = cart.data?.cart.lines ?? [];
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const left = useCountdown(cart.data?.cart.expiresAt);
  if (count === 0) return null;
  return (
    <Animated.View
      entering={FadeInDown.springify().dampingRatio(0.8).reduceMotion(ReduceMotion.System)}
      exiting={FadeOutDown.duration(180)}
      style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 12) + offset }}
    >
      <Tap
        onPress={() => router.push('/cart')}
        accessibilityLabel={`Cart, ${count} items, ${formatINR(cart.data!.cart.subtotalPaise)}`}
        style={{ height: 58, borderRadius: 29, backgroundColor: c.accent, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 }}
      >
        <View style={{ minWidth: 26, height: 26, borderRadius: 13, backgroundColor: c.onAccent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
          <T variant="smallStrong" color={c.accent}>
            {count}
          </T>
        </View>
        <View style={{ flex: 1 }}>
          <T variant="bodyStrong" color={c.onAccent}>
            View cart · {formatINR(cart.data!.cart.subtotalPaise)}
          </T>
          {left ? (
            <T variant="caption" color={c.onAccent} style={{ opacity: 0.75 }}>
              Held for you · {left}
            </T>
          ) : null}
        </View>
        <Icon name="chevron" size={20} color={c.onAccent} strokeWidth={2.2} />
      </Tap>
    </Animated.View>
  );
}
