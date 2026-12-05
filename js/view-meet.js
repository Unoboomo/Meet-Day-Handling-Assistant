'use strict';
/* =====================================================================
   view-meet.js: the Meet & Flights tab: meet settings, the USAPL
   qualifying-totals status, and one card per session (flights, timing,
   estimated schedule).
   ===================================================================== */

function viewMeet() {
  return meetSettingsCard() + qualifyingCard() + state.sessions.map(sessionCard).join('')
    + button('+ Add session', 'addSession', {}, 'btn pri');
}

function meetSettingsCard() {
  const m = state.meet;
  const body = `
  <p class="hint" style="margin-top:-4px">Tip: put a <b>*</b> in any box you still need to fill in (e.g. <code>200*</code> or just <code>*</code>). It stays highlighted until you remove the *.</p>
  <div class="grid">
    <label>Meet name ${field('meet', 'name', m.name, { mode: 'text' })}</label>
    <label>Date ${field('meet', 'date', m.date, { type: 'date' })}</label>
    <label>Units ${dropdown('meet', 'unit', m.unit, [['kg', 'kg'], ['lb', 'lb']])}</label>
    <label>Round warm-ups to ${field('meet', 'roundTo', m.roundTo)}</label>
    <label>Bar weight ${field('meet', 'bar', m.bar)}</label>
    <label>Avg seconds per attempt ${field('meet', 'secPerAttempt', m.secPerAttempt, { mode: 'numeric' })}</label>
    <label title="Loading, walk-out, the reps and re-racking. Added to each warm-up set's rest.">Time per warm-up set (min) ${field('meet', 'setMinutes', m.setMinutes)}</label>
    <label>Flag overlaps closer than (min) ${field('meet', 'conflictMin', m.conflictMin)}</label>
    <div style="padding-top:18px">${collarsCheckbox()}</div>
  </div>
  <p class="hint" style="margin-bottom:0">Each flight is modeled as lifters × 3 rounds × seconds per attempt. On the day, use live tracking on the Timeline tab, or set "Running behind" / an actual start time below, and everything recalculates.</p>`;
  return checkableCard({ scope: 'meet', key: 'settings', title: 'Meet', body, todos: countTodos({ ...m, checked: null }) });
}

/* ---------- USAPL qualifying totals ---------- */

function timeAgo(ms) {
  if (!ms) return '';
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  if (min < 1440) return Math.round(min / 60) + ' h ago';
  return new Date(ms).toLocaleDateString();
}

function qualifyingCard() {
  const q = state.qt || {}, data = qualifyingData();
  const status = data
    ? `<p style="margin:0"><span class="badge b-good">Loaded</span> <span class="hint">fetched ${timeAgo(q.fetchedAt)} · ${data.count} totals read</span></p>`
    : (q.error ? '' : '<p class="hint">Loading…</p>');
  const error = q.error
    ? `<div class="warnbox" style="margin-top:8px">${esc(q.error)}${data ? ` (still using the copy fetched ${timeAgo(q.fetchedAt)})` : ''}.</div>` : '';

  return `<div class="card">
    <div class="card-h"><h2>USAPL qualifying totals</h2><div class="actions">
      ${button(qtLoading ? 'Loading…' : 'Refresh from USAPL', 'refreshQualifying', {}, 'btn sm')}</div></div>
    <p class="hint" style="margin-top:0">Pulled from the Google Sheet published on <a href="${QT_PAGE}" target="_blank" rel="noopener">usapowerlifting.com</a>.
      It reloads automatically when the app opens (at most every 6 hours) and is saved with your plan, so it still works offline.
      Any number you type into a lifter's override box takes priority.</p>
    ${status}${error}
    ${data ? qualifyingTables(data) : ''}</div>`;
}

