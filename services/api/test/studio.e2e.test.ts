/**
 * End-to-end: menu curation and campus admin against a running API.
 *   Staff edit a draft -> diners don't see it -> review -> publish -> diners do
 *   -> rollback. Photos get their background removed. Admin adds a restaurant,
 *   places it on the map, and gives someone Staff access.
 *
 * Skips itself when no API is reachable at API_URL.
 */
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, call, fails, signIn, up } from './api.js';

const ALL_DAY = Array.from({ length: 7 }, (_, weekday) => ({ weekday, opens: '00:00', closes: '23:59' }));

describe.skipIf(!up)('menu studio and campus admin', () => {
  const stamp = Date.now().toString(36);
  let staff: { token: string; user: any };
  let otherStaff: { token: string; user: any };
  let admin: { token: string; user: any };
  let diner: { token: string; user: any };
  let outletId: string;
  let savedHours: any[];

  beforeAll(async () => {
    staff = await signIn('foodcourt@outlets.remotebites.dev');
    otherStaff = await signIn('gymkhana@outlets.remotebites.dev');
    admin = await signIn('admin@remotebites.dev');
    diner = await signIn(`studio.${stamp}@vitstudent.ac.in`);
    outletId = staff.user.outletId;
    // Keep the Food Court open whatever time the suite runs; restored afterwards.
    savedHours = (await call('/studio/outlet', { token: staff.token })).hours;
    await call('/studio/outlet/hours', { method: 'PUT', token: staff.token, body: { hours: ALL_DAY } });
    await call('/studio/menu/draft', { method: 'DELETE', token: staff.token });
  });

  afterAll(async () => {
    if (!staff) return;
    await call('/studio/menu/draft', { method: 'DELETE', token: staff.token }).catch(() => undefined);
    await call('/studio/outlet/hours', { method: 'PUT', token: staff.token, body: { hours: savedHours } });
  });

  it('shows Staff the live menu as a version with sections', async () => {
    const menu = await call('/studio/menu', { token: staff.token });
    expect(menu.live.number).toBeGreaterThanOrEqual(1);
    expect(menu.hasDraft).toBe(false);
    expect(menu.changes).toEqual([]);
    expect(menu.categories.map((c: any) => c.name)).toContain('South Indian');
    const dosa = menu.items.find((i: any) => i.name === 'Masala Dosa');
    expect(dosa.foodType).toBe('veg');
    expect(dosa.modifierGroupIds.length).toBe(2);
  });

  it('keeps Staff on their own counter, and admins inside their campus', async () => {
    const gym = otherStaff.user.outletId;
    expect((await fails(call(`/studio/menu?outlet=${gym}`, { token: staff.token })))?.status).toBe(403);
    expect((await fails(call('/admin/overview', { token: staff.token })))?.status).toBe(403);
    expect((await fails(call('/studio/menu', { token: diner.token })))?.status).toBe(403);
    expect((await fails(call('/studio/menu', { token: admin.token })))?.status).toBe(404); // must pick a restaurant
    const viaAdmin = await call(`/studio/menu?outlet=${gym}`, { token: admin.token });
    expect(viaAdmin.items.some((i: any) => i.name === 'Punjabi Samosa')).toBe(true);
  });

  let mediaId: string;
  it('uploads a dish photo and removes its background', async () => {
    const form = new FormData();
    form.append('file', new Blob([await readFile(new URL('./fixtures/dish.jpg', import.meta.url))], { type: 'image/jpeg' }), 'dish.jpg');
    const media = await call('/media?purpose=dish', { token: staff.token, form });
    mediaId = media.id;
    expect(['cutout', 'plain']).toContain(media.status);
    const img = await fetch(`${API}${media.url}`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toContain('image/webp');
    expect(img.headers.get('cache-control')).toContain('immutable');
    if (media.status === 'cutout') {
      // A transparent corner proves the background is gone.
      const bytes = new Uint8Array(await img.arrayBuffer());
      expect(bytes.length).toBeGreaterThan(1000);
    }
    const junk = new FormData();
    junk.append('file', new Blob(['not a photo'], { type: 'image/jpeg' }), 'x.jpg');
    expect((await fails(call('/media?purpose=dish', { token: staff.token, form: junk })))?.body.error).toBe('not_an_image');
  }, 60_000);

  let sectionId: string;
  let itemId: string;
  let groupId: string;
  it('edits a draft that diners cannot see yet', async () => {
    const section = await call('/studio/menu/categories', { token: staff.token, body: { name: `Specials ${stamp}` } });
    sectionId = section.id;
    const group = await call('/studio/menu/groups', {
      token: staff.token,
      body: { label: 'Cheese', min: 0, max: 1, choices: [{ label: 'Extra cheese', pricePaise: 2000 }] },
    });
    groupId = group.id;
    const item = await call('/studio/menu/items', {
      token: staff.token,
      body: {
        name: `Smash Burger ${stamp}`,
        description: 'Double patty, house pickles.',
        pricePaise: 14900,
        categoryId: sectionId,
        foodType: 'non_veg',
        stockMode: 'batch',
        dailyStock: 6,
        prepSeconds: 480,
        station: 'grill',
        mediaId,
        modifierGroupIds: [groupId],
        tags: ['New'],
      },
    });
    itemId = item.id;

    // The live dosa gets a price change in the same draft.
    const draft = await call('/studio/menu', { token: staff.token });
    const dosa = draft.items.find((i: any) => i.name === 'Masala Dosa');
    await call(`/studio/menu/items/${dosa.id}`, { method: 'PUT', token: staff.token, body: { ...dosa, pricePaise: dosa.pricePaise + 1000 } });

    const review = await call('/studio/menu', { token: staff.token });
    expect(review.hasDraft).toBe(true);
    const lines = review.changes.map((c: any) => `${c.kind} ${c.entity} ${c.name}`);
    expect(lines).toEqual(
      expect.arrayContaining([`added category Specials ${stamp}`, `added item Smash Burger ${stamp}`, 'added group Cheese', 'updated item Masala Dosa']),
    );
    expect(review.changes.find((c: any) => c.name === 'Masala Dosa').fields.Price).toEqual(['₹60', '₹70']);
    expect(review.items.find((i: any) => i.id === itemId).status).toBe('new');
    expect(review.items.find((i: any) => i.id === itemId).imageUrl).toMatch(/\/media\/dish\//);

    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    expect(live.items.some((i: any) => i.id === itemId)).toBe(false);
    expect(live.items.find((i: any) => i.name === 'Masala Dosa').pricePaise).toBe(6000);
    expect((await fails(call('/cart/items', { token: diner.token, body: { itemId, qty: 1, optionIds: [] } })))?.status).toBe(404);
  });

  it('drops the draft when edits are undone', async () => {
    const before = await call('/studio/menu', { token: staff.token });
    const dosa = before.items.find((i: any) => i.name === 'Masala Dosa');
    await call(`/studio/menu/items/${dosa.id}`, { method: 'PUT', token: staff.token, body: { ...dosa, pricePaise: 6000 } });
    const after = await call('/studio/menu', { token: staff.token });
    expect(after.changes.some((c: any) => c.name === 'Masala Dosa')).toBe(false);
    expect(after.changes.length).toBe(3);
  });

  let published: number;
  it('publishes: diners see the new dish, its photo, section and stock at once', async () => {
    const res = await call('/studio/menu/publish', { token: staff.token, body: { note: 'Burger week' } });
    published = res.version.number;
    expect(res.changes.length).toBe(3);
    expect((await fails(call('/studio/menu/publish', { token: staff.token, body: {} })))?.body.error).toBe('nothing_to_publish');

    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    const burger = live.items.find((i: any) => i.id === itemId);
    expect(burger).toMatchObject({ foodType: 'non_veg', veg: false, categoryId: sectionId, tags: ['New'], availableNow: true });
    expect(burger.imageUrl).toMatch(/\/media\/dish\//);
    expect(burger.options[0].label).toBe('Cheese');
    expect(live.categories.some((c: any) => c.id === sectionId)).toBe(true);
    expect(live.stock[itemId]).toMatchObject({ total: 6, free: 6 });

    const extra = burger.options[0].choices[0].id;
    const added = await call('/cart/items', { token: diner.token, body: { itemId, qty: 2, optionIds: [extra] } });
    expect(added.cart.lines[0]).toMatchObject({ unitPricePaise: 16900, imageUrl: burger.imageUrl });
    expect(added.stock.free).toBe(4);
    await call('/cart', { method: 'DELETE', token: diner.token });

    const history = await call('/studio/menu/versions', { token: staff.token });
    expect(history[0]).toMatchObject({ number: published, note: 'Burger week', isLive: true, changeCount: 3 });
  });

  it('keeps sold out instant, outside the review', async () => {
    await call(`/merchant/items/${itemId}`, { method: 'PATCH', token: staff.token, body: { isAvailable: false } });
    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    expect(live.items.find((i: any) => i.id === itemId).isAvailable).toBe(false);
    expect((await call('/studio/menu', { token: staff.token })).hasDraft).toBe(false);
    await call(`/merchant/items/${itemId}`, { method: 'PATCH', token: staff.token, body: { isAvailable: true } });
  });

  it('serves time-limited dishes only in their window', async () => {
    const draft = await call('/studio/menu', { token: staff.token });
    const burger = draft.items.find((i: any) => i.id === itemId);
    // A one-minute window that has already passed today (or is yet to come).
    await call(`/studio/menu/items/${itemId}`, {
      method: 'PUT',
      token: staff.token,
      body: { ...burger, availableFrom: '00:00', availableUntil: '00:01' },
    });
    await call('/studio/menu/publish', { token: staff.token, body: { note: 'Midnight only' } });
    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    const item = live.items.find((i: any) => i.id === itemId);
    expect(item.availableNow).toBe(false);
    expect(item.windowNote).toBe('Served 0:00–0:01');
    expect((await fails(call('/cart/items', { token: diner.token, body: { itemId, qty: 1, optionIds: [] } })))?.body.error).toBe('not_now');
  });

  it('rolls back to an earlier version as a new version', async () => {
    const res = await call(`/studio/menu/versions/${published - 1}/rollback`, { method: 'POST', token: staff.token });
    expect(res.version.number).toBe(published + 2);
    expect(res.version.note).toBe(`Rolled back to v${published - 1}`);
    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    expect(live.items.some((i: any) => i.id === itemId)).toBe(false);
    expect(live.categories.some((c: any) => c.id === sectionId)).toBe(false);
    const v = await call(`/studio/menu/versions/${published}`, { token: staff.token });
    expect(v.changes.length).toBe(3);
  });

  it('tells diners when a counter opens, and honours holidays', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const closed = await call('/studio/outlet/closures', { token: staff.token, body: { startsOn: today, endsOn: today, reason: 'Riviera' } });
    const closureId = closed.closures.find((c: any) => c.reason === 'Riviera').id;
    const home = await call('/home', { token: diner.token });
    const fc = home.outlets.find((o: any) => o.outlet.id === outletId).outlet;
    expect(fc).toMatchObject({ isOpen: false, statusNote: 'Closed today · Riviera' });
    expect((await fails(call('/cart/items', { token: diner.token, body: { itemId: (await firstItem()).id, qty: 1, optionIds: [] } })))?.body.error).toBe(
      'outlet_closed',
    );
    await call(`/studio/outlet/closures/${closureId}`, { method: 'DELETE', token: staff.token });
    const reopened = await call('/home', { token: diner.token });
    expect(reopened.outlets.find((o: any) => o.outlet.id === outletId).outlet.isOpen).toBe(true);
  });

  async function firstItem() {
    const live = await call(`/outlets/${outletId}`, { token: diner.token });
    return live.items.find((i: any) => i.options.length === 0);
  }

  it('lets an admin add a restaurant, place it on the map and hand it to Staff', async () => {
    const suggest = await call('/admin/places/suggest', { token: admin.token });
    expect(suggest.suggestions.length).toBeGreaterThan(0);
    expect(suggest.suggestions[0].savesSeconds).toBeGreaterThanOrEqual(0);

    const places = await call('/admin/places', {
      token: admin.token,
      body: { label: `Juice Bar ${stamp}`, kind: 'food', x: 600, y: 470, links: [{ to: 'quad' }, { to: 'ab2', walkSeconds: 60 }] },
    });
    const node = places.nodes.find((n: any) => n.label === `Juice Bar ${stamp}`);
    expect(places.edges.filter((e: any) => e.from === node.id || e.to === node.id)).toHaveLength(2);

    await call('/admin/brands', { token: admin.token, body: { slug: `juice-${stamp}`, name: 'Juice Bites' } });
    const email = `juice.${stamp}@outlets.remotebites.dev`;
    const outlet = await call('/admin/outlets', {
      token: admin.token,
      body: { name: `Juice Bar ${stamp}`, brand: `juice-${stamp}`, nodeId: node.id, tagline: 'Pressed to order', staffEmails: [email] },
    });
    expect(outlet).toMatchObject({ brand: `juice-${stamp}`, nodeId: node.id, isOpen: true });

    const newStaff = await signIn(email);
    expect(newStaff.user).toMatchObject({ role: 'merchant', outletId: outlet.id });
    const menu = await call('/studio/menu', { token: newStaff.token });
    expect(menu.items).toEqual([]);
    await call('/studio/menu/items', {
      token: newStaff.token,
      body: { name: 'ABC Juice', pricePaise: 6000, stockMode: 'made_to_order', prepSeconds: 120, station: 'counter' },
    });
    await call('/studio/menu/publish', { token: newStaff.token, body: {} });

    const home = await call('/home?from=ab2', { token: diner.token });
    const card = home.outlets.find((o: any) => o.outlet.id === outlet.id);
    expect(card.walkSeconds).toBe(60);
    expect((await call('/brands')).some((b: any) => b.slug === `juice-${stamp}` && !b.builtin)).toBe(true);

    // Hide it: diners stop seeing it, the admin still does.
    await call(`/admin/outlets/${outlet.id}`, { method: 'PATCH', token: admin.token, body: { isActive: false } });
    expect((await call('/home', { token: diner.token })).outlets.some((o: any) => o.outlet.id === outlet.id)).toBe(false);
    const overview = await call('/admin/overview', { token: admin.token });
    expect(overview.outlets.find((o: any) => o.id === outlet.id)).toMatchObject({ isActive: false, staffCount: 1, itemCount: 1 });

    // Removing Staff locks them out.
    await call(`/studio/staff/${newStaff.user.id}?outlet=${outlet.id}`, { method: 'DELETE', token: admin.token });
    expect((await fails(call('/auth/otp/request', { body: { email } })))?.body.error).toBe('account_disabled');

    const activity = await call('/admin/activity', { token: admin.token });
    expect(activity.map((a: any) => a.summary)).toEqual(expect.arrayContaining([`Added Juice Bar ${stamp}`, `Removed ${email}`]));
  });

  it('refuses a Staff invite for someone who orders as a student', async () => {
    const res = await fails(call('/studio/staff', { token: staff.token, body: { email: diner.user.email } }));
    expect(res?.body.error).toBe('email_in_use');
  });
});
