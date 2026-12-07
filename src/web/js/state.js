// The whole app state in one object. Change it, then call render(): main.js repaints on the next frame.
export const st = {
  user: null, // the signed-in resident, or null
  booted: false, // /api/me has answered (or there was no token)
  catalog: null, // [{ key, name, description, services: [...] }] from /api/categories
  condos: [],
  units: null, // saved condo units, null until loaded
  unitId: null, // the unit new bookings go to
  bookings: null, // the resident's bookings (list rows), null until loaded
  detail: {}, // booking id -> full detail (polled while open)
  draft: null, // the booking being filled in, see newDraft()
  sheet: null, // { type, ... } for the bottom sheet
  closing: false, // the sheet is sliding away
  busy: '', // name of the action waiting on the server, for its button's spinner
  err: {}, // form name -> message shown under the form
  form: {}, // typed values of the open form (login, signup, unit, profile, ...)
  news: [], // updates this visit: [{ id, text, at, href, unread }]
  tab: 'active', // Bookings tab: 'active' or 'past'
  search: '',
  pick: null, // Welcome: the service the visitor tapped
  google: null, // { signup_token, email, name } after a first Google sign-in
  resetToken: null,
  skipped: new Set(), // bookings rated later on this device
};

let paint = () => {};
let queued = false;
export const onRender = (fn) => (paint = fn);
export function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    paint();
  });
}
export function set(patch) {
  Object.assign(st, patch);
  render();
}

export function newDraft(cat) {
  return { cat, type: 'CHECKUP', symptoms: [], problem: '', notes: '', photos: [], when: 'now', day: 0, at: null, offer: null, pay: 'cash', preferred: null };
}

// Short messages that float above everything. Kept outside the patched tree, so a repaint never eats one.
export function toast(text) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = Object.assign(document.createElement('div'), { className: 'toast', role: 'status', textContent: text });
  box.append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, 2800);
  while (box.children.length > 2) box.firstChild.remove();
}

// An update for the bell and a toast, for things that happen while the resident looks elsewhere.
export function notify(text, href = '#/bookings') {
  st.news.unshift({ id: Date.now() + Math.random(), text, at: new Date(), href, unread: true });
  st.news.length = Math.min(st.news.length, 30);
  toast(text);
  render();
}

export const saved = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};
