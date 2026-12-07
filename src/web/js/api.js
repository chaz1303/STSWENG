// The resident API (src/server/app.js). The login token sits in localStorage; the server's CSP is what
// keeps injected scripts from reading it.
const KEY = 'mj_token';
export const token = {
  get() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set(t) {
    try {
      if (t) localStorage.setItem(KEY, t);
      else localStorage.removeItem(KEY);
    } catch {
      /* private mode: the session lasts until the tab closes */
    }
  },
};

// Calls the API. Resolves with the JSON body; rejects with the server's error object
// ({ code, message, fields }), or { offline: true } when the server can't be reached or failed.
export let onSignedOut = () => {};
export const whenSignedOut = (fn) => (onSignedOut = fn);
export async function api(method, path, body) {
  let r;
  const blob = body instanceof Blob; // photos go as their own bytes
  try {
    const t = token.get();
    r = await fetch('/api' + path, {
      method,
      headers: { ...(body && { 'Content-Type': blob ? body.type : 'application/json' }), ...(t && { Authorization: 'Bearer ' + t }) },
      body: blob ? body : body && JSON.stringify(body),
    });
  } catch {
    throw { offline: true };
  }
  const j = await r.json().catch(() => null);
  if (r.ok) return j || {};
  if (r.status === 401 && !path.startsWith('/auth')) {
    token.set(null);
    onSignedOut();
  }
  if (!j || !j.error || r.status >= 500) throw { offline: true };
  throw j.error;
}

// One line a person can act on, from any API failure.
export const why = (e) =>
  e?.offline ? "Can't reach Mang Juan right now. Check your connection and try again." : (e?.fields && Object.values(e.fields)[0]) || e?.message || 'Something went wrong. Try again.';

// Phone photos are bigger than the server's 2 MB: send a JPEG of at most 1600 px.
export async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.85));
}
