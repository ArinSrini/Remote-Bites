#!/usr/bin/env node
/**
 * Lunch-rush load test over real HTTP.
 *
 *   N diners sign in, then all tap "add" on the same samosa batch at once.
 *   Pass criteria: exactly STOCK holds succeed, the rest get a clean 409,
 *   and the live counter balances (sold + held + free = total).
 *
 *   node tools/load/samosa-rush.mjs [diners=300] [stock=10]
 *
 * Needs the API running locally with DEV_EXPOSE_OTP=true.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const DINERS = Number(process.argv[2] ?? 300);
const STOCK = Number(process.argv[3] ?? 10);

async function call(path, { token, body, method } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function signIn(email) {
  const req = await call('/auth/otp/request', { body: { email } });
  if (!req.json?.devCode) throw new Error(`Sign-in for ${email} failed (${req.status}): ${req.json?.message ?? 'is DEV_EXPOSE_OTP on?'}`);
  const ver = await call('/auth/otp/verify', { body: { email, code: req.json.devCode } });
  return ver.json.tokens.accessToken;
}

const run = Date.now();
console.log(`Signing in ${DINERS} diners…`);
const kitchen = await signIn('gymkhana@outlets.remotebites.dev');
const tokens = [];
for (let i = 0; i < DINERS; i += 25) {
  tokens.push(...(await Promise.all(Array.from({ length: Math.min(25, DINERS - i) }, (_, j) => signIn(`rush.${run}.${i + j}@vitstudent.ac.in`)))));
}

const home = await call('/home', { token: tokens[0] });
const gym = home.json.outlets.find((o) => o.outlet.brand === 'small').outlet;
const menu = await call(`/outlets/${gym.id}`, { token: tokens[0] });
const samosa = menu.json.items.find((i) => i.name === 'Punjabi Samosa');
await call('/merchant/stock/set-free', { token: kitchen, body: { itemId: samosa.id, total: STOCK } });
const before = (await call(`/items/${samosa.id}`, { token: tokens[0] })).json.stock;

console.log(`${DINERS} diners tap "add" on ${STOCK} samosas at the same moment…`);
const t0 = performance.now();
const results = await Promise.all(
  tokens.map((token) => call('/cart/items', { token, body: { itemId: samosa.id, qty: 1, optionIds: ['mint'] } })),
);
const ms = performance.now() - t0;

const ok = results.filter((r) => r.status === 200).length;
const soldOut = results.filter((r) => r.status === 409 && r.json?.error === 'sold_out').length;
const other = results.length - ok - soldOut;
const after = (await call(`/items/${samosa.id}`, { token: tokens[0] })).json.stock;

console.log(`\n  holds granted   ${ok}   (expected ${STOCK})`);
console.log(`  told sold out   ${soldOut}`);
console.log(`  other errors    ${other}`);
console.log(`  counter after   total ${after.total} · sold ${after.sold} · held ${after.held} · free ${after.free}`);
console.log(`  wall time       ${ms.toFixed(0)} ms for ${DINERS} concurrent requests\n`);

// Clean up so the canteen isn't left with 10 held samosas.
await Promise.all(tokens.map((token) => call('/cart', { token, method: 'DELETE' })));

const balanced = after.sold + after.held + after.free === after.total;
const pass = ok === STOCK && other === 0 && balanced && after.held - before.held === STOCK;
console.log(pass ? 'PASS: never oversold, every loser got a clean answer.' : 'FAIL');
process.exit(pass ? 0 : 1);
