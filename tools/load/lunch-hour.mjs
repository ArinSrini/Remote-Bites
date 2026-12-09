/**
 * Lunch hour: N students using the app at once, the way people actually do.
 * Each one opens the home screen, looks at a counter, opens a dish, adds it to
 * the cart, checks the ready time, and 40% of the time pays. Pauses between
 * taps average THINK ms. Reports throughput and latency percentiles.
 *
 *   node tools/load/lunch-hour.mjs [students=500] [seconds=40] [thinkMs=6000]
 *
 * Needs the API running and direct database access: it creates bench students
 * and signs their access tokens with JWT_SECRET (the dev default unless set).
 * Run it against a development database only.
 */
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../services/api/package.json', import.meta.url));
const pg = require('pg');
const { SignJWT } = await import(require.resolve('jose'));

const [USERS = 500, SECS = 40, THINK = 6000] = process.argv.slice(2).map(Number);
const API = new URL(process.env.API_URL ?? 'http://localhost:4000');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://remotebites:remotebites@localhost:5432/remotebites' });
await db.connect();

const venue = (await db.query(`select id from venues where slug = 'vit-chennai'`)).rows[0].id;
await db.query(
  `insert into users (venue_id, email, name, role, home_node_id)
   select $1, 'lunch' || g || '@vitstudent.ac.in', 'Student ' || g, 'student', 'ab1' from generate_series(1, $2) g
   on conflict (email) do nothing`,
  [venue, USERS],
);
const ids = (await db.query(`select id from users where email like 'lunch%@vitstudent.ac.in' order by email limit $1`, [USERS])).rows;
const key = new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-only-secret-change-me-please');
const tokens = await Promise.all(
  ids.map((u) =>
    new SignJWT({ role: 'student', venue, outlet: null }).setProtectedHeader({ alg: 'HS256' }).setSubject(u.id).setIssuedAt().setIssuer('remote-bites').setExpirationTime('1h').sign(key),
  ),
);
const outlets = (await db.query(`select id, name from outlets where name in ('Gymkhana Canteen', 'Insta Café')`)).rows.map((r) => r.id);
const item = (await db.query(`select id from menu_items where name = 'Masala Chai'`)).rows[0].id;
// Enough kitchen capacity that we measure the system, not "slot full".
await db.query(`update outlets set slot_capacity = greatest(slot_capacity, 100000) where id = any($1::uuid[])`, [outlets]);
const kitchen = (await db.query(`select id, outlet_id from users where email = 'gymkhana@outlets.remotebites.dev'`)).rows[0];
await db.end();

// And enough chai: the kitchen restocks through the API, so the ledger and the live counter agree.
const staff = await new SignJWT({ role: 'merchant', venue, outlet: kitchen.outlet_id }).setProtectedHeader({ alg: 'HS256' }).setSubject(kitchen.id).setIssuedAt().setIssuer('remote-bites').setExpirationTime('1h').sign(key);
const needed = USERS * Math.ceil(SECS / ((THINK * 5) / 1000) + 2);
for (let added = 0; added < needed; added += 500) {
  await fetch(new URL('/merchant/stock/restock', API), {
    method: 'POST',
    headers: { authorization: `Bearer ${staff}`, 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: item, add: 500 }),
  });
}

const agent = new http.Agent({ keepAlive: true, maxSockets: 400 });
function req(method, path, token, body) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(
      { host: API.hostname, port: API.port, method, path, agent, headers: { authorization: `Bearer ${token}`, ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } },
      (res) => {
        let b = '';
        res.on('data', (c) => (b += c));
        res.on('end', () => resolve({ ok: res.statusCode < 400, ms: performance.now() - t0, body: b }));
      },
    );
    r.on('error', () => resolve({ ok: false, ms: performance.now() - t0, body: '' }));
    if (data) r.write(data);
    r.end();
  });
}

const lat = [];
let ok = 0;
let failed = 0;
let paid = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(THINK * (0.5 + Math.random()));
const errors = new Map();
const rec = (x) => (lat.push(x.ms), x.ok ? ok++ : (failed++, errors.set(x.body.slice(0, 100), (errors.get(x.body.slice(0, 100)) ?? 0) + 1)), x);
const end = Date.now() + SECS * 1000;

async function student(token) {
  await sleep(Math.random() * THINK);
  await req('DELETE', '/cart', token);
  while (Date.now() < end) {
    rec(await req('GET', '/home?from=ab1', token));
    await think();
    rec(await req('GET', `/outlets/${outlets[Math.floor(Math.random() * outlets.length)]}?from=ab1`, token));
    await think();
    rec(await req('GET', `/items/${item}`, token));
    await think();
    rec(await req('POST', '/cart/items', token, { itemId: item, qty: 1, optionIds: [] }));
    rec(await req('GET', '/cart/quote?from=ab1', token));
    await think();
    if (Math.random() < 0.4) {
      const c = rec(await req('POST', '/orders/checkout', token, { fromNodeId: 'ab1' }));
      if (c.ok) {
        const { order, payment } = JSON.parse(c.body);
        const t = new URL(payment.checkoutUrl).searchParams.get('t');
        if (rec(await req('POST', `/payments/mock/${order.id}/capture?t=${encodeURIComponent(t)}`, token)).ok) paid++;
      }
    } else rec(await req('DELETE', '/cart', token));
    await think();
  }
}

const start = Date.now();
await Promise.all(tokens.map(student));
const secs = (Date.now() - start) / 1000;
lat.sort((a, b) => a - b);
const p = (q) => Math.round(lat[Math.floor(lat.length * q)] ?? 0);
console.log(
  `${USERS} students for ${Math.round(secs)} s · ${(ok / secs).toFixed(0)} req/s · p50 ${p(0.5)} ms · p95 ${p(0.95)} ms · p99 ${p(0.99)} ms · ${failed} failed · ${Math.round((paid / secs) * 60)} paid orders/min`,
);
if (failed) console.log([...errors].sort((a, b) => b[1] - a[1]).slice(0, 5));
agent.destroy();
process.exit(failed ? 1 : 0);
