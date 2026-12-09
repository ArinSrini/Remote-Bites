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
  [key: string]: unknown;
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
      `select id, status, placed_at, prep_started_at, pickup_slot, from_node_id, user_id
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

  /** Re-estimate every live order at an outlet and push the new times to diners. */
  async recomputeOutlet(outletId: string): Promise<void> {
    const outlet = await this.outletInfo(outletId);
    if (!outlet) return;
    const { rows, tasks } = await this.activeOrders(outletId);
    if (rows.length === 0) return;
    const now = Date.now();
    const est = simulateKitchen(this.toKitchen(rows, tasks), outlet.stations, now, await this.factor(outletId));
    for (const row of rows) {
      const e = est.get(row.id);
      if (!e) continue;
      const walk = await this.walk(outlet.venue_id, row.from_node_id, outlet.node_id);
      const eta = this.toEta(e.readyAtMs, e.readyLateMs, walk, e.queueAhead);
      await this.db.query('update orders set eta = $2 where id = $1', [row.id, JSON.stringify(eta)]);
      await this.events.publish({ type: 'order.eta', orderId: row.id, eta });
    }
  }

  /** What would an order like this get if placed now? Used by the cart and home screens. */
  async quote(outletId: string, newTasks: KitchenTask[], fromNode: string | null, pickupSlotMs: number | null = null): Promise<Eta> {
    const outlet = await this.outletInfo(outletId);
    if (!outlet) throw new Error('unknown outlet');
    const { rows, tasks } = await this.activeOrders(outletId);
    const now = Date.now();
    const probe: KitchenOrder = {
      id: '__quote__',
      status: 'PLACED',
      placedAtMs: now,
      prepStartedAtMs: null,
      pickupSlotMs,
      tasks: newTasks,
    };
    const est = simulateKitchen([...this.toKitchen(rows, tasks), probe], outlet.stations, now, await this.factor(outletId));
    const e = est.get('__quote__')!;
    const walk = await this.walk(outlet.venue_id, fromNode, outlet.node_id);
    return this.toEta(e.readyAtMs, e.readyLateMs, walk, e.queueAhead);
  }
}
