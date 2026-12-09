import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { Order, RealtimeEvent, StockSnapshot } from '@remote-bites/contracts';
import { usePrefs, useRealtimeEvent, useSession } from '@remote-bites/client';
import type { Campus } from './campus';
import type { CartResponse, HomeResponse, ItemResponse, OutletResponse } from './types';

const VENUE = process.env.EXPO_PUBLIC_VENUE ?? 'vit-chennai';

export const keys = {
  campus: ['campus'] as const,
  home: (from: string | null) => ['home', from] as const,
  outlet: (id: string, from: string | null) => ['outlet', id, from] as const,
  item: (id: string) => ['item', id] as const,
  cart: ['cart'] as const,
  orders: ['orders'] as const,
  order: (id: string) => ['order', id] as const,
};

export function useCampus() {
  const { api } = useSession();
  return useQuery({ queryKey: keys.campus, queryFn: () => api.get<Campus>(`/venues/${VENUE}`), staleTime: 10 * 60_000 });
}

export function useHome() {
  const { api } = useSession();
  const { prefs } = usePrefs();
  const from = prefs.homeNodeId;
  return useQuery({ queryKey: keys.home(from), queryFn: () => api.get<HomeResponse>(`/home${from ? `?from=${from}` : ''}`), refetchInterval: 60_000 });
}

export function useOutlet(id: string) {
  const { api } = useSession();
  const { prefs } = usePrefs();
  const from = prefs.homeNodeId;
  return useQuery({ queryKey: keys.outlet(id, from), queryFn: () => api.get<OutletResponse>(`/outlets/${id}${from ? `?from=${from}` : ''}`), enabled: Boolean(id) });
}

export function useItem(id: string) {
  const { api } = useSession();
  return useQuery({ queryKey: keys.item(id), queryFn: () => api.get<ItemResponse>(`/items/${id}`), enabled: Boolean(id) });
}

export function useCart() {
  const { api, status } = useSession();
  return useQuery({ queryKey: keys.cart, queryFn: () => api.get<CartResponse>('/cart'), enabled: status === 'signedIn', refetchInterval: 30_000 });
}

export function useOrders() {
  const { api } = useSession();
  return useQuery({ queryKey: keys.orders, queryFn: () => api.get<Order[]>('/orders') });
}

export function useOrder(id: string) {
  const { api } = useSession();
  return useQuery({
    queryKey: keys.order(id),
    queryFn: () => api.get<Order>(`/orders/${id}`),
    enabled: Boolean(id),
    // Realtime pushes every change; polling while it's live covers a dropped socket.
    refetchInterval: (q) => (q.state.data && ACTIVE.includes(q.state.data.status) ? 5_000 : false),
  });
}

export const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'];

/**
 * Keeps every cached screen in step with the server: stock dots, order status
 * and ETAs update in place the moment the kitchen or another diner acts.
 */
export function useLiveCache() {
  const qc = useQueryClient();
  const onEvent = useCallback(
    (e: RealtimeEvent) => {
      if (e.type === 'stock.changed') {
        const apply = (s: StockSnapshot) => (s.itemId === e.stock.itemId ? e.stock : s);
        qc.setQueriesData<OutletResponse>({ queryKey: ['outlet', e.outletId] }, (d) =>
          d && d.stock[e.stock.itemId] ? { ...d, stock: { ...d.stock, [e.stock.itemId]: e.stock } } : d,
        );
        // Only items that already show a count get one: a cooked-to-order dish has no stock.
        qc.setQueryData<ItemResponse>(keys.item(e.stock.itemId), (d) => (d && d.stock ? { ...d, stock: e.stock } : d));
        qc.setQueriesData<HomeResponse>({ queryKey: ['home'] }, (d) =>
          d ? { ...d, readyNow: d.readyNow.map((r) => (r.stock ? { ...r, stock: apply(r.stock) } : r)) } : d,
        );
      }
      if (e.type === 'order.updated') {
        qc.setQueryData<Order>(keys.order(e.order.id), (d) => (d ? { ...e.order, pickupCode: d.pickupCode, passSecret: d.passSecret } : d));
        void qc.invalidateQueries({ queryKey: keys.orders });
      }
      if (e.type === 'order.eta') {
        qc.setQueryData<Order>(keys.order(e.orderId), (d) => (d ? { ...d, eta: e.eta } : d));
      }
      if (e.type === 'menu.published') {
        // The kitchen just published a new menu: refetch it wherever it's on screen.
        void qc.invalidateQueries({ queryKey: ['outlet', e.outletId] });
        void qc.invalidateQueries({ queryKey: ['item'] });
        void qc.invalidateQueries({ queryKey: ['home'] });
      }
      if (e.type === 'waitlist.freed' || e.type === 'payment.refunded') {
        void qc.invalidateQueries({ queryKey: keys.cart });
        void qc.invalidateQueries({ queryKey: keys.orders });
      }
    },
    [qc],
  );
  useRealtimeEvent(onEvent);
}
