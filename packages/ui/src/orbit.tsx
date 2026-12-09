import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { SparkMark } from './icons';
import { T } from './text';
import { useTheme } from './theme';

/**
 * The orbit: the logo's yellow ring and cobalt spark, turned into the app's
 * progress language. A spark travels the ring; finished steps are the solid arc.
 */

/** Small looping orbit for "something is cooking" badges. */
export function MiniOrbit({ width = 64, height = 44, progress = 0.55 }: { width?: number; height?: number; progress?: number }) {
  const { c } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 4200, easing: Easing.linear, reduceMotion: ReduceMotion.System }), -1, false);
  }, [t]);
  const rx = width * 0.44;
  const ry = height * 0.27;
  const tilt = (-16 * Math.PI) / 180;
  const spark = useAnimatedStyle(() => {
    const a = t.value * Math.PI * 2;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    return {
      transform: [{ translateX: x * Math.cos(tilt) - y * Math.sin(tilt) }, { translateY: x * Math.sin(tilt) + y * Math.cos(tilt) }],
    };
  });
  const end = Math.PI * 2 * progress;
  const ex = rx * Math.cos(end);
  const ey = ry * Math.sin(end);
  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={height} viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} style={{ position: 'absolute' }}>
        <Ellipse cx={0} cy={0} rx={rx} ry={ry} fill="none" stroke={c.accentLine} strokeWidth={2} transform="rotate(-16)" />
        <Path
          d={`M${rx} 0A${rx} ${ry} 0 ${progress > 0.5 ? 1 : 0} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}`}
          fill="none"
          stroke={c.accent}
          strokeWidth={2.4}
          strokeLinecap="round"
          transform="rotate(-16)"
        />
      </Svg>
      <Animated.View style={[{ position: 'absolute' }, spark]}>
        <SparkMark size={12} />
      </Animated.View>
    </View>
  );
}

const STEP_ANGLES = [180, 135, 90, 45, 0];

/**
 * The live-order tracker: five steps on the top arc of a tilted orbit.
 * `step` is 0..4 (placed .. ready); 5 means collected.
 */
export function OrbitTracker({
  step,
  labels,
  times,
  width = 350,
  children,
}: {
  step: number;
  labels: string[];
  times: string[];
  width?: number;
  children?: React.ReactNode;
}) {
  const { c } = useTheme();
  const height = width * 0.6;
  const cx = width / 2;
  const cy = height * 0.56;
  const rx = width * 0.43;
  const ry = height * 0.34;
  const pt = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return { x: cx + rx * Math.cos(a), y: cy - ry * Math.sin(a) };
  };
  const points = STEP_ANGLES.map(pt);
  const current = Math.min(step, 4);
  const cur = points[current]!;
  const start = points[0]!;

  const ring = useSharedValue(0);
  const comet = useSharedValue(0);
  useEffect(() => {
    ring.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }), -1, false);
    comet.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System }), -1, false);
  }, [ring, comet]);

  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.9 * (1 - ring.value), transform: [{ scale: 0.6 + ring.value * 2.2 }] }));
  const endDeg = STEP_ANGLES[current]!;
  const cometStyle = useAnimatedStyle(() => {
    const deg = 180 + (endDeg - 180) * comet.value;
    const a = (deg * Math.PI) / 180;
    return {
      opacity: current === 0 ? 0 : 1 - comet.value * 0.3,
      transform: [{ translateX: cx + rx * Math.cos(a) - 3 }, { translateY: cy - ry * Math.sin(a) - 3 }],
    };
  });

  const done = current > 0 ? `M${start.x} ${start.y}A${rx} ${ry} 0 0 1 ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}` : '';
  const rest = current < 4 ? `M${cur.x.toFixed(1)} ${cur.y.toFixed(1)}A${rx} ${ry} 0 0 1 ${points[4]!.x} ${points[4]!.y}` : '';

  return (
    <View style={{ width, height }} accessibilityRole="progressbar" accessibilityLabel={`Step ${Math.min(step + 1, 5)} of 5: ${labels[current]}`}>
      <Svg width={width} height={height} style={{ position: 'absolute' }}>
        <Path d={`M${points[4]!.x} ${points[4]!.y}A${rx} ${ry} 0 0 1 ${start.x} ${start.y}`} fill="none" stroke={c.line} strokeWidth={2} />
        {rest ? <Path d={rest} fill="none" stroke={c.accentLine} strokeWidth={2} strokeDasharray="2 7" strokeLinecap="round" /> : null}
        {done ? <Path d={done} fill="none" stroke={c.accent} strokeWidth={3} strokeLinecap="round" /> : null}
        {points.map((p, i) =>
          i < current || step >= 5 ? (
            <Circle key={i} cx={p.x} cy={p.y} r={6} fill={c.accent} />
          ) : i > current ? (
            <Circle key={i} cx={p.x} cy={p.y} r={5} fill={c.bg} stroke={c.lineStrong} strokeWidth={2} />
          ) : null,
        )}
      </Svg>
      {children ? <View style={{ position: 'absolute', left: 0, right: 0, top: height * 0.34, alignItems: 'center' }}>{children}</View> : null}
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFF3C4' }, cometStyle]} />
      {step < 5 ? (
        <>
          <Animated.View
            style={[{ position: 'absolute', left: cur.x - 10, top: cur.y - 10, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.spark }, ringStyle]}
          />
          <View style={{ position: 'absolute', left: cur.x - 12, top: cur.y - 12 }}>
            <SparkMark size={24} />
          </View>
        </>
      ) : null}
      {points.map((p, i) => {
        const above = i > 0 && i < 4;
        const active = i === current && step < 5;
        return (
          <View key={`l${i}`} style={{ position: 'absolute', width: 84, left: p.x - 42, top: above ? p.y - (active ? 50 : 46) : p.y + 14, alignItems: 'center' }}>
            {above ? <T variant="caption" tone="textFaint" style={{ fontSize: 10 }}>{times[i]}</T> : null}
            <T variant={active ? 'smallStrong' : 'caption'} tone={active ? 'text' : 'textMuted'}>
              {labels[i]}
            </T>
            {!above ? <T variant="caption" tone="textFaint" style={{ fontSize: 10 }}>{times[i]}</T> : null}
          </View>
        );
      })}
    </View>
  );
}
