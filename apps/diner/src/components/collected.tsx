import { useIsFocused } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Ellipse, G, Path, RadialGradient, Stop } from 'react-native-svg';
import { clock, formatINR, type Order } from '@remote-bites/contracts';
import { Button, FoodImage, haptic, Monogram, SparkMark, T, useTheme } from '@remote-bites/ui';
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

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Half the perimeter of an ellipse (Ramanujan), for the stroke-draw animation. */
const halfPerimeter = (a: number, b: number) => (Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))) / 2;

/**
 * The yellow orbit from the logo closes around the dish: the back half draws in
 * behind it, the front half in front, and the cobalt spark lands where they meet.
 * It's the order screen's tracker finishing its lap.
 */
function ClosingOrbit({ width, children }: { width: number; children: ReactNode }) {
  const { c } = useTheme();
  const h = width * 0.78;
  const rx = width * 0.47;
  const ry = width * 0.14;
  const half = halfPerimeter(rx, ry);
  const back = useSharedValue(0);
  const front = useSharedValue(0);
  const float = useSharedValue(0);
  useEffect(() => {
    back.value = withDelay(150, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    front.value = withDelay(600, withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }));
    float.value = withDelay(900, withRepeat(withTiming(1, { duration: 2800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }), -1, true));
  }, [back, front, float]);
  const backProps = useAnimatedProps(() => ({ strokeDashoffset: half * (1 - back.value) }));
  const frontProps = useAnimatedProps(() => ({ strokeDashoffset: half * (1 - front.value) }));
  const bob = useAnimatedStyle(() => ({ transform: [{ translateY: -6 * float.value }, { rotate: `${-3 + 3 * float.value}deg` }] }));
  const cx = width / 2;
  const cy = h / 2 + 8;
  const ring = (d: string, props: typeof backProps, opacity: number) => (
    <Svg width={width} height={h} style={{ position: 'absolute' }} pointerEvents="none">
      <G transform={`translate(${cx} ${cy}) rotate(-12)`}>
        <AnimatedPath d={d} fill="none" stroke={c.accent} strokeOpacity={opacity} strokeWidth={3.5} strokeLinecap="round" strokeDasharray={`${half} ${half}`} animatedProps={props} />
      </G>
    </Svg>
  );
  return (
    <View style={{ width, height: h, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={width} height={h} style={{ position: 'absolute' }} pointerEvents="none">
        <Defs>
          <RadialGradient id="collected-glow" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={c.accent} stopOpacity={0.22} />
            <Stop offset="0.6" stopColor={c.accent} stopOpacity={0.06} />
            <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={cx} cy={cy} rx={width * 0.42} ry={h * 0.46} fill="url(#collected-glow)" />
      </Svg>
      {ring(`M ${rx} 0 A ${rx} ${ry} 0 0 0 ${-rx} 0`, backProps, 0.45)}
      <Animated.View style={[bob, { marginTop: 4 }]}>{children}</Animated.View>
      {ring(`M ${-rx} 0 A ${rx} ${ry} 0 0 0 ${rx} 0`, frontProps, 1)}
      <Animated.View
        entering={ZoomIn.delay(1100).springify().dampingRatio(0.6).reduceMotion(ReduceMotion.System)}
        style={{ position: 'absolute', left: cx + rx * Math.cos(-0.21) - 11, top: cy + rx * Math.sin(-0.21) - 11 }}
      >
        <SparkMark size={22} />
      </Animated.View>
    </View>
  );
}

/** A small receipt stub: where, when, how fast. Same ticket stock as the pickup pass. */
function Stub({ order }: { order: Order }) {
  const { c } = useTheme();
  const at = (s: string) => [...order.events].reverse().find((e) => e.status === s)?.at ?? null;
  const placed = order.placedAt ?? at('PLACED');
  const ready = at('READY');
  const collected = at('COLLECTED');
  const doorToDoor = placed && collected ? Math.max(1, Math.round((new Date(collected).getTime() - new Date(placed).getTime()) / 60_000)) : null;
  const count = order.lines.reduce((n, l) => n + l.qty, 0);
  const perf = c.scheme === 'night' ? 'rgba(10,11,16,0.2)' : 'rgba(245,243,238,0.22)';
  const steps: [string, string | null][] = [
    ['Placed', placed],
    ['Ready', ready],
    ['Collected', collected],
  ];
  return (
    <View style={{ borderRadius: 24, backgroundColor: c.ticket, overflow: 'hidden' }}>
      <View style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="label" color={c.ticketMuted}>
            {order.code}
          </T>
          <T variant="h2" color={c.onTicket} numberOfLines={1}>
            {order.outletName}
          </T>
          <T variant="small" color={c.ticketMuted} numberOfLines={1}>
            {count} {count === 1 ? 'item' : 'items'} · {formatINR(order.totalPaise)} paid
          </T>
        </View>
        {doorToDoor ? (
          <View
            accessibilityLabel={`${doorToDoor} minutes from order to pickup`}
            style={{ alignItems: 'center', justifyContent: 'center', width: 78, height: 78, borderRadius: 39, borderWidth: 2, borderColor: c.onTicket, transform: [{ rotate: '-10deg' }] }}
          >
            <View style={{ position: 'absolute', top: 4, left: 4, right: 4, bottom: 4, borderRadius: 35, borderWidth: 1, borderColor: c.onTicket, opacity: 0.35 }} />
            <T variant="displaySm" color={c.onTicket} style={{ fontSize: 26, lineHeight: 28 }}>
              {doorToDoor}
            </T>
            <T variant="caption" color={c.onTicket} style={{ fontSize: 10, lineHeight: 12 }}>
              min total
            </T>
          </View>
        ) : null}
      </View>
      <View style={{ height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: perf, marginHorizontal: 22 }} />
      <View style={{ position: 'absolute', left: -12, bottom: 56, width: 24, height: 24, borderRadius: 12, backgroundColor: c.bg }} />
      <View style={{ position: 'absolute', right: -12, bottom: 56, width: 24, height: 24, borderRadius: 12, backgroundColor: c.bg }} />
      <View style={{ paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between' }}>
        {steps.map(([label, t], i) => (
          <View key={label} style={{ alignItems: i === 0 ? 'flex-start' : i === 2 ? 'flex-end' : 'center', gap: 1 }}>
            <T variant="caption" color={c.ticketMuted}>
              {label}
            </T>
            <T variant="smallStrong" color={c.onTicket} style={{ fontVariant: ['tabular-nums'] }}>
              {t ? clock(t) : '--'}
            </T>
          </View>
        ))}
      </View>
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
  const { width, height } = useWindowDimensions();
  // Shorter phones get a smaller orbit so everything fits without scrolling.
  const orbitW = Math.min(340, width - 40, (height * 0.3) / 0.78);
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

  const lead = order.lines[0];
  const more = order.lines.length - 1;
  const dish = lead ? (lead.qty > 1 ? `${lead.name} ×${lead.qty}` : lead.name) : 'food';
  return (
    <Animated.View
      entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, backgroundColor: c.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20, paddingHorizontal: 20 }}
    >
      <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
        <View style={{ alignItems: 'center' }}>
          <ClosingOrbit width={orbitW}>
            {lead ? <FoodImage imageKey={lead.imageKey} imageUrl={lead.imageUrl} size={orbitW * 0.5} /> : <Monogram size={90} />}
          </ClosingOrbit>
          {more > 0 ? (
            <View style={{ marginTop: -8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.line }}>
              <T variant="caption" tone="textMuted">
                + {more} more
              </T>
            </View>
          ) : null}
        </View>
        <Animated.View entering={FadeInDown.delay(350).springify().dampingRatio(1).reduceMotion(ReduceMotion.System)} style={{ gap: 4 }}>
          <T variant="label" tone="accentText">
            Collected · no queue
          </T>
          <T variant="hero">Enjoy your</T>
          <T variant="hero" tone="accentText" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>
            {dish}.
          </T>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(520).springify().dampingRatio(1).reduceMotion(ReduceMotion.System)}>
          <Stub order={order} />
        </Animated.View>
      </View>
      <Animated.View entering={FadeIn.delay(700).duration(300).reduceMotion(ReduceMotion.System)} style={{ gap: 4, paddingTop: 12 }}>
        <Button label={left > 0 ? `Back to home · ${left}` : 'Back to home'} icon="home" onPress={leave} />
        <Button
          label="See the receipt"
          kind="ghost"
          onPress={() => {
            gone.current = true;
            onStay();
          }}
        />
      </Animated.View>
    </Animated.View>
  );
}
