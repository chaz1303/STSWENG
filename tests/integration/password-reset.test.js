// Forgot / reset password (U01) against the in-memory store and a fake mailer: nothing is sent and the
// shared database is never reached.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/server/app.js';
import { signResetToken, signToken, verifyResetToken } from '../../src/services/auth.js';
import { memoryStore } from '../helpers/memoryStore.js';

const SECRET = 'integration-test-secret-integration-1234';
const APP_URL = 'https://app.test';
const juan = {
  email: 'juan@example.com',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: 'Juan Dela Cruz',
};
const NEW_PW = 'Brand#New9';

let store, app, sent, mailer;
const build = (extra = {}) =>
  createApp({ store, secret: () => SECRET, authLimit: 1000, mailer, appUrl: APP_URL, ...extra });
beforeEach(() => {
  store = memoryStore();
  sent = [];
  mailer = { sendPasswordReset: async (m) => void sent.push(m) };
  app = build();
});
const register = (body = juan) => request(app).post('/api/auth/register').send(body);
const login = (body) => request(app).post('/api/auth/login').send(body);
const forgot = (email) => request(app).post('/api/auth/forgot-password').send({ email });
const reset = (token, password = NEW_PW) =>
  request(app).post('/api/auth/reset-password').send({ token, password });
// The reset email is sent after the answer, so wait for it.
const link = async () => {
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
  return sent.at(-1).link;
};
const tokenOf = (l) => l.split('#reset=')[1];
const settle = () => new Promise((r) => setTimeout(r, 40));

describe('POST /api/auth/forgot-password', () => {
  it('emails the account a link that opens the app on the reset screen', async () => {
    await register();
    const res = await forgot(juan.email);
    expect(res.status).toBe(202);
    expect(res.body.ok).toBe(true);
    const l = await link();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: juan.email, name: juan.full_name });
    expect(l.startsWith(`${APP_URL}/#reset=`)).toBe(true);
    const claims = verifyResetToken(tokenOf(l), SECRET);
    expect(claims.sub).toBe((await store.findResidentForLogin({ email: juan.email })).id);
  });

  it('answers an unknown address exactly like a known one, and sends nothing', async () => {
    await register();
    const known = await forgot(juan.email);
    const unknown = await forgot('nobody@example.com');
    await settle();
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(sent).toHaveLength(1);
  });

  it('matches the email without regard to case or spaces', async () => {
    await register();
    await forgot('  JUAN@Example.COM ');
    await link();
    expect(sent[0].to).toBe(juan.email);
  });

  it.each([undefined, '', 'juan.email.com', 'a@b'])('rejects the email %j', async (email) => {
    const res = await forgot(email);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.email).toBe('Enter the email you signed up with.');
    expect(sent).toHaveLength(0);
  });

  it('limits reset emails per address, known or not, and says when to retry', async () => {
    app = build({ resetEmailLimit: 2 });
    await register();
    for (const e of [juan.email, juan.email]) expect((await forgot(e)).status).toBe(202);
    const third = await forgot(juan.email);
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    await forgot('nobody@example.com');
    await forgot('nobody@example.com');
    expect((await forgot('nobody@example.com')).status).toBe(429);
  });

  it('still answers 202 and logs when no email service is set up', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    app = build({ mailer: null });
    await register();
    expect((await forgot(juan.email)).status).toBe(202);
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect(sent).toHaveLength(0);
    err.mockRestore();
  });

  it('still answers 202 and logs when the email provider fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    app = build({ mailer: { sendPasswordReset: async () => Promise.reject(new Error('down')) } });
    await register();
    expect((await forgot(juan.email)).status).toBe(202);
    await vi.waitFor(() =>
      expect(err).toHaveBeenCalledWith('password reset email failed:', 'down'),
    );
    err.mockRestore();
  });
});

