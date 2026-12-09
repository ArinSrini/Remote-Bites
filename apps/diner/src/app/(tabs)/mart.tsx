import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { formatINR, type MenuItem, type StockSnapshot } from '@remote-bites/contracts';
import { ApiError, useRoom, useSession } from '@remote-bites/client';
import { Chip, enter, haptic, Icon, MartGlyph, Screen, StockBadge, T, Tap, useTheme } from '@remote-bites/ui';
import { CartPill } from '@/components/cart-pill';
import { useToast } from '@/components/toast';
import { mins } from '@/lib/campus';
import { keys, useHome, useOutlet } from '@/lib/queries';

function Tile({ item, stock, onAdd }: { item: MenuItem; stock?: StockSnapshot; onAdd: () => void }) {
  const { c } = useTheme();
  const out = stock?.free === 0;
  return (
    <Tap onPress={() => router.push(`/item/${item.id}`)} style={{ flex: 1, padding: 12, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 8, opacity: out ? 0.55 : 1 }}>
      <View style={{ height: 92, borderRadius: 16, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <MartGlyph kind={item.imageKey.replace('mart:', '')} size={64} />
      </View>
      <T variant="smallStrong" numberOfLines={2} style={{ minHeight: 36 }}>
        {item.name}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <T variant="bodyStrong">{formatINR(item.pricePaise)}</T>
          <StockBadge stock={stock} />
        </View>
        <Tap onPress={onAdd} disabled={out} accessibilityLabel={`Add ${item.name}`} hitSlop={8} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: out ? c.surface2 : c.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="plus" size={18} color={out ? c.textFaint : c.onAccent} strokeWidth={2.4} />
        </Tap>
      </View>
    </Tap>
  );
}

export default function Mart() {
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const home = useHome();
  const mart = home.data?.outlets.find((o) => o.outlet.brand === 'mart');
  const detail = useOutlet(mart?.outlet.id ?? '');
  useRoom({ outletId: mart?.outlet.id });

  const add = async (item: MenuItem) => {
    try {
      await api.post('/cart/items', { itemId: item.id, qty: 1, optionIds: [] });
      haptic.add();
      void qc.invalidateQueries({ queryKey: keys.cart });
    } catch (e) {
      haptic.warn();
      toast({ title: e instanceof ApiError ? e.message : 'Could not add that', tone: 'danger', icon: 'x' });
    }
  };

  const items = detail.data?.items ?? [];
  const rows: MenuItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ gap: 6 }}>
          <T variant="label">Hostel essentials · packed for pickup</T>
          <T variant="display">V-Mart</T>
          {mart ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Chip label="Packed in ~1 min" icon="bolt" />
              {mart.walkSeconds > 0 ? <Chip label={`${mins(mart.walkSeconds)} min walk`} icon="walk" /> : null}
            </View>
          ) : null}
        </View>
        <View style={{ gap: 12 }}>
          {rows.map((row, i) => (
            <Animated.View key={i} entering={enter(i)} style={{ flexDirection: 'row', gap: 12 }}>
              {row.map((item) => (
                <Tile key={item.id} item={item} stock={detail.data?.stock[item.id]} onAdd={() => void add(item)} />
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
