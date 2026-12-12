<p align="center">
  <img src="docs/brand/logo-badge.png" alt="Remote Bites" width="220" />
</p>

<h3 align="center">Order from class. Walk over when it's ready. Skip the queue.</h3>

<p align="center">
  Queue-less food pre-ordering for any place with many counters and not enough time: tech parks, campuses, airports, multiplexes.<br/>
  A diner app, a kitchen app, and the API that keeps them honest. The demo data is modelled on a campus lunch hour.<br/>
  Made by <a href="https://arinsrini.github.io/">Arindham Srinivasan</a>.
</p>

<p align="center">
  <img src="docs/screens/hero-night.jpg" alt="Remote Bites in Night Orbit: home, menu with live counts, order tracker, rotating pickup pass, and the collected screen" />
</p>

---

## The problem

Classes end at 1:00. Lunch ends at 2:00. By the time you walk from AB1 to the food court, the queue is thirty deep, the kitchen hasn't started your dosa, and it's 1:40 before you're holding a plate.

Remote Bites moves the queue into software. You order from your seat at 12:50. The kitchen gets the ticket. The app works out when your food will be plated and how long your walk is, and tells you to **leave at 1:04 so you arrive at 1:10 as it's ready**. You show a pass at the counter and go.

## What's in the box

| | |
|---|---|
| **Diner app** · `apps/diner` | iOS, Android and web. College-email sign-in, every counter's live prep, walk and ready times, menus with live stock and a − count + on every dish, a cart that *holds* your food, pickup slots, payment, a live order tracker, lock-screen Live Activity, leave-now reminders, a rotating QR pass, a collected screen that sends you home, favourites, V-Mart and Remote Prints. |
| **Kitchen app** · `apps/merchant` | For **Staff** (one role per counter, can do everything there): a tablet kitchen display (phone layout too) where tickets flow New → Cooking → Packed → Ready, live stock with one-tap restock, pause during a rush and QR scanning at hand-off. Also a **menu studio** with drafts, review-and-publish, version history and rollback, photo upload with automatic background removal, plus hours, holidays, staff and insights. For the **campus admin**: every restaurant at a glance, adding restaurants with a best-spot suggestion on the map, a campus map editor, brands and sign-in rules. |
| **API** · `services/api` | NestJS, Postgres and Redis. Runs as three processes from one codebase: `api`, `realtime` and `worker`. |
| **Design system** · `packages/ui` | **Night Orbit** and its off-white twin **Daylight**, built from the Remote Bites logo: the yellow orbit, the cobalt spark, the retro lettering. |
| **Contracts** · `packages/contracts` | Types, schemas, the order state machine and pickup-pass crypto, shared by all three. |

## A quick tour

<p align="center"><img src="docs/screens/journey-night.jpg" alt="One order from start to finish: pick a counter, build the order, choose a slot and pay, watch it cook, show the pass, enjoy it" /></p>

<p align="center"><img src="docs/screens/themes.jpg" alt="Night Orbit and Daylight side by side" width="49%" /> <img src="docs/screens/hero-day.jpg" alt="The same screens in Daylight" width="49%" /></p>

<p align="center"><img src="docs/screens/kitchen-board.jpg" alt="Kitchen board on a laptop and a phone: tickets move New, Cooking, Packed, Ready, with live stock" /></p>

*Screens are from the web build of the real apps, running against a seeded lunch rush. Phone frames, status bars and backdrops are added for the README.*

## Engineering highlights

### 1. The stock semaphore
Ten samosas, two hundred hungry people, one lunch rush.

Every batch item is a counting semaphore in Redis: `free = total − sold − held`.

