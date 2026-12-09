import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type Brand,
  type Closure,
  type FoodType,
  itemWindow,
  localTime,
  openState,
  type OutletHours,
  type MenuItem,
  type Outlet,
  SLOT_MINUTES,
  slotStartOf,
  type SlotSnapshot,
  type StockSnapshot,
  type Venue,
} from '@remote-bites/contracts';
import { DB, type Db } from '../../infra/db.js';
import { EtaService } from '../eta/eta.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { mediaUrl } from '../media/media.service.js';

export type OutletRow = {
  id: string;
  venue_id: string;
  node_id: string;
  name: string;
  brand: Brand;
  tagline: string;
  description: string;
  slot_capacity: number;
  stations: Record<string, number>;
  is_open: boolean;
  is_active: boolean;
  paused_until: Date | null;
  image_key: string;
  published_version: number | null;
  // Joined by OUTLET_SELECT
  timezone?: string;
  hours?: OutletHours[];
  closures?: Closure[];
  media_key?: string | null;
  [key: string]: unknown;
};

export type ItemRow = {
  id: string;
  outlet_id: string;
  category_id: string | null;
  name: string;
  description: string;
  price_paise: number;
  image_key: string;
  stock_mode: 'batch' | 'made_to_order';
  prep_seconds: number;
  station: string;
  veg: boolean;
  food_type: FoodType;
  tags: string[];
  options: MenuItem['options'];
  is_available: boolean;
  available_from: string | null;
  available_until: string | null;
  archived_at: Date | null;
  sort: number;
  // Joined by ITEM_SELECT
  media_key?: string | null;
  media_cutout?: boolean | null;
  timezone?: string;
  [key: string]: unknown;
};

/** Outlets with their hours, closures, time zone and cover photo. Alias `o`. */
export const OUTLET_SELECT = `
  select o.*, v.timezone,
    coalesce((select json_agg(json_build_object('weekday', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'), 'closes', to_char(h.closes, 'HH24:MI'))
                              order by h.weekday, h.opens) from outlet_hours h where h.outlet_id = o.id), '[]'::json) as hours,
    coalesce((select json_agg(json_build_object('id', c.id, 'startsOn', c.starts_on, 'endsOn', c.ends_on, 'reason', c.reason))
                from outlet_closures c where c.outlet_id = o.id and c.ends_on >= current_date - 1), '[]'::json) as closures,
    (select coalesce(md.cutout_key, md.original_key) from media md where md.id = o.media_id) as media_key
  from outlets o join venues v on v.id = o.venue_id`;

/** Menu items with their photo and serving window. Alias `m`. */
export const ITEM_SELECT = `
  select m.*,
    coalesce(md.cutout_key, md.original_key) as media_key, md.cutout_key is not null as media_cutout, v.timezone
  from menu_items m
  join outlets mo on mo.id = m.outlet_id join venues v on v.id = mo.venue_id
  left join media md on md.id = m.media_id`;

