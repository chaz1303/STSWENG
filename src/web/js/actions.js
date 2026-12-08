// Everything the resident can do. Screens name these in data-on="..." and main.js calls them.
import { api, token, why, shrink, whenSignedOut } from './api.js';
import { st, render, set, toast, notify, newDraft, saved } from './state.js';
import { go, back, nav, route } from './router.js';
import { isLive, updates, first, peso, mobile, strongPassword, PASSWORD_HELP, agreed, OPEN, slots, days, SIZE } from './model.js';

const busy = async (name, fn) => {
  if (st.busy) return;
  set({ busy: name });
  try {
    return await fn();
  } finally {
    set({ busy: '' });
  }
};
const fail = (form, e, selector) => {
  st.err = { ...st.err, [form]: why(e) };
  render();
  shake(selector);
};
export function shake(selector) {
  requestAnimationFrame(() => {
    const el = selector && document.querySelector(selector);
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  });
}
const f = () => st.form;

// ---------- session ----------
whenSignedOut(() => {
  if (!st.user) return;
  Object.assign(st, { user: null, units: null, bookings: null, detail: {} });
  go('login', { replace: true });
  toast('Your session ended. Log in again.');
});

export async function boot() {
  const h = new URLSearchParams(location.hash.slice(1));
  st.skipped = new Set(saved.get('mj_skip_rate', []));
  api('GET', '/categories').then(({ categories }) => set({ catalog: categories })).catch(() => set({ catalog: [] }));
  api('GET', '/condos').then(({ condos }) => (st.condos = condos)).catch(() => {});
  // Back from Google (/api/auth/google/callback) or a password reset email.
  if (h.has('google_token')) token.set(h.get('google_token'));
  if (h.has('google_error')) toast("Google sign-in didn't work. Try again, or use your email.");
  if (h.has('google_signup')) {
    token.set(null);
    st.google = { signup_token: h.get('google_signup'), email: h.get('email') || '', name: h.get('name') || '' };
    st.form = { name: st.google.name, email: st.google.email };
    history.replaceState(null, '', '#/signup');
  } else if (h.has('reset')) {
    token.set(null);
    st.resetToken = h.get('reset');
    history.replaceState(null, '', '#/login');
    st.sheet = { type: 'reset' };
  } else if (h.has('google_token')) history.replaceState(null, '', '#/home');
  // A failed Google sign-in goes back to log-in, where the resident was, to retry or use email (TC-57).
  else if (h.has('google_error')) history.replaceState(null, '', '#/login');
  if (token.get()) {
    try {
      const { resident } = await api('GET', '/me');
      st.user = resident;
      if (!route().parts.length || ['login', 'signup'].includes(route().parts[0])) history.replaceState(null, '', '#/home');
      sync();
    } catch (e) {
      if (!e.offline) token.set(null);
    }
  }
  set({ booted: true });
}

function signedIn({ token: t, resident }, welcome) {
  token.set(t);
  Object.assign(st, { user: resident, form: {}, err: {}, google: null });
  toast(welcome);
  // Started a booking as a guest: back to it. Otherwise Home.
  if (st.draft) go(`book/${st.draft.cat}/confirm`, { replace: true });
  else go('home', { replace: true });
  sync();
}

export function login() {
  const id = String(f().id || '').trim();
  const email = id.includes('@');
  const m = mobile(id);
  const msg = email ? (/^\S+@\S+\.\S+$/.test(id) ? '' : 'Enter a valid email address.') : m ? '' : 'Enter your email, or a mobile number like 0917 123 4567.';
  st.err = { login: msg || (!f().pw ? 'Enter your password.' : '') };
  if (st.err.login) return render(), shake('#loginForm');
  busy('login', () =>
    api('POST', '/auth/login', { ...(email ? { email: id } : { mobile_number: m }), password: f().pw })
      .then((r) => signedIn(r, `Welcome back, ${first(r.resident.full_name)}`))
      .catch((e) => fail('login', e, '#loginForm')),
  );
}

