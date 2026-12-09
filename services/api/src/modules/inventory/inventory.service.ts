import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { SlotSnapshot, StockSnapshot } from '@remote-bites/contracts';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { EVENTS, type EventBus } from '../../infra/events.js';
import { REDIS } from '../../infra/infra.module.js';
import { LUA, type ScriptName } from './scripts.js';

const HOLDS_EXP = 'holds:exp';
const k = {
  stock: (itemId: string) => `stk:${itemId}`,
  hold: (holdId: string) => `hold:${holdId}`,
  cart: (userId: string) => `cart:${userId}`,
  committed: (holdId: string) => `committed:${holdId}`,
  slot: (outletId: string, slotMs: number) => `slot:${outletId}:${slotMs}`,
  wl: (itemId: string) => `wl:${itemId}`,
  wlSet: (itemId: string) => `wlset:${itemId}`,
};

/** How long a waitlisted diner gets to claim the unit that freed up for them. */
const WAITLIST_CLAIM_MS = 3 * 60 * 1000;

export interface HoldRequest {
  userId: string;
  itemId: string;
  outletId: string;
  qty: number;
  optionIds: string[];
  unitPricePaise: number;
  stockless: boolean;
  /** Override the default hold lifetime (used for waitlist claims). */
  ttlMs?: number;
}

export type AcquireResult =
  | { ok: true; holdId: string; free: number; expiresAt: number }
  | { ok: false; reason: 'sold_out' | 'not_stocked'; free: number };

export interface HoldRecord {
  id: string;
  itemId: string;
  outletId: string;
  userId: string;
  qty: number;
  optionIds: string[];
  unitPricePaise: number;
  state: 'cart' | 'paying';
  createdAt: number;
  expAt: number;
  stockless: boolean;
}

export type CommitOutcome = 'committed' | 'reacquired' | 'duplicate' | 'sold_out';

type ScriptFn = (...args: (string | number)[]) => Promise<unknown>;

/**
 * The stock semaphore.
 *
 * Adding to cart takes a timed hold (free -1). Removing, or letting the hold
 * expire, gives it back (free +1). A verified payment converts the hold into a
 * sale (held -1, sold +1). Every step is one atomic Lua script, and every change
 * is broadcast so every open menu updates live.
 */
