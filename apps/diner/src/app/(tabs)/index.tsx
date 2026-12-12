import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clock } from '@remote-bites/contracts';
import { usePrefs, useSession } from '@remote-bites/client';
import { enter, Icon, IconButton, Screen, T, TabIcon, type TabIconName, Tap, useTheme, Credit } from '@remote-bites/ui';
import { LiveOrderCard, OutletCard, ReadyNowCard, SectionTitle } from '@/components/cards';
import { CartPill } from '@/components/cart-pill';
import { placeLabel } from '@/lib/campus';
import { useFavouriteDishes } from '@/lib/favourites';
import { ACTIVE, useCampus, useHome, useOrders } from '@/lib/queries';

function greeting(d = new Date()) {
  const h = d.getHours();
  const day = d.toLocaleDateString('en-IN', { weekday: 'long' });
  if (h < 11) return `${day} · breakfast`;
  if (h < 13) return `${day} · lunch break in ${Math.max(0, 13 * 60 - (h * 60 + d.getMinutes()))} min`;
  if (h < 15) return `${day} · lunch hour`;
  if (h < 18) return `${day} · evening snacks`;
  return `${day} · late bites`;
}

const CATEGORIES: { label: string; icon: TabIconName; go: () => void }[] = [
  { label: 'Meals', icon: 'meals', go: () => router.navigate({ pathname: '/food', params: { brand: 'mega' } }) },
  { label: 'Snacks', icon: 'snacks', go: () => router.navigate({ pathname: '/food', params: { brand: 'small' } }) },
  { label: 'Ready now', icon: 'readyNow', go: () => router.navigate({ pathname: '/food', params: { brand: 'insta' } }) },
  { label: 'V-Mart', icon: 'mart', go: () => router.navigate('/mart') },
  { label: 'Prints', icon: 'prints', go: () => router.navigate('/prints') },
];

export default function Home() {
  const { c } = useTheme();
  const { user } = useSession();
  const { prefs } = usePrefs();
  const campus = useCampus();
  const home = useHome();
  const orders = useOrders();
  const favourites = useFavouriteDishes();
  const favDishes = favourites.data ?? [];
  useFocusEffect(
    useCallback(() => {
      void orders.refetch();
    }, [orders.refetch]),
  );
  const live = (orders.data ?? []).filter((o) => ACTIVE.includes(o.status));
  const initials = (user?.name ?? 'RB')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const byBrand = (b: string) => (home.data?.outlets ?? []).filter((o) => o.outlet.brand === b);

  return (
    <View style={{ flex: 1 }}>
      <Screen
        refreshControl={
          <RefreshControl
            tintColor={c.accent}
            refreshing={home.isRefetching}
            onRefresh={() => {
              void home.refetch();
              void favourites.refetch();
              void orders.refetch();
            }}
          />
        }
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Tap
            onPress={() => router.push('/place')}
            accessibilityLabel={`Your spot: ${placeLabel(campus.data, prefs.homeNodeId)}. Change`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingLeft: 10, paddingRight: 14, borderRadius: 19, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}
          >
            <Icon name="walk" size={17} color={c.accentText} strokeWidth={2} />
            <T variant="smallStrong">{prefs.homeNodeId ? `You're at ${placeLabel(campus.data, prefs.homeNodeId)}` : 'Where are you?'}</T>
            <T variant="small" tone="textMuted">
              · {campus.data?.venue.name ?? 'VIT Chennai'}
            </T>
          </Tap>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton name="search" label="Search" onPress={() => router.navigate({ pathname: '/food', params: { search: '1' } })} />
            <Tap
              onPress={() => router.push('/profile')}
              accessibilityLabel="Profile and settings"
              style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: c.accent, backgroundColor: c.powder, alignItems: 'center', justifyContent: 'center' }}
            >
              <T variant="label" color={c.onPowder} style={{ fontSize: 12, letterSpacing: 0.5 }}>
                {initials}
              </T>
            </Tap>
          </View>
        </View>

        <Animated.View entering={enter(0)} style={{ gap: 6 }}>
          <T variant="label">{greeting()}</T>
          <T variant="display" style={{ fontSize: 40, lineHeight: 42 }}>
            {live[0]?.eta ? `Eat at ${clock(live[0].eta.readyAt)}.` : 'Order now.'}
            {'\n'}
            <T variant="display" tone="accentText" style={{ fontSize: 40, lineHeight: 42 }}>
              Skip the queue.
            </T>
          </T>
        </Animated.View>

        {live.map((o, i) => (
          <Animated.View key={o.id} entering={enter(i + 1)}>
            <LiveOrderCard order={o} />
          </Animated.View>
        ))}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {CATEGORIES.map((cat) => (
            <Tap
              key={cat.label}
              onPress={cat.go}
              accessibilityRole="button"
              accessibilityLabel={cat.label}
              style={{
                flex: 1,
                alignItems: 'center',
                gap: 7,
                paddingTop: 12,
                paddingBottom: 10,
                borderRadius: 18,
                backgroundColor: c.surface,
                borderWidth: 1,
                borderColor: c.line,
              }}
            >
              <TabIcon name={cat.icon} size={30} active />
              <T variant="caption" style={{ fontSize: 11 }} numberOfLines={1}>
                {cat.label}
              </T>
            </Tap>
          ))}
        </View>

        {favDishes.length ? (
          <View style={{ gap: 12 }}>
            <SectionTitle title="Your favourites" hint={`${favDishes.length} saved`} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }} style={{ marginHorizontal: -20 }}>
              {favDishes.map((r) => (
                <ReadyNowCard key={r.item.id} item={r.item} stock={r.stock} caption={r.outletName} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {home.data?.readyNow.length ? (
          <View style={{ gap: 12 }}>
            <SectionTitle brand="insta" hint="0 min prep · grab and go" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }} style={{ marginHorizontal: -20 }}>
              {home.data.readyNow.map((r) => (
                <ReadyNowCard key={r.item.id} item={r.item} stock={r.stock} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {byBrand('mega').length ? (
          <View style={{ gap: 12 }}>
            <SectionTitle brand="mega" hint={prefs.homeNodeId ? `From ${placeLabel(campus.data, prefs.homeNodeId)}` : 'Meals'} />
            {byBrand('mega').map((o) => (
              <OutletCard key={o.outlet.id} data={o} />
            ))}
          </View>
        ) : null}

        {byBrand('small').length ? (
          <View style={{ gap: 12 }}>
            <SectionTitle brand="small" hint="Snacks and chai" />
            {byBrand('small').map((o) => (
              <OutletCard key={o.outlet.id} data={o} />
            ))}
          </View>
        ) : null}

        {/* Brands added by the campus admin after launch get their own section. */}
        {[...new Set((home.data?.outlets ?? []).map((o) => o.outlet.brand))]
          .filter((b) => !BUILT_IN.includes(b))
          .map((b) => (
            <View key={b} style={{ gap: 12 }}>
              <SectionTitle brand={b} />
              {byBrand(b).map((o) => (
                <OutletCard key={o.outlet.id} data={o} />
              ))}
            </View>
          ))}

        {home.isLoading ? <Skeleton /> : null}
        {home.isError ? (
          <T variant="small" tone="danger">
            Can't reach the kitchen right now. Pull to retry.
          </T>
        ) : null}
        <Credit />
</Screen>
      <CartPill />
    </View>
  );
}

const BUILT_IN = ['mega', 'small', 'insta', 'mart', 'prints'];

function Skeleton() {
  const { c } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ height: 156, borderRadius: 24, backgroundColor: c.surface, opacity: 0.6 }} />
      ))}
    </View>
  );
}
