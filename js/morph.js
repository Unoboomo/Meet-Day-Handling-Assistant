'use strict';
/* =====================================================================
   morph.js: update the page in place instead of replacing it.

   render() builds the new page as HTML. Swapping it in with innerHTML would
   destroy and recreate every element, including the box you're typing in.
   Phones then treat it as a brand-new box and reset the keyboard (e.g. back
   from the numbers/symbols page to letters) on every keystroke.

   morphChildren(live, fresh) walks both trees and only changes what differs:
   attributes, text, added/removed elements. Elements are matched by a key
   when they have one (form fields by data-scope + data-k, cards by
   data-section, anything with an id or data-keep), otherwise by position.
   The field you're typing in is never replaced or moved, and its value is
   never overwritten, so the keyboard and cursor stay exactly where they were.
   ===================================================================== */

/** A stable identity for an element, or null if it has none (then position is used). */
function morphKey(node) {
  if (node.nodeType !== 1) return null;
  const d = node.dataset;
  if (d.k) return `k:${d.scope}:${d.k}`;
  if (d.section) return `s:${d.section}`;
  if (d.keep) return `d:${d.keep}`;
  if (node.id) return `id:${node.id}`;
  return null;
}

/** Can `live` be updated to become `fresh` (same kind of node)? */
function morphCompatible(live, fresh) {
  if (live.nodeType !== fresh.nodeType) return false;
  if (live.nodeType !== 1) return true;
  return live.tagName === fresh.tagName && (live.tagName !== 'INPUT' || live.type === fresh.type);
}

/** Make the children of `live` match the children of `fresh`. */
function morphChildren(live, fresh) {
  let cursor = live.firstChild;
  for (const next of [...fresh.childNodes]) {
    const key = morphKey(next);
    let match = null;
    if (key) {
      // look ahead for the element with the same key
      for (let n = cursor; n; n = n.nextSibling) if (morphKey(n) === key) { match = n; break; }
    } else if (cursor && !morphKey(cursor) && morphCompatible(cursor, next)) {
      match = cursor;
    }
    if (match && morphCompatible(match, next)) {
      while (cursor && cursor !== match) {             // old nodes in between are gone
        const after = cursor.nextSibling;
        live.removeChild(cursor);
        cursor = after;
      }
      morphNode(match, next);
      cursor = match.nextSibling;
    } else {
      live.insertBefore(next, cursor);                 // brand-new node
    }
  }
  while (cursor) {                                      // anything left over is gone
    const after = cursor.nextSibling;
    live.removeChild(cursor);
    cursor = after;
  }
}

/** Update one node in place. */
function morphNode(live, fresh) {
  if (live.nodeType !== 1) {
    if (live.nodeValue !== fresh.nodeValue) live.nodeValue = fresh.nodeValue;
    return;
  }
  const focused = live === document.activeElement;
  // <details data-keep>: the open/closed state belongs to the person, not the template
  const keepOpen = live.tagName === 'DETAILS' && live.dataset.keep;

  for (const { name } of [...live.attributes]) {
    if (!fresh.hasAttribute(name) && !(keepOpen && name === 'open')) live.removeAttribute(name);
  }
  for (const { name, value } of [...fresh.attributes]) {
    if (keepOpen && name === 'open') continue;
    if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  }

  // data-own: a box the app never fills (backup name, pasted CSV): always keep what was typed.
  const own = live.hasAttribute('data-own');
  if (live.tagName === 'INPUT') {
    if (!focused && !own) {                             // never touch what's being typed
      if (live.type === 'checkbox' || live.type === 'radio') live.checked = fresh.hasAttribute('checked');
      else if (live.value !== (fresh.getAttribute('value') ?? '')) live.value = fresh.getAttribute('value') ?? '';
    }
    return;
  }
  if (live.tagName === 'TEXTAREA') {
    if (!focused && !own && live.value !== fresh.value) live.value = fresh.value;
    return;
  }
  morphChildren(live, fresh);
  if (live.tagName === 'SELECT' && !focused) {
    const chosen = fresh.querySelector('option[selected]');
    live.value = chosen ? chosen.value : (live.options[0]?.value ?? '');
  }
}

/** Replace the contents of `container` with `html`, changing only what differs. */
function morphHTML(container, html) {
  const fresh = document.createElement(container.tagName);
  fresh.innerHTML = html;
  morphChildren(container, fresh);
}
