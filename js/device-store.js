'use strict';
/* =====================================================================
   device-store.js: big files kept on THIS device (IndexedDB).

   Plans live in localStorage, which only holds a few MB. PDFs and photos
   go here instead. These files stay on the device: they aren't part of
   the plan file, backups or the offline copy.

   Stores:  files : the rulebook PDF (key 'rulebook')
            shots : screenshots on the Info tab (key = screenshot id)
   ===================================================================== */

const DEVICE_DB = 'meetDayHandler';
const DEVICE_DB_VERSION = 2;          // 1: files · 2: + shots

function openDeviceDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DEVICE_DB, DEVICE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['files', 'shots']) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Close the app in your other tabs, then try again'));
  });
}

/** Run work(store) in one transaction; resolves with the last request's result. */
async function deviceStore(storeName, mode, work) {
  const db = await openDeviceDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = work(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage was refused'));
    });
  } finally { db.close(); }
}

/** Ask the browser not to clear this storage when space runs low (best-effort). */
async function keepDeviceFiles() {
  try { await navigator.storage?.persist?.(); } catch (e) { /* not supported */ }
}
