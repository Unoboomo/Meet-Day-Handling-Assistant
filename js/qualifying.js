'use strict';
/* =====================================================================
   qualifying.js: USAPL national qualifying totals, read live from the
   Google Sheet that usapowerlifting.com embeds.

   The sheet is a human-formatted page, not a clean table, so the parser
   walks it row by row:
     • a title row sets the section (Nationals / Collegiate team roster /
       Collegiate independent / something we ignore). See sectionFromRow().
     • a header row like  "WOMEN'S RAW, -44kg, -48kg, …"  sets sex,
       equipment and which column is which weight class
     • the rows after it are data: "Open, 215, 282.5, …" or "kgs, 165, …"
   Parsed result (all kg):
     nationals.raw.F["Open"]["52"] = 335
     collegiate.team.raw.M.kg["82.5"] = 600
     collegiate.independent.raw.F.kg["60"] = 360
   If USAPL changes the layout so nothing can be read, the app says so
   and keeps the last good copy; manual overrides always work.
   ===================================================================== */

const QT_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRQ4hxqV6Rx-xqG0L212wPJYlvKpOMhcEV18O3oYh6ZszHOuLlVFLkHRCk-ekW4U7ekygKkiS3l_laK/pub?output=csv';
const QT_PAGE = 'https://www.usapowerlifting.com/national-qualifying-totals';
const QT_MAX_AGE_MS = 6 * 3600 * 1000;   // re-download at most every 6 hours
/** Bump when the parser changes: copies cached by an older parser are ignored and re-downloaded. */
const QT_PARSER = 2;

const WEIGHT_CLASSES = {
  F: ['44', '48', '52', '56', '60', '65', '70', '75', '82.5', '90', '100', '100+'],
  M: ['52', '56', '60', '67.5', '75', '82.5', '90', '100', '110', '125', '140', '140+'],
};
/** Used until the sheet has loaded. */
const DEFAULT_DIVISIONS = ['Open', 'Junior (20-23)', 'Teen 3 (18-19)', 'Teen 2 (16-17)', 'Teen 1 (14-15)',
  'Youth (8-13)', 'Master 1 (40-49)', 'Master 2 (50-59)', 'Master 3 (60-69)', "Master's (70+)"];

/** "Master’s  (70+)" and "Master's (70+)" compare equal. */
function normalizeDivision(text) {
  return String(text ?? '').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
}

/** "-82.5kg" → "82.5", "140kg+" → "140+", "83kg" → "83"; anything else is returned trimmed. */
function normalizeClass(text) {
  const s = String(text ?? '').trim();
  const m = s.match(/^-?\s*(\d+(?:\.\d+)?)\s*(?:kgs?)?\s*(\+)?\s*(?:kgs?)?$/i);
  return m ? String(+m[1]) + (m[2] ? '+' : '') : s;
}

/* ---------- Parsing the sheet ---------- */

