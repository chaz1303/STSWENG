// MCO4 test plan, continued: TC-25 and TC-30 to TC-38 (offers, photos, billing, reviews, mock aide),
// against the in-memory store. Same setup as offers.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const maria = { ...juan, email: 'maria@example.com', mobile_number: '0918 765 4321' };
const request1 = {
  category: 'plumbing',
  service_type: 'STANDARD',
  booking_type: 'on-demand',
  problem: 'Kitchen sink leaks',
  price_offer: 500,
  payment_method: 'gcash',
};
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64),
]);
const WEBP = Buffer.concat([Buffer.from('RIFF    WEBPVP8 '), Buffer.alloc(64)]);
const BIG = Buffer.concat([JPEG, Buffer.alloc(2.1 * 1024 * 1024)]);

let store, app, token, id, hal, arthur, uploads, storage;
const options = (extra = {}) => ({
  store,
  storage,
  secret: () => SECRET,
  authLimit: 1000,
  mockAide: true,
  mockAideKey: KEY,
  ...extra,
});
const as = (t = token) => ({ Authorization: `Bearer ${t}` });
const aide = (path, body, method = 'post', bookingId = id) =>
  request(app)
    [method](`/api/mock-aide/bookings/${bookingId}${path}`)
    .set({ 'X-Mock-Aide-Key': KEY })
    .send(body);
const detail = async (bookingId = id, t = token) =>
  (await request(app).get(`/api/bookings/${bookingId}`).set(as(t))).body;
const book = async (extra = {}, t = token) =>
  (
    await request(app)
      .post('/api/bookings')
      .set(as(t))
      .send({ ...request1, ...extra })
  ).body.booking;
const offer = async (bookingId = id, aideId = hal) =>
  (await aide('/offers', { aide_id: aideId }, 'post', bookingId)).body.offer;
const acceptOffer = (bookingId, offerId, t = token) =>
  request(app).post(`/api/bookings/${bookingId}/offers/${offerId}/accept`).set(as(t));
const accept = async (bookingId = id, aideId = hal) =>
  acceptOffer(bookingId, (await offer(bookingId, aideId)).id);
const move = (status, aideId = hal, bookingId = id, extra = {}) =>
  aide('/status', { aide_id: aideId, status, ...extra }, 'patch', bookingId);
const toBilling = async (aideId = hal, bookingId = id) => {
  await move(S.IN_PROGRESS, aideId, bookingId);
  await move(S.BILLING, aideId, bookingId, { report: 'Replaced the washer.' });
};
const complete = async (bookingId = id, aideId = hal) => {
  await accept(bookingId, aideId);
  await toBilling(aideId, bookingId);
  await move(S.COMPLETED, aideId, bookingId);
};
const newResident = async (who) => {
  const t = (await request(app).post('/api/auth/register').send(who)).body.token;
  const unit_id = (
    await request(app)
      .post('/api/me/units')
      .set(as(t))
      .send({ building: 'Avida Towers Prime Taft', unit_number: '3A' })
  ).body.unit.id;
  return { token: t, unit_id };
};
// A Monday at the given UTC time (Manila is UTC+8), at least three days ahead, like A05 in offers.test.js.
const nextMonday = (hourUtc, minute = 0) => {
  const d = new Date(Date.now() + 3 * 86400000);
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7));
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
};

