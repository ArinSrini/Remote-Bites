import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { CampusEdge, CampusNode, Eta } from '@remote-bites/contracts';
import { DB, type Db } from '../../infra/db.js';
import { EVENTS, type EventBus } from '../../infra/events.js';
import { REDIS } from '../../infra/infra.module.js';
import { buildGraph, simulateKitchen, updateFactor, walkSeconds, type Graph, type KitchenOrder, type KitchenTask } from './engine.js';

interface CampusCache {
  graph: Graph;
  nodes: CampusNode[];
  edges: CampusEdge[];
  loadedAt: number;
}

interface ActiveRow {
  id: string;
  status: KitchenOrder['status'];
  placed_at: Date | null;
  prep_started_at: Date | null;
  pickup_slot: Date | null;
  from_node_id: string | null;
  user_id: string;
  eta: Eta | null;
  [key: string]: unknown;
}

/** Ready-time changes smaller than this aren't worth a push to the diner's phone. */
const ETA_NOISE_MS = 30_000;
/** How long menus may share one picture of a kitchen's queue. Order changes refresh it at once. */
const KITCHEN_TTL_MS = 2_000;

interface KitchenState {
  outlet: { id: string; venue_id: string; node_id: string; stations: Record<string, number> };
  rows: ActiveRow[];
  orders: KitchenOrder[];
  factor: number;
  quotes: Map<string, { readyAtMs: number; readyLateMs: number; queueAhead: number }>;
}

