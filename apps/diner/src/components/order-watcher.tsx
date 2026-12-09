import { useQueryClient } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { clock, type Order, orbitIndex, type RealtimeEvent, STATUS_COPY } from '@remote-bites/contracts';
import { usePrefs, useRealtimeEvent } from '@remote-bites/client';
import { liveOrder } from '@/lib/live';
import { cancelLeaveReminder, notifyNow, scheduleLeaveReminder } from '@/lib/notify';
import { ACTIVE, keys, useLiveCache, useOrders } from '@/lib/queries';
import { mins } from '@/lib/campus';
import { useToast } from './toast';

function liveState(o: Order) {
  return {
    code: o.code,
    outlet: o.outletName,
    status: STATUS_COPY[o.status].short,
    step: o.status === 'COLLECTED' ? 5 : Math.max(0, orbitIndex(o.status)),
    readyAt: o.eta ? clock(o.eta.readyAt) : '--',
    leaveAt: o.eta ? clock(o.eta.leaveAt) : '--',
  };
}

/**
 * Invisible conductor: turns realtime events into cache updates, lock-screen
 * Live Activities, "leave now" reminders and in-app banners.
 */
export function OrderWatcher() {
  useLiveCache();
  const toast = useToast();
  const { prefs } = usePrefs();
  const qc = useQueryClient();
  const { data: orders } = useOrders();
  const pathname = usePathname();

  // Re-attach lock-screen views and reminders for orders already in flight at launch.
  useEffect(() => {
    for (const o of orders ?? []) {
      if (!ACTIVE.includes(o.status)) continue;
      void liveOrder.show(o.id, liveState(o));
      if (prefs.leaveReminders && o.eta) void scheduleLeaveReminder(o.id, o.eta.leaveAt, o.outletName, mins(o.eta.walkSeconds));
    }
  }, [orders, prefs.leaveReminders]);

  const onEvent = useCallback(
    (e: RealtimeEvent) => {
      if (e.type === 'order.updated') {
        const o = e.order;
        const cached = qc.getQueryData<Order>(keys.order(o.id));
        const merged = { ...o, eta: o.eta ?? cached?.eta ?? null };
        if (ACTIVE.includes(o.status)) void liveOrder.show(o.id, liveState(merged));
        else {
          void liveOrder.end(o.id, liveState(merged));
          void cancelLeaveReminder(o.id);
        }
        if (o.status === 'READY') {
          toast({ title: 'Ready on the counter', body: `${o.outletName} · ${o.code}. Show your pass.`, icon: 'ticket', tone: 'accent', onPress: () => router.push(`/pass/${o.id}`) });
          void notifyNow('Your food is ready', `${o.outletName} · ${o.code}. Show your pass at the counter.`, o.id);
        } else if (o.status === 'COLLECTED' && !pathname.includes(o.id)) {
          // The order and pass screens celebrate on their own; elsewhere, a quiet note.
          toast({ title: 'Collected. Enjoy!', body: `${o.outletName} · ${o.code}`, icon: 'check', tone: 'accent' });
        } else if (prefs.stepUpdates && (o.status === 'ACCEPTED' || o.status === 'PREPARING')) {
          toast({ title: STATUS_COPY[o.status].title, body: `${o.outletName} · ${o.code}`, icon: 'flame' });
        }
      }
      if (e.type === 'order.eta') {
        const o = qc.getQueryData<Order>(keys.order(e.orderId)) ?? (qc.getQueryData<Order[]>(keys.orders) ?? []).find((x) => x.id === e.orderId);
        if (o && ACTIVE.includes(o.status)) {
          void liveOrder.show(o.id, liveState({ ...o, eta: e.eta }));
          if (prefs.leaveReminders) void scheduleLeaveReminder(o.id, e.eta.leaveAt, o.outletName, mins(e.eta.walkSeconds));
        }
      }
      if (e.type === 'waitlist.freed') {
        toast({ title: `A ${e.itemName} freed up for you`, body: "It's in your cart for 3 minutes.", icon: 'sparkle', tone: 'accent', onPress: () => router.push('/cart') });
        void notifyNow(`A ${e.itemName} freed up`, "We put it in your cart for 3 minutes. Check out to keep it.");
      }
      if (e.type === 'payment.refunded') {
        toast({ title: 'Refunded in full', body: e.reason, icon: 'refresh', tone: 'danger', onPress: () => router.push(`/order/${e.orderId}`) });
      }
    },
    [qc, toast, prefs.leaveReminders, prefs.stepUpdates, pathname],
  );
  useRealtimeEvent(onEvent);
  return null;
}
