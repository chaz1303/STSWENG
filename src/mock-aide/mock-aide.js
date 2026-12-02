// Mock aide side: act as one Manong and answer requests through /api/mock-aide. Take the resident's
// request to join its queue (no counter offers: the resident's price is the minimum, settled after
// the job), get notified of new requests for your services, then for the job you win: on the way / arrived, chat (text or
// photos), start, billing (log extra charges after the job), finish, or back out. Finishing needs no approval from the resident. Refreshes every 4 seconds without losing what you are typing.
// "Manage Manongs" adds test Manongs and sets their services, accredited condos and active flag.
// Follows Team 2's aide stories where they touch the resident: availability for on-demand work and
// working hours (A04, A05, A19), pass or leave a queue (A08), no double booking (A10), a report of
// the work before billing (A14), void a mistaken charge (A13), the bill before finishing (A16), his
// jobs and earnings (A17, A18), and notifications (A20).
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const peso = (n) => (n == null ? '—' : `₱${Number(n).toLocaleString('en-PH')}`);
const at = (t) =>
  t ? new Date(t).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const DONE = ['Completed', 'Declined', 'Cancelled'];
const OPEN = ['Requested', 'Pending Confirmation'];
const ASSIGNED = ['Accepted', 'Confirmed'];
const PROGRESS = { on_the_way: 'On the way', arrived: 'Arrived' };
let catalog = {};
let aides = [];
let condos = [];
let last = [];
let jobs = []; // the acting Manong's jobs and queue entries (A17, A18)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HELD = ['Accepted', 'Confirmed', 'In Progress', 'Billing'];

const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
  },
};
const me = () => aides.find((a) => a.id === $('aide').value && a.is_active);
// Requests he passed on (A08): hidden for him only, kept in this browser.
const passedKey = () => `mj_mock_passed:${$('aide').value}`;
const passed = () => new Set(JSON.parse(store.get(passedKey()) || '[]'));
function setPassed(id, on) {
  const p = passed();
  if (on) p.add(id);
  else p.delete(id);
  store.set(passedKey(), JSON.stringify([...p]));
}
// Whether this open request is for him: his service, a condo he is accredited at, not passed on,
// and (on demand) while he is available. The server also checks his hours and clashing jobs.
const forMe = (b, aide) =>
  OPEN.includes(b.status) &&
  !b.aide_id &&
  aide.categories.includes(b.category) &&
  aide.condos.includes(b.condo_id) &&
  !passed().has(b.id) &&
  (b.booking_type === 'scheduled' || aide.availability?.on_demand !== false);

// The mock aide password (MOCK_AIDE_KEY on the server), kept for this browser tab only.
let key = (() => {
  try {
    return sessionStorage.getItem('mj_mock_aide_key') || '';
  } catch {
    return '';
  }
})();
function askKey() {
  key = prompt('Mock aide password') || '';
  try {
    sessionStorage.setItem('mj_mock_aide_key', key);
  } catch {
    /* private mode: asked again on reload */
  }
}

async function api(method, path, body) {
  if (path.startsWith('/mock-aide') && !key)
    throw new Error('Enter the mock aide password: click Refresh.');
  const raw = body instanceof Blob; // a chat photo
  const r = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': raw ? body.type : 'application/json', 'X-Mock-Aide-Key': key },
    body: raw ? body : body && JSON.stringify(body),
  });
  const data = r.status === 204 ? {} : await r.json();
  if (r.status === 401) {
    key = ''; // stop the 4-second refresh from retrying a wrong password
    throw new Error('Wrong password. Click Refresh to try again.');
  }
  if (!r.ok) {
    const f = data.error?.fields;
    throw new Error((f && Object.values(f)[0]) || data.error?.message || r.statusText);
  }
  return data;
}

function duration(b) {
  const s = catalog[b.category]?.services.find((x) => x.service_type === b.service_type);
  if (!s) return '';
  if (!s.max_minutes) return `${s.min_minutes}+ min`;
  return s.min_minutes === s.max_minutes
    ? `${s.min_minutes} min`
    : `${s.min_minutes}–${s.max_minutes} min`;
}
const aideName = (id) => aides.find((a) => a.id === id)?.full_name ?? 'A Manong';
const btn = (act, label, cls = 'go', extra = '') =>
  `<button class="${cls}" data-act="${act}" ${extra}>${esc(label)}</button>`;