/** Glue between the pure ETA engine and live data. */
@Injectable()
export class EtaService {
  private readonly campus = new Map<string, CampusCache>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(EVENTS) private readonly events: EventBus,
  ) {}

  /** Forget the cached walking graph after an admin edits the campus map. */
  invalidateCampus(venueId: string): void {
    this.campus.delete(venueId);
  }

  async campusFor(venueId: string): Promise<CampusCache> {
    const cached = this.campus.get(venueId);
    if (cached && Date.now() - cached.loadedAt < 60_000) return cached;
    const nodes = await this.db.query<CampusNode & { [k: string]: unknown }>(
      'select id, label, kind, x, y from campus_nodes where venue_id = $1 order by label',
      [venueId],
    );
    const edges = (
      await this.db.query<{ from_node: string; to_node: string; walk_seconds: number }>(
        'select from_node, to_node, walk_seconds from campus_edges where venue_id = $1',
        [venueId],
      )
    ).map((e) => ({ from: e.from_node, to: e.to_node, walkSeconds: e.walk_seconds }));
    const entry = { graph: buildGraph(edges), nodes, edges, loadedAt: Date.now() };
    this.campus.set(venueId, entry);
    return entry;
  }

  async walk(venueId: string, from: string | null, to: string): Promise<number> {
    if (!from) return 0;
    const { graph } = await this.campusFor(venueId);
    return walkSeconds(graph, from, to) ?? 0;
  }

  async factor(outletId: string): Promise<number> {
    return Number((await this.redis.get(`eta:factor:${outletId}`)) ?? 1);
  }

  /** Feed back how long an order really took, so the next estimate is better. */
  async learn(outletId: string, expectedMs: number, actualMs: number): Promise<void> {
    const next = updateFactor(await this.factor(outletId), expectedMs, actualMs);
    await this.redis.set(`eta:factor:${outletId}`, next.toFixed(3));
  }

  private async outletInfo(outletId: string) {
    return this.db.one<{ id: string; venue_id: string; node_id: string; stations: Record<string, number> }>(
      'select id, venue_id, node_id, stations from outlets where id = $1',
      [outletId],
    );
  }

  private async activeOrders(outletId: string): Promise<{ rows: ActiveRow[]; tasks: Map<string, KitchenTask[]> }> {
    const rows = await this.db.query<ActiveRow>(
      `select id, status, placed_at, prep_started_at, pickup_slot, from_node_id, user_id, eta
         from orders where outlet_id = $1 and status in ('PLACED','ACCEPTED','PREPARING')`,
      [outletId],
    );
    const tasks = new Map<string, KitchenTask[]>();
    if (rows.length > 0) {
      const lines = await this.db.query<{ order_id: string; qty: number; prep_seconds: number; station: string }>(
        'select order_id, qty, prep_seconds, station from order_lines where order_id = any($1::uuid[])',
        [rows.map((r) => r.id)],
      );
      for (const l of lines) {
        const list = tasks.get(l.order_id) ?? [];
        for (let i = 0; i < l.qty; i++) list.push({ station: l.station, seconds: l.prep_seconds });
        tasks.set(l.order_id, list);
      }
    }
    return { rows, tasks };
  }

  private toKitchen(rows: ActiveRow[], tasks: Map<string, KitchenTask[]>): KitchenOrder[] {
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      placedAtMs: (r.placed_at ?? new Date()).getTime(),
      prepStartedAtMs: r.prep_started_at?.getTime() ?? null,
      pickupSlotMs: r.pickup_slot?.getTime() ?? null,
      tasks: tasks.get(r.id) ?? [],
    }));
  }

  private toEta(readyAtMs: number, readyLateMs: number, walk: number, queueAhead: number): Eta {
    return {
      readyAt: new Date(readyAtMs).toISOString(),
      readyAtLate: new Date(readyLateMs).toISOString(),
      walkSeconds: walk,
      leaveAt: new Date(readyAtMs - walk * 1000).toISOString(),
      queueAhead,
    };
  }

  private readonly recomputing = new Map<string, { again: boolean; done: Promise<void> }>();

  /**
   * One shared, short-lived picture of each kitchen's queue. During a rush
   * hundreds of menus quote the same counter every second; they share one
   * database read and one simulation instead of each replaying the queue.
   * Any order change at the counter replaces it immediately (see recomputeOnce).
   */
  private readonly kitchens = new Map<string, Promise<KitchenState | null>>();

  private kitchen(outletId: string): Promise<KitchenState | null> {
    const cached = this.kitchens.get(outletId);
    if (cached) return cached;
    const load = this.loadKitchen(outletId);
    this.kitchens.set(outletId, load);
    // Expire after a short window; a failed load is forgotten at once.
    load.then(
      () => setTimeout(() => this.kitchens.get(outletId) === load && this.kitchens.delete(outletId), KITCHEN_TTL_MS).unref?.(),
      () => this.kitchens.delete(outletId),
    );
    return load;
  }

  private async loadKitchen(outletId: string): Promise<KitchenState | null> {
    const outlet = await this.outletInfo(outletId);
    if (!outlet) return null;
    const { rows, tasks } = await this.activeOrders(outletId);
    return { outlet, rows, orders: this.toKitchen(rows, tasks), factor: await this.factor(outletId), quotes: new Map() };
  }

  /**
   * Re-estimate every live order at an outlet and push the times that moved.
   * Coalesced per outlet: during a rush, payments that land while a recompute
   * is running trigger one more pass, not one each.
   */
  recomputeOutlet(outletId: string): Promise<void> {
    const running = this.recomputing.get(outletId);
    if (running) {
      running.again = true;
      return running.done;
    }
    const state = { again: false, done: Promise.resolve() };
    state.done = (async () => {
      try {
        do {
          state.again = false;
          await this.recomputeOnce(outletId);
        } while (state.again);
      } finally {
        this.recomputing.delete(outletId);
      }
    })();
    this.recomputing.set(outletId, state);
    return state.done;
  }

  private async recomputeOnce(outletId: string): Promise<void> {
    // The queue just changed: load it fresh and hand the new picture to every quote.
    const fresh = this.loadKitchen(outletId);
    this.kitchens.set(outletId, fresh);
    fresh.then(
      () => setTimeout(() => this.kitchens.get(outletId) === fresh && this.kitchens.delete(outletId), KITCHEN_TTL_MS).unref?.(),
      () => this.kitchens.delete(outletId),
    );
    const k = await fresh;
    if (!k || k.rows.length === 0) return;
    const { outlet, rows } = k;
    const now = Date.now();
    const est = simulateKitchen(k.orders, outlet.stations, now, k.factor);
    const walks = new Map<string | null, number>();
    const changed: { id: string; eta: Eta }[] = [];
    for (const row of rows) {
      const e = est.get(row.id);
      if (!e) continue;
      if (!walks.has(row.from_node_id)) walks.set(row.from_node_id, await this.walk(outlet.venue_id, row.from_node_id, outlet.node_id));
      const eta = this.toEta(e.readyAtMs, e.readyLateMs, walks.get(row.from_node_id)!, e.queueAhead);
      // Only tell diners about moves they'd notice; most orders keep their time when a new one queues behind them.
      const prev = row.eta;
      const moved =
        !prev ||
        Math.abs(new Date(prev.readyAt).getTime() - e.readyAtMs) >= ETA_NOISE_MS ||
        prev.queueAhead !== eta.queueAhead ||
        prev.walkSeconds !== eta.walkSeconds;
      if (moved) changed.push({ id: row.id, eta });
    }
    if (!changed.length) return;
    await this.db.query(
      `update orders o set eta = v.eta from unnest($1::uuid[], $2::jsonb[]) as v(id, eta) where o.id = v.id`,
      [changed.map((c) => c.id), changed.map((c) => JSON.stringify(c.eta))],
    );
    await this.events.publishMany(changed.map((c) => ({ type: 'order.eta' as const, orderId: c.id, eta: c.eta })));
  }


  /** What would an order like this get if placed now? Used by the cart and home screens. */
  async quote(outletId: string, newTasks: KitchenTask[], fromNode: string | null, pickupSlotMs: number | null = null): Promise<Eta> {
    const k = await this.kitchen(outletId);
    if (!k) throw new Error('unknown outlet');
    // Menus quote the same "typical order" for everyone; simulate it once per snapshot.
    const key = `${pickupSlotMs ?? ''}|${newTasks.map((t) => `${t.station}:${t.seconds}`).join(',')}`;
    let e = k.quotes.get(key);
    if (!e) {
      const now = Date.now();
      const probe: KitchenOrder = { id: '__quote__', status: 'PLACED', placedAtMs: now, prepStartedAtMs: null, pickupSlotMs, tasks: newTasks };
      e = simulateKitchen([...k.orders, probe], k.outlet.stations, now, k.factor).get('__quote__')!;
      if (k.quotes.size < 200) k.quotes.set(key, e);
    }
    const walk = await this.walk(k.outlet.venue_id, fromNode, k.outlet.node_id);
    return this.toEta(e.readyAtMs, e.readyLateMs, walk, e.queueAhead);
  }

}