beforeEach(async () => {
  store = memoryStore();
  uploads = [];
  storage = {
    origin: 'https://test.supabase.co',
    upload: async (path, bytes, type) => uploads.push({ path, type }),
    link: async (path) => `https://test.supabase.co/signed/${path}`,
  };
  app = createApp(options());
  token = (await request(app).post('/api/auth/register').send(juan)).body.token;
  request1.unit_id = (
    await request(app)
      .post('/api/me/units')
      .set(as())
      .send({ building: 'Avida Towers Prime Taft', unit_number: '12B', tower: 'Tower 1' })
  ).body.unit.id;
  id = (await book()).id;
  [hal, arthur] = store.aides.map((a) => a.id);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('TC-25: cancelling once the Manong is at the door', () => {
  it('TC-25: the resident cannot cancel after the Manong has arrived', async () => {
    await accept();
    await aide('/progress', { aide_id: hal, aide_status: 'arrived' }, 'patch');
    const res = await request(app).patch(`/api/bookings/${id}/cancel`).set(as()).send({});
    expect([res.status, res.body.error?.code]).toEqual([409, 'CANNOT_CANCEL']);
    expect((await detail()).booking.status).toBe(S.ACCEPTED);
  });

  it('TC-25: the resident can still cancel while the Manong is on the way', async () => {
    await accept();
    await aide('/progress', { aide_id: hal, aide_status: 'on_the_way', eta_minutes: 10 }, 'patch');
    const res = await request(app).patch(`/api/bookings/${id}/cancel`).set(as()).send({});
    expect([res.status, res.body.booking?.status]).toEqual([200, S.CANCELLED]);
  });
});

describe('TC-30: request photo failure paths (U04)', () => {
  const add = (bytes, { bookingId = id, t = token, a = app } = {}) =>
    request(a)
      .post(`/api/bookings/${bookingId}/attachments`)
      .set({ ...as(t), 'Content-Type': 'image/jpeg' })
      .send(bytes);

  it('TC-30: a failed upload answers with an error and leaves no attachment behind', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createApp(
      options({
        storage: {
          ...storage,
          upload: async () => {
            throw new Error('storage down');
          },
        },
      }),
    );
    const res = await add(JPEG, { a: broken });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(res.body)).not.toContain('storage down');
    expect((await detail()).attachments).toEqual([]);
  });

  it('TC-30: refuses a photo over the size limit and stores PNG and WebP under their own type', async () => {
    expect((await add(BIG)).status).toBe(413);
    expect(uploads).toHaveLength(0);
    expect((await add(PNG)).status).toBe(201);
    expect((await add(WEBP)).status).toBe(201);
    expect(uploads.map((u) => u.path.split('.').pop())).toEqual(['png', 'webp']);
    expect(uploads.map((u) => u.type)).toEqual(['image/png', 'image/webp']);
  });

  it("TC-30: needs a token, and refuses another resident's real request", async () => {
    expect((await request(app).post(`/api/bookings/${id}/attachments`).send(JPEG)).status).toBe(
      401,
    );
    const m = await newResident(maria);
    const hers = await book({ unit_id: m.unit_id }, m.token);
    expect((await add(JPEG, { bookingId: hers.id })).status).toBe(404);
    expect(uploads).toHaveLength(0);
    expect((await detail(hers.id, m.token)).attachments).toEqual([]);
  });

  it('TC-30: without photo storage set up, answers with a clear error instead of crashing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await add(JPEG, { a: createApp(options({ storage: undefined })) });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).not.toBe(500);
    expect(res.body.error?.code).toBeTruthy();
  });
});

describe('TC-31: chat photos outside an open chat', () => {
  const photo = (bookingId = id) =>
    request(app)
      .post(`/api/bookings/${bookingId}/photos`)
      .set({ ...as(), 'Content-Type': 'image/jpeg' })
      .send(JPEG);

  it('TC-31: no chat photo before a Manong is booked', async () => {
    expect((await photo()).status).toBe(409);
    expect(uploads).toHaveLength(0);
  });

  it('TC-31: no chat photo once the chat has closed', async () => {
    await accept();
    store.bookings.find((b) => b.id === id).created_at = new Date(
      Date.now() - 13 * 3600000,
    ).toISOString();
    await store.expireRequests(15, 12);
    const res = await photo();
    expect([res.status, res.body.error?.code]).toEqual([409, 'CHAT_CLOSED']);
    expect(uploads).toHaveLength(0);
  });

  it('TC-31: the mock aide photo route needs a valid aide id', async () => {
    await accept();
    for (const query of ['', '?aide_id=nope']) {
      const res = await request(app)
        .post(`/api/mock-aide/bookings/${id}/photos${query}`)
        .set({ 'X-Mock-Aide-Key': KEY, 'Content-Type': 'image/jpeg' })
        .send(JPEG);
      expect(res.status, query || 'no aide_id').toBe(400);
    }
    expect(uploads).toHaveLength(0);
  });
});

