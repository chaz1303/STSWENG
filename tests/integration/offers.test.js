// Offers, the job after acceptance, and the debug sign-in, against the in-memory store.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { BOOKING_STATES as S } from '../../src/utils/contract.js';
import { memoryStore } from '../helpers/memoryStore.js';

const SECRET = 'integration-test-secret-integration-1234';
const KEY = 'mock-aide-test-key';
const juan = {
  email: 'juan@example.com',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: 'Juan Dela Cruz',
};
const request1 = {
  category: 'plumbing',
  service_type: 'STANDARD',
  booking_type: 'on-demand',
  problem: 'Kitchen sink leaks',
  price_offer: 500,
  payment_method: 'gcash',
};

let store, app, token, id, hal, arthur, uploads;
// Stands in for Supabase Storage (src/server/storage.js).
const storage = {
  origin: 'https://test.supabase.co',
  upload: async (path, bytes, type) => uploads.push({ path, type }),
  link: async (path) => `https://test.supabase.co/signed/${path}`,
};
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const as = () => ({ Authorization: `Bearer ${token}` });
const aide = (path, body, method = 'post') =>
  request(app)
    [method](`/api/mock-aide/bookings/${id}${path}`)
    .set({ 'X-Mock-Aide-Key': KEY })
    .send(body);
const detail = async () => (await request(app).get(`/api/bookings/${id}`).set(as())).body;

beforeEach(async () => {
  store = memoryStore();
  uploads = [];
  app = createApp({
    store,
    storage,
    secret: () => SECRET,
    authLimit: 1000,
    mockAide: true,
    mockAideKey: KEY,
  });
  token = (await request(app).post('/api/auth/register').send(juan)).body.token;
  request1.unit_id = (
    await request(app)
      .post('/api/me/units')
      .set(as())
      .send({ building: 'Avida Towers Prime Taft', unit_number: '12B', tower: 'Tower 1' })
  ).body.unit.id;
  id = (await request(app).post('/api/bookings').set(as()).send(request1)).body.booking.id;
  [hal, arthur] = store.aides.map((a) => a.id);
});

