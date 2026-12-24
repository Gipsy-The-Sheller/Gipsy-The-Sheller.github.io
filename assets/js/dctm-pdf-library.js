/* DCTM local PDF library.
 *
 * In native apps (Android WebView / iOS WKWebView) PDFs are copied into the
 * app's private data directory through the DctmAndroid bridge. In a normal
 * browser the same API falls back to an IndexedDB store so the "我的" page and
 * the hand-off to immersive maintenance work identically during development.
 */
(function () {
  'use strict';

  if (window.DctmPdfLibrary && window.DctmPdfLibrary.__ready) return;

  const DB_NAME = 'dctm-pdf-library';
  const DB_VERSION = 1;
  const STORE = 'pdfs';
  const ROOT_URL = (function () {
    try {
      return new URL('../../', (document.currentScript && document.currentScript.src) || location.href).href;
    } catch (e) {
      return location.origin + '/';
    }
  })();

  function nativeBridge() {
    try {
      if (window.DctmAndroid && typeof window.DctmAndroid.listPdfs === 'function') return window.DctmAndroid;
    } catch (e) { /* ignore */ }
    return null;
  }
  function isNative() { return !!nativeBridge(); }

  function parseJson(raw, fallback) {
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  // Native bridges can return either a synchronous value (Android
  // @JavascriptInterface) or a Promise (iOS WKWebView message handler).
  function callBridge(bridge, method, args) {
    return Promise.resolve().then(function () {
      return bridge[method].apply(bridge, args || []);
    });
  }

  function bytesToBase64(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const binary = atob(b64 || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function cleanName(name) {
    const s = String(name || '').trim() || 'document.pdf';
    return s.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 160);
  }
  function titleFromName(name) {
    return cleanName(name).replace(/\.pdf$/i, '') || 'document';
  }
  function uuid() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    } catch (e) { /* ignore */ }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  /* ---------- browser fallback: IndexedDB ---------- */

  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      let req;
      try { req = window.indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
    }).catch(function (err) { dbPromise = null; throw err; });
    return dbPromise;
  }
  function idbReq(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        let result;
        const req = fn(store);
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB error')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB aborted')); };
      });
    });
  }
  function metaOnly(rec) {
    if (!rec) return null;
    return {
      id: rec.id,
      title: rec.title,
      originalName: rec.originalName,
      size: rec.size,
      addedAt: rec.addedAt,
      updatedAt: rec.updatedAt || rec.addedAt
    };
  }
  function webList() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = function () {
          const out = (req.result || []).map(metaOnly).sort(function (a, b) {
            return String(b.addedAt || '').localeCompare(String(a.addedAt || ''));
          });
          resolve(out);
        };
        req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
      });
    });
  }
  function webGet(id) {
    if (!id) return Promise.resolve(null);
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(String(id));
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
      });
    });
  }

  /* ---------- public API ---------- */

  function list() {
    const bridge = nativeBridge();
    if (bridge) {
      return callBridge(bridge, 'listPdfs', []).then(function (raw) {
        const parsed = parseJson(raw, []);
        return Array.isArray(parsed) ? parsed : [];
      }).catch(function () { return []; });
    }
    return webList().catch(function () { return []; });
  }

  function get(id) {
    if (!id) return Promise.resolve(null);
    return list().then(function (items) {
      return items.find(function (p) { return String(p.id) === String(id); }) || null;
    });
  }

  function importBytes(name, input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
    if (!bytes.length) return Promise.reject(new Error('empty PDF'));
    const safeName = cleanName(name);
    const bridge = nativeBridge();
    if (bridge && typeof bridge.importPdfBase64 === 'function') {
      return callBridge(bridge, 'importPdfBase64', [safeName, bytesToBase64(bytes)]).then(function (raw) {
        const rec = parseJson(raw, null);
        if (!rec || !rec.id) throw new Error('import failed');
        return rec;
      });
    }
    // browser fallback
    return webList().then(function (items) {
      const existing = items.find(function (p) {
        return p.originalName === safeName && Number(p.size) === bytes.byteLength;
      });
      if (existing) return Object.assign({}, existing, { created: false });
      const now = new Date().toISOString();
      const rec = {
        id: 'pdf-' + uuid(),
        title: titleFromName(safeName),
        originalName: safeName,
        size: bytes.byteLength,
        addedAt: now,
        updatedAt: now,
        bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      };
      return idbReq('readwrite', function (store) { store.put(rec); }).then(function () {
        return Object.assign({}, metaOnly(rec), { created: true });
      });
    });
  }

  function importFile(file) {
    if (!file) return Promise.reject(new Error('no file'));
    return file.arrayBuffer().then(function (buf) {
      return importBytes(file.name || 'document.pdf', new Uint8Array(buf));
    });
  }

  function readBytes(id, title) {
    const bridge = nativeBridge();
    if (bridge && typeof bridge.readPdfBase64 === 'function') {
      return callBridge(bridge, 'readPdfBase64', [String(id)]).then(function (b64) {
        if (!b64) throw new Error('PDF not found');
        return base64ToBytes(b64);
      });
    }
    return webGet(id).then(function (rec) {
      if (!rec || !rec.bytes) throw new Error('PDF not found');
      return new Uint8Array(rec.bytes);
    });
  }

  function remove(id) {
    const bridge = nativeBridge();
    if (bridge && typeof bridge.deletePdf === 'function') {
      return callBridge(bridge, 'deletePdf', [String(id)]).then(function (value) {
        return !!value;
      }).catch(function () { return false; });
    }
    return idbReq('readwrite', function (store) { store.delete(String(id)); }).then(function () { return true; });
  }

  function rename(id, title) {
    const nextTitle = String(title == null ? '' : title).trim();
    if (!nextTitle) return Promise.reject(new Error('empty title'));
    const bridge = nativeBridge();
    if (bridge && typeof bridge.renamePdf === 'function') {
      return callBridge(bridge, 'renamePdf', [String(id), nextTitle]).then(function (raw) {
        const rec = parseJson(raw, null);
        if (!rec || !rec.id) throw new Error('rename failed');
        return rec;
      });
    }
    return webGet(id).then(function (rec) {
      if (!rec) throw new Error('PDF not found');
      rec.title = nextTitle;
      rec.updatedAt = new Date().toISOString();
      return idbReq('readwrite', function (store) { store.put(rec); }).then(function () {
        return metaOnly(rec);
      });
    });
  }

  function dispatchChange(detail) {
    try {
      window.dispatchEvent(new CustomEvent('dctm-pdf-library-change', { detail: detail || {} }));
    } catch (e) { /* ignore */ }
  }

  function handlePendingOpen() {
    const bridge = nativeBridge();
    if (!bridge || typeof bridge.consumePendingOpenPdf !== 'function') return Promise.resolve(null);
    return callBridge(bridge, 'consumePendingOpenPdf', []).then(function (raw) {
      const rec = parseJson(raw, null);
      if (!rec || !rec.id) return null;
      const path = String(location.pathname || '');
      const isMe = /\/dctm\/me\/(index\.html)?$/.test(path) || /\/me\/index\.html$/.test(path);
      if (isMe) {
        try {
          if (window.history && history.replaceState) history.replaceState(null, '', '?focus=' + encodeURIComponent(rec.id));
        } catch (e) { /* ignore */ }
        dispatchChange({ opened: rec });
        return rec;
      }
      const target = new URL('dctm/me/index.html?focus=' + encodeURIComponent(rec.id), ROOT_URL).href;
      location.replace(target);
      return rec;
    }).catch(function () { return null; });
  }

  function formatSize(bytes) {
    const n = Number(bytes || 0);
    if (!isFinite(n) || n <= 0) return '0 KB';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      const lang = (function () { try { return localStorage.getItem('gts-site-lang'); } catch (e) { return 'zh'; } })();
      return d.toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', { hour12: false });
    } catch (e) {
      return d.toISOString();
    }
  }

  window.DctmPdfLibrary = {
    __ready: true,
    isNative: isNative,
    rootUrl: ROOT_URL,
    list: list,
    get: get,
    importFile: importFile,
    importBytes: importBytes,
    readBytes: readBytes,
    remove: remove,
    delete: remove,
    rename: rename,
    consumePendingOpen: handlePendingOpen,
    handlePendingOpen: handlePendingOpen,
    formatSize: formatSize,
    formatDate: formatDate,
    _bytesToBase64: bytesToBase64,
    _base64ToBytes: base64ToBytes
  };

  // Native shell hook called on ACTION_VIEW / ACTION_SEND PDF intents.
  window.dctmOnPdfOpened = function () {
    handlePendingOpen().then(function (rec) {
      if (!rec) dispatchChange({});
    });
  };

  // Handle a PDF opened from the OS that launched the app.
  setTimeout(function () {
    handlePendingOpen().catch(function () { /* ignore */ });
  }, 0);
})();
