// Booking rules the screens need, as pure functions (no DOM, no fetch), so tests/unit can run them in Node.

export const ICON = { plumbing: 'droplet', electrical: 'zap', cleaning: 'sparkle', repairs: 'hammer', locks: 'key', moving: 'truck' };
export const SYMPTOMS = {
  plumbing: ['Leak', 'Clogged drain', 'No water', 'Low pressure', 'Running toilet'],
  electrical: ['No power', 'Tripping breaker', 'Sparking outlet', 'Flickering lights', 'Dead switch'],
  cleaning: ['Deep clean', 'Move-out clean', 'Aircon cleaning', 'Kitchen', 'Bathroom'],
  repairs: ['Door', 'Cabinet', 'Wall patch', 'Furniture', 'Window'],
  locks: ['Locked out', 'Broken lock', 'Key copy', 'Change lock', 'Smart lock'],
  moving: ['Few boxes', 'Furniture', 'Whole unit', 'Same building', 'Other building'],
};
// What each size covers, in the resident's words. Durations come from the contract (via /api/categories).
export const SIZE = {
  CHECKUP: { name: 'Quick Checkup', what: 'A look, a diagnosis and small fixes' },
  STANDARD: { name: 'Standard Repair', what: 'One repair or task, done properly' },
  MAJOR: { name: 'Major Overhaul', what: 'Bigger work, parts or several fixes' },
};
export const duration = (s) => (s.max_minutes == null ? `${s.min_minutes / 60}+ hours` : s.min_minutes === s.max_minutes ? `About ${s.min_minutes} min` : `${s.min_minutes} to ${s.max_minutes} min`);

export const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH');
export const first = (name) => String(name || '').trim().split(/\s+/)[0] || '';
export const initials = (name) => String(name || '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'MJ';

export const OPEN = ['Requested', 'Pending Confirmation'];
export const WORKING = ['In Progress', 'Billing'];
export const BOOKED = ['Accepted', 'Confirmed'];
export const CANCELLABLE = [...OPEN, ...BOOKED];
const RATE_WINDOW_MS = 24 * 3600 * 1000;

// A booking still needs the resident: open, booked, being worked on, or done and waiting a day for a rating.
export function isLive(b, now = Date.now(), skipped = new Set()) {
  if ([...OPEN, ...BOOKED, ...WORKING].includes(b.status)) return true;
  return b.status === 'Completed' && Boolean(b.aide_id) && !b.reviewed_at && !b.rating_skipped_at && !skipped.has(b.id) && now - Date.parse(b.updated_at) < RATE_WINDOW_MS;
}
// Until the job starts, and not once the Manong is at the door (the server refuses it too).
export const canCancel = (b) => CANCELLABLE.includes(b.status) && b.aide_status !== 'arrived';
export const agreed = (b) => Number(b.agreed_price ?? b.price_offer ?? b.base_price ?? 0);

// Where the booking is, as the resident reads it. `step` (0 to 4) drives the ticket's progress.
export function stage(b) {
  if (b.status === 'Cancelled') return { label: 'Cancelled', tone: 'off', step: -1 };
  if (b.status === 'Declined') return { label: 'No Manong found', tone: 'off', step: -1 };
  if (b.status === 'Completed') return { label: b.payment_status === 'paid' ? 'Paid' : 'Done', tone: 'done', step: 4 };
  if (b.status === 'Billing') return { label: 'Preparing your bill', tone: 'live', step: 3 };
  if (b.status === 'In Progress') return { label: 'Working', tone: 'live', step: 3 };
  if (b.aide_status === 'arrived') return { label: 'Arrived', tone: 'live', step: 2 };
  if (b.aide_status === 'on_the_way') return { label: 'On the way', tone: 'live', step: 2 };
  if (BOOKED.includes(b.status)) return { label: b.status === 'Confirmed' ? 'Confirmed' : 'Booked', tone: 'ok', step: 1 };
  return { label: 'Finding a Manong', tone: 'wait', step: 0 };
}

// What changed between two polls of one booking, as short updates for the resident.
export function updates(a, b, who = 'Your Manong') {
  if (!a || a.id !== b.id) return [];
  const out = [];
  if (a.aide_id && !b.aide_id && OPEN.includes(b.status)) out.push(`${who} can't make it. Keep looking or cancel.`);
  if (b.aide_status !== a.aide_status && b.aide_status === 'on_the_way') out.push(`${who} is on the way${b.eta_minutes != null ? `, about ${b.eta_minutes} min` : ''}`);
  if (b.aide_status !== a.aide_status && b.aide_status === 'arrived') out.push(`${who} has arrived`);
  if (b.status !== a.status) {
    if (b.status === 'In Progress') out.push(`${who} started the job`);
    if (b.status === 'Billing') out.push(`${who} finished and is preparing your bill`);
    if (b.status === 'Completed') out.push(`${who} marked the job done`);
    if (b.status === 'Declined') out.push('No Manong could take your request. Nothing was charged.');
  }
  if ((b.open_offers ?? 0) > (a.open_offers ?? 0) && !b.aide_id) out.push('A Manong accepted your request. Pick from the queue.');
  if ((b.aide_messages ?? 0) > (a.aide_messages ?? 0)) out.push(`${who} sent a message`);
  return out;
}

// Booking days (today and the next 29, the server's limit) and half-hour slots from 7 AM to 8 PM,
// at least 30 minutes from now.
export function days(now = new Date(), n = 30) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });
}
export function slots(day, now = new Date()) {
  const out = [];
  for (let m = 7 * 60; m <= 20 * 60; m += 30) {
    const t = new Date(day);
    t.setHours(0, m, 0, 0);
    if (t - now >= 30 * 60 * 1000) out.push(t);
  }
  return out;
}
export const timeLabel = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const dayLabel = (d, now = new Date()) => {
  const t = new Date(now);
  t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - t) / 86400000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : new Date(d).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
};
export const when = (b) => (b.scheduled_for ? `${dayLabel(b.scheduled_for)}, ${timeLabel(new Date(b.scheduled_for))}` : `Now, ${dayLabel(b.created_at)}`);

// Mobile numbers as the server takes them: +63 and ten digits starting with 9.
export const mobile = (s) => {
  const d = String(s || '').replace(/\D/g, '').replace(/^(63|0)(?=9\d{9}$)/, '');
  return /^9\d{9}$/.test(d) ? '+63' + d : null;
};
export const strongPassword = (p) => p.length >= 8 && p.length <= 200 && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
export const PASSWORD_HELP = 'Use at least 8 characters with an uppercase letter, a number and a symbol.';
