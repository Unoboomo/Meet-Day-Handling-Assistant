'use strict';
/* =====================================================================
   schedule.js: when things happen.

   Model: each flight lifts 3 rounds; every lifter takes one attempt per
   round, so a flight lasts  lifters × 3 × pace.  Flights go A, B, C…
   with a gap between them; after the last flight of a lift there's a
   break, then the next lift starts with flight A again.

   A lifter's attempt n (0,1,2) happens at
       flightStart + (n × lifters_in_flight + spot_in_order − 1) × pace

   Live tracking: each tap records "attempt slot (flight f, round r,
   spot p) is starting now". The latest tap re-anchors the whole lift,
   and recent taps measure the real pace.
   ===================================================================== */

function sessionOf(lifter) {
  return state.sessions.find(s => s.id === lifter.sessionId) || state.sessions[0];
}

/** Planned pace in minutes per attempt (setting is in seconds). */
function plannedPace() {
  const sec = toNumber(state.meet.secPerAttempt);
  return (sec > 0 ? sec : 60) / 60;            // blank, 0 or negative → 60 s
}

/** Number of lifters in each flight of a session (1–100, so a typo can't create a 999 999-lifter flight). */
function flightCounts(session) {
  return session.flights.map(f => Math.min(100, Math.max(1, Math.round(toNumber(f.count) || 1))));
}

/** Lay out the flights of one lift from a start time at a given pace. */
function layoutFlights(session, start, pace) {
  const gap = toNumber(session.flightChangeMin) || 0;
  const counts = flightCounts(session);
  let t = start;
  return session.flights.map((f, i) => {
    const flight = { name: f.name, count: counts[i], start: t, end: t + counts[i] * 3 * pace };
    t = flight.end + gap;
    return flight;
  });
}

/**
 * Full schedule for a session:
 *   { squat: { start, end, flights:[{name,count,start,end}], pace, measured, paceInfo, mode }, bench: …, dead: … }
 * mode is 'plan' (from settings), 'override' (actual start typed in) or 'live' (from taps).
 * pace is the measured pace when there is one (see measuredPaceInfo), even for a lift that
 * isn't being tracked yet, so later lifts are predicted at the real pace too.
 * Returns null if the session has no start time.
 */
function sessionSchedule(session) {
  let cursor = parseTime(session.start);
  if (cursor == null) return null;
  const breakMin = toNumber(session.liftBreakMin) || 0;
  const delay = toNumber(session.delay) || 0;
  const out = {};

  LIFTS.forEach((L, i) => {
    const anchor = liveAnchor(session, L);
    const paceInfo = measuredPaceInfo(session, L);      // also carries pace into lifts not tracked yet
    const measured = paceInfo?.pace || null;
    const pace = measured || plannedPace();
    const override = parseTime(session.overrides?.[L]);

    let start, mode;
    if (anchor) {
      // Work backwards from "slot X started at time T".
      const relative = layoutFlights(session, 0, pace);
      const count = relative[anchor.f].count;
      start = anchor.at - (relative[anchor.f].start + (anchor.r * count + anchor.p) * pace);
      mode = 'live';
    } else if (override != null) {
      start = override; mode = 'override';
    } else {
      start = cursor + (i === 0 ? delay : 0); mode = 'plan';
    }

    const flights = layoutFlights(session, start, pace);
    const end = flights.length ? flights[flights.length - 1].end : start;
    out[L] = { start, end, flights, pace, measured, paceInfo, mode };
    cursor = end + breakMin;
  });
  return out;
}

/** Spot in the lifting order for a lift, clamped to the flight size (0-based). */
function orderIndex(lifter, lift, flightSize) {
  return Math.min(flightSize, Math.max(1, Math.round(toNumber(lifter.pos[lift]) || 1))) - 1;
}

