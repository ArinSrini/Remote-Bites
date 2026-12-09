import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  ZoomIn,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';
import { FoodImage, Icon, type IconName, LiveDot, SparkMark, T, useTheme } from '@remote-bites/ui';

/** The dishes that take turns on the planet, with the line under each. */
const DISHES = [
  { key: 'dosa', name: 'Masala Dosa', price: '₹60', scale: 1 },
  { key: 'samosa', name: 'Punjabi Samosa', price: '₹30', scale: 0.92 },
  { key: 'burger', name: 'Crispy Chicken Burger', price: '₹120', scale: 0.9 },
  { key: 'shake', name: 'Cold Coffee', price: '₹60', scale: 0.86 },
] as const;

const TILT = -12; // degrees, the same lean as the logo's orbit
const LAP_MS = 9000;
const SWAP_MS = 3200;
const COBALT_LIGHT = '#3B82E6';
const COBALT = '#1554B8';
const COBALT_DEEP = '#0A2A6B';

/**
 * The welcome hero, drawn from the logo: a cobalt planet, the yellow orbit
 * leaning around it (the back of the ring passes behind the dish, the front
 * passes in front), and the spark travelling the ring. One dish at a time
 * sits on the planet; little cards tell the story of the order.
 */
export function OrbitHero({ width }: { width: number }) {
  const { c } = useTheme();
  const reduced = useReducedMotion();
  const W = width;
  const H = W * 0.98;
  const cx = W / 2;
  const cy = H * 0.5;
  const rx = W * 0.47;
  const ry = W * 0.13;
  const planetR = W * 0.285;

  const lap = useSharedValue(0);
  const bob = useSharedValue(0);
  useEffect(() => {
    lap.value = withRepeat(withTiming(1, { duration: LAP_MS, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1, false);
    bob.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }), -1, true);
  }, [lap, bob]);

  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const t = setInterval(() => setI((n) => (n + 1) % DISHES.length), SWAP_MS);
    return () => clearInterval(t);
  }, [reduced]);
  const dish = DISHES[i]!;

  const dishFloat = useAnimatedStyle(() => ({
    transform: [{ translateY: -6 * bob.value }, { rotate: `${-2 + 4 * bob.value}deg` }],
  }));

  // The ring split in two: the far half is drawn behind the dish, the near half in front.
  const back = `M ${-rx} 0 A ${rx} ${ry} 0 0 1 ${rx} 0`;
  const front = `M ${rx} 0 A ${rx} ${ry} 0 0 1 ${-rx} 0`;
  const ring = `translate(${cx} ${cy}) rotate(${TILT})`;
  const dishSize = W * 0.47 * dish.scale;

  return (
    <View style={{ width: W, height: H }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* Halo, planet and the far half of the ring */}
      <Svg width={W} height={H} style={{ position: 'absolute', zIndex: 0 }}>
        <Defs>
          <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={COBALT_LIGHT} stopOpacity={c.scheme === 'night' ? 0.32 : 0.22} />
            <Stop offset="0.55" stopColor={COBALT_LIGHT} stopOpacity={0.08} />
            <Stop offset="1" stopColor={COBALT_LIGHT} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="planet" cx="35%" cy="28%" r="80%">
            <Stop offset="0" stopColor={COBALT_LIGHT} />
            <Stop offset="0.55" stopColor={COBALT} />
            <Stop offset="1" stopColor={COBALT_DEEP} />
          </RadialGradient>
        </Defs>
        <Circle cx={cx} cy={cy} r={W * 0.5} fill="url(#halo)" />
        <Circle cx={cx} cy={cy} r={planetR} fill="url(#planet)" />
        <Circle cx={cx} cy={cy} r={planetR - 1} fill="none" stroke="#FFFFFF" strokeOpacity={0.18} strokeWidth={1.5} />
        <G transform={ring}>
          <Path d={back} fill="none" stroke={c.accent} strokeWidth={3.5} strokeOpacity={0.55} strokeLinecap="round" />
        </G>
      </Svg>

      {/* The spark, behind the dish while it's on the far side */}
      <Spark lap={lap} cx={cx} cy={cy} rx={rx} ry={ry} side="back" />

      {/* Today's dish */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: cy - W * 0.3 - W * 0.02, height: W * 0.6, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
        <Animated.View style={dishFloat}>
          <Animated.View key={dish.key} entering={reduced ? undefined : ZoomIn.springify().damping(13).mass(0.8)} exiting={FadeOut.duration(160)}>
            <FoodImage imageKey={dish.key} size={dishSize} />
          </Animated.View>
        </Animated.View>
      </View>

      {/* The near half of the ring, in front of the dish */}
      <Svg width={W} height={H} style={{ position: 'absolute', zIndex: 3 }} pointerEvents="none">
        <G transform={ring}>
          <Path d={front} fill="none" stroke={c.accent} strokeWidth={4} strokeLinecap="round" />
        </G>
      </Svg>

      <Spark lap={lap} cx={cx} cy={cy} rx={rx} ry={ry} side="front" />

      {/* The story of an order, floating around the planet */}
      <Floating bob={bob} phase={0} style={{ left: W * 0.0, top: H * 0.06 }}>
        <Pill tone="accent">
          <LiveDot size={6} color={c.onAccent} />
          <T variant="smallStrong" color={c.onAccent}>
            Ready at 1:10
          </T>
        </Pill>
      </Floating>
      <Floating bob={bob} phase={0.5} style={{ right: W * 0.0, top: H * 0.15 }}>
        <Pill icon="walk">
          <T variant="smallStrong">Leave 1:04</T>
          <T variant="caption" tone="textMuted">
            6 min walk
          </T>
        </Pill>
      </Floating>
      <Floating bob={bob} phase={0.25} style={{ left: W * 0.08, bottom: H * 0.06 }}>
        <Animated.View key={dish.key} entering={reduced ? undefined : FadeIn.duration(260)} exiting={FadeOut.duration(120)}>
          <Pill icon="food">
            <T variant="smallStrong">{dish.name}</T>
            <T variant="caption" tone="accentText">
              {dish.price}
            </T>
          </Pill>
        </Animated.View>
      </Floating>
    </View>
  );
}