- **Add to cart** takes a *hold*. One atomic Lua script checks and decrements, so two taps in the same millisecond can't both get the last samosa.
- **Remove from cart**, or let the hold expire, and the unit goes back. Holds last 8 minutes, renew while your cart is open, and are capped at 20.
- **A verified payment** converts the hold into a sale, exactly once. Replayed webhooks are no-ops.
- **A payment that lands after its hold expired** re-acquires the stock if it's still free, and is refunded automatically if not.
- **Sold out?** Join a fair first-come waitlist. The next freed unit goes straight into the first person's cart.
- **The same primitive, applied to time**: each kitchen has a capacity semaphore per 10-minute pickup slot, so scheduled orders can't overload it.
- Postgres keeps an append-only **inventory ledger**. If Redis is lost, the counters rebuild from it. (This happened during development, and they did.)

The item screen shows the semaphore directly, one dot per samosa: free, in someone's cart, yours, sold. The dots update live.

**Proof:** `pnpm load:rush` signs in 300 diners and has them all tap *add* on 10 samosas at the same moment, over real HTTP:

```
  holds granted   10   (expected 10)
  told sold out   290
  other errors    0
  counter after   total 20 · sold 10 · held 10 · free 0
  wall time       384 ms for 300 concurrent requests
PASS: never oversold, every loser got a clean answer.
```

### 2. The ETA engine: "leave at 1:04"
Two questions, answered separately:

- **When will the kitchen finish?** A list-scheduling simulation of the live queue. Each kitchen has stations with parallel cooks (two tawas, one fryer, one oven). Each item takes its station for its prep time. Orders already cooking count only their remaining time. Scheduled orders start just early enough not to block the rush. Each kitchen's speed factor learns from real *Preparing → Packed* times. Estimates come as a range (1:08–1:12) that widens the further out they are.
- **How long is your walk?** Dijkstra over a walking graph of the campus: blocks, hostels and counters as nodes, measured walking seconds as edges.

`leaveAt = readyAt − walk`. The app schedules a local "leave now" notification for that moment.

### 3. A pickup pass you can't screenshot
At payment the server issues a random per-order secret. The app derives a fresh code every 30 seconds, offline, like a TOTP: `HMAC-SHA256(secret, "rb1.<order>.<window>")`. The kitchen scans it and the server checks the MAC within ±1 window. A screenshot sent to a friend dies within a minute. If the camera fails, there's a 4-digit fallback code, rate-limited after 5 wrong attempts.

### 4. Events that can't disagree with the database
Order changes and their events are written in **one Postgres transaction** through a transactional outbox. A worker relays the outbox to a Redis stream with `FOR UPDATE SKIP LOCKED`. Every realtime process tails the stream and fans out to its own sockets, so realtime scales horizontally without a socket.io adapter and without duplicate deliveries. Stock changes, which live only in Redis, publish straight to the stream.

### 5. Menus that change without breaking lunch
Kitchens edit a **draft**: sections, dishes, prices, option groups, photos, batch sizes, breakfast-only windows. Diners keep seeing the live menu until someone reviews every change in plain words ("Masala Dosa · Price ₹60 → ₹70") and publishes. Each publish is an immutable **version**; rolling back republishes an old one as a new version, so history is never rewritten. Sold out, availability and stock skip the review and change instantly. Publishing writes the live tables in one transaction, opens stock for new batch dishes through the ledger, and pushes a `menu.published` event so open menus refresh.

### 6. Photos that look designed
Staff upload any phone photo. The API normalises it to WebP and runs a salient-object model (**ISNet**, via onnxruntime, on the API box) to remove the background, keeping the dish and its sides and dropping stray blobs. The cut-out floats on the menu like the bundled artwork. If the model isn't sure, the photo is kept as is and shown on a card. Storage is local disk in development and any S3-compatible bucket in production, with immutable keys behind a CDN.

<p align="center"><img src="docs/screens/campus-shop.jpg" alt="Every counter, V-Mart with cut-out product photos, and Remote Prints" /></p>

<p align="center"><img src="docs/screens/kitchen-studio-insights.jpg" alt="Menu Studio and Insights in the kitchen app" /></p>

