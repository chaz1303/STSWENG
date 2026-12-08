// The four tabs, in the original Home / Bookings / Messages / Account screens (styles.css .f4*).
import { html, raw } from '../dom.js';
import { st } from '../state.js';
import { icon, avatar, stamp, tabbar, empty, topbar, abtn } from '../ui.js';
import { ICON, peso, isLive, stage, when, first, agreed, SIZE } from '../model.js';

const catName = (k) => st.catalog?.find((c) => c.key === k)?.name || k;
const unitLine = (u) => [`Unit ${u.unit_number}`, u.tower, u.building].filter(Boolean).join(', ');
const live = () => (st.bookings || []).filter((b) => isLive(b, Date.now(), st.skipped));

// A booking as a row: what, when, price, and its status chip. Tapping opens it.
export const bookingRow = (b) =>
  html`<a class="listrow f5srow" href="#/b/${b.id}" data-key="${b.id}">${icon(ICON[b.category] || 'wrench')}<div class="grow"><b>${catName(b.category)}, ${SIZE[b.service_type]?.name || ''}</b><small>${when(b)}${b.aide ? ` • ${first(b.aide.full_name)}` : ''} • ${peso(agreed(b) + Number(b.charges_total || 0))}</small>
    <span style="display:block;margin-top:6px">${stamp(stage(b))}</span></div>${icon('chevR')}</a>`;

const skel = (n) => html`<div class="f4svcs f5skel" aria-busy="true">${raw('<div class="f4svc"><i></i><span class="grow"><i></i><i></i></span></div>'.repeat(n))}</div>`;

export function home() {
  const unit = st.units?.find((u) => u.id === st.unitId);
  const q = st.search.trim().toLowerCase();
  const cats = (st.catalog || []).filter((c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q));
  const now = live();
  const unread = st.news.some((n) => n.unread);
  const where = !st.user ? 'Log in to add your unit' : !st.units ? 'Loading your unit…' : unit ? unitLine(unit) : 'Add your condo unit';
  return html`<div class="ohome f4home">
    <header class="f4hh"><div class="f4row">
      <button class="f4loc2" data-on="${!st.user ? 'goTo' : st.units?.length ? 'sheet' : 'openUnit'}" data-arg="${!st.user ? 'login' : 'units'}" aria-label="Service address: ${where}. Tap to change">${icon('pin')}<span class="f4locT"><small>Service address</small><b>${where}</b></span>${icon('chevD')}</button>
      <button class="f4bell" data-on="readNews" aria-label="Updates${unread ? ', new' : ''}">${icon('bell')}${unread ? html`<i class="dot"></i>` : ''}</button></div></header>
    <label class="f4search">${icon('search')}<input type="search" data-bind="search" value="${st.search}" placeholder="What needs fixing?" aria-label="Search services" /></label>
    <div class="scroll f4body">
      ${now.length ? html`<h2 class="f4h" style="margin-top:12px">Happening now</h2><div class="list">${now.slice(0, 3).map(bookingRow)}</div>` : ''}
      <h2 class="f4h" style="margin-top:12px">Services</h2>
      ${!st.catalog
        ? skel(4)
        : cats.length
          ? html`<div class="f4svcs">${cats.map((c) => html`<button class="f4svc" data-on="startBooking" data-arg="${c.key}" data-key="${c.key}">${icon(ICON[c.key] || 'wrench', 'f4sico')}<span class="grow"><b>${c.name}</b><small>${c.description}</small></span><span class="f4from"><small>from</small><b>${peso(Math.min(...c.services.map((s) => s.base_price)))}</b></span>${icon('chevR')}</button>`)}</div>`
          : html`<p class="empty">No service matches “${st.search}”. Try “leak” or “aircon”.</p>`}
    </div>
    ${tabbar('home')}
  </div>`;
}

export function bookings() {
  if (!st.user) return signedOut('bookings', 'Bookings', 'Your bookings live here', 'Log in to book a Manong and follow the job.');
  const all = st.bookings;
  const active = st.tab !== 'past';
  const list = (all || []).filter((b) => active === isLive(b, Date.now(), st.skipped));
  return html`<div class="ohome">${topbar('Bookings')}
    <div class="f4seg" role="tablist"><button role="tab" class="${active ? 'on' : ''}" aria-selected="${active}" data-on="tab" data-arg="active">Active</button><button role="tab" class="${active ? '' : 'on'}" aria-selected="${!active}" data-on="tab" data-arg="past">Past</button></div>
    <div class="scroll" style="padding:8px 16px 20px">
      ${!all ? html`<div class="list f5skel">${raw('<div class="listrow"><i style="width:24px;height:24px"></i><span class="grow"><i></i><i></i></span></div>'.repeat(3))}</div>`
        : list.length ? html`<div class="list">${list.map(bookingRow)}</div>`
        : active ? empty('Nothing booked yet', 'Your active Manong jobs will show up here.', abtn('Book a Manong', 'goTab', { arg: 'home' }))
        : empty('No past bookings', 'Finished and cancelled jobs show up here.')}
    </div>
    ${tabbar('bookings')}
  </div>`;
}

