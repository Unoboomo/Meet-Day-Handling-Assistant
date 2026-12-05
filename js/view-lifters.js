'use strict';
/* =====================================================================
   view-lifters.js: the Lifters tab.
   Roster on the left; for the selected lifter: details, attempts (with
   meet-day ✓/✗), totals & qualifying, and a warm-up card per lift.
   ===================================================================== */

function viewLifters() {
  const lifter = currentLifter();
  const roster = rosterHTML();
  if (!lifter) {
    return `<div class="layout">${roster}<div class="card empty"><p><b>No lifters yet.</b></p>
      <p>Add one on the left, paste them from a spreadsheet under <b>Save / Load</b>, or load the example data there to try things out.</p></div></div>`;
  }
  const times = attemptTimes(lifter);
  const todos = countTodos(lifter);
  return `<div class="layout">${roster}<div>
    ${todos ? `<div class="todo-note">✱ ${todos} field${todos === 1 ? '' : 's'} marked with * still to fill in (highlighted below).</div>` : ''}
    ${times ? '' : `<div class="warnbox">Times can't be calculated yet. Check that this lifter's flight exists in the session and that the session has a start time (Meet &amp; Flights tab).</div>`}
    ${lifterInfoCard(lifter)}
    ${meetDayCard(lifter)}
    ${attemptsCard(lifter, times)}
    ${totalsCard(lifter)}
    ${LIFTS.map(L => warmupCard(lifter, L, times)).join('')}
  </div></div>`;
}

/* ---------- Roster (left column) ---------- */

function rosterHTML() {
  const items = state.lifters.map(l => {
    const cls = l.cls ? ` · ${esc(l.sex)} ${esc(l.cls)}kg` : '';
    const openers = LIFTS.map(L => formatRange(parseAttempt(l.attempts[L][0]))).join(' / ');
    const todos = countTodos(l);
    return `<button class="ros ${l.id === state.ui.sel ? 'on' : ''}" data-act="selectLifter" data-id="${l.id}">
      <b>${esc(l.name || 'Unnamed')}</b><span>${esc(sessionOf(l)?.name || '')} · Flight ${esc(l.flight)}${cls}</span><span>${openers}</span>
      ${todos ? `<span class="todo-count">✱ ${todos} to fill in</span>` : ''}${checkedProgress(l)}</button>`;
  }).join('');
  return `<aside class="roster">${items}<button class="btn pri" data-act="addLifter" style="width:100%;margin-top:4px">+ Add lifter</button></aside>`;
}

/** "✓ 5/7 checked" for the roster. */
function checkedProgress(l) {
  const n = LIFTER_SECTIONS.filter(k => l.checked?.[k] === true).length;
  if (!n) return '';
  return `<span class="check-count ${n === LIFTER_SECTIONS.length ? 'all' : ''}">✓ ${n}/${LIFTER_SECTIONS.length} checked</span>`;
}

/* ---------- Lifter details ---------- */

function lifterInfoCard(l) {
  const session = sessionOf(l);
  const body = `<div class="grid">
      <label>Name ${field('lifter', 'name', l.name, { mode: 'text', caps: true })}</label>
      <label>Sex ${dropdown('lifter', 'sex', l.sex, [['', '— choose —'], ['F', 'Female'], ['M', 'Male']])}</label>
      <label>Weight class ${dropdown('lifter', 'cls', l.cls, weightClassChoices(l))}</label>
      <label>Division ${dropdown('lifter', 'division', l.division, divisionChoices(l))}</label>
      <label>Equipment ${dropdown('lifter', 'equip', l.equip, [['raw', 'Raw'], ['equipped', 'Equipped']])}</label>
      <div style="padding-top:18px">${checkbox('lifter', 'roster', l.roster, 'On team scoring roster')}</div>
      <label>Session ${dropdown('lifter', 'sessionId', l.sessionId, state.sessions.map(s => [s.id, s.name]))}</label>
      <label>Flight ${dropdown('lifter', 'flight', l.flight, flightChoices(l, session))}</label>
    </div>
    <label style="margin-top:12px">Notes ${field('lifter', 'notes', l.notes, { mode: 'text', placeholder: 'cues, gear, anything else…' })}</label>`;
  return checkableCard({
    scope: 'lifter', key: 'info', title: 'Lifter', body, keepActions: true,
    todos: countTodos({ name: l.name, notes: l.notes, division: l.division, flight: l.flight, cls: l.cls }),
    actions: button('Duplicate', 'duplicateLifter', {}, 'btn sm') + button('Delete', 'deleteLifter', {}, 'btn sm danger'),
  });
}

