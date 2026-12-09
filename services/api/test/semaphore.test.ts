/**
 * The stock semaphore under real concurrency, against a real Redis.
 * Run with a local Redis on :6379 (docker compose up -d redis). Uses DB 15.
 */
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RealtimeEvent } from '@remote-bites/contracts';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/infra/db.js';
import type { EventBus } from '../src/infra/events.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';

const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15';
const OUTLET = randomUUID();

let redis: Redis;
let inv: InventoryService;
const published: RealtimeEvent[] = [];

const fakeDb = {
  query: async (sql: string, params?: unknown[]) => {
    if (sql.includes('from menu_items where id = any')) {
      return ((params?.[0] as string[]) ?? []).map((id) => ({ id, outlet_id: OUTLET }));
    }
    return [];
  },
  one: async (sql: string) =>
    sql.includes('from menu_items where id') ? { outlet_id: OUTLET, price_paise: 3000, name: 'Punjabi Samosa' } : null,
} as unknown as Db;

const fakeBus = { publish: async (e: RealtimeEvent) => void published.push(e) } as unknown as EventBus;

async function stock(itemId: string, total: number) {
  await redis.hset(`stk:${itemId}`, 'total', total, 'sold', 0, 'held', 0);
}

const hold = (itemId: string, userId: string = randomUUID(), qty = 1) =>
  inv.acquire({ userId, itemId, outletId: OUTLET, qty, optionIds: [], unitPricePaise: 3000, stockless: false });

beforeAll(async () => {
  redis = new Redis(REDIS_URL);
  inv = new InventoryService(redis, fakeDb, fakeBus, loadConfig({}));
});

beforeEach(async () => {
  await redis.flushdb();
  published.length = 0;
});

afterAll(async () => {
  await redis.flushdb();
  redis.disconnect();
});

