import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { DB, type Db } from '../../infra/db.js';
import { EVENT_STREAM } from '../../infra/events.js';
import { REDIS } from '../../infra/infra.module.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { OrdersService } from '../orders/orders.service.js';

/**
 * Background loops. Each one is safe to run in several worker processes at once:
 * the reaper is a single atomic script, the outbox relay claims rows with
 * FOR UPDATE SKIP LOCKED, and the sweeper locks each order it touches.
 */
@Injectable()
export class WorkersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Workers');
  private timers: NodeJS.Timeout[] = [];
  private busy = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly inventory: InventoryService,
    private readonly orders: OrdersService,
  ) {}

  onApplicationBootstrap(): void {
    this.every('reaper', 1000, () => this.inventory.reap());
    this.every('outbox', 250, () => this.relayOutbox());
    this.every('sweeper', 15_000, () => this.orders.sweep());
    this.log.log('Hold reaper, outbox relay and order sweeper running');
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearInterval(t);
  }

  private every(name: string, ms: number, fn: () => Promise<unknown>): void {
    this.timers.push(
      setInterval(() => {
        if (this.busy.has(name)) return;
        this.busy.add(name);
        fn()
          .catch((err: Error) => this.log.error(`${name}: ${err.message}`))
          .finally(() => this.busy.delete(name));
      }, ms),
    );
  }

  /** Publish committed outbox rows to the event stream, in order, exactly once per row. */
  async relayOutbox(): Promise<number> {
    return this.db.tx(async (q) => {
      const rows = await q.query<{ id: string; payload: unknown }>(
        `select id, payload from outbox where published_at is null order by id limit 200 for update skip locked`,
      );
      if (rows.length === 0) return 0;
      const pipe = this.redis.pipeline();
      for (const r of rows) pipe.xadd(EVENT_STREAM, 'MAXLEN', '~', '20000', '*', 'e', JSON.stringify(r.payload));
      await pipe.exec();
      await q.query('update outbox set published_at = now() where id = any($1::bigint[])', [rows.map((r) => r.id)]);
      return rows.length;
    });
  }
}
