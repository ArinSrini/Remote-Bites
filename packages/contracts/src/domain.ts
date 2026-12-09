/**
 * Core domain vocabulary shared by the API, the diner app and the merchant app.
 * Money is always integer paise. Times are ISO-8601 strings on the wire.
 */

export const ROLES = ['student', 'faculty', 'staff', 'alumni', 'guest', 'merchant', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that order food. Merchants and admins sign in to the merchant app. */
export const DINER_ROLES: readonly Role[] = ['student', 'faculty', 'staff', 'alumni', 'guest'];

/**
 * Proprietary outlet families. Each maps to a wordmark in the brand kit.
 *  - mega:   full meals, restaurants
 *  - small:  snack stalls
 *  - insta:  ready-now counters, zero prep
 *  - mart:   V-Mart hostel essentials
 *  - prints: Remote Prints print shop
 */
export const BRANDS = ['mega', 'small', 'insta', 'mart', 'prints'] as const;
/** Built-in brand slugs ship with wordmarks; admins can add more, so a brand is any slug. */
export type BuiltinBrand = (typeof BRANDS)[number];
export type Brand = BuiltinBrand | (string & {});

export interface BrandInfo {
  slug: string;
  name: string;
  description: string;
  builtin: boolean;
  /** Uploaded wordmark for admin-created brands; built-ins use the bundled artwork. */
  wordmarkUrl: string | null;
}

export type FoodType = 'veg' | 'egg' | 'non_veg';

export interface MenuCategory {
  id: string;
  outletId: string;
  name: string;
  description: string;
  sort: number;
}

/** Opening hours, venue-local "HH:MM". weekday 0 = Sunday. */
export interface OutletHours {
  weekday: number;
  opens: string;
  closes: string;
}

/**
 * How an item's availability is counted.
 *  - batch:          a fixed number exist (10 samosas); guarded by the stock semaphore
 *  - made_to_order:  cooked per order; guarded only by kitchen slot capacity
 */
export type StockMode = 'batch' | 'made_to_order';

export interface Venue {
  id: string;
  slug: string;
  name: string;
  city: string;
  timezone: string;
}

export interface CampusNode {
  id: string;
  label: string;
  kind: 'block' | 'food' | 'hostel' | 'gate' | 'landmark';
  /** Schematic coordinates, 0..1000 on both axes, used to draw the campus map. */
  x: number;
  y: number;
}

export interface CampusEdge {
  from: string;
  to: string;
  walkSeconds: number;
}

export interface Outlet {
  id: string;
  venueId: string;
  nodeId: string;
  name: string;
  brand: Brand;
  tagline: string;
  /** Items the kitchen can start per 10-minute pickup slot. */
  slotCapacity: number;
  isOpen: boolean;
  imageKey: string;
  description: string;
  /** Short status line: "Opens 7:30", "Closes 22:30", "Closed today · Pongal". */
  statusNote: string | null;
  /** Uploaded cover photo, if any. */
  imageUrl: string | null;
}

export interface OptionChoice {
  id: string;
  label: string;
  pricePaise: number;
}

export interface OptionGroup {
  id: string;
  label: string;
  min: number;
  max: number;
  choices: OptionChoice[];
}

export interface MenuItem {
  id: string;
  outletId: string;
  name: string;
  description: string;
  pricePaise: number;
  imageKey: string;
  stockMode: StockMode;
  /** Typical prep time at its station, seconds. 0 for ready-now items. */
  prepSeconds: number;
  station: string;
  veg: boolean;
  foodType: FoodType;
  options: OptionGroup[];
  isAvailable: boolean;
  categoryId: string | null;
  /** Uploaded photo (relative to the API, or absolute on a CDN). Takes precedence over imageKey. */
  imageUrl: string | null;
  /** True when imageUrl has a transparent background and can float. */
  imageCutout: boolean;
  tags: string[];
  /** Time-limited items, venue-local "HH:MM". */
  availableFrom: string | null;
  availableUntil: string | null;
  /** Inside its serving window right now (always true for all-day items). */
  availableNow: boolean;
  /** "Until 11:00", "From 17:00", "Served 7:00–11:00". */
  windowNote: string | null;
}

/** Live view of one item's semaphore. free = total - sold - held. */
export interface StockSnapshot {
  itemId: string;
  total: number;
  sold: number;
  held: number;
  free: number;
  waitlist: number;
}

export interface SlotSnapshot {
  outletId: string;
  /** ISO start of the 10-minute slot. */
  slotStart: string;
  capacity: number;
  used: number;
}

export interface Hold {
  id: string;
  itemId: string;
  qty: number;
  expiresAt: string;
}

export interface CartLine {
  holdId: string | null;
  itemId: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  optionIds: string[];
  optionsLabel: string;
  imageKey: string;
  imageUrl: string | null;
  expiresAt: string | null;
}

export interface Cart {
  outletId: string | null;
  lines: CartLine[];
  subtotalPaise: number;
  /** Earliest hold expiry; the cart screen counts down to this. */
  expiresAt: string | null;
}

export interface Eta {
  /** When the kitchen expects to finish, 50th percentile. */
  readyAt: string;
  /** Pessimistic finish, 90th percentile. */
  readyAtLate: string;
  walkSeconds: number;
  /** readyAt minus walk time: when the diner should set off. */
  leaveAt: string;
  queueAhead: number;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: Role;
  venueId: string;
  homeNodeId: string | null;
  outletId: string | null;
}
