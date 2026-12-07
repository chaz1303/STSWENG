// Hash routes (#/home, #/b/<id>, ...). The browser's own history drives Back, so the phone's back
// gesture and the in-app back button agree. `dir` tells the paint which way the new screen slides in.
import { render } from './state.js';

export const nav = { dir: 'none', depth: history.state?.depth ?? 0 };

export function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(query) };
}

// Goes to `#/path`. replace swaps the current entry (no Back to it); tab switches don't slide.
export function go(path, { replace = false, tab = false } = {}) {
  const url = '#/' + path.replace(/^#?\/?/, '');
  if (url === location.hash) return render();
  nav.dir = tab ? 'none' : replace ? 'up' : 'fwd';
  if (replace || tab) history.replaceState({ depth: nav.depth }, '', url);
  else history.pushState({ depth: ++nav.depth }, '', url);
  render();
}

// Back inside the app; with nothing behind (opened from a link), go to `fallback`.
export function back(fallback = 'home') {
  if (nav.depth > 0) history.back();
  else go(fallback, { replace: true });
}

addEventListener('popstate', (e) => {
  const d = e.state?.depth ?? 0;
  nav.dir = d < nav.depth ? 'back' : 'fwd';
  nav.depth = d;
  render();
});
