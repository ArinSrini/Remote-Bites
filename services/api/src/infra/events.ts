import { EventEmitter } from 'node:events';
import type { Redis } from 'ioredis';
import type { RealtimeEvent } from '@remote-bites/contracts';
import type { Queryable } from './db.js';

export const EVENT_STREAM = 'rb:events';

/**
 * Event backbone.
 *
 * Producers either write to the transactional outbox (anything that changes
 * Postgres: orders, payments) or publish straight to the Redis stream (pure
 * Redis state: stock and slot counters). Realtime processes tail the stream
 * and fan events out to socket rooms.
 *
 * Swapping Redis Streams for Kafka means replacing this one class.
 */
export class EventBus {
  private readonly local = new EventEmitter();
  private tailing = false;

  constructor(
    private readonly redis: Redis,
    private readonly reader: Redis,
  ) {
    this.local.setMaxListeners(100);
  }

  /** Publish immediately. Use for state that lives only in Redis. */
  async publish(event: RealtimeEvent): Promise<void> {
    await this.redis.xadd(EVENT_STREAM, 'MAXLEN', '~', '20000', '*', 'e', JSON.stringify(event));
  }

  /** Publish many in one round trip. */
  async publishMany(events: RealtimeEvent[]): Promise<void> {
    if (!events.length) return;
    const pipe = this.redis.pipeline();
    for (const e of events) pipe.xadd(EVENT_STREAM, 'MAXLEN', '~', '20000', '*', 'e', JSON.stringify(e));
    await pipe.exec();
  }

  /** Stage an event inside a Postgres transaction; the outbox relay publishes it after commit. */
  async stage(q: Queryable, event: RealtimeEvent): Promise<void> {
    await q.query('insert into outbox (topic, payload) values ($1, $2)', [event.type, JSON.stringify(event)]);
  }

  on(listener: (event: RealtimeEvent) => void): () => void {
    this.local.on('event', listener);
    return () => this.local.off('event', listener);
  }

  /** Tail the stream from "now" and re-emit locally. Every realtime process tails independently. */
  startTailing(): void {
    if (this.tailing) return;
    this.tailing = true;
    void this.loop();
  }

  stop(): void {
    this.tailing = false;
  }

  private async loop(): Promise<void> {
    let lastId = '$';
    while (this.tailing) {
      try {
        const res = (await this.reader.xread('COUNT', 200, 'BLOCK', 2000, 'STREAMS', EVENT_STREAM, lastId)) as
          | [string, [string, string[]][]][]
          | null;
        if (!res) continue;
        for (const [, entries] of res) {
          for (const [id, fields] of entries) {
            lastId = id;
            const raw = fields[1];
            if (!raw) continue;
            try {
              this.local.emit('event', JSON.parse(raw) as RealtimeEvent);
            } catch {
              // A malformed entry must never stop the tail.
            }
          }
        }
      } catch (err) {
        if (!this.tailing) return;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }
}

export const EVENTS = Symbol('EVENTS');