export function signup() {
  const v = f(), g = st.google;
  const m = mobile(v.mobile);
  const msg =
    String(v.name || '').trim().length < 2 ? 'Enter your full name.'
    : !g && !/^\S+@\S+\.\S+$/.test(String(v.email || '').trim()) ? 'Enter a valid email address.'
    : !m ? 'Enter a mobile number like 0917 123 4567.'
    : !g && !strongPassword(v.pw || '') ? PASSWORD_HELP
    : '';
  st.err = { signup: msg };
  if (msg) return render(), shake('#signupForm');
  const req = g
    ? api('POST', '/auth/google/register', { signup_token: g.signup_token, full_name: v.name.trim(), mobile_number: m })
    : api('POST', '/auth/register', { full_name: v.name.trim(), email: v.email.trim(), mobile_number: m, password: v.pw });
  busy('signup', () => req.then((r) => signedIn(r, `Welcome, ${first(r.resident.full_name)}. Add your condo unit to book.`)).catch((e) => fail('signup', e, '#signupForm')));
}

export const google = () => (location.href = '/api/auth/google');

export function forgot() {
  const email = String(f().resetEmail ?? (String(f().id || '').includes('@') ? f().id : '')).trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail('forgot', { message: 'Enter the email you signed up with.' }, '#forgotForm');
  busy('forgot', () =>
    api('POST', '/auth/forgot-password', { email })
      .then(({ message }) => set({ sheet: { type: 'forgot', sent: message || 'If an account uses that email, a reset link is on its way.' }, err: {} }))
      .catch((e) => fail('forgot', e, '#forgotForm')),
  );
}

export function resetPassword() {
  const pw = f().newPw || '';
  const msg = !strongPassword(pw) ? PASSWORD_HELP : pw !== f().newPw2 ? "The two passwords don't match." : '';
  if (msg) return fail('reset', { message: msg }, '#resetForm');
  busy('reset', () =>
    api('POST', '/auth/reset-password', { token: st.resetToken, password: pw })
      .then(() => {
        Object.assign(st, { resetToken: null, form: {}, err: {} });
        closeSheet();
        toast('Password changed. Log in with the new one.');
      })
      .catch((e) => {
        if (e.code === 'RESET_LINK_INVALID') st.sheet = { type: 'reset', dead: true };
        fail('reset', e, '#resetForm');
      }),
  );
}

export function logout() {
  token.set(null);
  Object.assign(st, { user: null, units: null, bookings: null, detail: {}, draft: null, news: [], sheet: null, form: {} });
  go('', { replace: true });
  toast('Logged out');
}

// ---------- data from the server ----------
let syncing = null;
export function sync() {
  if (!st.user) return Promise.resolve();
  syncing ||= Promise.all([api('GET', '/me/units'), api('GET', '/bookings')])
    .then(([{ units }, { bookings }]) => {
      st.units = units;
      if (!units.some((u) => u.id === st.unitId)) st.unitId = (units.find((u) => u.is_default) || units[0])?.id ?? null;
      const before = new Map((st.bookings || []).map((b) => [b.id, b]));
      const open = route().parts[0] === 'b' ? route().parts[1] : null;
      for (const b of bookings) {
        // The booking on screen speaks for itself (its detail poll); others become notifications.
        if (b.id !== open && before.has(b.id)) for (const t of updates(before.get(b.id), b, first(b.aide?.full_name) || 'Your Manong')) notify(t, `#/b/${b.id}`);
      }
      st.bookings = bookings;
      render();
    })
    .catch(() => {})
    .finally(() => (syncing = null));
  return syncing;
}

export async function loadDetail(id) {
  try {
    const d = await api('GET', `/bookings/${id}`);
    const was = st.detail[id];
    if (was && JSON.stringify(was) === JSON.stringify(d)) return;
    st.detail[id] = d;
    if (was) {
      const who = first(d.aide?.full_name || was.aide?.full_name) || 'Your Manong';
      const offers = (x) => x.offers.filter((o) => o.status === 'open').length;
      const msgs = (x) => x.messages.filter((m) => m.sender === 'aide').length;
      const shape = (x) => ({ ...x.booking, open_offers: offers(x), aide_messages: msgs(x) });
      const chatOpen = route().parts[2] === 'chat';
      for (const t of updates(shape(was), shape(d), who)) if (!(chatOpen && t.endsWith('sent a message'))) toast(t);
      if (was.booking.aide_id && !d.booking.aide_id && OPEN.includes(d.booking.status)) st.sheet = { type: 'backout', id, who };
    }
    render();
  } catch (e) {
    if (e.code === 'NOT_FOUND') {
      delete st.detail[id];
      toast('That booking is no longer here.');
      go('bookings', { replace: true });
    }
  }
}

// Polls while the tab is visible: the open booking every 3 s, the list every 8 s.
setInterval(() => {
  const r = route().parts;
  if (st.user && !document.hidden && r[0] === 'b' && r[1]) loadDetail(r[1]);
}, 3000);
setInterval(() => st.user && !document.hidden && sync(), 8000);
document.addEventListener('visibilitychange', () => !document.hidden && st.user && sync());

