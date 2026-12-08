// MCO4 test plan, continued: TC-45 to TC-49, boundaries of the job rules in src/services/offers.js.
import { describe, expect, it } from 'vitest';
import {
  checkOffer,
  clashes,
  imageType,
  validateAvailability,
  validateCharge,
  validateReview,
} from '../../src/services/offers.js';

describe('TC-45: validateCharge boundaries', () => {
  it('TC-45: takes a one-peso charge and keeps only the label and amount', () => {
    expect(
      validateCharge({ label: 'Tape', amount: 1, status: 'void', aide_id: 'x' }).value,
    ).toEqual({ label: 'Tape', amount: 1 });
  });

  it('TC-45: refuses an amount that is not a whole, finite peso amount', () => {
    for (const amount of [12.5, '35', NaN, Infinity, 1e9, null])
      expect(validateCharge({ label: 'Tape', amount }).fields, String(amount)).toHaveProperty(
        'amount',
      );
  });

  it('TC-45: refuses a blank or very long label', () => {
    for (const label of ['   ', 'x'.repeat(1000), 7])
      expect(
        validateCharge({ label, amount: 35 }).fields,
        String(label).slice(0, 10),
      ).toHaveProperty('label');
  });
});

describe('TC-46: validateReview boundaries', () => {
  it('TC-46: takes ratings of 1 and 5', () => {
    expect(validateReview({ rating: 1 }).value.rating).toBe(1);
    expect(validateReview({ rating: 5 }).value.rating).toBe(5);
  });

  it('TC-46: refuses 0, 6, a fraction, a string and a missing rating', () => {
    for (const rating of [0, 6, 4.5, '5', undefined])
      expect(validateReview({ rating }).fields, String(rating)).toHaveProperty('rating');
  });

  it('TC-46: limits the compliments and the written review', () => {
    expect(validateReview({ rating: 5, praise: Array(50).fill('On time') }).fields).toHaveProperty(
      'praise',
    );
    expect(validateReview({ rating: 5, praise: ['x'.repeat(1000)] }).fields).toHaveProperty(
      'praise',
    );
    expect(validateReview({ rating: 5, review: 'x'.repeat(5000) }).fields).toHaveProperty('review');
  });
});

describe('TC-47: validateAvailability', () => {
  const hours = { on_demand: true, days: [1, 2, 3], from: '08:00', to: '17:00' };

  it('TC-47: needs the start before the end', () => {
    for (const [from, to] of [
      ['17:00', '08:00'],
      ['09:00', '09:00'],
    ])
      expect(validateAvailability({ ...hours, from, to }).fields, `${from}-${to}`).toBeDefined();
  });

  it('TC-47: refuses times that are not HH:MM on a 24-hour clock', () => {
    // Bad hours are reported under fields.hours.
    for (const t of ['25:00', '8:00', '12:60', 'noon', ''])
      expect(validateAvailability({ ...hours, from: t }).fields, t).toBeDefined();
  });

  it('TC-47: refuses days outside 0 to 6, and days that are not a list', () => {
    for (const days of [[-1], ['mon'], '1', [1.5]])
      expect(validateAvailability({ ...hours, days }).fields, JSON.stringify(days)).toHaveProperty(
        'days',
      );
  });

  it('TC-47: never keeps a day twice', () => {
    const v = validateAvailability({ ...hours, days: [1, 1, 2] });
    if (v.value) expect(v.value.days).toEqual([...new Set(v.value.days)]);
    else expect(v.fields).toHaveProperty('days');
  });
});

describe('TC-48: clash boundaries', () => {
  const aide = { categories: ['plumbing'], condos: ['c1'] };
  const now = Date.parse('2026-12-07T08:00:00Z');
  const at = (min) => new Date(now + min * 60000).toISOString();
  // On-demand STANDARD from now: up to 60 minutes.
  const req = {
    id: 'b1',
    category: 'plumbing',
    condo_id: 'c1',
    service_type: 'STANDARD',
    booking_type: 'on-demand',
  };
  // Scheduled CHECKUP: 15 minutes.
  const held = {
    id: 'b0',
    booking_type: 'scheduled',
    service_type: 'CHECKUP',
    status: 'Confirmed',
  };

  it('TC-48: a held job starting exactly when this one ends does not clash; a minute earlier does', () => {
    expect(clashes(req, { ...held, scheduled_for: at(60) }, now)).toBe(false);
    expect(clashes(req, { ...held, scheduled_for: at(59) }, now)).toBe(true);
  });

  it('TC-48: a held job that ended exactly now does not clash; one still running does', () => {
    expect(clashes(req, { ...held, scheduled_for: at(-15) }, now)).toBe(false);
    expect(clashes(req, { ...held, scheduled_for: at(-14) }, now)).toBe(true);
  });

  it('TC-48: cancelled and declined jobs do not block his time', () => {
    for (const status of ['Cancelled', 'Declined'])
      expect(
        checkOffer(aide, req, { jobs: [{ ...held, scheduled_for: at(30), status }], now }),
        status,
      ).toBeNull();
  });
});

describe('TC-49: imageType refuses other formats', () => {
  const pad = (head) => Buffer.concat([Buffer.from(head), Buffer.alloc(16)]);

  it('TC-49: refuses GIF, WAV, an empty buffer and a truncated PNG signature', () => {
    expect(imageType(pad('GIF89a'))).toBeNull();
    expect(imageType(Buffer.from('RIFF    WAVEfmt '))).toBeNull();
    expect(imageType(Buffer.alloc(0))).toBeNull();
    expect(imageType(pad([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });
});
