import { View } from 'react-native';
import { clock, type MenuItem, type SlotSnapshot, type StockSnapshot } from '@remote-bites/contracts';
import { FoodImage, LiveDot, T, Tap, Toggle, useTheme } from '@remote-bites/ui';

/** Kitchen capacity per 10-minute pickup slot: the same semaphore, applied to time. */
export function SlotStrip({ slots, count = 6 }: { slots: SlotSnapshot[]; count?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <T variant="label">Slot capacity · items per 10 minutes</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {slots.slice(0, count).map((s, i) => {
          const pct = s.capacity ? s.used / s.capacity : 0;
          const full = s.used >= s.capacity;
          const hot = pct > 0.85;
          return (
            <View key={s.slotStart} style={{ flex: 1, padding: 10, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: i === 0 ? c.accentLine : c.line, gap: 8 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T variant="smallStrong">{clock(s.slotStart)}</T>
                <T variant="caption" color={full ? c.danger : hot ? c.accentText : c.textMuted}>
                  {full ? 'Full' : `${s.used}/${s.capacity}`}
                </T>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: 'hidden' }}>
                <View style={{ width: `${Math.min(100, pct * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: full ? c.danger : hot ? c.accent : c.powder }} />
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Live stock for every batch item: free, held in carts, sold. Restock in one tap. */
export function StockPanel({
  items,
  stock,
  onRestock,
  onToggle,
}: {
  items: MenuItem[];
  stock: Record<string, StockSnapshot>;
  onRestock: (item: MenuItem, add: number) => void;
  onToggle: (item: MenuItem, on: boolean) => void;
}) {
  const { c } = useTheme();
  return (
    <View style={{ padding: 14, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <LiveDot size={6} />
          <T variant="label">Live stock</T>
        </View>
        <T variant="caption" tone="textFaint">
          free · in carts · sold
        </T>
      </View>
      {items.map((item) => {
        const s = stock[item.id];
        const out = s ? s.free === 0 : false;
        return (
          <View key={item.id} style={{ gap: 6, opacity: item.isAvailable ? 1 : 0.5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <FoodImage imageKey={item.imageKey} imageUrl={item.imageUrl} cutout={item.imageCutout} size={30} />
              <T variant="smallStrong" style={{ flex: 1 }} numberOfLines={1}>
                {item.name}
              </T>
              {s ? (
                <T variant="caption" color={out ? c.danger : s.free <= 3 ? c.accentText : c.textMuted}>
                  {out ? (s.waitlist ? `Sold out · ${s.waitlist} waiting` : 'Sold out') : `${s.free} left`}
                </T>
              ) : (
                <T variant="caption" tone="textFaint">
                  Made to order
                </T>
              )}
            </View>
            {s ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1, flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2, backgroundColor: c.surface2 }}>
                  {s.free > 0 ? <View style={{ flex: s.free, backgroundColor: c.pipFree }} /> : null}
                  {s.held > 0 ? <View style={{ flex: s.held, backgroundColor: c.pipHeld }} /> : null}
                  {s.sold > 0 ? <View style={{ flex: s.sold, backgroundColor: c.pipSold }} /> : null}
                </View>
                {[6, 12].map((n) => (
                  <Tap key={n} onPress={() => onRestock(item, n)} accessibilityLabel={`Add ${n} ${item.name}`} style={{ paddingHorizontal: 10, height: 30, borderRadius: 15, backgroundColor: out ? c.accent : c.surface2, justifyContent: 'center' }}>
                    <T variant="caption" color={out ? c.onAccent : c.text}>
                      +{n}
                    </T>
                  </Tap>
                ))}
              </View>
            ) : (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                <Toggle value={item.isAvailable} onChange={(v) => onToggle(item, v)} label={`${item.name} available`} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
