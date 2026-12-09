import { type ReactNode, useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Icon, type IconName } from './icons';
import { springs, Tap } from './motion';
import { T } from './text';
import { radius, useTheme } from './theme';

type ButtonKind = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  loading,
  disabled,
  style,
  size = 'lg',
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  size?: 'lg' | 'md' | 'sm';
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.surface, outline: 'transparent', ghost: 'transparent', danger: c.dangerSoft }[kind];
  const fg = { primary: c.onAccent, secondary: c.text, outline: c.accentText, ghost: c.textMuted, danger: c.danger }[kind];
  const border = { primary: c.accent, secondary: c.lineStrong, outline: c.accentText, ghost: 'transparent', danger: 'transparent' }[kind];
  const h = { lg: 56, md: 46, sm: 36 }[size];
  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={accessibilityLabel ?? label}
      style={[
        { height: h, borderRadius: h / 2, backgroundColor: bg, borderColor: border, borderWidth: kind === 'ghost' ? 0 : 1, paddingHorizontal: size === 'sm' ? 14 : 20 },
        s.row,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === 'sm' ? 16 : 19} color={fg} strokeWidth={2} /> : null}
          <T variant={size === 'sm' ? 'smallStrong' : 'bodyStrong'} color={fg} style={{ fontSize: size === 'lg' ? 16 : size === 'md' ? 15 : 13 }} numberOfLines={1}>
            {label}
          </T>
        </>
      )}
    </Tap>
  );
}

export function IconButton({
  name,
  onPress,
  label,
  size = 40,
  tone = 'surface',
  badge,
  selected,
}: {
  name: IconName;
  onPress?: () => void;
  label: string;
  size?: number;
  tone?: 'surface' | 'accent' | 'clear';
  badge?: boolean;
  /** A toggle that's on (a saved heart): the glyph fills with the accent. */
  selected?: boolean;
}) {
  const { c } = useTheme();
  const bg = tone === 'accent' ? c.accent : tone === 'clear' ? 'transparent' : c.surface;
  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      hitSlop={8}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderWidth: tone === 'surface' ? 1 : 0, borderColor: selected ? c.accentLine : c.line, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={name} size={size * 0.45} color={selected ? c.accent : tone === 'accent' ? c.onAccent : c.text} fill={selected ? c.accent : 'none'} strokeWidth={2} />
      {badge ? <View style={{ position: 'absolute', top: 2, right: 2, width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent, borderWidth: 2, borderColor: c.bg }} /> : null}
    </Tap>
  );
}

export function Card({ children, style, onPress, accent, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accent?: boolean; padded?: boolean }) {
  const { c } = useTheme();
  const base: ViewStyle = {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: accent ? c.accentLine : c.line,
    padding: padded ? 14 : 0,
    overflow: 'hidden',
  };
  if (onPress) {
    return (
      <Tap onPress={onPress} style={[base, style]} depth={0.98}>
        {children}
      </Tap>
    );
  }
  return <View style={[base, style]}>{children}</View>;
}

export function Chip({ label, tone = 'neutral', icon }: { label: string; tone?: 'neutral' | 'accent' | 'powder' | 'danger' | 'success'; icon?: IconName }) {
  const { c } = useTheme();
  const bg = { neutral: c.raised, accent: c.accent, powder: c.powder, danger: c.dangerSoft, success: 'transparent' }[tone];
  const fg = { neutral: c.text, accent: c.onAccent, powder: c.onPowder, danger: c.danger, success: c.success }[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: bg, paddingHorizontal: 10, height: 28, borderRadius: 12 }}>
      {icon ? <Icon name={icon} size={13} color={fg} strokeWidth={2.2} /> : null}
      <T variant="caption" color={fg} style={{ fontSize: 12 }}>
        {label}
      </T>
    </View>
  );
}

/** Segmented control with a sliding thumb. */
export function Segmented<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string; icon?: IconName }[]; onChange: (v: V) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: c.surface2, borderRadius: radius.md, padding: 4, gap: 4 }} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Tap
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.row, { flex: 1, height: 40, borderRadius: radius.sm, backgroundColor: on ? c.surface : 'transparent', borderWidth: on ? 1 : 0, borderColor: c.line, gap: 6 }]}
          >
            {o.icon ? <Icon name={o.icon} size={16} color={on ? c.text : c.textMuted} /> : null}
            <T variant="smallStrong" tone={on ? 'text' : 'textMuted'}>
              {o.label}
            </T>
          </Tap>
        );
      })}
    </View>
  );
}

/** On/off switch in brand colours, springing like iOS. */
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { c } = useTheme();
  const t = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    t.value = withSpring(value ? 1 : 0, springs.settle);
  }, [value, t]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(t.value, [0, 1], [c.raised, c.accent]) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: 2 + t.value * 20 }] }));
  return (
    <Tap onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label} haptics>
      <Animated.View style={[{ width: 50, height: 30, borderRadius: 15, justifyContent: 'center' }, track]}>
        <Animated.View style={[{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF' }, knob]} />
      </Animated.View>
    </Tap>
  );
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.lineStrong }} />;
}

export function LiveDot({ color, size = 7 }: { color?: string; size?: number }) {
  const { c } = useTheme();
  const o = useSharedValue(1);
  useEffect(() => {
    o.value = withRepeat(withTiming(0.3, { duration: 800, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.System }), -1, true);
  }, [o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color ?? c.accent }, st]} />;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