// What the acting Manong can do with this booking right now.
function controls(b, aide) {
  const mineOffer = b.offers.find((o) => o.aide_id === aide?.id);
  if (!aide) return '<p class="muted">Pick who you are acting as.</p>';
  if (OPEN.includes(b.status) && !b.aide_id) {
    const asked = b.price_offer ?? b.base_price;
    // Only your own services and accredited condos (the server checks too). Accepting joins the queue
    // at the resident's price; the resident picks one Manong from it.
    const answer = mineOffer
      ? `<p>You're <b>#${queuePos(b, mineOffer)}</b> in the queue (${esc(mineOffer.status)}). The resident picks who to book.</p>${mineOffer.status === 'open' ? `<div class="row">${btn('leave', 'Leave the queue', 'warn')}</div>` : ''}`
      : passed().has(b.id)
        ? `<p class="muted">You passed on this request. ${btn('unpass', 'Undo', '')}</p>`
        : !aide.categories.includes(b.category)
          ? `<p class="muted">Not one of your services (${esc(aide.categories.join(', '))}).</p>`
          : !aide.condos.includes(b.condo_id)
            ? `<p class="muted">You aren't accredited at ${esc(b.condo_name)}.</p>`
            : b.booking_type !== 'scheduled' && aide.availability?.on_demand === false
              ? '<p class="muted">You\'re unavailable for on-demand work (see My availability).</p>'
              : `<div class="row">${btn('offer', `Accept job (${peso(asked)} minimum)`)}${btn('pass', 'Decline (pass)', '')}</div>`;
    return `${answer}<div class="row">${btn('decline', 'Close: nobody can take it', 'warn')}</div>`;
  }
  if (b.aide_id && b.aide_id !== aide.id)
    return `<p class="muted">Booked by ${esc(aideName(b.aide_id))}.</p>`;
  if (b.aide_id !== aide.id) return '';
  let h = '';
  if (ASSIGNED.includes(b.status))
    h += `<div class="row"><input type="number" min="0" max="600" data-key="${b.id}:eta" placeholder="ETA min" aria-label="Minutes away" />
      ${btn('way', 'On the way')}${btn('arrived', 'Arrived')}${btn('start', 'Start job')}${btn('withdraw', 'Cancel job (back out)', 'warn')}</div>`;
  // Billing: after the work, log parts and extra work, then finish. The resident doesn't approve them.
  if (b.status === 'In Progress' || b.status === 'Billing')
    h += `<div class="row"><input type="text" class="grow" maxlength="80" data-key="${b.id}:label" placeholder="Part or material" aria-label="Charge item" />
      <input type="number" min="1" data-key="${b.id}:amount" placeholder="₱" aria-label="Charge amount in pesos" />${btn('charge', 'Add charge', '')}</div>`;
  // A14: a report of the work is required before billing; the resident gets it as the job's record.
  if (b.status === 'In Progress')
    h += `<div class="row"><textarea class="grow" rows="2" maxlength="500" data-key="${b.id}:report" placeholder="What you did (required, shown to the resident)" aria-label="Work report"></textarea></div>
      <div class="row">${btn('bill', 'Work done: go to billing')}</div>`;
  // A16: the bill he is about to finish with.
  if (b.status === 'Billing') {
    const extra = b.charges.filter((c) => c.status === 'approved');
    const sum = extra.reduce((a, c) => a + c.amount, 0);
    h += `<h3>Bill</h3><dl><dt>Service</dt><dd>${peso(b.agreed_price)}</dd><dt>Extra charges</dt><dd>${peso(sum)} (${extra.length})</dd><dt>Total</dt><dd><b>${peso((b.agreed_price ?? 0) + sum)}</b></dd></dl>
      <div class="row">${btn('done', 'Finish job')}</div>`;
  }
  // Once he has the money (cash or GCash, as the resident chose), the resident's app shows Paid.
  if (b.status === 'Completed')
    h +=
      b.payment_status === 'paid'
        ? '<p>Paid ✓</p>'
        : `<div class="row">${btn('paid', `Mark paid (${peso(b.total_amount)} by ${b.payment_method === 'gcash' ? 'GCash' : 'cash'})`)}</div>`;
  if (!DONE.includes(b.status) || b.status === 'Completed')
    h += `<h3>Chat with ${esc(b.resident_name)}</h3>
      <div class="chat">${
        b.messages
          .filter((m) => m.aide_id === aide.id)
          .map(
            (m) =>
              `<span class="bubble ${m.sender}">${
                m.type === 'IMAGE'
                  ? m.image_url
                    ? `<a href="${esc(m.image_url)}" target="_blank" rel="noopener"><img src="${esc(m.image_url)}" alt="Photo" /></a>`
                    : '<i>Photo (no link: storage not set up)</i>'
                  : esc(m.body)
              }</span>`,
          )
          .join('') || '<span class="muted">No messages yet.</span>'
      }</div>
      <div class="row"><input type="text" class="grow" maxlength="500" data-key="${b.id}:chat" placeholder="Message" aria-label="Message to resident" />${btn('send', 'Send', '')}${btn('photo', 'Photo', '')}</div>`;
  return h;
}

