// API tests against an in-memory store. They never reach the shared database (CI plan §3.3).
// Gap: the SQL in src/server/store.js is not run here. There is no local Postgres or CI service
// container yet (ICM open item 30).
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { BOOKING_STATES as S } from '../../src/utils/contract.js';
import { memoryStore } from '../helpers/memoryStore.js';

const SECRET = 'integration-test-secret-integration-1234';
const juan = {
  email: 'juan@example.com',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: 'Juan Dela Cruz',
};
const maria = {
  email: 'maria@example.com',
  mobile_number: '0918 765 4321',
  password: 'Another#456',
  full_name: 'Maria Santos',
};
const plumbing = {
  category: 'plumbing',
  service_type: 'CHECKUP',
  booking_type: 'on-demand',
  problem: 'Dripping water',
  price_offer: 250,
};

let store, app;
beforeEach(() => {
  store = memoryStore();
  app = createApp({ store, secret: () => SECRET, authLimit: 1000 });
});
const register = (body) => request(app).post('/api/auth/register').send(body);
const login = (body) => request(app).post('/api/auth/login').send(body);
const as = (token) => ({ Authorization: `Bearer ${token}` });
const tokenFor = async (who) => (await register(who)).body.token;
// Bookings need one of the resident's saved units; the first booking saves one.
const unitOf = {};
const book = async (token, body) => {
  unitOf[token] ??= (
    await request(app)
      .post('/api/me/units')
      .set(as(token))
      .send({ building: 'Avida Towers Prime Taft', unit_number: '6', tower: 'Tower 1' })
  ).body.unit.id;
  return request(app)
    .post('/api/bookings')
    .set(as(token))
    .send({ unit_id: unitOf[token], ...body });
};

