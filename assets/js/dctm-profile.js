/* DCTM shared local profile (nickname / contact / ORCID).
 *
 * Stored in the same IndexedDB key used by the curation "patch cache"
 * (`dctm-curation` → `kv` → `profile`) with a localStorage mirror
 * (`dctm-curation-profile-v1`). The main curation submit modal, immersive
 * maintenance overlay export, and the "我的" personal-info panel all read and
 * write this shared profile so exported overlay JSON reviewer fields are filled
 * automatically.
 */
(function () {
  'use strict';
  if (window.DctmProfile && window.DctmProfile.__ready) return;

  const DB_NAME = 'dctm-curation';
  const DB_VERSION = 1;
  const STORE = 'kv';
  const KEY = 'profile';
  const LS_PROFILE = 'dctm-curation-profile-v1';
  const EVT = 'dctm-profile-change';

  let cache = { name: '', contact: '', orcid: '' };
  let dbPromise = null;
  let channel = null;

  function normalizeOrcid(value) {
    const s = String(value === null || value === undefined ? '' : value).trim();
    if (!s) return '';
    const m = s.match(/\d{4}-\d{4}-\d{4}-\d{3}[\dXx]/);
    if (m) return m[0].toUpperCase();
    const compact = s.replace(/[\s-]+/g, '');
    if (/^\d{15}[\dXx]$/.test(compact)) {
      return compact.slice(0, 4) + '-' + compact.slice(4, 8) + '-' + compact.slice(8, 12) + '-' + compact.slice(12).toUpperCase();
    }
    return s;
  }

  function isValidOrcid(value) {
    const s = normalizeOrcid(value);
    if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(s)) return false;
    // ISO 7064 11,2 checksum
    const digits = s.replace(/-/g, '');
    let total = 0;
    for (let i = 0; i < 15; i += 1) total = (total + Number(digits[i])) * 2;
    const result = (12 - (total % 11)) % 11;
    const check = result === 10 ? 'X' : String(result);
    return check === digits[15].toUpperCase();
  }

  function normalizeProfile(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    let orcid = normalizeOrcid(r.orcid || '');
    if (!orcid && r.contact) {
      const m = String(r.contact).match(/\d{4}-\d{4}-\d{4}-\d{3}[\dXx]/);
      if (m) orcid = normalizeOrcid(m[0]);
    }
    return {
      name: String(r.name === null || r.name === undefined ? '' : r.name).trim(),
      contact: String(r.contact === null || r.contact === undefined ? '' : r.contact).trim(),
      orcid: orcid
    };
  }

  function readLocal() {
    try {
      const raw = localStorage.getItem(LS_PROFILE);
      if (raw) return normalizeProfile(JSON.parse(raw));
    } catch (e) { /* ignore */ }
    return null;
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      let req;
      try { req = window.indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
    }).catch(function (err) { dbPromise = null; throw err; });
    return dbPromise;
  }

  function readIdb() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(KEY);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
      });
    });
  }

  function writeIdb(profile) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(profile, KEY);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB write failed')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB write aborted')); };
      });
    });
  }

  function dispatch(profile, source) {
    try {
      window.dispatchEvent(new CustomEvent(EVT, { detail: Object.assign({}, profile, { _source: source || 'local' }) }));
    } catch (e) { /* ignore */ }
  }

  async function load() {
    const local = readLocal();
    let idb = null;
    try { idb = await readIdb(); } catch (e) { idb = null; }
    const merged = {};
    if (local) Object.assign(merged, local);
    if (idb && typeof idb === 'object') {
      ['name', 'contact', 'orcid'].forEach(function (k) {
        if (idb[k] !== undefined && idb[k] !== null && String(idb[k]) !== '') merged[k] = idb[k];
      });
      if (idb.orcid === undefined && idb.contact) merged.orcid = normalizeOrcid(idb.contact);
    }
    cache = normalizeProfile(merged);
    return Object.assign({}, cache);
  }

  async function save(partial) {
    const merged = Object.assign({}, cache, partial && typeof partial === 'object' ? partial : {});
    const next = normalizeProfile(merged);
    cache = next;
    try { localStorage.setItem(LS_PROFILE, JSON.stringify(next)); } catch (e) { /* ignore */ }
    try { await writeIdb(next); } catch (e) { /* localStorage fallback already written */ }
    dispatch(next, 'local');
    try { if (channel) channel.postMessage(next); } catch (e) { /* ignore */ }
    return Object.assign({}, next);
  }

  function getCached() { return Object.assign({}, cache); }

  function reviewerPayload(profile) {
    const p = normalizeProfile(profile || cache);
    return { name: p.name, contact: p.contact, orcid: p.orcid };
  }

  function onChange(cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function (ev) { cb(Object.assign({}, (ev && ev.detail) || cache)); };
    window.addEventListener(EVT, handler);
    return function () { window.removeEventListener(EVT, handler); };
  }

  // Cross-tab sync: storage event + BroadcastChannel
  try {
    window.addEventListener('storage', function (ev) {
      if (ev.key !== LS_PROFILE || !ev.newValue) return;
      try {
        const next = normalizeProfile(JSON.parse(ev.newValue));
        cache = next;
        dispatch(next, 'storage');
      } catch (e) { /* ignore */ }
    });
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('dctm-profile');
      channel.onmessage = function (ev) {
        const next = normalizeProfile(ev && ev.data);
        cache = next;
        dispatch(next, 'broadcast');
      };
    }
  } catch (e) { /* ignore */ }

  // Kick off loading cache as soon as possible (best-effort).
  load().catch(function () { /* ignore */ });

  window.DctmProfile = {
    __ready: true,
    STORAGE_KEY: LS_PROFILE,
    load: load,
    save: save,
    getCached: getCached,
    onChange: onChange,
    normalizeOrcid: normalizeOrcid,
    isValidOrcid: isValidOrcid,
    normalizeProfile: normalizeProfile,
    reviewerPayload: reviewerPayload
  };
})();
