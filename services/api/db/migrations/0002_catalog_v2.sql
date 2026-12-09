-- Remote Bites schema v2: curated, versioned menus.
--
-- Staff edit a draft; diners only ever see what was last published. The
-- menu_items / menu_categories tables are the live projection of the current
-- published version (fast to read, joined by orders and the stock ledger).
-- menu_versions keeps every published snapshot for history and rollback.
-- Availability, sold-out and stock stay instant: they never wait for a publish.

-- ── Brands ──────────────────────────────────────────────────────────────────
-- Built-in families ship with artwork in the apps; admins can add more.
create table brands (
  slug              text primary key check (slug ~ '^[a-z][a-z0-9-]{1,30}$'),
  name              text not null,
  description       text not null default '',
  builtin           boolean not null default false,
  wordmark_media_id uuid,
  sort              integer not null default 0,
  created_at        timestamptz not null default now()
);

insert into brands (slug, name, description, builtin, sort) values
  ('mega',   'Mega Bites',    'Full meals, cooked to order',         true, 0),
  ('small',  'Small Bites',   'Snacks and chai, made in batches',    true, 1),
  ('insta',  'Insta Bites',   'Ready now, grab and go',              true, 2),
  ('mart',   'V-Mart',        'Hostel essentials, packed for pickup', true, 3),
  ('prints', 'Remote Prints', 'Upload a PDF, collect it printed',    true, 4);

alter table outlets drop constraint outlets_brand_check;
alter table outlets add constraint outlets_brand_fkey foreign key (brand) references brands(slug) on update cascade;

-- ── Media ───────────────────────────────────────────────────────────────────
-- Every uploaded photo: the original, a background-removed cut-out when the
-- model could find the food, and a small thumbnail. Keys are storage paths.
create table media (
  id            uuid primary key default gen_random_uuid(),
  venue_id      uuid not null references venues(id) on delete cascade,
  outlet_id     uuid references outlets(id) on delete set null,
  purpose       text not null check (purpose in ('dish','outlet','brand')),
  status        text not null check (status in ('cutout','plain')),
  original_key  text not null,
  cutout_key    text,
  thumb_key     text not null,
  width         integer not null,
  height        integer not null,
  bytes         integer not null,
  model         text,
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index on media (outlet_id, created_at desc);

alter table brands add constraint brands_wordmark_fkey foreign key (wordmark_media_id) references media(id) on delete set null;

-- ── Outlets ─────────────────────────────────────────────────────────────────
alter table outlets
  add column description        text not null default '',
  add column is_active          boolean not null default true,
  add column published_version  integer,
  add column media_id           uuid references media(id) on delete set null,
  add column created_at         timestamptz not null default now(),
  add column updated_at         timestamptz not null default now();

-- Weekly opening hours in the venue's time zone. weekday 0 = Sunday.
-- An outlet with no rows is open whenever the kitchen says so.
create table outlet_hours (
  outlet_id  uuid not null references outlets(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),
  opens      time not null,
  closes     time not null check (closes > opens),
  primary key (outlet_id, weekday, opens)
);

-- Holidays and one-off closures, inclusive.
create table outlet_closures (
  id          uuid primary key default gen_random_uuid(),
  outlet_id   uuid not null references outlets(id) on delete cascade,
  starts_on   date not null,
  ends_on     date not null check (ends_on >= starts_on),
  reason      text not null default '',
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index on outlet_closures (outlet_id, ends_on);

-- ── Menu ────────────────────────────────────────────────────────────────────
create table menu_categories (
  id           uuid primary key default gen_random_uuid(),
  outlet_id    uuid not null references outlets(id) on delete cascade,
  name         text not null,
  description  text not null default '',
  sort         integer not null default 0,
  archived_at  timestamptz
);
create index on menu_categories (outlet_id, sort);

alter table menu_items
  add column category_id         uuid references menu_categories(id) on delete set null,
  add column food_type           text not null default 'veg' check (food_type in ('veg','egg','non_veg')),
  add column tags                text[] not null default '{}',
  add column available_from      time,
  add column available_until     time,
  add column media_id            uuid references media(id) on delete set null,
  add column modifier_group_ids  text[] not null default '{}',
  -- Removed from the menu. Kept so past orders and the stock ledger still resolve.
  add column archived_at         timestamptz,
  add column updated_at          timestamptz not null default now();

update menu_items set food_type = case when veg then 'veg' else 'non_veg' end;
create index on menu_items (outlet_id) where archived_at is null;

-- Every published menu, immutable. The newest is live.
create table menu_versions (
  id            uuid primary key default gen_random_uuid(),
  outlet_id     uuid not null references outlets(id) on delete cascade,
  number        integer not null,
  snapshot      jsonb not null,
  note          text,
  change_count  integer not null default 0,
  published_by  uuid references users(id) on delete set null,
  published_at  timestamptz not null default now(),
  unique (outlet_id, number)
);

-- The one working draft per outlet. Absent means "same as live".
create table menu_drafts (
  outlet_id     uuid primary key references outlets(id) on delete cascade,
  base_version  integer not null,
  snapshot      jsonb not null,
  updated_by    uuid references users(id) on delete set null,
  updated_at    timestamptz not null default now()
);

-- ── People ──────────────────────────────────────────────────────────────────
-- Staff can be removed from a counter without losing who did what.
alter table users
  add column disabled_at  timestamptz,
  add column invited_by   uuid references users(id) on delete set null;

-- ── Audit ───────────────────────────────────────────────────────────────────
-- Who changed what, for publishes, rollbacks and every admin action.
create table audit_log (
  id          bigserial primary key,
  venue_id    uuid not null references venues(id) on delete cascade,
  outlet_id   uuid references outlets(id) on delete cascade,
  actor_id    uuid references users(id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  summary     text not null default '',
  data        jsonb not null default '{}',
  at          timestamptz not null default now()
);
create index on audit_log (venue_id, at desc);
create index on audit_log (outlet_id, at desc);

-- Order lines remember the photo the diner saw, so receipts keep it after the menu changes.
alter table order_lines add column image_media_key text;
