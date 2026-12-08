// MCO4 automation test plan (Group 008): TC-01 to 03, TC-10 and TC-13 to 16.
// The plan targets mobile/services. These are revised to the current rules in src/services.
import { describe, expect, it } from 'vitest';
import { validateLogin, validateRegister } from '../../src/services/auth.js';
import { validateBooking } from '../../src/services/bookings.js';
import { billTotal, checkOffer, validateCharge } from '../../src/services/offers.js';

const resident = {
  full_name: 'Juan Dela Cruz',
  email: 'juan@email.com',
  mobile_number: '09171234567',
  password: 'Password#123',
};

// 10:30 AM Manila time, the day after "now".
const now = new Date('2026-12-02T00:00:00Z');
const slot = '2026-12-03T02:30:00Z';

describe('MCO4 plan: resident authentication', () => {
  it('TC-01: login rejects a mobile number with an invalid prefix', () => {
    const result = validateLogin({ mobile_number: '08123456789', password: resident.password });

    expect(result.fields).toHaveProperty('mobile_number');
  });

  it('TC-02: sign-up rejects a 7-character password and accepts 8', () => {
    // Both have an uppercase letter, a number and a symbol, so only the length differs.
    const tooShort = validateRegister({ ...resident, password: 'Abc#123' });
    const longEnough = validateRegister({ ...resident, password: 'Abc#1234' });

    expect(tooShort.fields).toHaveProperty('password');
    expect(longEnough.value).toBeDefined();
  });

  it('TC-03: valid sign-up details are accepted and normalized', () => {
    expect(validateRegister(resident).value).toEqual({
      full_name: 'Juan Dela Cruz',
      email: 'juan@email.com',
      mobile_number: '+639171234567',
      password: 'Password#123',
    });
  });

  it('TC-10: login rejects an empty email or mobile number', () => {
    const result = validateLogin({ email: '', password: resident.password });

    expect(result.fields).toHaveProperty('email');
  });
});

describe('MCO4 plan: booking, billing and Manong rules', () => {
  const booking = {
    category: 'Plumbing',
    service_type: 'CHECKUP',
    booking_type: 'scheduled',
    scheduled_for: slot,
    symptoms: ['Dripping Water'],
  };

  it('TC-13: a booking without a saved unit is rejected', () => {
    const result = validateBooking(booking, now);

    expect(Object.keys(result.fields)).toEqual(['unit_id']);
  });

  it('TC-14: the bill total adds extra charges to the agreed price', () => {
    const job = { agreed_price: 250, price_offer: 200 };

    expect(billTotal(job)).toBe(250);
    expect(billTotal(job, [{ amount: 180 }])).toBe(430);
  });

  it('TC-15: a negative extra charge is rejected', () => {
    const result = validateCharge({ label: 'Tape', amount: -1 });

    expect(result.fields).toHaveProperty('amount');
  });

  it('TC-16: a Manong already booked at that time cannot take the job', () => {
    const manong = { categories: ['plumbing'], condos: ['c1'] };
    const request = {
      id: 'new',
      category: 'plumbing',
      condo_id: 'c1',
      service_type: 'CHECKUP',
      booking_type: 'scheduled',
      scheduled_for: slot,
    };
    const heldJob = { ...request, id: 'held', status: 'Confirmed' };

    // Free Manong first, so the rejection below can only come from the held job.
    expect(checkOffer(manong, request, { now: now.getTime() })).toBeNull();
    expect(checkOffer(manong, request, { jobs: [heldJob], now: now.getTime() })?.code).toBe(
      'CLASH',
    );
  });
});
