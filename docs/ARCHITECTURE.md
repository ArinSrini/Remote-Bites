# Remote Bites architecture

This is the engineering reference. For running the project, see the [README](../README.md).

## 1. Shape of the system

```
apps/diner ─┐                                ┌─ Postgres  source of truth, ledger, outbox
            ├─ HTTPS ─ api ─────────────────┤
apps/merchant┘           │                   └─ Redis     semaphores, holds, slots, event stream
            └─ WebSocket ─ realtime ◄── stream ── worker (reaper, outbox relay, sweeper)
```

One NestJS codebase boots as any of three roles (`RB_ROLE=api|realtime|worker`, or `all` for development). They share code and data, not memory, so each scales on its own.

| Module | Owns | Talks to others through |
|---|---|---|
| auth | users, sessions, venue domain rules, invites | JWT claims |
| catalog | venues, outlets, menu items, campus graph | reads only |
| inventory | Redis stock semaphores, holds, slots, waitlists; `inventory_ledger` | `stock.changed`, `slot.changed`, `waitlist.freed` |
| cart | nothing: the cart *is* the diner's live holds | inventory |
| orders | orders, lines, events, pickup codes and pass secrets | outbox → `order.updated`, `payment.refunded` |
| payments | payment intents, gateway calls, webhook verification | orders (capture) |
| eta | campus graph cache, kitchen speed factors | `order.eta` |
| realtime | socket rooms | event stream |
| prints | print jobs, PDF page counting | orders |

## 2. The stock semaphore

### Keys

| Key | Type | Contents |
|---|---|---|
| `stk:{item}` | hash | `total`, `sold`, `held` → `free = total − sold − held` |
| `hold:{hold}` | hash | item, outlet, user, qty, options, unit price, `state` (`cart`/`paying`), `createdAt`, `expAt`, `stockless` |
| `holds:exp` | zset | hold id → expiry (ms); drained by the reaper |
| `cart:{user}` | set | the diner's live hold ids |
| `committed:{hold}` | string | idempotency marker for commit (48 h) |
| `slot:{outlet}:{start}` | hash | `cap`, `used` per 10-minute pickup slot |
| `wl:{item}` / `wlset:{item}` | list / set | FIFO waitlist plus a dedupe set |

### Scripts (all atomic Lua, `services/api/src/modules/inventory/scripts.ts`)

| Script | What it does |
|---|---|
| `acquire` | if `free ≥ qty`: `held += qty`, write the hold, index its expiry, add it to the cart. Made-to-order items create a *stockless* hold (cart line only). |
| `release` | give back part or all of a hold; refuses a `paying` hold unless forced |
| `touch` | renew cart holds to `now + 8 min`, never past `createdAt + 20 min` |
| `freeze` | checkout: every hold must still exist, then all move to `paying` with the payment window as expiry. All or nothing. |
| `thaw` | payment abandoned: `paying` holds go back to the cart |
| `commit` | payment verified: `held −= q, sold += q`, delete the hold, set the marker. If the hold has expired, take stock directly if free (`reacquired`), else report `sold_out`. A second call returns `duplicate`. |
| `uncommit` | refund: `sold −= q` |
| `reap` | release every hold whose expiry has passed; returns touched items for broadcasting and waitlist service |
| `setFree` | merchant says "there are N right now": `total = sold + held + N` |
| `acquireSlot` / `releaseSlot` | the same pattern for kitchen capacity |

Each script reads hold data to find its `stk:` key, which is fine on a single Redis primary. Sharding means hash-tagging keys by outlet.

### Ledger and recovery
Every `OPEN`, `RESTOCK`, `ADJUST`, `SALE` and `UNSALE` is appended to `inventory_ledger`. If a `stk:` key is missing (Redis restarted without persistence), `ensureStocked` rebuilds `total` and `sold` from the ledger since the last `OPEN`, and `held` starts at 0. Carts are lost in that case, sales are not.

