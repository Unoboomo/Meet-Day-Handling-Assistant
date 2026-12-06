'use strict';
/* =====================================================================
   view-timeline.js: the Timeline tab:
     live tracking card(s) · now/next countdowns (meet day only) ·
     overlaps · chart · run sheet
   ===================================================================== */

/** Events shown on the Timeline; kept so the 1-second clock can update without a full render. */
let timelineEvents = [];

function isMeetDay() {
  return !!state.meet.date && state.meet.date === todayStr();
}

function viewTimeline() {
  const filter = state.ui.tlSession || 'all';
  const events = allEvents(filter);
  timelineEvents = events;
  const overlaps = findOverlaps(events);

  const controls = `<div class="row noprint">
    <label style="max-width:260px">Show ${dropdown('ui', 'tlSession', filter, [['all', 'All sessions'], ...state.sessions.map(s => [s.id, s.name])])}</label>
    ${button('Print', 'printPage')}
    <span class="hint">Times assume ${esc(state.meet.secPerAttempt)} s per attempt until you start live tracking.</span></div>`;
  if (!events.length) {
    return controls + '<div class="card empty">Nothing to show yet. Add lifters with openers, a flight, and a session start time.</div>';
  }

  const liveCards = state.sessions
    .filter(s => (filter === 'all' || s.id === filter) && state.lifters.some(l => l.sessionId === s.id))
    .map(liveCard).join('');
  const clock = isMeetDay()
    ? `<div class="card nowbar noprint" id="nowbar">${nowBarHTML()}</div>`
    : `<div class="card hint noprint">${state.meet.date
        ? `A live clock and countdowns show here on meet day (${esc(state.meet.date)}).`
        : 'Set the meet date on the Meet tab to get a live clock and countdowns on meet day.'}</div>`;

  return controls + liveCards + clock + overlapsCard(overlaps) + chartCard(events) + runSheetCard(events);
}

/* ---------- Live tracking ---------- */

/** Which lift a session's live card should show by default. */
function defaultLiveLift(session) {
  const schedule = sessionSchedule(session);
  if (!schedule) return 'squat';
  for (const L of LIFTS) {
    const anchor = liveAnchor(session, L);
    if (anchor && nextSlot(session, anchor)) return L;   // a lift being tracked and not finished
  }
  if (isMeetDay()) {
    const now = nowMinutes();
    for (const L of LIFTS) if (schedule[L].end > now) return L;
  }
  return 'squat';
}

function slotText(session, slot) {
  const counts = flightCounts(session);
  return `Flight ${esc(session.flights[slot.f].name)} · round ${slot.r + 1} · lifter ${slot.p + 1} of ${counts[slot.f]}`;
}

function liveCard(session) {
  const sid = session.id;
  const lift = state.ui.liveLift[sid] || defaultLiveLift(session);
  const schedule = sessionSchedule(session);
  if (!schedule) return '';
  const anchor = liveAnchor(session, lift);
  const next = anchor ? nextSlot(session, anchor) : { f: 0, r: 0, p: 0 };
  const jump = (state.ui.liveSet[sid] ??= { f: '0', r: '0', p: '1' });

  const mainButton = next
    ? `<button class="btn pri big" data-act="liveNext" data-sid="${sid}" data-l="${lift}">
         ${anchor ? 'Next attempt starting ▶' : 'First attempt starting ▶'}<small>${slotText(session, next)}</small></button>`
    : `<div class="warnbox" style="margin:0">${LIFT_NAME[lift]} is finished for this session. Switch to the next lift.</div>`;
  const extraButtons = anchor
    ? button('Undo last tap', 'liveUndo', { sid, l: lift }) + button(`Stop tracking ${LIFT_NAME[lift]}`, 'liveClear', { sid, l: lift }, 'btn danger')
    : '';

  return `<div class="card live noprint">
    <div class="card-h"><h2>Live tracking · ${esc(session.name)}</h2>
      <div class="actions"><label class="inline">Lift ${dropdown('ui', 'liveLift.' + sid, lift, LIFTS.map(L => [L, LIFT_NAME[L]]))}</label></div></div>
    ${liveStatus(session, lift, anchor, schedule[lift])}
    <div class="row" style="margin:12px 0 0">
      ${mainButton}${extraButtons}
      ${checkbox('s:' + sid, 'useMeasured', session.useMeasured !== false, 'Use measured pace')}
    </div>
    <details data-keep="jump-${sid}" style="margin-top:10px"><summary class="hint" style="cursor:pointer">Jump to a specific spot (if you missed taps or joined late)</summary>
      <div class="row" style="margin-top:8px">
        <label style="min-width:110px">Flight ${dropdown('ui', `liveSet.${sid}.f`, jump.f, session.flights.map((f, i) => [String(i), f.name]))}</label>
        <label style="min-width:90px">Round ${dropdown('ui', `liveSet.${sid}.r`, jump.r, [['0', '1'], ['1', '2'], ['2', '3']])}</label>
        <label style="min-width:90px;max-width:120px">Lifter # ${field('ui', `liveSet.${sid}.p`, jump.p, { mode: 'numeric' })}</label>
        ${button('Happening now', 'liveJump', { sid, l: lift })}
      </div></details>
    ${anchor ? `<div class="until">${myLiftersUntil(session, lift, anchor)}</div>` : ''}
  </div>`;
}

