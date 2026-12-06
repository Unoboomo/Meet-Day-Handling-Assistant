'use strict';
/* =====================================================================
   actions.js: what happens when you click or type.

   Buttons carry data-act="name"; ACTIONS[name](button) runs on click.
   After an action the plan is saved and the page re-rendered, unless the
   action returns false (it handled that itself, or nothing changed).
   ===================================================================== */

const ACTIONS = {
  /* ----- navigation ----- */
  tab(b) { state.ui.tab = b.dataset.tab; backupMessage = ''; rulebookMessage = ''; shotsMessage = ''; openShotId = null; openEventKey = null; window.scrollTo(0, 0); },
  /* ----- event popup & Now tab (view-only: nothing saved) ----- */
  showEvent(b) { openEventKey = b.dataset.ev; return renderOnly(); },
  closeEventPopup() { openEventKey = null; return renderOnly(); },
  openLifterFromPopup(b) { openEventKey = null; state.ui.sel = b.dataset.id; state.ui.tab = 'lifters'; window.scrollTo(0, 0); },
  clearNowPreview() { nowPreview = ''; return renderOnly(); },
  /* ----- Info tab screenshots (stored on this device, not in the plan) ----- */
  openShot(b) { openShotId = b.dataset.id; return renderOnly(); },
  closeShot() { openShotId = null; return renderOnly(); },
  prevShot() { stepShot(-1); return renderOnly(); },
  nextShot() { stepShot(1); return renderOnly(); },
  shotsFilter(b) { shotsFilter = b.dataset.f; return renderOnly(); },
  deleteShot(b) { deleteShot(b.dataset.id).then(() => { shotsMessage = 'Screenshot deleted.'; render(); }); return false; },
  /* ----- rulebook (stored on this device, not in the plan) ----- */
  rulebookDownload() { if (!rulebookBusy) rulebookFromUSAPL(); return false; },
  rulebookRemove() { removeRulebook().then(() => { rulebookMessage = 'Removed from this device.'; render(); }); return false; },
  dismissNotice() { pageNotice = ''; },
  askConfirm(b) { pendingConfirm = b.dataset.key; },
  /** "Mark as checked" ⇄ "✓ Checked" on a section. */
  toggleChecked(b) {
    const store = checkedStore(b.dataset.s);
    if (!store) return false;
    store[b.dataset.key] = !store[b.dataset.key];
    peeking.delete(peekKey(b.dataset.s, b.dataset.key));
  },
  /** "Show" / "Hide" a checked section without un-checking it (not saved). */
  togglePeek(b) {
    const k = peekKey(b.dataset.s, b.dataset.key);
    if (peeking.has(k)) peeking.delete(k); else peeking.add(k);
    return renderOnly();
  },
  cancelConfirm() { pendingConfirm = null; },

  /* ----- lifters ----- */
  selectLifter(b) { state.ui.sel = b.dataset.id; },
  addLifter() {
    const lifter = newLifter();
    state.lifters.push(lifter);
    state.ui.sel = lifter.id;
  },
  duplicateLifter() {
    const copy = clone(currentLifter());
    copy.id = uid();
    copy.name += ' (copy)';
    copy.results = newResults();     // meet-day results and "checked" marks belong to the original
    copy.checked = {};
    state.lifters.push(copy);
    state.ui.sel = copy.id;
  },
  deleteLifter() {
    const l = currentLifter();
    if (!confirm(`Delete ${l.name}?`)) return false;
    state.lifters = state.lifters.filter(x => x.id !== l.id);
    state.ui.sel = state.lifters[0]?.id || null;
  },
  /** ✓ / ✗ buttons; tapping the active one again clears it. */
  markResult(b) {
    const result = currentLifter().results[b.dataset.l][+b.dataset.n];
    result.res = result.res === b.dataset.v ? '' : b.dataset.v;
  },

  /* ----- warm-ups ----- */
  addWarmupSet(b) {
    const sets = currentLifter().warmups[b.dataset.l].sets;
    const last = sets[sets.length - 1];
    sets.push({ pct: last ? String(Math.min(100, (toNumber(last.pct) || 80) + 4)) : '50', fixed: '', reps: '1', rest: last?.rest || '4' });
  },
  removeWarmupSet(b) { currentLifter().warmups[b.dataset.l].sets.splice(+b.dataset.i, 1); },
  resetWarmups(b) {
    const L = b.dataset.l;
    currentLifter().warmups[L] = defaultWarmup(L);
    currentLifter().checked[L] = false;            // changed: needs a fresh look
  },
  /** Copy this lifter's warm-up for one lift to the same lift of every other lifter (asked first, on the page). */
  applyWarmupsToAll(b) {
    const L = b.dataset.l, source = currentLifter();
    for (const l of state.lifters) {
      if (l === source) continue;
      const base = source.warmups[L].base === 'custom' ? L : source.warmups[L].base;   // custom weights are personal
      l.warmups[L] = { ...clone(source.warmups[L]), base, custom: '', stretchNotes: l.warmups[L].stretchNotes };   // their own notes stay
      l.checked[L] = false;                         // changed: needs a fresh look
    }
  },
  /** Copy this lifter's warm-up for one lift to their other two lifts (each based on its own opener). */
  copyWarmupToOtherLifts(b) {
    const from = b.dataset.l, lifter = currentLifter();
    for (const L of LIFTS) {
      if (L === from) continue;
      // sets + stretching time copy over; stretching notes stay per lift (hips for squat, shoulders for bench…)
      lifter.warmups[L] = { ...clone(lifter.warmups[from]), base: L, custom: '', basis: lifter.warmups[from].basis, stretchNotes: lifter.warmups[L].stretchNotes };
      lifter.checked[L] = false;                    // changed: needs a fresh look
    }
  },

  /* ----- sessions & flights ----- */
  addSession() {
    state.sessions.push(newSession('Session ' + (state.sessions.length + 1)));
    state.ui.tab = 'meet';
  },
  deleteSession(b) {
    if (!confirm('Delete this session? Its lifters move to the first remaining session.')) return false;
    state.sessions = state.sessions.filter(s => s.id !== b.dataset.sid);
    if (state.ui.tlSession === b.dataset.sid) state.ui.tlSession = 'all';   // don't leave the Timeline filtered to nothing
    const first = state.sessions[0];
    for (const l of state.lifters) {
      if (!state.sessions.some(s => s.id === l.sessionId)) { l.sessionId = first.id; l.flight = first.flights[0].name; }
    }
  },
  addFlight(b) {
    const s = sessionById(b.dataset.sid);
    const last = s.flights[s.flights.length - 1]?.name || '@';
    const name = /^[A-Y]$/.test(last) ? String.fromCharCode(last.charCodeAt(0) + 1) : '';
    s.flights.push({ name, count: '10' });
    clearLiveTaps(s);        // slot numbers shift when flights change
  },
  deleteFlight(b) {
    const s = sessionById(b.dataset.sid);
    s.flights.splice(+b.dataset.i, 1);
    clearLiveTaps(s);
  },

  /* ----- live tracking ----- */
  liveNext(b) {
    const s = sessionById(b.dataset.sid), L = b.dataset.l;
    const anchor = liveAnchor(s, L);
    const slot = anchor ? nextSlot(s, anchor) : { f: 0, r: 0, p: 0 };
    if (!slot) return false;
    recordTap(s, L, slot);
    state.ui.liveLift[s.id] = L;
  },
  liveJump(b) {
    const s = sessionById(b.dataset.sid), L = b.dataset.l;
    const want = state.ui.liveSet[s.id], counts = flightCounts(s);
    const f = Math.min(counts.length - 1, Math.max(0, +want.f || 0));
    const r = Math.min(2, Math.max(0, +want.r || 0));
    const p = Math.min(counts[f], Math.max(1, Math.round(toNumber(want.p) || 1))) - 1;
    recordTap(s, L, { f, r, p });
    state.ui.liveLift[s.id] = L;
  },
  liveUndo(b) {
    const s = sessionById(b.dataset.sid), L = b.dataset.l;
    s.live[L].taps.pop();
    if (hasStaleTaps(s, L)) s.live[L].taps = [];
  },
  liveClear(b) {
    const L = b.dataset.l;
    if (!confirm(`Stop live tracking for ${LIFT_NAME[L]}? Times for this lift go back to the plan.`)) return false;
    sessionById(b.dataset.sid).live[L] = { taps: [] };
  },

  /* ----- qualifying totals ----- */
  refreshQualifying() { refreshQualifying(true); render(); return false; },

  /* ----- printing & files ----- */
  printPage() { document.body.classList.remove('printing'); window.print(); return false; },   // the page itself, not a plan
  printPlan() { printPlan('full'); return false; },
  printPreMeetPlan() { printPlan('premeet'); return false; },
  downloadOfflineCopy() { downloadOfflineCopy(); return false; },
  downloadRunSheet() { downloadFile(`run-sheet-${fileDate()}.csv`, runSheetCSV(), 'text/csv'); return false; },
  downloadLiftersCSV() { downloadFile('lifters.csv', liftersCSV(), 'text/csv'); return false; },
  exportPlan() { downloadFile(`meet-plan-${fileDate()}.json`, JSON.stringify(state, null, 2), 'application/json'); return false; },
  importPastedLifters() {
    const n = importLiftersCSV(document.getElementById('csvIn').value);
    if (!n) {
      document.getElementById('csvMsg').textContent = 'No rows found (need a header row with a "name" column).';
      return false;
    }
    document.getElementById('csvIn').value = '';
    savePlan(); render();
    document.getElementById('csvMsg').textContent = `Imported ${n} row${n === 1 ? '' : 's'}.`;
    return false;
  },
  loadSiteData() { loadSiteData(); return false; },
  restoreBackup(b) {
    let plan = null;
    try { plan = JSON.parse(localStorage.getItem(b.dataset.k)); } catch (e) { /* unreadable */ }
    if (!plan) { alert('That backup could not be read.'); return false; }
    replacePlan(plan, `the backup "${b.dataset.k.slice(BACKUP_PREFIX.length)}"`);
    return false;
  },
  saveBackupNow() {
    const input = document.getElementById('backupName');
    const ok = saveManualBackup(input?.value);
    if (ok && input) input.value = '';
    backupMessage = ok ? '✓ Backup saved.' : '⚠ Could not save: this browser\'s storage is full. Delete old backups or export a file instead.';
    return renderOnly();
  },
  deleteBackup(b) { deleteBackup(b.dataset.k); return renderOnly(); },
  downloadBackup(b) {
    downloadFile(b.dataset.k.replace(/[^\w.-]+/g, '_') + '.json', localStorage.getItem(b.dataset.k) || '{}', 'application/json');
    return false;
  },

  /* ----- start over ----- */
  loadExample() {
    if (state.lifters.length && !confirm('Replace the current plan with example data? A backup of the current plan is kept.')) return false;
    saveBackup('before-example ' + new Date().toLocaleString());
    keepQualifyingCache(examplePlan());
  },
  eraseEverything() {
    if (!confirm('Erase all lifters, sessions and settings from this browser? A backup is kept under Backups.')) return false;
    saveBackup('before-erase ' + new Date().toLocaleString());
    keepQualifyingCache(defaultState());
  },
};

