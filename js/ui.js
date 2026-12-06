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

const TABS = [['now', 'Now'], ['lifters', 'Lifters'], ['meet', 'Meet & Flights'], ['timeline', 'Timeline'], ['info', 'Info'], ['data', 'Save / Load'], ['rulebook', 'Rulebook'], ['guide', 'Guide']];

/** Message shown once at the top (e.g. "this plan was made by a newer version"). */
let pageNotice = '';

/** Key of the on-page "Are you sure?" bar currently showing (null = none). See confirmButton(). */
let pendingConfirm = null;

/* ---------- Field builders (return HTML strings) ---------- */

/**
 * Text-like input. options: { type, placeholder, invalid, caps }
 *   Every box uses the phone's standard keyboard, so "*", "-" and "bar" can be typed anywhere.
 *   caps = true to capitalise words (names); everything else has autocorrect off.
 *   (options.mode is accepted but ignored: number pads were dropped on purpose.)
 */
function field(scope, path, value, options = {}) {
  const type = options.type || 'text';
  const textAttrs = type === 'text'
    ? `inputmode="text" autocapitalize="${options.caps ? 'words' : 'off'}" autocorrect="off" spellcheck="false"`
    : '';
  return `<input type="${type}" ${textAttrs} data-scope="${scope}" data-k="${path}" value="${esc(value)}"
    placeholder="${esc(options.placeholder || '')}" class="${[options.invalid ? 'invalid' : '', hasTodo(value) ? 'todo' : ''].join(' ').trim()}"
    ${hasTodo(value) ? 'title="Marked with * : still to fill in"' : ''} autocomplete="off">`;
}

/** A notes box that starts one line tall and grows as you type (Enter adds a new line). */
function notesBox(scope, path, value, options = {}) {
  const todo = hasTodo(value);
  return `<textarea class="notes-box${todo ? ' todo' : ''}" rows="1" data-scope="${scope}" data-k="${path}"
    inputmode="text" autocapitalize="sentences" autocorrect="off" spellcheck="false" autocomplete="off"
    placeholder="${esc(options.placeholder || '')}" ${todo ? 'title="Marked with * : still to fill in"' : ''}>${esc(value)}</textarea>`;
}

/** Size every notes box to fit its text (for browsers without CSS field-sizing). */
function fitNotesBoxes(root = document) {
  root.querySelectorAll('textarea.notes-box').forEach(fitNotesBox);
}
function fitNotesBox(box) {
  if (CSS.supports?.('field-sizing', 'content')) return;
  box.style.height = 'auto';
  box.style.height = (box.scrollHeight + 2) + 'px';
}

/* ---------- Sections you can mark as checked ----------
   A checked section turns green and folds down to its title ("Show" peeks without un-checking).
   A section with "*" fields can't be checked until they're filled in.
   Marks are saved: lifter.checked[key], session.checked.session, meet.checked.settings. */

/** Sections opened with "Show" while checked. Not saved: everything folds again on reload. */
const peeking = new Set();

/** Lifter sections that can be checked, in page order (used for the roster's "5/7 checked"). */
const LIFTER_SECTIONS = ['info', 'dayof', 'attempts', 'totals', 'squat', 'bench', 'dead'];

function checkedStore(scope) {
  if (scope === 'lifter') return currentLifter()?.checked;
  if (scope === 'meet') return state.meet.checked;
  return scopeObject(scope)?.checked;
}

function peekKey(scope, key) {
  return scope === 'lifter' ? `${state.ui.sel}:${key}` : `${scope}:${key}`;
}

/** { done, collapsed } for a section, given how many "*" fields it has. */
function sectionState(scope, key, todos) {
  const done = checkedStore(scope)?.[key] === true && !todos;
  return { done, collapsed: done && !peeking.has(peekKey(scope, key)) };
}

/** The "Mark as checked" / "✓ Checked" / "Show" buttons, or the "✱ 2 to fill in" note. */
function checkControls(scope, key, todos, st) {
  if (todos) return `<span class="todo-count">✱ ${todos} to fill in</span>`;
  const data = `data-s="${esc(scope)}" data-key="${esc(key)}"`;
  const peek = st.done ? `<button class="btn sm" data-act="togglePeek" ${data}>${st.collapsed ? 'Show' : 'Hide'}</button>` : '';
  return peek + `<button class="btn sm check-btn ${st.done ? 'on' : ''}" data-act="toggleChecked" ${data}>${st.done ? '✓ Checked' : 'Mark as checked'}</button>`;
}

/**
 * A card with a header that can be marked as checked.
 * options: { scope, key, title (HTML), todos, actions (HTML), cls, heading: 'h2'|'h3', body (HTML),
 *            keepActions: true to show the actions even when folded (e.g. Duplicate / Delete lifter) }
 */
function checkableCard({ scope, key, title, todos = 0, actions = '', cls = '', heading = 'h2', body, keepActions = false }) {
  const st = sectionState(scope, key, todos);
  return `<div class="card ${cls} ${st.done ? 'is-checked' : ''} ${st.collapsed ? 'is-collapsed' : ''}" data-section="${esc(key)}">
    <div class="card-h"><${heading}>${st.done ? '<span class="tick">✓</span> ' : ''}${title}</${heading}>
      <div class="actions">${st.collapsed && !keepActions ? '' : actions}${checkControls(scope, key, todos, st)}</div></div>
    ${st.collapsed ? '' : body}</div>`;
}

/** How many fields in a lifter (or any object) are marked with "*" (still to fill in). */
function countTodos(obj) {
  if (typeof obj === 'string') return hasTodo(obj) ? 1 : 0;
  if (!obj || typeof obj !== 'object') return 0;
  return Object.values(obj).reduce((n, v) => n + countTodos(v), 0);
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

const VIEWS = { now: () => viewNow(), lifters: () => viewLifters(), meet: () => viewMeet(), timeline: () => viewTimeline(), data: () => viewData(), rulebook: () => viewRulebook(), info: () => viewShots(), guide: () => viewGuide() };

/** Rebuild header, tabs and the current tab, keeping focus/cursor and open <details>. */
function render() {
  const keep = rememberFocus();
  renderHeader();
  document.getElementById('nav').innerHTML = TABS.map(([id, label]) =>
    `<button class="${state.ui.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}">${label}</button>`).join('');
  const view = VIEWS[state.ui.tab] || VIEWS.lifters;
  const notice = pageNotice ? `<div class="warnbox noprint">${esc(pageNotice)} ${button('OK', 'dismissNotice', {}, 'btn sm')}</div>` : '';
  morphHTML(document.getElementById('view'), notice + view());   // in place: keeps the field you're typing in
  document.getElementById('popup').innerHTML = shotViewerHTML() || eventPopupHTML();
  fitNotesBoxes(document.getElementById('view'));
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
  if (!el || !isTypingField(el) || el === document.activeElement) return;   // normally still focused (morph keeps it)
  el.focus();
  if (selection && selection[0] != null) {
    try { el.setSelectionRange(selection[0], selection[1]); } catch (e) { /* e.g. date inputs */ }
  }
}

/** True while the person is typing in / choosing from a field (so timers don't re-render under them). */
function isEditing() {
  return !!document.activeElement?.dataset?.k;
}
