// MCO4 test plan, continued: TC-26 and TC-40 (password reset), TC-28 and TC-29 (Google sign-in),
// against the in-memory store with a fake mailer and a fake Google exchange.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { signSignupToken } from '../../src/services/auth.js';
import { memoryStore } from '../helpers/memoryStore.js';

const SECRET = 'integration-test-secret-integration-1234';
const juan = {
  email: 'juan@example.com',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: 'Juan Dela Cruz',
};
const NEW_PW = 'Brand#New9';

let store, app, sent;
const build = (extra = {}) =>
  createApp({
    store,
    secret: () => SECRET,
    authLimit: 1000,
    mailer: { sendPasswordReset: async (m) => void sent.push(m) },
    appUrl: 'https://app.test',
    ...extra,
  });
beforeEach(() => {
  store = memoryStore();
  sent = [];
  app = build();
});
afterEach(() => {
  vi.useRealTimers();
});
const as = (token) => ({ Authorization: `Bearer ${token}` });
const register = (a = app, body = juan) => request(a).post('/api/auth/register').send(body);
const forgot = (email = juan.email) =>
  request(app).post('/api/auth/forgot-password').send({ email });

describe('TC-26: sessions after a password reset', () => {
  it('TC-26: a login token issued before the reset stops working', async () => {
    const old = (await register()).body.token;
    expect((await request(app).get('/api/me').set(as(old))).status).toBe(200);
    await forgot();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const resetToken = sent[0].link.split('#reset=')[1];
    expect(
      (
        await request(app)
          .post('/api/auth/reset-password')
          .send({ token: resetToken, password: NEW_PW })
      ).status,
    ).toBe(200);
    expect((await request(app).get('/api/me').set(as(old))).status).toBe(401);
    const fresh = await request(app)
      .post('/api/auth/login')
      .send({ email: juan.email, password: NEW_PW });
    expect((await request(app).get('/api/me').set(as(fresh.body.token))).status).toBe(200);
  });
});

describe('TC-40: the reset email limit wears off', () => {
  it('TC-40: after Retry-After has passed, another reset email is sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    app = build({ resetEmailLimit: 1 });
    await register();
    expect((await forgot()).status).toBe(202);
    const limited = await forgot();
    expect(limited.status).toBe(429);
    const wait = Number(limited.headers['retry-after']);
    expect(wait).toBeGreaterThan(0);
    vi.setSystemTime(Date.now() + (wait + 1) * 1000);
    expect((await forgot()).status).toBe(202);
    await vi.waitFor(() => expect(sent).toHaveLength(2));
  });
});

describe('TC-28 and TC-29: Google sign-in edge cases', () => {
  const gApp = (email) =>
    build({
      googleClientId: 'cid',
      exchangeGoogleCode: async (code) => (code === 'good' ? { email, name: 'Gina Google' } : null),
    });
  const callback = (a, { code = 'good', state = 's', cookie = 's' } = {}) => {
    const q = new URLSearchParams({ code });
    if (state !== null) q.set('state', state);
    const r = request(a).get(`/api/auth/google/callback?${q}`);
    return cookie === null ? r : r.set('Cookie', `g_state=${cookie}`);
  };
  const hash = (res) => new URLSearchParams((res.headers.location ?? '').slice(2));
  const signupToken = async (a) => hash(await callback(a)).get('google_signup');
  const googleRegister = (a, body) => request(a).post('/api/auth/google/register').send(body);

  it('TC-28: a missing state cookie, a missing state or a failed code exchange signs nobody in', async () => {
    await register();
    const a = gApp('juan@example.com');
    for (const opts of [{ cookie: null }, { state: null }, { code: 'bad' }]) {
      const res = await callback(a, opts);
      expect(res.headers.location, JSON.stringify(opts)).toBe('/#google_error=failed');
    }
  });

  it('TC-28: a Google email in other letter case signs in the existing resident', async () => {
    await register();
    const a = gApp('JUAN@Example.com');
    const token = hash(await callback(a)).get('google_token');
    expect(token).toBeTruthy();
    expect((await request(a).get('/api/me').set(as(token))).body.resident.email).toBe(juan.email);
    expect(store.residents).toHaveLength(1);
  });

  it('TC-28: the state cookie is HttpOnly, SameSite and Secure over HTTPS, and cleared after the callback', async () => {
    const a = gApp('juan@example.com');
    // Behind the host's HTTPS proxy, as in production.
    const start = (await request(a).get('/api/auth/google').set('X-Forwarded-Proto', 'https'))
      .headers['set-cookie'][0];
    expect(start).toMatch(/HttpOnly/i);
    expect(start).toMatch(/SameSite=(Lax|Strict)/i);
    expect(start).toMatch(/Secure/i);
    const after = (await callback(a)).headers['set-cookie']?.find((c) => c.startsWith('g_state='));
    expect(after).toMatch(/g_state=;|Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it('TC-29: a sign-up token works once: replaying it makes no second account', async () => {
    const a = gApp('gina@example.com');
    const signup_token = await signupToken(a);
    const body = { signup_token, full_name: 'Gina Google', mobile_number: '0917 111 2222' };
    expect((await googleRegister(a, body)).status).toBe(201);
    const again = await googleRegister(a, { ...body, mobile_number: '0917 333 4444' });
    expect([again.status, again.body.error?.code]).toEqual([409, 'EMAIL_TAKEN']);
    expect(store.residents).toHaveLength(1);
  });

  it("TC-29: refuses another resident's mobile number", async () => {
    await register();
    const a = gApp('gina@example.com');
    const res = await googleRegister(a, {
      signup_token: await signupToken(a),
      full_name: 'Gina',
      mobile_number: juan.mobile_number,
    });
    expect([res.status, res.body.error?.code]).toEqual([409, 'MOBILE_TAKEN']);
  });

  it('TC-29: refuses an expired sign-up token and a login token used as one', async () => {
    const a = gApp('gina@example.com');
    const monthAgo = Math.floor(Date.now() / 1000) - 30 * 86400;
    const expired = signSignupToken('gina@example.com', 'Gina', SECRET, monthAgo);
    const login = (await register(a)).body.token;
    for (const signup_token of [expired, login]) {
      const res = await googleRegister(a, {
        signup_token,
        full_name: 'Gina',
        mobile_number: '0917 111 2222',
      });
      expect(res.status).toBe(401);
    }
    expect(store.residents).toHaveLength(1);
  });

  it('TC-29: the email always comes from Google, never from the request body', async () => {
    const a = gApp('gina@example.com');
    const res = await googleRegister(a, {
      signup_token: await signupToken(a),
      full_name: 'Gina',
      mobile_number: '0917 111 2222',
      email: 'someone.else@example.com',
    });
    expect(res.status).toBe(201);
    expect(res.body.resident.email).toBe('gina@example.com');
  });
});