@Injectable()
export class InventoryService {
  private readonly log = new Logger('Inventory');
  private readonly scripts: Record<ScriptName, ScriptFn>;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DB) private readonly db: Db,
    @Inject(EVENTS) private readonly events: EventBus,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    const scripts = {} as Record<ScriptName, ScriptFn>;
    for (const [name, def] of Object.entries(LUA) as [ScriptName, (typeof LUA)[ScriptName]][]) {
      const cmd = `rb_${name}`;
      if (!(cmd in redis)) redis.defineCommand(cmd, { numberOfKeys: def.numberOfKeys, lua: def.lua });
      scripts[name] = (...args) => (redis as unknown as Record<string, ScriptFn>)[cmd]!(...args);
    }
    this.scripts = scripts;
  }

  // ── Snapshots ────────────────────────────────────────────────────────────

  async snapshot(itemId: string): Promise<StockSnapshot> {
    const [snap] = await this.snapshots([itemId]);
    return snap!;
  }

  async snapshots(itemIds: string[]): Promise<StockSnapshot[]> {
    if (itemIds.length === 0) return [];
    const pipe = this.redis.pipeline();
    for (const id of itemIds) {
      pipe.hmget(k.stock(id), 'total', 'sold', 'held');
      pipe.llen(k.wl(id));
    }
    const res = (await pipe.exec()) ?? [];
    return itemIds.map((itemId, i) => {
      const [total, sold, held] = ((res[i * 2]?.[1] as (string | null)[]) ?? []).map((v) => Number(v ?? 0));
      const waitlist = Number(res[i * 2 + 1]?.[1] ?? 0);
      const t = total ?? 0;
      const s = sold ?? 0;
      const h = held ?? 0;
      return { itemId, total: t, sold: s, held: h, free: Math.max(0, t - s - h), waitlist };
    });
  }

  private async broadcast(itemIds: string[]): Promise<void> {
    const unique = [...new Set(itemIds)].filter(Boolean);
    if (unique.length === 0) return;
    // Only batch items have a stock count. Cooked-to-order dishes never do, and
    // broadcasting an empty snapshot for one would read as "0 left" on every phone.
    const outlets = await this.db.query<{ id: string; outlet_id: string }>(
      "select id, outlet_id from menu_items where id = any($1::uuid[]) and stock_mode = 'batch'",
      [unique],
    );
    const byId = new Map(outlets.map((o) => [o.id, o.outlet_id]));
    if (byId.size === 0) return;
    const snaps = await this.snapshots([...byId.keys()]);
    await Promise.all(
      snaps.map((stock) => {
        const outletId = byId.get(stock.itemId);
        return outletId ? this.events.publish({ type: 'stock.changed', outletId, stock }) : undefined;
      }),
    );
  }

  // ── Holds (the cart) ─────────────────────────────────────────────────────

  async acquire(req: HoldRequest, nowMs = Date.now()): Promise<AcquireResult> {
    const holdId = randomUUID();
    const expiresAt = nowMs + (req.ttlMs ?? this.config.HOLD_SECONDS * 1000);
    const [code, free] = (await this.scripts.acquire(
      k.stock(req.itemId),
      k.hold(holdId),
      HOLDS_EXP,
      k.cart(req.userId),
      holdId,
      req.qty,
      expiresAt,
      nowMs,
      req.stockless ? '1' : '0',
      req.itemId,
      req.outletId,
      req.userId,
      JSON.stringify(req.optionIds),
      req.unitPricePaise,
    )) as [number, number];

    if (code === -2) return { ok: false, reason: 'not_stocked', free: 0 };
    if (code === -1) return { ok: false, reason: 'sold_out', free };
    if (!req.stockless) await this.broadcast([req.itemId]);
    return { ok: true, holdId, free, expiresAt };
  }

  /** Give back qty units (0 = the whole hold). Holds frozen for payment are kept unless forced. */
  async release(holdId: string, qty = 0, force = false): Promise<{ released: number; itemId: string | null }> {
    const [released, itemId] = (await this.scripts.release(k.hold(holdId), HOLDS_EXP, holdId, qty, force ? '1' : '0')) as [
      number,
      string,
    ];
    if (released > 0 && itemId) {
      await this.broadcast([itemId]);
      await this.serveWaitlist(itemId);
    }
    return { released: Math.max(0, released), itemId: itemId || null };
  }

  async holdsFor(userId: string): Promise<HoldRecord[]> {
    const ids = await this.redis.smembers(k.cart(userId));
    if (ids.length === 0) return [];
    const pipe = this.redis.pipeline();
    for (const id of ids) pipe.hgetall(k.hold(id));
    const res = (await pipe.exec()) ?? [];
    const holds: HoldRecord[] = [];
    ids.forEach((id, i) => {
      const h = res[i]?.[1] as Record<string, string> | undefined;
      if (!h || !h.itemId) return;
      holds.push({
        id,
        itemId: h.itemId,
        outletId: h.outletId ?? '',
        userId: h.userId ?? userId,
        qty: Number(h.qty),
        optionIds: JSON.parse(h.optionIds ?? '[]') as string[],
        unitPricePaise: Number(h.unitPrice),
        state: h.state === 'paying' ? 'paying' : 'cart',
        createdAt: Number(h.createdAt),
        expAt: Number(h.expAt),
        stockless: h.stockless === '1',
      });
    });
    return holds.sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Heartbeat from an open cart: renew holds up to the cap. Returns the earliest expiry. */
  async touch(holdIds: string[], nowMs = Date.now()): Promise<number> {
    if (holdIds.length === 0) return 0;
    return Number(
      await this.scripts.touch(
        HOLDS_EXP,
        nowMs,
        this.config.HOLD_SECONDS * 1000,
        this.config.HOLD_CAP_SECONDS * 1000,
        ...holdIds,
      ),
    );
  }

  /** Move every hold into the payment window, all or nothing. */
  async freeze(holdIds: string[], expAtMs: number): Promise<{ ok: true } | { ok: false; missing: string }> {
    const [code, missing] = (await this.scripts.freeze(HOLDS_EXP, expAtMs, ...holdIds)) as [number, string];
    return code === 1 ? { ok: true } : { ok: false, missing };
  }

  /** A diner backed out of paying: frozen holds return to the cart with a fresh timer. */
  async thaw(holdIds: string[], nowMs = Date.now()): Promise<void> {
    if (holdIds.length === 0) return;
    await this.scripts.thaw(HOLDS_EXP, nowMs + this.config.HOLD_SECONDS * 1000, ...holdIds);
  }

  /**
   * Convert a hold into a sale after a verified payment. Idempotent per hold.
   * If the hold expired while the payment was in flight we try to take the
   * stock again; if it is gone the caller refunds.
   */
  async commit(args: { holdId: string; itemId: string; qty: number; stockless: boolean; userId: string }): Promise<CommitOutcome> {
    const code = Number(
      await this.scripts.commit(
        k.hold(args.holdId),
        HOLDS_EXP,
        k.committed(args.holdId),
        args.holdId,
        args.itemId,
        args.qty,
        args.stockless ? '1' : '0',
        args.userId,
      ),
    );
    if (!args.stockless) await this.broadcast([args.itemId]);
    return code === 1 ? 'committed' : code === 2 ? 'reacquired' : code === 3 ? 'duplicate' : 'sold_out';
  }

  async uncommit(itemId: string, qty: number): Promise<void> {
    await this.scripts.uncommit(k.stock(itemId), qty);
    await this.broadcast([itemId]);
    await this.serveWaitlist(itemId);
  }

  /** Release every expired hold. Called by the worker about once a second. */
  async reap(nowMs = Date.now(), limit = 500): Promise<number> {
    const touched = (await this.scripts.reap(HOLDS_EXP, nowMs, limit)) as string[];
    if (touched.length > 0) {
      await this.broadcast(touched);
      for (const itemId of new Set(touched)) await this.serveWaitlist(itemId);
    }
    return touched.length;
  }

  // ── Merchant stock controls ──────────────────────────────────────────────

  /** Open the day: total = daily batch, nothing sold. Recorded in the ledger. */
  async openDay(itemId: string, total: number): Promise<void> {
    await this.redis.hset(k.stock(itemId), 'total', total, 'sold', 0);
    await this.redis.hsetnx(k.stock(itemId), 'held', 0);
    await this.db.query(`insert into inventory_ledger (item_id, kind, qty) values ($1, 'OPEN', $2)`, [itemId, total]);
    await this.broadcast([itemId]);
  }

  async restock(itemId: string, add: number, ref?: string): Promise<StockSnapshot> {
    await this.redis.hincrby(k.stock(itemId), 'total', add);
    await this.db.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'RESTOCK', $2, $3)`, [
      itemId,
      add,
      ref ?? null,
    ]);
    await this.broadcast([itemId]);
    await this.serveWaitlist(itemId);
    return this.snapshot(itemId);
  }

  /** "There are N available right now." Adjusts total around what is sold and held. */
  async setFree(itemId: string, free: number): Promise<StockSnapshot> {
    const before = await this.snapshot(itemId);
    const total = Number(await this.scripts.setFree(k.stock(itemId), free));
    await this.db.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'ADJUST', $2, 'set-free')`, [
      itemId,
      total - before.total,
    ]);
    await this.broadcast([itemId]);
    await this.serveWaitlist(itemId);
    return this.snapshot(itemId);
  }

  /** Rebuild a counter from the Postgres ledger, e.g. after Redis lost its data. */
  async rebuildFromLedger(itemId: string): Promise<StockSnapshot> {
    const row = await this.db.one<{ total: string | null; sold: string | null }>(
      `with open as (
         select coalesce(max(id), 0) as id from inventory_ledger where item_id = $1 and kind = 'OPEN'
       )
       select
         sum(qty) filter (where kind in ('OPEN','RESTOCK','ADJUST')) as total,
         sum(case when kind = 'SALE' then qty when kind = 'UNSALE' then -qty else 0 end) as sold
       from inventory_ledger, open
       where item_id = $1 and inventory_ledger.id >= open.id`,
      [itemId],
    );
    await this.redis.hset(k.stock(itemId), 'total', Number(row?.total ?? 0), 'sold', Number(row?.sold ?? 0), 'held', 0);
    return this.snapshot(itemId);
  }

  async ensureStocked(itemIds: string[]): Promise<void> {
    if (itemIds.length === 0) return;
    const pipe = this.redis.pipeline();
    for (const id of itemIds) pipe.exists(k.stock(id));
    const res = (await pipe.exec()) ?? [];
    for (const [i, id] of itemIds.entries()) {
      if (Number(res[i]?.[1]) === 0) {
        this.log.warn(`Rebuilding stock counter for ${id} from the ledger`);
        await this.rebuildFromLedger(id);
      }
    }
  }

  // ── Waitlist ─────────────────────────────────────────────────────────────

  async joinWaitlist(itemId: string, userId: string): Promise<number> {
    const added = await this.redis.sadd(k.wlSet(itemId), userId);
    if (added === 1) await this.redis.rpush(k.wl(itemId), userId);
    const position = (await this.redis.lpos(k.wl(itemId), userId)) ?? 0;
    await this.broadcast([itemId]);
    return position + 1;
  }

  async leaveWaitlist(itemId: string, userId: string): Promise<void> {
    await this.redis.srem(k.wlSet(itemId), userId);
    await this.redis.lrem(k.wl(itemId), 0, userId);
    await this.broadcast([itemId]);
  }

  /**
   * Fair first-come waitlist: while units are free and people are waiting,
   * the next person gets a short hold placed straight into their cart and a
   * notification, so the freed samosa goes to whoever asked first.
   */
  async serveWaitlist(itemId: string): Promise<void> {
    for (let guard = 0; guard < 20; guard++) {
      const snap = await this.snapshot(itemId);
      if (snap.free <= 0 || snap.waitlist === 0) return;
      const userId = await this.redis.lpop(k.wl(itemId));
      if (!userId) return;
      await this.redis.srem(k.wlSet(itemId), userId);
      const item = await this.db.one<{ outlet_id: string; price_paise: number; name: string }>(
        'select outlet_id, price_paise, name from menu_items where id = $1',
        [itemId],
      );
      if (!item) return;
      const res = await this.acquire({
        userId,
        itemId,
        outletId: item.outlet_id,
        qty: 1,
        optionIds: [],
        unitPricePaise: item.price_paise,
        stockless: false,
        ttlMs: WAITLIST_CLAIM_MS,
      });
      if (res.ok) {
        await this.events.publish({
          type: 'waitlist.freed',
          userId,
          itemId,
          itemName: item.name,
          outletId: item.outlet_id,
        });
      }
    }
  }

  // ── Kitchen slot capacity (the same semaphore, applied to time) ──────────

  async acquireSlot(outletId: string, slotMs: number, cap: number, units: number): Promise<{ ok: boolean; used: number }> {
    if (units <= 0) return { ok: true, used: 0 };
    const [code, used] = (await this.scripts.acquireSlot(k.slot(outletId, slotMs), cap, units, 6 * 3600)) as [number, number];
    if (code === 1) await this.events.publish({ type: 'slot.changed', outletId, slot: this.slotSnap(outletId, slotMs, cap, used) });
    return { ok: code === 1, used };
  }

  async releaseSlot(outletId: string, slotMs: number, cap: number, units: number): Promise<void> {
    if (units <= 0) return;
    const used = Number(await this.scripts.releaseSlot(k.slot(outletId, slotMs), units));
    await this.events.publish({ type: 'slot.changed', outletId, slot: this.slotSnap(outletId, slotMs, cap, used) });
  }

  async slotUsage(outletId: string, slotsMs: number[], cap: number): Promise<SlotSnapshot[]> {
    const pipe = this.redis.pipeline();
    for (const s of slotsMs) pipe.hget(k.slot(outletId, s), 'used');
    const res = (await pipe.exec()) ?? [];
    return slotsMs.map((s, i) => this.slotSnap(outletId, s, cap, Number(res[i]?.[1] ?? 0)));
  }

  private slotSnap(outletId: string, slotMs: number, capacity: number, used: number): SlotSnapshot {
    return { outletId, slotStart: new Date(slotMs).toISOString(), capacity, used };
  }
}
