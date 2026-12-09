import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { MenuItem, Order, OrderStatus, RealtimeEvent, SlotSnapshot, StockSnapshot } from '@remote-bites/contracts';
import { useRealtimeEvent, useSession } from '@remote-bites/client';

export interface Board {
  outlet: { id: string; name: string; brand: string; tagline: string; isOpen: boolean; pausedUntil: string | null; slotCapacity: number };
  orders: Order[];
  items: MenuItem[];
  stock: Record<string, StockSnapshot>;
  slots: SlotSnapshot[];
  serverTime: string;
}

export const BOARD = ['board'] as const;

/** The kitchen board, kept live by the outlet's realtime room. */
export function useBoard() {
  const { api } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: BOARD, queryFn: () => api.get<Board>('/merchant/board'), refetchInterval: 30_000 });

  const onEvent = useCallback(
    (e: RealtimeEvent) => {
      if (e.type === 'stock.changed') {
        qc.setQueryData<Board>(BOARD, (b) => (b && b.stock[e.stock.itemId] ? { ...b, stock: { ...b.stock, [e.stock.itemId]: e.stock } } : b));
      } else if (e.type === 'slot.changed') {
        qc.setQueryData<Board>(BOARD, (b) => (b ? { ...b, slots: b.slots.map((s) => (s.slotStart === e.slot.slotStart ? e.slot : s)) } : b));
      } else if (e.type === 'menu.published') {
        void qc.invalidateQueries({ queryKey: BOARD });
      } else if (e.type === 'order.updated') {
        qc.setQueryData<Board>(BOARD, (b) => {
          if (!b) return b;
          const live = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'].includes(e.order.status);
          const others = b.orders.filter((o) => o.id !== e.order.id);
          return { ...b, orders: live ? [...others, e.order].sort((x, y) => (x.placedAt ?? '').localeCompare(y.placedAt ?? '')) : others };
        });
      }
    },
    [qc],
  );
  useRealtimeEvent(onEvent);
  return q;
}

export interface Column {
  key: string;
  title: string;
  statuses: OrderStatus[];
}

export const COLUMNS: Column[] = [
  { key: 'new', title: 'New', statuses: ['PLACED'] },
  { key: 'cooking', title: 'Cooking', statuses: ['ACCEPTED', 'PREPARING'] },
  { key: 'packed', title: 'Packed', statuses: ['PACKED'] },
  { key: 'ready', title: 'Ready · scan', statuses: ['READY'] },
];

/** The one obvious next tap for each ticket state. */
export const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  PLACED: { to: 'ACCEPTED', label: 'Accept' },
  ACCEPTED: { to: 'PREPARING', label: 'Start cooking' },
  PREPARING: { to: 'PACKED', label: 'Mark packed' },
  PACKED: { to: 'READY', label: 'Mark ready' },
};
