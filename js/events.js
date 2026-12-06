'use strict';
/* =====================================================================
   events.js: everything that happens on meet day as one sorted list
   (warm-up sets + attempts for every lifter), plus overlap detection.
   Used by the Timeline tab, the PDF and the run-sheet CSV.

   Event shape:
     { t, lid, name, L, kind:'wu', i, w, reps, attemptsBefore, minutesBefore }
     { t, lid, name, L, kind:'att', n, r:{lo,hi}|null, res:''|'good'|'miss' }
   ===================================================================== */

/** All events, sorted by time. sessionFilter: 'all' or a session id. */
function allEvents(sessionFilter = 'all') {
  const events = [];
  for (const lifter of state.lifters) {
    if (sessionFilter !== 'all' && lifter.sessionId !== sessionFilter) continue;
    const times = attemptTimes(lifter);
    if (!times) continue;
    for (const L of LIFTS) {
      const base = { lid: lifter.id, name: lifter.name, L };
      const warmups = computeWarmups(lifter, L, times);
      if (warmups.stretch) {
        const s = warmups.stretch;
        events.push({ ...base, t: s.time, kind: 'stretch', minutes: s.minutes, notes: s.notes,
          attemptsBefore: s.attemptsBefore, minutesBefore: s.minutesBefore });
      }
      warmups.sets.forEach((set, i) => {
        if (set.time == null) return;
        events.push({ ...base, t: set.time, kind: 'wu', i, w: set.weight, reps: set.reps,
          attemptsBefore: set.attemptsBefore, minutesBefore: set.minutesBefore });
      });
      times[L].forEach((t, n) => {
        events.push({ ...base, t, kind: 'att', n, r: attemptWeight(lifter, L, n), res: lifter.results[L][n].res, rack: rackText(lifter, L) });
      });
    }
  }
  return events.sort((a, b) => a.t - b.t);
}

/**
 * Pairs of events from DIFFERENT lifters closer together than the threshold
 * (you can't be in two places at once). Also marks each event with .overlap.
 * Stretching isn't counted: lifters do it on their own.
 */
function findOverlaps(events) {
  const threshold = toNumber(state.meet.conflictMin) ?? 0;
  const pairs = [];
  events.forEach(e => { e.overlap = false; });
  if (threshold <= 0) return pairs;
  const timed = events.filter(e => e.kind !== 'stretch');
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j].t - timed[i].t < threshold; j++) {
      if (timed[j].lid === timed[i].lid) continue;
      pairs.push([timed[i], timed[j]]);
      timed[i].overlap = timed[j].overlap = true;
    }
  }
  return pairs;
}

const RESULT_LABEL = { good: '✓ good', miss: '✗ miss' };

/** A stable name for an event ("lifterId|squat|wu|3"), used to open its popup. */
function eventKey(e) {
  return `${e.lid}|${e.L}|${e.kind}|${e.kind === 'att' ? e.n : e.kind === 'wu' ? e.i : 0}`;
}

function findEvent(key) {
  const events = allEvents('all');
  findOverlaps(events);              // so the popup can show the overlap warning
  return events.find(e => eventKey(e) === key) || null;
}

/** Rack heights for a lift as plain text: "rack 12", "rack 6 · safeties 3", or '' (none / deadlift). */
function rackText(lifter, lift) {
  const r = lifter.rack || {};
  if (lift === 'squat') return r.squat ? `rack ${r.squat}` : '';
  if (lift === 'bench') return [r.bench && `rack ${r.bench}`, r.benchSafety && `safeties ${r.benchSafety}`].filter(Boolean).join(' · ');
  return '';
}

/** Multi-line notes squeezed onto one line: "hips\nankles" → "hips · ankles". */
function oneLine(text) {
  return String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean).join(' · ');
}

/** Small grey note after an event's name: rack heights for attempts, notes for stretching. */
function eventNoteHTML(e) {
  if (e.kind === 'att' && e.rack) return ` <span class="rack">${esc(e.rack)}</span>`;
  if (e.kind === 'stretch' && e.notes) return ` <span class="rack">${esc(oneLine(e.notes))}</span>`;   // short lists: one line
  return '';
}

/** "Squat 2nd attempt · ✓ good" or "Bench warm-up 3". Plain text. */
function eventLabel(e) {
  if (e.kind === 'stretch') return `${LIFT_NAME[e.L]}: start stretching / mobility (${formatWeight(e.minutes)} min)`;
  if (e.kind === 'att') return `${LIFT_NAME[e.L]} ${ORDINAL[e.n]} attempt${e.res ? ' · ' + RESULT_LABEL[e.res] : ''}`;
  return `${LIFT_NAME[e.L]} warm-up ${e.i + 1}`;
}

/** Weight as HTML with the grey other-unit note. */
function eventWeightHTML(e) {
  if (e.kind === 'stretch') return '';
  if (e.kind === 'att') return e.r ? `${formatRange(e.r)} ${meetUnit()}${otherUnitRangeHTML(e.r)}` : '—';
  return e.w != null ? `${formatWeight(e.w)} × ${esc(e.reps)}${otherUnitHTML(e.w)}` : '—';
}

/** Weight as plain text (for tooltips). */
function eventWeightText(e) {
  if (e.kind === 'stretch') return oneLine(e.notes);
  if (e.kind === 'att') return e.r ? `${formatRange(e.r)} ${meetUnit()} (${otherUnitRangeText(e.r)})` : '—';
  return e.w != null ? `${formatWeight(e.w)} × ${e.reps} (${otherUnitText(e.w)})` : '—';
}

function eventPlates(e) {
  if (e.kind === 'stretch') return '';
  return e.kind === 'att' ? (e.r ? platesPerSide(e.r.lo, true) : '') : platesPerSide(e.w);   // platform: always collars
}