const DEFAULT_TZ = 'Asia/Kolkata';
const shortClock = (d: Date, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(d);

export const toOutlet = (o: OutletRow, now = new Date()): Outlet & { pausedUntil: string | null; isActive: boolean } => {
  const tz = o.timezone ?? DEFAULT_TZ;
  const paused = o.paused_until && o.paused_until > now ? o.paused_until : null;
  const hours = openState(o.hours ?? [], o.closures ?? [], localTime(now, tz));
  const isOpen = o.is_active && o.is_open && !paused && hours.open;
  const statusNote = !o.is_active
    ? 'Coming soon'
    : !o.is_open
      ? 'Closed by the kitchen'
      : !hours.open
        ? hours.note
        : paused
          ? `Paused · back ${shortClock(paused, tz)}`
          : hours.note;
  return {
    id: o.id,
    venueId: o.venue_id,
    nodeId: o.node_id,
    name: o.name,
    brand: o.brand,
    tagline: o.tagline,
    description: o.description ?? '',
    slotCapacity: o.slot_capacity,
    isOpen,
    statusNote,
    imageKey: o.image_key,
    imageUrl: mediaUrl(o.media_key),
    pausedUntil: paused ? paused.toISOString() : null,
    isActive: o.is_active,
  };
};

export const toItem = (i: ItemRow, now = new Date()): MenuItem => {
  const from = i.available_from?.slice(0, 5) ?? null;
  const until = i.available_until?.slice(0, 5) ?? null;
  const win = itemWindow(from, until, localTime(now, i.timezone ?? DEFAULT_TZ));
  return {
    id: i.id,
    outletId: i.outlet_id,
    categoryId: i.category_id ?? null,
    name: i.name,
    description: i.description,
    pricePaise: i.price_paise,
    imageKey: i.image_key,
    imageUrl: mediaUrl(i.media_key),
    imageCutout: Boolean(i.media_cutout),
    stockMode: i.stock_mode,
    prepSeconds: i.prep_seconds,
    station: i.station,
    veg: i.food_type ? i.food_type === 'veg' : i.veg,
    foodType: i.food_type ?? (i.veg ? 'veg' : 'non_veg'),
    tags: i.tags ?? [],
    options: i.options ?? [],
    isAvailable: i.is_available,
    availableFrom: from,
    availableUntil: until,
    availableNow: win.available,
    windowNote: win.note,
  };
};

@Injectable()
export class CatalogService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly inventory: InventoryService,
    private readonly eta: EtaService,
  ) {}

  async venue(slug: string) {
    const v = await this.db.one<{ id: string; slug: string; name: string; city: string; timezone: string }>(
      'select id, slug, name, city, timezone from venues where slug = $1',
      [slug],
    );
    if (!v) throw new NotFoundException({ error: 'unknown_venue', message: 'That campus is not on Remote Bites yet.' });
    const campus = await this.eta.campusFor(v.id);
    const venue: Venue = { id: v.id, slug: v.slug, name: v.name, city: v.city, timezone: v.timezone };
    return { venue, nodes: campus.nodes, edges: campus.edges };
  }

  async brands() {
    const rows = await this.db.query<{ slug: string; name: string; description: string; builtin: boolean; key: string | null }>(
      `select b.slug, b.name, b.description, b.builtin, coalesce(m.cutout_key, m.original_key) as key
         from brands b left join media m on m.id = b.wordmark_media_id order by b.sort, b.name`,
    );
    return rows.map((r) => ({ slug: r.slug, name: r.name, description: r.description, builtin: r.builtin, wordmarkUrl: mediaUrl(r.key) }));
  }

  async outletRow(id: string): Promise<OutletRow> {
    const o = await this.db.one<OutletRow>(`${OUTLET_SELECT} where o.id = $1`, [id]);
    if (!o) throw new NotFoundException({ error: 'unknown_outlet', message: 'That counter does not exist.' });
    return o;
  }

  async items(outletId: string): Promise<ItemRow[]> {
    return this.db.query<ItemRow>(
      `${ITEM_SELECT} left join menu_categories mc on mc.id = m.category_id
        where m.outlet_id = $1 and m.archived_at is null order by mc.sort nulls last, m.sort, m.name`,
      [outletId],
    );
  }

  /** Live menu sections, in order. */
  async categories(outletId: string) {
    return this.db.query<{ id: string; name: string; description: string; sort: number }>(
      'select id, name, description, sort from menu_categories where outlet_id = $1 and archived_at is null order by sort, name',
      [outletId],
    );
  }

  async stockFor(items: ItemRow[]): Promise<Record<string, StockSnapshot>> {
    const batch = items.filter((i) => i.stock_mode === 'batch').map((i) => i.id);
    await this.inventory.ensureStocked(batch);
    const snaps = await this.inventory.snapshots(batch);
    return Object.fromEntries(snaps.map((s) => [s.itemId, s]));
  }

  /** The next N pickup slots and how full the kitchen is in each. */
  async slots(outlet: OutletRow, count = 9): Promise<SlotSnapshot[]> {
    const first = slotStartOf(new Date()).getTime();
    const starts = Array.from({ length: count }, (_, i) => first + i * SLOT_MINUTES * 60_000);
    return this.inventory.slotUsage(outlet.id, starts, outlet.slot_capacity);
  }

  /** A typical order's prep time here, for cards that say "12 min prep". */
  private typicalTasks(items: ItemRow[]) {
    const preps = items.filter((i) => i.is_available).map((i) => i.prep_seconds).sort((a, b) => a - b);
    const median = preps[Math.floor(preps.length / 2)] ?? 0;
    const station = items.find((i) => i.prep_seconds === median)?.station ?? 'counter';
    return [{ station, seconds: median }];
  }

  async outletDetail(id: string, fromNode: string | null) {
    const row = await this.outletRow(id);
    const items = await this.items(id);
    const [stock, slots, eta, categories] = await Promise.all([
      this.stockFor(items),
      this.slots(row),
      this.eta.quote(id, this.typicalTasks(items), fromNode),
      this.categories(id),
    ]);
    const now = new Date();
    return {
      outlet: toOutlet(row, now),
      categories: categories.map(({ sort: _sort, ...c }) => c),
      items: items.map((i) => toItem(i, now)),
      stock,
      slots,
      eta,
    };
  }

  async item(id: string) {
    const row = await this.db.one<ItemRow>(`${ITEM_SELECT} where m.id = $1 and m.archived_at is null`, [id]);
    if (!row) throw new NotFoundException({ error: 'unknown_item', message: 'That item is no longer on the menu.' });
    const outlet = await this.outletRow(row.outlet_id);
    const stock = row.stock_mode === 'batch' ? (await this.stockFor([row]))[row.id] ?? null : null;
    return { item: toItem(row), outlet: toOutlet(outlet), stock, slots: await this.slots(outlet) };
  }

  /** Home feed: every counter with live prep and walk times, plus ready-now items. */
  async home(venueId: string, fromNode: string | null) {
    const outlets = await this.db.query<OutletRow>(`${OUTLET_SELECT} where o.venue_id = $1 and o.is_active order by o.sort, o.name`, [venueId]);
    const cards = await Promise.all(
      outlets.map(async (o) => {
        const items = await this.items(o.id);
        const eta = o.brand === 'prints' ? null : await this.eta.quote(o.id, this.typicalTasks(items), fromNode);
        const walk = await this.eta.walk(venueId, fromNode, o.node_id);
        return {
          outlet: toOutlet(o),
          eta,
          walkSeconds: walk,
          highlights: items.slice(0, 3).map((i) => i.name),
          heroImage: items[0]?.image_key ?? o.image_key,
          heroImageUrl: mediaUrl(o.media_key) ?? mediaUrl(items.find((i) => i.media_cutout)?.media_key),
        };
      }),
    );
    const instaOutletIds = outlets.filter((o) => o.brand === 'insta').map((o) => o.id);
    const insta = instaOutletIds.length
      ? await this.db.query<ItemRow>(
          `${ITEM_SELECT} where m.outlet_id = any($1::uuid[]) and m.is_available and m.archived_at is null order by m.sort limit 8`,
          [instaOutletIds],
        )
      : [];
    const stock = await this.stockFor(insta);
    return { outlets: cards, readyNow: insta.map((i) => ({ item: toItem(i), stock: stock[i.id] ?? null })) };
  }

  async many(venueId: string, ids: string[]) {
    const rows = await this.db.query<ItemRow & { outlet_name: string }>(
      `select x.*, o.name as outlet_name from (${ITEM_SELECT}) x join outlets o on o.id = x.outlet_id
        where o.venue_id = $1 and o.is_active and x.archived_at is null and x.id = any($2::uuid[])`,
      [venueId, ids],
    );
    const stock = await this.stockFor(rows);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => {
      const r = byId.get(id);
      return r ? [{ item: toItem(r), outletName: r.outlet_name, stock: stock[r.id] ?? null }] : [];
    });
  }

  async search(venueId: string, q: string) {
    const term = `%${q.trim().toLowerCase()}%`;
    const rows = await this.db.query<ItemRow & { outlet_name: string }>(
      `select x.*, o.name as outlet_name from (${ITEM_SELECT}) x join outlets o on o.id = x.outlet_id
        where o.venue_id = $1 and o.is_active and x.archived_at is null
          and (lower(x.name) like $2 or lower(x.description) like $2 or lower(o.name) like $2 or exists (select 1 from unnest(x.tags) t where lower(t) like $2))
        order by x.is_available desc, x.name limit 30`,
      [venueId, term],
    );
    const stock = await this.stockFor(rows);
    return rows.map((r) => ({ item: toItem(r), outletName: r.outlet_name, stock: stock[r.id] ?? null }));
  }
}