function liveStatus(session, lift, anchor, liftSchedule) {
  if (!anchor) {
    const stale = hasStaleTaps(session, lift)
      ? '<div class="warnbox">Old taps from a previous day (or from before the flights were edited) are being ignored. Your next tap starts fresh.</div>' : '';
    return `${stale}<div class="stat">${LIFT_NAME[lift]}: not tracking yet</div>
      <div class="hint">When the first lifter of the flight is called, tap the button. Then tap once each time the next attempt starts
      (bar loaded, lifter called). Times for this lift and the ones after it re-sync to the real pace.</div>`;
  }
  const secondsAgo = Math.round((nowMinutes() - anchor.at) * 60);
  const ago = secondsAgo >= 0 && secondsAgo < 6 * 3600 ? ` (${secondsAgo < 90 ? secondsAgo + ' s' : Math.round(secondsAgo / 60) + ' min'} ago)` : '';
  const pace = `${Math.round(liftSchedule.pace * 60)} s/attempt ${liftSchedule.measured ? paceSourceText(session, lift, anchor, liftSchedule.paceInfo) : plannedPaceReason(session, lift)}`;
  return `<div class="stat"><span class="pill">LIVE</span> ${LIFT_NAME[lift]}: ${slotText(session, anchor)}</div>
    <div class="hint">marked at ${formatTime(anchor.at)}${ago} · pace ${pace}</div>`;
}

/** "Alex · 2nd 222.5 — in 11 attempts · ~10:52" for each of my lifters in the session. */
/** Where a measured pace came from: this flight, an earlier flight, or an earlier lift. */
function paceSourceText(session, lift, anchor, info) {
  if (info.lift !== lift) return `(carried over from ${LIFT_NAME[info.lift].toLowerCase()}; updates after a few taps here)`;
  if (anchor && info.flight !== anchor.f) return `(from flight ${esc(session.flights[info.flight]?.name ?? '')}; updates after a few taps in this flight)`;
  return '(measured from your taps)';
}

/** Why the planned pace is still in use (shown in brackets after it). */
function plannedPaceReason(session, lift) {
  if (session.useMeasured === false) return '(planned: "Use measured pace" is off)';
  const taps = (session.live[lift].taps || []).filter(t => tapIsValid(session, t));
  const anchor = liveAnchor(session, lift);
  const inFlight = taps.filter(t => t.f === anchor.f);
  if (inFlight.length >= 2) {
    const first = inFlight[Math.max(0, inFlight.length - 8)], last = inFlight[inFlight.length - 1];
    const slots = slotIndex(session, last.f, last.r, last.p) - slotIndex(session, first.f, first.r, first.p);
    if (slots >= 3) {
      const seconds = Math.round((last.at - first.at) / slots * 60);
      return `(planned: your taps are ${seconds} s apart; under 24 s or over 4 min per attempt is ignored)`;
    }
  }
  return '(planned. Keep tapping: it needs taps spanning 3+ attempts)';
}

