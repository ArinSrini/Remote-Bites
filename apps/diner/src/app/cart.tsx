import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clock, type Eta, formatINR } from '@remote-bites/contracts';
import { ApiError, usePrefs, useSession } from '@remote-bites/client';
import { BottomBar, Button, Card, enter, FoodImage, haptic, Icon, layout, Screen, T, Tap, useTheme } from '@remote-bites/ui';
import { Empty, Header, SlotPicker, Stepper } from '@/components/bits';
import { useCountdown } from '@/components/cart-pill';
import { useToast } from '@/components/toast';
import { mins, placeLabel } from '@/lib/campus';
import { goTab } from '@/lib/nav';
import { keys, useCampus, useCart, useOutlet } from '@/lib/queries';
import type { CheckoutResponse } from '@/lib/types';

export default function CartScreen() {
  const { c } = useTheme();
  const { api } = useSession();
  const { prefs } = usePrefs();
  const qc = useQueryClient();
  const toast = useToast();
  const cart = useCart();
  const campus = useCampus();
  const outletId = cart.data?.cart.outletId ?? '';
  const outlet = useOutlet(outletId);
  const [slot, setSlot] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const left = useCountdown(cart.data?.cart.expiresAt);
  const lines = cart.data?.cart.lines ?? [];

  const quote = useQuery({
    queryKey: ['quote', outletId, prefs.homeNodeId, slot, lines.map((l) => `${l.itemId}:${l.qty}`).join(',')],
    queryFn: () => api.get<{ eta: Eta | null }>(`/cart/quote?${new URLSearchParams({ ...(prefs.homeNodeId ? { from: prefs.homeNodeId } : {}), ...(slot ? { slot } : {}) })}`),
    enabled: lines.length > 0,
  });

  // Keep holds alive while the diner is looking at their cart (up to the 20-minute cap).
  useEffect(() => {
    if (!lines.length) return;
    const beat = () => api.post('/cart/heartbeat').then(() => qc.invalidateQueries({ queryKey: keys.cart })).catch(() => undefined);
    void beat();
    const t = setInterval(beat, 60_000);
    return () => clearInterval(t);
  }, [lines.length, api, qc]);

  const change = async (itemId: string, holdId: string | null, delta: 1 | -1, optionIds: string[]) => {
    try {
      if (delta > 0) await api.post('/cart/items', { itemId, qty: 1, optionIds });
      else await api.post('/cart/items/remove', { itemId, holdId, qty: 1 });
      haptic.tap();
    } catch (e) {
      haptic.warn();
      toast({ title: e instanceof ApiError ? e.message : 'Could not update', tone: 'danger', icon: 'x' });
    }
    void qc.invalidateQueries({ queryKey: keys.cart });
  };

  const pay = async () => {
    setPaying(true);
    try {
      const res = await api.post<CheckoutResponse>('/orders/checkout', { pickupSlot: slot, fromNodeId: prefs.homeNodeId });
      void qc.invalidateQueries({ queryKey: keys.cart });
      router.push({ pathname: '/pay/[orderId]', params: { orderId: res.order.id, url: res.payment.checkoutUrl } });
    } catch (e) {
      haptic.warn();
      toast({ title: e instanceof ApiError ? e.message : 'Checkout failed', tone: 'danger', icon: 'x' });
      void qc.invalidateQueries({ queryKey: keys.cart });
    } finally {
      setPaying(false);
    }
  };

  if (cart.data && lines.length === 0) {
    return (
      <Screen>
        <Header title="Your cart" />
        <Empty icon="food" title="Nothing held yet" body="Add something and it's reserved for you for 8 minutes while you decide." action={<Button label="Browse food" kind="secondary" onPress={() => goTab('/food')} />} />
      </Screen>
    );
  }

  const eta = quote.data?.eta;
  const total = cart.data?.cart.subtotalPaise ?? 0;

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={150}>
        <Header
          title="Your cart"
          right={
            <Tap onPress={async () => { await api.request('/cart', { method: 'DELETE' }); void qc.invalidateQueries({ queryKey: keys.cart }); }} accessibilityLabel="Clear cart" style={{ width: 40, alignItems: 'flex-end' }}>
              <T variant="smallStrong" tone="textMuted">Clear</T>
            </Tap>
          }
        />

        <Animated.View entering={enter(0)} style={{ gap: 4 }}>
          <T variant="display">{outlet.data?.outlet.name ?? ' '}</T>
          {left ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="orders" size={15} color={c.accentText} />
              <T variant="small" tone="accentText">
                Held for you · {left}
              </T>
            </View>
          ) : null}
        </Animated.View>

        <View style={{ gap: 10 }}>
          {lines.map((l) => (
            <Animated.View key={l.holdId ?? l.itemId} layout={layout}>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <FoodImage imageKey={l.imageKey} imageUrl={l.imageUrl} size={58} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="bodyStrong" numberOfLines={1}>
                    {l.name}
                  </T>
                  {l.optionsLabel ? (
                    <T variant="caption" tone="textMuted" numberOfLines={1}>
                      {l.optionsLabel}
                    </T>
                  ) : null}
                  <T variant="smallStrong">{formatINR(l.unitPricePaise * l.qty)}</T>
                </View>
                <Stepper value={l.qty} onMinus={() => change(l.itemId, l.holdId, -1, l.optionIds)} onPlus={() => change(l.itemId, l.holdId, 1, l.optionIds)} />
              </Card>
            </Animated.View>
          ))}
        </View>

        <Tap onPress={() => router.push('/place')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}>
          <Icon name="walk" size={20} color={c.accentText} />
          <View style={{ flex: 1 }}>
            <T variant="label">Walking from</T>
            <T variant="bodyStrong">{prefs.homeNodeId ? placeLabel(campus.data, prefs.homeNodeId) : 'Set where you are'}</T>
          </View>
          <Icon name="chevron" size={18} color={c.textMuted} />
        </Tap>

        <View style={{ gap: 10 }}>
          <T variant="label">Pickup time · kitchen capacity</T>
          <SlotPicker slots={outlet.data?.slots ?? []} value={slot} onChange={setSlot} />
        </View>

        {eta ? (
          <Card accent style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <View style={{ gap: 2 }}>
                <T variant="label">Ready at</T>
                <T variant="displaySm">{clock(eta.readyAt)}</T>
              </View>
              <View style={{ gap: 2, alignItems: 'flex-end' }}>
                <T variant="label">Leave at</T>
                <T variant="displaySm" tone="accentText">
                  {clock(eta.leaveAt)}
                </T>
              </View>
            </View>
            <T variant="small" tone="textMuted">
              {eta.queueAhead > 0 ? `${eta.queueAhead} ${eta.queueAhead === 1 ? 'order' : 'orders'} ahead. ` : 'No queue right now. '}
              {eta.walkSeconds > 0 ? `${mins(eta.walkSeconds)} min walk, so you arrive as it's plated.` : 'Set your spot for a walk-time estimate.'}
            </T>
          </Card>
        ) : null}
      </Screen>

      <BottomBar>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="small" tone="textMuted">
            Total · UPI, cards, wallets
          </T>
          <T variant="bodyStrong">{formatINR(total)}</T>
        </View>
        <Button label={`Pay ${formatINR(total)}`} onPress={pay} loading={paying} icon="shield" />
      </BottomBar>
    </View>
  );
}
