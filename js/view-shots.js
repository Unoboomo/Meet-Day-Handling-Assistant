'use strict';
/* =====================================================================
   view-shots.js: the Info tab. Screenshots of important information
   (meet schedule, flight sheets, weigh-in times, venue map, kit rules…).

   Images are kept on THIS device (device-store.js), so they open with no
   signal. They aren't part of the plan file or backups: add them on each
   device you'll use. Each one can have a caption and be tagged to a lifter.
   ===================================================================== */

/** Loaded screenshots: [{ id, blob, url, caption, about, name, size, addedAt }], newest first. */
let shots = [];
/** Id of the screenshot open full-screen, or null. Not saved. */
let openShotId = null;
/** Which screenshots to show: 'all', 'general' or a lifter id. Not saved. */
let shotsFilter = 'all';
let shotsMessage = '';

const shotStore = (mode, work) => deviceStore('shots', mode, work);

/** The record as stored (no blob URL, which only lives in this page). */
const shotRecord = ({ url, ...record }) => record;

/** Called once at start-up. */
async function loadShots() {
  try {
    const records = await shotStore('readonly', s => s.getAll());
    shots.forEach(s => URL.revokeObjectURL(s.url));
    shots = (records || []).map(r => ({ ...r, url: URL.createObjectURL(r.blob) }))
      .sort((a, b) => b.addedAt - a.addedAt);
  } catch (e) { shots = []; }
}

