import { describe, expect, it } from 'vitest';
import { diffMenus, EMPTY_MENU } from './diff.js';
import { itemWindow, localTime, openState } from './hours.js';
import type { MenuSnapshot, SnapshotItem } from './catalog.js';

const IST = 'Asia/Kolkata';
// 2026-12-09 is a Wednesday (weekday 3).
const at = (hhmm: string, date = '2026-12-09') => localTime(new Date(`${date}T${hhmm}:00+05:30`), IST);
const week = (opens: string, closes: string) => Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens, closes }));

describe('opening hours', () => {
  it('reads local time in the venue time zone', () => {
    expect(at('07:15')).toEqual({ date: '2026-12-09', weekday: 3, minutes: 435 });
    // 23:30 UTC is already tomorrow in Chennai
    expect(localTime(new Date('2026-12-09T23:30:00Z'), IST).date).toBe('2026-12-10');
  });

  it('is open whenever the kitchen says so when there are no hours', () => {
    expect(openState([], [], at('03:00'))).toEqual({ open: true, note: null });
  });

  it('says when it opens, closes, and opens tomorrow', () => {
    const hours = week('07:30', '22:30');
    expect(openState(hours, [], at('07:00'))).toEqual({ open: false, note: 'Opens 7:30' });
    expect(openState(hours, [], at('12:00'))).toEqual({ open: true, note: null });
    expect(openState(hours, [], at('22:00'))).toEqual({ open: true, note: 'Closes 22:30' });
    expect(openState(hours, [], at('23:00'))).toEqual({ open: false, note: 'Opens tomorrow 7:30' });
  });

  it('handles split shifts and days off', () => {
    const hours = [
      { weekday: 3, opens: '08:00', closes: '11:00' },
      { weekday: 3, opens: '17:00', closes: '21:00' },
      { weekday: 5, opens: '09:00', closes: '18:00' },
    ];
    expect(openState(hours, [], at('13:00')).note).toBe('Opens 17:00');
    expect(openState(hours, [], at('21:30')).note).toBe('Opens Fri 9:00');
  });

  it('respects holidays', () => {
    const hours = week('07:30', '22:30');
    const closures = [{ startsOn: '2026-12-09', endsOn: '2026-12-10', reason: 'Riviera' }];
    expect(openState(hours, closures, at('12:00'))).toEqual({ open: false, note: 'Closed today · Riviera' });
    expect(openState(hours, [{ ...closures[0]!, startsOn: '2026-12-10' }], at('23:00')).note).toBe('Opens Fri 7:30');
  });

  it('limits breakfast items to their window', () => {
    expect(itemWindow('07:00', '11:00', at('08:00'))).toEqual({ available: true, note: 'Until 11:00' });
    expect(itemWindow('07:00', '11:00', at('06:00'))).toEqual({ available: false, note: 'From 7:00' });
    expect(itemWindow('07:00', '11:00', at('12:00'))).toEqual({ available: false, note: 'Served 7:00–11:00' });
    expect(itemWindow(null, null, at('12:00')).available).toBe(true);
  });
});

const dosa: SnapshotItem = {
  id: 'i1',
  categoryId: 'c1',
  name: 'Masala Dosa',
  description: 'Crisp',
  pricePaise: 6000,
  imageKey: 'dosa',
  mediaId: null,
  stockMode: 'made_to_order',
  dailyStock: 0,
  prepSeconds: 360,
  station: 'tawa',
  foodType: 'veg',
  tags: [],
  modifierGroupIds: [],
  availableFrom: null,
  availableUntil: null,
  sort: 0,
};
const menu: MenuSnapshot = { categories: [{ id: 'c1', name: 'South Indian', description: '', sort: 0 }], items: [dosa], modifierGroups: [] };

describe('menu diff', () => {
  it('lists everything as added against an empty menu', () => {
    const changes = diffMenus(EMPTY_MENU, menu);
    expect(changes.map((c) => `${c.kind} ${c.entity} ${c.name}`)).toEqual(['added category South Indian', 'added item Masala Dosa']);
  });

  it('describes updates in kitchen words', () => {
    const next = { ...menu, items: [{ ...dosa, pricePaise: 7000, mediaId: 'm1', foodType: 'egg' as const }] };
    const [change] = diffMenus(menu, next);
    expect(change!.fields).toEqual({ Price: ['₹60', '₹70'], Type: ['Veg', 'Egg'], Photo: ['Old photo', 'New photo'] });
  });

  it('notices removals and option changes', () => {
    const g = { id: 'g1', label: 'Spice', min: 1, max: 1, choices: [{ id: 'm', label: 'Mild', pricePaise: 0 }] };
    const before = { ...menu, modifierGroups: [g] };
    const after = { ...menu, items: [], modifierGroups: [{ ...g, choices: [...g.choices, { id: 'h', label: 'Hot', pricePaise: 500 }] }] };
    const changes = diffMenus(before, after);
    expect(changes.map((c) => `${c.kind} ${c.entity}`)).toEqual(['removed item', 'updated group']);
    expect(changes[1]!.fields['Choices']![1]).toBe('Spice: Mild, Hot +₹5 (pick 1)');
  });

  it('is empty when nothing changed', () => {
    expect(diffMenus(menu, structuredClone(menu))).toEqual([]);
  });
});