/* ---------- Helpers used by actions ---------- */

/** Re-draw without saving (for view-only changes like Show/Hide). */
function renderOnly() { render(); return false; }

function sessionById(id) { return state.sessions.find(s => s.id === id); }
function clearLiveTaps(session) { LIFTS.forEach(L => { session.live[L] = { taps: [] }; }); }
function fileDate() { return state.meet.date || todayStr(); }

/** Switch to a new plan but keep the downloaded USAPL totals. */
function keepQualifyingCache(plan) {
  const qt = state.qt;
  state = normalizePlan(plan);
  if (!qualifyingData() && qt?.parser === QT_PARSER && qt?.data) state.qt = qt;
}

/**
 * Replace the whole plan (import / data.json / restore), after checking it's
 * a plan, asking first, and backing up the current one. Returns true if done.
 */
function replacePlan(raw, description) {
  // Check the shape BEFORE preparing it (preparing fills in missing lists).
  const looksLikePlan = raw && typeof raw === 'object' && (Array.isArray(raw.lifters) || Array.isArray(raw.sessions));
  const { plan, note } = looksLikePlan ? preparePlan(raw) : { plan: null, note: '' };
  if (!plan) {
    alert(`${description} doesn't look like a Meet Day Handler plan.`);
    return false;
  }
  const n = state.lifters.length;
  if (n && !confirm(`Replace your current plan (${n} lifter${n === 1 ? '' : 's'}) with ${description}? A backup of the current plan is kept under Save / Load → Backups.`)) return false;
  saveBackup('before-import ' + new Date().toLocaleString());
  keepQualifyingCache(plan);
  if (note && /newer/.test(note)) pageNotice = `This plan was ${note}.`;
  savePlan();
  render();
  return true;
}

