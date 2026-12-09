import type { Eta } from './domain.js';

/**
 * Order lifecycle.
 *
 *   PENDING_PAYMENT ─► PLACED ─► ACCEPTED ─► PREPARING ─► PACKED ─► READY ─► COLLECTED
 *         │              │          │            │                     │
 *         ▼              ▼          ▼            ▼                     ▼
 *     EXPIRED*       REJECTED   CANCELLED    CANCELLED           NOT_COLLECTED
 *                        │
 *                        ▼
 *                    REFUNDED
 *
 *   * a late payment can revive an EXPIRED order if its stock is still free.
 */
export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'PACKED',
  'READY',
  'COLLECTED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'NOT_COLLECTED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type Actor = 'diner' | 'merchant' | 'system';

interface TransitionRule {
  to: OrderStatus;
  by: readonly Actor[];
}

const RULES: Record<OrderStatus, readonly TransitionRule[]> = {
  PENDING_PAYMENT: [
    { to: 'PLACED', by: ['system'] },
    { to: 'EXPIRED', by: ['system'] },
    { to: 'CANCELLED', by: ['diner', 'system'] },
  ],
  PLACED: [
    { to: 'ACCEPTED', by: ['merchant', 'system'] },
    { to: 'REJECTED', by: ['merchant'] },
    { to: 'CANCELLED', by: ['diner'] },
  ],
  ACCEPTED: [
    { to: 'PREPARING', by: ['merchant', 'system'] },
    { to: 'CANCELLED', by: ['merchant'] },
  ],
  PREPARING: [
    { to: 'PACKED', by: ['merchant'] },
    { to: 'READY', by: ['merchant'] },
    { to: 'CANCELLED', by: ['merchant'] },
  ],
  PACKED: [{ to: 'READY', by: ['merchant'] }],
  READY: [
    { to: 'COLLECTED', by: ['merchant'] },
    { to: 'NOT_COLLECTED', by: ['system', 'merchant'] },
  ],
  REJECTED: [{ to: 'REFUNDED', by: ['system'] }],
  CANCELLED: [{ to: 'REFUNDED', by: ['system'] }],
  COLLECTED: [],
  // A payment that lands after the window closed is honoured if the stock is still free.
  EXPIRED: [{ to: 'PLACED', by: ['system'] }],
  NOT_COLLECTED: [],
  REFUNDED: [],
};

export function allowedTransitions(from: OrderStatus, actor: Actor): OrderStatus[] {
  return RULES[from].filter((r) => r.by.includes(actor)).map((r) => r.to);
}

export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  return RULES[from].some((r) => r.to === to && r.by.includes(actor));
}

export function isTerminal(status: OrderStatus): boolean {
  return RULES[status].length === 0;
}

/** The five steps shown on the orbit tracker, and where a status sits on it. */
export const ORBIT_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'] as const;
export type OrbitStep = (typeof ORBIT_STEPS)[number];

export function orbitIndex(status: OrderStatus): number {
  if (status === 'COLLECTED') return ORBIT_STEPS.length;
  const i = (ORBIT_STEPS as readonly string[]).indexOf(status);
  return i;
}

export const STATUS_COPY: Record<OrderStatus, { title: string; short: string }> = {
  PENDING_PAYMENT: { title: 'Waiting for payment', short: 'Paying' },
  PLACED: { title: 'Sent to the kitchen', short: 'Placed' },
  ACCEPTED: { title: 'Kitchen accepted it', short: 'Accepted' },
  PREPARING: { title: 'Being prepared', short: 'Preparing' },
  PACKED: { title: 'Packed and waiting', short: 'Packed' },
  READY: { title: 'Ready on the counter', short: 'Ready' },
  COLLECTED: { title: 'Collected. Enjoy!', short: 'Collected' },
  REJECTED: { title: 'The kitchen could not take it', short: 'Rejected' },
  CANCELLED: { title: 'Cancelled', short: 'Cancelled' },
  EXPIRED: { title: 'Payment window closed', short: 'Expired' },
  NOT_COLLECTED: { title: 'Not collected in time', short: 'Missed' },
  REFUNDED: { title: 'Refunded', short: 'Refunded' },
};

export interface OrderLine {
  itemId: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  optionsLabel: string;
  imageKey: string;
  imageUrl: string | null;
}

export interface OrderEvent {
  status: OrderStatus;
  at: string;
  actor: Actor;
  note: string | null;
}

export interface Order {
  id: string;
  code: string;
  outletId: string;
  outletName: string;
  outletNodeId: string;
  userId: string;
  dinerName: string;
  dinerRole: string;
  status: OrderStatus;
  lines: OrderLine[];
  totalPaise: number;
  /** Requested pickup slot start, or null for as soon as possible. */
  pickupSlot: string | null;
  placedAt: string | null;
  events: OrderEvent[];
  eta: Eta | null;
  /** 4-digit fallback code, shown only to the diner and checked by the merchant. */
  pickupCode: string | null;
  /** Secret for the rotating QR, given only to the order's diner. */
  passSecret: string | null;
  paymentRef: string | null;
}