/**
 * Lifting order and rack heights, grouped by lift. Both are confirmed at weigh-ins:
 * order depends on everyone's openers; rack heights are set on the meet's own racks.
 */
function meetDayCard(l) {
  const order = L => `<label>Order # ${field('lifter', 'pos.' + L, l.pos[L], { mode: 'numeric' })}</label>`;
  const rack = (key, label) => `<label>${label} ${field('lifter', 'rack.' + key, l.rack[key], { mode: 'text', placeholder: 'e.g. 12' })}</label>`;
  const body = `<div class="dayof-grid">
      <div class="lift-squat"><b>Squat</b>${order('squat')}${rack('squat', 'Rack height')}</div>
      <div class="lift-bench"><b>Bench</b>${order('bench')}${rack('bench', 'Rack height')}${rack('benchSafety', 'Safety height')}</div>
      <div class="lift-dead"><b>Deadlift</b>${order('dead')}</div>
    </div>
    <p class="hint" style="margin:8px 0 0">Order # = where they open in the flight (1 = first). It sets the warm-up times, so update it once openers are in.
      Rack heights show next to each attempt on the Timeline and in the PDF.</p>`;
  return checkableCard({
    scope: 'lifter', key: 'dayof', cls: 'dayof', body,
    title: 'Meet-day details <span class="hint">(confirm at weigh-ins)</span>',
    todos: countTodos({ pos: l.pos, rack: l.rack }),
  });
}

/** Weight classes for the lifter's sex, plus their current value if it isn't one. */
function weightClassChoices(l) {
  const choices = (WEIGHT_CLASSES[l.sex] || []).map(c => [c, c.endsWith('+') ? `${c} kg` : `-${c} kg`]);
  if (l.cls && !choices.some(([v]) => v === l.cls)) choices.unshift([l.cls, `${l.cls} (not a class for this sex)`]);
  return [['', '— choose —'], ...choices];
}

function divisionChoices(l) {
  const choices = nationalsDivisions(l.sex, l.equip).map(d => [d, d]);
  if (l.division && !choices.some(([v]) => normalizeDivision(v) === normalizeDivision(l.division))) {
    choices.unshift([l.division, `${l.division} (not on sheet)`]);
  }
  return choices;
}

function flightChoices(l, session) {
  const choices = session.flights.map(f => [f.name, 'Flight ' + f.name]);
  if (!session.flights.some(f => f.name === l.flight)) choices.unshift([l.flight, `${l.flight} (not in this session)`]);
  return choices;
}

/* ---------- Attempts with meet-day results ---------- */

