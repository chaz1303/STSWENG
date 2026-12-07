import { describe, expect, it } from 'vitest';
import {
  RESET_TTL,
  TOKEN_TTL,
  hashPassword,
  normalizeMobile,
  passwordStamp,
  signResetToken,
  signSignupToken,
  signToken,
  validateForgot,
  validateLogin,
  validateRegister,
  validateReset,
  verifyPassword,
  verifyResetToken,
  verifyToken,
} from '../../src/services/auth.js';

const SECRET = 'unit-test-secret-unit-test-secret-1234';
const good = {
  email: ' Juan@Example.com ',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: ' Juan Dela Cruz ',
};

describe('passwords', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('Secret#123');
    expect(hash).not.toContain('Secret#123');
    expect(await verifyPassword('Secret#123', hash)).toBe(true);
    expect(await verifyPassword('Secret#124', hash)).toBe(false);
  });
  it('salts each hash', async () =>
    expect(await hashPassword('Secret#123')).not.toBe(await hashPassword('Secret#123')));
  it('rejects a stored value it does not understand', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
    expect(await verifyPassword('x', undefined)).toBe(false);
  });
});

describe('tokens', () => {
  const now = 1_800_000_000;
  it('round-trips the resident id and expires after 7 days', () => {
    const t = signToken('resident-1', SECRET, now);
    expect(verifyToken(t, SECRET, now + 60)).toMatchObject({
      sub: 'resident-1',
      role: 'resident',
      purpose: 'access',
    });
    expect(verifyToken(t, SECRET, now + TOKEN_TTL)).toBeNull();
  });
  it('rejects a changed payload, another secret and junk', () => {
    const [h, , s] = signToken('resident-1', SECRET, now).split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 'resident-2', purpose: 'access', exp: now + 999 }),
    ).toString('base64url');
    expect(verifyToken(`${h}.${forged}.${s}`, SECRET, now)).toBeNull();
    expect(
      verifyToken(signToken('resident-1', 'another-secret-another-secret-12345', now), SECRET, now),
    ).toBeNull();
    for (const junk of ['', 'a.b', 'a.b.c.d', undefined])
      expect(verifyToken(junk, SECRET, now)).toBeNull();
  });
  it('rejects an unsigned ("alg: none") token', () => {
    const head = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const body = Buffer.from(
      JSON.stringify({ sub: 'x', purpose: 'access', exp: now + 999 }),
    ).toString('base64url');
    expect(verifyToken(`${head}.${body}.`, SECRET, now)).toBeNull();
  });
});

describe('normalizeMobile', () => {
  it('stores every PH format the same way', () => {
    for (const n of [
      '09171234567',
      '9171234567',
      '+639171234567',
      '639171234567',
      '0917 123 4567',
      '(0917) 123-4567',
    ])
      expect(normalizeMobile(n)).toBe('+639171234567');
  });
  it('rejects anything else', () => {
    for (const n of ['', '12345', '08171234567', '+14155550123', '0917123456', null, undefined])
      expect(normalizeMobile(n)).toBeNull();
  });
});

describe('validateRegister', () => {
  it('trims, lowercases and normalizes', () => {
    expect(validateRegister(good).value).toEqual({
      email: 'juan@example.com',
      mobile_number: '+639171234567',
      password: 'Secret#123',
      full_name: 'Juan Dela Cruz',
    });
  });
  it('names every bad field', () => {
    expect(Object.keys(validateRegister({}).fields).sort()).toEqual([
      'email',
      'full_name',
      'mobile_number',
      'password',
    ]);
    expect(validateRegister(null).fields).toBeDefined();
  });
  it('applies the PRD password rule', () => {
    for (const password of ['Sh#1', 'nouppercase#1', 'NoNumber#x', 'NoSpecial123', 12345678])
      expect(validateRegister({ ...good, password }).fields).toHaveProperty('password');
  });
});

describe('validateLogin', () => {
  it('accepts a mobile number or an email', () => {
    expect(validateLogin({ mobile_number: '9171234567', password: 'x' }).value).toEqual({
      mobile_number: '+639171234567',
      password: 'x',
    });
    expect(validateLogin({ email: 'Juan@Example.com', password: 'x' }).value).toEqual({
      email: 'juan@example.com',
      password: 'x',
    });
  });
  it('rejects a bad number, a missing identifier and a missing password', () => {
    expect(validateLogin({ mobile_number: '123', password: 'x' }).fields).toHaveProperty(
      'mobile_number',
    );
    expect(validateLogin({ password: 'x' }).fields).toHaveProperty('email');
    expect(validateLogin({ email: 'juan@example.com' }).fields).toHaveProperty('password');
    expect(validateLogin(undefined).fields).toBeDefined();
  });
});