// ---------- booking a Manong ----------
export function startBooking(cat) {
  if (!st.draft || st.draft.cat !== cat) st.draft = newDraft(cat);
  st.draftDepth = nav.depth;
  go(`book/${cat}`);
}
export const setType = (t) => set({ draft: { ...st.draft, type: t, offer: null } });
export function toggleSymptom(s) {
  const d = st.draft;
  d.symptoms = d.symptoms.includes(s) ? d.symptoms.filter((x) => x !== s) : [...d.symptoms, s].slice(0, 10);
  render();
}
export function addPhotos(_, el) {
  const files = [...(el.files || [])].filter((x) => x.type.startsWith('image/'));
  const room = 3 - st.draft.photos.length;
  if (!files.length) return;
  if (files.length > room) toast(room ? `Only ${room} more photo${room > 1 ? 's' : ''} fit` : 'You can add up to 3 photos');
  for (const file of files.slice(0, room)) st.draft.photos.push({ file, url: URL.createObjectURL(file) });
  el.value = '';
  render();
}
export function removePhoto(i) {
  const [p] = st.draft.photos.splice(+i, 1);
  if (p) URL.revokeObjectURL(p.url);
  render();
}
export function setWhen(w) {
  const d = st.draft;
  d.when = w;
  if (w === 'later' && !d.at) {
    const ds = days();
    const i = ds.findIndex((day) => slots(day).length);
    d.day = Math.max(0, i);
    d.at = slots(ds[d.day])[0]?.toISOString() ?? null;
  }
  render();
}
export function setDay(i) {
  const d = st.draft;
  d.day = +i;
  const list = slots(days()[d.day]);
  const keep = d.at && list.find((t) => t.getHours() === new Date(d.at).getHours() && t.getMinutes() === new Date(d.at).getMinutes());
  d.at = (keep || list[0])?.toISOString() ?? null;
  render();
}
export const setTime = (iso) => ((st.draft.at = iso), render());
export const setPay = (p) => ((st.draft.pay = p), render());
export const base = (d = st.draft) => st.catalog?.find((c) => c.key === d.cat)?.services.find((s) => s.service_type === d.type)?.base_price ?? 0;
export const offerOf = (d = st.draft) => Math.max(base(d), d.offer ?? base(d));
export function nudgeOffer(step) {
  const d = st.draft;
  const next = String(step).startsWith('=') ? +String(step).slice(1) : offerOf(d) + +step;
  if (next < base(d)) return toast(`Your price can't go below the ${peso(base(d))} base price`), shake('.stepper');
  d.offer = Math.min(next, base(d) + 5000);
  render();
}

export function toConfirm() {
  go(`book/${st.draft.cat}/confirm`);
}

export async function submitBooking() {
  const d = st.draft;
  if (!st.user) {
    toast('Log in or sign up to send your request');
    return go('login');
  }
  if (!st.unitId) {
    toast('Add your condo unit first');
    return openUnit();
  }
  if (d.when === 'later' && (!d.at || new Date(d.at) - Date.now() < 30 * 60 * 1000)) return toast('Pick a time at least 30 minutes from now'), shake('.when');
  const problem = [d.problem.trim(), d.notes.trim() && `Notes: ${d.notes.trim()}`].filter(Boolean).join(' / ').slice(0, 300);
  await busy('book', async () => {
    try {
      const { booking } = await api('POST', '/bookings', {
        category: d.cat, service_type: d.type, booking_type: d.when === 'now' ? 'on-demand' : 'scheduled', ...(d.when === 'later' && { scheduled_for: d.at }),
        unit_id: st.unitId, problem, symptoms: d.symptoms, price_offer: offerOf(d), payment_method: d.pay, ...(d.preferred && { preferred_aide_id: d.preferred }),
      });
      const photos = d.photos.slice();
      st.draft = null;
      // The composer's steps leave history, so Back from the booking goes Home.
      rewind(st.draftDepth ?? 0, `b/${booking.id}`);
      toast(d.when === 'now' ? 'Request sent. Manongs nearby are looking.' : 'Request sent for your chosen time.');
      let failed = 0;
      for (const p of photos) await api('POST', `/bookings/${booking.id}/attachments`, await shrink(p.file)).catch(() => failed++);
      if (failed) toast(`${failed} photo${failed > 1 ? 's' : ''} couldn't be added`);
      sync();
    } catch (e) {
      toast(why(e));
    }
  });
}
// Leaves the entries above `depth` in history, then lands on `path`.
function rewind(depth, path) {
  const n = nav.depth - depth;
  if (n <= 0) return go(path, { replace: true });
  addEventListener('popstate', () => go(path, { replace: true }), { once: true });
  history.go(-n);
}

