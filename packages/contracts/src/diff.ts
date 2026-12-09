import type { MenuChange, MenuSnapshot, SnapshotGroup, SnapshotItem } from './catalog.js';
import { FOOD_TYPE_LABEL } from './catalog.js';
import { formatINR } from './format.js';

const STOCK_LABEL = { batch: 'Made in batches', made_to_order: 'Made to order' } as const;

const window = (i: SnapshotItem) =>
  !i.availableFrom && !i.availableUntil ? 'All day' : `${i.availableFrom ?? '00:00'}–${i.availableUntil ?? '24:00'}`;

const groupLine = (g: SnapshotGroup) =>
  `${g.label}: ${g.choices.map((c) => (c.pricePaise ? `${c.label} +${formatINR(c.pricePaise)}` : c.label)).join(', ')} (pick ${
    g.min === g.max ? g.min : `${g.min}–${g.max}`
  })`;

/**
 * What changed between two menus, in words a kitchen can review before
 * publishing: "Masala Dosa · Price ₹60 → ₹70".
 */
export function diffMenus(before: MenuSnapshot, after: MenuSnapshot): MenuChange[] {
  const changes: MenuChange[] = [];
  const catName = (snap: MenuSnapshot, id: string | null) => snap.categories.find((c) => c.id === id)?.name ?? 'No section';
  const groupNames = (snap: MenuSnapshot, ids: string[]) =>
    ids.map((id) => snap.modifierGroups.find((g) => g.id === id)?.label ?? '?').join(', ') || 'None';

  // Sections
  const beforeCats = new Map(before.categories.map((c) => [c.id, c]));
  const afterCats = new Map(after.categories.map((c) => [c.id, c]));
  for (const c of after.categories) {
    const b = beforeCats.get(c.id);
    if (!b) {
      changes.push({ kind: 'added', entity: 'category', id: c.id, name: c.name, fields: {} });
      continue;
    }
    const fields: Record<string, [string, string]> = {};
    if (b.name !== c.name) fields['Name'] = [b.name, c.name];
    if (b.description !== c.description) fields['Description'] = [b.description || '—', c.description || '—'];
    if (b.sort !== c.sort) fields['Position'] = [String(b.sort + 1), String(c.sort + 1)];
    if (Object.keys(fields).length) changes.push({ kind: 'updated', entity: 'category', id: c.id, name: c.name, fields });
  }
  for (const b of before.categories) {
    if (!afterCats.has(b.id)) changes.push({ kind: 'removed', entity: 'category', id: b.id, name: b.name, fields: {} });
  }

  // Dishes
  const beforeItems = new Map(before.items.map((i) => [i.id, i]));
  const afterIds = new Set(after.items.map((i) => i.id));
  for (const i of after.items) {
    const b = beforeItems.get(i.id);
    if (!b) {
      changes.push({ kind: 'added', entity: 'item', id: i.id, name: i.name, fields: { Price: ['', formatINR(i.pricePaise)] } });
      continue;
    }
    const fields: Record<string, [string, string]> = {};
    const cmp = (label: string, x: string, y: string) => {
      if (x !== y) fields[label] = [x, y];
    };
    cmp('Name', b.name, i.name);
    cmp('Price', formatINR(b.pricePaise), formatINR(i.pricePaise));
    cmp('Description', b.description || '—', i.description || '—');
    cmp('Section', catName(before, b.categoryId), catName(after, i.categoryId));
    cmp('Type', FOOD_TYPE_LABEL[b.foodType], FOOD_TYPE_LABEL[i.foodType]);
    cmp('Photo', b.mediaId ?? b.imageKey, i.mediaId ?? i.imageKey);
    cmp('Stock', STOCK_LABEL[b.stockMode], STOCK_LABEL[i.stockMode]);
    if (i.stockMode === 'batch') cmp('Batch size', String(b.dailyStock), String(i.dailyStock));
    cmp('Prep time', `${Math.round(b.prepSeconds / 60)} min`, `${Math.round(i.prepSeconds / 60)} min`);
    cmp('Station', b.station, i.station);
    cmp('Options', groupNames(before, b.modifierGroupIds), groupNames(after, i.modifierGroupIds));
    cmp('Tags', b.tags.join(', ') || '—', i.tags.join(', ') || '—');
    cmp('Served', window(b), window(i));
    if (b.sort !== i.sort && b.categoryId === i.categoryId) cmp('Position', String(b.sort + 1), String(i.sort + 1));
    if (fields['Photo']) fields['Photo'] = ['Old photo', 'New photo'];
    if (Object.keys(fields).length) changes.push({ kind: 'updated', entity: 'item', id: i.id, name: i.name, fields });
  }
  for (const b of before.items) {
    if (!afterIds.has(b.id)) changes.push({ kind: 'removed', entity: 'item', id: b.id, name: b.name, fields: {} });
  }

  // Option groups
  const beforeGroups = new Map(before.modifierGroups.map((g) => [g.id, g]));
  const afterGroups = new Set(after.modifierGroups.map((g) => g.id));
  for (const g of after.modifierGroups) {
    const b = beforeGroups.get(g.id);
    if (!b) changes.push({ kind: 'added', entity: 'group', id: g.id, name: g.label, fields: {} });
    else if (groupLine(b) !== groupLine(g)) {
      changes.push({ kind: 'updated', entity: 'group', id: g.id, name: g.label, fields: { Choices: [groupLine(b), groupLine(g)] } });
    }
  }
  for (const b of before.modifierGroups) {
    if (!afterGroups.has(b.id)) changes.push({ kind: 'removed', entity: 'group', id: b.id, name: b.label, fields: {} });
  }
  return changes;
}

export const EMPTY_MENU: MenuSnapshot = { categories: [], items: [], modifierGroups: [] };
