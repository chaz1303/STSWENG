// MCO4 automation test plan (Group 008): TC-11 and TC-12, the shared booking contract.
import { describe, expect, it } from 'vitest';
import { BOOKING_STATES, BOOKING_TYPES, canTransition } from '../../src/utils/contract.js';

const { ON_DEMAND, SCHEDULED } = BOOKING_TYPES;
const S = BOOKING_STATES;

describe('MCO4 plan: shared booking contract', () => {
  it('TC-11: a booking cannot be cancelled once the job is In Progress', () => {
    expect(canTransition(ON_DEMAND, S.IN_PROGRESS, S.CANCELLED)).toBe(false);
    expect(canTransition(SCHEDULED, S.IN_PROGRESS, S.CANCELLED)).toBe(false);
  });

  it('TC-12: an on-demand booking can move from Requested to Accepted', () => {
    expect(canTransition(ON_DEMAND, S.REQUESTED, S.ACCEPTED)).toBe(true);
  });
});