async function importPlanFile(file) {
  let raw;
  try { raw = JSON.parse(await file.text()); }
  catch (e) { alert("That file isn't a plan export (.json)."); return; }
  if (replacePlan(raw, 'the imported file')) alert('Plan imported.');
}

async function loadSiteData() {
  let raw;
  try {
    const res = await fetch('data.json', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    raw = await res.json();
  } catch (e) { alert('No readable data.json found next to this page.'); return; }
  replacePlan(raw, 'data.json from this site');
}

/**
 * Fill the hidden print area with a plan and open the print dialog.
 * kind: 'full' (everything) or 'premeet' (before weigh-ins: no times, order or rack heights).
 * The "printing" class only matters when printing (see the @media print rules), so it is
 * left on until the dialog closes. Some phones (iPhone) open the dialog without pausing the
 * page, so removing it on a timer could print the app screen instead of the plan.
 */
function printPlan(kind = 'full') {
  document.getElementById('printArea').innerHTML = kind === 'premeet' ? preMeetReportHTML() : reportHTML();
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

/* ---------- Offline copy: one self-contained .html with the plan inside ----------
   The marker strings are built in pieces on purpose: this file gets copied
   INTO the offline page, and must not contain the literal tags it searches for. */

const EMBED_MARK = '<!-' + '-EMBED-' + '->';
const EMBED_OPEN = '<scr' + 'ipt id="emb' + 'edded">';
const SCRIPT_CLOSE = '</scr' + 'ipt>';

async function fetchText(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
  return res.text();
}

/** Replace <link rel="stylesheet"> and <script src> with their contents. */
async function inlineAssets(html) {
  const cssLinks = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)];
  for (const [tag, href] of cssLinks) {
    const css = await fetchText(href);
    html = html.replace(tag, () => `<style>\n${css}\n</style>`);   // function form: "$" in the text is taken literally
  }
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)];
  for (const [tag, src] of scripts) {
    const code = (await fetchText(src)).replace(/<\/script/gi, '<\\/script');
    html = html.replace(tag, () => '<scr' + 'ipt>\n' + code + '\n' + SCRIPT_CLOSE);
  }
  return html;
}