### 7. Where should the next canteen go?
When the admin adds a restaurant, the API ranks every free spot on the campus graph by how much a counter there would cut the average walk to food from classrooms and hostels (hostels weighted for late-night demand). It runs on the same Dijkstra the ETA engine uses.

<p align="center"><img src="docs/screens/admin-campus-map.jpg" alt="Campus admin: every restaurant at a glance, and the walking graph" /></p>
<p align="center"><img src="docs/screens/admin-best-spot.png" alt="Adding a restaurant with best-spot suggestions" /></p>

### 8. Sign-in by membership, not by app store
A venue (a campus now, later an office or an airport) lists email domains and the role each one grants:

| Domain | Role |
|---|---|
| `@vitstudent.ac.in` | student |
| `@vit.ac.in` | faculty / staff |
| `@vitalum.ac.in` | alumni |
| any address + invite code | guest |

A 6-digit email code proves ownership. Access tokens are short-lived JWTs. Refresh tokens are random, stored hashed, rotated on every use, and reusing one revokes every session.

## Architecture

```mermaid
flowchart LR
  subgraph Apps["Apps"]
    D[Diner app<br/>iOS · Android · web]
    M[Kitchen app<br/>Staff · campus admin]
  end
  subgraph API["services/api: one codebase, three processes"]
    A[api<br/>REST · auth · menus · media · admin]
    R[realtime<br/>socket.io gateway]
    W[worker<br/>hold reaper · outbox relay · sweeper]
  end
  PG[(Postgres<br/>source of truth · ledger · outbox)]
  RD[(Redis<br/>semaphores · holds · event stream)]
  PAY[Razorpay<br/>or mock gateway]
  S3[(Media<br/>local disk or S3 · CDN)]
  CUT[Background removal<br/>ISNet · onnxruntime]

  D -- HTTPS --> A
  M -- HTTPS --> A
  D <-- WebSocket --> R
  M <-- WebSocket --> R
  A --> PG
  A --> RD
  W --> PG
  W --> RD
  RD -- stream --> R
  PAY -- signed webhook --> A
  A --> CUT
  A --> S3
```

The deep dive is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Redis keys and scripts, the order state machine, failure modes, the data model and the path to scale.

## Run it on your Mac

**You need:** Node 22.12 or newer (v22 LTS), Docker Desktop, and either Expo Go on your phone (same Wi-Fi as the Mac) or the Xcode iOS Simulator / Android Studio emulator.

```bash
# 0. Once: enable pnpm (ships with Node)
corepack enable

# 1. Get the code
cd ~/Developer/Remote-Bites/Remote-Bites
git pull
pnpm install

# 2. Start Postgres, Redis and Mailpit (sign-in emails). Docker Desktop must be running.
pnpm infra:up

# 3. Create the schema and seed the demo campus (5 counters, menus, hours, campus graph, an admin)
pnpm db:migrate
pnpm db:seed

# 4. Start the API (api + realtime + worker in one process for dev)
pnpm dev:api              # http://localhost:4000/health
```

The first time the API starts it downloads the background-removal model (ISNet, about 180 MB) into `services/api/.cache/models`. That happens once; it is git-ignored. For a smaller download set `CUTOUT_MODEL=silueta` (about 45 MB) in `services/api/.env`, or `off` to keep photos as uploaded.

Then, in two more terminals:

```bash
pnpm dev:diner            # press i for iOS Simulator, a for Android, w for web,
                          # or scan the QR with Expo Go on your phone
pnpm dev:merchant         # same, on port 8082; open it on an iPad or a browser window
```

**Signing in.** In the diner app use any `@vitstudent.ac.in`, `@vit.ac.in` or `@vitalum.ac.in` address. In development the code shows up as a "tap to use" chip, and every email also lands in Mailpit at http://localhost:8025. In the kitchen app, tap a counter (for example `gymkhana`) to sign in as its **Staff**, or **campus admin** (`admin@remotebites.dev`).

