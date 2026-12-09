import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db, type Queryable } from '../../infra/db.js';

export interface AuditEntry {
  outletId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  summary: string;
  data?: Record<string, unknown>;
}

/** Append-only record of who changed what: publishes, rollbacks, admin actions. */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(q: Queryable, user: AuthUser, e: AuditEntry): Promise<void> {
    await q.query(
      `insert into audit_log (venue_id, outlet_id, actor_id, action, entity, entity_id, summary, data) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [user.venueId, e.outletId ?? null, user.id, e.action, e.entity, e.entityId ?? null, e.summary, JSON.stringify(e.data ?? {})],
    );
  }

  async list(venueId: string, outletId: string | null, limit = 50) {
    const rows = await this.db.query<{
      id: string;
      action: string;
      entity: string;
      entity_id: string | null;
      summary: string;
      at: Date;
      actor: string | null;
      actor_role: string | null;
      outlet: string | null;
    }>(
      `select a.id, a.action, a.entity, a.entity_id, a.summary, a.at, u.name as actor, u.role as actor_role, o.name as outlet
         from audit_log a left join users u on u.id = a.actor_id left join outlets o on o.id = a.outlet_id
        where a.venue_id = $1 and ($2::uuid is null or a.outlet_id = $2)
        order by a.at desc limit $3`,
      [venueId, outletId, Math.min(limit, 200)],
    );
    return rows.map((r) => ({
      id: String(r.id),
      action: r.action,
      summary: r.summary,
      at: r.at.toISOString(),
      actor: r.actor ?? 'Someone',
      actorRole: r.actor_role === 'merchant' ? 'Staff' : r.actor_role === 'admin' ? 'Admin' : null,
      outlet: r.outlet,
    }));
  }
}
