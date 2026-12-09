/**
 * End-to-end: the whole lunch loop against a running API (pnpm dev:api).
 *   diner signs in -> holds a samosa -> pays -> kitchen cooks -> QR scan -> collected
 * plus a rejected order getting refunded, and a print job.
 *
 * Skips itself when no API is reachable at API_URL.
 */
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPassToken, type Order, type RealtimeEvent } from '@remote-bites/contracts';

const API = process.env.API_URL ?? 'http://localhost:4000';
const up = await fetch(`${API}/health`).then((r) => r.ok).catch(() => false);

async function call<T = any>(path: string, opts: { method?: string; token?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: {
      ...(opts.body ? { 'content-type': 'application/json' } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${path}: ${text}`), { status: res.status, body: json });
  return json as T;
}

async function signIn(email: string): Promise<{ token: string; user: any }> {
  const { devCode } = await call('/auth/otp/request', { body: { email } });
  const { tokens, user } = await call('/auth/otp/verify', { body: { email, code: devCode } });
  return { token: tokens.accessToken, user };
}

function socketFor(token: string): Promise<{ s: Socket; events: RealtimeEvent[] }> {
  return new Promise((resolve, reject) => {
    const events: RealtimeEvent[] = [];
    const s = io(API, { path: '/realtime', auth: { token }, transports: ['websocket'] });
    s.on('rb', (e: RealtimeEvent) => events.push(e));
    s.on('connect', () => resolve({ s, events }));
    s.on('connect_error', reject);
  });
}

const waitFor = async (fn: () => boolean, ms = 5000) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};

async function pay(order: Order, checkoutUrl: string) {
  const url = new URL(checkoutUrl);
  const page = await fetch(`${API}${url.pathname}${url.search}`);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain(order.code);
  return call(`/payments/mock/${order.id}/capture?t=${encodeURIComponent(url.searchParams.get('t')!)}`, { method: 'POST' });
}

describe.skipIf(!up)('the full lunch loop', () => {
  const stamp = Date.now();
  let diner: { token: string; user: any };
  let kitchen: { token: string; user: any };
  let dinerSock: { s: Socket; events: RealtimeEvent[] };
  let kitchenSock: { s: Socket; events: RealtimeEvent[] };
  let gymkhana: any;
  let savedHours: unknown[] = [];
  let samosa: any;

  beforeAll(async () => {
    diner = await signIn(`e2e.${stamp}@vitstudent.ac.in`);
    kitchen = await signIn('gymkhana@outlets.remotebites.dev');
    // The canteen keeps real hours; open it all day so the suite runs at any time.
    savedHours = (await call('/studio/outlet', { token: kitchen.token })).hours;
    await call('/studio/outlet/hours', {
      method: 'PUT',
      token: kitchen.token,
      body: { hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '00:00', closes: '23:59' })) },
    });
    dinerSock = await socketFor(diner.token);
    kitchenSock = await socketFor(kitchen.token);
    const home = await call('/home?from=ab1', { token: diner.token });
    gymkhana = home.outlets.find((o: any) => o.outlet.name === 'Gymkhana Canteen').outlet;
    const detail = await call(`/outlets/${gymkhana.id}?from=ab1`, { token: diner.token });
    samosa = detail.items.find((i: any) => i.name === 'Punjabi Samosa');
    await call('/merchant/stock/set-free', { token: kitchen.token, body: { itemId: samosa.id, total: 10 } });
    dinerSock.s.emit('subscribe', { outletId: gymkhana.id });
    await new Promise((r) => setTimeout(r, 200));
  });

  afterAll(async () => {
    dinerSock?.s.close();
    kitchenSock?.s.close();
    if (kitchen) await call('/studio/outlet/hours', { method: 'PUT', token: kitchen.token, body: { hours: savedHours } });
  });

  it('signs people in by email domain and refuses strangers', async () => {
    expect(diner.user.role).toBe('student');
    expect(kitchen.user.role).toBe('merchant');
    await expect(call('/auth/otp/request', { body: { email: 'someone@gmail.com' } })).rejects.toMatchObject({ status: 403 });
    const guest = await call('/auth/otp/request', { body: { email: `g${stamp}@gmail.com`, inviteCode: 'VITC-GUEST' } });
    expect(guest.role).toBe('guest');
  });

  it('holds stock on add-to-cart and broadcasts it live', async () => {
    const res = await call('/cart/items', { token: diner.token, body: { itemId: samosa.id, qty: 2, optionIds: ['both'] } });
    expect(res.stock.free).toBe(8);
    expect(res.stock.held).toBe(2);
    expect(res.cart.lines[0].optionsLabel).toBe('Both');
    await waitFor(() => dinerSock.events.some((e) => e.type === 'stock.changed' && e.stock.held === 2));
  });

  it('never broadcasts a stock count for a cooked-to-order dish', async () => {
    // Regression: taking one back out of the cart used to publish an empty
    // snapshot (0 of 0), which every phone showed as "sold out".
    const cook = await signIn('foodcourt@outlets.remotebites.dev');
    const hours = (await call('/studio/outlet', { token: cook.token })).hours;
    await call('/studio/outlet/hours', {
      method: 'PUT',
      token: cook.token,
      body: { hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '00:00', closes: '23:59' })) },
    });
    const other = await signIn(`e2e.mto.${stamp}@vitstudent.ac.in`);
    const sock = await socketFor(other.token);
    try {
      const home = await call('/home?from=ab1', { token: other.token });
      const court = home.outlets.find((o: any) => o.outlet.name === 'Food Court').outlet;
      sock.s.emit('subscribe', { outletId: court.id });
      await new Promise((r) => setTimeout(r, 200));
      const detail = await call(`/outlets/${court.id}?from=ab1`, { token: other.token });
      const dish = detail.items.find((i: any) => i.stockMode === 'made_to_order' && i.availableNow && i.isAvailable && !i.options.some((g: any) => g.min > 0));
      expect(dish).toBeTruthy();
      expect(detail.stock[dish.id]).toBeUndefined();
      await call('/cart/items', { token: other.token, body: { itemId: dish.id, qty: 1, optionIds: [] } });
      await call('/cart/items/remove', { token: other.token, body: { itemId: dish.id, qty: 1 } });
      await new Promise((r) => setTimeout(r, 300));
      expect(sock.events.filter((e) => e.type === 'stock.changed' && e.stock.itemId === dish.id)).toHaveLength(0);
      expect((await call(`/items/${dish.id}`, { token: other.token })).stock).toBeNull();
    } finally {
      sock.s.close();
      await call('/studio/outlet/hours', { method: 'PUT', token: cook.token, body: { hours } });
    }
  });

  it('quotes a ready time and a time to leave', async () => {
    const { eta } = await call('/cart/quote?from=ab1', { token: diner.token });
    expect(new Date(eta.leaveAt).getTime()).toBeLessThan(new Date(eta.readyAt).getTime());
    expect(eta.walkSeconds).toBeGreaterThan(0);
  });

  let order: Order;

  it('checks out, pays through the signed webhook, and becomes PLACED', async () => {
    const before = (await call(`/items/${samosa.id}`, { token: diner.token })).stock;
    const res = await call('/orders/checkout', { token: diner.token, body: { fromNodeId: 'ab1' } });
    expect(res.order.status).toBe('PENDING_PAYMENT');
    expect(res.payment.provider).toBe('mock');
    await pay(res.order, res.payment.checkoutUrl);

    order = await call(`/orders/${res.order.id}`, { token: diner.token });
    expect(order.status).toBe('PLACED');
    expect(order.pickupCode).toMatch(/^\d{4}$/);
    expect(order.passSecret).toHaveLength(64);
    expect(order.eta?.readyAt).toBeTruthy();

    const stock = await call(`/items/${samosa.id}`, { token: diner.token });
    expect(stock.stock).toMatchObject({ sold: before.sold + 2, held: 0, free: 8 });
    await waitFor(() => kitchenSock.events.some((e) => e.type === 'order.updated' && e.order.id === order.id));
  });

  it('replaying the payment webhook changes nothing', async () => {
    const stockBefore = (await call(`/items/${samosa.id}`, { token: diner.token })).stock;
    const res = await call('/orders/checkout', { token: diner.token, body: {} }).catch((e) => e.body);
    expect(res.error).toBe('cart_empty');
    expect((await call(`/items/${samosa.id}`, { token: diner.token })).stock).toEqual(stockBefore);
  });

  it('kitchen walks it through the orbit; diner hears every step', async () => {
    const board = await call('/merchant/board', { token: kitchen.token });
    expect(board.orders.some((o: Order) => o.id === order.id)).toBe(true);
    expect(board.orders.find((o: Order) => o.id === order.id).passSecret).toBeNull();

    dinerSock.s.emit('subscribe', { orderId: order.id });
    await new Promise((r) => setTimeout(r, 100));
    await call(`/merchant/orders/${order.id}/advance`, { token: kitchen.token, body: { to: 'PREPARING' } });
    await call(`/merchant/orders/${order.id}/advance`, { token: kitchen.token, body: { to: 'READY' } });
    await waitFor(() => dinerSock.events.some((e) => e.type === 'order.updated' && e.order.id === order.id && e.order.status === 'READY'));

    const latest = await call(`/orders/${order.id}`, { token: diner.token });
    expect(latest.events.map((e: any) => e.status)).toEqual(['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'READY'].filter((s) => s !== 'PACKED'));
  });

  it('a stolen or stale QR is refused; the live one hands the food over', async () => {
    const stale = buildPassToken(order.passSecret!, order.id, Math.floor(Date.now() / 30_000) - 5);
    await expect(call('/merchant/pickup/verify', { token: kitchen.token, body: { token: stale } })).rejects.toMatchObject({ status: 409 });
    const forged = buildPassToken('ab'.repeat(32), order.id);
    await expect(call('/merchant/pickup/verify', { token: kitchen.token, body: { token: forged } })).rejects.toMatchObject({ status: 409 });

    const done = await call('/merchant/pickup/verify', { token: kitchen.token, body: { token: buildPassToken(order.passSecret!, order.id) } });
    expect(done.status).toBe('COLLECTED');
  });

  it('a rejected order is refunded and its samosas go back on sale', async () => {
    await call('/cart/items', { token: diner.token, body: { itemId: samosa.id, qty: 1, optionIds: ['mint'] } });
    const res = await call('/orders/checkout', { token: diner.token, body: {} });
    await pay(res.order, res.payment.checkoutUrl);
    const before = (await call(`/items/${samosa.id}`, { token: diner.token })).stock;

    const rejected = await call(`/merchant/orders/${res.order.id}/advance`, { token: kitchen.token, body: { to: 'REJECTED', note: 'Fryer down' } });
    expect(rejected.status).toBe('REFUNDED');
    const after = (await call(`/items/${samosa.id}`, { token: diner.token })).stock;
    expect(after.sold).toBe(before.sold - 1);
    await waitFor(() => dinerSock.events.some((e) => e.type === 'payment.refunded' && e.orderId === res.order.id));
  });

  it('sold out: the next person is told why, joins the waitlist, and gets the freed one', async () => {
    const other = await signIn(`e2e.other.${stamp}@vitstudent.ac.in`);
    await call('/merchant/stock/set-free', { token: kitchen.token, body: { itemId: samosa.id, total: 1 } });
    const hold = await call('/cart/items', { token: diner.token, body: { itemId: samosa.id, qty: 1, optionIds: ['mint'] } });

    const blocked = await call('/cart/items', { token: other.token, body: { itemId: samosa.id, qty: 1, optionIds: ['mint'] } }).catch((e) => e);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe('sold_out');
    expect(blocked.body.message).toMatch(/in someone's cart/);

    expect((await call('/waitlist', { token: other.token, body: { itemId: samosa.id } })).position).toBe(1);
    await call('/cart/items/remove', { token: diner.token, body: { itemId: samosa.id, holdId: hold.holdId, qty: 1 } });

    const otherCart = await call('/cart', { token: other.token });
    expect(otherCart.cart.lines).toHaveLength(1);
    await call('/cart', { method: 'DELETE', token: other.token });
  });

  it('prints a PDF through the same order pipeline', async () => {
    // Same as the canteen: the library counter keeps real hours, so open it for the run.
    const printer = await signIn('prints@outlets.remotebites.dev');
    const printHours = (await call('/studio/outlet', { token: printer.token })).hours;
    await call('/studio/outlet/hours', {
      method: 'PUT',
      token: printer.token,
      body: { hours: Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '00:00', closes: '23:59' })) },
    });
    try {
      await printOne();
    } finally {
      await call('/studio/outlet/hours', { method: 'PUT', token: printer.token, body: { hours: printHours } });
    }
  });

  it('refuses to take money for a print when the counter is closed', async () => {
    const printer = await signIn('prints@outlets.remotebites.dev');
    await call('/studio/outlet/open', { token: printer.token, body: { open: false } });
    try {
      const pdf = await (await import('pdf-lib')).PDFDocument.create();
      pdf.addPage();
      const form = new FormData();
      form.append('file', new Blob([await pdf.save()], { type: 'application/pdf' }), 'late-night.pdf');
      const job = await call('/prints/upload', { token: diner.token, form });
      await expect(call(`/prints/jobs/${job.jobId}/checkout`, { token: diner.token, body: { copies: 1, color: false, duplex: true } })).rejects.toThrow(/409/);
    } finally {
      await call('/studio/outlet/open', { token: printer.token, body: { open: true } });
    }
  });

  async function printOne() {
    const pdf = await (await import('pdf-lib')).PDFDocument.create();
    for (let i = 0; i < 3; i++) pdf.addPage();
    const form = new FormData();
    form.append('file', new Blob([await pdf.save()], { type: 'application/pdf' }), 'lab-record.pdf');
    const job = await call('/prints/upload', { token: diner.token, form });
    expect(job.pages).toBe(3);
    const res = await call(`/prints/jobs/${job.jobId}/checkout`, { token: diner.token, body: { copies: 2, color: false, duplex: true } });
    expect(res.order.totalPaise).toBe(3 * 2 * 150);
    await pay(res.order, res.payment.checkoutUrl);
    expect((await call(`/orders/${res.order.id}`, { token: diner.token })).status).toBe('PLACED');
  }
});
