'use strict';
/* =====================================================================
   view-now.js: the "Now" tab, a phone-friendly meet-day view.

   One big card for every lifter who is doing something right now (or
   will be within UP_SOON_MIN minutes): what they're doing, and what's
   next with a live countdown. Everyone else is listed briefly underneath.

   It uses the same events as the Timeline, so live tracking moves it too.
   "Preview a time" lets you see what the screen will show at any time of
   day (handy for checking the plan); it isn't saved.
   ===================================================================== */

const UP_SOON_MIN = 20;          // lifters with something starting within this many minutes get a card

/** Time being previewed ("09:40"), or '' for the real clock. Not saved. */
let nowPreview = '';

/** The clock the Now tab uses: the previewed time, or the real time. */
function nowClock() {
  const t = nowPreview ? parseTime(nowPreview) : null;
  return t ?? nowMinutes();
}

/** How long an event lasts, in minutes: stretching block, one warm-up set, or one attempt. */
function eventDuration(e) {
  if (e.kind === 'stretch') return e.minutes;
  if (e.kind === 'wu') return setMinutes();
  const lifter = state.lifters.find(l => l.id === e.lid);
  return sessionSchedule(sessionOf(lifter))?.[e.L]?.pace || plannedPace();
}

/**
 * Where one lifter is at time `now`:
 * { lifter, current, next, lift, state: 'doing'|'resting'|'soon'|'later'|'done'|'none' }
 */
function lifterStatus(lifter, events, now) {
  const mine = events.filter(e => e.lid === lifter.id);
  if (!mine.length) return { lifter, state: 'none' };
  // If two things overlap (e.g. a squat attempt while bench stretching has started), the attempt
  // matters most, then a warm-up set, then stretching.
  const priority = { att: 3, wu: 2, stretch: 1 };
  const current = mine.filter(e => e.t <= now && now < e.t + eventDuration(e))
    .sort((a, b) => priority[b.kind] - priority[a.kind] || b.t - a.t)[0] || null;
  const next = mine.find(e => e.t > now && e !== current) || null;
  // inside a lift "block": from its first event (stretching / warm-up) to the end of its last attempt
  const lift = LIFTS.find(L => {
    const ev = mine.filter(e => e.L === L);
    return ev.length && now >= ev[0].t && now <= ev[ev.length - 1].t + eventDuration(ev[ev.length - 1]);
  }) || null;
  let st;
  if (current) st = 'doing';
  else if (lift) st = 'resting';
  else if (next && next.t - now <= UP_SOON_MIN) st = 'soon';
  else if (next) st = 'later';
  else st = 'done';
  return { lifter, current, next, lift: current?.L || lift || next?.L, state: st };
}