### Waitlist fairness
When units free up (release, reap, restock, refund), `serveWaitlist` pops the first waiting diner, places a 3-minute hold directly in their cart, and emits `waitlist.freed` to them. First come, first served, and nobody has to win a tap race.

## 3. Order lifecycle

```
PENDING_PAYMENT ─► PLACED ─► ACCEPTED ─► PREPARING ─► PACKED ─► READY ─► COLLECTED
      │              │          │            │                     │
      ▼              ▼          ▼            ▼                     ▼
   EXPIRED*      REJECTED   CANCELLED    CANCELLED           NOT_COLLECTED
                     └──────────┴────────────┴──► REFUNDED
* a late payment can revive EXPIRED -> PLACED if stock is still free
```

Allowed transitions, and *who* may make each (`diner`, `merchant`, `system`), live in `packages/contracts/src/order.ts` and are enforced by the API. The kitchen may jump PLACED → PREPARING in one tap. The skipped ACCEPTED step is still recorded, so the event history is complete.

Every transition writes, in one transaction:
1. the new status and its timestamp column,
2. an `order_events` row (status, actor, note),
3. an `outbox` row with the `order.updated` event (no secrets in it).

### Checkout and payment

```
diner ─ POST /orders/checkout ─► freeze holds ─► take kitchen slot ─► order PENDING_PAYMENT ─► payment intent
diner ─ web view ─► gateway page ─► (Razorpay Checkout | mock UPI sheet)
gateway ─ signed webhook ─► verify HMAC over raw body ─► onPaymentCaptured
onPaymentCaptured:
  payment row already captured? → return (idempotent)
  order not PENDING_PAYMENT/EXPIRED? → refund, no stock touched
  commit every hold (Redis, idempotent per hold)
  any sold_out → uncommit the rest, CANCELLED → REFUNDED, slot released, refund issued
  else in one tx: payment captured, pickup code + pass secret, SALE ledger rows, PLACED
  recompute ETAs for the outlet
```

The mock gateway builds a webhook body and signs it with `MOCK_WEBHOOK_SECRET`, then feeds it through the same verification and capture path. The mock and Razorpay paths differ only at the edge.

## 4. ETA engine (`services/api/src/modules/eta/engine.ts`)

**Walking.** The campus is an undirected weighted graph (`campus_nodes`, `campus_edges` in seconds). Dijkstra with a linear scan, since the graph has tens of nodes. It's cached per venue for a minute.

**Kitchen.** `simulateKitchen(orders, stations, now, factor)`:
1. Each station has N cooks, each free at `now`.
2. Orders are ranked: already cooking first, then by the earliest time they *can* start. A scheduled order starts at `slot − prep − 1 min`, so it doesn't block the rush.
3. Each unit of each line is a task at its station. It takes the earliest-free cook, no earlier than the order's start.
4. `ready = last task end + 45 s packing`, or the pickup slot if later.
5. `late = ready + max(1 min, 30% of time remaining)`.
6. Tasks already cooking count only their remaining time (minimum 30 s).

**Learning.** When an order goes PREPARING → PACKED/READY, `factor ← 0.8·factor + 0.2·(actual / expected)`, clamped to [0.5, 2.5], per outlet.

**Output.** `{ readyAt, readyAtLate, walkSeconds, leaveAt = readyAt − walk, queueAhead }`. It's recomputed for every live order at an outlet after any change there, and pushed as `order.eta`.

## 5. Realtime

- Clients connect to `/realtime` with their access token. They join `user:{id}` automatically, merchants also join `outlet:{id}`.
- Diners `subscribe` to `outlet:{id}` (menu stock) and `order:{id}`. Access is checked: same venue for outlets, owner or kitchen for orders.
- The worker relays outbox rows to the `rb:events` stream with `FOR UPDATE SKIP LOCKED` (safe with several workers). Every realtime process `XREAD`s the stream from its own position and emits to its local sockets.
- No socket.io adapter is needed, and no event is delivered twice.
- Apps patch their query caches in place from events. Stock dots, board columns and ETAs change without refetching.

