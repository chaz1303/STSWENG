// Booking a Manong in three steps, drawn as the original Choose Your Service, Tell Manong What Happened
// and Confirm Your Booking screens (flow5.css). The draft lives in st.draft; actions.js changes it.
import { html, raw } from '../dom.js';
import { st, newDraft } from '../state.js';
import { icon, i5, canopy } from '../ui.js';
import { SYMPTOMS, duration, peso, days, slots, timeLabel } from '../model.js';
import { base, offerOf } from '../actions.js';

// The original tier cards' names and lines.
const TIER = {
  CHECKUP: { name: 'Quick Checkup', what: 'Inspection or a very small fix', badge: 'CHEAPEST DEAL' },
  STANDARD: { name: 'Standard Repair', what: 'Typical repairs', badge: 'MOST POPULAR', note: 'Includes standard tools' },
  MAJOR: { name: 'Major Overhaul', what: 'Installation or longer work', from: true, note: 'Parts billed at official receipt' },
};
const BACK = (k) => ['home', `book/${k}`, `book/${k}/details`];
const unitOf = () => st.units?.find((u) => u.id === st.unitId);
const unitShort = (u) => `Unit ${u.unit_number}${u.tower ? ', ' + u.tower : ''}`;
const foot = (cta) => html`<div class="afoot f5foot">${cta}<p class="small center" style="margin:0">Need tools or ladder? Manong arrives fully equipped.</p></div>`;

const ready = (cat) => {
  const c = st.catalog?.find((x) => x.key === cat);
  if (c && (!st.draft || st.draft.cat !== cat)) st.draft = newDraft(cat);
  return c;
};

// Where Manong goes: the saved unit, or a prompt to add one (log in first for guests).
function addrCard() {
  const u = unitOf();
  const on = !st.user ? 'goTo' : st.units?.length ? 'sheet' : 'openUnit';
  const arg = !st.user ? 'login' : 'units';
  return html`<div class="card"><button class="addr" data-on="${on}" data-arg="${arg}"><span class="ic">${icon('building')}</span><span class="grow"><b>${u ? unitShort(u) : st.user ? 'Add your condo unit' : 'Log in to add your unit'}</b><small>${u ? u.building : 'Tap to add where Manong should go'}</small></span>${icon('pencil')}</button></div>`;
}

export function size(catKey) {
  const cat = ready(catKey);
  if (!cat) return loading();
  const d = st.draft;
  return html`${canopy('Choose Your Service', 'Transparent Manong pricing with no surprise charges.', { back: BACK(catKey)[0], cat: catKey })}
    <div class="scroll" style="margin-top:-12px;padding-top:12px"><div class="body" role="radiogroup" aria-label="Service">
      ${addrCard()}
      ${cat.services.map((s) => {
        const t = TIER[s.service_type] || { name: s.service_type, what: '' }, on = d.type === s.service_type;
        return html`<button class="card tier ${on ? 'on' : ''}" role="radio" aria-checked="${on}" data-on="setType" data-arg="${s.service_type}" data-key="${s.service_type}">
          <span class="aradio"></span><div class="t"><b>${t.name}</b><span class="dur">${icon('clock')}${duration(s)}</span></div>
          <p>${t.what}</p>${t.badge ? html`<span class="badge">${icon('star', 'fill')}${t.badge}</span>` : ''}
          <div class="price"><b>${peso(s.base_price)}${t.from ? '+' : ''}</b>${t.from ? 'Starting price' : 'Fixed base'}${t.note ? html`<small>${t.note}</small>` : ''}</div></button>`;
      })}
    </div></div>
    ${foot(html`<button class="abtn center" data-on="goTo" data-arg="book/${catKey}/details">Add Details</button>`)}`;
}