function attemptsCard(l, times) {
  const P = projection(l);
  const rows = LIFTS.map(L => `<tr class="lift-${L}">
      <th scope="row">${LIFT_NAME[L]}${liftSummary(P.per[L])}</th>
      ${[0, 1, 2].map(n => attemptCell(l, L, n, times)).join('')}
    </tr>`).join('');
  const body = `<p class="hint" style="margin-top:-4px">On meet day: tap ✓ or ✗ after each attempt, and type the weight actually taken if it differs from the plan or the plan was a range. Totals below update from real results.</p>
    <div class="tw"><table class="att"><thead><tr><th></th>${ORDINAL.map(o => `<th>${o}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody></table></div>`;
  return checkableCard({
    scope: 'lifter', key: 'attempts', body,
    title: `Attempt selections <span class="hint">(${meetUnit()}; single numbers or ranges like 200-205)</span>`,
    todos: countTodos(l.attempts) + countTodos(l.results),
  });
}

function liftSummary(p) {
  if (p.made != null) return `<div class="sub">best ${formatWeight(p.made)}${otherUnitHTML(p.made)}</div>`;
  if (p.bombed) return '<div class="sub" style="color:var(--bad)">no lift made</div>';
  return '';
}

function attemptCell(l, L, n, times) {
  const planned = parseAttempt(l.attempts[L][n]);
  const unreadable = withoutTodo(l.attempts[L][n]).trim() && !planned;   // "*" alone = to do, not an error
  const result = l.results[L][n];
  const taken = toNumber(result.w);
  // "good" but we can't tell the weight: plan was a range (or empty) and nothing typed in "taken"
  const needsWeight = result.res === 'good' && taken == null && (!planned || planned.lo !== planned.hi);

  const notes = [
    times ? '~' + formatTime(times[L][n]) : '',
    planned ? otherUnitRangeText(planned) : '',
    taken != null ? 'taken ' + otherUnitText(taken) : '',
    unreadable ? 'can’t read this' : '',
    needsWeight ? '<b style="color:var(--warn)">enter weight taken</b>' : '',
  ].filter(Boolean).join(' · ');

  const resultButton = (value, symbol, title) =>
    `<button class="rb ${value} ${result.res === value ? 'on' : ''}" title="${title}" data-act="markResult" data-l="${L}" data-n="${n}" data-v="${value}">${symbol}</button>`;

  return `<td class="${result.res ? 'res-' + result.res : ''}" data-label="${ORDINAL[n]}">
    ${field('lifter', `attempts.${L}.${n}`, l.attempts[L][n], { mode: 'text', placeholder: n === 0 ? 'opener' : 'e.g. 200-205', invalid: unreadable })}
    <div class="resrow">
      ${field('lifter', `results.${L}.${n}.w`, result.w, { placeholder: planned ? 'taken: ' + formatWeight(planned.lo) : 'taken' })}
      ${resultButton('good', '✓', 'Good lift')}${resultButton('miss', '✗', 'No lift')}
    </div>
    <div class="sub">${notes}</div></td>`;
}

/* ---------- Totals & qualifying ---------- */

function totalsCard(l) {
  const unit = meetUnit();
  const planned = plannedTotals(l);
  const P = projection(l);
  const qCol = effectiveQualifying(l, 'col').value;
  const qNat = effectiveQualifying(l, 'nat').value;

  // Deadlift needed if they make their planned 2nds / 3rds on squat and bench
  const plannedNeed = (q, n) => {
    const sq = parseAttempt(l.attempts.squat[n]), bp = parseAttempt(l.attempts.bench[n]);
    const v = deadliftNeeded(q, sq?.lo, bp?.lo);
    return v == null ? '—' : formatWeight(v) + otherUnitHTML(v);
  };
  // Same, from what actually happened (+ the plan for anything not lifted yet)
  const liveNeed = q => {
    const v = deadliftNeeded(q, P.per.squat.lo, P.per.bench.lo);
    return v == null ? '—' : `${formatWeight(v)} ${unit}${otherUnitHTML(v)}`;
  };

  const sheetError = state.qt?.error && !qualifyingData()
    ? `<div class="warnbox">${esc(state.qt.error)}. Qualifying totals will fill in once the USAPL sheet loads (Meet &amp; Flights tab → Refresh), or type them in as overrides.</div>` : '';

  const plannedRows = ['Openers', '2nd attempts', '3rd attempts'].map((label, n) => `<tr>
      <td>${label}</td>
      <td class="num"><b>${formatRange(planned[n])}</b> <span class="hint">${planned[n] ? otherUnitRangeText(planned[n]) : ''}</span></td>
      <td>${qualifyBadge(planned[n], qCol)}</td><td>${qualifyBadge(planned[n], qNat)}</td></tr>`).join('');

  const liveRows = !P.any ? '' : `
    <tr class="live-row"><td><b>Live projection</b><div class="sub">lifts made so far + the rest of the plan made</div></td>
      <td class="num"><b>${P.total === BOMBED ? '—' : formatRange(P.total)}</b>${P.total === BOMBED ? '' : otherUnitRangeHTML(P.total)}
        <div class="sub">banked ${formatWeight(P.banked)}${otherUnitHTML(P.banked)}</div></td>
      <td>${qualifyBadge(P.total, qCol)}</td><td>${qualifyBadge(P.total, qNat)}</td></tr>
    <tr class="live-row"><td colspan="2" class="hint">Deadlift needed given squat ${formatWeight(P.per.squat.lo)} + bench ${formatWeight(P.per.bench.lo)}
        ${P.per.squat.done && P.per.bench.done ? '(both done)' : '(incl. planned attempts still to come)'}</td>
      <td><b>${liveNeed(qCol)}</b></td><td><b>${liveNeed(qNat)}</b></td></tr>`;

  const body = `
    ${sheetError}
    <div class="row" style="align-items:flex-start">
      ${qualifyingBox(l, 'col', 'quals.collegiate', 'Collegiate Nats')}
      ${qualifyingBox(l, 'nat', 'quals.rawNats', nationalsLabel(l))}
    </div>
    <div class="tw"><table><thead><tr><th>If they make all…</th><th class="num">Total</th><th>Collegiate Nats</th><th>${nationalsLabel(l)}</th></tr></thead><tbody>
      ${plannedRows}
      <tr><td colspan="2" class="hint">Deadlift needed after making SQ+BP 2nds / 3rds (low end)</td>
        <td>${plannedNeed(qCol, 1)} / ${plannedNeed(qCol, 2)}</td><td>${plannedNeed(qNat, 1)} / ${plannedNeed(qNat, 2)}</td></tr>
      ${liveRows}
    </tbody></table></div>`;
  return checkableCard({ scope: 'lifter', key: 'totals', title: 'Totals &amp; qualifying', body, todos: countTodos(l.quals) });
}

/** Big number for one qualifying total + where it came from + override box. */
function qualifyingBox(l, which, path, label) {
  const q = effectiveQualifying(l, which);
  const fromSheet = sheetQualifying(l)[which];
  const placeholder = typeof fromSheet === 'number' ? 'sheet: ' + formatWeight(kgToMeetUnit(fromSheet)) : '';
  const current = which === 'col' ? l.quals.collegiate : l.quals.rawNats;
  return `<div class="qt-box">
    <div class="hint" style="font-weight:600">${label} qualifying total</div>
    <div class="big">${q.value != null ? `${formatWeight(q.value)} ${meetUnit()}${otherUnitHTML(q.value)}` : '—'}</div>
    <div class="hint">${qualifyingSourceText(l, which)}</div>
    <label style="margin-top:6px">Override <span class="hint">(leave blank to use the sheet)</span>
      ${field('lifter', path, current, { placeholder })}</label></div>`;
}

/* ---------- Warm-ups ---------- */

function warmupCard(l, L, times) {
  const plan = l.warmups[L];
  const calc = computeWarmups(l, L, times);
  const opener = attemptWeight(l, L, 0);
  const baseAttempt = plan.base !== 'custom' ? attemptWeight(l, plan.base, 0) : null;
  const baseIsRange = baseAttempt && baseAttempt.lo !== baseAttempt.hi;
  const unit = meetUnit();

  const rows = calc.sets.map((set, i) => warmupRow(l, L, i, set)).join('');
  const openerRow = `<tr class="opener"><td>→</td><td colspan="4">Opener</td>
    <td>${formatRange(opener)}${opener ? ' ' + unit + otherUnitRangeHTML(opener) : ''}</td>
    <td>${opener ? platesPerSide(opener.lo, true) : ''}</td><td>${formatTime(calc.opener)}</td><td></td><td></td></tr>`;

  const body = `    <div class="row">
      <label>Percentages based on ${dropdown('lifter', `warmups.${L}.base`, plan.base,
        [['squat', 'Squat opener'], ['bench', 'Bench opener'], ['dead', 'Deadlift opener'], ['custom', 'A weight I enter']])}</label>
      ${plan.base === 'custom' ? `<label>Base weight (${unit}) ${field('lifter', `warmups.${L}.custom`, plan.custom)}</label>` : ''}
      ${baseIsRange ? `<label>Opener is a range — use ${dropdown('lifter', `warmups.${L}.basis`, plan.basis, [['low', 'Low end'], ['mid', 'Middle'], ['high', 'High end']])}</label>` : ''}
      <div class="hint" style="padding-bottom:7px">Base: <b>${calc.base != null ? formatWeight(calc.base) + ' ' + unit : '—'}</b>${otherUnitHTML(calc.base)}
        ${calc.opener != null ? ` · Opener at <b>~${formatTime(calc.opener)}</b>` : ''}</div>
    </div>
    ${stretchRow(l, L, calc)}
    <div class="tw"><table class="wut"><thead><tr>
      <th>#</th><th>% of base</th><th>or fixed</th><th>Reps</th>
      <th title="Rest after this set: from finishing it to starting the next. On the last set: from finishing it to the opener.">Rest after (min)</th>
      <th>Weight</th><th>Plates / side</th><th>Time</th><th>Before opener</th><th></th></tr></thead>
      <tbody>${rows}${openerRow}</tbody></table></div>
    <div style="margin-top:8px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      ${button('+ Add set', 'addWarmupSet', { l: L }, 'btn sm')}
      ${collarsCheckbox()}
      <span class="hint">Times are when each set starts. Each set takes ${formatWeight(setMinutes())} min (Meet tab), plus the rest after it.
        “or fixed” takes a weight or the word <b>bar</b> and overrides the %. Weights round to ${esc(state.meet.roundTo)} ${unit};
        plates are per side on a ${formatWeight(barWeight())} ${unit} bar${warmupCollars() ? ` with ${formatWeight(collarWeight())} ${unit} collars` : ', no collars'}. Opener plates always include collars (platform).</span>
    </div>`;
  return checkableCard({
    scope: 'lifter', key: L, cls: `wu lift-${L}`, heading: 'h3', body,
    title: `${LIFT_NAME[L]} warm-ups`, todos: countTodos(plan),
    actions: warmupCopyButtons(l, L) + button('Reset to default', 'resetWarmups', { l: L }, 'btn sm'),
  });
}

/** Stretching / mobility before the first warm-up set: minutes + notes, and when to start. */
function stretchRow(l, L, calc) {
  const plan = l.warmups[L];
  const ideas = { squat: 'e.g. hips, ankles, adductors, banded t-spine', bench: 'e.g. pecs, lats, band pull-aparts, wrists', dead: 'e.g. hamstrings, hips, glute activation' }[L];
  const s = calc.stretch;
  const when = s
    ? `Start at <b>~${formatTime(s.time)}</b><br><span class="hint">≈${s.attemptsBefore} att · ${Math.round(s.minutesBefore)} min before opener</span>`
    : (toNumber(plan.stretchMin) > 0 ? '' : 'No stretching block');
  return `<div class="stretch-row">
    <label style="max-width:150px">Stretching before set 1 (min) ${field('lifter', `warmups.${L}.stretchMin`, plan.stretchMin, { mode: 'numeric' })}</label>
    <label style="flex:1;min-width:220px">Stretching / mobility notes ${field('lifter', `warmups.${L}.stretchNotes`, plan.stretchNotes, { mode: 'text', placeholder: ideas })}</label>
    <div class="hint" style="padding-bottom:9px">${when}</div>
  </div>`;
}

/** "Copy to this lifter's other lifts" and "Apply to all lifters", each with an on-page confirmation. */
function warmupCopyButtons(l, L) {
  const others = LIFTS.filter(x => x !== L).map(x => LIFT_NAME[x].toLowerCase()).join(' and ');
  const otherLifters = state.lifters.length - 1;
  const toLifts = confirmButton(`lifts:${l.id}:${L}`, 'Copy to other lifts',
    `Replace ${esc(l.name)}'s ${others} warm-ups with these sets? Percentages will use each lift's own opener; fixed weights are copied as they are.`,
    'Yes, copy', 'copyWarmupToOtherLifts', { l: L });
  const toLifters = otherLifters < 1 ? '' : confirmButton(`lifters:${l.id}:${L}`, 'Apply to all lifters',
    `Replace the ${LIFT_NAME[L].toLowerCase()} warm-ups of the other ${otherLifters} lifter${otherLifters === 1 ? '' : 's'} with ${esc(l.name)}'s? This overwrites their sets.`,
    `Yes, replace ${otherLifters === 1 ? 'it' : 'all ' + otherLifters}`, 'applyWarmupsToAll', { l: L });
  return toLifts + toLifters;
}

