import * as Haptics from 'expo-haptics';
import { createContext, type ReactNode, useContext } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

/**
 * Motion vocabulary (after Apple's fluid-interface guidance):
 *  - critically damped springs for everything that isn't thrown
 *  - a little bounce only where the user's gesture carried momentum
 *  - feedback on touch-down, never on release
 *  - reduced motion respected everywhere via ReduceMotion.System
 */
export const springs = {
  /** Default UI: no overshoot. */
  settle: { dampingRatio: 1, duration: 380, reduceMotion: ReduceMotion.System },
  /** Press feedback: fast and firm. */
  press: { dampingRatio: 1, duration: 160, reduceMotion: ReduceMotion.System },
  /** Something that was flicked or popped: slight bounce. */
  pop: { dampingRatio: 0.7, duration: 420, reduceMotion: ReduceMotion.System },
} as const;

export const enter = (i = 0) =>
  FadeInDown.duration(460).delay(60 * i).springify().dampingRatio(1).reduceMotion(ReduceMotion.System);
export const exit = FadeOut.duration(180);
export const layout = LinearTransition.springify().dampingRatio(1).duration(380).reduceMotion(ReduceMotion.System);

export const haptic = {
  tap: () => Platform.OS !== 'web' && Haptics.selectionAsync().catch(() => undefined),
  add: () => Platform.OS !== 'web' && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined),
  success: () => Platform.OS !== 'web' && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warn: () => Platform.OS !== 'web' && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * On the web a button role renders a real <button>, and a <button> may not hold
 * another one. A Tap inside a Tap (the + on a menu row, the arrows on a section
 * row) therefore drops the element role on web; it stays focusable and labelled.
 */
const InsideTap = createContext(false);

export interface TapProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** How far to sink on press. */
  depth?: number;
  haptics?: boolean;
  children?: ReactNode;
}

/** Pressable that sinks the instant a finger lands and springs back on release. */
export function Tap({ style, depth = 0.97, haptics = true, onPressIn, onPressOut, onPress, disabled, children, accessibilityRole, ...rest }: TapProps) {
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const nested = useContext(InsideTap);
  const role = accessibilityRole ?? 'button';
  return (
    <AnimatedPressable
      accessibilityRole={Platform.OS === 'web' && nested && role === 'button' ? undefined : role}
      disabled={disabled}
      onPressIn={(e) => {
        scale.value = withSpring(depth, springs.press);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = withSpring(1, springs.settle);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptics) haptic.tap();
        onPress?.(e);
      }}
      style={[style, anim, disabled ? { opacity: 0.45 } : null]}
      {...rest}
    >
      <InsideTap.Provider value>{children}</InsideTap.Provider>
    </AnimatedPressable>
  );
}
