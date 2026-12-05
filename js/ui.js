'use strict';
/* =====================================================================
   ui.js: form-field builders and the main render() function.

   How editing works: every field carries
       data-scope = which object it edits ('meet', 'lifter', 'ui', 's:<sessionId>')
       data-k     = the property path inside it, e.g. "attempts.squat.0"
   actions.js listens for input on all fields, writes the value with
   setPath(), saves, and calls render(). render() rebuilds the page
   and puts the cursor back where it was, so typing isn't interrupted.
   ===================================================================== */

const TABS = [['lifters', 'Lifters'], ['meet', 'Meet & Flights'], ['timeline', 'Timeline'], ['data', 'Save / Load']];

/** Message shown once at the top (e.g. "this plan was made by a newer version"). */
let pageNotice = '';

/** Key of the on-page "Are you sure?" bar currently showing (null = none). See confirmButton(). */
let pendingConfirm = null;

/* ---------- Field builders (return HTML strings) ---------- */

/**
 * Text-like input. options: { type, mode, placeholder, invalid, caps }
 *   mode = the phone keyboard to show: 'decimal' (numbers only, the default), 'numeric',
 *          or 'text' (full keyboard: needed for names, "bar", and ranges like 200-205,
 *          since the iPhone number pad has no dash).
 *   caps = true to capitalise words (names); everything else has autocorrect off.
 * Number fields use type=text + inputmode so the cursor position can be restored.
 */
function field(scope, path, value, options = {}) {
  const type = options.type || 'text';
  const textAttrs = type === 'text'
    ? `inputmode="${options.mode || 'decimal'}" autocapitalize="${options.caps ? 'words' : 'off'}" autocorrect="off" spellcheck="false"`
    : '';
  return `<input type="${type}" ${textAttrs} data-scope="${scope}" data-k="${path}" value="${esc(value)}"
    placeholder="${esc(options.placeholder || '')}" ${options.invalid ? 'class="invalid"' : ''} autocomplete="off">`;
}

/** Fields you type into (these keep focus while you type; dropdowns, checkboxes and date/time pickers don't). */
function isTypingField(el) {
  return el?.tagName === 'TEXTAREA' || (el?.tagName === 'INPUT' && el.type === 'text');
}

/** Dropdown. choices: [[value, label], …] */
function dropdown(scope, path, value, choices) {
  const opts = choices.map(([v, label]) =>
    `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(label)}</option>`).join('');
  return `<select data-scope="${scope}" data-k="${path}">${opts}</select>`;
}

/** Checkbox with its label. */
function checkbox(scope, path, checked, label) {
  return `<label class="inline"><input type="checkbox" data-scope="${scope}" data-k="${path}" ${checked ? 'checked' : ''}> ${label}</label>`;
}

/**
 * A button that asks "Are you sure?" on the page before running ACTIONS[action].
 * First tap shows the question with "Yes" / "Cancel"; only "Yes" runs the action.
 * key must be unique on the page (it says which question is open).
 */
function confirmButton(key, label, question, yesLabel, action, data = {}, cls = 'btn sm') {
  if (pendingConfirm !== key) return button(label, 'askConfirm', { key }, cls);
  return `<div class="confirm" role="alertdialog"><span>${question}</span>
    ${button(yesLabel, action, data, 'btn sm pri')}${button('Cancel', 'cancelConfirm', {}, 'btn sm')}</div>`;
}

/** The warm-up collars toggle (one meet-wide setting, shown on the Meet tab and on every warm-up card). */
function collarsCheckbox() {
  const each = meetUnit() === 'kg' ? '2.5 kg' : '5.5 lb';
  return checkbox('meet', 'collars', state.meet.collars === true, `Competition collars on warm-ups (${each} × 2)`);
}

/** A button wired to ACTIONS[action]; extra data-* attributes from `data`. */
function button(label, action, data = {}, cls = 'btn') {
  const attrs = Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
  return `<button class="${cls}" data-act="${action}" ${attrs}>${label}</button>`;
}

/* ---------- Which object a field edits ---------- */

function currentLifter() {
  return state.lifters.find(l => l.id === state.ui.sel);
}

function scopeObject(scope) {
  if (scope === 'meet') return state.meet;
  if (scope === 'lifter') return currentLifter();
  if (scope === 'ui') return state.ui;
  if (scope?.startsWith('s:')) return state.sessions.find(s => s.id === scope.slice(2));
  return null;
}

/* ---------- Rendering ---------- */

const VIEWS = { lifters: () => viewLifters(), meet: () => viewMeet(), timeline: () => viewTimeline(), data: () => viewData() };

/** Rebuild header, tabs and the current tab, keeping focus/cursor and open <details>. */
function render() {
  const keep = rememberFocus();
  renderHeader();
  document.getElementById('nav').innerHTML = TABS.map(([id, label]) =>
    `<button class="${state.ui.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}">${label}</button>`).join('');
  const view = VIEWS[state.ui.tab] || VIEWS.lifters;
  const notice = pageNotice ? `<div class="warnbox noprint">${esc(pageNotice)} ${button('OK', 'dismissNotice', {}, 'btn sm')}</div>` : '';
  document.getElementById('view').innerHTML = notice + view();
  restoreFocus(keep);
}

function renderHeader() {
  document.getElementById('title').textContent = state.meet.name || 'Meet Day Handler';
  const date = state.meet.date && new Date(state.meet.date + 'T12:00')
    .toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const count = `${state.lifters.length} lifter${state.lifters.length === 1 ? '' : 's'}`;
  document.getElementById('meta').textContent = [date, count].filter(Boolean).join(' · ');
}

/** Note which field has focus (and cursor position) and which <details data-keep> are open. */
function rememberFocus() {
  const el = document.activeElement;
  let selection = null;
  try { selection = [el.selectionStart, el.selectionEnd]; } catch (e) { /* not a text field */ }
  return {
    key: el?.dataset?.k, scope: el?.dataset?.scope, selection,
    open: new Set([...document.querySelectorAll('details[data-keep][open]')].map(d => d.dataset.keep)),
  };
}

function restoreFocus({ key, scope, selection, open }) {
  document.querySelectorAll('details[data-keep]').forEach(d => { if (open.has(d.dataset.keep)) d.open = true; });
  if (!key) return;
  const el = document.querySelector(`[data-k="${CSS.escape(key)}"][data-scope="${CSS.escape(scope)}"]`);
  if (!el || !isTypingField(el)) return;
  el.focus();
  if (selection && selection[0] != null) {
    try { el.setSelectionRange(selection[0], selection[1]); } catch (e) { /* e.g. date inputs */ }
  }
}

/** True while the person is typing in / choosing from a field (so timers don't re-render under them). */
function isEditing() {
  return !!document.activeElement?.dataset?.k;
}
