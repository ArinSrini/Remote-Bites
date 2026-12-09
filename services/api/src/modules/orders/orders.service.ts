import { randomBytes, randomInt } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  type Actor,
  canTransition,
  type CheckoutBody,
  type Eta,
  type Order,
  type OrderStatus,
  parsePassToken,
  SLOT_MINUTES,
  slotStartOf,
  verifyPassToken,
} from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db, type Queryable } from '../../infra/db.js';
import { EVENTS, type EventBus } from '../../infra/events.js';
import { ITEM_SELECT, OUTLET_SELECT, toOutlet, type ItemRow, type OutletRow } from '../catalog/catalog.service.js';
import { mediaUrl } from '../media/media.service.js';
import { EtaService } from '../eta/eta.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PaymentsService, type PaymentIntent } from '../payments/payments.service.js';

export interface OrderRow {
  id: string;
  code: string;
  venue_id: string;
  outlet_id: string;
  user_id: string;
  status: OrderStatus;
  total_paise: number;
  pickup_slot: Date | null;
  slot_units: number;
  from_node_id: string | null;
  hold_ids: { holdId: string; itemId: string; qty: number; stockless: boolean }[];
  pickup_code: string | null;
  pass_secret: string | null;
  eta: Eta | null;
  pickup_attempts: number;
  placed_at: Date | null;
  prep_started_at: Date | null;
  ready_at: Date | null;
  created_at: Date;
  [key: string]: unknown;
}

export interface NewLine {
  itemId: string | null;
  name: string;
  qty: number;
  unitPricePaise: number;
  optionsLabel: string;
  optionIds: string[];
  imageKey: string;
  imageMediaKey?: string | null;
  stockMode: 'batch' | 'made_to_order';
  prepSeconds: number;
  station: string;
}

const ACTIVE: OrderStatus[] = ['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'];

