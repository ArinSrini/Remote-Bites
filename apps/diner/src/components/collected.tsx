import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';
import { clock, type Order } from '@remote-bites/contracts';
import { Button, haptic, SparkMark, T, useTheme } from '@remote-bites/ui';
import { goHome } from '@/lib/nav';

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'];
const HOME_AFTER_S = 6;

/**
 * True only when we watched this order go from live to collected, so opening
 * an old receipt doesn't throw a party.
 */
export function useJustCollected(order: Order | undefined) {
  const prev = useRef<string | null>(null);
  const [just, setJust] = useState(false);
  useEffect(() => {
    if (!order) return;
    if (prev.current && ACTIVE.includes(prev.current) && order.status === 'COLLECTED') {
      haptic.success();
      setJust(true);
    }
    prev.current = order.status;
  }, [order?.status, order]);
  return [just, () => setJust(false)] as const;
}

/** Eight sparks burst out of the planet once. */
function Burst({ size }: { size: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <Ray key={i} angle={(i / 8) * Math.PI * 2 + 0.2} distance={size * 0.62} delay={120 + (i % 2) * 60} />
      ))}
    </>
  );
}

function Ray({ angle, distance, delay }: { angle: number; distance: number; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
  }, [t, delay]);
  const st = useAnimatedStyle(() => ({
    opacity: t.value < 0.7 ? 1 : 1 - (t.value - 0.7) / 0.3,
    transform: [{ translateX: Math.cos(angle) * distance * t.value }, { translateY: Math.sin(angle) * distance * t.value }, { scale: 0.4 + t.value * 0.8 }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute' }, st]}>
      <SparkMark size={16} />
    </Animated.View>
  );
}

/** The planet from the welcome screen, with a big check where the food was. */
function DonePlanet({ size }: { size: number }) {
  const { c } = useTheme();
  const draw = useSharedValue(0);
  useEffect(() => {
    draw.value = withDelay(180, withSpring(1, { dampingRatio: 0.7, duration: 700, reduceMotion: ReduceMotion.System }));
  }, [draw]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: 0.6 + 0.4 * draw.value }], opacity: Math.min(1, draw.value * 1.5) }));
  const r = size * 0.34;
  const cx = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Defs>
          <RadialGradient id="done-planet" cx="35%" cy="28%" r="80%">
            <Stop offset="0" stopColor="#3B82E6" />
            <Stop offset="0.55" stopColor="#1554B8" />
            <Stop offset="1" stopColor="#0A2A6B" />
          </RadialGradient>
        </Defs>
        <G transform={`translate(${cx} ${cx}) rotate(-12)`}>
          <Path d={`M ${-size * 0.48} 0 A ${size * 0.48} ${size * 0.13} 0 0 1 ${size * 0.48} 0`} fill="none" stroke={c.accent} strokeWidth={4} strokeOpacity={0.55} strokeLinecap="round" />
        </G>
        <Circle cx={cx} cy={cx} r={r} fill="url(#done-planet)" />
        <G transform={`translate(${cx} ${cx}) rotate(-12)`}>
          <Path d={`M ${size * 0.48} 0 A ${size * 0.48} ${size * 0.13} 0 0 1 ${-size * 0.48} 0`} fill="none" stroke={c.accent} strokeWidth={4.5} strokeLinecap="round" />
        </G>
      </Svg>
      <Animated.View style={pop}>
        <Svg width={r * 1.2} height={r * 1.2} viewBox="0 0 24 24">
          <Path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke={c.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Animated.View>
      <Burst size={size} />
    </View>
  );
}

/**
 * Full-screen "enjoy your meal" when the counter hands the order over, then
 * home after a few seconds. "Stay here" keeps the receipt on screen.
 */
export function CollectedOverlay({ order, onStay }: { order: Order; onStay: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [left, setLeft] = useState(HOME_AFTER_S);
  // Count down only while this screen is the one being looked at, and leave
  // exactly once. If the pass was opened from a notification it can stay
  // mounted under Home, and a ticking timer would keep yanking people back.
  const focused = useIsFocused();
  const gone = useRef(false);
  useEffect(() => {
    if (!focused || gone.current) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [focused]);
  useEffect(() => {
    if (left === 0 && focused && !gone.current) {
      gone.current = true;
      goHome();
    }
  }, [left, focused]);
  const leave = () => {
    gone.current = true;
    goHome();
  };

  const first = order.lines[0]?.name ?? 'your food';
  const handed = [...order.events].reverse().find((e) => e.status === 'COLLECTED')?.at;
  return (
    <Animated.View
      entering={FadeIn.duration(220)}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: c.bg, paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }}
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <Animated.View entering={ZoomIn.springify().damping(14)}>
          <DonePlanet size={240} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(250).duration(300)} style={{ alignItems: 'center', gap: 8 }}>
          <T variant="label" tone="accentText">
            Collected · {order.code}
          </T>
          <T variant="display" align="center">
            Enjoy your {first}!
          </T>
          <T variant="body" tone="textMuted" align="center">
            Handed over at {order.outletName}
            {handed ? ` · ${clock(handed)}` : ''}. No queue, as promised.
          </T>
        </Animated.View>
      </View>
      <Animated.View entering={FadeIn.delay(450).duration(300)} style={{ gap: 6 }}>
        <Button label={`Back to home${left > 0 ? ` · ${left}` : ''}`} icon="home" onPress={leave} />
        <Button label="Stay on the receipt" kind="ghost" onPress={() => {
            gone.current = true;
            onStay();
          }} />
      </Animated.View>
    </Animated.View>
  );
}
