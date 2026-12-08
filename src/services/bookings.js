// Booking rules (U05 to U13). Pure functions: no database, no Express.
import { BOOKING_STATES, BOOKING_TYPES, INITIAL_STATE, SERVICE_TYPES } from '../utils/contract.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const S = BOOKING_STATES;
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Residents can cancel only before In Progress (U13); contract.js TRANSITIONS lists all four
// (agreed with Team 2, 2026-12-02). Once the Manong has arrived the store refuses it too (TC-25):
// "Accepted" and "Confirmed" still cover On the way, but not Arrived.
export const CANCELLABLE = [S.REQUESTED, S.PENDING_CONFIRMATION, S.ACCEPTED, S.CONFIRMED];
export const canCancel = (status) => CANCELLABLE.includes(status);
// A request nobody is booked for ends as Declined (marn, 2026-12-01): on-demand after this many
// minutes, scheduled once its start time passes.
export const REQUEST_EXPIRY_MINUTES = 15;
// A booked job that never started is cancelled this many hours after its time (on-demand: after it
// was requested). Placeholder rule (marn, 2026-12-01): the PDF gives booked jobs no expiry.
export const STALE_JOB_HOURS = 12;
// How far ahead a job can be scheduled. The app offers the same 30 days.
export const MAX_DAYS_AHEAD = 30;
// Chat is for a live job: closed once it is cancelled, declined or completed.
export const CHAT_CLOSED = [S.CANCELLED, S.DECLINED, S.COMPLETED];
// Photos a resident can add to one request (U04).
export const MAX_REQUEST_PHOTOS = 3;

// Returns { value } ready to store, or { fields } naming each bad field.
export function validateBooking(body, now = new Date()) {
  const b = body ?? {};
  const fields = {};
  const category = str(b.category).toLowerCase();
  const problem = str(b.problem);
  const booking_type = b.booking_type;
  const price_offer = b.price_offer ?? null;
  const unit_id = b.unit_id ?? null;
  const symptoms = Array.isArray(b.symptoms) ? b.symptoms.map(str) : b.symptoms == null ? [] : null;
  let scheduled_for = null;

  if (!/^[a-z][a-z -]{1,29}$/.test(category)) fields.category = 'Choose a service.';
  if (typeof b.service_type !== 'string' || !Object.hasOwn(SERVICE_TYPES, b.service_type))
    fields.service_type = `Choose one of: ${Object.keys(SERVICE_TYPES).join(', ')}.`;
  if (!Object.values(BOOKING_TYPES).includes(booking_type)) {
    fields.booking_type = `Choose one of: ${Object.values(BOOKING_TYPES).join(', ')}.`;
  } else if (booking_type === BOOKING_TYPES.SCHEDULED) {
    const t = typeof b.scheduled_for === 'string' ? new Date(b.scheduled_for) : null;
    if (!t || Number.isNaN(t.getTime()) || t <= now)
      fields.scheduled_for = 'Pick a date and time in the future.';
    else if (t - now > MAX_DAYS_AHEAD * 86400000)
      fields.scheduled_for = `Pick a time within the next ${MAX_DAYS_AHEAD} days.`;
    else scheduled_for = t.toISOString();
  } else if (b.scheduled_for != null) {
    fields.scheduled_for = 'On-demand bookings have no scheduled time.';
  }
  // Every booking is at one of the resident's saved units (U02) in an accredited condo.
  if (unit_id === null) fields.unit_id = 'Add your condo unit first.';
  else if (!(typeof unit_id === 'string' && UUID.test(unit_id)))
    fields.unit_id = 'Choose one of your saved units.';
  if (!symptoms || symptoms.length > 10 || symptoms.some((x) => !x || x.length > 40))
    fields.symptoms = 'Pick up to 10 symptoms.';
  if (problem.length > 300) fields.problem = 'Keep the description under 300 characters.';
  if (
    price_offer !== null &&
    !(Number.isInteger(price_offer) && price_offer >= 0 && price_offer <= 1e6)
  )
    fields.price_offer = 'Enter a whole peso amount.';
  const payment_method = b.payment_method ?? null;
  if (payment_method !== null && !['gcash', 'cash'].includes(payment_method))
    fields.payment_method = 'Choose GCash or cash.';
  // U19: "Book this again" names the Manong from before (open item 48). Optional.
  const preferred_aide_id = b.preferred_aide_id ?? null;
  if (
    preferred_aide_id !== null &&
    !(typeof preferred_aide_id === 'string' && UUID.test(preferred_aide_id))
  )
    fields.preferred_aide_id = 'Choose a Manong from your past bookings.';

  if (Object.keys(fields).length) return { fields };
  const status = INITIAL_STATE[booking_type];
  return {
    value: {
      category,
      service_type: b.service_type,
      booking_type,
      status,
      scheduled_for,
      problem,
      price_offer,
      unit_id,
      symptoms,
      payment_method,
      ...(preferred_aide_id && { preferred_aide_id }),
    },
  };
}

// U03, U05, U06: categories with each service type's duration (contract) and base price (DB).
// A category shows only the service types that have a price.
export function buildCatalog(categories, prices) {
  return categories.map((c) => ({
    key: c.key,
    name: c.name,
    description: c.description,
    services: Object.entries(SERVICE_TYPES)
      .map(([type, t]) => {
        const p = prices.find((x) => x.category === c.key && x.service_type === type);
        return (
          p && {
            service_type: type,
            label: t.label,
            min_minutes: t.minMinutes,
            max_minutes: t.maxMinutes,
            base_price: p.base_price,
            price_is_minimum: p.price_is_minimum,
          }
        );
      })
      .filter(Boolean),
  }));
}
