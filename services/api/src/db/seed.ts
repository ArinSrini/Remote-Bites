/**
 * Seeds VIT Chennai: sign-in rules, a walking graph of the campus, five counters
 * and their menus, kitchen merchants, and opening stock.
 *
 * The campus graph is a placeholder. Replace nodes/edges with real buildings and
 * measured walking times to make "leave at 1:04" exact.
 */
import { Redis } from 'ioredis';
import pg from 'pg';
import type { MenuItem } from '@remote-bites/contracts';
import { loadConfig } from '../config.js';

type Opt = MenuItem['options'];

const NODES: [id: string, label: string, kind: string, x: number, y: number][] = [
  ['gate', 'Main Gate', 'gate', 500, 960],
  ['admin', 'Admin Block', 'block', 580, 830],
  ['library', 'Central Library', 'block', 380, 700],
  ['quad', 'Central Quad', 'landmark', 500, 560],
  ['ab1', 'AB1', 'block', 250, 560],
  ['ab2', 'AB2', 'block', 760, 560],
  ['ab3', 'AB3', 'block', 500, 380],
  ['insta-cafe', 'Insta Café · AB1', 'food', 250, 450],
  ['foodcourt', 'Food Court', 'food', 760, 400],
  ['gymkhana', 'Gymkhana', 'food', 230, 250],
  ['prints', 'Remote Prints', 'food', 170, 820],
  ['vmart', 'V-Mart', 'food', 760, 220],
  ['mh', "Men's Hostel", 'hostel', 820, 90],
  ['lh', "Ladies' Hostel", 'hostel', 170, 90],
];

const EDGES: [string, string, number][] = [
  ['gate', 'admin', 120],
  ['admin', 'library', 100],
  ['admin', 'quad', 150],
  ['library', 'quad', 110],
  ['library', 'prints', 50],
  ['quad', 'ab1', 150],
  ['quad', 'ab2', 150],
  ['quad', 'ab3', 120],
  ['ab1', 'insta-cafe', 45],
  ['ab2', 'foodcourt', 120],
  ['ab3', 'foodcourt', 180],
  ['ab3', 'gymkhana', 240],
  ['ab1', 'gymkhana', 330],
  ['gymkhana', 'lh', 180],
  ['foodcourt', 'vmart', 150],
  ['vmart', 'mh', 120],
  ['ab3', 'insta-cafe', 200],
];

interface SeedItem {
  section: string;
  name: string;
  description: string;
  price: number;
  image: string;
  mode: 'batch' | 'made_to_order';
  prep: number;
  station: string;
  type?: 'veg' | 'egg' | 'non_veg';
  stock?: number;
  options?: Opt;
  tags?: string[];
  from?: string;
  until?: string;
}

interface SeedOutlet {
  key: string;
  node: string;
  name: string;
  brand: string;
  tagline: string;
  capacity: number;
  stations: Record<string, number>;
  image: string;
  merchant: string;
  /** [weekdays, opens, closes]; none = open whenever the kitchen is. */
  hours: [number[], string, string][];
  sections: string[];
  items: SeedItem[];
}

const ADMIN_EMAIL = 'admin@remotebites.dev';
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const MON_SAT = [1, 2, 3, 4, 5, 6];

const choice = (id: string, label: string, price = 0) => ({ id, label, pricePaise: price * 100 });