export function details(catKey) {
  const cat = ready(catKey);
  if (!cat) return loading();
  const d = st.draft;
  const tile = (label, ico, capture) =>
    html`<label class="ptile" data-key="add-${label}"><input type="file" accept="image/*" ${raw(capture ? 'capture="environment"' : 'multiple')} data-change="addPhotos" /><span class="disc ${capture ? '' : 'g'}">${icon(ico)}</span>${label}</label>`;
  return html`${canopy('Tell Manong What Happened', 'Quick details mean the right tools on the first trip!', { back: BACK(catKey)[1], cat: catKey })}
    <div class="scroll" style="margin-top:-12px;padding-top:12px"><div class="body">
      <section class="card" id="descCard"><div class="sectitle"><span class="num">1</span>Problem Description</div>
        <textarea class="abox" rows="2" maxlength="300" data-bind="draft.problem" placeholder="e.g. kitchen pipe" aria-label="Problem description">${d.problem}</textarea>
        <div class="cnt"><span>${d.problem.length}</span> / 300 characters</div>
        <div class="hint">${icon('info')}Tap to add common symptoms:</div>
        <div class="achips">${(SYMPTOMS[catKey] || []).map((s) => html`<button class="achip ${d.symptoms.includes(s) ? 'on' : ''}" data-on="toggleSymptom" data-arg="${s}" aria-pressed="${d.symptoms.includes(s)}" data-key="${s}">${s}</button>`)}</div>
      </section>
      <section class="card"><div class="sectitle"><span class="num">2</span>Photos of the Issue<span class="tagpill">${d.photos.length} / 3 Added</span></div>
        <p class="small">Add photos (optional, up to 3) to help your Manong diagnose faster and bring the right parts.</p>
        <div class="photos">
          ${d.photos.map((p, i) => html`<div class="ptile has" data-key="${p.url}"><img src="${p.url}" alt="Photo ${i + 1} of the problem" /><button data-on="removePhoto" data-arg="${i}" aria-label="Remove photo ${i + 1}">${icon('x')}</button></div>`)}
          ${d.photos.length < 3 ? html`${tile('Take Photo', 'camera', true)}${d.photos.length < 2 ? tile('Upload', 'image', false) : ''}` : ''}
        </div>
      </section>
      <section class="card"><div class="sectitle"><span class="num">3</span>Notes for Manong<span class="tagpill">Optional</span></div>
        <textarea class="abox" rows="2" maxlength="120" data-bind="draft.notes" placeholder="e.g. please call before coming up" aria-label="Notes for Manong">${d.notes}</textarea>
      </section>
    </div></div>
    ${foot(html`<button class="abtn center" data-on="toConfirm">Review Booking</button>`)}`;
}

// The map card the original drew above Confirm and the queue: a still map with the resident's pin.
export const map = (cls = '') => {
  const u = unitOf();
  return html`<div class="f5map ${cls}"><img class="m" src="assets/f5/map.png" alt="" />${i5('radar', 'r')}<i class="ring"></i>
    <span class="mpin"><span>${i5('ic-pin-person')}</span></span><span class="tag">${i5('ic-pin-red')}${u ? unitShort(u) : 'Add your condo unit'}</span></div>`;
};

