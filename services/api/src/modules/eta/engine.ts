/**
 * ETA engine: pure functions, no I/O.
 *
 * Two questions, answered separately and then combined:
 *   1. When will the kitchen finish my order?   -> simulateKitchen()
 *   2. How long is my walk to the counter?       -> walkSeconds()
 *   leaveAt = readyAt - walk
 */

import type { CampusEdge } from '@remote-bites/contracts';

// ── Walking: Dijkstra over the campus graph ─────────────────────────────────

export type Graph = Map<string, { to: string; w: number }[]>;

export function buildGraph(edges: CampusEdge[]): Graph {
  const g: Graph = new Map();
  const add = (a: string, b: string, w: number) => {
    if (!g.has(a)) g.set(a, []);
    g.get(a)!.push({ to: b, w });
  };
  for (const e of edges) {
    add(e.from, e.to, e.walkSeconds);
    add(e.to, e.from, e.walkSeconds);
  }
  return g;
}

/** Shortest walk in seconds between two places, or null if unreachable. */
export function walkSeconds(g: Graph, from: string, to: string): number | null {
  if (from === to) return 0;
  const dist = new Map<string, number>([[from, 0]]);
  const done = new Set<string>();
  // The campus graph has tens of nodes; a linear scan beats a heap here.
  while (true) {
    let current: string | null = null;
    let best = Infinity;
    for (const [node, d] of dist) {
      if (!done.has(node) && d < best) {
        best = d;
        current = node;
      }
    }
    if (current === null) return null;
    if (current === to) return best;
    done.add(current);
    for (const { to: next, w } of g.get(current) ?? []) {
      const nd = best + w;
      if (nd < (dist.get(next) ?? Infinity)) dist.set(next, nd);
    }
  }
}

// ── Kitchen: list-scheduling simulation of the live queue ───────────────────

export interface KitchenTask {
  station: string;
  seconds: number;
}

export interface KitchenOrder {
  id: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING';
  /** When the order entered the queue (payment confirmed). */
  placedAtMs: number;
  /** When cooking started, if it has. */
  prepStartedAtMs: number | null;
  /** Requested pickup slot start; the kitchen won't start much earlier than needed. */
  pickupSlotMs: number | null;
  tasks: KitchenTask[];
}

export interface KitchenEstimate {
  readyAtMs: number;
  readyLateMs: number;
  queueAhead: number;
}

/** Time to bag an order and put it on the counter once the last item is done. */
export const PACK_SECONDS = 45;

/**
 * Simulate the kitchen as a set of stations, each with N parallel cooks
 * (tawa x2, fryer x1, ...). Orders are served in queue order; each item goes to
 * the earliest-free cook at its station. Items already cooking count only their
 * remaining time. `factor` is this kitchen's learned speed (1.2 = runs 20% slow).
 *
 * The pessimistic estimate widens with how far out the estimate is, so the app
 * can say "1:08 to 1:12" instead of pretending to be exact.
 */
