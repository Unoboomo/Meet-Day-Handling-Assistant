'use strict';
/* =====================================================================
   storage.js: the plan's shape, saving, backups and upgrades.

   ================= READ THIS BEFORE CHANGING THE APP =================
   Plans are saved in the browser under STORAGE_KEY and in exported
   .json files, so older plans must keep loading in newer versions.

   • Never rename STORAGE_KEY. It is only a storage name; the "v1" in it
     is NOT the data version.
   • SCHEMA is the data-format version, saved in every plan as `version`.
   • ADDING a field: give it a default in newLifter() / newSession() /
     defaultState(). normalize*() fills it in for older plans.
     No SCHEMA change needed.
   • RENAMING, MOVING or CHANGING THE MEANING of a field: bump SCHEMA and
     add a MIGRATIONS[oldVersion] step that converts the plan. Old plans
     are upgraded step by step on load/import, and a copy of the
     pre-upgrade plan is kept under Save / Load → Backups.
   • Don't delete fields the UI stopped using. Unknown fields are kept,
     so a plan opened in an older copy of the app loses nothing.
   ===================================================================== */

const STORAGE_KEY = 'meetHandler.v1';
const BACKUP_PREFIX = 'meetHandler.snap.';
const SCHEMA = 2;
const APP_VERSION = '2026.12.05';

/** MIGRATIONS[n] turns a version-n plan into a version-(n+1) plan. */
const MIGRATIONS = {
  // 1 → 2: added sex/class/division/equipment/roster, attempt results and
  // live tracking. All are new fields with defaults, so nothing to convert.
  1: plan => plan,
  // (Dec 2026, no version change) warm-up "rest" now means rest BETWEEN sets, and the time to do
  // each set comes from meet.setMinutes (default 1). Values were deliberately left as typed,
  // because they were entered as rest.
  // Example of a future step:
  // 2: plan => { plan.lifters.forEach(l => { l.newName = l.oldName; delete l.oldName; }); return plan; },
};

/** The single in-memory plan. Every view reads it; every edit changes it and calls savePlan(). */
let state = null;

/* ---------- Defaults for new things ---------- */

/** Starting warm-up template per lift: [percent, fixed weight, reps, minutes to next set]. */
function defaultWarmupSets(lift) {
  const templates = {
    squat: [['', 'bar', 5, 3], [40, '', 5, 3], [55, '', 3, 3], [70, '', 2, 4], [80, '', 1, 4], [88, '', 1, 4], [94, '', 1, 6]],
    bench: [['', 'bar', 10, 3], [40, '', 5, 3], [55, '', 3, 3], [70, '', 2, 4], [80, '', 1, 4], [88, '', 1, 4], [94, '', 1, 6]],
    dead:  [[40, '', 3, 3], [55, '', 2, 3], [70, '', 1, 4], [80, '', 1, 4], [88, '', 1, 4], [93, '', 1, 6]],
  };
  return templates[lift].map(([pct, fixed, reps, rest]) =>
    ({ pct: String(pct), fixed, reps: String(reps), rest: String(rest) }));
}

/** A lift's warm-up plan: what the % are based on, stretching before the first set, and the sets. */
function defaultWarmup(lift) {
  return {
    base: lift, custom: '', basis: 'low',
    stretchMin: '10',      // minutes of stretching / mobility before the first warm-up set ('' or 0 = none)
    stretchNotes: '',      // what to do, e.g. "hip flexors, ankles, banded t-spine"
    sets: defaultWarmupSets(lift),
  };
}

function emptyLive() {
  return { squat: { taps: [] }, bench: { taps: [] }, dead: { taps: [] } };
}

function newSession(name = 'Session 1') {
  return {
    id: uid(), name, start: '09:00', delay: '0', flightChangeMin: '3', liftBreakMin: '20',
    flights: [{ name: 'A', count: '10' }, { name: 'B', count: '10' }],
    overrides: { squat: '', bench: '', dead: '' },   // actual start time of a lift, if entered
    useMeasured: true,                                 // live tracking: use measured pace
    checked: {},                                       // sections marked "checked": { session: true }
    live: emptyLive(),                                 // live tracking taps per lift
  };
}

function newResults() {
  return Object.fromEntries(LIFTS.map(L => [L, [0, 1, 2].map(() => ({ res: '', w: '' }))]));
}

function newLifter(session = state?.sessions?.[0]) {
  return {
    id: uid(), name: 'New lifter', sex: '', cls: '', division: 'Open', equip: 'raw', roster: true, notes: '',
    sessionId: session?.id || '', flight: session?.flights?.[0]?.name || 'A',
    pos: { squat: '1', bench: '1', dead: '1' },                         // spot in the flight's lifting order
    rack: { squat: '', bench: '', benchSafety: '' },                     // rack heights (free text, e.g. "12" or "6 out")
    attempts: { squat: ['', '', ''], bench: ['', '', ''], dead: ['', '', ''] }, // planned (text, may be a range)
    results: newResults(),                                               // meet day: {res: ''|'good'|'miss', w: taken}
    quals: { collegiate: '', rawNats: '' },                              // manual overrides of qualifying totals
    checked: {},                                                         // sections marked "checked": { info, dayof, attempts, totals, squat, bench, dead }
    warmups: Object.fromEntries(LIFTS.map(L =>
      [L, defaultWarmup(L)])),
  };
}

