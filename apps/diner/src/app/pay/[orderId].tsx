import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@remote-bites/client';
import { haptic, IconButton, T, useTheme } from '@remote-bites/ui';
import { PaymentFrame } from '@/components/payment-frame';
import { useToast } from '@/components/toast';
import { openOrderFresh } from '@/lib/nav';
import { keys } from '@/lib/queries';

/**
 * Hosts the gateway page. The server, not this screen, decides that an order is
 * paid (signed webhook); this screen only listens for the page saying it's done.
 */
export default function PayScreen() {
  const { orderId, url } = useLocalSearchParams<{ orderId: string; url: string }>();
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const insets = useSafeAreaInsets();

  // The API may advertise a localhost URL; a phone reaches it at the same host as the API.
  const src = useMemo(() => {
    try {
      const u = new URL(url);
      return `${api.baseUrl}${u.pathname}${u.search}`;
    } catch {
      return url;
    }
  }, [url, api.baseUrl]);

  const abandon = useCallback(async () => {
    await api.post(`/orders/${orderId}/abandon`).catch(() => undefined);
    await qc.invalidateQueries({ queryKey: keys.cart });
    router.back();
  }, [api, orderId, qc]);

  const onMessage = useCallback(
    (raw: string) => {
      let msg: { source?: string; status?: string; reason?: string };
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg.source !== 'rb-payment') return;
      if (msg.status === 'success') {
        haptic.success();
        void qc.invalidateQueries({ queryKey: keys.orders });
        void qc.invalidateQueries({ queryKey: keys.cart });
        // The cart is spent: open the order straight on top of Home, so Back goes Home.
        openOrderFresh(orderId);
      } else if (msg.status === 'cancelled') {
        void abandon();
      } else if (msg.status === 'failed') {
        haptic.warn();
        toast({ title: 'Payment failed', body: msg.reason, tone: 'danger', icon: 'x' });
      }
    },
    [orderId, qc, abandon, toast],
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8 }}>
        <IconButton name="x" label="Cancel payment" onPress={abandon} />
        <T variant="label">Secure checkout</T>
        <View style={{ width: 40 }} />
      </View>
      <PaymentFrame url={src} onMessage={onMessage} />
    </View>
  );
}
