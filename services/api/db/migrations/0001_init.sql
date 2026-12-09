-- Remote Bites schema v1.
-- Postgres is the source of truth. Redis holds live counters (stock semaphores,
-- cart holds, slot capacity) that can be rebuilt from these tables.

create extension if not exists pgcrypto;

create table venues (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  city        text not null,
  timezone    text not null default 'Asia/Kolkata',
  created_at  timestamptz not null default now()
);

-- Who may sign in to a venue, and as what. One row per email domain.
create table venue_domain_rules (
  id        uuid primary key default gen_random_uuid(),
  venue_id  uuid not null references venues(id) on delete cascade,
  domain    text not null,
  role      text not null check (role in ('student','faculty','staff','alumni','guest')),
  unique (venue_id, domain)
);

create table invite_codes (
  code       text primary key,
  venue_id   uuid not null references venues(id) on delete cascade,
  role       text not null default 'guest',
  uses_left  integer not null default 100
);

create table campus_nodes (
  id        text primary key,
  venue_id  uuid not null references venues(id) on delete cascade,
  label     text not null,
  kind      text not null check (kind in ('block','food','hostel','gate','landmark')),
  x         integer not null,
  y         integer not null
);

create table campus_edges (
  venue_id      uuid not null references venues(id) on delete cascade,
  from_node     text not null references campus_nodes(id) on delete cascade,
  to_node       text not null references campus_nodes(id) on delete cascade,
  walk_seconds  integer not null check (walk_seconds > 0),
  primary key (from_node, to_node)
);

create table outlets (
  id             uuid primary key default gen_random_uuid(),
  venue_id       uuid not null references venues(id) on delete cascade,
  node_id        text not null references campus_nodes(id),
  name           text not null,
  brand          text not null check (brand in ('mega','small','insta','mart','prints')),
  tagline        text not null default '',
  slot_capacity  integer not null default 40,
  -- Parallel capacity per kitchen station, e.g. {"tawa":2,"fryer":1,"counter":3}
  stations       jsonb not null default '{"counter":2}',
  is_open        boolean not null default true,
  paused_until   timestamptz,
  image_key      text not null default '',
  sort           integer not null default 0
);

create table users (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references venues(id),
  email         text not null unique,
  name          text not null default '',
  role          text not null check (role in ('student','faculty','staff','alumni','guest','merchant','admin')),
  home_node_id  text references campus_nodes(id),
  outlet_id     uuid references outlets(id),
  created_at    timestamptz not null default now()
);

create table sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  refresh_hash  text not null unique,
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  created_at    timestamptz not null default now()
);

create table menu_items (
  id            uuid primary key default gen_random_uuid(),
  outlet_id     uuid not null references outlets(id) on delete cascade,
  name          text not null,
  description   text not null default '',
  price_paise   integer not null check (price_paise >= 0),
  image_key     text not null default '',
  stock_mode    text not null check (stock_mode in ('batch','made_to_order')),
  prep_seconds  integer not null default 0,
  station       text not null default 'counter',
  veg           boolean not null default true,
  options       jsonb not null default '[]',
  is_available  boolean not null default true,
  -- Batch size the day opens with; restocks add to it through the ledger.
  daily_stock   integer not null default 0,
  sort          integer not null default 0
);
create index on menu_items (outlet_id);

-- Append-only record of every stock change. Redis counters are rebuilt from it.
create table inventory_ledger (
  id          bigserial primary key,
  item_id     uuid not null references menu_items(id) on delete cascade,
  kind        text not null check (kind in ('OPEN','RESTOCK','ADJUST','SALE','UNSALE')),
  qty         integer not null,
  ref         text,
  created_at  timestamptz not null default now()
);
create index on inventory_ledger (item_id, created_at);

create table orders (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  venue_id         uuid not null references venues(id),
  outlet_id        uuid not null references outlets(id),
  user_id          uuid not null references users(id),
  status           text not null,
  total_paise      integer not null,
  pickup_slot      timestamptz,
  slot_units       integer not null default 0,
  from_node_id     text references campus_nodes(id),
  hold_ids         jsonb not null default '[]',
  pickup_code      text,
  pass_secret      text,
  note             text,
  eta              jsonb,
  pickup_attempts  integer not null default 0,
  created_at       timestamptz not null default now(),
  placed_at        timestamptz,
  prep_started_at  timestamptz,
  ready_at         timestamptz,
  collected_at     timestamptz,
  updated_at       timestamptz not null default now()
);
create index on orders (outlet_id, status);
create index on orders (user_id, created_at desc);

create table order_lines (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references orders(id) on delete cascade,
  item_id          uuid references menu_items(id),
  name             text not null,
  qty              integer not null check (qty > 0),
  unit_price_paise integer not null,
  options_label    text not null default '',
  option_ids       jsonb not null default '[]',
  image_key        text not null default '',
  stock_mode       text not null default 'made_to_order',
  prep_seconds     integer not null default 0,
  station          text not null default 'counter'
);
create index on order_lines (order_id);

create table order_events (
  id        bigserial primary key,
  order_id  uuid not null references orders(id) on delete cascade,
  status    text not null,
  actor     text not null,
  note      text,
  at        timestamptz not null default now()
);
create index on order_events (order_id, at);

create table payments (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null references orders(id) on delete cascade,
  provider             text not null check (provider in ('mock','razorpay')),
  provider_order_id    text not null unique,
  provider_payment_id  text unique,
  amount_paise         integer not null,
  status               text not null default 'created' check (status in ('created','captured','failed','refunded')),
  raw                  jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- Transactional outbox: written in the same transaction as the change it
-- describes, relayed to the event stream by a worker.
create table outbox (
  id            bigserial primary key,
  topic         text not null,
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index outbox_unpublished on outbox (id) where published_at is null;

create table print_jobs (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid references orders(id) on delete set null,
  user_id     uuid not null references users(id),
  file_key    text not null,
  file_name   text not null,
  pages       integer not null,
  copies      integer not null default 1,
  color       boolean not null default false,
  duplex      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Human-friendly order numbers: RB-2401, RB-2402, ...
create sequence order_code_seq start 2401;