function card(b, aide) {
  const cat = catalog[b.category];
  const svc = cat?.services.find((s) => s.service_type === b.service_type);
  const when = b.scheduled_for
    ? new Date(b.scheduled_for).toLocaleString('en-PH')
    : 'Now (on demand)';
  const status = `${b.status}${b.aide_status && ASSIGNED.includes(b.status) ? ` · ${PROGRESS[b.aide_status]}${b.eta_minutes != null ? ` (${b.eta_minutes} min)` : ''}` : ''}`;
  const offers = b.offers.length
    ? `<h3>Queue</h3><ol>${b.offers
        .map(
          (o) =>
            `<li>${esc(aideName(o.aide_id))} <span class="muted">(${esc(o.status)})</span></li>`,
        )
        .join('')}</ol>`
    : '';
  // Voided charges stay listed, struck out; the booked Manong can void one until the job is finished.
  const canVoid = aide && b.aide_id === aide.id && ['In Progress', 'Billing'].includes(b.status);
  const charges = b.charges.length
    ? `<h3>Extra charges</h3><ul>${b.charges
        .map((c) =>
          c.status === 'void'
            ? `<li><s>${esc(c.label)}: ${peso(c.amount)}</s> <span class="muted">(void)</span></li>`
            : `<li>${esc(c.label)}: ${peso(c.amount)} ${canVoid ? btn('void', 'Void', 'warn', `data-charge="${esc(c.id)}"`) : ''}</li>`,
        )
        .join('')}</ul>`
    : '';
  // Photos the resident added to the request (U04), as short-lived signed links.
  const photos = (b.attachments ?? []).length
    ? `<h3>Photos from the resident</h3><div class="row">${b.attachments
        .map((a) =>
          a.image_url
            ? `<a href="${esc(a.image_url)}" target="_blank" rel="noopener"><img src="${esc(a.image_url)}" alt="Request photo" style="max-width:120px;max-height:120px;border-radius:8px" /></a>`
            : '<i>Photo (no link: storage not set up)</i>',
        )
        .join('')}</div>`
    : '';
  // Who changed the status, from usr_booking_status_history.
  const who = (h) =>
    h.changed_by_role === 'resident'
      ? b.resident_name
      : h.changed_by_role === 'aide'
        ? aideName(h.changed_by_id)
        : h.changed_by_role;
  const history = (b.history ?? []).length
    ? `<h3>Status history</h3><ol class="history">${b.history
        .map(
          (h) =>
            `<li><span class="muted">${esc(at(h.changed_at))}</span> ${h.from_status ? `${esc(h.from_status)} → ` : ''}<b>${esc(h.to_status)}</b> <span class="muted">by ${esc(who(h))}</span></li>`,
        )
        .join('')}</ol>`
    : '';
  return `<article data-id="${esc(b.id)}">
    <div class="top"><b>${esc(cat?.name ?? b.category)}, ${esc(svc?.label ?? b.service_type)}</b>
      <span class="status">${esc(status)}</span></div>
    <dl>
      <dt>Resident</dt><dd>${esc(b.resident_name)} · ${esc(b.resident_mobile)}</dd>
      <dt>Condo</dt><dd>${esc(b.condo_name)}${b.unit_label ? ` · ${esc(b.unit_label)}` : ''}</dd>
      <dt>Where</dt><dd>${esc(b.address)}${b.unit_notes ? `<br /><small>${esc(b.unit_notes)}</small>` : ''}</dd>
      <dt>When</dt><dd>${esc(when)}</dd>
      ${b.cancel_reason ? `<dt>Cancel reason</dt><dd>${esc(b.cancel_reason)}</dd>` : ''}
      <dt>Problem</dt><dd>${esc(b.problem) || '—'}</dd>
      <dt>Symptoms</dt><dd>${esc((b.symptoms ?? []).join(', ')) || '—'}</dd>
      <dt>Duration</dt><dd>${esc(duration(b)) || '—'}</dd>
      <dt>Base price</dt><dd>${peso(b.base_price)}</dd>
      <dt>Their offer</dt><dd>${peso(b.price_offer)}</dd>
      ${b.preferred_aide_id ? `<dt>Asked for</dt><dd>${esc(aides.find((a) => a.id === b.preferred_aide_id)?.full_name ?? 'a Manong from before')}</dd>` : ''}
      ${b.agreed_price != null ? `<dt>Agreed</dt><dd><b>${peso(b.agreed_price)}</b> with ${esc(b.aide?.full_name)}</dd>` : ''}
      ${b.total_amount != null ? `<dt>Total</dt><dd>${peso(b.total_amount)} <small class="muted">agreed + extra charges</small></dd>` : ''}
      ${b.report ? `<dt>Work report</dt><dd>${esc(b.report)}</dd>` : ''}
      ${b.started_at ? `<dt>Started</dt><dd>${esc(at(b.started_at))}</dd>` : ''}
      ${b.completed_at ? `<dt>Finished</dt><dd>${esc(at(b.completed_at))}</dd>` : ''}
      ${b.status === 'Completed' ? `<dt>Payment</dt><dd>${b.payment_status === 'paid' ? 'Paid' : 'Not paid yet'}</dd>` : ''}
      ${b.rating ? `<dt>Review</dt><dd>${'★'.repeat(b.rating)}${b.review ? `<br /><small>${esc(b.review)}</small>` : ''}</dd>` : ''}
    </dl>${photos}${offers}${charges}${history}${controls(b, aide)}
  </article>`;
}

