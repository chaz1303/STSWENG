// Screens are plain functions that return HTML. html`` escapes every value unless it is raw() (or another
// html`` result), so data from the server can't inject markup. morph() then patches the live DOM to match,
// instead of replacing it: nodes that stay keep their focus, scroll, typed text and running transitions,
// which is what lets a selected chip animate into its new state.

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(String(s ?? ''));
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const part = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : v === false || v == null ? '' : esc(v));
export const html = (strings, ...vals) => raw(strings.reduce((out, s, i) => out + s + (i < vals.length ? part(vals[i]) : ''), ''));

const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

function syncAttrs(from, to) {
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  // Live form state isn't an attribute: copy it unless the person is typing in this field right now.
  if (from.nodeName === 'INPUT' || from.nodeName === 'TEXTAREA' || from.nodeName === 'SELECT') {
    if (from !== document.activeElement && from.value !== to.value) from.value = to.value;
    if (from.checked !== to.checked) from.checked = to.checked;
  }
}

function morphChildren(from, to) {
  const old = [...from.childNodes];
  const byKey = new Map(old.filter(keyOf).map((n) => [keyOf(n), n]));
  let i = 0;
  for (const want of [...to.childNodes]) {
    const k = keyOf(want);
    let have = k ? byKey.get(k) : old[i];
    if (have && !same(have, want)) have = null;
    if (!have) {
      from.insertBefore(want, from.childNodes[i] || null);
    } else {
      if (from.childNodes[i] !== have) from.insertBefore(have, from.childNodes[i] || null);
      if (have.nodeType === 1) {
        syncAttrs(have, want);
        // Elements that own their contents (a canvas, a file input) say so with data-keep.
        if (!have.hasAttribute('data-keep')) morphChildren(have, want);
      } else if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue;
    }
    i++;
  }
  while (from.childNodes.length > i) from.lastChild.remove();
}

// Patches `root`'s children to match the markup. Returns root.
export function morph(root, markup) {
  const t = document.createElement('template');
  t.innerHTML = String(markup);
  morphChildren(root, t.content);
  return root;
}
