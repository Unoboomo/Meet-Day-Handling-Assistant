'use strict';
/* =====================================================================
   csv.js: reading CSV, pasting lifters from a spreadsheet, and the
   lifter / run-sheet CSV exports.
   ===================================================================== */

/** Proper CSV parser: quoted cells, "" escapes, commas and line breaks inside quotes. */
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Columns for pasting / exporting lifters. Only "name" is required when pasting. */
const LIFTER_CSV_COLUMNS = ['name', 'sex', 'class', 'division', 'equipment', 'team_roster', 'session', 'flight',
  'squat_pos', 'bench_pos', 'dead_pos', 'squat_rack', 'bench_rack', 'bench_safety', 'squat1', 'squat2', 'squat3', 'bench1', 'bench2', 'bench3',
  'dead1', 'dead2', 'dead3', 'collegiate_total', 'raw_nats_total'];

/** Rows from pasted text: tab-separated (copied from Sheets/Excel) or CSV. */
function readPastedRows(text) {
  text = String(text || '').replace(/^﻿/, '');
  const isTabs = (text.split(/\r?\n/)[0] || '').includes('\t');
  const rows = isTabs ? text.split(/\r?\n/).map(line => line.split('\t')) : parseCSV(text);
  return rows.filter(r => r.some(c => String(c).trim()));
}

/** "Squat 1" / "deadlift_1" / "Team Roster" → "squat1" / "dead_1" / "team_roster". */
function normalizeHeader(h) {
  return String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^deadlift/, 'dead');
}

/**
 * Add or update lifters from pasted rows. Lifters are matched by name;
 * blank cells leave existing values alone. Returns the number of rows used.
 */
function importLiftersCSV(text) {
  const rows = readPastedRows(text);
  if (rows.length < 2) return 0;
  const head = rows[0].map(normalizeHeader);
  if (!head.includes('name')) return 0;

  let count = 0;
  for (const cells of rows.slice(1)) {
    const row = Object.fromEntries(head.map((h, i) => [h, String(cells[i] ?? '').trim()]));
    if (!row.name) continue;
    let lifter = state.lifters.find(l => l.name.trim().toLowerCase() === row.name.toLowerCase());
    if (!lifter) {
      lifter = newLifter();
      lifter.name = row.name;
      state.lifters.push(lifter);
    }
    applyCsvRow(lifter, row);
    count++;
  }
  if (!state.ui.sel) state.ui.sel = state.lifters[0]?.id;
  return count;
}

/** Copy the non-blank cells of one pasted row onto a lifter. */
function applyCsvRow(lifter, row) {
  const set = (value, apply) => { if (value != null && value !== '') apply(value); };

  set(row.class ?? row.weight_class, v => { lifter.cls = normalizeClass(v); });
  set(row.sex ?? row.gender, v => {
    const c = v.trim().toUpperCase()[0];
    if (c === 'F' || c === 'W') lifter.sex = 'F';
    else if (c === 'M') lifter.sex = 'M';
  });
  set(row.equipment, v => { lifter.equip = /^e/i.test(v) ? 'equipped' : 'raw'; });
  set(row.division, v => { lifter.division = matchDivision(v, lifter); });
  set(row.team_roster ?? row.roster, v => { lifter.roster = /^(y|t|1|x)/i.test(v); });
  set(row.session, v => {
    const s = state.sessions.find(x => x.name.toLowerCase() === v.toLowerCase());
    if (s) lifter.sessionId = s.id;
  });
  set(row.flight, v => { lifter.flight = v.toUpperCase(); });
  for (const L of LIFTS) {
    set(row[L + '_pos'], v => { lifter.pos[L] = v; });
    if (L !== 'dead') set(row[L + '_rack'], v => { lifter.rack[L] = v; });
    [1, 2, 3].forEach(k => set(row[L + k] ?? row[L + '_' + k], v => { lifter.attempts[L][k - 1] = v; }));
  }
  set(row.bench_safety ?? row.bench_safeties, v => { lifter.rack.benchSafety = v; });
  set(row.collegiate_total ?? row.collegiate, v => { lifter.quals.collegiate = v; });
  set(row.raw_nats_total ?? row.raw_nats, v => { lifter.quals.rawNats = v; });
}

/** "junior" → "Junior (20-23)" if the sheet/default list has a match, else the text as typed. */
function matchDivision(text, lifter) {
  const want = normalizeDivision(text).toLowerCase();
  const match = nationalsDivisions(lifter.sex || 'M', lifter.equip).find(d => {
    const have = normalizeDivision(d).toLowerCase();
    return have === want || have.startsWith(want + ' ');
  });
  return match || text;
}

/** All lifters as CSV (same columns as the paste format, so it doubles as a template). */
function liftersCSV() {
  const rows = state.lifters.map(l => [
    l.name, l.sex, l.cls, l.division, l.equip, l.roster ? 'yes' : 'no', sessionOf(l).name, l.flight,
    l.pos.squat, l.pos.bench, l.pos.dead, l.rack.squat, l.rack.bench, l.rack.benchSafety,
    ...l.attempts.squat, ...l.attempts.bench, ...l.attempts.dead,
    l.quals.collegiate, l.quals.rawNats,
  ]);
  return toCSV([LIFTER_CSV_COLUMNS, ...rows]);
}

/** Every warm-up and attempt in time order, for Excel / Sheets. */
function runSheetCSV() {
  const header = ['Time', 'Lifter', 'Lift', 'Event', `Weight (${meetUnit()})`, otherUnit(), 'Reps', 'Plates/side', 'Attempts before opener', 'Rack / notes'];
  const rows = allEvents('all').map(e => e.kind === 'stretch'
    ? [formatTime(e.t), e.name, LIFT_NAME[e.L], `Stretching / mobility (${formatWeight(e.minutes)} min)`, '', '', '', '', e.attemptsBefore, e.notes]
    : e.kind === 'att'
    ? [formatTime(e.t), e.name, LIFT_NAME[e.L], `${ORDINAL[e.n]} attempt`, formatRange(e.r), e.r ? otherUnitRangeText(e.r) : '', '1', e.r ? platesPerSide(e.r.lo, true) : '', '', e.rack]
    : [formatTime(e.t), e.name, LIFT_NAME[e.L], `Warm-up ${e.i + 1}`, formatWeight(e.w), otherUnitText(e.w), e.reps, platesPerSide(e.w), e.attemptsBefore, '']);
  return toCSV([header, ...rows]);
}
