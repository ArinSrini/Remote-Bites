import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type ClosureBody,
  type HoursBody,
  localTime,
  type OutletSettingsBody,
  type StaffInviteBody,
} from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db, type Queryable } from '../../infra/db.js';
import { CatalogService, toOutlet } from '../catalog/catalog.service.js';
import { MenuService } from './menu.service.js';
import { AuditService } from './audit.service.js';

const SOLD: string[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY', 'COLLECTED', 'NOT_COLLECTED'];

/** Everything about a counter that isn't the menu: details, hours, holidays, staff, numbers. */
@Injectable()
export class OutletService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly catalog: CatalogService,
    private readonly menu: MenuService,
    private readonly audit: AuditService,
  ) {}

  async detail(outletId: string) {
    const row = await this.catalog.outletRow(outletId);
    const [staff, draft, node] = await Promise.all([
      this.staff(outletId),
      this.db.one<{ updated_at: Date }>('select updated_at from menu_drafts where outlet_id = $1', [outletId]),
      this.db.one<{ label: string }>('select label from campus_nodes where id = $1', [row.node_id]),
    ]);
    return {
      outlet: toOutlet(row),
      placeLabel: node?.label ?? row.node_id,
      stations: row.stations,
      hours: row.hours ?? [],
      closures: (row.closures ?? []).filter((c) => c.endsOn >= localTime(new Date(), row.timezone ?? 'Asia/Kolkata').date),
      isOpenSwitch: row.is_open,
      publishedVersion: row.published_version,
      draftUpdatedAt: draft?.updated_at.toISOString() ?? null,
      staff,
    };
  }

  async update(user: AuthUser, outletId: string, body: OutletSettingsBody) {
    const sets: string[] = [];
    const vals: unknown[] = [outletId];
    const put = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if (body.name !== undefined) put('name', body.name);
    if (body.tagline !== undefined) put('tagline', body.tagline);
    if (body.description !== undefined) put('description', body.description);
    if (body.slotCapacity !== undefined) put('slot_capacity', body.slotCapacity);
    if (body.stations !== undefined) {
      if (Object.keys(body.stations).length === 0) throw new BadRequestException({ error: 'no_stations', message: 'Keep at least one station.' });
      put('stations', JSON.stringify(body.stations));
    }
    if (sets.length) {
      await this.db.query(`update outlets set ${sets.join(', ')}, updated_at = now() where id = $1`, vals);
      await this.audit.record(this.db, user, {
        outletId,
        action: 'outlet.update',
        entity: 'outlet',
        entityId: outletId,
        summary: `Updated ${Object.keys(body).join(', ')}`,
      });
    }
    return this.detail(outletId);
  }

  /** The kitchen's master switch, separate from hours: "we're closed today". */
  async setOpen(user: AuthUser, outletId: string, open: boolean) {
    await this.db.query('update outlets set is_open = $2, paused_until = null, updated_at = now() where id = $1', [outletId, open]);
    await this.audit.record(this.db, user, { outletId, action: 'outlet.open', entity: 'outlet', entityId: outletId, summary: open ? 'Opened' : 'Closed' });
    return this.detail(outletId);
  }

  async setHours(user: AuthUser, outletId: string, body: HoursBody) {
    const days = new Map<number, { opens: string; closes: string }[]>();
    for (const h of body.hours) days.set(h.weekday, [...(days.get(h.weekday) ?? []), h]);
    for (const list of days.values()) {
      list.sort((a, b) => a.opens.localeCompare(b.opens));
      for (let i = 1; i < list.length; i++) {
        if (list[i]!.opens < list[i - 1]!.closes) {
          throw new BadRequestException({ error: 'overlap', message: 'Two shifts on the same day overlap.' });
        }
      }
    }
    await this.db.tx(async (q) => {
      await q.query('delete from outlet_hours where outlet_id = $1', [outletId]);
      for (const h of body.hours) {
        await q.query('insert into outlet_hours (outlet_id, weekday, opens, closes) values ($1,$2,$3,$4)', [outletId, h.weekday, h.opens, h.closes]);
      }
      await this.audit.record(q, user, { outletId, action: 'outlet.hours', entity: 'outlet', entityId: outletId, summary: 'Changed opening hours' });
    });
    return this.detail(outletId);
  }

  async addClosure(user: AuthUser, outletId: string, body: ClosureBody) {
    if (body.endsOn < body.startsOn) throw new BadRequestException({ error: 'bad_dates', message: 'The last day must be on or after the first.' });
    await this.db.query('insert into outlet_closures (outlet_id, starts_on, ends_on, reason, created_by) values ($1,$2,$3,$4,$5)', [
      outletId,
      body.startsOn,
      body.endsOn,
      body.reason,
      user.id,
    ]);
    await this.audit.record(this.db, user, {
      outletId,
      action: 'outlet.closure',
      entity: 'outlet',
      entityId: outletId,
      summary: `Closed ${body.startsOn}${body.endsOn !== body.startsOn ? ` to ${body.endsOn}` : ''}${body.reason ? ` · ${body.reason}` : ''}`,
    });
    return this.detail(outletId);
  }

  async removeClosure(user: AuthUser, outletId: string, id: string) {
    const rows = await this.db.query('delete from outlet_closures where id = $1 and outlet_id = $2 returning id', [id, outletId]);
    if (!rows.length) throw new NotFoundException({ error: 'not_found', message: 'That closure was already removed.' });
    await this.audit.record(this.db, user, { outletId, action: 'outlet.closure.remove', entity: 'outlet', entityId: outletId, summary: 'Removed a closure' });
    return this.detail(outletId);
  }

  // ── Staff ─────────────────────────────────────────────────────────────────

  async staff(outletId: string) {
    const rows = await this.db.query<{ id: string; email: string; name: string; created_at: Date; last_seen: Date | null }>(
      `select u.id, u.email, u.name, u.created_at,
              (select max(s.created_at) from sessions s where s.user_id = u.id) as last_seen
         from users u where u.outlet_id = $1 and u.role = 'merchant' and u.disabled_at is null order by u.created_at`,
      [outletId],
    );
    return rows.map((r) => ({ id: r.id, email: r.email, name: r.name, addedAt: r.created_at.toISOString(), lastSignIn: r.last_seen?.toISOString() ?? null }));
  }

  /** Give someone Staff access to this counter. They sign in with an email code. */
  async invite(user: AuthUser, outletId: string, body: StaffInviteBody, q: Queryable = this.db) {
    const outlet = await q.one<{ venue_id: string; name: string }>('select venue_id, name from outlets where id = $1', [outletId]);
    if (!outlet) throw new NotFoundException({ error: 'unknown_outlet', message: 'That restaurant does not exist.' });
    const existing = await q.one<{ id: string; role: string; outlet_id: string | null; disabled_at: Date | null }>(
      'select id, role, outlet_id, disabled_at from users where email = $1',
      [body.email],
    );
    if (existing && existing.role !== 'merchant') {
      throw new ConflictException({
        error: 'email_in_use',
        message: `${body.email} already orders on Remote Bites as a ${existing.role}. Use a separate work email for Staff.`,
      });
    }
    if (existing && !existing.disabled_at && existing.outlet_id && existing.outlet_id !== outletId) {
      throw new ConflictException({ error: 'email_in_use', message: `${body.email} is already Staff at another counter.` });
    }
    const name = body.name || body.email.split('@')[0]!;
    if (existing) {
      await q.query('update users set outlet_id = $2, disabled_at = null, venue_id = $3, name = coalesce(nullif($4, \'\'), name) where id = $1', [
        existing.id,
        outletId,
        outlet.venue_id,
        body.name ?? '',
      ]);
    } else {
      await q.query(`insert into users (venue_id, email, name, role, outlet_id, invited_by) values ($1,$2,$3,'merchant',$4,$5)`, [
        outlet.venue_id,
        body.email,
        name,
        outletId,
        user.id,
      ]);
    }
    await this.audit.record(q, user, { outletId, action: 'staff.add', entity: 'user', entityId: body.email, summary: `Added ${body.email} as Staff` });
    return this.staff(outletId);
  }

  async removeStaff(user: AuthUser, outletId: string, staffId: string) {
    if (staffId === user.id) throw new BadRequestException({ error: 'self', message: 'Ask someone else to remove you.' });
    const row = await this.db.one<{ email: string }>(
      `update users set disabled_at = now() where id = $1 and outlet_id = $2 and role = 'merchant' and disabled_at is null returning email`,
      [staffId, outletId],
    );
    if (!row) throw new NotFoundException({ error: 'not_found', message: 'That person is not Staff here.' });
    // Sign them out everywhere.
    await this.db.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [staffId]);
    await this.audit.record(this.db, user, { outletId, action: 'staff.remove', entity: 'user', entityId: row.email, summary: `Removed ${row.email}` });
    return this.staff(outletId);
  }

  // ── Insights ──────────────────────────────────────────────────────────────

  /** Sales, best sellers, rush hours and how honest our ready-times were. */
  async insights(outletId: string, range: 'today' | '7d') {
    const row = await this.catalog.outletRow(outletId);
    const tz = row.timezone ?? 'Asia/Kolkata';
    if (!/^[A-Za-z_/+-]+$/.test(tz)) throw new Error('Bad time zone');
    const since = range === 'today' ? `date_trunc('day', now() at time zone '${tz}') at time zone '${tz}'` : `now() - interval '7 days'`;

    const totals = await this.db.one<{ orders: string; revenue: string | null; avg: string | null; cancelled: string }>(
      `select count(*) filter (where status = any($2)) as orders,
              sum(total_paise) filter (where status = any($2)) as revenue,
              avg(total_paise) filter (where status = any($2)) as avg,
              count(*) filter (where status in ('REJECTED','CANCELLED','REFUNDED')) as cancelled
         from orders where outlet_id = $1 and placed_at >= ${since}`,
      [outletId, SOLD],
    );
    const best = await this.db.query<{ name: string; qty: string; revenue: string }>(
      `select l.name, sum(l.qty) as qty, sum(l.qty * l.unit_price_paise) as revenue
         from order_lines l join orders o on o.id = l.order_id
        where o.outlet_id = $1 and o.placed_at >= ${since} and o.status = any($2)
        group by l.name order by sum(l.qty) desc limit 5`,
      [outletId, SOLD],
    );
    const hourly = await this.db.query<{ hour: number; orders: string }>(
      `select extract(hour from placed_at at time zone '${tz}')::int as hour, count(*) as orders
         from orders where outlet_id = $1 and placed_at >= ${since} and status = any($2)
        group by 1 order by 1`,
      [outletId, SOLD],
    );
    // Ready on time = ready before the "late" edge of the promise we showed.
    const promise = await this.db.one<{ measured: string; on_time: string; late_p50: number | null; prep_p50: number | null }>(
      `select count(*) as measured,
              count(*) filter (where ready_at <= (eta->>'readyAtLate')::timestamptz) as on_time,
              percentile_cont(0.5) within group (order by extract(epoch from ready_at - (eta->>'readyAt')::timestamptz)) as late_p50,
              percentile_cont(0.5) within group (order by extract(epoch from ready_at - placed_at)) as prep_p50
         from orders where outlet_id = $1 and placed_at >= ${since} and ready_at is not null and eta ? 'readyAt'`,
      [outletId],
    );
    const measured = Number(promise?.measured ?? 0);
    const orders = Number(totals?.orders ?? 0);
    return {
      range,
      orders,
      revenuePaise: Number(totals?.revenue ?? 0),
      averagePaise: Math.round(Number(totals?.avg ?? 0)),
      cancelled: Number(totals?.cancelled ?? 0),
      bestSellers: best.map((b) => ({ name: b.name, qty: Number(b.qty), revenuePaise: Number(b.revenue) })),
      hourly: Array.from({ length: 24 }, (_, h) => Number(hourly.find((x) => x.hour === h)?.orders ?? 0)),
      onTimeRate: measured ? Number(promise!.on_time) / measured : null,
      measured,
      medianLateSeconds: promise?.late_p50 != null ? Math.round(promise.late_p50) : null,
      medianPrepSeconds: promise?.prep_p50 != null ? Math.round(promise.prep_p50) : null,
    };
  }

  /** Lightweight counts for the menu studio header. */
  async summary(outletId: string) {
    const view = await this.menu.view(outletId);
    return { live: view.live, pending: view.changes.length };
  }
}
