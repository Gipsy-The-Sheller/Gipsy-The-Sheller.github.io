/* DCTM dual-track data loader.
 *
 * Priority:
 *   1. manifest.json + BGZF JSONL (single-record Range lookups or compressed full load)
 *   2. canonical JSON fallback (current behavior)
 *
 * Binary artifacts are produced at build time (scripts/build_dctm_dist.py) and are
 * not stored in git. The manifest URL can be supplied explicitly via
 * window.DCTM_DATA_MANIFEST or <meta name="dctm-data-manifest" content="...">.
 */
(function () {
  'use strict';

  const BLOCK_CACHE_LIMIT = 48;
  const memoryBlocks = new Map();
  const IDB_NAME = 'dctm-data-cache';
  const IDB_STORE = 'blocks';

  function supportsDecompression() {
    return typeof DecompressionStream !== 'undefined' && typeof Response !== 'undefined';
  }

  function resolveUrl(path, base) {
    try { return new URL(path, base).href; } catch (e) { return path; }
  }

  function defaultManifestUrl() {
    if (window.DCTM_DATA_MANIFEST) return window.DCTM_DATA_MANIFEST;
    const meta = document.querySelector('meta[name="dctm-data-manifest"]');
    return meta && meta.content ? meta.content : null;
  }

  async function fetchHybridManifest(manifestUrl) {
    if (!manifestUrl) return null;
    try {
      const res = await fetch(manifestUrl, { cache: 'no-store' });
      if (!res.ok) return null;
      const json = await res.json();
      if (!json || typeof json !== 'object' || !json.datasets) return null;
      return json;
    } catch (e) {
      return null;
    }
  }

  function parseBgzfBlock(buffer, offset) {
    if (offset + 18 > buffer.length) throw new Error('BGZF truncated header');
    if (buffer[offset] !== 0x1f || buffer[offset + 1] !== 0x8b) throw new Error('BGZF bad magic');
    if (buffer[offset + 2] !== 8) throw new Error('BGZF not deflate');
    const flg = buffer[offset + 3];
    if (!(flg & 0x04)) throw new Error('BGZF missing FEXTRA');
    const xlen = buffer[offset + 10] | (buffer[offset + 11] << 8);
    let pos = offset + 12;
    const extraEnd = pos + xlen;
    let bsize = null;
    while (pos + 4 <= extraEnd) {
      const si1 = buffer[pos];
      const si2 = buffer[pos + 1];
      const slen = buffer[pos + 2] | (buffer[pos + 3] << 8);
      if (si1 === 66 && si2 === 67 && slen === 2) {
        bsize = buffer[pos + 4] | (buffer[pos + 5] << 8);
        break;
      }
      pos += 4 + slen;
    }
    if (bsize === null) throw new Error('BGZF missing BC subfield');
    const total = bsize + 1;
    if (offset + total > buffer.length) throw new Error('BGZF block past EOF');
    const isize = (buffer[offset + total - 4] | (buffer[offset + total - 3] << 8) |
      (buffer[offset + total - 2] << 16) | (buffer[offset + total - 1] << 24)) >>> 0;
    return { total: total, isize: isize };
  }

  async function decompressBlock(blockBytes) {
    if (!supportsDecompression()) throw new Error('DecompressionStream unavailable');
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([blockBytes]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function decodeAllBgzf(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const chunks = [];
    let offset = 0;
    while (offset < bytes.length) {
      const info = parseBgzfBlock(bytes, offset);
      const block = bytes.slice(offset, offset + info.total);
      offset += info.total;
      if (info.isize === 0) continue;
      const decoded = await decompressBlock(block);
      if (decoded.length) chunks.push(decoded);
    }
    let total = 0;
    chunks.forEach((c) => { total += c.length; });
    const merged = new Uint8Array(total);
    let pos = 0;
    chunks.forEach((c) => { merged.set(c, pos); pos += c.length; });
    return merged;
  }

  function parseJsonlBytes(bytes) {
    const text = new TextDecoder('utf-8').decode(bytes);
    const out = [];
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      out.push(JSON.parse(line));
    }
    return out;
  }

  function openCacheDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('cache db error'));
    });
  }

  async function cacheGet(key) {
    try {
      const db = await openCacheDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) { return null; }
  }

  async function cachePut(key, value) {
    try {
      const db = await openCacheDb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (e) { /* cache is best-effort */ }
  }

  function trimMemoryBlocks() {
    while (memoryBlocks.size > BLOCK_CACHE_LIMIT) {
      const firstKey = memoryBlocks.keys().next().value;
      memoryBlocks.delete(firstKey);
    }
  }

  function createClient(dataset, opts) {
    const options = opts || {};
    let manifest = null;
    let manifestUrl = null;
    let entry = null;
    let indexData = null;
    let indexPromise = null;
    let initPromise = null;

    async function init() {
      if (initPromise) return initPromise;
      initPromise = (async () => {
        manifestUrl = options.manifestUrl || defaultManifestUrl();
        if (!manifestUrl) return false;
        manifest = await fetchHybridManifest(manifestUrl);
        if (!manifest) return false;
        entry = manifest.datasets && manifest.datasets[dataset];
        if (!entry || !entry.binary) return false;
        if (!supportsDecompression()) return false;
        return true;
      })();
      return initPromise;
    }

    function binaryUrl() {
      return resolveUrl(entry.binary.path, resolveUrl(manifestUrl, location.href));
    }

    function indexUrl() {
      return resolveUrl(entry.binary.index, resolveUrl(manifestUrl, location.href));
    }

    async function ensureIndex() {
      if (indexData) return indexData;
      if (!indexPromise) {
        indexPromise = fetch(indexUrl(), { cache: 'no-store' }).then((res) => {
          if (!res.ok) throw new Error('index HTTP ' + res.status);
          return res.json();
        }).then((idx) => {
          if (!idx || !Array.isArray(idx.blocks)) throw new Error('bad index');
          indexData = idx;
          return idx;
        });
      }
      return indexPromise;
    }

    function cacheKey(blockIndex) {
      return dataset + ':' + (manifest.dataset_version || '') + ':' + (entry.binary.sha256 || '') + ':' + blockIndex;
    }

    async function fetchBlock(blockIndex, forceRange) {
      const idx = await ensureIndex();
      const block = idx.blocks[blockIndex];
      if (!block) throw new Error('block missing');
      const ck = cacheKey(blockIndex);
      if (!forceRange && memoryBlocks.has(ck)) return memoryBlocks.get(ck);
      if (!forceRange) {
        const cached = await cacheGet(ck);
        if (cached && cached.byteLength === block.ulen) {
          memoryBlocks.set(ck, cached);
          trimMemoryBlocks();
          return cached;
        }
      }
      const start = block.coffset;
      const end = block.coffset + block.clength - 1;
      const res = await fetch(binaryUrl(), {
        headers: { Range: 'bytes=' + start + '-' + end },
        cache: options.cache || 'default'
      });
      if (res.status === 206) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        const decoded = await decompressBlock(bytes);
        memoryBlocks.set(ck, decoded);
        trimMemoryBlocks();
        cachePut(ck, decoded);
        return decoded;
      }
      if (res.ok) {
        const full = new Uint8Array(await res.arrayBuffer());
        if (full.length === block.clength) {
          const decoded = await decompressBlock(full);
          memoryBlocks.set(ck, decoded);
          trimMemoryBlocks();
          cachePut(ck, decoded);
          return decoded;
        }
        // Server ignored Range and returned the entire BGZF file.
        const all = await decodeAllBgzf(full);
        // We cannot slice the virtual stream cheaply without offsets; error triggers fallback.
        throw new Error('range not supported (full response)');
      }
      throw new Error('Range HTTP ' + res.status);
    }

    async function loadAllFallback() {
      const url = options.fallbackUrl || entry && entry.fallback_json;
      if (!url) throw new Error('no fallback url for ' + dataset);
      const res = await fetch(url, { cache: options.fallbackCache || 'no-store' });
      if (!res.ok) throw new Error(url + ' HTTP ' + res.status);
      return res.json();
    }

    async function loadAll() {
      const ok = await init();
      if (ok) {
        try {
          const res = await fetch(binaryUrl(), { cache: options.cache || 'default' });
          if (!res.ok) throw new Error('binary HTTP ' + res.status);
          const buf = await res.arrayBuffer();
          const bytes = await decodeAllBgzf(buf);
          const records = parseJsonlBytes(bytes);
          if (entry.count !== undefined && records.length !== entry.count) {
            throw new Error('binary count mismatch: ' + records.length + ' vs ' + entry.count);
          }
          return records;
        } catch (e) {
          if (window.console && console.warn) console.warn('[DctmDataLoader] binary load failed, falling back to JSON:', e.message || e);
        }
      }
      return loadAllFallback();
    }

    async function getRecord(id) {
      const targetId = String(id);
      const ok = await init();
      if (ok) {
        try {
          const idx = await ensureIndex();
          const ref = idx.ids && idx.ids[targetId];
          if (!ref) {
            // Some indexes may only carry a sorted id -> block map.
            if (idx.id_blocks && idx.id_blocks[targetId] !== undefined) {
              const blockIndex = idx.id_blocks[targetId];
              const bytes = await fetchBlock(blockIndex, false);
              const lines = parseJsonlBytes(bytes);
              const found = lines.find((r) => String(r[idx.id_field || entry.id_field || 'id']) === targetId);
              if (found) return found;
            }
            return null;
          }
          let blockIndex = ref.block;
          let offset = ref.offset;
          const parts = [];
          let foundNewline = false;
          while (!foundNewline) {
            const blockBytes = await fetchBlock(blockIndex, false);
            const segment = blockIndex === ref.block ? blockBytes.slice(offset) : blockBytes;
            parts.push(segment);
            // Check for a newline byte in this segment.
            for (let i = 0; i < segment.length; i += 1) {
              if (segment[i] === 10) { foundNewline = true; break; }
            }
            if (!foundNewline) {
              blockIndex += 1;
              if (blockIndex >= idx.blocks.length) throw new Error('unterminated record');
            }
          }
          let total = 0;
          parts.forEach((p) => { total += p.length; });
          const merged = new Uint8Array(total);
          let pos = 0;
          parts.forEach((p) => { merged.set(p, pos); pos += p.length; });
          let end = merged.indexOf(10);
          if (end === -1) end = merged.length;
          const text = new TextDecoder('utf-8').decode(merged.slice(0, end)).trim();
          if (!text) return null;
          return JSON.parse(text);
        } catch (e) {
          if (window.console && console.warn) console.warn('[DctmDataLoader] binary getRecord failed, falling back to JSON:', e.message || e);
        }
      }
      const all = await loadAllFallback();
      const idField = (entry && entry.id_field) || 'id';
      if (Array.isArray(all)) {
        return all.find((r) => r && String(r[idField]) === targetId) || null;
      }
      if (all && Array.isArray(all.specimens)) {
        return all.specimens.find((r) => r && String(r[idField]) === targetId) || null;
      }
      return null;
    }

    return {
      dataset: dataset,
      init: init,
      loadAll: loadAll,
      getRecord: getRecord,
      getManifest: () => manifest
    };
  }

  window.DctmDataLoader = {
    supportsDecompression: supportsDecompression,
    create: createClient,
    loadAll: function (dataset, opts) { return createClient(dataset, opts).loadAll(); },
    getRecord: function (dataset, id, opts) { return createClient(dataset, opts).getRecord(id); },
    _decodeAllBgzf: decodeAllBgzf
  };
})();
