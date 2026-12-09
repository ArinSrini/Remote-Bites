import { BlurView } from 'expo-blur';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { Platform, ScrollView, View, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { radius, useTheme } from './theme';

/** Screen shell: theme background, safe-area top padding, optional scroll. */
export function Screen({
  children,
  scroll = true,
  padded = true,
  bottomInset = 120,
  style,
  refreshControl,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  bottomInset?: number;
  style?: StyleProp<ViewStyle>;
  refreshControl?: ScrollViewProps['refreshControl'];
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const inner: ViewStyle = { paddingTop: insets.top + 12, paddingHorizontal: padded ? 20 : 0, paddingBottom: bottomInset + insets.bottom, gap: 18 };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.statusBar} />
      {scroll ? (
        <>
          <ScrollView contentContainerStyle={[inner, style]} showsVerticalScrollIndicator={false} refreshControl={refreshControl} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}>
            {children}
          </ScrollView>
          <TopEdge height={insets.top + 18} />
        </>
      ) : (
        <View style={[{ flex: 1 }, inner, style]}>{children}</View>
      )}
    </View>
  );
}

/**
 * Scroll edge: content fades out under the clock and Dynamic Island instead of
 * sliding beneath them at full strength. Solid under the status bar, then a
 * short fade, so headings never collide with the time.
 */
function TopEdge({ height }: { height: number }) {
  const { c } = useTheme();
  if (height <= 18) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}>
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id="top-edge" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity={1} />
            <Stop offset={String((height - 18) / height)} stopColor={c.bg} stopOpacity={0.92} />
            <Stop offset="1" stopColor={c.bg} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={height} fill="url(#top-edge)" />
      </Svg>
    </View>
  );
}

/**
 * Floating glass surface. Content scrolls underneath; a bright top edge reads as
 * light catching the material. Falls back to a near-solid fill where blur is weak.
 */
export function Glass({ children, style, intensity = 40 }: { children: ReactNode; style?: StyleProp<ViewStyle>; intensity?: number }) {
  const { c } = useTheme();
  return (
    <View style={[{ borderRadius: radius.pill, overflow: 'hidden', borderWidth: 1, borderColor: c.lineStrong }, style]}>
      <BlurView intensity={intensity} tint={c.blurTint} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: Platform.OS === 'android' ? c.surface : c.glass }} />
      {children}
    </View>
  );
}

/** Bottom action bar that floats over scrolling content. */
export function BottomBar({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
      <BlurView intensity={30} tint={c.blurTint} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View
        style={{
          backgroundColor: c.scheme === 'night' ? 'rgba(10,11,16,0.86)' : 'rgba(245,243,238,0.9)',
          borderTopWidth: 1,
          borderTopColor: c.line,
          paddingHorizontal: 20,
          paddingTop: 14,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
          gap: 8,
        }}
      >
        {children}
      </View>
    </View>
  );
}

export function Row({ children, gap = 10, style, between }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle>; between?: boolean }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap, justifyContent: between ? 'space-between' : 'flex-start' }, style]}>{children}</View>;
}

export function Stack({ children, gap = 10, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ gap }, style]}>{children}</View>;
}