describe('POST /api/auth/register', () => {
  it('creates the account, returns a token and never the password hash', async () => {
    const res = await register(juan);
    expect(res.status).toBe(201);
    expect(res.body.resident).toEqual({
      id: expect.any(String),
      email: 'juan@example.com',
      mobile_number: '+639171234567',
      full_name: 'Juan Dela Cruz',
      // Placeholder until email and SMS verification exist (open items 15, 24).
      is_verified_email: true,
      is_verified_number: true,
    });
    expect(res.body.token.split('.')).toHaveLength(3);
    expect(JSON.stringify(res.body)).not.toMatch(/password|scrypt/);
    expect(store.residents[0].password_hash).toMatch(/^scrypt\$/);
  });
  it('rejects a duplicate email and a duplicate mobile in any format', async () => {
    await register(juan);
    const email = await register({ ...maria, email: 'JUAN@example.com' });
    expect([email.status, email.body.error.code]).toEqual([409, 'EMAIL_TAKEN']);
    expect(email.body.error.message).toBe('An account with this email address already exists.');
    const mobile = await register({ ...maria, mobile_number: '+639171234567' });
    expect([mobile.status, mobile.body.error.code]).toEqual([409, 'MOBILE_TAKEN']);
  });
  it('returns the bad fields on a validation error', async () => {
    const res = await register({ email: 'nope', password: 'weak' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.error.fields).sort()).toEqual([
      'email',
      'full_name',
      'mobile_number',
      'password',
    ]);
  });
  it('answers malformed JSON with 400, not 500', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect([res.status, res.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(() => register(juan));
  it('logs in with the mobile number or the email', async () => {
    for (const id of [{ mobile_number: '9171234567' }, { email: 'Juan@example.com' }]) {
      const res = await login({ ...id, password: juan.password });
      expect(res.status).toBe(200);
      expect(res.body.resident.full_name).toBe('Juan Dela Cruz');
      expect(JSON.stringify(res.body)).not.toMatch(/password|scrypt/);
    }
  });
  it('gives the same 401 for a wrong password and an unknown account', async () => {
    const wrong = await login({ mobile_number: juan.mobile_number, password: 'Secret#124' });
    const unknown = await login({ mobile_number: '0999 000 0000', password: juan.password });
    expect([wrong.status, wrong.body.error.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    expect(unknown.body).toEqual(wrong.body);
  });
  it('validates the body', async () => {
    const res = await login({ mobile_number: '123' });
    expect([res.status, res.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['mobile_number', 'password']);
  });
  it('limits repeated attempts', async () => {
    const strict = createApp({ store, secret: () => SECRET, authLimit: 3 });
    const tries = [];
    for (let i = 0; i < 4; i++)
      tries.push(
        (
          await request(strict)
            .post('/api/auth/login')
            .send({ mobile_number: juan.mobile_number, password: 'x' })
        ).status,
      );
    expect(tries).toEqual([401, 401, 401, 429]);
  });
  it('locks one account after 5 wrong passwords, even with the right one next', async () => {
    const wrong = () => login({ mobile_number: juan.mobile_number, password: 'Wrong#123' });
    for (let i = 0; i < 5; i++) expect((await wrong()).status).toBe(401);
    const locked = await login({ mobile_number: '+639171234567', password: juan.password });
    expect([locked.status, locked.body.error.code]).toEqual([429, 'TOO_MANY_REQUESTS']);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    // Other accounts are not affected.
    await register(maria);
    expect((await login({ email: maria.email, password: maria.password })).status).toBe(200);
  });
  it('clears the failure count after a successful log-in', async () => {
    const wrong = () => login({ email: juan.email, password: 'Wrong#123' });
    for (let i = 0; i < 4; i++) await wrong();
    expect((await login({ email: juan.email, password: juan.password })).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(401);
  });
});

describe('GET /api/me', () => {
  it('returns the caller', async () => {
    const res = await request(app)
      .get('/api/me')
      .set(as(await tokenFor(juan)));
    expect(res.status).toBe(200);
    expect(res.body.resident.email).toBe('juan@example.com');
  });
  it('needs a valid token', async () => {
    for (const header of [{}, { Authorization: 'Bearer nope' }, { Authorization: 'Basic abc' }]) {
      const res = await request(app).get('/api/me').set(header);
      expect([res.status, res.body.error.code]).toEqual([401, 'UNAUTHENTICATED']);
    }
  });
});

describe('bookings', () => {
  it('creates a booking in the contract initial state and lists it', async () => {
    const token = await tokenFor(juan);
    const made = await book(token, plumbing);
    expect(made.status).toBe(201);
    expect(made.body.booking).toMatchObject({
      category: 'plumbing',
      service_type: 'CHECKUP',
      status: S.REQUESTED,
      price_offer: 250,
    });
    expect(made.body.booking).not.toHaveProperty('resident_id');
    const sched = await book(token, {
      ...plumbing,
      category: 'cleaning',
      service_type: 'STANDARD',
      booking_type: 'scheduled',
      scheduled_for: new Date(Date.now() + 3 * 86400000).toISOString(),
      price_offer: 1200,
    });
    expect(sched.body.booking.status).toBe(S.PENDING_CONFIRMATION);
    const list = await request(app).get('/api/bookings').set(as(token));
    expect(list.body.bookings.map((b) => b.category)).toEqual(['cleaning', 'plumbing']);
  });
  it('ends requests nobody took: on-demand after 15 minutes, scheduled at its start time', async () => {
    const token = await tokenFor(juan);
    const stale = (await book(token, plumbing)).body.booking.id;
    const fresh = (await book(token, plumbing)).body.booking.id;
    const late = (
      await book(token, {
        ...plumbing,
        booking_type: 'scheduled',
        scheduled_for: new Date(Date.now() + 3 * 86400000).toISOString(),
      })
    ).body.booking.id;
    const row = (id) => store.bookings.find((b) => b.id === id);
    row(stale).created_at = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    row(late).scheduled_for = new Date(Date.now() - 60 * 1000).toISOString();
    const sweeping = createApp({ store, secret: () => SECRET, authLimit: 1000, sweepEveryMs: 0 });
    const list = (await request(sweeping).get('/api/bookings').set(as(token))).body.bookings;
    const status = Object.fromEntries(list.map((b) => [b.id, b.status]));
    expect([status[stale], status[fresh], status[late]]).toEqual([
      S.DECLINED,
      S.REQUESTED,
      S.DECLINED,
    ]);
  });
  it('refuses a price below the base price, and takes the base price itself', async () => {
    const token = await tokenFor(juan);
    const low = await book(token, { ...plumbing, price_offer: 249 });
    expect([low.status, low.body.error.fields.price_offer]).toEqual([
      400,
      "Your price can't be below the ₱250 base price.",
    ]);
    expect(store.bookings).toHaveLength(0);
    expect((await book(token, { ...plumbing, price_offer: 250 })).status).toBe(201);
  });
  it("never shows or cancels someone else's booking", async () => {
    const [juanToken, mariaToken] = [await tokenFor(juan), await tokenFor(maria)];
    const { id } = (await book(juanToken, plumbing)).body.booking;
    expect((await request(app).get('/api/bookings').set(as(mariaToken))).body.bookings).toEqual([]);
    const res = await request(app).patch(`/api/bookings/${id}/cancel`).set(as(mariaToken));
    expect([res.status, res.body.error.code]).toEqual([404, 'NOT_FOUND']);
    expect(store.bookings[0].status).toBe(S.REQUESTED);
  });
  it('cancels before In Progress and refuses after', async () => {
    const token = await tokenFor(juan);
    const { id } = (await book(token, plumbing)).body.booking;
    const ok = await request(app).patch(`/api/bookings/${id}/cancel`).set(as(token));
    expect([ok.status, ok.body.booking.status]).toEqual([200, S.CANCELLED]);
    const again = await request(app).patch(`/api/bookings/${id}/cancel`).set(as(token));
    expect([again.status, again.body.error.code]).toEqual([409, 'CANNOT_CANCEL']);
    const second = (await book(token, plumbing)).body.booking;
    store.bookings.find((b) => b.id === second.id).status = S.IN_PROGRESS;
    expect(
      (await request(app).patch(`/api/bookings/${second.id}/cancel`).set(as(token))).status,
    ).toBe(409);
  });
  it('validates the body, the id and the token', async () => {
    const token = await tokenFor(juan);
    const bad = await request(app)
      .post('/api/bookings')
      .set(as(token))
      .send({ ...plumbing, service_type: 'QUICK' });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['service_type', 'unit_id']);
    expect(
      (await request(app).patch('/api/bookings/not-a-uuid/cancel').set(as(token))).status,
    ).toBe(404);
    expect((await request(app).post('/api/bookings').send(plumbing)).status).toBe(401);
    expect((await request(app).get('/api/bookings')).status).toBe(401);
  });
});

describe('everything else', () => {
  it('serves the prototype from the same origin', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('js/main.js');
  });
  it('reports database health without leaking the error message', async () => {
    expect((await request(app).get('/api/health/db')).body).toEqual({ status: 'ok' });
    const down = createApp({
      store: {
        ping: async () => {
          throw Object.assign(new Error('connect to db.secret-host failed'), {
            code: 'ENETUNREACH',
          });
        },
      },
      secret: () => SECRET,
    });
    const res = await request(down).get('/api/health/db');
    expect([res.status, res.body]).toEqual([503, { status: 'down', code: 'ENETUNREACH' }]);
  });
  it('answers unknown API paths with a JSON 404', async () => {
    const res = await request(app).get('/api/nope');
    expect([res.status, res.body.error.code]).toEqual([404, 'NOT_FOUND']);
  });
  it('fails closed when the store throws', async () => {
    const broken = createApp({
      store: {
        findResidentForLogin: async () => {
          throw new Error('db down');
        },
      },
      secret: () => SECRET,
    });
    const res = await request(broken)
      .post('/api/auth/login')
      .send({ mobile_number: juan.mobile_number, password: 'x' });
    expect([res.status, res.body.error.code]).toEqual([500, 'INTERNAL_ERROR']);
    expect(JSON.stringify(res.body)).not.toContain('db down');
  });
});

describe('Google sign-in (open item 40)', () => {
  const gApp = (email) =>
    createApp({
      store,
      secret: () => SECRET,
      authLimit: 1000,
      googleClientId: 'cid',
      exchangeGoogleCode: async (code) => (code === 'good' ? { email, name: 'Gina Google' } : null),
    });
  const callback = (a, state, cookie) =>
    request(a)
      .get(`/api/auth/google/callback?code=good&state=${state}`)
      .set('Cookie', `g_state=${cookie}`);

  it('is off without a client id', async () => {
    expect((await request(app).get('/api/auth/google')).status).toBe(503);
  });
  it('sends the browser to Google with a state cookie', async () => {
    const res = await request(gApp('x')).get('/api/auth/google');
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(/^https:\/\/accounts\.google\.com\/.*client_id=cid/);
    expect(res.headers['set-cookie'][0]).toMatch(/g_state=.+HttpOnly/);
  });
  it('signs in the resident with that email and rejects a wrong state', async () => {
    await register(juan);
    const a = gApp('juan@example.com');
    expect((await callback(a, 'abc', 'xyz')).headers.location).toBe('/#google_error=failed');
    const ok = (await callback(a, 'abc', 'abc')).headers.location;
    const token = new URLSearchParams(ok.slice(2)).get('google_token');
    expect((await request(a).get('/api/me').set(as(token))).body.resident.email).toBe(juan.email);
  });
  it('signs up someone new with their Google email and a mobile number', async () => {
    const a = gApp('gina@example.com');
    const loc = new URLSearchParams((await callback(a, 's', 's')).headers.location.slice(2));
    expect(loc.get('email')).toBe('gina@example.com');
    expect(loc.get('name')).toBe('Gina Google');
    const signup_token = loc.get('google_signup');
    // The sign-up token is not an access token.
    expect((await request(a).get('/api/me').set(as(signup_token))).status).toBe(401);
    const reg = (body) => request(a).post('/api/auth/google/register').send(body);
    expect(
      (await reg({ signup_token: 'x', full_name: 'Gina', mobile_number: '09171112222' })).status,
    ).toBe(401);
    expect(
      (await reg({ signup_token, full_name: 'Gina' })).body.error.fields.mobile_number,
    ).toBeTruthy();
    const res = await reg({
      signup_token,
      full_name: 'Gina Google',
      mobile_number: '0917 111 2222',
    });
    expect(res.status).toBe(201);
    expect(res.body.resident).toMatchObject({
      email: 'gina@example.com',
      mobile_number: '+639171112222',
    });
    // Next time Google signs her straight in.
    expect((await callback(a, 's', 's')).headers.location).toMatch(/^\/#google_token=/);
  });
});
