// Decisions agreed with Team 2 on 2026-12-02 (open items 48 and 52), against the in-memory store.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { BOOKING_STATES as S } from '../../src/utils/contract.js';
import { memoryStore } from '../helpers/memoryStore.js';

const KEY = 'mock-aide-test-key';
const job = {
  category: 'plumbing',
  service_type: 'CHECKUP',
  booking_type: 'on-demand',
  problem: 'Sink drips',
  price_offer: 300,
};
let store, app, token, hal;
const as = () => ({ Authorization: `Bearer ${token}` });
const book = async (extra = {}) =>
  request(app)
    .post('/api/bookings')
    .set(as())
    .send({ ...job, ...extra });
const aide = (id, path, body, method = 'post') =>
  request(app)
    [method](`/api/mock-aide/bookings/${id}${path}`)
    .set({ 'X-Mock-Aide-Key': KEY })
    .send(body);

beforeEach(async () => {
  store = memoryStore();
  app = createApp({
    store,
    secret: () => 'integration-test-secret-integration-1234',
    authLimit: 1000,
    mockAide: true,
    mockAideKey: KEY,
  });
  token = (
    await request(app).post('/api/auth/register').send({
      email: 'juan@example.com',
      mobile_number: '0917 123 4567',
      password: 'Secret#123',
      full_name: 'Juan Dela Cruz',
    })
  ).body.token;
  job.unit_id = (
    await request(app)
      .post('/api/me/units')
      .set(as())
      .send({ building: 'Avida Towers Prime Taft', unit_number: '12B' })
  ).body.unit.id;
  hal = store.aides[0].id;
});

describe('U19: book the same Manong again (open item 48)', () => {
  it('stores the Manong the resident asked for, and only a real one', async () => {
    const asked = await book({ preferred_aide_id: hal });
    expect(asked.status).toBe(201);
    expect(asked.body.booking.preferred_aide_id).toBe(hal);
    // Not a uuid: refused. A Manong who no longer exists: the request goes out without him.
    expect((await book({ preferred_aide_id: 'juanito' })).body.error.fields).toHaveProperty(
      'preferred_aide_id',
    );
    const gone = await book({ preferred_aide_id: '00000000-0000-4000-8000-000000000000' });
    expect([gone.status, gone.body.booking.preferred_aide_id]).toEqual([201, null]);
    expect((await book()).body.booking.preferred_aide_id).toBeNull();
  });
});

describe('U16: "Skip for now" on every device (open item 52)', () => {
  it('marks a completed, unrated job skipped, once', async () => {
    const id = (await book()).body.booking.id;
    const skip = () => request(app).post(`/api/bookings/${id}/skip-rating`).set(as());
    expect((await skip()).status).toBe(409); // not done yet
    const offer = (await aide(id, '/offers', { aide_id: hal })).body.offer;
    await request(app).post(`/api/bookings/${id}/offers/${offer.id}/accept`).set(as());
    await aide(id, '/status', { aide_id: hal, status: S.IN_PROGRESS }, 'patch');
    await aide(id, '/status', { aide_id: hal, status: S.BILLING, report: 'Fixed it.' }, 'patch');
    await aide(id, '/status', { aide_id: hal, status: S.COMPLETED }, 'patch');
    const done = await skip();
    expect(done.status).toBe(200);
    expect(done.body.booking.rating_skipped_at).toBeTruthy();
    // Rated jobs can't be skipped; neither can someone else's or a missing one.
    await request(app).post(`/api/bookings/${id}/review`).set(as()).send({ rating: 4 });
    expect((await skip()).status).toBe(409);
    expect(
      (
        await request(app)
          .post('/api/bookings/00000000-0000-4000-8000-000000000000/skip-rating')
          .set(as())
      ).status,
    ).toBe(404);
  });
});