/** { squat:[t1,t2,t3], bench:[…], dead:[…] } in minutes, or null if not schedulable. */
function attemptTimes(lifter) {
  const session = sessionOf(lifter);
  const schedule = session && sessionSchedule(session);
  if (!schedule) return null;
  const fi = session.flights.findIndex(f => f.name === lifter.flight);
  if (fi < 0) return null;

  const out = {};
  for (const L of LIFTS) {
    const flight = schedule[L].flights[fi];
    const spot = orderIndex(lifter, L, flight.count);
    out[L] = [0, 1, 2].map(n => flight.start + (n * flight.count + spot) * schedule[L].pace);
  }
  return out;
}

/* ---------- Live tracking ---------- */

/** A tap is usable if it points at a real slot and was made today. */
function tapIsValid(session, tap) {
  const counts = flightCounts(session);
  return !!tap && Number.isInteger(tap.f) && tap.f >= 0 && tap.f < counts.length
    && tap.r >= 0 && tap.r < 3 && tap.p >= 0 && tap.p < counts[tap.f]
    && Number.isFinite(tap.at) && (!tap.d || tap.d === todayStr());
}

/** The latest valid tap for a lift (the anchor), or null. */
function liveAnchor(session, lift) {
  const taps = session.live?.[lift]?.taps || [];
  const last = taps[taps.length - 1];
  return tapIsValid(session, last) ? last : null;
}

/** True when there are taps but they're from another day / no longer match the flights. */
function hasStaleTaps(session, lift) {
  return (session.live?.[lift]?.taps || []).length > 0 && !liveAnchor(session, lift);
}

/** Slot number counted from the very first attempt of the lift. */
function slotIndex(session, f, r, p) {
  const counts = flightCounts(session);
  let g = 0;
  for (let k = 0; k < f; k++) g += counts[k] * 3;
  return g + r * counts[f] + p;
}

/** The slot after a given one (next lifter → next round → next flight), or null at the end. */
function nextSlot(session, slot) {
  const counts = flightCounts(session);
  let { f, r, p } = slot;
  p++;
  if (p >= counts[f]) { p = 0; r++; }
  if (r >= 3) { r = 0; f++; }
  return f >= counts.length ? null : { f, r, p };
}

/** Slowest and fastest believable pace, in minutes per attempt (0.4 min = 24 s). */
const PACE_LIMITS = { min: 0.4, max: 4 };

/**
 * Pace from up to the last 8 taps in ONE flight of one lift (minutes per attempt).
 * Needs taps spanning at least 3 attempts; ignores silly values (<24 s or >4 min).
 */
function paceFromFlight(session, lift, flight) {
  const recent = (session.live?.[lift]?.taps || []).filter(t => t.f === flight && tapIsValid(session, t)).slice(-8);
  if (recent.length < 2) return null;
  const first = recent[0], last = recent[recent.length - 1];
  const slots = slotIndex(session, last.f, last.r, last.p) - slotIndex(session, first.f, first.r, first.p);
  if (slots < 3) return null;
  const pace = (last.at - first.at) / slots;
  return pace >= PACE_LIMITS.min && pace <= PACE_LIMITS.max ? pace : null;
}

/**
 * The best measured pace for a lift, carried forward so it doesn't drop back to the plan:
 *   1. this lift, the flight being tracked now (or most recently)
 *   2. this lift, an earlier flight          (a new flight starts: keep the last flight's pace)
 *   3. an earlier lift in this session        (bench / deadlift start: use squat's / bench's pace)
 * → { pace, lift, flight } or null (then the planned pace is used).
 */
function measuredPaceInfo(session, lift) {
  if (session.useMeasured === false) return null;
  for (let li = LIFTS.indexOf(lift); li >= 0; li--) {
    const L = LIFTS[li];
    const taps = (session.live?.[L]?.taps || []).filter(t => tapIsValid(session, t));
    const flightsNewestFirst = [...new Set(taps.map(t => t.f).reverse())];
    for (const f of flightsNewestFirst) {
      const pace = paceFromFlight(session, L, f);
      if (pace) return { pace, lift: L, flight: f };
    }
  }
  return null;
}