describe('POST /api/auth/reset-password', () => {
  const issue = async () => {
    await register();
    await forgot(juan.email);
    return tokenOf(await link());
  };

  it('sets the new password: it logs in, the old one no longer does', async () => {
    const token = await issue();
    const res = await reset(token);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect((await login({ email: juan.email, password: NEW_PW })).status).toBe(200);
    expect((await login({ email: juan.email, password: juan.password })).status).toBe(401);
    expect((await login({ mobile_number: juan.mobile_number, password: NEW_PW })).status).toBe(200);
  });

  it('never stores or returns the password in the clear', async () => {
    const res = await reset(await issue());
    expect(JSON.stringify(res.body)).not.toContain(NEW_PW);
    const stored = (await store.findResidentForLogin({ email: juan.email })).password_hash;
    expect(stored).not.toContain(NEW_PW);
    expect(stored.startsWith('scrypt$')).toBe(true);
  });

  it('works once: the same link is refused the second time', async () => {
    const token = await issue();
    expect((await reset(token)).status).toBe(200);
    const again = await reset(token, 'Another#456');
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('RESET_LINK_INVALID');
    expect((await login({ email: juan.email, password: NEW_PW })).status).toBe(200);
  });

  it('lets only one of two simultaneous uses of a link through', async () => {
    const token = await issue();
    const [a, b] = await Promise.all([reset(token, 'First#Pass1'), reset(token, 'Second#Pass2')]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
  });

  it('kills an older link once a newer one is used', async () => {
    await register();
    await forgot(juan.email);
    const first = tokenOf(await link());
    sent.length = 0;
    await forgot(juan.email);
    const second = tokenOf(await link());
    expect((await reset(second)).status).toBe(200);
    expect((await reset(first, 'Third#Pass3')).body.error.code).toBe('RESET_LINK_INVALID');
  });

  it('refuses a weak password and keeps the link usable', async () => {
    const token = await issue();
    const weak = await reset(token, 'password');
    expect(weak.status).toBe(400);
    expect(weak.body.error.fields.password).toMatch(/at least 8/);
    expect((await login({ email: juan.email, password: juan.password })).status).toBe(200);
    expect((await reset(token)).status).toBe(200);
  });

  it('refuses a missing, garbled or expired link without saying which', async () => {
    await register();
    const id = (await store.findResidentForLogin({ email: juan.email })).id;
    const hash = (await store.findResidentForLogin({ email: juan.email })).password_hash;
    const stale = signResetToken(id, hash, SECRET, Math.floor(Date.now() / 1000) - 3600);
    for (const token of ['garbage', 'a.b.c', stale]) {
      const res = await reset(token);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('RESET_LINK_INVALID');
    }
    expect((await reset(undefined)).status).toBe(400);
  });

  it('refuses a link for an account that no longer exists', async () => {
    const token = signResetToken('00000000-0000-4000-8000-000000000000', 'x', SECRET);
    expect((await reset(token)).body.error.code).toBe('RESET_LINK_INVALID');
  });

  it('does not accept a login token as a reset link', async () => {
    const { body } = await register();
    expect((await reset(body.token)).body.error.code).toBe('RESET_LINK_INVALID');
    expect((await reset(signToken(body.resident.id, SECRET))).status).toBe(400);
  });

  it('does not let the reset link act as a login', async () => {
    const token = await issue();
    const me = await request(app)
      .get('/api/me')
      .set({ Authorization: `Bearer ${token}` });
    expect(me.status).toBe(401);
  });

  it('lifts a lockout, since the resident has just proved they own the email', async () => {
    const token = await issue();
    for (let i = 0; i < 5; i++) await login({ email: juan.email, password: 'Wrong#pass1' });
    expect((await login({ email: juan.email, password: juan.password })).status).toBe(429);
    expect((await reset(token)).status).toBe(200);
    expect((await login({ email: juan.email, password: NEW_PW })).status).toBe(200);
  });

  it('works for a resident who signed up with Google and has no password of their own', async () => {
    const created = await store.createResident({
      email: 'gina@example.com',
      mobile_number: '+639181112222',
      full_name: 'Gina',
      password_hash: 'scrypt$never$shown',
      is_verified_email: true,
      is_verified_number: true,
    });
    const token = signResetToken(created.id, 'scrypt$never$shown', SECRET);
    expect((await reset(token)).status).toBe(200);
    expect((await login({ email: 'gina@example.com', password: NEW_PW })).status).toBe(200);
  });
});
