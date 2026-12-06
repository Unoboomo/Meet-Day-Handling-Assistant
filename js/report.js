'use strict';
/* =====================================================================
   report.js: the printable plans.
     reportHTML()        full plan: schedule, one page per lifter (with times,
                         order, rack heights, results), then the run sheet.
     preMeetReportHTML() before weigh-ins: what you can plan ahead, with no
                         clock times, lifting order, rack heights or results.
   ===================================================================== */

function reportHTML() {
  return `<div class="rep">${reportHeader()}${reportSchedule()}${state.lifters.map(reportLifter).join('')}${reportRunSheet()}</div>`;
}

function reportHeader() {
  const m = state.meet;
  const starts = state.sessions.map(s => `${esc(s.name)}: squat ${formatTime(parseTime(s.start))}`).join(' · ');
  return `<h1>${esc(m.name || 'Meet plan')}</h1>
    <div class="hint">${esc(m.date || '')} · ${starts} · ${esc(m.secPerAttempt)} s/attempt · ${formatWeight(setMinutes())} min per warm-up set · printed ${new Date().toLocaleString()}</div>`;
}

function reportSchedule() {
  const rows = state.sessions.map(s => {
    const schedule = sessionSchedule(s);
    if (!schedule) return '';
    return LIFTS.map(L => schedule[L].flights.map(f =>
      `<tr><td>${esc(s.name)}</td><td>${LIFT_NAME[L]}</td><td>${esc(f.name)}</td><td>${formatTime(f.start)}</td><td>${formatTime(f.end)}</td></tr>`).join('')).join('');
  }).join('');
  return `<h2>Schedule</h2><table><thead><tr><th>Session</th><th>Lift</th><th>Flight</th><th>Start</th><th>End</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function reportLifter(l) {
  const times = attemptTimes(l);
  const session = sessionOf(l);
  const details = [l.sex, l.cls ? l.cls + 'kg' : '', l.division, l.equip, l.roster ? 'team roster' : ''].filter(Boolean).map(esc).join(' ');
  const order = `order SQ ${esc(l.pos.squat)} / BP ${esc(l.pos.bench)} / DL ${esc(l.pos.dead)}`;
  const racks = ['squat', 'bench'].map(L => rackText(l, L) && `${LIFT_NAME[L]}: ${rackText(l, L)}`).filter(Boolean).join(' · ');
  return `<div class="pb">
    <h2>${esc(l.name)} <span class="hint">${details} · ${esc(session.name)} · Flight ${esc(l.flight)} · ${order}</span></h2>
    ${racks ? `<div><b>Rack heights</b> ${esc(racks)}</div>` : ''}
    ${l.notes ? `<div class="hint">Notes: ${esc(l.notes)}</div>` : ''}
    ${reportAttempts(l, times)}${reportTotals(l)}${LIFTS.map(L => reportWarmups(l, L, times)).join('')}</div>`;
}

function reportAttempts(l, times) {
  const cell = (L, n) => {
    const planned = parseAttempt(l.attempts[L][n]);
    const r = l.results[L][n];
    const result = r.res ? ` · ${RESULT_LABEL[r.res]}${toNumber(r.w) != null ? ' @ ' + formatWeight(toNumber(r.w)) : ''}` : '';
    return `<td><b>${formatRange(planned)}</b>${otherUnitRangeHTML(planned)} <span class="hint">${times ? '~' + formatTime(times[L][n]) : ''}${result}</span></td>`;
  };
  return `<table><thead><tr><th></th>${ORDINAL.map(o => `<th>${o}</th>`).join('')}</tr></thead><tbody>
    ${LIFTS.map(L => `<tr><th>${LIFT_NAME[L]}</th>${[0, 1, 2].map(n => cell(L, n)).join('')}</tr>`).join('')}</tbody></table>`;
}

function reportTotals(l) {
  const planned = plannedTotals(l);
  const qCol = effectiveQualifying(l, 'col').value, qNat = effectiveQualifying(l, 'nat').value;
  const rows = ['Openers', '2nds', '3rds'].map((label, n) =>
    `<tr><td>${label}</td><td><b>${formatRange(planned[n])}</b></td><td>${qualifyBadge(planned[n], qCol)}</td><td>${qualifyBadge(planned[n], qNat)}</td></tr>`).join('');
  return `<table><thead><tr><th>If all made</th><th>Total</th>
    <th>Collegiate (${qCol != null ? formatWeight(qCol) : '—'}, ${l.roster ? 'roster' : 'indep.'})</th>
    <th>${nationalsLabel(l)} (${qNat != null ? formatWeight(qNat) : '—'})</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function reportWarmups(l, L, times) {
  const calc = computeWarmups(l, L, times);
  const opener = attemptWeight(l, L, 0);
  const stretchRow = calc.stretch ? `<tr><td>–</td><td colspan="2"><b>Stretching / mobility · ${formatWeight(calc.stretch.minutes)} min</b>
    ${calc.stretch.notes?.trim() ? `<div class="hint notes-text">${esc(calc.stretch.notes.trim())}</div>` : ''}</td><td>${formatTime(calc.stretch.time)}</td>
    <td class="hint">≈${calc.stretch.attemptsBefore} att · ${Math.round(calc.stretch.minutesBefore)} min</td></tr>` : '';
  const rows = stretchRow + calc.sets.map((s, i) => `<tr><td>${i + 1}</td>
    <td><b>${formatWeight(s.weight)} × ${esc(s.reps)}</b>${otherUnitHTML(s.weight)}</td>
    <td>${platesPerSide(s.weight)}</td><td>${formatTime(s.time)}</td>
    <td class="hint">${s.attemptsBefore != null ? `≈${s.attemptsBefore} att · ${Math.round(s.minutesBefore)} min` : ''}</td></tr>`).join('');
  return `<div class="lift-${L}">
    <h3>${LIFT_NAME[L]} warm-ups <span class="hint">(base ${formatWeight(calc.base)} ${meetUnit()} / ${otherUnitText(calc.base)}, opener ~${formatTime(calc.opener)})</span></h3>
    <table><thead><tr><th>#</th><th>Weight</th><th>Plates/side</th><th>Time</th><th>Before opener</th></tr></thead><tbody>
      ${rows}<tr><td>→</td><td><b>Opener ${formatRange(opener)}</b>${otherUnitRangeHTML(opener)}</td><td></td><td><b>${formatTime(calc.opener)}</b></td><td></td></tr>
    </tbody></table></div>`;
}

function reportRunSheet() {
  const rows = allEvents('all').map(e => `<tr${e.kind === 'att' ? ' style="font-weight:700"' : ''}>
    <td>${formatTime(e.t)}</td><td>${esc(e.name)}</td><td>${eventLabel(e)}${eventNoteHTML(e)}</td><td>${eventWeightHTML(e)}</td>
    <td>${eventPlates(e)}</td><td>${e.kind !== 'att' ? `≈${e.attemptsBefore} att` : ''}</td></tr>`).join('');
  return `<div class="pb"><h2>Run sheet (all lifters)</h2>
    <table><thead><tr><th>Time</th><th>Lifter</th><th>Event</th><th>Weight</th><th>Plates/side</th><th>Before opener</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/* ---------- Pre-meet plan (before weigh-ins) ---------- */

function preMeetReportHTML() {
  const m = state.meet;
  const date = m.date ? new Date(m.date + 'T12:00').toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
  return `<div class="rep">
    <h1>${esc(m.name || 'Meet plan')}: pre-meet plan</h1>
    <div class="hint">${esc(date)}${date ? ' · ' : ''}Times, lifting order and rack heights are set at weigh-ins.
      Rest is the time between sets; each set allows ~${formatWeight(setMinutes())} min to load, walk out and lift. · Printed ${new Date().toLocaleDateString()}</div>
    ${state.lifters.map((l, i) => preMeetLifter(l, i)).join('')}
  </div>`;
}

function preMeetLifter(l, index) {
  const details = [l.sex, l.cls ? l.cls + 'kg' : '', l.division, l.equip, l.roster ? 'team roster' : ''].filter(Boolean).map(esc).join(' ');
  return `<div class="${index ? 'pb' : ''}">
    <h2>${esc(l.name)} <span class="hint">${details} · ${esc(sessionOf(l).name)} · Flight ${esc(l.flight)}</span></h2>
    ${l.notes ? `<div class="hint">Notes: ${esc(l.notes)}</div>` : ''}
    ${preMeetAttempts(l)}${reportTotals(l)}${LIFTS.map(L => preMeetWarmups(l, L)).join('')}</div>`;
}

/** Planned attempts only: no times, no results. */
function preMeetAttempts(l) {
  const cell = (L, n) => {
    const planned = parseAttempt(l.attempts[L][n]);
    return `<td><b>${formatRange(planned)}</b>${otherUnitRangeHTML(planned)}</td>`;
  };
  return `<table><thead><tr><th></th>${ORDINAL.map(o => `<th>${o}</th>`).join('')}</tr></thead><tbody>
    ${LIFTS.map(L => `<tr><th>${LIFT_NAME[L]}</th>${[0, 1, 2].map(n => cell(L, n)).join('')}</tr>`).join('')}</tbody></table>`;
}

/** Warm-up sets with weights, plates and rest between sets: no clock times. */
function preMeetWarmups(l, L) {
  const calc = computeWarmups(l, L, null);             // null: don't schedule, just weights
  const plan = l.warmups[L];
  const opener = parseAttempt(l.attempts[L][0]);
  const stretchMin = toNumber(plan.stretchMin) || 0;
  const stretch = stretchMin > 0 ? `<tr><td>–</td><td colspan="3"><b>Stretching / mobility · ${formatWeight(stretchMin)} min</b>
      ${plan.stretchNotes.trim() ? `<div class="hint notes-text">${esc(plan.stretchNotes.trim())}</div>` : ''}</td><td>then set 1</td></tr>` : '';
  const rows = calc.sets.map((s, i) => {
    const last = i === calc.sets.length - 1;
    const pct = s.pctOfBase != null ? Math.round(s.pctOfBase) + '%' : '';
    return `<tr><td>${i + 1}</td>
      <td><b>${formatWeight(s.weight)} × ${esc(s.reps)}</b>${otherUnitHTML(s.weight)}</td>
      <td class="hint">${pct}</td><td>${platesPerSide(s.weight)}</td>
      <td>${formatWeight(s.rest)} min${last ? ', then opener' : ''}</td></tr>`;
  }).join('');
  return `<div class="lift-${L}">
    <h3>${LIFT_NAME[L]} warm-ups <span class="hint">(base ${formatWeight(calc.base)} ${meetUnit()} / ${otherUnitText(calc.base)})</span></h3>
    <table><thead><tr><th>#</th><th>Weight</th><th>% of base</th><th>Plates/side</th><th>Rest after</th></tr></thead><tbody>
      ${stretch}${rows}
      <tr><td>→</td><td><b>Opener ${formatRange(opener)}</b>${otherUnitRangeHTML(opener)}</td><td></td><td>${opener ? platesPerSide(opener.lo, true) : ''}</td><td></td></tr>
    </tbody></table></div>`;
}