function warmupRow(l, L, i, set) {
  const raw = l.warmups[L].sets[i];
  const path = `warmups.${L}.sets.${i}`;
  const showPct = set.pctOfBase != null && String(raw.fixed).trim();
  return `<tr>
    <td>${i + 1}</td>
    <td>${field('lifter', path + '.pct', raw.pct, { placeholder: '%' })}</td>
    <td>${field('lifter', path + '.fixed', raw.fixed, { mode: 'text', placeholder: '—' })}</td>
    <td>${field('lifter', path + '.reps', raw.reps, { mode: 'numeric' })}</td>
    <td>${field('lifter', path + '.rest', raw.rest)}</td>
    <td class="cw">${set.weight != null ? `${formatWeight(set.weight)} ${meetUnit()} × ${esc(raw.reps)}${otherUnitHTML(set.weight)}` : '—'}
      ${showPct ? `<div class="sub">${Math.round(set.pctOfBase)}%</div>` : ''}</td>
    <td>${platesPerSide(set.weight)}</td>
    <td><b>${formatTime(set.time)}</b></td>
    <td class="hint">${set.attemptsBefore != null ? `≈${set.attemptsBefore} att · ${Math.round(set.minutesBefore)} min` : ''}</td>
    <td><button class="x" title="Remove set" data-act="removeWarmupSet" data-l="${L}" data-i="${i}">×</button></td></tr>`;
}
