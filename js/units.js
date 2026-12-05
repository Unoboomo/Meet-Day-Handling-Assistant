'use strict';
/* =====================================================================
   units.js: kg/lb handling, rounding and plate maths.
   All weights in the plan are in the meet's unit (state.meet.unit).
   The "other" unit is only ever shown as a small grey note.
   ===================================================================== */

const PLATES = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25, 0.5],
  lb: [45, 35, 25, 10, 5, 2.5],
};

function meetUnit()  { return state.meet.unit === 'lb' ? 'lb' : 'kg'; }
function otherUnit() { return meetUnit() === 'kg' ? 'lb' : 'kg'; }

/** Convert a weight from the meet's unit into the other unit. */
function toOtherUnit(w) {
  return meetUnit() === 'kg' ? w * LB_PER_KG : w / LB_PER_KG;
}

/** Qualifying totals on the USAPL sheet are kg; show them in the meet's unit. */
function kgToMeetUnit(kg) {
  return meetUnit() === 'kg' ? kg : Math.round(kg * LB_PER_KG * 2) / 2;
}

/** Number only, in the other unit: lb to the nearest pound, kg to 0.1. */
function otherUnitNumber(w) {
  const v = toOtherUnit(w);
  return meetUnit() === 'kg' ? String(Math.round(v)) : formatWeight(Math.round(v * 10) / 10);
}

/** 210 (kg meet) → "463 lb". Empty string if there's no weight. */
function otherUnitText(w) {
  if (w == null || !Number.isFinite(w)) return '';
  return `${otherUnitNumber(w)} ${otherUnit()}`;
}

/** Range version: {lo:230, hi:235} → "507–518 lb". */
function otherUnitRangeText(r) {
  if (!r) return '';
  if (r.lo === r.hi) return otherUnitText(r.lo);
  return `${otherUnitNumber(r.lo)}–${otherUnitNumber(r.hi)} ${otherUnit()}`;
}

/** The small grey "(463 lb)" note as HTML. */
function otherUnitHTML(w) {
  const t = otherUnitText(w);
  return t ? `<span class="alt">${t}</span>` : '';
}
function otherUnitRangeHTML(r) {
  const t = otherUnitRangeText(r);
  return t ? `<span class="alt">${t}</span>` : '';
}

/** Bar weight from settings (defaults: 20 kg / 45 lb). */
function barWeight() {
  return toNumber(state.meet.bar) ?? (meetUnit() === 'kg' ? 20 : 45);
}

/** Round a warm-up weight to the loading increment, never below the empty bar. */
function roundWarmup(w) {
  const step = toNumber(state.meet.roundTo) || (meetUnit() === 'kg' ? 2.5 : 5);
  return Math.max(barWeight(), Math.round(w / step) * step);
}

/** One competition collar: 2.5 kg (≈5.5 lb). There's one on each side. */
function collarWeight() {
  return meetUnit() === 'kg' ? 2.5 : 5.5;
}

/** Are collars used on the warm-up bar? (Meet setting; the platform always uses them.) */
function warmupCollars() {
  return state.meet.collars === true;
}

/**
 * Plates for ONE side of the bar, biggest first.
 *   collars: true → 2.5 kg collars count toward the weight (each side: plates + collar).
 *            Defaults to the warm-up setting; attempts pass true (USAPL platforms always use collars).
 * 60 kg → "20" (no collars) or "17.5 + collar"… anything that can't be made exactly gets the leftover
 * in brackets. A weight too light to take collars (e.g. 22.5 kg) is shown without them.
 */
function platesPerSide(w, collars = warmupCollars()) {
  if (w == null) return '';
  const bar = barWeight();
  if (w <= bar + 1e-6) return 'bar';
  const collar = collars ? collarWeight() : 0;
  if (collars && w < bar + 2 * collar - 1e-6) return platesPerSide(w, false) + ', no collars';
  let side = (w - bar) / 2 - collar;
  const used = [];
  for (const plate of PLATES[meetUnit()]) {
    while (side >= plate - 1e-6) { used.push(plate); side -= plate; }
  }
  const leftover = side > 0.01 ? ` (+${formatWeight(side)})` : '';
  if (!collars) return used.join(' + ') + leftover;
  return (used.length ? used.join(' + ') + ' + collar' : 'collars only') + leftover;
}