function render() {
  const aide = me();
  // Keep typed values and focus across the re-render.
  const typed = {};
  document.querySelectorAll('[data-key]').forEach((el) => (typed[el.dataset.key] = el.value));
  const focus = document.activeElement?.dataset?.key;
  let shown = last;
  if ($('open').checked)
    shown = shown.filter(
      (b) => !DONE.includes(b.status) || (b.status === 'Completed' && !b.reviewed_at),
    );
  if ($('mine').checked && aide)
    shown = shown.filter(
      (b) => forMe(b, aide) || b.aide_id === aide.id || b.offers.some((o) => o.aide_id === aide.id),
    );
  $('list').innerHTML = shown.map((b) => card(b, aide)).join('') || '<p>No bookings.</p>';
  document.querySelectorAll('[data-key]').forEach((el) => {
    if (typed[el.dataset.key]) el.value = typed[el.dataset.key];
  });
  if (focus) document.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  const chat = document.querySelectorAll('.chat');
  chat.forEach((c) => (c.scrollTop = c.scrollHeight));
  renderJobs();
}

// A17, A18: what he has coming up, waits on, and has earned.
const when = (j) => (j.scheduled_for ? at(j.scheduled_for) : `now (asked ${at(j.created_at)})`);
const label = (j) =>
  `${esc(j.code ?? '')} · ${esc(catalog[j.category]?.name ?? j.category)} · ${esc(j.condo_name)}`;