## 6. Pickup pass

```
secret = 32 random bytes, issued at capture, sent only to the order's diner
token  = "rb1.<orderId>.<window>." + hex(HMAC-SHA256(secret, "rb1.<orderId>.<window>"))[0:20]
window = floor(unix_seconds / 30)
```

The server accepts `window ± 1` and compares in constant time. The code is computed on the device (`packages/contracts/src/pass.ts`), so the pass works without signal. The fallback is the order number plus a 4-digit code, locked after 5 wrong attempts.

## 7. Identity

- Sign-in: email → 6-digit code (hashed in Redis, 10 minutes, 5 attempts, 5 sends per 15 minutes).
- Role: a pre-provisioned account keeps its role (merchants). Otherwise the venue's domain rules decide, otherwise an invite code, otherwise refused.
- Tokens: a 15-minute HS256 JWT (`sub`, `role`, `venue`, `outlet`). The 30-day refresh token is stored as a SHA-256 hash and rotated on every use. Presenting a revoked refresh token revokes all of that user's sessions (theft detection).
- Every route is authenticated unless marked `@Public()`. Role checks use `@Roles()`. Merchant routes are always scoped to the token's outlet.

## 8. Failure modes

| What happens | What the system does |
|---|---|
| Two diners tap the last unit at once | Lua serialises them: one hold, one clean `409 sold_out` with the reason |
| Diner closes the app with a full cart | Holds expire in at most 20 minutes; the reaper returns stock within a second |
| Payment webhook arrives twice | Payment row is `captured`: no-op. Per-hold commit markers: no double sale |
| Payment lands after the hold expired | Re-acquire if free (order revived), else full refund and a banner explaining why |
| Kitchen rejects or cancels a paid order | Refund, `UNSALE` ledger rows, stock back on sale, waitlist served |
| Diner never collects | READY + 15 min → NOT_COLLECTED by the sweeper |
| Redis restarts empty | Counters rebuilt from the ledger on next read; carts reset |
| A realtime process dies | Clients reconnect to another and re-join their rooms automatically |
| Phone loses signal at the counter | The QR is computed offline from the stored secret |

## 9. Data model

```
venues ─┬─ venue_domain_rules          who may sign in, as what
        ├─ campus_nodes ── campus_edges the walking graph (ETA, best spot)
        ├─ users                        diners, Staff (role merchant + outlet), admins
        └─ outlets ──── brands          Mega / Small / Insta Bites, V-Mart, Prints, + custom
             ├─ outlet_hours, outlet_closures
             ├─ menu_categories          live sections
             ├─ menu_items ── inventory_ledger
             ├─ menu_drafts              the one working draft (absent = same as live)
             └─ menu_versions            every published snapshot, immutable
media                                    original · cut-out · thumbnail keys
orders ── order_lines · order_events · payments
outbox · audit_log · print_jobs · sessions · invite_codes
```

Schema: `services/api/db/migrations/0001_init.sql` (orders, stock, identity) and `0002_catalog_v2.sql` (brands, media, sections, drafts, versions, hours, audit). Money is integer paise everywhere. Dishes are never deleted: leaving the menu sets `archived_at`, so old orders and the stock ledger still resolve.

## 10. Menu curation

The live menu is the newest row in `menu_versions`. `menu_items` and `menu_categories` are its **projection**: what carts, checkout, orders and the ledger join against, so the hot path never parses JSON.

