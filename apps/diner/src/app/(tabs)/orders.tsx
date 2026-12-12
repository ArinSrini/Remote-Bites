import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, enter, Screen, T, useTheme, Credit } from '@remote-bites/ui';
import { Empty } from '@/components/bits';
import { LiveOrderCard, OrderRow } from '@/components/cards';
import { ACTIVE, useOrders } from '@/lib/queries';

export default function Orders() {
  const { c } = useTheme();
  const orders = useOrders();
  // Coming back to this tab always shows the latest, even if a push was missed.
  useFocusEffect(
    useCallback(() => {
      void orders.refetch();
    }, [orders.refetch]),
  );
  const all = (orders.data ?? []).filter((o) => o.status !== 'PENDING_PAYMENT');
  const live = all.filter((o) => ACTIVE.includes(o.status));
  const past = all.filter((o) => !ACTIVE.includes(o.status));

  return (
    <Screen refreshControl={<RefreshControl tintColor={c.accent} refreshing={orders.isRefetching} onRefresh={() => void orders.refetch()} />}>
      <View style={{ gap: 6 }}>
        <T variant="label">Your orders</T>
        <T variant="display">{live.length ? 'Cooking now' : 'History'}</T>
      </View>
      {live.map((o, i) => (
        <Animated.View key={o.id} entering={enter(i)}>
          <LiveOrderCard order={o} />
        </Animated.View>
      ))}
      {past.length ? (
        <View style={{ gap: 10 }}>
          {live.length ? <T variant="label">Earlier</T> : null}
          {past.map((o, i) => (
            <Animated.View key={o.id} entering={enter(i + live.length)}>
              <OrderRow order={o} />
            </Animated.View>
          ))}
        </View>
      ) : null}
      {orders.data && all.length === 0 ? (
        <Empty icon="receipt" title="No orders yet" body="Your first order takes about a minute. The queue takes about forty." action={<Button label="Find food" kind="secondary" onPress={() => router.navigate('/food')} />} />
      ) : null}
      <Credit />
</Screen>
  );
}