function renderJobs() {
  const aide = me();
  if (!aide) return ($('jobs').innerHTML = '<p class="muted">Pick who you are acting as.</p>');
  const mineNow = jobs.filter((j) => j.aide_id === aide.id);
  const time = (j) => Date.parse(j.scheduled_for ?? j.created_at);
  const upcoming = mineNow.filter((j) => HELD.includes(j.status)).sort((a, b) => time(a) - time(b));
  const waiting = jobs.filter((j) => j.offer_status === 'open' && !j.aide_id);
  const done = mineNow.filter((j) => j.status === 'Completed');
  const total = (list) => list.reduce((a, j) => a + (j.total_amount ?? 0), 0);
  const paid = done.filter((j) => j.payment_status === 'paid');
  const li = (j, extra = '') =>
    `<li>${label(j)} · ${esc(when(j))} · <b>${esc(j.status)}</b>${extra}</li>`;
  $('jobs').innerHTML = `
    <h3>Upcoming and active (${upcoming.length})</h3>
    ${upcoming.length ? `<ol class="history">${upcoming.map((j) => li(j)).join('')}</ol>` : '<p class="muted">Nothing booked.</p>'}
    <h3>Waiting in a queue (${waiting.length})</h3>
    ${waiting.length ? `<ol class="history">${waiting.map((j) => li(j)).join('')}</ol>` : '<p class="muted">None.</p>'}
    <h3>Completed (${done.length})</h3>
    <dl><dt>Billed</dt><dd><b>${peso(total(done))}</b></dd><dt>Paid</dt><dd>${peso(total(paid))}</dd><dt>Not paid yet</dt><dd>${peso(total(done) - total(paid))}</dd></dl>
    <p class="muted">Gross: the admin side takes its commission when it pays out.</p>
    ${
      done.length
        ? `<ol class="history">${done
            .slice(0, 10)
            .map((j) =>
              li(
                j,
                ` · ${peso(j.total_amount)} ${j.payment_status === 'paid' ? '✓ paid' : '(unpaid)'}`,
              ),
            )
            .join('')}</ol>`
        : ''
    }`;
}

// A04, A05, A19: on-demand on/off and the days and hours he takes scheduled jobs.
function renderAvailability() {
  const a = me()?.availability;
  if (!a) return ($('avail').innerHTML = '');
  $('avail').innerHTML = `<form id="availForm">
    <div class="row"><label class="chk"><input type="checkbox" name="on_demand" ${a.on_demand ? 'checked' : ''} /> Available for on-demand requests now</label></div>
    <div class="row"><span class="muted">Scheduled jobs on</span> ${DAYS.map((d, i) => `<label class="chk"><input type="checkbox" name="days" value="${i}" ${a.days.includes(i) ? 'checked' : ''} /> ${d}</label>`).join('')}</div>
    <div class="row"><span class="muted">from</span> <input type="text" name="from" value="${esc(a.from)}" size="5" aria-label="From (HH:MM)" />
      <span class="muted">to</span> <input type="text" name="to" value="${esc(a.to)}" size="5" aria-label="To (HH:MM, 24:00 for midnight)" />
      <span class="muted">Manila time</span> <button type="submit" class="go">Save availability</button></div>
  </form>`;
}
$('avail').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const body = {
    on_demand: form.on_demand.checked,
    days: [...form.querySelectorAll('input[name="days"]:checked')].map((x) => Number(x.value)),
    from: form.from.value.trim(),
    to: form.to.value.trim(),
  };
  try {
    const { availability } = await api(
      'PUT',
      `/mock-aide/aides/${$('aide').value}/availability`,
      body,
    );
    me().availability = availability;
    say('Availability saved.');
    render();
  } catch (err) {
    say(err.message);
  }
});

// Messages stay readable: action results clear after 8 seconds; a failed refresh (wrong password,
// offline) stays until a refresh works again.
let sticky = false;
let msgTimer;
function say(text, keep = false) {
  clearTimeout(msgTimer);
  $('msg').textContent = text;
  sticky = keep;
  if (text && !keep) msgTimer = setTimeout(() => ($('msg').textContent = ''), 8000);
}

