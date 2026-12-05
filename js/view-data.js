'use strict';
/* =====================================================================
   view-data.js: the Save / Load tab: offline mode, backups, export /
   import, pasting lifters, and starting over.
   ===================================================================== */

/** Service-worker status, set by main.js: null | 'installing' | 'ready' | 'failed: …' */
let offlineStatus = null;

function viewData() {
  return offlineModeCard() + backupFilesCard() + moveBetweenDevicesCard() + pasteLiftersCard() + backupsCard() + startOverCard();
}

function offlineModeCard() {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const hosted = /^https?:$/.test(location.protocol);
  let badge;
  if (offlineStatus === 'ready') badge = '<span class="badge b-good">Offline ready</span> This site will open on this device even with no signal.';
  else if (offlineStatus?.startsWith('failed')) badge = `<span class="badge b-bad">Offline mode unavailable</span> <span class="hint">${esc(offlineStatus)}</span>`;
  else if (hosted) badge = '<span class="badge b-warn">Setting up offline mode…</span>';
  else badge = '<span class="badge b-none">Offline mode works on the hosted site (GitHub Pages), not when opening a file directly.</span>';

  return `<div class="card"><h2>Use it with no internet</h2>
    <p style="margin:0 0 8px">${badge}${installed ? ' <span class="badge b-good">Installed app</span>' : ''}</p>
    <ul class="hint" style="margin:0;padding-left:18px">
      <li><b>iPhone:</b> open the site in Safari → Share → <b>Add to Home Screen</b>. <b>Android:</b> Chrome menu → <b>Install app</b> / Add to Home screen.</li>
      <li><b>Important on iPhone:</b> the home-screen app keeps its <i>own</i> saved data, separate from Safari. Either plan inside the installed app, or Export here and Import there.</li>
      <li>Open it once with signal before the meet (and again after you push updates) so the latest version is stored on the phone.</li>
    </ul></div>`;
}

function backupFilesCard() {
  return `<div class="card"><h2>Offline backups (in case the site is down)</h2>
    <p class="hint">Make these the night before, and again after any last-minute attempt changes.</p>
    <div class="row" style="margin-bottom:6px">
      ${button('Pre-meet plan (PDF)', 'printPreMeetPlan', {}, 'btn pri')}
      ${button('Full plan with times (PDF)', 'printPlan', {}, 'btn pri')}
      ${button('Download offline copy (.html)', 'downloadOfflineCopy', {}, 'btn pri')}
      ${button('Run sheet (.csv)', 'downloadRunSheet')}</div>
    <ul class="hint" style="margin:0;padding-left:18px">
      <li><b>Pre-meet plan</b>: for before weigh-ins. One page per lifter with attempts, totals and warm-ups (weights, plates, rest between sets, stretching), but no clock times, lifting order or rack heights.</li>
      <li><b>Full plan with times</b>: everything, for after weigh-ins: warm-up and attempt times, lifting order, rack heights, then the run sheet.</li>
      <li>For either PDF, choose "Save as PDF" in the print dialog.</li>
      <li><b>Offline copy</b>: one file with the whole app and your current plan inside. Opens in any browser with no internet and stays editable.</li>
      <li><b>Run sheet CSV</b>: every warm-up and attempt in time order, for Excel, Google Sheets or Numbers.</li>
    </ul></div>`;
}

function moveBetweenDevicesCard() {
  return `<div class="card"><h2>Backup &amp; move between devices</h2>
    <p class="hint">Everything saves automatically in this browser. Export a file to back it up or move it to another device, then import it there.</p>
    <div class="row">
      ${button('Export plan (.json)', 'exportPlan', {}, 'btn pri')}
      <label class="btn inline">Import plan (.json)<input type="file" accept=".json,application/json" id="importFile" hidden></label>
      ${button('Load data.json from this site', 'loadSiteData')}</div>
    <p class="hint" style="margin:0">On GitHub Pages: commit an exported file as <code>data.json</code> next to <code>index.html</code> and it loads automatically on any device that has no saved plan yet. <b>That file is public</b> if the repo or site is public.</p></div>`;
}