// ---------- an open booking ----------
const cur = () => route().parts[1];
export function accept(offerId) {
  const id = cur(), o = st.detail[id]?.offers.find((x) => x.id === offerId);
  busy('accept:' + offerId, () =>
    api('POST', `/bookings/${id}/offers/${offerId}/accept`)
      .then(() => toast(`${first(o?.aide?.full_name) || 'Your Manong'} is booked at ${peso(o?.price)}`))
      .catch((e) => toast(why(e)))
      .finally(() => loadDetail(id)),
  );
}
export function decline(offerId) {
  const id = cur();
  busy('decline:' + offerId, () => api('POST', `/bookings/${id}/offers/${offerId}/decline`).then(() => toast('Offer declined')).catch((e) => toast(why(e))).finally(() => loadDetail(id)));
}
export const askCancel = (id) => set({ sheet: { type: 'cancel', id: id || cur(), reason: null } });
export const pickReason = (r) => ((st.sheet.reason = r), render());
export function cancelBooking() {
  const { id, reason } = st.sheet;
  busy('cancel', () =>
    api('PATCH', `/bookings/${id}/cancel`, { reason })
      .then(() => {
        closeSheet();
        toast('Booking cancelled. Nothing was charged.');
        return loadDetail(id).then(sync);
      })
      .catch((e) => toast(why(e))),
  );
}
export const keepLooking = () => closeSheet();

export function sendMessage() {
  const id = cur(), text = String(f().chat || '').trim();
  if (!text) return;
  const d = st.detail[id];
  // Shown at once, taken back if the server refuses it.
  const mine = { id: 'tmp' + Date.now(), sender: 'resident', type: 'TEXT', body: text, created_at: new Date().toISOString(), pending: true };
  d.messages.push(mine);
  st.form.chat = '';
  render();
  api('POST', `/bookings/${id}/messages`, { body: text })
    .then(() => loadDetail(id))
    .catch((e) => {
      d.messages = d.messages.filter((m) => m !== mine);
      st.form.chat = text;
      toast(why(e));
      render();
    });
}
export async function sendPhoto(_, el) {
  const file = el.files?.[0];
  el.value = '';
  if (!file) return;
  const id = cur();
  toast('Sending photo…');
  try {
    await api('POST', `/bookings/${id}/photos`, await shrink(file));
    loadDetail(id);
  } catch (e) {
    toast(e instanceof Error ? "That file isn't a photo we can send" : why(e));
  }
}
export function call() {
  const a = st.detail[cur()]?.aide, n = String(a?.phone || '').replace(/[^\d+]/g, '');
  if (n) location.href = `tel:${n}`;
  else toast(`${first(a?.full_name) || 'Your Manong'}'s number isn't on file. Message him instead.`);
}

export const rate = (n) => ((st.form.stars = +n), render());
export function togglePraise(p) {
  const list = st.form.praise || [];
  st.form.praise = list.includes(p) ? list.filter((x) => x !== p) : [...list, p].slice(0, 6);
  render();
}
export function submitReview() {
  const id = cur(), d = st.detail[id];
  if (!st.form.stars) return toast('Tap a star to rate, or rate later'), shake('.stars');
  busy('review', () =>
    api('POST', `/bookings/${id}/review`, { rating: st.form.stars, praise: st.form.praise || [], review: String(st.form.review || '').slice(0, 500), payment_method: d.booking.payment_method || 'cash' })
      .then(() => {
        st.thanks = { id, name: first(d.aide?.full_name), total: d.total };
        st.form = {};
        return loadDetail(id).then(sync);
      })
      .catch((e) => toast(why(e))),
  );
}
export function rateLater() {
  const id = cur();
  st.skipped.add(id);
  saved.set('mj_skip_rate', [...st.skipped].slice(-50));
  api('POST', `/bookings/${id}/skip-rating`).catch(() => {});
  go('bookings', { tab: true });
  toast('Saved to Bookings. Rate it any time today.');
  sync();
}