function myLiftersUntil(session, lift, anchor) {
  const counts = flightCounts(session);
  const current = slotIndex(session, anchor.f, anchor.r, anchor.p);
  return state.lifters.filter(l => l.sessionId === session.id).map(l => {
    const fi = session.flights.findIndex(f => f.name === l.flight);
    if (fi < 0) return '';
    const spot = orderIndex(l, lift, counts[fi]);
    for (let n = 0; n < 3; n++) {
      const slot = slotIndex(session, fi, n, spot);
      if (slot < current) continue;
      const w = attemptWeight(l, lift, n);
      const when = slot === current ? '<b>on the platform now</b>'
        : `in <b>${slot - current}</b> attempt${slot - current === 1 ? '' : 's'} · ~${formatTime(attemptTimes(l)?.[lift]?.[n])}`;
      const rack = rackText(l, lift);
      return `<div class="lift-${lift}"><b>${esc(l.name)}</b> · ${ORDINAL[n]} ${w ? formatRange(w) + otherUnitRangeHTML(w) : ''}${rack ? ` <span class="rack">${esc(rack)}</span>` : ''}<br>${when}</div>`;
    }
    return `<div class="lift-${lift}"><b>${esc(l.name)}</b> · ${LIFT_NAME[lift]} done</div>`;
  }).join('');
}

/* ---------- Now / next (meet day) ---------- */

function nowBarHTML() {
  const now = nowMinutes();
  const upcoming = timelineEvents.filter(e => e.t >= now - 0.25).slice(0, 4);
  const cards = upcoming.length
    ? upcoming.map(e => `<div class="ev lift-${e.L}"><div class="cd">${formatCountdown(e.t - now)}</div>
        <div class="lb"><b>${esc(e.name)}</b> · ${eventLabel(e)}${eventNoteHTML(e)}<br>${eventWeightHTML(e)} · ${formatTime(e.t)}</div></div>`).join('')
    : '<div>Nothing left on the schedule.</div>';
  const clock = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return `<div><div class="hint" style="color:#a1a1aa">Now</div><div class="clock">${clock}</div></div><div class="nx">${cards}</div>`;
}

/* ---------- Overlaps ---------- */

function overlapsCard(pairs) {
  const threshold = toNumber(state.meet.conflictMin) || 0;
  const describe = e => `<span class="tag lift-${e.L}">${esc(e.name)}</span> ${eventLabel(e)} (${eventWeightHTML(e)})`;
  let body;
  if (threshold <= 0) body = '<p class="hint">Overlap check is off (set a threshold on the Meet tab).</p>';
  else if (!pairs.length) body = `<p class="hint" style="margin:0">No events from different lifters within ${formatWeight(threshold)} min of each other.</p>`;
  else body = `<div class="tw"><table><tbody>${pairs.map(([a, b]) =>
      `<tr><td>${formatTime(a.t)}</td><td>${describe(a)}</td><td>↔</td><td>${formatTime(b.t)}</td><td>${describe(b)}</td></tr>`).join('')}</tbody></table></div>
    <p class="hint" style="margin-bottom:0">These events from different lifters are under ${formatWeight(threshold)} min apart. To spread them out, shift someone's rest times.</p>`;
  return `<div class="card"><h2>Overlaps ${pairs.length ? `<span class="badge b-warn">${pairs.length}</span>` : ''}</h2>${body}</div>`;
}

/* ---------- Chart ---------- */

const CHART = { pxPerMinute: 7, labelWidth: 130, tickMinutes: 15 };

