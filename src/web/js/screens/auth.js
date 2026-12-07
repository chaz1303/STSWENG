// Welcome, Log in and Sign up, drawn as the original yellow screens (flow5.css .f5auth, a 375 x 812 frame).
import { html, raw } from '../dom.js';
import { st } from '../state.js';
import { icon, i5, error } from '../ui.js';

const logo = (top, left) => html`<img class="f5logo" style="top:${top}px;left:${left}px" src="assets/f5/manong-logo.png" alt="manong" />`;

// The welcome wheel: the centre card is solid, the ones above and below fade. It turns on its own (main.js)
// and a tap on a card brings it to the centre.
const CARDS = [
  ['Aircon Cleaning', i5('ic-aircon'), '#eff6ff', '', 'Now or scheduled'],
  ['Electrical & Wiring', i5('ic-electrical'), '#fffbeb', '', 'Outlets, switches & breakers'],
  ['Plumbing & Leaks', i5('ic-plumbing'), '#ecfeff', '', 'Leaks, drains & toilets'],
  ['Moving', icon('truck'), '#f5f3ff', '#7c3aed', 'Boxes to whole-unit moves'],
  ['Locksmith', icon('key'), '#fef2f2', '#dc2626', 'Lockouts & lock changes'],
  ['House Repairs', icon('hammer'), '#ecfdf5', '#059669', 'Doors, cabinets & walls'],
];
function wheel() {
  const n = CARDS.length, at = st.wheel || 0;
  return html`<div class="f5wheel">${CARDS.map(([title, ico, bg, tone, line], i) => {
    let o = (i - at + n) % n;
    if (o > n / 2) o -= n; // the nearest way round, so the list loops
    const on = o === 0;
    return html`<div class="f5hc f5wc ${on ? 'on' : ''}" data-key="w${i}" data-on="wheelTo" data-arg="${i}" aria-hidden="${!on}" style="transform:translateY(${o * 64}px) scale(${on ? 1 : 0.9});opacity:${on ? 1 : Math.abs(o) === 1 ? 0.4 : 0}">
      <span class="ic" style="background:${bg}${tone ? `;color:${tone}` : ''}">${ico}</span><span><b>${title}</b><small>${line}</small></span></div>`;
  })}</div>`;
}
// Letters rise in one after another, once (motion.css .ch). Screen readers get the plain line.
const letters = (text, from) => html`<span aria-hidden="true">${[...text].map((c, i) => (c === ' ' ? ' ' : html`<span class="ch" style="--i:${from + i}">${c}</span>`))}</span>`;

export function welcome() {
  const a = 'Your trusted handyman,', b = 'always on call.';
  return html`<div class="f5auth">
    ${logo(-22, 27)}
    <div class="f5head"><h2 aria-label="${a} ${b}">${letters(a, 0)}<br /><u>${letters(b, a.length)}</u></h2>
      <p>Book certified Filipino technicians for aircon,<br />electrical, plumbing &amp; urgent home fixes in<br />minutes.</p></div>
    <i class="f5glow"></i>
    ${wheel()}
    <span class="f5top">TOP RATED PROS</span>
    <span class="f5pill p1">${i5('ic-bolt')}Vetted Kuya Pros</span><span class="f5pill p3">${i5('ic-clock')}Same-day Arrival</span><span class="f5pill p2">${i5('ic-shield')}Upfront Rates</span>
    <p class="f5proof">${i5('ic-star')}Manongs <b>accredited by your condo</b></p>
    <div class="f5wfoot">
      <button class="f5start" data-on="goTo" data-arg="signup"><span>Get Started</span><i>${i5('ic-arrow')}</i></button>
      <button class="f5have" data-on="goTo" data-arg="login">I already have an account</button>
      <p class="f5legal">By proceeding, you agree to Mang Juan's <button data-on="say" data-arg="The terms and privacy policy aren't published yet.">Terms of Service</button> &amp;<br /><button data-on="say" data-arg="The terms and privacy policy aren't published yet.">Privacy Policy</button>.</p>
    </div>
  </div>`;
}

