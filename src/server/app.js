import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  hashPassword,
  passwordStamp,
  signResetToken,
  signSignupToken,
  signToken,
  validateForgot,
  validateLogin,
  validateProfile,
  validateRegister,
  validateReset,
  verifyPassword,
  verifyResetToken,
  verifySignupToken,
  verifyToken,
} from '../services/auth.js';
import {
  buildCatalog,
  CANCELLABLE,
  CHAT_CLOSED,
  MAX_REQUEST_PHOTOS,
  REQUEST_EXPIRY_MINUTES,
  STALE_JOB_HOURS,
  validateBooking,
} from '../services/bookings.js';
import {
  billTotal,
  checkOffer,
  clashes,
  DEFAULT_AVAILABILITY,
  EARLY_START_MINUTES,
  imageType,
  tooEarlyToStart,
  validateCancelReason,
  validateCharge,
  validateMessage,
  validateOffer,
  validateProgress,
  validateAide,
  validateAvailability,
  validateReport,
  validateReview,
} from '../services/offers.js';
import { MAX_UNITS, validateUnit } from '../services/units.js';
import { BOOKING_STATES, canTransition } from '../utils/contract.js';
import { getDb } from './db.js';
import { mailerFromEnv } from './mailer.js';
import { supabaseStorage } from './storage.js';
import { pgStore } from './store.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROTOTYPE_DIR = fileURLToPath(new URL('../web', import.meta.url));
const MOCK_AIDE_DIR = fileURLToPath(new URL('../mock-aide', import.meta.url));
// Compared against when the account doesn't exist, so a wrong number takes as long as a wrong password.
const DUMMY_HASH = hashPassword('no such resident');
const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.';
// The same answer whether or not the email has an account, so the form can't be used to find out.
const RESET_SENT =
  'If an account uses that email, a reset link is on its way. It works for 30 minutes.';

const fail = (res, status, code, message, fields) =>
  res.status(status).json({ error: { code, message, ...(fields && { fields }) } });
const publicResident = (r) => ({
  id: r.id,
  email: r.email,
  mobile_number: r.mobile_number,
  full_name: r.full_name,
  is_verified_email: Boolean(r.is_verified_email),
  is_verified_number: Boolean(r.is_verified_number),
});
function jwtSecret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error('JWT_SECRET must be set to at least 32 characters');
  return s;
}

// Fixed-window counter per key (open item 18). Used per IP for the sign-in routes, and per account
// for wrong passwords, so guessing one account's password is slow even from many addresses.
// shortcut: counts in memory, so it resets on restart and isn't shared between instances. Move it to
// the database or the host's limiter when the app runs on more than one instance.
function counter(max, windowMs) {
  const hits = new Map();
  return {
    // Seconds left in the window once `max` is reached, else 0.
    wait(key) {
      const h = hits.get(key),
        now = Date.now();
      return h && h.reset > now && h.n >= max ? Math.ceil((h.reset - now) / 1000) : 0;
    },
    add(key) {
      const now = Date.now();
      if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      const h = hits.get(key);
      if (!h || h.reset <= now) hits.set(key, { n: 1, reset: now + windowMs });
      else h.n++;
    },
    clear: (key) => hits.delete(key),
  };
}
const tooMany = (res, seconds) => {
  res.set('Retry-After', String(seconds));
  return fail(res, 429, 'TOO_MANY_REQUESTS', TOO_MANY);
};

// Swaps a Google sign-in code for the account's verified { email, name }, or null. The ID token comes straight
// from Google over TLS, so its claims can be read without checking the signature (Google's own advice).
async function googleEmailFromCode(code, clientId, clientSecret, redirectUri) {
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret ?? '',
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!r.ok) return null;
    const { id_token } = await r.json();
    const p = JSON.parse(Buffer.from(String(id_token).split('.')[1], 'base64url'));
    const issOk = ['accounts.google.com', 'https://accounts.google.com'].includes(p.iss);
    return issOk && p.aud === clientId && p.email_verified === true && p.exp * 1000 > Date.now()
      ? { email: String(p.email).toLowerCase(), name: String(p.name ?? '').slice(0, 100) }
      : null;
  } catch {
    return null;
  }
}

