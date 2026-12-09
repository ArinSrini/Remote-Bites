import { router } from 'expo-router';
import { useEffect } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Ellipse } from 'react-native-svg';
import { Badge, Button, enter, FoodImage, SparkMark, T, useTheme } from '@remote-bites/ui';
import { StatusBar } from 'expo-status-bar';

/** Three dishes ride the orbit; the spark leads them. */
function OrbitHero({ size }: { size: number }) {
  const { c } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 18000, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1, false);
  }, [t]);
  const rx = size * 0.46;
  const ry = size * 0.2;
  const tilt = (-14 * Math.PI) / 180;
  // Called a fixed number of times, in a fixed order, so it obeys the rules of hooks.
  const useOrbit = (phase: number) =>
    useAnimatedStyle(() => {
      const a = (t.value + phase) * Math.PI * 2;
      const x = rx * Math.cos(a);
      const y = ry * Math.sin(a);
      const depth = (Math.sin(a) + 1) / 2;
      return {
        zIndex: depth > 0.5 ? 2 : 0,
        opacity: 0.55 + depth * 0.45,
        transform: [
          { translateX: x * Math.cos(tilt) - y * Math.sin(tilt) },
          { translateY: x * Math.sin(tilt) + y * Math.cos(tilt) },
          { scale: 0.62 + depth * 0.45 },
        ],
      };
    });
  const items = [
    { key: 'dosa', style: useOrbit(0), s: size * 0.42 },
    { key: 'samosa', style: useOrbit(0.33), s: size * 0.36 },
    { key: 'shake', style: useOrbit(0.66), s: size * 0.34 },
  ];
  const spark = useOrbit(0.17);
  return (
    <View style={{ width: size, height: size * 0.82, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size * 0.82} style={{ position: 'absolute' }} viewBox={`${-size / 2} ${-size * 0.41} ${size} ${size * 0.82}`}>
        <Ellipse cx={0} cy={0} rx={rx} ry={ry} fill="none" stroke={c.accent} strokeWidth={3} transform="rotate(-14)" />
      </Svg>
      {items.map((it) => (
        <Animated.View key={it.key} style={[{ position: 'absolute' }, it.style]}>
          <FoodImage imageKey={it.key} size={it.s} />
        </Animated.View>
      ))}
      <Animated.View style={[{ position: 'absolute' }, spark]}>
        <SparkMark size={22} />
      </Animated.View>
    </View>
  );
}

export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const heroSize = Math.min(width, 520);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }}>
      <StatusBar style={c.statusBar} />
      <Animated.View entering={enter(0)} style={{ alignItems: 'center' }}>
        <Badge height={86} />
      </Animated.View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <OrbitHero size={heroSize} />
      </View>
      <View style={{ paddingHorizontal: 24, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <Animated.View entering={enter(1)} style={{ gap: 8 }}>
          <T variant="label">VIT Chennai · lunch, sorted</T>
          <T variant="hero">
            Eat at 1:10.{'\n'}
            <T variant="hero" tone="accentText">
              Skip the queue.
            </T>
          </T>
          <T variant="body" tone="textMuted">
            Order from class, walk over when it's ready, show your pass. No line, no waiting at the counter.
          </T>
        </Animated.View>
        <Animated.View entering={enter(2)} style={{ gap: 6 }}>
          <Button label="Continue with college email" icon="mail" onPress={() => router.push('/sign-in')} />
          <Button label="I have a guest invite" kind="ghost" onPress={() => router.push({ pathname: '/sign-in', params: { guest: '1' } })} />
        </Animated.View>
      </View>
    </View>
  );
}
