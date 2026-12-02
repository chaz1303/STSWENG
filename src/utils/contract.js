// Shared contract with Team 2 (aide side), copied from docs/userStories.pdf p.2.
// The CI contract check compares this file against Team 2's definitions.
// Stored names/casing are not agreed yet; change them here only after Team 2 agrees.

export const SERVICE_TYPES = Object.freeze({
  CHECKUP: { label: 'Checkup / Quick Repair', minMinutes: 15, maxMinutes: 15 },
  STANDARD: { label: 'Standard Service', minMinutes: 30, maxMinutes: 60 },
  MAJOR: { label: 'Major Repair', minMinutes: 60, maxMinutes: null }, // "1+ hours": no upper bound
});

export const BOOKING_TYPES = Object.freeze({ ON_DEMAND: 'on-demand', SCHEDULED: 'scheduled' });

export const BOOKING_STATES = Object.freeze({
  REQUESTED: 'Requested',
  PENDING_CONFIRMATION: 'Pending Confirmation',
  ACCEPTED: 'Accepted',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'In Progress',
  BILLING: 'Billing',
  COMPLETED: 'Completed',
  DECLINED: 'Declined',
  CANCELLED: 'Cancelled',
});

const S = BOOKING_STATES;

// The PDF's state machine plus what both teams agreed (marn, 2026-12-02, open items 42 and 38):
//  - U13: the resident may cancel any time before the job starts, so Accepted -> Cancelled and
//    Pending Confirmation -> Cancelled too.
//  - A booked Manong backing out returns the booking to Requested / Pending Confirmation, and the
//    resident chooses to keep looking or cancel.
// Billing (agreed by both PMs, 2026-11-30): after the job the Manong logs extra charges, then finishes.
export const TRANSITIONS = Object.freeze({
  [BOOKING_TYPES.ON_DEMAND]: {
    [S.REQUESTED]: [S.ACCEPTED, S.DECLINED, S.CANCELLED],
    [S.ACCEPTED]: [S.IN_PROGRESS, S.CANCELLED, S.REQUESTED],
    [S.IN_PROGRESS]: [S.BILLING],
    [S.BILLING]: [S.COMPLETED],
  },
  [BOOKING_TYPES.SCHEDULED]: {
    [S.PENDING_CONFIRMATION]: [S.CONFIRMED, S.DECLINED, S.CANCELLED],
    [S.CONFIRMED]: [S.IN_PROGRESS, S.CANCELLED, S.PENDING_CONFIRMATION],
    [S.IN_PROGRESS]: [S.BILLING],
    [S.BILLING]: [S.COMPLETED],
  },
});

export const INITIAL_STATE = Object.freeze({
  [BOOKING_TYPES.ON_DEMAND]: S.REQUESTED,
  [BOOKING_TYPES.SCHEDULED]: S.PENDING_CONFIRMATION,
});

export function canTransition(bookingType, from, to) {
  return TRANSITIONS[bookingType]?.[from]?.includes(to) ?? false;
}
