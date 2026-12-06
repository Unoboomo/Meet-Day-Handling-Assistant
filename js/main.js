'use strict';
/* =====================================================================
   main.js: start-up. Loaded last.
   1. load the plan (browser storage → offline-copy plan → data.json → empty)
   2. render, then refresh USAPL totals in the background
   3. register offline support (service worker) when hosted
   4. timers for the meet-day clock, and sync between open tabs
   ===================================================================== */

async function loadStartingPlan() {
  let raw = readStoredPlan();

  // Inside a downloaded offline copy: use its plan unless this browser has newer edits.
  const embedded = window.EMBEDDED_PLAN || window.EMBEDDED;   // EMBEDDED: name used by older copies
  if (embedded && (!raw || (embedded.savedAt || 0) > (raw.savedAt || 0))) raw = embedded;

  // First visit on this device: a data.json published next to the site, if any.
  if (!raw) {
    try {
      const res = await fetch('data.json', { cache: 'no-store' });
      if (res.ok) raw = await res.json();
    } catch (e) { /* none */ }
  }

  const { plan, note } = raw ? preparePlan(raw) : { plan: null, note: '' };
  if (note && /newer/.test(note)) pageNotice = `This plan was ${note}.`;
  return plan || normalizePlan(defaultState());
}

function registerOfflineSupport() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const refreshIfOnDataTab = () => { if (state.ui.tab === 'data') render(); };
  navigator.serviceWorker.register('sw.js')
    .then(reg => {
      offlineStatus = reg.active ? 'ready' : 'installing';
      navigator.serviceWorker.ready.then(() => { offlineStatus = 'ready'; refreshIfOnDataTab(); });
    })
    .catch(e => { offlineStatus = 'failed: ' + e.message; refreshIfOnDataTab(); });
}

function startTimers() {
  // Every second: countdowns and clocks only (cheap; doesn't rebuild the page).
  setInterval(() => {
    tickCountdowns();
    if (state.ui.tab !== 'timeline' || !isMeetDay()) return;
    const bar = document.getElementById('nowbar');
    if (bar) bar.innerHTML = nowBarHTML();
  }, 1000);
  // Now tab every 10 s (who's doing what changes as time passes), but never while typing.
  setInterval(() => {
    if (state.ui.tab === 'now' && !isEditing()) render();
  }, 10000);
  // Whole timeline every 30 s (greys out past events), but never while typing.
  setInterval(() => {
    if (state.ui.tab === 'timeline' && isMeetDay() && !isEditing()) render();
  }, 30000);
}

/** If the plan is edited in another tab, show those changes here instead of overwriting them later. */
function syncBetweenTabs() {
  window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try { state = normalizePlan(JSON.parse(e.newValue)); render(); } catch (err) { /* ignore */ }
  });
}

async function start() {
  attachEventHandlers();
  state = await loadStartingPlan();
  await loadRulebookInfo();       // is a rulebook PDF stored on this device?
  await loadShots();              // screenshots on the Info tab (also stored on this device)
  savePlan();          // writes back any upgrade / filled-in defaults
  saveBackup();        // today's automatic backup (once per day)
  render();
  refreshQualifying(false);
  registerOfflineSupport();
  startTimers();
  syncBetweenTabs();
}

start();