const HEADER_RE = /^(WOMEN|MEN)(['’]?S)?\s+(RAW|EQUIPPED|CLASSIC)\b/i;

/** Header row → { sex, equip, columns: { cellIndex: weightClass } } or null. */
function readHeaderRow(cells) {
  const at = cells.findIndex(c => HEADER_RE.test(c));
  if (at < 0) return null;
  const m = cells[at].match(HEADER_RE);
  const columns = {};
  cells.forEach((c, i) => {
    if (i <= at || !c) return;
    const cls = normalizeClass(c);
    if (/^\d+(\.\d+)?\+?$/.test(cls)) columns[i] = cls;
  });
  return { sex: m[1].toUpperCase() === 'WOMEN' ? 'F' : 'M', equip: m[3].toUpperCase() === 'EQUIPPED' ? 'equipped' : 'raw', columns };
}

/**
 * Does this (non-data) row start a new section? Returns the new {section, sub} or null.
 * Section titles are recognised by how their FIRST cell starts, because explanatory notes
 * mention the same words in passing (e.g. "…must be done at a State, Regional, National…").
 *   "2027 USA Powerlifting Nationals", "RAW MASTERS/OPEN/…"         → nationals
 *   "COLLEGIATE NATIONALS …"                                         → collegiate (team roster by default)
 *   "*QTs for Athletes on Team Scoring Rosters …" / "*QTs Independent Athletes …" → which collegiate table
 *   "HIGH SCHOOL …", "2026 REGIONALS", "RAW BENCH …", "Military/Police/Fire Nationals", … → ignored
 */
function sectionFromRow(firstCell, where) {
  const t = firstCell.replace(/^[\s*]+/, '').replace(/^\d{4}\s+/, '').toUpperCase();
  if (/^COLLEGIATE/.test(t)) return { section: 'collegiate', sub: /INDEPENDENT/.test(t) ? 'independent' : 'team' };
  if (where.section === 'collegiate' && /^QTS?\b/.test(t)) {
    if (/INDEPENDENT/.test(t)) return { section: 'collegiate', sub: 'independent' };
    if (/ROSTER/.test(t)) return { section: 'collegiate', sub: 'team' };
  }
  if (/^(HIGH SCHOOL|JUNIOR HIGH|REGIONAL|((RAW|EQUIPPED|YOUTH)\s+)?BENCH|MILITARY|EMPOWER|ADAPTIVE|MX\b|SPECIAL OLYMPIC)/.test(t)) {
    return { section: 'other', sub: where.sub };
  }
  if (/^(USA POWERLIFTING\s+)?NATIONALS|^(RAW|EQUIPPED)\s+MASTERS\/OPEN/.test(t)) return { section: 'nationals', sub: where.sub };
  return null;
}

function parseQualifyingSheet(csvText) {
  const out = { nationals: {}, collegiate: { team: {}, independent: {} }, count: 0 };
  let where = { section: 'nationals', sub: 'team' };
  let header = null;

  // Store a value, but never overwrite one already read: the sheet lists Nationals and
  // Collegiate before High School / Regionals, so a misread later table can't clobber them.
  const put = (path, cls, value) => {
    let node = out;
    for (const key of path) node = (node[key] ??= {});
    if (node[cls] !== undefined) return false;
    node[cls] = value;
    return true;
  };

  for (const raw of parseCSV(csvText)) {
    const cells = raw.map(c => String(c).replace(/\s+/g, ' ').trim());
    if (!cells.some(Boolean)) continue;

    const newHeader = readHeaderRow(cells);
    if (newHeader) { header = newHeader; continue; }

    // Data row? (needs a header, a label left of the numbers, and numbers or a single note)
    const cols = header ? Object.keys(header.columns).map(Number) : [];
    const firstCol = cols.length ? Math.min(...cols) : -1;
    const label = firstCol > 0 ? normalizeDivision(cells.slice(0, firstCol).filter(Boolean).pop() || '') : '';
    const numbers = cols.filter(i => /^\d/.test(cells[i]) && toNumber(cells[i]) != null).length;
    const noteOnly = header && label && numbers === 0 && cells[firstCol] && cols.every(i => i === firstCol || !cells[i]);

    if (header && (numbers >= 3 || noteOnly)) {
      if (where.section === 'other' || !label) continue;
      let path;
      if (where.section === 'collegiate') {
        if (!/^kgs?$/i.test(label)) continue;     // only the plain "kgs" row (not lbs, not "kgs (Varsity)")
        path = ['collegiate', where.sub, header.equip, header.sex, 'kg'];
      } else {
        path = ['nationals', header.equip, header.sex, label];
      }
      if (noteOnly) {           // e.g. "A Raw Total of at least 75kg…" applies to every class
        cols.forEach(i => put(path, header.columns[i], cells[firstCol]));
        continue;
      }
      for (const i of cols) {
        if (!cells[i]) continue;
        const n = /^\d/.test(cells[i]) ? toNumber(cells[i]) : null;
        if (put(path, header.columns[i], n ?? cells[i]) && n != null) out.count++;
      }
      continue;
    }

    const firstCell = cells.find(Boolean);
    const next = sectionFromRow(firstCell, where);
    if (next) { where = next; header = null; }
  }
  return out;
}

/** Which tables were found, for the status line and sanity checks. */
function qualifyingCoverage(data) {
  const has = obj => !!obj && Object.keys(obj).length > 0;
  return {
    nationalsRaw: has(data?.nationals?.raw?.F) && has(data?.nationals?.raw?.M),
    team: has(data?.collegiate?.team?.raw?.F?.kg) && has(data?.collegiate?.team?.raw?.M?.kg),
    independent: has(data?.collegiate?.independent?.raw?.F?.kg) && has(data?.collegiate?.independent?.raw?.M?.kg),
  };
}

/* ---------- Downloading ---------- */

/** The cached sheet data, or null if none / it was read by an older (buggy) parser. */
function qualifyingData() {
  return state.qt?.parser === QT_PARSER ? state.qt.data || null : null;
}

let qtLoading = false;

/** Download the sheet (unless the cached copy is fresh, or force=true). Re-renders when done. */
async function refreshQualifying(force = false) {
  if (qtLoading) return;
  const fresh = qualifyingData() && Date.now() - state.qt.fetchedAt < QT_MAX_AGE_MS;
  if (!force && fresh) return;
  qtLoading = true;
  try {
    const res = await fetch(QT_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('USAPL sheet returned HTTP ' + res.status);
    const data = parseQualifyingSheet(await res.text());
    const found = qualifyingCoverage(data);
    if (!data.count || !found.nationalsRaw || !found.team || !found.independent) {
      const missing = [!found.nationalsRaw && 'Raw Nationals', !found.team && 'Collegiate team roster', !found.independent && 'Collegiate independent']
        .filter(Boolean).join(', ');
      throw new Error(`The sheet loaded, but its layout has changed and some totals could not be read (${missing || 'all'})`);
    }
    state.qt = { fetchedAt: Date.now(), parser: QT_PARSER, data, error: null };
  } catch (e) {
    const msg = (e.message || String(e)).replace('Failed to fetch', 'Could not reach the USAPL sheet (offline?)');
    // Keep the last good copy, unless it was read by an older parser (then drop it: wrong numbers are worse than none).
    const keep = qualifyingData() ? state.qt : {};
    state.qt = { ...keep, error: msg, triedAt: Date.now() };
  }
  qtLoading = false;
  savePlan();
  render();
}

/* ---------- Looking up a lifter's totals ---------- */

/** Divisions offered in the dropdown (from the sheet when loaded). */
function nationalsDivisions(sex, equip) {
  const fromSheet = qualifyingData()?.nationals?.[equip || 'raw']?.[sex];
  return fromSheet ? Object.keys(fromSheet) : DEFAULT_DIVISIONS;
}

/** Raw sheet values (kg) for a lifter: { nat, col }, each a number, a note string or null. */
function sheetQualifying(lifter) {
  const d = qualifyingData();
  if (!d || !lifter.sex || !lifter.cls) return { nat: null, col: null };
  const eq = lifter.equip || 'raw';
  return {
    nat: d.nationals?.[eq]?.[lifter.sex]?.[normalizeDivision(lifter.division)]?.[lifter.cls] ?? null,
    col: d.collegiate?.[lifter.roster ? 'team' : 'independent']?.[eq]?.[lifter.sex]?.kg?.[lifter.cls] ?? null,
  };
}

/**
 * The qualifying total actually used, in the meet's unit.
 * which: 'col' (Collegiate Nats) or 'nat' (Raw/Equipped Nationals).
 * → { value, source: 'manual'|'sheet'|'note'|'none', note? }
 */
function effectiveQualifying(lifter, which) {
  const manual = toNumber(which === 'col' ? lifter.quals.collegiate : lifter.quals.rawNats);
  if (manual != null) return { value: manual, source: 'manual' };
  const fromSheet = sheetQualifying(lifter)[which];
  if (typeof fromSheet === 'number') return { value: kgToMeetUnit(fromSheet), source: 'sheet' };
  if (fromSheet) return { value: null, source: 'note', note: fromSheet };
  return { value: null, source: 'none' };
}

function nationalsLabel(lifter) {
  return lifter.equip === 'equipped' ? 'Nationals (equipped)' : 'Raw Nats';
}

/** One-line explanation of where a qualifying total came from (HTML-safe). */
function qualifyingSourceText(lifter, which) {
  const q = effectiveQualifying(lifter, which);
  if (q.source === 'manual') return 'your override';
  if (q.source === 'sheet') return 'USAPL sheet · ' + (which === 'col' ? (lifter.roster ? 'team roster' : 'independent') : esc(lifter.division));
  if (q.source === 'note') return 'sheet says: ' + esc(q.note);
  if (!lifter.sex || !lifter.cls) return 'set sex &amp; weight class';
  if (!qualifyingData()) return 'sheet not loaded yet';
  return 'not on sheet for this lifter';
}