describe('stock semaphore', () => {
  it('500 diners racing for 10 samosas: exactly 10 holds, never oversold', async () => {
    const item = randomUUID();
    await stock(item, 10);

    const results = await Promise.all(Array.from({ length: 500 }, () => hold(item)));
    const won = results.filter((r) => r.ok);

    expect(won).toHaveLength(10);
    expect(results.filter((r) => !r.ok && r.reason === 'sold_out')).toHaveLength(490);
    expect(await inv.snapshot(item)).toMatchObject({ total: 10, held: 10, sold: 0, free: 0 });
  });

  it('removing from the cart frees the unit for the 11th person', async () => {
    const item = randomUUID();
    await stock(item, 10);
    const holds = await Promise.all(Array.from({ length: 10 }, () => hold(item)));
    expect((await hold(item)).ok).toBe(false);

    const first = holds[0]!;
    if (!first.ok) throw new Error('expected a hold');
    await inv.release(first.holdId);

    expect((await inv.snapshot(item)).free).toBe(1);
    expect((await hold(item)).ok).toBe(true);
  });

  it('expired holds go back to the pool when reaped', async () => {
    const item = randomUUID();
    await stock(item, 3);
    const now = Date.now();
    await Promise.all([hold(item), hold(item), hold(item)]);
    expect((await inv.snapshot(item)).free).toBe(0);

    const reaped = await inv.reap(now + 9 * 60 * 1000);
    expect(reaped).toBe(3);
    expect(await inv.snapshot(item)).toMatchObject({ held: 0, free: 3 });
  });

  it('payment converts hold to sale exactly once, even if the webhook is replayed', async () => {
    const item = randomUUID();
    const user = randomUUID();
    await stock(item, 10);
    const h = await hold(item, user, 2);
    if (!h.ok) throw new Error('expected a hold');

    expect(await inv.freeze([h.holdId], Date.now() + 300_000)).toEqual({ ok: true });
    const args = { holdId: h.holdId, itemId: item, qty: 2, stockless: false, userId: user };
    expect(await inv.commit(args)).toBe('committed');
    expect(await inv.commit(args)).toBe('duplicate');
    expect(await inv.commit(args)).toBe('duplicate');

    expect(await inv.snapshot(item)).toMatchObject({ total: 10, sold: 2, held: 0, free: 8 });
    expect(await inv.holdsFor(user)).toHaveLength(0);
  });

  it('late payment: re-acquires if stock is still free, reports sold_out if not', async () => {
    const item = randomUUID();
    await stock(item, 1);
    const a = await hold(item);
    if (!a.ok) throw new Error('expected a hold');
    await inv.reap(Date.now() + 9 * 60 * 1000);

    // Nobody took it meanwhile: payment still lands.
    expect(await inv.commit({ holdId: a.holdId, itemId: item, qty: 1, stockless: false, userId: 'u' })).toBe('reacquired');
    expect((await inv.snapshot(item)).sold).toBe(1);

    // Second scenario: the last unit went to someone else first.
    const item2 = randomUUID();
    await stock(item2, 1);
    const b = await hold(item2);
    if (!b.ok) throw new Error('expected a hold');
    await inv.reap(Date.now() + 9 * 60 * 1000);
    expect((await hold(item2)).ok).toBe(true);
    expect(await inv.commit({ holdId: b.holdId, itemId: item2, qty: 1, stockless: false, userId: 'u' })).toBe('sold_out');
    expect((await inv.snapshot(item2)).sold).toBe(0);
  });

  it('a frozen (paying) hold is not released by the diner, and freeze is all-or-nothing', async () => {
    const item = randomUUID();
    await stock(item, 5);
    const a = await hold(item);
    if (!a.ok) throw new Error('expected a hold');
    await inv.freeze([a.holdId], Date.now() + 300_000);
    expect((await inv.release(a.holdId)).released).toBe(0);

    expect(await inv.freeze([a.holdId, 'missing-hold'], Date.now() + 300_000)).toEqual({ ok: false, missing: 'missing-hold' });
  });

  it('full lunch rush: 300 buyers hold, pay or abandon concurrently; books always balance', async () => {
    const item = randomUUID();
    await stock(item, 25);
    await Promise.all(
      Array.from({ length: 300 }, async (_, i) => {
        const user = `u${i}`;
        const h = await hold(item, user);
        if (!h.ok) return;
        if (i % 3 === 0) return inv.release(h.holdId);
        await inv.freeze([h.holdId], Date.now() + 300_000);
        return inv.commit({ holdId: h.holdId, itemId: item, qty: 1, stockless: false, userId: user });
      }),
    );
    const s = await inv.snapshot(item);
    expect(s.sold + s.held + s.free).toBe(25);
    expect(s.sold).toBeLessThanOrEqual(25);
    expect(s.held).toBe(0);
  });

  it('cart holds renew while active but never past the 20-minute cap', async () => {
    const item = randomUUID();
    await stock(item, 5);
    const t0 = Date.now();
    const h = await inv.acquire({ userId: 'u', itemId: item, outletId: OUTLET, qty: 1, optionIds: [], unitPricePaise: 1, stockless: false }, t0);
    if (!h.ok) throw new Error('expected a hold');

    const renewed = await inv.touch([h.holdId], t0 + 5 * 60_000);
    expect(renewed).toBe(t0 + 13 * 60_000);
    const capped = await inv.touch([h.holdId], t0 + 18 * 60_000);
    expect(capped).toBe(t0 + 20 * 60_000);
  });
});

describe('kitchen slot capacity', () => {
  it('100 concurrent checkouts into a 40-item slot: exactly 40 fit', async () => {
    const slot = Date.UTC(2026, 11, 9, 7, 30);
    const results = await Promise.all(Array.from({ length: 100 }, () => inv.acquireSlot(OUTLET, slot, 40, 1)));
    expect(results.filter((r) => r.ok)).toHaveLength(40);
    const [snap] = await inv.slotUsage(OUTLET, [slot], 40);
    expect(snap?.used).toBe(40);
  });
});

describe('waitlist', () => {
  it('the first person waiting gets the freed unit placed in their cart', async () => {
    const item = randomUUID();
    await stock(item, 1);
    const taker = await hold(item, 'taker');
    if (!taker.ok) throw new Error('expected a hold');

    expect(await inv.joinWaitlist(item, 'first')).toBe(1);
    expect(await inv.joinWaitlist(item, 'second')).toBe(2);
    expect(await inv.joinWaitlist(item, 'first')).toBe(1);

    await inv.release(taker.holdId);

    expect(await inv.holdsFor('first')).toHaveLength(1);
    expect(await inv.holdsFor('second')).toHaveLength(0);
    expect(published.some((e) => e.type === 'waitlist.freed' && e.userId === 'first')).toBe(true);
    expect(await inv.snapshot(item)).toMatchObject({ free: 0, held: 1, waitlist: 1 });
  });
});
