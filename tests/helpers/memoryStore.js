// In-memory stand-in for src/server/store.js, so API tests never touch the shared database
// (CI plan §3.3). It keeps the same rules the SQL enforces: unique email and mobile, one default unit,
// units and bookings scoped to their resident, units only in an accredited condo, archived (not deleted)
// units, and a status change that only happens from an allowed state.
import { randomUUID } from 'node:crypto';
import { formatUnitAddress } from '../../src/services/units.js';

const OPEN = ['Requested', 'Pending Confirmation'];
const ASSIGNED = ['Accepted', 'Confirmed'];
const p = (category, service_type, base_price, price_is_minimum = false) => ({
  category,
  service_type,
  base_price,
  price_is_minimum,
});

export function memoryStore() {
  const residents = [];
  const bookings = [];
  const units = [];
  // A small slice of migration 003's seed, plus an inactive category.
  const categories = [
    { key: 'plumbing', name: 'Plumbing', description: 'Leaks', is_active: true },
    { key: 'cleaning', name: 'Cleaning', description: 'Unit cleaning', is_active: true },
    { key: 'retired', name: 'Retired', description: '', is_active: false },
  ];
  const prices = [
    p('plumbing', 'CHECKUP', 250),
    p('plumbing', 'STANDARD', 450),
    p('plumbing', 'MAJOR', 800, true),
    p('cleaning', 'STANDARD', 1200),
    p('retired', 'CHECKUP', 100),
  ];
  // db/schema.sql's one accredited condo, plus one that isn't accredited.
  const condos = [
    {
      id: randomUUID(),
      name: 'Avida Towers Prime Taft',
      street: 'Taft Ave',
      city: 'Pasay City',
      is_accredited: true,
    },
    { id: randomUUID(), name: 'Not Yet Tower', street: '', city: '', is_accredited: false },
  ];
  // Two of the Manongs from db/schema.sql, both accredited at the condo.
  const manong = (first_name, last_name, categories) => ({
    id: randomUUID(),
    key: first_name.toLowerCase(),
    first_name,
    last_name,
    full_name: `${first_name} ${last_name}`,
    categories,
    condos: [condos[0].id],
    is_active: true,
  });
  const aides = [manong('Hal', 'Jordan', ['plumbing']), manong('Arthur', 'Curry', ['plumbing'])];
  const aideById = (id) => aides.find((a) => a.id === id) ?? null;
  const offers = [];
  const charges = [];
  const messages = [];
  const attachments = [];
  const without = (key) => (row) =>
    Object.fromEntries(Object.entries(row).filter(([k]) => k !== key));
  const pub = without('password_hash');
  const own = without('resident_id');
  const now = () => new Date().toISOString();
  // Residents and totals see only approved charges, like the SQL.
  const billed = (id) => charges.filter((c) => c.booking_id === id && c.status === 'approved');
  const mine = (resident_id) =>
    units.filter((u) => u.resident_id === resident_id && !u.is_archived);
  const unitOut = (u) => {
    const c = condos.find((x) => x.id === u.condo_building_id);
    const hidden = ['resident_id', 'condo_building_id', 'is_archived'];
    const rest = Object.fromEntries(Object.entries(u).filter(([k]) => !hidden.includes(k)));
    return { ...rest, building: c.name, street: c.street, city: c.city };
  };
  const taken = (r, id) => {
    for (const k of ['email', 'mobile_number'])
      if (r[k] !== undefined && residents.some((x) => x.id !== id && x[k] === r[k]))
        throw Object.assign(new Error('duplicate'), { taken: k });
  };
  return {
    residents,
    bookings,
    units,
    categories,
    condos,
    aides,
    offers,
    charges,
    async ping() {},
    async createResident(r) {
      taken(r);
      const row = { id: randomUUID(), is_verified_email: false, is_verified_number: false, ...r };
      residents.push(row);
      return pub(row);
    },
    async findResidentForLogin({ email, mobile_number }) {
      return (
        residents.find((r) =>
          email ? r.email.toLowerCase() === email.toLowerCase() : r.mobile_number === mobile_number,
        ) ?? null
      );
    },
    async findResident(id) {
      const r = residents.find((x) => x.id === id);
      return r ? pub(r) : null;
    },
    async findResidentAuth(id) {
      const r = residents.find((x) => x.id === id);
      return r ? { ...r } : null; // a copy, like a row read from the database
    },
    async updatePassword(id, passwordHash, oldHash) {
      const r = residents.find((x) => x.id === id);
      if (!r || r.password_hash !== oldHash) return null;
      r.password_hash = passwordHash;
      return { id };
    },
    async updateResident(id, fields) {
      const r = residents.find((x) => x.id === id);
      if (!r) return null;
      taken(fields, id);
      Object.assign(r, fields);
      return pub(r);
    },

    async findCondo(name) {
      const c = condos.find((x) => x.is_accredited && x.name.toLowerCase() === name.toLowerCase());
      return c ? { id: c.id, name: c.name } : null;
    },
    async listCondos() {
      return condos.filter((c) => c.is_accredited).map((c) => c.name);
    },
    async listUnits(resident_id) {
      return mine(resident_id)
        .sort((a, b) => b.is_default - a.is_default)
        .map(unitOut);
    },
    async findUnit(resident_id, id) {
      const u = mine(resident_id).find((x) => x.id === id);
      return u ? unitOut(u) : null;
    },
    async createUnit(resident_id, u, max) {
      const list = mine(resident_id);
      if (list.length >= max) return null;
      const is_default = !list.length || u.is_default === true;
      if (is_default) list.forEach((x) => (x.is_default = false));
      const row = {
        id: randomUUID(),
        resident_id,
        ...Object.fromEntries(
          ['condo_building_id', 'tower', 'floor', 'unit_number', 'notes'].map((k) => [
            k,
            u[k] ?? '',
          ]),
        ),
        is_default,
        is_archived: false,
        created_at: now(),
        updated_at: now(),
      };
      units.push(row);
      return unitOut(row);
    },
    async updateUnit(resident_id, id, u) {
      const row = mine(resident_id).find((x) => x.id === id);
      if (!row) return null;
      if (u.is_default === true) mine(resident_id).forEach((x) => (x.is_default = false));
      Object.assign(row, without('building')(u), { updated_at: now() });
      return unitOut(row);
    },
    async deleteUnit(resident_id, id) {
      const u = mine(resident_id).find((x) => x.id === id);
      if (!u) return false;
      Object.assign(u, { is_archived: true, is_default: false });
      return true;
    },

    async listCatalog() {
      return {
        categories: categories.filter((c) => c.is_active).map(without('is_active')),
        prices,
      };
    },
    async findPrice(category, service_type) {
      const active = categories.some((c) => c.key === category && c.is_active);
      const hit = prices.find((x) => x.category === category && x.service_type === service_type);
      return active && hit ? { base_price: hit.base_price, service_category_id: category } : null;
    },

    async createBooking(resident_id, b) {
      const row = {
        id: randomUUID(),
        resident_id,
        aide_id: null,
        agreed_price: null,
        aide_status: null,
        eta_minutes: null,
        reviewed_at: null,
        payment_status: null,
        report: null,
        preferred_aide_id: null,
        rating_skipped_at: null,
        ...b,
        address: formatUnitAddress(unitOut(units.find((u) => u.id === b.unit_id))),
        condo_id: units.find((u) => u.id === b.unit_id).condo_building_id,
        condo_name: unitOut(units.find((u) => u.id === b.unit_id)).building,
        created_at: now(),
        updated_at: now(),
      };
      bookings.unshift(row);
      return own(row);
    },
    async listBookings(resident_id) {
      return bookings
        .filter((b) => b.resident_id === resident_id)
        .map((b) => ({
          ...own(b),
          aide: aideById(b.aide_id),
          charges_total: billed(b.id).reduce((a, c) => a + c.amount, 0),
          open_offers: offers.filter((o) => o.booking_id === b.id && o.status === 'open').length,
          aide_messages: messages.filter(
            (m) => m.booking_id === b.id && m.aide_id === b.aide_id && m.sender === 'aide',
          ).length,
        }));
    },
    async bookingDetail(resident_id, id) {
      const b = bookings.find((x) => x.id === id && x.resident_id === resident_id);
      if (!b) return null;
      return {
        booking: own(b),
        aide: aideById(b.aide_id),
        offers: offers
          .filter((o) => o.booking_id === id)
          .map((o) => ({ ...o, aide: aideById(o.aide_id) })),
        charges: billed(id),
        messages: messages.filter((m) => m.booking_id === id && m.aide_id === b.aide_id),
        attachments: attachments.filter((a) => a.booking_id === id),
        gate_pass: null,
      };
    },
    async acceptOffer(resident_id, bookingId, offerId) {
      const b = bookings.find((x) => x.id === bookingId && x.resident_id === resident_id);
      const o = b && offers.find((x) => x.id === offerId && x.booking_id === bookingId);
      if (!o) return { error: 'NOT_FOUND' };
      if (b.aide_id || !OPEN.includes(b.status) || o.status !== 'open') return { error: 'CLOSED' };
      offers
        .filter((x) => x.booking_id === bookingId && x.status === 'open')
        .forEach((x) => (x.status = x.id === offerId ? 'accepted' : 'expired'));
      Object.assign(b, {
        aide_id: o.aide_id,
        agreed_price: o.price,
        status: b.booking_type === 'scheduled' ? 'Confirmed' : 'Accepted',
      });
      return { booking: own(b) };
    },
    async declineOffer(resident_id, bookingId, offerId) {
      const b = bookings.find((x) => x.id === bookingId && x.resident_id === resident_id);
      const o = b && offers.find((x) => x.id === offerId && x.booking_id === bookingId);
      if (!o || o.status !== 'open') return false;
      o.status = 'declined';
      return true;
    },
    async addMessage({ body = null, attachment_url = null, ...m }) {
      const type = attachment_url ? 'IMAGE' : 'TEXT';
      const row = { id: randomUUID(), ...m, body, type, attachment_url, created_at: now() };
      messages.push(row);
      return row;
    },
    async saveReview(resident_id, id, r) {
      const b = bookings.find((x) => x.id === id && x.resident_id === resident_id);
      if (!b || b.status !== 'Completed' || b.reviewed_at) return null;
      Object.assign(b, r, {
        payment_method: r.payment_method ?? b.payment_method,
        reviewed_at: now(),
      });
      return own(b);
    },
    async skipRating(resident_id, id) {
      const b = bookings.find((x) => x.id === id && x.resident_id === resident_id);
      if (!b || b.status !== 'Completed' || b.reviewed_at) return null;
      b.rating_skipped_at = now();
      return own(b);
    },
    async findBooking(resident_id, id) {
      const b = bookings.find((x) => x.id === id && x.resident_id === resident_id);
      return b ? own(b) : null;
    },
    async setBookingStatus(resident_id, id, from, to, cancelReason = null) {
      const b = bookings.find(
        (x) => x.id === id && x.resident_id === resident_id && from.includes(x.status),
      );
      if (!b || (to === 'Cancelled' && b.aide_status === 'arrived')) return null;
      b.status = to;
      if (cancelReason) b.cancel_reason = cancelReason;
      return own(b);
    },

    async expireRequests(minutes, staleHours) {
      const cutoff = Date.now() - minutes * 60 * 1000;
      const ended = bookings.filter(
        (b) =>
          !b.aide_id &&
          ((b.status === 'Requested' && Date.parse(b.created_at) < cutoff) ||
            (b.status === 'Pending Confirmation' && Date.parse(b.scheduled_for) <= Date.now())),
      );
      for (const b of ended) {
        b.status = 'Declined';
        for (const o of offers)
          if (o.booking_id === b.id && o.status === 'open') o.status = 'expired';
      }
      const stale = staleHours
        ? bookings.filter(
            (b) =>
              b.aide_id &&
              ASSIGNED.includes(b.status) &&
              Date.parse(b.scheduled_for ?? b.created_at) < Date.now() - staleHours * 3600000,
          )
        : [];
      for (const b of stale)
        Object.assign(b, { status: 'Cancelled', cancel_reason: 'Expired: the job never started' });
      return ended.length + stale.length;
    },

    async aideList() {
      return aides;
    },
    async findAide(id) {
      const a = aideById(id);
      return a?.is_active ? a : null;
    },
    async aideCondos() {
      return condos.map(({ id, name, is_accredited }) => ({ id, name, is_accredited }));
    },
    async aideCreate(a) {
      const row = manong(a.first_name, a.last_name, []);
      aides.push(row);
      return this.aideUpdate(row.id, a);
    },
    async aideUpdate(id, a) {
      const row = aideById(id);
      if (!row) return null;
      const known = (k) => categories.some((c) => c.key === k);
      Object.assign(row, {
        ...(a.is_active !== undefined && { is_active: a.is_active }),
        ...(a.categories && { categories: a.categories.filter(known) }),
        ...(a.condos && { condos: a.condos.filter((c) => condos.some((x) => x.id === c)) }),
      });
      return row;
    },
    async aideListBookings() {
      return bookings.map((b) => {
        const r = residents.find((x) => x.id === b.resident_id);
        const of = (rows) => rows.filter((x) => x.booking_id === b.id);
        return {
          ...own(b),
          resident_name: r.full_name,
          resident_mobile: r.mobile_number,
          unit_notes: units.find((u) => u.id === b.unit_id)?.notes ?? null,
          aide: aideById(b.aide_id),
          offers: of(offers),
          charges: of(charges),
          messages: of(messages),
          attachments: of(attachments),
          history: [], // the status history is written by a database trigger
        };
      });
    },
    // No admin disbursements here, so nothing is kept.
    async aideDeleteAllBookings() {
      const n = bookings.length;
      for (const rows of [bookings, offers, charges, messages, attachments]) rows.splice(0);
      return { deleted: n, kept: 0 };
    },
    async aideMarkPaid(id, aide_id) {
      const b = bookings.find((x) => x.id === id && x.aide_id === aide_id);
      if (!b || b.status !== 'Completed' || b.payment_status === 'paid') return null;
      b.payment_status = 'paid';
      const extra = billed(id).reduce((s, c) => s + c.amount, 0);
      return {
        id: randomUUID(),
        booking_id: id,
        payment_status: 'paid',
        amount: (b.agreed_price ?? b.base_price) + extra,
        payment_method: b.payment_method ?? 'cash',
        paid_at: now(),
      };
    },
    async addAttachment(resident_id, booking_id, file_url, max) {
      const b = bookings.find((x) => x.id === booking_id && x.resident_id === resident_id);
      const count = attachments.filter((a) => a.booking_id === booking_id).length;
      if (!b || !OPEN.includes(b.status) || count >= max) return null;
      const row = { id: randomUUID(), booking_id, file_url, created_at: now() };
      attachments.push(row);
      return row;
    },
    async removeAttachment(id) {
      attachments.splice(
        attachments.findIndex((a) => a.id === id),
        1,
      );
    },
    // Joins the queue at the resident's price, like the SQL (no counters).
    async aideMakeOffer(booking_id, aide_id) {
      const b = bookings.find((x) => x.id === booking_id);
      if (!b || b.aide_id || !OPEN.includes(b.status)) return null;
      if (offers.some((o) => o.booking_id === booking_id && o.aide_id === aide_id)) return null;
      const price = b.price_offer ?? b.base_price;
      const row = { id: randomUUID(), booking_id, aide_id, price, kind: 'accept', status: 'open' };
      offers.push(row);
      return row;
    },
    async aideSetProgress(id, aide_id, { aide_status, eta_minutes }) {
      const b = bookings.find((x) => x.id === id && x.aide_id === aide_id);
      if (!b || !ASSIGNED.includes(b.status)) return null;
      Object.assign(b, { aide_status, eta_minutes });
      return own(b);
    },
    async aideWithdraw(id, aide_id) {
      const b = bookings.find((x) => x.id === id && x.aide_id === aide_id);
      if (!b || !ASSIGNED.includes(b.status)) return null;
      Object.assign(b, {
        aide_id: null,
        agreed_price: null,
        aide_status: null,
        eta_minutes: null,
        status: b.booking_type === 'scheduled' ? 'Pending Confirmation' : 'Requested',
      });
      for (const o of offers.filter((x) => x.booking_id === id)) {
        if (o.aide_id === aide_id) o.status = 'withdrawn';
        else if (o.status === 'expired') o.status = 'open';
      }
      return own(b);
    },
    async aideAddCharge(id, aide_id, { label, amount }) {
      const b = bookings.find((x) => x.id === id && x.aide_id === aide_id);
      if (!b || !['In Progress', 'Billing'].includes(b.status)) return null;
      const row = { id: randomUUID(), booking_id: id, label, amount, status: 'approved' };
      charges.push(row);
      return row;
    },
    async aideVoidCharge(booking_id, charge_id, aide_id) {
      const b = bookings.find((x) => x.id === booking_id && x.aide_id === aide_id);
      const c = charges.find((x) => x.id === charge_id && x.booking_id === booking_id);
      if (!b || !c || c.status !== 'approved' || !['In Progress', 'Billing'].includes(b.status))
        return null;
      c.status = 'void';
      return c;
    },
    async aideJobs(aide_id) {
      return bookings
        .filter(
          (b) =>
            b.aide_id === aide_id ||
            offers.some((o) => o.booking_id === b.id && o.aide_id === aide_id),
        )
        .map((b) => ({
          ...own(b),
          offer_status:
            offers.find((o) => o.booking_id === b.id && o.aide_id === aide_id)?.status ?? null,
          total_amount: (b.agreed_price ?? 0) + billed(b.id).reduce((a, c) => a + c.amount, 0),
        }));
    },
    async aideLeaveQueue(aide_id, bookingIds) {
      const mine = offers.filter(
        (o) => o.aide_id === aide_id && bookingIds.includes(o.booking_id) && o.status === 'open',
      );
      mine.forEach((o) => (o.status = 'withdrawn'));
      return mine.length;
    },
    async aideFindBooking(id) {
      const b = bookings.find((x) => x.id === id);
      return b ? own(b) : null;
    },
    async aideSetStatus(id, from, to, aide_id, report = null) {
      const b = bookings.find((x) => x.id === id && x.status === from);
      if (!b) return null;
      b.status = to;
      if (report) b.report = report;
      return own(b);
    },
  };
}