function measuredPace(session, lift) {
  return measuredPaceInfo(session, lift)?.pace || null;
}

/** Record "this slot is starting now". Old/invalid taps are cleared first. */
function recordTap(session, lift, slot) {
  session.live[lift] ??= { taps: [] };
  if (!liveAnchor(session, lift)) session.live[lift].taps = [];
  session.live[lift].taps.push({ ...slot, at: nowMinutes(), d: todayStr() });
}

/* ---------- Warm-ups ---------- */

/** The weight warm-up percentages are based on (an opener or a typed weight). */
function warmupBase(lifter, lift) {
  const w = lifter.warmups[lift];
  if (w.base === 'custom') return toNumber(w.custom);
  const opener = attemptWeight(lifter, w.base, 0);
  if (!opener) return null;
  if (w.basis === 'high') return opener.hi;
  if (w.basis === 'mid') return (opener.lo + opener.hi) / 2;
  return opener.lo;
}

/** Weight of one warm-up set: a fixed weight / "bar" wins, else % of base, rounded. */
function warmupSetWeight(set, base) {
  const fixed = withoutTodo(set.fixed).trim().toLowerCase();
  if (fixed === 'bar') return barWeight();
  if (toNumber(fixed) != null) return toNumber(fixed);
  if (base != null && toNumber(set.pct) != null) return roundWarmup(base * toNumber(set.pct) / 100);
  return null;
}

/** Minutes to do one warm-up set: load, walk out, lift, re-rack (Meet setting, default 1). */
function setMinutes() {
  const m = toNumber(state.meet.setMinutes);
  return m == null ? 1 : Math.max(0, m);
}

/**
 * Warm-up sets with weights and clock times, counted backwards from the opener.
 * Each set takes setMinutes(); its "rest" is the rest AFTER it: from finishing it to
 * starting the next set (on the last set: from finishing it to the opener).
 *   opener ← rest(last) ← set time ← rest(prev) ← set time … ← first set starts
 * Times are when each set STARTS. Also returns `stretch` (start of the stretching
 * block, which ends when the first set starts) or null.
 */
function computeWarmups(lifter, lift, times = attemptTimes(lifter)) {
  const base = warmupBase(lifter, lift);
  const opener = times?.[lift]?.[0] ?? null;
  const pace = sessionSchedule(sessionOf(lifter))?.[lift]?.pace || plannedPace();

  const sets = lifter.warmups[lift].sets.map(set => {
    const weight = warmupSetWeight(set, base);
    return {
      weight, reps: set.reps, rest: Math.max(0, toNumber(set.rest) || 0),   // a negative rest can't move time backwards
      pctOfBase: base && weight != null ? weight / base * 100 : null,
      time: null, minutesBefore: null, attemptsBefore: null,
    };
  });

  if (opener != null) {
    const doSet = setMinutes();
    let t = opener;
    for (let i = sets.length - 1; i >= 0; i--) {
      t -= sets[i].rest + doSet;           // back past this set's rest, then the set itself
      sets[i].time = t;
      sets[i].minutesBefore = opener - t;
      sets[i].attemptsBefore = Math.round((opener - t) / pace);
    }
  }
  // Stretching / mobility block, ending when the first warm-up set starts.
  const minutes = toNumber(lifter.warmups[lift].stretchMin) || 0;
  const firstSet = sets.length ? sets[0].time : opener;
  const stretch = minutes > 0 && firstSet != null
    ? { minutes, time: firstSet - minutes, minutesBefore: opener - (firstSet - minutes), attemptsBefore: Math.round((opener - (firstSet - minutes)) / pace), notes: lifter.warmups[lift].stretchNotes }
    : null;
  return { base, sets, opener, stretch };
}