async function downloadOfflineCopy() {
  let html;
  try {
    if (location.protocol === 'file:') throw new Error('already an offline copy');
    html = await inlineAssets(await fetchText(location.href.split('#')[0]));
  } catch (e) {
    // Already running from an offline copy (everything is inline): reuse this page.
    html = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  }
  // Remove any previously embedded plan, then embed the current one at the marker.
  const old = html.indexOf(EMBED_OPEN);
  if (old >= 0) html = html.slice(0, old) + EMBED_MARK + html.slice(html.indexOf(SCRIPT_CLOSE, old) + SCRIPT_CLOSE.length);
  const at = html.indexOf(EMBED_MARK);
  if (at < 0) { alert('Could not build the offline copy.'); return; }
  const data = JSON.stringify({ ...state, savedAt: state.savedAt || Date.now() }).replace(/</g, '\\u003c');
  html = html.slice(0, at) + EMBED_OPEN + 'window.EMBEDDED_PLAN=' + data + ';' + SCRIPT_CLOSE + html.slice(at + EMBED_MARK.length);
  downloadFile(`meet-plan-offline-${fileDate()}.html`, html, 'text/html');
}

/* ---------- Typing in fields ---------- */

/** Side effects of particular field changes. */
function afterFieldChange(scope, path, value, previous) {
  const lifter = currentLifter();
  if (scope === 'lifter' && path === 'sex' && lifter.cls && !(WEIGHT_CLASSES[value] || []).includes(lifter.cls)) {
    lifter.cls = '';                                 // e.g. 82.5 isn't a women's class
  }
  if (scope === 'lifter' && path === 'sessionId') {
    const s = sessionOf(lifter);
    if (!s.flights.some(f => f.name === lifter.flight)) lifter.flight = s.flights[0]?.name || '';
  }
  if (scope === 'meet' && path === 'unit') swapUnitDefaults(value);
  if (scope.startsWith('s:') && /^flights\.\d+\.name$/.test(path) && renameGroup) {
    // renaming a flight: move the lifters who were in it when you started editing, and only them.
    // (Matching by the old name would grab another flight's lifters if the name passes through
    // theirs while you type, e.g. renaming "B" to "AB" goes "B" → "" → "A" → "AB".)
    for (const l of state.lifters) if (renameGroup.has(l.id)) l.flight = value;
  }
}

