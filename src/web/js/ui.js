// Shared pieces every screen is built from, in the original screens' markup (styles.css, flow5.css).
import { html, raw } from './dom.js';
import { ic } from './icons.js';
import { st } from './state.js';
import { initials, ICON } from './model.js';

export const icon = (n, cls) => raw(ic(n, cls));
// The Figma icon set in assets/f5 (decorative: the button around it carries the label).
export const i5 = (n, cls = '') => raw(`<img ${cls ? `class="${cls}" ` : ''}src="assets/f5/${n}.svg" alt="" />`);

// A pill button. `on` is the action name; `busy` names the st.busy value that shows it is waiting.
export const btn = (label, on, { kind = 'primary', arg, busy, disabled, iconName, type = 'button', cls = '' } = {}) => {
  const waiting = busy && st.busy === busy;
  return html`<button type="${type}" class="btn ${kind} ${cls} ${waiting ? 'is-busy' : ''}" ${raw(on ? `data-on="${on}"` : '')} ${raw(arg != null ? html`data-arg="${arg}"` : '')} ${raw(disabled || waiting ? 'disabled' : '')} ${raw(waiting ? 'aria-busy="true"' : '')}>${iconName ? icon(iconName) : ''}<span>${label}</span></button>`;
};

// The yellow canopy over the booking screens: back, the category pill, title and one line under it.
// `cat` is a catalogue category key.
export const canopy = (title, sub, { back = 'home', on = 'goBack', cat } = {}) => {
  const name = cat && (st.catalog?.find((c) => c.key === cat)?.name || cat);
  return html`<header class="canopy"><div class="row"><button class="back" data-on="${on}" data-arg="${back}" aria-label="Back">${icon('arrowL')}</button>${cat ? html`<span class="catpill">${icon(ICON[cat] || 'wrench')}${name.toUpperCase()}</span>` : ''}</div><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</header>`;
};

// The plain white header of the tab screens and their sub-pages.
export const topbar = (title, back) =>
  html`<header class="f4top"><div class="f4row">${back != null ? html`<button class="f4back" data-on="goBack" data-arg="${back}" aria-label="Back">${icon('arrowL')}</button>` : ''}<h1>${title}</h1></div></header>`;

export const avatar = (name, size = 44) =>
  html`<span class="f4av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px;flex:none" aria-hidden="true">${initials(name)}</span>`;

// Status chip on a booking row. Tones are the original's (styles.css .f4chip).
const CHIP = { wait: 'pending', ok: 'confirmed', live: 'onway', done: 'paid', off: 'declined' };
export const stamp = (s) => html`<span class="f4chip ${CHIP[s.tone] || 'pending'}" data-key="chip-${s.label}">${s.label}</span>`;

// Sheet fields: label over a .sheetin-style box (motion.css .sheet .field).
export const field = (label, name, { type = 'text', value, placeholder = '', auto = '', max = 200, mode = '' } = {}) =>
  html`<label class="field"><span>${label}</span><input type="${type}" data-bind="${name}" value="${value ?? ''}" placeholder="${placeholder}" maxlength="${max}" ${raw(auto ? html`autocomplete="${auto}"` : '')} ${raw(mode ? html`inputmode="${mode}"` : '')} /></label>`;

export const error = (form) => (st.err[form] ? html`<p class="f5err2" role="alert">${st.err[form]}</p>` : '');

export const tabbar = (active) =>
  html`<nav class="otabs f4nav" aria-label="Main">${[
    ['home', 'Home', 'home'],
    ['bookings', 'Bookings', 'calendar'],
    ['messages', 'Messages', 'msg'],
    ['account', 'Account', 'user'],
  ].map(([k, l, i]) => html`<button class="${k === active ? 'on' : ''}" data-on="goTab" data-arg="${k}" ${raw(k === active ? 'aria-current="page"' : '')}>${icon(i, k === active ? 'fill' : '')}<span>${l}</span></button>`)}</nav>`;

export const empty = (title, body, action) =>
  html`<div class="f4empty"><img src="assets/illo-manong.png" alt="" /><b>${title}</b><p>${body}</p>${action || ''}</div>`;

// The dark pill CTA of the original (.abtn).
export const abtn = (label, on, { arg, busy, disabled, type = 'button' } = {}) => {
  const waiting = busy && st.busy === busy;
  return html`<button type="${type}" class="abtn center ${waiting ? 'is-busy' : ''}" ${raw(on ? `data-on="${on}"` : '')} ${raw(arg != null ? html`data-arg="${arg}"` : '')} ${raw(disabled || waiting ? 'disabled' : '')}>${label}</button>`;
};