export function messages() {
  if (!st.user) return signedOut('messages', 'Messages', 'Chat with your Manong', 'Once a Manong is booked, you can message him here.');
  const rows = (st.bookings || []).filter((b) => b.aide && (isLive(b, Date.now(), st.skipped) || b.aide_messages > 0));
  return html`<div class="ohome">${topbar('Messages')}
    <div class="scroll" style="padding:16px"><div class="list">
      ${rows.length
        ? rows.map((b) => html`<a class="listrow" href="#/b/${b.id}/chat" data-key="${b.id}">${avatar(b.aide.full_name, 44)}<div class="grow"><b>${b.aide.full_name}</b><small>${catName(b.category)} • ${when(b)}</small></div>${b.aide_messages ? html`<span class="f4chip pending">${b.aide_messages}</span>` : ''}${icon('chevR')}</a>`)
        : html`<p class="empty" style="margin:8px 4px 16px">Chat with your Manong opens here once you accept an offer.</p>`}
    </div></div>
    ${tabbar('messages')}
  </div>`;
}

export function account() {
  if (!st.user) return signedOut('account', 'Account', 'Your account', 'Log in to manage your units and profile.');
  const u = st.user;
  const say = (label, text, small = '') => html`<button class="f4line" data-on="say" data-arg="${text}"><span>${label}</span>${small ? html`<small>${small}</small>` : ''}${icon('chevR')}</button>`;
  return html`<div class="ohome"><div class="scroll f4acc2">
    <header class="f4me">${avatar(u.full_name, 56)}<div class="grow"><h1>${u.full_name}</h1>${u.mobile_number ? html`<p>${String(u.mobile_number).replace(/^\+63/, '0').replace(/^(\d{4})(\d{3})(\d{4})$/, '$1 $2 $3')}</p>` : ''}${u.email ? html`<p>${u.email}</p>` : ''}</div><button class="f4edit" data-on="openProfile">Edit</button></header>
    <div class="f4tiles">
      <button class="f4tile" data-on="${st.units?.length ? 'sheet' : 'openUnit'}" data-arg="units">${icon('building')}<b>Addresses</b><small>${st.units ? `${st.units.length} saved` : 'Loading…'}</small></button>
      <button class="f4tile" data-on="say" data-arg="Pay your Manong in cash or by GCash after the job.">${icon('cash')}<b>Payment</b><small>Cash or GCash</small></button>
      <button class="f4tile" data-on="readNews">${icon('bell')}<b>Updates</b><small>${st.news.length ? `${st.news.length} this visit` : 'None yet'}</small></button>
      <button class="f4tile" data-on="goTab" data-arg="bookings">${icon('calendar')}<b>Bookings</b><small>${st.bookings ? `${st.bookings.length} job${st.bookings.length === 1 ? '' : 's'}` : 'Loading…'}</small></button>
    </div>
    <h3 class="f4cap">Settings</h3>
    <div class="f4lines">${say('Notifications', "Booking updates show in the app while it's open. Phone notifications aren't set up yet.")}${say('Language', 'English only for now', 'English')}</div>
    <h3 class="f4cap">Support</h3>
    <div class="f4lines">${say('Help and support', "Support isn't in the app yet. For a job, message your Manong from Bookings.")}${say('Terms and privacy', "The terms and privacy policy aren't published yet.")}</div>
    <button class="f3-logout" data-on="logout">Log out</button><p class="f3-ver">Manong</p>
  </div>${tabbar('account')}</div>`;
}

function signedOut(tab, head, title, body) {
  return html`<div class="ohome">${topbar(head)}
    <div class="scroll" style="padding:8px 16px 20px">${empty(title, body, html`${abtn('Log in', 'goTo', { arg: 'login' })}<button class="f4txt" data-on="goTo" data-arg="signup">Create an account</button>`)}</div>${tabbar(tab)}</div>`;
}
