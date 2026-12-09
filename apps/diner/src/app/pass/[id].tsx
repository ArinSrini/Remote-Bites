import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import QRCode from 'react-native-qrcode-svg';
import Svg, { Rect } from 'react-native-svg';
import { buildPassToken, clock, formatINR, PASS_WINDOW_SECONDS, passWindow, secondsLeftInWindow, STATUS_COPY } from '@remote-bites/contracts';
import { useRoom, useSession } from '@remote-bites/client';
import { Button, Chip, enter, LiveDot, Logo, MONOGRAM, Screen, T, useTheme } from '@remote-bites/ui';
import { Header } from '@/components/bits';
import { CollectedOverlay, useJustCollected } from '@/components/collected';
import { goHome } from '@/lib/nav';
import { ACTIVE, useOrder } from '@/lib/queries';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/** The countdown border drains with the 30-second window, then the code changes. */
function WindowRing({ size, secondsLeft, color, track }: { size: number; secondsLeft: number; color: string; track: string }) {
  const p = useSharedValue(secondsLeft / PASS_WINDOW_SECONDS);
  useEffect(() => {
    p.value = withTiming(secondsLeft / PASS_WINDOW_SECONDS, { duration: 1000, reduceMotion: ReduceMotion.System });
  }, [secondsLeft, p]);
  const perimeter = 4 * (size - 6) - 8 * 30 + 2 * Math.PI * 30;
  const props = useAnimatedProps(() => ({ strokeDashoffset: perimeter * (1 - p.value) }));
  return (
    <Svg width={size} height={size} style={{ position: 'absolute' }}>
      <Rect x={3} y={3} width={size - 6} height={size - 6} rx={30} fill="none" stroke={track} strokeWidth={4} />
      <AnimatedRect x={3} y={3} width={size - 6} height={size - 6} rx={30} fill="none" stroke={color} strokeWidth={4} strokeDasharray={`${perimeter}`} animatedProps={props} strokeLinecap="round" />
    </Svg>
  );
}

export default function PassScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { user } = useSession();
  const q = useOrder(id);
  useRoom({ orderId: id });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const o = q.data;
  const [justCollected, stay] = useJustCollected(o);
  if (!o) return <Screen><Header /></Screen>;

  // A pass only means something while the order is live or just handed over.
  if (!ACTIVE.includes(o.status) && o.status !== 'COLLECTED') {
    return (
      <Screen bottomInset={40}>
        <Header />
        <View style={{ gap: 8, paddingTop: 20 }}>
          <T variant="label" tone="danger">
            {STATUS_COPY[o.status].title}
          </T>
          <T variant="display">This pass isn't active</T>
          <T variant="body" tone="textMuted">
            {o.status === 'PENDING_PAYMENT' ? 'Finish paying to get your pass.' : `${o.code} at ${o.outletName} is ${STATUS_COPY[o.status].short.toLowerCase()}. Any payment is refunded in full.`}
          </T>
        </View>
        <Button label="Back to home" icon="home" onPress={goHome} />
      </Screen>
    );
  }
  const token = o.passSecret ? buildPassToken(o.passSecret, o.id, passWindow(now)) : null;
  const left = secondsLeftInWindow(now);
  const ready = o.status === 'READY';
  const done = o.status === 'COLLECTED';

  return (
    <View style={{ flex: 1 }}>
    <Screen bottomInset={40}>
      <Header
        title={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {!done ? <LiveDot size={7} /> : null}
            <T variant="label" tone={done ? 'success' : 'accentText'}>
              {done ? 'Collected' : ready ? 'Ready on the counter' : STATUS_COPY[o.status].short}
            </T>
          </View>
        }
      />

      <Animated.View entering={enter(0)} style={{ borderRadius: 30, backgroundColor: c.ticket, overflow: 'hidden' }}>
        <View style={{ padding: 20, gap: 16, alignItems: 'center' }}>
          <View style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ gap: 2, flex: 1 }}>
              <T variant="label" color={c.ticketMuted}>
                Show at
              </T>
              <T variant="h2" color={c.onTicket}>
                {o.outletName}
              </T>
              <T variant="small" color={c.ticketMuted} numberOfLines={1}>
                {o.code} · {o.lines.map((l) => l.name).join(', ')}
              </T>
            </View>
            <Logo height={30} />
          </View>

          <View style={{ width: 236, height: 236, alignItems: 'center', justifyContent: 'center' }}>
            {!done ? <WindowRing size={236} secondsLeft={left} color={c.onTicket} track={c.scheme === 'night' ? 'rgba(10,11,16,0.12)' : 'rgba(245,243,238,0.16)'} /> : null}
            <View style={{ width: 196, height: 196, borderRadius: 18, backgroundColor: c.qrBg, alignItems: 'center', justifyContent: 'center', opacity: done ? 0.25 : 1 }}>
              {token ? (
                <QRCode value={token} size={172} color="#0A0B10" backgroundColor="#FFFFFF" logo={MONOGRAM} logoSize={34} logoBackgroundColor="#DCE4F4" logoBorderRadius={8} ecl="M" />
              ) : null}
            </View>
          </View>
          <T variant="caption" color={c.ticketMuted} style={{ fontVariant: ['tabular-nums'] }}>
            {done ? 'This pass has been used.' : `New code in 0:${String(left).padStart(2, '0')} · screenshots stop working`}
          </T>
        </View>

        <View style={{ height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.scheme === 'night' ? 'rgba(10,11,16,0.2)' : 'rgba(245,243,238,0.22)', marginHorizontal: 26 }} />
        <View style={{ position: 'absolute', left: -14, bottom: 94, width: 28, height: 28, borderRadius: 14, backgroundColor: c.bg }} />
        <View style={{ position: 'absolute', right: -14, bottom: 94, width: 28, height: 28, borderRadius: 14, backgroundColor: c.bg }} />

        <View style={{ padding: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ gap: 2 }}>
            <T variant="label" color={c.ticketMuted}>
              No camera? Say
            </T>
            <T variant="code" color={c.onTicket}>
              {o.pickupCode ?? '----'}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            <T variant="smallStrong" color={c.onTicket}>
              {user?.name}
            </T>
            <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: c.onTicket }}>
              <T variant="caption" color={c.ticket} style={{ fontSize: 11 }}>
                {(user?.role ?? '').replace(/^\w/, (x) => x.toUpperCase())} · VIT
              </T>
            </View>
          </View>
        </View>
      </Animated.View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, padding: 14, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 2 }}>
          <T variant="caption" tone="textMuted">
            {ready ? 'Kept hot until' : 'Ready at'}
          </T>
          <T variant="h2">{o.eta ? clock(new Date(new Date(o.eta.readyAt).getTime() + (ready ? 15 * 60_000 : 0))) : '--'}</T>
        </View>
        <View style={{ flex: 1, padding: 14, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 2 }}>
          <T variant="caption" tone="textMuted">
            Paid
          </T>
          <T variant="h2">{formatINR(o.totalPaise)}</T>
        </View>
      </View>
      {done ? (
        <View style={{ alignItems: 'center', gap: 12 }}>
          <Chip label="Handed over. Enjoy!" tone="success" icon="check" />
          <Button label="Back to home" icon="home" onPress={goHome} style={{ alignSelf: 'stretch' }} />
        </View>
      ) : (
        <T variant="caption" tone="textFaint" align="center">
          Turn your brightness up if the scanner struggles.
        </T>
      )}
    </Screen>
    {justCollected ? <CollectedOverlay order={o} onStay={stay} /> : null}
    </View>
  );
}
