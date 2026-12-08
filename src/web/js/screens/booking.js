// One booking, from the Manong queue to the rating, drawn as the original Find Your Manong, Live Manong
// Tracking, Order Summary, Salamat and cancelled screens. Which one shows follows the booking's status.
import { html, raw } from '../dom.js';
import { st } from '../state.js';
import { icon, i5, avatar, canopy, abtn } from '../ui.js';
import { SIZE, peso, stage, when, first, agreed, canCancel, OPEN, WORKING } from '../model.js';
import { map } from './book.js';

const PRAISE = [['⏰', 'Arrived on time'], ['🔧', 'Clean & thorough work'], ['💬', 'Courteous & polite'], ['💡', 'Helpful tips'], ['🛡️', 'Followed safety rules'], ['🏷️', 'Fair & honest pricing']];
const catName = (k) => st.catalog?.find((c) => c.key === k)?.name || k;
const tier = (b) => ({ CHECKUP: 'Quick Checkup', STANDARD: 'Standard Repair', MAJOR: 'Major Overhaul' })[b.service_type] || SIZE[b.service_type]?.name || '';
const loading = () => html`${canopy('Booking', '', { back: 'bookings' })}<div class="scroll"><div class="body f5skel"><div class="card"><i style="height:120px;width:100%"></i></div></div></div>`;

// The original frame name for a booking, for #app's data-s (main.js).
export function frameOf(id) {
  const b = st.detail[id]?.booking;
  if (!b) return 'a-finding';
  if (OPEN.includes(b.status)) return 'a-finding';
  if (b.status === 'Completed') return st.thanks?.id === id ? 'a-thanks' : 'a-summary';
  if (b.status === 'Cancelled') return 'a-cancelled';
  if (b.status === 'Declined') return 'a-nomanong5';
  return 'a-found';
}

const stars = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);
const manongRow = (a, extra = '') =>
  html`<div class="lrow">${avatar(a.full_name, 50)}<div style="flex:1"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:17px">${a.full_name}</b><span class="verified">${icon('shieldCheck')}Verified</span></div>
    <div style="font-size:12px;color:#555">${a.skills || 'Manong'} • ${Number(a.rating || 0).toFixed(1)}★ (${a.jobs_count || 0} jobs)</div>${extra}</div></div>`;

// Requested: Manongs who accept line up as offers; the resident picks one.
function finding(d) {
  const b = d.booking, id = b.id;
  const offers = d.offers.filter((o) => o.status === 'open');
  const later = b.booking_type === 'scheduled';
  return html`${canopy('Find Your Manong', later ? `Manongs accept for ${when(b)}. Pick one.` : 'Manongs who accept your request line up here. Pick one.', { back: 'bookings', cat: b.category })}
    <div class="scroll f5find" style="padding-bottom:110px">${map('inflow')}
      <div class="f5card f5status"><i></i><b>${offers.length ? `${offers.length} Manong${offers.length > 1 ? 's' : ''} ready` : 'Waiting for Manongs nearby...'}</b><span><small>Your price (minimum)</small><b>${peso(agreed(b))}</b></span></div>
      <div class="f5oh"><h2>Manong Queue</h2><span>${offers.length ? `${offers.length} Nearby` : 'Waiting'}</span></div>
      ${offers.length
        ? offers.map((o, i) => {
            const a = o.aide, counter = Number(o.price) > agreed(b), wait = st.busy === 'accept:' + o.id;
            return html`<article class="f5card f5offer ${counter ? 'ctr' : ''}" data-key="o-${o.id}">
              ${counter ? '' : html`<span class="match">${i5('ic-thumb')}${i === 0 ? 'First to accept' : 'Exact Match'}</span>`}
              <div class="who"><span class="ph">${avatar(a.full_name, 56)}${i5('ic-verified-badge', 'vb')}</span>
                <div class="grow"><div class="nm"><h3>${a.full_name}</h3>${counter ? html`<span class="tagc">Counter</span>` : ''}</div><small>${a.skills || 'Manong'}</small>
                  <p>${i5('ic-star-dark')}<b>${Number(a.rating || 0).toFixed(1)}</b><span>(${a.jobs_count || 0} jobs)</span></p></div></div>
              <div class="oprice">${i5(counter ? 'ic-counter' : 'ic-check-circle')}<span>${counter ? "Kuya's Counter Offer" : 'Accepted your offer'}</span><b>${peso(o.price)}</b></div>
              <div class="acts"><button class="no" data-on="decline" data-arg="${o.id}" aria-label="Decline ${first(a.full_name)}'s offer" ${raw(st.busy === 'decline:' + o.id ? 'disabled' : '')}>${i5('ic-x')}</button>
                <button class="yes" data-on="accept" data-arg="${o.id}" ${raw(wait ? 'disabled' : '')}>${wait ? 'Booking…' : `Accept ${first(a.full_name)} (${peso(o.price)})`}${i5('ic-arrow-brown')}</button></div></article>`;
          })
        : html`<p class="f5wait">Manongs nearby are reviewing your request. Those who accept show up here, first come first listed.</p>`}
      <button class="f5card f5warr" data-on="say" data-arg="If the same problem comes back within 7 days, your Manong returns and redoes the labor for free."><span class="ic">${i5('ic-warranty')}</span><span class="grow"><b>Manong Labor Warranty</b><small>Every booking covers 7-day labor back guarantee</small></span>${i5('ic-chev')}</button>
    </div>
    <div class="f5cta"><button class="f5stop" data-on="askCancel" data-arg="${id}">${i5('ic-x-big')}<span>Cancel Request</span></button></div>`;
}

