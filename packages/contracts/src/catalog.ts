import { z } from 'zod';
import type { FoodType } from './domain.js';

/**
 * Menu publishing.
 *
 * Staff edit a draft (categories, dishes, options, photos). Diners only ever
 * see a published, immutable snapshot. Sold-out, availability and stock skip
 * the draft and change instantly.
 */

export interface SnapshotGroup {
  id: string;
  label: string;
  min: number;
  max: number;
  choices: { id: string; label: string; pricePaise: number }[];
}

export interface SnapshotItem {
  id: string;
  categoryId: string | null;
  name: string;
  description: string;
  pricePaise: number;
  /** Bundled artwork key; used when there is no uploaded photo. */
  imageKey: string;
  mediaId: string | null;
  stockMode: 'batch' | 'made_to_order';
  dailyStock: number;
  prepSeconds: number;
  station: string;
  foodType: FoodType;
  tags: string[];
  modifierGroupIds: string[];
  availableFrom: string | null;
  availableUntil: string | null;
  sort: number;
}

export interface SnapshotCategory {
  id: string;
  name: string;
  description: string;
  sort: number;
}

/** A whole menu at one moment. Published versions are immutable snapshots. */
export interface MenuSnapshot {
  categories: SnapshotCategory[];
  items: SnapshotItem[];
  modifierGroups: SnapshotGroup[];
}

export type ChangeKind = 'added' | 'removed' | 'updated';

export interface MenuChange {
  kind: ChangeKind;
  entity: 'item' | 'category' | 'group';
  id: string;
  name: string;
  /** For updates: field label -> [before, after], already written for people. */
  fields: Record<string, [string, string]>;
}

export interface MenuVersionSummary {
  number: number;
  note: string | null;
  publishedAt: string;
  publishedBy: string | null;
  changeCount: number;
  isLive: boolean;
}

export interface DraftItem extends SnapshotItem {
  imageUrl: string | null;
  /** Live-only fields, shown alongside the draft. */
  isAvailable: boolean;
  status: 'live' | 'new' | 'changed';
}

/** What the Menu studio shows: the draft, and how it differs from what's live. */
export interface MenuDraft {
  outletId: string;
  live: { number: number; publishedAt: string; publishedBy: string | null } | null;
  hasDraft: boolean;
  categories: (SnapshotCategory & { itemCount: number; status: 'live' | 'new' | 'changed' })[];
  items: DraftItem[];
  modifierGroups: (SnapshotGroup & { usedBy: number })[];
  changes: MenuChange[];
}

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const CategoryBody = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(140).default(''),
});
export type CategoryBody = z.infer<typeof CategoryBody>;

export const ReorderBody = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(200) });
export type ReorderBody = z.infer<typeof ReorderBody>;

export const ItemBody = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(240).default(''),
  pricePaise: z.number().int().min(0).max(1_000_000),
  categoryId: z.string().uuid().nullable().default(null),
  foodType: z.enum(['veg', 'egg', 'non_veg']).default('veg'),
  stockMode: z.enum(['batch', 'made_to_order']).default('made_to_order'),
  dailyStock: z.number().int().min(0).max(5000).default(0),
  prepSeconds: z.number().int().min(0).max(7200).default(300),
  station: z.string().trim().min(1).max(30).default('counter'),
  tags: z.array(z.string().trim().min(1).max(20)).max(6).default([]),
  mediaId: z.string().uuid().nullable().default(null),
  imageKey: z.string().max(40).optional(),
  modifierGroupIds: z.array(z.string().min(1).max(64)).max(8).default([]),
  availableFrom: hhmm.nullable().default(null),
  availableUntil: hhmm.nullable().default(null),
});
export type ItemBody = z.infer<typeof ItemBody>;

export const ModifierGroupBody = z
  .object({
    label: z.string().trim().min(1).max(40),
    min: z.number().int().min(0).max(10),
    max: z.number().int().min(1).max(10),
    choices: z
      .array(z.object({ id: z.string().min(1).max(64).optional(), label: z.string().trim().min(1).max(40), pricePaise: z.number().int().min(0).max(100_000) }))
      .min(1)
      .max(15),
  })
  .refine((g) => g.min <= g.max, 'Minimum can’t be more than maximum')
  .refine((g) => g.min <= g.choices.length, 'Not enough choices for the minimum');