// Queue position: offers come back oldest first, so the first to accept is #1.
const queuePos = (b, o) => b.offers.indexOf(o) + 1;
// A20 "notifications" for the acting Manong, as a banner (the tab title counts waiting requests):
// new requests for him, being booked, a resident cancelling his job or request, and a scheduled job
// starting within the hour. Each fires once per Manong; the first load after switching is silent.
const seen = new Set();
const before = new Map(); // `aide:booking` -> status and Manong at the last refresh
const name = (b) => `${catalog[b.category]?.name ?? b.category} at ${b.condo_name}`;
function notify() {
  const aide = me();
  if (!aide) return (document.title = 'Mock Aide');
  const waiting = last.filter(
    (b) => forMe(b, aide) && !b.offers.some((o) => o.aide_id === aide.id),
  );
  document.title = waiting.length ? `(${waiting.length}) Mock Aide` : 'Mock Aide';
  const k = (b) => `${aide.id}:${b.id}`;
  const first = !seen.has(aide.id);
  seen.add(aide.id);
  const once = (tag, b) =>
    seen.has(`${tag}:${k(b)}`) ? false : (seen.add(`${tag}:${k(b)}`), !first);
  const news = [];
  const fresh = waiting.filter((b) => once('new', b));
  if (fresh.length)
    news.push(`New request${fresh.length > 1 ? 's' : ''}: ${fresh.map(name).join(', ')}.`);
  for (const b of last) {
    const was = before.get(k(b));
    before.set(k(b), { status: b.status, aide_id: b.aide_id });
    const mine = b.aide_id === aide.id;
    const queued = b.offers.some((o) => o.aide_id === aide.id);
    if (mine && was && was.aide_id !== aide.id && once('booked', b))
      news.push(`You're booked: ${name(b)} for ${b.resident_name}.`);
    if (
      b.status === 'Cancelled' &&
      was &&
      was.status !== 'Cancelled' &&
      (mine || queued) &&
      once('cancel', b)
    )
      news.push(
        `Cancelled by the resident: ${name(b)}${b.cancel_reason ? ` (${b.cancel_reason})` : ''}.`,
      );
    const soon = b.scheduled_for && Date.parse(b.scheduled_for) - Date.now();
    if (mine && b.status === 'Confirmed' && soon > 0 && soon <= 3600000 && once('soon', b))
      news.push(`Starts in ${Math.round(soon / 60000)} min: ${name(b)}.`);
  }
  if (news.length) say(`🔔 ${aide.full_name}: ${news.join(' ')}`);
}

async function load() {
  try {
    const [list, mine] = await Promise.all([
      api('GET', '/mock-aide/bookings'),
      $('aide').value ? api('GET', `/mock-aide/aides/${$('aide').value}/jobs`) : { jobs: [] },
    ]);
    last = list.bookings;
    jobs = mine.jobs;
    render();
    notify();
    if (sticky) say('');
  } catch (e) {
    say(e.message, true);
  }
}

