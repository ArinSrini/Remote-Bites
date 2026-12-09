import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clock, formatINR, type MenuItem } from '@remote-bites/contracts';
import { ApiError, usePrefs, useRoom, useSession } from '@remote-bites/client';
import { Chip, enter, FoodImage, haptic, Icon, Screen, StockBadge, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { Header, VegDot } from '@/components/bits';
import { CartPill } from '@/components/cart-pill';
import { useToast } from '@/components/toast';
import { mins } from '@/lib/campus';
import { keys, useOutlet } from '@/lib/queries';

export default function OutletScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { prefs } = usePrefs();
  const q = useOutlet(id);
  useRoom({ outletId: id });

  const quickAdd = async (item: MenuItem) => {
    if (item.options.some((g) => g.min > 0)) return router.push(`/item/${item.id}`);
    try {
      await api.post('/cart/items', { itemId: item.id, qty: 1, optionIds: [] });
      haptic.add();
      void qc.invalidateQueries({ queryKey: keys.cart });
    } catch (e) {
      haptic.warn();
      toast({ title: e instanceof ApiError ? e.message : 'Could not add that', tone: 'danger', icon: 'x' });
    }
  };

  const d = q.data;
  const nextSlot = d?.slots.find((s) => s.used < s.capacity);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Header title={d?.outlet.brand === 'mart' ? undefined : d ? <Wordmark brand={d.outlet.brand} height={18} /> : undefined} />
        {d ? (
          <>
            <Animated.View entering={enter(0)} style={{ gap: 10 }}>
              <T variant="display">{d.outlet.name}</T>
              <T variant="body" tone="textMuted">
                {d.outlet.tagline}
              </T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {d.outlet.isOpen ? (
                  <>
                    <Chip label={`${mins((new Date(d.eta.readyAt).getTime() - Date.now()) / 1000)} min prep`} icon="flame" />
                    {d.eta.walkSeconds > 0 ? <Chip label={`${mins(d.eta.walkSeconds)} min walk`} icon="walk" /> : null}
                    <Chip label={`Ready ${clock(d.eta.readyAt)}`} tone="accent" />
                  </>
                ) : (
                  <Chip label={d.outlet.pausedUntil ? `Paused till ${clock(d.outlet.pausedUntil)}` : 'Closed now'} tone="danger" />
                )}
              </View>
              {d.eta.queueAhead > 0 ? (
                <T variant="small" tone="textMuted">
                  {d.eta.queueAhead} {d.eta.queueAhead === 1 ? 'order' : 'orders'} ahead in the kitchen
                  {nextSlot ? ` · next pickup slot ${clock(nextSlot.slotStart)}` : ''}
                </T>
              ) : null}
            </Animated.View>

            <View style={{ gap: 10 }}>
              {d.items.filter((item) => !prefs.vegOnly || item.veg).map((item, i) => {
                const stock = d.stock[item.id];
                const soldOut = !item.isAvailable || stock?.free === 0;
                return (
                  <Animated.View key={item.id} entering={enter(i + 1)}>
                    <Tap
                      onPress={() => router.push(`/item/${item.id}`)}
                      depth={0.985}
                      accessibilityLabel={`${item.name}, ${formatINR(item.pricePaise)}${soldOut ? ', unavailable' : ''}`}
                      style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: 'center' }}
                    >
                      <View style={{ width: 84, height: 84, borderRadius: 18, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', opacity: soldOut ? 0.5 : 1 }}>
                        <FoodImage imageKey={item.imageKey} size={item.imageKey.startsWith('mart:') ? 58 : 80} />
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <VegDot veg={item.veg} />
                          <T variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                            {item.name}
                          </T>
                        </View>
                        <T variant="caption" tone="textMuted" numberOfLines={2}>
                          {item.description}
                        </T>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <T variant="smallStrong">{formatINR(item.pricePaise)}</T>
                          {item.stockMode === 'made_to_order' && item.prepSeconds > 0 ? (
                            <T variant="caption" tone="textFaint">
                              {mins(item.prepSeconds)} min
                            </T>
                          ) : null}
                          <StockBadge stock={stock} />
                        </View>
                      </View>
                      <Tap
                        onPress={() => void quickAdd(item)}
                        disabled={soldOut}
                        accessibilityLabel={`Add ${item.name}`}
                        hitSlop={8}
                        style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: soldOut ? c.surface2 : c.accent, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Icon name="plus" size={18} color={soldOut ? c.textFaint : c.onAccent} strokeWidth={2.4} />
                      </Tap>
                    </Tap>
                  </Animated.View>
                );
              })}
            </View>
          </>
        ) : q.isError ? (
          <T tone="danger">Couldn't load this counter.</T>
        ) : null}
      </Screen>
      <CartPill offset={8} />
    </View>
  );
}
