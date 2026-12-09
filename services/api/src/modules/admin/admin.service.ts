import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BrandBody,
  BrandInfo,
  CreateOutletBody,
  DomainRuleBody,
  PlaceBody,
  UpdateOutletBody,
} from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db } from '../../infra/db.js';
import { OUTLET_SELECT, type OutletRow, toOutlet } from '../catalog/catalog.service.js';
import { suggestSpots, walkSeconds } from '../eta/engine.js';
import { EtaService } from '../eta/eta.service.js';
import { mediaUrl, MediaService } from '../media/media.service.js';
import { AuditService } from '../studio/audit.service.js';
import { OutletService } from '../studio/outlet.service.js';

/** Map units are 0..1000 across campus; about 0.6 s of walking per unit on the seeded VIT Chennai map. */
const SECONDS_PER_MAP_UNIT = 0.6;
const NON_FOOD_BRANDS = new Set(['mart', 'prints']);

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'place';

/**
 * Campus admin: restaurants, where they are, who runs them, brands and who
 * may sign in. Everything is scoped to the admin's own venue and audited.
 */
@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly eta: EtaService,
    private readonly outlets: OutletService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  // ── Overview ──────────────────────────────────────────────────────────────

  async overview(user: AuthUser) {
    const venue = await this.db.one<{ name: string; city: string; timezone: string }>('select name, city, timezone from venues where id = $1', [
      user.venueId,
    ]);
    const rows = await this.db.query<
      OutletRow & { place: string; staff_count: string; item_count: string; has_draft: boolean; orders_today: string; revenue_today: string | null }
    >(
      `select x.*, n.label as place,
              (select count(*) from users u where u.outlet_id = x.id and u.role = 'merchant' and u.disabled_at is null) as staff_count,
              (select count(*) from menu_items m where m.outlet_id = x.id and m.archived_at is null) as item_count,
              exists (select 1 from menu_drafts d where d.outlet_id = x.id) as has_draft,
              (select count(*) from orders o where o.outlet_id = x.id and o.placed_at >= date_trunc('day', now() at time zone x.timezone) at time zone x.timezone
                  and o.status not in ('PENDING_PAYMENT','EXPIRED','REJECTED','CANCELLED','REFUNDED')) as orders_today,
              (select sum(total_paise) from orders o where o.outlet_id = x.id and o.placed_at >= date_trunc('day', now() at time zone x.timezone) at time zone x.timezone
                  and o.status not in ('PENDING_PAYMENT','EXPIRED','REJECTED','CANCELLED','REFUNDED')) as revenue_today
         from (${OUTLET_SELECT} where o.venue_id = $1) x join campus_nodes n on n.id = x.node_id
        order by x.sort, x.name`,
      [user.venueId],
    );
    const outlets = rows.map((r) => ({
      ...toOutlet(r),
      place: r.place,
      staffCount: Number(r.staff_count),
      itemCount: Number(r.item_count),
      hasDraft: r.has_draft,
      liveVersion: r.published_version,
      ordersToday: Number(r.orders_today),
      revenueTodayPaise: Number(r.revenue_today ?? 0),
    }));
    return {
      venue,
      totals: {
        outlets: outlets.filter((o) => o.isActive).length,
        openNow: outlets.filter((o) => o.isOpen).length,
        staff: outlets.reduce((s, o) => s + o.staffCount, 0),
        ordersToday: outlets.reduce((s, o) => s + o.ordersToday, 0),
        revenueTodayPaise: outlets.reduce((s, o) => s + o.revenueTodayPaise, 0),
      },
      outlets,
    };
  }

  // ── Restaurants ───────────────────────────────────────────────────────────

  private async assertBrand(slug: string) {
    if (!(await this.db.one('select 1 from brands where slug = $1', [slug]))) {
      throw new BadRequestException({ error: 'unknown_brand', message: 'Pick a brand, or add a new one first.' });
    }
  }

  private async assertPlace(user: AuthUser, nodeId: string) {
    if (!(await this.db.one('select 1 from campus_nodes where id = $1 and venue_id = $2', [nodeId, user.venueId]))) {
      throw new BadRequestException({ error: 'unknown_place', message: 'Pick a place on the campus map.' });
    }
  }

  async createOutlet(user: AuthUser, b: CreateOutletBody) {
    await this.assertBrand(b.brand);
    await this.assertPlace(user, b.nodeId);
    if (b.mediaId) await this.media.assertUsable(b.mediaId, user, null);
    const outletId = await this.db.tx(async (q) => {
      const dupe = await q.one('select 1 from outlets where venue_id = $1 and lower(name) = lower($2)', [user.venueId, b.name]);
      if (dupe) throw new ConflictException({ error: 'duplicate', message: `There is already a restaurant called ${b.name}.` });
      const row = await q.one<{ id: string }>(
        `insert into outlets (venue_id, node_id, name, brand, tagline, description, slot_capacity, stations, media_id, sort)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9, (select coalesce(max(sort), -1) + 1 from outlets where venue_id = $1)) returning id`,
        [user.venueId, b.nodeId, b.name, b.brand, b.tagline, b.description, b.slotCapacity, JSON.stringify(b.stations), b.mediaId],
      );
      for (const email of b.staffEmails) await this.outlets.invite(user, row!.id, { email }, q);
      await this.audit.record(q, user, { outletId: row!.id, action: 'outlet.create', entity: 'outlet', entityId: row!.id, summary: `Added ${b.name}` });
      return row!.id;
    });
    return this.outletFor(user, outletId);
  }

  async updateOutlet(user: AuthUser, id: string, b: UpdateOutletBody) {
    await this.outletFor(user, id);
    if (b.brand) await this.assertBrand(b.brand);
    if (b.nodeId) await this.assertPlace(user, b.nodeId);
    if (b.mediaId) await this.media.assertUsable(b.mediaId, user, null);
    const cols: Record<string, unknown> = {
      name: b.name,
      brand: b.brand,
      tagline: b.tagline,
      description: b.description,
      node_id: b.nodeId,
      media_id: b.mediaId,
      slot_capacity: b.slotCapacity,
      stations: b.stations ? JSON.stringify(b.stations) : undefined,
      is_active: b.isActive,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (entries.length) {
      await this.db.query(
        `update outlets set ${entries.map(([c], i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() where id = $1`,
        [id, ...entries.map(([, v]) => v)],
      );
      const what =
        b.isActive === false ? 'Hid from diners' : b.isActive === true ? 'Made visible to diners' : `Updated ${Object.keys(b).join(', ')}`;
      await this.audit.record(this.db, user, { outletId: id, action: 'outlet.update', entity: 'outlet', entityId: id, summary: what });
    }
    return this.outletFor(user, id);
  }

  private async outletFor(user: AuthUser, id: string) {
    const row = await this.db.one<OutletRow>(`${OUTLET_SELECT} where o.id = $1 and o.venue_id = $2`, [id, user.venueId]);
    if (!row) throw new NotFoundException({ error: 'unknown_outlet', message: 'That restaurant is not on this campus.' });
    return toOutlet(row);
  }

  // ── Campus places ─────────────────────────────────────────────────────────

  async places(user: AuthUser) {
    const campus = await this.eta.campusFor(user.venueId);
    const outlets = await this.db.query<{ id: string; name: string; brand: string; node_id: string; is_active: boolean }>(
      'select id, name, brand, node_id, is_active from outlets where venue_id = $1 order by sort',
      [user.venueId],
    );
    return {
      nodes: campus.nodes.map((n) => ({ ...n, outlets: outlets.filter((o) => o.node_id === n.id).map(({ node_id: _n, ...o }) => o) })),
      edges: campus.edges,
    };
  }

  private estimate(a: { x: number; y: number }, b: { x: number; y: number }) {
    return Math.max(20, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * SECONDS_PER_MAP_UNIT));
  }

  async addPlace(user: AuthUser, b: PlaceBody) {
    const nodes = await this.db.query<{ id: string; x: number; y: number }>('select id, x, y from campus_nodes where venue_id = $1', [user.venueId]);
    for (const l of b.links) {
      if (!nodes.some((n) => n.id === l.to)) throw new BadRequestException({ error: 'unknown_place', message: 'Connect it to places on the map.' });
    }
    let id = slug(b.label);
    for (let n = 2; await this.db.one('select 1 from campus_nodes where id = $1', [id]); n++) id = `${slug(b.label)}-${n}`;
    await this.db.tx(async (q) => {
      await q.query('insert into campus_nodes (id, venue_id, label, kind, x, y) values ($1,$2,$3,$4,$5,$6)', [id, user.venueId, b.label, b.kind, b.x, b.y]);
      for (const l of b.links) {
        const to = nodes.find((n) => n.id === l.to)!;
        await q.query('insert into campus_edges (venue_id, from_node, to_node, walk_seconds) values ($1,$2,$3,$4)', [
          user.venueId,
          id,
          l.to,
          l.walkSeconds ?? this.estimate(b, to),
        ]);
      }
      await this.audit.record(q, user, { action: 'place.add', entity: 'place', entityId: id, summary: `Added ${b.label} to the campus map` });
    });
    this.eta.invalidateCampus(user.venueId);
    return this.places(user);
  }

  async updatePlace(user: AuthUser, id: string, b: Partial<Pick<PlaceBody, 'label' | 'kind' | 'x' | 'y'>>) {
    const node = await this.db.one<{ x: number; y: number; label: string }>('select x, y, label from campus_nodes where id = $1 and venue_id = $2', [
      id,
      user.venueId,
    ]);
    if (!node) throw new NotFoundException({ error: 'unknown_place', message: 'That place is not on the map.' });
    await this.db.query(
      'update campus_nodes set label = coalesce($3, label), kind = coalesce($4, kind), x = coalesce($5, x), y = coalesce($6, y) where id = $1 and venue_id = $2',
      [id, user.venueId, b.label ?? null, b.kind ?? null, b.x ?? null, b.y ?? null],
    );
    await this.audit.record(this.db, user, { action: 'place.update', entity: 'place', entityId: id, summary: `Edited ${b.label ?? node.label}` });
    this.eta.invalidateCampus(user.venueId);
    return this.places(user);
  }

  async removePlace(user: AuthUser, id: string) {
    const used = await this.db.one<{ outlets: string; orders: string }>(
      `select (select count(*) from outlets where node_id = $1) as outlets, (select count(*) from orders where from_node_id = $1) as orders`,
      [id],
    );
    if (Number(used?.outlets) > 0) throw new ConflictException({ error: 'in_use', message: 'A restaurant is at this place. Move it first.' });
    if (Number(used?.orders) > 0) throw new ConflictException({ error: 'in_use', message: 'Past orders started here, so it stays on the map. Rename it instead.' });
    await this.db.tx(async (q) => {
      await q.query('update users set home_node_id = null where home_node_id = $1', [id]);
      const rows = await q.query('delete from campus_nodes where id = $1 and venue_id = $2 returning label', [id, user.venueId]);
      if (!rows.length) throw new NotFoundException({ error: 'unknown_place', message: 'That place is not on the map.' });
      await this.audit.record(q, user, { action: 'place.remove', entity: 'place', entityId: id, summary: `Removed ${String(rows[0]!.label)}` });
    });
    this.eta.invalidateCampus(user.venueId);
    return this.places(user);
  }

  async link(user: AuthUser, a: string, b: string, seconds?: number) {
    if (a === b) throw new BadRequestException({ error: 'same_place', message: 'Pick two different places.' });
    const nodes = await this.db.query<{ id: string; x: number; y: number }>('select id, x, y from campus_nodes where venue_id = $1 and id = any($2)', [
      user.venueId,
      [a, b],
    ]);
    if (nodes.length !== 2) throw new NotFoundException({ error: 'unknown_place', message: 'Both places must be on the map.' });
    const walk = seconds ?? this.estimate(nodes[0]!, nodes[1]!);
    await this.db.query(
      `delete from campus_edges where venue_id = $1 and ((from_node = $2 and to_node = $3) or (from_node = $3 and to_node = $2))`,
      [user.venueId, a, b],
    );
    await this.db.query('insert into campus_edges (venue_id, from_node, to_node, walk_seconds) values ($1,$2,$3,$4)', [user.venueId, a, b, walk]);
    await this.audit.record(this.db, user, { action: 'place.link', entity: 'place', entityId: `${a}~${b}`, summary: `Path ${a} ↔ ${b}: ${Math.round(walk / 6) / 10} min` });
    this.eta.invalidateCampus(user.venueId);
    return this.places(user);
  }

  async unlink(user: AuthUser, a: string, b: string) {
    await this.db.query(
      `delete from campus_edges where venue_id = $1 and ((from_node = $2 and to_node = $3) or (from_node = $3 and to_node = $2))`,
      [user.venueId, a, b],
    );
    await this.audit.record(this.db, user, { action: 'place.unlink', entity: 'place', entityId: `${a}~${b}`, summary: `Removed path ${a} ↔ ${b}` });
    this.eta.invalidateCampus(user.venueId);
    return this.places(user);
  }

  /** Where a new food counter would cut walking the most. */
  async suggest(user: AuthUser) {
    const campus = await this.eta.campusFor(user.venueId);
    const food = await this.db.query<{ node_id: string; brand: string }>(
      'select node_id, brand from outlets where venue_id = $1 and is_active',
      [user.venueId],
    );
    const demand = campus.nodes
      .filter((n) => n.kind === 'block' || n.kind === 'hostel')
      .map((n) => ({ id: n.id, weight: n.kind === 'hostel' ? 1.5 : 1 }));
    const existing = [...new Set(food.filter((f) => !NON_FOOD_BRANDS.has(f.brand)).map((f) => f.node_id))];
    const taken = new Set(food.map((f) => f.node_id));
    const candidates = campus.nodes.filter((n) => n.kind !== 'hostel' && !taken.has(n.id)).map((n) => n.id);
    const { currentAvgSeconds, suggestions } = suggestSpots(campus.graph, demand, existing, candidates);
    const label = (id: string) => campus.nodes.find((n) => n.id === id)?.label ?? id;
    return {
      currentAvgSeconds,
      suggestions: suggestions.slice(0, 3).map((s) => ({
        ...s,
        label: label(s.nodeId),
        // Who benefits most: the demand places whose nearest food gets closest.
        closestTo: demand
          .map((d) => ({ id: d.id, seconds: walkSeconds(campus.graph, d.id, s.nodeId) ?? Infinity }))
          .sort((a, b) => a.seconds - b.seconds)
          .slice(0, 2)
          .map((d) => label(d.id)),
      })),
    };
  }

  // ── Brands ────────────────────────────────────────────────────────────────

  async brands(): Promise<BrandInfo[]> {
    const rows = await this.db.query<{ slug: string; name: string; description: string; builtin: boolean; key: string | null }>(
      `select b.slug, b.name, b.description, b.builtin, coalesce(m.cutout_key, m.original_key) as key
         from brands b left join media m on m.id = b.wordmark_media_id order by b.sort, b.name`,
    );
    return rows.map((r) => ({ slug: r.slug, name: r.name, description: r.description, builtin: r.builtin, wordmarkUrl: mediaUrl(r.key) }));
  }

  async addBrand(user: AuthUser, b: BrandBody) {
    if (b.wordmarkMediaId) await this.media.assertUsable(b.wordmarkMediaId, user, null);
    const exists = await this.db.one('select 1 from brands where slug = $1', [b.slug]);
    if (exists) throw new ConflictException({ error: 'duplicate', message: `A brand called “${b.slug}” already exists.` });
    await this.db.query(
      'insert into brands (slug, name, description, wordmark_media_id, sort) values ($1,$2,$3,$4,(select coalesce(max(sort), 0) + 1 from brands))',
      [b.slug, b.name, b.description, b.wordmarkMediaId],
    );
    await this.audit.record(this.db, user, { action: 'brand.add', entity: 'brand', entityId: b.slug, summary: `Added brand ${b.name}` });
    return this.brands();
  }

  async updateBrand(user: AuthUser, slugParam: string, b: Omit<BrandBody, 'slug'>) {
    if (b.wordmarkMediaId) await this.media.assertUsable(b.wordmarkMediaId, user, null);
    const rows = await this.db.query('update brands set name = $2, description = $3, wordmark_media_id = $4 where slug = $1 returning slug', [
      slugParam,
      b.name,
      b.description,
      b.wordmarkMediaId,
    ]);
    if (!rows.length) throw new NotFoundException({ error: 'unknown_brand', message: 'That brand does not exist.' });
    await this.audit.record(this.db, user, { action: 'brand.update', entity: 'brand', entityId: slugParam, summary: `Edited brand ${b.name}` });
    return this.brands();
  }

  // ── Who can sign in ───────────────────────────────────────────────────────

  async rules(user: AuthUser) {
    const rows = await this.db.query<{ id: string; domain: string; role: string; users: string }>(
      `select r.id, r.domain, r.role, (select count(*) from users u where u.venue_id = r.venue_id and u.email like '%@' || r.domain) as users
         from venue_domain_rules r where r.venue_id = $1 order by r.domain`,
      [user.venueId],
    );
    return rows.map((r) => ({ id: r.id, domain: r.domain, role: r.role, users: Number(r.users) }));
  }

  async addRule(user: AuthUser, b: DomainRuleBody) {
    const rows = await this.db.query(
      'insert into venue_domain_rules (venue_id, domain, role) values ($1,$2,$3) on conflict (venue_id, domain) do nothing returning id',
      [user.venueId, b.domain, b.role],
    );
    if (!rows.length) throw new ConflictException({ error: 'duplicate', message: `${b.domain} already has a rule.` });
    await this.audit.record(this.db, user, { action: 'rule.add', entity: 'rule', entityId: b.domain, summary: `@${b.domain} signs in as ${b.role}` });
    return this.rules(user);
  }

  async removeRule(user: AuthUser, id: string) {
    const rows = await this.db.query<{ domain: string }>('delete from venue_domain_rules where id = $1 and venue_id = $2 returning domain', [id, user.venueId]);
    if (!rows.length) throw new NotFoundException({ error: 'not_found', message: 'That rule was already removed.' });
    await this.audit.record(this.db, user, { action: 'rule.remove', entity: 'rule', entityId: rows[0]!.domain, summary: `Removed @${rows[0]!.domain}` });
    return this.rules(user);
  }
}
