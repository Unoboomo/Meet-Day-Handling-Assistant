'use strict';
/* =====================================================================
   results.js: totals, meet-day results and qualifying checks.
   ===================================================================== */

/** Marker used instead of a total when a lift was bombed (3 misses). */
const BOMBED = Object.freeze({ bombed: true });

/** Weight for attempt n: the weight actually taken if entered, else the plan. → {lo,hi} | null */
function attemptWeight(lifter, lift, n) {
  const taken = toNumber(lifter.results?.[lift]?.[n]?.w);
  if (taken != null) return { lo: taken, hi: taken, taken: true };
  return parseAttempt(lifter.attempts[lift][n]);
}

/** Planned totals if every opener / 2nd / 3rd is made → [ {lo,hi}|null ×3 ]. */
function plannedTotals(lifter) {
  return [0, 1, 2].map(n => {
    const lifts = LIFTS.map(L => parseAttempt(lifter.attempts[L][n]));
    if (lifts.some(r => !r)) return null;
    return { lo: lifts.reduce((a, r) => a + r.lo, 0), hi: lifts.reduce((a, r) => a + r.hi, 0) };
  });
}

/**
 * One lift on meet day: best made so far, and the best it can still end at
 * (assuming the remaining planned attempts are made).
 */
function liftProjection(lifter, lift) {
  let made = null;
  const pending = [];
  for (let n = 0; n < 3; n++) {
    const res = lifter.results[lift][n].res;
    const w = attemptWeight(lifter, lift, n);
    if (res === 'good' && w) made = Math.max(made ?? 0, w.lo);
    else if (!res && w) pending.push(w);
  }
  const lo = Math.max(made ?? -Infinity, ...pending.map(r => r.lo));
  const hi = Math.max(made ?? -Infinity, ...pending.map(r => r.hi));
  const results = lifter.results[lift].map(x => x.res);
  return {
    made,
    lo: Number.isFinite(lo) ? lo : null,
    hi: Number.isFinite(hi) ? hi : null,
    done: results.every(Boolean),
    bombed: made == null && results.every(r => r === 'miss'),
  };
}

/**
 * Whole-meet projection: { per:{squat,bench,dead}, any, total, banked }.
 * total is {lo,hi}, null (not enough planned) or BOMBED.
 */
function projection(lifter) {
  const per = Object.fromEntries(LIFTS.map(L => [L, liftProjection(lifter, L)]));
  const any = LIFTS.some(L => lifter.results[L].some(x => x.res));
  const banked = LIFTS.reduce((a, L) => a + (per[L].made || 0), 0);
  let total = null;
  if (LIFTS.some(L => per[L].bombed)) total = BOMBED;
  else if (LIFTS.every(L => per[L].lo != null)) {
    total = { lo: LIFTS.reduce((a, L) => a + per[L].lo, 0), hi: LIFTS.reduce((a, L) => a + per[L].hi, 0) };
  }
  return { per, any, total, banked };
}

/** Coloured badge comparing a total {lo,hi} with a qualifying total. */
function qualifyBadge(total, qualifying) {
  const q = toNumber(qualifying);
  if (q == null) return '<span class="badge b-none">—</span>';
  if (total === BOMBED) return '<span class="badge b-bad">no total (bombed a lift)</span>';
  if (!total) return '<span class="badge b-none">need all 3 lifts</span>';
  if (total.lo >= q) return `<span class="badge b-good">✓ +${formatWeight(total.lo - q)}</span>`;
  if (total.hi >= q) return `<span class="badge b-warn">only at high end (−${formatWeight(q - total.lo)} at low)</span>`;
  return `<span class="badge b-bad">short ${formatWeight(q - total.hi)}</span>`;
}

/** Deadlift needed to reach a qualifying total given squat + bench (never below 0). */
function deadliftNeeded(qualifying, squat, bench) {
  const q = toNumber(qualifying);
  if (q == null || squat == null || bench == null) return null;
  return Math.max(0, q - squat - bench);
}
