import type { Eta, SlotSnapshot, StockSnapshot } from './domain.js';
import type { Order } from './order.js';

/**
 * Events pushed over the realtime socket. Clients join rooms:
 *   outlet:<id>   menu screens and the merchant board (stock, slots, new orders)
 *   order:<id>    the diner watching one order
 *   user:<id>     the diner's own notifications (waitlist, refunds)
 */
export type RealtimeEvent =
  | { type: 'stock.changed'; outletId: string; stock: StockSnapshot }
  | { type: 'slot.changed'; outletId: string; slot: SlotSnapshot }
  | { type: 'order.updated'; order: Order }
  | { type: 'order.eta'; orderId: string; eta: Eta }
  | { type: 'waitlist.freed'; userId: string; itemId: string; itemName: string; outletId: string }
  | { type: 'payment.refunded'; userId: string; orderId: string; reason: string }
  | { type: 'menu.published'; outletId: string; version: number };

export const SOCKET_EVENT = 'rb' as const;

export const room = {
  outlet: (id: string) => `outlet:${id}`,
  order: (id: string) => `order:${id}`,
  user: (id: string) => `user:${id}`,
};
