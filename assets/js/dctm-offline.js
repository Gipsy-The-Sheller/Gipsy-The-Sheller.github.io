/* DCTM offline / local-first data layer (native app only: Android / iOS).
 *
 * - Intercepts same-origin fetches for canonical DCTM JSON files and serves the
 *   local IndexedDB snapshot when present (bootstrap caches first-seen network
 *   responses so a single online visit already enables offline use).
 * - Syncs changed datasets from GitHub Pages (the canonical cloud source) via
 *   `dctm-offline-manifest.json` (per-dataset SHA-256 + size), verifying every
 *   download before atomically replacing the local snapshot.
 * - Auto-checks on app startup, when the app returns to foreground, on network
 *   changes while foregrounded, and manually from the floating sync panel.
 * - The Sync widget, IndexedDB cache and background sync are disabled in normal
 *   browsers: the web version always loads canonical data directly and has no
 *   "Sync" UI.
 * - Exposes `shareJsonFile()` so overlay exports use the native share bridge
 *   (Android ACTION_SEND / iOS share sheet), Web Share API, or a normal file
 *   download.
 */
(function () {
  'use strict';

  if (window.DctmOffline && window.DctmOffline.__ready) return;

  const VERSION = '1.0';
  const MANIFEST_PATH = 'dctm-offline-manifest.json';
  const CLOUD_BASE = 'https://gipsy-the-sheller.github.io/';
  const DB_NAME = 'dctm-offline';
  const DB_VERSION = 1;
  const STORE_DATASETS = 'datasets';
  const STORE_META = 'meta';
  const LS_SETTINGS = 'dctm-offline-settings-v1';
  const LS_LANG = 'gts-site-lang';
  const DATASET_PATHS = [
    'literature.json',
    'taxonomy.json',
    'sample.json',
    'molecular_resources.json',
    'taxonomists.json',
    'institutions.json',
    'orthologs.json',
    'zjxc.json',
    'literature_network.json',
    'dctm_overview.json',
    'curation/verifications.json',
    'curation/contributors.json',
    'curation/reviews.jsonl',
    'assets/data/china-provinces.json',
    'assets/data/province-aliases.json'
  ];
  const DATASET_SET = {};
  DATASET_PATHS.forEach(function (p) { DATASET_SET[p] = true; });

  let scriptSrc = '';
  try {
    scriptSrc = (document.currentScript && document.currentScript.src) || '';
  } catch (e) { scriptSrc = ''; }
  let SITE_BASE = (function () {
    try {
      return new URL('../../', scriptSrc || location.href).href;
    } catch (e) {
      return new URL('./', location.href).href;
    }
  })();
  let SITE_ROOT_PATH = '';
  try { SITE_ROOT_PATH = new URL(SITE_BASE).pathname || '/'; } catch (e) { SITE_ROOT_PATH = '/'; }

  function nativeCall(method) {
    try {
      if (window.DctmAndroid && typeof window.DctmAndroid[method] === 'function') {
        return window.DctmAndroid[method]();
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function isNative() {
    try {
      if (window.DctmPlatform && typeof window.DctmPlatform.isNativeApp === 'function') {
        return !!window.DctmPlatform.isNativeApp();
      }
    } catch (e) { /* fall back to direct bridge check */ }
    const v = nativeCall('isNativeApp');
    return v === true || v === 'true';
  }
  function isEn() {
    try { return localStorage.getItem(LS_LANG) === 'en'; } catch (e) { return false; }
  }
  function L(zh, en) { return isEn() ? en : zh; }

  const rawFetch = window.fetch ? window.fetch.bind(window) : null;
  const cloudBase = isNative() ? CLOUD_BASE : SITE_BASE;

  /* ---------- settings ---------- */

  function defaultSettings() {
    return { autoForeground: true, wifiOnly: true };
  }
  function loadSettings() {
    const out = defaultSettings();
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.autoForeground === 'boolean') out.autoForeground = parsed.autoForeground;
          if (typeof parsed.wifiOnly === 'boolean') out.wifiOnly = parsed.wifiOnly;
        }
      }
    } catch (e) { /* ignore */ }
    return out;
  }
  function saveSettings(settings) {
    try { localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }
  let settings = loadSettings();

  /* ---------- IndexedDB ---------- */

  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
      let req;
      try { req = window.indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DATASETS)) db.createObjectStore(STORE_DATASETS, { keyPath: 'path' });
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
    }).catch(function (err) {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  }

  function idbGet(storeName, key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
      });
    });
  }

  function idbGetAll(storeName) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB read failed')); };
      });
    });
  }

  function idbAddDataset(entry) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        const tx = db.transaction(STORE_DATASETS, 'readwrite');
        tx.objectStore(STORE_DATASETS).add(entry);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
        tx.onabort = function () { resolve(false); };
      });
    }).catch(function () { return false; });
  }

  function idbPutSnapshot(entries, meta) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction([STORE_DATASETS, STORE_META], 'readwrite');
        const ds = tx.objectStore(STORE_DATASETS);
        entries.forEach(function (entry) { ds.put(entry); });
        if (meta) tx.objectStore(STORE_META).put(meta);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB write failed')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB write aborted')); };
      });
    });
  }

  function idbClearSnapshot() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction([STORE_DATASETS, STORE_META], 'readwrite');
        tx.objectStore(STORE_DATASETS).clear();
        tx.objectStore(STORE_META).clear();
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB clear failed')); };
      });
    });
  }

  /* ---------- hashing / helpers ---------- */

  function bufferToHex(buf) {
    const bytes = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }
  function sha256Buffer(buf) {
    if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      return window.crypto.subtle.digest('SHA-256', buf).then(function (digest) {
        return 'sha256:' + bufferToHex(digest);
      }).catch(function () { return ''; });
    }
    return Promise.resolve('');
  }
  function decodeBuffer(buf) {
    try { return new TextDecoder('utf-8').decode(buf); } catch (e) { return ''; }
  }
  function nowIso() { return new Date().toISOString(); }
  function errorMessage(err) {
    if (!err) return 'unknown error';
    return String(err.message || err);
  }

  /* ---------- fetch interception ---------- */

  function relativeDatasetPath(input) {
    let raw = '';
    if (typeof input === 'string') raw = input;
    else if (input && typeof input.url === 'string') raw = input.url;
    if (!raw) return null;
    let u;
    try { u = new URL(raw, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin) return null;
    let p = u.pathname || '/';
    if (SITE_ROOT_PATH && SITE_ROOT_PATH !== '/' && p.indexOf(SITE_ROOT_PATH) === 0) {
      p = p.slice(SITE_ROOT_PATH.length);
    }
    p = p.replace(/^\/+/, '');
    if (!p || p.indexOf('..') !== -1) return null;
    if (DATASET_SET[p]) return p;
    // Manifest may add datasets later; serve any same-origin JSON/JSONL that we
    // actually have in the local snapshot.
    if (/\.(json|jsonl)$/i.test(p)) return p;
    return null;
  }

  function isGetRequest(input, init) {
    const method = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET';
    return String(method).toUpperCase() === 'GET';
  }

  function buildLocalResponse(entry) {
    const isJson = entry.is_json !== false && /\.json$/i.test(entry.path);
    const contentType = isJson ? 'application/json; charset=utf-8'
      : (/\.jsonl$/i.test(entry.path) ? 'application/x-ndjson; charset=utf-8' : 'text/plain; charset=utf-8');
    return new Response(entry.text, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'X-DCTM-Local': '1'
      }
    });
  }

  function bootstrapResponse(path, res) {
    try {
      if (!DATASET_SET[path] || !res || !res.ok || res.status !== 200) return;
      const clone = res.clone();
      clone.arrayBuffer().then(function (buffer) {
        const text = decodeBuffer(buffer);
        if (!text) return;
        return sha256Buffer(buffer).then(function (sha) {
          return idbAddDataset({
            path: path,
            text: text,
            sha256: sha,
            bytes: buffer.byteLength,
            version: '',
            stored_at: nowIso(),
            source: 'bootstrap',
            is_json: /\.json$/i.test(path)
          });
        });
      }).catch(function () { /* ignore bootstrap races */ });
    } catch (e) { /* ignore */ }
  }

  const originalFetch = rawFetch;
  if (originalFetch && isNative() && !window.__DCTM_OFFLINE_FETCH_PATCHED__) {
    window.__DCTM_OFFLINE_FETCH_PATCHED__ = true;
    window.fetch = function (input, init) {
      if (!isGetRequest(input, init)) return originalFetch(input, init);
      const path = relativeDatasetPath(input);
      if (!path) return originalFetch(input, init);
      return idbGet(STORE_DATASETS, path).then(function (entry) {
        if (entry && typeof entry.text === 'string') return buildLocalResponse(entry);
        return originalFetch(input, init).then(function (res) {
          bootstrapResponse(path, res);
          return res;
        });
      }).catch(function () {
        return originalFetch(input, init).then(function (res) {
          bootstrapResponse(path, res);
          return res;
        });
      });
    };
  }

  /* ---------- state ---------- */

  const state = {
    syncing: false,
    phase: 'idle', // idle | checking | downloading | up-to-date | updated | skipped | offline | error
    message: '',
    error: '',
    updatedPaths: [],
    updatedVersion: '',
    pageStale: false,
    lastCheckAt: 0,
    lastSyncAt: '',
    version: ''
  };
  let metaCache = null;
  let panelOpen = false;
  let widgetEls = null;
  let syncPromise = null;
  let lastAutoTriggerAt = 0;

  function networkType() {
    const nativeType = nativeCall('getNetworkType');
    if (typeof nativeType === 'string' && nativeType) return nativeType;
    if (typeof navigator.onLine === 'boolean' && !navigator.onLine) return 'none';
    try {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && typeof conn.type === 'string' && conn.type) {
        if (conn.type === 'wifi') return 'wifi';
        if (conn.type === 'cellular') return 'cellular';
        if (conn.type === 'ethernet') return 'ethernet';
        if (conn.type === 'none') return 'none';
      }
    } catch (e) { /* ignore */ }
    return typeof navigator.onLine === 'boolean' && navigator.onLine ? 'unknown' : 'none';
  }

  function networkLabel(type) {
    const t = type || networkType();
    if (t === 'wifi') return L('在线 · WLAN', 'Online · Wi-Fi');
    if (t === 'cellular') return L('在线 · 蜂窝网络', 'Online · Cellular');
    if (t === 'ethernet') return L('在线 · 有线', 'Online · Ethernet');
    if (t === 'none') return L('离线', 'Offline');
    return L('在线', 'Online');
  }

  function shouldAutoSync() {
    if (!settings.autoForeground) return false;
    const type = networkType();
    if (type === 'none') return false;
    if (settings.wifiOnly && type === 'cellular') return false;
    return true;
  }

  function publicState() {
    return {
      syncing: state.syncing,
      phase: state.phase,
      message: state.message,
      error: state.error,
      updatedPaths: state.updatedPaths.slice(),
      updatedVersion: state.updatedVersion,
      pageStale: state.pageStale,
      lastSyncAt: state.lastSyncAt,
      version: state.version,
      networkType: networkType(),
      cloudBase: cloudBase,
      settings: Object.assign({}, settings)
    };
  }

  function emitChange() {
    try {
      window.dispatchEvent(new CustomEvent('dctm-offline:change', { detail: publicState() }));
    } catch (e) { /* ignore */ }
    renderWidget();
  }

  function setState(patch) {
    Object.assign(state, patch);
    emitChange();
  }

  async function refreshMeta() {
    try {
      metaCache = await idbGet(STORE_META, 'current');
    } catch (e) {
      metaCache = null;
    }
    return metaCache;
  }

  /* ---------- sync ---------- */

  async function readLocalHashMap() {
    const out = {};
    try {
      const all = await idbGetAll(STORE_DATASETS);
      all.forEach(function (entry) {
        if (!entry || !entry.path) return;
        out[entry.path] = { sha256: entry.sha256 || '', bytes: entry.bytes || 0 };
      });
    } catch (e) { /* ignore */ }
    return out;
  }

  function formatVersion(v) {
    const s = String(v || '');
    if (!s) return '';
    return s.length > 26 ? s.slice(0, 26) + '…' : s;
  }

  function formatTime(iso) {
    if (!iso) return L('尚未同步', 'Never synced');
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    try {
      return d.toLocaleString(isEn() ? 'en-US' : 'zh-CN', { hour12: false });
    } catch (e) { return d.toISOString(); }
  }

  async function runSync(opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    if (!isNative()) return { ok: false, skipped: true, reason: 'native-only' };
    if (!rawFetch) return { ok: false, error: 'fetch unavailable' };
    if (syncPromise) return syncPromise;

    const type = networkType();
    if (!manual) {
      if (!shouldAutoSync()) {
        if (type === 'cellular' && settings.wifiOnly && settings.autoForeground) {
          setState({ phase: 'skipped', message: L('当前为蜂窝网络，已按设置跳过自动同步', 'Cellular network; automatic sync skipped by setting'), error: '' });
        } else if (type === 'none') {
          setState({ phase: 'offline', message: L('当前离线，使用本机数据', 'Offline; using local data'), error: '' });
        }
        return { ok: false, skipped: true };
      }
    }

    syncPromise = (async function () {
      state.syncing = true;
      state.error = '';
      setState({ phase: 'checking', message: L('正在检查云端更新…', 'Checking for updates…'), updatedPaths: [] });
      try {
        const manifestUrl = cloudBase + MANIFEST_PATH + '?t=' + Date.now();
        let manifest = null;
        let manifestMissing = false;
        const mRes = await rawFetch(manifestUrl, { cache: 'no-store' });
        if (mRes.status === 404 || mRes.status === 410) {
          manifestMissing = true;
        } else {
          if (!mRes.ok) throw new Error('manifest HTTP ' + mRes.status);
          manifest = await mRes.json();
          if (!manifest || typeof manifest !== 'object' || !manifest.datasets || typeof manifest.datasets !== 'object') {
            throw new Error('invalid offline manifest');
          }
        }
        const localMap = await readLocalHashMap();

        async function computeSiteOutdated(remoteDatasets, activeManifest) {
          if (SITE_BASE === cloudBase) return false;
          try {
            let siteManifest = activeManifest;
            if (!siteManifest) {
              const sRes = await rawFetch(SITE_BASE + MANIFEST_PATH + '?t=' + Date.now(), { cache: 'no-store' });
              if (!sRes.ok) return false;
              siteManifest = await sRes.json();
            }
            if (!siteManifest || !siteManifest.datasets) return false;
            let outdated = false;
            Object.keys(remoteDatasets).forEach(function (path) {
              const remoteSha = remoteDatasets[path] && remoteDatasets[path].sha256;
              const siteSha = siteManifest.datasets[path] && siteManifest.datasets[path].sha256;
              if (remoteSha && siteSha && remoteSha !== siteSha) outdated = true;
            });
            return outdated;
          } catch (e) {
            return false;
          }
        }

        let remoteDatasets;
        const downloaded = [];
        const toDownload = [];
        let directMode = false;
        if (manifestMissing) {
          // Fallback when the manifest is not published yet (or temporarily
          // missing): compare the fixed canonical files directly on GitHub Pages.
          directMode = true;
          remoteDatasets = {};
          for (let i = 0; i < DATASET_PATHS.length; i += 1) {
            const path = DATASET_PATHS[i];
            setState({
              phase: 'checking',
              message: L('云端 manifest 缺失，直接检查 ', 'Manifest missing; checking ') + path + ' (' + (i + 1) + '/' + DATASET_PATHS.length + ')'
            });
            const res = await rawFetch(cloudBase + path, { cache: 'no-store' });
            if (!res.ok) throw new Error(path + ' HTTP ' + res.status);
            const buf = await res.arrayBuffer();
            const bytes = buf.byteLength;
            const sha = await sha256Buffer(buf);
            const shaTag = sha || '';
            remoteDatasets[path] = { sha256: shaTag, bytes: bytes };
            const local = localMap[path];
            const same = !!(local && ((shaTag && local.sha256 === shaTag) || (!shaTag && local.bytes === bytes)));
            if (same) continue;
            downloaded.push({
              path: path,
              text: decodeBuffer(buf),
              sha256: shaTag,
              bytes: bytes,
              version: '',
              stored_at: nowIso(),
              source: 'cloud-direct',
              is_json: /\.json$/i.test(path)
            });
          }
        } else {
          remoteDatasets = manifest.datasets;
          Object.keys(remoteDatasets).forEach(function (path) {
            if (!path || path.indexOf('..') !== -1) return;
            const info = remoteDatasets[path] || {};
            const local = localMap[path];
            const sha = typeof info.sha256 === 'string' ? info.sha256 : '';
            if (local && sha && local.sha256 === sha) return;
            if (local && !sha && info.bytes && local.bytes === info.bytes) return;
            toDownload.push({ path: path, info: info });
          });
        }

        const siteOutdated = await computeSiteOutdated(remoteDatasets, manifest);
        const resultVersion = manifest ? (manifest.dataset_version || '') : '';

        if (!directMode && !toDownload.length) {
          const m = await refreshMeta();
          const syncedAt = nowIso();
          const meta = {
            key: 'current',
            version: resultVersion || (m && m.version) || '',
            generated_at: manifest.generated_at || '',
            synced_at: syncedAt,
            source: cloudBase
          };
          try { await idbPutSnapshot([], meta); } catch (e) { /* keep going */ }
          state.version = meta.version;
          state.lastSyncAt = syncedAt;
          setState({
            syncing: false,
            phase: 'up-to-date',
            message: state.pageStale
              ? L('云端数据已下载，请刷新页面载入最新数据', 'Update downloaded; reload to load the latest data')
              : L('已是最新数据', 'Already up to date'),
            error: ''
          });
          return { ok: true, updated: 0, version: meta.version, skipped: false };
        }

        if (!directMode) {
          for (let i = 0; i < toDownload.length; i += 1) {
            const item = toDownload[i];
            const path = item.path;
            const info = item.info || {};
            setState({
              phase: 'downloading',
              message: L('正在下载 ', 'Downloading ') + path + ' (' + (i + 1) + '/' + toDownload.length + ')'
            });
            const cacheTag = String(info.sha256 || info.bytes || '').replace(/^sha256:/, '').slice(0, 16);
            const url = cloudBase + path + (cacheTag ? ('?v=' + encodeURIComponent(cacheTag)) : '');
            const res = await rawFetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(path + ' HTTP ' + res.status);
            const buf = await res.arrayBuffer();
            const bytes = buf.byteLength;
            if (info.bytes && bytes !== info.bytes) {
              throw new Error(path + ' 大小校验失败 (' + bytes + ' ≠ ' + info.bytes + ')');
            }
            if (typeof info.sha256 === 'string' && info.sha256.indexOf('sha256:') === 0) {
              const got = await sha256Buffer(buf);
              if (got && got !== info.sha256) {
                throw new Error(path + ' SHA-256 校验失败');
              }
            }
            downloaded.push({
              path: path,
              text: decodeBuffer(buf),
              sha256: typeof info.sha256 === 'string' ? info.sha256 : '',
              bytes: bytes,
              version: manifest.dataset_version || '',
              stored_at: nowIso(),
              source: 'cloud',
              is_json: /\.json$/i.test(path)
            });
          }
        }

        const updatedPaths = directMode
          ? downloaded.map(function (x) { return x.path; })
          : toDownload.map(function (x) { return x.path; });
        const syncedAt = nowIso();
        const changedExisting = updatedPaths.some(function (path) { return !!localMap[path]; });

        if (directMode && !updatedPaths.length) {
          const m = await refreshMeta();
          const meta = {
            key: 'current',
            version: resultVersion || (m && m.version) || ('direct-' + syncedAt),
            generated_at: '',
            synced_at: syncedAt,
            source: cloudBase,
            mode: 'direct'
          };
          try { await idbPutSnapshot([], meta); } catch (e) { /* ignore */ }
          metaCache = meta;
          state.version = meta.version;
          state.lastSyncAt = syncedAt;
          setState({
            syncing: false,
            phase: 'up-to-date',
            message: state.pageStale
              ? L('云端数据已下载，请刷新页面载入最新数据', 'Update downloaded; reload to load the latest data')
              : L('已是最新数据', 'Already up to date'),
            error: ''
          });
          return { ok: true, updated: 0, version: meta.version, skipped: false };
        }

        const meta = {
          key: 'current',
          version: resultVersion || (directMode ? ('direct-' + syncedAt) : ''),
          generated_at: manifest ? (manifest.generated_at || '') : '',
          synced_at: syncedAt,
          source: cloudBase,
          mode: directMode ? 'direct' : 'manifest'
        };
        // Atomic swap: only written after every dataset downloaded and verified.
        await idbPutSnapshot(downloaded, meta);
        metaCache = meta;
        state.version = meta.version;
        state.lastSyncAt = syncedAt;
        state.pageStale = state.pageStale || changedExisting || siteOutdated;
        setState({
          syncing: false,
          phase: 'updated',
          updatedPaths: updatedPaths,
          updatedVersion: meta.version,
          message: state.pageStale
            ? (L('已更新 ', 'Updated ') + updatedPaths.length + L(' 个数据集；刷新页面后生效', ' dataset(s); reload to apply'))
            : (L('已下载 ', 'Downloaded ') + updatedPaths.length + L(' 个数据集到本机（供离线使用）', ' dataset(s) for offline use')),
          error: ''
        });
        try {
          window.dispatchEvent(new CustomEvent('dctm-offline:synced', {
            detail: { updatedPaths: updatedPaths, version: meta.version }
          }));
        } catch (e) { /* ignore */ }
        return { ok: true, updated: updatedPaths.length, paths: updatedPaths, version: meta.version, skipped: false };
      } catch (err) {
        const offline = networkType() === 'none' || /Failed to fetch|NetworkError|Load failed/i.test(errorMessage(err));
        setState({
          syncing: false,
          phase: offline ? 'offline' : 'error',
          message: offline
            ? L('无法连接云端，正在使用本机数据', 'Cannot reach cloud; using local data')
            : L('同步失败：', 'Sync failed: ') + errorMessage(err),
          error: errorMessage(err)
        });
        return { ok: false, error: errorMessage(err), offline: offline };
      } finally {
        syncPromise = null;
        state.syncing = false;
        renderWidget();
      }
    })();

    return syncPromise;
  }

  function autoSync(reason, force) {
    const now = Date.now();
    if (!force && now - lastAutoTriggerAt < 15000) return Promise.resolve({ ok: false, throttled: true });
    lastAutoTriggerAt = now;
    return runSync({ reason: reason || 'auto', manual: false });
  }

  function onForeground() {
    renderWidget();
    if (!settings.autoForeground) return Promise.resolve({ ok: false, skipped: true });
    if (state.pageStale) return Promise.resolve({ ok: false, stale: true });
    return autoSync('foreground', false);
  }

  function onNetworkChange() {
    renderWidget();
    if (!settings.autoForeground) return Promise.resolve({ ok: false, skipped: true });
    if (networkType() === 'none') return Promise.resolve({ ok: false, offline: true });
    if (state.pageStale) return Promise.resolve({ ok: false, stale: true });
    return autoSync('network', false);
  }

  /* ---------- sharing ---------- */

  function downloadTextFile(filename, text, mime) {
    try {
      const blob = new Blob([String(text)], { type: mime || 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return true;
    } catch (e) { return false; }
  }

  async function shareJsonFile(filename, text) {
    const safeName = String(filename || 'dctm-overlay.json').replace(/[\\/:*?"<>|]+/g, '_');
    const content = String(text == null ? '' : text);
    // 1) Native share bridge (Android ACTION_SEND / iOS share sheet)
    try {
      if (window.DctmAndroid && typeof window.DctmAndroid.shareJson === 'function') {
        const ok = await Promise.resolve(window.DctmAndroid.shareJson(safeName, content));
        if (ok) return 'native-share';
      }
    } catch (e) { /* fall through */ }
    // 2) Web Share API (supporting files where available)
    try {
      if (typeof File !== 'undefined' && navigator.share && navigator.canShare) {
        const file = new File([content], safeName, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: safeName });
          return 'web-share';
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
    // 3) Browser download fallback
    downloadTextFile(safeName, content, 'application/json');
    return 'download';
  }

  /* ---------- floating UI (sync & local data panel) ---------- */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fabLabel() {
    if (state.syncing) return L('同步中…', 'Syncing…');
    if (state.pageStale) return L('数据已更新', 'Update ready');
    if (networkType() === 'none' || state.phase === 'offline') return L('离线 · 本机', 'Offline · local');
    if (state.phase === 'error') return L('同步失败', 'Sync error');
    return L('同步', 'Sync');
  }

  function fabTone() {
    if (state.syncing) return 'busy';
    if (state.pageStale) return 'stale';
    if (networkType() === 'none' || state.phase === 'offline') return 'offline';
    if (state.phase === 'error') return 'error';
    return 'ok';
  }

  function renderPanel() {
    if (!widgetEls || !widgetEls.panel) return;
    const panel = widgetEls.panel;
    const meta = metaCache;
    const ntype = networkType();
    const usageHtml = '<span id="dctm-off-usage">—</span>';
    const localVersion = meta && meta.version
      ? esc(formatVersion(meta.version))
      : L('尚未同步', 'Not synced yet');
    const syncedAt = meta && meta.synced_at ? formatTime(meta.synced_at) : formatTime(state.lastSyncAt);
    let msgHtml = '';
    if (state.syncing) {
      msgHtml = '<div class="dctm-off-msg is-busy">' + esc(state.message || L('正在同步…', 'Syncing…')) + '</div>';
    } else if (state.pageStale) {
      msgHtml = '<div class="dctm-off-msg is-update"><span>' +
        esc(L('云端数据已更新', 'Cloud data updated')) +
        (state.version ? '（' + esc(formatVersion(state.version)) + '）' : '') +
        L('，刷新页面以载入最新数据。', '. Reload to load the latest data.') +
        '</span><button type="button" class="dctm-off-btn primary" data-action="reload">' + esc(L('刷新页面', 'Reload')) + '</button></div>';
    } else if (state.phase === 'error' || state.phase === 'offline' || state.phase === 'skipped' || state.phase === 'up-to-date' || state.phase === 'updated') {
      if (state.message) {
        const cls = state.phase === 'error' ? 'is-error' : (state.phase === 'up-to-date' || state.phase === 'updated' ? 'is-ok' : 'is-muted');
        msgHtml = '<div class="dctm-off-msg ' + cls + '">' + esc(state.message) + '</div>';
      }
    }
    panel.innerHTML = '' +
      '<div class="dctm-off-panel-head">' +
        '<div><strong>' + esc(L('本机数据与同步', 'Local data & sync')) + '</strong>' +
        '<span class="dctm-off-panel-sub">DCTM · Local-first</span></div>' +
        '<button type="button" class="dctm-off-close" data-action="close" aria-label="' + esc(L('关闭', 'Close')) + '">×</button>' +
      '</div>' +
      '<div class="dctm-off-rows">' +
        '<div class="dctm-off-row"><span>' + esc(L('网络', 'Network')) + '</span><b>' + esc(networkLabel(ntype)) + '</b></div>' +
        '<div class="dctm-off-row"><span>' + esc(L('云端数据源', 'Cloud source')) + '</span><b>GitHub Pages</b></div>' +
        '<div class="dctm-off-row"><span>' + esc(L('本机快照版本', 'Local snapshot')) + '</span><b class="dctm-off-mono">' + localVersion + '</b></div>' +
        '<div class="dctm-off-row"><span>' + esc(L('上次同步', 'Last sync')) + '</span><b>' + esc(syncedAt) + '</b></div>' +
        '<div class="dctm-off-row"><span>' + esc(L('本机存储占用', 'Storage used')) + '</span><b>' + usageHtml + '</b></div>' +
      '</div>' +
      msgHtml +
      '<div class="dctm-off-options">' +
        '<label class="dctm-off-check"><input type="checkbox" data-setting="autoForeground"' + (settings.autoForeground ? ' checked' : '') + '>' +
          '<span>' + esc(L('应用在前台时自动检查更新', 'Auto-check for updates while app is in foreground')) + '</span></label>' +
        '<label class="dctm-off-check"><input type="checkbox" data-setting="wifiOnly"' + (settings.wifiOnly ? ' checked' : '') + '>' +
          '<span>' + esc(L('仅在 WLAN 下自动同步（手动同步不受限）', 'Auto-sync on Wi-Fi only (manual sync always allowed)')) + '</span></label>' +
      '</div>' +
      '<div class="dctm-off-actions">' +
        '<button type="button" class="dctm-off-btn primary" data-action="sync"' + (state.syncing ? ' disabled' : '') + '>' +
          esc(state.syncing ? L('同步中…', 'Syncing…') : L('立即同步', 'Sync now')) + '</button>' +
        '<button type="button" class="dctm-off-btn" data-action="reload">' + esc(L('刷新页面', 'Reload')) + '</button>' +
      '</div>' +
      '<p class="dctm-off-hint">' + esc(L('审核 / 维护草稿保存在本机；导出 overlay JSON 时会调用系统分享（QQ / 微信 / 邮件）。', 'Review / maintenance drafts stay local; exporting overlay JSON opens the system share sheet (QQ / WeChat / mail).')) + '</p>' +
      '<div class="dctm-off-footer">' +
        '<span class="dctm-off-mono">' + esc(L('离线数据层 v', 'Offline layer v')) + VERSION + '</span>' +
        '<button type="button" class="dctm-off-link" data-action="clear">' + esc(L('清除本机快照', 'Clear local snapshot')) + '</button>' +
      '</div>';

    // storage estimate (async)
    try {
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(function (est) {
          const usage = est && typeof est.usage === 'number' ? est.usage : 0;
          const span = panel.querySelector('#dctm-off-usage');
          if (span) span.textContent = (usage / (1024 * 1024)).toFixed(1) + ' MB';
        }).catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
  }

  function updateFab() {
    if (!widgetEls || !widgetEls.fab) return;
    const fab = widgetEls.fab;
    fab.classList.remove('is-busy', 'is-stale', 'is-error', 'is-offline', 'is-ok');
    fab.classList.add('is-' + fabTone());
    const label = fab.querySelector('.dctm-off-fab-label');
    if (label) label.textContent = fabLabel();
    fab.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    const dot = fab.querySelector('.dctm-off-dot');
    if (dot) dot.setAttribute('aria-hidden', 'true');
  }

  function renderWidget() {
    if (!widgetEls) return;
    updateFab();
    if (panelOpen) renderPanel();
  }

  function openPanel() {
    if (!widgetEls || !widgetEls.panel) return;
    panelOpen = true;
    refreshMeta().then(function () { renderWidget(); });
    widgetEls.panel.hidden = false;
    widgetEls.panel.classList.add('is-open');
    requestAnimationFrame(function () {
      if (widgetEls && widgetEls.panel) widgetEls.panel.classList.add('is-visible');
    });
    renderPanel();
    updateFab();
  }

  function closePanel() {
    if (!widgetEls || !widgetEls.panel) return;
    panelOpen = false;
    widgetEls.panel.classList.remove('is-visible', 'is-open');
    widgetEls.panel.hidden = true;
    updateFab();
  }

  function bindWidget() {
    const panel = widgetEls.panel;
    panel.addEventListener('click', function (ev) {
      const target = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!target) return;
      const action = target.getAttribute('data-action');
      if (action === 'close') closePanel();
      else if (action === 'sync') { runSync({ manual: true, reason: 'manual' }); }
      else if (action === 'reload') { location.reload(); }
      else if (action === 'clear') {
        const ok = window.confirm(L('清除本机保存的数据快照？下个页面会重新从云端/内置资源加载数据。', 'Clear the local data snapshot? Data will be reloaded from the cloud/bundled assets.'));
        if (!ok) return;
        idbClearSnapshot().then(function () {
          metaCache = null;
          state.version = '';
          state.lastSyncAt = '';
          state.pageStale = false;
          state.phase = 'idle';
          state.message = '';
          state.updatedPaths = [];
          renderWidget();
        }).catch(function () { /* ignore */ });
      }
    });
    panel.addEventListener('change', function (ev) {
      const target = ev.target;
      if (!target || !target.getAttribute) return;
      const key = target.getAttribute('data-setting');
      if (!key) return;
      settings[key] = !!target.checked;
      saveSettings(settings);
      emitChange();
      if (key === 'autoForeground' && settings.autoForeground) autoSync('settings', true);
    });
    document.addEventListener('click', function (ev) {
      if (!panelOpen || !widgetEls) return;
      const root = widgetEls.root;
      if (root && !root.contains(ev.target)) closePanel();
    });
    document.addEventListener('keydown', function (ev) {
      if (panelOpen && ev.key === 'Escape') closePanel();
    });
  }

  function createWidget() {
    if (!isNative()) return;
    if (widgetEls || !document.body) return;
    const root = document.createElement('div');
    root.id = 'dctm-offline-root';
    root.className = 'dctm-offline-root';
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'dctm-offline-fab';
    fab.className = 'dctm-offline-fab';
    fab.setAttribute('aria-controls', 'dctm-offline-panel');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = '<span class="dctm-off-dot" aria-hidden="true"></span><span class="dctm-off-fab-label"></span>';
    const panel = document.createElement('div');
    panel.id = 'dctm-offline-panel';
    panel.className = 'dctm-offline-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', L('本机数据与同步', 'Local data & sync'));
    root.appendChild(panel);
    root.appendChild(fab);
    document.body.appendChild(root);
    widgetEls = { root: root, fab: fab, panel: panel };
    fab.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (panelOpen) closePanel(); else openPanel();
    });
    bindWidget();
    refreshMeta().then(function () { renderWidget(); });
    renderWidget();
  }

  /* ---------- startup & triggers ---------- */

  function init() {
    // Offline snapshot + Sync UI are app-only; browser pages load canonical
    // data directly from the site/server and never show Sync controls.
    if (!isNative()) return;
    createWidget();
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
    refreshMeta().then(function () {
      if (metaCache) {
        state.version = metaCache.version || '';
        state.lastSyncAt = metaCache.synced_at || '';
      }
      renderWidget();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') onForeground();
    });
    window.addEventListener('online', function () {
      renderWidget();
      if (shouldAutoSync()) autoSync('online', false);
    });
    window.addEventListener('offline', function () { renderWidget(); });
    // Give the page a moment to fetch its own data; opportunistically cached
    // responses then avoid re-downloading the same datasets in the first sync.
    setTimeout(function () {
      if (shouldAutoSync()) autoSync('startup', false);
    }, 1200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    setTimeout(init, 0);
  }

  /* ---------- public API ---------- */

  window.DctmOffline = {
    __ready: true,
    VERSION: VERSION,
    isNative: isNative,
    cloudBase: cloudBase,
    datasets: DATASET_PATHS.slice(),
    sync: function (opts) { return runSync(Object.assign({ manual: true }, opts || {})); },
    onForeground: onForeground,
    onNetworkChange: onNetworkChange,
    getStatus: function () {
      return Promise.resolve(metaCache).then(function (meta) {
        return Object.assign(publicState(), {
          meta: meta || null,
          localVersion: meta && meta.version ? meta.version : ''
        });
      });
    },
    getMeta: refreshMeta,
    readLocalHashMap: readLocalHashMap,
    clearLocalSnapshot: idbClearSnapshot,
    shareJsonFile: shareJsonFile,
    downloadTextFile: downloadTextFile,
    openPanel: openPanel,
    closePanel: closePanel,
    applySettings: function (patch) {
      settings = Object.assign({}, settings, patch || {});
      saveSettings(settings);
      emitChange();
    }
  };
})();
