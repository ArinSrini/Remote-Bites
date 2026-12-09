import { Controller, Get, Inject } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { REDIS } from '../../infra/infra.module.js';
import { Public } from '../auth/auth.guard.js';
import { PaymentsService } from '../payments/payments.service.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  async health() {
    const [db, redis] = await Promise.all([
      this.db.one('select 1 as ok').then(() => 'up').catch(() => 'down'),
      this.redis.ping().then(() => 'up').catch(() => 'down'),
    ]);
    return { status: db === 'up' && redis === 'up' ? 'ok' : 'degraded', db, redis, role: this.config.RB_ROLE, payments: this.payments.provider };
  }
}