@Injectable()
export class OrdersService {
  private readonly log = new Logger('Orders');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EVENTS) private readonly events: EventBus,
    @Inject(CONFIG) private readonly config: Config,
    private readonly inventory: InventoryService,
    private readonly payments: PaymentsService,
    private readonly eta: EtaService,
  ) {}

  // ── Reading ──────────────────────────────────────────────────────────────

  async toDto(row: OrderRow, withSecrets: boolean, q: Queryable = this.db): Promise<Order> {
    // Sequential on purpose: q may be a transaction client, which runs one query at a time.
    const lines = await q.query<{
      item_id: string;
      name: string;
      qty: number;
      unit_price_paise: number;
      options_label: string;
      image_key: string;
      image_media_key: string | null;
    }>(
      'select item_id, name, qty, unit_price_paise, options_label, image_key, image_media_key from order_lines where order_id = $1 order by name',
      [row.id],
    );
    const events = await q.query<{ status: OrderStatus; at: Date; actor: Actor; note: string | null }>(
      'select status, at, actor, note from order_events where order_id = $1 order by at, id',
      [row.id],
    );
    const extra = await q.one<{ outlet_name: string; outlet_node: string; diner_name: string; diner_role: string; payment_ref: string | null }>(
      `select o.name as outlet_name, o.node_id as outlet_node, u.name as diner_name, u.role as diner_role,
              (select provider_payment_id from payments p where p.order_id = $1 and p.status in ('captured','refunded') limit 1) as payment_ref
         from outlets o, users u where o.id = $2 and u.id = $3`,
      [row.id, row.outlet_id, row.user_id],
    );
    return {
      id: row.id,
      code: row.code,
      outletId: row.outlet_id,
      outletName: extra?.outlet_name ?? '',
      outletNodeId: extra?.outlet_node ?? '',
      userId: row.user_id,
      dinerName: extra?.diner_name ?? '',
      dinerRole: extra?.diner_role ?? '',
      status: row.status,
      lines: lines.map((l) => ({
        itemId: l.item_id,
        name: l.name,
        qty: l.qty,
        unitPricePaise: l.unit_price_paise,
        optionsLabel: l.options_label,
        imageKey: l.image_key,
        imageUrl: mediaUrl(l.image_media_key),
      })),
      totalPaise: row.total_paise,
      pickupSlot: row.pickup_slot?.toISOString() ?? null,
      placedAt: row.placed_at?.toISOString() ?? null,
      events: events.map((e) => ({ status: e.status, at: new Date(e.at).toISOString(), actor: e.actor, note: e.note })),
      eta: row.eta,
      pickupCode: withSecrets ? row.pickup_code : null,
      passSecret: withSecrets ? row.pass_secret : null,
      paymentRef: extra?.payment_ref ?? null,
    };
  }

  private async row(id: string, q: Queryable = this.db, lock = false): Promise<OrderRow> {
    const row = await q.one<OrderRow>(`select * from orders where id = $1${lock ? ' for update' : ''}`, [id]);
    if (!row) throw new NotFoundException({ error: 'unknown_order', message: 'That order does not exist.' });
    return row;
  }

  async getForUser(id: string, user: AuthUser): Promise<Order> {
    const row = await this.row(id);
    const isOwner = row.user_id === user.id;
    const isKitchen = user.role === 'merchant' && user.outletId === row.outlet_id;
    if (!isOwner && !isKitchen && user.role !== 'admin') throw new ForbiddenException();
    return this.toDto(row, isOwner);
  }

  async listForUser(userId: string): Promise<Order[]> {
    const rows = await this.db.query<OrderRow>(
      `select * from orders where user_id = $1 and status <> 'EXPIRED' order by created_at desc limit 50`,
      [userId],
    );
    return Promise.all(rows.map((r) => this.toDto(r, true)));
  }

  async activeForOutlet(outletId: string): Promise<Order[]> {
    const rows = await this.db.query<OrderRow>(
      `select * from orders where outlet_id = $1 and status in ('PLACED','ACCEPTED','PREPARING','PACKED','READY')
        order by coalesce(placed_at, created_at)`,
      [outletId],
    );
    return Promise.all(rows.map((r) => this.toDto(r, false)));
  }

  // ── Checkout ─────────────────────────────────────────────────────────────

  /** Turn the diner's holds into an order awaiting payment. */
  async checkout(user: AuthUser, body: CheckoutBody): Promise<{ order: Order; payment: PaymentIntent; slot: string }> {
    await this.abandonPending(user.id);
    const holds = await this.inventory.holdsFor(user.id);
    if (holds.length === 0) throw new ConflictException({ error: 'cart_empty', message: 'Your cart is empty, or your holds expired.' });

    const outletId = holds[0]!.outletId;
    const outlet = await this.db.one<OutletRow>(`${OUTLET_SELECT} where o.id = $1`, [outletId]);
    if (!outlet || !toOutlet(outlet).isOpen) {
      throw new ConflictException({ error: 'outlet_closed', message: `${outlet?.name ?? 'This counter'} just stopped taking orders.` });
    }
    const items = await this.db.query<ItemRow>(`${ITEM_SELECT} where m.id = any($1::uuid[])`, [holds.map((h) => h.itemId)]);
    const byId = new Map(items.map((i) => [i.id, i]));

    const lines: NewLine[] = holds.map((h) => {
      const it = byId.get(h.itemId)!;
      const optionsLabel = it.options
        .flatMap((g) => g.choices)
        .filter((c) => h.optionIds.includes(c.id))
        .map((c) => c.label)
        .join(', ');
      return {
        itemId: it.id,
        name: it.name,
        qty: h.qty,
        unitPricePaise: h.unitPricePaise,
        optionsLabel,
        optionIds: h.optionIds,
        imageKey: it.image_key,
        imageMediaKey: it.media_key ?? null,
        stockMode: it.stock_mode,
        prepSeconds: it.prep_seconds,
        station: it.station,
      };
    });

    const holdRefs = holds.map((h) => ({ holdId: h.id, itemId: h.itemId, qty: h.qty, stockless: h.stockless }));
    const freeze = await this.inventory.freeze(
      holds.map((h) => h.id),
      Date.now() + this.config.PAYMENT_WINDOW_SECONDS * 1000,
    );
    if (!freeze.ok) {
      throw new ConflictException({ error: 'hold_expired', message: 'Something in your cart expired. Add it again to continue.' });
    }
    return this.createPending(user, outlet, lines, holdRefs, body);
  }

  /** Shared by the cart checkout and print jobs. Takes kitchen capacity, opens a payment. */
  async createPending(
    user: AuthUser,
    outlet: OutletRow,
    lines: NewLine[],
    holdRefs: OrderRow['hold_ids'],
    body: CheckoutBody,
  ): Promise<{ order: Order; payment: PaymentIntent; slot: string }> {
    const units = lines.filter((l) => l.prepSeconds > 0).reduce((s, l) => s + l.qty, 0);
    const nowSlot = slotStartOf(new Date()).getTime();
    const slotMs = await this.takeSlot(outlet, units, body.pickupSlot ? new Date(body.pickupSlot).getTime() : null, nowSlot);
    const total = lines.reduce((s, l) => s + l.qty * l.unitPricePaise, 0);

    try {
      return await this.db.tx(async (q) => {
        const seq = await q.one<{ n: string }>(`select nextval('order_code_seq') as n`);
        const code = `RB-${seq!.n}`;
        const order = await q.one<OrderRow>(
          `insert into orders (code, venue_id, outlet_id, user_id, status, total_paise, pickup_slot, slot_units, from_node_id, hold_ids, note)
           values ($1, $2, $3, $4, 'PENDING_PAYMENT', $5, $6, $7, $8, $9, $10) returning *`,
          [
            code,
            user.venueId,
            outlet.id,
            user.id,
            total,
            body.pickupSlot ? new Date(slotMs) : null,
            units,
            body.fromNodeId,
            JSON.stringify(holdRefs),
            body.note ?? null,
          ],
        );
        for (const l of lines) {
          await q.query(
            `insert into order_lines (order_id, item_id, name, qty, unit_price_paise, options_label, option_ids, image_key, stock_mode, prep_seconds, station, image_media_key)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [order!.id, l.itemId, l.name, l.qty, l.unitPricePaise, l.optionsLabel, JSON.stringify(l.optionIds), l.imageKey, l.stockMode, l.prepSeconds, l.station, l.imageMediaKey ?? null],
          );
        }
        await q.query(`insert into order_events (order_id, status, actor) values ($1, 'PENDING_PAYMENT', 'diner')`, [order!.id]);
        const payment = await this.payments.createIntent(q, order!.id, code, total);
        return { order: await this.toDto(order!, true, q), payment, slot: new Date(slotMs).toISOString() };
      });
    } catch (err) {
      await this.inventory.releaseSlot(outlet.id, slotMs, outlet.slot_capacity, units);
      throw err;
    }
  }

  /** Kitchen capacity semaphore: take room in the requested slot, or the next one with space for ASAP orders. */
  private async takeSlot(outlet: OutletRow, units: number, requested: number | null, nowSlot: number): Promise<number> {
    if (requested !== null) {
      const slot = slotStartOf(new Date(requested)).getTime();
      if (slot < nowSlot) throw new ConflictException({ error: 'slot_past', message: 'That pickup time has passed.' });
      const res = await this.inventory.acquireSlot(outlet.id, slot, outlet.slot_capacity, units);
      if (!res.ok) throw new ConflictException({ error: 'slot_full', message: 'That pickup slot just filled up. Pick another time.' });
      return slot;
    }
    for (let i = 0; i < 6; i++) {
      const slot = nowSlot + i * SLOT_MINUTES * 60_000;
      if ((await this.inventory.acquireSlot(outlet.id, slot, outlet.slot_capacity, units)).ok) return slot;
    }
    throw new HttpException(
      { error: 'kitchen_full', message: 'This kitchen is full for the next hour. Try a later pickup or another counter.' },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  /** The diner closed the payment sheet: cancel the unpaid order, keep their cart. */
  async abandonPayment(orderId: string, user: AuthUser): Promise<Order> {
    const o = await this.row(orderId);
    if (o.user_id !== user.id) throw new ForbiddenException();
    await this.expireOrCancel(orderId, 'CANCELLED', 'Payment cancelled', false);
    return this.toDto(await this.row(orderId), true);
  }

  /** A diner starting a new checkout abandons any unpaid one. */
  private async abandonPending(userId: string): Promise<void> {
    const pending = await this.db.query<OrderRow>(`select * from orders where user_id = $1 and status = 'PENDING_PAYMENT'`, [userId]);
    for (const o of pending) await this.expireOrCancel(o.id, 'CANCELLED', 'Replaced by a new checkout', false);
  }

  // ── Payment captured ─────────────────────────────────────────────────────

  /**
   * The one place an order becomes real. Safe to call any number of times for
   * the same payment: webhooks get retried, and the checkout page and the
   * webhook may both report the same capture.
   */
  async onPaymentCaptured(providerOrderId: string, paymentId: string, amountPaise: number, raw: unknown): Promise<Order | null> {
    const pay = await this.db.one<{ id: string; order_id: string; status: string; amount_paise: number; provider: string }>(
      'select id, order_id, status, amount_paise, provider from payments where provider_order_id = $1',
      [providerOrderId],
    );
    if (!pay) {
      this.log.warn(`Capture for unknown payment order ${providerOrderId}`);
      return null;
    }
    if (pay.status !== 'created') return this.toDto(await this.row(pay.order_id), false);
    if (amountPaise !== pay.amount_paise) {
      this.log.error(`Amount mismatch on ${providerOrderId}: expected ${pay.amount_paise}, got ${amountPaise}`);
      return null;
    }

    const order = await this.row(pay.order_id);
    // Only an order still waiting for this payment (or one that just timed out) may consume stock.
    const eligible = order.status === 'PENDING_PAYMENT' || order.status === 'EXPIRED';
    const outcomes: (OrderRow['hold_ids'][number] & { outcome: string })[] = [];
    if (eligible) {
      // Convert every hold into a sale. Idempotent per hold, so a crash and retry is safe.
      for (const h of order.hold_ids) {
        outcomes.push({ ...h, outcome: await this.inventory.commit({ ...h, userId: order.user_id }) });
      }
    }
    const failed = outcomes.filter((o) => o.outcome === 'sold_out');

    const result = await this.db.tx(async (q) => {
      const locked = await q.one<{ status: string }>('select status from payments where id = $1 for update', [pay.id]);
      if (locked?.status !== 'created') return { order: await this.row(pay.order_id, q), refund: false };
      const o = await this.row(pay.order_id, q, true);

      if (!eligible || failed.length > 0 || (o.status !== 'PENDING_PAYMENT' && o.status !== 'EXPIRED')) {
        await q.query(`update payments set status = 'refunded', provider_payment_id = $2, raw = $3, updated_at = now() where id = $1`, [
          pay.id,
          paymentId,
          JSON.stringify(raw),
        ]);
        const reason =
          failed.length > 0 ? 'The last one sold out while your payment was processing.' : 'This order had already closed.';
        if (o.status === 'PENDING_PAYMENT') {
          await this.setStatus(q, o, 'CANCELLED', 'system', reason);
          await this.setStatus(q, { ...o, status: 'CANCELLED' }, 'REFUNDED', 'system', 'Full refund issued');
        }
        await this.events.stage(q, { type: 'payment.refunded', userId: o.user_id, orderId: o.id, reason });
        return { order: await this.row(o.id, q), refund: true, reason };
      }

      const pickupCode = String(randomInt(0, 10_000)).padStart(4, '0');
      const passSecret = randomBytes(32).toString('hex');
      await q.query(`update payments set status = 'captured', provider_payment_id = $2, raw = $3, updated_at = now() where id = $1`, [
        pay.id,
        paymentId,
        JSON.stringify(raw),
      ]);
      await q.query(`update orders set pickup_code = $2, pass_secret = $3, placed_at = now() where id = $1`, [o.id, pickupCode, passSecret]);
      for (const h of outcomes.filter((x) => !x.stockless)) {
        await q.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'SALE', $2, $3)`, [h.itemId, h.qty, o.code]);
      }
      await this.setStatus(q, o, 'PLACED', 'system', o.status === 'EXPIRED' ? 'Payment arrived late; the food was still available' : null);
      return { order: await this.row(o.id, q), refund: false, revived: o.status === 'EXPIRED' };
    });

    if (!result.refund && 'revived' in result && result.revived) {
      // The slot was given back when the order expired; take kitchen room again (best effort).
      const outlet = await this.db.one<OutletRow>('select * from outlets where id = $1', [order.outlet_id]);
      if (outlet) await this.inventory.acquireSlot(outlet.id, slotStartOf(new Date()).getTime(), outlet.slot_capacity, order.slot_units);
    }
    if (result.refund) {
      for (const o of outcomes.filter((x) => (x.outcome === 'committed' || x.outcome === 'reacquired') && !x.stockless)) {
        await this.inventory.uncommit(o.itemId, o.qty);
      }
      const outlet = await this.db.one<OutletRow>('select * from outlets where id = $1', [order.outlet_id]);
      if (outlet) await this.inventory.releaseSlot(outlet.id, this.slotOf(order), outlet.slot_capacity, order.slot_units);
      await this.payments.refund(paymentId, pay.provider, amountPaise).catch(() => undefined);
    } else {
      await this.eta.recomputeOutlet(order.outlet_id);
    }
    return this.toDto(await this.row(order.id), false);
  }

  private slotOf(o: OrderRow): number {
    return (o.pickup_slot ?? slotStartOf(o.created_at)).getTime();
  }

  // ── Transitions ──────────────────────────────────────────────────────────

  /** Write a status change, its event, and the outbox message, inside the caller's transaction. */
  private async setStatus(q: Queryable, o: OrderRow, to: OrderStatus, actor: Actor, note: string | null): Promise<void> {
    const stamp: Partial<Record<OrderStatus, string>> = {
      PREPARING: ', prep_started_at = coalesce(prep_started_at, now())',
      READY: ', ready_at = now()',
      COLLECTED: ', collected_at = now()',
    };
    await q.query(`update orders set status = $2, updated_at = now()${stamp[to] ?? ''} where id = $1`, [o.id, to]);
    await q.query('insert into order_events (order_id, status, actor, note) values ($1, $2, $3, $4)', [o.id, to, actor, note]);
    const fresh = await this.row(o.id, q);
    await this.events.stage(q, { type: 'order.updated', order: await this.toDto(fresh, false, q) });
  }

  async transition(orderId: string, to: OrderStatus, actor: Actor, user: AuthUser | null, note?: string): Promise<Order> {
    let refundInfo: { paymentId: string | null; provider: string; amount: number } | null = null;
    let learned: { expected: number; actual: number } | null = null;

    const updated = await this.db.tx(async (q) => {
      const o = await this.row(orderId, q, true);
      if (user && actor === 'merchant' && user.outletId !== o.outlet_id) throw new ForbiddenException();
      if (user && actor === 'diner' && user.id !== o.user_id) throw new ForbiddenException();

      // The kitchen may jump PLACED -> PREPARING in one tap; record the skipped step.
      const path: OrderStatus[] = [];
      if (actor === 'merchant' && o.status === 'PLACED' && (to === 'PREPARING' || to === 'PACKED' || to === 'READY')) path.push('ACCEPTED');
      if (actor === 'merchant' && (o.status === 'PLACED' || o.status === 'ACCEPTED') && (to === 'PACKED' || to === 'READY')) path.push('PREPARING');
      path.push(to);

      let current = o;
      for (const step of path) {
        if (!canTransition(current.status, step, actor)) {
          throw new ConflictException({
            error: 'bad_transition',
            message: `Can't move an order from ${current.status.toLowerCase()} to ${step.toLowerCase()}.`,
          });
        }
        await this.setStatus(q, current, step, actor, step === to ? (note ?? null) : null);
        current = await this.row(orderId, q);
      }

      if (to === 'REJECTED' || to === 'CANCELLED') {
        const pay = await q.one<{ provider_payment_id: string | null; provider: string; amount_paise: number }>(
          `update payments set status = 'refunded', updated_at = now() where order_id = $1 and status = 'captured'
           returning provider_payment_id, provider, amount_paise`,
          [orderId],
        );
        if (pay) {
          refundInfo = { paymentId: pay.provider_payment_id, provider: pay.provider, amount: pay.amount_paise };
          await this.setStatus(q, current, 'REFUNDED', 'system', 'Full refund issued');
          await this.events.stage(q, {
            type: 'payment.refunded',
            userId: o.user_id,
            orderId,
            reason: to === 'REJECTED' ? 'The kitchen could not take your order.' : 'Your order was cancelled.',
          });
          for (const l of await q.query<{ item_id: string; qty: number }>(
            `select item_id, qty from order_lines where order_id = $1 and stock_mode = 'batch'`,
            [orderId],
          )) {
            await q.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'UNSALE', $2, $3)`, [l.item_id, l.qty, o.code]);
          }
        }
      }

      if ((to === 'PACKED' || to === 'READY') && current.prep_started_at && o.status !== 'PACKED') {
        const lines = await q.query<{ qty: number; prep_seconds: number }>('select qty, prep_seconds from order_lines where order_id = $1', [orderId]);
        const expected = Math.max(...lines.map((l) => l.prep_seconds), 0) * 1000;
        learned = { expected, actual: Date.now() - new Date(current.prep_started_at).getTime() };
      }
      return current;
    });

    if (refundInfo) {
      const r = refundInfo as { paymentId: string | null; provider: string; amount: number };
      const lines = await this.db.query<{ item_id: string; qty: number }>(
        `select item_id, qty from order_lines where order_id = $1 and stock_mode = 'batch'`,
        [orderId],
      );
      for (const l of lines) await this.inventory.uncommit(l.item_id, l.qty);
      await this.payments.refund(r.paymentId, r.provider, r.amount).catch(() => undefined);
    }
    if (['REJECTED', 'CANCELLED', 'COLLECTED', 'NOT_COLLECTED'].includes(to) && updated.slot_units > 0) {
      const outlet = await this.db.one<OutletRow>('select * from outlets where id = $1', [updated.outlet_id]);
      if (outlet && to !== 'COLLECTED' && to !== 'NOT_COLLECTED') {
        await this.inventory.releaseSlot(outlet.id, this.slotOf(updated), outlet.slot_capacity, updated.slot_units);
      }
    }
    if (learned) {
      const l = learned as { expected: number; actual: number };
      if (l.expected > 0) await this.eta.learn(updated.outlet_id, l.expected, l.actual);
    }
    await this.eta.recomputeOutlet(updated.outlet_id);
    return this.toDto(await this.row(orderId), actor === 'diner');
  }

  /** Expire unpaid orders and drop never-collected ones. Run by the worker. */
  async expireOrCancel(orderId: string, to: 'EXPIRED' | 'CANCELLED', note: string, releaseHolds = true): Promise<void> {
    const o = await this.row(orderId);
    if (o.status !== 'PENDING_PAYMENT') return;
    await this.db.tx(async (q) => {
      const locked = await this.row(orderId, q, true);
      if (locked.status !== 'PENDING_PAYMENT') return;
      await this.setStatus(q, locked, to, 'system', note);
    });
    if (releaseHolds) {
      for (const h of o.hold_ids) await this.inventory.release(h.holdId, 0, true);
    } else {
      // The diner backed out or is checking out again: frozen holds go back to the cart.
      await this.inventory.thaw(o.hold_ids.map((h) => h.holdId));
    }
    const outlet = await this.db.one<OutletRow>('select * from outlets where id = $1', [o.outlet_id]);
    if (outlet) await this.inventory.releaseSlot(outlet.id, this.slotOf(o), outlet.slot_capacity, o.slot_units);
  }

  async sweep(): Promise<{ expired: number; missed: number }> {
    const stale = await this.db.query<{ id: string }>(
      `select id from orders where status = 'PENDING_PAYMENT' and created_at < now() - make_interval(secs => $1)`,
      [this.config.PAYMENT_WINDOW_SECONDS + 60],
    );
    for (const s of stale) await this.expireOrCancel(s.id, 'EXPIRED', 'Payment window closed');
    const missed = await this.db.query<{ id: string }>(
      `select id from orders where status = 'READY' and ready_at < now() - make_interval(secs => $1)`,
      [this.config.KEEP_WARM_SECONDS],
    );
    for (const m of missed) await this.transition(m.id, 'NOT_COLLECTED', 'system', null, 'Not collected in time').catch(() => undefined);
    return { expired: stale.length, missed: missed.length };
  }

  // ── Pickup at the counter ────────────────────────────────────────────────

  async verifyPickup(merchant: AuthUser, input: { token: string } | { orderCode: string; pickupCode: string }): Promise<Order> {
    let row: OrderRow;
    if ('token' in input) {
      const parsed = parsePassToken(input.token);
      if (!parsed) throw new ConflictException({ error: 'bad_pass', message: "That isn't a Remote Bites pass." });
      row = await this.row(parsed.orderId).catch(() => {
        throw new ConflictException({ error: 'bad_pass', message: "That pass doesn't match any order." });
      });
      if (row.outlet_id !== merchant.outletId) {
        throw new ConflictException({ error: 'other_outlet', message: 'This order is for another counter.' });
      }
      if (!row.pass_secret || !verifyPassToken(row.pass_secret, input.token)) {
        throw new ConflictException({ error: 'stale_pass', message: 'That code has expired. Ask them to refresh the pass.' });
      }
    } else {
      const code = input.orderCode.toUpperCase().startsWith('RB-') ? input.orderCode.toUpperCase() : `RB-${input.orderCode}`;
      const found = await this.db.one<OrderRow>('select * from orders where code = $1 and outlet_id = $2', [code, merchant.outletId]);
      if (!found) throw new NotFoundException({ error: 'unknown_order', message: `No order ${code} at this counter.` });
      row = found;
      if (row.pickup_attempts >= 5) {
        throw new HttpException({ error: 'locked', message: 'Too many wrong codes. Scan the QR instead.' }, HttpStatus.TOO_MANY_REQUESTS);
      }
      if (row.pickup_code !== input.pickupCode) {
        await this.db.query('update orders set pickup_attempts = pickup_attempts + 1 where id = $1', [row.id]);
        throw new ConflictException({ error: 'bad_code', message: "That code doesn't match this order." });
      }
    }
    if (row.status === 'COLLECTED') throw new ConflictException({ error: 'already_collected', message: 'Already handed over.' });
    if (!['PACKED', 'READY', 'PREPARING', 'ACCEPTED', 'PLACED'].includes(row.status)) {
      throw new ConflictException({ error: 'not_collectable', message: `This order is ${row.status.toLowerCase()}.` });
    }
    if (row.status !== 'READY') await this.transition(row.id, 'READY', 'merchant', merchant);
    return this.transition(row.id, 'COLLECTED', 'merchant', merchant, 'Handed over at the counter');
  }

  isActive(status: OrderStatus): boolean {
    return ACTIVE.includes(status);
  }
}