function chartCard(events) {
  const { labelWidth } = CHART;
  // Normal days: 15-minute ticks at 7 px/min. Very long spans (usually a typo in the settings)
  // get coarser ticks and a squeezed scale, so the page never has to draw a mile-wide chart.
  const span = events[events.length - 1].t - events[0].t;
  const tickMinutes = span <= 12 * 60 ? CHART.tickMinutes : span <= 48 * 60 ? 60 : Math.ceil(span / 150 / 1440) * 1440;   // ≤ ~150 ticks
  const pxPerMinute = Math.min(CHART.pxPerMinute, 16000 / Math.max(span, 1));
  const first = Math.floor((events[0].t - 5) / tickMinutes) * tickMinutes;
  const last = Math.ceil((events[events.length - 1].t + 5) / tickMinutes) * tickMinutes;
  const x = t => labelWidth + (t - first) * pxPerMinute;

  let ticks = '', gridlines = '';
  for (let t = first; t <= last; t += tickMinutes) {
    ticks += `<div class="g-tick" style="left:${x(t)}px">${formatTime(t)}</div>`;
    gridlines += `<div class="g-gl" style="left:${x(t)}px"></div>`;
  }
  const liftersShown = state.lifters.filter(l => events.some(e => e.lid === l.id));
  const rows = liftersShown.map(l => chartRow(l, events.filter(e => e.lid === l.id), x)).join('');
  const now = nowMinutes();
  const nowLine = isMeetDay() && now >= first && now <= last ? `<div class="g-now" style="left:${x(now)}px"></div>` : '';

  return `<div class="card"><h2>Timeline</h2>
    <div class="gantt"><div class="g-inner" style="width:${x(last) + 20}px">${gridlines}<div class="g-axis">${ticks}</div>${rows}${nowLine}</div></div>
    <div class="legend"><span><i style="border:2px solid #888;background:#fff"></i>warm-up set</span>
      <span><i style="background:#888;border-radius:3px"></i>attempt (1/2/3)</span>
      <span><i style="background:var(--sq)"></i>Squat</span><span><i style="background:var(--bp)"></i>Bench</span><span><i style="background:var(--dl)"></i>Deadlift</span>
      <span><i style="background:repeating-linear-gradient(45deg,#bbb 0 3px,#eee 3px 6px);border-radius:2px"></i>stretching</span>
      <span><i style="box-shadow:0 0 0 3px #fbbf24;background:#fff"></i>overlap</span></div></div>`;
}

function chartRow(lifter, events, x) {
  const bands = LIFTS.map(L => {
    const ev = events.filter(e => e.L === L);
    if (!ev.length) return '';
    const width = Math.max(4, x(ev[ev.length - 1].t) - x(ev[0].t));
    return `<div class="g-band lift-${L}" style="left:${x(ev[0].t)}px;width:${width}px"></div>`;
  }).join('');
  const stretches = events.filter(e => e.kind === 'stretch').map(e =>
    `<div class="g-stretch lift-${e.L}" data-act="showEvent" data-ev="${esc(eventKey(e))}" style="left:${x(e.t)}px;width:${Math.max(4, x(e.t + e.minutes) - x(e.t))}px"
      title="${esc(`${lifter.name} · ${eventLabel(e)}${e.notes ? ' · ' + oneLine(e.notes) : ''} · ${formatTime(e.t)}`)}"></div>`).join('');
  const marks = events.filter(e => e.kind !== 'stretch').map(e => {
    const tip = esc(`${lifter.name} · ${eventLabel(e)}${e.rack ? ' · ' + e.rack : ''} · ${eventWeightText(e)} · ${formatTime(e.t)}`);
    const cls = `lift-${e.L} ${e.overlap ? 'g-cf' : ''}`;
    return e.kind === 'att'
      ? `<div class="g-at ${cls}" data-act="showEvent" data-ev="${esc(eventKey(e))}" style="left:${x(e.t)}px" title="${tip}">${e.n + 1}</div>`
      : `<div class="g-wu ${cls}" data-act="showEvent" data-ev="${esc(eventKey(e))}" style="left:${x(e.t)}px" title="${tip}"></div>`;
  }).join('');
  return `<div class="g-row"><div class="g-lab">${esc(lifter.name)}<span>${esc(sessionOf(lifter).name)} · ${esc(lifter.flight)}</span></div>${bands}${stretches}${marks}</div>`;
}