// Booked, on the way, arrived, working, billing: the map with the Manong card in the sheet below.
function tracking(d) {
  const b = d.booking, a = d.aide, id = b.id, s = stage(b);
  const working = WORKING.includes(b.status);
  const head = working ? (b.status === 'Billing' ? 'Preparing your bill' : 'Manong is working') : s.label === 'Arrived' ? 'Manong has arrived' : s.label === 'On the way' ? 'Manong on the move' : 'Manong is booked';
  const eta = s.label === 'On the way' ? (b.eta_minutes != null ? `~ ${b.eta_minutes} mins` : 'On the way') : s.label === 'Arrived' ? 'At your building' : working ? 'On the job' : b.scheduled_for ? when(b) : 'Getting ready';
  const pct = { Booked: 0.2, Confirmed: 0.25, 'On the way': 0.6, Arrived: 1 }[s.label] ?? 1;
  return html`${canopy('Live Manong Tracking', 'Updates as your Manong heads over and works.', { back: 'bookings', cat: b.category })}
    ${map()}
    <div class="bsheet" style="max-height:min(480px, calc(100% - 150px))"><div class="grab"></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><div><h2>${head} <i></i></h2>
        <div style="color:#555;font-size:14px;margin-top:4px">${catName(b.category)} • ${tier(b)}</div></div>
        <span class="etapill">${icon('clock')}<span>${eta}</span></span></div>
      <div class="abar"><i style="transform:scaleX(${pct})"></i></div>
      ${a
        ? html`<div class="greybox">${manongRow(a, a.vehicle ? html`<div style="font-size:12px;color:var(--gcash)">${a.vehicle}</div>` : '')}
          <div class="twin"><button data-on="goTo" data-arg="b/${id}/chat">${icon('msg')}Chat Manong</button><button class="dark" data-on="call">${icon('phone')}Call Manong</button></div>
          ${working ? '' : html`<div class="lrow" style="border-top:1px solid #e3e3e3;padding-top:12px"><span class="ic">${icon('qr')}</span><div style="flex:1"><div style="font-size:11px;color:#555">Lobby Security Gate Pass</div><b style="letter-spacing:.04em">Tap to show the guard</b></div>
            <button class="smallbtn" data-on="sheet" data-arg="pass" data-id="${id}">${icon('qr')}Show QR</button></div>`}</div>`
        : ''}
      ${working ? bill(d) : html`<div class="greybox" style="margin:10px 0"><div class="lrow"><span class="ic">${icon('building')}</span><div><b style="font-size:14px">${b.address || 'Your unit'}</b><div style="font-size:12px;color:#555">${b.problem || (b.symptoms || []).join(', ') || 'No description'}</div></div></div></div>`}
      ${canCancel(b) ? html`<button class="agrey" data-on="askCancel" data-arg="${id}">${icon('x')}Cancel Booking</button>` : working ? html`<p class="small center" style="margin:10px 0 0">The job has started, so it can no longer be cancelled.</p>` : ''}
    </div>`;
}