describe('TC-32: charges outside In Progress and Billing', () => {
  const charge = (label, amount, aideId = hal, bookingId = id) =>
    aide('/charges', { aide_id: aideId, label, amount }, 'post', bookingId);

  it('TC-32: no charge before the job starts', async () => {
    await accept();
    expect((await charge('Tape', 35)).status).toBe(409);
    expect(store.charges).toHaveLength(0);
  });

  it('TC-32: no new charge and no void once the job is completed', async () => {
    await accept();
    await toBilling();
    const part = (await charge('Washer', 35)).body.charge;
    await move(S.COMPLETED);
    expect((await charge('Late fee', 100)).status).toBe(409);
    expect((await aide(`/charges/${part.id}/void`, { aide_id: hal })).status).toBe(409);
    const d = await detail();
    expect(d.charges.map((c) => c.label)).toEqual(['Washer']);
    expect(d.total).toBe(535);
  });

  it("TC-32: a charge can't be voided through another booking", async () => {
    await accept();
    await toBilling();
    const other = (await book({ problem: 'Bathroom tap' })).id;
    await accept(other, arthur);
    await toBilling(arthur, other);
    const theirs = (await charge('Tap', 120, arthur, other)).body.charge;
    const res = await aide(`/charges/${theirs.id}/void`, { aide_id: hal });
    expect([404, 409]).toContain(res.status);
    expect(store.charges.find((c) => c.id === theirs.id).status).toBe('approved');
  });
});

describe('TC-33: mock aide key boundaries', () => {
  it("TC-33: a resident's token is not a mock aide key, and the key only works as a header", async () => {
    const bearer = await request(app).get('/api/mock-aide/bookings').set(as());
    expect(bearer.status).toBe(401);
    for (const q of ['key', 'mockAideKey', 'mock_aide_key', 'X-Mock-Aide-Key'])
      expect((await request(app).get(`/api/mock-aide/bookings?${q}=${KEY}`)).status, q).toBe(401);
  });

  it('TC-33: the mock aide key is not a resident login', async () => {
    const res = await request(app).get('/api/me').set({ 'X-Mock-Aide-Key': KEY });
    expect([res.status, res.body.error?.code]).toEqual([401, 'UNAUTHENTICATED']);
  });

  it('TC-33: the 15-minute lockout ends, and the right key works again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const aides = (key) => request(app).get('/api/mock-aide/aides').set({ 'X-Mock-Aide-Key': key });
    for (let i = 0; i < 10; i++) await aides('x' + i);
    expect((await aides(KEY)).status).toBe(429);
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1000);
    expect((await aides(KEY)).status).toBe(200);
  });
});

describe('TC-34: two offers accepted at once', () => {
  it('TC-34: only one accept wins, and the booking goes to that Manong', async () => {
    const a = await offer(id, hal);
    const b = await offer(id, arthur);
    const [ra, rb] = await Promise.all([acceptOffer(id, a.id), acceptOffer(id, b.id)]);
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const winner = ra.status === 200 ? hal : arthur;
    expect(store.offers.filter((o) => o.status === 'accepted')).toHaveLength(1);
    expect((await detail()).booking.aide_id).toBe(winner);
  });
});

describe('TC-35: the queue after a withdrawal, and scheduled bookings', () => {
  it('TC-35: when the booked Manong backs out, the others in line can be picked again', async () => {
    const first = await offer(id, hal);
    const second = await offer(id, arthur);
    await acceptOffer(id, first.id);
    expect(store.offers.find((o) => o.id === second.id).status).toBe('expired');
    await aide('/withdraw', { aide_id: hal });
    expect(store.offers.find((o) => o.id === second.id).status).toBe('open');
    const res = await acceptOffer(id, second.id);
    expect([res.status, res.body.booking?.aide_id]).toEqual([200, arthur]);
  });

  it('TC-35: a scheduled booking is Confirmed on accept and back to Pending Confirmation on withdraw', async () => {
    const sched = (await book({ booking_type: 'scheduled', scheduled_for: nextMonday(2) })).id;
    const res = await accept(sched, hal);
    expect(res.body.booking?.status).toBe(S.CONFIRMED);
    const out = await aide('/withdraw', { aide_id: hal }, 'post', sched);
    expect(out.body.booking).toMatchObject({ status: S.PENDING_CONFIRMATION, aide_id: null });
  });

  it('TC-35: a declined offer cannot be accepted, and that Manong cannot rejoin', async () => {
    const o = await offer(id, hal);
    expect(
      (await request(app).post(`/api/bookings/${id}/offers/${o.id}/decline`).set(as())).status,
    ).toBe(204);
    expect((await acceptOffer(id, o.id)).body.error?.code).toBe('OFFER_CLOSED');
    const again = await aide('/offers', { aide_id: hal });
    expect([again.status, again.body.error?.code]).toEqual([409, 'CANNOT_OFFER']);
  });
});

