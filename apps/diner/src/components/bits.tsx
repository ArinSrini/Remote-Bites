import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { clock, type SlotSnapshot } from '@remote-bites/contracts';
import { haptic, Icon, IconButton, T, Tap, useTheme } from '@remote-bites/ui';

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

export function Stepper({ value, onMinus, onPlus, plusDisabled, size = 'md' }: { value: number; onMinus: () => void; onPlus: () => void; plusDisabled?: boolean; size?: 'md' | 'lg' }) {
  const { c } = useTheme();
  const h = size === 'lg' ? 56 : 40;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: h, borderRadius: h / 2, backgroundColor: c.surface, borderWidth: 1, borderColor: c.lineStrong }}>
      <Tap onPress={onMinus} accessibilityLabel="Remove one" style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="minus" size={18} strokeWidth={2.2} />
      </Tap>
      <T variant="bodyStrong" style={{ minWidth: 18, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {value}
      </T>
      <Tap onPress={onPlus} disabled={plusDisabled} accessibilityLabel="Add one" style={{ width: h, height: h, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="plus" size={18} strokeWidth={2.2} />
      </Tap>
    </View>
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

export function VegDot({ veg }: { veg: boolean }) {
  const color = veg ? '#2E9E5B' : '#C2412F';
  return (
    <View accessibilityLabel={veg ? 'Vegetarian' : 'Non-vegetarian'} style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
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