function viewNow() {
  const now = nowClock();
  const events = allEvents('all');
  const statuses = state.lifters.map(l => lifterStatus(l, events, now));
  const active = statuses.filter(s => ['doing', 'resting', 'soon'].includes(s.state))
    .sort((a, b) => (a.next?.t ?? Infinity) - (b.next?.t ?? Infinity));
  const later = statuses.filter(s => s.state === 'later').sort((a, b) => a.next.t - b.next.t);
  const done = statuses.filter(s => s.state === 'done');
  const missing = statuses.filter(s => s.state === 'none');

  const header = `<div class="card now-head noprint">
    <div><div class="hint">${nowPreview ? 'Previewing' : 'Now'}</div>
      <div class="now-clock" data-clock>${nowPreview ? formatTime(now) : new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</div></div>
    <div class="now-preview">
      <label>Preview a time <input type="time" id="nowPreview" value="${esc(nowPreview)}"></label>
      ${nowPreview ? button('Back to now', 'clearNowPreview', {}, 'btn sm') : ''}
    </div>
    ${!isMeetDay() && !nowPreview ? `<p class="hint" style="flex-basis:100%;margin:0">It isn't the meet date${state.meet.date ? ` (${esc(state.meet.date)})` : ''}, so nothing is happening yet. Use <b>Preview a time</b> to see what this screen will show on the day.</p>` : ''}
  </div>`;

  if (!isMeetDay() && !nowPreview) return header + dayOverview(events);

  const cards = active.length
    ? `<div class="now-grid">${active.map(s => nowCard(s, now)).join('')}</div>`
    : `<div class="card empty">${state.lifters.length ? `None of your lifters has anything in the next ${UP_SOON_MIN} minutes.` : 'No lifters yet.'}</div>`;

  const laterList = later.length ? `<div class="card"><h3 style="margin-bottom:6px">Later</h3>${later.map(s =>
      `<div class="now-later"><b>${esc(s.lifter.name)}</b> · ${eventLabel(s.next)} at ${formatTime(s.next.t)} <span class="hint">(in <span data-until="${s.next.t}">${formatCountdown(s.next.t - now)}</span>)</span></div>`).join('')}</div>` : '';
  const doneList = done.length ? `<p class="hint">Finished: ${done.map(s => esc(s.lifter.name)).join(', ')}</p>` : '';
  const missingList = missing.length ? `<p class="hint">No times yet (check flight / session start): ${missing.map(s => esc(s.lifter.name)).join(', ')}</p>` : '';
  return header + cards + laterList + doneList + missingList;
}

/** Not the meet date and no preview: just when each lifter's day starts (no countdowns, no "now"). */
function dayOverview(events) {
  const rows = state.lifters.map(l => {
    const first = events.find(e => e.lid === l.id);
    return `<div class="now-later"><b>${esc(l.name)}</b> · ${first ? `starts ${formatTime(first.t)} with ${eventLabel(first).toLowerCase()}` : 'no times yet (check flight / session start)'}</div>`;
  }).join('');
  return state.lifters.length ? `<div class="card"><h3 style="margin-bottom:6px">On the day</h3>${rows}</div>` : '<div class="card empty">No lifters yet.</div>';
}

/** One big card: NOW (what they're doing) and NEXT (with countdown). */
function nowCard(s, now) {
  const e = s.current, n = s.next;
  const L = s.lift || 'squat';
  let nowLine;
  if (e) {
    nowLine = `<div class="now-what">${eventLabel(e)}${eventNoteHTML(e)}</div>
      <div class="now-weight">${eventWeightHTML(e)}${eventPlates(e) ? ` <span class="hint">· ${eventPlates(e)}</span>` : ''}</div>`;
  } else if (s.state === 'resting') {
    nowLine = `<div class="now-what">${n?.kind === 'att' ? 'Waiting to lift' : 'Resting'}</div>`;
  } else {
    nowLine = '<div class="now-what">Not started yet</div>';
  }
  const nextLine = n ? `<div class="now-next" data-act="showEvent" data-ev="${esc(eventKey(n))}" title="Details">
      <div class="now-label">Next · ${formatTime(n.t)}</div>
      <div class="now-what">${eventLabel(n)}${eventNoteHTML(n)}</div>
      <div class="now-weight">${eventWeightHTML(n)}${eventPlates(n) ? ` <span class="hint">· ${eventPlates(n)}</span>` : ''}</div>
      <div class="now-countdown">in <span data-until="${n.t}">${formatCountdown(n.t - now)}</span></div></div>`
    : '<div class="now-next"><div class="now-what">Done for the day</div></div>';
  return `<div class="card now-card lift-${L} state-${s.state}">
    <div class="now-name">${esc(s.lifter.name)} <span class="tag lift-${L}">${LIFT_NAME[L]}</span></div>
    <div class="now-label">Now</div>${nowLine}
    ${nextLine}</div>`;
}

/** Update every live countdown / clock on the page (called once a second). */
function tickCountdowns() {
  const now = state.ui.tab === 'now' ? nowClock() : nowMinutes();
  document.querySelectorAll('[data-until]').forEach(el => { el.textContent = formatCountdown(+el.dataset.until - now); });
  const clock = document.querySelector('[data-clock]');
  if (clock && !nowPreview) clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}
