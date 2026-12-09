import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db } from '../../infra/db.js';

/**
 * Which outlet a studio request is about.
 * Staff always work on their own counter. Admins work on any counter in their
 * venue and name it with ?outlet=<id>.
 */
@Injectable()
export class OutletScope {
  constructor(@Inject(DB) private readonly db: Db) {}

  async resolve(user: AuthUser, requested?: string | null): Promise<string> {
    if (user.role === 'merchant') {
      if (!user.outletId) throw new ForbiddenException({ error: 'no_outlet', message: 'This account is not linked to a counter.' });
      if (requested && requested !== user.outletId) throw new ForbiddenException({ error: 'forbidden', message: 'That is another counter.' });
      return user.outletId;
    }
    if (user.role === 'admin') {
      if (!requested) throw new NotFoundException({ error: 'pick_outlet', message: 'Choose a restaurant first.' });
      const ok = await this.db.one('select 1 from outlets where id::text = $1 and venue_id = $2', [requested, user.venueId]);
      if (!ok) throw new NotFoundException({ error: 'unknown_outlet', message: 'That restaurant is not on this campus.' });
      return requested;
    }
    throw new ForbiddenException({ error: 'forbidden', message: 'This account cannot do that.' });
  }
}