// `store` and `secret` can be replaced in tests. The default store reaches the database lazily, so
// routes that don't need it (health, the static prototype) work without DATABASE_URL.
export function createApp({
  store = pgStore(getDb),
  secret = jwtSecret,
  authLimit = 30,
  loginFailLimit = 5,
  // Dev-only stand-in for Team 2's aide app. It sees every booking, so it must stay off anywhere real
  // residents' data lives. Its API needs mockAideKey in the X-Mock-Aide-Key header.
  mockAide = process.env.MOCK_AIDE === '1',
  mockAideKey = process.env.MOCK_AIDE_KEY,
  // Chat photos (migration 009). null turns the photo routes off.
  storage = supabaseStorage(),
  // How often reading bookings may first end stale requests (0 = every time, for tests).
  sweepEveryMs = 30 * 1000,
  // Google sign-in. No client id turns the Google routes off. exchangeGoogleCode is swapped in tests.
  googleClientId = process.env.GOOGLE_CLIENT_ID,
  googleClientSecret = process.env.GOOGLE_CLIENT_SECRET,
  exchangeGoogleCode = googleEmailFromCode,
  // Password reset emails. null (nothing configured) keeps the route answering the same and logs the gap.
  mailer = mailerFromEnv(),
  appUrl = process.env.APP_URL,
  // Reset emails per address per hour. Unknown addresses count too, so the limit reveals nothing.
  resetEmailLimit = 3,
} = {}) {
  const app = express();
  app.set('trust proxy', 1); // one proxy in front on the host, so req.ip is the client's address
  app.disable('x-powered-by');
  // The login token sits in localStorage, so the CSP is what stops an injected script from reading it.
  // 'unsafe-inline' for styles only: the prototype renders style="" attributes.
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
        `font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:${storage ? ` ${storage.origin}` : ''}; ` +
        "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; " +
        "manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    });
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  // Says whether the database answers. On failure it gives the driver's error code only (for example
  // ENETUNREACH or 28P01), never the message, which can hold the host name.
  app.get('/api/health/db', async (req, res) => {
    try {
      await store.ping();
      res.json({ status: 'ok' });
    } catch (e) {
      res
        .status(503)
        .json({ status: 'down', code: String(e.code ?? e.name ?? 'UNKNOWN').slice(0, 40) });
    }
  });

  const auth = express.Router();
  const perIp = counter(authLimit, 10 * 60 * 1000);
  // 5 wrong passwords for one email or number lock it for 15 minutes. Unknown accounts count the same
  // way, so the lock doesn't reveal which accounts exist.
  const perAccount = counter(loginFailLimit, 15 * 60 * 1000);
  auth.use((req, res, next) => {
    const wait = perIp.wait(req.ip);
    if (wait) return tooMany(res, wait);
    perIp.add(req.ip);
    next();
  });
  auth.post('/register', async (req, res) => {
    const { value, fields } = validateRegister(req.body);
    if (fields)
      return fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
    const { password, ...rest } = value;
    const password_hash = await hashPassword(password);
    try {
      // shortcut: no email or SMS service yet (open items 15, 24), so new accounts are marked verified
      // on both. Set these to false once the verification links and codes are sent.
      const resident = await store.createResident({
        ...rest,
        password_hash,
        is_verified_email: true,
        is_verified_number: true,
      });
      res.status(201).json({
        token: signToken(resident.id, secret(), undefined, password_hash),
        resident: publicResident(resident),
      });
    } catch (e) {
      if (e.taken === 'email')
        return fail(res, 409, 'EMAIL_TAKEN', 'An account with this email address already exists.');
      if (e.taken === 'mobile_number')
        return fail(res, 409, 'MOBILE_TAKEN', 'An account with this mobile number already exists.');
      throw e;
    }
  });
  auth.post('/login', async (req, res) => {
    const { value, fields } = validateLogin(req.body);
    if (fields)
      return fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
    const account = value.email ?? value.mobile_number;
    const wait = perAccount.wait(account);
    if (wait) return tooMany(res, wait);
    const resident = await store.findResidentForLogin(value);
    const ok = await verifyPassword(
      value.password,
      resident ? resident.password_hash : await DUMMY_HASH,
    );
    if (ok) perAccount.clear(account);
    else perAccount.add(account);
    if (!resident || !ok)
      return fail(
        res,
        401,
        'INVALID_CREDENTIALS',
        `Incorrect ${value.email ? 'email' : 'mobile number'} or password. Please try again.`,
      );
    res.json({
      token: signToken(resident.id, secret(), undefined, resident.password_hash),
      resident: publicResident(resident),
    });
  });
  // Password reset (U01). The link goes to the email on the account and opens the app at
  // /#reset=<token>: the token sits in the fragment, so it never reaches a server log. It carries a
  // stamp of the current password hash, so it works once and dies when the password changes.
  const perResetEmail = counter(resetEmailLimit, 60 * 60 * 1000);
  auth.post('/forgot-password', async (req, res) => {
    const { value, fields } = validateForgot(req.body);
    if (fields)
      return fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
    const wait = perResetEmail.wait(value.email);
    if (wait) return tooMany(res, wait);
    perResetEmail.add(value.email);
    // Answer first, then look the account up and send: a known address must not take longer to
    // answer than an unknown one.
    res.status(202).json({ ok: true, message: RESET_SENT });
    try {
      const resident = await store.findResidentForLogin({ email: value.email });
      if (!resident) return;
      if (!mailer || !appUrl) {
        console.error(
          'password reset asked for, but email sending is not set up (see .env.example)',
        );
        return;
      }
      const token = signResetToken(resident.id, resident.password_hash, secret());
      await mailer.sendPasswordReset({
        to: resident.email,
        name: resident.full_name,
        link: `${appUrl.replace(/\/+$/, '')}/#reset=${token}`,
      });
    } catch (e) {
      console.error('password reset email failed:', e.code ?? e.message);
    }
  });
  auth.post('/reset-password', async (req, res) => {
    const { value, fields } = validateReset(req.body);
    if (fields)
      return fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
    const dead = () =>
      fail(
        res,
        400,
        'RESET_LINK_INVALID',
        'This reset link has expired or was already used. Please ask for a new one.',
      );
    const t = verifyResetToken(value.token, secret());
    if (!t) return dead();
    const resident = await store.findResidentAuth(t.sub);
    if (!resident || passwordStamp(resident.password_hash) !== t.pw) return dead();
    // Read before the await: the write only goes through while the hash is still this one.
    const oldHash = resident.password_hash;
    const changed = await store.updatePassword(
      resident.id,
      await hashPassword(value.password),
      oldHash,
    );
    if (!changed) return dead();
    // A locked-out resident who just proved they own the email can try the new password at once.
    perAccount.clear(resident.email);
    perAccount.clear(resident.mobile_number);
    res.json({ ok: true });
  });
  // Google sign-in (open item 40), server-side code flow: the browser goes to Google and back, and the
  // server swaps the code for the account's verified email. A resident with that email is signed in;
  // anyone else gets a sign-up token and finishes with a mobile number (POST /google/register).
  // The app gets either token in the URL fragment, which never reaches a server.
  const googleRedirect = () => `${process.env.APP_URL ?? ''}/api/auth/google/callback`;
  auth.get('/google', (req, res) => {
    if (!googleClientId) {
      // A browser pressing the Google button goes back to the app with its usual message, not to a raw
      // JSON error page. Anything else (a script, a test) still gets the 503.
      if (req.get('accept')?.includes('text/html')) return res.redirect('/#google_error=failed');
      return fail(res, 503, 'NOT_CONFIGURED', 'Google sign-in is not set up.');
    }
    const state = randomBytes(24).toString('base64url');
    res.cookie('g_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: 10 * 60 * 1000,
      path: '/api/auth/google',
    });
    const q = new URLSearchParams({
      client_id: googleClientId,
      redirect_uri: googleRedirect(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  });
  auth.get('/google/callback', async (req, res) => {
    const back = (k, v, more = {}) => res.redirect(`/#${new URLSearchParams({ [k]: v, ...more })}`);
    const cookie = /(?:^|;\s*)g_state=([^;]+)/.exec(req.get('cookie') ?? '')?.[1];
    res.clearCookie('g_state', { path: '/api/auth/google' });
    const { code, state } = req.query;
    if (!googleClientId || typeof code !== 'string' || !cookie || state !== cookie)
      return back('google_error', 'failed');
    const google = await exchangeGoogleCode(
      code,
      googleClientId,
      googleClientSecret,
      googleRedirect(),
    );
    if (!google) return back('google_error', 'failed');
    // Emails are stored in lower case, whatever case Google sends.
    const email = google.email.toLowerCase();
    const resident = await store.findResidentForLogin({ email });
    if (resident)
      return back(
        'google_token',
        signToken(resident.id, secret(), undefined, resident.password_hash),
      );
    back('google_signup', signSignupToken(email, google.name, secret()), { ...google, email });
  });
  auth.post('/google/register', async (req, res) => {
    const google = verifySignupToken(req.body?.signup_token, secret());
    if (!google)
      return fail(res, 401, 'SIGNUP_EXPIRED', 'Your Google sign-up timed out. Please start again.');
    const { value, fields } = validateProfile({
      full_name: req.body.full_name ?? '',
      mobile_number: req.body.mobile_number ?? '',
    });
    if (fields)
      return fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
    try {
      // No password: this resident signs in with Google. The random one is never shown, so it can't be
      // guessed. Same verification shortcut as /register (open items 15, 24).
      const password_hash = await hashPassword(randomBytes(32).toString('base64url'));
      const resident = await store.createResident({
        ...value,
        email: google.email.toLowerCase(),
        password_hash,
        is_verified_email: true,
        is_verified_number: true,
      });
      res.status(201).json({
        token: signToken(resident.id, secret(), undefined, password_hash),
        resident: publicResident(resident),
      });
    } catch (e) {
      if (e.taken === 'email')
        return fail(res, 409, 'EMAIL_TAKEN', 'An account with this email address already exists.');
      if (e.taken === 'mobile_number')
        return fail(res, 409, 'MOBILE_TAKEN', 'An account with this mobile number already exists.');
      throw e;
    }
  });
  app.use('/api/auth', auth);

  // U03, U05, U06: categories, each with its service types, durations and base prices. Public, so the
  // app can show them before log-in (guest browsing, open item 27).
  app.get('/api/categories', async (req, res) => {
    const { categories, prices } = await store.listCatalog();
    res.json({ categories: buildCatalog(categories, prices) });
  });
  // U02: the buildings a resident can save a unit in, for the app's picker.
  app.get('/api/condos', async (req, res) => {
    res.json({ condos: await store.listCondos() });
  });

  // Requests nobody took end as Declined. Done when bookings are read rather than on a timer, because
  // the host sleeps when idle. A failed sweep never blocks the read.
  let lastSweep = 0;
  app.use(['/api/bookings', '/api/mock-aide/bookings'], async (req, res, next) => {
    if (Date.now() - lastSweep >= sweepEveryMs) {
      lastSweep = Date.now();
      try {
        await store.expireRequests(REQUEST_EXPIRY_MINUTES, STALE_JOB_HOURS);
      } catch (e) {
        console.error('expireRequests failed:', e.code ?? e.message);
      }
    }
    next();
  });

  // Everything below needs a valid access token.
  // A login also has to match the resident's current password: the token's stamp changes with it, so a
  // password reset signs out every device that logged in before.
  const requireResident = async (req, res, next) => {
    const [scheme, token] = String(req.get('authorization') ?? '').split(' ');
    const payload = scheme === 'Bearer' && token ? verifyToken(token, secret()) : null;
    const resident = payload && (await store.findResidentAuth(payload.sub));
    if (!resident || payload.pw !== passwordStamp(resident.password_hash))
      return fail(res, 401, 'UNAUTHENTICATED', 'Please log in again.');
    req.residentId = payload.sub;
    next();
  };

  app.get('/api/me', requireResident, async (req, res) => {
    const resident = await store.findResident(req.residentId);
    if (!resident) return fail(res, 401, 'UNAUTHENTICATED', 'Please log in again.');
    res.json({ resident: publicResident(resident) });
  });
  const badFields = (res, fields) =>
    fail(res, 400, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);

  // U02 profile. shortcut: a changed email or number stays verified, like a new sign-up (open items
  // 15, 24). Reset the flags here once verification messages are sent.
  app.patch('/api/me', requireResident, async (req, res) => {
    const { value, fields } = validateProfile(req.body);
    if (fields) return badFields(res, fields);
    try {
      const resident = await store.updateResident(req.residentId, value);
      if (!resident) return fail(res, 401, 'UNAUTHENTICATED', 'Please log in again.');
      res.json({ resident: publicResident(resident) });
    } catch (e) {
      if (e.taken === 'email')
        return fail(res, 409, 'EMAIL_TAKEN', 'An account with this email address already exists.');
      if (e.taken === 'mobile_number')
        return fail(res, 409, 'MOBILE_TAKEN', 'An account with this mobile number already exists.');
      throw e;
    }
  });

  // U02 saved condo units. Someone else's unit answers the same as a missing one.
  const unitNotFound = (res) => fail(res, 404, 'NOT_FOUND', 'Unit not found.');
  // The building must be one of the accredited condos; its id replaces the typed name.
  const withCondo = async (res, value) => {
    if (value.building === undefined) return value;
    const condo = await store.findCondo(value.building);
    if (condo) return { ...value, condo_building_id: condo.id };
    const names = await store.listCondos();
    badFields(res, {
      building: names.length
        ? `Manong serves only ${names.join(', ')} for now.`
        : 'Manong does not serve any building yet.',
    });
    return null;
  };
  app.get('/api/me/units', requireResident, async (req, res) => {
    res.json({ units: await store.listUnits(req.residentId) });
  });
  app.post('/api/me/units', requireResident, async (req, res) => {
    const { value, fields } = validateUnit(req.body);
    if (fields) return badFields(res, fields);
    const withId = await withCondo(res, value);
    if (!withId) return;
    const unit = await store.createUnit(req.residentId, withId, MAX_UNITS);
    if (!unit) return fail(res, 409, 'TOO_MANY_UNITS', `You can save up to ${MAX_UNITS} units.`);
    res.status(201).json({ unit });
  });
  app.patch('/api/me/units/:id', requireResident, async (req, res) => {
    if (!UUID.test(req.params.id)) return unitNotFound(res);
    const { value, fields } = validateUnit(req.body, { partial: true });
    if (fields) return badFields(res, fields);
    const withId = await withCondo(res, value);
    if (!withId) return;
    const unit = await store.updateUnit(req.residentId, req.params.id, withId);
    if (!unit) return unitNotFound(res);
    res.json({ unit });
  });
  app.delete('/api/me/units/:id', requireResident, async (req, res) => {
    if (!UUID.test(req.params.id) || !(await store.deleteUnit(req.residentId, req.params.id)))
      return unitNotFound(res);
    res.status(204).end();
  });

  // U04 to U06: the booking keeps the saved unit, problem, symptoms and the base price shown at booking time.
  app.post('/api/bookings', requireResident, async (req, res) => {
    const { value, fields } = validateBooking(req.body);
    if (fields) return badFields(res, fields);
    const price = await store.findPrice(value.category, value.service_type);
    if (!price) return badFields(res, { category: 'This service is not available.' });
    // The resident's price is the minimum payment, so it can't go below the base charge (U06).
    if (value.price_offer !== null && value.price_offer < price.base_price)
      return badFields(res, {
        price_offer: `Your price can't be below the ₱${price.base_price.toLocaleString('en-PH')} base price.`,
      });
    if (!(await store.findUnit(req.residentId, value.unit_id)))
      return badFields(res, { unit_id: 'Choose one of your saved units.' });
    // A Manong who left since the last booking just isn't named; the request still goes out.
    if (value.preferred_aide_id && !(await store.findAide(value.preferred_aide_id)))
      delete value.preferred_aide_id;
    const booking = await store.createBooking(req.residentId, {
      ...value,
      base_price: price.base_price,
      service_category_id: price.service_category_id,
    });
    res.status(201).json({ booking });
  });
  app.get('/api/bookings', requireResident, async (req, res) => {
    res.json({ bookings: await store.listBookings(req.residentId) });
  });
  app.patch('/api/bookings/:id/cancel', requireResident, async (req, res) => {
    const { id } = req.params;
    const notFound = () => fail(res, 404, 'NOT_FOUND', 'Booking not found.');
    if (!UUID.test(id)) return notFound();
    const { value, fields } = validateCancelReason(req.body);
    if (fields) return badFields(res, fields);
    const booking = await store.setBookingStatus(
      req.residentId,
      id,
      CANCELLABLE,
      BOOKING_STATES.CANCELLED,
      value.reason,
    );
    if (booking) return res.json({ booking });
    // Someone else's booking looks the same as a missing one.
    if (!(await store.findBooking(req.residentId, id))) return notFound();
    fail(res, 409, 'CANNOT_CANCEL', 'This booking can no longer be cancelled.');
  });

  // After the request: offers, chat, extra charges and the rating. Every :id must be the caller's.
  // A photo message carries image_url, a signed link to it that expires (see storage.js).
  const withLinks = (messages) =>
    Promise.all(
      messages.map(async (m) =>
        m.attachment_url
          ? { ...m, image_url: storage && (await storage.link(m.attachment_url)) }
          : m,
      ),
    );
  // The photo is the raw request body (image/jpeg, image/png or image/webp, 2 MB at most), checked by
  // its bytes. Returns the message, or null once it has answered with an error.
  const photoParser = express.raw({ type: 'image/*', limit: '2mb' });
  // Chat is for a booked, live job (CHAT_CLOSED). Answers and returns true when it is closed.
  const chatShut = (res, booking) => {
    if (!booking.aide_id) fail(res, 409, 'NO_MANONG', 'Chat opens once a Manong is booked.');
    else if (CHAT_CLOSED.includes(booking.status))
      fail(
        res,
        409,
        'CHAT_CLOSED',
        `Chat is closed: this booking is ${booking.status.toLowerCase()}.`,
      );
    else return false;
    return true;
  };
  const sendPhoto = async (req, res, booking, aide_id, sender) => {
    if (chatShut(res, booking)) return null;
    if (!storage) {
      fail(res, 503, 'NO_STORAGE', 'Photos are not set up on this server yet.');
      return null;
    }
    const kind = imageType(req.body);
    if (!kind) {
      badFields(res, { image: 'Send a JPEG, PNG or WebP photo of up to 2 MB.' });
      return null;
    }
    const path = `${booking.id}/${randomUUID()}.${kind.ext}`;
    await storage.upload(path, req.body, kind.type);
    const message = await store.addMessage({
      booking_id: booking.id,
      aide_id,
      sender,
      attachment_url: path,
    });
    return (await withLinks([message]))[0];
  };
  // Request photos (U04), each with a signed link like chat photos.
  const photoLinks = (rows) =>
    Promise.all(
      rows.map(async (a) => ({ ...a, image_url: storage && (await storage.link(a.file_url)) })),
    );
  // A table whose row level security has no policy for user_side refuses the write: usr_payments and
  // aide_booking_attachments until migration 010 (test DB) or 011 (main); on main, Manong services,
  // accreditations and payments until 013.
  const NO_POLICY = '42501';
  const notSetUp = (res) =>
    fail(
      res,
      503,
      'NOT_SET_UP',
      "This database doesn't let the User Side app write that yet (see db/migrations 010, 011, 013).",
    );
  const bookingNotFound = (res) => fail(res, 404, 'NOT_FOUND', 'Booking not found.');
  const validIds = (req, res) => {
    const ok = Object.values(req.params).every((v) => UUID.test(v));
    if (!ok) bookingNotFound(res);
    return ok;
  };
  // Polled by the app while a booking is open (U12): status, Manong, offers, charges, chat, total.
  app.get('/api/bookings/:id', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    const d = await store.bookingDetail(req.residentId, req.params.id);
    if (!d) return bookingNotFound(res);
    res.json({
      ...d,
      messages: await withLinks(d.messages),
      attachments: await photoLinks(d.attachments),
      total: billTotal(d.booking, d.charges),
    });
  });
  // U04: up to MAX_REQUEST_PHOTOS photos on a request, while no Manong is booked yet. Same checks as
  // chat photos. The row goes in first, so a full or closed request uploads nothing.
  app.post('/api/bookings/:id/attachments', requireResident, photoParser, async (req, res) => {
    if (!validIds(req, res)) return;
    if (!storage) return fail(res, 503, 'NO_STORAGE', 'Photos are not set up on this server yet.');
    const kind = imageType(req.body);
    if (!kind) return badFields(res, { image: 'Send a JPEG, PNG or WebP photo of up to 2 MB.' });
    const path = `${req.params.id}/request/${randomUUID()}.${kind.ext}`;
    let row;
    try {
      row = await store.addAttachment(req.residentId, req.params.id, path, MAX_REQUEST_PHOTOS);
    } catch (e) {
      if (e.code === NO_POLICY) return notSetUp(res);
      throw e;
    }
    if (!row) {
      if (!(await store.findBooking(req.residentId, req.params.id))) return bookingNotFound(res);
      return fail(
        res,
        409,
        'CANNOT_ADD_PHOTO',
        `You can add up to ${MAX_REQUEST_PHOTOS} photos before a Manong is booked.`,
      );
    }
    try {
      await storage.upload(path, req.body, kind.type);
    } catch (e) {
      await store.removeAttachment(row.id);
      throw e;
    }
    res.status(201).json({ attachment: (await photoLinks([row]))[0] });
  });
  app.post('/api/bookings/:id/offers/:offerId/accept', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    const r = await store.acceptOffer(req.residentId, req.params.id, req.params.offerId);
    if (r.error === 'NOT_FOUND') return fail(res, 404, 'NOT_FOUND', 'Offer not found.');
    if (r.error) return fail(res, 409, 'OFFER_CLOSED', 'This offer is no longer available.');
    // Team 2's A10: he is busy then now, so he leaves the other queues whose times clash with this job.
    const b = r.booking;
    const clashing = (await store.aideJobs(b.aide_id))
      .filter((j) => j.offer_status === 'open' && !j.aide_id && j.id !== b.id && clashes(j, b))
      .map((j) => j.id);
    if (clashing.length) await store.aideLeaveQueue(b.aide_id, clashing);
    res.json({ booking: r.booking });
  });
  app.post('/api/bookings/:id/offers/:offerId/decline', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    if (!(await store.declineOffer(req.residentId, req.params.id, req.params.offerId)))
      return fail(res, 404, 'NOT_FOUND', 'Offer not found.');
    res.status(204).end();
  });
  app.post('/api/bookings/:id/messages', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    const booking = await store.findBooking(req.residentId, req.params.id);
    if (!booking) return bookingNotFound(res);
    if (chatShut(res, booking)) return;
    const { value, fields } = validateMessage(req.body);
    if (fields) return badFields(res, fields);
    const message = await store.addMessage({
      booking_id: booking.id,
      aide_id: booking.aide_id,
      sender: 'resident',
      body: value.body,
    });
    res.status(201).json({ message });
  });
  app.post('/api/bookings/:id/photos', requireResident, photoParser, async (req, res) => {
    if (!validIds(req, res)) return;
    const booking = await store.findBooking(req.residentId, req.params.id);
    if (!booking) return bookingNotFound(res);
    const message = await sendPhoto(req, res, booking, booking.aide_id, 'resident');
    if (message) res.status(201).json({ message });
  });
  // U16, U17: rate, tip and close a completed job.
  app.post('/api/bookings/:id/review', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    const { value, fields } = validateReview(req.body);
    if (fields) return badFields(res, fields);
    const booking = await store.saveReview(req.residentId, req.params.id, value);
    if (booking) return res.json({ booking });
    if (!(await store.findBooking(req.residentId, req.params.id))) return bookingNotFound(res);
    fail(res, 409, 'CANNOT_REVIEW', 'You can rate a job once, after it is completed.');
  });

  // U16, U17: "Skip for now" on the order summary, remembered on every device (open item 52).
  app.post('/api/bookings/:id/skip-rating', requireResident, async (req, res) => {
    if (!validIds(req, res)) return;
    const booking = await store.skipRating(req.residentId, req.params.id);
    if (booking) return res.json({ booking });
    if (!(await store.findBooking(req.residentId, req.params.id))) return bookingNotFound(res);
    fail(res, 409, 'CANNOT_SKIP', 'Only a completed job that is not rated yet can be skipped.');
  });

  // Mock Mang Juan aide side, for testing the resident flow without Team 2's app. One shared key
  // (MOCK_AIDE_KEY) instead of a login; the page says which Manong it acts as in each request (aide_id).
  if (mockAide) {
    const S = BOOKING_STATES;
    const hash = (v) => createHash('sha256').update(String(v)).digest();
    const keyFails = counter(10, 15 * 60 * 1000);
    // The page itself holds no data, so only the API is locked. No key set means locked, never open.
    app.use('/api/mock-aide', (req, res, next) => {
      if (!mockAideKey)
        return fail(res, 503, 'MOCK_AIDE_KEY_MISSING', 'Set MOCK_AIDE_KEY on the server first.');
      const wait = keyFails.wait(req.ip);
      if (wait) return tooMany(res, wait);
      if (!timingSafeEqual(hash(req.get('x-mock-aide-key') ?? ''), hash(mockAideKey))) {
        keyFails.add(req.ip);
        return fail(res, 401, 'BAD_MOCK_AIDE_KEY', 'Wrong mock aide password.');
      }
      next();
    });
    const aideOf = async (req, res) => {
      // In the JSON body, or ?aide_id= when the body is a photo.
      const id = Buffer.isBuffer(req.body) ? req.query.aide_id : req.body?.aide_id;
      const aide = typeof id === 'string' && UUID.test(id) ? await store.findAide(id) : null;
      if (!aide) badFields(res, { aide_id: 'Choose which Manong you are.' });
      return aide;
    };
    const aideBooking = async (req, res) => {
      const b = UUID.test(req.params.id) ? await store.aideFindBooking(req.params.id) : null;
      if (!b) bookingNotFound(res);
      return b;
    };
    const notYours = (res) =>
      fail(res, 409, 'NOT_YOUR_JOB', 'Only the Manong booked for this job can do that.');
    // Team 2's A04, A05, A19. Main has no table for availability yet, so the mock keeps it here.
    // shortcut: in memory, back to "takes anything" when the server restarts; move it to the
    // database once Team 2 adds availability there.
    const availability = new Map();
    const availOf = (id) => availability.get(id) ?? DEFAULT_AVAILABILITY;
    // A write refused by row level security (see notSetUp) answers 503 and returns undefined.
    const guarded = async (res, fn) => {
      try {
        return await fn();
      } catch (e) {
        if (e.code !== NO_POLICY) throw e;
        notSetUp(res);
      }
    };

    app.get('/api/mock-aide/aides', async (req, res) => {
      const aides = await store.aideList();
      res.json({ aides: aides.map((a) => ({ ...a, availability: availOf(a.id) })) });
    });
    app.put('/api/mock-aide/aides/:aideId/availability', async (req, res) => {
      if (!UUID.test(req.params.aideId) || !(await store.findAide(req.params.aideId)))
        return fail(res, 404, 'NOT_FOUND', 'No such Manong.');
      const { value, fields } = validateAvailability(req.body);
      if (fields) return badFields(res, fields);
      availability.set(req.params.aideId, value);
      res.json({ availability: value });
    });
    // His jobs, queue entries and earnings (A17, A18).
    app.get('/api/mock-aide/aides/:aideId/jobs', async (req, res) => {
      if (!UUID.test(req.params.aideId)) return fail(res, 404, 'NOT_FOUND', 'No such Manong.');
      res.json({ jobs: await store.aideJobs(req.params.aideId) });
    });
    app.get('/api/mock-aide/condos', async (req, res) => {
      res.json({ condos: await store.aideCondos() });
    });
    // Manage the test Manongs: add one, or change his services, condos or active flag.
    app.post('/api/mock-aide/aides', async (req, res) => {
      const { value, fields } = validateAide(req.body);
      if (fields) return badFields(res, fields);
      const aide = await guarded(res, () => store.aideCreate(value));
      if (aide) res.status(201).json({ aide });
    });
    app.patch('/api/mock-aide/aides/:aideId', async (req, res) => {
      const notFound = () => fail(res, 404, 'NOT_FOUND', 'No such Manong.');
      if (!UUID.test(req.params.aideId)) return notFound();
      const { value, fields } = validateAide(req.body, { partial: true });
      if (fields) return badFields(res, fields);
      const aide = await guarded(res, () => store.aideUpdate(req.params.aideId, value));
      if (aide === undefined) return; // refused, already answered
      if (!aide) return notFound();
      res.json({ aide });
    });
    app.get('/api/mock-aide/bookings', async (req, res) => {
      const bookings = await store.aideListBookings();
      for (const b of bookings) {
        b.messages = await withLinks(b.messages);
        b.attachments = await photoLinks(b.attachments);
      }
      res.json({ bookings });
    });
    // Clean sweep so the free database doesn't fill up with test bookings. Irreversible, so the body
    // must say { confirm: 'DELETE' }. Answers { deleted, kept }: paid non-cash jobs are kept.
    app.delete('/api/mock-aide/bookings', async (req, res) => {
      if (req.body?.confirm !== 'DELETE')
        return badFields(res, { confirm: 'Send confirm: "DELETE" to delete every booking.' });
      res.json(await store.aideDeleteAllBookings());
    });
    // The booked Manong confirms he was paid for his completed job (cash or GCash, as the resident
    // chose). The resident sees Paid; no payment gateway is involved.
    app.post('/api/mock-aide/bookings/:id/paid', async (req, res) => {
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      let payment;
      try {
        payment = await store.aideMarkPaid(booking.id, aide.id);
      } catch (e) {
        if (e.code === NO_POLICY) return notSetUp(res);
        throw e;
      }
      if (!payment)
        return fail(
          res,
          409,
          'CANNOT_MARK_PAID',
          'Only the booked Manong can mark a completed job paid, once.',
        );
      res.status(201).json({ payment });
    });
    // The Manong accepts the request and joins its queue at the resident's price. One entry per Manong.
    app.post('/api/mock-aide/bookings/:id/offers', async (req, res) => {
      const { fields } = validateOffer(req.body);
      if (fields) return badFields(res, fields);
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      const problem = checkOffer(aide, booking, {
        availability: availOf(aide.id),
        jobs: await store.aideJobs(aide.id),
      });
      if (problem) return fail(res, 409, problem.code, problem.message);
      const offer = await store.aideMakeOffer(booking.id, aide.id);
      if (!offer)
        return fail(
          res,
          409,
          'CANNOT_OFFER',
          "You're already in the queue, or the request is closed.",
        );
      res.status(201).json({ offer });
    });
    // A08: he leaves the queue of a request he joined, while the resident hasn't picked anyone.
    app.post('/api/mock-aide/bookings/:id/offers/leave', async (req, res) => {
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      if (!(await store.aideLeaveQueue(aide.id, [booking.id])))
        return fail(res, 409, 'NOT_QUEUED', "You aren't waiting in this request's queue.");
      res.status(204).end();
    });
    // Start, bill (log extra charges after the job), finish, or decline a request nobody can take.
    // Finishing needs no approval from the resident.
    app.patch('/api/mock-aide/bookings/:id/status', async (req, res) => {
      const to = req.body?.status;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      if (
        ![S.IN_PROGRESS, S.BILLING, S.COMPLETED, S.DECLINED].includes(to) ||
        !canTransition(booking.booking_type, booking.status, to)
      )
        return fail(
          res,
          409,
          'BAD_TRANSITION',
          `A ${booking.booking_type} booking can't go from ${booking.status} to ${to}.`,
        );
      if (to === S.DECLINED) {
        if (booking.aide_id) return notYours(res);
      } else {
        const aide = await aideOf(req, res);
        if (!aide) return;
        if (booking.aide_id !== aide.id) return notYours(res);
      }
      // A14: what he did, required before billing (main refuses Billing without it).
      let report = null;
      if (to === S.BILLING) {
        const r = validateReport(req.body);
        if (r.fields) return badFields(res, r.fields);
        report = r.value.report;
      }
      // bypass_date lets testers start a scheduled job days early (this route is the mock aide only).
      if (to === S.IN_PROGRESS && req.body?.bypass_date !== true && tooEarlyToStart(booking))
        return fail(
          res,
          409,
          'TOO_EARLY',
          `This job is booked for ${new Date(booking.scheduled_for).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}. It can start ${EARLY_START_MINUTES} minutes before. Tick "Bypass the date" to start it now.`,
        );
      const moved = await store.aideSetStatus(
        booking.id,
        booking.status,
        to,
        booking.aide_id,
        report,
      );
      if (!moved) return fail(res, 409, 'STALE', 'The booking changed. Refresh and try again.');
      res.json({ booking: moved });
    });
    app.patch('/api/mock-aide/bookings/:id/progress', async (req, res) => {
      const { value, fields } = validateProgress(req.body);
      if (fields) return badFields(res, fields);
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      const moved = await store.aideSetProgress(booking.id, aide.id, value);
      if (!moved) return notYours(res);
      res.json({ booking: moved });
    });
    // The booked Manong cancels before starting; the request goes back to waiting for offers.
    app.post('/api/mock-aide/bookings/:id/withdraw', async (req, res) => {
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      const moved = await store.aideWithdraw(booking.id, aide.id);
      if (!moved) return notYours(res);
      res.json({ booking: moved });
    });
    app.post('/api/mock-aide/bookings/:id/charges', async (req, res) => {
      const { value, fields } = validateCharge(req.body);
      if (fields) return badFields(res, fields);
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      const charge = await store.aideAddCharge(booking.id, aide.id, value);
      if (!charge) return notYours(res);
      res.status(201).json({ charge });
    });
    // A13: a charge logged by mistake is voided (kept, but off the bill).
    app.post('/api/mock-aide/bookings/:id/charges/:chargeId/void', async (req, res) => {
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      if (!UUID.test(req.params.chargeId)) return fail(res, 404, 'NOT_FOUND', 'Charge not found.');
      const charge = await store.aideVoidCharge(booking.id, req.params.chargeId, aide.id);
      if (!charge)
        return fail(
          res,
          409,
          'CANNOT_VOID',
          'Only the booked Manong can void a charge on his job, before it is finished.',
        );
      res.json({ charge });
    });
    app.post('/api/mock-aide/bookings/:id/photos', photoParser, async (req, res) => {
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      if (booking.aide_id !== aide.id) return notYours(res);
      const message = await sendPhoto(req, res, booking, aide.id, 'aide');
      if (message) res.status(201).json({ message });
    });
    app.post('/api/mock-aide/bookings/:id/messages', async (req, res) => {
      const { value, fields } = validateMessage(req.body);
      if (fields) return badFields(res, fields);
      const aide = await aideOf(req, res);
      if (!aide) return;
      const booking = await aideBooking(req, res);
      if (!booking) return;
      if (booking.aide_id !== aide.id) return notYours(res);
      if (chatShut(res, booking)) return;
      const message = await store.addMessage({
        booking_id: booking.id,
        aide_id: aide.id,
        sender: 'aide',
        body: value.body,
      });
      res.status(201).json({ message });
    });
  }

  app.use('/api', (req, res) => fail(res, 404, 'NOT_FOUND', 'No such endpoint.'));

  if (mockAide)
    app.use(
      '/mock-aide',
      express.static(MOCK_AIDE_DIR, { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }),
    );

  // The prototype is the front end for now. Same origin as the API, so no CORS and no second host.
  app.use(
    express.static(PROTOTYPE_DIR, { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }),
  );

  // Express 5 sends rejected async handlers here.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.too.large' && req.is('image/*'))
      return fail(res, 413, 'TOO_LARGE', 'Photos can be up to 2 MB.');
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')
      return fail(res, 400, 'VALIDATION_ERROR', 'The request body is not valid JSON.');
    console.error(`${req.method} ${req.path}:`, err.message);
    fail(res, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  });
  return app;
}

// Exported without listen() so Supertest and the Vite dev server can mount it.
export const app = createApp();