export function confirm(catKey) {
  const cat = ready(catKey);
  if (!cat) return loading();
  const d = st.draft;
  const u = unitOf();
  const svc = cat.services.find((s) => s.service_type === d.type) || cat.services[0];
  const t = TIER[d.type] || { name: d.type };
  const offer = offerOf(d), b = base(d);
  const ds = days();
  const at = d.at ? new Date(d.at) : null;
  const whenText = d.when === 'now' ? `Now • Today, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : at ? `${at.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} • ${timeLabel(at)}` : 'Pick a day and time';
  const problem = d.problem.trim() || d.symptoms.join(', ');
  const busy = st.busy === 'book';
  return html`${canopy('Confirm Your Booking', 'Double check your details to ensure a seamless visit.', { back: BACK(catKey)[2], cat: catKey })}
    ${map()}
    <div class="f5sheet"><div class="grab"></div><div class="scroll">
      <section class="f5card f5sum">
        <div class="row top"><span class="ic">${i5('ic-tools')}</span><div class="grow"><small>Service scope</small><b class="big">${t.name} (${duration(svc)})</b><p>Includes ${(t.what || '').toLowerCase()}</p></div>${i5('ic-verified', 'ver')}</div>
        <hr /><div class="row"><span class="ic">${i5('ic-calendar')}</span><div class="grow"><small>When</small><b>${whenText}</b></div></div>
        <div class="tips" role="radiogroup" aria-label="When" style="margin:10px 0 2px 44px"><button class="${d.when === 'now' ? 'on' : ''}" role="radio" aria-checked="${d.when === 'now'}" data-on="setWhen" data-arg="now">Now</button><button class="${d.when === 'later' ? 'on' : ''}" role="radio" aria-checked="${d.when === 'later'}" data-on="setWhen" data-arg="later">Schedule for later</button></div>
        ${d.when === 'later'
          ? html`<div class="f4dates" role="radiogroup" aria-label="Day">${ds.map((day, i) => {
              const off = !slots(day).length;
              return html`<button class="f4date ${d.day === i ? 'on' : ''}" role="radio" aria-checked="${d.day === i}" data-on="setDay" data-arg="${i}" ${raw(off ? 'disabled' : '')} data-key="d${i}"><small>${(i === 0 ? 'Today' : day.toLocaleDateString('en-US', { weekday: 'short' })).toUpperCase()}</small><b>${day.getDate()}</b></button>`;
            })}</div>
            <div class="f4times" role="radiogroup" aria-label="Time">${slots(ds[d.day]).map((x) => html`<button class="f4time ${d.at === x.toISOString() ? 'on' : ''}" role="radio" aria-checked="${d.at === x.toISOString()}" data-on="setTime" data-arg="${x.toISOString()}" data-key="${x.toISOString()}">${timeLabel(x)}</button>`)}</div>`
          : ''}
        <hr /><div class="row top"><span class="ic">${i5('ic-where')}</span><div class="grow"><small>Where</small><b>${u ? unitShort(u) : st.user ? 'No unit yet' : 'Added after you log in'}</b>${u ? html`<p>${u.building}</p>` : ''}</div>
          ${st.user ? html`<button class="ed" data-on="${st.units?.length ? 'sheet' : 'openUnit'}" data-arg="units" aria-label="Edit address details">${i5('ic-pencil')}</button>` : ''}</div>
      </section>
      <section class="f5card f5sum"><div class="row top"><span class="ic">${i5('ic-info')}</span><div class="grow"><small>The problem</small><b>${problem || 'No description'}</b>${d.photos.length ? html`<p>${d.photos.length} photo${d.photos.length > 1 ? 's' : ''} added</p>` : ''}</div>
        <button class="ed" data-on="goTo" data-arg="book/${catKey}/details" aria-label="Edit the problem details">${i5('ic-pencil')}</button></div></section>
      <section class="f5card f5fare stepper">
        <div class="hd"><div><small>Your price (minimum payment)</small><p>Fixed base price: ${peso(b)}</p></div>${offer > b ? html`<span class="rate">${i5('ic-bolt')}${peso(offer - b)} over base</span>` : ''}</div>
        <div class="step"><button data-on="nudgeOffer" data-arg="-10" aria-label="Lower by ₱10" ${raw(offer <= b ? 'disabled' : '')}>${i5('ic-minus')}</button>
          <div><b aria-live="polite">${peso(offer)}</b><small>${t.name}</small></div>
          <button data-on="nudgeOffer" data-arg="10" aria-label="Raise by ₱10">${i5('ic-plus')}</button></div>
        <div class="chips">${[b, b + 50, b + 100].map((v) => html`<button class="${offer === v ? 'on' : ''}" data-on="nudgeOffer" data-arg="=${v}" aria-pressed="${offer === v}">${peso(v)}</button>`)}</div>
      </section>
      <section class="f5card f5pay"><small>Payment method</small>
        <div class="opts2" role="radiogroup" aria-label="Payment method">${[['gcash', 'GCash', 'Cashless & Direct'], ['cash', 'Cash on Hand', 'Pay after service']].map(([k, l, s]) => html`<button class="${d.pay === k ? 'on' : ''}" data-on="setPay" data-arg="${k}" role="radio" aria-checked="${d.pay === k}"><i></i><span><b>${l}</b><small>${s}</small></span></button>`)}</div></section>
      <div class="f5note">${i5('ic-info')}<p>Verified Manongs nearby who accept your price join a queue, and you pick one. Parts or extra work your Manong logs after the job are added to your bill.</p></div>
      <button class="f5go ${busy ? 'is-busy' : ''}" data-on="submitBooking" ${raw(busy ? 'disabled' : '')}>${i5('ic-search-person')}<span>${st.user ? (busy ? 'Sending…' : 'Find Your Manong') : 'Log in to send'}</span><b>${peso(offer)}</b>${i5('ic-arrow-gold')}</button>
    </div></div>`;
}

const loading = () =>
  html`${canopy(st.catalog ? "That service isn't offered" : 'Loading…', '', { back: 'home' })}<div class="scroll"><div class="body f5skel"><div class="card"><i style="height:60px;width:100%"></i></div><div class="card"><i style="height:60px;width:100%"></i></div></div></div>`;