/** Add picked / pasted image files. */
async function addShots(files) {
  const images = [...(files || [])].filter(f => f && /^image\//.test(f.type));
  const skipped = (files?.length || 0) - images.length;
  if (!images.length) {
    shotsMessage = skipped ? "⚠ That isn't an image. Pick a screenshot or photo." : '';
    return render();
  }
  try {
    let n = 0;
    for (const file of images) {
      const record = {
        id: 'shot' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        blob: file, name: file.name || 'screenshot', size: file.size,
        caption: '', about: shotsFilter !== 'all' && shotsFilter !== 'general' ? shotsFilter : '',
        addedAt: Date.now() + n++,
      };
      await shotStore('readwrite', s => s.put(record, record.id));
      shots.unshift({ ...record, url: URL.createObjectURL(file) });
    }
    keepDeviceFiles();
    shotsMessage = `✓ Added ${images.length} screenshot${images.length === 1 ? '' : 's'}. Saved on this device, so ${images.length === 1 ? 'it opens' : 'they open'} without internet.`
      + (skipped ? ` (${skipped} file${skipped === 1 ? " wasn't an image" : "s weren't images"}.)` : '');
  } catch (e) {
    shotsMessage = '⚠ Could not save: ' + (e.message || 'storage is full or blocked') + '.';
  }
  render();
}

async function updateShot(id, changes) {
  const shot = shots.find(s => s.id === id);
  if (!shot) return;
  Object.assign(shot, changes);
  try { await shotStore('readwrite', s => s.put(shotRecord(shot), id)); }
  catch (e) { shotsMessage = '⚠ Could not save that change.'; render(); }
}

async function deleteShot(id) {
  const shot = shots.find(s => s.id === id);
  if (!shot) return;
  await shotStore('readwrite', s => s.delete(id));
  URL.revokeObjectURL(shot.url);
  shots = shots.filter(s => s.id !== id);
  if (openShotId === id) openShotId = null;
}

/** Lifter a screenshot is tagged to (null = general, or the lifter was deleted). */
const shotLifter = shot => state.lifters.find(l => l.id === shot.about) || null;

function visibleShots() {
  if (shotsFilter === 'all') return shots;
  if (shotsFilter === 'general') return shots.filter(s => !shotLifter(s));
  return shots.filter(s => s.about === shotsFilter);
}

/* ---------- The tab ---------- */

function viewShots() {
  if (shotsFilter !== 'all' && shotsFilter !== 'general' && !state.lifters.some(l => l.id === shotsFilter)) shotsFilter = 'all';
  const totalMB = shots.reduce((sum, s) => sum + (s.size || 0), 0) / 1048576;
  const picker = `<label class="btn pri inline">+ Add screenshots
      <input type="file" id="shotFile" accept="image/*" multiple hidden></label>`;
  const intro = `<div class="card"><div class="card-h"><h2>Important info</h2><div class="actions">${picker}</div></div>
    <p class="hint" style="margin:0">Screenshots of the meet schedule, flight sheets, weigh-in times, venue map, kit check, anything you'll need on the day.
      They're stored on this device and open with no signal. On a computer you can also paste a screenshot here (Ctrl/⌘+V).</p>
    ${shotsMessage ? `<p class="hint" id="shotsMsg" style="margin:8px 0 0">${esc(shotsMessage)}</p>` : ''}
  </div>`;
  if (!shots.length) {
    return intro + `<div class="card empty"><p>No screenshots yet.</p>
      <p class="hint">They're kept on this device only, not in your plan file or backups, so add them on each phone or computer you'll use.</p></div>`;
  }

  const counts = id => shots.filter(s => id === 'general' ? !shotLifter(s) : s.about === id).length;
  const chips = [['all', `All (${shots.length})`], ['general', `General (${counts('general')})`],
    ...state.lifters.filter(l => counts(l.id)).map(l => [l.id, `${esc(l.name)} (${counts(l.id)})`])];
  const filterBar = chips.length > 2 ? `<div class="shot-filter">${chips.map(([id, label]) =>
    `<button class="chip${shotsFilter === id ? ' on' : ''}" data-act="shotsFilter" data-f="${esc(id)}">${label}</button>`).join('')}</div>` : '';

  const list = visibleShots();
  return intro + filterBar + `<div class="shot-grid">${list.map(shotCard).join('') || '<p class="hint">Nothing here yet.</p>'}</div>
    <p class="hint">${shots.length} screenshot${shots.length === 1 ? '' : 's'} · ${totalMB.toFixed(1)} MB on this device. Not included in plan files or backups.</p>`;
}

function shotCard(shot) {
  const lifter = shotLifter(shot);
  const about = `<select data-shot-about="${shot.id}" aria-label="About">
    <option value="">General</option>
    ${state.lifters.map(l => `<option value="${l.id}"${lifter?.id === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`;
  return `<div class="shot" id="shot-${shot.id}">
    <button class="shot-thumb" data-act="openShot" data-id="${shot.id}" title="Open full screen">
      <img src="${shot.url}" alt="${esc(shot.caption || 'Screenshot')}" loading="lazy"></button>
    <input type="text" data-shot-caption="${shot.id}" value="${esc(shot.caption)}" placeholder="What is this? e.g. flight B order"
      inputmode="text" autocomplete="off" class="${hasTodo(shot.caption) ? 'todo' : ''}">
    <div class="shot-foot">${about}
      ${confirmButton(`shot:${shot.id}`, 'Delete', 'Delete this screenshot?', 'Yes, delete', 'deleteShot', { id: shot.id }, 'btn sm danger')}</div>
  </div>`;
}

/** Full-screen viewer (shown in #popup). Swipe-free: ‹ › buttons or arrow keys to move. */
function shotViewerHTML() {
  if (!openShotId) return '';
  const list = visibleShots();
  const i = list.findIndex(s => s.id === openShotId);
  if (i < 0) { openShotId = null; return ''; }
  const shot = list[i];
  const lifter = shotLifter(shot);
  const nav = (to, label, act) => to ? `<button class="shot-nav" data-act="${act}" title="${label}">${act === 'prevShot' ? '‹' : '›'}</button>` : '<span></span>';
  return `<div class="shot-viewer" role="dialog" aria-label="Screenshot">
    <div class="shot-bar">
      <div><b>${esc(shot.caption || 'Screenshot')}</b><span class="hint">${lifter ? esc(lifter.name) + ' · ' : ''}${i + 1} of ${list.length}</span></div>
      <div class="actions"><a class="btn sm" href="${shot.url}" target="_blank" rel="noopener">Open full size</a>
        <button class="x" data-act="closeShot" title="Close">×</button></div>
    </div>
    <div class="shot-stage" >
      ${nav(list[i - 1], 'Previous', 'prevShot')}
      <img src="${shot.url}" alt="${esc(shot.caption || 'Screenshot')}">
      ${nav(list[i + 1], 'Next', 'nextShot')}
    </div></div>`;
}

/** Move the open screenshot by -1 / +1 within the current filter. */
function stepShot(by) {
  const list = visibleShots();
  const i = list.findIndex(s => s.id === openShotId);
  if (list[i + by]) openShotId = list[i + by].id;
}