const OUTLETS: SeedOutlet[] = [
  {
    key: 'foodcourt',
    node: 'foodcourt',
    name: 'Food Court',
    brand: 'mega',
    tagline: 'Dosa · Biryani · Pizza · Wraps',
    capacity: 40,
    stations: { tawa: 2, wok: 1, grill: 1, oven: 1, counter: 2 },
    image: 'dosa',
    merchant: 'foodcourt@outlets.remotebites.dev',
    hours: [[EVERY_DAY, '07:30', '22:30']],
    sections: ['South Indian', 'Mains', 'Pizza'],
    items: [
      {
        section: 'South Indian', tags: ['Bestseller'],
        name: 'Masala Dosa',
        description: 'Crisp ghee-roast dosa, potato masala, sambar and two chutneys.',
        price: 60,
        image: 'dosa',
        mode: 'made_to_order',
        prep: 360,
        station: 'tawa',
        options: [
          { id: 'spice', label: 'Spice', min: 1, max: 1, choices: [choice('mild', 'Mild'), choice('medium', 'Medium'), choice('hot', 'Andhra hot')] },
          { id: 'extras', label: 'Add-ons', min: 0, max: 2, choices: [choice('chutney', 'Extra chutney', 5), choice('ghee', 'Ghee roast', 15)] },
        ],
      },
      {
        section: 'Mains',
        name: 'Veg Fried Rice',
        description: 'Wok-tossed rice, seasonal veg, spring onion.',
        price: 80,
        image: 'rice',
        mode: 'made_to_order',
        prep: 420,
        station: 'wok',
      },
      {
        section: 'Mains',
        name: 'Paneer Tikka Wrap',
        description: 'Charred paneer, mint mayo, pickled onion, rumali roti.',
        price: 90,
        image: 'wrap',
        mode: 'made_to_order',
        prep: 300,
        station: 'grill',
      },
      {
        section: 'Pizza',
        name: 'Farmhouse Pizza',
        description: 'Capsicum, onion, tomato, mushroom, mozzarella.',
        price: 149,
        image: 'pizza',
        mode: 'made_to_order',
        prep: 720,
        station: 'oven',
        options: [{ id: 'size', label: 'Size', min: 1, max: 1, choices: [choice('s', 'Small'), choice('m', 'Medium', 60), choice('l', 'Large', 120)] }],
      },
      {
        section: 'Mains',
        name: 'Crispy Chicken Burger',
        description: 'Buttermilk-fried chicken, slaw, house sauce.',
        price: 120,
        image: 'burger',
        mode: 'made_to_order',
        prep: 420,
        station: 'grill',
        type: 'non_veg',
        options: [{ id: 'meal', label: 'Make it a meal', min: 0, max: 1, choices: [choice('meal', 'Fries + drink', 40)] }],
      },
      {
        section: 'South Indian',
        name: 'Filter Coffee',
        description: 'Chicory-forward South Indian filter coffee.',
        price: 25,
        image: 'coffee',
        mode: 'made_to_order',
        prep: 90,
        station: 'counter',
      },
    ],
  },
  {
    key: 'gymkhana',
    node: 'gymkhana',
    name: 'Gymkhana Canteen',
    brand: 'small',
    tagline: 'Samosa · Puffs · Chai',
    capacity: 60,
    stations: { fryer: 1, counter: 2 },
    image: 'samosa',
    merchant: 'gymkhana@outlets.remotebites.dev',
    hours: [[EVERY_DAY, '06:30', '23:59']],
    sections: ['Snacks', 'Chai & sweets'],
    items: [
      {
        section: 'Snacks', tags: ['Bestseller'],
        name: 'Punjabi Samosa',
        description: 'Two pieces, made in batches of ten. Mint and tamarind chutney.',
        price: 30,
        image: 'samosa',
        mode: 'batch',
        prep: 45,
        station: 'counter',
        stock: 10,
        options: [{ id: 'chutney', label: 'Chutney', min: 1, max: 1, choices: [choice('mint', 'Mint'), choice('tamarind', 'Tamarind'), choice('both', 'Both')] }],
      },
      { section: 'Snacks', name: 'Veg Puff', description: 'Flaky puff, spiced mixed veg.', price: 25, image: 'wrap', mode: 'batch', prep: 30, station: 'counter', stock: 24 },
      { section: 'Chai & sweets', name: 'Masala Chai', description: 'Ginger, cardamom, a lot of milk.', price: 15, image: 'coffee', mode: 'batch', prep: 20, station: 'counter', stock: 80 },
      { section: 'Chai & sweets', name: 'Chocolate Pastry', description: 'Layered sponge, ganache.', price: 60, image: 'cake', mode: 'batch', prep: 20, station: 'counter', stock: 12 },
      {
        section: 'Snacks', from: '06:30', until: '11:30',
        name: 'Bread Omelette',
        description: 'Two eggs, onion, green chilli, toasted bread.',
        price: 50,
        image: 'sandwich',
        mode: 'made_to_order',
        prep: 240,
        station: 'fryer',
        type: 'egg',
      },
    ],
  },
  {
    key: 'insta',
    node: 'insta-cafe',
    name: 'Insta Café',
    brand: 'insta',
    tagline: 'Ready now · grab and go',
    capacity: 80,
    stations: { counter: 3 },
    image: 'shake',
    merchant: 'insta@outlets.remotebites.dev',
    hours: [],
    sections: ['Grab & go'],
    items: [
      { section: 'Grab & go', name: 'Cold Coffee', description: 'Bottled this morning. Less sweet.', price: 60, image: 'shake', mode: 'batch', prep: 0, station: 'counter', stock: 20 },
      { section: 'Grab & go', name: 'Club Sandwich', description: 'Grilled veg, cheese, triple-decker.', price: 70, image: 'sandwich', mode: 'batch', prep: 0, station: 'counter', stock: 12 },
      { section: 'Grab & go', name: 'Fresh Orange Juice', description: 'Pressed at 11. No sugar added.', price: 40, image: 'juice', mode: 'batch', prep: 0, station: 'counter', stock: 10 },
      { section: 'Grab & go', name: 'Brownie Slice', description: 'Fudgy, walnut.', price: 50, image: 'cake', mode: 'batch', prep: 0, station: 'counter', stock: 16 },
    ],
  },
  {
    key: 'vmart',
    node: 'vmart',
    name: 'V-Mart',
    brand: 'mart',
    tagline: 'Hostel essentials, packed for pickup',
    capacity: 100,
    stations: { counter: 2 },
    image: 'mart',
    merchant: 'vmart@outlets.remotebites.dev',
    hours: [[EVERY_DAY, '08:00', '22:00']],
    sections: ['Stationery', 'Snacks & water', 'Hostel care'],
    items: [
      { section: 'Stationery', name: 'Classmate Notebook A4', description: '172 pages, ruled.', price: 65, image: 'mart:notebook', mode: 'batch', prep: 30, station: 'counter', stock: 40 },
      { section: 'Stationery', name: 'Blue Gel Pens · 5', description: 'Pack of five.', price: 50, image: 'mart:pen', mode: 'batch', prep: 30, station: 'counter', stock: 60 },
      { section: 'Snacks & water', name: 'Instant Noodles · 4', description: 'Masala, family pack.', price: 56, image: 'mart:noodles', mode: 'batch', prep: 30, station: 'counter', stock: 30 },
      { section: 'Snacks & water', name: 'Water 1 L', description: 'Chilled.', price: 20, image: 'mart:water', mode: 'batch', prep: 15, station: 'counter', stock: 48 },
      { section: 'Hostel care', name: 'Toothpaste 150 g', description: 'Mint.', price: 95, image: 'mart:toothpaste', mode: 'batch', prep: 30, station: 'counter', stock: 15 },
      { section: 'Hostel care', name: 'Detergent Sachets · 10', description: 'For the hostel bucket.', price: 40, image: 'mart:detergent', mode: 'batch', prep: 30, station: 'counter', stock: 25 },
    ],
  },
  {
    key: 'prints',
    node: 'prints',
    name: 'Remote Prints',
    brand: 'prints',
    tagline: 'Upload a PDF, collect it printed',
    capacity: 120,
    stations: { printer: 2 },
    image: 'print',
    merchant: 'prints@outlets.remotebites.dev',
    hours: [[MON_SAT, '08:30', '20:00']],
    sections: [],
    items: [],
  },
];

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new pg.Client({ connectionString: config.DATABASE_URL });
  const redis = new Redis(config.REDIS_URL);
  await db.connect();

  try {
    const existing = await db.query(`select id from venues where slug = 'vit-chennai'`);
    if (existing.rowCount && !process.argv.includes('--force')) {
      console.log('VIT Chennai already seeded. Use `pnpm db:reset` to start over.');
      return;
    }

    // Live counters in Redis belong to the data being replaced.
    for (const pattern of ['stk:*', 'hold:*', 'cart:*', 'slot:*', 'wl:*', 'wlset:*', 'committed:*', 'eta:*', 'otp*', 'invite-ok:*']) {
      const keys = await redis.keys(pattern);
      if (keys.length) await redis.del(...keys);
    }
    await redis.del('holds:exp', 'rb:events');

    await db.query('begin');
    const venue = (
      await db.query<{ id: string }>(
        `insert into venues (slug, name, city) values ('vit-chennai', 'VIT Chennai', 'Chennai, Tamil Nadu') returning id`,
      )
    ).rows[0]!;

    for (const [domain, role] of [
      ['vitstudent.ac.in', 'student'],
      ['vit.ac.in', 'faculty'],
      ['vitalum.ac.in', 'alumni'],
    ]) {
      await db.query('insert into venue_domain_rules (venue_id, domain, role) values ($1, $2, $3)', [venue.id, domain, role]);
    }
    await db.query(`insert into invite_codes (code, venue_id, role, uses_left) values ('VITC-GUEST', $1, 'guest', 500)`, [venue.id]);

    for (const [id, label, kind, x, y] of NODES) {
      await db.query('insert into campus_nodes (id, venue_id, label, kind, x, y) values ($1,$2,$3,$4,$5,$6)', [id, venue.id, label, kind, x, y]);
    }
    for (const [a, b, s] of EDGES) {
      await db.query('insert into campus_edges (venue_id, from_node, to_node, walk_seconds) values ($1,$2,$3,$4)', [venue.id, a, b, s]);
    }

    const stockToOpen: { id: string; qty: number }[] = [];
    for (const [i, o] of OUTLETS.entries()) {
      const outlet = (
        await db.query<{ id: string }>(
          `insert into outlets (venue_id, node_id, name, brand, tagline, slot_capacity, stations, image_key, sort)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
          [venue.id, o.node, o.name, o.brand, o.tagline, o.capacity, JSON.stringify(o.stations), o.image, i],
        )
      ).rows[0]!;
      for (const [days, opens, closes] of o.hours) {
        for (const d of days) {
          await db.query('insert into outlet_hours (outlet_id, weekday, opens, closes) values ($1,$2,$3,$4)', [outlet.id, d, opens, closes]);
        }
      }
      const sectionIds = new Map<string, string>();
      for (const [k, name] of o.sections.entries()) {
        const row = (await db.query<{ id: string }>('insert into menu_categories (outlet_id, name, sort) values ($1,$2,$3) returning id', [outlet.id, name, k])).rows[0]!;
        sectionIds.set(name, row.id);
      }
      await db.query(`insert into users (venue_id, email, name, role, outlet_id) values ($1, $2, $3, 'merchant', $4)`, [
        venue.id,
        o.merchant,
        `${o.name} kitchen`,
        outlet.id,
      ]);
      for (const it of o.items) {
        const type = it.type ?? 'veg';
        const sort = o.items.filter((x) => x.section === it.section).indexOf(it);
        const item = (
          await db.query<{ id: string }>(
            `insert into menu_items (outlet_id, category_id, name, description, price_paise, image_key, stock_mode, prep_seconds, station,
                                     veg, food_type, options, modifier_group_ids, tags, available_from, available_until, daily_stock, sort)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`,
            [
              outlet.id,
              sectionIds.get(it.section) ?? null,
              it.name,
              it.description,
              it.price * 100,
              it.image,
              it.mode,
              it.prep,
              it.station,
              type === 'veg',
              type,
              JSON.stringify(it.options ?? []),
              (it.options ?? []).map((g) => g.id),
              it.tags ?? [],
              it.from ?? null,
              it.until ?? null,
              it.stock ?? 0,
              sort,
            ],
          )
        ).rows[0]!;
        if (it.mode === 'batch') stockToOpen.push({ id: item.id, qty: it.stock ?? 0 });
      }
    }

    // The campus admin: adds restaurants, places them on the map, assigns Staff.
    await db.query(`insert into users (venue_id, email, name, role) values ($1, $2, 'Campus Admin', 'admin')`, [venue.id, ADMIN_EMAIL]);

    for (const s of stockToOpen) {
      await db.query(`insert into inventory_ledger (item_id, kind, qty, ref) values ($1, 'OPEN', $2, 'seed')`, [s.id, s.qty]);
    }
    await db.query('commit');
    for (const s of stockToOpen) await redis.hset(`stk:${s.id}`, 'total', s.qty, 'sold', 0, 'held', 0);

    console.log(`Seeded VIT Chennai: ${OUTLETS.length} counters, ${stockToOpen.length} stocked items, ${NODES.length} campus places.`);
    console.log('Staff logins:', OUTLETS.map((o) => o.merchant).join(', '));
    console.log('Admin login:', ADMIN_EMAIL);
  } catch (err) {
    await db.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    await db.end();
    redis.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
