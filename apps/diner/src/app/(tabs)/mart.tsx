import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { formatINR, type MenuItem, type StockSnapshot } from '@remote-bites/contracts';
import { useRoom } from '@remote-bites/client';
import { Chip, enter, FoodImage, MartGlyph, Screen, StockBadge, T, Tap, useTheme } from '@remote-bites/ui';
import { AddControl } from '@/components/bits';
import { CartPill } from '@/components/cart-pill';
import { useCartOps } from '@/lib/cart';
import { mins } from '@/lib/campus';
import { useHome, useOutlet } from '@/lib/queries';

function Tile({ item, stock, count, busy, closed, onAdd, onMinus }: { item: MenuItem; stock?: StockSnapshot; count: number; busy: boolean; closed: boolean; onAdd: () => void; onMinus: () => void }) {
  const { c } = useTheme();
  const out = !item.isAvailable || (stock?.free === 0 && count === 0);
  const cannot = out || closed || !item.availableNow;
  return (
    <Tap onPress={() => router.push(`/item/${item.id}`)} style={{ flex: 1, padding: 12, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: count ? c.accentLine : c.line, gap: 8, opacity: out ? 0.55 : 1 }}>
      <View style={{ height: 92, borderRadius: 16, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        {/* A photo uploaded in Menu Studio wins; until then, the drawn glyph. */}
        {item.imageUrl ? (
          <FoodImage imageKey={item.imageKey} imageUrl={item.imageUrl} cutout={item.imageCutout} size={item.imageCutout ? 92 : 80} />
        ) : (
          <MartGlyph kind={item.imageKey.replace('mart:', '')} size={64} />
        )}
      </View>
      <T variant="smallStrong" numberOfLines={2} style={{ minHeight: 36 }}>
        {item.name}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <T variant="bodyStrong">{formatINR(item.pricePaise)}</T>
          <StockBadge stock={stock} />
        </View>
        <AddControl name={item.name} count={count} busy={busy} blocked={cannot} plusBlocked={stock?.free === 0} onAdd={onAdd} onMinus={onMinus} />
      </View>
    </Tap>
  );
}

export default function Mart() {
  const ops = useCartOps();
  const home = useHome();
  const mart = home.data?.outlets.find((o) => o.outlet.brand === 'mart');
  const detail = useOutlet(mart?.outlet.id ?? '');
  useRoom({ outletId: mart?.outlet.id });

  const items = detail.data?.items ?? [];
  const rows: MenuItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={ops.lines.length ? 190 : 120}>
        <View style={{ gap: 6 }}>
          <T variant="label">Hostel essentials · packed for pickup</T>
          <T variant="display">V-Mart</T>
          {mart ? (
            mart.outlet.isOpen ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Chip label="Packed in ~1 min" icon="bolt" />
                {mart.walkSeconds > 0 ? <Chip label={`${mins(mart.walkSeconds)} min walk`} icon="walk" /> : null}
              </View>
            ) : (
              <View style={{ gap: 6, alignItems: 'flex-start' }}>
                <Chip label={mart.outlet.statusNote ?? 'Closed now'} tone="danger" icon="clock" />
                <T variant="small" tone="textMuted">
                  Have a look around. You can order as soon as it opens.
                </T>
              </View>
            )
          ) : null}
        </View>
        <View style={{ gap: 12 }}>
          {rows.map((row, i) => (
            <Animated.View key={i} entering={enter(i)} style={{ flexDirection: 'row', gap: 12 }}>
              {row.map((item) => (
                <Tile
                  key={item.id}
                  item={item}
                  stock={detail.data?.stock[item.id]}
                  count={ops.counts[item.id] ?? 0}
                  busy={!!ops.busy[item.id]}
                  closed={!mart?.outlet.isOpen}
                  onAdd={() => void ops.add(item)}
                  onMinus={() => void ops.removeOne(item.id)}
                />
              ))}
              {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
            </Animated.View>
          ))}
        </View>
      </Screen>
      <CartPill />
    </View>
  );
}