const val = (id, k) => document.querySelector(`[data-key="${CSS.escape(`${id}:${k}`)}"]`);
const num = (el) => (el && el.value !== '' ? Number(el.value) : null);
const ACTIONS = {
  offer: (id) => ['POST', `/mock-aide/bookings/${id}/offers`, {}],
  decline: (id) => ['PATCH', `/mock-aide/bookings/${id}/status`, { status: 'Declined' }],
  way: (id) => [
    'PATCH',
    `/mock-aide/bookings/${id}/progress`,
    { aide_status: 'on_the_way', eta_minutes: num(val(id, 'eta')) ?? 10 },
  ],
  arrived: (id) => ['PATCH', `/mock-aide/bookings/${id}/progress`, { aide_status: 'arrived' }],
  start: (id) => [
    'PATCH',
    `/mock-aide/bookings/${id}/status`,
    { status: 'In Progress', bypass_date: $('bypass').checked },
  ],
  bill: (id) => [
    'PATCH',
    `/mock-aide/bookings/${id}/status`,
    { status: 'Billing', report: val(id, 'report')?.value ?? '' },
  ],
  leave: (id) => ['POST', `/mock-aide/bookings/${id}/offers/leave`, {}],
  done: (id) => ['PATCH', `/mock-aide/bookings/${id}/status`, { status: 'Completed' }],
  withdraw: (id) => ['POST', `/mock-aide/bookings/${id}/withdraw`, {}],
  paid: (id) => ['POST', `/mock-aide/bookings/${id}/paid`, {}],
  charge: (id) => [
    'POST',
    `/mock-aide/bookings/${id}/charges`,
    { label: val(id, 'label')?.value ?? '', amount: num(val(id, 'amount')) },
  ],
  send: (id) => [
    'POST',
    `/mock-aide/bookings/${id}/messages`,
    { body: val(id, 'chat')?.value ?? '' },
  ],
};
const CLEAR = { charge: ['label', 'amount'], send: ['chat'], way: ['eta'], bill: ['report'] };

// Phone photos are bigger than the 2 MB the server takes: send a JPEG of at most 1600 px instead.
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), {
    width: Math.round(img.width * k),
    height: Math.round(img.height * k),
  });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.85));
}
// A file input made on the spot, so the 4-second re-render can't drop the chosen file.
const pickPhoto = () =>
  new Promise((done) => {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    i.onchange = () => done(i.files[0] ?? null);
    i.click();
  });

async function act(btnEl) {
  const id = btnEl.closest('article').dataset.id;
  const name = btnEl.dataset.act;
  if (name === 'photo') {
    const file = await pickPhoto();
    if (!file) return;
    btnEl.disabled = true;
    try {
      const aideId = encodeURIComponent($('aide').value);
      await api('POST', `/mock-aide/bookings/${id}/photos?aide_id=${aideId}`, await shrink(file));
    } catch (err) {
      say(err.message.includes('decode') ? 'That file is not a photo.' : err.message);
    }
    return load();
  }
  if (name === 'pass' || name === 'unpass') {
    setPassed(id, name === 'pass');
    return render();
  }
  if (
    name === 'withdraw' &&
    !confirm('Back out of this job? The resident goes back to finding a Manong.')
  )
    return;
  if (name === 'done') {
    const b = last.find((x) => x.id === id);
    const sum = b.charges.filter((c) => c.status === 'approved').reduce((a, c) => a + c.amount, 0);
    if (!confirm(`Finish the job with a total of ${peso((b.agreed_price ?? 0) + sum)}?`)) return;
  }
  const [method, path, body] =
    name === 'void'
      ? ['POST', `/mock-aide/bookings/${id}/charges/${btnEl.dataset.charge}/void`, {}]
      : ACTIONS[name](id);
  btnEl.disabled = true;
  try {
    await api(method, path, { ...body, aide_id: $('aide').value });
    for (const k of CLEAR[name] ?? []) if (val(id, k)) val(id, k).value = '';
  } catch (err) {
    say(err.message);
  }
  load();
}

$('list').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]');
  if (b) act(b);
});
$('list').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.dataset.key) return;
  const k = e.target.dataset.key.split(':')[1];
  const name = { chat: 'send', amount: 'charge', label: 'charge' }[k];
  const b = e.target.closest('article').querySelector(`button[data-act="${name}"]`);
  if (b) act(b);
});
$('refresh').addEventListener('click', () => {
  if (!key) askKey();
  if (aides.length) load();
  else start();
});
// Clean sweep so the free database doesn't fill up. Typed confirmation, since it can't be undone.
$('sweep').addEventListener('click', async () => {
  const typed = prompt(
    `Delete ALL ${last.length} bookings for every resident, with their offers, chat and charges? This can't be undone.\n\nType DELETE to confirm.`,
  );
  if (typed !== 'DELETE') return;
  try {
    const { deleted, kept } = await api('DELETE', '/mock-aide/bookings', { confirm: 'DELETE' });
    await load();
    say(
      `Deleted ${deleted} booking${deleted === 1 ? '' : 's'}.${kept ? ` Kept ${kept} paid by GCash: the admin side has a payout for ${kept === 1 ? 'it' : 'them'}.` : ''}`,
    );
  } catch (e) {
    say(e.message);
  }
});
$('open').addEventListener('change', render);
$('mine').addEventListener('change', render);
$('aide').addEventListener('change', () => {
  store.set('mj_mock_aide', $('aide').value);
  jobs = [];
  renderAvailability();
  render();
  load();
});

