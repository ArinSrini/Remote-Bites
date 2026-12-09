import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import type { StockSnapshot } from '@remote-bites/contracts';
import { LiveDot } from './controls';
import { springs } from './motion';
import { T } from './text';
import { radius, useTheme } from './theme';

type PipState = 0 | 1 | 2 | 3; // free, held by others, held by me, sold

function Pip({ state }: { state: PipState }) {
  const { c } = useTheme();
  const v = useSharedValue(state);
  useEffect(() => {
    v.value = withSpring(state, springs.settle);
  }, [state, v]);
  const st = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(v.value, [0, 1, 2, 3], [c.pipFree, c.surface, c.pipHeld, c.pipSold]),
    borderColor: interpolateColor(v.value, [0, 1, 2, 3], [c.pipFree, c.pipHeld, c.pipHeld, c.pipSold]),
    transform: [{ scale: v.value >= 2.5 ? 0.8 : v.value >= 1.5 ? 1.1 : 1 }],
  }));
  return <Animated.View style={[{ flex: 1, aspectRatio: 1, borderRadius: 999, borderWidth: 2.5, maxWidth: 30 }, st]} />;
}

/**
 * The semaphore, made visible: one dot per unit in the batch. Free, sitting in
 * someone's cart, yours, or sold. Above 20 units it becomes a segmented bar.
 */
export function StockPips({ stock, mine = 0, title = 'Live stock · this batch' }: { stock: StockSnapshot; mine?: number; title?: string }) {
  const { c } = useTheme();
  const othersHeld = Math.max(0, stock.held - mine);
  const status =
    stock.free === 0 ? 'Temporarily unavailable' : stock.free <= 3 ? `Only ${stock.free} left` : `${stock.free} of ${stock.total} free`;
  const statusColor = stock.free === 0 ? c.danger : stock.free <= 3 ? c.accentText : c.textSoft;

  const states: PipState[] = [];
  for (let i = 0; i < stock.sold; i++) states.push(3);
  for (let i = 0; i < mine; i++) states.push(2);
  for (let i = 0; i < othersHeld; i++) states.push(1);
  for (let i = 0; i < stock.free; i++) states.push(0);

  return (
    <View style={{ padding: 14, borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 12 }} accessibilityLabel={`${status}. ${othersHeld} in other carts, ${stock.sold} sold.`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <LiveDot size={6} />
          <T variant="label">{title}</T>
        </View>
        <T variant="smallStrong" color={statusColor}>
          {status}
        </T>
      </View>
      {stock.total <= 20 ? (
        <View style={{ gap: 6 }}>
          {[0, 10].filter((start) => start < states.length).map((start) => (
            <View key={start} style={{ flexDirection: 'row', gap: 6 }}>
              {states.slice(start, start + 10).map((s, i) => (
                <Pip key={start + i} state={s} />
              ))}
              {Array.from({ length: Math.max(0, 10 - states.slice(start, start + 10).length) }, (_, i) => (
                <View key={`pad${i}`} style={{ flex: 1, maxWidth: 30 }} />
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, backgroundColor: c.surface2 }}>
          {[
            [stock.sold, c.pipSold],
            [mine, c.pipHeld],
            [othersHeld, c.accentLine],
            [stock.free, c.pipFree],
          ].map(([n, color], i) => (Number(n) > 0 ? <View key={i} style={{ flex: Number(n), backgroundColor: String(color) }} /> : null))}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
        <Legend color={c.pipFree} label={`Free ${stock.free}`} />
        <Legend ring={c.pipHeld} label={`In carts ${othersHeld}`} />
        <Legend color={c.pipHeld} label={`Yours ${mine}`} />
        <Legend color={c.pipSold} label={`Sold ${stock.sold}`} />
        {stock.waitlist > 0 ? <T variant="caption" tone="textMuted">{`${stock.waitlist} waiting`}</T> : null}
      </View>
    </View>
  );
}

function Legend({ color, ring, label }: { color?: string; ring?: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color ?? 'transparent', borderWidth: ring ? 2 : 0, borderColor: ring }} />
      <T variant="caption" tone="textMuted" style={{ fontSize: 11 }}>
        {label}
      </T>
    </View>
  );
}

/** Small inline badge for menu rows: "4 left", "Sold out", "In carts". */
export function StockBadge({ stock }: { stock: StockSnapshot | null | undefined }) {
  const { c } = useTheme();
  if (!stock) return null;
  const label = stock.free === 0 ? (stock.held > 0 ? 'All in carts' : 'Sold out') : stock.free <= 5 ? `${stock.free} left` : null;
  if (!label) return null;
  const color = stock.free === 0 ? c.danger : c.accentText;
  return (
    <T variant="caption" color={color} style={{ fontSize: 12 }}>
      {label}
    </T>
  );
}
