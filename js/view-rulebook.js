'use strict';
/* =====================================================================
   view-rulebook.js: the Rulebook tab.

   The official USAPL rulebook PDF is kept ON THIS DEVICE (IndexedDB), not
   in the website's files: publishing it on your site would redistribute
   USAPL's document, and a bundled copy would go stale when they update it.
   Load it once per device; after that it opens with no internet.

   "Download from USAPL" tries to fetch it directly. If USAPL's server
   doesn't allow that (other sites usually can't read its files), you
   download it yourself and pick the file instead.
   ===================================================================== */

const RULEBOOK_URL = 'https://www.usapowerlifting.com/assets/general/PDFs/USAPL-Rulebook-v2026.2.pdf';
const RULEBOOK_PAGE = 'https://www.usapowerlifting.com/technical/';
const RULEBOOK_DB = 'meetDayHandler';
const RULEBOOK_STORE = 'files';

/** What's stored: { name, size, savedAt, version } (no PDF bytes), or null. Loaded at start-up. */
let rulebookInfo = null;
/** A link to the stored PDF for viewing (created on demand). */
let rulebookURL = null;
/** Status line under the buttons ("Downloading…", errors). Not saved. */
let rulebookMessage = '';
let rulebookBusy = false;

/* ---------- Device storage (IndexedDB) ---------- */

function openRulebookDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(RULEBOOK_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(RULEBOOK_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function rulebookStore(mode, work) {
  const db = await openRulebookDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(RULEBOOK_STORE, mode);
      const req = work(tx.objectStore(RULEBOOK_STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage was refused'));
    });
  } finally { db.close(); }
}

const getStoredRulebook = () => rulebookStore('readonly', s => s.get('rulebook'));

/** "USAPL-Rulebook-v2026.2.pdf" → "2026.2" (or '' if the name doesn't say). */
function rulebookVersion(name) {
  return String(name || '').match(/v?(\d{4}\.\d+)/i)?.[1] || '';
}

async function saveRulebook(blob, name) {
  const record = { blob, name, size: blob.size, savedAt: Date.now(), version: rulebookVersion(name) };
  await rulebookStore('readwrite', s => s.put(record, 'rulebook'));
  // Ask the browser not to clear this storage when space runs low (best-effort).
  try { await navigator.storage?.persist?.(); } catch (e) { /* not supported */ }
  setRulebookInfo(record);
}

async function removeRulebook() {
  await rulebookStore('readwrite', s => s.delete('rulebook'));
  setRulebookInfo(null);
}

function setRulebookInfo(record) {
  if (rulebookURL) URL.revokeObjectURL(rulebookURL);
  rulebookURL = record?.blob ? URL.createObjectURL(record.blob) : null;
  rulebookInfo = record ? { name: record.name, size: record.size, savedAt: record.savedAt, version: record.version } : null;
}

/** Called once at start-up. */
async function loadRulebookInfo() {
  try { setRulebookInfo(await getStoredRulebook()); } catch (e) { rulebookInfo = null; }
}

/** True if the bytes look like a PDF ("%PDF" at the start). */
async function looksLikePDF(blob) {
  const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...head).startsWith('%PDF');
}

/* ---------- Getting the PDF ---------- */

async function rulebookFromFile(file) {
  if (!file) return;
  rulebookBusy = true; rulebookMessage = 'Saving…'; render();
  try {
    if (!(await looksLikePDF(file))) throw new Error("That file isn't a PDF");
    await saveRulebook(file, file.name || 'rulebook.pdf');
    rulebookMessage = '✓ Saved on this device. It now opens without internet.';
  } catch (e) {
    rulebookMessage = '⚠ ' + (e.message || 'Could not save the file') + '.';
  }
  rulebookBusy = false; render();
}

async function rulebookFromUSAPL() {
  rulebookBusy = true; rulebookMessage = 'Downloading from USAPL…'; render();
  try {
    const res = await fetch(RULEBOOK_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    if (!(await looksLikePDF(blob))) throw new Error('not a PDF');
    await saveRulebook(blob, RULEBOOK_URL.split('/').pop());
    rulebookMessage = '✓ Downloaded and saved on this device. It now opens without internet.';
  } catch (e) {
    rulebookMessage = "⚠ USAPL's site didn't allow a direct download (or you're offline). Use step 1 and 2 below instead: download the PDF, then pick it.";
  }
  rulebookBusy = false; render();
}

/* ---------- The tab ---------- */

function viewRulebook() {
  const info = rulebookInfo;
  const msg = rulebookMessage ? `<p class="hint" id="rulebookMsg" style="margin:8px 0 0">${esc(rulebookMessage)}</p>` : '';
  const filePicker = (label, cls) => `<label class="${cls} inline">${label}
      <input type="file" id="rulebookFile" accept="application/pdf,.pdf" hidden></label>`;

  if (!info) {
    return `<div class="card"><h2>USAPL Rulebook</h2>
      <p>Keep the official rulebook on this device so it opens at the meet with no signal.</p>
      <div class="row">${button(rulebookBusy ? 'Working…' : 'Download from USAPL', 'rulebookDownload', {}, 'btn pri')}</div>
      <p class="hint" style="margin-top:0">If that doesn't work (USAPL's site often blocks other sites from downloading its files):</p>
      <ol class="rulebook-steps">
        <li><a href="${RULEBOOK_URL}" target="_blank" rel="noopener">Download the current rulebook (v2026.2)</a> from USAPL, or find the latest on their <a href="${RULEBOOK_PAGE}" target="_blank" rel="noopener">Technical Committee page</a>.</li>
        <li>${filePicker('Pick the downloaded PDF', 'btn')}</li>
      </ol>
      ${msg}
      <p class="hint" style="margin-bottom:0">It's stored only on this device, not on your website, so do this once on each phone or computer you'll use.
        On iPhone, the home-screen app has its own storage: load it from inside the app.</p></div>`;
  }

  const details = [
    info.version ? `<b>Version ${esc(info.version)}</b>` : `<b>${esc(info.name)}</b>`,
    `${(info.size / 1048576).toFixed(1)} MB`,
    'saved ' + new Date(info.savedAt).toLocaleDateString(),
  ].join(' · ');
  return `<div class="card"><div class="card-h"><h2>USAPL Rulebook</h2>
      <div class="actions">
        <a class="btn pri" href="${rulebookURL}" target="_blank" rel="noopener" id="rulebookOpen">Open rulebook</a>
        ${filePicker('Replace…', 'btn sm')}
        ${confirmButton('rulebook:remove', 'Remove', 'Remove the rulebook from this device?', 'Yes, remove', 'rulebookRemove', {}, 'btn sm danger')}
      </div></div>
    <p style="margin:0">${details} · <span class="badge b-good">Works offline</span></p>
    <p class="hint" style="margin-bottom:0">USAPL updates the rulebook from time to time: check their <a href="${RULEBOOK_PAGE}" target="_blank" rel="noopener">Technical Committee page</a> for a newer version, then use Replace.
      On a phone, "Open rulebook" uses your phone's PDF viewer, where you can search and zoom.</p>
    ${msg}
  </div>
  <div class="card rulebook-viewer noprint"><iframe id="rulebookFrame" src="${rulebookURL}" title="USAPL Rulebook"></iframe></div>`;
}
