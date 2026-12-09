import { router } from 'expo-router';
import { View } from 'react-native';
import { clock, type MenuItem, type Order, orbitIndex, STATUS_COPY, type StockSnapshot, formatINR } from '@remote-bites/contracts';
import { Chip, FoodImage, Icon, LiveDot, MiniOrbit, StockBadge, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { mins } from '@/lib/campus';
import type { HomeResponse } from '@/lib/types';

/** The live order, pinned to the top of home: the most important thing on screen while food is cooking. */
export function LiveOrderCard({ order }: { order: Order }) {
  const { c } = useTheme();
  const step = Math.max(0, orbitIndex(order.status));
  const ready = order.status === 'READY';
  return (
    <Tap
      onPress={() => router.push(ready ? `/pass/${order.id}` : `/order/${order.id}`)}
      depth={0.98}
      accessibilityLabel={`${STATUS_COPY[order.status].title}. Open order ${order.code}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 22, backgroundColor: ready ? c.accent : c.surface, borderWidth: 1, borderColor: ready ? c.accent : c.accentLine }}
    >
      {ready ? (
        <View style={{ width: 64, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="ticket" size={30} color={c.onAccent} />
        </View>
      ) : (
        <MiniOrbit progress={(step + 0.5) / 5} />
      )}
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {!ready ? <LiveDot size={6} /> : null}
          <T variant="smallStrong" color={ready ? c.onAccent : c.accentText}>
            {ready ? `Ready · show your pass` : `${STATUS_COPY[order.status].short} · ${order.outletName}`}
          </T>
        </View>
        <T variant="h3" numberOfLines={1} color={ready ? c.onAccent : undefined}>
          {order.lines.map((l) => (l.qty > 1 ? `${l.qty}× ${l.name}` : l.name)).join(' + ')}
        </T>
        {order.eta && !ready ? (
          <T variant="small" tone="textMuted">
            Ready {clock(order.eta.readyAt)} · leave at{' '}
            <T variant="smallStrong">{clock(order.eta.leaveAt)}</T>
          </T>
        ) : (
          <T variant="small" color={ready ? c.onAccent : c.textMuted}>
            {order.code} · {order.outletName}
          </T>
        )}
      </View>
      <Icon name="chevron" size={18} color={ready ? c.onAccent : c.textMuted} />
    </Tap>
  );
}

/** A counter on campus, with live prep, walk and ready times. */
export function OutletCard({ data }: { data: HomeResponse['outlets'][number] }) {
  const { c } = useTheme();
  const { outlet, eta, walkSeconds } = data;
  const prepMin = eta ? mins((new Date(eta.readyAt).getTime() - Date.now()) / 1000) : null;
  return (
    <Tap
      onPress={() => router.push(`/outlet/${outlet.id}`)}
      depth={0.98}
      accessibilityLabel={`${outlet.name}. ${outlet.tagline}`}
      style={{ height: 156, borderRadius: 24, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}
    >
      <View style={{ position: 'absolute', right: -26, top: -16 }}>
        <FoodImage imageKey={data.heroImage} imageUrl={data.heroImageUrl} size={176} />
      </View>
      <View style={{ position: 'absolute', left: 16, top: 16, right: 150, gap: 4 }}>
        <T variant="h2" numberOfLines={1}>
          {outlet.name}
        </T>
        <T variant="small" tone="textMuted" numberOfLines={1}>
          {outlet.tagline}
        </T>
        {!outlet.isOpen ? (
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            <Chip label={outlet.statusNote ?? 'Closed'} tone="danger" icon="clock" />
          </View>
        ) : null}
      </View>
      {outlet.isOpen && eta ? (
        <View style={{ position: 'absolute', left: 16, bottom: 16, flexDirection: 'row', gap: 6 }}>
          <Chip label={`${prepMin} min prep`} />
          {walkSeconds > 0 ? <Chip label={`${mins(walkSeconds)} min walk`} icon="walk" /> : null}
          <Chip label={`Ready ${clock(eta.readyAt)}`} tone="accent" />
        </View>
      ) : null}
    </Tap>
  );
}

export function ReadyNowCard({ item, stock, caption }: { item: MenuItem; stock: StockSnapshot | null; caption?: string }) {
  const { c } = useTheme();
  const soldOut = stock?.free === 0 || !item.isAvailable;
  return (
    <Tap
      onPress={() => router.push(`/item/${item.id}`)}
      depth={0.97}
      accessibilityLabel={`${item.name}, ${formatINR(item.pricePaise)}`}
      style={{ width: 132, height: 150, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, overflow: 'hidden', opacity: soldOut ? 0.55 : 1 }}
    >
      <View style={{ position: 'absolute', right: -6, top: 4 }}>
        <FoodImage imageKey={item.imageKey} imageUrl={item.imageUrl} cutout={item.imageCutout} size={96} />
      </View>
      <View style={{ position: 'absolute', left: 12, bottom: 12, right: 8, gap: 2 }}>
        <T variant="smallStrong" numberOfLines={1}>
          {item.name}
        </T>
        {caption ? (
          <T variant="caption" tone="textFaint" numberOfLines={1} style={{ fontSize: 11 }}>
            {caption}
          </T>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <T variant="caption" tone="textMuted">
            {formatINR(item.pricePaise)}
          </T>
          <StockBadge stock={stock} />
        </View>
      </View>
    </Tap>
  );
}

export function SectionTitle({ brand, title, hint }: { brand?: string; title?: string; hint?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
      {brand ? <Wordmark brand={brand} height={20} /> : <T variant="h2">{title}</T>}
      {hint ? (
        <T variant="caption" tone="textMuted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function OrderRow({ order }: { order: Order }) {
  const { c } = useTheme();
  const first = order.lines[0];
  const placed = order.placedAt ?? order.events[0]?.at;
  return (
    <Tap
      onPress={() => router.push(`/order/${order.id}`)}
      depth={0.98}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}
    >
      <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        {first ? <FoodImage imageKey={first.imageKey} imageUrl={first.imageUrl} size={50} /> : null}
      </View>
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>
          {order.lines.map((l) => (l.qty > 1 ? `${l.qty}× ${l.name}` : l.name)).join(', ')}
        </T>
        <T variant="caption" tone="textMuted">
          {order.outletName} · {order.code}
          {placed ? ` · ${new Date(placed).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <T variant="smallStrong">{formatINR(order.totalPaise)}</T>
        <T variant="caption" color={order.status === 'COLLECTED' ? c.success : order.status === 'REFUNDED' ? c.danger : c.accentText}>
          {STATUS_COPY[order.status].short}
        </T>
      </View>
    </Tap>
  );
}