/** The spark rides the ring with a short comet tail. Drawn once per side so it can pass behind the dish. */
function Spark({ lap, cx, cy, rx, ry, side }: { lap: SharedValue<number>; cx: number; cy: number; rx: number; ry: number; side: 'back' | 'front' }) {
  const tilt = (TILT * Math.PI) / 180;
  const useDot = (lag: number, size: number) =>
    useAnimatedStyle(() => {
      const a = (lap.value - lag) * Math.PI * 2;
      const x = rx * Math.cos(a);
      const y = ry * Math.sin(a);
      // sin(a) > 0 is the near half of the ring
      const near = Math.sin(a) > 0;
      const visible = side === 'front' ? near : !near;
      return {
        opacity: visible ? 1 : 0,
        transform: [
          { translateX: cx + x * Math.cos(tilt) - y * Math.sin(tilt) - size / 2 },
          { translateY: cy + x * Math.sin(tilt) + y * Math.cos(tilt) - size / 2 },
          { scale: 0.8 + 0.35 * ((Math.sin(a) + 1) / 2) },
        ],
      };
    });
  const head = useDot(0, 22);
  const t1 = useDot(0.012, 8);
  const t2 = useDot(0.024, 6);
  const t3 = useDot(0.036, 4);
  const z = side === 'front' ? 4 : 1;
  return (
    <>
      {[
        [t3, 4, 0.25],
        [t2, 6, 0.45],
        [t1, 8, 0.7],
      ].map(([style, s, o], k) => (
        <Animated.View
          key={k}
          pointerEvents="none"
          style={[{ position: 'absolute', left: 0, top: 0, width: s as number, height: s as number, borderRadius: 99, backgroundColor: '#5AA2FF', opacity: o as number, zIndex: z }, style as object]}
        />
      ))}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: 22, height: 22, alignItems: 'center', justifyContent: 'center', zIndex: z }, head]}>
        <SparkMark size={22} />
      </Animated.View>
    </>
  );
}

function Floating({ bob, phase, style, children }: { bob: SharedValue<number>; phase: number; style: object; children: React.ReactNode }) {
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: 5 * Math.sin((bob.value + phase) * Math.PI) }] }));
  return <Animated.View style={[{ position: 'absolute', zIndex: 5 }, style, float]}>{children}</Animated.View>;
}

function Pill({ children, icon, tone }: { children: React.ReactNode; icon?: IconName; tone?: 'accent' }) {
  const { c } = useTheme();
  const accent = tone === 'accent';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 9,
        paddingHorizontal: 13,
        borderRadius: 16,
        backgroundColor: accent ? c.accent : c.raised,
        borderWidth: 1,
        borderColor: accent ? c.accent : c.lineStrong,
        shadowColor: '#000',
        shadowOpacity: c.scheme === 'night' ? 0.45 : 0.12,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 8 },
        elevation: 6,
      }}
    >
      {icon ? <Icon name={icon} size={15} color={c.accentText} strokeWidth={2.2} /> : null}
      {children}
    </View>
  );
}