// ---------- Manage Manongs ----------
const checks = (name, items, picked) =>
  items
    .map(
      ([v, label]) =>
        `<label class="chk"><input type="checkbox" name="${name}" value="${esc(v)}" ${picked.includes(v) ? 'checked' : ''} /> ${esc(label)}</label>`,
    )
    .join('');
const catItems = () => Object.values(catalog).map((c) => [c.key, c.name]);
const condoItems = () =>
  condos.map((c) => [c.id, `${c.name}${c.is_accredited ? '' : ' (not open to residents)'}`]);
function aideForm(a) {
  const id = a ? ` data-aide="${esc(a.id)}"` : '';
  const head = a
    ? `<b class="grow">${esc(a.full_name)}</b><label class="chk"><input type="checkbox" name="is_active" ${a.is_active ? 'checked' : ''} /> Active</label>`
    : `<input type="text" name="first_name" maxlength="60" placeholder="First name" aria-label="First name" required />
       <input type="text" name="last_name" maxlength="60" placeholder="Last name" aria-label="Last name" required />`;
  return `<form class="aideform"${id}>
    <div class="row">${head}</div>
    <div class="row"><span class="muted">Services</span> ${checks('categories', catItems(), a?.categories ?? [])}</div>
    <div class="row"><span class="muted">Accredited at</span> ${checks('condos', condoItems(), a?.condos ?? [])}</div>
    <div class="row"><button type="submit" class="${a ? '' : 'go'}">${a ? 'Save' : 'Add Manong'}</button></div>
  </form>`;
}
function renderManage() {
  $('manageList').innerHTML = aideForm(null) + aides.map(aideForm).join('');
}
// "Acting as" lists active Manongs only.
function fillPicker() {
  const keep = $('aide').value || store.get('mj_mock_aide');
  $('aide').innerHTML = aides
    .filter((a) => a.is_active)
    .map(
      (a) =>
        `<option value="${esc(a.id)}">${esc(a.full_name)} (${esc(a.categories.join(', ') || 'no services')})</option>`,
    )
    .join('');
  if (aides.some((a) => a.id === keep && a.is_active)) $('aide').value = keep;
}
$('manageList').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const picked = (name) =>
    [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((x) => x.value);
  const body = { categories: picked('categories'), condos: picked('condos') };
  const id = form.dataset.aide;
  if (id) body.is_active = form.querySelector('input[name="is_active"]').checked;
  else Object.assign(body, { first_name: form.first_name.value, last_name: form.last_name.value });
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const { aide } = await api(
      id ? 'PATCH' : 'POST',
      id ? `/mock-aide/aides/${id}` : '/mock-aide/aides',
      body,
    );
    aides = (await api('GET', '/mock-aide/aides')).aides;
    fillPicker();
    renderManage();
    renderAvailability();
    render();
    say(`${id ? 'Saved' : 'Added'} ${aide.full_name}.`);
  } catch (err) {
    button.disabled = false;
    say(err.message);
  }
});

const start = () =>
  Promise.all([
    api('GET', '/categories').then(({ categories }) => {
      catalog = Object.fromEntries(categories.map((c) => [c.key, c]));
    }),
    api('GET', '/mock-aide/aides').then((r) => {
      aides = r.aides;
      fillPicker();
      renderAvailability();
    }),
    api('GET', '/mock-aide/condos').then((r) => {
      condos = r.condos;
    }),
  ])
    .then(renderManage)
    .then(load)
    .catch((e) => say(e.message, true));

if (!key) askKey();
start();
setInterval(() => key && aides.length && load(), 4000);
