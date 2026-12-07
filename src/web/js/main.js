// Mang Juan, resident app. Boots, routes, paints and wires events. See dom.js for why paint patches
// the page instead of rebuilding it.
import { html } from './dom.js';
import { morph } from './dom.js';
import { st, render, onRender } from './state.js';
import { route, nav } from './router.js';
import * as A from './actions.js';
import * as auth from './screens/auth.js';
import * as tabs from './screens/tabs.js';
import * as book from './screens/book.js';
import { booking, chat, frameOf } from './screens/booking.js';
import { SHEETS } from './screens/sheets.js';

const ACT = { ...A, togglePw: () => ((st.form.showPw = !st.form.showPw), render()), wheelTo: (i) => ((st.wheel = +i), render()) };

// The original screens are drawn on a 375 x 812 frame. On a phone the frame is scaled to the screen width
// and stretched to its height; on a wider screen it is scaled to fit, centred (flow5.css html.app).
let fitW = 0;
function fit() {
  // The on-screen keyboard shrinks the height; keep the layout still while someone is typing.
  if (innerWidth === fitW && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  fitW = innerWidth;
  const phone = innerWidth < 600, s = phone ? innerWidth / 375 : Math.min(innerWidth / 375, innerHeight / 812);
  const h = phone ? innerHeight / s : 812, css = document.documentElement.style;
  css.setProperty('--fit', s);
  css.setProperty('--h', h + 'px');
  css.setProperty('--k', Math.min(1, h / 812)); // sign-in screens are drawn 812 tall: shrink them to fit
}
addEventListener('resize', fit);
fit();

// Route -> [screen key, screen, original frame name]. The key changes when the screen does; that's what
// slides. The frame name goes on #app as data-s, which the original stylesheet keys some screens on.
function screen() {
  const [a, b, c] = route().parts;
  if (!st.booted) return ['boot', html`<div class="boot"><img src="assets/f5/manong-logo.png" alt="manong" width="200" height="139" /></div>`, 'boot'];
  const TAB = { home: 'a-home', bookings: 'a-history', messages: 'a-messages', account: 'a-account' };
  if (a === 'login') return ['login', auth.login(), 'a-login'];
  if (a === 'signup') return ['signup', auth.signup(), 'a-signup'];
  // Signed out, every other address shows the welcome screen; the API refuses their data anyway.
  if (!st.user) return ['welcome', auth.welcome(), 'a-welcome'];
  if (!a) return ['home', tabs.home(), 'a-home'];
  if (a === 'book' && b) return [`book-${c || 'size'}`, c === 'details' ? book.details(b) : c === 'confirm' ? book.confirm(b) : book.size(b), c === 'details' ? 'a-details' : c === 'confirm' ? 'a-confirm' : 'a-service'];
  if (a === 'b' && b && c === 'chat') return [`chat-${b}`, chat(b), 'a-chat'];
  if (a === 'b' && b) return [`b-${b}`, booking(b), frameOf(b)];
  if (TAB[a]) return [a, tabs[a](), TAB[a]];
  return ['home', tabs.home(), 'a-home'];
}

const app = document.getElementById('app');
let shown = null;
let wheel = 0;
const still = matchMedia('(prefers-reduced-motion: reduce)');

function paint() {
  const [key, body, frame] = screen();
  const changed = key !== shown;
  if (changed && shown) {
    // A new screen starts clean: no half-typed form or open sheet from the last one.
    Object.assign(st, { form: key.startsWith('b-') || key.startsWith('chat-') ? { chat: st.form.chat } : {}, err: {}, sheet: st.sheet?.type === 'reset' ? st.sheet : null, closing: false });
    if (key === 'bookings' || key === 'messages') A.sync();
  }
  const s = st.sheet;
  const markup = html`<div class="screen" data-key="${key}">${body}</div>${s && SHEETS[s.type] ? html`<div class="scrim ${st.closing ? 'closing' : ''}" data-on="closeSheet" data-self data-key="sheet"><section class="sheet" role="dialog" aria-modal="true" data-key="sheet-${s.type}"><i class="grab"></i>${SHEETS[s.type](s)}</section></div>` : ''}`;
  const apply = () => {
    app.dataset.s = frame;
    morph(app, markup);
    if (changed) {
      app.querySelector('.scroll')?.scrollTo(0, 0);
      const r = route().parts;
      if (r[0] === 'b' && r[1] && !st.detail[r[1]]) A.loadDetail(r[1]);
    }
    const log = app.querySelector('[data-stick]');
    if (log) log.scrollTop = log.scrollHeight;
  };
  shown = key;
  // Welcome: the card wheel turns every few seconds (not for reduced motion; tapping a card still works).
  if (frame === 'a-welcome' && !wheel && !still.matches)
    wheel = setInterval(() => (app.dataset.s === 'a-welcome' ? ((st.wheel = ((st.wheel || 0) + 1) % 6), render()) : (clearInterval(wheel), (wheel = 0))), 3200);
  // Screens slide the way the resident moved (DESIGN: motion answers an action). Tabs just swap.
  if (changed && document.startViewTransition && !still.matches && nav.dir !== 'none' && key !== 'boot') {
    document.documentElement.dataset.dir = nav.dir;
    document.startViewTransition(apply);
  } else apply();
  nav.dir = 'none';
}
onRender(paint);

// ---------- events ----------
const set = (path, v) => {
  const keys = path.split('.');
  const root = keys[0] === 'draft' ? st : keys[0] === 'search' ? st : st.form;
  const obj = keys.slice(0, -1).reduce((o, k) => (o[k] ??= {}), root);
  obj[keys.at(-1)] = v;
};
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-on]');
  if (!el || el.disabled) return;
  if (el.hasAttribute('data-self') && e.target !== el) return; // the scrim closes only on its own background
  e.preventDefault();
  ACT[el.dataset.on]?.(el.dataset.arg, el, e);
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  ACT[e.target.dataset.submit]?.();
});
app.addEventListener('input', (e) => {
  const b = e.target.dataset.bind;
  if (b == null) return;
  set(b, e.target.value);
  render();
});
app.addEventListener('change', (e) => {
  const c = e.target.dataset.change;
  if (c) ACT[c]?.(null, e.target, e);
  else if (e.target.tagName === 'SELECT' && e.target.dataset.bind) set(e.target.dataset.bind, e.target.value);
});
addEventListener('keydown', (e) => e.key === 'Escape' && st.sheet && A.closeSheet());

// ---------- start ----------
A.boot();
render();
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