function defaultState() {
  return {
    version: SCHEMA,
    meet: { name: '', date: '', unit: 'kg', roundTo: '2.5', bar: '20', collars: false, secPerAttempt: '60', setMinutes: '1', conflictMin: '2', checked: {} },
    sessions: [newSession()],
    lifters: [],
    qt: {},   // cached USAPL qualifying totals
    ui: { tab: 'lifters', sel: null, tlSession: 'all', liveLift: {}, liveSet: {} },
  };
}

/* ---------- Upgrading and cleaning loaded plans ---------- */

const isObject = v => v != null && typeof v === 'object' && !Array.isArray(v);

/**
 * Bring a loaded plan up to the current SCHEMA.
 * Returns { plan, note }; plan is null if the input isn't a plan at all.
 */
function migratePlan(raw) {
  if (!isObject(raw)) return { plan: null, note: 'not a plan' };
  const from = Math.floor(toNumber(raw.version) || 1);
  if (from > SCHEMA) {
    return { plan: raw, note: `made by a newer version of the app (format v${from}); anything this version doesn't know about is kept untouched` };
  }
  if (from === SCHEMA) return { plan: raw, note: '' };

  saveBackup('pre-upgrade-v' + from, raw);
  let plan = raw;
  for (let v = from; v < SCHEMA; v++) plan = (MIGRATIONS[v] ? MIGRATIONS[v](plan) : plan) || plan;
  plan.version = SCHEMA;
  return { plan, note: `upgraded from format v${from}` };
}

/** Fill in anything missing and fix wrong types, keeping every unknown field. */
function normalizePlan(plan) {
  const d = defaultState();
  if (!isObject(plan)) plan = d;
  plan.version = Math.max(toNumber(plan.version) || SCHEMA, SCHEMA);
  plan.meet = { ...d.meet, ...(isObject(plan.meet) ? plan.meet : {}) };
  plan.meet.checked = cleanChecked(plan.meet.checked);

  const sessions = (Array.isArray(plan.sessions) ? plan.sessions : []).filter(isObject);
  plan.sessions = (sessions.length ? sessions : d.sessions).map(normalizeSession);

  plan.lifters = (Array.isArray(plan.lifters) ? plan.lifters : []).filter(isObject)
    .map(l => normalizeLifter(l, plan.sessions));

  plan.qt = isObject(plan.qt) ? plan.qt : {};
  plan.ui = normalizeUi(plan.ui, d.ui, plan.lifters);
  fixUiSessions(plan);
  return plan;
}

function normalizeSession(s) {
  const base = newSession();
  const flights = (Array.isArray(s.flights) ? s.flights : []).filter(isObject)
    .map(f => ({ ...f, name: toStr(f.name), count: toStr(f.count, '10') }));
  return {
    ...base, ...s,
    id: s.id || base.id,
    flights: flights.length ? flights : [{ name: 'A', count: '10' }],
    overrides: { ...base.overrides, ...(isObject(s.overrides) ? s.overrides : {}) },
    checked: cleanChecked(s.checked),
    live: Object.fromEntries(LIFTS.map(L =>
      [L, { taps: (Array.isArray(s.live?.[L]?.taps) ? s.live[L].taps : []).filter(isObject) }])),
  };
}

function normalizeLifter(l, sessions) {
  const base = newLifter(sessions[0]);
  const out = {
    ...base, ...l,
    id: l.id || base.id,
    name: toStr(l.name, 'Unnamed'),
    sex: ['F', 'M'].includes(l.sex) ? l.sex : '',
    cls: normalizeClass(l.cls),
    equip: l.equip === 'equipped' ? 'equipped' : 'raw',
    roster: l.roster !== false && l.roster !== 'false',
    pos: { ...base.pos, ...(isObject(l.pos) ? l.pos : {}) },
    rack: { ...base.rack, ...(isObject(l.rack) ? l.rack : {}) },
    quals: { ...base.quals, ...(isObject(l.quals) ? l.quals : {}) },
    checked: cleanChecked(l.checked),
    attempts: {}, results: {}, warmups: {},
  };
  if (!sessions.some(s => s.id === out.sessionId)) out.sessionId = sessions[0].id;
  for (const k of Object.keys(base.rack)) out.rack[k] = toStr(out.rack[k]);

  for (const L of LIFTS) {
    const planned = l.attempts?.[L];
    out.attempts[L] = [0, 1, 2].map(i => toStr(Array.isArray(planned) ? planned[i] : ''));
    out.results[L] = [0, 1, 2].map(i => {
      const r = l.results?.[L]?.[i];
      return { ...(isObject(r) ? r : {}), res: ['good', 'miss'].includes(r?.res) ? r.res : '', w: toStr(r?.w) };
    });
    out.pos[L] = toStr(out.pos[L], '1');
    out.warmups[L] = normalizeWarmup(l.warmups?.[L], L);
  }
  return out;
}