describe('Manong queue (marn, 2026-11-30)', () => {
  it("queues Manongs at the resident's price in the order they accept; the resident picks one", async () => {
    const take = await aide('/offers', { aide_id: hal });
    expect(take.body.offer).toMatchObject({ price: 500, kind: 'accept', status: 'open' });
    const second = await aide('/offers', { aide_id: arthur });
    expect(second.body.offer).toMatchObject({ price: 500, kind: 'accept' });
    // No counter offers, and one place per Manong.
    expect(
      (await aide('/offers', { aide_id: arthur, price: 600 })).body.error.fields,
    ).toHaveProperty('price');
    expect((await aide('/offers', { aide_id: arthur })).body.error.code).toBe('CANNOT_OFFER');

    const d = await detail();
    expect(d.offers.map((o) => [o.aide.full_name, o.price])).toEqual([
      ['Hal Jordan', 500],
      ['Arthur Curry', 500],
    ]);
    // The resident picks the second in line.
    const res = await request(app)
      .post(`/api/bookings/${id}/offers/${second.body.offer.id}/accept`)
      .set(as());
    expect(res.body.booking).toMatchObject({
      status: S.ACCEPTED,
      aide_id: arthur,
      agreed_price: 500,
    });
    expect(store.offers.map((o) => o.status)).toEqual(['expired', 'accepted']);
    // Closed to new offers and to a second accept.
    expect((await aide('/offers', { aide_id: hal })).status).toBe(409);
    const again = await request(app)
      .post(`/api/bookings/${id}/offers/${take.body.offer.id}/accept`)
      .set(as());
    expect(again.body.error.code).toBe('OFFER_CLOSED');
  });
  it('lets the resident remove a Manong from the queue; the price is fixed', async () => {
    const { offer } = (await aide('/offers', { aide_id: hal })).body;
    expect(
      (await request(app).post(`/api/bookings/${id}/offers/${offer.id}/decline`).set(as())).status,
    ).toBe(204);
    expect((await detail()).offers[0].status).toBe('declined');
    // No raising the offer any more.
    const raise = await request(app)
      .patch(`/api/bookings/${id}/offer`)
      .set(as())
      .send({ price_offer: 600 });
    expect(raise.status).toBe(404);
  });
  it("keeps one resident out of another's booking", async () => {
    const other = (
      await request(app)
        .post('/api/auth/register')
        .send({
          ...juan,
          email: 'm@example.com',
          mobile_number: '0918 765 4321',
        })
    ).body.token;
    const { offer } = (await aide('/offers', { aide_id: hal })).body;
    const r = await request(app)
      .post(`/api/bookings/${id}/offers/${offer.id}/accept`)
      .set({ Authorization: `Bearer ${other}` });
    expect(r.status).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/bookings/${id}`)
          .set({ Authorization: `Bearer ${other}` })
      ).status,
    ).toBe(404);
    expect((await request(app).get('/api/bookings/nope').set(as())).status).toBe(404);
  });
});

describe('request photos (U04)', () => {
  const add = (bytes, bookingId = id) =>
    request(app)
      .post(`/api/bookings/${bookingId}/attachments`)
      .set({ ...as(), 'Content-Type': 'image/jpeg' })
      .send(bytes);
  it('takes up to 3 photos while nobody is booked, with signed links for both apps', async () => {
    const first = await add(JPEG);
    expect(first.status).toBe(201);
    expect(first.body.attachment.image_url).toBe(
      `https://test.supabase.co/signed/${uploads[0].path}`,
    );
    expect(uploads[0].path).toMatch(new RegExp(`^${id}/request/[0-9a-f-]{36}\\.jpg$`));
    expect((await add(Buffer.from('not a photo'.padEnd(40)))).status).toBe(400);
    await add(JPEG);
    await add(JPEG);
    const full = await add(JPEG);
    expect([full.status, full.body.error.code]).toEqual([409, 'CANNOT_ADD_PHOTO']);
    expect(uploads).toHaveLength(3); // the refused one uploaded nothing
    expect((await detail()).attachments).toHaveLength(3);
    const listed = (
      await request(app).get('/api/mock-aide/bookings').set({ 'X-Mock-Aide-Key': KEY })
    ).body.bookings[0].attachments;
    expect(listed.map((a) => a.image_url)).toEqual(
      uploads.map((u) => `https://test.supabase.co/signed/${u.path}`),
    );
  });
  it("refuses photos once a Manong is booked, and on someone else's request", async () => {
    const { offer } = (await aide('/offers', { aide_id: hal })).body;
    await request(app).post(`/api/bookings/${id}/offers/${offer.id}/accept`).set(as());
    expect((await add(JPEG)).body.error.code).toBe('CANNOT_ADD_PHOTO');
    expect((await add(JPEG, '00000000-0000-0000-0000-000000000000')).status).toBe(404);
    expect(uploads).toHaveLength(0);
  });
});