| Step | What happens |
|---|---|
| Edit | Every studio call locks the outlet row, loads the draft (or clones the live snapshot), applies one change, keeps sort keys dense, and saves. If the draft now equals live, it's deleted. |
| Review | `diffMenus(live, draft)` (in `packages/contracts`) lists changes in kitchen words. The same function drives history ("what v7 changed"). |
| Publish | One transaction: upsert categories and items from the snapshot, archive what left, materialise each dish's option groups onto `menu_items.options`, write an `OPEN` ledger row for batch dishes that were never stocked, insert version *n+1*, delete the draft, stage `menu.published` in the outbox, write the audit row. After commit, Redis counters for new batch dishes are built from the ledger. |
| Roll back | Apply an old snapshot exactly like a publish, as version *n+1* with the note "Rolled back to v*k*". |
| Instant | `is_available` (sold out), stock and pause are live switches outside versions. |

Option groups ("Spice", "Add-ons") live in the snapshot and are shared: edit once and every dish using it changes in the same publish. Choice ids are stable across versions, so carts holding `["mint"]` stay valid.

**Hours.** `openState(hours, closures, localTime(now, venue.timezone))` (pure, in contracts) produces `isOpen` and the line diners see ("Opens 7:30", "Closes 22:30", "Closed today · Pongal", "Opens Fri 9:00"). Cart and checkout refuse closed counters; `itemWindow()` does the same for breakfast-only dishes.

## 11. Media pipeline

`POST /media` (Staff or admin) → sharp validates and orients the image and caps it at 1600 px → the original is stored as WebP → for dish photos the image is resized to the model's input (1024² for ISNet, 320² for Silueta), normalised and run through onnxruntime → the mask is min-max normalised and hardened → `keepSubject()` keeps the largest region plus sizeable neighbours that aren't cut off by the frame and drops far-away blobs → the alpha is resized to full size and joined to the RGB → trimmed and stored as `cutout.webp` → a 400 px thumbnail. If the subject covers less than 2% or more than 92% of the frame, the photo is kept plain. A PNG that already has transparency is kept as is.

Keys are `dish/<uuid>/{original,cutout,thumb}.webp` and never reused, so they're served with `Cache-Control: immutable`. `MediaStorage` has a local-disk driver (served at `/media`) and an S3 driver (S3, R2, MinIO), with `MEDIA_PUBLIC_URL` for a CDN. The model is fetched once into `MODEL_DIR` on first boot and warmed in the background. If it can't be fetched, uploads still work, just without cut-outs.

## 12. Roles and admin

| Role | Can |
|---|---|
| student · faculty · staff · alumni · guest | order (diner app) |
| **Staff** (`merchant`, bound to one outlet) | everything for that counter: orders, stock, menu studio, publish/rollback, hours, closures, staff, insights |
| **admin** (per venue) | add/edit/hide restaurants, open any counter's studio with `?outlet=`, campus places/paths/walk times, best-spot ranking, brands, sign-in rules, activity |

`OutletScope` resolves the counter for every studio call: Staff are pinned to their own; admins must name one in their venue. Removing Staff sets `disabled_at` and revokes their sessions. "Staff" is the internal `merchant` role, because `staff` already means university staff diners. Every publish, rollback, hours change, staff change and admin action writes `audit_log`.

## 13. Testing

| Suite | Covers |
|---|---|
| `packages/contracts` | state machine permissions, pass rotation, skew, tampering |
| `services/api/test/semaphore.test.ts` | 500-way contention, release, reap, exactly-once commit, late payment, freeze atomicity, mixed rush, hold cap, slot capacity, waitlist |
| `services/api/test/eta.test.ts` | Dijkstra, queueing on one station, parallel cooks, remaining time, scheduled orders not blocking the rush, uncertainty, learning, best-spot ranking |
| `packages/contracts/src/catalog.test.ts` | opening hours across time zones, split shifts, holidays, serving windows; menu diffs |
| `services/api/test/e2e.test.ts` | the full loop over HTTP and WebSocket against a running API |
| `services/api/test/studio.e2e.test.ts` | draft invisibility, photo upload + cut-out, review, publish, instant sold-out, serving windows, rollback, holidays, admin creating a restaurant + place + Staff, access control |
| `tools/load/samosa-rush.mjs` | N concurrent diners vs a batch, over HTTP |
