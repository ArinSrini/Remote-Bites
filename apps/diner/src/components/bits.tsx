import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { clock, type FoodType, type SlotSnapshot } from '@remote-bites/contracts';
import { FoodTypeMark, haptic, Icon, IconButton, layout, T, Tap, useTheme } from '@remote-bites/ui';

export function Header({ title, right, onBack }: { title?: ReactNode; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 }}>
      <IconButton name="back" label="Back" onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
      <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 8 }}>
        {typeof title === 'string' ? (
          <T variant="smallStrong" tone="textMuted" numberOfLines={1}>
            {title}
          </T>
        ) : (
          title
        )}
      </View>
      {right ?? <View style={{ width: 40 }} />}
    </View>
  );
}

export function Stepper({
  value,
  onMinus,
  onPlus,
  plusDisabled,
  size = 'md',
  inCart = false,
}: {
  value: number;
  onMinus: () => void;
  onPlus: () => void;
  plusDisabled?: boolean;
  size?: 'md' | 'lg';
  /** Yellow when it's counting what's already in the cart, like the menu row's pill. */
  inCart?: boolean;
}) {
  const { c } = useTheme();
  const h = size === 'lg' ? 56 : 40;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: h, borderRadius: h / 2, backgroundColor: inCart ? c.accentSoft : c.surface, borderWidth: 1, borderColor: inCart ? c.accentLine : c.lineStrong }}>
      <Tap onPress={onMinus} accessibilityLabel="Remove one" style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="minus" size={18} strokeWidth={2.2} color={inCart ? c.accentText : undefined} />
      </Tap>
      <T variant="bodyStrong" color={inCart ? c.accentText : undefined} style={{ minWidth: 18, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {value}
      </T>
      <Tap onPress={onPlus} disabled={plusDisabled} accessibilityLabel="Add one" style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="plus" size={18} strokeWidth={2.2} color={inCart ? c.accentText : undefined} />
      </Tap>
    </View>
  );
}

/**
 * The add button on a menu row or tile. Empty, it's a yellow plus; once the dish
 * is in the cart it grows into a yellow − count + pill, so the row always shows
 * how many you have and lets you change it without opening the dish.
 */
export function AddControl({
  name,
  count,
  busy,
  blocked,
  plusBlocked,
  onAdd,
  onMinus,
}: {
  name: string;
  count: number;
  busy?: boolean;
  /** Can't add at all (sold out, closed, off the menu). */
  blocked?: boolean;
  /** Can't add more, but what's in the cart can still be taken out. */
  plusBlocked?: boolean;
  onAdd: () => void;
  onMinus: () => void;
}) {
  const { c } = useTheme();
  const h = 38;
  if (count === 0) {
    return (
      <Animated.View layout={layout} entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}>
        <Tap
          onPress={onAdd}
          disabled={blocked || busy}
          accessibilityLabel={`Add ${name}`}
          hitSlop={8}
          style={{ width: h, height: h, borderRadius: h / 2, backgroundColor: blocked ? c.surface2 : c.accent, alignItems: 'center', justifyContent: 'center' }}
        >
          {busy ? <ActivityIndicator size="small" color={c.onAccent} /> : <Icon name="plus" size={18} color={blocked ? c.textFaint : c.onAccent} strokeWidth={2.4} />}
        </Tap>
      </Animated.View>
    );
  }
  const noMore = blocked || plusBlocked;
  return (
    <Animated.View
      layout={layout}
      entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(120)}
      style={{ flexDirection: 'row', alignItems: 'center', height: h, borderRadius: h / 2, backgroundColor: c.accent, opacity: busy ? 0.85 : 1 }}
    >
      <Tap onPress={onMinus} disabled={busy} accessibilityLabel={`Remove one ${name}`} hitSlop={{ top: 8, bottom: 8, left: 8 }} style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="minus" size={16} color={c.onAccent} strokeWidth={2.6} />
      </Tap>
      <T variant="bodyStrong" color={c.onAccent} accessibilityLabel={`${count} in cart`} style={{ minWidth: 16, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {count}
      </T>
      <Tap
        onPress={onAdd}
        disabled={busy || noMore}
        accessibilityLabel={`Add another ${name}`}
        hitSlop={{ top: 8, bottom: 8, right: 8 }}
        style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center', opacity: noMore ? 0.35 : 1 }}
      >
        <Icon name="plus" size={16} color={c.onAccent} strokeWidth={2.6} />
      </Tap>
    </Animated.View>
  );
}

/** Pickup time: as soon as possible, or a 10-minute slot. Full slots show as dashed and can't be picked. */
export function SlotPicker({ slots, value, onChange }: { slots: SlotSnapshot[]; value: string | null; onChange: (slot: string | null) => void }) {
  const { c } = useTheme();
  const options: { key: string | null; time: string; note: string; full: boolean }[] = [
    { key: null, time: 'ASAP', note: 'Fastest', full: false },
    ...slots.slice(1, 7).map((s) => {
      const left = s.capacity - s.used;
      return { key: s.slotStart, time: clock(s.slotStart), note: left <= 0 ? 'Full' : left <= 6 ? `${left} left` : 'Open', full: left <= 0 };
    }),
  ];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ marginHorizontal: -20 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Tap
            key={o.key ?? 'asap'}
            disabled={o.full}
            onPress={() => {
              haptic.tap();
              onChange(o.key);
            }}
            accessibilityState={{ selected: on, disabled: o.full }}
            accessibilityLabel={`${o.time}, ${o.note}`}
            style={{
              width: 76,
              height: 58,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              backgroundColor: on ? c.powder : o.full ? 'transparent' : c.surface,
              borderWidth: 1,
              borderStyle: o.full ? 'dashed' : 'solid',
              borderColor: on ? c.powder : c.lineStrong,
            }}
          >
            <T variant="bodyStrong" color={on ? c.onPowder : o.full ? c.textFaint : undefined}>
              {o.time}
            </T>
            <T variant="caption" style={{ fontSize: 10 }} color={on ? c.onPowder : o.full ? c.textFaint : c.textMuted}>
              {o.note}
            </T>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

/** Veg, egg or non-veg, as the square mark Indian menus use. */
export function VegDot({ item }: { item: { veg: boolean; foodType?: FoodType } }) {
  return <FoodTypeMark type={item.foodType ?? (item.veg ? 'veg' : 'non_veg')} />;
}

export function Empty({ icon, title, body, action }: { icon: Parameters<typeof Icon>[0]['name']; title: string; body: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 40, paddingHorizontal: 24 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.line }}>
        <Icon name={icon} size={28} color={c.accentText} />
      </View>
      <T variant="h2" align="center">
        {title}
      </T>
      <T variant="body" tone="textMuted" align="center">
        {body}
      </T>
      {action}
    </View>
  );
}