describe('after a Manong is booked', () => {
  beforeEach(async () => {
    const { offer } = (await aide('/offers', { aide_id: hal })).body;
    await request(app).post(`/api/bookings/${id}/offers/${offer.id}/accept`).set(as());
  });
  it('runs on the way, arrived, chat, billing, done and the rating', async () => {
    expect(
      (await aide('/progress', { aide_id: arthur, aide_status: 'arrived' }, 'patch')).status,
    ).toBe(409);
    const way = await aide(
      '/progress',
      { aide_id: hal, aide_status: 'on_the_way', eta_minutes: 12 },
      'patch',
    );
    expect(way.body.booking).toMatchObject({ aide_status: 'on_the_way', eta_minutes: 12 });
    await aide('/progress', { aide_id: hal, aide_status: 'arrived' }, 'patch');

    await request(app)
      .post(`/api/bookings/${id}/messages`)
      .set(as())
      .send({ body: 'At the lobby' });
    await aide('/messages', { aide_id: hal, body: 'Papunta na po' });
    expect((await aide('/messages', { aide_id: arthur, body: 'Hi' })).status).toBe(409);

    expect(
      (await aide('/status', { aide_id: hal, status: S.IN_PROGRESS }, 'patch')).body.booking.status,
    ).toBe(S.IN_PROGRESS);
    // Can't finish without billing first.
    expect((await aide('/status', { aide_id: hal, status: S.COMPLETED }, 'patch')).status).toBe(
      409,
    );
    // Billing needs a report of the work done (Team 2's A14; main requires it).
    const noReport = await aide('/status', { aide_id: hal, status: S.BILLING }, 'patch');
    expect(noReport.body.error.fields).toHaveProperty('report');
    expect(
      (
        await aide(
          '/status',
          { aide_id: hal, status: S.BILLING, report: 'Replaced the P-trap and resealed it.' },
          'patch',
        )
      ).body.booking,
    ).toMatchObject({ status: S.BILLING, report: 'Replaced the P-trap and resealed it.' });
    const part = (await aide('/charges', { aide_id: hal, label: 'P-trap', amount: 180 })).body
      .charge;
    expect(part).toEqual(
      expect.objectContaining({ label: 'P-trap', amount: 180, status: 'approved' }),
    );
    expect(part).not.toHaveProperty('aide_id');
    await aide('/charges', { aide_id: hal, label: 'Tape', amount: 35 });
    // A charge logged by mistake is voided: off the bill, and only by the booked Manong.
    const twice = (await aide('/charges', { aide_id: hal, label: 'Tape', amount: 35 })).body.charge;
    expect((await aide(`/charges/${twice.id}/void`, { aide_id: arthur })).status).toBe(409);
    expect((await aide(`/charges/${twice.id}/void`, { aide_id: hal })).body.charge.status).toBe(
      'void',
    );
    expect((await aide(`/charges/${twice.id}/void`, { aide_id: hal })).status).toBe(409);
    expect((await detail()).charges.map((c) => c.label)).toEqual(['P-trap', 'Tape']);
    // The resident no longer approves charges.
    expect(
      (
        await request(app)
          .patch(`/api/bookings/${id}/charges/${part.id}`)
          .set(as())
          .send({ approved: true })
      ).status,
    ).toBe(404);

    // Can't rate before the Manong marks the job done.
    const review = { rating: 5, praise: ['On time'], payment_method: 'cash' };
    expect(
      (await request(app).post(`/api/bookings/${id}/review`).set(as()).send(review)).status,
    ).toBe(409);
    expect(
      (await aide('/status', { aide_id: hal, status: S.COMPLETED }, 'patch')).body.booking.status,
    ).toBe(S.COMPLETED);

    let d = await detail();
    expect(d.messages.map((m) => m.sender)).toEqual(['resident', 'aide']);
    expect(d.total).toBe(500 + 180 + 35);
    const done = await request(app).post(`/api/bookings/${id}/review`).set(as()).send(review);
    expect(done.body.booking).toMatchObject({ rating: 5, payment_method: 'cash' });
    expect(done.body.booking.reviewed_at).toBeTruthy();
    d = await detail();
    expect(d.total).toBe(500 + 180 + 35);
    expect(
      (await request(app).post(`/api/bookings/${id}/review`).set(as()).send(review)).status,
    ).toBe(409);
    const list = (await request(app).get('/api/bookings').set(as())).body.bookings;
    expect(list[0]).toMatchObject({ charges_total: 215, aide: { full_name: 'Hal Jordan' } });
  });
  it('lets only the booked Manong mark the finished job paid, once', async () => {
    expect((await aide('/paid', { aide_id: hal })).status).toBe(409); // not finished yet
    for (const status of ['In Progress', 'Billing'])
      await aide('/status', { aide_id: hal, status, report: 'Changed the washer.' }, 'patch');
    await aide('/charges', { aide_id: hal, label: 'Washer', amount: 30 });
    await aide('/status', { aide_id: hal, status: 'Completed' }, 'patch');
    expect((await detail()).booking.payment_status).toBeNull();
    expect((await aide('/paid', { aide_id: arthur })).status).toBe(409);
    const paid = await aide('/paid', { aide_id: hal });
    expect([paid.status, paid.body.payment]).toEqual([
      201,
      expect.objectContaining({ payment_status: 'paid', amount: 530, payment_method: 'gcash' }),
    ]);
    expect((await detail()).booking.payment_status).toBe('paid');
    expect((await aide('/paid', { aide_id: hal })).status).toBe(409);
  });
  it('sends photos in chat, checked by their bytes, with signed links', async () => {
    const photo = (bytes, type = 'image/jpeg') =>
      request(app)
        .post(`/api/bookings/${id}/photos`)
        .set(as())
        .set('Content-Type', type)
        .send(bytes);
    const sent = await photo(JPEG);
    expect(sent.status).toBe(201);
    expect(sent.body.message).toMatchObject({ sender: 'resident', type: 'IMAGE', body: null });
    expect(sent.body.message.image_url).toBe(`https://test.supabase.co/signed/${uploads[0].path}`);
    expect(uploads[0]).toMatchObject({
      path: expect.stringMatching(new RegExp(`^${id}/.+[.]jpg$`)),
      type: 'image/jpeg',
    });
    // Named a JPEG but isn't one.
    expect((await photo(Buffer.from('<svg onload=alert(1)>'.padEnd(40)))).status).toBe(400);
    expect((await photo(Buffer.concat([JPEG, Buffer.alloc(2.1 * 1024 * 1024)]))).status).toBe(413);
    const fromAide = await request(app)
      .post(`/api/mock-aide/bookings/${id}/photos?aide_id=${hal}`)
      .set({ 'X-Mock-Aide-Key': KEY, 'Content-Type': 'image/jpeg' })
      .send(JPEG);
    expect(fromAide.body.message).toMatchObject({ sender: 'aide', type: 'IMAGE' });
    const wrong = await request(app)
      .post(`/api/mock-aide/bookings/${id}/photos?aide_id=${arthur}`)
      .set({ 'X-Mock-Aide-Key': KEY, 'Content-Type': 'image/jpeg' })
      .send(JPEG);
    expect(wrong.status).toBe(409);
    expect((await detail()).messages.map((m) => m.image_url).filter(Boolean)).toHaveLength(2);
    expect(uploads).toHaveLength(2);
  });
  it('lets the Manong back out before starting, reopening the request', async () => {
    const { offer } = (await aide('/offers', { aide_id: arthur })).body ?? {};
    expect(offer).toBeUndefined(); // closed while Hal is booked
    const out = await aide('/withdraw', { aide_id: hal });
    expect(out.body.booking).toMatchObject({
      status: S.REQUESTED,
      aide_id: null,
      agreed_price: null,
    });
    expect(store.offers[0].status).toBe('withdrawn');
    expect((await aide('/offers', { aide_id: arthur })).status).toBe(201);
    expect((await aide('/withdraw', { aide_id: hal })).status).toBe(409);
  });
  it('validates aide input', async () => {
    expect(
      (await aide('/charges', { aide_id: hal, label: '', amount: 0 })).body.error.fields,
    ).toEqual({
      label: expect.any(String),
      amount: expect.any(String),
    });
    expect(
      (await aide('/progress', { aide_id: 'nope', aide_status: 'arrived' }, 'patch')).body.error
        .fields,
    ).toHaveProperty('aide_id');
    expect(
      (await request(app).get('/api/mock-aide/aides').set({ 'X-Mock-Aide-Key': KEY })).body.aides,
    ).toHaveLength(2);
  });
});

