import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clock, formatINR, type MenuItem, type StockSnapshot } from '@remote-bites/contracts';
import { usePrefs, useRoom } from '@remote-bites/client';
import { Chip, enter, FoodImage, Screen, StockBadge, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { AddControl, Header, VegDot } from '@/components/bits';
import { CartPill } from '@/components/cart-pill';
import { useCartOps } from '@/lib/cart';
import { mins } from '@/lib/campus';
import { useOutlet } from '@/lib/queries';
import type { OutletResponse } from '@/lib/types';

export default function OutletScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { prefs } = usePrefs();
  const q = useOutlet(id);
  const ops = useCartOps();
  useRoom({ outletId: id });

  // Dishes with a required choice (size, spice) open so the diner can pick it.
  const quickAdd = (item: MenuItem) => {
    if (item.options.some((g) => g.min > 0)) return router.push(`/item/${item.id}`);
    void ops.add(item);
  };

  const d = q.data;
  const nextSlot = d?.slots.find((s) => s.used < s.capacity);

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={ops.lines.length ? 150 : 120}>
        <Header title={d?.outlet.brand === 'mart' ? undefined : d ? <Wordmark brand={d.outlet.brand} height={18} /> : undefined} />
        {d ? (
          <>
            <Animated.View entering={enter(0)} style={{ gap: 10 }}>
              <T variant="display">{d.outlet.name}</T>
              <T variant="body" tone="textMuted">
                {d.outlet.tagline}
              </T>
              {d.outlet.description ? (
                <T variant="small" tone="textSoft">
                  {d.outlet.description}
                </T>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {d.outlet.isOpen ? (
                  <>
                    <Chip label={`${mins((new Date(d.eta.readyAt).getTime() - Date.now()) / 1000)} min prep`} icon="flame" />
                    {d.eta.walkSeconds > 0 ? <Chip label={`${mins(d.eta.walkSeconds)} min walk`} icon="walk" /> : null}
                    <Chip label={`Ready ${clock(d.eta.readyAt)}`} tone="accent" />
                  </>
                ) : (
                  <Chip label={d.outlet.statusNote ?? 'Closed now'} tone="danger" icon="clock" />
                )}
              </View>
              {d.eta.queueAhead > 0 ? (
                <T variant="small" tone="textMuted">
                  {d.eta.queueAhead} {d.eta.queueAhead === 1 ? 'order' : 'orders'} ahead in the kitchen
                  {nextSlot ? ` · next pickup slot ${clock(nextSlot.slotStart)}` : ''}
                </T>
              ) : null}
            </Animated.View>

            {sections(d, prefs.vegOnly).map((sec, si) => (
              <View key={sec.id} style={{ gap: 10 }}>
                {sec.name ? (
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: si ? 8 : 0 }}>
                    <T variant="h2">{sec.name}</T>
                    <T variant="caption" tone="textFaint">
                      {sec.items.length}
                    </T>
                  </View>
                ) : null}
                {sec.items.map((item, i) => (
                  <Animated.View key={item.id} entering={enter(Math.min(i + 1, 8))}>
                    <ItemRow
                      item={item}
                      stock={d.stock[item.id]}
                      closed={!d.outlet.isOpen}
                      count={ops.counts[item.id] ?? 0}
                      busy={!!ops.busy[item.id]}
                      onAdd={() => quickAdd(item)}
                      onMinus={() => void ops.removeOne(item.id)}
                    />
                  </Animated.View>
                ))}
              </View>
            ))}
          </>
        ) : q.isError ? (
          <T tone="danger">Couldn't load this counter.</T>
        ) : null}
      </Screen>
      <CartPill offset={8} />
    </View>
  );
}

/** Menu sections in the kitchen's order; dishes without a section go last. */
function sections(d: OutletResponse, vegOnly: boolean) {
  const shown = d.items.filter((i) => !vegOnly || i.foodType === 'veg');
  const out = d.categories.map((c) => ({ id: c.id, name: c.name, items: shown.filter((i) => i.categoryId === c.id) }));
  const loose = shown.filter((i) => !i.categoryId || !d.categories.some((c) => c.id === i.categoryId));
  if (loose.length) out.push({ id: '__more', name: d.categories.length ? 'More' : '', items: loose });
  return out.filter((s) => s.items.length);
}

function ItemRow({
  item,
  stock,
  closed,
  count,
  busy,
  onAdd,
  onMinus,
}: {
  item: MenuItem;
  stock: StockSnapshot | undefined;
  closed: boolean;
  count: number;
  busy: boolean;
  onAdd: () => void;
  onMinus: () => void;
}) {
  const { c } = useTheme();
  // Sold out means nobody can take one. If they're all in *your* cart it isn't sold out to you.
  const soldOut = !item.isAvailable || (stock?.free === 0 && count === 0);
  const blocked = !item.isAvailable || closed || !item.availableNow;
  return (
    <Tap
      onPress={() => router.push(`/item/${item.id}`)}
      depth={0.985}
      accessibilityLabel={`${item.name}, ${formatINR(item.pricePaise)}${soldOut ? ', unavailable' : !item.availableNow ? `, ${item.windowNote}` : ''}`}
      style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: count ? c.accentLine : c.line, alignItems: 'center' }}
    >
      <View style={{ width: 84, height: 84, borderRadius: 18, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', opacity: soldOut || !item.availableNow ? 0.5 : 1 }}>
        <FoodImage imageKey={item.imageKey} imageUrl={item.imageUrl} cutout={item.imageCutout} size={item.imageKey.startsWith('mart:') && !item.imageUrl ? 58 : 80} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <VegDot item={item} />
          <T variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {item.name}
          </T>
        </View>
        <T variant="caption" tone="textMuted" numberOfLines={2}>
          {item.description}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <T variant="smallStrong">{formatINR(item.pricePaise)}</T>
          {item.windowNote ? (
            <T variant="caption" color={item.availableNow ? c.textFaint : c.danger}>
              {item.windowNote}
            </T>
          ) : item.stockMode === 'made_to_order' && item.prepSeconds > 0 ? (
            <T variant="caption" tone="textFaint">
              {mins(item.prepSeconds)} min
            </T>
          ) : null}
          {item.tags.includes('Bestseller') ? (
            <T variant="caption" tone="accentText">
              Bestseller
            </T>
          ) : null}
          <StockBadge stock={stock} />
        </View>
      </View>
      <AddControl
        name={item.name}
        count={count}
        busy={busy}
        blocked={blocked || (soldOut && count === 0)}
        plusBlocked={stock?.free === 0}
        onAdd={onAdd}
        onMinus={onMinus}
      />
    </Tap>
  );
}
