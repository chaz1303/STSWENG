// Bottom sheets. Each returns its contents; main.js wraps them in the scrim and sheet.
import { html, raw } from '../dom.js';
import { st } from '../state.js';
import { btn, icon, field, error } from '../ui.js';
import { PASSWORD_HELP, first } from '../model.js';

const REASONS = ['Plans changed', 'Fixed it myself', 'Booked the wrong time', 'Other'];

export const SHEETS = {
  forgot: (s) =>
    s.sent
      ? html`<h3>Check your email</h3><p class="sub">${s.sent} Not there? Look in spam, or try again in a few minutes.</p>${btn('Back to log in', 'closeSheet')}`
      : html`<h3>Reset your password</h3><p class="sub">We'll email you a link to set a new one.</p>
        <form id="forgotForm" class="form" data-submit="forgot" novalidate>${field('Email', 'resetEmail', { type: 'email', value: st.form.resetEmail ?? (String(st.form.id || '').includes('@') ? st.form.id : ''), placeholder: 'name@email.com', auto: 'email', max: 254 })}
        ${error('forgot')}${btn('Send reset link', null, { type: 'submit', busy: 'forgot' })}</form>`,

  reset: (s) =>
    html`<h3>Choose a new password</h3><p class="sub">${PASSWORD_HELP}</p>
    <form id="resetForm" class="form" data-submit="resetPassword" novalidate>${field('New password', 'newPw', { type: 'password', value: st.form.newPw, auto: 'new-password' })}${field('Type it again', 'newPw2', { type: 'password', value: st.form.newPw2, auto: 'new-password' })}
    ${error('reset')}${btn('Save new password', null, { type: 'submit', busy: 'reset' })}${s.dead ? html`<button type="button" class="link" data-on="sheet" data-arg="forgot">Send me a new link</button>` : ''}</form>`,

  units: () =>
    html`<h3>Your condo units</h3>
    <div class="opts">${(st.units || []).map((u) => html`<div class="opt ${u.id === st.unitId ? 'on' : ''}" style="cursor:default" data-key="${u.id}">
      <button style="display:flex;gap:12px;align-items:center;flex:1;text-align:left" data-on="pickUnit" data-arg="${u.id}" aria-pressed="${u.id === st.unitId}">${icon('building')}<span class="grow"><b>Unit ${u.unit_number}${u.tower ? ', ' + u.tower : ''}</b><small>${u.building}${u.floor ? `, floor ${u.floor}` : ''}</small></span>${u.id === st.unitId ? icon('check') : ''}</button>
      <button class="link" data-on="openUnit" data-arg="${u.id}" aria-label="Edit unit ${u.unit_number}">${icon('pencil')}</button>
      <button class="link" data-on="sheet" data-arg="removeUnit" data-id="${u.id}" aria-label="Remove unit ${u.unit_number}">${icon('x')}</button></div>`)}</div>
    <div class="stack">${btn('Add a unit', 'openUnit')}${btn('Close', 'closeSheet', { kind: 'secondary' })}</div>`,

  removeUnit: (s) => {
    const u = st.units?.find((x) => x.id === s.id);
    return html`<h3>Remove unit ${u?.unit_number || ''}?</h3><p class="sub">It won't be offered for new bookings. Bookings already made keep their address.</p>
      <div class="stack">${btn('Remove unit', 'removeUnit', { arg: s.id, kind: 'danger', busy: 'rmunit' })}${btn('Keep it', 'sheet', { arg: 'units', kind: 'secondary' })}</div>`;
  },

  unit: () => {
    const u = st.form.unit || {};
    return html`<h3>${u.id ? 'Edit your unit' : 'Add your condo unit'}</h3>
    <form id="unitForm" class="form" data-submit="saveUnit" novalidate>
      ${st.condos.length
        ? html`<label class="field"><span>Building</span><select data-bind="unit.building">${st.condos.map((c) => html`<option ${raw(c === u.building ? 'selected' : '')}>${c}</option>`)}</select></label>`
        : field('Building', 'unit.building', { value: u.building, max: 100 })}
      <div class="two">${field('Unit number', 'unit.unit_number', { value: u.unit_number, placeholder: '12B', max: 20 })}${field('Floor', 'unit.floor', { value: u.floor, placeholder: '12', max: 10 })}</div>
      ${field('Tower (optional)', 'unit.tower', { value: u.tower, placeholder: 'Tower 1', max: 40 })}
      ${field('Notes for Manong (optional)', 'unit.notes', { value: u.notes, placeholder: 'Gate 2, ask the guard', max: 200 })}
      ${error('unit')}${btn('Save unit', null, { type: 'submit', busy: 'unit' })}</form>`;
  },

  profile: () => {
    const p = st.form.profile || {};
    return html`<h3>Edit profile</h3><form id="profileForm" class="form" data-submit="saveProfile" novalidate>
      ${field('Full name', 'profile.name', { value: p.name, auto: 'name', max: 100 })}${field('Email', 'profile.email', { type: 'email', value: p.email, auto: 'email', max: 254 })}
      ${field('Mobile number', 'profile.mobile', { type: 'tel', value: p.mobile, auto: 'tel-national', max: 16 })}${error('profile')}${btn('Save', null, { type: 'submit', busy: 'profile' })}</form>`;
  },

  cancel: (s) =>
    html`<h3>Cancel this booking?</h3><p class="sub">Nothing is charged. Tell us why, if you like.</p>
    <div class="opts">${REASONS.map((r) => html`<button class="opt ${s.reason === r ? 'on' : ''}" aria-pressed="${s.reason === r}" data-on="pickReason" data-arg="${r}"><span class="grow"><b>${r}</b></span>${s.reason === r ? icon('check') : ''}</button>`)}</div>
    <div class="stack">${btn('Cancel booking', 'cancelBooking', { kind: 'danger', busy: 'cancel' })}${btn('Keep it', 'closeSheet', { kind: 'secondary' })}</div>`,

  backout: (s) =>
    html`<h3>${s.who} can't make it</h3><p class="sub">Your request is open again. Keep looking for another Manong, or cancel. Nothing is charged.</p>
    <div class="stack">${btn('Keep looking', 'keepLooking')}${btn('Cancel request', 'askCancel', { arg: s.id, kind: 'secondary' })}</div>`,

  pass: (s) => {
    const d = st.detail[s.id], a = d?.aide;
    return html`<h3>Lobby gate pass</h3><p class="sub">Show this to the guard at ${d?.booking.condo_name || 'your building'}.</p>
      <div class="pass">${d?.gate_pass ? html`<b class="code">${d.gate_pass}</b>` : ''}<span>Manong</span><b>${a?.full_name || '—'}</b><span>Booking</span><b>${d?.booking.code || ''}</b><span>Unit</span><b>${d?.booking.address || ''}</b></div>
      ${d?.gate_pass ? '' : html`<p class="sub">No pass code on file, so the guard checks ${first(a?.full_name) || 'his'} name against your booking.</p>`}
      ${btn('Done', 'closeSheet')}`;
  },

  news: () =>
    html`<h3>Updates</h3>${st.news.length
      ? html`<div class="opts">${st.news.map((n) => html`<a class="opt" href="${n.href}" data-key="${n.id}">${icon('bell')}<span class="grow"><b>${n.text}</b><small>${n.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span></a>`)}</div>`
      : html`<p class="sub">Booking updates show here while the app is open.</p>`}${btn('Close', 'closeSheet', { kind: 'secondary' })}`,
};
