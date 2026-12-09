import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { clock, formatINR, type Order, orbitIndex, STATUS_COPY } from '@remote-bites/contracts';
import { ApiError, useRoom, useSession } from '@remote-bites/client';
import { BottomBar, Button, Card, enter, FoodImage, LiveDot, Monogram, OrbitTracker, Screen, T, useTheme } from '@remote-bites/ui';
import { Header } from '@/components/bits';
import { useToast } from '@/components/toast';
import { mins } from '@/lib/campus';
import { CollectedOverlay, useJustCollected } from '@/components/collected';
import { goHome } from '@/lib/nav';
import { keys, useOrder } from '@/lib/queries';

function useNow(ms = 15_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Bar({ from, to, fill, color, track }: { from: number; to: number; fill?: number; color: string; track: string }) {
  const w = useSharedValue(0);
  useEffect(() => {
    w.value = withTiming(1, { duration: 900, reduceMotion: ReduceMotion.System });
  }, [w]);
  const st = useAnimatedStyle(() => ({ transform: [{ scaleX: w.value }] }));
  return (
    <View style={{ height: 10, borderRadius: 5, backgroundColor: track, overflow: 'hidden' }}>
      <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: `${from * 100}%`, width: `${(to - from) * 100}%`, borderRadius: 5, backgroundColor: color, opacity: fill !== undefined ? 0.3 : 1, transformOrigin: 'left' }, st]} />
      {fill !== undefined ? (
        <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${fill * 100}%`, borderRadius: 5, backgroundColor: color, transformOrigin: 'left' }, st]} />
      ) : null}
    </View>
  );
}

/** Kitchen finishing vs. you arriving, on one shared timeline. */
function Timing({ order, now }: { order: Order; now: number }) {
  const { c } = useTheme();
  const eta = order.eta!;
  const start = new Date(order.placedAt ?? order.events[0]?.at ?? now).getTime();
  const ready = new Date(eta.readyAt).getTime();
  const leave = new Date(eta.leaveAt).getTime();
  const end = Math.max(ready, start + 60_000);
  const span = end - start;
  const pos = (t: number) => Math.min(1, Math.max(0, (t - start) / span));
  const ticks = (span < 6 * 60_000 ? [0, 1] : [0, 1 / 3, 2 / 3, 1]).map((f) => clock(new Date(start + f * span)));
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {ticks.map((t, i) => (
          <T key={i} variant="caption" tone="textFaint" style={{ fontSize: 11, fontVariant: ['tabular-nums'] }}>
            {t}
          </T>
        ))}
      </View>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="caption" tone="textMuted">Kitchen</T>
          <T variant="caption">Plated at {clock(eta.readyAt)}</T>
        </View>
        <Bar from={0} to={1} fill={pos(now)} color={c.accent} track={c.surface2} />
      </View>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T variant="caption" tone="textMuted">You · {mins(eta.walkSeconds)} min walk</T>
          <T variant="caption">Arrive {clock(eta.readyAt)}</T>
        </View>
        <Bar from={pos(leave)} to={1} color={c.powder} track={c.surface2} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4 }}>
        <T variant="displaySm" tone="accentText">
          {clock(eta.leaveAt)}
        </T>
        <T variant="small" tone="textSoft" style={{ flex: 1 }}>
          {leave > now ? "Leave then and you'll walk in as it's plated. We'll ping you." : 'Time to head over. It will be ready as you arrive.'}
        </T>
      </View>
    </Card>
  );
}

function LockScreenPreview({ order }: { order: Order }) {
  const step = Math.max(0, orbitIndex(order.status));
  return (
    <View style={{ gap: 6 }}>
      <T variant="label" tone="textFaint">On your lock screen</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 26, backgroundColor: '#000', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
        <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: '#DCE4F4', alignItems: 'center', justifyContent: 'center' }}>
          <Monogram size={20} />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T variant="smallStrong" color="#F2F4FA">
              {STATUS_COPY[order.status].short} · {order.outletName}
            </T>
            <T variant="smallStrong" color="#FFC20E">
              {order.eta ? clock(order.eta.readyAt) : ''}
            </T>
          </View>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? '#FFC20E' : '#2A2E3D', opacity: i === step ? 0.6 : 1 }} />
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useOrder(id);
  const now = useNow();
  useRoom({ orderId: id });

  const o = q.data;
  const [justCollected, stay] = useJustCollected(o);
  if (!o) return <Screen><Header /></Screen>;

  const step = o.status === 'COLLECTED' ? 5 : Math.max(0, orbitIndex(o.status));
  const live = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'].includes(o.status);
  const at = (s: string) => o.events.find((e) => e.status === s)?.at;
  const times = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'].map((s, i) => {
    const t = at(s);
    if (t) return clock(t);
    if (i === 4 && o.eta) return clock(o.eta.readyAt);
    if (i === step) return 'now';
    return '';
  });
  const readyMin = o.eta ? Math.max(0, Math.ceil((new Date(o.eta.readyAt).getTime() - now) / 60_000)) : null;

  const ended: Partial<Record<string, string>> = {
    COLLECTED: 'Enjoy your meal',
    REFUNDED: 'Refunded',
    CANCELLED: 'Cancelled',
    REJECTED: "The kitchen couldn't take it",
    EXPIRED: "Payment didn't go through",
    NOT_COLLECTED: 'Not collected',
  };
  const headline =
    ended[o.status] ??
    (o.status === 'READY'
      ? 'Ready now'
      : o.status === 'PENDING_PAYMENT'
        ? 'Waiting for payment'
        : readyMin !== null
          ? readyMin <= 1
            ? 'Almost ready'
            : `Ready in ${readyMin} min`
          : 'In the queue');
  const endNote: Partial<Record<string, string>> = {
    EXPIRED: "The payment window closed before it was confirmed. You weren't charged; if money left your account it comes back automatically.",
    NOT_COLLECTED: 'It was kept warm for 15 minutes after it was ready. Talk to the counter if you were on your way.',
  };

  const cancel = async () => {
    try {
      await api.post(`/orders/${o.id}/cancel`);
      void qc.invalidateQueries({ queryKey: keys.order(o.id) });
    } catch (e) {
      toast({ title: e instanceof ApiError ? e.message : 'Could not cancel', tone: 'danger' });
    }
  };

  const refundNote = [...o.events].reverse().find((e) => e.note && (e.status === 'CANCELLED' || e.status === 'REJECTED'))?.note;

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={o.status === 'PENDING_PAYMENT' ? 60 : 130}>
        <Header title={`Order ${o.code} · ${o.outletName}`} onBack={() => (router.canGoBack() ? router.back() : goHome())} />

        <Animated.View entering={enter(0)} style={{ gap: 4 }}>
          {live ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <LiveDot size={6} />
              <T variant="label" tone="accentText">
                {STATUS_COPY[o.status].short} · step {Math.min(step + 1, 5)} of 5
              </T>
            </View>
          ) : (
            <T variant="label">{STATUS_COPY[o.status].title}</T>
          )}
          <T variant="hero">{headline}</T>
          <T variant="small" tone="textMuted">
            {o.lines.map((l) => (l.qty > 1 ? `${l.qty}× ${l.name}` : l.name)).join(' + ')}
          </T>
        </Animated.View>

        {step <= 5 && !['REFUNDED', 'CANCELLED', 'REJECTED', 'EXPIRED', 'NOT_COLLECTED'].includes(o.status) ? (
          <View style={{ alignItems: 'center' }}>
            <OrbitTracker step={step} labels={['Placed', 'Accepted', 'Preparing', 'Packed', 'Ready']} times={times} width={340}>
              {o.lines[0] ? <FoodImage imageKey={o.lines[0].imageKey} imageUrl={o.lines[0].imageUrl} size={124} style={{ marginTop: 10 }} /> : null}
            </OrbitTracker>
          </View>
        ) : null}

        {refundNote || o.status === 'REFUNDED' ? (
          <Card style={{ gap: 6, borderColor: c.danger }}>
            <T variant="bodyStrong" tone="danger">
              Refunded in full · {formatINR(o.totalPaise)}
            </T>
            <T variant="small" tone="textMuted">
              {refundNote ?? 'Your payment is on its way back.'} UPI refunds usually land within minutes.
            </T>
          </Card>
        ) : null}

        {endNote[o.status] ? (
          <Card style={{ gap: 6 }}>
            <T variant="small" tone="textMuted">
              {endNote[o.status]}
            </T>
          </Card>
        ) : null}

        {live && o.eta && o.status !== 'READY' ? <Timing order={o} now={now} /> : null}
        {live ? <LockScreenPreview order={o} /> : null}

        <Card style={{ gap: 10 }}>
          {o.lines.map((l, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <T variant="smallStrong">
                  {l.qty} × {l.name}
                </T>
                {l.optionsLabel ? (
                  <T variant="caption" tone="textMuted">
                    {l.optionsLabel}
                  </T>
                ) : null}
              </View>
              <T variant="small">{formatINR(l.unitPricePaise * l.qty)}</T>
            </View>
          ))}
          <View style={{ height: 1, backgroundColor: c.line }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T variant="bodyStrong">Paid</T>
            <T variant="bodyStrong">{formatINR(o.totalPaise)}</T>
          </View>
        </Card>

        {o.status === 'PLACED' ? <Button label="Cancel order" kind="danger" size="md" onPress={cancel} /> : null}
      </Screen>

      {live ? (
        <BottomBar>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Pass" kind="secondary" icon="qr" onPress={() => router.push(`/pass/${o.id}`)} style={{ flex: 1 }} />
            {o.status !== 'READY' ? (
              <Button label="I'm leaving now" onPress={() => router.push(`/pass/${o.id}`)} style={{ flex: 1.8 }} />
            ) : (
              <Button label="Show at counter" icon="ticket" onPress={() => router.push(`/pass/${o.id}`)} style={{ flex: 1.8 }} />
            )}
          </View>
        </BottomBar>
      ) : o.status !== 'PENDING_PAYMENT' ? (
        <BottomBar>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Home" kind="secondary" icon="home" onPress={goHome} style={{ flex: 1 }} />
            <Button label="Order again" onPress={() => router.push(`/outlet/${o.outletId}`)} style={{ flex: 1.6 }} />
          </View>
        </BottomBar>
      ) : null}
      {justCollected ? <CollectedOverlay order={o} onStay={stay} /> : null}
    </View>
  );
}