/* ---------- Run sheet ---------- */

function runSheetCard(events) {
  const meetDay = isMeetDay(), now = nowMinutes();
  let nextMarked = false;
  const rows = events.map(e => {
    const classes = [e.kind === 'att' ? 'att' : '', e.kind === 'stretch' ? 'stretch' : '', e.overlap ? 'cf' : ''];
    if (meetDay) {
      if (e.t < now - 0.25) classes.push('past');
      else if (!nextMarked) { classes.push('next'); nextMarked = true; }
    }
    const before = e.kind !== 'att' ? `≈${e.attemptsBefore} att · ${Math.round(e.minutesBefore)} min` : '';
    return `<tr class="${classes.join(' ')}" data-act="showEvent" data-ev="${esc(eventKey(e))}"><td>${formatTime(e.t)}</td><td><span class="tag lift-${e.L}">${esc(e.name)}</span></td>
      <td>${eventLabel(e)}${eventNoteHTML(e)}</td><td>${eventWeightHTML(e)}</td><td class="hint">${eventPlates(e)}</td><td class="hint">${before}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Run sheet</h2><div class="tw"><table class="evt">
    <thead><tr><th>Time</th><th>Lifter</th><th>Event</th><th>Weight</th><th>Plates / side</th><th>Before opener</th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}

/* ---------- Event popup (click / tap a marker, a run-sheet row, or a "Next" card) ---------- */

/** Key of the event whose popup is open, or null. Not saved. */
let openEventKey = null;

function eventPopupHTML() {
  if (!openEventKey) return '';
  const e = findEvent(openEventKey);
  if (!e) { openEventKey = null; return ''; }
  const lifter = state.lifters.find(l => l.id === e.lid);
  const now = state.ui.tab === 'now' ? nowClock() : nowMinutes();
  const showCountdown = isMeetDay() || (state.ui.tab === 'now' && nowPreview);
  const rows = [];
  rows.push(['Time', `<b>${formatTime(e.t)}</b>${showCountdown ? (e.t >= now ? ` · in <span data-until="${e.t}">${formatCountdown(e.t - now)}</span>` : ' · done') : ''}`]);
  if (e.kind === 'stretch') {
    rows.push(['Length', `${formatWeight(e.minutes)} min, then warm-up set 1`]);
    if (e.notes?.trim()) rows.push(['Notes', `<div class="notes-text">${esc(e.notes.trim())}</div>`]);
  } else {
    rows.push(['Weight', eventWeightHTML(e)]);
    if (eventPlates(e)) rows.push(['Plates / side', eventPlates(e)]);
  }
  if (e.kind === 'wu') {
    const total = lifter.warmups[e.L].sets.length;
    const rest = Math.max(0, toNumber(lifter.warmups[e.L].sets[e.i]?.rest) || 0);
    rows.push(['Set', `${e.i + 1} of ${total} · then ${formatWeight(rest)} min rest${e.i === total - 1 ? ' before the opener' : ''}`]);
  }
  if (e.kind !== 'att') rows.push(['Before opener', `≈${e.attemptsBefore} attempts · ${Math.round(e.minutesBefore)} min`]);
  if (e.kind === 'att' && e.rack) rows.push(['Rack', esc(e.rack)]);
  if (e.kind === 'att' && e.res) rows.push(['Result', RESULT_LABEL[e.res]]);
  if (e.overlap) rows.push(['', '<span class="badge b-warn">⚠ overlaps with another lifter</span>']);

  return `<div class="popup-backdrop" data-act="closeEventPopup"></div>
    <div class="popup lift-${e.L}" role="dialog" aria-label="${esc(eventLabel(e))}">
      <div class="popup-h"><div><div class="hint">${esc(lifter.name)}</div><b>${eventLabel(e)}</b></div>
        <button class="x" data-act="closeEventPopup" title="Close">×</button></div>
      <table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
      <div class="popup-f">${button(`Open ${esc(lifter.name)}`, 'openLifterFromPopup', { id: lifter.id }, 'btn sm')}</div>
    </div>`;
}