export function simulateKitchen(
  orders: KitchenOrder[],
  stations: Record<string, number>,
  nowMs: number,
  factor = 1,
): Map<string, KitchenEstimate> {
  const cooks = new Map<string, number[]>();
  for (const [station, n] of Object.entries(stations)) cooks.set(station, Array(Math.max(1, n)).fill(nowMs));
  const cooksFor = (station: string) => {
    if (!cooks.has(station)) cooks.set(station, [nowMs]);
    return cooks.get(station)!;
  };

  const startOf = (o: KitchenOrder) => {
    if (!o.pickupSlotMs || o.status === 'PREPARING') return nowMs;
    // Scheduled orders start just early enough, so they don't block the lunch rush.
    const totalPrep = o.tasks.reduce((s, t) => s + t.seconds, 0) * factor * 1000;
    return Math.max(nowMs, o.pickupSlotMs - totalPrep - 60_000);
  };
  const rank = (o: KitchenOrder) => (o.status === 'PREPARING' ? 0 : 1);
  const queue = orders
    .map((o) => ({ o, start: startOf(o) }))
    .sort(
      (a, b) =>
        rank(a.o) - rank(b.o) ||
        a.start - b.start ||
        (a.o.prepStartedAtMs ?? a.o.placedAtMs) - (b.o.prepStartedAtMs ?? b.o.placedAtMs),
    );

  const out = new Map<string, KitchenEstimate>();
  queue.forEach(({ o: order, start: earliestStart }, position) => {
    let lastEnd = earliestStart;
    for (const task of order.tasks) {
      let ms = task.seconds * factor * 1000;
      if (order.status === 'PREPARING' && order.prepStartedAtMs) {
        ms = Math.max(30_000, ms - (nowMs - order.prepStartedAtMs));
      }
      if (ms <= 0) continue;
      const pool = cooksFor(task.station);
      let idx = 0;
      for (let i = 1; i < pool.length; i++) if (pool[i]! < pool[idx]!) idx = i;
      const start = Math.max(pool[idx]!, earliestStart);
      const end = start + ms;
      pool[idx] = end;
      lastEnd = Math.max(lastEnd, end);
    }

    let readyAtMs = lastEnd + PACK_SECONDS * 1000;
    if (order.pickupSlotMs) readyAtMs = Math.max(readyAtMs, order.pickupSlotMs);
    const spread = Math.max(60_000, (readyAtMs - nowMs) * 0.3);
    out.set(order.id, { readyAtMs, readyLateMs: readyAtMs + spread, queueAhead: position });
  });
  return out;
}

/** Exponentially weighted update of a kitchen's speed factor from one finished order. */
export function updateFactor(previous: number, expectedMs: number, actualMs: number, alpha = 0.2): number {
  if (expectedMs <= 0 || actualMs <= 0) return previous;
  const observed = actualMs / expectedMs;
  const next = (1 - alpha) * previous + alpha * observed;
  return Math.min(2.5, Math.max(0.5, next));
}

// ── Where should a new counter go? ──────────────────────────────────────────

export interface SpotSuggestion {
  nodeId: string;
  /** Average walk to the nearest food from classrooms and hostels if a counter opened here. */
  avgWalkSeconds: number;
  /** How many seconds that saves on average versus today. */
  savesSeconds: number;
}

/**
 * Rank places for a new food counter by how much they shorten the average
 * walk to food from where people are (blocks and hostels, hostels weighted
 * more because that's where late-night demand comes from).
 */
export function suggestSpots(
  g: Graph,
  demand: { id: string; weight: number }[],
  existingFood: string[],
  candidates: string[],
): { currentAvgSeconds: number | null; suggestions: SpotSuggestion[] } {
  const totalWeight = demand.reduce((s, d) => s + d.weight, 0);
  if (!totalWeight) return { currentAvgSeconds: null, suggestions: [] };
  const UNREACHABLE = 30 * 60;
  const nearest = (d: string, food: string[]) =>
    food.reduce((best, f) => Math.min(best, walkSeconds(g, d, f) ?? UNREACHABLE), food.length ? Infinity : UNREACHABLE);
  const current = demand.map((d) => nearest(d.id, existingFood));
  const avg = (vals: number[]) => vals.reduce((s, v, i) => s + v * demand[i]!.weight, 0) / totalWeight;
  const currentAvg = avg(current);
  const suggestions = candidates
    .map((c) => {
      const withC = demand.map((d, i) => Math.min(current[i]!, walkSeconds(g, d.id, c) ?? UNREACHABLE));
      const a = avg(withC);
      return { nodeId: c, avgWalkSeconds: Math.round(a), savesSeconds: Math.round(currentAvg - a) };
    })
    .sort((a, b) => b.savesSeconds - a.savesSeconds || a.avgWalkSeconds - b.avgWalkSeconds);
  return { currentAvgSeconds: Math.round(currentAvg), suggestions };
}
