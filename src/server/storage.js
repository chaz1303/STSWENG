// Chat photos in Supabase Storage: the private bucket chat-images (migration 009). The server uploads
// with the project's secret key and hands the apps signed links that expire, so a photo is only seen
// through a booking its viewer can open. Returns null when SUPABASE_URL or SUPABASE_SECRET_KEY is
// missing; the photo routes then answer 503.
const BUCKET = 'chat-images';
const LINK_SECONDS = 3600;

export function supabaseStorage({
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_SECRET_KEY,
} = {}) {
  if (!url || !key) return null;
  // The origin only, so a pasted API URL like https://<ref>.supabase.co/rest/v1/ still works.
  const base = `${new URL(url).origin}/storage/v1`;
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys only in apikey.
  const auth = { apikey: key, ...(key.startsWith('eyJ') && { Authorization: `Bearer ${key}` }) };
  // shortcut: grows with every photo ever shown until the server restarts; fine for a test project.
  const links = new Map();
  return {
    origin: new URL(url).origin,
    async upload(path, bytes, type) {
      const r = await fetch(`${base}/object/${BUCKET}/${path}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': type },
        body: bytes,
      });
      if (!r.ok) throw new Error(`Storage upload failed with ${r.status}`);
    },
    // Reused for most of its life so the apps' polling doesn't sign every photo on every poll.
    async link(path) {
      const hit = links.get(path);
      if (hit && hit.until > Date.now()) return hit.link;
      const r = await fetch(`${base}/object/sign/${BUCKET}/${path}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: LINK_SECONDS }),
      });
      if (!r.ok) return null;
      const link = `${base}${(await r.json()).signedURL}`;
      links.set(path, { link, until: Date.now() + (LINK_SECONDS - 600) * 1000 });
      return link;
    },
  };
}