export function login() {
  const f = st.form;
  return html`<div class="f5auth">
    ${logo(50, 28)}
    <button class="f5bk" data-on="goBack" data-arg="" aria-label="Back">${i5('ic-back-square')}</button>
    <form class="f5form" id="loginForm" data-submit="login" novalidate>
      <label for="f5mob">Mobile Number or Email</label>
      <div class="f5in"><button type="button" class="f5cc" data-on="say" data-arg="Mobile numbers are Philippine (+63) only for now" aria-label="Country code +63">+63${i5('ic-caret')}</button>
        <input id="f5mob" data-bind="id" maxlength="254" value="${f.id || ''}" placeholder="9xx xxx xxxx or name@email.com" autocomplete="username" /></div>
      <label for="f5pw" style="margin-top:16px">Password</label>
      <div class="f5in pw"><input id="f5pw" data-bind="pw" type="${f.showPw ? 'text' : 'password'}" value="${f.pw || ''}" placeholder="Password" autocomplete="current-password" maxlength="200" />
        <button type="button" data-on="togglePw" aria-label="${f.showPw ? 'Hide' : 'Show'} password">${f.showPw ? icon('eye') : i5('ic-eye-off')}</button></div>
      ${error('login')}
      <div class="f5forgot"><button type="button" data-on="sheet" data-arg="forgot">Forgot password?</button></div>
      <button class="f5login ${st.busy === 'login' ? 'is-busy' : ''}" type="submit" ${raw(st.busy === 'login' ? 'disabled' : '')}>${st.busy === 'login' ? 'Logging in…' : 'Log in'}</button>
    </form>
    <div class="f5alt"><div class="f5or"><span>or continue with</span></div>
      <div class="f5soc"><button data-on="google">${i5('ic-google')}Google</button><button data-on="comingSoon" data-arg="Facebook">${i5('ic-facebook')}Facebook</button></div>
      <button class="f5apple" data-on="comingSoon" data-arg="Apple">${i5('ic-apple')}Apple</button></div>
    <p class="f5new">New to manong? <button data-on="goTo" data-arg="signup">Sign up</button></p>
  </div>`;
}

export function signup() {
  const f = st.form, g = st.google;
  const input = (id, label, bind, { type = 'text', ph = '', auto = '', max = 200, mode = '' } = {}) =>
    html`<label for="${id}">${label}</label><input id="${id}" data-bind="${bind}" type="${type}" value="${f[bind] || ''}" placeholder="${ph}" maxlength="${max}" ${raw(auto ? `autocomplete="${auto}"` : '')} ${raw(mode ? `inputmode="${mode}"` : '')} />`;
  return html`<div class="f5auth f5otp f5signup">
    <button class="f5bk" data-on="goBack" data-arg="" aria-label="Back">${i5('ic-back-square')}</button><h1 class="f5ttl0">${g ? 'Almost there' : 'Let’s Get Started'}</h1>
    <form class="f5reg" id="signupForm" data-submit="signup" novalidate>
      ${input('f5rn', 'Full Name', 'name', { ph: 'Juan Dela Cruz', auto: 'name', max: 100 })}
      ${g ? html`<label for="f5re">Email</label><input id="f5re" value="${g.email}" disabled />` : input('f5re', 'Email', 'email', { type: 'email', ph: 'name@email.com', auto: 'email', max: 254 })}
      ${input('f5rm', 'Mobile Number', 'mobile', { type: 'tel', ph: '0917 123 4567', auto: 'tel-national', max: 16, mode: 'tel' })}
      ${g ? '' : input('f5rp', 'Password', 'pw', { type: 'password', ph: '8+ characters, A-Z, 0-9, symbol', auto: 'new-password' })}
      ${error('signup')}
      <button class="f5next" type="submit" ${raw(st.busy === 'signup' ? 'disabled' : '')}>${st.busy === 'signup' ? 'Creating…' : 'Create account'}</button>
      ${g ? '' : html`<div class="f5or"><span>or continue with</span></div><div class="f5soc"><button type="button" data-on="google">${i5('ic-google')}Google</button></div>`}
      <p class="f5have-acc">Have an account? <button type="button" data-on="goTo" data-arg="login">Log in</button></p>
    </form>
  </div>`;
}
