// MCO4 test plan, continued: TC-27 (every resident route checks who is calling) and TC-39 (security
// headers on every kind of response), against the in-memory store.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { TOKEN_TTL, signToken } from '../../src/services/auth.js';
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
const unit = { building: 'Avida Towers Prime Taft', unit_number: '12B' };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);

let store, app, uploads, juanToken, juanId, mariaToken, ids;
const as = (t) => ({ Authorization: `Bearer ${t}` });

beforeEach(async () => {
  store = memoryStore();
  uploads = [];
  app = createApp({
    store,
    storage: {
      origin: 'https://test.supabase.co',
      upload: async (path, bytes, type) => uploads.push({ path, type }),
      link: async (path) => `https://test.supabase.co/signed/${path}`,
    },
    secret: () => SECRET,
    authLimit: 1000,
    mockAide: true,
    mockAideKey: KEY,
  });
  const reg = (await request(app).post('/api/auth/register').send(juan)).body;
  [juanToken, juanId] = [reg.token, reg.resident.id];
  mariaToken = (await request(app).post('/api/auth/register').send(maria)).body.token;
  const unitId = (await request(app).post('/api/me/units').set(as(juanToken)).send(unit)).body.unit
    .id;
  const booking = (
    await request(app).post('/api/bookings').set(as(juanToken)).send({
      unit_id: unitId,
      category: 'plumbing',
      service_type: 'CHECKUP',
      booking_type: 'on-demand',
      problem: 'Dripping water',
      price_offer: 250,
    })
  ).body.booking.id;
  const offer = (
    await request(app)
      .post(`/api/mock-aide/bookings/${booking}/offers`)
      .set({ 'X-Mock-Aide-Key': KEY })
      .send({ aide_id: store.aides[0].id })
  ).body.offer.id;
  ids = { unit: unitId, booking, offer };
});

// [method, path, body, owned by Juan?]. A Buffer body is sent as a JPEG.
const routes = () => {
  const b = `/api/bookings/${ids.booking}`;
  return [
    ['get', '/api/me', undefined, false],
    ['patch', '/api/me', { full_name: 'Someone Else' }, false],
    ['get', '/api/me/units', undefined, false],
    ['post', '/api/me/units', { ...unit, unit_number: '99Z' }, false],
    ['patch', `/api/me/units/${ids.unit}`, { notes: 'x' }, true],
    ['delete', `/api/me/units/${ids.unit}`, undefined, true],
    ['get', '/api/bookings', undefined, false],
    ['post', '/api/bookings', { category: 'plumbing' }, false],
    ['get', b, undefined, true],
    ['patch', `${b}/cancel`, {}, true],
    ['post', `${b}/offers/${ids.offer}/accept`, undefined, true],
    ['post', `${b}/offers/${ids.offer}/decline`, undefined, true],
    ['post', `${b}/messages`, { body: 'hi' }, true],
    ['post', `${b}/photos`, JPEG, true],
    ['post', `${b}/attachments`, JPEG, true],
    ['post', `${b}/review`, { rating: 5 }, true],
    ['post', `${b}/skip-rating`, undefined, true],
  ];
};
const call = (method, path, body, headers = {}) => {
  const r = request(app)[method](path).set(headers);
  if (Buffer.isBuffer(body)) return r.set('Content-Type', 'image/jpeg').send(body);
  return body === undefined ? r : r.send(body);
};
// Nothing of Juan's changed: same booking state, offer still open, no uploads, messages or new units.
const expectUntouched = async () => {
  const d = (await request(app).get(`/api/bookings/${ids.booking}`).set(as(juanToken))).body;
  expect(d.booking.status).toBe(S.REQUESTED);
  expect(d.offers.map((o) => o.status)).toEqual(['open']);
  expect(d.messages).toEqual([]);
  expect(d.attachments).toEqual([]);
  expect(uploads).toEqual([]);
  expect(store.units.filter((u) => !u.is_archived)).toHaveLength(1);
  expect(store.residents.find((r) => r.id === juanId).full_name).toBe(juan.full_name);
};

describe('TC-27: every resident route checks who is calling', () => {
  it('TC-27: every resident route refuses a caller with no token', async () => {
    for (const [method, path, body] of routes()) {
      const res = await call(method, path, body);
      expect([res.status, res.body.error?.code], `${method} ${path}`).toEqual([
        401,
        'UNAUTHENTICATED',
      ]);
    }
    await expectUntouched();
  });

  it('TC-27: every resident route refuses an expired token', async () => {
    const expired = signToken(juanId, SECRET, Math.floor(Date.now() / 1000) - TOKEN_TTL - 60);
    for (const [method, path, body] of routes())
      expect((await call(method, path, body, as(expired))).status, `${method} ${path}`).toBe(401);
    await expectUntouched();
  });

  it("TC-27: another resident gets 404 on every one of Juan's units and bookings, and changes nothing", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [method, path, body, owned] of routes().filter((r) => r[3])) {
      const res = await call(method, path, body, as(mariaToken));
      expect([res.status, res.body.error?.code], `${method} ${path} owned=${owned}`).toEqual([
        404,
        'NOT_FOUND',
      ]);
    }
    await expectUntouched();
    vi.restoreAllMocks();
  });
});

describe('TC-39: security headers on every kind of response', () => {
  const expectHeaders = (res, label) => {
    const csp = res.headers['content-security-policy'] ?? '';
    expect(csp, label).toContain("script-src 'self'");
    expect(csp, label).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options'], label).toBe('nosniff');
  };

  it('TC-39: the app page, the mock aide page and a 404 all carry the headers', async () => {
    for (const path of ['/', '/mock-aide/', '/api/nope'])
      expectHeaders(await request(app).get(path), path);
  });

  it('TC-39: a 500 carries the headers too', async () => {
    const broken = createApp({
      store: {
        findResidentForLogin: async () => {
          throw new Error('db down');
        },
      },
      secret: () => SECRET,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(broken)
      .post('/api/auth/login')
      .send({ email: juan.email, password: 'x' });
    expect(res.status).toBe(500);
    expectHeaders(res, '500');
    vi.restoreAllMocks();
  });
});