/** Switching kg ↔ lb: swap bar weight and rounding if they're still the defaults. */
function swapUnitDefaults(unit) {
  const m = state.meet;
  if (unit === 'lb') { if (m.bar === '20') m.bar = '45'; if (m.roundTo === '2.5') m.roundTo = '5'; }
  else { if (m.bar === '45') m.bar = '20'; if (m.roundTo === '5') m.roundTo = '2.5'; }
}

/** Value a field had when you started editing it. */
let valueOnFocus = null;
/** When editing a flight's name: ids of the lifters in that flight at that moment. */
let renameGroup = null;

function onFieldFocus(e) {
  const el = e.target;
  if (!el.dataset?.k) return;
  const obj = scopeObject(el.dataset.scope);
  valueOnFocus = obj ? el.dataset.k.split('.').reduce((o, k) => o?.[k], obj) : null;
  renameGroup = null;
  const m = el.dataset.scope?.startsWith('s:') && el.dataset.k.match(/^flights\.(\d+)\.name$/);
  if (m && obj) {
    const name = obj.flights[+m[1]]?.name;
    renameGroup = new Set(state.lifters.filter(l => l.sessionId === obj.id && l.flight === name).map(l => l.id));
  }
}

/** Typing fires 'input' on every key; dropdowns/checkboxes/pickers are handled once, on 'change'. */
function onFieldEvent(e) {
  const el = e.target;
  if (el.id === 'importFile') { if (e.type === 'change') onFileChosen(e); return; }
  if (el.id === 'nowPreview') { if (e.type === 'change') { nowPreview = el.value; render(); } return; }   // not saved
  if (el.id === 'shotFile') {
    if (e.type === 'change') { const files = [...el.files]; el.value = ''; addShots(files); }
    return;
  }
  if (el.dataset?.shotCaption) {
    if (e.type === 'change') { updateShot(el.dataset.shotCaption, { caption: el.value }); render(); }
    return;
  }
  if (el.dataset?.shotAbout) {
    if (e.type === 'change') { updateShot(el.dataset.shotAbout, { about: el.value }); render(); }
    return;
  }
  if (el.id === 'rulebookFile') {
    if (e.type === 'change') { const f = el.files[0]; el.value = ''; rulebookFromFile(f); }
    return;
  }
  if (!el.dataset?.k) return;
  if ((e.type === 'input') !== isTypingField(el)) return;
  const obj = scopeObject(el.dataset.scope);
  if (!obj) return;
  const value = el.type === 'checkbox' ? el.checked : el.value;
  const previous = valueOnFocus;
  setPath(obj, el.dataset.k, value);
  afterFieldChange(el.dataset.scope, el.dataset.k, value, previous);
  valueOnFocus = value;
  savePlan();
  render();
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || !ACTIONS[b.dataset.act]) return;
  // Any other button closes an open "Are you sure?" question (the Yes button closes it after running).
  if (b.dataset.act !== 'askConfirm') pendingConfirm = null;
  if (ACTIONS[b.dataset.act](b) === false) return;
  savePlan();
  render();
}

function onFileChosen(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) importPlanFile(file);
}

function attachEventHandlers() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && openEventKey) { openEventKey = null; render(); }
    if (openShotId && ['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (e.key === 'Escape') openShotId = null; else stepShot(e.key === 'ArrowLeft' ? -1 : 1);
      render();
    }
  });
  const view = document.getElementById('view');
  view.addEventListener('focusin', onFieldFocus);
  view.addEventListener('input', onFieldEvent);
  view.addEventListener('input', e => { if (e.target.classList?.contains('notes-box')) fitNotesBox(e.target); });
  window.addEventListener('resize', () => fitNotesBoxes());
  view.addEventListener('change', onFieldEvent);
  document.addEventListener('click', onClick);
  // Info tab: paste a screenshot straight from the clipboard (computers)
  document.addEventListener('paste', e => {
    if (state.ui.tab !== 'info') return;
    const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
    if (files.length) { e.preventDefault(); addShots(files); }
  });
}
