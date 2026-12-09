import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type Brand,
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

export interface OutletRow {
  id: string;
  venue_id: string;
  node_id: string;
  name: string;
  brand: Brand;
  tagline: string;
  slot_capacity: number;
  stations: Record<string, number>;
  is_open: boolean;
  paused_until: Date | null;
  image_key: string;
  [key: string]: unknown;
}

export interface ItemRow {
  id: string;
  outlet_id: string;
  name: string;
  description: string;
  price_paise: number;
  image_key: string;
  stock_mode: 'batch' | 'made_to_order';
  prep_seconds: number;
  station: string;
  veg: boolean;
  options: MenuItem['options'];
  is_available: boolean;
  [key: string]: unknown;
}

export const toOutlet = (o: OutletRow): Outlet & { pausedUntil: string | null } => ({
  id: o.id,
  venueId: o.venue_id,
  nodeId: o.node_id,
  name: o.name,
  brand: o.brand,
  tagline: o.tagline,
  slotCapacity: o.slot_capacity,
  isOpen: o.is_open && (!o.paused_until || o.paused_until < new Date()),
  imageKey: o.image_key,
  pausedUntil: o.paused_until && o.paused_until > new Date() ? o.paused_until.toISOString() : null,
});

export const toItem = (i: ItemRow): MenuItem => ({
  id: i.id,
  outletId: i.outlet_id,
  name: i.name,
  description: i.description,
  pricePaise: i.price_paise,
  imageKey: i.image_key,
  stockMode: i.stock_mode,
  prepSeconds: i.prep_seconds,
  station: i.station,
  veg: i.veg,
  options: i.options ?? [],
  isAvailable: i.is_available,
});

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

  async outletRow(id: string): Promise<OutletRow> {
    const o = await this.db.one<OutletRow>('select * from outlets where id = $1', [id]);
    if (!o) throw new NotFoundException({ error: 'unknown_outlet', message: 'That counter does not exist.' });
    return o;
  }

  async items(outletId: string): Promise<ItemRow[]> {
    return this.db.query<ItemRow>('select * from menu_items where outlet_id = $1 order by sort, name', [outletId]);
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
    const [stock, slots, eta] = await Promise.all([
      this.stockFor(items),
      this.slots(row),
      this.eta.quote(id, this.typicalTasks(items), fromNode),
    ]);
    return { outlet: toOutlet(row), items: items.map(toItem), stock, slots, eta };
  }

  async item(id: string) {
    const row = await this.db.one<ItemRow>('select * from menu_items where id = $1', [id]);
    if (!row) throw new NotFoundException({ error: 'unknown_item', message: 'That item is no longer on the menu.' });
    const outlet = await this.outletRow(row.outlet_id);
    const stock = row.stock_mode === 'batch' ? (await this.stockFor([row]))[row.id] ?? null : null;
    return { item: toItem(row), outlet: toOutlet(outlet), stock, slots: await this.slots(outlet) };
  }

  /** Home feed: every counter with live prep and walk times, plus ready-now items. */
  async home(venueId: string, fromNode: string | null) {
    const outlets = await this.db.query<OutletRow>('select * from outlets where venue_id = $1 order by sort, name', [venueId]);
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
        };
      }),
    );
    const instaOutletIds = outlets.filter((o) => o.brand === 'insta').map((o) => o.id);
    const insta = instaOutletIds.length
      ? await this.db.query<ItemRow>(
          'select * from menu_items where outlet_id = any($1::uuid[]) and is_available order by sort limit 8',
          [instaOutletIds],
        )
      : [];
    const stock = await this.stockFor(insta);
    return { outlets: cards, readyNow: insta.map((i) => ({ item: toItem(i), stock: stock[i.id] ?? null })) };
  }

  async search(venueId: string, q: string) {
    const term = `%${q.trim().toLowerCase()}%`;
    const rows = await this.db.query<ItemRow & { outlet_name: string }>(
      `select m.*, o.name as outlet_name from menu_items m join outlets o on o.id = m.outlet_id
        where o.venue_id = $1 and (lower(m.name) like $2 or lower(m.description) like $2 or lower(o.name) like $2)
        order by m.is_available desc, m.name limit 30`,
      [venueId, term],
    );
    const stock = await this.stockFor(rows);
    return rows.map((r) => ({ item: toItem(r), outletName: r.outlet_name, stock: stock[r.id] ?? null }));
  }
}