/** "checked" marks: keep only true/false values. */
function cleanChecked(c) {
  return isObject(c) ? Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v === 'boolean')) : {};
}

function normalizeWarmup(w, lift) {
  const base = defaultWarmup(lift);
  if (!isObject(w)) return base;
  return {
    ...base, ...w,
    base: ['squat', 'bench', 'dead', 'custom'].includes(w.base) ? w.base : lift,
    basis: ['low', 'mid', 'high'].includes(w.basis) ? w.basis : 'low',
    custom: toStr(w.custom),
    stretchMin: toStr(w.stretchMin, base.stretchMin),
    stretchNotes: toStr(w.stretchNotes),
    sets: Array.isArray(w.sets)
      ? w.sets.filter(isObject).map(s => ({ ...s, pct: toStr(s.pct), fixed: toStr(s.fixed), reps: toStr(s.reps, '1'), rest: toStr(s.rest, '3') }))
      : base.sets,
  };
}

function normalizeUi(ui, defaults, lifters) {
  const out = { ...defaults, ...(isObject(ui) ? ui : {}) };
  out.liveLift = isObject(out.liveLift) ? out.liveLift : {};
  out.liveSet = isObject(out.liveSet) ? out.liveSet : {};
  if (!lifters.some(l => l.id === out.sel)) out.sel = lifters[0]?.id || null;
  return out;
}

/** After sessions are known: a Timeline filter pointing at a deleted session shows everything instead. */
function fixUiSessions(plan) {
  if (plan.ui.tlSession !== 'all' && !plan.sessions.some(s => s.id === plan.ui.tlSession)) plan.ui.tlSession = 'all';
}

/** Migrate + normalize in one go. Returns { plan, note } (plan null if not a plan). */
function preparePlan(raw) {
  const { plan, note } = migratePlan(raw);
  return { plan: plan ? normalizePlan(plan) : null, note };
}

/* ---------- Saving ---------- */

function savePlan() {
  state.savedAt = Date.now();
  state.app = APP_VERSION;
  const label = document.getElementById('saved');
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (label) label.textContent = 'Saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch (e) {
    if (label) label.textContent = '⚠ Could not save in this browser. Export a file!';
  }
}

/** The plan saved in this browser, or null. */
function readStoredPlan() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { return null; }
}

/* ---------- Backups (copies kept in this browser) ----------
   • one automatic copy per day, last 7 days ("2026-12-05")
   • one before every import / upgrade / example / erase ("before-import …")
   • named copies you save yourself ("saved: after weigh-ins · 12/5 9:14 AM"), never removed automatically */

const MANUAL_BACKUP = 'saved: ';

/** Store a copy of the plan. Returns true if it was saved. */
function saveBackup(tag, plan = state) {
  try {
    const key = BACKUP_PREFIX + (tag || todayStr());
    if (!tag && localStorage.getItem(key)) return true;     // daily copy already taken
    localStorage.setItem(key, JSON.stringify(plan));
    pruneDailyBackups(7);
    return true;
  } catch (e) {
    return false;                                            // storage full: backups are best-effort
  }
}

/** A named backup you asked for. Returns true if it was saved. */
function saveManualBackup(name) {
  const stamp = new Date().toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const label = (String(name || '').trim().slice(0, 60) || 'backup') + ' · ' + stamp;
  return saveBackup(MANUAL_BACKUP + label);
}

function deleteBackup(key) {
  if (key.startsWith(BACKUP_PREFIX)) localStorage.removeItem(key);
}

function pruneDailyBackups(keep) {
  const daily = Object.keys(localStorage)
    .filter(k => /^meetHandler\.snap\.\d{4}-\d\d-\d\d$/.test(k)).sort();
  daily.slice(0, Math.max(0, daily.length - keep)).forEach(k => localStorage.removeItem(k));
}

/** All backups, newest first: [{ key, label, lifters, savedAt }]. */
function listBackups() {
  const out = [];
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(BACKUP_PREFIX)) continue;
    try {
      const plan = JSON.parse(localStorage.getItem(key));
      const label = key.slice(BACKUP_PREFIX.length);
      out.push({ key, label, manual: label.startsWith(MANUAL_BACKUP), lifters: (plan.lifters || []).length, savedAt: plan.savedAt });
    } catch (e) { /* skip unreadable */ }
  }
  return out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}