describe('offer rules, start date and cancel reason (marn, 2026-11-14)', () => {
  it('lets a Manong accept only his own services', async () => {
    const cleaning = (
      await request(app)
        .post('/api/bookings')
        .set(as())
        .send({ ...request1, category: 'cleaning', service_type: 'STANDARD', price_offer: 1200 })
    ).body.booking;
    const other = await request(app)
      .post(`/api/mock-aide/bookings/${cleaning.id}/offers`)
      .set({ 'X-Mock-Aide-Key': KEY })
      .send({ aide_id: hal });
    expect([other.status, other.body.error.code]).toEqual([409, 'NOT_YOUR_SERVICE']);
  });
  it("won't start a scheduled job days early unless the date is bypassed", async () => {
    const at = new Date(Date.now() + 3 * 86400000).toISOString();
    const sched = (
      await request(app)
        .post('/api/bookings')
        .set(as())
        .send({ ...request1, booking_type: 'scheduled', scheduled_for: at })
    ).body.booking;
    const asAide = (path, body, method = 'post') =>
      request(app)
        [method](`/api/mock-aide/bookings/${sched.id}${path}`)
        .set({ 'X-Mock-Aide-Key': KEY })
        .send(body);
    const { offer } = (await asAide('/offers', { aide_id: hal })).body;
    await request(app).post(`/api/bookings/${sched.id}/offers/${offer.id}/accept`).set(as());
    const early = await asAide('/status', { aide_id: hal, status: S.IN_PROGRESS }, 'patch');
    expect([early.status, early.body.error.code]).toEqual([409, 'TOO_EARLY']);
    const bypass = await asAide(
      '/status',
      { aide_id: hal, status: S.IN_PROGRESS, bypass_date: true },
      'patch',
    );
    expect(bypass.body.booking.status).toBe(S.IN_PROGRESS);
  });
  it('saves why the resident cancelled', async () => {
    const cancel = (reason) =>
      request(app).patch(`/api/bookings/${id}/cancel`).set(as()).send({ reason });
    expect((await cancel('x'.repeat(201))).body.error.fields).toHaveProperty('reason');
    expect((await cancel('Plans changed')).body.booking).toMatchObject({
      status: S.CANCELLED,
      cancel_reason: 'Plans changed',
    });
  });
});

