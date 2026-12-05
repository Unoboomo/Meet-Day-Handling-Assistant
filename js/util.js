'use strict';
/* =====================================================================
   util.js: general helpers. Nothing here knows about the plan's data.
   Loaded first; everything else may use these.
   ===================================================================== */

const LIFTS = ['squat', 'bench', 'dead'];
const LIFT_NAME = { squat: 'Squat', bench: 'Bench', dead: 'Deadlift' };
const ORDINAL = ['1st', '2nd', '3rd'];
const LB_PER_KG = 2.20462;

/** Short random id for new lifters and sessions. */
function uid() {
  return Math.random().toString(36).slice(2, 9);
}

/** Make text safe to put inside HTML. Use this on everything a user typed. */
function esc(value) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, ch => map[ch]);
}

/* A "*" anywhere in a field means "still to fill in": the field is highlighted (see ui.js),
   and the maths below ignores the "*" (so "200*" still counts as 200). */
const TODO_MARK = '*';
const hasTodo = value => typeof value === 'string' && value.includes(TODO_MARK);
const withoutTodo = value => String(value ?? '').split(TODO_MARK).join('');

/** Read a number typed by a person ("147,5" and "200*" work too). Returns null if it isn't one. */
function toNumber(value) {
  if (value == null || typeof value === 'object') return null;
  const n = parseFloat(withoutTodo(value).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Turn any saved value into a string for a form field (objects/garbage → fallback). */
function toStr(value, fallback = '') {
  if (value == null || typeof value === 'object') return fallback;
  return String(value);
}

/** 147.5 → "147.5", 200 → "200", missing → "—". */
function formatWeight(w) {
  return w == null || !Number.isFinite(+w) ? '—' : String(+(+w).toFixed(2));
}

/**
 * Read an attempt as typed: "200", "200-205", "205–200", "200 205", "200 to 205 kg", "147,5".
 * Returns { lo, hi } (equal for a single number) or null if it can't be read.
 */
function parseAttempt(text) {
  const s = withoutTodo(text).trim().replace(/\s*(kgs?|lbs?)\.?$/i, '');
  if (!s) return null;
  // separators: - – — / "to", or just a space ("200 205")
  const range = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:-|–|—|\/|to|\s)\s*(\d+(?:[.,]\d+)?)$/i);
  if (range) {
    const a = toNumber(range[1]), b = toNumber(range[2]);
    return { lo: Math.min(a, b), hi: Math.max(a, b) };
  }
  const n = toNumber(s);
  return n == null ? null : { lo: n, hi: n };
}

/** { lo, hi } → "200" or "200–205"; null → "—". */
function formatRange(r) {
  if (!r) return '—';
  return r.lo === r.hi ? formatWeight(r.lo) : `${formatWeight(r.lo)}–${formatWeight(r.hi)}`;
}

/* ---------- Time ----------
   Times of day are kept as minutes after midnight (9:30 AM = 570),
   possibly with fractions (seconds). */

/** "09:30" (from a time input) → 570. */
function parseTime(text) {
  const m = String(text ?? '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 570 → "9:30 AM". Rounds to the nearest minute and wraps around midnight. */
function formatTime(minutes) {
  if (minutes == null || !Number.isFinite(minutes)) return '—';
  const t = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(t / 60), mm = t % 60;
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
}

/** Minutes → "4:05" or "1:04:05" for countdowns (never negative). */
function formatCountdown(minutes) {
  const total = Math.max(0, Math.round(minutes * 60));
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  const pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Today's local date as "YYYY-MM-DD" (same format as a date input). */
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Current local time in minutes after midnight, with seconds as a fraction. */
function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

/* ---------- Objects ---------- */

/** setPath(obj, 'a.b.0', v) sets obj.a.b[0] = v. Used by form fields (data-k="..."). */
function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
  target[last] = value;
}

/** Plain deep copy for JSON-like data. */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** Join CSV/HTML-free cells safely for a CSV file. */
function toCSV(rows) {
  const cell = c => {
    const s = String(c ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map(r => r.map(cell).join(',')).join('\n');
}

/** Save text as a file download. */
function downloadFile(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  // iPhone Safari opens the file asynchronously; freeing the link after 1 s could break the download.
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