**Try the whole loop.** In the diner app, set your spot to AB1, open Gymkhana Canteen, hold a samosa, pay (the mock gateway needs no account), then watch the order move in the diner app as you tap Accept → Start cooking → Mark packed → Mark ready on the kitchen board. Scan the pass, or type the order number and 4-digit code.

**Curate a menu.** In the kitchen app as Food Court Staff, open **Menu** → **Add dish**, upload a photo (the background is removed), set a price, and save it to the draft. Open the student app: nothing has changed yet. Back in the kitchen, tap **Review & publish**, read the change list and publish. The dish appears on every open phone. **History** rolls back in one tap.

**Run the campus.** Sign in as `admin@remotebites.dev`. Add a restaurant (the map highlights the best spot), give it a Staff email, then sign in as that person and build its menu. **Map** edits places, paths and walking times; **Access** manages brands and which email domains can sign in.

**Phone on Wi-Fi.** The apps find the API automatically at your Mac's LAN address, port 4000. If your Mac firewall asks, allow Node. To point elsewhere, set `EXPO_PUBLIC_API_URL`.

**Tests**

```bash
pnpm --filter @remote-bites/contracts test   # state machine, pass crypto, opening hours, menu diffs
pnpm test:api                                 # semaphore + ETA, plus the e2e loop and menu studio/admin e2e if the API is running
pnpm load:rush                                # 300 diners vs 10 samosas over HTTP
pnpm load:lunch 1000 40                       # 1,000 students browsing and ordering for 40 s
```

### Optional
- **Razorpay test mode.** Put test keys in `services/api/.env` (see `.env.example`). Checkout switches from the mock gateway to Razorpay Checkout, and `POST /payments/webhooks/razorpay` verifies Razorpay's webhook signature.
- **iOS Live Activity, on your own iPhone for free.** The Lock Screen and Dynamic Island view uses `expo-widgets`, which needs a development build (Expo Go skips it quietly; Android shows an ongoing notification instead). A free Apple ID is enough:
  1. Install Xcode, open it once, and add your Apple ID under Settings → Accounts (this creates a free *Personal Team*). No simulator download is needed.
  2. Plug in the iPhone, tap **Trust**, then turn on Settings → Privacy & Security → **Developer Mode**.
  3. Build and install: `cd apps/diner && RB_IOS_BUNDLE_ID=app.remotebites.diner.yourname pnpm ios:device`. If signing complains, open `apps/diner/ios/RemoteBites.xcworkspace` and pick your Personal Team for both targets.
  4. On the phone, trust your Apple ID under Settings → General → VPN & Device Management, and allow local network access when asked.

  The build asks only for App Groups, which free accounts can sign; it does not use remote push. Free builds expire after 7 days (run step 3 again). Without push, the Live Activity updates while the app is open or recently backgrounded; updates with the app fully closed need a paid account and APNs.
- **Google sign-in.** Set `GOOGLE_CLIENT_IDS` on the API. It accepts Google ID tokens whose email passes the same domain rules.

## Project layout

```
apps/diner           Expo Router app for diners
apps/merchant        Expo Router kitchen display
services/api         NestJS API · db/migrations · src/db/seed.ts
packages/contracts   shared types, zod schemas, order state machine, pass crypto
packages/ui          Night Orbit / Daylight design system
packages/client      API client, session, realtime, prefs (shared by both apps)
tools/load           lunch-rush load test (Node) · tools/k6 (k6 version)
docs                 architecture, brand assets, screenshots
```

## Beyond campus

Nothing here is specific to a college except the seed data:

- **Offices.** People stuck on calls until 1:00 order at 12:45. Domain rules become `@company.com`, and the campus graph becomes floors and lifts.
- **Airports.** Order at security, collect at the gate. The walking graph becomes terminals and gates, and boarding time becomes the deadline the ETA engine plans around.
- **Hospitals, stadiums, tech parks.** Anywhere there's a fixed rush, a short walk and a long queue.

