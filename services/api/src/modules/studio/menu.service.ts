import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type CategoryBody,
  diffMenus,
  type DraftItem,
  type ItemBody,
  type MenuChange,
  type MenuDraft,
  type MenuSnapshot,
  type MenuVersionSummary,
  type ModifierGroupBody,
  type OptionGroup,
  type SnapshotGroup,
  type SnapshotItem,
} from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db, type Queryable } from '../../infra/db.js';
import { EVENTS, type EventBus } from '../../infra/events.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { mediaUrl, MediaService } from '../media/media.service.js';
import { AuditService } from './audit.service.js';

type LiveItemRow = {
  id: string;
  category_id: string | null;
  name: string;
  description: string;
  price_paise: number;
  image_key: string;
  media_id: string | null;
  stock_mode: 'batch' | 'made_to_order';
  daily_stock: number;
  prep_seconds: number;
  station: string;
  food_type: SnapshotItem['foodType'];
  tags: string[];
  modifier_group_ids: string[];
  options: OptionGroup[];
  available_from: string | null;
  available_until: string | null;
  sort: number;
  is_available: boolean;
};

type Live = { number: number; snapshot: MenuSnapshot; publishedAt: string; publishedBy: string | null };

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

/**
 * Menu curation with a review step.
 *
 * - The live menu is the newest row in menu_versions. menu_items and
 *   menu_categories are its projection: what carts, orders and the stock
 *   ledger join against.
 * - Staff edit one draft per outlet (menu_drafts). Every edit runs in a
 *   transaction that locks the outlet, so two tablets can't clobber each other.
 * - Publishing applies the draft to the projection and records a new version.
 *   Rolling back publishes an old snapshot as a new version. History is never
 *   rewritten.
 * - Availability, sold-out and stock are not part of a version: they are live
 *   switches the kitchen flips instantly.
 */