describe('mock aide password', () => {
  it('locks the API without the right key, and stays locked when none is set', async () => {
    const list = (a, key) => {
      const r = request(a).get('/api/mock-aide/bookings');
      return key === undefined ? r : r.set({ 'X-Mock-Aide-Key': key });
    };
    expect((await list(app)).body.error.code).toBe('BAD_MOCK_AIDE_KEY');
    expect((await list(app, 'wrong')).status).toBe(401);
    expect((await list(app, KEY)).status).toBe(200);
    const noKey = createApp({ store, secret: () => SECRET, mockAide: true, mockAideKey: '' });
    expect((await list(noKey, '')).body.error.code).toBe('MOCK_AIDE_KEY_MISSING');
    // The page itself has no data, so it loads without the key.
    expect((await request(app).get('/mock-aide/')).status).toBe(200);
  });
  it('slows down guessing: 10 wrong keys lock that address for 15 minutes', async () => {
    for (let i = 0; i < 10; i++)
      await request(app)
        .get('/api/mock-aide/aides')
        .set({ 'X-Mock-Aide-Key': 'x' + i });
    const r = await request(app).get('/api/mock-aide/aides').set({ 'X-Mock-Aide-Key': KEY });
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeTruthy();
  });
});

describe('DELETE /api/mock-aide/bookings (clean sweep)', () => {
  it('needs the typed confirmation, then deletes every booking with its offers', async () => {
    await aide('/offers', { aide_id: hal });
    const sweep = (body) =>
      request(app).delete('/api/mock-aide/bookings').set({ 'X-Mock-Aide-Key': KEY }).send(body);
    expect((await sweep({})).body.error.fields).toHaveProperty('confirm');
    expect(store.bookings).toHaveLength(1);
    expect((await sweep({ confirm: 'DELETE' })).body).toEqual({ deleted: 1, kept: 0 });
    expect([store.bookings.length, store.offers.length]).toEqual([0, 0]);
    // Residents keep their accounts; the deleted booking just reads as missing.
    expect((await request(app).get(`/api/bookings/${id}`).set(as())).status).toBe(404);
    expect((await request(app).get('/api/me').set(as())).status).toBe(200);
    const off = createApp({ store, secret: () => SECRET });
    expect(
      (await request(off).delete('/api/mock-aide/bookings').send({ confirm: 'DELETE' })).status,
    ).toBe(404);
  });
});

describe('POST /api/auth/google-debug', () => {
  it('signs in as the demo resident Enzo Santos, or says the account is missing', async () => {
    expect((await request(app).post('/api/auth/google-debug')).status).toBe(404);
    await request(app)
      .post('/api/auth/register')
      .send({
        ...juan,
        email: 'enzo.demo@example.com',
        mobile_number: '0917 555 0142',
        full_name: 'Enzo Santos',
      });
    const res = await request(app).post('/api/auth/google-debug');
    expect(res.body.resident.full_name).toBe('Enzo Santos');
    const me = await request(app)
      .get('/api/me')
      .set({ Authorization: `Bearer ${res.body.token}` });
    expect(me.body.resident.email).toBe('enzo.demo@example.com');
  });
});