function bill(d) {
  const b = d.booking;
  return html`<div class="greybox kv" style="margin:10px 0">
    <div><span>Agreed price</span><span>${peso(agreed(b))}</span></div>
    ${d.charges.map((c) => html`<div data-key="c-${c.id}"><span>${c.label}</span><span>${peso(c.amount)}</span></div>`)}
    ${b.report ? html`<div><span>Work done</span><span style="text-align:right;max-width:65%">${b.report}</span></div>` : ''}
    <div><span>${b.status === 'Completed' ? 'Total' : 'Total so far'}</span><b>${peso(d.total)}</b></div></div>`;
}

// Done: rate, see the bill, pay. Once rated, the stars stay and the buttons offer the next step.
function summary(d) {
  const b = d.booking, a = d.aide, id = b.id;
  const rated = b.rating || b.reviewed_at;
  const later = b.rating_skipped_at || st.skipped.has(id);
  const n = st.form.stars || 0, name = first(a?.full_name) || 'your Manong';
  const gcash = b.payment_method === 'gcash';
  const pay = b.payment_status === 'paid' ? `Paid by ${gcash ? 'GCash' : 'cash'}` : gcash ? (a?.phone ? `GCash to ${a.phone}` : 'GCash to your Manong (ask him for his number in chat)') : 'Cash, hand it over after the job';
  return html`<header class="ahead2"><button data-on="goBack" data-arg="bookings" aria-label="Close">${icon('arrowL')}</button><div class="grow"><h1>${icon('receipt')}Order Summary</h1><p>Service Completed • Invoice &amp; Review</p></div></header>
    <div class="scroll"><div class="body">
      <div class="status-pill">${icon('check', 'fill')}SERVICE COMPLETED • ${b.payment_status === 'paid' ? 'PAID' : gcash ? 'PAY BY GCASH' : 'PAY IN CASH'}</div>
      <section class="card center" style="padding:20px">
        <span style="display:inline-block">${avatar(a?.full_name, 72)}</span>
        <div style="margin-top:10px;font-size:15px">${a?.full_name || 'Your Manong'}</div>
        ${a ? html`<div style="font-size:14px;color:#555;margin:4px 0 14px">${a.skills || 'Manong'} • <span class="dur" style="display:inline-flex;font-size:13px">★ <b>${Number(a.rating || 0).toFixed(1)}</b> (${a.jobs_count || 0} jobs)</span></div>` : ''}
        ${rated
          ? html`<b style="font-size:15px">Your rating</b><div style="font-size:24px;color:#f5b301;margin:8px 0" aria-label="${b.rating} of 5 stars">${stars(b.rating || 0)}</div>${b.review ? html`<p class="small">“${b.review}”</p>` : ''}`
          : html`<b style="font-size:15px">How was Manong ${name}'s service?</b>
            <div class="stars" role="radiogroup" aria-label="Rating" style="margin:12px 0 8px">${[1, 2, 3, 4, 5].map((k) => html`<button class="${k <= n ? 'on' : ''}" role="radio" aria-checked="${n === k}" aria-label="${k} star${k > 1 ? 's' : ''}" data-on="rate" data-arg="${k}">${icon('star', 'fill')}</button>`)}</div>
            <b style="color:#7a5a00;font-size:15px">${n ? ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent!'][n] : 'Tap a star to rate'}</b>`}
      </section>
      ${rated || !n
        ? ''
        : html`<section class="card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:15px">${n >= 4 ? 'What went well?' : 'What could be better?'}</b><small style="color:#555">Select all that apply</small></div>
          <div class="achips">${PRAISE.map(([e, p]) => html`<button class="achip y ${(st.form.praise || []).includes(p) ? 'on' : ''}" data-on="togglePraise" data-arg="${p}" aria-pressed="${(st.form.praise || []).includes(p)}" data-key="${p}">${e} ${p}</button>`)}</div>
          <textarea class="abox" rows="3" data-bind="review" maxlength="500" placeholder="Tell us more about Manong ${name}'s service (optional)." aria-label="Review">${st.form.review || ''}</textarea></section>`}
      <section class="card">
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px"><span style="width:36px;height:36px;border-radius:50%;background:#eee;display:grid;place-items:center">${icon('receipt')}</span>
          <div style="flex:1"><b>Payment Summary</b><div style="font-size:11px;color:#555">Booking ID: ${b.code ? '#' + b.code : '—'}</div></div><b style="font-size:20px">${peso(d.total)}</b></div>
        <div class="kv"><div><span>Service Performed</span><span>${tier(b)}</span></div><div><span>Agreed price</span><span>${peso(agreed(b))}</span></div>
          ${d.charges.map((c) => html`<div data-key="c-${c.id}"><span>${c.label}</span><span>${peso(c.amount)}</span></div>`)}
          ${b.report ? html`<div><span>Work done</span><span style="text-align:right;max-width:65%">${b.report}</span></div>` : ''}
          <div><span>Location</span><span>${b.address || '—'}</span></div><div><span>Payment Method</span><span class="blue">${pay}</span></div></div>
        <button class="center" data-on="receipt" data-arg="${id}" style="display:flex;gap:6px;align-items:center;justify-content:center;width:100%;margin-top:16px;color:#555">${icon('download')}View or print e-receipt</button>
      </section>
    </div></div>
    <div class="afoot f5foot f5sub">${rated
      ? html`${abtn('Book this again', 'rebook', { arg: id })}<button class="f4txt" data-on="goTab" data-arg="home">Back to home</button>`
      : html`${abtn('Submit Rating & Done', 'submitReview', { busy: 'review' })}${later ? '' : html`<button class="f4txt" data-on="rateLater">Skip for now</button>`}`}</div>`;
}

function thanks(d) {
  const b = d.booking, a = d.aide;
  return html`<div class="f4thx"><div class="f4thxtop"><img src="assets/illo-manong.png" alt="" /></div>
    <div class="f4thxsheet"><small class="f4kick">Job complete</small><h1>Salamat${st.user ? `, ${first(st.user.full_name)}` : ''}</h1><p>${first(a?.full_name) || 'Your Manong'} finished your ${tier(b).toLowerCase()} job. Your rating helps him get more jobs.</p>
      <div class="kv"><div><span>Manong</span><span>${a?.full_name || '—'}</span></div><div><span>Your rating</span><span>${stars(b.rating || 0)}</span></div><div><span>Total to pay</span><b>${peso(d.total)}</b></div></div>
      ${abtn('Back to home', 'goTab', { arg: 'home' })}<button class="f4txt" data-on="receipt" data-arg="${b.id}">${icon('download')}View or print e-receipt</button></div></div>`;
}

function cancelled(d) {
  const b = d.booking, a = d.aide;
  const reason = b.cancel_reason && b.cancel_reason !== 'Other' ? b.cancel_reason : 'Cancelled before the job started';
  return html`<header class="ahead2"><button data-on="goBack" data-arg="bookings" aria-label="Close">${icon('arrowL')}</button><div class="grow"><h1>${icon('receipt')}Order Summary</h1><p>Service Cancelled • Details</p></div></header>
    <div class="scroll"><div class="body f5cx">
      <div class="status-pill">${i5('ic-x-status')}SERVICE CANCELLED • NO CHARGE</div>
      <section class="f5rc"><div class="top"><span class="ic">${i5('ic-refund')}</span><div class="grow"><b>Payment</b><small>Booking ID: ${b.code ? '#' + b.code : '—'}</small></div><div class="amt"><b>₱0.00</b><span>NOT CHARGED</span></div></div>
        <dl><div><dt>Service Requested</dt><dd class="s">${tier(b)} (${catName(b.category)})</dd></div><div><dt>Your price</dt><dd>${peso(agreed(b))}</dd></div>
          <div><dt>Cancellation Fee</dt><dd><span class="waived">₱0.00 (Waived)</span></dd></div><div><dt>Requested</dt><dd>${when(b)}</dd></div>
          <div class="why"><dt>Cancellation Reason</dt><dd>${reason}</dd></div></dl></section>
      ${a ? html`<section class="f5rc mid"><span class="av">${avatar(a.full_name, 52)}<i>${i5('ic-x-white')}</i></span><b class="nm">${a.full_name}</b>
        <p class="meta">${a.skills || 'Manong'} <span>•</span> <span class="rt">${i5('ic-star-amber')}${Number(a.rating || 0).toFixed(1)} (${a.jobs_count || 0} jobs)</span></p>
        <div class="wallet">${i5('ic-wallet-ok')}<p><b>Wallet Protection:</b> No cancellation penalty was charged.</p></div></section>` : ''}
    </div></div>
    <div class="f5cfoot"><button class="again" data-on="rebook" data-arg="${b.id}">${i5('ic-rebook')}Make Another Booking</button><button class="hm" data-on="goTab" data-arg="home">Back to Home</button></div>`;
}

function declined(d) {
  const b = d.booking;
  return html`${canopy('No Manong Available', "Your request is closed and you won't be charged.", { back: 'bookings', cat: b.category })}
    <div class="scroll" style="margin-top:-12px;padding-top:12px"><div class="body"><section class="card"><p style="margin:0;font-size:15px;line-height:1.45">No Manong nearby could take your ${b.booking_type === 'scheduled' ? 'chosen time' : 'service request right now'}. Try again in a little while, or schedule it for later.</p></section></div></div>
    <div class="afoot">${abtn('Book this again', 'rebook', { arg: b.id })}<button class="agrey" data-on="goTab" data-arg="home">Back to Home</button></div>`;
}

export function booking(id) {
  const d = st.detail[id];
  if (!d) return loading();
  const f = frameOf(id);
  return f === 'a-finding' ? finding(d) : f === 'a-found' ? tracking(d) : f === 'a-summary' ? summary(d) : f === 'a-thanks' ? thanks(d) : f === 'a-cancelled' ? cancelled(d) : declined(d);
}

// Chat with the booked Manong, in the original bubbles and message bar.
export function chat(id) {
  const d = st.detail[id];
  if (!d) return loading();
  const a = d.aide, closed = ['Cancelled', 'Declined', 'Completed'].includes(d.booking.status);
  return html`<div class="chatscreen" style="display:flex;flex-direction:column;height:100%">
    ${canopy(a ? a.full_name : 'Messages', `${catName(d.booking.category)} • ${when(d.booking)}`, { back: `b/${id}` })}
    <div class="chat" id="chatLog" data-stick>
      ${d.messages.map((m) => html`<div class="bubble ${m.sender === 'resident' ? 'me' : 'them'} ${m.pending ? 'pending' : ''}" data-key="${m.id}">${m.type === 'IMAGE' ? (m.image_url ? html`<a href="${m.image_url}" target="_blank" rel="noopener"><img src="${m.image_url}" alt="Photo" /></a>` : 'Photo') : m.body}<time>${new Date(m.created_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</time></div>`)}
      ${d.messages.length ? '' : html`<p class="empty">${a ? `Say hi to ${first(a.full_name)}, or tell him how to get in.` : 'Chat opens once a Manong is booked.'}</p>`}
    </div>
    ${a && !closed
      ? html`<form class="chatbar" data-submit="sendMessage">
          <label aria-label="Send a photo">${icon('camera')}<input type="file" accept="image/*" data-change="sendPhoto" /></label>
          <input data-bind="chat" value="${st.form.chat || ''}" maxlength="500" placeholder="Message ${a ? first(a.full_name) : ''}" aria-label="Message" autocomplete="off" />
          <button type="submit" aria-label="Send" ${raw(String(st.form.chat || '').trim() ? '' : 'disabled')}>${icon('send')}</button></form>`
      : html`<p class="small center" style="padding:12px 16px 24px">${closed ? 'This job is closed, so the chat is read only.' : ''}</p>`}
  </div>`;
}
