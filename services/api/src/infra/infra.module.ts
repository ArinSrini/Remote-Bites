import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { CONFIG, loadConfig, type Config } from '../config.js';
import { DB, Db } from './db.js';
import { EVENTS, EventBus } from './events.js';

export const REDIS = Symbol('REDIS');
export const REDIS_READER = Symbol('REDIS_READER');

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: DB, inject: [CONFIG], useFactory: (c: Config) => new Db(c.DATABASE_URL) },
    { provide: REDIS, inject: [CONFIG], useFactory: (c: Config) => new Redis(c.REDIS_URL, { maxRetriesPerRequest: 3 }) },
    // Blocking XREAD needs its own connection.
    { provide: REDIS_READER, inject: [CONFIG], useFactory: (c: Config) => new Redis(c.REDIS_URL) },
    { provide: EVENTS, inject: [REDIS, REDIS_READER], useFactory: (r: Redis, rr: Redis) => new EventBus(r, rr) },
  ],
  exports: [CONFIG, DB, REDIS, REDIS_READER, EVENTS],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(REDIS_READER) private readonly reader: Redis,
    @Inject(EVENTS) private readonly events: EventBus,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    this.events.stop();
    this.reader.disconnect();
    await this.redis.quit().catch(() => undefined);
    await this.db.close().catch(() => undefined);
  }
}
