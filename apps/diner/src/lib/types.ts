import type { Campus } from './campus';
import type { Cart, Eta, MenuItem, Order, Outlet, SlotSnapshot, StockSnapshot } from '@remote-bites/contracts';

/** Response shapes of the API endpoints this app uses. */

export type OutletView = Outlet & { pausedUntil: string | null };

export interface HomeResponse {
  outlets: { outlet: OutletView; eta: Eta | null; walkSeconds: number; highlights: string[]; heroImage: string; heroImageUrl: string | null }[];
  readyNow: { item: MenuItem; stock: StockSnapshot | null }[];
}

export interface OutletResponse {
  outlet: OutletView;
  /** Menu sections in order; items point at them with categoryId. */
  categories: { id: string; name: string; description: string }[];
  items: MenuItem[];
  stock: Record<string, StockSnapshot>;
  slots: SlotSnapshot[];
  eta: Eta;
}

export interface ItemResponse {
  item: MenuItem;
  outlet: OutletView;
  stock: StockSnapshot | null;
  slots: SlotSnapshot[];
}

export interface CartResponse {
  cart: Cart;
  stock?: StockSnapshot | null;
  holdId?: string;
}

export interface CheckoutResponse {
  order: Order;
  payment: { provider: 'mock' | 'razorpay'; providerOrderId: string; checkoutUrl: string; amountPaise: number };
  slot: string;
}

export type VenueResponse = Campus;