describe('password reset token', () => {
  const NOW = 1_800_000_000;
  const stored = 'scrypt$salt$hash';

  it('verifies for the resident it was issued to, with the password stamp', () => {
    const t = signResetToken('res-1', stored, SECRET, NOW);
    expect(verifyResetToken(t, SECRET, NOW + 60)).toMatchObject({
      sub: 'res-1',
      purpose: 'password_reset',
      pw: passwordStamp(stored),
    });
  });

  it('lasts 30 minutes and no longer', () => {
    const t = signResetToken('res-1', stored, SECRET, NOW);
    expect(RESET_TTL).toBe(30 * 60);
    expect(verifyResetToken(t, SECRET, NOW + RESET_TTL - 1)).not.toBeNull();
    expect(verifyResetToken(t, SECRET, NOW + RESET_TTL + 1)).toBeNull();
  });

  it('is refused under another secret or when tampered with', () => {
    const t = signResetToken('res-1', stored, SECRET, NOW);
    expect(verifyResetToken(t, 'another-secret-another-secret-12345', NOW)).toBeNull();
    const [h, , sig] = t.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 'res-2', purpose: 'password_reset', pw: 'x', exp: NOW + 999 }),
    ).toString('base64url');
    expect(verifyResetToken(`${h}.${forged}.${sig}`, SECRET, NOW)).toBeNull();
    expect(verifyResetToken('not-a-token', SECRET, NOW)).toBeNull();
    expect(verifyResetToken(undefined, SECRET, NOW)).toBeNull();
  });

  it('never works as a login token, and a login or Google token never works as a reset', () => {
    const reset = signResetToken('res-1', stored, SECRET, NOW);
    expect(verifyToken(reset, SECRET, NOW)).toBeNull();
    expect(verifyResetToken(signToken('res-1', SECRET, NOW), SECRET, NOW)).toBeNull();
    expect(verifyResetToken(signSignupToken('a@b.co', 'A', SECRET, NOW), SECRET, NOW)).toBeNull();
  });

  it('carries a stamp that changes with the stored password', () => {
    expect(passwordStamp(stored)).toBe(passwordStamp(stored));
    expect(passwordStamp(stored)).not.toBe(passwordStamp('scrypt$salt$other'));
    expect(passwordStamp(stored)).not.toContain(stored);
  });
});

describe('validateForgot', () => {
  it('trims and lowercases the email', () => {
    expect(validateForgot({ email: '  Juan@Example.COM ' })).toEqual({
      value: { email: 'juan@example.com' },
    });
  });

  it.each([
    undefined,
    null,
    {},
    { email: '' },
    { email: 'juan.email.com' },
    { email: 'a@b' },
    { email: 42 },
  ])('rejects %j', (body) => {
    expect(validateForgot(body).fields.email).toBe('Enter the email you signed up with.');
  });

  it('rejects an email over 254 characters', () => {
    expect(validateForgot({ email: `${'a'.repeat(250)}@x.co` }).fields).toBeDefined();
  });
});

describe('validateReset', () => {
  it('accepts a token and a strong password', () => {
    expect(validateReset({ token: ' abc ', password: 'Secret#123' })).toEqual({
      value: { token: 'abc', password: 'Secret#123' },
    });
  });

  it.each([
    ['too short', 'Ab#1'],
    ['no uppercase', 'secret#123'],
    ['no number', 'Secret#abc'],
    ['no special character', 'Secret1234'],
    ['over 200 characters', `Aa#1${'x'.repeat(200)}`],
  ])('rejects a password with %s', (_why, password) => {
    expect(validateReset({ token: 'abc', password }).fields.password).toMatch(/at least 8/);
  });

  it('rejects a missing, blank or oversized token', () => {
    for (const token of [undefined, '', '   ', 'x'.repeat(2001)])
      expect(validateReset({ token, password: 'Secret#123' }).fields.token).toBeDefined();
  });

  it('names both fields when both are bad, and copes with no body', () => {
    expect(Object.keys(validateReset({}).fields).sort()).toEqual(['password', 'token']);
    expect(validateReset(undefined).fields).toBeDefined();
  });
});
