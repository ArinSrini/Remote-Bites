import { describe, expect, it } from 'vitest';
import { buildGraph, simulateKitchen, suggestSpots, updateFactor, walkSeconds, type KitchenOrder } from '../src/modules/eta/engine.js';

describe('campus walking graph', () => {
  const g = buildGraph([
    { from: 'ab1', to: 'quad', walkSeconds: 120 },
    { from: 'quad', to: 'gymkhana', walkSeconds: 240 },
    { from: 'ab1', to: 'gymkhana', walkSeconds: 600 },
    { from: 'quad', to: 'ab2', walkSeconds: 180 },
  ]);

  it('takes the shortest path, in either direction', () => {
    expect(walkSeconds(g, 'ab1', 'gymkhana')).toBe(360);
    expect(walkSeconds(g, 'gymkhana', 'ab1')).toBe(360);
    expect(walkSeconds(g, 'ab2', 'gymkhana')).toBe(420);
    expect(walkSeconds(g, 'ab1', 'ab1')).toBe(0);
  });

  it('returns null for places it cannot reach', () => {
    expect(walkSeconds(g, 'ab1', 'nowhere')).toBeNull();
  });
});

describe('kitchen queue simulation', () => {
  const now = Date.UTC(2026, 11, 9, 7, 30);
  const order = (id: string, minsAgo: number, tasks: KitchenOrder['tasks'], extra: Partial<KitchenOrder> = {}): KitchenOrder => ({
    id,
    status: 'PLACED',
    placedAtMs: now - minsAgo * 60_000,
    prepStartedAtMs: null,
    pickupSlotMs: null,
    tasks,
    ...extra,
  });

  it('queues dosas behind each other on a single tawa', () => {
    const est = simulateKitchen(
      [order('a', 3, [{ station: 'tawa', seconds: 300 }]), order('b', 1, [{ station: 'tawa', seconds: 300 }])],
      { tawa: 1 },
      now,
    );
    expect(est.get('a')!.readyAtMs).toBe(now + 300_000 + 45_000);
    expect(est.get('b')!.readyAtMs).toBe(now + 600_000 + 45_000);
    expect(est.get('b')!.queueAhead).toBe(1);
  });

  it('uses parallel cooks and parallel stations', () => {
    const est = simulateKitchen(
      [
        order('a', 3, [{ station: 'tawa', seconds: 300 }]),
        order('b', 2, [{ station: 'tawa', seconds: 300 }, { station: 'counter', seconds: 60 }]),
      ],
      { tawa: 2, counter: 1 },
      now,
    );
    expect(est.get('b')!.readyAtMs).toBe(now + 300_000 + 45_000);
  });

  it('counts only the remaining time for orders already cooking', () => {
    const est = simulateKitchen(
      [order('a', 6, [{ station: 'tawa', seconds: 300 }], { status: 'PREPARING', prepStartedAtMs: now - 200_000 })],
      { tawa: 1 },
      now,
    );
    expect(est.get('a')!.readyAtMs).toBe(now + 100_000 + 45_000);
  });

  it('does not start a scheduled 1:30 order in the 1:00 rush', () => {
    const slot = now + 30 * 60_000;
    const est = simulateKitchen(
      [order('later', 5, [{ station: 'tawa', seconds: 300 }], { pickupSlotMs: slot }), order('now', 1, [{ station: 'tawa', seconds: 300 }])],
      { tawa: 1 },
      now,
    );
    expect(est.get('now')!.readyAtMs).toBe(now + 345_000);
    expect(est.get('later')!.readyAtMs).toBe(slot);
  });

  it('gives a wider late estimate the further out it is', () => {
    const est = simulateKitchen([order('a', 0, [{ station: 'oven', seconds: 1200 }])], { oven: 1 }, now);
    const e = est.get('a')!;
    expect(e.readyLateMs - e.readyAtMs).toBeGreaterThan(5 * 60_000);
  });

  it('learns a slow kitchen gradually and within bounds', () => {
    expect(updateFactor(1, 600_000, 900_000)).toBeCloseTo(1.1);
    expect(updateFactor(2.5, 1, 1_000_000)).toBe(2.5);
  });
});

describe('best spot for a new counter', () => {
  // A line of places: hostel — a — b — c — block, 100 s apart, food only at the hostel end.
  const g = buildGraph([
    { from: 'hostel', to: 'a', walkSeconds: 100 },
    { from: 'a', to: 'b', walkSeconds: 100 },
    { from: 'b', to: 'c', walkSeconds: 100 },
    { from: 'c', to: 'block', walkSeconds: 100 },
  ]);
  const demand = [
    { id: 'hostel', weight: 1 },
    { id: 'block', weight: 1 },
  ];

  it('picks the place that closes the biggest gap', () => {
    const { currentAvgSeconds, suggestions } = suggestSpots(g, demand, ['hostel'], ['a', 'b', 'c', 'block']);
    expect(currentAvgSeconds).toBe(200); // (0 + 400) / 2
    expect(suggestions[0]).toEqual({ nodeId: 'block', avgWalkSeconds: 0, savesSeconds: 200 });
    expect(suggestions.map((s) => s.nodeId)).toEqual(['block', 'c', 'b', 'a']);
  });

  it('weights where people are', () => {
    const heavy = [
      { id: 'hostel', weight: 5 },
      { id: 'block', weight: 1 },
    ];
    const { suggestions } = suggestSpots(g, heavy, [], ['a', 'c']);
    expect(suggestions[0]!.nodeId).toBe('a');
  });
});