Adding a venue is rows, not code, and now it's screens too: an admin draws the walking graph, adds counters, and hands each one to its Staff, who build their own menus.

## How much traffic

Measured on a small 2-vCPU, 8 GB machine running everything at once (one API process, Postgres, Redis and the load generator):

| Scenario | Result |
|---|---|
| Students using the app at once (browse, open a counter and a dish, add to cart, check the ready time, 40% pay; ~6 s between taps) | **1,000: p95 30 ms, 0 errors, ~575 paid orders/min** · 2,000: still 0 errors but p95 ~2 s, so the single API process is full |
| Paid orders end to end (add → checkout → payment), 50 at once | **~105 orders/s (~6,400/min)**, p50 0.45 s, even with 3,000 orders open at one counter |
| Cart add/remove through the stock semaphore | ~930 req/s, 0 errors, stock exact |
| Live updates | 1,900 phones connected in 1.5 s; a stock change reached all of them within 125 ms |
| Lunch-rush contention | 300 diners vs 10 samosas: exactly 10 holds, never oversold |

The limit is the one API process (one CPU core); Postgres and Redis sit at 10–20%. API processes share nothing, so capacity grows roughly linearly with more of them behind a load balancer. Reproduce with `pnpm load:lunch 1000 40` and `pnpm load:rush`.

## Path to scale

The API is a modular monolith on purpose. Each module owns its tables and talks to the others through events, so any one can become a service when load demands it:

1. **realtime** already runs as its own process. Scale it horizontally first.
2. **inventory** (the Redis semaphores) is next: shard by venue with Redis hash tags.
3. Swap Redis Streams for Kafka behind the `EventBus` interface when you need replay across regions.
4. Split **payments** out when a second gateway or a wallet arrives.

## Vision

Remote Bites is meant to be a product that venues adopt, not a food-delivery marketplace like Swiggy or Zomato. It is software for places that have many counters and not enough time, where the real problem is the queue and the clock, not delivery.

**The problem.** You are in a meeting from 12 to 2, and by the time you get out the food court has a long line, or the dish you wanted is gone. Or you have a call at 1 and need lunch by 12:45, but you cannot tell whether it will be ready. You lose the break or you skip the meal.

**The idea.** Order ahead, pick the time you will arrive, and have the food ready and held for you. No line, no guessing, no sprint across the building.

**Where it fits**
- **Offices and tech parks** (the large complexes with many restaurants under one roof): order from a meeting, collect on the way.
- **Airports:** order from restaurants near your gate, so food is ready even when you are running late for the flight.
- **Universities, colleges and schools:** order between classes and skip the lunch-hour crush. This is where Remote Bites started.
- **Multiplexes and cinemas:** order against your show time, and have snacks ready when you walk in.

**One product, many customers (the plan).** Each customer would run Remote Bites as their own branded product:
- Their name, logo and colour scheme replace ours, so a company's version reads as that company's own (for example "Acme Bites").
- Each restaurant or counter inside the venue has its own logo, menu, hours and stock.
- The look and feel stays the same, and only the branding changes per customer.

**Where it is today.** This is a personal project. The diner app, the kitchen app and the API are built and run against demo data, and it has no real customers or deployments yet. White-label theming, multi-customer setup and billing are the next steps toward this vision.

## Story

Remote Bites started in **July 2023** as a concept and a Figma prototype, after too many lunch hours lost to the queue. In **2026** it was engineered into this: two apps, a shared API, and a lunch rush that never oversells a samosa.

## License

MIT © 2026 [Arindham Srinivasan](https://arinsrini.github.io/)

V-Mart product photos are openly licensed (CC0, public domain and CC BY 2.0); sources and authors are in [packages/ui/assets/food/CREDITS.md](packages/ui/assets/food/CREDITS.md).