// The bill as a page to print or save as PDF. Opens a new tab; if blocked, downloads it.
export function receipt(id) {
  const d = st.detail[id || cur()];
  if (!d) return;
  const b = d.booking, rows = [['Booking', b.code || b.id.slice(0, 8)], ['Service', `${b.category} (${SIZE[b.service_type]?.name})`], ['Manong', d.aide?.full_name || '-'], ['Agreed price', peso(agreed(b))], ...d.charges.map((c) => [c.label, peso(c.amount)]), ['Total', peso(d.total)], ['Payment', `${b.payment_method === 'gcash' ? 'GCash' : 'Cash'}, ${b.payment_status === 'paid' ? 'paid' : 'not paid yet'}`]];
  const e = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const doc = `<!doctype html><meta charset="utf-8"><title>Manong receipt</title><style>body{font:15px/1.5 system-ui;max-width:460px;margin:32px auto;padding:0 16px}td{padding:8px 0;border-bottom:1px solid #ddd}td+td{text-align:right}</style><h1>Manong receipt</h1><table style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td>${e(k)}</td><td>${e(v)}</td></tr>`).join('')}</table>`;
  const url = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
  if (!window.open(url, '_blank')) Object.assign(document.createElement('a'), { href: url, download: 'manong-receipt.html' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function rebook(id) {
  const b = st.bookings?.find((x) => x.id === id) || st.detail[id]?.booking;
  if (!b) return;
  st.draft = { ...newDraft(b.category), type: b.service_type, preferred: b.aide_id || null, symptoms: b.symptoms || [] };
  st.sheet = null;
  st.draftDepth = nav.depth;
  go(`book/${b.category}/details`);
  toast(b.aide ? `Any Manong nearby can accept, ${first(b.aide.full_name)} too if he's free` : 'Same service, ready to send');
}

// ---------- units and profile ----------
export function openUnit(id) {
  const u = st.units?.find((x) => x.id === id);
  st.form = { ...st.form, unit: u ? { id, building: u.building, unit_number: u.unit_number, tower: u.tower || '', floor: u.floor || '', notes: u.notes || '' } : { building: st.condos[0] || '', unit_number: '', tower: '', floor: '', notes: '' } };
  st.err = {};
  set({ sheet: { type: 'unit' } });
}
export function saveUnit() {
  const u = st.form.unit;
  if (!String(u.unit_number).trim()) return fail('unit', { message: 'Enter your unit number.' }, '#unitForm');
  const body = { building: u.building, unit_number: u.unit_number, tower: u.tower, floor: u.floor, notes: u.notes };
  busy('unit', () =>
    (u.id ? api('PATCH', `/me/units/${u.id}`, body) : api('POST', '/me/units', body))
      .then(({ unit }) => {
        st.unitId = unit.id;
        closeSheet();
        toast('Unit saved');
        return sync();
      })
      .catch((e) => fail('unit', e, '#unitForm')),
  );
}
export function removeUnit(id) {
  busy('rmunit', () =>
    api('DELETE', `/me/units/${id}`)
      .then(() => {
        toast('Unit removed');
        st.sheet = { type: 'units' };
        return sync();
      })
      .catch((e) => toast(why(e))),
  );
}
export function pickUnit(id) {
  st.unitId = id;
  closeSheet();
}
export function openProfile() {
  const u = st.user;
  st.form = { ...st.form, profile: { name: u.full_name, email: u.email, mobile: String(u.mobile_number || '').replace(/^\+63/, '0') } };
  st.err = {};
  set({ sheet: { type: 'profile' } });
}
export function saveProfile() {
  const p = st.form.profile;
  busy('profile', () =>
    api('PATCH', '/me', { full_name: p.name, email: p.email, mobile_number: p.mobile })
      .then(({ resident }) => {
        st.user = resident;
        closeSheet();
        toast('Profile saved');
      })
      .catch((e) => fail('profile', e, '#profileForm')),
  );
}

// ---------- sheets and small things ----------
export function sheet(type, el) {
  st.err = {};
  set({ sheet: { type, id: el?.dataset?.id } });
}
export function closeSheet() {
  if (!st.sheet || st.closing) return;
  set({ closing: true });
  setTimeout(() => set({ sheet: null, closing: false }), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
}
export const readNews = () => (st.news.forEach((n) => (n.unread = false)), set({ sheet: { type: 'news' } }));
export const tab = (t) => set({ tab: t });
export const goBack = (fallback) => back(fallback ?? 'home');
export const goTo = (path) => go(path);
export const goTab = (path) => go(path, { tab: true });
export const pickService = (k) => set({ pick: st.pick === k ? null : k });
export const say = (t) => toast(t);
