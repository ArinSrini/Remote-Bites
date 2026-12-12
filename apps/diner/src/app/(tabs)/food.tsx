import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { formatINR, type MenuItem, type StockSnapshot } from '@remote-bites/contracts';
import { usePrefs, useSession } from '@remote-bites/client';
import { brandName, enter, FoodImage, Icon, Screen, StockBadge, T, TabIcon, type TabIconName, Tap, useTheme, Credit } from '@remote-bites/ui';
import { OutletCard } from '@/components/cards';
import { CartPill } from '@/components/cart-pill';
import { VegDot } from '@/components/bits';
import { useHome } from '@/lib/queries';

const FILTERS: { key: string; label: string; icon: TabIconName | null }[] = [
  { key: 'all', label: 'All', icon: null },
  { key: 'mega', label: 'Meals', icon: 'meals' },
  { key: 'small', label: 'Snacks', icon: 'snacks' },
  { key: 'insta', label: 'Ready now', icon: 'readyNow' },
];
const NOT_FOOD = ['mart', 'prints'];

export default function Food() {
  const { c } = useTheme();
  const { api } = useSession();
  const { prefs } = usePrefs();
  const params = useLocalSearchParams<{ brand?: string; search?: string }>();
  const [filter, setFilter] = useState<string>(params.brand ?? 'all');
  const [q, setQ] = useState('');
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const home = useHome();

  useEffect(() => {
    if (params.brand) setFilter(params.brand);
    if (params.search) setTimeout(() => input.current?.focus(), 300);
  }, [params.brand, params.search]);

  const search = useQuery({
    queryKey: ['search', q],
    queryFn: () => api.get<{ item: MenuItem; outletName: string; stock: StockSnapshot | null }[]>(`/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  });

  const food = (home.data?.outlets ?? []).filter((o) => !NOT_FOOD.includes(o.outlet.brand));
  // Brands an admin added get their own chip.
  const extra = [...new Set(food.map((o) => o.outlet.brand))]
    .filter((b) => !FILTERS.some((f) => f.key === b))
    .map((b) => ({ key: b, label: brandName(b), icon: 'meals' as TabIconName }));
  const filters = [...FILTERS, ...extra];
  const outlets = food.filter((o) => filter === 'all' || o.outlet.brand === filter);
  const results = (search.data ?? []).filter((r) => !prefs.vegOnly || r.item.veg);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ gap: 6 }}>
          <T variant="label">Every counter on campus</T>
          <T variant="display">What are you craving?</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 16, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}>
          <Icon name="search" size={18} color={c.textMuted} />
          <TextInput
            ref={input}
            value={q}
            onChangeText={setQ}
            placeholder="Samosa, dosa, cold coffee…"
            placeholderTextColor={c.textFaint}
            style={{ flex: 1, color: c.text, fontFamily: 'InstrumentSans-Medium', fontSize: 15 }}
            accessibilityLabel="Search food"
            returnKeyType="search"
          />
          {q ? (
            <Tap onPress={() => setQ('')} accessibilityLabel="Clear search">
              <Icon name="x" size={16} color={c.textMuted} />
            </Tap>
          ) : null}
        </View>

        {q.trim().length >= 2 ? (
          <View style={{ gap: 8 }}>
            {results.map((r, i) => (
              <Animated.View key={r.item.id} entering={enter(i)}>
                <Tap onPress={() => router.push(`/item/${r.item.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}>
                  <View style={{ width: 54, height: 54, borderRadius: 14, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                    <FoodImage imageKey={r.item.imageKey} imageUrl={r.item.imageUrl} cutout={r.item.imageCutout} size={48} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <VegDot item={r.item} />
                      <T variant="bodyStrong">{r.item.name}</T>
                    </View>
                    <T variant="caption" tone="textMuted">
                      {r.outletName} · {formatINR(r.item.pricePaise)}
                    </T>
                  </View>
                  <StockBadge stock={r.stock} />
                </Tap>
              </Animated.View>
            ))}
            {search.data && results.length === 0 ? (
              <T variant="body" tone="textMuted" align="center">
                Nothing called "{q}" on campus today.
              </T>
            ) : null}
          </View>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }} style={{ marginHorizontal: -20, flexGrow: 0 }}>
              {filters.map((f) => {
                const on = f.key === filter;
                return (
                  <Tap
                    key={f.key}
                    onPress={() => setFilter(f.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: f.icon ? 10 : 16, paddingRight: 16, height: 42, borderRadius: 21, backgroundColor: on ? c.powder : c.surface, borderWidth: 1, borderColor: on ? c.powder : c.line }}
                  >
                    {f.icon ? <TabIcon name={f.icon} size={22} active={on} color={on ? c.onPowder : undefined} /> : null}
                    <T variant="smallStrong" color={on ? c.onPowder : c.text}>
                      {f.label}
                    </T>
                  </Tap>
                );
              })}
            </ScrollView>
            {home.data && outlets.length === 0 ? (
              <T variant="body" tone="textMuted" align="center" style={{ paddingVertical: 24 }}>
                Nothing here right now. Try All.
              </T>
            ) : null}
            <View style={{ gap: 12 }}>
              {outlets.map((o, i) => (
                <Animated.View key={o.outlet.id} entering={enter(i)}>
                  <OutletCard data={o} />
                </Animated.View>
              ))}
            </View>
          </>
        )}
        <Credit />
</Screen>
      <CartPill />
    </View>
  );
}