export type ModifierGroupBody = z.infer<typeof ModifierGroupBody>;

export const PublishBody = z.object({ note: z.string().trim().max(140).optional() });
export type PublishBody = z.infer<typeof PublishBody>;

export const HoursBody = z.object({
  hours: z
    .array(z.object({ weekday: z.number().int().min(0).max(6), opens: hhmm, closes: hhmm }))
    .max(28)
    .refine((hs) => hs.every((h) => h.closes > h.opens), 'Closing time must be after opening time'),
});
export type HoursBody = z.infer<typeof HoursBody>;

export const ClosureBody = z.object({
  startsOn: z.string().date(),
  endsOn: z.string().date(),
  reason: z.string().trim().max(80).default(''),
});
export type ClosureBody = z.infer<typeof ClosureBody>;

export const OutletSettingsBody = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  tagline: z.string().trim().max(60).optional(),
  description: z.string().trim().max(240).optional(),
  slotCapacity: z.number().int().min(1).max(500).optional(),
  stations: z.record(z.string().trim().min(1).max(30), z.number().int().min(1).max(20)).optional(),
});
export type OutletSettingsBody = z.infer<typeof OutletSettingsBody>;

// ── Admin ───────────────────────────────────────────────────────────────────

export const CreateOutletBody = z.object({
  name: z.string().trim().min(1).max(40),
  brand: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
  tagline: z.string().trim().max(60).default(''),
  nodeId: z.string().min(1),
  description: z.string().trim().max(240).default(''),
  mediaId: z.string().uuid().nullable().default(null),
  slotCapacity: z.number().int().min(1).max(500).default(40),
  stations: z.record(z.string(), z.number().int().min(1).max(20)).default({ counter: 2 }),
  staffEmails: z.array(z.string().trim().toLowerCase().email()).max(10).default([]),
});
export type CreateOutletBody = z.infer<typeof CreateOutletBody>;

export const UpdateOutletBody = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  brand: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/).optional(),
  tagline: z.string().trim().max(60).optional(),
  description: z.string().trim().max(240).optional(),
  nodeId: z.string().min(1).optional(),
  mediaId: z.string().uuid().nullable().optional(),
  slotCapacity: z.number().int().min(1).max(500).optional(),
  stations: z.record(z.string(), z.number().int().min(1).max(20)).optional(),
  isActive: z.boolean().optional(),
});
export type UpdateOutletBody = z.infer<typeof UpdateOutletBody>;

export const StaffInviteBody = z.object({ email: z.string().trim().toLowerCase().email(), name: z.string().trim().max(60).optional() });
export type StaffInviteBody = z.infer<typeof StaffInviteBody>;

export const PlaceBody = z.object({
  label: z.string().trim().min(1).max(40),
  kind: z.enum(['block', 'food', 'hostel', 'gate', 'landmark']),
  x: z.number().int().min(0).max(1000),
  y: z.number().int().min(0).max(1000),
  /** Paths to neighbours; walking minutes are estimated from the map if omitted. */
  links: z.array(z.object({ to: z.string(), walkSeconds: z.number().int().min(10).max(3600).optional() })).max(8).default([]),
});
export type PlaceBody = z.infer<typeof PlaceBody>;

export const BrandBody = z.object({
  slug: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
  name: z.string().trim().min(1).max(30),
  description: z.string().trim().max(120).default(''),
  wordmarkMediaId: z.string().uuid().nullable().default(null),
});
export type BrandBody = z.infer<typeof BrandBody>;

export const DomainRuleBody = z.object({
  domain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
  role: z.enum(['student', 'faculty', 'staff', 'alumni', 'guest']),
});
export type DomainRuleBody = z.infer<typeof DomainRuleBody>;

export const FOOD_TYPE_LABEL: Record<FoodType, string> = { veg: 'Veg', egg: 'Egg', non_veg: 'Non-veg' };