describe('mock aide: managing Manongs and condo accreditation (marn, 2026-11-19)', () => {
  const mk = { 'X-Mock-Aide-Key': KEY };
  it('adds a Manong who can offer only in condos he is accredited at', async () => {
    const { condos } = (await request(app).get('/api/mock-aide/condos').set(mk)).body;
    const avida = condos.find((c) => c.is_accredited).id;
    const bad = await request(app)
      .post('/api/mock-aide/aides')
      .set(mk)
      .send({ first_name: '', categories: 'plumbing', condos: ['nope'] });
    expect(Object.keys(bad.body.error.fields).sort()).toEqual([
      'categories',
      'condos',
      'first_name',
      'last_name',
    ]);
    const made = await request(app)
      .post('/api/mock-aide/aides')
      .set(mk)
      .send({ first_name: 'Kara', last_name: 'Danvers', categories: ['plumbing'], condos: [] });
    expect(made.status).toBe(201);
    const kara = made.body.aide;
    expect(kara).toMatchObject({ full_name: 'Kara Danvers', categories: ['plumbing'], condos: [] });
    const refused = await aide('/offers', { aide_id: kara.id });
    expect([refused.status, refused.body.error.code]).toEqual([409, 'NOT_ACCREDITED']);
    const edit = await request(app)
      .patch(`/api/mock-aide/aides/${kara.id}`)
      .set(mk)
      .send({ condos: [avida] });
    expect(edit.body.aide.condos).toEqual([avida]);
    expect((await aide('/offers', { aide_id: kara.id })).status).toBe(201);
  });
  it('turns a Manong off so nobody can act as him', async () => {
    const off = await request(app)
      .patch(`/api/mock-aide/aides/${arthur}`)
      .set(mk)
      .send({ is_active: false });
    expect(off.body.aide.is_active).toBe(false);
    expect((await aide('/offers', { aide_id: arthur })).body.error.fields).toHaveProperty(
      'aide_id',
    );
    const list = (await request(app).get('/api/mock-aide/aides').set(mk)).body.aides;
    expect(list.map((a) => a.is_active)).toEqual([true, false]);
    expect(
      (await request(app).patch('/api/mock-aide/aides/nope').set(mk).send({ is_active: true }))
        .status,
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/mock-aide/aides/${arthur}`).set(mk).send({})).status,
    ).toBe(400);
  });
});

describe("Team 2's aide stories in the mock aide (2026-12-01)", () => {
  const mk = { 'X-Mock-Aide-Key': KEY };
  const book = async (extra = {}) =>
    (
      await request(app)
        .post('/api/bookings')
        .set(as())
        .send({ ...request1, ...extra })
    ).body.booking;
  const offer = (bookingId, aideId) =>
    request(app)
      .post(`/api/mock-aide/bookings/${bookingId}/offers`)
      .set(mk)
      .send({ aide_id: aideId });
  const setHours = (aideId, body) =>
    request(app).put(`/api/mock-aide/aides/${aideId}/availability`).set(mk).send(body);
  const always = { on_demand: true, days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '24:00' };

  it('A04/A19: an unavailable Manong gets no on-demand work', async () => {
    expect((await setHours(hal, { on_demand: 'no' })).body.error.fields).toHaveProperty(
      'on_demand',
    );
    expect((await setHours(hal, { ...always, from: '18:00', to: '08:00' })).status).toBe(400);
    expect((await setHours(hal, { ...always, on_demand: false })).status).toBe(200);
    const off = await offer(id, hal);
    expect([off.status, off.body.error.code]).toEqual([409, 'UNAVAILABLE']);
    const list = (await request(app).get('/api/mock-aide/aides').set(mk)).body.aides;
    expect(list.find((a) => a.id === hal).availability.on_demand).toBe(false);
    await setHours(hal, always);
    expect((await offer(id, hal)).status).toBe(201);
  });
  it('A05: scheduled jobs only inside his working days and hours (Manila time)', async () => {
    // Next Monday 10:00 Manila (02:00 UTC), three days ahead at least.
    const d = new Date(Date.now() + 3 * 86400000);
    d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
    d.setUTCHours(2, 0, 0, 0);
    const sched = await book({ booking_type: 'scheduled', scheduled_for: d.toISOString() });
    await setHours(hal, { on_demand: true, days: [2, 3], from: '08:00', to: '17:00' });
    const out = await offer(sched.id, hal);
    expect([out.status, out.body.error.code]).toEqual([409, 'OUTSIDE_HOURS']);
    await setHours(hal, { on_demand: true, days: [1], from: '08:00', to: '17:00' });
    expect((await offer(sched.id, hal)).status).toBe(201);
  });
  it('A10: a booked job blocks his time, and he leaves queues that clash', async () => {
    const second = await book({ problem: 'Bathroom tap drips' });
    const first = (await offer(id, hal)).body.offer;
    expect((await offer(second.id, hal)).status).toBe(201);
    await request(app).post(`/api/bookings/${id}/offers/${first.id}/accept`).set(as());
    // Booked on the first job now: his place in the second queue is withdrawn...
    const queue = (await request(app).get(`/api/bookings/${second.id}`).set(as())).body.offers;
    expect(queue.map((o) => o.status)).toEqual(['withdrawn']);
    // ...and he can't join another on-demand job until this one is done.
    const third = await book({ problem: 'Shower drain' });
    const busy = await offer(third.id, hal);
    expect([busy.status, busy.body.error.code]).toEqual([409, 'CLASH']);
    expect((await offer(third.id, arthur)).status).toBe(201);
  });
  it('lets a resident keep several bookings open, each with its own queue count', async () => {
    const second = await book({
      problem: 'Bathroom tap drips',
      booking_type: 'scheduled',
      scheduled_for: new Date(Date.now() + 86400000).toISOString(),
    });
    expect((await offer(second.id, arthur)).status).toBe(201);
    const list = (await request(app).get('/api/bookings').set(as())).body.bookings;
    expect(list.map((b) => [b.id, b.open_offers, b.aide_messages])).toEqual([
      [second.id, 1, 0],
      [id, 0, 0],
    ]);
  });
  it('closes chat once the job ends, and cancels a booked job that never started', async () => {
    const { offer: o } = (await offer(id, hal)).body;
    await request(app).post(`/api/bookings/${id}/offers/${o.id}/accept`).set(as());
    // 13 hours later, nobody started it.
    store.bookings.find((b) => b.id === id).created_at = new Date(
      Date.now() - 13 * 3600000,
    ).toISOString();
    expect(await store.expireRequests(15, 12)).toBe(1);
    expect((await detail()).booking).toMatchObject({
      status: S.CANCELLED,
      cancel_reason: 'Expired: the job never started',
    });
    const say = await request(app)
      .post(`/api/bookings/${id}/messages`)
      .set(as())
      .send({ body: 'Hello?' });
    expect([say.status, say.body.error.code]).toEqual([409, 'CHAT_CLOSED']);
    expect((await aide('/messages', { aide_id: hal, body: 'Sorry' })).body.error.code).toBe(
      'CHAT_CLOSED',
    );
  });
  it('lists the condos a resident can save a unit in, without signing in', async () => {
    expect((await request(app).get('/api/condos')).body.condos).toEqual([
      'Avida Towers Prime Taft',
    ]);
  });
  it('A08: he can leave a queue he joined before the resident picks', async () => {
    const leave = (aideId) =>
      request(app)
        .post(`/api/mock-aide/bookings/${id}/offers/leave`)
        .set(mk)
        .send({ aide_id: aideId });
    await offer(id, hal);
    expect((await leave(hal)).status).toBe(204);
    expect((await detail()).offers[0].status).toBe('withdrawn');
    expect((await leave(hal)).body.error.code).toBe('NOT_QUEUED');
  });
  it('A17/A18: lists his jobs and queue entries with totals', async () => {
    const { offer: o } = (await offer(id, hal)).body;
    expect((await request(app).get(`/api/mock-aide/aides/${hal}/jobs`).set(mk)).body.jobs).toEqual([
      expect.objectContaining({ id, offer_status: 'open', aide_id: null }),
    ]);
    await request(app).post(`/api/bookings/${id}/offers/${o.id}/accept`).set(as());
    const [job] = (await request(app).get(`/api/mock-aide/aides/${hal}/jobs`).set(mk)).body.jobs;
    expect(job).toMatchObject({ id, aide_id: hal, status: S.ACCEPTED, total_amount: 500 });
    expect((await request(app).get('/api/mock-aide/aides/nope/jobs').set(mk)).status).toBe(404);
  });
});
