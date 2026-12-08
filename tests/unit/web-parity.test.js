// MCO4 test plan, continued: TC-42, TC-43 and TC-50, the resident PWA's pure helpers
// (src/web/js/model.js), checked against the server's rules.
import { describe, expect, it } from 'vitest';
import { isLive, mobile, stage, strongPassword, updates } from '../../src/web/js/model.js';
import { normalizeMobile, validateRegister } from '../../src/services/auth.js';
import { BOOKING_STATES } from '../../src/utils/contract.js';

const resident = {
  email: 'juan@example.com',
  mobile_number: '0917 123 4567',
  password: 'Secret#123',
  full_name: 'Juan Dela Cruz',
};

describe('TC-42: the app and the server agree on passwords', () => {
  it('TC-42: strongPassword gives the same verdict as sign-up for every password', () => {
    for (const password of [
      'Abc#123',
      'Abc#1234',
      'Secret#123',
      'secret#123',
      'SECRET#123',
      'Secret#abc',
      'Secret1234',
      'Secret 123',
      'Pässwört#1',
      'Secret1€',
      `Aa#1${'x'.repeat(196)}`,
      `Aa#1${'x'.repeat(197)}`,
    ]) {
      const server = !validateRegister({ ...resident, password }).fields?.password;
      expect(strongPassword(password), password.slice(0, 20)).toBe(server);
    }
  });
});

describe('TC-43: the app and the server agree on mobile numbers', () => {
  it('TC-43: mobile() normalises or refuses exactly like normalizeMobile', () => {
    for (const n of [
      '09171234567',
      '9171234567',
      '+639171234567',
      '639171234567',
      '0917 123 4567',
      '(0917) 123-4567',
      '08171234567',
      '+14155550123',
      '0917123456',
      '091712345678',
      '12345',
      '',
    ])
      expect(mobile(n), n).toBe(normalizeMobile(n));
  });
});

describe('TC-50: what the ticket says for every state', () => {
  it('TC-50: stage() gives every booking state a label and a step', () => {
    for (const status of Object.values(BOOKING_STATES)) {
      const s = stage({ status });
      expect(s.label, status).toMatch(/\S/);
      expect(s.step, status).toBeGreaterThanOrEqual(-1);
      expect(s.step, status).toBeLessThanOrEqual(4);
    }
  });

  it('TC-50: a scheduled job reads the same as on-demand once a Manong is booked', () => {
    expect(stage({ status: 'Confirmed' }).step).toBe(stage({ status: 'Accepted' }).step);
    expect(stage({ status: 'Confirmed', aide_status: 'arrived' }).step).toBe(
      stage({ status: 'Accepted', aide_status: 'arrived' }).step,
    );
  });

  it('TC-50: the stage only moves forward through the job', () => {
    const steps = [
      { status: 'Requested' },
      { status: 'Accepted' },
      { status: 'Accepted', aide_status: 'on_the_way' },
      { status: 'Accepted', aide_status: 'arrived' },
      { status: 'In Progress' },
      { status: 'Billing' },
      { status: 'Completed' },
      { status: 'Completed', payment_status: 'paid' },
    ].map((b) => stage(b).step);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it('TC-50: the resident hears when the job is done, and nothing when nothing changed', () => {
    const job = { id: 1, status: 'Billing', aide_id: 7 };
    expect(updates(job, job, 'Juan')).toEqual([]);
    expect(updates(job, { ...job, status: 'Completed' }, 'Juan').length).toBeGreaterThan(0);
  });

  it('TC-50: a job skipped on another device is no longer live', () => {
    const NOW = Date.parse('2026-12-07T10:00:00');
    const done = {
      id: 1,
      status: 'Completed',
      aide_id: 7,
      updated_at: new Date(NOW - 3600e3).toISOString(),
    };
    expect(isLive({ ...done, rating_skipped_at: new Date(NOW).toISOString() }, NOW)).toBe(false);
  });
});