function pasteLiftersCard() {
  const example = `${LIFTER_CSV_COLUMNS.join(',')}\nAlex,M,82.5,Open,raw,yes,Session 1,A,4,6,5,12,6,3,210,222.5,230-235,135,142.5,147.5-150,250,265,272.5-280,,`;
  return `<div class="card"><h2>Paste lifters (CSV or straight from a spreadsheet)</h2>
    <p class="hint">Copy rows from Google Sheets or Excel, including a header row, and paste below. Lifters are matched by name and updated; new names are added. Blank cells are left alone; ranges like <code>200-205</code> work. Only <code>name</code> is required. Columns:</p>
    <p><code style="font-size:12px;word-break:break-all">${LIFTER_CSV_COLUMNS.join(', ')}</code></p>
    <p class="hint">sex = M/F · class = e.g. 82.5 or 140+ · division = Open, Junior, Teen 3, Master 1… · team_roster = yes/no · squat_rack / bench_rack / bench_safety = rack heights as you'd write them · leave the two total columns blank to use the USAPL sheet.</p>
    <textarea id="csvIn" data-own placeholder="${esc(example)}"></textarea>
    <div class="row" style="margin-top:10px;margin-bottom:0">
      ${button('Import rows', 'importPastedLifters', {}, 'btn pri')}${button('Download current lifters as CSV', 'downloadLiftersCSV')}
      <span id="csvMsg" class="hint"></span></div></div>`;
}

function backupsCard() {
  const backups = listBackups();
  const row = b => `<tr><td>${b.manual ? '<b>' + esc(b.label.slice(MANUAL_BACKUP.length)) + '</b>' : esc(b.label)}</td>
      <td class="hint">${b.lifters} lifter${b.lifters === 1 ? '' : 's'}${b.savedAt ? ' · plan last edited ' + new Date(b.savedAt).toLocaleString() : ''}</td>
      <td class="backup-actions">${button('Restore', 'restoreBackup', { k: b.key }, 'btn sm')}${button('Download', 'downloadBackup', { k: b.key }, 'btn sm')}
        ${confirmButton('del:' + b.key, 'Delete', 'Delete this backup? This can\'t be undone.', 'Yes, delete', 'deleteBackup', { k: b.key }, 'btn sm danger')}</td></tr>`;
  const manual = backups.filter(b => b.manual), auto = backups.filter(b => !b.manual);
  return `<div class="card"><h2>Backups on this device</h2>
    <div class="row save-backup">
      <label style="flex:1;min-width:200px">Name (optional)
        <input type="text" id="backupName" data-own placeholder="e.g. after weigh-ins" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      ${button('Save backup now', 'saveBackupNow', {}, 'btn pri')}
      <span id="backupMsg" class="hint">${esc(backupMessage)}</span>
    </div>
    <h3 style="margin:4px 0 6px">Your saved backups</h3>
    ${manual.length ? `<div class="tw"><table class="sched"><tbody>${manual.map(row).join('')}</tbody></table></div>` : '<p class="hint">None yet. Saved backups stay until you delete them.</p>'}
    <h3 style="margin:14px 0 6px">Automatic backups</h3>
    <p class="hint" style="margin-top:0">One per day (last 7 days), plus one before every import, upgrade, example load or erase.</p>
    ${auto.length ? `<div class="tw"><table class="sched"><tbody>${auto.map(row).join('')}</tbody></table></div>` : '<p class="hint">None yet.</p>'}
    <p class="hint" style="margin-bottom:0">Backups live in this browser only, so export a file too. App version ${APP_VERSION} · data format v${SCHEMA}${state.version > SCHEMA ? ` (this plan: v${esc(state.version)})` : ''}</p></div>`;
}

/** Message under "Save backup now" (e.g. "Saved."), shown until you leave the tab. */
let backupMessage = '';

function startOverCard() {
  return `<div class="card"><h2>Start over</h2><div class="row" style="margin:0">
    ${button('Load example data', 'loadExample')}${button('Erase everything', 'eraseEverything', {}, 'btn danger')}</div></div>`;
}

/** Two made-up lifters for trying the app. */
function examplePlan() {
  const plan = defaultState();
  plan.meet.name = 'Example Meet';
  plan.meet.date = todayStr();
  const session = plan.sessions[0];
  session.flights = [{ name: 'A', count: '12' }, { name: 'B', count: '11' }];
  const make = (name, sex, cls, division, roster, flight, pos, attempts) => ({
    ...newLifter(session), name, sex, cls, division, roster, flight,
    pos: { squat: pos[0], bench: pos[1], dead: pos[2] },
    attempts: { squat: attempts[0], bench: attempts[1], dead: attempts[2] },
  });
  plan.lifters = [
    make('Example Lifter 1', 'M', '82.5', 'Open', true, 'A', ['5', '7', '6'],
      [['210', '222.5', '230-235'], ['135', '142.5', '147.5-150'], ['250', '265', '272.5-280']]),
    make('Example Lifter 2', 'F', '60', 'Junior (20-23)', false, 'B', ['3', '2', '4'],
      [['120', '127.5', '132.5'], ['65', '70', '72.5-75'], ['150', '160', '165-170']]),
  ];
  plan.ui.sel = plan.lifters[0].id;
  return plan;
}