describe('TC-36: clashes between scheduled jobs', () => {
  it('TC-36: a confirmed 10:00 job blocks 10:30, frees 12:00, and pulls him out of clashing queues', async () => {
    const sched = async (hourUtc, minute = 0) =>
      (await book({ booking_type: 'scheduled', scheduled_for: nextMonday(hourUtc, minute) })).id;
    const at10 = await sched(2);
    const at1030 = await sched(2, 30);
    const ten = await offer(at10, hal);
    expect(await offer(at1030, hal)).toBeTruthy();
    await acceptOffer(at10, ten.id);
    expect((await detail(at1030)).offers.map((o) => o.status)).toEqual(['withdrawn']);

    const clash = await aide('/offers', { aide_id: hal }, 'post', await sched(2, 30));
    expect([clash.status, clash.body.error?.code]).toEqual([409, 'CLASH']);
    expect((await aide('/offers', { aide_id: hal }, 'post', await sched(4))).status).toBe(201);
  });
});

describe('TC-37: marking a job paid', () => {
  it('TC-37: a cancelled booking cannot be marked paid', async () => {
    await accept();
    await request(app).patch(`/api/bookings/${id}/cancel`).set(as()).send({});
    expect((await aide('/paid', { aide_id: hal })).status).toBe(409);
  });

  it("TC-37: the payment uses the resident's chosen method and leaves out voided charges", async () => {
    await accept();
    await toBilling();
    await aide('/charges', { aide_id: hal, label: 'Washer', amount: 30 });
    const oops = (await aide('/charges', { aide_id: hal, label: 'Oops', amount: 99 })).body.charge;
    await aide(`/charges/${oops.id}/void`, { aide_id: hal });
    await move(S.COMPLETED);
    await request(app)
      .post(`/api/bookings/${id}/review`)
      .set(as())
      .send({ rating: 5, payment_method: 'cash' });
    const paid = await aide('/paid', { aide_id: hal });
    expect(paid.status).toBe(201);
    expect(paid.body.payment).toMatchObject({ amount: 530, payment_method: 'cash' });
  });
});

describe('TC-38: reviews through the API', () => {
  const review = (body, bookingId = id, t = token) =>
    request(app).post(`/api/bookings/${bookingId}/review`).set(as(t)).send(body);

  it('TC-38: refuses a bad rating and leaves the job unrated', async () => {
    await complete();
    for (const rating of [0, 6, 4.5, '5', undefined]) {
      const res = await review({ rating });
      expect([res.status, Object.keys(res.body.error?.fields ?? {})], String(rating)).toEqual([
        400,
        ['rating'],
      ]);
    }
    expect((await detail()).booking.reviewed_at).toBeNull();
  });

  it("TC-38: refuses a review of another resident's job and of a cancelled one", async () => {
    await complete();
    const m = await newResident(maria);
    expect((await review({ rating: 1 }, id, m.token)).status).toBe(404);
    expect((await detail()).booking.rating ?? null).toBeNull();
    const cancelled = (await book({ problem: 'Never mind' })).id;
    await request(app).patch(`/api/bookings/${cancelled}/cancel`).set(as()).send({});
    expect((await review({ rating: 5 }, cancelled)).status).toBe(409);
  });

  it('TC-38: "Skip for now" still lets the resident rate the job later', async () => {
    await complete();
    expect((await request(app).post(`/api/bookings/${id}/skip-rating`).set(as())).status).toBe(200);
    const res = await review({ rating: 4 });
    expect(res.status).toBe(200);
    expect(res.body.booking.reviewed_at).toBeTruthy();
  });
});