@Injectable()
export class MenuService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EVENTS) private readonly events: EventBus,
    private readonly inventory: InventoryService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  // ── Reading ───────────────────────────────────────────────────────────────

  /** Build a snapshot from the live tables. Used once per outlet to create v1. */
  private async fromTables(q: Queryable, outletId: string): Promise<MenuSnapshot> {
    const categories = await q.query<{ id: string; name: string; description: string; sort: number }>(
      'select id, name, description, sort from menu_categories where outlet_id = $1 and archived_at is null order by sort, name',
      [outletId],
    );
    const rows = await q.query<LiveItemRow>(
      'select * from menu_items where outlet_id = $1 and archived_at is null order by sort, name',
      [outletId],
    );
    const groups = new Map<string, SnapshotGroup>();
    for (const r of rows) for (const g of r.options ?? []) if (!groups.has(g.id)) groups.set(g.id, { ...g, choices: g.choices.map((c) => ({ ...c })) });
    return {
      categories: categories.map((c, i) => ({ ...c, sort: i })),
      items: rows.map((r) => this.rowToItem(r)),
      modifierGroups: [...groups.values()],
    };
  }

  private rowToItem(r: LiveItemRow): SnapshotItem {
    return {
      id: r.id,
      categoryId: r.category_id,
      name: r.name,
      description: r.description,
      pricePaise: r.price_paise,
      imageKey: r.image_key,
      mediaId: r.media_id,
      stockMode: r.stock_mode,
      dailyStock: r.daily_stock,
      prepSeconds: r.prep_seconds,
      station: r.station,
      foodType: r.food_type,
      tags: r.tags ?? [],
      modifierGroupIds: r.modifier_group_ids?.length ? r.modifier_group_ids : (r.options ?? []).map((g) => g.id),
      availableFrom: hhmm(r.available_from),
      availableUntil: hhmm(r.available_until),
      sort: r.sort,
    };
  }

  /** The live version, creating v1 from the tables the first time an outlet is curated. */
  async live(q: Queryable, outletId: string): Promise<Live> {
    const read = () =>
      q.one<{ number: number; snapshot: MenuSnapshot; published_at: Date; published_by: string | null }>(
        `select v.number, v.snapshot, v.published_at, u.name as published_by
           from menu_versions v left join users u on u.id = v.published_by
          where v.outlet_id = $1 order by v.number desc limit 1`,
        [outletId],
      );
    let row = await read();
    if (!row) {
      const snapshot = await this.fromTables(q, outletId);
      normalise(snapshot);
      await q.query(
        `insert into menu_versions (outlet_id, number, snapshot, note, change_count) values ($1, 1, $2, 'Menu on Remote Bites', $3)
         on conflict (outlet_id, number) do nothing`,
        [outletId, JSON.stringify(snapshot), snapshot.items.length],
      );
      await q.query('update outlets set published_version = 1 where id = $1 and published_version is null', [outletId]);
      row = await read();
    }
    return { number: row!.number, snapshot: row!.snapshot, publishedAt: row!.published_at.toISOString(), publishedBy: row!.published_by };
  }

  private async draftOf(q: Queryable, outletId: string, live: Live, lock: boolean) {
    const row = await q.one<{ snapshot: MenuSnapshot }>(
      `select snapshot from menu_drafts where outlet_id = $1${lock ? ' for update' : ''}`,
      [outletId],
    );
    return { snapshot: row ? row.snapshot : structuredClone(live.snapshot), exists: Boolean(row) };
  }

  /** The Menu studio: draft contents, what's live, and the pending changes. */
  async view(outletId: string): Promise<MenuDraft> {
    const live = await this.db.tx((q) => this.live(q, outletId));
    const draft = await this.draftOf(this.db, outletId, live, false);
    const changes = diffMenus(live.snapshot, draft.snapshot);
    const changed = new Set(changes.filter((c) => c.kind === 'updated').map((c) => c.id));
    const liveItems = new Set(live.snapshot.items.map((i) => i.id));
    const liveCats = new Set(live.snapshot.categories.map((c) => c.id));

    const availability = new Map(
      (
        await this.db.query<{ id: string; is_available: boolean }>('select id, is_available from menu_items where outlet_id = $1', [outletId])
      ).map((r) => [r.id, r.is_available]),
    );
    const urls = await this.mediaUrls(draft.snapshot.items.map((i) => i.mediaId));

    const items: DraftItem[] = draft.snapshot.items.map((i) => ({
      ...i,
      imageUrl: i.mediaId ? (urls.get(i.mediaId) ?? null) : null,
      isAvailable: availability.get(i.id) ?? true,
      status: !liveItems.has(i.id) ? 'new' : changed.has(i.id) ? 'changed' : 'live',
    }));
    return {
      outletId,
      live: { number: live.number, publishedAt: live.publishedAt, publishedBy: live.publishedBy },
      hasDraft: draft.exists,
      categories: draft.snapshot.categories.map((c) => ({
        ...c,
        itemCount: draft.snapshot.items.filter((i) => i.categoryId === c.id).length,
        status: !liveCats.has(c.id) ? 'new' : changed.has(c.id) ? 'changed' : 'live',
      })),
      items,
      modifierGroups: draft.snapshot.modifierGroups.map((g) => ({
        ...g,
        usedBy: draft.snapshot.items.filter((i) => i.modifierGroupIds.includes(g.id)).length,
      })),
      changes,
    };
  }

  private async mediaUrls(ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    if (!wanted.length) return new Map();
    const rows = await this.db.query<{ id: string; key: string }>(
      'select id, coalesce(cutout_key, original_key) as key from media where id = any($1::uuid[])',
      [wanted],
    );
    return new Map(rows.map((r) => [r.id, mediaUrl(r.key)!]));
  }

  // ── Editing the draft ─────────────────────────────────────────────────────

  /**
   * Run one edit against the draft under a lock. If the edit brings the draft
   * back to exactly what's live, the draft is dropped.
   */
  private async edit<T>(user: AuthUser, outletId: string, fn: (draft: MenuSnapshot) => T): Promise<T> {
    return this.db.tx(async (q) => {
      await q.query('select id from outlets where id = $1 for update', [outletId]);
      const live = await this.live(q, outletId);
      const draft = await this.draftOf(q, outletId, live, true);
      const result = fn(draft.snapshot);
      normalise(draft.snapshot);
      if (diffMenus(live.snapshot, draft.snapshot).length === 0) {
        await q.query('delete from menu_drafts where outlet_id = $1', [outletId]);
      } else {
        await q.query(
          `insert into menu_drafts (outlet_id, base_version, snapshot, updated_by, updated_at) values ($1, $2, $3, $4, now())
           on conflict (outlet_id) do update set snapshot = excluded.snapshot, updated_by = excluded.updated_by, updated_at = now()`,
          [outletId, live.number, JSON.stringify(draft.snapshot), user.id],
        );
      }
      return result;
    });
  }

  addCategory(user: AuthUser, outletId: string, body: CategoryBody) {
    return this.edit(user, outletId, (d) => {
      if (d.categories.some((c) => c.name.toLowerCase() === body.name.toLowerCase())) {
        throw new ConflictException({ error: 'duplicate', message: `There is already a “${body.name}” section.` });
      }
      const category = { id: randomUUID(), name: body.name, description: body.description, sort: d.categories.length };
      d.categories.push(category);
      return category;
    });
  }

  updateCategory(user: AuthUser, outletId: string, id: string, body: CategoryBody) {
    return this.edit(user, outletId, (d) => {
      const c = find(d.categories, id, 'section');
      c.name = body.name;
      c.description = body.description;
      return c;
    });
  }

  removeCategory(user: AuthUser, outletId: string, id: string) {
    return this.edit(user, outletId, (d) => {
      find(d.categories, id, 'section');
      d.categories = d.categories.filter((c) => c.id !== id);
      // Dishes stay on the menu, just without a section.
      const loose = d.items.filter((i) => i.categoryId === null).length;
      d.items.filter((i) => i.categoryId === id).forEach((i, n) => Object.assign(i, { categoryId: null, sort: loose + n }));
      return { ok: true };
    });
  }

  reorderCategories(user: AuthUser, outletId: string, ids: string[]) {
    return this.edit(user, outletId, (d) => {
      sameSet(d.categories.map((c) => c.id), ids);
      for (const c of d.categories) c.sort = ids.indexOf(c.id);
      return { ok: true };
    });
  }

  async addItem(user: AuthUser, outletId: string, body: ItemBody) {
    if (body.mediaId) await this.media.assertUsable(body.mediaId, user, outletId);
    return this.edit(user, outletId, (d) => {
      this.check(d, body);
      const item: SnapshotItem = {
        id: randomUUID(),
        ...this.fields(body, null),
        sort: d.items.filter((i) => i.categoryId === body.categoryId).length,
      };
      d.items.push(item);
      return item;
    });
  }

  async updateItem(user: AuthUser, outletId: string, id: string, body: ItemBody) {
    if (body.mediaId) await this.media.assertUsable(body.mediaId, user, outletId);
    return this.edit(user, outletId, (d) => {
      const item = find(d.items, id, 'dish');
      this.check(d, body);
      const movedSection = item.categoryId !== body.categoryId;
      Object.assign(item, this.fields(body, item));
      if (movedSection) item.sort = d.items.filter((i) => i.categoryId === body.categoryId && i.id !== id).length;
      return item;
    });
  }

  removeItem(user: AuthUser, outletId: string, id: string) {
    return this.edit(user, outletId, (d) => {
      find(d.items, id, 'dish');
      d.items = d.items.filter((i) => i.id !== id);
      return { ok: true };
    });
  }

  reorderItems(user: AuthUser, outletId: string, categoryId: string | null, ids: string[]) {
    return this.edit(user, outletId, (d) => {
      const inSection = d.items.filter((i) => i.categoryId === categoryId);
      sameSet(inSection.map((i) => i.id), ids);
      for (const i of inSection) i.sort = ids.indexOf(i.id);
      return { ok: true };
    });
  }

  addGroup(user: AuthUser, outletId: string, body: ModifierGroupBody) {
    return this.edit(user, outletId, (d) => {
      const group: SnapshotGroup = { id: randomUUID(), ...groupFields(body) };
      d.modifierGroups.push(group);
      return group;
    });
  }

  updateGroup(user: AuthUser, outletId: string, id: string, body: ModifierGroupBody) {
    return this.edit(user, outletId, (d) => {
      const group = find(d.modifierGroups, id, 'option group');
      Object.assign(group, groupFields(body));
      return group;
    });
  }

  removeGroup(user: AuthUser, outletId: string, id: string) {
    return this.edit(user, outletId, (d) => {
      find(d.modifierGroups, id, 'option group');
      d.modifierGroups = d.modifierGroups.filter((g) => g.id !== id);
      for (const i of d.items) i.modifierGroupIds = i.modifierGroupIds.filter((g) => g !== id);
      return { ok: true };
    });
  }

  async discard(user: AuthUser, outletId: string) {
    await this.db.query('delete from menu_drafts where outlet_id = $1', [outletId]);
    await this.audit.record(this.db, user, { outletId, action: 'menu.discard', entity: 'menu', summary: 'Discarded unpublished changes' });
    return { ok: true };
  }

  private check(d: MenuSnapshot, body: ItemBody) {
    if (body.categoryId && !d.categories.some((c) => c.id === body.categoryId)) {
      throw new BadRequestException({ error: 'unknown_section', message: 'That section was removed. Pick another.' });
    }
    const missing = body.modifierGroupIds.filter((g) => !d.modifierGroups.some((m) => m.id === g));
    if (missing.length) throw new BadRequestException({ error: 'unknown_group', message: 'One of those option groups was removed.' });
    if (body.availableFrom && body.availableUntil && body.availableFrom >= body.availableUntil) {
      throw new BadRequestException({ error: 'bad_window', message: 'The “until” time must be after the “from” time.' });
    }
  }

  private fields(body: ItemBody, prev: SnapshotItem | null): Omit<SnapshotItem, 'id' | 'sort'> {
    return {
      categoryId: body.categoryId,
      name: body.name,
      description: body.description,
      pricePaise: body.pricePaise,
      imageKey: body.imageKey ?? prev?.imageKey ?? '',
      mediaId: body.mediaId,
      stockMode: body.stockMode,
      dailyStock: body.stockMode === 'batch' ? body.dailyStock : 0,
      prepSeconds: body.prepSeconds,
      station: body.station,
      foodType: body.foodType,
      tags: [...new Set(body.tags)],
      modifierGroupIds: [...new Set(body.modifierGroupIds)],
      availableFrom: body.availableFrom,
      availableUntil: body.availableUntil,
    };
  }

  // ── Publishing ────────────────────────────────────────────────────────────

  async publish(user: AuthUser, outletId: string, note?: string) {
    const { version, changes, stockIds } = await this.db.tx(async (q) => {
      await q.query('select id from outlets where id = $1 for update', [outletId]);
      const live = await this.live(q, outletId);
      const draft = await this.draftOf(q, outletId, live, true);
      const changes = diffMenus(live.snapshot, draft.snapshot);
      if (!draft.exists || changes.length === 0) {
        await q.query('delete from menu_drafts where outlet_id = $1', [outletId]);
        throw new ConflictException({ error: 'nothing_to_publish', message: 'There are no changes to publish.' });
      }
      const stockIds = await this.apply(q, outletId, draft.snapshot);
      const version = await this.record(q, user, outletId, live.number + 1, draft.snapshot, note ?? null, changes);
      await q.query('delete from menu_drafts where outlet_id = $1', [outletId]);
      await this.audit.record(q, user, {
        outletId,
        action: 'menu.publish',
        entity: 'menu',
        entityId: String(version.number),
        summary: `Published v${version.number} · ${plural(changes.length, 'change')}${note ? ` · ${note}` : ''}`,
        data: { changes: changes.map((c) => `${c.kind} ${c.entity} ${c.name}`) },
      });
      return { version, changes, stockIds };
    });
    await this.afterPublish(stockIds);
    return { version, changes };
  }

  async rollback(user: AuthUser, outletId: string, number: number) {
    const { version, changes, stockIds } = await this.db.tx(async (q) => {
      await q.query('select id from outlets where id = $1 for update', [outletId]);
      const live = await this.live(q, outletId);
      if (number === live.number) throw new ConflictException({ error: 'already_live', message: `v${number} is already live.` });
      const target = await q.one<{ snapshot: MenuSnapshot }>('select snapshot from menu_versions where outlet_id = $1 and number = $2', [
        outletId,
        number,
      ]);
      if (!target) throw new NotFoundException({ error: 'unknown_version', message: 'That version does not exist.' });
      const changes = diffMenus(live.snapshot, target.snapshot);
      const stockIds = await this.apply(q, outletId, target.snapshot);
      const version = await this.record(q, user, outletId, live.number + 1, target.snapshot, `Rolled back to v${number}`, changes);
      await q.query('delete from menu_drafts where outlet_id = $1', [outletId]);
      await this.audit.record(q, user, {
        outletId,
        action: 'menu.rollback',
        entity: 'menu',
        entityId: String(version.number),
        summary: `Rolled back to v${number} (now v${version.number})`,
      });
      return { version, changes, stockIds };
    });
    await this.afterPublish(stockIds);
    return { version, changes };
  }

  private async record(
    q: Queryable,
    user: AuthUser,
    outletId: string,
    number: number,
    snapshot: MenuSnapshot,
    note: string | null,
    changes: MenuChange[],
  ): Promise<MenuVersionSummary> {
    const row = await q.one<{ published_at: Date }>(
      `insert into menu_versions (outlet_id, number, snapshot, note, change_count, published_by)
       values ($1,$2,$3,$4,$5,$6) returning published_at`,
      [outletId, number, JSON.stringify(snapshot), note, changes.length, user.id],
    );
    await q.query('update outlets set published_version = $2, updated_at = now() where id = $1', [outletId, number]);
    await this.events.stage(q, { type: 'menu.published', outletId, version: number });
    return { number, note, publishedAt: row!.published_at.toISOString(), publishedBy: null, changeCount: changes.length, isLive: true };
  }

  /**
   * Make the live tables match a snapshot. Dishes that leave the menu are
   * archived, not deleted, so past orders still point at them. Returns batch
   * dishes that have never been stocked (their opening stock is written here).
   */
  private async apply(q: Queryable, outletId: string, snap: MenuSnapshot): Promise<string[]> {
    for (const c of snap.categories) {
      await q.query(
        `insert into menu_categories (id, outlet_id, name, description, sort) values ($1,$2,$3,$4,$5)
         on conflict (id) do update set name = excluded.name, description = excluded.description, sort = excluded.sort, archived_at = null
         where menu_categories.outlet_id = excluded.outlet_id`,
        [c.id, outletId, c.name, c.description, c.sort],
      );
    }
    await q.query('update menu_categories set archived_at = now() where outlet_id = $1 and archived_at is null and not (id = any($2::uuid[]))', [
      outletId,
      snap.categories.map((c) => c.id),
    ]);

    const groups = new Map(snap.modifierGroups.map((g) => [g.id, g]));
    for (const i of snap.items) {
      const options: OptionGroup[] = i.modifierGroupIds.flatMap((id) => {
        const g = groups.get(id);
        return g ? [{ id: g.id, label: g.label, min: g.min, max: g.max, choices: g.choices.map((c) => ({ ...c })) }] : [];
      });
      await q.query(
        `insert into menu_items (id, outlet_id, category_id, name, description, price_paise, image_key, media_id, stock_mode, daily_stock,
                                 prep_seconds, station, veg, food_type, tags, modifier_group_ids, options, available_from, available_until, sort)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
         on conflict (id) do update set
           category_id = excluded.category_id, name = excluded.name, description = excluded.description, price_paise = excluded.price_paise,
           image_key = excluded.image_key, media_id = excluded.media_id, stock_mode = excluded.stock_mode, daily_stock = excluded.daily_stock,
           prep_seconds = excluded.prep_seconds, station = excluded.station, veg = excluded.veg, food_type = excluded.food_type,
           tags = excluded.tags, modifier_group_ids = excluded.modifier_group_ids, options = excluded.options,
           available_from = excluded.available_from, available_until = excluded.available_until, sort = excluded.sort,
           archived_at = null, updated_at = now()
         where menu_items.outlet_id = excluded.outlet_id`,
        [
          i.id,
          outletId,
          i.categoryId,
          i.name,
          i.description,
          i.pricePaise,
          i.imageKey,
          i.mediaId,
          i.stockMode,
          i.dailyStock,
          i.prepSeconds,
          i.station,
          i.foodType === 'veg',
          i.foodType,
          i.tags,
          i.modifierGroupIds,
          JSON.stringify(options),
          i.availableFrom,
          i.availableUntil,
          i.sort,
        ],
      );
    }
    await q.query('update menu_items set archived_at = now() where outlet_id = $1 and archived_at is null and not (id = any($2::uuid[]))', [
      outletId,
      snap.items.map((i) => i.id),
    ]);

    const batch = snap.items.filter((i) => i.stockMode === 'batch');
    if (!batch.length) return [];
    const fresh = await q.query<{ id: string }>(
      `select x.id from unnest($1::uuid[]) as x(id) where not exists (select 1 from inventory_ledger l where l.item_id = x.id)`,
      [batch.map((i) => i.id)],
    );
    for (const { id } of fresh) {
      const qty = batch.find((i) => i.id === id)!.dailyStock;
      await q.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'OPEN', $2, 'publish')`, [id, qty]);
    }
    return fresh.map((r) => r.id);
  }

  private async afterPublish(stockIds: string[]) {
    // New batch dishes get their counters from the ledger row written in the transaction.
    if (stockIds.length) await this.inventory.ensureStocked(stockIds);
  }

  // ── History ───────────────────────────────────────────────────────────────

  async history(outletId: string): Promise<MenuVersionSummary[]> {
    await this.db.tx((q) => this.live(q, outletId));
    const rows = await this.db.query<{ number: number; note: string | null; change_count: number; published_at: Date; name: string | null }>(
      `select v.number, v.note, v.change_count, v.published_at, u.name
         from menu_versions v left join users u on u.id = v.published_by
        where v.outlet_id = $1 order by v.number desc limit 100`,
      [outletId],
    );
    return rows.map((r, i) => ({
      number: r.number,
      note: r.note,
      changeCount: r.change_count,
      publishedAt: r.published_at.toISOString(),
      publishedBy: r.name,
      isLive: i === 0,
    }));
  }

  /** One version and what it changed compared with the one before it. */
  async version(outletId: string, number: number) {
    const rows = await this.db.query<{ number: number; snapshot: MenuSnapshot }>(
      'select number, snapshot from menu_versions where outlet_id = $1 and number in ($2, $3) order by number',
      [outletId, number - 1, number],
    );
    const current = rows.find((r) => r.number === number);
    if (!current) throw new NotFoundException({ error: 'unknown_version', message: 'That version does not exist.' });
    const previous = rows.find((r) => r.number === number - 1)?.snapshot ?? { categories: [], items: [], modifierGroups: [] };
    return { number, snapshot: current.snapshot, changes: diffMenus(previous, current.snapshot) };
  }
}

function find<T extends { id: string }>(list: T[], id: string, what: string): T {
  const found = list.find((x) => x.id === id);
  if (!found) throw new NotFoundException({ error: 'not_found', message: `That ${what} is no longer in the draft.` });
  return found;
}

function sameSet(have: string[], given: string[]) {
  if (have.length !== given.length || new Set(given).size !== given.length || !given.every((id) => have.includes(id))) {
    throw new BadRequestException({ error: 'stale_order', message: 'The menu changed while you were reordering. Try again.' });
  }
}

function groupFields(body: ModifierGroupBody): Omit<SnapshotGroup, 'id'> {
  return {
    label: body.label,
    min: body.min,
    max: Math.min(body.max, body.choices.length),
    choices: body.choices.map((c) => ({ id: c.id ?? randomUUID(), label: c.label, pricePaise: c.pricePaise })),
  };
}

/** Keep sort keys dense (0..n) so diffs only show moves people actually made. */
function normalise(d: MenuSnapshot) {
  d.categories.sort((a, b) => a.sort - b.sort).forEach((c, i) => (c.sort = i));
  const sections = new Map<string | null, SnapshotItem[]>();
  for (const i of d.items) sections.set(i.categoryId, [...(sections.get(i.categoryId) ?? []), i]);
  for (const list of sections.values()) list.sort((a, b) => a.sort - b.sort).forEach((it, n) => (it.sort = n));
  d.items.sort((a, b) => a.sort - b.sort);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