/** Collapsible tables of what was read from the sheet, for spot-checking. */
function qualifyingTables(d) {
  const table = (title, rowsByLabel, sex) => {
    const classes = WEIGHT_CLASSES[sex];
    const rows = Object.entries(rowsByLabel || {}).map(([label, row]) =>
      `<tr><td>${esc(label)}</td>${classes.map(c => `<td class="num">${row[c] == null ? '' : esc(typeof row[c] === 'number' ? formatWeight(row[c]) : row[c])}</td>`).join('')}</tr>`).join('');
    return `${title ? `<h3 style="margin:12px 0 4px">${title}</h3>` : ''}<div class="tw"><table class="sched">
      <thead><tr><th></th>${classes.map(c => `<th class="num">${c}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  };
  const col = (sub, sex) => ({ [sex === 'F' ? 'Women' : 'Men']: d.collegiate?.[sub]?.raw?.[sex]?.kg || {} });
  return `<details data-keep="qt"><summary class="hint" style="cursor:pointer;margin-top:8px">Show the totals as read from the sheet (kg). Spot-check against the USAPL page</summary>
    ${table('Raw Nationals · Women', d.nationals?.raw?.F, 'F')}
    ${table('Raw Nationals · Men', d.nationals?.raw?.M, 'M')}
    ${table('Collegiate · team roster · raw', col('team', 'F'), 'F')}${table('', col('team', 'M'), 'M')}
    ${table('Collegiate · independent · raw', col('independent', 'F'), 'F')}${table('', col('independent', 'M'), 'M')}
  </details>`;
}

/* ---------- Sessions ---------- */

function sessionCard(s) {
  const scope = 's:' + s.id;
  const mine = state.lifters.filter(l => l.sessionId === s.id).length;
  const body = `<div class="grid">
      <label>Session name ${field(scope, 'name', s.name, { mode: 'text' })}</label>
      <label>Squat start (scheduled) ${field(scope, 'start', s.start, { type: 'time' })}</label>
      <label>Running behind (min) ${field(scope, 'delay', s.delay)}</label>
      <label>Gap between flights (min) ${field(scope, 'flightChangeMin', s.flightChangeMin)}</label>
      <label>Break between lifts (min) ${field(scope, 'liftBreakMin', s.liftBreakMin)}</label>
    </div>
    <div class="row" style="margin-top:12px">${LIFTS.map(L =>
      `<label>${LIFT_NAME[L]} actual start <span class="hint">(optional override)</span> ${field(scope, 'overrides.' + L, s.overrides[L], { type: 'time' })}</label>`).join('')}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px">
      <div>${flightsTable(s)}</div>
      <div>${scheduleTable(s)}</div>
    </div>`;
  return checkableCard({
    scope, key: 'session', body,
    title: `${esc(s.name)} <span class="hint">${mine} lifter${mine === 1 ? '' : 's'} of yours</span>`,
    todos: countTodos({ ...s, live: null, checked: null }),
    actions: state.sessions.length > 1 ? button('Delete session', 'deleteSession', { sid: s.id }, 'btn sm danger') : '',
  });
}

function flightsTable(s) {
  const scope = 's:' + s.id;
  const rows = s.flights.map((f, i) => `<tr>
    <td>${field(scope, `flights.${i}.name`, f.name, { mode: 'text' })}</td>
    <td>${field(scope, `flights.${i}.count`, f.count, { mode: 'numeric' })}</td>
    <td>${s.flights.length > 1 ? `<button class="x" title="Remove flight" data-act="deleteFlight" data-sid="${s.id}" data-i="${i}">×</button>` : ''}</td></tr>`).join('');
  return `<h3 style="margin-bottom:6px">Flights (in lifting order)</h3>
    <table><thead><tr><th>Flight</th><th># lifters</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <div style="margin-top:8px">${button('+ Add flight', 'addFlight', { sid: s.id }, 'btn sm')}</div>`;
}

const MODE_NOTE = { override: 'actual', live: 'live' };

/** "live", "actual" or "real pace" next to a lift in the schedule. */
function liftModeNote(liftSchedule) {
  const note = MODE_NOTE[liftSchedule.mode] || (liftSchedule.measured ? 'real pace' : '');
  return note ? ` <span class="hint">${note}</span>` : '';
}

function scheduleTable(s) {
  const schedule = sessionSchedule(s);
  if (!schedule) return '<h3>Estimated schedule</h3><p class="hint">Set a start time.</p>';
  const rows = LIFTS.map(L => schedule[L].flights.map((f, i) => `<tr class="lift-${L}">
      <td>${i === 0 ? `<span class="tag">${LIFT_NAME[L]}</span>${liftModeNote(schedule[L])}` : ''}</td>
      <td>${esc(f.name)}</td><td>${formatTime(f.start)}</td><td>${formatTime(f.end)}</td></tr>`).join('')).join('');
  return `<h3 style="margin-bottom:6px">Estimated schedule</h3>
    <table class="sched"><thead><tr><th>Lift</th><th>Flight</th><th>Start</th><th>End</th></tr></thead><tbody>${rows}</tbody></table>`;
}
